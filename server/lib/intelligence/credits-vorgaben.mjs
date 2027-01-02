/* ==========================================================================
   INTELLIGENCE — CREDITS, TARIFE, VORABANZEIGE (reine Vorgaben, außerhalb des Gateways)

   Aus server/lib/intelligence/gateway/credits.mjs herausgelöst, damit die reine
   lesende Oberfläche (src/lib/intelligence-kontingent.js, WP-I35) keine Datei
   aus server/lib/intelligence/gateway/ importiert (Modulgrenze WP-I13).

   Reine Konstanten und Funktionen: kein Netz, keine Umgebung, keine node:-Importe,
   kein Speicher, keine Buchung, kein Anbietername.
   ========================================================================== */

const tief = (o) => { for (const v of Object.values(o)) if (v && typeof v === "object") tief(v); return Object.freeze(o); };

/** 1 € in Mikroeuro. */
export const MIKRO_JE_EURO = 1_000_000;

/** I-2: Tarife (netto je Monat). */
export const TARIFE = tief({
  intelligence: { preisNettoEuro: 19, credits: 1000, budgetMikroEuro: 8 * MIKRO_JE_EURO },
  plus: { preisNettoEuro: 39, credits: 2500, budgetMikroEuro: 20 * MIKRO_JE_EURO },
  max: { preisNettoEuro: 89, credits: 5000, budgetMikroEuro: 35 * MIKRO_JE_EURO },
});

/** I-3: Credits je Analyseart. */
export const CREDITS_JE_ART = tief({ lokal: 0, einfach: 1, erweitert: 8, tiefenanalyse: 40 });
/** C2: Analyseart je Modellstufe (1 niedrig, 2 mittel, 3 hoch). */
export const ART_JE_STUFE = tief({ 1: "einfach", 2: "erweitert", 3: "tiefenanalyse" });
/** I-3 „größere Analysen“: ab hier zeigt die Oberfläche den Verbrauch vorab und das Gateway verlangt die Freigabe. */
export const BESTAETIGUNG_AB_CREDITS = CREDITS_JE_ART.erweitert;
/** I-3: Warnstufen in Prozent des Monatskontingents bzw. -budgets (Altverträge <= 2026-12-19). */
export const WARNSTUFEN = tief([70, 90, 100]);
/** PREISARCHITEKTUR 2027 (§ 15/§ 16): Intelligence-Tarife ohne erfundenes apiBudget (fail-closed null). */
export const TARIFE_2027 = tief({
  assist: { preisNettoEuro: 19, einheiten: 500, credits: 500, budgetMikroEuro: null },
  smart: { preisNettoEuro: 49, einheiten: 2000, credits: 2000, budgetMikroEuro: null },
  intel_pro: { preisNettoEuro: 99, einheiten: 5000, credits: 5000, budgetMikroEuro: null },
  advanced: { preisNettoEuro: 199, einheiten: 12000, credits: 12000, budgetMikroEuro: null },
  intel_enterprise: { preisNettoEuro: 399, abPreis: true, einheiten: null, credits: null, budgetMikroEuro: null, aufAnfrage: true },
});
/** PREISARCHITEKTUR 2027 (§ 16): KI-Nachbuchungspakete (keine Auto-Nachbuchung, keine Rabattfähigkeit). */
export const NACHBUCHUNGEN_2027 = tief([
  { id: "nach_500", einheiten: 500, preisNettoEuro: 15 },
  { id: "nach_1000", einheiten: 1000, preisNettoEuro: 25 },
  { id: "nach_2500", einheiten: 2500, preisNettoEuro: 49 },
  { id: "nach_5000", einheiten: 5000, preisNettoEuro: 89 },
  { id: "nach_10000", einheiten: 10000, preisNettoEuro: 159 },
]);
/** PREISARCHITEKTUR 2027 (§ 16): Warnstufen in Prozent. */
export const WARNSTUFEN_2027 = tief([75, 90, 100]);
/** BE-24: Verbindliche Standardvorgaben für das kostenfreie KI-Pilotbudget (keine Auto-Verlängerung/-Nachbuchung). */
export const PILOT_BUDGET_STANDARD_BE24 = tief({
  credits: 2500,
  kostenLimitEuro: 20,
  kostenLimitMikroEuro: 20 * MIKRO_JE_EURO,
  laufzeitTage: 60,
  globalesMonatsLimitEuro: 100,
  globalesMonatsLimitMikroEuro: 100 * MIKRO_JE_EURO,
  gesamtBetriebsLimitEuro: 400,
  gesamtBetriebsLimitMikroEuro: 400 * MIKRO_JE_EURO,
  warnstufen: [75, 90, 100],
  autoErneuerung: false,
  autoNachbuchung: false,
  zahlungsdatenPflicht: false,
  autoFortsetzung: false,
});
/** PREISARCHITEKTUR 2027 (§ 16): Kalkulationswerte für den Verbrauch je Aktion (regelbasierte = 0). */
export const VERBRAUCH_KALKULATION_2027 = tief({
  regelbasierte_berechnung: 0,
  einfache_frage: 1,
  fehlermeldung_erklaeren: 1,
  nachricht_formulieren: 2,
  diensttausch_analysieren: 3,
  ersatzvorschlag_erlaeutern: 5,
  monatsplan_analysieren: 15,
  dienstplan_optimieren: 25,
  ki_dienstplanentwurf: { min: 50, max: 150 },
  unternehmensweite_simulation: { min: 100 },
});
/** C5: Zusatzpaket — vorbereitet, nicht buchbar. */
export const ZUSATZPAKET = tief({ credits: 500, preisNettoEuro: 15, budgetErhoehungMikroEuro: 4 * MIKRO_JE_EURO,
  status: "vorbereitet", buchbar: false, budgetErhoehungBestaetigt: true });
