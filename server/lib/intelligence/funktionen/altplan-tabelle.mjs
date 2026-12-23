/* ==========================================================================
   INTELLIGENCE — F7A: GELESENE TABELLE → ZEILEN DER VORSCHAU (WP-I19 Teil 2)

   Eingabe: die Zellen EINES Tabellenblatts, wie sie der Import-Parser liefert (parser.mjs, `blaetter[].zeilen`). Ausgabe: genau die
   Zeilenform von `altplanVorschau`. Rein deterministisch: kein Modell, kein Netz, keine Datei, nichts gespeichert oder protokolliert.

   Zwei Aufbauten:
     liste   Person | Datum | Schichtkürzel [| Beginn | Ende]           eine Zeile je Dienst
     matrix  Person | 01.11.2026 | 02.11.2026 | …                       eine Spalte je Tag, leere Zelle = keine Angabe

   Nichts wird geraten: unbekannter oder mehrdeutiger Kopf, fehlendes Jahr, doppelte Tagesspalte oder mehr Zeilen als die Vorschau
   nimmt → „nicht_erkannt“ (nie ein abgeschnittenes Teilergebnis). Eine einzelne unlesbare Zeile wird mit Zeilennummer und Grund
   gemeldet. Die Antwort „nicht_erkannt“ und die Meldungen tragen keine Zellinhalte.
   ========================================================================== */
import { zellText, datumAusZelle, kopfNormalisieren, FELD_SYNONYME } from "../../import/personen.mjs";
import { ALTPLAN_GRENZEN } from "./altplan.mjs";

const KOPF_SUCHE = 10; // Titelzeilen vor dem Kopf
const SYN = Object.freeze({
  personalnummer: FELD_SYNONYME.personalnummer,
  vorname: [...FELD_SYNONYME.vorname, "vorn"],
  nachname: [...FELD_SYNONYME.nachname.filter((s) => s !== "name"), "nachn"],
  name: ["name", "mitarbeiter", "mitarbeiterin", "person", "beschaeftigte", "beschaeftigter"],
  datum: ["datum", "dienstdatum", "kalendertag", "tag", "date"],
  kuerzel: ["kuerzel", "dienst", "schicht", "dienstart", "schichtkuerzel", "dienstkuerzel"],
  beginn: ["beginn", "von", "start", "dienstbeginn"],
  ende: ["ende", "bis", "dienstende"],
});
export const ALTPLAN_SYN = SYN;
const PERSONENFELDER = ["personalnummer", "vorname", "nachname", "name"];
const TAG_OHNE_JAHR = /^(\d{1,2})\.(\d{1,2})\.$/;
const nichtErkannt = (grund) => ({ status: "nicht_erkannt", grund });

const feldVon = (zelle) => {
  const k = kopfNormalisieren(zellText(zelle));
  return k ? Object.keys(SYN).find((f) => SYN[f].includes(k)) || null : null;
};

/** Spaltenkopf als Tag: `{ datum }`, `{ ohneJahr: true }` (Jahr fehlt und wurde nicht genannt) oder null. */
function tagVon(zelle, jahr) {
  const d = datumAusZelle(zelle);
  if (d.wert) return { datum: d.wert };
  const m = TAG_OHNE_JAHR.exec(zellText(zelle));
  if (!m) return null;
  if (!jahr) return { ohneJahr: true };
  const w = datumAusZelle(`${m[1]}.${m[2]}.${jahr}`);
  return w.wert ? { datum: w.wert } : null;
}

/** Kopfzeile prüfen: `{ aufbau, felder, tage }`, `{ grund }` (erkannt, aber nicht eindeutig) oder null (kein Kopf). */
function kopfLesen(zeile, jahr) {
  const felder = {}, tage = [];
  let doppelt = false, ohneJahr = false;
  zeile.forEach((zelle, i) => {
    const f = feldVon(zelle);
    if (f) { if (f in felder) doppelt = true; else felder[f] = i; return; }
    const t = tagVon(zelle, jahr);
    if (t && t.ohneJahr) ohneJahr = true; else if (t) tage.push({ spalte: i, datum: t.datum });
  });
  if (!PERSONENFELDER.some((f) => f in felder)) return null;
  const liste = "datum" in felder && "kuerzel" in felder;
  const matrix = !("datum" in felder) && !("kuerzel" in felder) && (tage.length > 0 || ohneJahr);
  if (!liste && !matrix) return null;
  if (matrix && ohneJahr) return { grund: "jahr_fehlt" };
  if (doppelt || (matrix && new Set(tage.map((t) => t.datum)).size !== tage.length)) return { grund: "spalten_mehrdeutig" };
  return { aufbau: liste ? "liste" : "matrix", felder, tage: liste ? [] : tage };
}

