/* ==========================================================================
   IMP-6 / A2 — Schichtmodelle aus dem Import: Plan und bestätigte Übernahme

   Grundlage: Datenmodell „mehrere Schichtmodelle je Person“ (Betreiberentscheidung 2026-11-13,
   server/lib/schichtzuordnung.mjs, docs/acc45/IMP-6-MEHRFACHMODELLE.md):
     m.schichtmodelle = [{ id, name, tage }]          (Wann/Wer/Version setzt der Server)
     person.schichtmodellZuordnungen = [{ id, modellId, gueltigAb, gueltigBis, versatz }]
   Die Zuordnungen wirken nur hinter CENTRIC_SCHICHTMODELL_WIRKUNG auf die Planrechnung (Vorgabe aus); daran
   ändert der Import nichts.

   Plan (rein, `schichtPlanen`): aus dem Ergebnis der arbeitszeitrechtlichen Prüfung (schichtpruefung.mjs, im
   Faden gerechnet) und den Wahlen der Person:
   - Modelle: neu anlegen nur prüfbare Modelle ohne Namenskonflikt; ein Modell mit Arbeitszeitbefund nur auf
     ausdrückliche Wahl („uebernehmen“; Vorgabe „klaeren“). Ein gleichnamiges Modell des Betriebs mit genau
     denselben Zyklustagen wird wiederverwendet (kein Duplikat beim zweiten Import), ein gleichnamiges mit anderen
     Tagen ist ein Konflikt (nie still überschreiben).
   - Zuordnungen: nur fehler- und konfliktfreie Zeilen; Zeilen mit Befund nur auf ausdrückliche Wahl. Der Beginn
     muss im geprüften Zeitraum liegen (sonst ungeprüft → Konflikt). Je Person ergibt sich eine Kette (jede Zeile
     gilt bis zum Tag vor dem nächsten Beginn, die letzte unbefristet); sie ersetzt die gespeicherten Zuordnungen ab
     dem ersten Beginn, davor bleibt, was gilt (wie die Vorschau, schichtvorschau.mjs `modellwechselAus`). Geprüft mit
     derselben Bibliothek wie der Speicherweg: Form, Überschneidung, Rückwirkung (heute und früher, abgeschlossene
     und freigegebene Monate). Eine Person, deren Kette scheitert, wird bei Vorgabewahlen auf „klären“ gesetzt; bei
     ausdrücklicher Wahl antwortet der Plan mit 422 und den Zeilennummern.
   - Bestätigung: Hash über den Betrieb (ganzer gespeicherter Stand des eigenen Betriebs), das Prüfergebnis, den
     Zeitraum und den Plan. Die Übernahme prüft unter der Raumsperre, dass der Betrieb byte-gleich ist; sonst 409
     VORSCHAU_VERALTET (keine erneute Rechnung unter der Sperre).

   Übernahme (`schichtUebernehmen`): dieselben Stationen wie die Personalübernahme (uebernahme.mjs) und
   PUT /api/bestand: Sicht der Rolle → zusammenfuehren (rechte.mjs, darin schichtzuordnungZusammen: Rechte, Form,
   Rückwirkung, Stempel) → Fachprüfung → Angleichen → „nur Geplantes geändert“ → Standort- und Gestaltprüfung →
   EIN bestandSchreiben mit erwartetem Stand (Journal; Rückweg wie bei jedem Schreiben: Sicherungen/Wiederherstellen
   der Leitung). Wiederholschutz je Datei und Betrieb. Protokoll nur mit Kennungen (schichtzuordnungProtokollZeilen).

   Ausgabe an die Oberfläche: keine Modellnamen, keine Personalnummern, keine Namen, keine Kennungen von Personen;
   Modelle als „Modell #n“, Zuordnungen als Zeilennummer.
   ========================================================================== */
import { bestandGrenzenFehler, GRENZE_UNGUELTIG_CODE } from "../branchenmodule.mjs";
import { createHash, randomBytes } from "node:crypto";
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre } from "../bestand.mjs";
import { planFristZaehler } from "../plandaten-frist.mjs";
import { bestandFuerRolle, zusammenfuehren, eigenerMandant, fachpruefungOffen } from "../rechte.mjs";
import { fachpruefungUebermittlungAsync } from "../schutzdurchsetzung.mjs";
import { pruefeGestalt, personenAngleichen, uebergabenAngleichen } from "../gestalt.mjs";
import { bestandStandorteFehler, bestandDienstartOrtFehler, bestandEinsatzortAmFehler } from "../geo.mjs";
import { BETRIEB_MODELL, ZUORDNUNG_FELD, MODELLE_FELD, SCHICHTMODELL_GRENZEN, pruefeZuordnungen, pruefeModelle, geaenderteZeitraeume,
  historischeSperre, modellVerzeichnis, plusTage, gueltigesDatum, modellKuerzungFehlerBestand, schichtzuordnungProtokollZeilen,
  modelleMitDienstartBetrieb } from "../schichtzuordnung.mjs";
