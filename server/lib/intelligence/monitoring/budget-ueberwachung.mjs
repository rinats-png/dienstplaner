/* ==========================================================================
   INTELLIGENCE — 8-EBENEN-BUDGETÜBERWACHUNG, 11 ALARME & KAPAZITÄTSSIMULATOR
   (W-KIM-05)

   Reines Bewertungs-, Warn- und Simulationsmodul unter
   `server/lib/intelligence/monitoring/` (Strang C):
   - KEINE Importe aus `gateway/`, `anbieter-live.mjs`, `http-transport.mjs`
     oder `gemini-laufzeit.mjs`.
   - KEINE Netzaufrufe, KEINE Umgebungsvariablen, KEINE Dateizugriffe,
     KEINE bezahlten externen Alarmdienste, KEINE `node:`-Abhängigkeiten.
   - STRIKT ganzzahlige Mikroeuro-Arithmetik (`MIKRO_JE_EURO = 1_000_000`).
   - KEINE automatischen Budgeterhöhungen, KEINE automatische Aufladung,
     KEINE Preisänderungen, KEINE automatische Kündigung von Kundenverträgen.
   - BE-10B-Übersteuerungen von Planungswarnungen lockern NIEMALS finanzielle
     Budgetdeckel.
   - Fehlende oder unbestätigte Quellen bleiben ehrlich `null` (niemals 0).
   ========================================================================== */

import { MIKRO_JE_EURO, WARNSTUFEN_2027 } from "../credits-vorgaben.mjs";
import { GEMINI_TARIF_DECKEL_BE02 } from "../transport/gemini-konstanten.mjs";
import { KOSTENFENSTER_STANDARD } from "../limits/kostenfenster.mjs";
import { betriebstag } from "../../betriebszeit.mjs";

const tief = (o) => {
  if (!o || typeof o !== "object") return o;
  for (const v of Object.values(o)) if (v && typeof v === "object") tief(v);
  return Object.freeze(o);
};

export const BUDGET_EBENEN_DEFINITION = tief([
  { ebene: 1, id: "kundencredits", name: "Kundencredits", einheit: "credits" },
  { ebene: 2, id: "kunden_api_budget", name: "Internes Kunden-API-Budget", einheit: "mikro_euro" },
  { ebene: 3, id: "globales_tagesbudget", name: "Globales Tagesbudget", einheit: "mikro_euro" },
  { ebene: 4, id: "globales_monatsbudget", name: "Globales Monatsbudget", einheit: "mikro_euro" },
  { ebene: 5, id: "rollierendes_10min_budget", name: "Rollierendes 10-Minuten-Budget", einheit: "mikro_euro" },
  { ebene: 6, id: "google_projektobergrenze", name: "Google-Projektobergrenze", einheit: "mikro_euro" },
  { ebene: 7, id: "verfuegbares_guthaben", name: "Tatsächlich verfügbares Guthaben", einheit: "mikro_euro" },
  { ebene: 8, id: "entwicklungsreserve", name: "Reservierte Entwicklungskosten", einheit: "mikro_euro" },
]);

export const WARNUNG_CODES = Object.freeze([
  "KOSTENANSTIEG_UNGEWOEHNLICH",
  "AUFRUFE_SPRUNG",
  "WIEDERHOLUNGSSCHLEIFE",
  "FEHLERQUOTE_HOCH",
  "MODELLWAHL_UNWIRTSCHAFTLICH",
  "ERSCHOEPFUNG_VOR_MONATSENDE",
  "DECKUNGSBEITRAG_NEGATIV",
  "GOOGLE_ABWEICHUNG_ERHEBLICH",
  "PROJEKTBUDGET_UNZUREICHEND",
  "ABRECHNUNGSDATEN_FEHLEN_ODER_ALT",
  "GUTHABENDECKUNG_UNZUREICHEND",
]);

const WARNUNG_CODE_MENGE = new Set(WARNUNG_CODES);

export const STANDARD_SCHWELLEN = tief({
  kostenAnstieg: {
    basisTageMin: 3,
    warnungFaktor: 2,
    kritischFaktor: 3,
    mindestAnstiegMikroEuro: 500_000,
  },
  aufrufeSprung: {
    basisTageMin: 3,
    warnungFaktor: 2,
    kritischFaktor: 3,
    mindestAufrufe: 20,
  },
  wiederholungen: {
    mindestAufrufe: 10,
    warnungQuoteProzent: 15,
    kritischQuoteProzent: 30,
    warnungDuplikateJeSchluessel: 5,
    kritischDuplikateJeSchluessel: 10,
  },
  fehlerquote: {
    mindestAufrufe: 10,
    warnungProzent: 5,
    kritischProzent: 15,
  },
  modellwahl: {
    mindestKostenMikroEuro: MIKRO_JE_EURO,
    warnungStufe23AnteilProzent: 60,
    kritischStufe23AnteilProzent: 80,
    kostenJeAufrufWarnungFaktor: 2,
    kostenJeAufrufKritischFaktor: 3,
  },
  erschoepfung: {
    kritischAbTageRest: 7,
  },
  googleAbweichung: {
    mindestAbweichungMikroEuro: 500_000,
    warnungProzent: 5,
    kritischProzent: 15,
  },
  abrechnungsdaten: {
    maxAlterStunden: 24,
    kritischAlterStunden: 72,
    maxZukunftMinuten: 5,
  },
});

export const SIMULATIONS_SCHRITTE = Object.freeze([1, 5, 10, 25, 50, 100, 250]);

export const STANDARD_TARIF_MIX_PROFILE = tief({
  konservativ: { name: "Konservativ", mix: { intelligence: 70, plus: 25, max: 5 } },
  ausgewogen: { name: "Ausgewogen", mix: { intelligence: 50, plus: 35, max: 15 } },
  maxLastig: { name: "Max-lastig", mix: { intelligence: 20, plus: 30, max: 50 } },
});

const SIMULATIONS_TARIF_IDS = Object.freeze(["intelligence", "plus", "max"]);
const STUFE_RANG = Object.freeze({ ok: 0, hinweis: 1, warnung: 2, kritisch: 3 });
const BE10B_UEBERSTEUERUNGS_FELDER = Object.freeze([
  "planungswarnungUebersteuern",
  "be10bOverride",
  "be10bUebersteuerung",
  "deckelLockern",
  "budgetOverride",
]);

const istObjekt = (v) => Boolean(v && typeof v === "object" && !Array.isArray(v));
const istGanz = (v) => typeof v === "number" && Number.isSafeInteger(v);
const istGanzNichtNegativ = (v) => istGanz(v) && v >= 0;
const istGanzPositiv = (v) => istGanz(v) && v > 0;
const istEndlichNichtNegativ = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;
const istEndlichPositiv = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;

function textOderNull(v, maxLen = 120) {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s.length > 0 ? s.slice(0, maxLen) : null;
}

