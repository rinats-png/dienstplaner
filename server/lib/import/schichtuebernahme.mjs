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
  historischeSperre, modellVerzeichnis, modellDienstAm, freigegebeneMonate, plusTage, gueltigesDatum, modellKuerzungFehlerBestand,
  schichtzuordnungProtokollZeilen, modelleMitDienstartBetrieb } from "../schichtzuordnung.mjs";
import { abgeschlosseneMonate } from "../monatsabschluss.mjs";
import { archivFehler } from "../dienstart-archiv.mjs";
import { heuteBerlin } from "../zeiterfassung.mjs";
import { erledigtSchluessel, ERLEDIGT_FRIST_MS } from "./uebernahme.mjs";
import { grenzenAus } from "./schichtpruefung.mjs";
import { ausrollen, FREI } from "./schichtmodelle.mjs";
import { between } from "../regelwerk.mjs";
import { pruefen } from "../engine/befunde.mjs";
import { planVerbessern, verbesserungNachrechnen, verbesserungAnwenden, VERBESSERN_NICHT_BEWERTET, ergebnisArtVon } from "../engine/planer-verbessern.mjs";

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
  const schutz = geschuetzteStellen(mandant, von, bis);
  /* Zuordnungen vorab auf geschützte Tausche/Abwesenheiten prüfen (auch wenn ein Arbeitszeitbefund vorliegt). */
  const gueltigJePerson = new Map();
  for (const z of zeilen) {
    if (z.fehler.length || !z.personId || !z.werte.beginn) continue;
    const l = gueltigJePerson.get(z.personId);
    if (l) l.push(z); else gueltigJePerson.set(z.personId, [z]);
  }
  for (const [pid, l] of gueltigJePerson) {
    l.sort((a, b) => (a.werte.beginn < b.werte.beginn ? -1 : a.werte.beginn > b.werte.beginn ? 1 : a.datensatz - b.datensatz));
    for (let i = 0; i < l.length; i++) {
      const z = l[i];
      const start = z.werte.beginn;
      const ende = i + 1 < l.length ? plusTage(l[i + 1].werte.beginn, -1) : bis;
      const sk = ende >= start ? schutzKonfliktFuerPerson(schutz, pid, start, ende) : null;
      if (sk && !z.konflikte.some((k) => k.art === sk)) z.konflikte.push({ art: sk });
    }
  }
  for (const z of zeilen) {
    if (!z.fehler.length && z.konflikte.some((k) => k.art === "geschuetzt-tausch" || k.art === "geschuetzt-abwesenheit")) {
      z.erlaubt = ["ueberspringen", "klaeren"];
      z.vorgabe = "klaeren";
      z.wahl = "klaeren";
    }
  }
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
    const hatGespeichert = Array.isArray(p[ZUORDNUNG_FELD]) && p[ZUORDNUNG_FELD].length > 0;
    const gespeichert = hatGespeichert ? p[ZUORDNUNG_FELD].filter(istObjekt)
      : [{ neu: "bisher", modellId: BETRIEB_MODELL, gueltigAb: null, gueltigBis: null }];
    let davorGeaendert = false;
    const davor = gespeichert.filter((z) => z.gueltigAb === null || z.gueltigAb < erster)
      .map((z) => {
        if (z.gueltigBis === null || z.gueltigBis >= erster) {
          davorGeaendert = true;
          return { ...z, gueltigBis: plusTage(erster, -1) };
        }
        return z;
      });
    const tailVorhanden = hatGespeichert ? gespeichert.filter((z) => z.gueltigAb !== null && z.gueltigAb >= erster) : [];
    const genutztTail = new Set();
    const kette = l.map((z, i) => {
      const modellId = modellIdVon(z.werte.modell);
      const istVorhandenesModell = Boolean(genutzt.get(z.werte.modell)?.vorhandenId);
      const gueltigBis = i + 1 < l.length ? plusTage(l[i + 1].werte.beginn, -1) : null;
      const versatz = z.werte.versatz;
      const match = istVorhandenesModell ? tailVorhanden.find((t, idx) => !genutztTail.has(idx)
        && String(t.modellId) === String(modellId)
        && t.gueltigAb === z.werte.beginn
        && (t.gueltigBis ?? null) === (gueltigBis ?? null)
        && (t.versatz ?? 0) === (versatz ?? 0)
        && (genutztTail.add(idx), true)) : null;
      if (match) return { gespeichert: match, unveraendert: true, datensatz: z.datensatz };
      return { neu: "zuordnung", datensatz: z.datensatz, modellName: z.werte.modell, modellId,
        gueltigAb: z.werte.beginn, gueltigBis, versatz };
    });
    const alleUnveraendert = !davorGeaendert && kette.length === tailVorhanden.length && kette.every((z) => z.unveraendert === true);
    /* Prüfliste: Platzhalter-Kennungen für neue Einträge. */
    const probe = [...davor, ...kette].map((z, i) => {
      if (z.gespeichert) {
        const { geaendertAm: _a, geaendertVon: _w, version: _v, ...rest } = z.gespeichert;
        return rest;
      }
      const { neu, datensatz: _d, modellName: _n, unveraendert: _u, geaendertAm: _a, geaendertVon: _w, version: _v, ...rest } = z;
      return neu ? { ...rest, id: `probe-${i}` } : rest;
    });
    const f = pruefeZuordnungen(probe, verz);
    const neuP = { ...p, [ZUORDNUNG_FELD]: probe };
    const sperre = f ? null : historischeSperre(mandant, geaenderteZeitraeume(mandant, p, probeM, neuP), heute);
    return { davor, kette, alleUnveraendert, unveraendertAnzahl: kette.filter((z) => z.unveraendert === true).length, fehler: f || sperre };
  };
  let ketten = new Map();
  let unveraendertGesamt = 0;
  for (let runde = 0; runde < 2; runde++) {
    ketten = new Map();
    unveraendertGesamt = 0;
    let neuGesetzt = false;
    for (const [pid, l] of jePerson()) {
      const k = kettePlanen(pid, l);
      if (k.fehler) {
        const art = ["RUECKWIRKEND", "MONAT_ABGESCHLOSSEN", "MONAT_FREIGEGEBEN"].includes(k.fehler.code) ? "rueckwirkend" : "zuordnung-ungueltig";
        if (l.some((z) => z.ausdruecklich))
          return nein(422, "ZUORDNUNG_UNZULAESSIG", `Die Zuordnungen einer Person lassen sich so nicht übernehmen (${art === "rueckwirkend" ? "rückwirkend oder in einem abgeschlossenen/freigegebenen Monat" : "ungültig oder überschneidend"}). Es wurde nichts geändert.`,
            { datensaetze: l.map((z) => z.datensatz).slice(0, 50), grund: k.fehler.code });
        for (const z of l) { z.konflikte.push({ art }); z.erlaubt = ["ueberspringen", "klaeren"]; z.vorgabe = "klaeren"; z.wahl = "klaeren"; }
        neuGesetzt = true;
        continue;
      }
      /* Genehmigte Tausche und aktive/genehmigte Abwesenheiten im Importbereich nie still überschreiben. */
      const geschuetztZeilen = [];
      for (let i = 0; i < l.length; i++) {
        const z = l[i];
        const start = z.werte.beginn;
        const ende = i + 1 < l.length ? plusTage(l[i + 1].werte.beginn, -1) : bis;
        const sk = ende >= start ? schutzKonfliktFuerPerson(schutz, pid, start, ende) : null;
        if (sk) geschuetztZeilen.push({ z, sk });
      }
      if (geschuetztZeilen.length) {
        if (geschuetztZeilen.some(({ z }) => z.ausdruecklich))
          return nein(422, "ENTSCHEIDUNG_UNZULAESSIG", "Eine Zuordnung berührt eine geschützte Abwesenheit oder einen genehmigten Tausch. Es wurde nichts geändert.",
            { datensaetze: geschuetztZeilen.map(({ z }) => z.datensatz).slice(0, 50) });
        for (const { z, sk } of geschuetztZeilen) {
          z.konflikte.push({ art: sk });
          z.erlaubt = ["ueberspringen", "klaeren"];
          z.vorgabe = "klaeren";
          z.wahl = "klaeren";
        }
        neuGesetzt = true;
        continue;
      }
      unveraendertGesamt += k.unveraendertAnzahl;
      if (!k.alleUnveraendert) ketten.set(pid, k);
    }
    if (!neuGesetzt) break;
  }

  /* ---------------- Plan, Hash, Anzeige ---------------- */
  const plan = {
    neueModelle: neueModelle.map((m) => ({ nr: m.nr, name: m.name, tage: m.tage })),
    personen: [...ketten.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([personId, k]) => ({ personId,
      liste: [...k.davor.map((z) => (z.neu ? { neu: "bisher", modellId: z.modellId, gueltigAb: z.gueltigAb, gueltigBis: z.gueltigBis } : { gespeichert: z })),
        ...k.kette.map((z) => (z.gespeichert
          ? { gespeichert: z.gespeichert }
          : { neu: "zuordnung", datensatz: z.datensatz,
              modell: genutzt.get(z.modellName).vorhandenId ? { id: genutzt.get(z.modellName).vorhandenId } : { nr: genutzt.get(z.modellName).nr },
              gueltigAb: z.gueltigAb, gueltigBis: z.gueltigBis, versatz: z.versatz }))] })),
  };
  const zaehler = {
    modelleNeu: plan.neueModelle.length, modelleVorhanden: modelle.filter((m) => m.vorhandenId && m.wahl === "uebernehmen").length,
    modelleUebersprungen: modelle.filter((m) => m.wahl !== "uebernehmen").length,
    zuordnungenNeu: plan.personen.reduce((s, p) => s + p.liste.filter((z) => z.neu === "zuordnung").length, 0),
    zuordnungenUnveraendert: unveraendertGesamt,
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
  /* Reimport-Hash durchreichen, damit import.mjs (bestaetigung nur bei bereit) an schichtUebernehmen
     weiterleitet (409 DATEI_BEREITS_UEBERNOMMEN bzw. 422 NICHTS_ZU_UEBERNEHMEN; 0 Dubletten/Schreibvorgaenge). */
  return { ok: true, plan, anzeige, zaehler, hash, bereit: zaehler.modelleNeu + zaehler.zuordnungenNeu + zaehler.zuordnungenUnveraendert > 0 };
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

/** Zuordnung aller Befundarten aus engine/befunde.mjs zu fachlichen Konfliktkategorien (keine zweite Regelmaschine). */
export const ALTPLAN_BEFUND_KATEGORIEN = Object.freeze({
  besetzung: "besetzung",
  fachkraft: "besetzung",
  aufgabe: "besetzung",
  qualifikation: "qualifikation",
  nachweis: "qualifikation",
  sperre: "qualifikation",
  ueberlappung: "ueberlappung",
  ruhezeit: "arbeitszeit",
  ersatzruhe: "arbeitszeit",
  sonntagsfrei: "arbeitszeit",
  schutz: "arbeitszeit",
  pause: "arbeitszeit",
  tagesgrenze: "arbeitszeit",
  abwesend: "abwesenheit",
  urlaub: "abwesenheit",
  folge: "schichtfolge",
  nachtfolge: "schichtfolge",
  geteilt: "schichtfolge",
  bereitschaft: "schichtfolge",
  arbeitszeitverteilung: "verteilung_belastung",
  vorsorge: "verteilung_belastung",
  einschraenkung: "verteilung_belastung",
  istdaten: "verteilung_belastung",
  entgelt: "vertragsdaten_regeln",
  regelsatz: "vertragsdaten_regeln",
});

export const befundKategorie = (art) => ALTPLAN_BEFUND_KATEGORIEN[String(art || "")] || "sonstiges";

const ABWESENHEIT_INAKTIV = new Set(["abgelehnt", "storniert", "zurueckgezogen", "offen"]);
const schneidetSpanne = (aVon, aBis, von, bis) => aVon <= bis && aBis >= von;
const monatSpanne = (ym) => {
  const j = Number(ym.slice(0, 4)), mo = Number(ym.slice(5, 7));
  const letzter = new Date(Date.UTC(j, mo, 0)).getUTCDate();
  return { von: `${ym}-01`, bis: `${ym}-${String(letzter).padStart(2, "0")}` };
};
const veroeffentlichteMonateAus = (m) => {
  const v = m && istObjekt(m.veroeffentlichung) ? m.veroeffentlichung : {};
  return Object.keys(v).filter((k) => /^\d{4}-(0[1-9]|1[0-2])$/.test(k) && istObjekt(v[k])).sort();
};

/** Geschuetzte Monate, Abwesenheiten und genehmigte Tausche im Zeitraum [von, bis]. Rein. */
export function geschuetzteStellen(mandant, von, bis) {
  const m = istObjekt(mandant) ? mandant : {};
  const geschlossen = abgeschlosseneMonate(m).filter((ym) => {
    const sp = monatSpanne(ym);
    return schneidetSpanne(sp.von, sp.bis, von, bis);
  });
  const veroeff = [...new Set([...freigegebeneMonate(m), ...veroeffentlichteMonateAus(m)])].sort().filter((ym) => {
    const sp = monatSpanne(ym);
    return schneidetSpanne(sp.von, sp.bis, von, bis);
  });
  const abwesenheiten = new Map();
  let abwAnzahl = 0;
  for (const a of Array.isArray(m.abwesenheiten) ? m.abwesenheiten : []) {
    if (!istObjekt(a) || a.personId === undefined || a.personId === null) continue;
    if (typeof a.status === "string" && ABWESENHEIT_INAKTIV.has(a.status)) continue;
    if (!gueltigesDatum(a.von) || !gueltigesDatum(a.bis) || a.bis < a.von) continue;
    if (!schneidetSpanne(a.von, a.bis, von, bis)) continue;
    const pid = String(a.personId);
    const l = abwesenheiten.get(pid) || [];
    l.push({ von: a.von < von ? von : a.von, bis: a.bis > bis ? bis : a.bis });
    abwesenheiten.set(pid, l);
    abwAnzahl += 1;
  }
  const genehmigteTausche = new Map();
  let tauschAnzahl = 0;
  for (const a of Array.isArray(m.anfragen) ? m.anfragen : []) {
    if (!istObjekt(a) || a.typ !== "tausch" || a.status !== "genehmigt") continue;
    const tVon = gueltigesDatum(a.datum) ? a.datum : (gueltigesDatum(a.von) ? a.von : null);
    const tBis = gueltigesDatum(a.datum) ? a.datum : (gueltigesDatum(a.bis) ? a.bis : tVon);
    const extraTage = [a.zielDatum, a.gegenDatum].filter(gueltigesDatum).filter((d) => d >= von && d <= bis);
    const spannen = [];
    if (tVon && tBis && tBis >= tVon && schneidetSpanne(tVon, tBis, von, bis)) {
      spannen.push([tVon < von ? von : tVon, tBis > bis ? bis : tBis]);
    }
    for (const d of extraTage) spannen.push([d, d]);
    if (!spannen.length) continue;
    const betroffene = [a.personId, a.partnerId].filter((x) => x !== undefined && x !== null && x !== "").map(String);
    if (!betroffene.length) continue;
    tauschAnzahl += 1;
    for (const pid of betroffene) {
      let s = genehmigteTausche.get(pid);
      if (!s) { s = new Set(); genehmigteTausche.set(pid, s); }
      for (const [start, ende] of spannen) {
        for (let d = start; d <= ende; d = plusTage(d, 1)) s.add(d);
      }
    }
  }
  return {
    abgeschlosseneMonate: geschlossen,
    veroeffentlichteMonate: veroeff,
    abwesenheiten,
    genehmigteTausche,
    zaehler: {
      abgeschlosseneMonate: geschlossen.length,
      veroeffentlichteMonate: veroeff.length,
      geschuetzteAbwesenheiten: abwAnzahl,
      geschuetzteTausche: tauschAnzahl,
    },
  };
}

/** Prueft, ob ein Zeitraum fuer eine Person auf einen genehmigten Tausch oder eine genehmigte Abwesenheit trifft. */
export function schutzKonfliktFuerPerson(schutz, personId, start, ende) {
  const pid = String(personId);
  const tSet = schutz.genehmigteTausche.get(pid);
  if (tSet) for (const d of tSet) if (d >= start && d <= ende) return "geschuetzt-tausch";
  const aListe = schutz.abwesenheiten.get(pid);
  if (aListe) for (const a of aListe) if (schneidetSpanne(a.von, a.bis, start, ende)) return "geschuetzt-abwesenheit";
  return null;
}

const schutzGrundDatum = (schutz, personId, datum) => {
  const ym = datum.slice(0, 7);
  if (schutz.abgeschlosseneMonate.includes(ym)) return "abgeschlossen";
  if (schutz.veroeffentlichteMonate.includes(ym)) return "veroeffentlicht";
  const pid = String(personId);
  if (schutz.genehmigteTausche.get(pid)?.has(datum)) return "tausch";
  if ((schutz.abwesenheiten.get(pid) || []).some((a) => a.von <= datum && a.bis >= datum)) return "abwesenheit";
  return null;
};

/** Pruefkopie des echten Betriebs (inkl. Sollbesetzung, Qualifikationen, Abwesenheiten) mit expliziten Schichtaenderungen. */
export function entwurfKopieMitAbweichungen(mandant, schichtAenderungen = []) {
  const kopie = structuredClone(mandant);
  if (!istObjekt(kopie.abweichungen)) kopie.abweichungen = {};
  for (const s of schichtAenderungen) {
    kopie.abweichungen[`${s.personId}|${s.datum}`] = s.dienstId === null ? FREI : s.dienstId;
  }
  return kopie;
}

const bestehenderDienst = (mandant, personObj, datum) => {
  const abw = istObjekt(mandant?.abweichungen) ? mandant.abweichungen : {};
  const k = `${personObj.id}|${datum}`;
  if (Object.prototype.hasOwnProperty.call(abw, k)) {
    const v = abw[k];
    return v === FREI || v === "" || v === null || v === undefined ? null : String(v);
  }
  if (Array.isArray(mandant?.[MODELLE_FELD]) && Array.isArray(personObj?.[ZUORDNUNG_FELD]) && personObj[ZUORDNUNG_FELD].length) {
    const d = modellDienstAm(mandant, personObj, datum);
    return d === FREI || d === null || d === undefined ? null : String(d);
  }
  return null;
};

const befundSignatur = (b) => `${b.art}|${b.datum}|${b.personId ?? ""}|${b.ref ?? ""}`;
const befundAnonym = (b, istNeu, geschuetzt = false) => ({
  art: String(b.art),
  kategorie: befundKategorie(b.art),
  schwere: b.schwere ?? null,
  datum: typeof b.datum === "string" ? b.datum : null,
  quelle: "altplan",
  ...(typeof istNeu === "boolean" ? { istNeu, imBestand: !istNeu } : {}),
  ...(geschuetzt ? { geschuetzt: true } : {}),
});

const STANDARD_REGEL_FELDER = Object.freeze(["ruhezeit", "maxFolge", "maxNachtFolge"]);

/** Ermittelt fehlende Grundlagen (Sollbesetzung, Qualifikationssoll, Vertragsdaten, Regeln, Kosten). */
export function nichtBeurteilbarAus(mandant, hinweise = []) {
  const aus = [];
  const dienstarten = (Array.isArray(mandant?.dienstarten) ? mandant.dienstarten : []).filter(istObjekt);
  const hatMindest = dienstarten.some((d) => istObjekt(d.mindest)
    && ["mo_do", "fr", "sa", "so"].some((k) => typeof d.mindest[k] === "number" && d.mindest[k] > 0));
  if (!hatMindest) {
    aus.push({ bereich: "sollbesetzung", status: "nicht beurteilbar",
      grund: "keine mindestbesetzung bei den dienstarten hinterlegt" });
  }
  const hatQualSoll = dienstarten.some((d) => istObjekt(d.mindestQual)
    && Object.values(d.mindestQual).some((v) => typeof v === "number" && v > 0));
  if (!hatQualSoll) {
    aus.push({ bereich: "qualifikationssoll", status: "nicht beurteilbar",
      grund: "keine qualifikationsvorgabe bei den dienstarten hinterlegt" });
  }
  const aktivePersonen = (Array.isArray(mandant?.personen) ? mandant.personen : [])
    .filter((p) => istObjekt(p) && p.status !== "gesperrt");
  if (aktivePersonen.some((p) => !(typeof p.wochenstunden === "number" && Number.isFinite(p.wochenstunden) && p.wochenstunden > 0))) {
    aus.push({ bereich: "vertragsdaten", status: "nicht beurteilbar",
      grund: "mindestens eine person ohne gueltige sollzeit" });
  }
  const fehlendeAusHinweisen = (Array.isArray(hinweise) ? hinweise : [])
    .filter((h) => h && h.art === "grundwert-verwendet" && h.feld).map((h) => String(h.feld));
  const einstellungen = istObjekt(mandant?.einstellungen) ? mandant.einstellungen : {};
  const fehlendeDirekt = fehlendeAusHinweisen.length
    ? []
    : STANDARD_REGEL_FELDER.filter((k) => !(typeof einstellungen[k] === "number" && Number.isFinite(einstellungen[k]) && einstellungen[k] > 0));
  const fehlendeRegeln = [...new Set([...fehlendeAusHinweisen, ...fehlendeDirekt])];
  if (fehlendeRegeln.length) {
    aus.push({ bereich: "arbeitszeitregeln", status: "nicht beurteilbar",
      grund: `fehlende betriebsregeln (${fehlendeRegeln.join(", ")}); pruefung nutzt standardwerte` });
  }
  const hatKosten = (Array.isArray(mandant?.lohnarten) && mandant.lohnarten.length > 0)
    || (istObjekt(mandant?.kostenSaetze) && Object.keys(mandant.kostenSaetze).length > 0);
  if (!hatKosten) {
    aus.push({ bereich: "kosten_und_zuschlaege", status: "nicht beurteilbar",
      grund: "keine kosten- oder tarifsatze hinterlegt; keine ersparnis schaetzbar" });
  }
  aus.push({ bereich: "rechtskonformitaet", status: "nicht beurteilbar",
    grund: "keine pauschale rechtszusage; automatisierte befunde ersetzen keine fachliche pruefung" });
  return aus;
}

/**
 * Vollstaendige, strikt getrennte Altplan-Analyse (rein, anonymisiert, ohne zweite Regelmaschine):
 *   1. `lesefehler`: Lese-/Format-/Zuordnungsfehler und ungeklaerte Mehrdeutigkeiten
 *   2. `altplanKonflikte`: saemtliche echten Konflikte im importierten Plan (bestehende UND neue!)
 *   3. `abweichungen`: Unterschiede zum aktuellen/veroeffentlichten Plan (leere/ungelesene Bereiche loeschen nie!)
 *   4. `nichtBeurteilbar`: fehlende Soll-, Vertrags-, Regel- oder Kostendaten mit Begruendung
 *   5. `schutz`: Zusammenfassung geschuetzter Monate, Abwesenheiten und genehmigter Tausche
 */
export function altplanVollAnalyse({ mandant, pruefung, von, bis, grenzen }) {
  const g = grenzenAus(grenzen);
  const schutz = geschuetzteStellen(mandant, von, bis);
  const lesefehler = [];
  const modelleNachName = new Map();
  for (let i = 0; i < (pruefung.modelle || []).length; i++) {
    const mo = pruefung.modelle[i];
    modelleNachName.set(mo.name, mo);
    if (!mo.pruefbar) lesefehler.push({ ebene: "modell", nr: i + 1, art: "modell-mit-konflikt" });
  }
  const nutzbarNachPerson = new Map();
  for (const z of pruefung.zuordnungen || []) {
    if (Array.isArray(z.fehler) && z.fehler.length) {
      for (const f of z.fehler) lesefehler.push({ ebene: "zuordnung", datensatz: z.datensatz, art: "fehler", grund: String(f) });
      continue;
    }
    const blockKonflikte = (z.konflikte || []).filter((k) => k && k.art);
    if (blockKonflikte.length) {
      for (const k of blockKonflikte) lesefehler.push({ ebene: "zuordnung", datensatz: z.datensatz, art: String(k.art) });
      continue;
    }
    if (!z.personId || !z.werte?.beginn || !z.werte?.modell || z.werte.beginn < von || z.werte.beginn > bis) continue;
    const mo = modelleNachName.get(z.werte.modell);
    if (!mo || !mo.pruefbar) continue;
    const l = nutzbarNachPerson.get(z.personId) || [];
    l.push({ z, mo });
    nutzbarNachPerson.set(z.personId, l);
  }

  const personenNachId = new Map((Array.isArray(mandant?.personen) ? mandant.personen : [])
    .filter(istObjekt).map((p) => [String(p.id), p]));
  const ausgerollt = [];
  const abgedeckt = new Set();
  const abweichungen = [];
  const abwZaehler = { neu: 0, geaendert: 0, entfaellt: 0, gleich: 0, geschuetzt: 0, ausgelassen: 0, geloeschtAusLeer: 0, gegenVeroeffentlicht: 0, gegenAktuell: 0 };
  for (const [pid, liste] of [...nutzbarNachPerson.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const pObj = personenNachId.get(pid);
    if (!pObj) continue;
    liste.sort((a, b) => (a.z.werte.beginn < b.z.werte.beginn ? -1 : a.z.werte.beginn > b.z.werte.beginn ? 1 : a.z.datensatz - b.z.datensatz));
    liste.forEach((eintrag, i) => {
      const ende = liste[i + 1] ? liste[i + 1].z.werte.beginn : null;
      for (const s of ausrollen({ modell: eintrag.mo, beginn: eintrag.z.werte.beginn, versatz: eintrag.z.werte.versatz,
        von, bis, ende, dienstarten: mandant.dienstarten })) {
        ausgerollt.push({ personId: pid, datum: s.datum, dienstId: s.dienstId });
        abgedeckt.add(`${pid}|${s.datum}`);
        const vorher = bestehenderDienst(mandant, pObj, s.datum);
        const nachher = s.dienstId === null ? null : String(s.dienstId);
        if (vorher === nachher) { abwZaehler.gleich += 1; continue; }
        const ym = s.datum.slice(0, 7);
        const istVeroeff = schutz.veroeffentlichteMonate.includes(ym) || schutz.abgeschlosseneMonate.includes(ym);
        if (istVeroeff) abwZaehler.gegenVeroeffentlicht += 1;
        else abwZaehler.gegenAktuell += 1;
        const sg = schutzGrundDatum(schutz, pid, s.datum);
        if (sg) {
          abwZaehler.geschuetzt += 1;
          abweichungen.push({ datensatz: eintrag.z.datensatz, datum: s.datum, status: "geschuetzt",
            geschuetztGrund: sg, vorher, nachher });
          continue;
        }
        const status = vorher === null ? "neu" : (nachher === null ? "entfaellt" : "geaendert");
        abwZaehler[status] += 1;
        abweichungen.push({ datensatz: eintrag.z.datensatz, datum: s.datum, status, geschuetztGrund: null, vorher, nachher });
      }
    });
  }

  /* Auslassungen: bestehende Dienste im Zeitraum ohne lesbare Importzeile bleiben unberührt (nie gelöscht). */
  const ausgelassenePersonen = new Set();
  const auslassungenBeispiele = [];
  let auslassungenGeschuetzt = 0;
  for (const [pid, pObj] of [...personenNachId.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (pObj.status === "gesperrt") continue;
    for (let d = von; d <= bis; d = plusTage(d, 1)) {
      if (abgedeckt.has(`${pid}|${d}`)) continue;
      const vorher = bestehenderDienst(mandant, pObj, d);
      if (vorher === null) continue;
      abwZaehler.ausgelassen += 1;
      ausgelassenePersonen.add(pid);
      const sg = schutzGrundDatum(schutz, pid, d);
      if (sg) auslassungenGeschuetzt += 1;
      if (auslassungenBeispiele.length < 50) {
        auslassungenBeispiele.push({ datum: d, geschuetztGrund: sg, vorher });
      }
    }
  }

  const nichtBeurteilbar = nichtBeurteilbarAus(mandant, pruefung.hinweise);
  const tage = between(von, bis) + 1;
  const kosten = personenNachId.size * tage;
  let altplanKonflikte = [];
  let altplanKonflikteStatus = "ok";
  const altplanKonflikteZaehler = { gesamt: 0, bereitsImAltplan: 0, neu: 0, geloest: 0 };
  if (kosten > g.pruefTage) {
    altplanKonflikteStatus = "nicht beurteilbar";
    nichtBeurteilbar.push({ bereich: "altplanKonflikte", status: "nicht beurteilbar",
      grund: "pruefumfang ueberschreitet das zeitlimit fuer vollpruefung" });
  } else {
    const vorherBefunde = pruefen(structuredClone(mandant), von, bis);
    const vorherSigs = new Set(vorherBefunde.map(befundSignatur));
    const entwurfM = entwurfKopieMitAbweichungen(mandant, ausgerollt);
    const nachherBefunde = pruefen(entwurfM, von, bis);
    const nachherSigs = new Set(nachherBefunde.map(befundSignatur));
    altplanKonflikte = nachherBefunde.map((b) => {
      const istNeu = !vorherSigs.has(befundSignatur(b));
      const istGeschuetzt = b.personId !== null && b.personId !== undefined && typeof b.datum === "string"
        ? schutzGrundDatum(schutz, b.personId, b.datum) !== null : false;
      return befundAnonym(b, istNeu, istGeschuetzt);
    });
    altplanKonflikteZaehler.gesamt = altplanKonflikte.length;
    altplanKonflikteZaehler.neu = altplanKonflikte.filter((b) => b.istNeu === true).length;
    altplanKonflikteZaehler.bereitsImAltplan = altplanKonflikte.filter((b) => b.istNeu === false).length;
    altplanKonflikteZaehler.geloest = [...vorherSigs].filter((sig) => !nachherSigs.has(sig)).length;
  }

  const nachKategorie = {};
  for (const b of altplanKonflikte) nachKategorie[b.kategorie] = (nachKategorie[b.kategorie] || 0) + 1;
  return {
    lesefehler,
    altplanKonflikte,
    altplanKonflikteStatus,
    altplanKonflikteZaehler,
    altplanKonflikteNachKategorie: nachKategorie,
    abweichungen,
    abweichungenZaehler: abwZaehler,
    auslassungen: {
      anzahl: abwZaehler.ausgelassen,
      personenAnzahl: ausgelassenePersonen.size,
      geschuetztAnzahl: auslassungenGeschuetzt,
      beispiele: auslassungenBeispiele,
    },
    nichtBeurteilbar,
    schutz: schutz.zaehler,
    planStatus: "entwurf",
    veroeffentlichterPlanUnveraendert: true,
    hinweis: "drei getrennte klassen (lesefehler, konflikte im altplan, abweichungen); fehlende grundlagen sind als nicht beurteilbar markiert.",
  };
}

/** Prüft idempotente Duplikatfreiheit für Schichtmodelle und Zuordnungen (keine doppelten Einträge). */
export function duplikatPruefenSchicht(neuM) {
  const seenM = new Set();
  for (const m of (Array.isArray(neuM?.[MODELLE_FELD]) ? neuM[MODELLE_FELD] : []).filter(istObjekt)) {
    const k = `${namensSchluessel(m.name)}|${JSON.stringify(m.tage ?? null)}`;
    if (seenM.has(k)) return "Modell-Duplikat";
    seenM.add(k);
  }
  for (const p of (Array.isArray(neuM?.personen) ? neuM.personen : []).filter(istObjekt)) {
    const seenZ = new Set();
    for (const z of (Array.isArray(p[ZUORDNUNG_FELD]) ? p[ZUORDNUNG_FELD] : []).filter(istObjekt)) {
      const k = `${z.modellId ?? ""}|${z.gueltigAb ?? ""}|${z.gueltigBis ?? ""}|${z.versatz ?? 0}`;
      if (seenZ.has(k)) return "Zuordnungs-Duplikat";
      seenZ.add(k);
    }
  }
  return null;
}

const aenderungOhneWirkung = (x) => {
  const basis = { typ: x.typ, datum: x.datum, dienstId: x.dienstId, vonPersonId: x.vonPersonId, nachPersonId: x.nachPersonId, grund: x.grund };
  if (x.typ === "tauschen") return { ...basis, gegenDienstId: x.gegenDienstId };
  if (x.typ === "verschieben") return { ...basis, zielDatum: x.zielDatum };
  return basis;
};

const befundeZusammenfassen = (liste, wirkung = null) => {
  const nachKategorie = {};
  for (const b of liste) {
    const k = befundKategorie(b.art);
    nachKategorie[k] = (nachKategorie[k] || 0) + 1;
  }
  return { konflikteGesamt: liste.length, nachKategorie, wirkung };
};

/**
 * Separater Optimierungsvorschlag auf dem bestaetigten Entwurf (rein, speichert nichts).
 * Nutzt ausschliesslich planVerbessern, verbesserungNachrechnen und engine/befunde.mjs pruefen
 * — vorher und nachher mit identischen Regeln. Keine Namen, Personalnummern oder Modellnamen.
 */
export function schichtOptimierenVorschlag({ mandant, pruefung, plan, von, bis, heute, monat }) {
  const ym = monat !== undefined ? String(monat) : String(von || "").slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) {
    return nein(422, "ZEITRAUM_UNGUELTIG", "Der Monat für den Optimierungsvorschlag ist ungültig.");
  }
  const j = Number(ym.slice(0, 4)), moNr = Number(ym.slice(5, 7));
  const mStart = `${ym}-01`;
  const mEnde = `${ym}-${String(new Date(Date.UTC(j, moNr, 0)).getUTCDate()).padStart(2, "0")}`;
  const optVon = von && von > mStart ? von : mStart;
  const optBis = bis && bis < mEnde ? bis : mEnde;
  const nichtBeurteilbar = nichtBeurteilbarAus(mandant, pruefung?.hinweise || []);

  /* Nur bestaetigte/uebernehmbare Zuordnungen des Plans werden in den Entwurf ausgerollt. */
  const ausgerollt = [];
  const zByDs = new Map((pruefung?.zuordnungen || []).map((z) => [z.datensatz, z]));
  const mByName = new Map((pruefung?.modelle || []).map((mo) => [mo.name, mo]));
  for (const pPlan of (plan?.personen || [])) {
    for (const z of pPlan.liste || []) {
      if (z.neu !== "zuordnung") continue;
      const roh = zByDs.get(z.datensatz);
      const mo = roh && roh.werte ? mByName.get(roh.werte.modell) : null;
      if (!mo || !mo.pruefbar) continue;
      const ende = z.gueltigBis ? plusTage(z.gueltigBis, 1) : null;
      for (const s of ausrollen({ modell: mo, beginn: z.gueltigAb, versatz: z.versatz, von: mStart, bis: mEnde, ende, dienstarten: mandant.dienstarten })) {
        ausgerollt.push({ personId: pPlan.personId, datum: s.datum, dienstId: s.dienstId });
      }
    }
  }
  const entwurfM = entwurfKopieMitAbweichungen(mandant, ausgerollt);
  const vorherListe = optBis >= optVon ? pruefen(structuredClone(entwurfM), optVon, optBis) : [];
  const vorherBasis = befundeZusammenfassen(vorherListe, null);

  const optErg = planVerbessern(entwurfM, ym, { heute });
  if (!optErg || !optErg.ok) {
    return {
      ok: true,
      optimierung: {
        istVorschlag: true,
        gespeichert: false,
        monat: ym,
        status: "nicht-beurteilbar",
        grund: optErg && optErg.grund ? String(optErg.grund) : "fehler",
        vorher: vorherBasis,
        nachher: vorherBasis,
        aenderungenAnzahl: 0,
        aenderungen: [],
        nichtBewertet: [...VERBESSERN_NICHT_BEWERTET],
        nichtBeurteilbar,
        hinweis: "separater vorschlag auf dem entwurfsstand; vorher und nachher mit denselben regeln geprueft. nicht gespeichert.",
      },
    };
  }
  const rohAend = Array.isArray(optErg.aenderungen) ? optErg.aenderungen : [];
  if (!rohAend.length) {
    return {
      ok: true,
      optimierung: {
        istVorschlag: true,
        gespeichert: false,
        monat: ym,
        status: ergebnisArtVon(optErg),
        grund: null,
        vorher: vorherBasis,
        nachher: vorherBasis,
        aenderungenAnzahl: 0,
        aenderungen: [],
        nichtBewertet: [...VERBESSERN_NICHT_BEWERTET],
        nichtBeurteilbar,
        hinweis: "separater vorschlag auf dem entwurfsstand; vorher und nachher mit denselben regeln geprueft. nicht gespeichert.",
      },
    };
  }
  const auswahl = rohAend.map(aenderungOhneWirkung);
  const nr = verbesserungNachrechnen(entwurfM, ym, auswahl, { heute });
  if (!nr || !nr.ok) {
    return {
      ok: true,
      optimierung: {
        istVorschlag: true,
        gespeichert: false,
        monat: ym,
        status: "nicht-beurteilbar",
        grund: nr && nr.grund ? String(nr.grund) : "nachrechnung_fehlgeschlagen",
        vorher: vorherBasis,
        nachher: vorherBasis,
        aenderungenAnzahl: 0,
        aenderungen: [],
        nichtBewertet: [...VERBESSERN_NICHT_BEWERTET],
        nichtBeurteilbar,
        hinweis: "vorschlag konnte nicht mit denselben regeln nachgerechnet werden; keine verbesserung behauptet.",
      },
    };
  }
  const nachherM = { ...entwurfM, abweichungen: verbesserungAnwenden(entwurfM.abweichungen, auswahl) };
  const nachherListe = optBis >= optVon ? pruefen(nachherM, optVon, optBis) : [];
  return {
    ok: true,
    optimierung: {
      istVorschlag: true,
      gespeichert: false,
      monat: ym,
      status: ergebnisArtVon(optErg),
      grund: null,
      vorher: befundeZusammenfassen(vorherListe, nr.wirkung ? nr.wirkung.vorher : null),
      nachher: befundeZusammenfassen(nachherListe, nr.wirkung ? nr.wirkung.nachher : null),
      aenderungenAnzahl: auswahl.length,
      aenderungen: auswahl.slice(0, 50).map((x) => ({ typ: x.typ, datum: x.datum, dienstId: x.dienstId, grund: x.grund })),
      nichtBewertet: [...VERBESSERN_NICHT_BEWERTET],
      nichtBeurteilbar,
      hinweis: "separater vorschlag auf dem entwurfsstand; vorher und nachher mit denselben regeln geprueft. nicht gespeichert.",
    },
  };
}

/**
 * Die Übernahme. Läuft vollständig unter der Raumsperre. Grundlage ist die Momentaufnahme der Anfrage (Plan, Hash des
 * Betriebs, Dateihash), nie der Vorgang nach dem Warten auf die Sperre.
 * @param {{ store: any, sitzung: any, vorgang: any, bestaetigung: string, momentaufnahme: any, planRevision?: string|null,
 *   nurBestaetigt?: boolean, protokolliere: (a: string, z: string) => Promise<void> }} e
 */
export function schichtUebernehmen({ store, sitzung, vorgang, bestaetigung, momentaufnahme: mo, planRevision = null, nurBestaetigt = false, protokolliere }) {
  const raum = vorgang.besitz.raum;
  if (!mo || !mo.plan || typeof bestaetigung !== "string" || bestaetigung !== mo.hash)
    return Promise.resolve(nein(409, "VORSCHAU_VERALTET", "Die Übernahme braucht die Bestätigung der aktuellen Vorschau. Es wurde nichts geändert."));
  if (nurBestaetigt && mo.nurBestaetigt === false)
    return Promise.resolve(nein(422, "ENTSCHEIDUNG_UNZULAESSIG", "Es dürfen nur bestätigte Zuordnungen als Entwurf übernommen werden."));
  return unterRaumsperre(raum, async () => {
    const jetzt = await bestandLesenStreng(store, raum);
    if (planRevision !== null && planRevision !== undefined && String(planRevision) !== String(jetzt && jetzt.stand))
      return nein(409, "VORSCHAU_VERALTET", "Der Planstand hat sich seit dem letzten Lesen geändert. Bitte die Vorschau neu erstellen. Es wurde nichts geändert.");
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
    const abweichung = nachM ? (nurGeplantSchicht(altM, nachM, mo.plan, neueModellIds) || duplikatPruefenSchicht(nachM)) : "Betrieb";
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
    return { ok: true, zaehler, stand: erg.stand, zeit, entwurf: true, veroeffentlicht: false, planStatus: "entwurf",
      protokollZeilen: schichtzuordnungProtokollZeilen(jetzt.bestand, zuSchreiben) };
  });
}

/** Zeitraum prüfen (JJJJ-MM-TT, von ≤ bis). */
export const zeitraumGueltig = (von, bis) => gueltigesDatum(von) && gueltigesDatum(bis) && von <= bis;
