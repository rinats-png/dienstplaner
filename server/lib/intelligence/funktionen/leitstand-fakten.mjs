/* ==========================================================================
   INTELLIGENCE — FAKTEN UND BATCH-EINTRÄGE FÜR F4, F11, F12 (WP-I29, nur für Gateway mit Attrappe)

   Die Listen rechnet lib/leitstand-hinweise.mjs (ohne KI, produktiver Weg hinter CENTRIC_LEITSTAND_HINWEISE). Hier entsteht,
   was ein Modelltext dazu bekäme: je Ereignisart EINE Zahl aus der Rollensicht — keine Person, kein Name, kein Datum, kein Satz.
   Und die Batch-Einträge für den Lauf (batch-lauf.mjs): nur Funktionen mit mindestens einem Ereignis („kein Ereignis → kein
   Aufruf“). Nichts ist verdrahtet: kein Zeitplan, keine Route, keine Ablage, kein process.env.
   ========================================================================== */
import { fruehwarnungen, abschlussPruefliste, wochenbriefing } from "../../leitstand-hinweise.mjs";
import { mitTagesdatum } from "../../engine/zeit.mjs";
import { addDays } from "../../regelwerk.mjs";
import { ausgabeZahlenInMenge } from "./personalansatz-fakten.mjs";

const LEITSTAND_GEMINI_TEXT_MAX = 4000;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const istIsoDatum = (s) => typeof s === "string" && TAG.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const fremdeSitzung = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true;

const RECHNEN = Object.freeze({
  F4: (m, heute) => wochenbriefing(m, heute),
  F11: (m, heute) => fruehwarnungen(m, heute),
  F12: (m, heute, ym) => abschlussPruefliste(m, ym),
});

/** Aggregiert Ereignisarten aus einem erfolgreichen Leitstand-Ergebnis. */
function zaehlenAusErgebnis(funktion, eintraege) {
  const je = new Map();
  for (const p of eintraege) je.set(p.art, (je.get(p.art) || 0) + (funktion === "F12" ? p.anzahl : 1));
  return je;
}

/**
 * Rechnet unpersönliche Leitstand-Kennzahlen geprüft: gibt `null` bei Rechenfehler oder ungültiger Eingabe zurück
 * (fail closed für P-10-Gegenrechnung, unterscheidet Fehler von „0 Ereignisse“).
 * @param {string} funktion @param {any} sicht @param {string} heute @param {string} ym
 * @returns {Array<{ feld: string, ref: string, wert: number }> | null}
 */
export function leitstandKennzahlenGeprueft(funktion, sicht, heute, ym) {
  if (!Object.hasOwn(RECHNEN, funktion) || !istIsoDatum(heute)) return null;
  const r = /** @type {any} */ (mitTagesdatum(heute, () => RECHNEN[funktion](sicht, heute, ym)));
  if (!r || r.ok !== true) return null;
  const eintraege = r.ereignisse || r.punkte;
  if (!Array.isArray(eintraege)) return null;
  return [...zaehlenAusErgebnis(funktion, eintraege)].map(([art, wert]) => ({ feld: "kennzahl.wert", ref: art, wert }));
}

/**
 * Faktenquelle des Gateways (WP-I12-Schnittstelle). Die Sicht ist die Rollensicht des Faktenpakets.
 * @param {() => string} heute JJJJ-MM-TT
 */
export const leitstandFaktenquelle = (heute) => ({ funktion, sicht, zeitraum }) => {
  if (!Object.hasOwn(RECHNEN, funktion) || !zeitraum || typeof zeitraum !== "object" || !istIsoDatum(zeitraum.von)) return [];
  if (zeitraum.bis !== undefined && (!istIsoDatum(zeitraum.bis) || zeitraum.bis < zeitraum.von)) return [];
  const tag = typeof heute === "function" ? heute() : heute;
  return leitstandKennzahlenGeprueft(funktion, sicht, tag, zeitraum.von.slice(0, 7)) || [];
};

/**
 * Batch-Einträge für einen Lauf aus der Rollensicht eines Betriebs. F12 betrachtet den laufenden, bis zum 3. den Vormonat.
 * Wer welche Funktion auslösen darf, prüft der Batch-Lauf (F4 nur Leitung).
 * @param {any} sicht @param {string} heute @param {readonly string[]} funktionen
 */
