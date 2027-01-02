/* ==========================================================================
   BETREIBERSTAMMDATEN — VOLLSTÄNDIG KONFIGURIERBAR (UB-04.1, Option C)

   Die Unternehmensform bleibt vorerst offen; die spätere Gründung ist
   Betreiberaufgabe. Sämtliche Betreiberstammdaten, Unternehmensangaben,
   Vertragsdaten, steuerlichen Angaben und kaufmännischen Einstellungen sind
   vollständig konfigurierbar, ohne erfundene Echtdaten.

   Rein: keine Ablage, keine Uhr, kein Netz.
   ========================================================================== */

import {
  ibanNormalisieren,
  bicNormalisieren,
  glaeubigerIdNormalisieren,
} from "./zahlungsadapter.mjs";
import {
  ustIdPruefen,
  steuernummerPruefen,
  wirtschaftsIdNrPruefen,
  herkunftPruefen,
  oeffentlichesImpressumAusBetreiberdaten,
} from "./steuerkennungen.mjs";

export { oeffentlichesImpressumAusBetreiberdaten };

export const GRUENDUNGSSTATUS_WERTE = Object.freeze(["offen", "in_vorbereitung", "gegruendet"]);

export const BETREIBER_STAMMDATEN_LEER = Object.freeze({
  // Bisherige 6 Rechnungsfelder (100 % abwärtskompatibel)
  firma: "",
  anschrift: "",
  ustId: "",
  iban: "",
  steuersatz: 19,
  zahlungsziel: 14,
  // Unternehmensangaben (Rechtsform bleibt konfigurierbar offen)
  rechtsform: "",
  gruendungsstatus: "offen",
  geschaeftsfuehrung: "",
  registergericht: "",
  registernummer: "",
  // Steuerliche Angaben
  ustIdBestaetigt: false,
  ustIdHerkunft: "",
  steuernummer: "",
  steuernummerBestaetigt: false,
  steuernummerHerkunft: "",
  wirtschaftsIdNr: "",
  wirtschaftsIdNrBestaetigt: false,
  wirtschaftsIdNrHerkunft: "",
  kleinunternehmer: false,
  // Bank & SEPA
  bankname: "",
  bic: "",
  glaeubigerId: "",
  // Kontakt, Impressum & Vertrag
  email: "",
  telefon: "",
  website: "",
  meldewegSicherheit: "",
  gerichtsstand: "",
  // Kaufmännische Einstellungen (Nr. 63 / B-16: 14 T. Ziel + 14 T. Kulanz)
  kulanzTage: 14,
  kuendigungsfristTage: 30,
  kuendigungsfristText: "1 Monat zum Monatsende",
  waehrung: "EUR",
});

export const BETREIBER_STAMMDATEN_FELDER = Object.freeze(Object.keys(BETREIBER_STAMMDATEN_LEER));
const ERLAUBTE_FELDER = new Set(BETREIBER_STAMMDATEN_FELDER);
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
// eslint-disable-next-line no-control-regex
const STEUERZEICHEN_OHNE_UMBRUCH = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

const TEXT_LAENGEN = Object.freeze({
  firma: 300,
  anschrift: 1000,
  ustId: 300,
  iban: 300,
  rechtsform: 120,
  geschaeftsfuehrung: 200,
  registergericht: 160,
  registernummer: 80,
  steuernummer: 80,
  wirtschaftsIdNr: 80,
  ustIdHerkunft: 300,
  steuernummerHerkunft: 300,
  wirtschaftsIdNrHerkunft: 300,
  bankname: 160,
  bic: 20,
  glaeubigerId: 40,
  email: 200,
  telefon: 80,
  website: 200,
  meldewegSicherheit: 200,
  gerichtsstand: 120,
  kuendigungsfristText: 160,
  waehrung: 3,
});

const schlicht = (x) => !!x && typeof x === "object" && !Array.isArray(x)
  && (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);

const zahlOk = (v, min, max) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const ganzOk = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
const textOk = (v, max) => typeof v === "string" && v.length <= max && !STEUERZEICHEN_OHNE_UMBRUCH.test(v);

/**
 * Validiert ein Betreiberstammdaten-Objekt streng (fail-closed gegen unbekannte
 * oder verbotene Prototyp-Schlüssel). Gibt `{ ok: true, daten }` oder `{ ok: false, fehler, feld }` zurück.
 * @param {unknown} eingabe
 */
