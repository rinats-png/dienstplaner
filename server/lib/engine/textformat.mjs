/* ==========================================================================
   RECHENKERN — ZAHLEN- UND DATUMSTEXTE (WP-I12)

   Die Befundtexte der Planprüfung enthalten formatierte Zahlen und Kurzdaten.
   Die Formate stehen hier (aus src/lib/format.js und src/lib/datum.js
   unverändert herausgelöst), damit Client und Rechenkern denselben Text
   erzeugen; beide Dateien reichen sie weiter.
   ========================================================================== */
import { pad, pISO } from "../regelwerk.mjs";

/* Zahlenformate fallen bei fehlendem Wert auf „–" zurück statt mit einem
   TypeError die ganze Ansicht abzureißen (Browserprobe: „Anliegen" in der
   Mobilansicht). Zahlen als Text werden gewandelt; null/undefined/NaN bleiben leer. */
export const zahlOder = (v, f) => {
  const x = typeof v === "number" ? v : (v === null || v === undefined || v === "" ? NaN : Number(v));
  return Number.isFinite(x) ? f(x) : "–";
};
/* Ein Formatierer für alle Aufrufe: toLocaleString baut ihn je Zahl neu (bei großem Betrieb ein Viertel der Planprüfung). */
const EINE_STELLE = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const NULL_TEXT = EINE_STELLE.format(0);
const MINUS_NULL_TEXT = EINE_STELLE.format(-0);
const N1_CACHE = new Map();
export const n1 = (v) => {
  const x = typeof v === "number" ? v : (v === null || v === undefined || v === "" ? NaN : Number(v));
  if (!Number.isFinite(x)) return "–";
  if (x === 0) return Object.is(x, -0) ? MINUS_NULL_TEXT : NULL_TEXT;
  let s = N1_CACHE.get(x);
  if (s === undefined) {
    s = EINE_STELLE.format(x);
    if (N1_CACHE.size > 4096) N1_CACHE.clear();
    N1_CACHE.set(x, s);
  }
  return s;
};

export const fKurz = (s) => {
  if (!s) return "—";
  if (typeof s === "string" && s.length === 10 && s.charCodeAt(4) === 45 && s.charCodeAt(7) === 45) {
    return `${s.slice(8, 10)}.${s.slice(5, 7)}.`;
  }
  return `${pad(pISO(s).getDate())}.${pad(pISO(s).getMonth() + 1)}.`;
};

export const DOW = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
