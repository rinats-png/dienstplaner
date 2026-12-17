/* ==========================================================================
   ANTRAGSVORSCHAU — was ein Abwesenheitsantrag bewirkt, bevor er abgeht

   Wer Urlaub beantragt, wollte bisher erst nach der Antwort der Leitung wissen,
   wie viele Urlaubstage der Zeitraum kostet, was danach übrig bleibt und ob das
   Team in dieser Zeit ohnehin dünn besetzt ist. Die Vorschau rechnet beides vor
   dem Absenden, rein lesend und nur aus Daten, die die Person ohnehin sieht:

   - Urlaubstage: dieselbe Rechnung wie das Urlaubskonto (urlaubskonto), einmal
     ohne und einmal mit einer Probe-Abwesenheit. Der Unterschied sind die Tage,
     die der Antrag kostet (Feiertage, Nicht-Arbeitstage und Überschneidungen
     zählen nicht). Liegt das Konto bei der Leitung, steht keine Zahl da.
   - Team: wie viele andere Personen der eigenen Einheit im Zeitraum schon
     abwesend eingetragen sind. Nur Zahlen — Namen und Gründe fremder
     Abwesenheiten gehen an Beschäftigte nicht hinaus (sicht.mjs).

   Die Vorschau sperrt nichts. Entscheiden tut die Leitung.
   ========================================================================== */
import { urlaubskonto, abwArt, abwesenheitAm } from "./fachlogik.js";
import { einheitAm, imDienst } from "../../server/lib/fachpruefung.mjs";
import { addDays, between } from "../regelwerk.js";

/** Obergrenze der durchrechneten Tage; darüber wird nicht vorgerechnet (Tippfehler im Jahr). */
export const VORSCHAU_MAX_TAGE = 120;

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * @param {any} m Betrieb (in der Sicht der antragstellenden Person)
 * @param {any} person die antragstellende Person
 * @param {{art: string, von: string, bis: string}} f
 * @returns {null | { tage: number, urlaub: null | { jahre: Array<{ jahr: number, tage: number, rest: number|null, zuViel: number }>,
 *   zuViel: number, beiLeitung: boolean }, team: null | { einheit: string, gesamt: number, hoechstens: number, datum: string|null } }}
 *   null bei unvollständigen oder unsinnigen Angaben (kein Zeitraum, Ende vor Beginn, zu lang).
 */
export function antragVorschau(m, person, f) {
  if (!m || !person || !f || !ISO.test(f.von || "") || !ISO.test(f.bis || "") || f.bis < f.von) return null;
  const tage = between(f.von, f.bis) + 1;
  if (!(tage >= 1) || tage > VORSCHAU_MAX_TAGE) return null;
  const art = abwArt(f.art);
  return { tage, urlaub: art && art.urlaub ? urlaubWirkung(m, person, f) : null, team: teamLage(m, person, f) };
}

function urlaubWirkung(m, person, f) {
  const probe = { ...m, abwesenheiten: [...(m.abwesenheiten || []),
    { id: "vorschau-probe", personId: person.id, art: f.art, von: f.von, bis: f.bis, notiz: "Vorschau" }] };
  const jahre = [];
  let beiLeitung = false;
  for (let j = Number(f.von.slice(0, 4)); j <= Number(f.bis.slice(0, 4)); j++) {
    let vorher, nachher;
    try { vorher = urlaubskonto(m, person, j); nachher = urlaubskonto(probe, person, j); } catch { return null; }
    if (vorher.beiLeitung || nachher.beiLeitung) { beiLeitung = true; continue; }
    const t = Math.round((nachher.genommen - vorher.genommen) * 100) / 100;
    const rest = typeof nachher.rest === "number" ? nachher.rest : null;
    jahre.push({ jahr: j, tage: t, rest, zuViel: rest !== null && rest < 0 && t > 0 ? Math.round(Math.min(t, -rest) * 100) / 100 : 0 });
  }
  return { jahre, zuViel: Math.max(0, ...jahre.map((x) => x.zuViel)), beiLeitung };
}

function teamLage(m, person, f) {
  const eid = einheitAm(person, f.von);
  if (!eid) return null;
  const einheit = (m.einheiten || []).find((e) => e && e.id === eid);
  if (!einheit || einheit.pool) return null;
  const andere = (m.personen || []).filter((p) => p && p.id !== person.id && p.imSchichtdienst !== false
    && einheitAm(p, f.von) === eid && imDienst(p, f.von));
  if (!andere.length) return null;
  let hoechstens = 0, datum = null;
  for (let d = f.von; d <= f.bis; d = addDays(d, 1)) {
    const n = andere.filter((p) => abwesenheitAm(m, p.id, d)).length;
    if (n > hoechstens) { hoechstens = n; datum = d; }
  }
  return { einheit: einheit.name, gesamt: andere.length, hoechstens, datum };
}

/** Eng, wenn mit der antragstellenden Person mehr als die Hälfte der Einheit fehlte. */
export const teamEng = (t) => !!t && t.hoechstens > 0 && (t.hoechstens + 1) * 2 > t.gesamt + 1;