/** Überführung der Altzähler: 1 IE = 1 Credit. */
export const IE_ZU_CREDITS = 1;

/** @returns {number|null} Credits einer Modellstufe (1–3), sonst null. */
export function creditsFuerStufe(stufe) {
  return Object.prototype.hasOwnProperty.call(ART_JE_STUFE, stufe) && Number.isInteger(stufe) ? CREDITS_JE_ART[ART_JE_STUFE[stufe]] : null;
}

/**
 * Reine BE-24-Ausschöpfungsrechnung (Credits + internes Mikroeuro-Kostenlimit, ganzzahlig mit BigInt).
 * Fail-closed: ungültige oder negative Eingaben liefern `warnstufe: 100, erschoepft: true`.
 * Ein Limit unterhalb des bisherigen Verbrauchs liefert `rest = 0` und `erschoepft: true`,
 * niemals negativen Verbrauch oder negativen Rest.
 *
 * @param {{
 *   verbrauchtCredits: number,
 *   zugewiesenCredits: number,
 *   verbrauchtMikroEuro: number,
 *   kostenLimitMikroEuro: number,
 *   reserviertCredits?: number,
 *   reserviertMikroEuro?: number,
 *   warnstufen?: readonly number[]
 * }} eingabe
 */
export function pilotAusschoepfungBerechnen(eingabe) {
  const failClosed = {
    creditProzent: 100,
    kostenProzent: 100,
    maxProzent: 100,
    warnstufe: 100,
    erschoepft: true,
    erschoepfungsGrund: "beide",
    restCredits: 0,
    restMikroEuro: 0,
  };
  if (!eingabe || typeof eingabe !== "object" || Array.isArray(eingabe)) return failClosed;

  const {
    verbrauchtCredits,
    zugewiesenCredits,
    verbrauchtMikroEuro,
    kostenLimitMikroEuro,
    reserviertCredits = 0,
    reserviertMikroEuro = 0,
    warnstufen = PILOT_BUDGET_STANDARD_BE24.warnstufen,
  } = eingabe;

  const validInt = (v) => Number.isSafeInteger(v) && v >= 0;
  if (
    !validInt(verbrauchtCredits)
    || !validInt(zugewiesenCredits)
    || !validInt(verbrauchtMikroEuro)
    || !validInt(kostenLimitMikroEuro)
    || !validInt(reserviertCredits)
    || !validInt(reserviertMikroEuro)
  ) {
    return failClosed;
  }

  const belegtCr = BigInt(verbrauchtCredits) + BigInt(reserviertCredits);
  const zugewiesenCr = BigInt(zugewiesenCredits);
  const belegtMe = BigInt(verbrauchtMikroEuro) + BigInt(reserviertMikroEuro);
  const limitMe = BigInt(kostenLimitMikroEuro);

  const restCredits = belegtCr >= zugewiesenCr ? 0 : Number(zugewiesenCr - belegtCr);
  const restMikroEuro = belegtMe >= limitMe ? 0 : Number(limitMe - belegtMe);

  const creditErschoepft = zugewiesenCr === 0n || belegtCr >= zugewiesenCr;
  const kostenErschoepft = limitMe === 0n || belegtMe >= limitMe;
  const erschoepft = creditErschoepft || kostenErschoepft;
  const erschoepfungsGrund = creditErschoepft && kostenErschoepft
    ? "beide"
    : (creditErschoepft ? "credits" : (kostenErschoepft ? "kosten" : null));

  const prozent = (belegt, limit) => (limit === 0n ? 100 : Number((belegt * 10_000n) / limit) / 100);
  const creditProzent = prozent(belegtCr, zugewiesenCr);
  const kostenProzent = prozent(belegtMe, limitMe);
  const maxProzent = Math.max(creditProzent, kostenProzent);

  const stufenRoh = Array.isArray(warnstufen) && warnstufen.length
    ? warnstufen.filter((s) => Number.isInteger(s) && s > 0 && s <= 100).sort((a, b) => a - b)
    : [...PILOT_BUDGET_STANDARD_BE24.warnstufen];
  const stufen = stufenRoh.length ? stufenRoh : [...PILOT_BUDGET_STANDARD_BE24.warnstufen];

  let stufe = 0;
  for (const s of stufen) {
    const sBig = BigInt(s);
    const crHit = zugewiesenCr === 0n || belegtCr * 100n >= zugewiesenCr * sBig;
    const meHit = limitMe === 0n || belegtMe * 100n >= limitMe * sBig;
    if (crHit || meHit) stufe = s;
  }
  if (erschoepft && stufe < 100) stufe = 100;

  return {
    creditProzent,
    kostenProzent,
    maxProzent,
    warnstufe: stufe,
    erschoepft,
    erschoepfungsGrund,
    restCredits,
    restMikroEuro,
  };
}

