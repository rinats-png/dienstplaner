/* ==========================================================================
   IMP-6 Teil 2 — MEHRERE SCHICHTMODELLE JE PERSON (serverseitig, ohne Aktivierung)

   Betreiberentscheidung 2026-11-13 (verbindlich): Eine Person kann mehrere
   Schichtmodelle tragen. Jedes Modell hat eine eindeutige Kennung, jede
   Zuordnung einen Gültigkeitszeitraum; der Server prüft beides. Für jeden Tag
   ist das anzuwendende Modell eindeutig bestimmbar — oder die Antwort sagt
   ausdrücklich „keine“ bzw. „mehrdeutig“. Es gibt keinen stillen Vorrang
   (kein „das letzte gewinnt“, kein „das spätere gewinnt“).

   Datenmodell (additiv, keine Migration):
   - m.schichtmodelle = [{ id, name, tage: string[], geaendertAm, geaendertVon, version }]
     tage: je Zyklustag eine Dienstart-Kennung des Betriebs oder "-" (frei).
   - person.schichtmodellZuordnungen = [{ id, modellId, gueltigAb, gueltigBis, versatz?,
     geaendertAm, geaendertVon, version }]
     gueltigAb/gueltigBis: JJJJ-MM-TT, beide einschließlich; null = offen.
     Am Tag gueltigAb arbeitet die Person Zyklustag versatz + 1 (wie der Import, IMP-6 §Format).
   - Das bisherige EINE Modell des Betriebs (m.zyklus, m.anker, Versatz der
     Einheit) heißt hier BETRIEB_MODELL ("betrieb"). Fehlt das Feld an der
     Person oder ist die Liste leer, gilt es als implizite, unbefristete
     Zuordnung — Altbestand bleibt gültig und UNVERÄNDERT, nichts wird
     umgeschrieben (Rundweg ohne Änderung).

   Die Zuordnung wirkt nur hinter CENTRIC_SCHICHTMODELL_WIRKUNG auf die Planrechnung
   (fachpruefung.mjs, planDienst; Vorgabe aus) — das Einschalten ist eine eigene Entscheidung. Sie wird
   gespeichert, geprüft, gegen Rückwirkung geschützt und protokolliert, und
   die Importvorschau zeigt Modellwechsel an.

   Rein: keine Ablage, keine Uhr (heute wird übergeben). Kein node:-Modul —
   die Datei erreicht über rechte.mjs auch das Oberflächenbündel.
   ========================================================================== */
import { einheitAm, einheitDienst, imDienst, schichtmodellLageAm, schichtmodellStichtag, geschuetzteMonate, wirkungsbeginnBetrieb,
  imSchichtdienstAm } from "./fachpruefung.mjs";
import { abgeschlosseneMonate, monatText } from "./monatsabschluss.mjs";
import { BETRIEB_MODELL, ZUORDNUNG_FELD, MODELLE_FELD, gueltigesDatum, plusTage, modellVerzeichnis, IMPLIZIT, zuordnungenVon,
  anzuwendendesModell, modellLage, zwischen, FASSUNGEN_FELD, MONATSERSTER, fassungenVon } from "./schichtmodell-kern.mjs";
import { istTiefGefroren } from "./nachgeben.mjs";

const PERSONEN_OHNE_ZUORDNUNG = new WeakMap();
function personenOhneZuordnung(liste) {
  if (!Array.isArray(liste) || !istTiefGefroren(liste)) return false;
  const cached = PERSONEN_OHNE_ZUORDNUNG.get(liste);
  if (cached !== undefined) return cached;
  let sauber = true;
  const ids = new Set();
  for (let i = 0; i < liste.length; i++) {
    const p = liste[i];
    if (!istObjekt(p)) { sauber = false; break; }
    const key = String(p.id);
    if (ids.has(key)) { sauber = false; break; }
    ids.add(key);
    if (Object.prototype.hasOwnProperty.call(p, ZUORDNUNG_FELD)) { sauber = false; break; }
  }
  PERSONEN_OHNE_ZUORDNUNG.set(liste, sauber);
  return sauber;
}

/** Stabile Codes der inhaltlichen Absagen (403) des Schreibwegs: SCHICHTMODELL_<Code der Prüfung>, etwa
    SCHICHTMODELL_UEBERSCHNEIDUNG, SCHICHTMODELL_RUECKWIRKEND, SCHICHTMODELL_DIENSTART_VERWENDET. Die Oberfläche
    (src/speicher.js) erkennt die Absage am Präfix, nicht am Text (Folgepunkt 1 aus PR #423). */
export const SCHICHTMODELL_CODE_PRAEFIX = "SCHICHTMODELL_";
/** Der 403-Code zu einem Prüfcode (unbekannt oder leer: SCHICHTMODELL_ABGEWIESEN). @param {unknown} code */
export const schichtmodellAbsageCode = (code) => SCHICHTMODELL_CODE_PRAEFIX
  + (typeof code === "string" && /^[A-Z_]{1,40}$/.test(code) ? code : "ABGEWIESEN");

/* Kern (Kennungen, Datum, anzuwendendes Modell): server/lib/schichtmodell-kern.mjs — ausgelagert ohne Importe, damit die
   Planrechnung ihn ohne Importkreis liest (IMP-6 Planwirkung). Hier unverändert re-exportiert. */
export { BETRIEB_MODELL, ZUORDNUNG_FELD, MODELLE_FELD, gueltigesDatum, plusTage, modellVerzeichnis, IMPLIZIT, zuordnungenVon,
  anzuwendendesModell, FASSUNGEN_FELD };

/** Technische Grenzen (keine Geschäftsregel): gegen unsinnige oder teure Eingaben. */
export const SCHICHTMODELL_GRENZEN = Object.freeze({ modelle: 50, tage: 1000, nameLaenge: 80, zuordnungenJePerson: 50,
  kennungLaenge: 40, protokollZeilen: 50 });
/** Felder, die nur der Server setzt; mitgeschickt wirkungslos. */
export const SERVERFELDER = Object.freeze(["geaendertAm", "geaendertVon", "version"]);
const ZUORDNUNG_FELDER = Object.freeze(["id", "modellId", "gueltigAb", "gueltigBis", "versatz", ...SERVERFELDER]);
/** Übernahme-Stempel, die nur POST /api/dienstmodell/uebernehmen setzt (nicht über PUT /api/bestand fälschbar). */
const MODELL_UEBERNAHME_SERVERFELDER = Object.freeze(["vorschauHash", "uebernommenAm", "uebernommenVon"]);
const MODELL_FELDER_ERLAUBT = Object.freeze([
  "id", "name", "tage",
  "vorlageId", "gruppen", "versatzTage",
  "gueltigAb", "gueltigBis", "aktiv",
  ...MODELL_UEBERNAHME_SERVERFELDER,
  ...SERVERFELDER,
]);
const VORSCHAU_HASH_MUSTER = /^[0-9a-f]{16,64}$/;
const ISO_ZEITSTEMPEL = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?Z$/;
const MODELL_GRUPPEN_MAX = 100;

function gueltigerZeitstempel(s) {
  if (typeof s !== "string" || !ISO_ZEITSTEMPEL.test(s)) return false;
  if (!gueltigesDatum(s.slice(0, 10))) return false;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return false;
  const erwartet = s.includes(".")
    ? `${s.slice(0, 19)}.${s.slice(20, -1).padEnd(3, "0")}Z`
    : `${s.slice(0, 19)}.000Z`;
  return d.toISOString() === erwartet;
}

const KENNUNG = /^[A-Za-z0-9_-]{1,40}$/;
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const hat = (o, f) => !!o && Object.prototype.hasOwnProperty.call(o, f);
const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Der Dienst der Schichtfolge einer Person an einem Tag nach dem anzuwendenden Modell (ohne Abweichungen,
 * Abwesenheiten, Teilzeit — das bleibt der Planrechnung). Ohne eindeutiges Modell die Klärung, nie ein Dienst.
 * @returns {{ art: string } & Record<string, any>} art "dienst" (modellId, dienstId oder null = frei) oder die Klärung wie anzuwendendesModell
 */
export function modellDienstAm(m, p, datum) {
  const r = anzuwendendesModell(m, p, datum);
  if (r.art !== "modell") return r;
  if (r.quelle === "betrieb") {
    const eid = einheitAm(p, datum);
    return { art: "dienst", modellId: BETRIEB_MODELL, dienstId: eid ? einheitDienst(m, eid, datum) : null };
  }
  const { index, tage, ungueltig } = modellLage(m, /** @type {any} */ (r), datum);
  if (ungueltig) return { art: "ungueltig", grund: "fassung" };   // W83 P6 (4)
  const id = tage[index];
  return { art: "dienst", modellId: r.modellId, dienstId: id && id !== "-" ? id : null };
}

/* --------------------------------------------------------------------------
   PRÜFUNG EINER ZUORDNUNGSLISTE (blockiert statt aufzulösen)
   -------------------------------------------------------------------------- */

/**
 * Prüft die ganze Zuordnungsliste einer Person: Form, Kennungen, Modelle, Daten, Versatz, Überschneidung.
 * Eine leere Liste ist gültig (implizites Betriebsmodell). Lücken zwischen Zuordnungen und ein befristetes Ende sind gültig:
 * Der Zustand „kein Schichtmodell“ ist zulässig (Betreiberentscheidung 2026-11-14 Frage 5); an diesen Tagen liefert
 * anzuwendendesModell „keine“. Liefert den ersten Befund oder null.
 * @param {any} liste
 * @param {Map<string, any>} modelle Verzeichnis der Modelle des Betriebs (modellVerzeichnis)
 * @returns {null | { code: string, text: string }}
 */