import { archivFehler } from "../dienstart-archiv.mjs";
import { heuteBerlin } from "../zeiterfassung.mjs";
import { erledigtSchluessel, ERLEDIGT_FRIST_MS } from "./uebernahme.mjs";

export const AKTIONEN = Object.freeze(["uebernehmen", "ueberspringen", "klaeren"]);
/** Anzeigegrenzen der Antwort (Befunde je Eintrag). */
export const PLAN_GRENZEN = Object.freeze({ befundeJeEintrag: 10 });

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const sha = (x) => createHash("sha256").update(typeof x === "string" ? x : JSON.stringify(x)).digest("hex");
const nein = (status, code, nachricht, mehr = {}) => ({ ok: false, status, code, nachricht, ...mehr });
const neueId = (praefix) => `${praefix}${randomBytes(6).toString("hex")}`;
const namensSchluessel = (s) => String(s ?? "").normalize("NFC").trim().toLowerCase();

/** Inhaltshash des eigenen Betriebs (gespeicherter Stand). Jede Änderung im Betrieb macht Prüfung und Plan veraltet. */
export const betriebHash = (m) => sha(JSON.stringify(m ?? null));

/** Wahlen bereinigen: nur Schlüssel 1…999999 mit bekannter Aktion. */
export function wahlenBereinigt(roh) {
  const aus = Object.create(null);
  if (!istObjekt(roh)) return aus;
  for (const k of Object.keys(roh)) if (/^[1-9][0-9]{0,5}$/.test(k) && AKTIONEN.includes(roh[k])) aus[k] = roh[k];
  return aus;
}

const kurzBefunde = (l) => (Array.isArray(l) ? l : []).slice(0, PLAN_GRENZEN.befundeJeEintrag)
  .map((b) => ({ art: b.art, schwere: b.schwere ?? null, datum: b.datum ?? null, ...(Number.isInteger(b.zyklusTag) ? { zyklusTag: b.zyklusTag } : {}) }));

/**
 * Plan aus Prüfergebnis und Wahlen. Rein.
 * @param {{ mandant: any, pruefung: any, von: string, bis: string, heute: string, modellWahl?: any, zuordnungWahl?: any, mandantHash?: string }} e
 * @returns {{ ok: true, plan: any, anzeige: any, zaehler: any, hash: string, bereit: boolean } | { ok: false, status: number, code: string, nachricht: string, datensaetze?: number[] }}
 */