export function betreiberstammdatenPruefen(eingabe) {
  if (!schlicht(eingabe)) {
    return { ok: false, fehler: "Die Betreiberstammdaten müssen ein Objekt sein.", feld: "betreiberdaten" };
  }
  const roh = /** @type {Record<string, unknown>} */ (eingabe);
  for (const k of Object.keys(roh)) {
    if (VERBOTENE_SCHLUESSEL.has(k) || !ERLAUBTE_FELDER.has(k)) {
      return { ok: false, fehler: `Unbekanntes oder unzulässiges Feld „${k}“.`, feld: k };
    }
  }

  /** @type {Record<string, any>} */
  const erg = { ...BETREIBER_STAMMDATEN_LEER };

  for (const [k, max] of Object.entries(TEXT_LAENGEN)) {
    if (!Object.hasOwn(roh, k) || roh[k] === undefined || roh[k] === null) continue;
    if (!textOk(roh[k], max)) {
      return { ok: false, fehler: `Feld „${k}“ ist kein gültiger Text (max. ${max} Zeichen).`, feld: k };
    }
    erg[k] = /** @type {string} */ (roh[k]).trim();
  }

  if (erg.waehrung === "") erg.waehrung = "EUR";
  if (!/^[A-Z]{3}$/.test(erg.waehrung)) {
    return { ok: false, fehler: "Währung muss ein 3-stelliger ISO-Code in Großbuchstaben sein (z. B. EUR).", feld: "waehrung" };
  }

  if (erg.iban !== "") {
    const ibanNorm = ibanNormalisieren(erg.iban);
    if (!ibanNorm) {
      return { ok: false, fehler: "Ungültige IBAN (Format oder ISO-13616-MOD-97-Prüfziffer).", feld: "iban" };
    }
    erg.iban = ibanNorm;
  }

  if (erg.bic !== "") {
    const bicNorm = bicNormalisieren(erg.bic);
    if (!bicNorm) {
      return { ok: false, fehler: "Ungültige BIC (ISO 9362, 8 oder 11 Zeichen).", feld: "bic" };
    }
    erg.bic = bicNorm;
  }

  if (erg.glaeubigerId !== "") {
    const gidNorm = glaeubigerIdNormalisieren(erg.glaeubigerId);
    if (!gidNorm) {
      return { ok: false, fehler: "Ungültige SEPA-Gläubiger-ID (Format oder MOD-97-Prüfziffer).", feld: "glaeubigerId" };
    }
    erg.glaeubigerId = gidNorm;
  }

  if (Object.hasOwn(roh, "gruendungsstatus") && roh.gruendungsstatus !== undefined && roh.gruendungsstatus !== null) {
    if (typeof roh.gruendungsstatus !== "string" || !GRUENDUNGSSTATUS_WERTE.includes(roh.gruendungsstatus)) {
      return { ok: false, fehler: `Gründungsstatus muss eines von ${GRUENDUNGSSTATUS_WERTE.join(", ")} sein.`, feld: "gruendungsstatus" };
    }
    erg.gruendungsstatus = roh.gruendungsstatus;
  }

  if (Object.hasOwn(roh, "kleinunternehmer") && roh.kleinunternehmer !== undefined && roh.kleinunternehmer !== null) {
    if (typeof roh.kleinunternehmer !== "boolean") {
      return { ok: false, fehler: "Kleinunternehmerregelung muss ein Wahrheitswert sein.", feld: "kleinunternehmer" };
    }
    erg.kleinunternehmer = roh.kleinunternehmer;
  }

  for (const [feld, bestaetigtFeld, herkunftFeld, pruefenFn, label] of STEUER_FELD_META) {
    if (Object.hasOwn(roh, bestaetigtFeld) && roh[bestaetigtFeld] !== undefined && roh[bestaetigtFeld] !== null) {
      if (typeof roh[bestaetigtFeld] !== "boolean") {
        return { ok: false, fehler: `Bestätigungsfeld für ${label} muss ein Wahrheitswert sein.`, feld: bestaetigtFeld };
      }
      erg[bestaetigtFeld] = roh[bestaetigtFeld];
    }
    const wertVorhanden = erg[feld] !== "";
    let wertPruef = null;
    if (wertVorhanden) {
      wertPruef = pruefenFn(erg[feld]);
      if (!wertPruef.ok) {
        return { ok: false, fehler: wertPruef.grund, feld };
      }
      erg[feld] = wertPruef.wert;
    }
    const herkPruef = herkunftPruefen(erg[herkunftFeld], { pflicht: erg[bestaetigtFeld] === true });
    if (!herkPruef.ok) {
      return { ok: false, fehler: herkPruef.grund, feld: herkunftFeld };
    }
    erg[herkunftFeld] = herkPruef.wert;
    if (erg[bestaetigtFeld] === true) {
      if (!wertVorhanden) {
        return { ok: false, fehler: `${label} kann ohne gültige Angabe nicht als bestätigt gespeichert werden.`, feld };
      }
      if (wertPruef && wertPruef.istPlatzhalter) {
        return { ok: false, fehler: `Platzhalter oder Testwerte für ${label} dürfen nicht als amtlich bestätigt gespeichert werden.`, feld };
      }
    }
  }

  if (Object.hasOwn(roh, "steuersatz") && roh.steuersatz !== undefined && roh.steuersatz !== null) {
    if (
      typeof roh.steuersatz !== "number"
      || !zahlOk(roh.steuersatz, 0, 100)
      || Math.abs(Math.round(roh.steuersatz * 100) - roh.steuersatz * 100) > 1e-6
    ) {
      return { ok: false, fehler: "Der Steuersatz liegt außerhalb von 0 bis 100 (höchstens 2 Nachkommastellen).", feld: "steuersatz" };
    }
    erg.steuersatz = roh.steuersatz === 0 ? 0 : roh.steuersatz;
  }

  if (Object.hasOwn(roh, "zahlungsziel") && roh.zahlungsziel !== undefined && roh.zahlungsziel !== null) {
    if (!ganzOk(roh.zahlungsziel, 0, 365)) {
      return { ok: false, fehler: "Das Zahlungsziel liegt außerhalb von 0 bis 365 Tagen.", feld: "zahlungsziel" };
    }
    erg.zahlungsziel = roh.zahlungsziel;
  }

  if (Object.hasOwn(roh, "kulanzTage") && roh.kulanzTage !== undefined && roh.kulanzTage !== null) {
    if (!ganzOk(roh.kulanzTage, 0, 365)) {
      return { ok: false, fehler: "Die Kulanzzeit liegt außerhalb von 0 bis 365 Tagen.", feld: "kulanzTage" };
    }
    erg.kulanzTage = roh.kulanzTage;
  }

  if (Object.hasOwn(roh, "kuendigungsfristTage") && roh.kuendigungsfristTage !== undefined && roh.kuendigungsfristTage !== null) {
    if (!ganzOk(roh.kuendigungsfristTage, 0, 3650)) {
      return { ok: false, fehler: "Die Kündigungsfrist liegt außerhalb von 0 bis 3650 Tagen.", feld: "kuendigungsfristTage" };
    }
    erg.kuendigungsfristTage = roh.kuendigungsfristTage;
  }

  return { ok: true, daten: erg };
}