export function pruefeZuordnungen(liste, modelle) {
  const G = SCHICHTMODELL_GRENZEN;
  const f = (code, text) => ({ code, text });
  if (!Array.isArray(liste)) return f("FORM", "Erwartet wird eine Liste von Zuordnungen.");
  if (liste.length > G.zuordnungenJePerson) return f("ZU_VIELE", `Höchstens ${G.zuordnungenJePerson} Zuordnungen je Person.`);
  const ids = new Set();
  for (const z of liste) {
    if (!istObjekt(z)) return f("FORM", "Eine Zuordnung ist kein Datensatz.");
    for (const k of Object.keys(z)) if (!ZUORDNUNG_FELDER.includes(k)) return f("FORM", `Unbekanntes Feld an einer Zuordnung.`);
    if (typeof z.id !== "string" || !KENNUNG.test(z.id)) return f("KENNUNG", "Jede Zuordnung braucht eine Kennung (Buchstaben, Ziffern, - und _, höchstens 40 Zeichen).");
    if (ids.has(z.id)) return f("DOPPELT", `Die Kennung ${z.id} kommt doppelt vor.`);
    ids.add(z.id);
    if (typeof z.modellId !== "string") return f("MODELL_UNBEKANNT", `Zuordnung ${z.id}: Schichtmodell fehlt.`);
    if (z.modellId !== BETRIEB_MODELL && !modelle.has(z.modellId)) return f("MODELL_UNBEKANNT", `Zuordnung ${z.id}: Das Schichtmodell ${kennung(z.modellId)} gibt es im Betrieb nicht.`);
    for (const k of ["gueltigAb", "gueltigBis"])
      if (!hat(z, k) || (z[k] !== null && !gueltigesDatum(z[k]))) return f("DATUM", `Zuordnung ${z.id}: ${k === "gueltigAb" ? "Gültig ab" : "Gültig bis"} ist kein gültiges Datum (JJJJ-MM-TT oder leer).`);
    if (z.gueltigAb !== null && z.gueltigBis !== null && z.gueltigBis < z.gueltigAb) return f("REIHENFOLGE", `Zuordnung ${z.id}: „Gültig bis“ liegt vor „Gültig ab“.`);
    if (z.modellId === BETRIEB_MODELL) {
      if (hat(z, "versatz") && z.versatz !== null) return f("VERSATZ", `Zuordnung ${z.id}: Beim Betriebsmodell kommt der Versatz aus der Einheit.`);
    } else {
      if (z.gueltigAb === null) return f("ANKER", `Zuordnung ${z.id}: Ein eigenes Schichtmodell braucht „Gültig ab“ (dort beginnt der Zyklus).`);
      const len = modelle.get(z.modellId).tage.length;
      if (hat(z, "versatz") && z.versatz !== null && (!Number.isInteger(z.versatz) || z.versatz < 0 || z.versatz >= len))
        return f("VERSATZ", `Zuordnung ${z.id}: Versatz muss eine ganze Zahl von 0 bis ${len - 1} sein.`);
    }
  }
  /* Überschneidung: nach Beginn geordnet (offen = ganz vorn). Nie still entscheiden. Eine Lücke ist zulässig (Frage 5). */
  const geordnet = [...liste].sort((a, b) => (a.gueltigAb === null ? -1 : b.gueltigAb === null ? 1 : a.gueltigAb < b.gueltigAb ? -1 : a.gueltigAb > b.gueltigAb ? 1 : 0));
  for (let i = 1; i < geordnet.length; i++) {
    const v = geordnet[i - 1], z = geordnet[i];
    if (v.gueltigBis === null || z.gueltigAb === null || z.gueltigAb <= v.gueltigBis)
      return f("UEBERSCHNEIDUNG", `Die Zuordnungen ${v.id} und ${z.id} überschneiden sich. Für jeden Tag darf höchstens ein Schichtmodell gelten — bitte die Zeiträume klären.`);
  }
  return null;
}

/**
 * Prüft die Modellliste des Betriebs: Form, Kennung (eindeutig, nicht "betrieb"), Name, Tage (Dienstarten des Betriebs).
 * @returns {null | { code: string, text: string }}
 */
export function pruefeModelle(liste, dienstarten) {
  const G = SCHICHTMODELL_GRENZEN;
  const f = (code, text) => ({ code, text });
  if (!Array.isArray(liste)) return f("FORM", "Schichtmodelle: erwartet wird eine Liste.");
  if (liste.length > G.modelle) return f("ZU_VIELE", `Höchstens ${G.modelle} Schichtmodelle je Betrieb.`);
  const bekannt = new Set((Array.isArray(dienstarten) ? dienstarten : []).filter(istObjekt).map((d) => String(d.id)));
  const ids = new Set();
  for (const x of liste) {
    if (!istObjekt(x)) return f("FORM", "Ein Schichtmodell ist kein Datensatz.");
    for (const k of Object.keys(x)) if (!MODELL_FELDER_ERLAUBT.includes(k)) return f("FORM", `Unbekanntes Feld an einem Schichtmodell.`);
    if (typeof x.id !== "string" || !KENNUNG.test(x.id)) return f("KENNUNG", "Jedes Schichtmodell braucht eine Kennung (Buchstaben, Ziffern, - und _, höchstens 40 Zeichen).");
    if (x.id === BETRIEB_MODELL) return f("KENNUNG", `Die Kennung ${BETRIEB_MODELL} ist für die bisherige Schichtfolge des Betriebs reserviert.`);
    if (ids.has(x.id)) return f("DOPPELT", `Die Kennung ${x.id} kommt doppelt vor.`);
    ids.add(x.id);
    if (typeof x.name !== "string" || !x.name.trim() || x.name.length > G.nameLaenge) return f("NAME", `Schichtmodell ${x.id}: Name fehlt oder ist länger als ${G.nameLaenge} Zeichen.`);
    if (!Array.isArray(x.tage) || !x.tage.length || x.tage.length > G.tage) return f("TAGE", `Schichtmodell ${x.id}: 1 bis ${G.tage} Zyklustage.`);
    for (const t of x.tage)
      if (typeof t !== "string" || (t !== "-" && !bekannt.has(t))) return f("DIENSTART", `Schichtmodell ${x.id}: Jeder Zyklustag ist eine Dienstart des Betriebs oder „-“ (frei).`);
    for (const k of ["gueltigAb", "gueltigBis"])
      if (hat(x, k) && x[k] !== null && !gueltigesDatum(x[k]))
        return f("DATUM", `Schichtmodell ${x.id}: ${k === "gueltigAb" ? "Gültig ab" : "Gültig bis"} ist kein gültiges Datum (JJJJ-MM-TT oder leer).`);
    if (typeof x.gueltigAb === "string" && typeof x.gueltigBis === "string" && x.gueltigBis < x.gueltigAb)
      return f("REIHENFOLGE", `Schichtmodell ${x.id}: „Gültig bis“ liegt vor „Gültig ab“.`);
    if (hat(x, "aktiv") && typeof x.aktiv !== "boolean")
      return f("FORM", `Schichtmodell ${x.id}: „aktiv“ muss wahr oder falsch sein.`);
    if (hat(x, "gruppen") && (!Number.isInteger(x.gruppen) || x.gruppen < 1 || x.gruppen > MODELL_GRUPPEN_MAX))
      return f("FORM", `Schichtmodell ${x.id}: „gruppen“ muss eine ganze Zahl von 1 bis ${MODELL_GRUPPEN_MAX} sein.`);
    if (hat(x, "versatzTage") && (!Number.isInteger(x.versatzTage) || x.versatzTage < 0 || x.versatzTage > G.tage))
      return f("VERSATZ", `Schichtmodell ${x.id}: „versatzTage“ muss eine ganze Zahl von 0 bis ${G.tage} sein.`);
    if (hat(x, "vorlageId") && x.vorlageId !== null && (typeof x.vorlageId !== "string" || !KENNUNG.test(x.vorlageId)))
      return f("KENNUNG", `Schichtmodell ${x.id}: „vorlageId“ ist keine gültige Kennung.`);
    if (hat(x, "vorschauHash") && x.vorschauHash !== null && (typeof x.vorschauHash !== "string" || !VORSCHAU_HASH_MUSTER.test(x.vorschauHash)))
      return f("FORM", `Schichtmodell ${x.id}: „vorschauHash“ ist ungültig.`);
    if (hat(x, "uebernommenAm") && x.uebernommenAm !== null && !gueltigerZeitstempel(x.uebernommenAm))
      return f("DATUM", `Schichtmodell ${x.id}: „uebernommenAm“ ist kein gültiger Zeitstempel.`);
    if (hat(x, "uebernommenVon") && x.uebernommenVon !== null && (typeof x.uebernommenVon !== "string" || !x.uebernommenVon.trim() || x.uebernommenVon.length > G.nameLaenge))
      return f("FORM", `Schichtmodell ${x.id}: „uebernommenVon“ ist ungültig.`);
  }
  return null;
}

/* --------------------------------------------------------------------------
   RÜCKWIRKUNG: welche Tage ändert eine neue Liste?
   -------------------------------------------------------------------------- */

/** Was an einem Tag gilt, als Vergleichsschlüssel (Modell, Versatz, Anker — die Zykluslage). */
const schluessel = (m, p, d) => { const r = anzuwendendesModell(m, p, d); return JSON.stringify([r.art, r.modellId ?? null, r.versatz ?? null, r.anker ?? null]); };

/**
 * Die Zeiträume, in denen sich das anzuwendende Modell durch die neue Liste ändert. Zwischen zwei Grenzen
 * (Beginn oder Tag nach dem Ende einer Zuordnung, alt oder neu) ist das Ergebnis konstant; verglichen wird je Abschnitt.
 * Auch eine geänderte Modelldefinition (Tage) zählt für jeden Abschnitt, in dem das Modell gilt.
 * @returns {{ von: string | null, bis: string | null }[]} von null = seit jeher, bis null = unbefristet
 */
export function geaenderteZeitraeume(altM, altP, neuM, neuP, geaenderteModelle = new Set()) {
  const punkte = new Set();
  for (const z of [...zuordnungenVon(altP), ...zuordnungenVon(neuP)]) {
    if (!istObjekt(z)) continue;
    if (gueltigesDatum(z.gueltigAb)) punkte.add(z.gueltigAb);
    if (gueltigesDatum(z.gueltigBis)) punkte.add(plusTage(z.gueltigBis, 1));
  }
  const p = [...punkte].sort();
  const abschnitte = [];
  abschnitte.push({ von: null, bis: p.length ? plusTage(p[0], -1) : null, probe: p.length ? plusTage(p[0], -1) : "2000-01-01" });
  p.forEach((x, i) => abschnitte.push({ von: x, bis: i + 1 < p.length ? plusTage(p[i + 1], -1) : null, probe: x }));
  const aus = [];
  for (const a of abschnitte) {
    const alt = anzuwendendesModell(altM, altP, a.probe), neu = anzuwendendesModell(neuM, neuP, a.probe);
    const geaendert = schluessel(altM, altP, a.probe) !== schluessel(neuM, neuP, a.probe)
      || (neu.art === "modell" && geaenderteModelle.has(neu.modellId)) || (alt.art === "modell" && geaenderteModelle.has(alt.modellId));
    if (geaendert) aus.push({ von: a.von, bis: a.bis });
  }
  return aus;
}

/** Monatsgrenzen: erster und letzter Tag. */
const monatErster = (mon) => `${mon}-01`;
const monatLetzter = (mon) => new Date(Date.UTC(Number(mon.slice(0, 4)), Number(mon.slice(5, 7)), 0)).toISOString().slice(0, 10);
const schneidet = (z, mon) => (z.von === null || z.von <= monatLetzter(mon)) && (z.bis === null || z.bis >= monatErster(mon));

