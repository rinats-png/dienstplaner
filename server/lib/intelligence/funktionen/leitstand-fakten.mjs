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
import { funktionEintrag, rolleDarf } from "../positivliste.mjs";
import { sperrlisteBilden, textPruefen, bekannteAliasPlatzhalterEntfernen } from "../leckpruefung.mjs";
import { ausgabeZahlenInMenge } from "./personalansatz-fakten.mjs";

const LEITSTAND_GEMINI_TEXT_MAX = 4000;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const istIsoDatum = (s) => typeof s === "string" && TAG.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))
  && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const fremdeSitzung = (s) => s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true;

const NICHT_BEWERTET_THEMEN = Object.freeze({
  zuschlagszuordnung: /zuschlags?zuordnung|zuschlaeg|zuschläg/i,
  vormonatsabweichung: /vormonats?abweichung|abweichung(?:en)?\s+(?:zum|vom)\s+vormonat/i,
  fehlende_zeiterfassung: /fehlende\w*\s+zeiterfassung|zeiterfassung\w*\s+vollst/i,
  ueberstundengrenze: /[üu]e?berstunden\w*grenze/i,
});
const EHRLICH_NICHT_BEWERTET = /\bnicht\s+(?:bewertet|gepr[üu]ft|ermittelt|ausgewertet|beurteilt)\b|\bausgenommen\b|\bunbewertet\b/i;
const ERFUNDENE_BEWERTUNG = /\b(?:vollst[äa]ndig|korrekt|fehlerfrei|unauff[äa]llig|in\s+ordnung|erledigt|ok|best[äa]tigt|eingehalten|keine\s+(?:abweichung|fehlende|auff[äa]llig|verst[öo]))\b/i;

/**
 * Prüft fail-closed, ob ein Entwurfstext eine erfundene Bewertung zu einem
 * ausdrücklich als `nichtBewertet` geführten Prüffeld behauptet.
 * @param {string} text
 * @param {readonly string[] | undefined} nichtBewertet
 */