function zeitMsAus(wert) {
  if (typeof wert === "number" && Number.isFinite(wert)) return wert;
  if (typeof wert === "string" && wert.trim().length > 0) {
    const ms = Date.parse(wert);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function isoOderNull(wert) {
  const ms = zeitMsAus(wert);
  return ms === null ? null : new Date(ms).toISOString();
}

function hatBe10bUebersteuerungsVersuch(eingabe) {
  if (!istObjekt(eingabe)) return false;
  return BE10B_UEBERSTEUERUNGS_FELDER.some((k) => Boolean(eingabe[k]));
}

/** Exakte Auslastung in Prozent (auf 0,01 % abgerundet, ohne >100 % zu kappen). */
function prozentAbgerundet(zaehler, nenner) {
  if (!istGanzNichtNegativ(zaehler) || !istGanzPositiv(nenner)) return null;
  return Number((BigInt(zaehler) * 10_000n) / BigInt(nenner)) / 100;
}

/** Exakter Schwellenvergleich ohne Gleitkommarundung (zaehler * 100 >= schwelle * nenner). */
function erreichtSchwelleProzent(zaehler, nenner, schwelleProzent) {
  if (!istGanzNichtNegativ(zaehler) || !istGanzPositiv(nenner)) return false;
  const s = BigInt(Math.round(schwelleProzent * 100));
  return BigInt(zaehler) * 10_000n >= s * BigInt(nenner);
}

/** Faktor-Vergleich `zaehler >= nenner * faktor` (Faktor auf 0,01 genau via BigInt). */
function erreichtFaktor(zaehler, nenner, faktor) {
  if (!istGanzNichtNegativ(zaehler) || !istGanzPositiv(nenner) || !istEndlichPositiv(faktor)) return false;
  const f = BigInt(Math.round(faktor * 100));
  return BigInt(zaehler) * 100n >= BigInt(nenner) * f;
}

function faktorGerundet(zaehler, nenner) {
  if (!istGanzNichtNegativ(zaehler) || !istGanzPositiv(nenner)) return null;
  return Number((BigInt(zaehler) * 100n) / BigInt(nenner)) / 100;
}

function warnstufenAuswerten(verbraucht, limit) {
  if (!istGanzNichtNegativ(verbraucht) || !istGanzNichtNegativ(limit)) return null;
  if (limit === 0) {
    return Object.freeze({
      auslastungProzent: 100,
      warnstufe: 100,
      erreichteStufen: WARNSTUFEN_2027,
      status: "kritisch",
    });
  }
  const erreichte = [];
  for (const s of WARNSTUFEN_2027) {
    if (erreichtSchwelleProzent(verbraucht, limit, s)) erreichte.push(s);
  }
  const hoechste = erreichte.length ? erreichte[erreichte.length - 1] : null;
  const status = hoechste === 100
    ? "kritisch"
    : hoechste === 90
      ? "warnung"
      : hoechste === 75
        ? "hinweis"
        : "ok";
  return Object.freeze({
    auslastungProzent: prozentAbgerundet(verbraucht, limit),
    warnstufe: hoechste,
    erreichteStufen: Object.freeze(erreichte),
    status,
  });
}

function leereEbene(def, status = "unbekannt", hinweis = null, extra = {}) {
  return Object.freeze({
    ebene: def.ebene,
    id: def.id,
    name: def.name,
    einheit: def.einheit,
    verfuegbar: false,
    status,
    verbraucht: null,
    limit: null,
    rest: null,
    ueberschreitung: null,
    auslastungProzent: null,
    warnstufe: null,
    erreichteStufen: Object.freeze([]),
    schwellen: WARNSTUFEN_2027,
    quelle: extra.quelle ?? null,
    standIso: extra.standIso ?? null,
    hinweis,
    ...(extra.felder || {}),
  });
}

function standardEbene(def, roh, { verbrauchtFeld = "verbrauchtMikroEuro", limitFeld = "limitMikroEuro", extraFelder = null, limitNullErlaubt = false } = {}) {
  if (!istObjekt(roh)) {
    return leereEbene(def, "unbekannt", "Quelle fehlt oder ist nicht verfügbar.");
  }
  const quelle = textOderNull(roh.quelle);
  const standIso = isoOderNull(roh.standIso);
  const felder = extraFelder ? extraFelder(roh) : {};
  if (roh.bestaetigt === false) {
    return leereEbene(def, "unbestaetigt", "Quelle ist nicht bestätigt.", { quelle, standIso, felder });
  }
  const verbraucht = roh[verbrauchtFeld];
  const limit = roh[limitFeld];
  const limitOk = limitNullErlaubt ? istGanzNichtNegativ(limit) : istGanzPositiv(limit);
  if (!istGanzNichtNegativ(verbraucht) || !limitOk) {
    return leereEbene(def, "unbekannt", "Messwert oder Obergrenze fehlt bzw. ist ungültig.", { quelle, standIso, felder });
  }
  const stufen = warnstufenAuswerten(verbraucht, limit);
  return Object.freeze({
    ebene: def.ebene,
    id: def.id,
    name: def.name,
    einheit: def.einheit,
    verfuegbar: true,
    status: stufen.status,
    verbraucht,
    limit,
    rest: Math.max(0, limit - verbraucht),
    ueberschreitung: Math.max(0, verbraucht - limit),
    auslastungProzent: stufen.auslastungProzent,
    warnstufe: stufen.warnstufe,
    erreichteStufen: stufen.erreichteStufen,
    schwellen: WARNSTUFEN_2027,
    quelle,
    standIso,
    hinweis: stufen.warnstufe === 100
      ? "Grenze erreicht oder überschritten. Keine automatische Erhöhung oder Aufladung."
      : null,
    ...felder,
  });
}

function ebeneGuthaben(def, roh) {
  if (!istObjekt(roh)) {
    return leereEbene(def, "unbekannt", "Guthabenstand fehlt oder ist nicht bestätigt.");
  }
  const quelle = textOderNull(roh.quelle);
  const standIso = isoOderNull(roh.standIso);
  const bestaetigt = typeof roh.bestaetigt === "boolean" ? roh.bestaetigt : null;
  if (bestaetigt === false) {
    return leereEbene(def, "unbestaetigt", "Guthabenstand ist nicht bestätigt.", { quelle, standIso, felder: { bestaetigt } });
  }
  const direkt = istGanzNichtNegativ(roh.verbrauchtMikroEuro) && istGanzNichtNegativ(roh.limitMikroEuro);
  const bedarf = istGanzNichtNegativ(roh.benoetigtMikroEuro) && istGanzNichtNegativ(roh.verfuegbarMikroEuro);
  if (!direkt && !bedarf) {
    return leereEbene(def, "unbekannt", "Bestätigtes Guthaben oder Vergleichsbedarf fehlt.", { quelle, standIso, felder: { bestaetigt } });
  }
  const verbraucht = direkt ? roh.verbrauchtMikroEuro : roh.benoetigtMikroEuro;
  const limit = direkt ? roh.limitMikroEuro : roh.verfuegbarMikroEuro;
  const stufen = warnstufenAuswerten(verbraucht, limit);
  return Object.freeze({
    ebene: def.ebene,
    id: def.id,
    name: def.name,
    einheit: def.einheit,
    verfuegbar: true,
    status: stufen.status,
    verbraucht,
    limit,
    rest: Math.max(0, limit - verbraucht),
    ueberschreitung: Math.max(0, verbraucht - limit),
    auslastungProzent: stufen.auslastungProzent,
    warnstufe: stufen.warnstufe,
    erreichteStufen: stufen.erreichteStufen,
    schwellen: WARNSTUFEN_2027,
    quelle,
    standIso,
    hinweis: stufen.warnstufe === 100
      ? "Verfügbares Guthaben reicht nicht aus. Keine automatische Aufladung."
      : null,
    bestaetigt,
  });
}

/**
 * Bewertet eine optionale BE-24-Pilotbudget-Zusammenfassung rein lesend mit exakter
 * BigInt-Schwellenprüfung (75 / 90 / 100 %). Fehlende Werte bleiben ehrlich `null`.
 * @param {Record<string, any> | null | undefined} roh
 */
export function pilotBudgetBewerten(roh) {
  if (!istObjekt(roh)) return null;
  const datenFehler = roh.ok === false
    || (typeof roh.fehlerStatus === "string" && roh.fehlerStatus.length > 0)
    || istGanzPositiv(roh.lesefehlerAnzahl);
  const abgleichDifferenzenAnzahl = Array.isArray(roh.abgleichDifferenzen)
    ? roh.abgleichDifferenzen.length
    : (istGanzNichtNegativ(roh.abgleichDifferenzenAnzahl) ? roh.abgleichDifferenzenAnzahl : 0);
  const abgleichOffen = roh.abgleichOffen === true || abgleichDifferenzenAnzahl > 0;
  const monatsVerbraucht = istGanzNichtNegativ(roh.kostenMonatMikroEuro) ? roh.kostenMonatMikroEuro : null;
  const monatsLimit = istGanzPositiv(roh.globalesMonatsLimitMikroEuro) ? roh.globalesMonatsLimitMikroEuro : null;
  const gesamtVerbraucht = istGanzNichtNegativ(roh.kostenSeitBeginnMikroEuro) ? roh.kostenSeitBeginnMikroEuro : null;
  const gesamtLimit = istGanzPositiv(roh.gesamtBetriebsLimitMikroEuro) ? roh.gesamtBetriebsLimitMikroEuro : null;
  const monatsReserviert = roh.reserviertMonatMikroEuro === undefined
    ? 0
    : (istGanzNichtNegativ(roh.reserviertMonatMikroEuro) ? roh.reserviertMonatMikroEuro : null);
  const gesamtReserviert = roh.reserviertGesamtMikroEuro === undefined
    ? 0
    : (istGanzNichtNegativ(roh.reserviertGesamtMikroEuro) ? roh.reserviertGesamtMikroEuro : null);
  const monatsBelegt = monatsVerbraucht !== null && monatsReserviert !== null && Number.isSafeInteger(monatsVerbraucht + monatsReserviert)
    ? monatsVerbraucht + monatsReserviert
    : null;
  const gesamtBelegt = gesamtVerbraucht !== null && gesamtReserviert !== null && Number.isSafeInteger(gesamtVerbraucht + gesamtReserviert)
    ? gesamtVerbraucht + gesamtReserviert
    : null;
  const monatsStufen = monatsBelegt !== null && monatsLimit !== null
    ? warnstufenAuswerten(monatsBelegt, monatsLimit)
    : null;
  const gesamtStufen = gesamtBelegt !== null && gesamtLimit !== null
    ? warnstufenAuswerten(gesamtBelegt, gesamtLimit)
    : null;
  const finanzierungMikro = datenFehler && !istGanzPositiv(roh.zugewiesenePilotFinanzierungMikroEuro)
    ? null
    : (istGanzNichtNegativ(roh.zugewiesenePilotFinanzierungMikroEuro)
      ? roh.zugewiesenePilotFinanzierungMikroEuro
      : null);
  const finanzierungFehlt = datenFehler && finanzierungMikro === null
    ? null
    : (typeof roh.finanzierungFehlt === "boolean"
      ? roh.finanzierungFehlt
      : (finanzierungMikro !== null ? finanzierungMikro <= 0 : null));
  const globalPausiert = typeof roh.globalPausiert === "boolean" ? roh.globalPausiert : null;

  let rang = 0;
  if (monatsStufen && (STUFE_RANG[monatsStufen.status] || 0) > rang) rang = STUFE_RANG[monatsStufen.status];
  if (gesamtStufen && (STUFE_RANG[gesamtStufen.status] || 0) > rang) rang = STUFE_RANG[gesamtStufen.status];
  if (datenFehler || abgleichOffen || finanzierungFehlt === true || globalPausiert === true) {
    rang = Math.max(rang, STUFE_RANG.kritisch);
  }
  const status = rang === STUFE_RANG.kritisch
    ? "kritisch"
    : rang === STUFE_RANG.warnung
      ? "warnung"
      : rang === STUFE_RANG.hinweis
        ? "hinweis"
        : (monatsStufen || gesamtStufen ? "ok" : "unbekannt");

  let hinweis = null;
  if (datenFehler) hinweis = "Pilotbudget-Stand konnte nicht vollständig gelesen werden (fail-closed gesperrt).";
  else if (abgleichOffen) hinweis = "Ungeklärte Buchungsdifferenz im Pilotbudget (Abstimmung erforderlich; keine weiteren ungedeckten Aufrufe).";
  else if (globalPausiert === true) hinweis = "Pilot-KI-Nutzung ist global pausiert.";
  else if (finanzierungFehlt === true) hinweis = "Keine Pilotfinanzierung zugewiesen (fail-closed gesperrt).";
  else if (monatsStufen?.warnstufe === 100 || gesamtStufen?.warnstufe === 100) {
    hinweis = "Pilotbudget-Obergrenze erreicht oder überschritten. Keine automatische Erhöhung.";
  }

  return Object.freeze({
    aktivePiloten: istGanzNichtNegativ(roh.aktivePiloten) ? roh.aktivePiloten : null,
    abgelaufenePiloten: istGanzNichtNegativ(roh.abgelaufenePiloten) ? roh.abgelaufenePiloten : null,
    gesperrteKontingente: istGanzNichtNegativ(roh.gesperrteKontingente) ? roh.gesperrteKontingente : null,
    offeneAnfragen: istGanzNichtNegativ(roh.offeneAnfragen) ? roh.offeneAnfragen : null,
    creditsZugewiesenGesamt: istGanzNichtNegativ(roh.creditsZugewiesenGesamt) ? roh.creditsZugewiesenGesamt : null,
    creditsVerbrauchtGesamt: istGanzNichtNegativ(roh.creditsVerbrauchtGesamt) ? roh.creditsVerbrauchtGesamt : null,
    creditsRestGesamt: istGanzNichtNegativ(roh.creditsRestGesamt) ? roh.creditsRestGesamt : null,
    kostenMonatMikroEuro: monatsVerbraucht,
    reserviertMonatMikroEuro: istGanzNichtNegativ(roh.reserviertMonatMikroEuro) ? roh.reserviertMonatMikroEuro : null,
    globalesMonatsLimitMikroEuro: monatsLimit,
    monatAuslastungProzent: monatsStufen ? monatsStufen.auslastungProzent : null,
    monatWarnstufe: monatsStufen ? monatsStufen.warnstufe : null,
    monatStatus: monatsStufen ? monatsStufen.status : "unbekannt",
    kostenSeitBeginnMikroEuro: gesamtVerbraucht,
    reserviertGesamtMikroEuro: istGanzNichtNegativ(roh.reserviertGesamtMikroEuro) ? roh.reserviertGesamtMikroEuro : null,
    gesamtBetriebsLimitMikroEuro: gesamtLimit,
    gesamtAuslastungProzent: gesamtStufen ? gesamtStufen.auslastungProzent : null,
    gesamtWarnstufe: gesamtStufen ? gesamtStufen.warnstufe : null,
    gesamtStatus: gesamtStufen ? gesamtStufen.status : "unbekannt",
    zugewiesenePilotFinanzierungMikroEuro: finanzierungMikro,
    finanzierungFehlt,
    rechnerischeUeberbelegungMikroEuro: istGanzNichtNegativ(roh.rechnerischeUeberbelegungMikroEuro)
      ? roh.rechnerischeUeberbelegungMikroEuro
      : null,
    globalPausiert,
    datenFehler,
    fehlerGrund: textOderNull(roh.grund || roh.fehlerStatus),
    lesefehlerAnzahl: istGanzNichtNegativ(roh.lesefehlerAnzahl) ? roh.lesefehlerAnzahl : 0,
    abgleichOffen,
    abgleichDifferenzenAnzahl,
    status,
    hinweis,
  });
}

/**
 * Bewertet alle 8 getrennten Budget-Ebenen mit den Schwellen 75 / 90 / 100 %.
 * Fehlende oder unbestätigte Quellen bleiben ehrlich `null` (niemals 0).
 * BE-10B-Übersteuerungsflags werden ignoriert.
 *
 * @param {{
 *   kundencredits?: { verbraucht?: number, limit?: number, quelle?: string, standIso?: string, bestaetigt?: boolean } | null,
 *   kundenApiBudget?: { verbrauchtMikroEuro?: number, limitMikroEuro?: number, quelle?: string, standIso?: string, bestaetigt?: boolean } | null,
 *   globalesTagesbudget?: { verbrauchtMikroEuro?: number, limitMikroEuro?: number, quelle?: string, standIso?: string, bestaetigt?: boolean } | null,
 *   globalesMonatsbudget?: { verbrauchtMikroEuro?: number, limitMikroEuro?: number, quelle?: string, standIso?: string, bestaetigt?: boolean } | null,
 *   rollierendes10MinBudget?: { verbrauchtMikroEuro?: number, limitMikroEuro?: number, fensterMs?: number, quelle?: string, standIso?: string, bestaetigt?: boolean } | null,
 *   googleProjektobergrenze?: { verbrauchtMikroEuro?: number, limitMikroEuro?: number, quelle?: string, standIso?: string, bestaetigt?: boolean } | null,
 *   verfuegbaresGuthaben?: { verfuegbarMikroEuro?: number, benoetigtMikroEuro?: number, verbrauchtMikroEuro?: number, limitMikroEuro?: number, bestaetigt?: boolean, quelle?: string, standIso?: string } | null,
 *   entwicklungsreserve?: { verbrauchtMikroEuro?: number, limitMikroEuro?: number, getrenntVonKundenpool?: boolean, quelle?: string, standIso?: string, bestaetigt?: boolean } | null,
 *   standIso?: string,
 * }} [eingabe]
 */
export function achtEbenenBewerten(eingabe = {}) {
  const src = istObjekt(eingabe) ? eingabe : {};
  const uebersteuerungIgnoriert = hatBe10bUebersteuerungsVersuch(src);

  const ebenen = [
    standardEbene(BUDGET_EBENEN_DEFINITION[0], src.kundencredits, {
      verbrauchtFeld: "verbraucht",
      limitFeld: "limit",
    }),
    standardEbene(BUDGET_EBENEN_DEFINITION[1], src.kundenApiBudget),
    standardEbene(BUDGET_EBENEN_DEFINITION[2], src.globalesTagesbudget),
    standardEbene(BUDGET_EBENEN_DEFINITION[3], src.globalesMonatsbudget),
    standardEbene(BUDGET_EBENEN_DEFINITION[4], src.rollierendes10MinBudget, {
      extraFelder: (roh) => ({
        fensterMs: istGanzPositiv(roh.fensterMs) ? roh.fensterMs : KOSTENFENSTER_STANDARD.fensterMs,
      }),
    }),
    standardEbene(BUDGET_EBENEN_DEFINITION[5], src.googleProjektobergrenze),
    ebeneGuthaben(BUDGET_EBENEN_DEFINITION[6], src.verfuegbaresGuthaben),
    standardEbene(BUDGET_EBENEN_DEFINITION[7], src.entwicklungsreserve, {
      limitNullErlaubt: true,
      extraFelder: (roh) => ({
        angetastet: istGanzNichtNegativ(roh.verbrauchtMikroEuro) ? roh.verbrauchtMikroEuro > 0 : null,
        getrenntVonKundenpool: typeof roh.getrenntVonKundenpool === "boolean" ? roh.getrenntVonKundenpool : null,
      }),
    }),
  ];

  let hoechsteWarnstufe = null;
  let hoechsterRang = 0;
  const fehlendeEbenen = [];
  for (const e of ebenen) {
    if (!e.verfuegbar) {
      fehlendeEbenen.push(e.ebene);
      continue;
    }
    if (e.warnstufe !== null && (hoechsteWarnstufe === null || e.warnstufe > hoechsteWarnstufe)) {
      hoechsteWarnstufe = e.warnstufe;
    }
    if ((STUFE_RANG[e.status] || 0) > hoechsterRang) hoechsterRang = STUFE_RANG[e.status];
  }

  let gesamtStatus = "ok";
  if (hoechsterRang === STUFE_RANG.kritisch) gesamtStatus = "kritisch";
  else if (hoechsterRang === STUFE_RANG.warnung) gesamtStatus = "warnung";
  else if (hoechsterRang === STUFE_RANG.hinweis) gesamtStatus = "hinweis";
  else if (fehlendeEbenen.length > 0) gesamtStatus = "unvollstaendig";

  const pilotBudget = istObjekt(src.pilotBudget) ? pilotBudgetBewerten(src.pilotBudget) : null;
  return Object.freeze({
    ebenen: Object.freeze(ebenen),
    warnstufen: WARNSTUFEN_2027,
    hoechsteWarnstufe,
    gesamtStatus,
    fehlendeEbenen: Object.freeze(fehlendeEbenen),
    finanzdeckelUnveraendert: true,
    uebersteuerungIgnoriert,
    bewertetAm: isoOderNull(src.standIso),
    ...(pilotBudget ? { pilotBudget } : {}),
  });
}

/**
 * Kombiniert 8-Ebenen-Bewertung, Betreiberwarnungen und Kapazitätsanalyse.
 * Akzeptiert optional eine BE-24-`pilotBudget`-Zusammenfassung; fehlt sie,
 * bleibt die 8-Ebenen-Ausgabe unverändert kompatibel.
 * @param {Record<string, any>} [eingabe]
 */
export function budgetUeberwachungAuswerten(eingabe = {}) {
  const src = istObjekt(eingabe) ? eingabe : {};
  const ebenenBewertung = achtEbenenBewerten(src);
  const warnungen = betreiberWarnungenBerechnen(src);
  const kapazitaet = kapazitaetsAnalyse(src);
  const pilotBudget = istObjekt(src.pilotBudget) ? pilotBudgetBewerten(src.pilotBudget) : null;
  return Object.freeze({
    ebenenBewertung,
    warnungen,
    kapazitaet,
    ...(pilotBudget ? { pilotBudget } : {}),
  });
}

function mandantenBereinigen(liste) {
  if (!Array.isArray(liste)) return Object.freeze([]);
  const menge = new Set();
  for (const eintrag of liste) {
    if (typeof eintrag !== "string") continue;
    const id = eintrag.trim();
    if (!id || id.length > 100 || id.includes("@")) continue;
    menge.add(id);
  }
  return Object.freeze([...menge].sort());
}

function warnungErstellen({ code, stufe, titel, beschreibung, wert = null, schwelle = null, betroffeneMandanten = [], empfehlung }) {
  return Object.freeze({
    code,
    stufe,
    titel,
    beschreibung,
    wert: typeof wert === "number" && Number.isFinite(wert) ? wert : null,
    schwelle: typeof schwelle === "number" && Number.isFinite(schwelle) ? schwelle : null,
    betroffeneMandanten: mandantenBereinigen(betroffeneMandanten),
    empfehlung,
  });
}

function berlinMonatsinfo(opt) {
  if (istObjekt(opt) && istGanzPositiv(opt.tagImMonat) && istGanzPositiv(opt.tageImMonat)
    && opt.tageImMonat <= 31 && opt.tagImMonat <= opt.tageImMonat) {
    return { tagImMonat: opt.tagImMonat, tageImMonat: opt.tageImMonat };
  }
  const ms = istObjekt(opt) ? zeitMsAus(opt.jetztMs) : null;
  if (ms === null) return null;
  const tag = betriebstag(ms);
  const jahr = Number(tag.slice(0, 4));
  const monat = Number(tag.slice(5, 7));
  const tagImMonat = Number(tag.slice(8, 10));
  const tageImMonat = new Date(Date.UTC(jahr, monat, 0)).getUTCDate();
  return { tagImMonat, tageImMonat };
}

function schwellenAufloesen(eingabe) {
  const o = istObjekt(eingabe) ? eingabe : {};
  const zahlPos = (v, fallback) => (istEndlichPositiv(v) ? v : fallback);
  const ganzPos = (v, fallback) => (istGanzPositiv(v) ? v : fallback);
  const ganzNichtNeg = (v, fallback) => (istGanzNichtNegativ(v) ? v : fallback);
  return {
    kostenAnstieg: {
      basisTageMin: ganzPos(o.kostenBasisTageMin, STANDARD_SCHWELLEN.kostenAnstieg.basisTageMin),
      warnungFaktor: zahlPos(o.kostenAnstiegWarnungFaktor, STANDARD_SCHWELLEN.kostenAnstieg.warnungFaktor),
      kritischFaktor: zahlPos(o.kostenAnstiegKritischFaktor, STANDARD_SCHWELLEN.kostenAnstieg.kritischFaktor),
      mindestAnstiegMikroEuro: ganzNichtNeg(o.kostenMindestAnstiegMikroEuro, STANDARD_SCHWELLEN.kostenAnstieg.mindestAnstiegMikroEuro),
    },
    aufrufeSprung: {
      basisTageMin: ganzPos(o.aufrufeBasisTageMin, STANDARD_SCHWELLEN.aufrufeSprung.basisTageMin),
      warnungFaktor: zahlPos(o.aufrufeSprungWarnungFaktor, STANDARD_SCHWELLEN.aufrufeSprung.warnungFaktor),
      kritischFaktor: zahlPos(o.aufrufeSprungKritischFaktor, STANDARD_SCHWELLEN.aufrufeSprung.kritischFaktor),
      mindestAufrufe: ganzPos(o.aufrufeMindestanzahl, STANDARD_SCHWELLEN.aufrufeSprung.mindestAufrufe),
    },
    wiederholungen: {
      mindestAufrufe: ganzPos(o.wiederholungenMindestAufrufe, STANDARD_SCHWELLEN.wiederholungen.mindestAufrufe),
      warnungQuoteProzent: zahlPos(o.wiederholungenWarnungProzent, STANDARD_SCHWELLEN.wiederholungen.warnungQuoteProzent),
      kritischQuoteProzent: zahlPos(o.wiederholungenKritischProzent, STANDARD_SCHWELLEN.wiederholungen.kritischQuoteProzent),
      warnungDuplikateJeSchluessel: ganzPos(o.duplikateWarnungJeSchluessel, STANDARD_SCHWELLEN.wiederholungen.warnungDuplikateJeSchluessel),
      kritischDuplikateJeSchluessel: ganzPos(o.duplikateKritischJeSchluessel, STANDARD_SCHWELLEN.wiederholungen.kritischDuplikateJeSchluessel),
    },
    fehlerquote: {
      mindestAufrufe: ganzPos(o.fehlerMindestAufrufe, STANDARD_SCHWELLEN.fehlerquote.mindestAufrufe),
      warnungProzent: zahlPos(o.fehlerquoteWarnungProzent, STANDARD_SCHWELLEN.fehlerquote.warnungProzent),
      kritischProzent: zahlPos(o.fehlerquoteKritischProzent, STANDARD_SCHWELLEN.fehlerquote.kritischProzent),
    },
    modellwahl: {
      mindestKostenMikroEuro: ganzNichtNeg(o.modellwahlMindestKostenMikroEuro, STANDARD_SCHWELLEN.modellwahl.mindestKostenMikroEuro),
      warnungStufe23AnteilProzent: zahlPos(o.stufe23WarnungProzent, STANDARD_SCHWELLEN.modellwahl.warnungStufe23AnteilProzent),
      kritischStufe23AnteilProzent: zahlPos(o.stufe23KritischProzent, STANDARD_SCHWELLEN.modellwahl.kritischStufe23AnteilProzent),
      kostenJeAufrufWarnungFaktor: zahlPos(o.kostenJeAufrufWarnungFaktor, STANDARD_SCHWELLEN.modellwahl.kostenJeAufrufWarnungFaktor),
      kostenJeAufrufKritischFaktor: zahlPos(o.kostenJeAufrufKritischFaktor, STANDARD_SCHWELLEN.modellwahl.kostenJeAufrufKritischFaktor),
    },
    erschoepfung: {
      kritischAbTageRest: ganzNichtNeg(o.erschoepfungKritischAbTageRest, STANDARD_SCHWELLEN.erschoepfung.kritischAbTageRest),
    },
    googleAbweichung: {
      mindestAbweichungMikroEuro: ganzNichtNeg(o.googleAbweichungMindestMikroEuro, STANDARD_SCHWELLEN.googleAbweichung.mindestAbweichungMikroEuro),
      warnungProzent: zahlPos(o.googleAbweichungWarnungProzent, STANDARD_SCHWELLEN.googleAbweichung.warnungProzent),
      kritischProzent: zahlPos(o.googleAbweichungKritischProzent, STANDARD_SCHWELLEN.googleAbweichung.kritischProzent),
    },
    abrechnungsdaten: {
      maxAlterStunden: zahlPos(o.abrechnungMaxAlterStunden, STANDARD_SCHWELLEN.abrechnungsdaten.maxAlterStunden),
      kritischAlterStunden: zahlPos(o.abrechnungKritischAlterStunden, STANDARD_SCHWELLEN.abrechnungsdaten.kritischAlterStunden),
      maxZukunftMinuten: zahlPos(o.abrechnungMaxZukunftMinuten, STANDARD_SCHWELLEN.abrechnungsdaten.maxZukunftMinuten),
    },
  };
}

/**
 * Berechnet alle 11 Betreiber-Anomalie- und Risikowarnungen.
 * Keine automatischen Gegenmaßnahmen, keine bezahlten externen Alarmdienste.
 *
 * @param {{
 *   kostenTrend?: { aktuellMikroEuro?: number, basisMittelMikroEuro?: number, basisTage?: number, betroffeneMandanten?: string[] } | null,
 *   aufrufeTrend?: { aktuell?: number, basisMittel?: number, basisTage?: number, betroffeneMandanten?: string[] } | null,
 *   wiederholungen?: { gesamtAufrufe?: number, wiederholungen?: number, duplikate?: number, maxProSchluessel?: number, betroffeneMandanten?: string[] } | null,
 *   fehler?: { gesamtAufrufe?: number, fehlerAufrufe?: number, betroffeneMandanten?: string[] } | null,
 *   modellwahl?: { gesamtKostenMikroEuro?: number, stufe2Und3KostenMikroEuro?: number, aufrufe?: number, erwartetKostenJeAufrufMikroEuro?: number, betroffeneMandanten?: string[] } | null,
 *   prognose?: { verbrauchtMikroEuro?: number, limitMikroEuro?: number, tagesRateMikroEuro?: number, jetztMs?: number | string, tagImMonat?: number, tageImMonat?: number, betroffeneMandanten?: string[] } | null,
 *   deckungsbeitrag?: { portfolioMikroEuro?: number, kunden?: Array<{ mandantId?: string, erloesMikroEuro?: number, kostenMikroEuro?: number }> } | null,
 *   googleAbgleich?: { centricMikroEuro?: number, googleBestaetigtMikroEuro?: number, betroffeneMandanten?: string[] } | null,
 *   projektDeckung?: { summeGebuchteKundenBudgetsMikroEuro?: number, globalesMonatsbudgetMikroEuro?: number | null, googleProjektobergrenzeMikroEuro?: number | null, fensterReserveMikroEuro?: number | null, betroffeneMandanten?: string[] } | null,
 *   abrechnungsdaten?: { vorhanden?: boolean, standIso?: string | null, alterStunden?: number | null, jetztMs?: number | string, betroffeneMandanten?: string[] } | null,
 *   guthabenDeckung?: { verfuegbarMikroEuro?: number | null, bestaetigt?: boolean, maxRestRisikoMikroEuro?: number | null, entwicklungsReserveMikroEuro?: number | null, entwicklungsReserveVerbrauchtMikroEuro?: number | null, betroffeneMandanten?: string[] } | null,
 *   jetztMs?: number | string,
 *   schwellen?: Record<string, number>,
 * }} [eingabe]
 */
export function betreiberWarnungenBerechnen(eingabe = {}) {
  const src = istObjekt(eingabe) ? eingabe : {};
  const s = schwellenAufloesen(src.schwellen);
  const jetztMs = zeitMsAus(src.jetztMs);
  const warnungen = [];

  /* 1. KOSTENANSTIEG_UNGEWOEHNLICH */
  if (istObjekt(src.kostenTrend)) {
    const k = src.kostenTrend;
    const tageOk = k.basisTage === undefined || (istGanzNichtNegativ(k.basisTage) && k.basisTage >= s.kostenAnstieg.basisTageMin);
    if (tageOk && istGanzNichtNegativ(k.aktuellMikroEuro) && istGanzPositiv(k.basisMittelMikroEuro)) {
      const anstieg = k.aktuellMikroEuro - k.basisMittelMikroEuro;
      if (anstieg >= s.kostenAnstieg.mindestAnstiegMikroEuro) {
        const faktor = faktorGerundet(k.aktuellMikroEuro, k.basisMittelMikroEuro);
        if (erreichtFaktor(k.aktuellMikroEuro, k.basisMittelMikroEuro, s.kostenAnstieg.kritischFaktor)) {
          warnungen.push(warnungErstellen({
            code: "KOSTENANSTIEG_UNGEWOEHNLICH",
            stufe: "kritisch",
            titel: "Kritischer Kostenanstieg",
            beschreibung: `Aktuelle Kosten liegen beim ${faktor}-fachen des Vergleichsmittels.`,
            wert: faktor,
            schwelle: s.kostenAnstieg.kritischFaktor,
            betroffeneMandanten: k.betroffeneMandanten,
            empfehlung: "Aufrufursache, Modellwahl und aktive Limits sofort manuell prüfen; keine automatische Budgeterhöhung.",
          }));
        } else if (erreichtFaktor(k.aktuellMikroEuro, k.basisMittelMikroEuro, s.kostenAnstieg.warnungFaktor)) {
          warnungen.push(warnungErstellen({
            code: "KOSTENANSTIEG_UNGEWOEHNLICH",
            stufe: "warnung",
            titel: "Ungewöhnlicher Kostenanstieg",
            beschreibung: `Aktuelle Kosten liegen beim ${faktor}-fachen des Vergleichsmittels.`,
            wert: faktor,
            schwelle: s.kostenAnstieg.warnungFaktor,
            betroffeneMandanten: k.betroffeneMandanten,
            empfehlung: "Verbrauchstreiber und Tarifauslastung zeitnah prüfen.",
          }));
        }
      }
    }
  }

  /* 2. AUFRUFE_SPRUNG */
  if (istObjekt(src.aufrufeTrend)) {
    const a = src.aufrufeTrend;
    const tageOk = a.basisTage === undefined || (istGanzNichtNegativ(a.basisTage) && a.basisTage >= s.aufrufeSprung.basisTageMin);
    if (tageOk && istGanzNichtNegativ(a.aktuell) && istGanzPositiv(a.basisMittel) && a.aktuell >= s.aufrufeSprung.mindestAufrufe) {
      const faktor = faktorGerundet(a.aktuell, a.basisMittel);
      if (erreichtFaktor(a.aktuell, a.basisMittel, s.aufrufeSprung.kritischFaktor)) {
        warnungen.push(warnungErstellen({
          code: "AUFRUFE_SPRUNG",
          stufe: "kritisch",
          titel: "Sprunghafter Anstieg der API-Aufrufe",
          beschreibung: `Aufrufvolumen liegt beim ${faktor}-fachen des Vergleichsmittels.`,
          wert: faktor,
          schwelle: s.aufrufeSprung.kritischFaktor,
          betroffeneMandanten: a.betroffeneMandanten,
          empfehlung: "Client-Schleifen, Batch-Läufe und Ratenbegrenzung manuell prüfen.",
        }));
      } else if (erreichtFaktor(a.aktuell, a.basisMittel, s.aufrufeSprung.warnungFaktor)) {
        warnungen.push(warnungErstellen({
          code: "AUFRUFE_SPRUNG",
          stufe: "warnung",
          titel: "Erhöhtes API-Aufrufvolumen",
          beschreibung: `Aufrufvolumen liegt beim ${faktor}-fachen des Vergleichsmittels.`,
          wert: faktor,
          schwelle: s.aufrufeSprung.warnungFaktor,
          betroffeneMandanten: a.betroffeneMandanten,
          empfehlung: "Aufrufquelle und Zeitfenster beobachten.",
        }));
      }
    }
  }

  /* 3. WIEDERHOLUNGSSCHLEIFE */
  if (istObjekt(src.wiederholungen)) {
    const w = src.wiederholungen;
    const gesamt = istGanzPositiv(w.gesamtAufrufe) ? w.gesamtAufrufe : null;
    const wied = istGanzNichtNegativ(w.wiederholungen) ? w.wiederholungen : null;
    const dup = istGanzNichtNegativ(w.duplikate) ? w.duplikate : null;
    const maxKey = istGanzNichtNegativ(w.maxProSchluessel) ? w.maxProSchluessel : null;
    const auffaellig = wied !== null || dup !== null ? (wied ?? 0) + (dup ?? 0) : null;
    const quoteOk = gesamt !== null && auffaellig !== null && gesamt >= s.wiederholungen.mindestAufrufe;
    const quote = quoteOk ? prozentAbgerundet(auffaellig, gesamt) : null;

    const quoteKrit = quoteOk && erreichtSchwelleProzent(auffaellig, gesamt, s.wiederholungen.kritischQuoteProzent);
    const keyKrit = maxKey !== null && maxKey >= s.wiederholungen.kritischDuplikateJeSchluessel;
    const quoteWarn = quoteOk && erreichtSchwelleProzent(auffaellig, gesamt, s.wiederholungen.warnungQuoteProzent);
    const keyWarn = maxKey !== null && maxKey >= s.wiederholungen.warnungDuplikateJeSchluessel;

    if (quoteKrit || keyKrit) {
      warnungen.push(warnungErstellen({
        code: "WIEDERHOLUNGSSCHLEIFE",
        stufe: "kritisch",
        titel: "Wiederholungs- oder Duplikatschleife erkannt",
        beschreibung: quoteKrit
          ? `Anteil an Wiederholungen/Duplikaten beträgt ${quote} %.`
          : `Bis zu ${maxKey} identische Aufrufe für denselben Schlüssel.`,
        wert: quoteKrit ? quote : maxKey,
        schwelle: quoteKrit ? s.wiederholungen.kritischQuoteProzent : s.wiederholungen.kritischDuplikateJeSchluessel,
        betroffeneMandanten: w.betroffeneMandanten,
        empfehlung: "Retry-Politik, Idempotenzschlüssel und betroffene Aufrufkette sofort prüfen.",
      }));
    } else if (quoteWarn || keyWarn) {
      warnungen.push(warnungErstellen({
        code: "WIEDERHOLUNGSSCHLEIFE",
        stufe: "warnung",
        titel: "Erhöhte Wiederholungs- oder Duplikatrate",
        beschreibung: quoteWarn
          ? `Anteil an Wiederholungen/Duplikaten beträgt ${quote} %.`
          : `Bis zu ${maxKey} identische Aufrufe für denselben Schlüssel.`,
        wert: quoteWarn ? quote : maxKey,
        schwelle: quoteWarn ? s.wiederholungen.warnungQuoteProzent : s.wiederholungen.warnungDuplikateJeSchluessel,
        betroffeneMandanten: w.betroffeneMandanten,
        empfehlung: "Wiederholungsversuche und Client-Abfragen auf Schleifen untersuchen.",
      }));
    }
  }

  /* 4. FEHLERQUOTE_HOCH */
  if (istObjekt(src.fehler)) {
    const f = src.fehler;
    if (istGanzPositiv(f.gesamtAufrufe) && istGanzNichtNegativ(f.fehlerAufrufe)
      && f.fehlerAufrufe <= f.gesamtAufrufe && f.gesamtAufrufe >= s.fehlerquote.mindestAufrufe) {
      const quote = prozentAbgerundet(f.fehlerAufrufe, f.gesamtAufrufe);
      if (erreichtSchwelleProzent(f.fehlerAufrufe, f.gesamtAufrufe, s.fehlerquote.kritischProzent)) {
        warnungen.push(warnungErstellen({
          code: "FEHLERQUOTE_HOCH",
          stufe: "kritisch",
          titel: "Kritische Fehlerquote",
          beschreibung: `Fehlerquote liegt bei ${quote} % (${f.fehlerAufrufe}/${f.gesamtAufrufe}).`,
          wert: quote,
          schwelle: s.fehlerquote.kritischProzent,
          betroffeneMandanten: f.betroffeneMandanten,
          empfehlung: "Ursache (429/5xx/Validierung) prüfen und unnötige Folgekosten durch Fehlversuche vermeiden.",
        }));
      } else if (erreichtSchwelleProzent(f.fehlerAufrufe, f.gesamtAufrufe, s.fehlerquote.warnungProzent)) {
        warnungen.push(warnungErstellen({
          code: "FEHLERQUOTE_HOCH",
          stufe: "warnung",
          titel: "Erhöhte Fehlerquote",
          beschreibung: `Fehlerquote liegt bei ${quote} % (${f.fehlerAufrufe}/${f.gesamtAufrufe}).`,
          wert: quote,
          schwelle: s.fehlerquote.warnungProzent,
          betroffeneMandanten: f.betroffeneMandanten,
          empfehlung: "Fehlerklassen und Circuit-Breaker-Status prüfen.",
        }));
      }
    }
  }

  /* 5. MODELLWAHL_UNWIRTSCHAFTLICH */
  if (istObjekt(src.modellwahl)) {
    const m = src.modellwahl;
    let stufe = null;
    let beschreibung = "";
    let wert = null;
    let schwelle = null;

    if (istGanzPositiv(m.gesamtKostenMikroEuro) && istGanzNichtNegativ(m.stufe2Und3KostenMikroEuro)
      && m.stufe2Und3KostenMikroEuro <= m.gesamtKostenMikroEuro
      && m.gesamtKostenMikroEuro >= s.modellwahl.mindestKostenMikroEuro) {
      const anteil = prozentAbgerundet(m.stufe2Und3KostenMikroEuro, m.gesamtKostenMikroEuro);
      if (erreichtSchwelleProzent(m.stufe2Und3KostenMikroEuro, m.gesamtKostenMikroEuro, s.modellwahl.kritischStufe23AnteilProzent)) {
        stufe = "kritisch";
        beschreibung = `Stufe-2/3-Kostenanteil liegt bei ${anteil} %.`;
        wert = anteil;
        schwelle = s.modellwahl.kritischStufe23AnteilProzent;
      } else if (erreichtSchwelleProzent(m.stufe2Und3KostenMikroEuro, m.gesamtKostenMikroEuro, s.modellwahl.warnungStufe23AnteilProzent)) {
        stufe = "warnung";
        beschreibung = `Stufe-2/3-Kostenanteil liegt bei ${anteil} %.`;
        wert = anteil;
        schwelle = s.modellwahl.warnungStufe23AnteilProzent;
      }
    }

    if (istGanzPositiv(m.gesamtKostenMikroEuro) && istGanzPositiv(m.aufrufe)
      && istGanzPositiv(m.erwartetKostenJeAufrufMikroEuro)
      && m.gesamtKostenMikroEuro >= s.modellwahl.mindestKostenMikroEuro) {
      const kostenJeAufruf = Math.round(m.gesamtKostenMikroEuro / m.aufrufe);
      const faktor = faktorGerundet(kostenJeAufruf, m.erwartetKostenJeAufrufMikroEuro);
      if (erreichtFaktor(kostenJeAufruf, m.erwartetKostenJeAufrufMikroEuro, s.modellwahl.kostenJeAufrufKritischFaktor)) {
        stufe = "kritisch";
        beschreibung = `Kosten je Aufruf liegen beim ${faktor}-fachen des Erwartungswerts.`;
        wert = faktor;
        schwelle = s.modellwahl.kostenJeAufrufKritischFaktor;
      } else if (stufe === null && erreichtFaktor(kostenJeAufruf, m.erwartetKostenJeAufrufMikroEuro, s.modellwahl.kostenJeAufrufWarnungFaktor)) {
        stufe = "warnung";
        beschreibung = `Kosten je Aufruf liegen beim ${faktor}-fachen des Erwartungswerts.`;
        wert = faktor;
        schwelle = s.modellwahl.kostenJeAufrufWarnungFaktor;
      }
    }

    if (stufe !== null) {
      warnungen.push(warnungErstellen({
        code: "MODELLWAHL_UNWIRTSCHAFTLICH",
        stufe,
        titel: "Unwirtschaftliche Modellwahl",
        beschreibung,
        wert,
        schwelle,
        betroffeneMandanten: m.betroffeneMandanten,
        empfehlung: "Routing prüfen, ob Aufgaben mit Stufe 1 lösbar sind; keine automatische Preiserhöhung.",
      }));
    }
  }

  /* 6. ERSCHOEPFUNG_VOR_MONATSENDE */
  if (istObjekt(src.prognose)) {
    const p = src.prognose;
    const kal = berlinMonatsinfo({
      tagImMonat: p.tagImMonat,
      tageImMonat: p.tageImMonat,
      jetztMs: p.jetztMs !== undefined ? p.jetztMs : jetztMs,
    });
    if (kal && istGanzNichtNegativ(p.verbrauchtMikroEuro) && istGanzPositiv(p.limitMikroEuro)) {
      const restTage = kal.tageImMonat - kal.tagImMonat;
      const tagesRate = istGanzNichtNegativ(p.tagesRateMikroEuro)
        ? p.tagesRateMikroEuro
        : Number((BigInt(p.verbrauchtMikroEuro) + BigInt(kal.tagImMonat - 1)) / BigInt(kal.tagImMonat));
      const bereitsErschoepftVorEnde = p.verbrauchtMikroEuro >= p.limitMikroEuro && restTage > 0;
      const prognoseMikro = BigInt(p.verbrauchtMikroEuro) + BigInt(tagesRate) * BigInt(restTage);
      const erschoepftVorEnde = bereitsErschoepftVorEnde || (restTage > 0 && prognoseMikro > BigInt(p.limitMikroEuro));
      if (erschoepftVorEnde) {
        const tageBis = p.verbrauchtMikroEuro >= p.limitMikroEuro
          ? 0
          : (tagesRate > 0 ? Math.floor((p.limitMikroEuro - p.verbrauchtMikroEuro) / tagesRate) : restTage);
        const erschoepfungsTag = Math.min(kal.tageImMonat, kal.tagImMonat + tageBis);
        const stufe = bereitsErschoepftVorEnde || tageBis <= s.erschoepfung.kritischAbTageRest
          ? "kritisch"
          : "warnung";
        warnungen.push(warnungErstellen({
          code: "ERSCHOEPFUNG_VOR_MONATSENDE",
          stufe,
          titel: "Prognostizierte Budgeterschöpfung vor Monatsende",
          beschreibung: bereitsErschoepftVorEnde
            ? `Budget ist bereits an Tag ${kal.tagImMonat} von ${kal.tageImMonat} (Europe/Berlin) erschöpft.`
            : `Aktuelle Verbrauchsrate erschöpft das Budget voraussichtlich an Tag ${erschoepfungsTag} von ${kal.tageImMonat} (Europe/Berlin).`,
          wert: erschoepfungsTag,
          schwelle: kal.tageImMonat,
          betroffeneMandanten: p.betroffeneMandanten,
          empfehlung: "Auslastung und manuelle Freigabeoptionen prüfen; keine automatische Budgeterhöhung oder Aufladung.",
        }));
      }
    }
  }

  /* 7. DECKUNGSBEITRAG_NEGATIV */
  if (istObjekt(src.deckungsbeitrag)) {
    const d = src.deckungsbeitrag;
    const betroffene = [];
    let kundenSumme = 0;
    let kundenGueltig = 0;
    let schlechtesterKunde = null;
    if (Array.isArray(d.kunden)) {
      for (const k of d.kunden) {
        if (!istObjekt(k) || !istGanzNichtNegativ(k.erloesMikroEuro) || !istGanzNichtNegativ(k.kostenMikroEuro)) continue;
        const db = k.erloesMikroEuro - k.kostenMikroEuro;
        kundenSumme += db;
        kundenGueltig += 1;
        if (db < 0) {
          if (typeof k.mandantId === "string") betroffene.push(k.mandantId);
          if (schlechtesterKunde === null || db < schlechtesterKunde) schlechtesterKunde = db;
        }
      }
    }
    const portfolio = istGanz(d.portfolioMikroEuro)
      ? d.portfolioMikroEuro
      : (kundenGueltig > 0 ? kundenSumme : null);
    if (portfolio !== null && portfolio < 0) {
      warnungen.push(warnungErstellen({
        code: "DECKUNGSBEITRAG_NEGATIV",
        stufe: "kritisch",
        titel: "Negativer Portfolio-Deckungsbeitrag",
        beschreibung: `Gesamt-Deckungsbeitrag liegt bei ${portfolio} Mikroeuro.`,
        wert: portfolio,
        schwelle: 0,
        betroffeneMandanten: betroffene,
        empfehlung: "Modellkosten, Fehlversuche und Tarifdeckel manuell überprüfen; keine automatische Preisänderung oder Kündigung.",
      }));
    } else if (schlechtesterKunde !== null && schlechtesterKunde < 0) {
      warnungen.push(warnungErstellen({
        code: "DECKUNGSBEITRAG_NEGATIV",
        stufe: "warnung",
        titel: "Negativer Deckungsbeitrag bei einzelnen Mandanten",
        beschreibung: `Mindestens ein Mandant weist einen negativen Deckungsbeitrag auf (${schlechtesterKunde} Mikroeuro).`,
        wert: schlechtesterKunde,
        schwelle: 0,
        betroffeneMandanten: betroffene,
        empfehlung: "Ursache je Mandant prüfen (Modellwahl, Wiederholungen); keine automatische Vertragsänderung.",
      }));
    }
  }

  /* 8. GOOGLE_ABWEICHUNG_ERHEBLICH */
  if (istObjekt(src.googleAbgleich)) {
    const g = src.googleAbgleich;
    if (istGanzNichtNegativ(g.centricMikroEuro) && istGanzNichtNegativ(g.googleBestaetigtMikroEuro)) {
      const diff = g.googleBestaetigtMikroEuro - g.centricMikroEuro;
      const absDiff = Math.abs(diff);
      if (absDiff >= s.googleAbweichung.mindestAbweichungMikroEuro && absDiff > 0) {
        const basis = g.centricMikroEuro > 0 ? g.centricMikroEuro : g.googleBestaetigtMikroEuro;
        const prozent = prozentAbgerundet(absDiff, basis);
        const diffEuro = diff / MIKRO_JE_EURO;
        const diffStellen = diffEuro !== 0 && Math.abs(diffEuro) < 0.1 ? 4 : 2;
        const diffText = `${diffEuro.toLocaleString("de-DE", { minimumFractionDigits: diffStellen, maximumFractionDigits: diffStellen })} €`;
        const prozentText = typeof prozent === "number" && Number.isFinite(prozent)
          ? prozent.toLocaleString("de-DE", { maximumFractionDigits: 2 })
          : String(prozent ?? "0");
        if (g.centricMikroEuro === 0 || erreichtSchwelleProzent(absDiff, basis, s.googleAbweichung.kritischProzent)) {
          warnungen.push(warnungErstellen({
            code: "GOOGLE_ABWEICHUNG_ERHEBLICH",
            stufe: "kritisch",
            titel: "Erhebliche Abweichung zu bestätigten Google-Kosten",
            beschreibung: `Bestätigte Google-Kosten weichen um ${diffText} (${prozentText} %) von der CENTRIC-Rechnung ab.`,
            wert: diff,
            schwelle: s.googleAbweichung.kritischProzent,
            betroffeneMandanten: g.betroffeneMandanten,
            empfehlung: "Wechselkurs, Tokenpreise, Regionalfaktor und ungeklärte Projektkosten sofort abgleichen.",
          }));
        } else if (erreichtSchwelleProzent(absDiff, basis, s.googleAbweichung.warnungProzent)) {
          warnungen.push(warnungErstellen({
            code: "GOOGLE_ABWEICHUNG_ERHEBLICH",
            stufe: "warnung",
            titel: "Abweichung zu bestätigten Google-Kosten",
            beschreibung: `Bestätigte Google-Kosten weichen um ${diffText} (${prozentText} %) von der CENTRIC-Rechnung ab.`,
            wert: diff,
            schwelle: s.googleAbweichung.warnungProzent,
            betroffeneMandanten: g.betroffeneMandanten,
            empfehlung: "Abrechnungsposten und Berechnungsannahmen prüfen.",
          }));
        }
      }
    }
  }

  /* 9. PROJEKTBUDGET_UNZUREICHEND */
  if (istObjekt(src.projektDeckung) && istGanzNichtNegativ(src.projektDeckung.summeGebuchteKundenBudgetsMikroEuro)) {
    const pd = src.projektDeckung;
    const summe = pd.summeGebuchteKundenBudgetsMikroEuro;
    const reserve = istGanzNichtNegativ(pd.fensterReserveMikroEuro) ? pd.fensterReserveMikroEuro : 0;
    const grenzen = [];
    if (istGanzPositiv(pd.globalesMonatsbudgetMikroEuro)) {
      grenzen.push({ name: "globales Monatsbudget", wert: pd.globalesMonatsbudgetMikroEuro });
    }
    if (istGanzPositiv(pd.googleProjektobergrenzeMikroEuro)) {
      grenzen.push({
        name: "Google-Projektobergrenze",
        wert: Math.max(0, pd.googleProjektobergrenzeMikroEuro - reserve),
      });
    }
    let engste = null;
    for (const gr of grenzen) {
      if (engste === null || gr.wert < engste.wert) engste = gr;
    }
    if (engste !== null && summe > engste.wert) {
      warnungen.push(warnungErstellen({
        code: "PROJEKTBUDGET_UNZUREICHEND",
        stufe: "kritisch",
        titel: "Projekt- oder Monatsbudget deckt gebuchte Kundenbudgets nicht",
        beschreibung: `Gebuchte Kunden-API-Budgets (${summe} Mikroeuro) überschreiten ${engste.name} (${engste.wert} Mikroeuro).`,
        wert: summe,
        schwelle: engste.wert,
        betroffeneMandanten: pd.betroffeneMandanten,
        empfehlung: "Keine weiteren ungedeckten Buchungen sofort aktivieren; Obergrenzen und Kundenpakete manuell angleichen.",
      }));
    }
  }

  /* 10. ABRECHNUNGSDATEN_FEHLEN_ODER_ALT */
  {
    const ab = src.abrechnungsdaten;
    const maxH = s.abrechnungsdaten.maxAlterStunden;
    const kritH = Math.max(maxH, s.abrechnungsdaten.kritischAlterStunden);
    if (!istObjekt(ab) || ab.vorhanden === false) {
      warnungen.push(warnungErstellen({
        code: "ABRECHNUNGSDATEN_FEHLEN_ODER_ALT",
        stufe: "kritisch",
        titel: "Google-Abrechnungsdaten fehlen",
        beschreibung: "Es liegen keine bestätigten Google-Abrechnungsdaten vor.",
        wert: null,
        schwelle: maxH,
        betroffeneMandanten: istObjekt(ab) ? ab.betroffeneMandanten : [],
        empfehlung: "Abrechnungsexport bzw. Rechnungsstand manuell bereitstellen; fehlende Werte niemals als 0 annehmen.",
      }));
    } else {
      let alterStunden = null;
      let zeitFehler = false;
      if (istEndlichNichtNegativ(ab.alterStunden)) {
        alterStunden = Math.round(ab.alterStunden * 100) / 100;
      } else if (ab.standIso !== undefined && ab.standIso !== null) {
        const standMs = zeitMsAus(ab.standIso);
        const refMs = ab.jetztMs !== undefined ? zeitMsAus(ab.jetztMs) : jetztMs;
        if (standMs === null || refMs === null) {
          zeitFehler = true;
        } else {
          const diffMs = refMs - standMs;
          if (diffMs < -s.abrechnungsdaten.maxZukunftMinuten * 60_000) {
            zeitFehler = true;
          } else {
            alterStunden = Math.max(0, Math.round((diffMs / 3_600_000) * 100) / 100);
          }
        }
      } else {
        zeitFehler = true;
      }

      if (zeitFehler) {
        warnungen.push(warnungErstellen({
          code: "ABRECHNUNGSDATEN_FEHLEN_ODER_ALT",
          stufe: "kritisch",
          titel: "Google-Abrechnungsdaten unvollständig oder ungültig",
          beschreibung: "Zeitstempel der Abrechnungsdaten fehlt oder ist nicht plausibel.",
          wert: null,
          schwelle: maxH,
          betroffeneMandanten: ab.betroffeneMandanten,
          empfehlung: "Standdatum der Google-Abrechnungsdaten und Systemuhr prüfen.",
        }));
      } else if (alterStunden >= kritH) {
        warnungen.push(warnungErstellen({
          code: "ABRECHNUNGSDATEN_FEHLEN_ODER_ALT",
          stufe: "kritisch",
          titel: "Google-Abrechnungsdaten stark veraltet",
          beschreibung: `Letzter Abrechnungsstand ist ${alterStunden} Stunden alt.`,
          wert: alterStunden,
          schwelle: kritH,
          betroffeneMandanten: ab.betroffeneMandanten,
          empfehlung: "Aktuellen Abrechnungsstand sofort einlesen, bevor neue Risiken freigegeben werden.",
        }));
      } else if (alterStunden > maxH) {
        warnungen.push(warnungErstellen({
          code: "ABRECHNUNGSDATEN_FEHLEN_ODER_ALT",
          stufe: "warnung",
          titel: "Google-Abrechnungsdaten veraltet",
          beschreibung: `Letzter Abrechnungsstand ist ${alterStunden} Stunden alt.`,
          wert: alterStunden,
          schwelle: maxH,
          betroffeneMandanten: ab.betroffeneMandanten,
          empfehlung: "Abrechnungsdaten zeitnah aktualisieren.",
        }));
      }
    }
  }

  /* 11. GUTHABENDECKUNG_UNZUREICHEND */
  {
    const gd = src.guthabenDeckung;
    if (!istObjekt(gd) || gd.bestaetigt === false
      || !istGanzNichtNegativ(gd.verfuegbarMikroEuro)
      || !istGanzNichtNegativ(gd.maxRestRisikoMikroEuro)) {
      warnungen.push(warnungErstellen({
        code: "GUTHABENDECKUNG_UNZUREICHEND",
        stufe: "kritisch",
        titel: "Guthabendeckung nicht belegt",
        beschreibung: "Bestätigtes Guthaben oder maximales Restrisiko ist nicht vollständig bekannt.",
        wert: istObjekt(gd) && istGanzNichtNegativ(gd.verfuegbarMikroEuro) ? gd.verfuegbarMikroEuro : null,
        schwelle: istObjekt(gd) && istGanzNichtNegativ(gd.maxRestRisikoMikroEuro) ? gd.maxRestRisikoMikroEuro : null,
        betroffeneMandanten: istObjekt(gd) ? gd.betroffeneMandanten : [],
        empfehlung: "Guthabenstand und Entwicklungsreserve bestätigen; keine ungedeckte Aktivierung oder automatische Aufladung.",
      }));
    } else {
      const reserve = istGanzNichtNegativ(gd.entwicklungsReserveMikroEuro) ? gd.entwicklungsReserveMikroEuro : 0;
      const reserveVerbraucht = istGanzNichtNegativ(gd.entwicklungsReserveVerbrauchtMikroEuro)
        ? gd.entwicklungsReserveVerbrauchtMikroEuro
        : 0;
      const verfuegbarFuerKunden = gd.guthabenBereitsNachReserve === true
        ? gd.verfuegbarMikroEuro
        : gd.verfuegbarMikroEuro - reserve;

      if (gd.deckungUnterReserve === true) {
        warnungen.push(warnungErstellen({
          code: "GUTHABENDECKUNG_UNZUREICHEND",
          stufe: "kritisch",
          titel: "Guthaben liegt unter der Entwicklungsreserve",
          beschreibung: `Bestätigtes Guthaben deckt die Entwicklungsreserve (${reserve} Mikroeuro) nicht; für Kunden stehen 0 Mikroeuro zur Verfügung.`,
          wert: 0,
          schwelle: reserve,
          betroffeneMandanten: gd.betroffeneMandanten,
          empfehlung: "Prepaid-Guthaben prüfen bzw. manuell ergänzen (keine automatische Aufladung); keine neuen Kundenbudgets aktivieren.",
        }));
      } else if (gd.verfuegbarMikroEuro < gd.maxRestRisikoMikroEuro) {
        warnungen.push(warnungErstellen({
          code: "GUTHABENDECKUNG_UNZUREICHEND",
          stufe: "kritisch",
          titel: "Verfügbares Guthaben unter maximalem Restrisiko",
          beschreibung: `Bestätigtes Guthaben (${gd.verfuegbarMikroEuro} Mikroeuro) deckt das maximale Restrisiko (${gd.maxRestRisikoMikroEuro} Mikroeuro) nicht.`,
          wert: gd.verfuegbarMikroEuro,
          schwelle: gd.maxRestRisikoMikroEuro,
          betroffeneMandanten: gd.betroffeneMandanten,
          empfehlung: "Keine neuen Pakete freischalten; Guthabenstand manuell prüfen (keine automatische Aufladung).",
        }));
      } else if (gd.verfuegbarMikroEuro === 0 && gd.maxRestRisikoMikroEuro === 0) {
        warnungen.push(warnungErstellen({
          code: "GUTHABENDECKUNG_UNZUREICHEND",
          stufe: "kritisch",
          titel: "Verfügbares Guthaben erschöpft",
          beschreibung: "Bestätigtes Guthaben beträgt 0 Mikroeuro. Keine kostenpflichtigen Aufrufe oder neuen Buchungen ohne manuelle Aufladung.",
          wert: 0,
          schwelle: 0,
          betroffeneMandanten: gd.betroffeneMandanten,
          empfehlung: "Guthaben manuell prüfen und bei Bedarf ergänzen (keine automatische Aufladung).",
        }));
      } else if (reserve > 0 && verfuegbarFuerKunden < gd.maxRestRisikoMikroEuro) {
        warnungen.push(warnungErstellen({
          code: "GUTHABENDECKUNG_UNZUREICHEND",
          stufe: "kritisch",
          titel: "Maximales Restrisiko greift in Entwicklungsreserve ein",
          beschreibung: `Nach Abzug der Entwicklungsreserve (${reserve} Mikroeuro) bleiben nur ${Math.max(0, verfuegbarFuerKunden)} Mikroeuro für Kundenrisiken.`,
          wert: Math.max(0, verfuegbarFuerKunden),
          schwelle: gd.maxRestRisikoMikroEuro,
          betroffeneMandanten: gd.betroffeneMandanten,
          empfehlung: "Entwicklungs- und Kundenpool strikt getrennt halten; keine neuen ungedeckten Buchungen zulassen.",
        }));
      } else if (reserve > 0 && reserveVerbraucht > 0) {
        warnungen.push(warnungErstellen({
          code: "GUTHABENDECKUNG_UNZUREICHEND",
          stufe: reserveVerbraucht >= reserve ? "kritisch" : "warnung",
          titel: "Reservierte Entwicklungskosten wurden angetastet",
          beschreibung: `${reserveVerbraucht} von ${reserve} Mikroeuro der Entwicklungsreserve wurden verbraucht.`,
          wert: reserveVerbraucht,
          schwelle: reserve,
          betroffeneMandanten: gd.betroffeneMandanten,
          empfehlung: "Verbrauch der Entwicklungsreserve prüfen und strikte Trennung zum Kundenpool wiederherstellen.",
        }));
      }
    }
  }

  warnungen.sort((a, b) => {
    const r = (STUFE_RANG[b.stufe] || 0) - (STUFE_RANG[a.stufe] || 0);
    if (r !== 0) return r;
    return WARNUNG_CODES.indexOf(a.code) - WARNUNG_CODES.indexOf(b.code);
  });

  return Object.freeze(warnungen);
}

function tarifBudgetMikro(tarifId, zusatzpakete = 0, explizitesBudget = undefined) {
  if (explizitesBudget !== undefined && explizitesBudget !== null) {
    return istGanzNichtNegativ(explizitesBudget) ? explizitesBudget : null;
  }
  if (typeof tarifId !== "string" || !SIMULATIONS_TARIF_IDS.includes(tarifId)) return null;
  const z = zusatzpakete === undefined || zusatzpakete === null ? 0 : zusatzpakete;
  if (!istGanzNichtNegativ(z)) return null;
  const basis = GEMINI_TARIF_DECKEL_BE02[tarifId].budgetMikroEuro;
  const zusatz = z * GEMINI_TARIF_DECKEL_BE02.zusatzpaket.budgetErhoehungMikroEuro;
  return basis + zusatz;
}

/**
 * Kapazitätsanalyse des aktuellen Kundenbestands in ganzzahligen Mikroeuro.
 *
 * @param {{
 *   kunden?: Array<{ mandantId?: string, tarifId?: string, zusatzpakete?: number, budgetMikroEuro?: number, verbrauchtMikroEuro?: number }>,
 *   globalesMonatsbudgetMikroEuro?: number | null,
 *   googleProjektobergrenzeMikroEuro?: number | null,
 *   fensterBudgetMikroEuro?: number | null,
 *   verfuegbaresGuthabenMikroEuro?: number | null,
 *   guthabenBereitsNachReserve?: boolean,
 *   guthabenBestaetigt?: boolean,
 *   entwicklungsReserveMikroEuro?: number | null,
 *   offeneReservierungenMikroEuro?: number | null,
 *   jetztMs?: number | string,
 *   tagImMonat?: number,
 *   tageImMonat?: number,
 * }} [eingabe]
 */
export function kapazitaetsAnalyse(eingabe = {}) {
  const src = istObjekt(eingabe) ? eingabe : {};
  const uebersteuerungIgnoriert = hatBe10bUebersteuerungsVersuch(src);
  const kunden = Array.isArray(src.kunden) ? src.kunden : null;

  const globalCap = istGanzPositiv(src.globalesMonatsbudgetMikroEuro) ? src.globalesMonatsbudgetMikroEuro : null;
  const googleRoh = istGanzPositiv(src.googleProjektobergrenzeMikroEuro) ? src.googleProjektobergrenzeMikroEuro : null;
  const fenster = istGanzNichtNegativ(src.fensterBudgetMikroEuro) ? src.fensterBudgetMikroEuro : 0;
  const googleEffektiv = googleRoh !== null ? Math.max(0, googleRoh - fenster) : null;
  const guthabenOk = src.guthabenBestaetigt !== false && istGanzNichtNegativ(src.verfuegbaresGuthabenMikroEuro);
  const guthabenRoh = guthabenOk ? src.verfuegbaresGuthabenMikroEuro : null;
  const guthabenIstNetto = src.guthabenBereitsNachReserve === true;
  const reserveGesetzt = istGanzNichtNegativ(src.entwicklungsReserveMikroEuro);
  const reserve = reserveGesetzt ? src.entwicklungsReserveMikroEuro : null;
  const guthabenNachReserve = guthabenRoh !== null && reserveGesetzt
    ? (guthabenIstNetto ? guthabenRoh : Math.max(0, guthabenRoh - reserve))
    : null;
  const offeneReservierungen = istGanzNichtNegativ(src.offeneReservierungenMikroEuro)
    ? src.offeneReservierungenMikroEuro
    : 0;

  let anzahlKunden = null;
  let datenVollstaendig = false;
  let summeGebucht = null;
  let summeVerbraucht = null;
  let summeRest = null;
  let maxRestRisiko = null;
  let durchschnitt = null;
  let ungekuerztePrognose = null;
  let realistischePrognose = null;

  if (kunden !== null) {
    anzahlKunden = kunden.length;
    summeGebucht = 0;
    summeVerbraucht = 0;
    summeRest = 0;
    datenVollstaendig = true;
    for (const k of kunden) {
      if (!istObjekt(k)) {
        datenVollstaendig = false;
        continue;
      }
      const b = tarifBudgetMikro(k.tarifId, k.zusatzpakete, k.budgetMikroEuro);
      const v = k.verbrauchtMikroEuro;
      if (b === null || !istGanzNichtNegativ(v)) {
        datenVollstaendig = false;
        continue;
      }
      summeGebucht += b;
      summeVerbraucht += v;
      summeRest += Math.max(0, b - v);
    }
    if (!datenVollstaendig) {
      summeGebucht = null;
      summeVerbraucht = null;
      summeRest = null;
      maxRestRisiko = null;
      durchschnitt = null;
    } else {
      maxRestRisiko = summeRest + offeneReservierungen;
      durchschnitt = anzahlKunden > 0 ? Math.floor(summeVerbraucht / anzahlKunden) : 0;
      const kal = berlinMonatsinfo({
        tagImMonat: src.tagImMonat,
        tageImMonat: src.tageImMonat,
        jetztMs: src.jetztMs,
      });
      if (kal) {
        const restTage = kal.tageImMonat - kal.tagImMonat;
        const rate = Number((BigInt(summeVerbraucht) + BigInt(kal.tagImMonat - 1)) / BigInt(kal.tagImMonat));
        const roh = BigInt(summeVerbraucht) + BigInt(rate) * BigInt(restTage);
        ungekuerztePrognose = roh <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(roh) : Number.MAX_SAFE_INTEGER;
        realistischePrognose = Math.max(summeVerbraucht, Math.min(summeGebucht, ungekuerztePrognose));
      }
    }
  }

  const deltaGlobal = globalCap !== null && summeGebucht !== null ? globalCap - summeGebucht : null;
  const deltaGoogle = googleEffektiv !== null && summeGebucht !== null ? googleEffektiv - summeGebucht : null;
  const deltaGuthaben = guthabenNachReserve !== null && summeGebucht !== null ? guthabenNachReserve - summeGebucht : null;

  const grenzen = [];
  if (globalCap !== null) grenzen.push({ id: "globales_monatsbudget", wert: globalCap });
  if (googleEffektiv !== null) grenzen.push({ id: "google_projektobergrenze", wert: googleEffektiv });
  if (guthabenNachReserve !== null) grenzen.push({ id: "guthaben_nach_reserve", wert: guthabenNachReserve });

  let engsteGrenze = null;
  for (const gr of grenzen) {
    if (engsteGrenze === null || gr.wert < engsteGrenze.wert) engsteGrenze = gr;
  }

  let effektiverFreierSpielraumMikroEuro = null;
  let begrenztDurch = "keine_obergrenze";
  if (guthabenRoh !== null && !reserveGesetzt) {
    begrenztDurch = "entwicklungsreserve_fehlt";
  } else if (engsteGrenze !== null && summeGebucht !== null) {
    effektiverFreierSpielraumMikroEuro = engsteGrenze.wert - summeGebucht;
    begrenztDurch = effektiverFreierSpielraumMikroEuro < 0 ? "ueberbucht" : engsteGrenze.id;
  }

  const freiFuerBuchung = effektiverFreierSpielraumMikroEuro !== null
    ? Math.max(0, effektiverFreierSpielraumMikroEuro)
    : null;
  const nochBuchbareTarife = Object.freeze({
    intelligence: freiFuerBuchung !== null ? Math.floor(freiFuerBuchung / GEMINI_TARIF_DECKEL_BE02.intelligence.budgetMikroEuro) : null,
    plus: freiFuerBuchung !== null ? Math.floor(freiFuerBuchung / GEMINI_TARIF_DECKEL_BE02.plus.budgetMikroEuro) : null,
    max: freiFuerBuchung !== null ? Math.floor(freiFuerBuchung / GEMINI_TARIF_DECKEL_BE02.max.budgetMikroEuro) : null,
    zusatzpaket: freiFuerBuchung !== null ? Math.floor(freiFuerBuchung / GEMINI_TARIF_DECKEL_BE02.zusatzpaket.budgetErhoehungMikroEuro) : null,
  });

  return Object.freeze({
    anzahlKunden,
    datenVollstaendig,
    summeGebuchteBudgetsMikroEuro: summeGebucht,
    summeVerbrauchtMikroEuro: summeVerbraucht,
    summeRestBudgetsMikroEuro: summeRest,
    maxRestRisikoMikroEuro: maxRestRisiko,
    durchschnittsVerbrauchJeKundeMikroEuro: durchschnitt,
    realistischeMonatsendPrognoseMikroEuro: realistischePrognose,
    ungekuerzteHochrechnungMikroEuro: ungekuerztePrognose,
    globalesMonatsbudgetMikroEuro: globalCap,
    googleProjektobergrenzeRohMikroEuro: googleRoh,
    googleProjektobergrenzeEffektivMikroEuro: googleEffektiv,
    fensterBudgetMikroEuro: fenster,
    guthabenNachReserveMikroEuro: guthabenNachReserve,
    deltaZuGlobalemBudgetMikroEuro: deltaGlobal,
    deltaZuGoogleObergrenzeMikroEuro: deltaGoogle,
    deltaZuGuthabenNachReserveMikroEuro: deltaGuthaben,
    effektiverFreierSpielraumMikroEuro,
    nochBuchbareTarife,
    begrenztDurch,
    finanzdeckelUnveraendert: true,
    uebersteuerungIgnoriert,
  });
}

function mixNormalisieren(mix) {
  if (!istObjekt(mix)) return null;
  const roh = {};
  let summe = 0;
  for (const id of SIMULATIONS_TARIF_IDS) {
    const w = mix[id] === undefined ? 0 : mix[id];
    if (!istEndlichNichtNegativ(w)) return null;
    roh[id] = w;
    summe += w;
  }
  if (summe <= 0) return null;
  return {
    intelligence: roh.intelligence / summe,
    plus: roh.plus / summe,
    max: roh.max / summe,
  };
}

/** Deterministische Hamilton-Verteilung; Gleichstände gehen konservativ an höhere Tarife (`max` -> `plus` -> `intelligence`). */
function tarifVerteilungBerechnen(anzahl, normMix) {
  const ergebnis = { intelligence: 0, plus: 0, max: 0 };
  const reste = [];
  let vergeben = 0;
  for (const id of SIMULATIONS_TARIF_IDS) {
    const exakt = anzahl * normMix[id];
    const ganz = Math.floor(exakt);
    ergebnis[id] = ganz;
    vergeben += ganz;
    reste.push({ id, rest: exakt - ganz, rang: SIMULATIONS_TARIF_IDS.indexOf(id) });
  }
  reste.sort((a, b) => {
    const diff = b.rest - a.rest;
    if (Math.abs(diff) > 1e-12) return diff > 0 ? 1 : -1;
    return b.rang - a.rang;
  });
  let offen = anzahl - vergeben;
  for (let i = 0; i < offen; i += 1) {
    ergebnis[reste[i % reste.length].id] += 1;
  }
  return Object.freeze(ergebnis);
}

function szenarienAufloesen(szenarien) {
  if (szenarien === undefined || szenarien === null) {
    return Object.entries(STANDARD_TARIF_MIX_PROFILE).map(([id, def]) => ({
      id,
      name: def.name,
      mix: def.mix,
      schritte: SIMULATIONS_SCHRITTE,
    }));
  }
  const liste = Array.isArray(szenarien) ? szenarien : [szenarien];
  return liste.map((sz, idx) => ({
    id: istObjekt(sz) ? (textOderNull(sz.id, 64) || `szenario_${idx + 1}`) : `szenario_${idx + 1}`,
    name: istObjekt(sz) ? (textOderNull(sz.name, 80) || `Szenario ${idx + 1}`) : `Szenario ${idx + 1}`,
    mix: istObjekt(sz) && istObjekt(sz.mix) ? sz.mix : (istObjekt(sz) ? sz : null),
    schritte: istObjekt(sz) && Array.isArray(sz.schritte) && sz.schritte.length
      ? sz.schritte.filter(istGanzPositiv)
      : SIMULATIONS_SCHRITTE,
  }));
}

/**
 * Simuliert zusätzliches Kundenwachstum (+1 / +5 / +10 / +25 / +50 / +100 / +250)
 * je Tarif-Mix-Szenario auf Basis der aktuellen Kapazitätsanalyse.
 *
 * @param {Parameters<typeof kapazitaetsAnalyse>[0]} eingabe
 * @param {Array<{ id?: string, name?: string, mix?: { intelligence?: number, plus?: number, max?: number }, schritte?: number[] }> | { id?: string, name?: string, mix?: { intelligence?: number, plus?: number, max?: number }, schritte?: number[] }} [szenarien]
 */
export function kapazitaetsSimulation(eingabe = {}, szenarien = undefined) {
  const basis = kapazitaetsAnalyse(eingabe);
  const aufgeloest = szenarienAufloesen(szenarien);

  const ergebnisse = aufgeloest.map((sz) => {
    const normMix = mixNormalisieren(sz.mix);
    if (!normMix) {
      return Object.freeze({
        id: sz.id,
        name: sz.name,
        gueltig: false,
        mix: null,
        stufen: Object.freeze([]),
        hinweis: "Tarif-Mix ungültig.",
      });
    }

    const stufen = sz.schritte.map((n) => {
      const verteilung = tarifVerteilungBerechnen(n, normMix);
      const zusatzBudget =
        verteilung.intelligence * GEMINI_TARIF_DECKEL_BE02.intelligence.budgetMikroEuro
        + verteilung.plus * GEMINI_TARIF_DECKEL_BE02.plus.budgetMikroEuro
        + verteilung.max * GEMINI_TARIF_DECKEL_BE02.max.budgetMikroEuro;
      const zusatzUmsatz =
        (verteilung.intelligence * GEMINI_TARIF_DECKEL_BE02.intelligence.preisNettoEuro
          + verteilung.plus * GEMINI_TARIF_DECKEL_BE02.plus.preisNettoEuro
          + verteilung.max * GEMINI_TARIF_DECKEL_BE02.max.preisNettoEuro) * MIKRO_JE_EURO;
      const neuesBudget = basis.summeGebuchteBudgetsMikroEuro !== null
        ? basis.summeGebuchteBudgetsMikroEuro + zusatzBudget
        : null;
      const deltaGlobal = basis.globalesMonatsbudgetMikroEuro !== null && neuesBudget !== null
        ? basis.globalesMonatsbudgetMikroEuro - neuesBudget
        : null;
      const deltaGoogle = basis.googleProjektobergrenzeEffektivMikroEuro !== null && neuesBudget !== null
        ? basis.googleProjektobergrenzeEffektivMikroEuro - neuesBudget
        : null;
      const deltaGuthaben = basis.guthabenNachReserveMikroEuro !== null && neuesBudget !== null
        ? basis.guthabenNachReserveMikroEuro - neuesBudget
        : null;

      let engpass = null;
      let gedeckt = null;
      if (basis.begrenztDurch === "entwicklungsreserve_fehlt") {
        engpass = "entwicklungsreserve_fehlt";
        gedeckt = false;
      } else if (neuesBudget === null || (deltaGlobal === null && deltaGoogle === null && deltaGuthaben === null)) {
        engpass = "obergrenze_fehlt";
        gedeckt = null;
      } else {
        const pruefliste = [
          { id: "globales_monatsbudget", delta: deltaGlobal },
          { id: "google_projektobergrenze", delta: deltaGoogle },
          { id: "guthaben_nach_reserve", delta: deltaGuthaben },
        ].filter((x) => x.delta !== null);
        pruefliste.sort((a, b) => a.delta - b.delta);
        if (pruefliste[0].delta < 0) {
          engpass = pruefliste[0].id;
          gedeckt = false;
        } else {
          gedeckt = true;
        }
      }

      const erwarteterZusatzVerbrauch = basis.durchschnittsVerbrauchJeKundeMikroEuro !== null && basis.anzahlKunden > 0
        ? Math.min(zusatzBudget, basis.durchschnittsVerbrauchJeKundeMikroEuro * n)
        : null;

      return Object.freeze({
        zusaetzlicheKunden: n,
        verteilung,
        zusaetzlichesBudgetMikroEuro: zusatzBudget,
        zusaetzlicherUmsatzNettoMikroEuro: zusatzUmsatz,
        neuesGesamtBudgetMikroEuro: neuesBudget,
        erwarteterZusatzVerbrauchMikroEuro: erwarteterZusatzVerbrauch,
        deltaZuGlobalemBudgetMikroEuro: deltaGlobal,
        deltaZuGoogleObergrenzeMikroEuro: deltaGoogle,
        deltaZuGuthabenNachReserveMikroEuro: deltaGuthaben,
        gedeckt,
        sofortFreischaltbar: gedeckt === true,
        engpass,
      });
    });

    return Object.freeze({
      id: sz.id,
      name: sz.name,
      gueltig: true,
      mix: Object.freeze({
        intelligence: Math.round(normMix.intelligence * 10_000) / 100,
        plus: Math.round(normMix.plus * 10_000) / 100,
        max: Math.round(normMix.max * 10_000) / 100,
      }),
      stufen: Object.freeze(stufen),
    });
  });

  return Object.freeze({
    basis,
    schritte: SIMULATIONS_SCHRITTE,
    szenarien: Object.freeze(ergebnisse),
    autoErhoehungErlaubt: false,
    autoAufladungErlaubt: false,
  });
}

function istAnalyseErgebnis(obj) {
  return istObjekt(obj)
    && Object.hasOwn(obj, "effektiverFreierSpielraumMikroEuro")
    && Object.hasOwn(obj, "summeGebuchteBudgetsMikroEuro")
    && Object.hasOwn(obj, "begrenztDurch");
}

/**
 * Prüft vor jeder neuen Buchung transparent, ob echte Budget-/Obergrenzen-
 * und Guthabendeckung besteht. Verspricht NIEMALS ungedeckte Sofortaktivierung.
 *
 * @param {Parameters<typeof kapazitaetsAnalyse>[0] | ReturnType<typeof kapazitaetsAnalyse>} bestand
 * @param {{ tarifId?: string, zusatzpakete?: number, anzahl?: number, budgetMikroEuro?: number }} neuBuchung
 */
export function buchungsDeckungPruefen(bestand, neuBuchung) {
  const analyse = istAnalyseErgebnis(bestand) ? bestand : kapazitaetsAnalyse(bestand);
  if (!istObjekt(neuBuchung)) {
    return Object.freeze({
      gedeckt: false,
      sofortAktivierungZulaessig: false,
      status: "ungueltige_buchung",
      benoetigtesBudgetMikroEuro: null,
      verfuegbarerSpielraumMikroEuro: analyse.effektiverFreierSpielraumMikroEuro,
      fehlbetragMikroEuro: null,
      restSpielraumNachBuchungMikroEuro: null,
      ueberschreitet: Object.freeze([]),
      warnung: "Ungültige Buchungsanfrage. Keine Sofortaktivierung zulässig.",
      empfehlung: "Tarifkennung und Anzahl prüfen.",
      autoErhoehungErlaubt: false,
      autoAufladungErlaubt: false,
    });
  }

  const anzahl = neuBuchung.anzahl === undefined ? 1 : neuBuchung.anzahl;
  const einzelBudget = tarifBudgetMikro(neuBuchung.tarifId, neuBuchung.zusatzpakete, neuBuchung.budgetMikroEuro);
  if (!istGanzPositiv(anzahl) || einzelBudget === null || einzelBudget <= 0) {
    return Object.freeze({
      gedeckt: false,
      sofortAktivierungZulaessig: false,
      status: "ungueltige_buchung",
      benoetigtesBudgetMikroEuro: null,
      verfuegbarerSpielraumMikroEuro: analyse.effektiverFreierSpielraumMikroEuro,
      fehlbetragMikroEuro: null,
      restSpielraumNachBuchungMikroEuro: null,
      ueberschreitet: Object.freeze([]),
      warnung: "Tarif oder Budgetbetrag unbekannt bzw. ungültig. Keine Sofortaktivierung zulässig.",
      empfehlung: "Nur freigegebene Tarife mit eindeutigem Budgetdeckel anfragen.",
      autoErhoehungErlaubt: false,
      autoAufladungErlaubt: false,
    });
  }

  const benoetigt = einzelBudget * anzahl;
  const spielraum = analyse.effektiverFreierSpielraumMikroEuro;
  if (analyse.begrenztDurch === "entwicklungsreserve_fehlt" || spielraum === null) {
    return Object.freeze({
      gedeckt: false,
      sofortAktivierungZulaessig: false,
      status: "deckung_unklar",
      benoetigtesBudgetMikroEuro: benoetigt,
      verfuegbarerSpielraumMikroEuro: null,
      fehlbetragMikroEuro: null,
      restSpielraumNachBuchungMikroEuro: null,
      ueberschreitet: Object.freeze([analyse.begrenztDurch]),
      warnung: "Keine ungedeckte Sofortaktivierung möglich: Budget-, Obergrenzen- oder Entwicklungsreserve-Nachweis fehlt.",
      empfehlung: "Vor Freischaltung globales Budget, Google-Projektobergrenze, bestätigtes Guthaben und Entwicklungsreserve klären.",
      autoErhoehungErlaubt: false,
      autoAufladungErlaubt: false,
    });
  }

  const ueberschreitet = [];
  if (analyse.deltaZuGlobalemBudgetMikroEuro !== null && benoetigt > analyse.deltaZuGlobalemBudgetMikroEuro) {
    ueberschreitet.push("globales_monatsbudget");
  }
  if (analyse.deltaZuGoogleObergrenzeMikroEuro !== null && benoetigt > analyse.deltaZuGoogleObergrenzeMikroEuro) {
    ueberschreitet.push("google_projektobergrenze");
  }
  if (analyse.deltaZuGuthabenNachReserveMikroEuro !== null && benoetigt > analyse.deltaZuGuthabenNachReserveMikroEuro) {
    ueberschreitet.push("guthaben_nach_reserve");
  }

  if (ueberschreitet.length > 0 || benoetigt > spielraum) {
    const fehlbetrag = benoetigt - spielraum;
    return Object.freeze({
      gedeckt: false,
      sofortAktivierungZulaessig: false,
      status: "nicht_gedeckt",
      benoetigtesBudgetMikroEuro: benoetigt,
      verfuegbarerSpielraumMikroEuro: spielraum,
      fehlbetragMikroEuro: fehlbetrag,
      restSpielraumNachBuchungMikroEuro: null,
      ueberschreitet: Object.freeze(ueberschreitet.length ? ueberschreitet : [analyse.begrenztDurch]),
      warnung: `Buchung (${benoetigt} Mikroeuro) überschreitet die verfügbare Deckung um ${fehlbetrag} Mikroeuro. Keine sofortige Live-Aktivierung zusagen.`,
      empfehlung: "Keine automatische Budgeterhöhung oder Aufladung durchführen; zunächst manuelle Betreiberfreigabe und echte Deckung herstellen.",
      autoErhoehungErlaubt: false,
      autoAufladungErlaubt: false,
    });
  }

  return Object.freeze({
    gedeckt: true,
    sofortAktivierungZulaessig: true,
    status: "gedeckt",
    benoetigtesBudgetMikroEuro: benoetigt,
    verfuegbarerSpielraumMikroEuro: spielraum,
    fehlbetragMikroEuro: 0,
    restSpielraumNachBuchungMikroEuro: spielraum - benoetigt,
    ueberschreitet: Object.freeze([]),
    warnung: null,
    empfehlung: null,
    autoErhoehungErlaubt: false,
    autoAufladungErlaubt: false,
  });
}

/**
 * Wandelt kritische und warnende Betreiberwarnungen in personenbezugsfreie
 * interne Meldungen um, kompatibel mit `alarm-historie.mjs` / `meldungsText`
 * (`alarm-kanaele.mjs`). Keine externen bezahlten Dienste, keine Mandantennamen,
 * keine Geheimnisse, kein Freitext.
 *
 * @param {Array<{ code?: string, stufe?: string, wert?: number | null, schwelle?: number | null, betroffeneMandanten?: string[] }>} warnungen
 * @param {{ zeitIso?: string, jetztMs?: number | string, auchHinweise?: boolean }} [opt]
 */
export function alarmNachrichtenErzeugen(warnungen, opt = {}) {
  if (!Array.isArray(warnungen) || warnungen.length === 0) return Object.freeze([]);
  const optionen = istObjekt(opt) ? opt : {};
  const auchHinweise = optionen.auchHinweise === true;
  const zeit = isoOderNull(optionen.zeitIso)
    || isoOderNull(optionen.jetztMs)
    || new Date().toISOString();

  /** @type {Map<string, { code: string, stufe: string, betroffeneMandantenAnzahl: number, wert: number | null, schwelle: number | null }>} */
  const gebuendelt = new Map();
  for (const w of warnungen) {
    if (!istObjekt(w)) continue;
    const stufe = w.stufe === "kritisch" || w.stufe === "warnung" || w.stufe === "hinweis"
      ? w.stufe
      : null;
    if (!stufe) continue;
    if (stufe === "hinweis" && !auchHinweise) continue;
    const code = typeof w.code === "string" && WARNUNG_CODE_MENGE.has(w.code)
      ? w.code
      : "UNBEKANNT";
    const anzahl = Array.isArray(w.betroffeneMandanten) ? w.betroffeneMandanten.length : 0;
    const wert = typeof w.wert === "number" && Number.isFinite(w.wert) ? w.wert : null;
    const schwelle = typeof w.schwelle === "number" && Number.isFinite(w.schwelle) ? w.schwelle : null;

    const vorhanden = gebuendelt.get(code);
    if (!vorhanden || (STUFE_RANG[stufe] || 0) > (STUFE_RANG[vorhanden.stufe] || 0)) {
      gebuendelt.set(code, { code, stufe, betroffeneMandantenAnzahl: anzahl, wert, schwelle });
    }
  }

  const liste = [...gebuendelt.values()].sort((a, b) => {
    const r = (STUFE_RANG[b.stufe] || 0) - (STUFE_RANG[a.stufe] || 0);
    if (r !== 0) return r;
    return a.code.localeCompare(b.code);
  });

  return Object.freeze(liste.map((e) => Object.freeze({
    dienst: "CENTRIC",
    art: "ki-budget-alarm",
    stufe: e.stufe,
    code: e.code,
    betroffen: Object.freeze([`ki-budget:${e.code}`]),
    zeit,
    kanal: "intern",
    metriken: Object.freeze({
      betroffeneMandantenAnzahl: e.betroffeneMandantenAnzahl,
      wert: e.wert,
      schwelle: e.schwelle,
    }),
  })));
}
