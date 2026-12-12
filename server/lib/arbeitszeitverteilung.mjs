/* ==========================================================================
   ARBEITSZEITVERTEILUNG JE PERSON (Betreiberentscheidung 2026-12-12 Nr. 1 und 2)

   Wer keiner Schichtfolge folgt (Springer, Geschäftszimmer, Verwaltung, ohne
   Einheit, Betrieb ohne Folge), dessen Arbeitspflicht an einem Tag kennt die
   Planrechnung nicht. Bis hierher wurde bezahlte Abwesenheit dann still mit
   0 h bewertet. Jetzt gilt:
   - Hinterlegt die Leitung eine Verteilung (Arbeitstage, optional Stunden je
     Tag), ist ein Arbeitstag der Verteilung ein Tag mit Arbeitspflicht; die
     Gutschrift ist die Stundenzahl des Tages — ausdrücklich hinterlegt oder
     Wochenstunden / Zahl der Arbeitstage (40 h / 5 = 8 h; 24 h / 3 = 8 h).
     Ein Fünftel gibt es nur bei hinterlegten fünf Tagen, nie pauschal.
   - Fehlt sie, bleibt der Tag ungeklärt: keine Gutschrift, aber gezählt und
     als Befund gemeldet (kein unterstelltes Arbeitsmodell).
   Beschäftigte MIT Schichtfolge rechnen unverändert (Plan der Folge).

   Feldform an der Person (fehlt oder null: nicht hinterlegt):
     arbeitszeitverteilung: [{ ab: "JJJJ-MM-TT", tage: [0..6] (0 = Montag),
                               stunden?: { "<Tag>": Stunden } (genau für tage) }]
   Ein Eintrag gilt ab `ab` bis zum nächsten — so bleiben unterjährige
   Wechsel nachvollziehbar. Abgeschlossene Monate rechnen mit dem Freeze
   (isteinfrieren.mjs), eine spätere Änderung erreicht sie nicht.

   Rein: kein Netz, keine Ablage.
   ========================================================================== */
import { dow } from "./schutzpruefung.mjs";
import { feiertag } from "./feiertage.mjs";
import { einheitAm, landFuerEinheit, ohneSchichtfolge } from "./fachpruefung.mjs";

export const AZV_FELD = "arbeitszeitverteilung";
export const AZV_UNGUELTIG_CODE = "ARBEITSZEITVERTEILUNG_UNGUELTIG";
export const AZV_MAX_EINTRAEGE = 60;
const TAG_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Fehlertext für einen Eintrag, sonst null. @param {any} e @returns {string | null} */
export function azvEintragFehler(e) {
  if (!istObjekt(e)) return "Ein Eintrag der Arbeitszeitverteilung hat keine gültige Form.";
  if (Object.keys(e).some((k) => !["ab", "tage", "stunden"].includes(k))) return "Die Arbeitszeitverteilung enthält ein unbekanntes Feld.";
  if (typeof e.ab !== "string" || !TAG_RE.test(e.ab)) return "Die Arbeitszeitverteilung braucht ein gültiges Datum „gilt ab“.";
  const t = e.tage;
  if (!Array.isArray(t) || !t.length || t.length > 7 || t.some((x) => !Number.isInteger(x) || x < 0 || x > 6) || new Set(t).size !== t.length)
    return "Die Arbeitszeitverteilung braucht mindestens einen Arbeitstag (Montag bis Sonntag, jeder höchstens einmal).";
  if (e.stunden !== undefined && e.stunden !== null) {
    if (!istObjekt(e.stunden)) return "Die Stunden je Arbeitstag haben keine gültige Form.";
    const k = Object.keys(e.stunden);
    if (k.length !== t.length || !t.every((x) => Object.prototype.hasOwnProperty.call(e.stunden, String(x))))
      return "Stunden je Tag gibt es für jeden Arbeitstag oder für keinen.";
    if (k.some((x) => { const h = e.stunden[x]; return typeof h !== "number" || !Number.isFinite(h) || h <= 0 || h > 24; }))
      return "Die Stunden je Arbeitstag liegen über 0 und höchstens bei 24.";
  }
  return null;
}

/** Wertform des Feldes (fehlt, null oder Liste gültiger Einträge mit verschiedenen Daten). @param {unknown} w @returns {string | null} */
export function azvWertFehler(w) {
  if (w === undefined || w === null) return null;
  if (!Array.isArray(w) || w.length > AZV_MAX_EINTRAEGE) return "Die Arbeitszeitverteilung ist keine gültige Liste.";
  for (const e of w) { const f = azvEintragFehler(e); if (f) return f; }
  if (new Set(w.map((e) => e.ab)).size !== w.length) return "Zwei Einträge der Arbeitszeitverteilung gelten ab demselben Tag.";
  return null;
}