/** Die freigegebenen (veröffentlichten) Monate des Betriebs (`m.freigaben`). */
export function freigegebeneMonate(m) {
  const f = m && istObjekt(m.freigaben) ? m.freigaben : {};
  return Object.keys(f).filter((k) => /^\d{4}-(0[1-9]|1[0-2])$/.test(k) && !!f[k]).sort();
}
/** Die nach P18 veröffentlichten Monate des Betriebs (`m.veroeffentlichung`, wie `geschuetzteMonate`). */
const veroeffentlichteMonate = (m) => {
  const v = m && istObjekt(m.veroeffentlichung) ? m.veroeffentlichung : {};
  return Object.keys(v).filter((k) => /^\d{4}-(0[1-9]|1[0-2])$/.test(k) && istObjekt(v[k])).sort();
};

/**
 * Historischer Schutz: Ändert die neue Liste Tage, die schon geschehen sind (bis einschließlich heute), in einem
 * abgeschlossenen Monat (Monatsabschluss) oder in einem freigegebenen (veröffentlichten) Monat liegen? Dann Absage —
 * vergangene oder dokumentierte Pläne ändern sich nie durch eine spätere Modelländerung.
 * @param {any} m gespeicherter Betrieb (Abschluss und Freigaben aus dem gespeicherten Stand)
 * @param {{ von: string | null, bis: string | null }[]} zeitraeume aus geaenderteZeitraeume
 * @param {string} heute JJJJ-MM-TT (Europe/Berlin)
 * @returns {null | { code: string, text: string }}
 */
export function historischeSperre(m, zeitraeume, heute) {
  for (const z of zeitraeume)
    if (z.von === null || z.von <= heute)
      return { code: "RUECKWIRKEND", text: `Die Änderung wirkt auf vergangene Tage (${z.von === null ? "seit jeher" : `ab ${z.von}`}). Schichtmodelle werden nur ab morgen geändert; vergangene Pläne bleiben, wie sie sind.` };
  for (const mon of abgeschlosseneMonate(m))
    for (const z of zeitraeume) if (schneidet(z, mon))
      return { code: "MONAT_ABGESCHLOSSEN", text: `Die Änderung wirkt auf den abgeschlossenen Monat ${monatText(mon)}. Er ändert sich erst nach dem Wiederöffnen durch die Leitung.` };
  for (const mon of [...new Set([...freigegebeneMonate(m), ...veroeffentlichteMonate(m)])].sort())
    for (const z of zeitraeume) if (schneidet(z, mon))
      return { code: "MONAT_FREIGEGEBEN", text: `Die Änderung wirkt auf den freigegebenen Plan ${monatText(mon)}. Bitte die Zuordnung erst ab dem Folgemonat ändern oder die Freigabe vorher zurücknehmen (Leitung).` };
  return null;
}

/* --------------------------------------------------------------------------
   SCHREIBWEG (PUT /api/bestand und Teilweg — eine Kette in rechte.mjs)
   -------------------------------------------------------------------------- */

/** Eigene Eigenschaft setzen, auch für Schlüssel wie "__proto__" (kein Prototypwechsel, Review #263). */
const setze = (o, k, v) => Object.defineProperty(o, k, { value: v, enumerable: true, writable: true, configurable: true });
/**
 * Kopie von obj, in der feld aus quelle stammt (oder fehlt, wenn quelle es nicht hat). Alle übrigen Felder bleiben,
 * Reihenfolge wie in obj; gefährliche Schlüssel ("__proto__", "constructor", "prototype") werden als eigene Felder
 * kopiert, nie als Prototyp gesetzt.
 */
export function feldZurueck(obj, quelle, feld) {
  const hatObj = hat(obj, feld);
  const hatQuelle = hat(quelle, feld);
  if (!hatObj && !hatQuelle) return obj;
  if (hatObj && hatQuelle && Object.is(obj[feld], quelle[feld])) return obj;
  const r = {};
  for (const [k, v] of Object.entries(obj)) if (k !== feld) setze(r, k, v); else if (hatQuelle) setze(r, k, quelle[feld]);
  if (hatQuelle && !hatObj) setze(r, feld, quelle[feld]);
  return r;
}
const ohneStempel = (x) => { if (!istObjekt(x)) return x; const k = { ...x }; for (const f of SERVERFELDER) delete k[f]; return k; };
const ohneModellStempel = (x) => {
  if (!istObjekt(x)) return x;
  const k = ohneStempel(x);
  for (const f of MODELL_UEBERNAHME_SERVERFELDER) delete k[f];
  return k;
};
const stempeln = (neu, vorher, wer, jetzt) => ({ ...ohneStempel(neu), geaendertAm: jetzt, geaendertVon: wer,
  version: vorher && Number.isInteger(vorher.version) && vorher.version >= 1 ? vorher.version + 1 : 1 });
const stempelnModell = (neu, vorher, wer, jetzt) => {
  const kern = ohneModellStempel(neu);
  const uebernahme = {};
  if (vorher && istObjekt(vorher)) {
    for (const f of MODELL_UEBERNAHME_SERVERFELDER) if (hat(vorher, f)) uebernahme[f] = vorher[f];
  }
  return {
    ...kern,
    ...uebernahme,
    geaendertAm: jetzt,
    geaendertVon: wer,
    version: vorher && Number.isInteger(vorher.version) && vorher.version >= 1 ? vorher.version + 1 : 1,
  };
};
/** Die Liste mit Stempeln: Unverändertes behält den gespeicherten Datensatz, Neues/Geändertes bekommt Wann/Wer/Version vom Server. */
function gestempelt(neu, alt, wer, jetzt) {
  const altMap = new Map((Array.isArray(alt) ? alt : []).filter(istObjekt).map((x) => [x.id, x]));
  return neu.map((x) => { const v = altMap.get(x.id); return v && gleich(ohneStempel(v), ohneStempel(x)) ? v : stempeln(x, v, wer, jetzt); });
}
function modelleGestempelt(neu, alt, wer, jetzt) {
  const altMap = new Map((Array.isArray(alt) ? alt : []).filter(istObjekt).map((x) => [x.id, x]));
  return neu.map((x) => {
    const v = altMap.get(x.id);
    return v && gleich(ohneModellStempel(v), ohneModellStempel(x)) ? v : stempelnModell(x, v, wer, jetzt);
  });
}
const listenGleich = (a, b) => gleich((Array.isArray(a) ? a : []).map(ohneStempel), (Array.isArray(b) ? b : []).map(ohneStempel));
const modelleGleich = (a, b) => gleich((Array.isArray(a) ? a : []).map(ohneModellStempel), (Array.isArray(b) ? b : []).map(ohneModellStempel));

/**
 * Schichtmodelle und Zuordnungen beim Speichern zusammenführen (nur Rollen mit Vollschreibrecht rufen das auf).
 * - Ohne Recht (darf=false): beide Felder wirkungslos — der gespeicherte Stand gilt (kein 403, wie Vorgaben).
 * - Fehlt das Feld in der Übermittlung (veraltete Kopie), gilt der gespeicherte Stand.
 * - Unverändert (ohne Serverfelder) zurückgeschickt: gespeicherter Stand, gefälschte Stempel verfallen.
 * - Neu oder geändert: geprüft (Form, Überschneidung, Modell; Lücken zulässig), dann historischer Schutz; Wann/Wer/Version vom Server.
 * @param {any} altM gespeicherter Betrieb
 * @param {any} neuM übermittelter Betrieb (nach der Rückfüllung)
 * @param {{ darf: boolean, person: any, jetzt: string, heute: string }} ktx
 * @returns {{ grund?: string, code?: string, mandant?: any }}
 */