export function leitstandStapel(sicht, heute, funktionen) {
  const ym = Number(heute.slice(8, 10)) <= 3 ? addDays(`${heute.slice(0, 7)}-01`, -1).slice(0, 7) : heute.slice(0, 7);
  const zeitraum = {
    F4: { von: heute, bis: addDays(heute, 6) },
    F11: { von: heute, bis: addDays(heute, 21) },
    F12: { von: `${ym}-01`, bis: addDays(`${addDays(`${ym}-01`, 32).slice(0, 7)}-01`, -1) },
  };
  return funktionen.filter((f) => Object.hasOwn(RECHNEN, f) && (leitstandKennzahlenGeprueft(f, sicht, heute, ym) || []).length > 0)
    .map((funktion) => ({ funktion, eingabe: { zeitraum: zeitraum[funktion] } }));
}

/**
 * Rechnet F4, F11 oder F12 deterministisch und ergänzt optional einen Gemini-Entwurfstext über den Dispatcher.
 * Ohne Ereignisse, bei geschlossenem Gate oder bei unvollständiger Kennzeichnung erfolgt kein Aufruf.
 * @param {{
 *   dispatcher?: { status: () => any, ausfuehren: Function } | null,
 *   sitzung?: any,
 *   funktion: "F4" | "F11" | "F12",
 *   sicht: any,
 *   zeitraum: { von: string, bis: string },
 *   heute: string,
 * }} o
 */
export async function leitstandMitDispatcher(o) {
  if (!o || typeof o !== "object" || !Object.hasOwn(RECHNEN, o.funktion) || !o.zeitraum || typeof o.zeitraum !== "object"
    || !istIsoDatum(o.zeitraum.von) || !istIsoDatum(o.zeitraum.bis) || o.zeitraum.bis < o.zeitraum.von
    || !istIsoDatum(o.heute)) {
    return { ok: false, grund: "eingabe", zusammenfassung: null };
  }
  const ym = o.zeitraum.von.slice(0, 7);
  const basis = /** @type {any} */ (mitTagesdatum(o.heute, () => RECHNEN[o.funktion](o.sicht, o.heute, ym)));
  if (!basis || basis.ok !== true) return { ...basis, zusammenfassung: null };
  const eintraege = basis.ereignisse || basis.punkte || [];
  const d = o.dispatcher;
  if (!eintraege.length || (o.sitzung && fremdeSitzung(o.sitzung)) || !d || typeof d.status !== "function" || typeof d.ausfuehren !== "function") {
    return { ...basis, zusammenfassung: null };
  }
  try {
    const st = d.status();
    if (!st || st.bereit !== true) return { ...basis, zusammenfassung: null };
    const r = await d.ausfuehren({
      funktion: o.funktion,
      sitzung: o.sitzung,
      anfrage: { funktion: o.funktion, eingabe: { zeitraum: o.zeitraum } },
    });
    if (!r || r.ok !== true || r.modus !== "gemini_gateway" || !r.ergebnis || typeof r.ergebnis !== "object") {
      return { ...basis, zusammenfassung: null };
    }
    const e = r.ergebnis;
    const text = e.status === "fertig" && e.ergebnis && typeof e.ergebnis.text === "string" ? e.ergebnis.text.trim() : "";
    const k = e.kennzeichnung;
    if (!text || [...text].length > LEITSTAND_GEMINI_TEXT_MAX || !k || k.kiGestuetzt !== true || k.entwurf !== true || k.veroeffentlicht !== false) {
      return { ...basis, zusammenfassung: null };
    }
    const jeRef = zaehlenAusErgebnis(o.funktion, eintraege);
    if (!ausgabeZahlenInMenge({ text }, new Set(jeRef.values()), { jeRef })) {
      return { ...basis, zusammenfassung: null };
    }
    return {
      ...basis,
      zusammenfassung: {
        verfuegbar: true,
        text,
        kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: k.geprueft === true },
      },
    };
  } catch {
    return { ...basis, zusammenfassung: null };
  }
}
