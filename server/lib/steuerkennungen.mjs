/* ==========================================================================
   STEUERKENNUNGEN — GEMEINSAME REINE QUELLE (SSOT für server/ und src/)

   Wichtig:
   - Null `node:*`-Importe, damit Server- und Client-Bündel exakt dieselben
     Prüf-, Abgrenzungs- und Projektionsregeln nutzen.
   - Strikte Trennung der Kennungsarten: niemals eine Kennung aus einer
     anderen ableiten (z. B. nie W-IdNr. aus USt-IdNr. oder umgekehrt),
     niemals Herkunft aus Dateinamen/Dateipfaden ableiten.
   - Eine erfolgreiche Formatprüfung belegt keine amtliche Zuteilung.
   ========================================================================== */

export const EU_LAENDER = Object.freeze(new Set([
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR",
  "DE", "GR", "EL", "HU", "IE", "IT", "LV", "LT", "LU", "MT",
  "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
]));

const EU_UST_ID_PREFIXE = new Set([
  "AT", "BE", "BG", "CY", "CZ", "DK", "EE", "EL", "ES", "FI",
  "FR", "HR", "HU", "IE", "IT", "LT", "LU", "LV", "MT", "NL",
  "PL", "PT", "RO", "SE", "SI", "SK", "XI",
]);