/**
 * Wertform an jeder Person eines Bestands (wie anonymWertFehler, rechte.mjs): neu gesetzte oder geänderte Werte müssen
 * gültig sein; ein unverändert zurückgeschriebener Altwert blockiert das Speichern anderer Daten nicht. Rein.
 * @param {any} alt gespeicherter Bestand (null: alles neu) @param {any} neu @returns {string | null}
 */
export function arbeitszeitverteilungWertFehler(alt, neu) {
  const liste = (/** @type {any} */ x) => (x && Array.isArray(x.mandanten) ? x.mandanten : []).filter((m) => m && typeof m === "object");
  for (const m of liste(neu)) {
    for (const p of Array.isArray(m.personen) ? m.personen : []) {
      if (!istObjekt(p)) continue;
      const f = azvWertFehler(p[AZV_FELD]);
      if (!f) continue;
      const wert = JSON.stringify(p[AZV_FELD]);
      const unveraendert = liste(alt).some((a) => a.id === m.id && Array.isArray(a.personen)
        && a.personen.some((v) => v && String(v.id) === String(p.id) && JSON.stringify(v[AZV_FELD]) === wert));
      if (!unveraendert) return f;
    }
  }
  return null;
}

/** Die Einträge einer Person, gültig und nach `ab` sortiert (ungültige Altwerte zählen nicht: ungeklärt). */
export function azvEintraege(p) {
  const w = p ? p[AZV_FELD] : null;
  if (!Array.isArray(w) || azvWertFehler(w)) return [];
  return [...w].sort((a, b) => (a.ab < b.ab ? -1 : a.ab > b.ab ? 1 : 0));
}

/** Der am Tag geltende Eintrag oder null. @param {any} p @param {string} d */
export function azvAm(p, d) {
  let t = null;
  for (const e of azvEintraege(p)) if (e.ab <= d) t = e;
  return t;
}

/** Stunden an einem Arbeitstag des Eintrags — hinterlegt oder Wochenstunden / Zahl der Arbeitstage; null: nicht bestimmbar. */
export function azvStunden(e, wochenstunden, wt) {
  if (!e || !e.tage.includes(wt)) return 0;
  if (istObjekt(e.stunden)) return e.stunden[String(wt)];
  const w = Number(wochenstunden);
  return Number.isFinite(w) && w > 0 ? Math.round((w / e.tage.length) * 100) / 100 : null;
}

/**
 * Der Tag nach der Verteilung: null ohne geltenden Eintrag; sonst { arbeitstag, stunden } (stunden null: Wochenstunden fehlen).
 * @param {any} p @param {string} d
 */
export function azvTag(p, d) {
  const e = azvAm(p, d);
  if (!e) return null;
  const wt = dow(d);
  return { arbeitstag: e.tage.includes(wt), stunden: azvStunden(e, p.wochenstunden, wt) };
}

/**
 * Grundlage der Zeitgutschrift bezahlter Abwesenheit an einem Tag:
 *   { folge: true }              die Person folgt einer Schichtfolge — Gutschrift wie bisher nach dem Plan
 *   { stunden: h }               ohne Folge, nach der Verteilung (0 an Nicht-Arbeitstagen und Feiertagen)
 *   { offen: true }              ohne Folge und ohne (brauchbare) Verteilung — ungeklärt, keine Gutschrift
 * Feiertag: kein Gutschrifttag — das Soll (Wochenstunden / 5 je Werktag ohne Feiertag) zählt ihn schon nicht.
 * @param {any} m @param {any} p @param {string} d
 */
export function gutschriftGrundlage(m, p, d) {
  const eid = einheitAm(p, d);
  if (!ohneSchichtfolge(m, p, d, eid)) return { folge: true };
  const t = azvTag(p, d);
  if (!t || t.stunden === null) return { offen: true };
  if (!t.arbeitstag || feiertag(d, landFuerEinheit(m, eid))) return { stunden: 0 };
  return { stunden: t.stunden };
}

/** Summe der Tagesstunden eines Eintrags (zum Abgleich mit den Wochenstunden in der Oberfläche). */
export function azvWochensumme(e, wochenstunden) {
  if (!e) return null;
  let s = 0;
  for (const wt of e.tage) { const h = azvStunden(e, wochenstunden, wt); if (h === null) return null; s += h; }
  return Math.round(s * 100) / 100;
}