export function schichtPlanen({ mandant, pruefung, von, bis, heute, modellWahl, zuordnungWahl, mandantHash }) {
  const G = SCHICHTMODELL_GRENZEN;
  if (!istObjekt(mandant) || !pruefung || !pruefung.ok) return nein(422, "PRUEFUNG_FEHLT", "Die Prüfung fehlt.");
  const mWahl = wahlenBereinigt(modellWahl), zWahl = wahlenBereinigt(zuordnungWahl);
  const bestehend = (Array.isArray(mandant[MODELLE_FELD]) ? mandant[MODELLE_FELD] : []).filter(istObjekt);

  /* ---------------- Modelle ---------------- */
  const modelle = pruefung.modelle.map((mo, i) => {
    const nr = i + 1;
    const konflikte = [];
    const tage = mo.pruefbar ? mo.tage.map((t) => (t === null ? "-" : String(t))) : null;
    let vorhandenId = null;
    if (!mo.pruefbar) konflikte.push({ art: "modell-mit-konflikt" });
    else {
      if (!mo.name || mo.name.length > G.nameLaenge) konflikte.push({ art: "name-zu-lang" });
      if (mo.laenge > G.tage) konflikte.push({ art: "zu-viele-tage" });
      const gleich = bestehend.filter((x) => namensSchluessel(x.name) === namensSchluessel(mo.name));
      if (gleich.length === 1 && JSON.stringify(gleich[0].tage) === JSON.stringify(tage)) vorhandenId = String(gleich[0].id);
      else if (gleich.length) konflikte.push({ art: "name-vorhanden" });
    }
    let erlaubt, vorgabe;
    if (vorhandenId) { erlaubt = ["uebernehmen", "ueberspringen"]; vorgabe = "uebernehmen"; }
    else if (konflikte.length) { erlaubt = ["ueberspringen"]; vorgabe = "ueberspringen"; }
    else if (mo.befunde.length) { erlaubt = [...AKTIONEN]; vorgabe = "klaeren"; }
    else { erlaubt = [...AKTIONEN]; vorgabe = "uebernehmen"; }
    return { nr, name: mo.name, tage, laenge: mo.laenge, vorhandenId, konflikte, befunde: mo.befunde, erlaubt, vorgabe };
  });
  const unzulaessigM = [];
  for (const m of modelle) {
    const w = mWahl[String(m.nr)];
    if (w !== undefined && !m.erlaubt.includes(w)) unzulaessigM.push(m.nr);
    m.wahl = w === undefined ? m.vorgabe : w;
  }
  if (unzulaessigM.length)
    return nein(422, "ENTSCHEIDUNG_UNZULAESSIG", "Diese Wahl ist für ein Schichtmodell nicht zulässig.", { modelle: unzulaessigM.slice(0, 50) });
  const genutzt = new Map(modelle.filter((m) => m.wahl === "uebernehmen").map((m) => [m.name, m]));
  const neueModelle = modelle.filter((m) => m.wahl === "uebernehmen" && !m.vorhandenId);
  if (bestehend.length + neueModelle.length > G.modelle)
    return nein(422, "ZU_VIELE_MODELLE", `Der Betrieb hätte mehr als ${G.modelle} Schichtmodelle. Bitte weniger Modelle übernehmen.`);

  /* ---------------- Zuordnungen ---------------- */
  const zeilen = pruefung.zuordnungen.map((d) => {
    const konflikte = d.konflikte.map((k) => ({ art: k.art }));
    if (!d.fehler.length) {
      if (d.werte.beginn && (d.werte.beginn < von || d.werte.beginn > bis)) konflikte.push({ art: "ausserhalb-pruefzeitraum" });
      if (d.werte.modell && !genutzt.has(d.werte.modell) && !d.konflikte.length) konflikte.push({ art: "modell-nicht-uebernommen" });
    }
    let erlaubt, vorgabe;
    if (d.fehler.length) { erlaubt = ["ueberspringen"]; vorgabe = "ueberspringen"; }
    else if (konflikte.length) { erlaubt = ["ueberspringen", "klaeren"]; vorgabe = "klaeren"; }
    else { erlaubt = [...d.erlaubt]; vorgabe = d.vorgabe; }
    return { datensatz: d.datensatz, personId: d.personId, werte: d.werte, fehler: d.fehler, konflikte, hinweise: d.hinweise,
      befunde: d.befunde, erlaubt, vorgabe, ausdruecklich: false, wahl: vorgabe };
  });
  const unzulaessigZ = [];
  for (const z of zeilen) {
    const w = zWahl[String(z.datensatz)];
    if (w !== undefined && !z.erlaubt.includes(w)) unzulaessigZ.push(z.datensatz);
    else if (w !== undefined) { z.wahl = w; z.ausdruecklich = true; }
  }
  if (unzulaessigZ.length)
    return nein(422, "ENTSCHEIDUNG_UNZULAESSIG", "Diese Wahl ist für eine Zuordnung nicht zulässig.", { datensaetze: unzulaessigZ.slice(0, 50) });

  /* Ketten je Person, geprüft mit der Bibliothek des Speicherwegs. Platzhalter-Kennungen nur für die Prüfung. */
  const platzhalter = new Map(neueModelle.map((m) => [m.name, `neu-${m.nr}`]));
  const modellIdVon = (name) => { const m = genutzt.get(name); return m.vorhandenId || platzhalter.get(name); };
  const probeM = { ...mandant, [MODELLE_FELD]: [...bestehend, ...neueModelle.map((m) => ({ id: `neu-${m.nr}`, name: "Import", tage: m.tage }))] };
  const verz = modellVerzeichnis(probeM);
  const personen = new Map((Array.isArray(mandant.personen) ? mandant.personen : []).filter(istObjekt).map((p) => [String(p.id), p]));
  const jePerson = () => {
    const j = new Map();
    for (const z of zeilen) if (z.wahl === "uebernehmen" && z.personId) { const l = j.get(z.personId); if (l) l.push(z); else j.set(z.personId, [z]); }
    return j;
  };
  const kettePlanen = (pid, l) => {
    l.sort((a, b) => (a.werte.beginn < b.werte.beginn ? -1 : a.werte.beginn > b.werte.beginn ? 1 : a.datensatz - b.datensatz));
    const p = personen.get(pid) || {};
    const erster = l[0].werte.beginn;
    const gespeichert = Array.isArray(p[ZUORDNUNG_FELD]) && p[ZUORDNUNG_FELD].length ? p[ZUORDNUNG_FELD].filter(istObjekt)
      : [{ neu: "bisher", modellId: BETRIEB_MODELL, gueltigAb: null, gueltigBis: null }];
    const davor = gespeichert.filter((z) => z.gueltigAb === null || z.gueltigAb < erster)
      .map((z) => ((z.gueltigBis === null || z.gueltigBis >= erster) ? { ...z, gueltigBis: plusTage(erster, -1) } : z));
    const kette = l.map((z, i) => ({ neu: "zuordnung", datensatz: z.datensatz, modellName: z.werte.modell, modellId: modellIdVon(z.werte.modell),
      gueltigAb: z.werte.beginn, gueltigBis: i + 1 < l.length ? plusTage(l[i + 1].werte.beginn, -1) : null, versatz: z.werte.versatz }));
    /* Prüfliste: Platzhalter-Kennungen für neue Einträge. */
    const probe = [...davor, ...kette].map((z, i) => {
      const { neu, datensatz: _d, modellName: _n, geaendertAm: _a, geaendertVon: _w, version: _v, ...rest } = z;
      return neu ? { ...rest, id: `probe-${i}` } : rest;
    });
    const f = pruefeZuordnungen(probe, verz);
    const neuP = { ...p, [ZUORDNUNG_FELD]: probe };
    const sperre = f ? null : historischeSperre(mandant, geaenderteZeitraeume(mandant, p, probeM, neuP), heute);
    return { davor, kette, fehler: f || sperre };
  };
  let ketten = new Map();
  for (let runde = 0; runde < 2; runde++) {
    ketten = new Map();
    let neuGesetzt = false;
    for (const [pid, l] of jePerson()) {
      const k = kettePlanen(pid, l);
      if (!k.fehler) { ketten.set(pid, k); continue; }
      const art = ["RUECKWIRKEND", "MONAT_ABGESCHLOSSEN", "MONAT_FREIGEGEBEN"].includes(k.fehler.code) ? "rueckwirkend" : "zuordnung-ungueltig";
      if (l.some((z) => z.ausdruecklich))
        return nein(422, "ZUORDNUNG_UNZULAESSIG", `Die Zuordnungen einer Person lassen sich so nicht übernehmen (${art === "rueckwirkend" ? "rückwirkend oder in einem abgeschlossenen/freigegebenen Monat" : "ungültig oder überschneidend"}). Es wurde nichts geändert.`,
          { datensaetze: l.map((z) => z.datensatz).slice(0, 50), grund: k.fehler.code });
      for (const z of l) { z.konflikte.push({ art }); z.erlaubt = ["ueberspringen", "klaeren"]; z.vorgabe = "klaeren"; z.wahl = "klaeren"; }
      neuGesetzt = true;
    }
    if (!neuGesetzt) break;
  }

  /* ---------------- Plan, Hash, Anzeige ---------------- */
  const plan = {
    neueModelle: neueModelle.map((m) => ({ nr: m.nr, name: m.name, tage: m.tage })),
    personen: [...ketten.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([personId, k]) => ({ personId,
      liste: [...k.davor.map((z) => (z.neu ? { neu: "bisher", modellId: z.modellId, gueltigAb: z.gueltigAb, gueltigBis: z.gueltigBis } : { gespeichert: z })),
        ...k.kette.map((z) => ({ neu: "zuordnung", datensatz: z.datensatz,
          modell: genutzt.get(z.modellName).vorhandenId ? { id: genutzt.get(z.modellName).vorhandenId } : { nr: genutzt.get(z.modellName).nr },
          gueltigAb: z.gueltigAb, gueltigBis: z.gueltigBis, versatz: z.versatz }))] })),
  };
  const zaehler = {
    modelleNeu: plan.neueModelle.length, modelleVorhanden: modelle.filter((m) => m.vorhandenId && m.wahl === "uebernehmen").length,
    modelleUebersprungen: modelle.filter((m) => m.wahl !== "uebernehmen").length,
    zuordnungenNeu: plan.personen.reduce((s, p) => s + p.liste.filter((z) => z.neu === "zuordnung").length, 0),
    personen: plan.personen.length,
    zuordnungenUebersprungen: zeilen.filter((z) => z.wahl === "ueberspringen").length,
    zuordnungenKlaeren: zeilen.filter((z) => z.wahl === "klaeren").length,
  };
  const hash = sha({ mandantHash: mandantHash || betriebHash(mandant), pruefung: pruefung.hash, von, bis, plan });
  const anzeige = {
    modelle: modelle.map((m) => ({ nr: m.nr, laenge: m.laenge, vorhanden: !!m.vorhandenId, konflikte: m.konflikte,
      befunde: kurzBefunde(m.befunde), befundeGesamt: m.befunde.length, erlaubt: m.erlaubt, vorgabe: m.vorgabe, wahl: m.wahl })),
    zuordnungen: zeilen.map((z) => ({ datensatz: z.datensatz, modellNr: genutztNr(modelle, z.werte.modell), fehler: z.fehler,
      konflikte: z.konflikte, hinweise: z.hinweise, befunde: kurzBefunde(z.befunde), befundeGesamt: z.befunde.length,
      erlaubt: z.erlaubt, vorgabe: z.vorgabe, wahl: z.wahl })),
  };
  return { ok: true, plan, anzeige, zaehler, hash, bereit: zaehler.modelleNeu + zaehler.zuordnungenNeu > 0 };
}
/** Nummer des Modells (Reihenfolge der Datei) zu einem Namen, sonst null — der Name selbst geht nie hinaus. */
function genutztNr(modelle, name) { const m = modelle.find((x) => x.name === name); return m ? m.nr : null; }