export function schichtzuordnungZusammen(altM, neuM, { darf, person, jetzt, heute }) {
  if (!istObjekt(neuM) || !istObjekt(altM)) return { mandant: neuM };
  const wer = person === undefined || person === null ? null : String(person);

  /* 1. Modelle des Betriebs. */
  let aus = neuM;
  const altModelle = Array.isArray(altM[MODELLE_FELD]) ? altM[MODELLE_FELD] : [];
  if (darf && hat(neuM, MODELLE_FELD) && !Array.isArray(neuM[MODELLE_FELD])) return { grund: "Schichtmodelle: erwartet wird eine Liste.", code: "FORM" };
  const modelleGeaendert = darf && hat(neuM, MODELLE_FELD) && !modelleGleich(neuM[MODELLE_FELD], altModelle)
    && !(!hat(altM, MODELLE_FELD) && Array.isArray(neuM[MODELLE_FELD]) && neuM[MODELLE_FELD].length === 0);
  if (!modelleGeaendert) aus = feldZurueck(aus, altM, MODELLE_FELD);
  else {
    const fehler = pruefeModelle(neuM[MODELLE_FELD], neuM.dienstarten);
    if (fehler) return { grund: `Schichtmodelle: ${fehler.text}`, code: fehler.code };
    aus = { ...aus, [MODELLE_FELD]: modelleGestempelt(neuM[MODELLE_FELD], altModelle, wer, jetzt) };
  }
  const modelleNeu = modellVerzeichnis(aus);
  /* Eine Dienstart, die ein Zyklustag eines Modells noch nennt, lässt sich nicht löschen (Review #263) — für jede Rolle,
     auch wenn die Modelle selbst unverändert sind. */
  {
    const da = hat(aus, "dienstarten") ? aus.dienstarten : altM.dienstarten;
    const bekannt = new Set((Array.isArray(da) ? da : []).filter(istObjekt).map((d) => String(d.id)));
    for (const x of modelleNeu.values()) {
      const t = x.tage.find((y) => typeof y === "string" && y !== "-" && !bekannt.has(y));
      if (t !== undefined) return { grund: `Dienstarten: Die Dienstart ${kennung(t)} wird noch im Schichtmodell ${kennung(x.id)} verwendet. Bitte zuerst das Schichtmodell ändern.`, code: "DIENSTART_VERWENDET" };
    }
  }
  /* 1b. W83 P6 (4): Fassungen mit Gültigkeitsbeginn (Betriebsebene, schichtmodell-kern.mjs). Nur wer Modelle pflegt; ohne
        Feld, ohne Recht oder unverändert: der gespeicherte Stand. Neu, geändert oder entfernt wird nur eine künftige Fassung
        (Monatserster nach heute) außerhalb abgeschlossener und freigegebener Monate; vergangene Fassungen bleiben, wie sie sind. */
  const altF = istObjekt(altM[FASSUNGEN_FELD]) ? altM[FASSUNGEN_FELD] : {};
  const fassungenGeaendert = darf && hat(neuM, FASSUNGEN_FELD) && !fassungenGleich(neuM[FASSUNGEN_FELD], altF);
  if (!fassungenGeaendert) aus = feldZurueck(aus, altM, FASSUNGEN_FELD);
  else {
    const da = hat(aus, "dienstarten") ? aus.dienstarten : altM.dienstarten;
    const fehler = pruefeFassungen(neuM[FASSUNGEN_FELD], altF, modelleNeu, da, altM, heute);
    if (fehler) return { grund: `Fassungen der Schichtmodelle: ${fehler.text}`, code: fehler.code };
    aus = { ...aus, [FASSUNGEN_FELD]: fassungenGestempelt(neuM[FASSUNGEN_FELD], altF, wer, jetzt, modelleNeu) };
  }
  /* Opus-Review P6 (4): Ein gelöschtes Modell nimmt seine Fassungen mit — ein später neu angelegtes Modell gleicher Kennung
     erbt keine (zusätzlich gilt beim Lesen nur eine Fassung mit passendem modellStand). */
  if (istObjekt(aus[FASSUNGEN_FELD]) && Object.keys(aus[FASSUNGEN_FELD]).some((id) => !modelleNeu.has(id))) {
    const rest = {};
    for (const [id, l] of Object.entries(aus[FASSUNGEN_FELD])) if (modelleNeu.has(id)) setze(rest, id, l);
    aus = { ...aus, [FASSUNGEN_FELD]: rest };
  }
  /* Dienstart in einer Fassung: nicht löschbar (wie am Modell); geänderte Zykluslänge: erst die Fassungen anpassen. */
  if (istObjekt(aus[FASSUNGEN_FELD])) {
    const da = hat(aus, "dienstarten") ? aus.dienstarten : altM.dienstarten;
    const bekannt = new Set((Array.isArray(da) ? da : []).filter(istObjekt).map((d) => String(d.id)));
    const altBekannt = new Set((Array.isArray(altM.dienstarten) ? altM.dienstarten : []).filter(istObjekt).map((d) => String(d.id)));
    for (const [id, liste] of Object.entries(aus[FASSUNGEN_FELD])) {
      if (!modelleNeu.has(id) || !Array.isArray(liste)) continue;
      for (const f of liste.filter(istObjekt)) {
        const t = Array.isArray(f.tage) ? f.tage.find((y) => typeof y === "string" && y !== "-" && !bekannt.has(y) && altBekannt.has(y)) : undefined;
        if (t !== undefined) return { grund: `Dienstarten: Die Dienstart ${kennung(t)} wird noch in einer Fassung des Schichtmodells ${kennung(id)} verwendet. Bitte zuerst die Fassung ändern.`, code: "DIENSTART_VERWENDET" };
        if ((modelleGeaendert || fassungenGeaendert) && typeof f.gueltigAb === "string" && f.gueltigAb > heute && Array.isArray(f.tage)
            && f.tage.length !== modelleNeu.get(id).tage.length)
          return { grund: `Schichtmodelle: Die Fassung ab ${f.gueltigAb} des Schichtmodells ${kennung(id)} hat eine andere Zahl von Zyklustagen. Eine Fassung ändert die Dienste, nicht die Zykluslänge — bitte zuerst die Fassung anpassen.`, code: "FASSUNG_LAENGE" };
      }
    }
  }
  /* Welche Modelle haben andere Tage bekommen (die Zykluslage aller Personen mit diesem Modell ändert sich)? */
  const altVerz = modellVerzeichnis(altM);
  const tageGeaendert = new Set([...altVerz.keys()].filter((id) => modelleNeu.has(id) && !gleich(altVerz.get(id).tage, modelleNeu.get(id).tage)));

  if (!modelleGeaendert && !fassungenGeaendert && !tageGeaendert.size
    && altM.personen === aus.personen && personenOhneZuordnung(altM.personen)) {
    return { mandant: aus };
  }
  const altPersonen = new Map((Array.isArray(altM.personen) ? altM.personen : []).filter(istObjekt).map((p) => [String(p.id), p]));

  /* 2. Zuordnungen je Person. */
  if (Array.isArray(aus.personen)) {
    let pGeaendert = false;
    const personen = [];
    for (const p of aus.personen) {
      if (!istObjekt(p)) { personen.push(p); continue; }
      const vorher = altPersonen.get(String(p.id));
      const altListe = vorher && Array.isArray(vorher[ZUORDNUNG_FELD]) ? vorher[ZUORDNUNG_FELD] : [];
      const name = `Person ${kennung(p.id)}`;
      if (darf && hat(p, ZUORDNUNG_FELD) && !Array.isArray(p[ZUORDNUNG_FELD]))
        return { grund: `Schichtmodell-Zuordnung (${name}): Erwartet wird eine Liste von Zuordnungen.`, code: "FORM" };
      const geaendert = darf && hat(p, ZUORDNUNG_FELD) && !listenGleich(p[ZUORDNUNG_FELD], altListe)
        && !(!(vorher && hat(vorher, ZUORDNUNG_FELD)) && Array.isArray(p[ZUORDNUNG_FELD]) && p[ZUORDNUNG_FELD].length === 0);
      if (!geaendert) {
        /* Nichts geändert, kein Recht oder veraltete Kopie ohne Feld: der gespeicherte Stand (eine neue Person ohne Recht: keines). */
        const behalten = vorher ? feldZurueck(p, vorher, ZUORDNUNG_FELD) : feldZurueck(p, {}, ZUORDNUNG_FELD);
        /* Ein entferntes Modell, das eine gespeicherte Zuordnung noch nennt: nie still auf „keines“ fallen. */
        const verwaist = (Array.isArray(behalten[ZUORDNUNG_FELD]) ? behalten[ZUORDNUNG_FELD] : [])
          .find((z) => istObjekt(z) && z.modellId !== BETRIEB_MODELL && !modelleNeu.has(z.modellId));
        if (verwaist) return { grund: `Schichtmodelle: Das Schichtmodell ${kennung(verwaist.modellId)} ist noch ${name} zugeordnet. Bitte zuerst die Zuordnung ändern.`, code: "MODELL_VERWENDET" };
        if (behalten !== p) pGeaendert = true;
        personen.push(behalten);
        continue;
      }
      const fehler = pruefeZuordnungen(p[ZUORDNUNG_FELD], modelleNeu);
      if (fehler) return { grund: `Schichtmodell-Zuordnung (${name}): ${fehler.text}`, code: fehler.code };
      pGeaendert = true;
      personen.push({ ...p, [ZUORDNUNG_FELD]: gestempelt(p[ZUORDNUNG_FELD], altListe, wer, jetzt) });
    }
    if (pGeaendert) aus = { ...aus, personen };
  }

  /* 3. Historischer Schutz für jede Person, deren anzuwendendes Modell sich ändert — auch mittelbar über geänderte
        Modelltage. Eine neue Person vergleicht mit dem impliziten Betriebsmodell (so käme sie heute in den Plan):
        eine eigene Zuordnung für sie gilt ebenfalls nur ab morgen und außerhalb freigegebener/abgeschlossener Monate. */
  for (const p of Array.isArray(aus.personen) ? aus.personen : []) {
    if (!istObjekt(p)) continue;
    const vorher = altPersonen.get(String(p.id));
    const neuL = p[ZUORDNUNG_FELD], altL = vorher ? vorher[ZUORDNUNG_FELD] : undefined;
    if (!tageGeaendert.size && (neuL === altL || listenGleich(neuL, altL))) continue;
    const sperre = historischeSperre(altM, geaenderteZeitraeume(altM, vorher || {}, aus, p, tageGeaendert), heute);
    if (sperre) {
      const name = `Person ${kennung(p.id)}`;
      return { grund: `Schichtmodell-Zuordnung (${name}): ${sperre.text}`, code: sperre.code };
    }
  }
  return { mandant: aus };
}

/* --------------------------------------------------------------------------
   W83 P6 (4): FASSUNGEN PRÜFEN UND STEMPELN
   -------------------------------------------------------------------------- */
/** Höchstzahl der Fassungen je Modell (technische Grenze, keine Geschäftsregel). */
export const FASSUNGEN_JE_MODELL = 60;
/* Opus-Review P6 (4): `modellStand` (Version und Änderungszeit des Modells beim Stempeln) ist ein Serverfeld der Fassung —
   eine Fassung gilt nur für das Modell, für das sie geschrieben wurde (schichtmodell-kern.mjs fassungenVon). */
const FASSUNG_SERVERFELDER = Object.freeze([...SERVERFELDER, "modellStand"]);
const FASSUNG_FELDER = Object.freeze(["gueltigAb", "tage", ...FASSUNG_SERVERFELDER]);
const ohneStempelFassung = (x) => { if (!istObjekt(x)) return x; const k = { ...x }; for (const f of FASSUNG_SERVERFELDER) delete k[f]; return k; };
const fassungenListe = (x) => (Array.isArray(x) ? x : []);
const nachBeginn = (a, b) => { const x = istObjekt(a) ? String(a.gueltigAb) : "", y = istObjekt(b) ? String(b.gueltigAb) : ""; return x < y ? -1 : x > y ? 1 : 0; };
const ohneStempelF = (l) => fassungenListe(l).map(ohneStempelFassung).sort(nachBeginn);
/** Gleich bis auf Serverstempel und Reihenfolge (leere Listen und fehlende Modelle gleich). */
function fassungenGleich(a, b) {
  if (!istObjekt(a) || !istObjekt(b)) return false;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!gleich(ohneStempelF(a[k]), ohneStempelF(b[k]))) return false;
  return true;
}
/**
 * Prüft die übermittelten Fassungen gegen die gespeicherten: Form, Monatserster, Länge und Dienstarten wie das Modell;
 * jede neue, geänderte oder entfernte Fassung nur in der Zukunft und außerhalb abgeschlossener/freigegebener Monate.
 * @returns {null | { code: string, text: string }}
 */
