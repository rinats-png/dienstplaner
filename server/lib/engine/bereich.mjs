/* ==========================================================================
   RECHENKERN — BEREICHE (E-15, docs/acc45/E15-SCHNITT.md)

   Besetzung, Verlauf und Prüfung je Einheit. Rein (kein React, kein DOM, kein Netz), dieselbe Rechnung auf Client
   und Server; die Eingabe wird nie verändert (Zwischenspeicher je Bestand wie plan.mjs).

   Grundsätze (Betreiberentscheidung E-15):
   - Bereichswerte kommen nur aus dem Bedarf je Einheit (`einheiten[].bedarf`, einheitsbedarf.mjs). Ein
     betriebsweiter Wert (`dienstart.mindest`) erscheint nie als Bereichswert, auch nicht anteilig.
   - Fehlt der Bedarf einer Einheit für eine Dienstart, ist `soll` null und `bedarfOffen` gesetzt — die Oberfläche
     zeigt „kein Bedarf hinterlegt“. Ist-Besetzung und Personen stehen trotzdem da.
   - Zurechnung (einsatzEinheitAm): Eine Person zählt an einem Tag in genau einer Einheit —
       1. ausdrückliche Tageszuordnung `einsatzbereiche["Person|Tag"]` (Springer, Aushilfe; E-15 Schritt 3),
       2. Einsatz aus dem Branchenmodul Rotation (nur bei aktivem Modul),
       3. Zugehörigkeit am Tag (einheitAm).
     Liegt das Ergebnis im Springerpool oder gibt es keins, zählt die Person in keiner Einheit („ohne
     Einsatzbereich“), wohl aber im ganzen Betrieb.
   ========================================================================== */
import { einheitAm, landFuerEinheit } from "../fachpruefung.mjs";
import { feiertag } from "../feiertage.mjs";
import { dow, addDays } from "../regelwerk.mjs";
import { einsatzEinheitRotation, rotationIndex } from "../modul-rotation.mjs";
import { memo, besetzung, aktive } from "./plan.mjs";
import { pruefen } from "./befunde.mjs";
import { EINSATZ_ANDERE } from "../einsatzbereiche.mjs";

export { EINSATZ_ANDERE };

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const liste = (w) => (Array.isArray(w) ? w.filter(istObjekt) : []);

/** Die Einheit mit dieser Kennung (oder null), O(1) über memoisierten Snapshot-Index. */
export function einheitVon(m, eid) {
  if (eid === null || eid === undefined || !m) return null;
  const ix = memo(m, "bereichEinheitById", () => {
    const map = new Map();
    for (const e of liste(m.einheiten)) {
      const k = String(e.id);
      if (!map.has(k)) map.set(k, e);
    }
    return map;
  });
  return ix.get(String(eid)) || null;
}

function rotationIdxFuer(m) {
  if (!m || !istObjekt(m.rotationen)) return null;
  return memo(m, "bereichRotationIdx", () => rotationIndex(m.rotationen));
}

/** Einheiten, für die es Bereichswerte geben kann: alle außer dem Springerpool. */
export const bereichsEinheiten = (m) => liste(m && m.einheiten).filter((e) => e.pool !== true);

/** Trägt die Einheit für mindestens eine Dienstart einen Bedarf? */
export function einheitHatBedarf(m, eid) {
  const e = einheitVon(m, eid);
  return !!e && istObjekt(e.bedarf) && Object.keys(e.bedarf).length > 0;
}

/**
 * Die Einheit, in der eine Person an einem Tag eingesetzt ist (Regel oben), oder null („ohne Einsatzbereich“).
 * @param {any} m @param {any} p Person @param {string} d Tag
 */
export function einsatzEinheitAm(m, p, d) {
  return einsatzZurechnungAm(m, p, d).einheit;
}

/**
 * Zurechnung mit Grund (W13 L-2): { einheit, art } — art "einheit" (zählt in `einheit`), "pool" (Springerpool, in
 * keiner Einheit), "andere" (in der Sicht der Schichtverantwortung: anderswo eingesetzt, EINSATZ_ANDERE) oder
 * "keine" (weder Zuordnung noch Zugehörigkeit).
 * @param {any} m @param {any} p Person @param {string} d Tag @returns {{ einheit: (string|null), art: string }}
 */
export function einsatzZurechnungAm(m, p, d) {
  if (!p) return { einheit: null, art: "keine" };
  return memo(m, `einsZ|${p.id}|${d}`, () => {
    let eid = null;
    const z = istObjekt(m.einsatzbereiche) ? m.einsatzbereiche[`${p.id}|${d}`] : undefined;
    if (z === EINSATZ_ANDERE) return { einheit: null, art: "andere" };
    if (z !== undefined && z !== null && einheitVon(m, z)) eid = z;
    else eid = einsatzEinheitRotation(m, p.id, d, rotationIdxFuer(m));
    if (eid === null || eid === undefined || !einheitVon(m, eid)) eid = einheitAm(p, d);
    const e = einheitVon(m, eid);
    if (!e) return { einheit: null, art: "keine" };
    return e.pool === true ? { einheit: null, art: "pool" } : { einheit: e.id, art: "einheit" };
  });
}