/**
 * Plan auf den Betrieb (Sicht der Rolle) anwenden. Rein bis auf die Kennungen (Zufall).
 * @returns {{ mandant: any, neueModellIds: string[], neueZuordnungen: Map<string, string[]> }}
 */
export function schichtAnwenden(sichtM, plan, { neueIdFn = neueId } = {}) {
  const neueModellIds = [];
  const idNachNr = new Map();
  const modelle = [...(Array.isArray(sichtM[MODELLE_FELD]) ? sichtM[MODELLE_FELD] : [])];
  for (const m of plan.neueModelle) {
    const id = neueIdFn("imp-m");
    idNachNr.set(m.nr, id); neueModellIds.push(id);
    modelle.push({ id, name: m.name, tage: [...m.tage] });
  }
  const neueZuordnungen = new Map();
  const nachPerson = new Map(plan.personen.map((p) => [p.personId, p.liste]));
  const personen = (Array.isArray(sichtM.personen) ? sichtM.personen : []).map((p) => {
    if (!istObjekt(p) || !nachPerson.has(String(p.id))) return p;
    const ids = [];
    const liste = nachPerson.get(String(p.id)).map((z) => {
      if (z.gespeichert) return { ...z.gespeichert };
      const id = neueIdFn("imp-z");
      ids.push(id);
      if (z.neu === "bisher") return { id, modellId: z.modellId, gueltigAb: z.gueltigAb, gueltigBis: z.gueltigBis };
      return { id, modellId: z.modell.id || idNachNr.get(z.modell.nr), gueltigAb: z.gueltigAb, gueltigBis: z.gueltigBis, versatz: z.versatz };
    });
    neueZuordnungen.set(String(p.id), ids);
    return { ...p, [ZUORDNUNG_FELD]: liste };
  });
  if (nachPerson.size !== neueZuordnungen.size) throw new Error("Person fehlt in der Sicht");
  return { mandant: { ...sichtM, [MODELLE_FELD]: modelle, personen }, neueModellIds, neueZuordnungen };
}