export function pruefeFassungen(neuF, altF, modelleNeu, dienstarten, altM, heute) {
  const f = (code, text) => ({ code, text });
  if (!istObjekt(neuF)) return f("FORM", "Erwartet wird ein Verzeichnis je Schichtmodell.");
  const bekannt = new Set((Array.isArray(dienstarten) ? dienstarten : []).filter(istObjekt).map((d) => String(d.id)));
  const keys = new Set([...Object.keys(neuF), ...Object.keys(altF)]);
  if (keys.size > SCHICHTMODELL_GRENZEN.modelle * 2) return f("ZU_VIELE", "Zu viele Schichtmodelle mit Fassungen.");
  for (const id of keys) {
    const neu = hat(neuF, id) ? neuF[id] : [];
    const alt = hat(altF, id) ? altF[id] : [];
    if (!Array.isArray(neu)) return f("FORM", `Schichtmodell ${kennung(id)}: Erwartet wird eine Liste von Fassungen.`);
    if (gleich(ohneStempelF(neu), ohneStempelF(alt))) continue;
    if (!modelleNeu.has(id)) return f("MODELL_UNBEKANNT", `Das Schichtmodell ${kennung(id)} gibt es im Betrieb nicht.`);
    if (neu.length > FASSUNGEN_JE_MODELL) return f("ZU_VIELE", `Höchstens ${FASSUNGEN_JE_MODELL} Fassungen je Schichtmodell.`);
    const laenge = modelleNeu.get(id).tage.length;
    const ab = new Set();
    for (const x of neu) {
      if (!istObjekt(x)) return f("FORM", "Eine Fassung ist kein Datensatz.");
      for (const k of Object.keys(x)) if (!FASSUNG_FELDER.includes(k)) return f("FORM", "Unbekanntes Feld an einer Fassung.");
      if (typeof x.gueltigAb !== "string" || !MONATSERSTER.test(x.gueltigAb) || !gueltigesDatum(x.gueltigAb))
        return f("DATUM", `Schichtmodell ${kennung(id)}: Eine Fassung beginnt an einem Monatsersten (JJJJ-MM-01).`);
      if (ab.has(x.gueltigAb)) return f("DOPPELT", `Schichtmodell ${kennung(id)}: Zwei Fassungen beginnen am ${x.gueltigAb}.`);
      ab.add(x.gueltigAb);
      if (!Array.isArray(x.tage) || x.tage.length !== laenge)
        return f("FASSUNG_LAENGE", `Schichtmodell ${kennung(id)}: Die Fassung ab ${x.gueltigAb} braucht ${laenge} Zyklustage wie das Modell.`);
      for (const t of x.tage)
        if (typeof t !== "string" || (t !== "-" && !bekannt.has(t))) return f("DIENSTART", `Schichtmodell ${kennung(id)}: Jeder Zyklustag ist eine Dienstart des Betriebs oder „-“ (frei).`);
    }
    /* Was ändert sich? Jede neue, geänderte oder entfernte Fassung, je bis zur nächsten Grenze (alt oder neu). */
    const altMap = new Map(fassungenListe(alt).filter(istObjekt).map((x) => [x.gueltigAb, x]));
    const neuMap = new Map(neu.map((x) => [x.gueltigAb, x]));
    const grenzen = [...new Set([...altMap.keys(), ...neuMap.keys()])].filter((d) => typeof d === "string").sort();
    for (const d of grenzen) {
      const a = altMap.get(d), n = neuMap.get(d);
      if (a && n && gleich(ohneStempelFassung(a), ohneStempelFassung(n))) continue;
      if (!gueltigesDatum(d)) return f("DATUM", `Schichtmodell ${kennung(id)}: Eine gespeicherte Fassung ohne gültigen Beginn lässt sich nicht ändern.`);
      const naechste = grenzen.find((x) => x > d);
      const sperre = historischeSperre(altM, [{ von: d, bis: naechste ? plusTage(naechste, -1) : null }], heute);
      if (sperre) return f(sperre.code, `Schichtmodell ${kennung(id)}, Fassung ab ${d}: ${sperre.text}`);
    }
  }
  return null;
}
/** Die Fassungen mit Serverstempeln: unverändert behält den gespeicherten Datensatz, neu/geändert bekommt Wann/Wer/Version. */
function fassungenGestempelt(neuF, altF, wer, jetzt, modelle = new Map()) {
  const aus = {};
  for (const [id, liste] of Object.entries(neuF)) {
    const alt = new Map(fassungenListe(altF[id]).filter(istObjekt).map((x) => [x.gueltigAb, x]));
    const mo = modelle.get(id);
    const stand = { version: mo && Number.isInteger(mo.version) ? mo.version : null, geaendertAm: mo && typeof mo.geaendertAm === "string" ? mo.geaendertAm : null };
    const l = fassungenListe(liste).map((x) => { const v = alt.get(x.gueltigAb);
      return v && gleich(ohneStempelFassung(v), ohneStempelFassung(x)) ? v : { ...stempeln(ohneStempelFassung(x), v, wer, jetzt), modellStand: stand }; })
      .sort(nachBeginn);
    if (l.length) setze(aus, id, l);
  }
  return aus;
}

/* --------------------------------------------------------------------------
   MODELL VERKÜRZT, VERSATZ ≥ n (Vorbedingung vor P2-4 Punkt 6, Review PR #369)
   -------------------------------------------------------------------------- */
/** Fehlercode: Ein Modell wurde verkürzt, eine Zuordnung trägt einen Versatz ≥ neue Länge (Antwort 422). */
export const MODELL_VERKUERZT_VERSATZ = "MODELL_VERKUERZT_VERSATZ";

/**
 * Wird ein Schichtmodell verkürzt (neue Zahl der Zyklustage n kleiner als gespeichert), darf keine Zuordnung des
 * Betriebs einen Versatz ≥ n behalten: Die Zuordnung wäre danach still „ungültig/versatz“, und Modulo oder ein
 * Ersatzwert wären erfunden. Geprüft wird der zusammengeführte Stand (nach der Rechteprüfung), jede Zuordnung zu
 * einem verkürzten Modell — gleich ob vergangen, laufend oder künftig, gleich ob sie in diesem Speichern geändert
 * wurde. Ein Modell, das nicht verkürzt wird, prüft diese Regel nicht (ein gespeicherter Altfehler blockiert keine
 * unabhängige Änderung; anzuwendendesModell meldet ihn weiter als „ungültig“). Nur Kennungen im Text, keine Namen.
 * @param {any} neuM zusammengeführter Betrieb
 * @param {any} altM gespeicherter Betrieb (null: neuer Betrieb, nichts verkürzt)
 * @returns {{ code: string, grund: string, modellId: string, zuordnungId: string, personId: string, laenge: number, versatz: number } | null}
 */
export function modellKuerzungFehler(neuM, altM) {
  if (!istObjekt(neuM) || !istObjekt(altM)) return null;
  const alt = modellVerzeichnis(altM), neu = modellVerzeichnis(neuM);
  const verkuerzt = new Map();
  for (const [id, x] of neu) { const v = alt.get(id); if (v && x.tage.length < v.tage.length) verkuerzt.set(id, x.tage.length); }
  if (!verkuerzt.size) return null;
  for (const p of Array.isArray(neuM.personen) ? neuM.personen : []) {
    if (!istObjekt(p) || !Array.isArray(p[ZUORDNUNG_FELD])) continue;
    for (const z of p[ZUORDNUNG_FELD]) {
      if (!istObjekt(z) || !verkuerzt.has(z.modellId)) continue;
      const n = verkuerzt.get(z.modellId), v = z.versatz;
      if (typeof v === "number" && Number.isFinite(v) && v >= n)
        return { code: MODELL_VERKUERZT_VERSATZ, modellId: kennung(z.modellId), zuordnungId: kennung(z.id), personId: kennung(p.id), laenge: n, versatz: v,
          grund: `Schichtmodelle: Das Schichtmodell ${kennung(z.modellId)} hätte nur noch ${n} Zyklustage, die Zuordnung ${kennung(z.id)} `
            + `(Person ${kennung(p.id)}) trägt aber den Versatz ${v} (erlaubt 0 bis ${n - 1}). Bitte zuerst den Versatz der Zuordnung `
            + `ändern oder das Modell nicht verkürzen.` };
    }
  }
  return null;
}

/**
 * Dieselbe Prüfung für den ganzen Bestand (Voll- und Teilweg in daten.mjs, nach der Rechteprüfung): je Betrieb gegen
 * den gespeicherten Betrieb gleicher Kennung. `feld` nennt den Betrieb wie die übrigen 422-Absagen.
 * @param {any} neuB zusammengeführter Bestand
 * @param {any} altB gespeicherter Bestand
 * @returns {{ code: string, grund: string, feld: string } | null}
 */
export function modellKuerzungFehlerBestand(neuB, altB) {
  const neuL = neuB && Array.isArray(neuB.mandanten) ? neuB.mandanten : [];
  const altNach = new Map((altB && Array.isArray(altB.mandanten) ? altB.mandanten : []).filter(istObjekt).map((m) => [m.id, m]));
  for (let i = 0; i < neuL.length; i++) {
    const m = neuL[i];
    if (!istObjekt(m)) continue;
    const f = modellKuerzungFehler(m, altNach.get(m.id) || null);
    if (f) return { code: f.code, grund: f.grund, feld: `mandanten[${i}].${MODELLE_FELD}` };
  }
  return null;
}

/* --------------------------------------------------------------------------
   VORPRÜFUNG VOR DEM EINSCHALTEN DER PLANWIRKUNG (IMP-6, P2-4 Punkt 6)
   -------------------------------------------------------------------------- */
/**
 * Welche schon geschehenen, freigegebenen oder abgeschlossenen Tage würde das Einschalten der Planwirkung ändern?
 * Die Zuordnungen sind gegen Rückwirkung geschützt, solange sie gespeichert werden — aber bei AUS rechnet der Plan
 * weiter mit dem Betriebsmodell. Eine Zuordnung, die vor dem Einschalten begonnen hat, rechnete den Plan dieser Tage
 * also anders als sie selbst. Das Einschalten darf diese Tage nicht still umrechnen (Q2, Q3): Die Vorprüfung nennt sie
 * (nur Kennungen und Anzahlen), entschieden wird außerhalb (ENTSCHEIDUNGSLISTE, Stichtag der Wirkung).
 * Verglichen wird die rohe Schichtfolge (vor Teilzeit, Abweichung, Abwesenheit): bisher (Betriebsmodell der Einheit)
 * gegen mit Wirkung (schichtmodellLageAm). Abgeschlossene Monate rechnen Soll/Ist/Zuschläge weiter aus dem
 * Eingefrorenen; gemeldet werden sie trotzdem (Plananzeige, Nachvollziehbarkeit).
 * @param {any} m Betrieb
 * @param {string} heute JJJJ-MM-TT (Europe/Berlin)
 * P2-27 (Stichtag, Variante B): Die Wirkung gilt erst ab dem Stichtag; davor rechnet die Planrechnung wie bisher. Geprüft
 * werden deshalb nur Tage ab `ab` (Vorgabe: der gesetzte Stichtag; null = alle Tage, wie vor P2-27).
 * @param {{ maxTage?: number, ab?: string | null }} [o] höchstens so viele Tage je Person (Vorgabe 3700), danach `begrenzt`
 * @returns {{ personen: { personId: string, tage: number, vergangen: number, freigegeben: string[], abgeschlossen: string[], von: string, bis: string }[], begrenzt: boolean }}
 */