/** @type {readonly (readonly [string, string, string, (wert: unknown) => any, string])[]} */
const STEUER_FELD_META = Object.freeze([
  ["ustId", "ustIdBestaetigt", "ustIdHerkunft", ustIdPruefen, "USt-IdNr."],
  ["steuernummer", "steuernummerBestaetigt", "steuernummerHerkunft", steuernummerPruefen, "Steuernummer"],
  ["wirtschaftsIdNr", "wirtschaftsIdNrBestaetigt", "wirtschaftsIdNrHerkunft", wirtschaftsIdNrPruefen, "Wirtschafts-IdNr."],
]);

/** @type {readonly (readonly [string, (roh: unknown) => string])[]} */
const BANK_FELD_VALIDATOREN = Object.freeze([
  ["iban", ibanNormalisieren],
  ["bic", bicNormalisieren],
  ["glaeubigerId", glaeubigerIdNormalisieren],
]);

/**
 * Normalisiert gespeicherte Betreiberstammdaten mit sicheren Standardwerten.
 * Ungültige Legacy-Werte in Bank- oder Steuerfeldern leeren nur das jeweilige
 * Einzelfeld (sowie dessen Bestätigungsflag), damit übrige Stammdaten erhalten bleiben.
 * @param {unknown} roh
 */