/** Hat sich im Betrieb nur geändert, was der Plan vorsieht (Modelle anhängen, Zuordnungen der geplanten Personen)? */
export function nurGeplantSchicht(altM, neuM, plan, neueModellIds) {
  const j = (x) => JSON.stringify(x ?? null);
  const ohneStempel = (x) => { if (!istObjekt(x)) return x; const { geaendertAm: _a, geaendertVon: _w, version: _v, ...r } = x; return r; };
  for (const k of new Set([...Object.keys(altM || {}), ...Object.keys(neuM || {})]))
    if (k !== "personen" && k !== MODELLE_FELD && j(altM[k]) !== j(neuM[k])) return `Feld ${k}`;
  const a = (Array.isArray(altM[MODELLE_FELD]) ? altM[MODELLE_FELD] : []), n = (Array.isArray(neuM[MODELLE_FELD]) ? neuM[MODELLE_FELD] : []);
  if (j(n.slice(0, a.length)) !== j(a) || n.length !== a.length + neueModellIds.length) return "Modelle";
  for (let i = 0; i < neueModellIds.length; i++) {
    const x = n[a.length + i], soll = plan.neueModelle[i];
    if (!x || x.id !== neueModellIds[i] || x.name !== soll.name || j(x.tage) !== j(soll.tage)) return "Modelle";
  }
  const geplant = new Set(plan.personen.map((p) => p.personId));
  const altP = new Map((altM.personen || []).filter(istObjekt).map((p) => [String(p.id), p]));
  const neuP = new Map((neuM.personen || []).filter(istObjekt).map((p) => [String(p.id), p]));
  if (altP.size !== neuP.size) return "Person";
  for (const [id, p] of altP) {
    const q = neuP.get(id);
    if (!q) return "Person";
    if (!geplant.has(id)) { if (j(p) !== j(q)) return "Person"; continue; }
    const { [ZUORDNUNG_FELD]: _x, ...pr } = p, { [ZUORDNUNG_FELD]: zl, ...qr } = q;
    if (j(pr) !== j(qr)) return "Person";
    if (!Array.isArray(zl)) return "Person";
    const soll = plan.personen.find((x) => x.personId === id).liste;
    if (zl.length !== soll.length) return "Person";
    for (let i = 0; i < soll.length; i++) {
      const s = soll[i], z = ohneStempel(zl[i]);
      const vergleich = s.gespeichert ? ohneStempel(s.gespeichert) : null;
      if (vergleich && j(z) !== j(vergleich)) return "Person";
      if (!vergleich && (z.gueltigAb !== s.gueltigAb || z.gueltigBis !== s.gueltigBis)) return "Person";
      /* Review #690 C2: auch Modell und Versatz neuer Einträge (bisheriges Betriebsmodell ohne Versatz; Importzeile mit dem
         geplanten Modell — neu angelegt über die Nummer, vorhanden über die Kennung — und genau dem Versatz der Datei). */
      if (!vergleich && s.neu === "bisher" && (z.modellId !== s.modellId || (z.versatz !== undefined && z.versatz !== null))) return "Person";
      if (!vergleich && s.neu === "zuordnung") {
        const sollId = s.modell.id !== undefined ? s.modell.id : neueModellIds[plan.neueModelle.findIndex((m) => m.nr === s.modell.nr)];
        if (sollId === undefined || z.modellId !== sollId || z.versatz !== s.versatz) return "Person";
      }
    }
  }
  return null;
}