export function wirkungsVorpruefung(m, heute, { maxTage = 3700, ab = schichtmodellStichtag(m) } = {}) {
  const aus = []; let begrenzt = false;
  if (!istObjekt(m) || !gueltigesDatum(heute)) return { personen: aus, begrenzt };
  const grenze = typeof maxTage === "number" && ((Number.isFinite(maxTage) && maxTage >= 0) || maxTage === Infinity) ? maxTage : 3700;
  const geschlossen = new Set(abgeschlosseneMonate(m)), frei = new Set([...freigegebeneMonate(m), ...veroeffentlichteMonate(m)]);
  const spaetester = [...geschlossen, ...frei].sort().pop();
  const ende = spaetester && monatLetzter(spaetester) > heute ? monatLetzter(spaetester) : heute;
  for (const p of Array.isArray(m.personen) ? m.personen : []) {
    if (!istObjekt(p) || !Array.isArray(p[ZUORDNUNG_FELD]) || !p[ZUORDNUNG_FELD].length) continue;      // implizit: unverändert
    const grenzen = [];
    for (const z of p[ZUORDNUNG_FELD]) if (istObjekt(z)) {
      if (gueltigesDatum(z.gueltigAb)) grenzen.push(z.gueltigAb);
      if (gueltigesDatum(z.gueltigBis)) grenzen.push(plusTage(z.gueltigBis, 1));
    }
    if (!grenzen.length) continue;
    let d = grenzen.sort()[0], n = 0;
    if (gueltigesDatum(ab) && d < ab) d = ab;                                // vor dem Stichtag: keine Wirkung (P2-27)
    const treffer = { tage: 0, vergangen: 0, freigegeben: new Set(), abgeschlossen: new Set(), von: null, bis: null };
    for (; d <= ende; d = plusTage(d, 1)) {
      if (++n > grenze) { begrenzt = true; break; }
      const mon = d.slice(0, 7);
      const vergangen = d <= heute, gm = geschlossen.has(mon), fm = frei.has(mon);
      if (!vergangen && !gm && !fm) continue;
      if (!imDienst(p, d)) continue;
      const eid = einheitAm(p, d);
      const bisher = eid && !p.springer && imSchichtdienstAm(p, d) ? einheitDienst(m, eid, d) : null;
      const l = schichtmodellLageAm(m, p, d);
      const neu = l.art === "dienst" ? l.dienstId : null;
      if ((bisher || null) === (neu || null)) continue;
      treffer.tage++;
      if (vergangen) treffer.vergangen++;
      if (gm) treffer.abgeschlossen.add(mon);
      if (fm) treffer.freigegeben.add(mon);
      if (!treffer.von) treffer.von = d;
      treffer.bis = d;
    }
    if (treffer.tage) aus.push({ personId: kennung(p.id), tage: treffer.tage, vergangen: treffer.vergangen,
      freigegeben: [...treffer.freigegeben].sort(), abgeschlossen: [...treffer.abgeschlossen].sort(),
      von: /** @type {string} */ (treffer.von), bis: /** @type {string} */ (treffer.bis) });
  }
  return { personen: aus, begrenzt };
}

/* --------------------------------------------------------------------------
   WIRKUNGSBEGINN (Betreiberentscheidung E-9, 2026-12-03)

   Die Planwirkung gilt nur zukünftig, frühestens ab 2027-01-01, ab dem ersten geeigneten Monat: weder abgeschlossen
   (Monatsabschluss) noch freigegeben (m.freigaben) noch veröffentlicht (P18, m.veroeffentlichung). Ein Stichtag gilt
   für den ganzen Server (CENTRIC_SCHICHTMODELL_WIRKUNG_AB) — der Vorschlag für einen Bestand ist deshalb der späteste
   Beginn aller Betriebe. Ab dem Stichtag darf KEIN Monat geschützt sein (auch nicht nach einer Lücke): sonst rechnete
   ein schon freigegebener oder abgeschlossener Plan nach dem Einschalten anders. Monate, die erst nach dem Einschalten
   freigegeben werden, sind schon nach dem Modell geplant und ändern sich nicht. Rein, für Server, Werkzeug und Prüfung.
   -------------------------------------------------------------------------- */
/** Untergrenze aus E-9 (gleich SCHICHTMODELL_WIRKUNG_FRUEHESTENS in server/lib/schalter.mjs; die Prüfung vergleicht). */
export const WIRKUNG_FRUEHESTENS = "2027-01-01";
const folgemonat = (mon) => { const y = Number(mon.slice(0, 4)), m = Number(mon.slice(5, 7)); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; };

/** Ist s als Stichtag zulässig: Kalendertag, Erster eines Monats, nicht vor 2027-01-01? */
export function stichtagZulaessig(s) {
  return gueltigesDatum(s) && /** @type {string} */ (s).endsWith("-01") && /** @type {string} */ (s) >= WIRKUNG_FRUEHESTENS;
}

/* Die geschützten Monate (abgeschlossen, freigegeben, veröffentlicht) und der Wirkungsbeginn je Betrieb stehen in
   fachpruefung.mjs (dieselbe Regel für Planrechnung, Laufzeitsperre und Vorprüfung). */
export { geschuetzteMonate, wirkungsbeginnBetrieb };

/**
 * Frühester zulässiger Stichtag für einen Betrieb: der Erste des spätesten der Monate
 * Untergrenze (2027-01), Folgemonat von heute, Folgemonat des spätesten geschützten Monats.
 * @param {any} m Betrieb
 * @param {string} heute JJJJ-MM-TT (Europe/Berlin)
 * @param {{ boden?: string }} [opt]
 */
export function wirkungsbeginn(m, heute, { boden = WIRKUNG_FRUEHESTENS } = {}) {
  let mon = boden.slice(0, 7);
  if (gueltigesDatum(heute) && folgemonat(heute.slice(0, 7)) > mon) mon = folgemonat(heute.slice(0, 7));
  return wirkungsbeginnBetrieb(m, `${mon}-01`);
}

/** Wirkungsbeginn für einen ganzen Bestand (Liste der Betriebe): der späteste Beginn aller Betriebe. */
export function wirkungsbeginnBestand(mandanten, heute, opt = {}) {
  let ab = wirkungsbeginn(null, heute, opt);
  for (const m of Array.isArray(mandanten) ? mandanten : []) if (istObjekt(m)) { const x = wirkungsbeginn(m, heute, opt); if (x > ab) ab = x; }
  return ab;
}

/** Die geschützten Monate ab dem Monat des Stichtags — Konflikte eines gewählten Stichtags (leer = passt). */
export function wirkungsbeginnKonflikte(m, ab) {
  const mon = typeof ab === "string" && (gueltigesDatum(ab) || /^\d{4}-(0[1-9]|1[0-2])$/.test(ab)) ? ab.slice(0, 7) : null;
  if (!mon) return [];
  return geschuetzteMonate(m).filter((x) => x.monat >= mon);
}

/* --------------------------------------------------------------------------
   WIEDERHERSTELLEN (P2-26, Betreiberentscheidung 2026-11-25: A — dulden, mit Bericht und Protokoll)
   -------------------------------------------------------------------------- */
/**
 * Wie viele Personen bekommen durch das Zurückspielen einer Sicherung an geschützten Tagen ein anderes anzuwendendes
 * Schichtmodell (vergangen bis einschließlich heute, abgeschlossener oder freigegebener Monat — dieselben Regeln wie
 * historischeSperre beim Speichern, geschützt nach dem jetzigen ODER dem zurückgespielten Stand)? Nur eine Anzahl, keine
 * Kennung, kein Tag; sperrt nichts (die Datenrettung bleibt möglich). Auch mittelbar über geänderte Modelltage; eine
 * Person, die nur auf einer Seite steht, vergleicht mit dem impliziten Betriebsmodell.
 * @param {any} altM jetziger Betrieb
 * @param {any} neuM zurückgespielter Betrieb
 * @param {string} heute JJJJ-MM-TT (Europe/Berlin)
 * @returns {{ personenGeschuetzt: number }}
 */
export function wiederherstellungZuordnungen(altM, neuM, heute) {
  let n = 0;
  if (!istObjekt(altM) || !istObjekt(neuM) || !gueltigesDatum(heute)) return { personenGeschuetzt: n };
  const altVerz = modellVerzeichnis(altM), neuVerz = modellVerzeichnis(neuM);
  const tageGeaendert = new Set([...altVerz.keys()].filter((id) => neuVerz.has(id) && !gleich(altVerz.get(id).tage, neuVerz.get(id).tage)));
  const nachId = (m) => new Map((Array.isArray(m.personen) ? m.personen : []).filter(istObjekt).map((p) => [String(p.id), p]));
  const altP = nachId(altM), neuP = nachId(neuM);
  const eigene = (p) => !!p && Array.isArray(p[ZUORDNUNG_FELD]) && p[ZUORDNUNG_FELD].length > 0;
  for (const id of new Set([...altP.keys(), ...neuP.keys()])) {
    const a = altP.get(id), b = neuP.get(id);
    if (!eigene(a) && !eigene(b)) continue;                                   // beide implizit: keine Modelländerung
    if (!tageGeaendert.size && gleich(a ? a[ZUORDNUNG_FELD] : undefined, b ? b[ZUORDNUNG_FELD] : undefined)) continue;
    const z = geaenderteZeitraeume(altM, a || {}, neuM, b || {}, tageGeaendert);
    if (z.length && (historischeSperre(altM, z, heute) || historischeSperre(neuM, z, heute))) n++;
  }
  return { personenGeschuetzt: n };
}

/* --------------------------------------------------------------------------
   W78 P6 (5): RESTORE VARIANTE B — geschützte Abschnitte aus dem jetzigen Stand
   (ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md:23 „Restore erhält geschützte Zuordnungen; außergewöhnliche Datenrettung über
   dokumentierten Weg“; ENTSCHEIDUNGSLISTE P2-26 Variante B „Zuordnungen bis heute und in abgeschlossenen/freigegebenen
   Monaten aus dem jetzigen Stand, die Zukunft aus der Sicherung“).
   -------------------------------------------------------------------------- */

/**
 * Der erste Tag, den eine Wiederherstellung aus der Sicherung nehmen darf: der Tag nach dem letzten geschützten Tag — heute,
 * letzter Tag des spätesten abgeschlossenen oder freigegebenen Monats (im jetzigen ODER im zurückgespielten Stand).
 * Bewusst eine Grenze statt einzelner Abschnitte: Ein offener Monat zwischen zwei geschützten bleibt ebenfalls beim jetzigen
 * Stand (fail-closed: eher zu viel behalten als Geschütztes überschreiben).
 * @param {any} jetztM @param {any} sicherM @param {string} heute JJJJ-MM-TT
 */