/**
 * Bedarf einer Einheit für eine Dienstart an einem Tag, oder null (kein Bedarf hinterlegt). Feiertage heben auf
 * den So-Wert an (wie mindestFuer; Bundesland der Einheit). Ein ungültiger Altwert gilt als nicht hinterlegt.
 */
export function bedarfEinheitFuer(m, eid, daId, d) {
  const e = einheitVon(m, eid);
  if (!e || e.pool === true || !istObjekt(e.bedarf) || !istObjekt(e.bedarf[daId])) return null;
  const s = e.bedarf[daId];
  const w = dow(d);
  const feld = w === 6 ? "so" : w === 5 ? "sa" : w === 4 ? "fr" : "mo_do";
  const ok = (v) => Number.isInteger(v) && v >= 0;
  if (!ok(s[feld])) return null;
  if (feiertag(d, landFuerEinheit(m, e.id))) return ok(s.so) ? Math.max(s[feld], s.so) : null;
  return s[feld];
}

/**
 * Besetzung einer Einheit an einem Tag je Dienstart: { [daId]: { da, personen, anzahl, soll, diff, status, bedarfOffen? } }.
 * `soll` und `diff` sind null, wenn kein Bedarf hinterlegt ist (dann bedarfOffen: true, status "offen").
 */
export function besetzungEinheit(m, eid, d) {
  return memo(m, `besE|${eid}|${d}`, () => {
    const b = besetzung(m, d);
    const out = {};
    for (const [k, e] of Object.entries(b)) {
      const personen = e.personen.filter((p) => einsatzEinheitAm(m, p, d) === eid);
      const soll = bedarfEinheitFuer(m, eid, k, d);
      const x = { da: e.da, personen, anzahl: personen.length, soll, diff: soll === null ? null : personen.length - soll };
      x.status = soll === null ? "offen" : x.diff < -1 ? "danger" : x.diff < 0 ? "warn" : "ok";
      if (soll === null) x.bedarfOffen = true;
      out[k] = x;
    }
    return out;
  });
}

/** Wer an einem Tag eingeteilt ist und in keiner Einheit zählt (Springer ohne Zuordnung, ohne Zugehörigkeit). */
export function ohneEinsatzbereich(m, d) {
  return Object.values(besetzung(m, d)).flatMap((e) => e.personen).filter((p) => einsatzEinheitAm(m, p, d) === null);
}

/** Dasselbe nach Grund getrennt (W13 L-2): { pool, keine, andere } — Springerpool ist nicht „ohne Zuordnung“. */
export function ohneEinsatzbereichNachGrund(m, d) {
  const aus = { pool: [], keine: [], andere: [] };
  for (const p of Object.values(besetzung(m, d)).flatMap((e) => e.personen)) {
    const z = einsatzZurechnungAm(m, p, d);
    if (z.einheit === null) aus[z.art].push(p);
  }
  return aus;
}

/** Personen im Dienst (aktiv) mit Einsatzbereich `eid` an diesem Tag — für Abwesenheiten und Kopfzahlen. */
export const aktiveInEinheit = (m, eid, d) => aktive(m, d).filter((p) => einsatzEinheitAm(m, p, d) === eid);

/**
 * Verlauf einer Einheit: je Tag Ist, Soll (nur aus dem Bedarf der Einheit), Lücken, Quote. Tage oder Dienste ohne
 * Bedarf zählen nicht ins Soll; ein Tag ganz ohne Bedarf hat soll null und quote null (nie 100 %).
 */
export function besetzungsVerlaufEinheit(m, eid, ab, tage = 14) {
  const out = [];
  for (let i = 0; i < tage; i++) {
    const d = addDays(ab, i);
    const b = besetzungEinheit(m, eid, d);
    let ist = 0, soll = 0, luecken = 0, mitBedarf = 0, istMitBedarf = 0;
    for (const e of Object.values(b)) {
      ist += e.anzahl;
      if (e.soll === null) continue;
      mitBedarf += 1; soll += e.soll; istMitBedarf += Math.min(e.anzahl, e.soll);
      if (e.diff < 0) luecken += -e.diff;
    }
    out.push({ datum: d, ist, soll: mitBedarf ? soll : null, luecken, bedarfOffen: !mitBedarf,
      quote: mitBedarf && soll ? Math.round((istMitBedarf / soll) * 100) : null });
  }
  return out;
}

/** Befundarten, die je Dienst betriebsweit gerechnet werden — in der Bereichsprüfung nie als Bereichswert. */
export const BETRIEBSWEITE_ARTEN = Object.freeze(["besetzung", "fachkraft", "qualifikation", "aufgabe"]);