/** Nach einem Fehler beim Schreiben: Ist der neue Stand festgeschrieben (Journal) oder nicht? */
async function nachpruefen(store, raum, mandantId, neueModellIds, neueZuordnungen) {
  try {
    const nach = await bestandLesenStreng(store, raum);
    const m = nach && Array.isArray(nach.bestand && nach.bestand.mandanten) ? nach.bestand.mandanten.find((x) => x && String(x.id) === mandantId) : null;
    const mIds = new Set((m && Array.isArray(m[MODELLE_FELD]) ? m[MODELLE_FELD] : []).filter(istObjekt).map((x) => x.id));
    const zIds = new Set();
    for (const p of (m && Array.isArray(m.personen) ? m.personen : []).filter(istObjekt))
      for (const z of Array.isArray(p[ZUORDNUNG_FELD]) ? p[ZUORDNUNG_FELD] : []) if (istObjekt(z)) zIds.add(z.id);
    const alle = [...neueModellIds.map((id) => mIds.has(id)), ...[...neueZuordnungen.values()].flat().map((id) => zIds.has(id))];
    if (alle.every(Boolean)) return "festgeschrieben";
    if (!alle.some(Boolean)) return "nicht";
    return "teilweise";
  } catch { return "unklar"; }
}

/**
 * Die Übernahme. Läuft vollständig unter der Raumsperre. Grundlage ist die Momentaufnahme der Anfrage (Plan, Hash des
 * Betriebs, Dateihash), nie der Vorgang nach dem Warten auf die Sperre.
 * @param {{ store: any, sitzung: any, vorgang: any, bestaetigung: string, momentaufnahme: any, protokolliere: (a: string, z: string) => Promise<void> }} e
 */