export function wiederherstellungGrenze(jetztM, sicherM, heute) {
  let letzter = heute;
  for (const m of [jetztM, sicherM]) {
    if (!istObjekt(m)) continue;
    for (const mon of [...abgeschlosseneMonate(m), ...freigegebeneMonate(m), ...veroeffentlichteMonate(m)]) { const l = monatLetzter(mon); if (l > letzter) letzter = l; }
  }
  return plusTage(letzter, 1);
}

/** Zuordnung z ab dem Tag g (Zykluslage bleibt): neuer Beginn g, Versatz so, dass jeder Tag ab g denselben Zyklustag hat. */
function abGrenze(z, g, verz) {
  if (z.modellId === BETRIEB_MODELL) return { ...z, gueltigAb: g };
  const modell = verz.get(z.modellId);
  if (!modell || !gueltigesDatum(z.gueltigAb)) return null;
  const v = Number.isInteger(z.versatz) ? z.versatz : 0;
  const n = modell.tage.length;
  return { ...z, gueltigAb: g, versatz: (((zwischen(z.gueltigAb, g) + v) % n) + n) % n };
}

/**
 * Restore Variante B für einen Betrieb (rein). Vor der Grenze (wiederherstellungGrenze) gilt für jede Person, die es in
 * beiden Ständen gibt, das anzuwendende Modell des jetzigen Stands, ab der Grenze das der Sicherung. Personen ohne Änderung
 * vor der Grenze behalten die Liste der Sicherung unverändert. Modelle: Eine Modelldefinition, die der jetzige Stand vor der
 * Grenze verwendet, bleibt die jetzige, wenn die Sicherung sie ändert oder nicht kennt (eine Definition gilt für alle Tage;
 * versionierte Fassungen sind P6 (4)). Ein Ergebnis, das die Prüfung der Zuordnungen nicht besteht oder geschützte Tage
 * dennoch änderte, ist ein Fehler (fail-closed: kein Zurückspielen, Ausnahmeweg Datenrettung).
 * @param {any} jetztM jetziger Betrieb @param {any} sicherM zurückgespielter Betrieb @param {string} heute JJJJ-MM-TT (Europe/Berlin)
 * @returns {{ mandant: any, grenze: string, personenBehalten: number, modelleBehalten: number } | { fehler: { code: string, text: string } }}
 */
export function wiederherstellungGeschuetztBehalten(jetztM, sicherM, heute) {
  const f = (code, text) => ({ fehler: { code, text } });
  if (!istObjekt(jetztM) || !istObjekt(sicherM) || !gueltigesDatum(heute)) return f("FORM", "Der Betrieb ist nicht prüfbar.");
  const g = wiederherstellungGrenze(jetztM, sicherM, heute);
  const vorG = (z) => istObjekt(z) && (z.gueltigAb === null || z.gueltigAb === undefined || z.gueltigAb < g);
  const jetztP = new Map((Array.isArray(jetztM.personen) ? jetztM.personen : []).filter(istObjekt).map((p) => [String(p.id), p]));

  /* 1. Modelle: die der Sicherung, außer der jetzige Stand verwendet ein Modell vor der Grenze und die Sicherung ändert es. */
  const benutztVorG = new Set();
  for (const p of jetztP.values()) for (const z of zuordnungenVon(p)) if (vorG(z) && z.modellId !== BETRIEB_MODELL) benutztVorG.add(z.modellId);
  const jetztVerz = modellVerzeichnis(jetztM);
  const sicherListe = Array.isArray(sicherM[MODELLE_FELD]) ? sicherM[MODELLE_FELD] : [];
  const jetztListe = Array.isArray(jetztM[MODELLE_FELD]) ? jetztM[MODELLE_FELD] : [];
  const sicherVerz = modellVerzeichnis(sicherM);
  let modelleBehalten = 0;
  const modelle = sicherListe.map((x) => {
    if (!istObjekt(x) || !benutztVorG.has(x.id) || !jetztVerz.has(x.id) || gleich(jetztVerz.get(x.id).tage, sicherVerz.get(x.id)?.tage)) return x;
    modelleBehalten++;
    return jetztListe.find((y) => istObjekt(y) && y.id === x.id);
  });
  for (const id of benutztVorG) {
    if (sicherVerz.has(id) || !jetztVerz.has(id)) continue;
    modelleBehalten++;
    modelle.push(jetztListe.find((y) => istObjekt(y) && y.id === id));
  }
  const modellFeld = hat(sicherM, MODELLE_FELD) || modelle.length ? { [MODELLE_FELD]: modelle } : {};
  /** @type {any} */ const basis = { ...sicherM, ...modellFeld };
  const verz = modellVerzeichnis(basis);
  const geaendert = new Set([...jetztVerz.keys()].filter((id) => verz.has(id) && !gleich(jetztVerz.get(id).tage, verz.get(id).tage)));

  /* 2. Zuordnungen je Person (nur Personen in beiden Ständen; eine neue oder entfernte Person hat keinen jetzigen Plan). */
  const zusammengesetzt = new Set();
  let zyklusFehler = false;
  const personen = (Array.isArray(sicherM.personen) ? sicherM.personen : []).map((b) => {
    if (!istObjekt(b)) return b;
    const a = jetztP.get(String(b.id));
    if (!a) return b;
    const z = geaenderteZeitraeume(jetztM, a, basis, b, geaendert);
    if (!z.some((x) => x.von === null || x.von < g)) return b;
    const vor = zuordnungenVon(a).filter(vorG).map((x) => ({ ...x, ...(x.id === null ? { id: "wh-vorher" } : {}),
      ...(x.gueltigBis === null || x.gueltigBis === undefined || x.gueltigBis >= g ? { gueltigBis: plusTage(g, -1) } : {}) }));
    const ids = new Set(vor.map((x) => x.id));
    const nach = [];
    for (const x of zuordnungenVon(b)) {
      if (!istObjekt(x) || (x.gueltigBis !== null && x.gueltigBis !== undefined && x.gueltigBis < g)) continue;
      const x2 = x.id === null ? { ...x, id: "wh-nachher" } : x;
      let y = x2.gueltigAb === null || x2.gueltigAb === undefined || x2.gueltigAb < g ? abGrenze(x2, g, verz) : x2;
      if (!y) { zyklusFehler = true; continue; }                           // Zykluslage nicht bestimmbar: fail-closed
      if (ids.has(y.id)) { let i = 1; let k; do { k = `${String(y.id).slice(0, 34)}-wh${i++}`; } while (ids.has(k)); y = { ...y, id: k }; }
      ids.add(y.id);
      nach.push(y);
    }
    const p = { ...b, [ZUORDNUNG_FELD]: [...vor, ...nach] };
    zusammengesetzt.add(p);
    return p;
  });
  if (zyklusFehler) return f("ZYKLUS", "Eine Zuordnung der Sicherung lässt sich an der Grenze nicht fortsetzen.");
  const mandant = { ...basis, personen };

  /* 3. Gegenprobe: jede zusammengesetzte Liste ist gültig, und vor der Grenze gilt an jedem Tag dasselbe wie jetzt. */
  for (const p of zusammengesetzt) {
    const fehler = pruefeZuordnungen(p[ZUORDNUNG_FELD], verz);
    if (fehler) return f(fehler.code, `Person ${kennung(p.id)}: ${fehler.text}`);
    if (!vorGleich(jetztM, jetztP.get(String(p.id)), mandant, p, g))
      return f("GESCHUETZT", `Person ${kennung(p.id)}: Die geschützten Tage ließen sich nicht erhalten.`);
  }
  return { mandant, grenze: g, personenBehalten: zusammengesetzt.size, modelleBehalten };
}

/** Gleicht das anzuwendende Modell (Art, Modell, Zyklustag) vor der Grenze, abschnittsweise an allen Grenzpunkten beider Listen. */
function vorGleich(altM, altP, neuM, neuP, g) {
  const punkte = new Set();
  for (const z of [...zuordnungenVon(altP), ...zuordnungenVon(neuP)]) {
    if (!istObjekt(z)) continue;
    if (gueltigesDatum(z.gueltigAb)) punkte.add(z.gueltigAb);
    if (gueltigesDatum(z.gueltigBis)) punkte.add(plusTage(z.gueltigBis, 1));
  }
  const tage = [...punkte].filter((d) => d < g).sort();
  const proben = [tage.length ? plusTage(tage[0], -1) : plusTage(g, -1), ...tage, plusTage(g, -1)];
  /* Art, Modell und Zyklustag (eigenes Modell); die Betriebsfolge zählt als „betrieb“ (ihre Tage kommen aus der Einheit). */
  const lage = (m, p, d) => {
    const r = anzuwendendesModell(m, p, d);
    if (r.art !== "modell" || r.quelle !== "zuordnung") return JSON.stringify([r.art, r.modellId ?? null]);
    const l = modellLage(m, /** @type {any} */ (r), d);
    return JSON.stringify([r.modellId, l.index, l.ungueltig ? "ungueltig" : l.tage[l.index]]);
  };
  const verz = modellVerzeichnis(neuM);
  const laenge = Math.max(1, ...[...verz.values()].map((x) => x.tage.length));
  for (const d of proben) for (let i = 0; i < laenge && plusTage(d, i) < g; i++) if (lage(altM, altP, plusTage(d, i)) !== lage(neuM, neuP, plusTage(d, i))) return false;
  return true;
}

/* --------------------------------------------------------------------------
   W87 F15: RESTORE SCHÜTZT AUCH DIE BETRIEBSFOLGE (Betreiberentscheidung 04.12.2026 19:00, F15 — bestätigt)
   Zyklus, Anker und Einheiten (Versatz, Pool) bestimmen die Dienste jeder Person, die keinem eigenen Modell folgt — ohne
   Gültigkeitsbeginn: Eine andere Betriebsfolge aus der Sicherung änderte still jeden vergangenen Tag. Gleiches Prinzip wie
   Variante B (P6 (5)): bis zur Grenze (wiederherstellungGrenze) der jetzige Stand, ab ihr der der Sicherung.
   - Einheitenzuordnung (`zugehoerigkeit`, mit `ab`): zusammengesetzt — vor der Grenze die jetzige, ab ihr die der Sicherung.
   - Betriebsfolge selbst (kein Gültigkeitsbeginn): lässt sich nicht zusammensetzen. Unterscheidet sie sich für eine Einheit,
     der vor der Grenze jemand angehört (jetziger Stand), ist das ein Fehler (409, nichts zurückgespielt; Ausnahmeweg
     Datenrettung). Fail-closed auch für Personen mit eigenem Modell (ihre Lücken und Betriebsabschnitte folgen der Einheit).
   - Wirkungsbeginn der Schichtmodelle: bleibt ohnehin der jetzige (betriebWiederherstellen, Felder außerhalb VOLL_BETRIEB).
   -------------------------------------------------------------------------- */