export function betreiberstammdatenNormalisieren(roh) {
  if (!schlicht(roh)) return { ...BETREIBER_STAMMDATEN_LEER };
  const obj = /** @type {Record<string, unknown>} */ (roh);
  const gefiltert = {};
  for (const k of BETREIBER_STAMMDATEN_FELDER) {
    if (Object.hasOwn(obj, k)) gefiltert[k] = obj[k];
  }
  for (const [feld, normalisieren] of BANK_FELD_VALIDATOREN) {
    if (!Object.hasOwn(gefiltert, feld) || gefiltert[feld] === undefined || gefiltert[feld] === null) continue;
    const wert = gefiltert[feld];
    if (!textOk(wert, TEXT_LAENGEN[feld]) || (wert.trim() !== "" && !normalisieren(wert))) {
      gefiltert[feld] = "";
    }
  }
  for (const [feld, bestaetigtFeld, herkunftFeld, pruefenFn] of STEUER_FELD_META) {
    let wertOk = false;
    let wertIstPlatzhalter = false;
    if (Object.hasOwn(gefiltert, feld) && gefiltert[feld] !== undefined && gefiltert[feld] !== null) {
      const wert = gefiltert[feld];
      if (!textOk(wert, TEXT_LAENGEN[feld])) {
        gefiltert[feld] = "";
        gefiltert[bestaetigtFeld] = false;
      } else if (wert.trim() !== "") {
        const p = pruefenFn(wert);
        if (!p.ok) {
          gefiltert[feld] = "";
          gefiltert[bestaetigtFeld] = false;
        } else {
          gefiltert[feld] = p.wert;
          wertOk = true;
          wertIstPlatzhalter = p.istPlatzhalter === true;
        }
      }
    }
    let herkunftOk = false;
    if (Object.hasOwn(gefiltert, herkunftFeld) && gefiltert[herkunftFeld] !== undefined && gefiltert[herkunftFeld] !== null) {
      const h = gefiltert[herkunftFeld];
      if (!textOk(h, TEXT_LAENGEN[herkunftFeld])) {
        gefiltert[herkunftFeld] = "";
        gefiltert[bestaetigtFeld] = false;
      } else {
        const hp = herkunftPruefen(h);
        if (!hp.ok) {
          gefiltert[herkunftFeld] = "";
          gefiltert[bestaetigtFeld] = false;
        } else {
          gefiltert[herkunftFeld] = hp.wert;
          herkunftOk = hp.wert.length >= 3;
        }
      }
    }
    if (gefiltert[bestaetigtFeld] !== true || !wertOk || wertIstPlatzhalter || !herkunftOk) {
      gefiltert[bestaetigtFeld] = false;
    }
  }
  const p = betreiberstammdatenPruefen(gefiltert);
  return p.ok ? p.daten : { ...BETREIBER_STAMMDATEN_LEER };
}

/**
 * Öffentliche Projektion für Rechnungs-/Vertragsansichten des Kundenbetriebs.
 * @param {unknown} roh
 */
export function betreiberstammdatenFuerKunde(roh) {
  const d = betreiberstammdatenNormalisieren(roh);
  return {
    firma: d.firma,
    rechtsform: d.rechtsform,
    gruendungsstatus: d.gruendungsstatus,
    anschrift: d.anschrift,
    geschaeftsfuehrung: d.geschaeftsfuehrung,
    registergericht: d.registergericht,
    registernummer: d.registernummer,
    ustId: d.ustId,
    steuernummer: d.steuernummer,
    wirtschaftsIdNr: d.wirtschaftsIdNr,
    kleinunternehmer: d.kleinunternehmer,
    steuersatz: d.kleinunternehmer ? 0 : d.steuersatz,
    bankname: d.bankname,
    iban: d.iban,
    bic: d.bic,
    glaeubigerId: d.glaeubigerId,
    email: d.email,
    telefon: d.telefon,
    website: d.website,
    meldewegSicherheit: d.meldewegSicherheit,
    gerichtsstand: d.gerichtsstand,
    zahlungsziel: d.zahlungsziel,
    kulanzTage: d.kulanzTage,
    kuendigungsfristTage: d.kuendigungsfristTage,
    kuendigungsfristText: d.kuendigungsfristText,
    waehrung: d.waehrung,
  };
}