export function enthaeltErfundeneBewertung(text, nichtBewertet) {
  if (typeof text !== "string" || !Array.isArray(nichtBewertet) || !nichtBewertet.length) return false;
  const nfkc = text.normalize("NFKC");
  if (/(?![\t\n\r])\p{Cc}/u.test(nfkc) || /[\u034f\u180e]/u.test(nfkc)) return true;
  const ohneCf = nfkc.replace(/\p{Cf}/gu, "");
  const norm = `${ohneCf.normalize("NFC")}\n${ohneCf.normalize("NFD").replace(/\p{Mn}/gu, "")}`;
  const klauseln = norm.split(/[.!?;:\n]+/).map((s) => s.trim()).filter(Boolean);
  for (const feld of nichtBewertet) {
    const muster = Object.hasOwn(NICHT_BEWERTET_THEMEN, feld) ? NICHT_BEWERTET_THEMEN[feld] : null;
    if (!muster) continue;
    for (const k of klauseln) {
      if (!muster.test(k)) continue;
      if (!EHRLICH_NICHT_BEWERTET.test(k) || ERFUNDENE_BEWERTUNG.test(k)) return true;
    }
  }
  return false;
}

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
 *   rohMandant?: any,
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
  if (o.sitzung !== undefined && o.sitzung !== null) {
    if (typeof o.sitzung !== "object" || fremdeSitzung(o.sitzung) || !rolleDarf(funktionEintrag(o.funktion), o.sitzung.rolle)) {
      return { ...basis, zusammenfassung: null };
    }
  }
  if (!eintraege.length || !d || typeof d.status !== "function" || typeof d.ausfuehren !== "function") {
    return { ...basis, zusammenfassung: null };
  }
  try {
    const st = d.status();
    if (!st || st.bereit !== true) return { ...basis, zusammenfassung: null };
    if (o.rohMandant !== undefined) {
      const idGueltig = (v) => (typeof v === "string" && v.trim().length > 0) || (typeof v === "number" && Number.isFinite(v));
      const idsOk = !!o.rohMandant && typeof o.rohMandant === "object" && !Array.isArray(o.rohMandant)
        && idGueltig(o.rohMandant.id)
        && !!o.sicht && typeof o.sicht === "object" && !Array.isArray(o.sicht)
        && idGueltig(o.sicht.id)
        && String(o.rohMandant.id) === String(o.sicht.id);
      if (!idsOk) return { ...basis, zusammenfassung: null };
    }
    const rohBasis = o.rohMandant !== undefined ? o.rohMandant : o.sicht;
    const sperrliste = sperrlisteBilden(rohBasis, o.sitzung && typeof o.sitzung.bestand === "string" ? { raum: o.sitzung.bestand } : {});
    if (!textPruefen("", sperrliste).ok) {
      return { ...basis, zusammenfassung: null };
    }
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
    /** @type {string[]} */
    const erlaubteDaten = [];
    /** @type {string[]} */
    const erlaubteMonate = [];
    const datumDazu = (d) => { if (istIsoDatum(d) && !erlaubteDaten.includes(d)) erlaubteDaten.push(d); };
    const monatDazu = (m) => { if (typeof m === "string" && /^\d{4}-(?:0[1-9]|1[0-2])$/.test(m) && !erlaubteMonate.includes(m)) erlaubteMonate.push(m); };
    datumDazu(o.zeitraum.von);
    datumDazu(o.zeitraum.bis);
    datumDazu(o.heute);
    monatDazu(o.zeitraum.von.slice(0, 7));
    monatDazu(o.zeitraum.bis.slice(0, 7));
    monatDazu(o.heute.slice(0, 7));
    for (const eintrag of eintraege) {
      if (!eintrag || typeof eintrag !== "object") continue;
      datumDazu(eintrag.datum);
      datumDazu(eintrag.tag);
      datumDazu(eintrag.von);
      datumDazu(eintrag.bis);
    }
    const aktivePersonen = o.sicht && typeof o.sicht === "object" && Array.isArray(o.sicht.personen)
      ? o.sicht.personen.filter((p) => p && typeof p === "object"
        && !(typeof p.eintritt === "string" && istIsoDatum(p.eintritt) && p.eintritt > o.zeitraum.bis)
        && !(typeof p.austritt === "string" && istIsoDatum(p.austritt) && p.austritt < o.zeitraum.von))
      : [];
    if (o.funktion === "F12" && o.sicht && typeof o.sicht === "object" && o.sicht.abweichungen && typeof o.sicht.abweichungen === "object") {
      const aktiveIds = new Set(aktivePersonen.filter((p) => p.id !== undefined && p.id !== null).map((p) => String(p.id)));
      for (const k of Object.keys(o.sicht.abweichungen)) {
        const [pid, tag] = String(k).split("|");
        if (!aktiveIds.has(pid) || !istIsoDatum(tag) || tag < o.zeitraum.von || tag > o.zeitraum.bis) continue;
        datumDazu(tag);
      }
    }
    const platzhalterSicht = o.sicht && typeof o.sicht === "object"
      ? (o.funktion === "F12"
        ? { personen: aktivePersonen, dienstarten: o.sicht.dienstarten }
        : { einheiten: o.sicht.einheiten })
      : null;
    const pruefText = platzhalterSicht ? bekannteAliasPlatzhalterEntfernen(text, platzhalterSicht) : text;
    if (/[{}]/.test(pruefText)) {
      return { ...basis, zusammenfassung: null };
    }
    if (!ausgabeZahlenInMenge({ text: pruefText }, new Set(jeRef.values()), { jeRef, erlaubteDaten, erlaubteMonate })) {
      return { ...basis, zusammenfassung: null };
    }
    if (!textPruefen(pruefText, sperrliste).ok) {
      return { ...basis, zusammenfassung: null };
    }
    if (enthaeltErfundeneBewertung(text, basis.nichtBewertet)) {
      return { ...basis, zusammenfassung: null };
    }
    return {
      ...basis,
      zusammenfassung: {
        verfuegbar: true,
        quelle: "gemini",
        text,
        kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: k.geprueft === true },
      },
    };
  } catch {
    return { ...basis, zusammenfassung: null };
  }
}