export const BETRIEBSFOLGE_CODE = "WIEDERHERSTELLEN_BETRIEBSFOLGE";
/** Die Betriebsfolge, wie sie für eine Einheit wirkt (Zyklus, Anker, Versatz; Pool ohne Folge; fehlende Einheit: null). */
function folgeVon(m, eid) {
  const e = (Array.isArray(m.einheiten) ? m.einheiten : []).find((x) => istObjekt(x) && String(x.id) === String(eid));
  if (!e) return "null";
  if (e.pool) return "pool";
  const z = istObjekt(m.zyklus) ? m.zyklus : {};
  const rawVersatz = e.versatzTage !== undefined && e.versatzTage !== null ? e.versatzTage : (e.versatz || 0) * 7;
  const versatz = typeof rawVersatz === "number" && !Number.isFinite(rawVersatz) ? `ungueltig:${rawVersatz}` : rawVersatz;
  return JSON.stringify([Array.isArray(z.tage) ? z.tage : null, z.wochen ?? null, m.anker ?? null, versatz]);
}
const zugeh = (p) => (istObjekt(p) && Array.isArray(p.zugehoerigkeit) ? p.zugehoerigkeit.filter(istObjekt) : []);
const zVor = (z, g) => !z.ab || String(z.ab) < g;

/**
 * Restore der Betriebsfolge für einen Betrieb (rein): zusammengesetzte Einheitenzuordnung oder Fehler.
 * @param {any} jetztM @param {any} sicherM @param {string} heute JJJJ-MM-TT (Europe/Berlin)
 * @returns {{ mandant: any, grenze: string, personenZusammengesetzt: number } | { fehler: { code: string, text: string } }}
 */
export function wiederherstellungBetriebsfolge(jetztM, sicherM, heute) {
  const f = (text) => ({ fehler: { code: BETRIEBSFOLGE_CODE, text } });
  if (!istObjekt(jetztM) || !istObjekt(sicherM) || !gueltigesDatum(heute)) return f("Der Betrieb ist nicht prüfbar.");
  const g = wiederherstellungGrenze(jetztM, sicherM, heute);
  /* 1. Betriebsfolge der Einheiten, denen vor der Grenze jemand angehört (wie sicht.mjs/br-inventur.mjs: ohne Zugehörigkeit zählt `bereich`). */
  const benutzt = new Set();
  for (const p of Array.isArray(jetztM.personen) ? jetztM.personen : []) {
    if (!istObjekt(p)) continue;
    const zListe = zugeh(p).filter((z) => z.einheitId !== undefined && z.einheitId !== null && z.einheitId !== "");
    if (zListe.length) {
      for (const z of zListe) if (zVor(z, g)) benutzt.add(String(z.einheitId));
    } else if (p.bereich !== undefined && p.bereich !== null && p.bereich !== "" && String(p.bereich) !== "ALLE") {
      benutzt.add(String(p.bereich));
    }
  }
  for (const eid of benutzt)
    if (folgeVon(jetztM, eid) !== folgeVon(sicherM, eid))
      return f(`Die Sicherung hat eine andere Betriebsfolge (Zyklus, Anker oder Einheit ${kennung(eid)}) — vergangene und bestätigte Tage änderten sich still.`);
  /* 2. Einheitenzuordnung je Person in beiden Ständen: vor der Grenze die jetzige, ab ihr die der Sicherung. */
  const jetztP = new Map((Array.isArray(jetztM.personen) ? jetztM.personen : []).filter(istObjekt).map((p) => [String(p.id), p]));
  const norm = (l) => l.map((z) => [z.ab ?? null, z.einheitId === undefined || z.einheitId === null ? null : String(z.einheitId)]);
  let n = 0, fehler = null;
  const personen = (Array.isArray(sicherM.personen) ? sicherM.personen : []).map((b) => {
    if (fehler || !istObjekt(b)) return b;
    const a = jetztP.get(String(b.id));
    if (!a || gleich(norm(zugeh(a).filter((z) => zVor(z, g))), norm(zugeh(b).filter((z) => zVor(z, g))))) return b;
    const beiG = einheitAm(b, g);
    if (beiG === null && einheitAm(a, plusTage(g, -1)) !== null) {
      fehler = f(`Person ${kennung(b.id)}: Die Einheitenzuordnung lässt sich an der Grenze nicht fortsetzen.`); return b;
    }
    const vor = zugeh(a).filter((z) => zVor(z, g));
    const nach = zugeh(b).filter((z) => !zVor(z, g));
    const startG = beiG !== null && !nach.some((z) => String(z.ab) === g) ? [{ ab: g, einheitId: beiG }] : [];
    const p = { ...b, zugehoerigkeit: [...vor, ...startG, ...nach] };
    /* Gegenprobe an allen Grenzpunkten: vor der Grenze wie jetzt, ab ihr wie die Sicherung. */
    const punkte = new Set([g, plusTage(g, -1)]);
    for (const z of [...zugeh(a), ...zugeh(b)]) if (gueltigesDatum(z.ab)) { punkte.add(z.ab); punkte.add(plusTage(z.ab, -1)); }
    for (const d of punkte)
      if (einheitAm(p, d) !== einheitAm(d < g ? a : b, d)) {
        fehler = f(`Person ${kennung(b.id)}: Die Einheitenzuordnung lässt sich an der Grenze nicht sicher zusammensetzen.`); return b;
      }
    n++;
    return p;
  });
  if (fehler) return fehler;
  return { mandant: n ? { ...sicherM, personen } : sicherM, grenze: g, personenZusammengesetzt: n };
}

/* --------------------------------------------------------------------------
   PROTOKOLL (nur Kennungen, keine Namen, keine Zeiträume)
   -------------------------------------------------------------------------- */
const kennung = (x) => String(x ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);

/**
 * Zeilen für das Betriebsprotokoll des Servers: je angelegtem, geändertem oder entferntem Schichtmodell und je
 * Zuordnungsänderung eine Zeile mit Kennungen (Modell, Person, Zuordnung) — keine Namen, keine Modellnamen,
 * keine Zeiträume. Höchstens protokollZeilen Zeilen, der Rest als Anzahl.
 * @returns {string[]}
 */
export function schichtzuordnungProtokollZeilen(altB, neuB) {
  const betriebe = (b) => (b && Array.isArray(b.mandanten) ? b.mandanten : []).filter(istObjekt);
  const altNach = new Map(betriebe(altB).map((m) => [m.id, m]));
  const zeilen = [];
  const vergleiche = (alt, neu, text) => {
    const a = new Map((Array.isArray(alt) ? alt : []).filter(istObjekt).map((x) => [x.id, x]));
    const n = new Map((Array.isArray(neu) ? neu : []).filter(istObjekt).map((x) => [x.id, x]));
    for (const [id, x] of n) {
      const v = a.get(id);
      if (!v) zeilen.push(text("angelegt", id, x));
      else if (!gleich(v, x)) zeilen.push(text("geändert", id, x));
    }
    for (const [id, v] of a) if (!n.has(id)) zeilen.push(text("entfernt", id, v));
  };
  for (const m of betriebe(neuB)) {
    const alt = altNach.get(m.id);
    if (!alt) continue;                                                       // neuer Betrieb: kein Wechsel
    vergleiche(alt[MODELLE_FELD], m[MODELLE_FELD], (art, id) => `Schichtmodell ${kennung(id)} ${art}`);
    const altP = new Map((Array.isArray(alt.personen) ? alt.personen : []).filter(istObjekt).map((p) => [String(p.id), p]));
    const neuIds = new Set((Array.isArray(m.personen) ? m.personen : []).filter(istObjekt).map((p) => String(p.id)));
    /* Entfernte Person (Review #263): ihre Zuordnungen verschwinden mit — je Zuordnung eine Zeile, nur Kennungen. */
    for (const [pid, v] of altP) if (!neuIds.has(pid))
      vergleiche(v[ZUORDNUNG_FELD], [], (art, id, x) => `Schichtmodell-Zuordnung ${kennung(id)} ${art} (Person entfernt): Person ${kennung(pid)}, Modell ${kennung(x && x.modellId)}`);
    for (const p of (Array.isArray(m.personen) ? m.personen : []).filter(istObjekt)) {
      const v = altP.get(String(p.id));
      vergleiche(v ? v[ZUORDNUNG_FELD] : [], p[ZUORDNUNG_FELD], (art, id, x) =>
        `Schichtmodell-Zuordnung ${kennung(id)} ${art}: Person ${kennung(p.id)}, Modell ${kennung(x && x.modellId)}`);
    }
  }
  const G = SCHICHTMODELL_GRENZEN.protokollZeilen;
  return zeilen.length > G ? [...zeilen.slice(0, G), `Schichtmodelle: ${zeilen.length - G} weitere Änderungen`] : zeilen;
}

/**
 * W189 (F31 a): die Schichtmodelle eines Betriebs, deren Folge mit Wirkung HEUTE ODER KÜNFTIG die Dienstart nennt (für die
 * Sperre des Archivierens, lib/dienstart-archiv.mjs). Gezählt werden die heute geltende Folge (letzte Fassung mit
 * gueltigAb ≤ heute, sonst die Grundfassung) und jede Fassung mit gueltigAb > heute. Abgelöste Fassungen und eine
 * abgelöste Grundfassung sperren nicht — sie behalten den Bezug für die Historie. Nur Kennung und Name.
 * Ohne `heute` zählt jede Folge (fail-closed).
 * @param {any} m Betrieb @param {string} dienstId @param {string} [heute] @returns {{ id: string, name: string }[]}
 */
export function modelleMitDienstartBetrieb(m, dienstId, heute) {
  const id = String(dienstId);
  const nennt = (tage) => Array.isArray(tage) && tage.map(String).includes(id);
  const roh = istObjekt(m && m[FASSUNGEN_FELD]) ? m[FASSUNGEN_FELD] : {};
  return [...modellVerzeichnis(m).values()].filter((x) => {
    if (typeof heute !== "string" || !gueltigesDatum(heute))
      return nennt(x.tage) || (Array.isArray(roh[x.id]) ? roh[x.id] : []).some((f) => istObjekt(f) && nennt(f.tage));
    const liste = fassungenVon(m, x.id);
    const bisHeute = liste.filter((f) => f.gueltigAb <= heute);
    const geltend = bisHeute.length ? bisHeute[bisHeute.length - 1].tage : x.tage;
    return nennt(geltend) || liste.some((f) => f.gueltigAb > heute && nennt(f.tage));
  }).map((x) => ({ id: x.id, name: typeof x.name === "string" && x.name ? x.name : x.id }));
}
