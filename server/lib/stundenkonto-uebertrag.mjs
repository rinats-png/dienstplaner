/* ==========================================================================
   STUNDENKONTO — JAHRESWECHSEL (Betreiberentscheidung E-KONTO-3 A, docs/acc45/E-KONTO-3-ENTWURF.md)

   Anfang(J) des Kontos im Jahr J, rein abgeleitet (keine Buchung, nichts summiert sich bei wiederholter Rechnung):
   - J ≤ 2026 (bisherige Jahre): der Stundenübertrag der Person, wie bisher.
   - J ≥ 2027, die Person hatte im Vorjahr ein Konto: die Regel des Jahres auf den Endsaldo des Vorjahres
     (abgeschlossener Dezember: sein eingefrorenes Konto; sonst zum 31.12. gerechnet). Der Stundenübertrag wirkt
     dann nicht noch einmal — er steckt schon im Endsaldo.
   - sonst (Kontobeginn oder Eintritt erst in J): der Stundenübertrag als Anfangssaldo.
   Regeln je Jahr (einstellungen.stundenkontoUebertrag): voll (Vorgabe), grenzen (+plus/−minus, gilt bis zur nächsten
   Regel), neustart (nur dieses Jahr). Was nicht übertragen wird, bleibt ausgewiesen (nichtUebertragen) — nie still weg.
   Ob eine Kappung oder ein Neustart zulässig ist, prüft der Betrieb; hier steht keine Rechtsgrundlage.

   Rein und ohne Importe außer stundenkonto-beginn.mjs: plan.mjs (Oberfläche) und isteinfrieren.mjs (Abschluss) geben
   den Endsaldo des Vorjahres als Funktion mit — jeweils in ihrer eigenen Rechnung.
   ========================================================================== */
import { kontoAbAus, kontobasis } from "./stundenkonto-beginn.mjs";

/** Das erste Jahr, dessen Anfang aus dem Vorjahr übertragen wird (Jahreswechsel 2026 → 2027). */
export const ERSTES_UEBERTRAG_JAHR = 2027;
export const UEBERTRAG_FELD = "stundenkontoUebertrag";
export const UEBERTRAG_ARTEN = Object.freeze(["voll", "grenzen", "neustart"]);
export const UEBERTRAG_GRENZE_MAX = 10000;

const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const r1 = (x) => Math.round(x * 10) / 10;
const JAHR = /^\d{4}$/;
const grenzwert = (x) => (x === null || x === undefined ? null : x);

/** Fehlertext für einen Regeleintrag — oder null, wenn er gültig ist. */
export function regelFehler(e) {
  if (!objekt(e) || !UEBERTRAG_ARTEN.includes(e.art)) return "Die Regel muss „voll“, „grenzen“ oder „neustart“ sein.";
  if (e.art !== "grenzen") return null;
  for (const f of ["plus", "minus"]) {
    const v = grenzwert(e[f]);
    if (v !== null && !(typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= UEBERTRAG_GRENZE_MAX))
      return `Die Grenze (${f === "plus" ? "Plusstunden" : "Minusstunden"}) muss leer oder eine Zahl von 0 bis ${UEBERTRAG_GRENZE_MAX} sein.`;
  }
  if (grenzwert(e.plus) === null && grenzwert(e.minus) === null) return "Für eine Grenze bitte Plus- oder Minusstunden angeben.";
  return null;
}

/** Die gültigen Regeleinträge des Betriebs je Jahr (ungültige zählen nicht — dann gilt dort der volle Übertrag). */
export function uebertragRegeln(m) {
  const roh = m && objekt(m.einstellungen) && objekt(m.einstellungen[UEBERTRAG_FELD]) ? m.einstellungen[UEBERTRAG_FELD] : {};
  const aus = {};
  for (const [j, e] of Object.entries(roh)) if (JAHR.test(j) && Number(j) >= ERSTES_UEBERTRAG_JAHR && !regelFehler(e)) aus[j] = e;
  return aus;
}

/**
 * Die wirksame Regel für den Anfang des Jahres `jahr`: ein Neustart nur im eigenen Jahr; sonst die letzte Regel
 * „voll“/„grenzen“ bis zu diesem Jahr; ohne: voll. `quelle`: das Jahr des Eintrags (null = Vorgabe).
 * `regeln` (optional) ersetzt die gespeicherten — für die Vorschau einer noch nicht übernommenen Einstellung.
 */
export function regelFuer(m, jahr, regeln = uebertragRegeln(m)) {
  const j = String(jahr);
  const eigen = regeln[j];
  if (eigen && eigen.art === "neustart") return { art: "neustart", plus: null, minus: null, quelle: j };
  const frueher = Object.keys(regeln).filter((x) => x <= j && regeln[x].art !== "neustart").sort();
  const k = frueher[frueher.length - 1];
  if (!k) return { art: "voll", plus: null, minus: null, quelle: null };
  const e = regeln[k];
  return e.art === "grenzen" ? { art: "grenzen", plus: grenzwert(e.plus), minus: grenzwert(e.minus), quelle: k }
    : { art: "voll", plus: null, minus: null, quelle: k };
}