/**
 * Prüfung einer Einheit von `von` bis `bis`:
 * - personenbezogene Befunde (personId) der Personen, die am Befundtag in dieser Einheit eingesetzt sind
 *   (ohne Einsatz an dem Tag: Zugehörigkeit);
 * - statt der betriebsweiten Besetzungsbefunde: Unterbesetzung gegen den Bedarf der Einheit (art "besetzung",
 *   einheitId gesetzt). Ohne Bedarf kein Befund — „kein Bedarf hinterlegt“ zeigt die Oberfläche selbst.
 * Fachkraftquote, Qualifikation und vorbehaltene Aufgaben hängen am betriebsweiten Dienst und fehlen hier bewusst.
 */
export function pruefenEinheit(m, eid, von, bis) {
  return memo(m, `prE|${eid}|${von}|${bis}`, () => {
    const personen = new Map(liste(m.personen).map((p) => [String(p.id), p]));
    const aus = pruefen(m, von, bis).filter((x) => {
      /* Ohne Person: betriebsweit je Dienst (BETRIEBSWEITE_ARTEN) — nie als Bereichswert. Ausnahme (W13 L-3): der
         Urlaubsbefund hängt schon an einer Einheit (ref = Einheit) und gehört in deren Prüfung. */
      if (x.personId === undefined || x.personId === null) return x.art === "urlaub" && String(x.ref) === String(eid);
      const p = personen.get(String(x.personId));
      if (!p) return false;
      const t = x.datum && x.datum >= von && x.datum <= bis ? x.datum : von;
      /* W13 L-2: Springerpool und „anderswo eingesetzt“ (Marker der Schichtsicht) zählen in keiner Einheit; nur ohne
         jede Zurechnung der Rückfall auf die Zugehörigkeit. So rechnen SV-Sicht und volle Sicht gleich. */
      const z = einsatzZurechnungAm(m, p, t);
      if (z.art === "einheit") return z.einheit === eid;
      return z.art === "keine" && einheitAm(p, t) === eid;
    });
    const e0 = einheitVon(m, eid);
    const unterschrByKey = memo(m, "bereichUnterschrByKey", () => {
      const map = new Map();
      for (const x of Array.isArray(m.unterschreitungen) ? m.unterschreitungen : []) {
        if (!x || typeof x !== "object") continue;
        const k = `${x.datum}|${x.dienstId}|${x.einheitId}`;
        if (!map.has(k)) map.set(k, x);
      }
      return map;
    });
    for (let d = von; d <= bis; d = addDays(d, 1)) {
      for (const [k, e] of Object.entries(besetzungEinheit(m, eid, d))) {
        if (e.soll === null || e.diff >= 0) continue;
        const u = unterschrByKey.get(`${d}|${k}|${eid}`);
        aus.push({ id: `besetzung|${d}|${eid}|${k}`, art: "besetzung", einheitId: eid, datum: d, ref: `${eid}|${k}`,
          schwere: u ? "warn" : e.diff <= -2 ? "danger" : "warn",
          titel: `${e.da.name} unterbesetzt · ${(e0 && e0.name) || eid}${u ? " · dokumentiert" : ""}`,
          text: u ? `${e.anzahl} von ${e.soll} — begründet: ${u.grund}` : `${e.anzahl} von ${e.soll} — es fehlen ${-e.diff}` });
      }
    }
    return aus;
  });
}

/**
 * Lage eines Tages für die Startseite. Ohne `eid`: der ganze Betrieb wie bisher (betriebsweiter Bedarf).
 * Mit `eid`: nur aus dem Bedarf und der Besetzung dieser Einheit; `bedarfOffen` zählt die Dienste ohne Bedarf.
 */
export function bereichsLageTag(m, eid, d) {
  const bes = Object.values(besetzungEinheit(m, eid, d));
  const mitBedarf = bes.filter((b) => b.soll !== null && b.soll > 0);
  const soll = mitBedarf.reduce((a, b) => a + b.soll, 0);
  const ist = mitBedarf.reduce((a, b) => a + Math.min(b.anzahl, b.soll), 0);
  const luecken = mitBedarf.filter((b) => b.diff < 0);
  /* W13 L-4: ohne Bedarf kein Soll und kein „Ist gegen Soll“ — null statt 0. */
  const ohne = mitBedarf.length === 0;
  return { soll: ohne ? null : soll, ist: ohne ? null : ist, luecken, offen: luecken.reduce((a, b) => a - b.diff, 0),
    bedarfHinterlegt: einheitHatBedarf(m, eid), ohneBedarf: bes.filter((b) => b.soll === null && b.anzahl > 0),
    zeilen: bes.filter((b) => (b.soll !== null && b.soll > 0) || b.anzahl > 0), eingeteilt: bes.flatMap((b) => b.personen) };
}