// eslint-disable-next-line no-control-regex
const STEUERZEICHEN_RE = /[\u0000-\u001F\u007F]/;
const NICHT_ASCII_RE = /[^ -~]/;
const IMPRESSUM_PLATZHALTER_RE = /(?:\b(?:platzhalter|muster|beispiel|synthetisch|dummy|d-13|zu_klaeren|tbd|todo)\b|\[(?:d-13|zu_klaeren|offen))/i;
const HERKUNFT_PLATZHALTER_RE = /(?:\b(?:platzhalter|beispiel|synthetisch|dummy|d-13|zu_klaeren|tbd|todo)\b|muster|\[(?:d-13|zu_klaeren|offen))/i;
const DATEINAME_ODER_PFAD_RE = /\.(pdf|png|jpe?g|txt|docx?|xlsx?|csv)\b|[\\/]/i;
const DE_UST_ID_RE = /^DE\d{9}$/;
const EU_UST_ID_RE = /^[A-Z]{2}[0-9A-Z+*]{2,12}$/;
const DE_W_ID_NR_RE = /^DE\d{9}-(\d{5})$/;
const DE_W_ID_NR_AEHNLICH_RE = /^DE\d{9}-\d+$/;
const GLAEUBIGER_ID_MOD97_RE = /^[A-Z]{2}(\d{2})[A-Z0-9]{3}([A-Z0-9]{1,28})$/;
const DE_GLAEUBIGER_ID_FORM_RE = /^DE\d{2}[A-Z0-9]{3}[A-Z0-9]{11}$/;
const ZZZ_GLAEUBIGER_ID_RE = /^[A-Z]{2}\d{2}ZZZ[A-Z0-9]{1,28}$/;
const ELSTER_13_RE = /^\d{13}$/;
const KLASSISCH_STNR_RE = /^\d+(?:\/\d+){1,3}$/;
const STEUER_ID_TRENNUNG_RE = /^\d[\d\s-]*\d$/;
const DUMMY_UST_ID_RE = /^(?:DE0{6,}|[A-Z]{2}0{5,}|XX)/i;
const DUMMY_W_ID_NR_RE = /^(?:DE0{9}-\d{5}|DE\d{9}-0{5})$/;
const DUMMY_STNR_RE = /^(?:11\/222\/3333\d|0+\/0+\/0+|0{10,13}|0{5,})$/;
const IN_BEANTRAGUNG_RE = /in\s+beantragung/i;

const istObjekt = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);

const kompaktGross = (wert) => String(wert).replace(/\s+/g, "").toUpperCase();

function glaeubigerIdMod97Gueltig(kompakt) {
  if (typeof kompakt !== "string" || kompakt.length > 35 || STEUERZEICHEN_RE.test(kompakt) || NICHT_ASCII_RE.test(kompakt)) {
    return false;
  }
  const m = GLAEUBIGER_ID_MOD97_RE.exec(kompakt);
  if (!m) return false;
  const pruefziffer = Number(m[1]);
  if (pruefziffer < 2 || pruefziffer > 98) return false;
  const bereich = `${m[2]}${kompakt.slice(0, 4)}`;
  let rest = 0;
  for (let i = 0; i < bereich.length; i += 1) {
    const code = bereich.charCodeAt(i);
    if (code >= 48 && code <= 57) rest = (rest * 10 + (code - 48)) % 97;
    else if (code >= 65 && code <= 90) rest = (rest * 100 + (code - 55)) % 97;
    else return false;
  }
  return rest === 1;
}

/** Erkennt SEPA-Gläubiger-IDs ohne gültige EU-/DE-USt-IdNr. fälschlich zu markieren. */
function istGlaeubigerIdMuster(kompakt) {
  if (!kompakt || kompakt.includes("-") || kompakt.includes("/")) return false;
  if (DE_UST_ID_RE.test(kompakt)) return false;
  if (ZZZ_GLAEUBIGER_ID_RE.test(kompakt)) return true;
  if (DE_GLAEUBIGER_ID_FORM_RE.test(kompakt)) return true;
  if (glaeubigerIdMod97Gueltig(kompakt) && kompakt.length > 14) return true;
  if (glaeubigerIdMod97Gueltig(kompakt)) {
    // Kurze nicht-deutsche Gläubiger-IDs nur erkennen, wenn sie keinem üblichen EU-USt-IdNr.-Muster entsprechen.
    const ueblicheEuUst = /^[A-Z]{2}\d{8,12}$/.test(kompakt)
      || /^ATU\d{8}$/.test(kompakt)
      || /^NL\d{9}B\d{2}$/.test(kompakt)
      || /^ES[A-Z0-9]\d{7}[A-Z0-9]$/.test(kompakt)
      || /^IE\d{7}[A-Z]{1,2}$/.test(kompakt)
      || /^CY\d{8}[A-Z]$/.test(kompakt);
    return !ueblicheEuUst;
  }
  return false;
}

/** Erkennt die 11-stellige persönliche Steuer-ID (§ 139b AO), auch mit Leerzeichen/Bindestrichen (ohne `/`). */
function istPersoenlicheSteuerId(roh) {
  const s = String(roh).trim();
  if (!s || s.includes("/")) return false;
  if (!STEUER_ID_TRENNUNG_RE.test(s)) return false;
  const nurZiffern = s.replace(/[\s-]/g, "");
  return /^\d{11}$/.test(nurZiffern);
}

function steuernummerNormalisieren(roh) {
  return String(roh).trim().replace(/\s*\/\s*/g, "/").replace(/\s+/g, " ");
}

function istSteuernummerFormat(roh) {
  const sauber = steuernummerNormalisieren(roh);
  const kompakt = kompaktGross(roh);
  if (ELSTER_13_RE.test(kompakt)) return true;
  if (!KLASSISCH_STNR_RE.test(sauber)) return false;
  const ziffern = sauber.replace(/\//g, "").length;
  return ziffern >= 10 && ziffern <= 13;
}

function istEuUstIdFormat(kompakt) {
  if (DE_UST_ID_RE.test(kompakt)) return true;
  const prefix = kompakt.slice(0, 2);
  return EU_UST_ID_PREFIXE.has(prefix) && EU_UST_ID_RE.test(kompakt);
}

/** Prüft, ob ein Text einen Platzhalter- oder Dummy-Wert enthält. */
export function istPlatzhalterWert(wert) {
  if (typeof wert !== "string") return false;
  const t = wert.trim();
  if (!t) return false;
  if (IMPRESSUM_PLATZHALTER_RE.test(t) || IN_BEANTRAGUNG_RE.test(t)) return true;
  const k = kompaktGross(t);
  return DUMMY_UST_ID_RE.test(k) || DUMMY_W_ID_NR_RE.test(k) || DUMMY_STNR_RE.test(steuernummerNormalisieren(t));
}

/**
 * @typedef {{ ok: boolean, code: string | null, wert: string, istPlatzhalter: boolean, hinweis?: string, grund?: string }} SteuerkennungPruefung
 */

/**
 * Validiert eine USt-IdNr. (EU; DE strikt `^DE\d{9}$`).
 * Lehnt W-IdNr., SEPA-Gläubiger-ID, persönliche Steuer-ID (§ 139b AO) und Steuernummer ab.
 * @param {unknown} wert
 * @returns {SteuerkennungPruefung}
 */
export function ustIdPruefen(wert) {
  if (typeof wert !== "string") {
    return { ok: false, code: "UNGUELTIG", grund: "USt-IdNr. muss ein Text sein.", istPlatzhalter: false, wert: "" };
  }
  const roh = wert.trim();
  if (!roh) {
    return { ok: false, code: "LEER", grund: "USt-IdNr. fehlt.", istPlatzhalter: false, wert: "" };
  }
  if (STEUERZEICHEN_RE.test(roh)) {
    return { ok: false, code: "UNGUELTIG", grund: "USt-IdNr. enthält unzulässige Steuerzeichen.", istPlatzhalter: false, wert: "" };
  }
  const kompakt = kompaktGross(roh);
  const istPlatzhalter = istPlatzhalterWert(roh) || DUMMY_UST_ID_RE.test(kompakt);

  if (DE_W_ID_NR_RE.test(kompakt) || DE_W_ID_NR_AEHNLICH_RE.test(kompakt)) {
    return { ok: false, code: "FALSCHER_TYP", grund: "W-IdNr. ist keine USt-IdNr.", istPlatzhalter, wert: "" };
  }
  if (istGlaeubigerIdMuster(kompakt)) {
    return { ok: false, code: "FALSCHER_TYP", grund: "SEPA-Gläubiger-ID ist keine USt-IdNr.", istPlatzhalter, wert: "" };
  }
  if (istPersoenlicheSteuerId(roh)) {
    return { ok: false, code: "FALSCHER_TYP", grund: "Persönliche Steuer-ID (§ 139b AO) ist keine USt-IdNr.", istPlatzhalter, wert: "" };
  }
  if (istSteuernummerFormat(roh)) {
    return { ok: false, code: "FALSCHER_TYP", grund: "Finanzamts-Steuernummer ist keine USt-IdNr.", istPlatzhalter, wert: "" };
  }
  if (kompakt.startsWith("DE")) {
    if (!DE_UST_ID_RE.test(kompakt)) {
      return {
        ok: false,
        code: "FORMAT_UNGUELTIG",
        grund: "Deutsche USt-IdNr. muss dem Format DE und 9 Ziffern entsprechen (Formatprüfung ersetzt keinen Zuteilungsnachweis).",
        istPlatzhalter,
        wert: "",
      };
    }
  } else if (!EU_UST_ID_PREFIXE.has(kompakt.slice(0, 2)) || !EU_UST_ID_RE.test(kompakt)) {
    return {
      ok: false,
      code: "FORMAT_UNGUELTIG",
      grund: "USt-IdNr. muss mit einem gültigen EU-Ländercode beginnen (Formatprüfung ersetzt keinen Zuteilungsnachweis).",
      istPlatzhalter,
      wert: "",
    };
  }
  return {
    ok: true,
    code: null,
    wert: kompakt,
    istPlatzhalter,
    hinweis: istPlatzhalter
      ? "Platzhalter- oder Testwert erkannt — keine amtliche Zuteilung."
      : "Formatprüfung allein belegt keine amtliche Zuteilung.",
  };
}

/**
 * Validiert eine deutsche Wirtschafts-Identifikationsnummer (§ 139c AO, Format `DE123456789-00001`).
 * @param {unknown} wert
 * @returns {SteuerkennungPruefung}
 */
export function wirtschaftsIdNrPruefen(wert) {
  if (typeof wert !== "string") {
    return { ok: false, code: "UNGUELTIG", grund: "W-IdNr. muss ein Text sein.", istPlatzhalter: false, wert: "" };
  }
  const roh = wert.trim();
  if (!roh) {
    return { ok: false, code: "LEER", grund: "W-IdNr. fehlt.", istPlatzhalter: false, wert: "" };
  }
  if (STEUERZEICHEN_RE.test(roh)) {
    return { ok: false, code: "UNGUELTIG", grund: "W-IdNr. enthält unzulässige Steuerzeichen.", istPlatzhalter: false, wert: "" };
  }
  const kompakt = kompaktGross(roh);
  const istPlatzhalter = istPlatzhalterWert(roh) || DUMMY_W_ID_NR_RE.test(kompakt);

  if (istGlaeubigerIdMuster(kompakt)) {
    return { ok: false, code: "FALSCHER_TYP", grund: "SEPA-Gläubiger-ID ist keine W-IdNr.", istPlatzhalter, wert: "" };
  }
  if (istPersoenlicheSteuerId(roh)) {
    return { ok: false, code: "FALSCHER_TYP", grund: "Persönliche Steuer-ID (§ 139b AO) ist keine W-IdNr.", istPlatzhalter, wert: "" };
  }
  if (istSteuernummerFormat(roh)) {
    return { ok: false, code: "FALSCHER_TYP", grund: "Finanzamts-Steuernummer ist keine W-IdNr.", istPlatzhalter, wert: "" };
  }
  if (DE_UST_ID_RE.test(kompakt) || istEuUstIdFormat(kompakt)) {
    return { ok: false, code: "FALSCHER_TYP", grund: "USt-IdNr. ist keine W-IdNr.", istPlatzhalter, wert: "" };
  }
  const m = DE_W_ID_NR_RE.exec(kompakt);
  if (!m) {
    return {
      ok: false,
      code: "FORMAT_UNGUELTIG",
      grund: "W-IdNr. (§ 139c AO) muss dem Format DE123456789-00001 entsprechen (Formatprüfung ersetzt keinen Zuteilungsnachweis).",
      istPlatzhalter,
      wert: "",
    };
  }
  if (m[1] === "00000") {
    return {
      ok: false,
      code: "FORMAT_UNGUELTIG",
      grund: "Das 5-stellige Unterscheidungsmerkmal einer W-IdNr. darf nicht 00000 lauten.",
      istPlatzhalter: true,
      wert: "",
    };
  }
  return {
    ok: true,
    code: null,
    wert: kompakt,
    istPlatzhalter,
    hinweis: istPlatzhalter
      ? "Platzhalter- oder Testwert erkannt — keine amtliche Zuteilung."
      : "Formatprüfung allein belegt keine amtliche Zuteilung.",
  };
}

/**
 * Validiert eine deutsche Finanzamts-Steuernummer (13-stellig ELSTER oder klassisch mit `/` und 10–13 Ziffern).
 * Lehnt die 11-stellige persönliche Steuer-ID (§ 139b AO), USt-IdNr., W-IdNr. und SEPA-Gläubiger-ID ab.
 * @param {unknown} wert
 * @returns {SteuerkennungPruefung}
 */
export function steuernummerPruefen(wert) {
  if (typeof wert !== "string") {
    return { ok: false, code: "UNGUELTIG", grund: "Steuernummer muss ein Text sein.", istPlatzhalter: false, wert: "" };
  }
  const roh = wert.trim();
  if (!roh) {
    return { ok: false, code: "LEER", grund: "Steuernummer fehlt.", istPlatzhalter: false, wert: "" };
  }
  if (STEUERZEICHEN_RE.test(roh)) {
    return { ok: false, code: "UNGUELTIG", grund: "Steuernummer enthält unzulässige Steuerzeichen.", istPlatzhalter: false, wert: "" };
  }
  const kompakt = kompaktGross(roh);
  const sauber = steuernummerNormalisieren(roh);
  const istPlatzhalter = istPlatzhalterWert(roh) || DUMMY_STNR_RE.test(sauber) || DUMMY_STNR_RE.test(kompakt);

  if (istPersoenlicheSteuerId(roh)) {
    return {
      ok: false,
      code: "FALSCHER_TYP",
      grund: "Persönliche Steuer-ID (§ 139b AO) ist keine Finanzamts-Steuernummer.",
      istPlatzhalter,
      wert: "",
    };
  }
  if (DE_W_ID_NR_RE.test(kompakt) || DE_W_ID_NR_AEHNLICH_RE.test(kompakt)) {
    return { ok: false, code: "FALSCHER_TYP", grund: "W-IdNr. ist keine Finanzamts-Steuernummer.", istPlatzhalter, wert: "" };
  }
  if (istGlaeubigerIdMuster(kompakt)) {
    return { ok: false, code: "FALSCHER_TYP", grund: "SEPA-Gläubiger-ID ist keine Finanzamts-Steuernummer.", istPlatzhalter, wert: "" };
  }
  if (DE_UST_ID_RE.test(kompakt) || istEuUstIdFormat(kompakt)) {
    return { ok: false, code: "FALSCHER_TYP", grund: "USt-IdNr. ist keine Finanzamts-Steuernummer.", istPlatzhalter, wert: "" };
  }

  let wertNorm = "";
  if (ELSTER_13_RE.test(kompakt)) {
    wertNorm = kompakt;
  } else if (KLASSISCH_STNR_RE.test(sauber)) {
    const ziffern = sauber.replace(/\//g, "").length;
    if (ziffern >= 10 && ziffern <= 13) wertNorm = sauber;
  }
  if (!wertNorm) {
    return {
      ok: false,
      code: "FORMAT_UNGUELTIG",
      grund: "Finanzamts-Steuernummer muss 13-stellig (ELSTER) oder mit Schrägstrichen (10–13 Ziffern, z. B. 30/123/45678) angegeben sein.",
      istPlatzhalter,
      wert: "",
    };
  }
  return {
    ok: true,
    code: null,
    wert: wertNorm,
    istPlatzhalter,
    hinweis: istPlatzhalter
      ? "Platzhalter- oder Testwert erkannt — keine amtliche Zuteilung."
      : "Formatprüfung allein belegt keine amtliche Zuteilung.",
  };
}

/**
 * @typedef {{ ok: boolean, code: string | null, wert: string, grund?: string }} HerkunftPruefung
 */

/**
 * Prüft eine Herkunfts-/Bescheid-Referenz. Dateinamen, Dateipfade, Steuerzeichen und
 * Platzhalter werden strikt abgewiesen; bei `pflicht: true` mindestens 3 Zeichen.
 * @param {unknown} wert
 * @param {{ pflicht?: boolean }} [optionen]
 * @returns {HerkunftPruefung}
 */
export function herkunftPruefen(wert, { pflicht = false } = {}) {
  if (typeof wert !== "string") {
    return { ok: false, code: "UNGUELTIG", grund: "Herkunftsangabe muss ein Text sein.", wert: "" };
  }
  if (STEUERZEICHEN_RE.test(wert)) {
    return { ok: false, code: "UNGUELTIG", grund: "Herkunftsangabe enthält unzulässige Steuerzeichen.", wert: "" };
  }
  const t = wert.trim();
  if (!t) {
    if (pflicht) {
      return {
        ok: false,
        code: "HERKUNFT_FEHLT",
        grund: "Für bestätigte Steuerkennungen ist eine Herkunfts-/Bescheid-Referenz (mind. 3 Zeichen) Pflicht.",
        wert: "",
      };
    }
    return { ok: true, code: null, wert: "" };
  }
  if (DATEINAME_ODER_PFAD_RE.test(t)) {
    return {
      ok: false,
      code: "HERKUNFT_DATEINAME",
      grund: "Dateinamen oder Dateipfade sind keine zulässige Herkunftsangabe.",
      wert: "",
    };
  }
  if (HERKUNFT_PLATZHALTER_RE.test(t) || IN_BEANTRAGUNG_RE.test(t)) {
    return {
      ok: false,
      code: "HERKUNFT_PLATZHALTER",
      grund: "Platzhalter oder „in Beantragung“ sind keine zulässige Herkunftsangabe.",
      wert: "",
    };
  }
  if (pflicht && t.length < 3) {
    return {
      ok: false,
      code: "HERKUNFT_ZU_KURZ",
      grund: "Herkunfts-/Bescheid-Referenz muss mindestens 3 Zeichen enthalten.",
      wert: "",
    };
  }
  return { ok: true, code: null, wert: t };
}

function steuerKategorienSammeln(rechnung, opt) {
  const kats = new Set();
  if (opt.steuerKategorien) {
    for (const k of opt.steuerKategorien) {
      if (typeof k === "string" && k.trim()) kats.add(k.trim().toUpperCase());
    }
  }
  if (typeof rechnung?.steuerKategorie === "string" && rechnung.steuerKategorie.trim()) {
    kats.add(rechnung.steuerKategorie.trim().toUpperCase());
  }
  if (Array.isArray(rechnung?.positionen)) {
    for (const p of rechnung.positionen) {
      if (istObjekt(p) && typeof p.steuerKategorie === "string" && p.steuerKategorie.trim()) {
        kats.add(p.steuerKategorie.trim().toUpperCase());
      }
    }
  }
  return kats;
}

function bruttoBetragAusRechnung(rechnung) {
  if (typeof rechnung?.brutto === "number" && Number.isFinite(rechnung.brutto)) {
    return Math.abs(rechnung.brutto);
  }
  if (typeof rechnung?.bruttoCent === "bigint") {
    const abs = rechnung.bruttoCent < 0n ? -rechnung.bruttoCent : rechnung.bruttoCent;
    return Number(abs) / 100;
  }
  if (typeof rechnung?.bruttoCent === "number" && Number.isSafeInteger(rechnung.bruttoCent)) {
    return Math.abs(rechnung.bruttoCent) / 100;
  }
  return null;
}

/**
 * @typedef {{
 *   ok: boolean,
 *   art?: "ustId" | "steuernummer" | "keine_kleinbetrag",
 *   label?: string | null,
 *   langLabel?: string | null,
 *   wert?: string | null,
 *   xmlScheme?: "VAT" | "FC" | null,
 *   btCode?: "BT-31" | "BT-32" | null,
 *   code?: string | null,
 *   feld?: string | null,
 *   grund?: string | null,
 *   istEuFall: boolean,
 *   buyerUstId?: string,
 * }} SteuerkennungAuswahl
 */

/**
 * Wählt genau eine zulässige Steuerkennung des Rechnungsausstellers aus (getrennt von Kundendaten):
 * - EU / § 14a UStG / Reverse Charge: zwingend bestätigte Anbieter-USt-IdNr. (BT-31 / VAT), kein Rückfall auf Steuernummer;
 *   bei Reverse Charge / EU-B2B zusätzlich gültige Empfänger-USt-IdNr. (BT-48).
 * - Inland regulär: 1. gültige bestätigte USt-IdNr. (BT-31 / VAT), sonst 2. gültige bestätigte Steuernummer (BT-32 / FC).
 * - Inland Kleinbetragsrechnung (<= 250 € brutto, nicht E-Rechnung): Kennung entbehrlich (§ 33 UStDV).
 * - W-IdNr., persönliche Steuer-ID (§ 139b AO) und SEPA-Gläubiger-ID ersetzen niemals USt-IdNr. oder Steuernummer.
 * @param {any} rechnung
 * @param {Record<string, any>} [opt]
 * @returns {SteuerkennungAuswahl}
 */
export function rechnungsSteuerkennungAuswaehlen(rechnung, opt = {}) {
  const r = istObjekt(rechnung) ? rechnung : {};
  const o = istObjekt(opt) ? opt : {};
  const bt = istObjekt(r.betreiber) ? r.betreiber : {};
  const empfObj = istObjekt(r.empfaenger) ? r.empfaenger : (istObjekt(r.kunde) ? r.kunde : {});

  const buyerLandRoh = o.buyerLand ?? r.land ?? r.countryCode ?? r.empfaengerLand ?? empfObj.land ?? "";
  const buyerLand = typeof buyerLandRoh === "string" ? buyerLandRoh.trim().toUpperCase() : "";
  const buyerUstIdRoh = o.buyerUstId ?? r.empfaengerUstId ?? r.buyerUstId ?? empfObj.ustId ?? "";
  const buyerUstIdText = typeof buyerUstIdRoh === "string" ? buyerUstIdRoh.trim() : "";

  const steuerKategorien = steuerKategorienSammeln(r, o);
  const istReverseCharge = r.reverseCharge === true || steuerKategorien.has("AE");
  const istEuLeistungExplizit = o.euLeistung === true || r.euLeistung === true || steuerKategorien.has("K");
  const istEuFall = istEuLeistungExplizit
    || istReverseCharge
    || (Boolean(buyerLand) && buyerLand !== "DE" && EU_LAENDER.has(buyerLand));

  const nurBestaetigt = o.nurBestaetigt === true;
  const istBestaetigt = (flag) => {
    if (flag === false) return false;
    if (nurBestaetigt) return flag === true;
    return true;
  };

  let ustIdPruef = null;
  let ustIdOk = false;
  let ustIdPlatzhalter = false;
  let ustIdUnbestaetigt = false;
  if (typeof bt.ustId === "string" && bt.ustId.trim() !== "") {
    ustIdPruef = ustIdPruefen(bt.ustId);
    if (!ustIdPruef.ok) {
      return {
        ok: false,
        code: "STEUERKENNUNG_FALSCHER_TYP",
        feld: "betreiber.ustId",
        grund: ustIdPruef.grund,
        istEuFall,
      };
    }
    if (ustIdPruef.istPlatzhalter) {
      ustIdPlatzhalter = true;
    } else if (istBestaetigt(bt.ustIdBestaetigt)) {
      ustIdOk = true;
    } else {
      ustIdUnbestaetigt = true;
    }
  } else if (bt.ustId !== undefined && bt.ustId !== null && typeof bt.ustId !== "string") {
    return {
      ok: false,
      code: "STEUERKENNUNG_FALSCHER_TYP",
      feld: "betreiber.ustId",
      grund: "USt-IdNr. muss ein Text sein.",
      istEuFall,
    };
  }

  let stNrPruef = null;
  let stNrOk = false;
  let stNrPlatzhalter = false;
  let stNrUnbestaetigt = false;
  if (typeof bt.steuernummer === "string" && bt.steuernummer.trim() !== "") {
    stNrPruef = steuernummerPruefen(bt.steuernummer);
    if (!stNrPruef.ok) {
      return {
        ok: false,
        code: "STEUERKENNUNG_FALSCHER_TYP",
        feld: "betreiber.steuernummer",
        grund: stNrPruef.grund,
        istEuFall,
      };
    }
    if (stNrPruef.istPlatzhalter) {
      stNrPlatzhalter = true;
    } else if (istBestaetigt(bt.steuernummerBestaetigt)) {
      stNrOk = true;
    } else {
      stNrUnbestaetigt = true;
    }
  } else if (bt.steuernummer !== undefined && bt.steuernummer !== null && typeof bt.steuernummer !== "string") {
    return {
      ok: false,
      code: "STEUERKENNUNG_FALSCHER_TYP",
      feld: "betreiber.steuernummer",
      grund: "Steuernummer muss ein Text sein.",
      istEuFall,
    };
  }

  let buyerUstIdNorm = "";
  if (buyerUstIdText) {
    const bp = ustIdPruefen(buyerUstIdText);
    if (!bp.ok || bp.istPlatzhalter) {
      if (istReverseCharge || istEuLeistungExplizit || istEuFall) {
        return {
          ok: false,
          code: "STEUERKENNUNG_EMPFAENGER_USTID_UNGUELTIG",
          feld: "empfaengerUstId",
          grund: bp.ok
            ? "USt-IdNr. des Leistungsempfängers (BT-48) ist ein Platzhalter-/Testwert."
            : `USt-IdNr. des Leistungsempfängers (BT-48) ungültig: ${bp.grund}`,
          istEuFall,
        };
      }
    } else {
      buyerUstIdNorm = bp.wert;
    }
  }

  // EU-Leistung / § 14a UStG / Reverse Charge: zwingend bestätigte Anbieter-USt-IdNr. (kein Rückfall auf Steuernummer).
  if (istEuFall) {
    if (!ustIdOk) {
      const grund = ustIdPlatzhalter
        ? "EU-Leistung (§ 14a UStG): USt-IdNr. des Anbieters ist ein Platzhalter; kein Rückfall auf Steuernummer."
        : ustIdUnbestaetigt
          ? "EU-Leistung (§ 14a UStG): USt-IdNr. des Anbieters ist nicht bestätigt; kein Rückfall auf Steuernummer."
          : "EU-Leistung (§ 14a UStG): Bestätigte USt-IdNr. des Anbieters (BT-31 / VAT) ist zwingend erforderlich; Steuernummer genügt nicht.";
      return {
        ok: false,
        code: "STEUERKENNUNG_EU_USTID_FEHLT",
        feld: "betreiber.ustId",
        grund,
        istEuFall: true,
      };
    }
    if ((istReverseCharge || istEuLeistungExplizit) && !buyerUstIdNorm) {
      return {
        ok: false,
        code: "STEUERKENNUNG_EMPFAENGER_USTID_FEHLT",
        feld: "empfaengerUstId",
        grund: "EU-/Reverse-Charge-Rechnung (§ 14a UStG): Gültige USt-IdNr. des Leistungsempfängers (BT-48) fehlt.",
        istEuFall: true,
      };
    }
    return {
      ok: true,
      art: "ustId",
      label: "USt-IdNr.",
      langLabel: "Umsatzsteuer-Identifikationsnummer",
      wert: ustIdPruef.wert,
      xmlScheme: "VAT",
      btCode: "BT-31",
      istEuFall: true,
      ...(buyerUstIdNorm ? { buyerUstId: buyerUstIdNorm } : {}),
    };
  }

  // Inland regulär (§ 14 Abs. 4 S. 1 Nr. 2 UStG): USt-IdNr. hat Vorrang vor Steuernummer; niemals beide.
  if (ustIdOk) {
    return {
      ok: true,
      art: "ustId",
      label: "USt-IdNr.",
      langLabel: "Umsatzsteuer-Identifikationsnummer",
      wert: ustIdPruef.wert,
      xmlScheme: "VAT",
      btCode: "BT-31",
      istEuFall: false,
      ...(buyerUstIdNorm ? { buyerUstId: buyerUstIdNorm } : {}),
    };
  }
  if (stNrOk) {
    return {
      ok: true,
      art: "steuernummer",
      label: "Steuernummer",
      langLabel: "Steuernummer",
      wert: stNrPruef.wert,
      xmlScheme: "FC",
      btCode: "BT-32",
      istEuFall: false,
      ...(buyerUstIdNorm ? { buyerUstId: buyerUstIdNorm } : {}),
    };
  }
  if (ustIdPlatzhalter || stNrPlatzhalter) {
    return {
      ok: false,
      code: "STEUERKENNUNG_PLATZHALTER",
      feld: ustIdPlatzhalter ? "betreiber.ustId" : "betreiber.steuernummer",
      grund: "Platzhalter-Steuerkennung ist für die Rechnungsstellung unzulässig.",
      istEuFall: false,
    };
  }
  if (ustIdUnbestaetigt || stNrUnbestaetigt) {
    return {
      ok: false,
      code: "STEUERKENNUNG_UNBESTAETIGT",
      feld: ustIdUnbestaetigt ? "betreiber.ustId" : "betreiber.steuernummer",
      grund: "Die hinterlegte USt-IdNr. bzw. Steuernummer ist noch nicht als amtlich zugeteilt bestätigt (Formatprüfung ersetzt keinen Zuteilungsnachweis).",
      istEuFall: false,
    };
  }

  const grenze = typeof o.kleinbetragGrenzeEuro === "number" && Number.isFinite(o.kleinbetragGrenzeEuro) && o.kleinbetragGrenzeEuro >= 0
    ? o.kleinbetragGrenzeEuro
    : 250;
  const bruttoBetrag = bruttoBetragAusRechnung(r);
  if (bruttoBetrag !== null && bruttoBetrag <= grenze && o.istErechnung !== true) {
    return {
      ok: true,
      art: "keine_kleinbetrag",
      label: null,
      langLabel: null,
      wert: null,
      xmlScheme: null,
      btCode: null,
      istEuFall: false,
      ...(buyerUstIdNorm ? { buyerUstId: buyerUstIdNorm } : {}),
    };
  }

  const zusatz = [];
  if (typeof bt.wirtschaftsIdNr === "string" && bt.wirtschaftsIdNr.trim()) zusatz.push("W-IdNr.");
  if (typeof bt.glaeubigerId === "string" && bt.glaeubigerId.trim()) zusatz.push("SEPA-Gläubiger-ID");
  const ersatzHinweis = zusatz.length
    ? ` Hinterlegte ${zusatz.join(" bzw. ")} sowie persönliche Steuer-ID (§ 139b AO) ersetzen diese nicht.`
    : " W-IdNr., persönliche Steuer-ID (§ 139b AO) und SEPA-Gläubiger-ID ersetzen diese nicht.";
  return {
    ok: false,
    code: "STEUERKENNUNG_FEHLT",
    feld: "betreiber.ustId|steuernummer",
    grund: `USt-IdNr. oder Finanzamts-Steuernummer fehlt (§ 14 Abs. 4 S. 1 Nr. 2 UStG).${ersatzHinweis}`,
    istEuFall: false,
  };
}

const IMPRESSUM_TEXT_FELDER = Object.freeze([
  "firma",
  "rechtsform",
  "geschaeftsfuehrung",
  "anschrift",
  "email",
  "telefon",
  "website",
  "registergericht",
  "registernummer",
]);

/**
 * Strenge Positivlisten-Projektion für das öffentliche Impressum.
 * Gibt niemals Steuernummer, persönliche Steuer-ID, SEPA-Gläubiger-ID, Bankdaten,
 * Herkunftsangaben, Bestätigungsflags, unbestätigte Kennungen, Platzhalter oder
 * „in Beantragung“ zurück.
 */
export function oeffentlichesImpressumAusBetreiberdaten(roh) {
  /** @type {Record<string, string>} */
  const aus = {};
  if (!istObjekt(roh)) return aus;

  for (const feld of IMPRESSUM_TEXT_FELDER) {
    const wert = roh[feld];
    if (typeof wert !== "string") continue;
    if (STEUERZEICHEN_RE.test(wert.replace(/[\r\n]/g, ""))) continue;
    const t = wert.trim();
    if (!t || IN_BEANTRAGUNG_RE.test(t) || IMPRESSUM_PLATZHALTER_RE.test(t)) continue;
    aus[feld] = t;
  }

  if (roh.ustIdBestaetigt === true && typeof roh.ustId === "string" && roh.ustId.trim() !== "") {
    const p = ustIdPruefen(roh.ustId);
    if (p.ok && !p.istPlatzhalter) {
      aus.ustId = p.wert;
    }
  }

  if (roh.wirtschaftsIdNrBestaetigt === true && typeof roh.wirtschaftsIdNr === "string" && roh.wirtschaftsIdNr.trim() !== "") {
    const p = wirtschaftsIdNrPruefen(roh.wirtschaftsIdNr);
    if (p.ok && !p.istPlatzhalter) {
      aus.wirtschaftsIdNr = p.wert;
    }
  }

  return aus;
}
