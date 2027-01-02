/* Crystal 1.5 — deterministische Lage der Reflexe (Paket „Designsystem“).
   Dieselbe Fläche zeigt immer dieselbe Lage: FNV-1a über den Schlüssel (Ansichts-ID, Kartenname …), kein Zufall, keine
   Zeit, kein Zustand. Die acht Lagen stehen in crystal.css ([data-c15-reflex="1"…"8"]); V4_GLASFORM.reflexVarianten ist
   ihre Anzahl. Reine Funktion, ohne DOM, damit sie sich unter node prüfen lässt. */
import { V4_GLASFORM } from "../v4/tokens.js";

/** Nummer 1…8 der Reflexlage für einen Schlüssel (Text oder Zahl). Ohne Schlüssel: 1. */
export function reflexNr(schluessel) {
  const s = schluessel === undefined || schluessel === null ? "" : String(schluessel);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return s === "" ? 1 : (h % V4_GLASFORM.reflexVarianten) + 1;
}