/** @returns {string|null} Tarifkennung, wenn bekannt. */
export const tarifGueltig = (t) => (typeof t === "string" && Object.prototype.hasOwnProperty.call(TARIFE, t) ? t : null);

/** Höchste erreichte Warnstufe zu einem Anteil (0…1+). Unlesbar zählt als 100 (fail closed). */
export function warnstufe(anteil, stufen = WARNSTUFEN) {
  if (typeof anteil !== "number" || !Number.isFinite(anteil) || anteil < 0) return 100;
  const liste = Array.isArray(stufen) && stufen.length ? stufen : WARNSTUFEN;
  let w = 0;
  for (const s of liste) if (anteil * 100 >= s - 1e-9) w = s;
  return w;
}

/**
 * Offline-Kosten-/Margenkalkulation (§ 16) — erfindet NIEMALS fehlende Provider-Modellkosten.
 * @param {{ einheiten?: number|null, modellKostenJe1000Cent?: number|null, preisNettoEuro?: number|null, auslastung?: number }} a
 */
export function intelligenceMargeKalkulieren({ einheiten = null, modellKostenJe1000Cent = null, preisNettoEuro = null, auslastung = 1 } = {}) {
  if (typeof modellKostenJe1000Cent !== "number" || !Number.isFinite(modellKostenJe1000Cent) || modellKostenJe1000Cent < 0) {
    return { ok: false, grund: "kostendaten_fehlen", margeProzent: null, modellKostenEuro: null };
  }
  if (typeof einheiten !== "number" || !Number.isFinite(einheiten) || einheiten <= 0
    || typeof preisNettoEuro !== "number" || !Number.isFinite(preisNettoEuro) || preisNettoEuro <= 0) {
    return { ok: false, grund: "tarifdaten_fehlen", margeProzent: null, modellKostenEuro: null };
  }
  const u = typeof auslastung === "number" && Number.isFinite(auslastung) && auslastung >= 0 && auslastung <= 1 ? auslastung : 1;
  const modellKostenEuro = Math.round(((u * einheiten) / 1000) * modellKostenJe1000Cent) / 100;
  const deckungsbeitragEuro = Math.round((preisNettoEuro - modellKostenEuro) * 100) / 100;
  const margeProzent = Math.round(((preisNettoEuro - modellKostenEuro) / preisNettoEuro) * 10000) / 100;
  return { ok: true, einheiten, preisNettoEuro, auslastung: u, modellKostenEuro, deckungsbeitragEuro, margeProzent };
}

/**
 * Vorabanzeige (I-3): was eine Aktion kostet und was danach bleibt. Bucht nichts.
 * @param {{ tarif: string|null, versionId?: string, warnstufen?: number[], grenzen?: { credits: number|null, budgetMikroEuro: number|null }|null, verbrauchtCredits: number, verbrauchtMikroEuro: number, credits: number, kostenMaxMikroEuro?: number }} a
 */
