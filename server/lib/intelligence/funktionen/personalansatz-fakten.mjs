/* ==========================================================================
   INTELLIGENCE — FAKTEN FÜR F10 (Personalansatz) UND F14 (Was wäre, wenn) (nur für Gateway mit Attrappe)

   Die Zahlen rechnet lib/personalansatz.mjs ohne Modell. Ein Modelltext bekäme nur die Summen des Betriebs: keine Person,
   kein Name, keine Einheit, keine Abwesenheitsart. Nichts ist verdrahtet: keine Route, keine Ablage, kein process.env.
   ========================================================================== */
import { personalansatz, szenarioVergleich, PERSONALANSATZ_KENNZAHLEN, SZENARIO_KENNZAHLEN, TAGE_GRENZEN } from "../../personalansatz.mjs";
import { mitTagesdatum } from "../../engine/zeit.mjs";
import { between } from "../../regelwerk.mjs";

const fakt = (ref, wert) => ({ feld: "kennzahl.wert", ref, wert });

/**
 * Faktenquelle des Gateways (WP-I12). Die Sicht ist die Rollensicht des Faktenpakets; `parameter` (F14) und `imTarif` (Enterprise) legt der Server
 * fest; ohne `imTarif: true` gibt es keine Fakten.
 * @param {() => string} heute JJJJ-MM-TT @param {{ parameter?: any, imTarif?: boolean }} [opt]
 */
export const personalansatzFaktenquelle = (heute, opt = {}) => ({ funktion, sicht, zeitraum }) => {
  if (opt.imTarif !== true || (funktion !== "F10" && funktion !== "F14") || !zeitraum) return [];
  const bereich = { von: zeitraum.von, tage: between(zeitraum.von, zeitraum.bis) + 1 };
  if (bereich.tage > TAGE_GRENZEN.max) return [];
  return /** @type {any[]} */ (mitTagesdatum(heute(), () => {
    if (funktion === "F10") {
      const r = personalansatz(sicht, bereich);
      return r.ok ? PERSONALANSATZ_KENNZAHLEN.filter((k) => r.gesamt[k.id] !== null).map((k) => fakt(k.id, r.gesamt[k.id])) : [];
    }
    const r = szenarioVergleich(sicht, opt.parameter, bereich);
    if (!r.ok) return [];
    return SZENARIO_KENNZAHLEN.flatMap((k, i) => (r.unterschiede[i].differenz === null ? [] : [
      fakt(`basis_${k.id}`, r.basis[k.id]), fakt(`variante_${k.id}`, r.variante[k.id]), fakt(`differenz_${k.id}`, r.unterschiede[i].differenz)]));
  }));
};

/* Sperrwörter F10/F14 (Spezifikation: kein Personalabbau-Vokabular, keine Euro-Beträge). */
const SPERRWOERTER = /zu viel|überflüssig|überbesetz|einspar|abbau|\bstellen\b|planstelle|euro|€/i;
const WERT_BETRAG_MAX = 1_000_000;
const ZAHL_MUSTER = /(?<![\p{L}\d.,])([-−–+]?)(\d+(?:[.,]\d+)*)/gu;
const TAUSENDER_MUSTER = /^\d{1,3}(?:[.,]\d{3})+$/;
const GANZZAHL_IDS = new Set(["unterbesetzt", "qualOhneReserve", "befundeSchwer", "befundeRuhezeit"]);
const PROZENT_IDS = new Set(["deckungsgrad"]);
const NICHT_NEGATIV_IDS = new Set(["bedarfStunden", "kapazitaetStunden", "kapazitaetsgrad"]);
const PERSONALANSATZ_IDS = new Set(PERSONALANSATZ_KENNZAHLEN.map((k) => k.id));
const SZENARIO_IDS = new Set(SZENARIO_KENNZAHLEN.map((k) => k.id));

const istObj = (w) => !!w && typeof w === "object" && !Array.isArray(w);
const normNull = (n) => (Object.is(n, -0) ? 0 : n);
const runden = (x) => normNull(Math.round(x * 10) / 10);

function grenzeOk(id, wert) {
  if (PROZENT_IDS.has(id)) return wert >= 0 && wert <= 100;
  if (GANZZAHL_IDS.has(id)) return Number.isInteger(wert) && wert >= 0;
  if (NICHT_NEGATIV_IDS.has(id)) return wert >= 0;
  return true;
}

/** @param {unknown} text @param {ReadonlySet<number>} erlaubteWerte */
function zahlenAusTextPruefen(text, erlaubteWerte) {
  if (typeof text !== "string") return false;
  const mitVz = text.normalize("NFKC").replace(/\bminus\s+(?=\d)/gi, "-").replace(/\bplus\s+(?=\d)/gi, "+");
  for (const m of mitVz.matchAll(ZAHL_MUSTER)) {
    const [, vz, ziffern] = m;
    if (TAUSENDER_MUSTER.test(ziffern)) return false;
    if ((ziffern.match(/[.,]/g) || []).length > 1) return false;
    const betrag = Number(ziffern.replace(",", "."));
    if (!Number.isFinite(betrag)) return false;
    const wert = normNull(/[-−–]/.test(vz) ? -betrag : betrag);
    if (!erlaubteWerte.has(wert)) return false;
  }
  return true;
}

