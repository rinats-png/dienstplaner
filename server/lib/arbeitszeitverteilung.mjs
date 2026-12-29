/* ==========================================================================
   ARBEITSZEITVERTEILUNG JE PERSON (Betreiberentscheidung 2026-12-12 Nr. 1 und 2)

   Wer keiner Schichtfolge folgt (Springer, Geschäftszimmer, Verwaltung, ohne
   Einheit, Betrieb ohne Folge), dessen Arbeitspflicht an einem Tag kennt die
   Planrechnung nicht. Bis hierher wurde bezahlte Abwesenheit dann still mit
   0 h bewertet. Jetzt gilt:
   - Hinterlegt die Leitung eine Verteilung (Arbeitstage, optional Stunden je
     Tag), ist ein Arbeitstag der Verteilung ein Tag mit Arbeitspflicht; die
     Gutschrift ist das Tagessoll des Tages (gutschriftTag, monatssoll.mjs;
     Betreiberentscheidung 15.12.2026): Wochenstunden / Zahl der Arbeitstage
     (40 h / 5 = 8 h; 24 h / 3 = 8 h), bei hinterlegten Stunden je Tag im
     Verhältnis dieser Stunden — die Woche ergibt immer die Wochenstunden.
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
import { zeitraumImJahr } from "./beschaeftigung.mjs";
import { dow } from "./schutzpruefung.mjs";
import { feiertag } from "./feiertage.mjs";
import { einheitAm, landFuerEinheit, ohneSchichtfolge, schichtmodellWirkungAm, schichtmodellLageAm } from "./fachpruefung.mjs";
const TAG_DATUM = /^(\d{4})-(\d{2})-(\d{2})$/;
function gueltigesDatum(s) {
  const t = typeof s === "string" ? TAG_DATUM.exec(s) : null;
  if (!t) return false;
  return new Date(Date.UTC(Number(t[1]), Number(t[2]) - 1, Number(t[3]))).toISOString().slice(0, 10) === s;
}

export const AZV_FELD = "arbeitszeitverteilung";
export const AZV_UNGUELTIG_CODE = "ARBEITSZEITVERTEILUNG_UNGUELTIG";
export const AZV_MAX_EINTRAEGE = 60;
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const alsZahl = (x) => {
  if (typeof x === "number") return Number.isFinite(x) ? x : null;
  if (typeof x === "string" && x.trim() !== "") {
    const n = Number(x);
    return Number.isFinite(n) ? n : null;
  }
  return null;
};

/** Fehlertext für einen Eintrag, sonst null. @param {any} e @returns {string | null} */
export function azvEintragFehler(e) {
  if (!istObjekt(e)) return "Ein Eintrag der Arbeitszeitverteilung hat keine gültige Form.";
  if (Object.keys(e).some((k) => !["ab", "tage", "stunden"].includes(k))) return "Die Arbeitszeitverteilung enthält ein unbekanntes Feld.";
  if (!gueltigesDatum(e.ab)) return "Die Arbeitszeitverteilung braucht ein gültiges Datum „gilt ab“.";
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
  const w = alsZahl(wochenstunden);
  return w !== null && w > 0 ? Math.round((w / e.tage.length) * 100) / 100 : null;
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

/** Folgt die Person am Tag der Folge des Betriebs und besteht diese nur aus freien Tagen? So beginnt jeder neue Betrieb
    (leerbetrieb.mjs), der Dienste einzeln einteilt. @param {any} m @param {any} p @param {string} d */
export function nurFreieFolge(m, p, d) {
  const tage = m.zyklus && m.zyklus.tage;
  if (!tage || !tage.length || tage.some((t) => t && t !== "-")) return false;
  return !schichtmodellWirkungAm(d, m) || schichtmodellLageAm(m, p, d).quelle === "betrieb";
}

/** Zählt am Tag die Arbeitszeitverteilung statt der Schichtfolge? Ohne Folge immer; bei nur freier Folge allein dann,
    wenn an der Person eine Verteilung gilt — ohne sie bleibt dort alles wie bisher. */
export function verteilungStattFolge(m, p, d, eid = einheitAm(p, d)) {
  return ohneSchichtfolge(m, p, d, eid) || (nurFreieFolge(m, p, d) && !!azvAm(p, d));
}

/**
 * WORAUF die Zeitgutschrift bezahlter Abwesenheit an einem Tag beruht — nur die Grundlage für Hinweise der Oberfläche:
 *   { folge: true }              die Person folgt einer Schichtfolge
 *   { verteilung: true }         ohne Folge, Arbeitstag der Verteilung
 *   { stunden: 0 }               ohne Folge, kein Arbeitstag der Verteilung oder Feiertag
 *   { offen: true }              ohne Folge und ohne (brauchbare) Verteilung — ungeklärt, keine Gutschrift
 * Die HÖHE rechnet allein gutschriftTag (monatssoll.mjs, Betreiberentscheidung 15.12.2026): das Tagessoll des Tags. Diese
 * Funktion nennt deshalb an einem Arbeitstag keine Stunden mehr (bisher die hinterlegten, ohne Bezug auf die Wochenstunden).
 * @param {any} m @param {any} p @param {string} d
 * @returns {{ folge: true } | { verteilung: true } | { stunden: 0 } | { offen: true }}
 */
export function gutschriftGrundlage(m, p, d) {
  const eid = einheitAm(p, d);
  if (!verteilungStattFolge(m, p, d, eid)) return { folge: true };
  const t = azvTag(p, d);
  if (!t || t.stunden === null) return { offen: true };
  if (!t.arbeitstag || feiertag(d, landFuerEinheit(m, eid))) return { stunden: 0 };
  return { verteilung: true };
}

/** Summe der Tagesstunden eines Eintrags (zum Abgleich mit den Wochenstunden in der Oberfläche). */
export function azvWochensumme(e, wochenstunden) {
  if (!e) return null;
  let s = 0;
  for (const wt of e.tage) { const h = azvStunden(e, wochenstunden, wt); if (h === null) return null; s += h; }
  return Math.round(s * 100) / 100;
}

/* --------------------------------------------------------------------------
   URLAUB NACH ARBEITSTAGEN (Betreiberentscheidung 2026-12-12 Nr. 2)

   Vorbelegung: betrieblicher Referenzwert der Fünftagewoche (einstellungen.urlaubsanspruch, sonst 30) × Arbeitstage / 5
   — 5 = 30, 4 = 24, 3 = 18, 2 = 12. Wochenstunden spielen keine Rolle. Bruchteile (etwa 28 × 3 / 5 = 16,8) werden
   NICHT gerundet: Eine Rundungsregel ist nicht festgelegt; die Leitung entscheidet beim Übernehmen.
   Die Vorbelegung ist ein Vorschlag — ein gespeicherter Anspruch wird nie überschrieben.
   -------------------------------------------------------------------------- */
/** Referenzwert der Fünftagewoche. @param {any} m */
export function urlaubsReferenz(m) {
  const r = alsZahl(m && m.einstellungen ? m.einstellungen.urlaubsanspruch : undefined);
  return r !== null && r > 0 ? r : 30;
}
/** Anspruch nach Zahl der Arbeitstage (1–7), sonst null. @param {any} m @param {number} n */
export function anspruchNachArbeitstagen(m, n) {
  if (!Number.isInteger(n) || n < 1 || n > 7) return null;
  return Math.round(urlaubsReferenz(m) * n / 5 * 100) / 100;
}
/**
 * Vorschlag für ein Jahr: nach dem Eintrag, der am ersten Beschäftigungstag des Jahres gilt (sonst dem ersten im Jahr).
 * wechsel: Die Arbeitstage ändern sich im Jahr — eine anteilige Rechnung macht CENTRIC nicht (Regel offen).
 * @param {any} m @param {any} p @param {number} jahr @returns {null | { tage: number, anspruch: number | null, wechsel: boolean }}
 */
export function anspruchVorschlag(m, p, jahr) {
  const von = `${jahr}-01-01`, bis = `${jahr}-12-31`;
  const eintritt = p && zeitraumImJahr(p, jahr).eintritt;
  const start = typeof eintritt === "string" && eintritt > von ? eintritt.slice(0, 10) : von;
  const liste = azvEintraege(p);
  const e = azvAm(p, start) || liste.find((x) => x.ab > start && x.ab <= bis) || null;
  if (!e) return null;
  const wechsel = liste.some((x) => x !== e && x.ab > start && x.ab <= bis && JSON.stringify([...x.tage].sort()) !== JSON.stringify([...e.tage].sort()));
  return { tage: e.tage.length, anspruch: anspruchNachArbeitstagen(m, e.tage.length), wechsel };
}