export function vorabanzeige(a) {
  if (!a || typeof a !== "object") {
    return { credits: 0, rest: 0, restNach: 0, warnstufeNach: 100, bestaetigen: false, moeglich: false, grund: "eingabe_ungueltig" };
  }
  const credits = a.credits;
  if (typeof credits !== "number" || !Number.isInteger(credits) || credits < 0) {
    return { credits: 0, rest: 0, restNach: 0, warnstufeNach: 100, bestaetigen: false, moeglich: false, grund: "credits_ungueltig" };
  }
  const bestaetigen = credits >= BESTAETIGUNG_AB_CREDITS;
  const kostenRoh = a.kostenMaxMikroEuro;
  if (kostenRoh !== undefined && (typeof kostenRoh !== "number" || !Number.isFinite(kostenRoh) || kostenRoh < 0)) {
    return { credits, rest: 0, restNach: 0, warnstufeNach: 100, bestaetigen, moeglich: false, grund: "kosten_ungueltig" };
  }
  const kosten = kostenRoh ?? 0;
  const ist2027Tarif = typeof a.tarif === "string" && Object.prototype.hasOwnProperty.call(TARIFE_2027, a.tarif);
  /* `grenzen` (gebuchte Credits und Budget je Betrieb, einschließlich Zusatzpaketen; von außen aus server/lib/intelligence-buchung.mjs
     über Limits.grenzenFuer) geht vor dem Klartarif; ohne gültigen Wert kein Tarif. */
  const tarif = a.grenzen !== undefined && a.grenzen !== null
    ? a.grenzen
    : (tarifGueltig(a.tarif) ? TARIFE[a.tarif] : (ist2027Tarif ? TARIFE_2027[a.tarif] : null));
  const istVersionAb2027 = typeof a.versionId === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.versionId) && a.versionId >= "2026-12-21";
  const stufen = Array.isArray(a.warnstufen) && a.warnstufen.length
    ? a.warnstufen
    : ((istVersionAb2027 || (!tarifGueltig(a.tarif) && ist2027Tarif)) ? WARNSTUFEN_2027 : WARNSTUFEN);
  const lokal = credits === 0 && kosten === 0;
  if (!tarif) {
    return { credits, rest: 0, restNach: 0, warnstufeNach: lokal ? 0 : 100, bestaetigen, moeglich: lokal, grund: lokal ? null : "kein_tarif" };
  }
  if (typeof tarif.credits !== "number" || !Number.isFinite(tarif.credits) || tarif.credits <= 0
    || typeof tarif.budgetMikroEuro !== "number" || !Number.isFinite(tarif.budgetMikroEuro) || tarif.budgetMikroEuro <= 0) {
    return { credits, rest: 0, restNach: 0, warnstufeNach: lokal ? 0 : 100, bestaetigen, moeglich: lokal, grund: lokal ? null : "budget_nicht_freigegeben" };
  }
  const verbrCrOk = typeof a.verbrauchtCredits === "number" && Number.isFinite(a.verbrauchtCredits) && a.verbrauchtCredits >= 0;
  const verbrKostenOk = typeof a.verbrauchtMikroEuro === "number" && Number.isFinite(a.verbrauchtMikroEuro) && a.verbrauchtMikroEuro >= 0;
  if (!verbrCrOk || !verbrKostenOk) {
    return { credits, rest: 0, restNach: 0, warnstufeNach: 100, bestaetigen, moeglich: false, grund: verbrCrOk ? "budget" : "credits" };
  }
  const rest = Math.max(0, tarif.credits - a.verbrauchtCredits);
  const restNach = Math.max(0, rest - credits);
  const budgetNach = a.verbrauchtMikroEuro + kosten;
  const anteil = Math.max((a.verbrauchtCredits + credits) / tarif.credits, budgetNach / tarif.budgetMikroEuro);
  let grund = null;
  if (credits > rest || (!lokal && a.verbrauchtCredits >= tarif.credits)) grund = "credits";
  else if (budgetNach > tarif.budgetMikroEuro || (!lokal && a.verbrauchtMikroEuro >= tarif.budgetMikroEuro)) grund = "budget";
  return { credits, rest, restNach, warnstufeNach: warnstufe(anteil, stufen), bestaetigen, moeglich: grund === null, grund };
}