/**
 * Prüft fail-closed, dass jede Zahl in `ausgabe.text` und `ausgabe.bausteine[].parameter[].wert` exakt in `erlaubteWerte` liegt.
 * @param {any} ausgabe
 * @param {ReadonlySet<number>} erlaubteWerte
 */
export function ausgabeZahlenInMenge(ausgabe, erlaubteWerte) {
  if (!istObj(ausgabe)) return false;
  if (ausgabe.text === undefined && ausgabe.bausteine === undefined) return false;
  if (ausgabe.text !== undefined && !zahlenAusTextPruefen(ausgabe.text, erlaubteWerte)) return false;
  if (ausgabe.bausteine !== undefined) {
    if (!Array.isArray(ausgabe.bausteine)) return false;
    for (const b of ausgabe.bausteine) {
      if (!istObj(b)) return false;
      if (b.parameter === undefined) continue;
      if (!Array.isArray(b.parameter)) return false;
      for (const p of b.parameter) {
        if (!istObj(p)) return false;
        if (typeof p.wert === "number") {
          if (!Number.isFinite(p.wert) || !erlaubteWerte.has(normNull(p.wert))) return false;
        } else if (typeof p.wert === "string" && !zahlenAusTextPruefen(p.wert, erlaubteWerte)) return false;
      }
    }
  }
  return true;
}

/**
 * Einhängbar als `gegenrechnung` des Gateways: verwirft zu F10/F14 Sperrwörter, verletzte Kennzahl-Grenzen,
 * inkonsistente F14-Differenzen sowie Zahlen in der Ausgabe, die nicht exakt als `kennzahl.wert` im Paket stehen.
 * @param {{ ausgabe: any, paket: any }} eingabe
 */
export const personalansatzGegenrechnung = (eingabe) => {
  try {
    if (!istObj(eingabe) || !istObj(eingabe.paket) || typeof eingabe.paket.funktion !== "string") return { ok: false };
    const { ausgabe, paket } = eingabe;
    if (paket.funktion !== "F10" && paket.funktion !== "F14") return { ok: true };
    if (!istObj(ausgabe)) return { ok: false };
    const roh = JSON.stringify(ausgabe);
    if (typeof roh !== "string" || SPERRWOERTER.test(roh)) return { ok: false };
    if (paket.fakten !== undefined && !Array.isArray(paket.fakten)) return { ok: false };
    /** @type {Map<string, number>} */
    const jeRef = new Map();
    /** @type {Set<number>} */
    const erlaubteWerte = new Set();
    for (const f of paket.fakten || []) {
      if (!istObj(f)) return { ok: false };
      if (f.feld !== "kennzahl.wert") continue;
      if (f.art !== undefined && f.art !== "zahl") return { ok: false };
      if (f.alias !== undefined || f.person !== undefined || f.datum !== undefined || f.bezugAlias !== undefined) return { ok: false };
      if (typeof f.ref !== "string" || f.ref.length === 0) return { ok: false };
      if (typeof f.wert !== "number" || !Number.isFinite(f.wert) || Math.abs(f.wert) > WERT_BETRAG_MAX) return { ok: false };
      if (jeRef.has(f.ref)) return { ok: false };
      const wert = normNull(f.wert);
      if (paket.funktion === "F10" && PERSONALANSATZ_IDS.has(f.ref) && !grenzeOk(f.ref, wert)) return { ok: false };
      if (paket.funktion === "F14") {
        const m = /^(basis|variante|differenz)_(.+)$/.exec(f.ref);
        if (m && SZENARIO_IDS.has(m[2])) {
          if (m[1] === "differenz") {
            if (GANZZAHL_IDS.has(m[2]) && !Number.isInteger(wert)) return { ok: false };
          } else if (!grenzeOk(m[2], wert)) return { ok: false };
        }
      }
      jeRef.set(f.ref, wert);
      erlaubteWerte.add(wert);
    }
    if (paket.funktion === "F14") {
      for (const k of SZENARIO_KENNZAHLEN) {
        const b = `basis_${k.id}`, v = `variante_${k.id}`, d = `differenz_${k.id}`;
        if (jeRef.has(b) && jeRef.has(v) && jeRef.has(d)
          && !Object.is(jeRef.get(d), runden(/** @type {number} */ (jeRef.get(v)) - /** @type {number} */ (jeRef.get(b))))) {
          return { ok: false };
        }
      }
    }
    return { ok: ausgabeZahlenInMenge(ausgabe, erlaubteWerte) };
  } catch { return { ok: false }; }
};