export function schichtUebernehmen({ store, sitzung, vorgang, bestaetigung, momentaufnahme: mo, protokolliere }) {
  const raum = vorgang.besitz.raum;
  if (!mo || !mo.plan || typeof bestaetigung !== "string" || bestaetigung !== mo.hash)
    return Promise.resolve(nein(409, "VORSCHAU_VERALTET", "Die Übernahme braucht die Bestätigung der aktuellen Vorschau. Es wurde nichts geändert."));
  return unterRaumsperre(raum, async () => {
    const jetzt = await bestandLesenStreng(store, raum);
    const eigener = jetzt ? eigenerMandant(jetzt.bestand, sitzung) : null;
    if (!eigener || String(eigener.id) !== vorgang.besitz.mandantId) return nein(404, "NICHT_GEFUNDEN", "Importvorgang nicht gefunden.");
    const sErl = erledigtSchluessel(raum, vorgang.besitz.mandantId, `schichtzyklus:${mo.dateiHash}`);
    let erl;
    try { erl = await store.get(sErl, { type: "json" }); }
    catch {
      await protokolliere("fehler", "Wiederholschutz unlesbar");
      return nein(503, "WIEDERHOLSCHUTZ_UNLESBAR", "Der Wiederholschutz ist gerade nicht lesbar. Es wurde nichts übernommen. Bitte später erneut versuchen.");
    }
    const erlZeit = erl && typeof erl.zeit === "string" ? Date.parse(erl.zeit) : NaN;
    if (erl && (!Number.isFinite(erlZeit) || erlZeit + ERLEDIGT_FRIST_MS > Date.now()))
      return nein(409, "DATEI_BEREITS_UEBERNOMMEN", "Diese Datei wurde für diesen Betrieb bereits übernommen. Es wurde nichts geändert.",
        { frueher: { zeit: typeof erl.zeit === "string" ? erl.zeit : null, zaehler: erl.zaehler } });
    if (betriebHash(eigener) !== mo.mandantHash)
      return nein(409, "VORSCHAU_VERALTET", "Der Betrieb hat sich seit der Vorschau geändert. Bitte die Vorschau neu erstellen. Es wurde nichts geändert.");
    if (!mo.plan.neueModelle.length && !mo.plan.personen.length)
      return nein(422, "NICHTS_ZU_UEBERNEHMEN", "Nach der Auswahl bleibt nichts zum Übernehmen. Es wurde nichts geändert.");

    const angeglichen = personenAngleichen(jetzt.bestand);
    const sicht = bestandFuerRolle(angeglichen, sitzung);
    if (!sicht || !Array.isArray(sicht.mandanten) || sicht.mandanten.length !== 1 || String(sicht.mandanten[0].id) !== vorgang.besitz.mandantId)
      return nein(403, "KEINE_BERECHTIGUNG", "Keine Schreibberechtigung.");
    let angewendet;
    try { angewendet = schichtAnwenden(sicht.mandanten[0], mo.plan); }
    catch {
      await protokolliere("fehler", "Anwenden abgebrochen");
      return nein(500, "UEBERNAHME_ABGEBROCHEN", "Die Übernahme wurde abgebrochen. Es wurde nichts geändert.");
    }
    const { mandant: neuM, neueModellIds, neueZuordnungen } = angewendet;
    const modellFehler = pruefeModelle(neuM[MODELLE_FELD], neuM.dienstarten);
    if (modellFehler) return nein(422, "MODELL_UNGUELTIG", "Ein Schichtmodell ist ungültig. Es wurde nichts geändert.", { grund: modellFehler.code });

    let zuSchreiben = zusammenfuehren(angeglichen, { ...sicht, mandanten: [neuM] }, sitzung, { fachpruefung: "aussen" });
    if (!zuSchreiben || zuSchreiben.verweigert) {
      await protokolliere("abgewiesen", `Zusammenführen verweigert${zuSchreiben && typeof zuSchreiben.code === "string" ? ` (${zuSchreiben.code})` : ""}`);
      return nein(403, "KEINE_BERECHTIGUNG", "Diese Übernahme ist mit deiner Rolle oder dem heutigen Stand nicht zulässig. Es wurde nichts geändert.",
        zuSchreiben && typeof zuSchreiben.code === "string" ? { grund: zuSchreiben.code } : {});
    }
    const offen = fachpruefungOffen(zuSchreiben);
    if (offen) {
      const fach = await fachpruefungUebermittlungAsync(offen.alt, offen.neu, undefined, { imBereich: offen.imBereich });
      if (fach && (fach.zeitbudget || fach.sperre || fach.warnungen))
        return nein(409, "FACHPRUEFUNG", "Die Übernahme löst Prüfbefunde aus und wurde nicht ausgeführt. Es wurde nichts geändert.");
    }
    zuSchreiben = personenAngleichen(uebergabenAngleichen(zuSchreiben));
    const altM = eigenerMandant(angeglichen, sitzung);
    const nachM = (zuSchreiben.mandanten || []).find((x) => x && String(x.id) === vorgang.besitz.mandantId);
    const abweichung = nachM ? nurGeplantSchicht(altM, nachM, mo.plan, neueModellIds) : "Betrieb";
    if (abweichung) {
      await protokolliere("abgewiesen", "Änderung außerhalb des Plans");
      return nein(500, "INTERNE_PRUEFUNG", "Die Übernahme wurde aus Sicherheitsgründen nicht ausgeführt. Es wurde nichts geändert.");
    }
    if (modellKuerzungFehlerBestand(zuSchreiben, jetzt.bestand)) return nein(422, "MODELL_UNGUELTIG", "Ein Schichtmodell ist ungültig. Es wurde nichts geändert.");
    /* W189 (F31, Opus-Korrektur): dieselbe Archivprüfung wie PUT /api/bestand — ein importiertes Modell nimmt keine archivierte
       Dienstart auf. Die Absage nennt keine Modellnamen (Datenschutz des Imports): nur Code und allgemeiner Text. */
    const heuteA = heuteBerlin();
    const archiv = archivFehler(zuSchreiben, jetzt.bestand, heuteA, { modelleMit: (/** @type {any} */ x, /** @type {any} */ id) => modelleMitDienstartBetrieb(x, id, heuteA) });
    if (archiv) {
      await protokolliere("abgewiesen", "Archivierte Dienstart");
      return nein(409, archiv.code, "Ein Schichtmodell nennt eine archivierte Dienstart. Es wurde nichts geändert.");
    }
    if (bestandStandorteFehler(jetzt.bestand, zuSchreiben) || bestandDienstartOrtFehler(jetzt.bestand, zuSchreiben) || bestandEinsatzortAmFehler(jetzt.bestand, zuSchreiben))
      return nein(422, "STANDORT_UNGUELTIG", "Eine Standortangabe ist ungültig. Es wurde nichts geändert.");
    /* E-3: betriebliche Arbeitszeitgrenzen (unverändert blockiert nie; die Übernahme ändert sie nicht). */
    if (bestandGrenzenFehler(jetzt.bestand, zuSchreiben)) return nein(422, GRENZE_UNGUELTIG_CODE, "Eine betriebliche Grenze ist ohne gültige Grundlage oder über dem Gesetz. Es wurde nichts geändert.");
    const form = pruefeGestalt(zuSchreiben, { vorher: jetzt.bestand });
    if (!form.ok) return nein(422, "GESTALT", "Der neue Stand wäre unvollständig. Es wurde nichts geändert.");

    let erg;
    try {
      erg = await bestandSchreiben(store, raum, zuSchreiben, { erwarteterStand: jetzt.stand, durch: "Import" });
    } catch {
      const lage = await nachpruefen(store, raum, vorgang.besitz.mandantId, neueModellIds, neueZuordnungen);
      if (lage !== "festgeschrieben") {
        await protokolliere("fehler", `Schreiben fehlgeschlagen (${lage})`);
        if (lage === "nicht") return nein(503, "SCHREIBEN_FEHLGESCHLAGEN", "Die Übernahme ist fehlgeschlagen. Es wurde nichts geändert. Bitte erneut versuchen.");
        return nein(500, "SCHREIBEN_UNKLAR", "Die Übernahme ist fehlgeschlagen. Bitte die Schichtmodelle prüfen, bevor erneut übernommen wird.");
      }
      erg = { ok: true, stand: null };
    }
    if (!erg.ok) return nein(409, "KONFLIKT", "Jemand anderes hat inzwischen gespeichert. Bitte die Vorschau neu erstellen. Es wurde nichts geändert.");
    const zaehler = planFristZaehler({ ...mo.zaehler }, erg);   // X2: wegen der Plandatenfrist nicht übernommen
    const zeit = new Date().toISOString();
    await store.setJSON(sErl, { zeit, person: sitzung.person ?? null, zaehler }).catch(() => {});
    return { ok: true, zaehler, stand: erg.stand, zeit, protokollZeilen: schichtzuordnungProtokollZeilen(jetzt.bestand, zuSchreiben) };
  });
}

/** Zeitraum prüfen (JJJJ-MM-TT, von ≤ bis). */
export const zeitraumGueltig = (von, bis) => gueltigesDatum(von) && gueltigesDatum(bis) && von <= bis;