/** Personenangaben einer Zeile; „Nachname, Vorname“ in der Namensspalte wird getrennt. */
function personVon(zeile, felder) {
  const p = {};
  for (const f of PERSONENFELDER) if (f in felder) { const t = zellText(zeile[felder[f]]); if (t) p[f] = t; }
  const teile = p.name ? p.name.split(",").map((s) => s.trim()) : [];
  if (teile.length === 2 && teile[0] && teile[1] && !p.nachname && !p.vorname) { delete p.name; p.nachname = teile[0]; p.vorname = teile[1]; }
  return p;
}
const zeit = (zelle) => { const m = /^([01]?\d|2[0-3]):([0-5]\d)(:00)?$/.exec(zellText(zelle)); return m ? `${m[1].padStart(2, "0")}:${m[2]}` : null; };

/**
 * @param {unknown} tabelle Zeilen mit Zellen (erste gefundene Kopfzeile zählt)
 * @param {{ jahr?: number }} [o] Jahr für Tagesspalten ohne Jahreszahl — nur ausdrücklich genannt, nie aus der Uhr
 */
export function altplanZeilenAusTabelle(tabelle, o = {}) {
  if (!Array.isArray(tabelle)) return nichtErkannt("kopf");
  const jahr = Number.isInteger(o.jahr) && o.jahr >= 2000 && o.jahr <= 2199 ? o.jahr : null;
  let kopf = null, ab = 0;
  for (let i = 0; i < Math.min(tabelle.length, KOPF_SUCHE); i++) {
    const k = Array.isArray(tabelle[i]) ? kopfLesen(tabelle[i], jahr) : null;
    if (k) { kopf = k; ab = i + 1; break; }
  }
  if (!kopf) return nichtErkannt("kopf");
  if (kopf.grund) return nichtErkannt(kopf.grund);

  const zeilen = [], herkunft = [], uebersprungen = [];
  const zuLang = (w) => Object.values(w).some((v) => v.length > ALTPLAN_GRENZEN.feldLaenge);
  for (let i = ab; i < tabelle.length; i++) {
    const z = tabelle[i], nr = i + 1;
    if (!Array.isArray(z) || z.every((c) => !zellText(c))) continue;
    const person = personVon(z, kopf.felder);
    if (!Object.keys(person).length) { uebersprungen.push({ zeile: nr, grund: "person" }); continue; }
    if (kopf.aufbau === "liste") {
      const d = datumAusZelle(z[kopf.felder.datum]);
      if (!d.wert) { uebersprungen.push({ zeile: nr, grund: "datum" }); continue; }
      const zl = { ...person, datum: d.wert, kuerzel: zellText(z[kopf.felder.kuerzel]) };
      if (zuLang(zl)) { uebersprungen.push({ zeile: nr, grund: "zu_lang" }); continue; }
      for (const f of ["beginn", "ende"]) { const w = f in kopf.felder ? zeit(z[kopf.felder[f]]) : null; if (w) zl[f] = w; }
      zeilen.push(zl); herkunft.push({ zeile: nr });
    } else {
      for (const t of kopf.tage) {
        const kuerzel = zellText(z[t.spalte]);
        if (!kuerzel) continue;
        const zl = { ...person, datum: t.datum, kuerzel };
        if (zuLang(zl)) { uebersprungen.push({ zeile: nr, grund: "zu_lang" }); continue; }
        zeilen.push(zl); herkunft.push({ zeile: nr, spalte: t.spalte + 1 });
      }
    }
    if (zeilen.length > ALTPLAN_GRENZEN.zeilen) return nichtErkannt("zu_gross");
  }
  return { status: "ok", aufbau: kopf.aufbau, zeilen, herkunft, uebersprungen };
}