/** Die Regel auf einen Endsaldo angewandt: Anfang des neuen Jahres und was davon nicht übertragen wird (beides 0,1 h). */
export function regelAnwenden(saldo, regel) {
  const s = r1(saldo);
  let a = s;
  if (regel.art === "neustart") a = 0;
  else if (regel.art === "grenzen") {
    if (regel.plus !== null && a > regel.plus) a = regel.plus;
    if (regel.minus !== null && a < -regel.minus) a = -regel.minus;
  }
  a = r1(a);
  return { anfang: a, nichtUebertragen: r1(s - a) };
}

/** Hatte die Person im Jahr `jahr` ein Konto (Kontobeginn des Dezembers und Eintritt spätestens am 31.12.)? */
export function kontoImJahr(m, p, jahr) {
  const ende = `${jahr}-12-31`;
  if (kontoAbAus(kontobasis(m, `${jahr}-12`), jahr) > ende) return false;
  return !(typeof p?.eintritt === "string" && p.eintritt.slice(0, 10) > ende);
}

/** Der Startsaldo der Person (Feld stundenuebertrag), sonst 0. */
export const startsaldo = (p) => (Number.isFinite(Number(p?.stundenuebertrag)) ? Number(p.stundenuebertrag) : 0);

/**
 * Bis wann ein Löschlauf die Plandaten schon geräumt hat (Tag, vor dem sie fehlen können) — oder null (kein Lauf).
 * Wie aufbewahrung.mjs stichtage(): Plandatenfrist des Betriebs, nie unter 24 Monaten.
 */
export function geraeumtVor(m) {
  const a = m && objekt(m.aufbewahrung) ? m.aufbewahrung : {};
  const tag = typeof a.zuletztGeraeumt === "string" && /^\d{4}-\d{2}-\d{2}/.test(a.zuletztGeraeumt) ? a.zuletztGeraeumt.slice(0, 10) : null;
  if (!tag) return null;
  const n = Number(a.plandatenMonate);
  const monate = Math.max(Number.isInteger(n) && n >= 1 && n <= 600 ? n : 24, 24);
  const [j, mo, t] = tag.split("-").map(Number);
  const g = j * 12 + (mo - 1) - monate, jj = Math.floor(g / 12), mm = g - jj * 12 + 1;
  const letzter = new Date(Date.UTC(jj, mm, 0)).getUTCDate();
  return `${jj}-${String(mm).padStart(2, "0")}-${String(Math.min(t, letzter)).padStart(2, "0")}`;
}

/**
 * Anfang des Kontos im Jahr `jahr`.
 * @param {(jahr: number) => (number|null)} endsaldo  Konto der Person zum 31.12. des Jahres (null: nicht rechenbar)
 * @returns {{ anfang: number, art: "start"|"uebertrag", regel?: object, vorjahr?: number, nichtUebertragen?: number } | null}
 *   null: Der Vorjahressaldo ist nicht rechenbar — dann ist auch das Konto unbekannt (nie geschätzt).
 */
export function jahresAnfang(m, p, jahr, endsaldo, regeln) {
  const j = Number(jahr);
  if (!(j >= ERSTES_UEBERTRAG_JAHR) || !kontoImJahr(m, p, j - 1)) return { anfang: startsaldo(p), art: "start" };
  const v = endsaldo(j - 1);
  if (v === null || v === undefined || !Number.isFinite(v)) return null;
  const regel = regelFuer(m, j, regeln);
  const { anfang, nichtUebertragen } = regelAnwenden(v, regel);
  return { anfang, art: "uebertrag", regel, vorjahr: r1(v), nichtUebertragen };
}

/** Kurzform einer Regel für Abschluss und Anzeige: "voll", "neustart", "grenzen +40/-20" (leer: unbegrenzt). */
export function regelKurz(r) {
  if (!r || r.art !== "grenzen") return r ? r.art : "voll";
  return `grenzen +${r.plus === null ? "∞" : r.plus}/-${r.minus === null ? "∞" : r.minus}`;
}

/** Die Regel in Worten (Oberfläche, Protokoll). */
export function regelText(r) {
  if (!r || r.art === "voll") return "voller Übertrag";
  if (r.art === "neustart") return "Neustart bei 0";
  const z = (x) => String(x).replace(".", ",");
  return `Übertrag begrenzt (${r.plus === null ? "Plus unbegrenzt" : `höchstens +${z(r.plus)} h`}, `
    + `${r.minus === null ? "Minus unbegrenzt" : `höchstens −${z(r.minus)} h`})`;
}
