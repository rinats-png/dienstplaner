/* ==========================================================================
   B-04 ABRECHNUNG — SEPA-MANDAT & PRE-NOTIFICATION VORBEREITUNG

   Reines, lokales, fail-closed Validierungs- und Vorbereitungsmodul:
     - Baut auf server/lib/zahlungsadapter.mjs auf (kein doppeltes Rad für
       IBAN-MOD-97, Maskierung, Log-Bereinigung oder Go-Live-Sperren).
     - Harte Sperren: LIVE_ZAHLUNG_FREIGEGEBEN = false, BUCHUNG_AKTIV = false,
       SEPA_AUTO_EINZUG_ERLAUBT = false.
     - KEINE Netzaufrufe, KEINE PSP-SDKs, KEIN automatischer Einzug.
     - 0 echte Bankdaten: es werden ausschließlich öffentlich dokumentierte
       synthetische Test-IBANs akzeptiert (fail-closed).
     - Datensparsam & log-sicher: keine Klartext-IBAN, keine BIC und keine
       Secrets in Mandaten, Fehlermeldungen oder Audit-Einträgen.
   ========================================================================== */

import { createHash } from "node:crypto";
import {
  liveZahlungFreigegeben,
  buchungAktiv,
  sepaAutoEinzugErlaubt,
  pruefeZahlungsFreigabe,
  SEPA_SCHEMAS,
  SEPA_SEQUENZTYPEN,
  SEPA_VORANKUENDIGUNG_STANDARD_TAGE,
  SEPA_VORANKUENDIGUNG_MIN_TAGE,
  SEPA_VORANKUENDIGUNG_MAX_TAGE,
  ADAPTER_FEHLERCODES,
  ibanNormalisieren,
  ibanMaskieren,
  bicNormalisieren,
  glaeubigerIdNormalisieren,
  auditDetailsBereinigen,
} from "./zahlungsadapter.mjs";
import {
  SEPA_ABLAGE_STATUS,
  SEPA_ABLAGE_UEBERGAENGE,
  SEPA_VORANKUENDIGUNG_STATUS,
  SEPA_VORANKUENDIGUNG_UEBERGAENGE,
  SEPA_ABLAGE_FEHLERCODES,
  mandatAblageUebergangErlaubt,
  vorankuendigungUebergangErlaubt,
  mandatDatensatzPruefen,
  vorankuendigungDatensatzPruefen,
  mandatInAblageAnlegen,
  mandatInAblageStatusWechseln,
  mandatAusAblageLesen,
  mandateFuerMandantLesen,
  mandatNutzungVermerken,
  mandatAusRuecklastschriftAktualisieren,
  vorankuendigungInAblageAnlegen,
  vorankuendigungInAblageStatusWechseln,
  vorankuendigungenFuerMandantLesen,
  mandatRechnungsStatusZusammenfassen,
  erzeugeSepaMandatAblageDienst,
} from "./sepa-mandat-ablage.mjs";

export {
  SEPA_ABLAGE_STATUS,
  SEPA_ABLAGE_UEBERGAENGE,
  SEPA_VORANKUENDIGUNG_STATUS,
  SEPA_VORANKUENDIGUNG_UEBERGAENGE,
  SEPA_ABLAGE_FEHLERCODES,
  mandatAblageUebergangErlaubt,
  vorankuendigungUebergangErlaubt,
  mandatDatensatzPruefen,
  vorankuendigungDatensatzPruefen,
  mandatInAblageAnlegen,
  mandatInAblageStatusWechseln,
  mandatAusAblageLesen,
  mandateFuerMandantLesen,
  mandatNutzungVermerken,
  mandatAusRuecklastschriftAktualisieren,
  vorankuendigungInAblageAnlegen,
  vorankuendigungInAblageStatusWechseln,
  vorankuendigungenFuerMandantLesen,
  mandatRechnungsStatusZusammenfassen,
  erzeugeSepaMandatAblageDienst,
};

/* ---------- Rückwärtskompatible Default-Konstanten & dynamische SEPA-Schalter ---------- */

export {
  sepaAutoEinzugErlaubt,
};
export const sepaLiveFreigegeben = () => liveZahlungFreigegeben();
export const sepaBuchungAktiv = () => buchungAktiv();

export const SEPA_LIVE_FREIGEGEBEN = false;
export const SEPA_BUCHUNG_AKTIV = false;
export const SEPA_AUTO_EINZUG_ERLAUBT = false;

export const SEPA_MANDAT_STATUS = Object.freeze([
  "entwurf",
  "angefragt",
  "aktiv",
  "widerrufen",
  "abgelaufen",
]);

/**
 * Zulässige Statusübergänge für den SEPA-Mandatslebenszyklus:
 * entwurf -> angefragt -> aktiv -> widerrufen -> abgelaufen
 * (inkl. vorzeitigem Abbruch/Widerruf aus entwurf/angefragt sowie Ablauf
 * aus angefragt/aktiv; `abgelaufen` ist strikt terminal).
 */
export const SEPA_MANDAT_UEBERGAENGE = Object.freeze({
  entwurf: Object.freeze(["angefragt", "widerrufen"]),
  angefragt: Object.freeze(["aktiv", "widerrufen", "abgelaufen"]),
  aktiv: Object.freeze(["widerrufen", "abgelaufen"]),
  widerrufen: Object.freeze(["abgelaufen"]),
  abgelaufen: Object.freeze([]),
});

export const SEPA_PRE_NOTIFICATION_STANDARD_TAGE = SEPA_VORANKUENDIGUNG_STANDARD_TAGE; // 14 Kalendertage
export const SEPA_COR1_MIN_VORLAUF_TAGE = SEPA_VORANKUENDIGUNG_MIN_TAGE; // 1 Kalendertag (nur mit cor1: true)
export const SEPA_PRE_NOTIFICATION_MAX_TAGE = SEPA_VORANKUENDIGUNG_MAX_TAGE; // 90 Kalendertage
export const SEPA_MANDAT_INAKTIV_ABLAUF_MONATE = 36;
export const SEPA_MANDAT_REF_MAX_LAENGE = 35;
export const SEPA_IDEMPOTENZ_MIN_LAENGE = 8;
export const SEPA_IDEMPOTENZ_MAX_LAENGE = 128;

/**
 * Ausschließlich öffentlich dokumentierte synthetische Test-/Muster-IBANs
 * (ISO 13616 / EPC / Test-Fixtures). Echte Bankdaten werden abgewiesen.
 */
export const SYNTHETISCHE_TEST_IBANS = Object.freeze([
  "DE89370400440532013000",
  "DE12500105170648489890",
  "DE02120300000000202051",
  "DE44500105175407324931",
  "AT611904300234573201",
  "NL91ABNA0417164300",
]);

const SYNTHETISCHE_TEST_IBAN_SET = new Set(SYNTHETISCHE_TEST_IBANS);

/**
 * Öffentlich dokumentierte synthetische Test-Gläubiger-ID (Deutsche Bundesbank /
 * EPC-Spezifikation). Echte Gläubiger-IDs werden in Vorschauen fail-closed gesperrt.
 */
export const SYNTHETISCHE_TEST_GLAEUBIGER_IDS = Object.freeze([
  "DE98ZZZ09999999999",
]);

const SYNTHETISCHE_TEST_GLAEUBIGER_ID_SET = new Set(SYNTHETISCHE_TEST_GLAEUBIGER_IDS);

export const SEPA_FEHLERCODES = Object.freeze({
  ...ADAPTER_FEHLERCODES,
  MANDATSREF_UNGUELTIG: "MANDATSREF_UNGUELTIG",
  UNTERSCHRIFTSDATUM_ZUKUNFT: "UNTERSCHRIFTSDATUM_ZUKUNFT",
  ECHTE_BANKDATEN_GESPERRT: "ECHTE_BANKDATEN_GESPERRT",
  COR1_KENNZEICHEN_FEHLT: "COR1_KENNZEICHEN_FEHLT",
  COR1_SCHEMA_UNGUELTIG: "COR1_SCHEMA_UNGUELTIG",
  IDEMPOTENZ_SCHLUESSEL_UNGUELTIG: "IDEMPOTENZ_SCHLUESSEL_UNGUELTIG",
  DATUM_MONOTONIE_VERLETZT: "DATUM_MONOTONIE_VERLETZT",
  DUPLIKAT_EINZUG: "DUPLIKAT_EINZUG",
  BANK_LIMIT_UEBERSCHRITTEN: "BANK_LIMIT_UEBERSCHRITTEN",
  FAELLIGKEIT_KEIN_BANKARBEITSTAG: "FAELLIGKEIT_KEIN_BANKARBEITSTAG",
  VORLAUFZEIT_ZU_KURZ: "VORLAUFZEIT_ZU_KURZ",
  RECHNUNG_STORNIERT: "RECHNUNG_STORNIERT",
  RECHNUNG_NICHT_EINZUGSFAEHIG: "RECHNUNG_NICHT_EINZUGSFAEHIG",
  BETRAG_NICHT_POSITIV: "BETRAG_NICHT_POSITIV",
  SCHEMA_VERMISCHT: "SCHEMA_VERMISCHT",
  KEINE_GUELTIGEN_POSITIONEN: "KEINE_GUELTIGEN_POSITIONEN",
  MODUS_UNGUELTIG: "MODUS_UNGUELTIG",
  BANK_LIMIT_UNGUELTIG: "BANK_LIMIT_UNGUELTIG",
  LAUF_VALIDIERUNG_FEHLGESCHLAGEN: "LAUF_VALIDIERUNG_FEHLGESCHLAGEN",
});

const AUDIT_MAX = 1000;
const BETRAG_MAX_CENT = 1000000000; // 10 Mio. EUR
const MS_PRO_TAG = 86400000;
const TAG_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_ZEIT_RE = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const STEUERZEICHEN_RE = /[\u0000-\u001F\u007F-\u009F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/; // eslint-disable-line no-control-regex
const SEPA_MANDATSREF_RE = /^[A-Za-z0-9+?:().,'/ -]{1,35}$/;
const IDEMPOTENZ_RE = /^[A-Za-z0-9._:-]{8,128}$/;
const GLAEUBIGER_ID_RE = /^[A-Z]{2}(\d{2})[A-Z0-9]{3}([A-Za-z0-9]{1,28})$/;
const MASKIERTE_IBAN_RE = /[A-Z]{2}\*\*\.\.\.[A-Z0-9]{4}/;
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
/* Statusübergänge bilden eingetretene Ereignisse ab (auch `abgelaufen` ist
   strikt terminal — ein geplantes künftiges Ablaufdatum gehört in `gueltigBis`
   am aktiven Mandat, nicht als vordatierter terminaler Statuswechsel). */
const STATUS_MIT_ZUKUNFTSSPERRE = new Set(["angefragt", "aktiv", "widerrufen", "abgelaufen"]);

/* ---------- Allgemeine Hilfsfunktionen (rein, fail-closed) ---------- */

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

const fehler = (code, text, extra = {}) => /** @type {any} */ ({
  ok: false,
  code,
  fehler: text,
  buchungAktiv: buchungAktiv(),
  liveZahlungFreigegeben: liveZahlungFreigegeben(),
  autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
  ...extra,
});

function klon(wert) {
  return structuredClone(wert);
}

function hatVerbotenenSchluessel(wert, gesehen = new WeakSet()) {
  if (!wert || typeof wert !== "object") return false;
  if (gesehen.has(wert)) return false;
  gesehen.add(wert);
  if (Array.isArray(wert)) {
    for (const el of wert) {
      if (hatVerbotenenSchluessel(el, gesehen)) return true;
    }
    return false;
  }
  for (const k of Object.keys(wert)) {
    if (VERBOTENE_SCHLUESSEL.has(k)) return true;
    if (hatVerbotenenSchluessel(wert[k], gesehen)) return true;
  }
  return false;
}

function eingabePruefen(eingabe) {
  if (!istObjekt(eingabe)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Eingabe (Objekt erwartet).");
  }
  if (hatVerbotenenSchluessel(eingabe)) {
    return fehler(SEPA_FEHLERCODES.PROTOTYP_SCHLUESSEL, "Unzulässiger Schlüssel in der Eingabe.");
  }
  return null;
}

function textSauber(v, max, leerOk = false) {
  if (typeof v !== "string") return null;
  if (STEUERZEICHEN_RE.test(v)) return null;
  const t = v.trim();
  if (!t && !leerOk) return null;
  if (t.length > max) return null;
  return t;
}

function ibanMusterEnthalten(text) {
  if (typeof text !== "string" || text.length < 15) return false;
  const bereinigt = auditDetailsBereinigen(text);
  return typeof bereinigt === "string" && bereinigt !== text && MASKIERTE_IBAN_RE.test(bereinigt);
}

function datumGueltig(s) {
  if (typeof s !== "string") return false;
  const m = TAG_RE.exec(s);
  if (!m) return false;
  const j = Number(m[1]);
  const mo = Number(m[2]);
  const t = Number(m[3]);
  const d = new Date(Date.UTC(j, mo - 1, t));
  return d.getUTCFullYear() === j && d.getUTCMonth() === mo - 1 && d.getUTCDate() === t;
}

function datumZuUtcMs(s) {
  return Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
}

function utcMsZuDatum(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

function tageZwischen(vonTag, bisTag) {
  return Math.round((datumZuUtcMs(bisTag) - datumZuUtcMs(vonTag)) / MS_PRO_TAG);
}

function tageAddieren(tag, deltaTage) {
  return utcMsZuDatum(datumZuUtcMs(tag) + deltaTage * MS_PRO_TAG);
}

function betragCentPositivGueltig(v) {
  return typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= BETRAG_MAX_CENT;
}

function mod97(zeichenkette) {
  let rest = 0;
  for (let i = 0; i < zeichenkette.length; i++) {
    const code = zeichenkette.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      rest = (rest * 10 + (code - 48)) % 97;
    } else if (code >= 65 && code <= 90) {
      rest = (rest * 100 + (code - 55)) % 97;
    } else {
      return -1;
    }
  }
  return rest;
}

function glaeubigerIdGueltig(roh) {
  if (typeof roh !== "string" || STEUERZEICHEN_RE.test(roh)) return false;
  const kompakt = roh.trim();
  if (kompakt.length > 35) return false;
  const m = GLAEUBIGER_ID_RE.exec(kompakt);
  if (!m) return false;
  const pruefziffer = Number(m[1]);
  if (pruefziffer < 2 || pruefziffer > 98) return false;
  // EPC-Creditor-ID: Geschäftsbereichscode (Zeichen 4..6) fließt nicht in MOD-97 ein.
  return mod97(`${m[2].toUpperCase()}${kompakt.slice(0, 4)}`) === 1;
}

function kanonisch(wert) {
  if (Array.isArray(wert)) {
    return `[${wert.map((e) => (e === undefined ? "null" : kanonisch(e))).join(",")}]`;
  }
  if (wert && typeof wert === "object") {
    return `{${Object.keys(wert)
      .filter((k) => wert[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${kanonisch(wert[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(wert) ?? "undefined";
}

function stabileSignatur(obj) {
  return createHash("sha256").update(kanonisch(obj)).digest("hex");
}

function stichtagAus(eingabe, fallbackIso) {
  if (eingabe.stichtag !== undefined) {
    return datumGueltig(eingabe.stichtag) ? eingabe.stichtag : null;
  }
  if (eingabe.jetztIso !== undefined) {
    if (typeof eingabe.jetztIso !== "string") return null;
    const m = ISO_ZEIT_RE.exec(eingabe.jetztIso);
    if (!m || !datumGueltig(m[1]) || Number.isNaN(Date.parse(eingabe.jetztIso))) return null;
    return m[1];
  }
  return fallbackIso.slice(0, 10);
}

/* ---------- Reine Prüf- und Berechnungsfunktionen ---------- */

/**
 * Prüft, ob eine IBAN syntaktisch/MOD-97-gültig UND in der expliziten
 * Allowlist synthetischer Test-IBANs enthalten ist (0 echte Bankdaten).
 * @param {unknown} roh
 * @returns {boolean}
 */
export function istSynthetischeTestIban(roh) {
  const norm = ibanNormalisieren(roh);
  if (!norm) return false;
  return SYNTHETISCHE_TEST_IBAN_SET.has(norm);
}

/**
 * Prüft das SEPA-Mandatsreferenz-Format (EPC Max35Text, ohne führendes/
 * schließendes `/`, ohne `//`, ohne Steuerzeichen und ohne Klartext-IBAN).
 * @param {unknown} roh
 */
export function mandatsReferenzPruefen(roh) {
  const ref = textSauber(roh, SEPA_MANDAT_REF_MAX_LAENGE);
  if (!ref || !SEPA_MANDATSREF_RE.test(ref)) {
    return fehler(
      SEPA_FEHLERCODES.MANDATSREF_UNGUELTIG,
      "Mandatsreferenz fehlt oder entspricht nicht dem SEPA-Format (1..35 zulässige Zeichen).",
    );
  }
  if (ref.startsWith("/") || ref.endsWith("/") || ref.includes("//")) {
    return fehler(
      SEPA_FEHLERCODES.MANDATSREF_UNGUELTIG,
      "Mandatsreferenz darf weder mit '/' beginnen oder enden noch '//' enthalten.",
    );
  }
  if (ibanMusterEnthalten(ref)) {
    return fehler(
      SEPA_FEHLERCODES.MANDATSREF_UNGUELTIG,
      "Mandatsreferenz darf keine Klartext-IBAN enthalten.",
    );
  }
  return { ok: true, mandatReferenz: ref };
}

/**
 * Prüft, dass das Unterschriftsdatum ein gültiges Kalenderdatum ist und
 * nicht in der Zukunft gegenüber dem Stichtag liegt.
 * @param {unknown} unterschriftsDatum
 * @param {unknown} stichtag
 */
export function unterschriftsDatumPruefen(unterschriftsDatum, stichtag) {
  if (!datumGueltig(unterschriftsDatum)) {
    return fehler(
      SEPA_FEHLERCODES.EINGABE_UNGUELTIG,
      "unterschriftsDatum muss ein gültiges Kalenderdatum im Format JJJJ-MM-TT sein.",
    );
  }
  if (!datumGueltig(stichtag)) {
    return fehler(
      SEPA_FEHLERCODES.EINGABE_UNGUELTIG,
      "stichtag muss ein gültiges Kalenderdatum im Format JJJJ-MM-TT sein.",
    );
  }
  if (unterschriftsDatum > stichtag) {
    return fehler(
      SEPA_FEHLERCODES.UNTERSCHRIFTSDATUM_ZUKUNFT,
      "unterschriftsDatum darf nicht in der Zukunft liegen.",
    );
  }
  return { ok: true, unterschriftsDatum, stichtag };
}

/**
 * Prüft, ob ein Statusübergang im erweiterten SEPA-Mandatslebenszyklus zulässig ist.
 * @param {unknown} von
 * @param {unknown} zu
 * @returns {boolean}
 */
export function mandatStatusUebergangErlaubt(von, zu) {
  if (typeof von !== "string" || typeof zu !== "string") return false;
  if (von === zu) return false;
  if (!Object.hasOwn(SEPA_MANDAT_UEBERGAENGE, von)) return false;
  if (!SEPA_MANDAT_STATUS.includes(zu)) return false;
  return SEPA_MANDAT_UEBERGAENGE[von].includes(zu);
}

/**
 * Validiert einen Idempotenz-Schlüssel (ASCII, 8..128 Zeichen, keine IBAN).
 * @param {unknown} roh
 */
export function idempotenzSchluesselPruefen(roh) {
  if (typeof roh !== "string" || STEUERZEICHEN_RE.test(roh)) {
    return fehler(
      SEPA_FEHLERCODES.IDEMPOTENZ_SCHLUESSEL_UNGUELTIG,
      "idempotenzSchluessel fehlt oder enthält unzulässige Zeichen.",
    );
  }
  if (!IDEMPOTENZ_RE.test(roh)) {
    return fehler(
      SEPA_FEHLERCODES.IDEMPOTENZ_SCHLUESSEL_UNGUELTIG,
      "idempotenzSchluessel muss 8..128 sichere ASCII-Zeichen (A-Z, a-z, 0-9, . _ : -) haben.",
    );
  }
  if (ibanMusterEnthalten(roh)) {
    return fehler(
      SEPA_FEHLERCODES.IDEMPOTENZ_SCHLUESSEL_UNGUELTIG,
      "idempotenzSchluessel darf keine Klartext-IBAN enthalten.",
    );
  }
  return { ok: true, idempotenzSchluessel: roh };
}

/**
 * Erzeugt einen deterministischen, datensparsamen Idempotenz-Schlüssel
 * (SHA-256-Präfix, keine IBAN/PII im Schlüssel).
 * `mandatReferenz` und `rechnungsNummer` werden EPC-konform case-sensitiv
 * eingerechnet, um Schlüsselkollisionen bei reiner Groß-/Kleinschreibungs-
 * Abweichung auszuschließen.
 * @param {any} eingabe
 */
export function idempotenzSchluesselErzeugen(eingabe) {
  const err = eingabePruefen(eingabe);
  if (err) return err;
  const mandantId = textSauber(eingabe.mandantId, 120);
  if (!mandantId || ibanMusterEnthalten(mandantId)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "mandantId fehlt oder ist ungültig.");
  }
  const refPruef = mandatsReferenzPruefen(eingabe.mandatReferenz);
  if (!refPruef.ok) return refPruef;
  const aktion = textSauber(eingabe.aktion, 60);
  if (!aktion || ibanMusterEnthalten(aktion)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "aktion fehlt oder ist ungültig.");
  }
  let rechnungsNummer = null;
  if (eingabe.rechnungsNummer !== undefined && eingabe.rechnungsNummer !== null) {
    rechnungsNummer = textSauber(eingabe.rechnungsNummer, 60);
    if (!rechnungsNummer || ibanMusterEnthalten(rechnungsNummer)) {
      return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "rechnungsNummer ist ungültig.");
    }
  }
  let faelligkeitsDatum = null;
  if (eingabe.faelligkeitsDatum !== undefined && eingabe.faelligkeitsDatum !== null) {
    if (!datumGueltig(eingabe.faelligkeitsDatum)) {
      return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "faelligkeitsDatum ist ungültig.");
    }
    faelligkeitsDatum = eingabe.faelligkeitsDatum;
  }
  let betragCent = null;
  if (eingabe.betragCent !== undefined && eingabe.betragCent !== null) {
    if (!betragCentPositivGueltig(eingabe.betragCent)) {
      return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "betragCent muss eine positive ganze Zahl (Cent) sein.");
    }
    betragCent = eingabe.betragCent;
  }
  const zielStatus = eingabe.zielStatus !== undefined && eingabe.zielStatus !== null
    ? textSauber(eingabe.zielStatus, 40)
    : null;
  if (eingabe.zielStatus !== undefined && eingabe.zielStatus !== null && !zielStatus) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "zielStatus ist ungültig.");
  }
  const hash = stabileSignatur({
    mandantId,
    mandatReferenz: refPruef.mandatReferenz,
    aktion,
    zielStatus,
    rechnungsNummer,
    faelligkeitsDatum,
    betragCent,
  });
  return { ok: true, idempotenzSchluessel: `sepa_${hash.slice(0, 32)}` };
}

/**
 * Validiert ein SEPA-Lastschriftmandat strikt fail-closed.
 * Akzeptiert ausschließlich synthetische Test-IBANs; keine Klartext-IBAN/BIC
 * gelangt in das Rückgabeobjekt.
 * @param {any} eingabe
 * @param {{ jetzt?: () => string }} [optionen]
 */
export function sepaMandatValidieren(eingabe, optionen = {}) {
  const err = eingabePruefen(eingabe);
  if (err) return err;

  const fallbackIso = typeof optionen.jetzt === "function"
    ? optionen.jetzt()
    : new Date().toISOString(); // zeit-ok: Fallback-Datum wenn kein expliziter Stichtag übergeben

  const verfahren = eingabe.verfahren === undefined ? "sepa_lastschrift" : eingabe.verfahren;
  if (verfahren !== "sepa_lastschrift") {
    return fehler(SEPA_FEHLERCODES.VERFAHREN_UNGUELTIG, "SEPA-Mandate gelten ausschließlich für sepa_lastschrift.");
  }

  const mandantId = textSauber(eingabe.mandantId, 120);
  if (!mandantId || ibanMusterEnthalten(mandantId)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "mandantId fehlt oder ist ungültig.");
  }

  const refPruef = mandatsReferenzPruefen(eingabe.mandatReferenz);
  if (!refPruef.ok) return refPruef;

  const schema = eingabe.schema === undefined ? "CORE" : eingabe.schema;
  if (!SEPA_SCHEMAS.includes(schema)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, `Ungültiges SEPA-Schema. Erlaubt: ${SEPA_SCHEMAS.join(", ")}.`);
  }

  if (eingabe.sequenzTyp !== undefined && eingabe.sequenztyp !== undefined && eingabe.sequenzTyp !== eingabe.sequenztyp) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "sequenzTyp und sequenztyp widersprechen sich.");
  }
  const sequenzRoh = eingabe.sequenzTyp !== undefined ? eingabe.sequenzTyp : eingabe.sequenztyp;
  const sequenzTyp = sequenzRoh === undefined ? "FRST" : sequenzRoh;
  if (!SEPA_SEQUENZTYPEN.includes(sequenzTyp)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, `Ungültiger sequenzTyp. Erlaubt: ${SEPA_SEQUENZTYPEN.join(", ")}.`);
  }

  if (eingabe.unterschriftsDatum !== undefined && eingabe.zeichnungsDatum !== undefined
    && eingabe.unterschriftsDatum !== eingabe.zeichnungsDatum) {
    return fehler(
      SEPA_FEHLERCODES.EINGABE_UNGUELTIG,
      "unterschriftsDatum und zeichnungsDatum widersprechen sich.",
    );
  }
  const rohDatum = eingabe.unterschriftsDatum !== undefined ? eingabe.unterschriftsDatum : eingabe.zeichnungsDatum;
  const stichtag = stichtagAus(eingabe, fallbackIso);
  if (!stichtag) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "stichtag bzw. jetztIso ist ungültig.");
  }
  const datumPruef = unterschriftsDatumPruefen(rohDatum, stichtag);
  if (!datumPruef.ok) return datumPruef;

  const kontoinhaber = textSauber(eingabe.kontoinhaber, 70);
  if (!kontoinhaber || ibanMusterEnthalten(kontoinhaber)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "kontoinhaber fehlt, ist zu lang oder enthält eine Klartext-IBAN.");
  }

  const ibanNorm = ibanNormalisieren(eingabe.iban);
  if (!ibanNorm) {
    return fehler(SEPA_FEHLERCODES.IBAN_UNGUELTIG, "IBAN ist ungültig (Format oder MOD-97-Prüfsumme fehlgeschlagen).");
  }
  if (!SYNTHETISCHE_TEST_IBAN_SET.has(ibanNorm)) {
    return fehler(
      SEPA_FEHLERCODES.ECHTE_BANKDATEN_GESPERRT,
      "In dieser Vorbereitungsstufe sind ausschließlich synthetische Test-IBANs erlaubt (keine echten Bankdaten).",
    );
  }

  let bicVorhanden = false;
  if (eingabe.bic !== undefined && eingabe.bic !== null) {
    if (typeof eingabe.bic !== "string" || STEUERZEICHEN_RE.test(eingabe.bic)) {
      return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "BIC ist ungültig.");
    }
    if (eingabe.bic.trim() !== "") {
      if (!bicNormalisieren(eingabe.bic)) {
        return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "BIC entspricht nicht dem ISO-9362-Format.");
      }
      bicVorhanden = true;
    }
  }

  let glaeubigerId = null;
  const hatGlaeubiger = eingabe.glaeubigerId !== undefined && eingabe.glaeubigerId !== null;
  const hatGlaubiger = eingabe.glaubigerId !== undefined && eingabe.glaubigerId !== null;
  if (hatGlaeubiger && (typeof eingabe.glaeubigerId !== "string" || STEUERZEICHEN_RE.test(eingabe.glaeubigerId))) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Gläubiger-ID ist ungültig.");
  }
  if (hatGlaubiger && (typeof eingabe.glaubigerId !== "string" || STEUERZEICHEN_RE.test(eingabe.glaubigerId))) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Gläubiger-ID ist ungültig.");
  }
  const gNeu = hatGlaeubiger && eingabe.glaeubigerId.trim() !== "" ? eingabe.glaeubigerId.trim() : null;
  const gAlt = hatGlaubiger && eingabe.glaubigerId.trim() !== "" ? eingabe.glaubigerId.trim() : null;
  if (gNeu !== null && gAlt !== null && gNeu.toUpperCase() !== gAlt.toUpperCase()) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "glaeubigerId und glaubigerId widersprechen sich.");
  }
  const gRoh = gNeu ?? gAlt;
  if (gRoh !== null) {
    const gNorm = glaeubigerIdNormalisieren(gRoh);
    if (!gNorm || !glaeubigerIdGueltig(gNorm)) {
      return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Gläubiger-ID entspricht nicht dem SEPA-Format.");
    }
    glaeubigerId = gNorm;
  }

  let kontoreferenz = null;
  if (eingabe.kontoreferenz !== undefined && eingabe.kontoreferenz !== null) {
    const kr = textSauber(eingabe.kontoreferenz, 120, true);
    if (kr === null || (kr !== "" && ibanMusterEnthalten(kr))) {
      return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "kontoreferenz ist ungültig oder enthält eine Klartext-IBAN.");
    }
    kontoreferenz = kr || null;
  }

  let idempotenzSchluessel = null;
  if (eingabe.idempotenzSchluessel !== undefined) {
    const idemPruef = idempotenzSchluesselPruefen(eingabe.idempotenzSchluessel);
    if (!idemPruef.ok) return idemPruef;
    idempotenzSchluessel = idemPruef.idempotenzSchluessel;
  }

  const maskiert = ibanMaskieren(ibanNorm);
  return {
    ok: true,
    buchungAktiv: buchungAktiv(),
    liveZahlungFreigegeben: liveZahlungFreigegeben(),
    autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
    mandat: {
      mandatReferenz: refPruef.mandatReferenz,
      mandantId,
      verfahren: "sepa_lastschrift",
      schema,
      sequenzTyp,
      status: "entwurf",
      unterschriftsDatum: datumPruef.unterschriftsDatum,
      kontoinhaber,
      ibanMaskiert: maskiert,
      ibanLand: ibanNorm.slice(0, 2),
      ibanLetzteVier: ibanNorm.slice(-4),
      istSynthetischeTestIban: true,
      bicVorhanden,
      glaeubigerId,
      kontoreferenz,
      idempotenzSchluessel,
      buchungAktiv: buchungAktiv(),
      liveZahlungFreigegeben: liveZahlungFreigegeben(),
      autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
    },
  };
}

/**
 * Berechnet und prüft die SEPA-Pre-Notification-Vorlaufzeit:
 *   - Standard: 14 Kalendertage vor Fälligkeit (CORE & B2B).
 *   - Verkürzung (COR1): ausschließlich bei explizitem `cor1: true` (striktes Boolean)
 *     und nur für Schema `CORE` (mind. 1 Kalendertag vor Fälligkeit).
 *     Hinweis: COR1 ist ein historisches deutsches Sonderverfahren (seit 11/2016
 *     in SEPA CORE mit D-1 TARGET-Bankarbeitstag aufgegangen). Hier wird die
 *     Vorlaufzeit rein synthetisch in Kalendertagen geprüft (kein TARGET-Feiertagskalender).
 * @param {any} eingabe
 */
export function preNotificationBerechnen(eingabe) {
  const err = eingabePruefen(eingabe);
  if (err) return err;

  const faelligkeitsDatum = eingabe.faelligkeitsDatum;
  if (!datumGueltig(faelligkeitsDatum)) {
    return fehler(
      SEPA_FEHLERCODES.VORANKUENDIGUNG_UNGUELTIG,
      "faelligkeitsDatum muss ein gültiges Kalenderdatum im Format JJJJ-MM-TT sein.",
    );
  }

  const schema = eingabe.schema === undefined ? "CORE" : eingabe.schema;
  if (!SEPA_SCHEMAS.includes(schema)) {
    return fehler(
      SEPA_FEHLERCODES.EINGABE_UNGUELTIG,
      `Ungültiges SEPA-Schema. Erlaubt: ${SEPA_SCHEMAS.join(", ")}.`,
    );
  }

  if (eingabe.cor1 !== undefined && typeof eingabe.cor1 !== "boolean") {
    return fehler(
      SEPA_FEHLERCODES.EINGABE_UNGUELTIG,
      "cor1 muss ein explizites Boolean (true oder false) sein.",
    );
  }
  const cor1Aktiv = eingabe.cor1 === true;
  if (cor1Aktiv && schema !== "CORE") {
    return fehler(
      SEPA_FEHLERCODES.COR1_SCHEMA_UNGUELTIG,
      "COR1-Verkürzung ist ausschließlich für das SEPA-Schema CORE zulässig.",
    );
  }

  const defaultVorlauf = cor1Aktiv
    ? SEPA_COR1_MIN_VORLAUF_TAGE
    : SEPA_PRE_NOTIFICATION_STANDARD_TAGE;
  const mindestVorlaufTage = eingabe.mindestVorlaufTage === undefined
    ? defaultVorlauf
    : eingabe.mindestVorlaufTage;

  if (typeof mindestVorlaufTage !== "number"
    || !Number.isSafeInteger(mindestVorlaufTage)
    || mindestVorlaufTage < SEPA_COR1_MIN_VORLAUF_TAGE
    || mindestVorlaufTage > SEPA_PRE_NOTIFICATION_MAX_TAGE) {
    return fehler(
      SEPA_FEHLERCODES.VORANKUENDIGUNG_UNGUELTIG,
      `mindestVorlaufTage muss eine ganze Zahl zwischen ${SEPA_COR1_MIN_VORLAUF_TAGE} und ${SEPA_PRE_NOTIFICATION_MAX_TAGE} sein.`,
    );
  }
  if (!cor1Aktiv && mindestVorlaufTage < SEPA_PRE_NOTIFICATION_STANDARD_TAGE) {
    return fehler(
      SEPA_FEHLERCODES.COR1_KENNZEICHEN_FEHLT,
      `Vorlaufzeit unter ${SEPA_PRE_NOTIFICATION_STANDARD_TAGE} Kalendertagen erfordert das explizite Kennzeichen cor1: true (nur CORE).`,
    );
  }

  const spaetestesVersandDatum = tageAddieren(faelligkeitsDatum, -mindestVorlaufTage);
  let versandDatum = null;
  let tatsaechlicherVorlaufTage = null;
  if (eingabe.versandDatum !== undefined) {
    if (!datumGueltig(eingabe.versandDatum)) {
      return fehler(
        SEPA_FEHLERCODES.VORANKUENDIGUNG_UNGUELTIG,
        "versandDatum muss ein gültiges Kalenderdatum im Format JJJJ-MM-TT sein.",
      );
    }
    versandDatum = eingabe.versandDatum;
    tatsaechlicherVorlaufTage = tageZwischen(versandDatum, faelligkeitsDatum);
    if (tatsaechlicherVorlaufTage < mindestVorlaufTage) {
      return fehler(
        SEPA_FEHLERCODES.VORANKUENDIGUNG_FRIST_ZU_KURZ,
        `Pre-Notification-Vorlaufzeit zu kurz (${tatsaechlicherVorlaufTage} Kalendertage, mindestens ${mindestVorlaufTage} erforderlich).`,
      );
    }
  }

  return {
    ok: true,
    buchungAktiv: buchungAktiv(),
    liveZahlungFreigegeben: liveZahlungFreigegeben(),
    autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
    preNotification: {
      modus: cor1Aktiv ? "COR1" : "STANDARD",
      cor1Aktiv,
      schema,
      faelligkeitsDatum,
      mindestVorlaufTage,
      spaetestesVersandDatum,
      versandDatum,
      tatsaechlicherVorlaufTage,
      buchungAktiv: buchungAktiv(),
      liveZahlungFreigegeben: liveZahlungFreigegeben(),
      autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
    },
  };
}

/**
 * Validiert eine vollständige Pre-Notification-Nutzlast fail-closed
 * (inkl. Mandatsreferenz, Betrag in Cent, Währung EUR, Idempotenz-Schlüssel
 * und Vorlaufzeit/COR1-Regel).
 * @param {any} eingabe
 */
export function preNotificationPruefen(eingabe) {
  const err = eingabePruefen(eingabe);
  if (err) return err;

  const mandantId = textSauber(eingabe.mandantId, 120);
  if (!mandantId || ibanMusterEnthalten(mandantId)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "mandantId fehlt oder ist ungültig.");
  }
  const refPruef = mandatsReferenzPruefen(eingabe.mandatReferenz);
  if (!refPruef.ok) return refPruef;

  const idemPruef = idempotenzSchluesselPruefen(eingabe.idempotenzSchluessel);
  if (!idemPruef.ok) return idemPruef;

  const rechnungsNummer = textSauber(eingabe.rechnungsNummer, 60);
  if (!rechnungsNummer || ibanMusterEnthalten(rechnungsNummer)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "rechnungsNummer fehlt oder ist ungültig.");
  }
  const waehrung = eingabe.waehrung === undefined ? "EUR" : eingabe.waehrung;
  if (waehrung !== "EUR") {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Nur EUR wird für SEPA-Pre-Notifications unterstützt.");
  }
  if (!betragCentPositivGueltig(eingabe.betragCent)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "betragCent muss eine positive ganze Zahl (Cent) sein.");
  }
  if (eingabe.versandDatum === undefined) {
    return fehler(SEPA_FEHLERCODES.VORANKUENDIGUNG_UNGUELTIG, "versandDatum ist erforderlich.");
  }

  const frist = preNotificationBerechnen(eingabe);
  if (!frist.ok) return frist;

  return {
    ok: true,
    buchungAktiv: buchungAktiv(),
    liveZahlungFreigegeben: liveZahlungFreigegeben(),
    autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
    preNotification: {
      ...frist.preNotification,
      idempotenzSchluessel: idemPruef.idempotenzSchluessel,
      mandantId,
      mandatReferenz: refPruef.mandatReferenz,
      rechnungsNummer,
      betragCent: eingabe.betragCent,
      waehrung,
    },
  };
}

/* ---------- Rein lokale In-Memory-Vorbereitung (ohne Einzug/Netz) ---------- */

/**
 * Erzeugt eine isolierte In-Memory-Vorbereitungsinstanz für SEPA-Mandate
 * und Pre-Notifications. Kein automatischer Einzug, keine Netzaufrufe,
 * `buchungAktiv: false` bleibt unveränderlich erzwungen.
 * @param {{ jetzt?: () => string, store?: unknown }} [optionen]
 */
export function erzeugeSepaMandatVorbereitung(optionen = {}) {
  if (optionen && optionen.store) {
    throw new Error("Für dauerhafte Mandate erzeugeSepaMandatVerwaltung({ store }) verwenden (keine lokale Map).");
  }
  const standardJetzt = typeof optionen.jetzt === "function"
    ? optionen.jetzt
    : () => new Date().toISOString(); // zeit-ok: Fallback-Zeitstempel für Audit wenn kein fester Prüfzeitpunkt übergeben

  /** @type {Map<string, any>} */
  const mandate = new Map();
  /** @type {Map<string, { signatur: string, mandatReferenz: string }>} */
  const mandatIdempotenz = new Map();
  /** @type {Map<string, { signatur: string, mandatReferenz: string }>} */
  const uebergangIdempotenz = new Map();
  /** @type {Map<string, { signatur: string, eintrag: any }>} */
  const preNotifications = new Map();
  /** @type {any[]} */
  const audit = [];

  const zeitAus = (vorgabe) => {
    if (typeof vorgabe === "string") {
      const m = ISO_ZEIT_RE.exec(vorgabe);
      if (m && datumGueltig(m[1]) && !Number.isNaN(Date.parse(vorgabe))) return vorgabe;
    }
    return standardJetzt();
  };

  function auditAnhaengen(aktion, mandantId, details, zeit) {
    audit.push({
      aktion,
      zeit,
      mandantId: mandantId || null,
      buchungAktiv: buchungAktiv(),
      autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
      details: auditDetailsBereinigen(details),
    });
    if (audit.length > AUDIT_MAX) audit.splice(0, audit.length - AUDIT_MAX);
  }

  function mandatAnlegen(eingabe) {
    const err = eingabePruefen(eingabe);
    if (err) return err;

    const idemPruef = idempotenzSchluesselPruefen(eingabe.idempotenzSchluessel);
    if (!idemPruef.ok) return idemPruef;

    const jetztIso = zeitAus(eingabe.jetztIso);
    const val = sepaMandatValidieren({ ...eingabe, jetztIso }, { jetzt: () => jetztIso });
    if (!val.ok) return val;

    const m = val.mandat;
    const signatur = stabileSignatur({
      mandantId: m.mandantId,
      mandatReferenz: m.mandatReferenz,
      schema: m.schema,
      sequenzTyp: m.sequenzTyp,
      unterschriftsDatum: m.unterschriftsDatum,
      kontoinhaber: m.kontoinhaber,
      ibanMaskiert: m.ibanMaskiert,
      ibanLand: m.ibanLand,
      ibanLetzteVier: m.ibanLetzteVier,
      glaeubigerId: m.glaeubigerId,
      kontoreferenz: m.kontoreferenz,
      bicVorhanden: m.bicVorhanden,
    });

    const bekannt = mandatIdempotenz.get(idemPruef.idempotenzSchluessel);
    if (bekannt) {
      if (bekannt.signatur === signatur) {
        return {
          ok: true,
          idempotent: true,
          buchungAktiv: buchungAktiv(),
          liveZahlungFreigegeben: liveZahlungFreigegeben(),
          autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
          mandat: klon(mandate.get(bekannt.mandatReferenz)),
        };
      }
      return fehler(
        SEPA_FEHLERCODES.IDEMPOTENZ_KONFLIKT,
        "idempotenzSchluessel wurde bereits mit abweichenden Mandatsdaten verwendet.",
      );
    }

    const refNorm = m.mandatReferenz.toLowerCase();
    for (const key of mandate.keys()) {
      if (key.toLowerCase() === refNorm) {
        return fehler(SEPA_FEHLERCODES.MANDAT_BEREITS_VORHANDEN, "Mandatsreferenz existiert bereits.");
      }
    }

    const satz = {
      ...m,
      anfrageDatum: null,
      aktivierungsDatum: null,
      widerrufsDatum: null,
      ablaufDatum: null,
      gueltigBis: null,
      widerrufsGrund: null,
      letztesStatusDatum: m.unterschriftsDatum,
      verlauf: [{ status: "entwurf", datum: m.unterschriftsDatum, zeit: jetztIso }],
      erstelltAm: jetztIso,
      geaendertAm: jetztIso,
    };
    mandate.set(m.mandatReferenz, satz);
    mandatIdempotenz.set(idemPruef.idempotenzSchluessel, { signatur, mandatReferenz: m.mandatReferenz });
    auditAnhaengen("mandat_entwurf_angelegt", m.mandantId, {
      mandatReferenz: m.mandatReferenz,
      schema: m.schema,
      unterschriftsDatum: m.unterschriftsDatum,
      ibanMaskiert: m.ibanMaskiert,
      istSynthetischeTestIban: true,
    }, jetztIso);
    return {
      ok: true,
      idempotent: false,
      buchungAktiv: buchungAktiv(),
      liveZahlungFreigegeben: liveZahlungFreigegeben(),
      autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
      mandat: klon(satz),
    };
  }

  function mandatStatusWechseln(eingabe) {
    const err = eingabePruefen(eingabe);
    if (err) return err;

    const idemPruef = idempotenzSchluesselPruefen(eingabe.idempotenzSchluessel);
    if (!idemPruef.ok) return idemPruef;

    const refPruef = mandatsReferenzPruefen(eingabe.mandatReferenz);
    if (!refPruef.ok) return refPruef;

    const mandantId = textSauber(eingabe.mandantId, 120);
    if (!mandantId || ibanMusterEnthalten(mandantId)) {
      return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "mandantId fehlt oder ist ungültig.");
    }

    const zielStatus = eingabe.zielStatus;
    if (!SEPA_MANDAT_STATUS.includes(zielStatus)) {
      return fehler(
        SEPA_FEHLERCODES.MANDAT_STATUS_UNGUELTIG,
        `Unbekannter Mandatsstatus. Erlaubt: ${SEPA_MANDAT_STATUS.join(", ")}.`,
      );
    }

    const jetztIso = zeitAus(eingabe.jetztIso);
    const stichtag = stichtagAus(eingabe, jetztIso);
    if (!stichtag) {
      return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "stichtag bzw. jetztIso ist ungültig.");
    }
    const ereignisDatum = eingabe.ereignisDatum === undefined ? stichtag : eingabe.ereignisDatum;
    if (!datumGueltig(ereignisDatum)) {
      return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "ereignisDatum muss im Format JJJJ-MM-TT sein.");
    }

    let grundBereinigt = "";
    if (eingabe.grund !== undefined && eingabe.grund !== null) {
      const grundRoh = textSauber(eingabe.grund, 300, true);
      if (grundRoh === null) {
        return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "grund ist ungültig (max. 300 Zeichen, keine Steuerzeichen).");
      }
      grundBereinigt = auditDetailsBereinigen(grundRoh);
    }

    let gueltigBis = null;
    if (eingabe.gueltigBis !== undefined && eingabe.gueltigBis !== null) {
      if (!datumGueltig(eingabe.gueltigBis)) {
        return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "gueltigBis muss im Format JJJJ-MM-TT sein.");
      }
      gueltigBis = eingabe.gueltigBis;
    }

    const pruefungBestaetigt = eingabe.pruefungBestaetigt === true;

    const signatur = stabileSignatur({
      mandatReferenz: refPruef.mandatReferenz,
      mandantId,
      zielStatus,
      ereignisDatum,
      gueltigBis,
      pruefungBestaetigt,
      grund: grundBereinigt,
    });

    const bekannt = uebergangIdempotenz.get(idemPruef.idempotenzSchluessel);
    if (bekannt) {
      if (bekannt.signatur === signatur) {
        return {
          ok: true,
          idempotent: true,
          buchungAktiv: buchungAktiv(),
          liveZahlungFreigegeben: liveZahlungFreigegeben(),
          autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
          mandat: klon(mandate.get(bekannt.mandatReferenz)),
        };
      }
      return fehler(
        SEPA_FEHLERCODES.IDEMPOTENZ_KONFLIKT,
        "idempotenzSchluessel wurde bereits mit abweichenden Übergangsdaten verwendet.",
      );
    }

    const mandat = mandate.get(refPruef.mandatReferenz);
    if (!mandat) {
      return fehler(SEPA_FEHLERCODES.MANDAT_NICHT_GEFUNDEN, "Mandat nicht gefunden.");
    }
    if (mandat.mandantId !== mandantId) {
      return fehler(SEPA_FEHLERCODES.MANDAT_MANDANT_KONFLIKT, "Mandat gehört zu einem anderen Mandanten.");
    }
    if (!mandatStatusUebergangErlaubt(mandat.status, zielStatus)) {
      return fehler(
        SEPA_FEHLERCODES.MANDAT_STATUS_UNGUELTIG,
        `Statusübergang von ${mandat.status} nach ${zielStatus} ist nicht erlaubt.`,
      );
    }
    if (zielStatus === "aktiv" && !pruefungBestaetigt) {
      return fehler(
        SEPA_FEHLERCODES.EINGABE_UNGUELTIG,
        "Aktivierung erfordert pruefungBestaetigt: true.",
      );
    }
    if (STATUS_MIT_ZUKUNFTSSPERRE.has(zielStatus) && ereignisDatum > stichtag) {
      return fehler(
        SEPA_FEHLERCODES.DATUM_MONOTONIE_VERLETZT,
        `ereignisDatum für Status ${zielStatus} darf nicht in der Zukunft liegen.`,
      );
    }
    if (ereignisDatum < mandat.unterschriftsDatum || ereignisDatum < mandat.letztesStatusDatum) {
      return fehler(
        SEPA_FEHLERCODES.DATUM_MONOTONIE_VERLETZT,
        "ereignisDatum darf nicht vor dem Unterschriftsdatum oder dem letzten Statusdatum liegen.",
      );
    }
    if (zielStatus === "aktiv" && gueltigBis !== null && gueltigBis < ereignisDatum) {
      return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "gueltigBis darf nicht vor dem Aktivierungsdatum liegen.");
    }

    const vorher = mandat.status;
    mandat.status = zielStatus;
    mandat.letztesStatusDatum = ereignisDatum;
    mandat.geaendertAm = jetztIso;
    if (zielStatus === "angefragt") mandat.anfrageDatum = ereignisDatum;
    if (zielStatus === "aktiv") {
      mandat.aktivierungsDatum = ereignisDatum;
      mandat.gueltigBis = gueltigBis;
    }
    if (zielStatus === "widerrufen") {
      mandat.widerrufsDatum = ereignisDatum;
      mandat.widerrufsGrund = grundBereinigt;
    }
    if (zielStatus === "abgelaufen") {
      mandat.ablaufDatum = ereignisDatum;
      if (grundBereinigt && !mandat.widerrufsGrund) mandat.widerrufsGrund = grundBereinigt;
    }
    mandat.verlauf.push({ status: zielStatus, von: vorher, datum: ereignisDatum, zeit: jetztIso });
    uebergangIdempotenz.set(idemPruef.idempotenzSchluessel, { signatur, mandatReferenz: mandat.mandatReferenz });
    auditAnhaengen(`mandat_status_${zielStatus}`, mandantId, {
      mandatReferenz: mandat.mandatReferenz,
      von: vorher,
      zu: zielStatus,
      ereignisDatum,
      grund: grundBereinigt,
      ibanMaskiert: mandat.ibanMaskiert,
    }, jetztIso);
    return {
      ok: true,
      idempotent: false,
      buchungAktiv: buchungAktiv(),
      liveZahlungFreigegeben: liveZahlungFreigegeben(),
      autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
      mandat: klon(mandat),
    };
  }

  function mandatLesen(eingabe) {
    const err = eingabePruefen(eingabe);
    if (err) return err;
    const refPruef = mandatsReferenzPruefen(eingabe.mandatReferenz);
    if (!refPruef.ok) return refPruef;
    const mandantId = textSauber(eingabe.mandantId, 120);
    if (!mandantId) return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "mandantId fehlt oder ist ungültig.");
    const mandat = mandate.get(refPruef.mandatReferenz);
    if (!mandat) return fehler(SEPA_FEHLERCODES.MANDAT_NICHT_GEFUNDEN, "Mandat nicht gefunden.");
    if (mandat.mandantId !== mandantId) {
      return fehler(SEPA_FEHLERCODES.MANDAT_MANDANT_KONFLIKT, "Mandat gehört zu einem anderen Mandanten.");
    }
    return {
      ok: true,
      buchungAktiv: buchungAktiv(),
      liveZahlungFreigegeben: liveZahlungFreigegeben(),
      autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
      mandat: klon(mandat),
    };
  }

  function preNotificationVorbereiten(eingabe) {
    const err = eingabePruefen(eingabe);
    if (err) return err;

    const mandat = typeof eingabe.mandatReferenz === "string" ? mandate.get(eingabe.mandatReferenz.trim()) : null;
    const eigenesMandat = mandat && typeof eingabe.mandantId === "string" && mandat.mandantId === eingabe.mandantId.trim()
      ? mandat
      : null;
    const schemaVorgabe = eingabe.schema !== undefined
      ? eingabe.schema
      : (eigenesMandat ? eigenesMandat.schema : "CORE");

    const pruef = preNotificationPruefen({ ...eingabe, schema: schemaVorgabe });
    if (!pruef.ok) return pruef;
    const pn = pruef.preNotification;

    const signatur = stabileSignatur({
      mandantId: pn.mandantId,
      mandatReferenz: pn.mandatReferenz,
      rechnungsNummer: pn.rechnungsNummer,
      betragCent: pn.betragCent,
      waehrung: pn.waehrung,
      versandDatum: pn.versandDatum,
      faelligkeitsDatum: pn.faelligkeitsDatum,
      mindestVorlaufTage: pn.mindestVorlaufTage,
      cor1Aktiv: pn.cor1Aktiv,
      schema: pn.schema,
    });

    const bekannt = preNotifications.get(pn.idempotenzSchluessel);
    if (bekannt) {
      if (bekannt.signatur === signatur) {
        return {
          ok: true,
          idempotent: true,
          buchungAktiv: buchungAktiv(),
          liveZahlungFreigegeben: liveZahlungFreigegeben(),
          autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
          preNotification: klon(bekannt.eintrag),
        };
      }
      return fehler(
        SEPA_FEHLERCODES.IDEMPOTENZ_KONFLIKT,
        "idempotenzSchluessel wurde bereits mit abweichenden Pre-Notification-Daten verwendet.",
      );
    }

    if (!mandat) {
      return fehler(SEPA_FEHLERCODES.MANDAT_NICHT_GEFUNDEN, "Mandat nicht gefunden.");
    }
    if (mandat.mandantId !== pn.mandantId) {
      return fehler(SEPA_FEHLERCODES.MANDAT_MANDANT_KONFLIKT, "Mandat gehört zu einem anderen Mandanten.");
    }
    if (mandat.status !== "aktiv") {
      return fehler(
        SEPA_FEHLERCODES.MANDAT_NICHT_AKTIV,
        `Pre-Notification erfordert ein aktives Mandat (aktuell: ${mandat.status}).`,
      );
    }
    if (mandat.schema !== pn.schema) {
      return fehler(
        SEPA_FEHLERCODES.EINGABE_UNGUELTIG,
        "Schema der Pre-Notification weicht vom Mandatsschema ab.",
      );
    }
    if (mandat.aktivierungsDatum && pn.versandDatum < mandat.aktivierungsDatum) {
      return fehler(
        SEPA_FEHLERCODES.MANDAT_NICHT_AKTIV,
        "versandDatum liegt vor dem Aktivierungsdatum des Mandats.",
      );
    }
    if (mandat.gueltigBis && pn.faelligkeitsDatum > mandat.gueltigBis) {
      return fehler(
        SEPA_FEHLERCODES.MANDAT_NICHT_AKTIV,
        "Mandat ist zum Fälligkeitsdatum abgelaufen.",
      );
    }
    if (mandatInaktivAbgelaufen(mandat.aktivierungsDatum || mandat.unterschriftsDatum, pn.faelligkeitsDatum)) {
      return fehler(
        SEPA_FEHLERCODES.MANDAT_NICHT_AKTIV,
        "Mandat ist zum Fälligkeitsdatum nach 36 Monaten ohne Nutzung abgelaufen.",
      );
    }

    const jetztIso = zeitAus(eingabe.jetztIso);
    const eintrag = {
      ...pn,
      ibanMaskiert: mandat.ibanMaskiert,
      glaeubigerId: mandat.glaeubigerId,
      erstelltAm: jetztIso,
    };
    preNotifications.set(pn.idempotenzSchluessel, { signatur, eintrag });
    auditAnhaengen("pre_notification_vorbereitet", pn.mandantId, {
      mandatReferenz: pn.mandatReferenz,
      rechnungsNummer: pn.rechnungsNummer,
      betragCent: pn.betragCent,
      versandDatum: pn.versandDatum,
      faelligkeitsDatum: pn.faelligkeitsDatum,
      modus: pn.modus,
      cor1Aktiv: pn.cor1Aktiv,
      mindestVorlaufTage: pn.mindestVorlaufTage,
      ibanMaskiert: mandat.ibanMaskiert,
    }, jetztIso);
    return {
      ok: true,
      idempotent: false,
      buchungAktiv: buchungAktiv(),
      liveZahlungFreigegeben: liveZahlungFreigegeben(),
      autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
      preNotification: klon(eintrag),
    };
  }

  return Object.freeze({
    liveZahlungFreigegeben: liveZahlungFreigegeben(),
    buchungAktiv: buchungAktiv(),
    autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
    mandatAnlegen,
    mandatStatusWechseln,
    mandatLesen,
    preNotificationVorbereiten,
    statusLesen: () => ({
      liveZahlungFreigegeben: liveZahlungFreigegeben(),
      buchungAktiv: buchungAktiv(),
      autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
      nurSynthetischeTestIbans: true,
      persistent: false,
      speicherArt: "synthetisch_in_memory",
      anzahlMandate: mandate.size,
      anzahlPreNotifications: preNotifications.size,
    }),
    auditLesen: () => klon(audit),
  });
}

/**
 * Führende, dauerhafte SEPA-Mandats- und Vorankündigungsverwaltung (§ 16 / ID 66).
 * Delegiert ausschließlich an `server/lib/sepa-mandat-ablage.mjs` (kein zweiter
 * lokaler Mandatsspeicher, strikt getrennt von `erzeugeSepaMandatVorbereitung`).
 * @param {{ store: any, raum?: string, jetzt?: () => string }} optionen
 */
export function erzeugeSepaMandatVerwaltung(optionen) {
  return erzeugeSepaMandatAblageDienst(optionen);
}

/* ---------- 36-Monats-Inaktivitätsprüfung & XML-1.0-/pain.008-Härtung ---------- */

function kalenderMonateAddieren(datum, monate) {
  if (!datumGueltig(datum) || !Number.isInteger(monate) || monate < 0) return null;
  const j = Number(datum.slice(0, 4));
  const m = Number(datum.slice(5, 7));
  const t = Number(datum.slice(8, 10));
  const zielIndex = (m - 1) + monate;
  const zielJahr = j + Math.floor(zielIndex / 12);
  if (zielJahr > 9999) return null;
  const zielMonat = (zielIndex % 12) + 1;
  const letzter = new Date(Date.UTC(zielJahr, zielMonat, 0)).getUTCDate();
  return new Date(Date.UTC(zielJahr, zielMonat - 1, Math.min(t, letzter))).toISOString().slice(0, 10);
}

/**
 * Prüft fail-closed, ob ein SEPA-Mandat mangels Nutzung nach `monate`
 * Kalendermonaten (Standard: 36 Monate gemäß EPC-Regelwerk) abgelaufen ist.
 * @param {unknown} ankerDatum
 * @param {unknown} stichtag
 * @param {number} [monate]
 * @returns {boolean}
 */
export function mandatInaktivAbgelaufen(ankerDatum, stichtag, monate = SEPA_MANDAT_INAKTIV_ABLAUF_MONATE) {
  if (!datumGueltig(ankerDatum) || !datumGueltig(stichtag)) return true;
  if (!Number.isInteger(monate) || monate < 1 || monate > 120) return true;
  if (stichtag < ankerDatum) return true;
  const gueltigBis = kalenderMonateAddieren(ankerDatum, monate);
  if (!gueltigBis) return true;
  return stichtag > gueltigBis;
}

// eslint-disable-next-line no-control-regex
const XML10_VERBOTEN_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
// Separates zustandsfreies Muster ohne /g-Flag für .test()-Prüfungen (kein lastIndex-Bypass).
const XML10_VERBOTEN_TEST_RE = new RegExp(XML10_VERBOTEN_RE.source);

/**
 * Bereinigt unzulässige XML-1.0-Steuerzeichen, Nichtzeichen und ungepaarte
 * UTF-16-Surrogate und escaped alle fünf XML-Sonderzeichen (&, <, >, ", ').
 * @param {unknown} wert
 * @returns {string}
 */
export function sepaXmlEscape(wert) {
  return String(wert ?? "")
    .replace(XML10_VERBOTEN_RE, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function sepaXmlUnescape(wert) {
  return String(wert ?? "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

function centZuIsoBetrag(betragCent) {
  const euro = Math.trunc(betragCent / 100);
  const cent = String(betragCent % 100).padStart(2, "0");
  return `${euro}.${cent}`;
}

/**
 * Erzeugt eine rein lokale, synthetische ISO-20022-`pain.008.001.02`- oder
 * `pain.008.001.08`-XML-Vorschau (Default: `.02` für Abwärtskompatibilität).
 * Strikt fail-closed:
 *   - Ohne `nurSynthetischeVorschau: true` oder bei gesperrtem Live-Gate wird
 *     jeder Produktivversuch mit `LIVE_GESPERRT` abgewiesen.
 *   - Akzeptiert ausschließlich synthetische Test-IBANs (`SYNTHETISCHE_TEST_IBANS`).
 *   - Alle XML-Felder werden streng per `sepaXmlEscape` maskiert.
 * @param {any} eingabe
 */
const SEPA_UNTERSTUETZTE_SCHEMAVERSIONEN = Object.freeze(["pain.008.001.02", "pain.008.001.08"]);

function pstlAdrXmlBauen(adr, feldName) {
  if (adr === undefined || adr === null) return { ok: true, xml: "" };
  if (!istObjekt(adr)) return { ok: false, fehlerObj: fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, `${feldName} muss ein Objekt sein.`) };
  const ctry = typeof adr.ctry === "string" ? adr.ctry.trim().toUpperCase() : "";
  if (!/^[A-Z]{2}$/.test(ctry)) {
    return { ok: false, fehlerObj: fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, `${feldName}.ctry muss ein 2-stelliger ISO-Ländercode sein.`) };
  }
  const teile = [];
  const felder = [
    ["strtNm", "StrtNm", 70],
    ["bldgNb", "BldgNb", 16],
    ["pstCd", "PstCd", 16],
    ["twnNm", "TwnNm", 35],
  ];
  for (const [key, tag, max] of felder) {
    if (adr[key] === undefined || adr[key] === null) continue;
    if (typeof adr[key] !== "string") {
      return { ok: false, fehlerObj: fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, `${feldName}.${key} muss eine Zeichenkette sein.`) };
    }
    if (adr[key].trim() === "") continue;
    const sauber = textSauber(adr[key], max);
    if (!sauber || ibanMusterEnthalten(sauber)) {
      return { ok: false, fehlerObj: fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, `${feldName}.${key} ist ungültig oder enthält eine Klartext-IBAN.`) };
    }
    teile.push(`<${tag}>${sepaXmlEscape(sauber)}</${tag}>`);
  }
  if (!teile.some((t) => t.startsWith("<TwnNm>"))) {
    return { ok: false, fehlerObj: fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, `${feldName}.twnNm ist für eine strukturierte Adresse erforderlich.`) };
  }
  teile.push(`<Ctry>${sepaXmlEscape(ctry)}</Ctry>`);
  return { ok: true, xml: `<PstlAdr>${teile.join("")}</PstlAdr>` };
}

export function sepaPain008VorschauXml(eingabe) {
  const err = eingabePruefen(eingabe);
  if (err) return err;

  if (eingabe.nurSynthetischeVorschau !== true || liveZahlungFreigegeben() !== false) {
    return fehler(
      SEPA_FEHLERCODES.LIVE_GESPERRT,
      "SEPA-XML-Erzeugung ist ausschließlich als synthetische Vorschau zulässig (LIVE_ZAHLUNG_FREIGEGEBEN = false).",
    );
  }
  const schemaVersion = eingabe.schemaVersion === undefined ? "pain.008.001.02" : eingabe.schemaVersion;
  if (!SEPA_UNTERSTUETZTE_SCHEMAVERSIONEN.includes(schemaVersion)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "schemaVersion muss pain.008.001.02 oder pain.008.001.08 sein.");
  }
  const ist08 = schemaVersion === "pain.008.001.08";
  const bicTag = ist08 ? "BICFI" : "BIC";
  const docNs = ist08 ? PAIN008_NS_2019 : PAIN008_NS_2009;

  const nachrichtenIdPruef = mandatsReferenzPruefen(eingabe.nachrichtenId);
  if (!nachrichtenIdPruef.ok) return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "nachrichtenId ist ungültig.");
  const zahlungsInfoIdPruef = mandatsReferenzPruefen(eingabe.zahlungsInfoId);
  if (!zahlungsInfoIdPruef.ok) return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "zahlungsInfoId ist ungültig.");
  const mandatRefPruef = mandatsReferenzPruefen(eingabe.mandatReferenz);
  if (!mandatRefPruef.ok) return mandatRefPruef;
  const e2ePruef = mandatsReferenzPruefen(eingabe.endeZuEndeId);
  if (!e2ePruef.ok) return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "endeZuEndeId ist ungültig.");

  if (typeof eingabe.erstellungsZeitIso !== "string" || Number.isNaN(Date.parse(eingabe.erstellungsZeitIso))) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "erstellungsZeitIso ist ungültig.");
  }
  const zeitMatch = ISO_ZEIT_RE.exec(eingabe.erstellungsZeitIso);
  if (!zeitMatch || !datumGueltig(zeitMatch[1])) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "erstellungsZeitIso muss ein gültiger ISO-8601-Zeitstempel sein.");
  }
  const erstellungsDatum = zeitMatch[1];
  const faelligkeitsDatum = eingabe.faelligkeitsDatum;
  const unterschriftsDatum = eingabe.unterschriftsDatum;
  if (!datumGueltig(faelligkeitsDatum) || !datumGueltig(unterschriftsDatum)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "faelligkeitsDatum und unterschriftsDatum müssen JJJJ-MM-TT sein.");
  }
  if (unterschriftsDatum > erstellungsDatum || erstellungsDatum > faelligkeitsDatum) {
    return fehler(SEPA_FEHLERCODES.DATUM_MONOTONIE_VERLETZT, "unterschriftsDatum <= erstellungsDatum <= faelligkeitsDatum verletzt.");
  }
  if (mandatInaktivAbgelaufen(unterschriftsDatum, faelligkeitsDatum)) {
    return fehler(SEPA_FEHLERCODES.MANDAT_NICHT_AKTIV, "Mandat ist zum Fälligkeitsdatum nach 36 Monaten abgelaufen.");
  }

  const schema = eingabe.schema === undefined ? "CORE" : eingabe.schema;
  if (!SEPA_SCHEMAS.includes(schema)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültiges SEPA-Schema.");
  }
  if (eingabe.sequenzTyp !== undefined && eingabe.sequenztyp !== undefined && eingabe.sequenzTyp !== eingabe.sequenztyp) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "sequenzTyp und sequenztyp widersprechen sich.");
  }
  const sequenzRohXml = eingabe.sequenzTyp !== undefined ? eingabe.sequenzTyp : eingabe.sequenztyp;
  const sequenzTyp = sequenzRohXml === undefined ? "RCUR" : sequenzRohXml;
  if (!SEPA_SEQUENZTYPEN.includes(sequenzTyp)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültiger SEPA-Sequenztyp.");
  }
  if (!betragCentPositivGueltig(eingabe.betragCent)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "betragCent muss eine positive ganze Zahl (Cent) sein.");
  }
  if (eingabe.waehrung !== undefined && eingabe.waehrung !== "EUR") {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Nur EUR wird unterstützt.");
  }

  const glaeubigerName = textSauber(eingabe.glaeubigerName, 70);
  const schuldnerName = textSauber(eingabe.schuldnerName, 70);
  const verwendungszweck = textSauber(eingabe.verwendungszweck ?? "", 140, true);
  if (!glaeubigerName || !schuldnerName || verwendungszweck === null
    || ibanMusterEnthalten(glaeubigerName) || ibanMusterEnthalten(schuldnerName) || ibanMusterEnthalten(verwendungszweck)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Namen oder Verwendungszweck sind ungültig oder enthalten eine Klartext-IBAN.");
  }

  const glaeubigerIban = ibanNormalisieren(eingabe.glaeubigerIban);
  const schuldnerIban = ibanNormalisieren(eingabe.schuldnerIban);
  if (!glaeubigerIban || !schuldnerIban) {
    return fehler(SEPA_FEHLERCODES.IBAN_UNGUELTIG, "IBAN ist ungültig.");
  }
  if (!SYNTHETISCHE_TEST_IBAN_SET.has(glaeubigerIban) || !SYNTHETISCHE_TEST_IBAN_SET.has(schuldnerIban)) {
    return fehler(SEPA_FEHLERCODES.ECHTE_BANKDATEN_GESPERRT, "Für die Vorschau sind ausschließlich synthetische Test-IBANs zulässig.");
  }

  const glaeubigerBic = bicNormalisieren(eingabe.glaeubigerBic);
  if (!glaeubigerBic) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "glaeubigerBic ist ungültig.");
  }
  const glaeubigerId = glaeubigerIdNormalisieren(eingabe.glaeubigerId);
  if (!glaeubigerId) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "glaeubigerId ist ungültig.");
  }
  if (!SYNTHETISCHE_TEST_GLAEUBIGER_ID_SET.has(glaeubigerId)) {
    return fehler(SEPA_FEHLERCODES.ECHTE_BANKDATEN_GESPERRT, "Für die Vorschau sind ausschließlich synthetische Test-Gläubiger-IDs zulässig.");
  }
  let schuldnerBic = null;
  if (eingabe.schuldnerBic !== undefined && eingabe.schuldnerBic !== null && String(eingabe.schuldnerBic).trim() !== "") {
    schuldnerBic = bicNormalisieren(eingabe.schuldnerBic);
    if (!schuldnerBic) {
      return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "schuldnerBic ist ungültig.");
    }
  }

  const cdtrAdr = ist08 ? pstlAdrXmlBauen(eingabe.glaeubigerAdresse, "glaeubigerAdresse") : { ok: true, xml: "" };
  if (!cdtrAdr.ok) return cdtrAdr.fehlerObj;
  const dbtrAdr = ist08 ? pstlAdrXmlBauen(eingabe.schuldnerAdresse, "schuldnerAdresse") : { ok: true, xml: "" };
  if (!dbtrAdr.ok) return dbtrAdr.fehlerObj;

  const betragIso = centZuIsoBetrag(eingabe.betragCent);
  const dbtrAgtXml = schuldnerBic
    ? `<FinInstnId><${bicTag}>${sepaXmlEscape(schuldnerBic)}</${bicTag}></FinInstnId>`
    : `<FinInstnId><Othr><Id>NOTPROVIDED</Id></Othr></FinInstnId>`;
  const rmtInfXml = verwendungszweck
    ? `\n          <RmtInf><Ustrd>${sepaXmlEscape(verwendungszweck)}</Ustrd></RmtInf>`
    : "";

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!-- SYNTHETISCHE VORSCHAU - KEIN ZAHLUNGSAUFTRAG - LIVE_ZAHLUNG_FREIGEGEBEN=false -->
<Document xmlns="${docNs}">
  <CstmrDrctDbtInitn>
    <GrpHdr>
      <MsgId>${sepaXmlEscape(nachrichtenIdPruef.mandatReferenz)}</MsgId>
      <CreDtTm>${sepaXmlEscape(eingabe.erstellungsZeitIso)}</CreDtTm>
      <NbOfTxs>1</NbOfTxs>
      <CtrlSum>${betragIso}</CtrlSum>
      <InitgPty><Nm>${sepaXmlEscape(glaeubigerName)}</Nm></InitgPty>
    </GrpHdr>
    <PmtInf>
      <PmtInfId>${sepaXmlEscape(zahlungsInfoIdPruef.mandatReferenz)}</PmtInfId>
      <PmtMtd>DD</PmtMtd>
      <NbOfTxs>1</NbOfTxs>
      <CtrlSum>${betragIso}</CtrlSum>
      <PmtTpInf>
        <SvcLvl><Cd>SEPA</Cd></SvcLvl>
        <LclInstrm><Cd>${sepaXmlEscape(schema)}</Cd></LclInstrm>
        <SeqTp>${sepaXmlEscape(sequenzTyp)}</SeqTp>
      </PmtTpInf>
      <ReqdColltnDt>${sepaXmlEscape(faelligkeitsDatum)}</ReqdColltnDt>
      <Cdtr><Nm>${sepaXmlEscape(glaeubigerName)}</Nm>${cdtrAdr.xml}</Cdtr>
      <CdtrAcct><Id><IBAN>${sepaXmlEscape(glaeubigerIban)}</IBAN></Id></CdtrAcct>
      <CdtrAgt><FinInstnId><${bicTag}>${sepaXmlEscape(glaeubigerBic)}</${bicTag}></FinInstnId></CdtrAgt>
      <ChrgBr>SLEV</ChrgBr>
      <CdtrSchmeId>
        <Id><PrvtId><Othr><Id>${sepaXmlEscape(glaeubigerId)}</Id><SchmeNm><Prtry>SEPA</Prtry></SchmeNm></Othr></PrvtId></Id>
      </CdtrSchmeId>
      <DrctDbtTxInf>
        <PmtId><EndToEndId>${sepaXmlEscape(e2ePruef.mandatReferenz)}</EndToEndId></PmtId>
        <InstdAmt Ccy="EUR">${betragIso}</InstdAmt>
        <DrctDbtTx>
          <MndtRltdInf>
            <MndtId>${sepaXmlEscape(mandatRefPruef.mandatReferenz)}</MndtId>
            <DtOfSgntr>${sepaXmlEscape(unterschriftsDatum)}</DtOfSgntr>
          </MndtRltdInf>
        </DrctDbtTx>
        <DbtrAgt>${dbtrAgtXml}</DbtrAgt>
        <Dbtr><Nm>${sepaXmlEscape(schuldnerName)}</Nm>${dbtrAdr.xml}</Dbtr>
        <DbtrAcct><Id><IBAN>${sepaXmlEscape(schuldnerIban)}</IBAN></Id></DbtrAcct>${rmtInfXml}
      </DrctDbtTxInf>
    </PmtInf>
  </CstmrDrctDbtInitn>
</Document>`;

  return {
    ok: true,
    istSynthetischeVorschau: true,
    schemaVersion,
    ...(ist08 ? {} : { migrationsHinweis: PAIN008_MIGRATION_HINWEIS }),
    buchungAktiv: buchungAktiv(),
    liveZahlungFreigegeben: liveZahlungFreigegeben(),
    autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
    betragIso,
    xml,
  };
}

export const SEPA_BATCH_MAX_TRANSAKTIONEN = 500;
const PAIN008_NS_2009 = "urn:iso:std:iso:20022:tech:xsd:pain.008.001.02";
const PAIN008_NS_2019 = "urn:iso:std:iso:20022:tech:xsd:pain.008.001.08";
const PAIN008_MIGRATION_HINWEIS = "Hinweis DFÜ/EPC: pain.008.001.02 (ISO 20022 / 2009) ist als Strukturvorschau gültig; für künftige Live-PSP-Adapter Migration auf pain.008.001.08 (strukturierte/hybride Adressen) einplanen.";

/**
 * Erzeugt eine rein lokale, synthetische ISO-20022-`pain.008.001.02`-Sammelvorschau
 * (mehrere Transaktionen mit exakter Integer-Cent-Prüfsumme `CtrlSum` und `NbOfTxs`).
 * Strikt fail-closed:
 *   - `nurSynthetischeVorschau: true` Pflicht und `LIVE_ZAHLUNG_FREIGEGEBEN === false`.
 *   - Nur synthetische Test-IBANs und synthetische Test-Gläubiger-IDs.
 *   - Eindeutige `endeZuEndeId` je Transaktion innerhalb des Batches.
 * @param {any} eingabe
 */
export function sepaPain008BatchVorschauXml(eingabe) {
  const err = eingabePruefen(eingabe);
  if (err) return err;

  if (eingabe.nurSynthetischeVorschau !== true || liveZahlungFreigegeben() !== false) {
    return fehler(
      SEPA_FEHLERCODES.LIVE_GESPERRT,
      "SEPA-Batch-XML-Erzeugung ist ausschließlich als synthetische Vorschau zulässig (LIVE_ZAHLUNG_FREIGEGEBEN = false).",
    );
  }
  const schemaVersion = eingabe.schemaVersion === undefined ? "pain.008.001.02" : eingabe.schemaVersion;
  if (!SEPA_UNTERSTUETZTE_SCHEMAVERSIONEN.includes(schemaVersion)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "schemaVersion muss pain.008.001.02 oder pain.008.001.08 sein.");
  }
  const ist08 = schemaVersion === "pain.008.001.08";
  const bicTag = ist08 ? "BICFI" : "BIC";
  const docNs = ist08 ? PAIN008_NS_2019 : PAIN008_NS_2009;
  const cdtrAdr = ist08 ? pstlAdrXmlBauen(eingabe.glaeubigerAdresse, "glaeubigerAdresse") : { ok: true, xml: "" };
  if (!cdtrAdr.ok) return cdtrAdr.fehlerObj;

  const nachrichtenIdPruef = mandatsReferenzPruefen(eingabe.nachrichtenId);
  if (!nachrichtenIdPruef.ok) return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "nachrichtenId ist ungültig.");
  const zahlungsInfoIdPruef = mandatsReferenzPruefen(eingabe.zahlungsInfoId);
  if (!zahlungsInfoIdPruef.ok) return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "zahlungsInfoId ist ungültig.");

  if (typeof eingabe.erstellungsZeitIso !== "string" || Number.isNaN(Date.parse(eingabe.erstellungsZeitIso))) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "erstellungsZeitIso ist ungültig.");
  }
  const zeitMatch = ISO_ZEIT_RE.exec(eingabe.erstellungsZeitIso);
  if (!zeitMatch || !datumGueltig(zeitMatch[1])) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "erstellungsZeitIso muss ein gültiger ISO-8601-Zeitstempel sein.");
  }
  const erstellungsDatum = zeitMatch[1];
  const faelligkeitsDatum = eingabe.faelligkeitsDatum;
  if (!datumGueltig(faelligkeitsDatum) || erstellungsDatum > faelligkeitsDatum) {
    return fehler(SEPA_FEHLERCODES.DATUM_MONOTONIE_VERLETZT, "erstellungsDatum <= faelligkeitsDatum verletzt oder Datum ungültig.");
  }

  const schema = eingabe.schema === undefined ? "CORE" : eingabe.schema;
  if (!SEPA_SCHEMAS.includes(schema)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültiges SEPA-Schema.");
  }
  if (eingabe.sequenzTyp !== undefined && eingabe.sequenztyp !== undefined && eingabe.sequenzTyp !== eingabe.sequenztyp) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "sequenzTyp und sequenztyp widersprechen sich.");
  }
  const sequenzRohBatch = eingabe.sequenzTyp !== undefined ? eingabe.sequenzTyp : eingabe.sequenztyp;
  const sequenzTyp = sequenzRohBatch === undefined ? "RCUR" : sequenzRohBatch;
  if (!SEPA_SEQUENZTYPEN.includes(sequenzTyp)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültiger SEPA-Sequenztyp.");
  }
  if (eingabe.waehrung !== undefined && eingabe.waehrung !== "EUR") {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Nur EUR wird unterstützt.");
  }

  const glaeubigerName = textSauber(eingabe.glaeubigerName, 70);
  if (!glaeubigerName || ibanMusterEnthalten(glaeubigerName)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "glaeubigerName ist ungültig oder enthält eine Klartext-IBAN.");
  }
  const glaeubigerIban = ibanNormalisieren(eingabe.glaeubigerIban);
  if (!glaeubigerIban) {
    return fehler(SEPA_FEHLERCODES.IBAN_UNGUELTIG, "glaeubigerIban ist ungültig.");
  }
  if (!SYNTHETISCHE_TEST_IBAN_SET.has(glaeubigerIban)) {
    return fehler(SEPA_FEHLERCODES.ECHTE_BANKDATEN_GESPERRT, "Für die Vorschau sind ausschließlich synthetische Test-IBANs zulässig.");
  }
  const glaeubigerBic = bicNormalisieren(eingabe.glaeubigerBic);
  if (!glaeubigerBic) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "glaeubigerBic ist ungültig.");
  }
  const glaeubigerId = glaeubigerIdNormalisieren(eingabe.glaeubigerId);
  if (!glaeubigerId) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "glaeubigerId ist ungültig.");
  }
  if (!SYNTHETISCHE_TEST_GLAEUBIGER_ID_SET.has(glaeubigerId)) {
    return fehler(SEPA_FEHLERCODES.ECHTE_BANKDATEN_GESPERRT, "Für die Vorschau sind ausschließlich synthetische Test-Gläubiger-IDs zulässig.");
  }

  const transaktionen = eingabe.transaktionen;
  if (!Array.isArray(transaktionen) || transaktionen.length === 0 || transaktionen.length > SEPA_BATCH_MAX_TRANSAKTIONEN) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, `transaktionen muss eine Liste mit 1..${SEPA_BATCH_MAX_TRANSAKTIONEN} Einträgen sein.`);
  }

  const geseheneE2e = new Set();
  let summeCentBig = 0n;
  const txBloecke = [];

  for (let i = 0; i < transaktionen.length; i++) {
    const tx = transaktionen[i];
    const txErr = eingabePruefen(tx);
    if (txErr) return txErr;

    const e2ePruef = mandatsReferenzPruefen(tx.endeZuEndeId);
    if (!e2ePruef.ok) return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, `transaktionen[${i}].endeZuEndeId ist ungültig.`);
    const e2eKey = e2ePruef.mandatReferenz.toLowerCase();
    if (geseheneE2e.has(e2eKey)) {
      return fehler(SEPA_FEHLERCODES.IDEMPOTENZ_KONFLIKT, `transaktionen[${i}].endeZuEndeId ist im Batch doppelt vergeben.`);
    }
    geseheneE2e.add(e2eKey);

    const mandatRefPruef = mandatsReferenzPruefen(tx.mandatReferenz);
    if (!mandatRefPruef.ok) return mandatRefPruef;

    if (!datumGueltig(tx.unterschriftsDatum)) {
      return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, `transaktionen[${i}].unterschriftsDatum muss JJJJ-MM-TT sein.`);
    }
    if (tx.unterschriftsDatum > erstellungsDatum) {
      return fehler(SEPA_FEHLERCODES.DATUM_MONOTONIE_VERLETZT, `transaktionen[${i}]: unterschriftsDatum <= erstellungsDatum verletzt.`);
    }
    if (mandatInaktivAbgelaufen(tx.unterschriftsDatum, faelligkeitsDatum)) {
      return fehler(SEPA_FEHLERCODES.MANDAT_NICHT_AKTIV, `transaktionen[${i}]: Mandat ist zum Fälligkeitsdatum nach 36 Monaten abgelaufen.`);
    }
    if (!betragCentPositivGueltig(tx.betragCent)) {
      return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, `transaktionen[${i}].betragCent muss eine positive ganze Zahl (Cent) sein.`);
    }

    const schuldnerName = textSauber(tx.schuldnerName, 70);
    const verwendungszweck = textSauber(tx.verwendungszweck ?? "", 140, true);
    if (!schuldnerName || verwendungszweck === null
      || ibanMusterEnthalten(schuldnerName) || ibanMusterEnthalten(verwendungszweck)) {
      return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, `transaktionen[${i}]: Namen oder Verwendungszweck sind ungültig oder enthalten eine Klartext-IBAN.`);
    }

    const schuldnerIban = ibanNormalisieren(tx.schuldnerIban);
    if (!schuldnerIban) {
      return fehler(SEPA_FEHLERCODES.IBAN_UNGUELTIG, `transaktionen[${i}].schuldnerIban ist ungültig.`);
    }
    if (!SYNTHETISCHE_TEST_IBAN_SET.has(schuldnerIban)) {
      return fehler(SEPA_FEHLERCODES.ECHTE_BANKDATEN_GESPERRT, `transaktionen[${i}]: Für die Vorschau sind ausschließlich synthetische Test-IBANs zulässig.`);
    }

    let schuldnerBic = null;
    if (tx.schuldnerBic !== undefined && tx.schuldnerBic !== null && String(tx.schuldnerBic).trim() !== "") {
      schuldnerBic = bicNormalisieren(tx.schuldnerBic);
      if (!schuldnerBic) {
        return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, `transaktionen[${i}].schuldnerBic ist ungültig.`);
      }
    }

    const dbtrAdr = ist08 ? pstlAdrXmlBauen(tx.schuldnerAdresse, `transaktionen[${i}].schuldnerAdresse`) : { ok: true, xml: "" };
    if (!dbtrAdr.ok) return dbtrAdr.fehlerObj;
    summeCentBig += BigInt(tx.betragCent);
    const txBetragIso = centZuIsoBetrag(tx.betragCent);
    const dbtrAgtXml = schuldnerBic
      ? `<FinInstnId><${bicTag}>${sepaXmlEscape(schuldnerBic)}</${bicTag}></FinInstnId>`
      : `<FinInstnId><Othr><Id>NOTPROVIDED</Id></Othr></FinInstnId>`;
    const rmtInfXml = verwendungszweck
      ? `\n        <RmtInf><Ustrd>${sepaXmlEscape(verwendungszweck)}</Ustrd></RmtInf>`
      : "";

    txBloecke.push(`      <DrctDbtTxInf>
        <PmtId><EndToEndId>${sepaXmlEscape(e2ePruef.mandatReferenz)}</EndToEndId></PmtId>
        <InstdAmt Ccy="EUR">${txBetragIso}</InstdAmt>
        <DrctDbtTx>
          <MndtRltdInf>
            <MndtId>${sepaXmlEscape(mandatRefPruef.mandatReferenz)}</MndtId>
            <DtOfSgntr>${sepaXmlEscape(tx.unterschriftsDatum)}</DtOfSgntr>
          </MndtRltdInf>
        </DrctDbtTx>
        <DbtrAgt>${dbtrAgtXml}</DbtrAgt>
        <Dbtr><Nm>${sepaXmlEscape(schuldnerName)}</Nm>${dbtrAdr.xml}</Dbtr>
        <DbtrAcct><Id><IBAN>${sepaXmlEscape(schuldnerIban)}</IBAN></Id></DbtrAcct>${rmtInfXml}
      </DrctDbtTxInf>`);
  }

  if (summeCentBig > BigInt(Number.MAX_SAFE_INTEGER)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Batch-Summe überschreitet den sicheren Wertebereich.");
  }
  const ctrlSumCent = Number(summeCentBig);
  const betragIso = centZuIsoBetrag(ctrlSumCent);
  const anzahl = txBloecke.length;

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!-- SYNTHETISCHE VORSCHAU - KEIN ZAHLUNGSAUFTRAG - LIVE_ZAHLUNG_FREIGEGEBEN=false -->
<Document xmlns="${docNs}">
  <CstmrDrctDbtInitn>
    <GrpHdr>
      <MsgId>${sepaXmlEscape(nachrichtenIdPruef.mandatReferenz)}</MsgId>
      <CreDtTm>${sepaXmlEscape(eingabe.erstellungsZeitIso)}</CreDtTm>
      <NbOfTxs>${anzahl}</NbOfTxs>
      <CtrlSum>${betragIso}</CtrlSum>
      <InitgPty><Nm>${sepaXmlEscape(glaeubigerName)}</Nm></InitgPty>
    </GrpHdr>
    <PmtInf>
      <PmtInfId>${sepaXmlEscape(zahlungsInfoIdPruef.mandatReferenz)}</PmtInfId>
      <PmtMtd>DD</PmtMtd>
      <NbOfTxs>${anzahl}</NbOfTxs>
      <CtrlSum>${betragIso}</CtrlSum>
      <PmtTpInf>
        <SvcLvl><Cd>SEPA</Cd></SvcLvl>
        <LclInstrm><Cd>${sepaXmlEscape(schema)}</Cd></LclInstrm>
        <SeqTp>${sepaXmlEscape(sequenzTyp)}</SeqTp>
      </PmtTpInf>
      <ReqdColltnDt>${sepaXmlEscape(faelligkeitsDatum)}</ReqdColltnDt>
      <Cdtr><Nm>${sepaXmlEscape(glaeubigerName)}</Nm>${cdtrAdr.xml}</Cdtr>
      <CdtrAcct><Id><IBAN>${sepaXmlEscape(glaeubigerIban)}</IBAN></Id></CdtrAcct>
      <CdtrAgt><FinInstnId><${bicTag}>${sepaXmlEscape(glaeubigerBic)}</${bicTag}></FinInstnId></CdtrAgt>
      <ChrgBr>SLEV</ChrgBr>
      <CdtrSchmeId>
        <Id><PrvtId><Othr><Id>${sepaXmlEscape(glaeubigerId)}</Id><SchmeNm><Prtry>SEPA</Prtry></SchmeNm></Othr></PrvtId></Id>
      </CdtrSchmeId>
${txBloecke.join("\n")}
    </PmtInf>
  </CstmrDrctDbtInitn>
</Document>`;

  return {
    ok: true,
    istSynthetischeVorschau: true,
    schemaVersion,
    ...(ist08 ? {} : { migrationsHinweis: PAIN008_MIGRATION_HINWEIS }),
    buchungAktiv: buchungAktiv(),
    liveZahlungFreigegeben: liveZahlungFreigegeben(),
    autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
    anzahl,
    ctrlSumCent,
    betragIso,
    xml,
  };
}

const SEPA_XML_MAX_BYTES = 5 * 1024 * 1024; // 5 MiB Schutzgrenze vor Regex-/matchAll-Verarbeitung

function isoBetragZuCentBigInt(roh) {
  if (typeof roh !== "string" || !/^\d{1,12}\.\d{2}$/.test(roh)) return null;
  const [e, c] = roh.split(".");
  return BigInt(e) * 100n + BigInt(c);
}

function xmlOhneRandKommentare(xml) {
  let start = xml.startsWith("\uFEFF") ? 1 : 0;
  const len = xml.length;
  while (start < len && /\s/.test(xml[start])) start++;
  if (xml.startsWith("<?xml", start) && (start + 5 === len || /[\s?]/.test(xml[start + 5]))) {
    const ende = xml.indexOf("?>", start + 5);
    if (ende !== -1) start = ende + 2;
  }
  while (start < len) {
    while (start < len && /\s/.test(xml[start])) start++;
    if (xml.startsWith("<!--", start)) {
      const ende = xml.indexOf("-->", start + 4);
      if (ende === -1) break;
      start = ende + 3;
    } else {
      break;
    }
  }
  let end = len;
  while (end > start) {
    while (end > start && /\s/.test(xml[end - 1])) end--;
    if (end - start >= 3 && xml.slice(end - 3, end) === "-->") {
      const komStart = xml.lastIndexOf("<!--", end - 3);
      if (komStart < start) break;
      end = komStart;
    } else {
      break;
    }
  }
  return xml.slice(start, end);
}

/**
 * Reine Struktur- und Prüfsummenprüfung für ISO-20022-SEPA-Lastschrift-XML
 * (`pain.008.001.02` und `pain.008.001.08`). Verhindert XXE-Konstrukte und prüft
 * `NbOfTxs`, `CtrlSum`, Pflichtknoten, Datum/IBAN sowie `Ccy="EUR"`.
 * @param {unknown} xml
 */
export function sepaPain008StrukturPruefen(xml) {
  const maengel = [];
  const hinweise = [];
  if (typeof xml !== "string" || xml.trim() === "") {
    return { ok: false, schemaVersion: null, anzahl: 0, ctrlSumCent: null, maengel: ["XML fehlt oder ist leer."], hinweise };
  }
  if (xml.length > SEPA_XML_MAX_BYTES || Buffer.byteLength(xml, "utf8") > SEPA_XML_MAX_BYTES) {
    return {
      ok: false,
      schemaVersion: null,
      anzahl: 0,
      ctrlSumCent: null,
      maengel: ["XML überschreitet die zulässige Maximalgröße von 5 MB."],
      hinweise,
    };
  }
  if (XML10_VERBOTEN_TEST_RE.test(xml)) {
    maengel.push("XML enthält unzulässige XML-1.0-Steuerzeichen oder Surrogate.");
  }
  if (/<!(?:DOCTYPE|ENTITY|ATTLIST|ELEMENT|NOTATION)\b|<\?xml-stylesheet\b/i.test(xml)) {
    maengel.push("Unzulässige DTD-/ENTITY-/Stylesheet-Deklaration im XML (XXE-Schutz).");
  }

  const ohneRand = xmlOhneRandKommentare(xml);
  const docOpenMatch = /^<Document(?:\s([^>]*))?>/.exec(ohneRand);
  let docContent = "";
  let schemaVersion = null;
  if (!docOpenMatch) {
    maengel.push("Wurzelknoten <Document> fehlt oder ist ungültig.");
  } else {
    const docAttrs = docOpenMatch[1] ?? "";
    const xmlnsMatches = [...docAttrs.matchAll(/(?:^|\s)xmlns\s*=\s*(?:"([^"]*)"|'([^']*)')/g)];
    if (xmlnsMatches.length !== 1) {
      maengel.push("Ungültiger oder fehlender pain.008-Namespace am Document-Wurzelknoten.");
    } else {
      const ns = xmlnsMatches[0][1] ?? xmlnsMatches[0][2];
      if (ns === PAIN008_NS_2009) {
        schemaVersion = "pain.008.001.02";
        hinweise.push(PAIN008_MIGRATION_HINWEIS);
      } else if (ns === PAIN008_NS_2019) {
        schemaVersion = "pain.008.001.08";
      } else {
        maengel.push("Ungültiger oder fehlender pain.008-Namespace am Document-Wurzelknoten.");
      }
    }
    if (!ohneRand.endsWith("</Document>")) {
      maengel.push("Schließendes </Document>-Element fehlt oder ist ungültig.");
    } else {
      docContent = ohneRand.slice(docOpenMatch[0].length, -"</Document>".length);
      if (/<\/?Document[\s>]/i.test(docContent)) {
        maengel.push("Genau ein Document-Wurzelknoten erforderlich.");
      }
    }
  }

  const grpMatches = [...docContent.matchAll(/<GrpHdr>([\s\S]*?)<\/GrpHdr>/g)];
  const pmtMatches = [...docContent.matchAll(/<PmtInf>([\s\S]*?)<\/PmtInf>/g)];
  if (grpMatches.length !== 1) maengel.push("Genau ein GrpHdr-Block erforderlich.");
  if (pmtMatches.length !== 1) maengel.push("Genau ein PmtInf-Block erforderlich.");

  const grp = grpMatches.length === 1 ? grpMatches[0][1] : "";
  const pmt = pmtMatches.length === 1 ? pmtMatches[0][1] : "";

  /** @type {Array<[string, RegExp]>} */
  const grpFelder = [
    ["GrpHdr/MsgId", /<MsgId>([^<]*)<\/MsgId>/g],
    ["GrpHdr/InitgPty/Nm", /<InitgPty>\s*<Nm>([^<]*)<\/Nm>/g],
  ];
  for (const [label, re] of grpFelder) {
    const hits = [...grp.matchAll(re)];
    if (hits.some((h) => h[1].trim() === "")) {
      maengel.push(`${label} darf nicht leer oder nur Leerzeichen sein.`);
    }
  }
  /** @type {Array<[string, RegExp]>} */
  const pmtFelder = [
    ["PmtInf/PmtInfId", /<PmtInfId>([^<]*)<\/PmtInfId>/g],
    ["PmtInf/Cdtr/Nm", /<Cdtr>\s*<Nm>([^<]*)<\/Nm>/g],
  ];
  for (const [label, re] of pmtFelder) {
    const hits = [...pmt.matchAll(re)];
    if (hits.some((h) => h[1].trim() === "")) {
      maengel.push(`${label} darf nicht leer oder nur Leerzeichen sein.`);
    }
  }

  const grpNbMatches = [...grp.matchAll(/<NbOfTxs>([^<]*)<\/NbOfTxs>/g)];
  const grpSumMatches = [...grp.matchAll(/<CtrlSum>([^<]*)<\/CtrlSum>/g)];
  const pmtNbMatches = [...pmt.matchAll(/<NbOfTxs>([^<]*)<\/NbOfTxs>/g)];
  const pmtSumMatches = [...pmt.matchAll(/<CtrlSum>([^<]*)<\/CtrlSum>/g)];

  if (grpNbMatches.length !== 1) maengel.push("GrpHdr muss genau ein NbOfTxs-Element enthalten.");
  if (grpSumMatches.length !== 1) maengel.push("GrpHdr muss genau ein CtrlSum-Element enthalten.");
  if (pmtNbMatches.length !== 1) maengel.push("PmtInf muss genau ein NbOfTxs-Element enthalten.");
  if (pmtSumMatches.length !== 1) maengel.push("PmtInf muss genau ein CtrlSum-Element enthalten.");

  const grpNbStr = grpNbMatches.length === 1 ? grpNbMatches[0][1] : null;
  const grpNb = grpNbStr !== null && /^(?:0|[1-9]\d*)$/.test(grpNbStr) ? BigInt(grpNbStr) : null;
  const grpSum = grpSumMatches.length === 1 ? isoBetragZuCentBigInt(grpSumMatches[0][1]) : null;
  const pmtNbStr = pmtNbMatches.length === 1 ? pmtNbMatches[0][1] : null;
  const pmtNb = pmtNbStr !== null && /^(?:0|[1-9]\d*)$/.test(pmtNbStr) ? BigInt(pmtNbStr) : null;
  const pmtSum = pmtSumMatches.length === 1 ? isoBetragZuCentBigInt(pmtSumMatches[0][1]) : null;

  const txMatches = [...pmt.matchAll(/<DrctDbtTxInf>([\s\S]*?)<\/DrctDbtTxInf>/g)];
  const anzahl = txMatches.length;
  const anzahlBig = BigInt(anzahl);

  if (anzahl === 0) maengel.push("Keine DrctDbtTxInf-Transaktionen vorhanden.");
  if (grpNbMatches.length === 1 && (grpNb === null || grpNb !== anzahlBig)) {
    maengel.push("GrpHdr/NbOfTxs stimmt nicht mit der Transaktionsanzahl überein.");
  }
  if (pmtNbMatches.length === 1 && (pmtNb === null || pmtNb !== anzahlBig)) {
    maengel.push("PmtInf/NbOfTxs stimmt nicht mit der Transaktionsanzahl überein.");
  }

  if (!/<PmtMtd>DD<\/PmtMtd>/.test(pmt)) maengel.push("PmtMtd muss DD sein.");
  if (!/<SvcLvl>\s*<Cd>SEPA<\/Cd>\s*<\/SvcLvl>/.test(pmt)) maengel.push("SvcLvl/Cd muss SEPA sein.");
  if (!/<ChrgBr>SLEV<\/ChrgBr>/.test(pmt)) maengel.push("ChrgBr muss SLEV sein.");
  const lclCd = /<LclInstrm>\s*<Cd>([^<]+)<\/Cd>\s*<\/LclInstrm>/.exec(pmt)?.[1];
  if (!SEPA_SCHEMAS.includes(lclCd)) maengel.push("LclInstrm/Cd muss CORE oder B2B sein.");
  const seqCd = /<SeqTp>([^<]+)<\/SeqTp>/.exec(pmt)?.[1];
  if (!SEPA_SEQUENZTYPEN.includes(seqCd)) maengel.push("SeqTp muss FRST, RCUR, OOFF oder FNAL sein.");

  let txSumCent = 0n;
  const geseheneE2e = new Set();
  for (let i = 0; i < txMatches.length; i++) {
    const tx = txMatches[i][1];
    const amtMatches = [...tx.matchAll(/<InstdAmt Ccy="EUR">([^<]*)<\/InstdAmt>/g)];
    const amt = amtMatches.length === 1 ? isoBetragZuCentBigInt(amtMatches[0][1]) : null;
    if (amt === null || amt <= 0n) {
      maengel.push(`DrctDbtTxInf[${i}]: InstdAmt mit Ccy="EUR" fehlt oder ist ungültig.`);
    } else {
      txSumCent += amt;
    }

    const e2eMatches = [...tx.matchAll(/<EndToEndId>([^<]*)<\/EndToEndId>/g)];
    const e2eId = e2eMatches.length === 1 ? e2eMatches[0][1].trim() : "";
    const e2eKey = e2eId.toLowerCase();
    if (!e2eId) {
      maengel.push(`DrctDbtTxInf[${i}]: Pflichtfeld EndToEndId fehlt oder ist ungültig.`);
    } else if (geseheneE2e.has(e2eKey)) {
      maengel.push(`DrctDbtTxInf[${i}]: Doppelte EndToEndId gefunden.`);
    } else {
      geseheneE2e.add(e2eKey);
    }

    const mndtMatches = [...tx.matchAll(/<MndtId>([^<]*)<\/MndtId>/g)];
    if (mndtMatches.length !== 1 || !mandatsReferenzPruefen(sepaXmlUnescape(mndtMatches[0][1])).ok) {
      maengel.push(`DrctDbtTxInf[${i}]: Pflichtfeld MndtId fehlt oder ist ungültig.`);
    }

    const dtMatches = [...tx.matchAll(/<DtOfSgntr>([^<]*)<\/DtOfSgntr>/g)];
    if (dtMatches.length !== 1 || !datumGueltig(dtMatches[0][1])) {
      maengel.push(`DrctDbtTxInf[${i}]: Pflichtfeld DtOfSgntr fehlt oder ist kein gültiges Kalenderdatum.`);
    }

    const dbtrMatches = [...tx.matchAll(/<Dbtr>([\s\S]*?)<\/Dbtr>/g)];
    const dbtrNmMatch = dbtrMatches.length === 1
      ? /^\s*<Nm>([^<]+)<\/Nm>\s*(?:<PstlAdr>[\s\S]*?<\/PstlAdr>\s*)?$/.exec(dbtrMatches[0][1])
      : null;
    if (!dbtrNmMatch || dbtrNmMatch[1].trim() === "") {
      maengel.push(`DrctDbtTxInf[${i}]: Pflichtfeld Dbtr/Nm fehlt oder ist ungültig.`);
    }

    const ibanMatches = [...tx.matchAll(/<DbtrAcct>\s*<Id>\s*<IBAN>([^<]*)<\/IBAN>\s*<\/Id>\s*<\/DbtrAcct>/g)];
    const ibanRoh = ibanMatches.length === 1 ? ibanMatches[0][1] : "";
    if (!/^[A-Z0-9]+$/.test(ibanRoh) || !ibanNormalisieren(ibanRoh)) {
      maengel.push(`DrctDbtTxInf[${i}]: Pflichtfeld DbtrAcct/IBAN fehlt oder ist ungültig.`);
    }
  }

  if (grpSumMatches.length === 1 && (grpSum === null || grpSum !== txSumCent)) {
    maengel.push("GrpHdr/CtrlSum stimmt nicht mit der Summe der InstdAmt-Beträge überein.");
  }
  if (pmtSumMatches.length === 1 && (pmtSum === null || pmtSum !== txSumCent)) {
    maengel.push("PmtInf/CtrlSum stimmt nicht mit der Summe der InstdAmt-Beträge überein.");
  }
  if (txSumCent > BigInt(Number.MAX_SAFE_INTEGER)) {
    maengel.push("Gesamtsumme der InstdAmt-Beträge überschreitet den sicheren Wertebereich.");
  }

  return {
    ok: maengel.length === 0,
    schemaVersion,
    anzahl,
    ctrlSumCent: maengel.length === 0 ? Number(txSumCent) : null,
    maengel,
    hinweise,
  };
}

/* ==========================================================================
   W08-SEPA — VOLLSTÄNDIGE `pain.008.001.08`-SAMMELEINZUG-ENGINE (INAKTIV)

   Baut produktionsfertig (für Live-Versand strikt gesperrt!) auf den
   bestehenden Vorschau- und Validierungsbausteinen auf:
     - `LIVE_ZAHLUNG_FREIGEGEBEN = false` & `SEPA_AUTO_EINZUG_ERLAUBT = false`
       bleiben unveränderlich geschlossen; `modus: "produktiv"` scheitert stets
       fail-closed mit `LIVE_GESPERRT`.
     - Keine Annahmen über bestätigte Hausbank-Obergrenzen: Standard-Limits
       tragen immer `unbestaetigt: true`.
     - Exakte `BigInt`-Cent-Arithmetik (0 Rundungs-/Float-Drift).
     - Strikte CORE-/B2B-Trennung: niemals gemischt in einem `PmtInf` oder
       einer Datei.
     - Persistenter Duplikat-Einzugsschutz (`einzugSchluesselErzeugen` +
       optionaler injizierter Speicher).
   ========================================================================== */

export const SEPA_MODI = Object.freeze(["vorschau", "synthetisch", "produktiv"]);
export const SEPA_END_TO_END_MAX_LAENGE = 35;
export const SEPA_SAMMEL_MAX_POSITIONEN = 10_000;
export const SEPA_BANK_LIMITS_STANDARD = Object.freeze({
  maxTransaktionenJeDatei: 500,
  maxBetragCentJeDatei: 100_000_000, // 1.000.000,00 EUR (unbestätigter Platzhalter)
  unbestaetigt: true,
  hinweis: "Konfigurierbare Standard-Obergrenzen sind unbestätigte Platzhalterwerte; vor Produktivbetrieb durch verbindliche Hausbank-/EBICS-Limits ersetzen.",
});

export const SEPA_LEAD_TIME_TARGET2_STANDARD = Object.freeze({
  CORE: Object.freeze({ FRST: 1, RCUR: 1, OOFF: 1, FNAL: 1 }),
  B2B: Object.freeze({ FRST: 1, RCUR: 1, OOFF: 1, FNAL: 1 }),
});

const E2E_CHAR_SANITIZE_RE = /[^A-Za-z0-9+?:().,-]/g;
const E2E_GUELTIG_RE = /^[A-Za-z0-9+?:().,/-]{1,35}$/;
const GLAEUBIGER_ID_ISO_RE = /^[A-Z]{2}(\d{2})[A-Z0-9]{3}[A-Za-z0-9]{1,28}$/;

function sicherMetadatenFeld(wert, max = 120) {
  const sauber = textSauber(wert, max);
  if (!sauber || ibanMusterEnthalten(sauber)) return null;
  const bereinigt = auditDetailsBereinigen(sauber);
  if (typeof bereinigt !== "string" || bereinigt !== sauber) return null;
  return sauber;
}

function rechnungsVersuchSchluessel(mandantId, rechnungsNummer, versuch) {
  const hash = stabileSignatur({
    typ: "sepa-rechnung-dedup/v1",
    mandantId,
    rechnungsNummer,
    versuch,
  });
  return `rechn_${hash.slice(0, 32)}`;
}

/* ---------- TARGET2-Bankarbeitstage (rein UTC, ohne Lokalzeit-Drift) ---------- */

function ostersonntagUtc(jahr) {
  // Anonymer Gregorianischer Algorithmus (Meeus/Jones/Butcher) — rein UTC.
  const a = jahr % 19;
  const b = Math.floor(jahr / 100);
  const c = jahr % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const monat = Math.floor((h + l - 7 * m + 114) / 31);
  const tag = ((h + l - 7 * m + 114) % 31) + 1;
  return utcMsZuDatum(Date.UTC(jahr, monat - 1, tag));
}

function target2FeiertageFuerJahr(jahr) {
  const ostern = ostersonntagUtc(jahr);
  return new Set([
    `${jahr}-01-01`, // Neujahr
    tageAddieren(ostern, -2), // Karfreitag
    tageAddieren(ostern, 1), // Ostermontag
    `${jahr}-05-01`, // Tag der Arbeit
    `${jahr}-12-25`, // 1. Weihnachtstag
    `${jahr}-12-26`, // 2. Weihnachtstag
  ]);
}

const TARGET2_CACHE = new Map();

function istTarget2Feiertag(datum) {
  const jahr = Number(datum.slice(0, 4));
  let set = TARGET2_CACHE.get(jahr);
  if (!set) {
    set = target2FeiertageFuerJahr(jahr);
    if (TARGET2_CACHE.size > 64) TARGET2_CACHE.clear();
    TARGET2_CACHE.set(jahr, set);
  }
  return set.has(datum);
}

/**
 * Prüft, ob ein Kalenderdatum (JJJJ-MM-TT) ein regulärer EZB-TARGET2-
 * Bankarbeitstag ist (kein Wochenende, kein TARGET2-Schließtag).
 * @param {unknown} datum
 * @returns {boolean}
 */
export function istTarget2Bankarbeitstag(datum) {
  if (!datumGueltig(datum)) return false;
  const wochentag = new Date(datumZuUtcMs(datum)).getUTCDay();
  if (wochentag === 0 || wochentag === 6) return false;
  return !istTarget2Feiertag(datum);
}

/**
 * Gibt `datum` zurück, sofern es ein TARGET2-Bankarbeitstag ist, sonst den
 * nächstfolgenden TARGET2-Bankarbeitstag.
 * @param {unknown} datum
 * @returns {string | null}
 */
export function naechsterTarget2Bankarbeitstag(datum) {
  if (!datumGueltig(datum)) return null;
  let aktuell = String(datum);
  for (let i = 0; i < 14; i++) {
    if (istTarget2Bankarbeitstag(aktuell)) return aktuell;
    aktuell = tageAddieren(aktuell, 1);
  }
  return null;
}

/**
 * Addiert `anzahl` (positiv, 0 oder negativ) TARGET2-Bankarbeitstage zu `datum`.
 * @param {unknown} datum
 * @param {number} anzahl
 * @returns {string | null}
 */
export function target2BankarbeitstageAddieren(datum, anzahl) {
  if (!datumGueltig(datum) || !Number.isInteger(anzahl) || Math.abs(anzahl) > 1000) return null;
  if (anzahl === 0) return String(datum);
  const schritt = anzahl > 0 ? 1 : -1;
  let verbleibend = Math.abs(anzahl);
  let aktuell = String(datum);
  for (let sicher = 0; sicher < 5000 && verbleibend > 0; sicher++) {
    aktuell = tageAddieren(aktuell, schritt);
    if (istTarget2Bankarbeitstag(aktuell)) verbleibend -= 1;
  }
  return verbleibend === 0 ? aktuell : null;
}

/**
 * Zählt die TARGET2-Bankarbeitstage zwischen `vonDatum` (exklusiv) und
 * `bisDatum` (inklusiv). Negativ, falls `bisDatum < vonDatum`.
 * @param {unknown} vonDatum
 * @param {unknown} bisDatum
 * @returns {number | null}
 */
export function target2BankarbeitstageZwischen(vonDatum, bisDatum) {
  if (!datumGueltig(vonDatum) || !datumGueltig(bisDatum)) return null;
  if (vonDatum === bisDatum) return 0;
  const vorwaerts = bisDatum > vonDatum;
  const start = vorwaerts ? vonDatum : bisDatum;
  const ende = vorwaerts ? bisDatum : vonDatum;
  const kalenderTage = tageZwischen(start, ende);
  if (kalenderTage > 5000) return null;
  let zaehler = 0;
  let aktuell = start;
  for (let i = 0; i < kalenderTage; i++) {
    aktuell = tageAddieren(aktuell, 1);
    if (istTarget2Bankarbeitstag(aktuell)) zaehler += 1;
  }
  return vorwaerts ? zaehler : -zaehler;
}

/* ---------- Gläubiger-ID, Vorankündigung, EndToEndId & Duplikatschutz ---------- */

/**
 * Prüft eine SEPA-Gläubiger-Identifikationsnummer (DE/EU-Format + EPC-MOD-97).
 * Im Modus `"vorschau"`/`"synthetisch"` sind ausschließlich synthetische
 * Test-Gläubiger-IDs zulässig.
 * @param {unknown} roh
 * @param {{ modus?: "vorschau" | "synthetisch" | "produktiv" }} [optionen]
 */
export function glaeubigerIdPruefen(roh, optionen = {}) {
  const modus = optionen && optionen.modus !== undefined ? optionen.modus : "vorschau";
  if (!SEPA_MODI.includes(modus)) {
    return fehler(SEPA_FEHLERCODES.MODUS_UNGUELTIG, `Unbekannter SEPA-Modus: ${String(modus)}.`);
  }
  if (typeof roh !== "string" || STEUERZEICHEN_RE.test(roh)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Gläubiger-ID fehlt oder enthält Steuerzeichen.");
  }
  const norm = glaeubigerIdNormalisieren(roh);
  if (!norm || !GLAEUBIGER_ID_ISO_RE.test(norm) || !glaeubigerIdGueltig(norm)) {
    return fehler(
      SEPA_FEHLERCODES.EINGABE_UNGUELTIG,
      "Gläubiger-ID entspricht nicht dem DE-/EU-SEPA-Format oder der MOD-97-Prüfsumme.",
    );
  }
  if (modus !== "produktiv" && !SYNTHETISCHE_TEST_GLAEUBIGER_ID_SET.has(norm)) {
    return fehler(
      SEPA_FEHLERCODES.ECHTE_BANKDATEN_GESPERRT,
      "Im Vorschau-/Synthetikmodus sind ausschließlich synthetische Test-Gläubiger-IDs zulässig.",
    );
  }
  return {
    ok: true,
    glaeubigerId: norm,
    land: norm.slice(0, 2),
    geschaeftsbereichscode: norm.slice(4, 7),
    istSynthetisch: SYNTHETISCHE_TEST_GLAEUBIGER_ID_SET.has(norm),
  };
}

/**
 * Prüft die SEPA-Pre-Notification-Frist (Standard 14 Kalendertage; COR1 nur
 * explizit für CORE ab 1 Kalendertag).
 * @param {any} eingabe
 */
export function vorankuendigungFristPruefen(eingabe) {
  return preNotificationBerechnen(eingabe);
}

/**
 * Erzeugt eine deterministische, eindeutige ISO-20022-`EndToEndId` je Rechnung
 * und Einzugsversuch (≤ 35 Zeichen, strikt zulässiger Zeichensatz, keine IBAN).
 * @param {{ rechnungsNummer: unknown, versuch?: number, praefix?: string }} eingabe
 */
export function sepaEndToEndIdErzeugen(eingabe) {
  const err = eingabePruefen(eingabe);
  if (err) return err;
  const rechnungsNummer = textSauber(eingabe.rechnungsNummer, 120);
  if (!rechnungsNummer || ibanMusterEnthalten(rechnungsNummer)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "rechnungsNummer fehlt, ist ungültig oder enthält eine Klartext-IBAN.");
  }
  const versuch = eingabe.versuch === undefined ? 1 : eingabe.versuch;
  if (!Number.isSafeInteger(versuch) || versuch < 1 || versuch > 999) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "versuch muss eine ganze Zahl zwischen 1 und 999 sein.");
  }
  const praefixRoh = eingabe.praefix === undefined ? "E2E" : eingabe.praefix;
  const praefixSauber = textSauber(praefixRoh, 8);
  if (!praefixSauber || !/^[A-Za-z0-9]+$/.test(praefixSauber)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "praefix muss 1..8 alphanumerische ASCII-Zeichen enthalten.");
  }
  const verlustfrei = rechnungsNummer.replace(E2E_CHAR_SANITIZE_RE, "-").replaceAll("/", "-");
  const veraendert = verlustfrei !== rechnungsNummer;
  const suffix = `V${versuch}`;
  let kandidat = `${praefixSauber}-${verlustfrei}-${suffix}`;
  if (veraendert || kandidat.length > SEPA_END_TO_END_MAX_LAENGE || ibanMusterEnthalten(kandidat)) {
    const hash = createHash("sha256")
      .update(`${praefixSauber}\u0000${rechnungsNummer}\u0000${versuch}`)
      .digest("hex")
      .slice(0, 10)
      .toUpperCase();
    const restMax = Math.max(0, SEPA_END_TO_END_MAX_LAENGE - praefixSauber.length - hash.length - suffix.length - 3);
    const kopf = verlustfrei.replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, restMax);
    kandidat = kopf ? `${praefixSauber}-${kopf}-${hash}-${suffix}` : `${praefixSauber}-${hash}-${suffix}`;
  }
  if (!E2E_GUELTIG_RE.test(kandidat) || kandidat.startsWith("/") || kandidat.endsWith("/") || kandidat.includes("//") || ibanMusterEnthalten(kandidat)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "EndToEndId konnte nicht sicher gebildet werden.");
  }
  return { ok: true, endToEndId: kandidat };
}

/**
 * Erzeugt einen deterministischen, PII-/IBAN-freien Deduplizierungsschlüssel
 * für Doppel-Einzugsschutz (`einzug_<32 hex>`).
 * @param {{ mandantId: unknown, mandatReferenz: unknown, rechnungsNummer: unknown, versuch?: number, faelligkeitsDatum?: unknown, betragCent?: number }} eingabe
 */
export function einzugSchluesselErzeugen(eingabe) {
  const err = eingabePruefen(eingabe);
  if (err) return err;
  const mandantId = textSauber(eingabe.mandantId, 120);
  if (!mandantId || ibanMusterEnthalten(mandantId)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "mandantId fehlt oder ist ungültig.");
  }
  const refPruef = mandatsReferenzPruefen(eingabe.mandatReferenz);
  if (!refPruef.ok) return refPruef;
  const rechnungsNummer = textSauber(eingabe.rechnungsNummer, 120);
  if (!rechnungsNummer || ibanMusterEnthalten(rechnungsNummer)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "rechnungsNummer fehlt oder ist ungültig.");
  }
  const versuch = eingabe.versuch === undefined ? 1 : eingabe.versuch;
  if (!Number.isSafeInteger(versuch) || versuch < 1 || versuch > 999) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "versuch muss eine ganze Zahl zwischen 1 und 999 sein.");
  }
  const hash = stabileSignatur({
    typ: "sepa-einzug-dedup/v1",
    mandantId,
    mandatReferenz: refPruef.mandatReferenz,
    rechnungsNummer,
    versuch,
  });
  return { ok: true, einzugSchluessel: `einzug_${hash.slice(0, 32)}` };
}

function dedupHat(speicher, schluessel) {
  if (!speicher) return false;
  if (typeof speicher.has === "function") return speicher.has(schluessel) === true;
  if (typeof speicher.get === "function") return speicher.get(schluessel) !== undefined;
  return false;
}

function dedupEintragen(speicher, schluessel, wert) {
  if (!speicher) return;
  if (typeof speicher.add === "function") {
    speicher.add(schluessel);
  } else if (typeof speicher.set === "function") {
    speicher.set(schluessel, wert);
  }
}

function bankLimitsNormalisieren(roh) {
  if (roh === undefined || roh === null) {
    return { ok: true, bankLimits: { ...SEPA_BANK_LIMITS_STANDARD } };
  }
  if (!istObjekt(roh)) {
    return { ok: false, fehlerObj: fehler(SEPA_FEHLERCODES.BANK_LIMIT_UNGUELTIG, "bankLimits muss ein Objekt sein.") };
  }
  if (hatVerbotenenSchluessel(roh)) {
    return { ok: false, fehlerObj: fehler(SEPA_FEHLERCODES.PROTOTYP_SCHLUESSEL, "Unzulässiger Schlüssel in bankLimits.") };
  }
  const maxTx = roh.maxTransaktionenJeDatei === undefined
    ? SEPA_BANK_LIMITS_STANDARD.maxTransaktionenJeDatei
    : roh.maxTransaktionenJeDatei;
  const maxBetrag = roh.maxBetragCentJeDatei === undefined
    ? SEPA_BANK_LIMITS_STANDARD.maxBetragCentJeDatei
    : roh.maxBetragCentJeDatei;
  if (typeof maxTx !== "number" || !Number.isSafeInteger(maxTx) || maxTx < 1 || maxTx > SEPA_SAMMEL_MAX_POSITIONEN) {
    return { ok: false, fehlerObj: fehler(SEPA_FEHLERCODES.BANK_LIMIT_UNGUELTIG, `maxTransaktionenJeDatei muss eine ganze Zahl zwischen 1 und ${SEPA_SAMMEL_MAX_POSITIONEN} sein.`) };
  }
  if (typeof maxBetrag !== "number" || !Number.isSafeInteger(maxBetrag) || maxBetrag < 1) {
    return { ok: false, fehlerObj: fehler(SEPA_FEHLERCODES.BANK_LIMIT_UNGUELTIG, "maxBetragCentJeDatei muss eine positive sichere ganze Zahl (Cent) sein.") };
  }
  const unbestaetigt = roh.unbestaetigt === undefined ? true : roh.unbestaetigt;
  if (typeof unbestaetigt !== "boolean") {
    return { ok: false, fehlerObj: fehler(SEPA_FEHLERCODES.BANK_LIMIT_UNGUELTIG, "bankLimits.unbestaetigt muss Boolean sein.") };
  }
  let referenz = null;
  if (roh.referenz !== undefined && roh.referenz !== null) {
    referenz = textSauber(roh.referenz, 120, true);
    if (referenz === null || ibanMusterEnthalten(referenz)) {
      return { ok: false, fehlerObj: fehler(SEPA_FEHLERCODES.BANK_LIMIT_UNGUELTIG, "bankLimits.referenz ist ungültig.") };
    }
  }
  return {
    ok: true,
    bankLimits: {
      maxTransaktionenJeDatei: maxTx,
      maxBetragCentJeDatei: maxBetrag,
      unbestaetigt,
      ...(referenz ? { referenz } : {}),
    },
  };
}

function positionBetragBerechnen(pos) {
  const hatBasis = pos.basisBetragCent !== undefined && pos.basisBetragCent !== null;
  const hatBetrag = pos.betragCent !== undefined && pos.betragCent !== null;
  if (!hatBasis && !hatBetrag) {
    return { ok: false, code: SEPA_FEHLERCODES.EINGABE_UNGUELTIG, grund: "betragCent oder basisBetragCent fehlt." };
  }
  if (hatBetrag && (typeof pos.betragCent !== "number" || !Number.isSafeInteger(pos.betragCent) || pos.betragCent > BETRAG_MAX_CENT)) {
    return { ok: false, code: SEPA_FEHLERCODES.EINGABE_UNGUELTIG, grund: "betragCent muss eine sichere ganze Zahl (Cent) sein." };
  }
  if (!hatBasis) {
    if (pos.rabattCent !== undefined || pos.rabattProzentBp !== undefined || pos.vertragsPreisAenderungCent !== undefined) {
      return { ok: false, code: SEPA_FEHLERCODES.EINGABE_UNGUELTIG, grund: "Rabatte oder Preisänderungen erfordern basisBetragCent." };
    }
    if (pos.betragCent <= 0) {
      return { ok: false, ausgeschlossen: true, code: SEPA_FEHLERCODES.BETRAG_NICHT_POSITIV, grund: "Rechnungsbetrag ist <= 0 Cent." };
    }
    return { ok: true, betragCent: pos.betragCent, basisBetragCent: pos.betragCent, rabattCentGesamt: 0, vertragsPreisAenderungCent: 0 };
  }

  if (typeof pos.basisBetragCent !== "number" || !Number.isSafeInteger(pos.basisBetragCent) || pos.basisBetragCent < 0 || pos.basisBetragCent > BETRAG_MAX_CENT) {
    return { ok: false, code: SEPA_FEHLERCODES.EINGABE_UNGUELTIG, grund: "basisBetragCent ist ungültig." };
  }
  const rabattCent = pos.rabattCent === undefined || pos.rabattCent === null ? 0 : pos.rabattCent;
  if (typeof rabattCent !== "number" || !Number.isSafeInteger(rabattCent) || rabattCent < 0 || rabattCent > BETRAG_MAX_CENT) {
    return { ok: false, code: SEPA_FEHLERCODES.EINGABE_UNGUELTIG, grund: "rabattCent ist ungültig." };
  }
  const rabattBp = pos.rabattProzentBp === undefined || pos.rabattProzentBp === null ? 0 : pos.rabattProzentBp;
  if (typeof rabattBp !== "number" || !Number.isSafeInteger(rabattBp) || rabattBp < 0 || rabattBp > 10_000) {
    return { ok: false, code: SEPA_FEHLERCODES.EINGABE_UNGUELTIG, grund: "rabattProzentBp muss zwischen 0 und 10000 Basispunkten liegen." };
  }
  const aenderung = pos.vertragsPreisAenderungCent === undefined || pos.vertragsPreisAenderungCent === null
    ? 0
    : pos.vertragsPreisAenderungCent;
  if (typeof aenderung !== "number" || !Number.isSafeInteger(aenderung) || Math.abs(aenderung) > BETRAG_MAX_CENT) {
    return { ok: false, code: SEPA_FEHLERCODES.EINGABE_UNGUELTIG, grund: "vertragsPreisAenderungCent ist ungültig." };
  }

  const basisBig = BigInt(pos.basisBetragCent);
  const nachPreisBig = basisBig + BigInt(aenderung);
  if (nachPreisBig < 0n) {
    return { ok: false, ausgeschlossen: true, code: SEPA_FEHLERCODES.BETRAG_NICHT_POSITIV, grund: "Betrag nach Preisänderung ist <= 0 Cent." };
  }
  // Prozentrabatt (Basispunkte) auf Basis+Preisänderung in exakter BigInt-Arithmetik (half-up).
  const prozentRabattBig = rabattBp > 0 ? (nachPreisBig * BigInt(rabattBp) + 5000n) / 10_000n : 0n;
  const rabattGesamtBig = prozentRabattBig + BigInt(rabattCent);
  const nettoBig = nachPreisBig - rabattGesamtBig;

  if (hatBetrag && BigInt(pos.betragCent) !== nettoBig) {
    return { ok: false, code: SEPA_FEHLERCODES.EINGABE_UNGUELTIG, grund: "betragCent weicht von basisBetragCent/Rabatt/Preisänderung ab." };
  }
  if (nettoBig <= 0n) {
    return { ok: false, ausgeschlossen: true, code: SEPA_FEHLERCODES.BETRAG_NICHT_POSITIV, grund: "Rechnungsbetrag nach Rabatt/Preisänderung ist <= 0 Cent." };
  }
  if (nettoBig > BigInt(BETRAG_MAX_CENT)) {
    return { ok: false, code: SEPA_FEHLERCODES.EINGABE_UNGUELTIG, grund: "Rechnungsbetrag überschreitet den zulässigen Höchstbetrag." };
  }
  return {
    ok: true,
    betragCent: Number(nettoBig),
    basisBetragCent: pos.basisBetragCent,
    rabattCentGesamt: Number(rabattGesamtBig),
    vertragsPreisAenderungCent: aenderung,
  };
}

/**
 * Teilt validierte SEPA-Positionen deterministisch in bankkonforme Teilaufträge
 * auf:
 *   - Strikt getrennte Dateien für `CORE` und `B2B` (niemals gemischt!).
 *   - Innerhalb einer Datei ein `PmtInf` je `(sequenzTyp, faelligkeitsDatum)`.
 *   - Harte Beachtung von `maxTransaktionenJeDatei` und `maxBetragCentJeDatei`
 *     (Standard: unbestätigte Platzhalter mit `unbestaetigt: true`).
 * @param {any[]} positionen
 * @param {any} [bankLimitsRoh]
 */
export function sepaSammelauftragAufteilen(positionen, bankLimitsRoh) {
  if (!Array.isArray(positionen)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "positionen muss eine Liste sein.");
  }
  if (positionen.length > SEPA_SAMMEL_MAX_POSITIONEN) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, `Maximal ${SEPA_SAMMEL_MAX_POSITIONEN} Positionen je Lauf zulässig.`);
  }
  const lim = bankLimitsNormalisieren(bankLimitsRoh);
  if (!lim.ok) return lim.fehlerObj;
  const { maxTransaktionenJeDatei, maxBetragCentJeDatei } = lim.bankLimits;

  if (positionen.length === 0) {
    return {
      ok: true,
      bankLimits: lim.bankLimits,
      gesamtAnzahl: 0,
      gesamtBetragCent: 0,
      gesamtBetragIso: "0.00",
      teile: [],
    };
  }

  /** @type {Map<string, any[]>} */
  const nachSchema = new Map();
  let gesamtBig = 0n;

  for (let i = 0; i < positionen.length; i++) {
    const p = positionen[i];
    if (!istObjekt(p) || hatVerbotenenSchluessel(p)) {
      return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, `positionen[${i}] ist ungültig.`);
    }
    if (!SEPA_SCHEMAS.includes(p.schema)) {
      return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, `positionen[${i}].schema muss CORE oder B2B sein.`);
    }
    if (!SEPA_SEQUENZTYPEN.includes(p.sequenzTyp)) {
      return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, `positionen[${i}].sequenzTyp ist ungültig.`);
    }
    if (!datumGueltig(p.faelligkeitsDatum)) {
      return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, `positionen[${i}].faelligkeitsDatum ist ungültig.`);
    }
    if (typeof p.betragCent !== "number" || !Number.isSafeInteger(p.betragCent) || p.betragCent <= 0) {
      return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, `positionen[${i}].betragCent muss eine positive sichere ganze Zahl sein.`);
    }
    if (p.betragCent > maxBetragCentJeDatei) {
      return fehler(
        SEPA_FEHLERCODES.BANK_LIMIT_UEBERSCHRITTEN,
        `positionen[${i}] (${p.betragCent} Cent) überschreitet maxBetragCentJeDatei (${maxBetragCentJeDatei} Cent).`,
      );
    }
    gesamtBig += BigInt(p.betragCent);
    const liste = nachSchema.get(p.schema) || [];
    liste.push(p);
    nachSchema.set(p.schema, liste);
  }

  const teile = [];
  for (const schema of SEPA_SCHEMAS) {
    const gruppe = nachSchema.get(schema);
    if (!gruppe || gruppe.length === 0) continue;

    // Deterministische Sortierung innerhalb des Schemas nach (faelligkeitsDatum, sequenzTyp, endToEndId).
    const sortiert = [...gruppe].sort((a, b) => {
      if (a.faelligkeitsDatum !== b.faelligkeitsDatum) return a.faelligkeitsDatum.localeCompare(b.faelligkeitsDatum);
      if (a.sequenzTyp !== b.sequenzTyp) return a.sequenzTyp.localeCompare(b.sequenzTyp);
      return String(a.endToEndId || "").localeCompare(String(b.endToEndId || ""));
    });

    /** @type {{ schema: string, positionen: any[], summeBig: bigint }} */
    let aktuell = { schema, positionen: [], summeBig: 0n };
    const abschliessen = () => {
      if (aktuell.positionen.length === 0) return;
      /** @type {Map<string, any>} */
      const blockMap = new Map();
      for (const pos of aktuell.positionen) {
        const key = `${pos.sequenzTyp}|${pos.faelligkeitsDatum}`;
        let block = blockMap.get(key);
        if (!block) {
          block = {
            schema,
            sequenzTyp: pos.sequenzTyp,
            faelligkeitsDatum: pos.faelligkeitsDatum,
            positionen: [],
            summeBig: 0n,
          };
          blockMap.set(key, block);
        }
        block.positionen.push(pos);
        block.summeBig += BigInt(pos.betragCent);
      }
      const pmtInfGruppen = [...blockMap.values()].map((b) => ({
        schema: b.schema,
        sequenzTyp: b.sequenzTyp,
        faelligkeitsDatum: b.faelligkeitsDatum,
        anzahl: b.positionen.length,
        ctrlSumCent: Number(b.summeBig),
        betragIso: centZuIsoBetrag(Number(b.summeBig)),
        positionen: b.positionen,
      }));
      const summeCent = Number(aktuell.summeBig);
      teile.push({
        teilIndex: teile.length + 1,
        schema,
        anzahl: aktuell.positionen.length,
        ctrlSumCent: summeCent,
        betragIso: centZuIsoBetrag(summeCent),
        pmtInfGruppen,
        positionen: aktuell.positionen,
      });
      aktuell = { schema, positionen: [], summeBig: 0n };
    };

    for (const pos of sortiert) {
      const posBig = BigInt(pos.betragCent);
      if (aktuell.positionen.length > 0
        && (aktuell.positionen.length >= maxTransaktionenJeDatei
          || aktuell.summeBig + posBig > BigInt(maxBetragCentJeDatei))) {
        abschliessen();
      }
      aktuell.positionen.push(pos);
      aktuell.summeBig += posBig;
    }
    abschliessen();
  }

  if (gesamtBig > BigInt(Number.MAX_SAFE_INTEGER)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Gesamtsumme überschreitet den sicheren Wertebereich.");
  }
  const gesamtBetragCent = Number(gesamtBig);
  return {
    ok: true,
    bankLimits: lim.bankLimits,
    gesamtAnzahl: positionen.length,
    gesamtBetragCent,
    gesamtBetragIso: centZuIsoBetrag(gesamtBetragCent),
    teile,
  };
}

/* ---------- Vollständiger XML-Validator (1..N PmtInf, CORE/B2B-Trennung) ---------- */

function pain008DateiDetailPruefen(xml, opt = {}) {
  const modus = opt.modus || "vorschau";
  const keineGemischtenSchemas = opt.keineGemischtenSchemas !== false;
  const target2Pruefen = opt.target2Pruefen === true;
  const maengel = [];
  const hinweise = [];
  const endToEndIds = [];
  const schemasGefunden = new Set();

  if (typeof xml !== "string" || xml.trim() === "") {
    return { ok: false, schemaVersion: null, anzahl: 0, ctrlSumCent: null, pmtInfAnzahl: 0, schemas: [], endToEndIds, maengel: ["XML fehlt oder ist leer."], hinweise };
  }
  if (xml.length > SEPA_XML_MAX_BYTES || Buffer.byteLength(xml, "utf8") > SEPA_XML_MAX_BYTES) {
    return { ok: false, schemaVersion: null, anzahl: 0, ctrlSumCent: null, pmtInfAnzahl: 0, schemas: [], endToEndIds, maengel: ["XML überschreitet 5 MiB."], hinweise };
  }
  if (XML10_VERBOTEN_TEST_RE.test(xml)) {
    maengel.push("XML enthält unzulässige XML-1.0-Steuerzeichen oder Surrogate.");
  }
  if (/<!(?:DOCTYPE|ENTITY|ATTLIST|ELEMENT|NOTATION)\b|<\?xml-stylesheet\b/i.test(xml)) {
    maengel.push("Unzulässige DTD-/ENTITY-/Stylesheet-Deklaration im XML (XXE-Schutz).");
  }

  const ohneRand = xmlOhneRandKommentare(xml);
  const docOpenMatch = /^<Document(?:\s([^>]*))?>/.exec(ohneRand);
  let docContent = "";
  let schemaVersion = null;
  if (!docOpenMatch) {
    maengel.push("Wurzelknoten <Document> fehlt oder ist ungültig.");
  } else {
    const docAttrs = docOpenMatch[1] ?? "";
    const xmlnsMatches = [...docAttrs.matchAll(/(?:^|\s)xmlns\s*=\s*(?:"([^"]*)"|'([^']*)')/g)];
    if (xmlnsMatches.length !== 1) {
      maengel.push("Ungültiger oder fehlender pain.008-Namespace am Document-Wurzelknoten.");
    } else {
      const ns = xmlnsMatches[0][1] ?? xmlnsMatches[0][2];
      if (ns === PAIN008_NS_2009) {
        schemaVersion = "pain.008.001.02";
        hinweise.push(PAIN008_MIGRATION_HINWEIS);
      } else if (ns === PAIN008_NS_2019) {
        schemaVersion = "pain.008.001.08";
      } else {
        maengel.push("Ungültiger oder fehlender pain.008-Namespace am Document-Wurzelknoten.");
      }
    }
    if (!ohneRand.endsWith("</Document>")) {
      maengel.push("Schließendes </Document>-Element fehlt oder ist ungültig.");
    } else {
      docContent = ohneRand.slice(docOpenMatch[0].length, -"</Document>".length);
      if (/<\/?Document[\s>]/i.test(docContent)) {
        maengel.push("Genau ein Document-Wurzelknoten erforderlich.");
      }
    }
  }

  const grpMatches = [...docContent.matchAll(/<GrpHdr>([\s\S]*?)<\/GrpHdr>/g)];
  const pmtMatches = [...docContent.matchAll(/<PmtInf>([\s\S]*?)<\/PmtInf>/g)];
  if (grpMatches.length !== 1) maengel.push("Genau ein GrpHdr-Block erforderlich.");
  if (pmtMatches.length < 1) maengel.push("Mindestens ein PmtInf-Block erforderlich.");

  const grp = grpMatches.length === 1 ? grpMatches[0][1] : "";
  const grpMsgId = /<MsgId>([^<]*)<\/MsgId>/.exec(grp)?.[1] ?? "";
  if (grpMsgId.trim() === "" || !E2E_GUELTIG_RE.test(grpMsgId.trim())) {
    maengel.push("GrpHdr/MsgId fehlt oder ist ungültig.");
  }
  const grpCreDt = /<CreDtTm>([^<]*)<\/CreDtTm>/.exec(grp)?.[1] ?? "";
  const grpCreMatch = ISO_ZEIT_RE.exec(grpCreDt);
  if (!grpCreMatch || !datumGueltig(grpCreMatch[1]) || Number.isNaN(Date.parse(grpCreDt))) {
    maengel.push("GrpHdr/CreDtTm fehlt oder ist kein gültiger ISO-8601-Zeitstempel.");
  }
  const initgNm = /<InitgPty>\s*<Nm>([^<]*)<\/Nm>/.exec(grp)?.[1] ?? "";
  if (initgNm.trim() === "") maengel.push("GrpHdr/InitgPty/Nm darf nicht leer sein.");

  const grpNbMatches = [...grp.matchAll(/<NbOfTxs>([^<]*)<\/NbOfTxs>/g)];
  const grpSumMatches = [...grp.matchAll(/<CtrlSum>([^<]*)<\/CtrlSum>/g)];
  const grpNb = grpNbMatches.length === 1 && /^(?:0|[1-9]\d*)$/.test(grpNbMatches[0][1]) ? BigInt(grpNbMatches[0][1]) : null;
  const grpSum = grpSumMatches.length === 1 ? isoBetragZuCentBigInt(grpSumMatches[0][1]) : null;
  if (grpNbMatches.length !== 1 || grpNb === null) maengel.push("GrpHdr/NbOfTxs fehlt oder ist ungültig.");
  if (grpSumMatches.length !== 1 || grpSum === null) maengel.push("GrpHdr/CtrlSum fehlt oder ist ungültig.");

  let gesamtTx = 0n;
  let gesamtSumCent = 0n;
  const geseheneE2e = new Set();
  const gesehenePmtInfIds = new Set();

  for (let pIdx = 0; pIdx < pmtMatches.length; pIdx++) {
    const pmt = pmtMatches[pIdx][1];
    const pmtId = /<PmtInfId>([^<]*)<\/PmtInfId>/.exec(pmt)?.[1]?.trim() ?? "";
    if (!pmtId || !E2E_GUELTIG_RE.test(pmtId)) {
      maengel.push(`PmtInf[${pIdx}]/PmtInfId fehlt oder ist ungültig.`);
    } else if (gesehenePmtInfIds.has(pmtId.toLowerCase())) {
      maengel.push(`PmtInf[${pIdx}]/PmtInfId ist doppelt vergeben.`);
    } else {
      gesehenePmtInfIds.add(pmtId.toLowerCase());
    }

    if (!/<PmtMtd>DD<\/PmtMtd>/.test(pmt)) maengel.push(`PmtInf[${pIdx}]/PmtMtd muss DD sein.`);
    if (!/<SvcLvl>\s*<Cd>SEPA<\/Cd>\s*<\/SvcLvl>/.test(pmt)) maengel.push(`PmtInf[${pIdx}]/SvcLvl/Cd muss SEPA sein.`);
    if (!/<ChrgBr>SLEV<\/ChrgBr>/.test(pmt)) maengel.push(`PmtInf[${pIdx}]/ChrgBr muss SLEV sein.`);

    const lclMatches = [...pmt.matchAll(/<LclInstrm>\s*<Cd>([^<]+)<\/Cd>\s*<\/LclInstrm>/g)];
    if (lclMatches.length !== 1 || !SEPA_SCHEMAS.includes(lclMatches[0][1])) {
      maengel.push(`PmtInf[${pIdx}]/LclInstrm/Cd muss genau einmal CORE oder B2B sein.`);
    } else {
      schemasGefunden.add(lclMatches[0][1]);
    }

    const seqMatches = [...pmt.matchAll(/<SeqTp>([^<]+)<\/SeqTp>/g)];
    if (seqMatches.length !== 1 || !SEPA_SEQUENZTYPEN.includes(seqMatches[0][1])) {
      maengel.push(`PmtInf[${pIdx}]/SeqTp muss genau einmal FRST, RCUR, OOFF oder FNAL sein.`);
    }

    const reqdDt = /<ReqdColltnDt>([^<]*)<\/ReqdColltnDt>/.exec(pmt)?.[1] ?? "";
    if (!datumGueltig(reqdDt)) {
      maengel.push(`PmtInf[${pIdx}]/ReqdColltnDt fehlt oder ist ungültig.`);
    } else if (target2Pruefen && !istTarget2Bankarbeitstag(reqdDt)) {
      maengel.push(`PmtInf[${pIdx}]/ReqdColltnDt (${reqdDt}) ist kein TARGET2-Bankarbeitstag.`);
    }

    const cdtrNm = /<Cdtr>\s*<Nm>([^<]*)<\/Nm>/.exec(pmt)?.[1] ?? "";
    if (cdtrNm.trim() === "") maengel.push(`PmtInf[${pIdx}]/Cdtr/Nm darf nicht leer sein.`);
    const cdtrIban = /<CdtrAcct>\s*<Id>\s*<IBAN>([^<]*)<\/IBAN>\s*<\/Id>\s*<\/CdtrAcct>/.exec(pmt)?.[1] ?? "";
    if (!/^[A-Z0-9]+$/.test(cdtrIban) || !ibanNormalisieren(cdtrIban)) {
      maengel.push(`PmtInf[${pIdx}]/CdtrAcct/IBAN fehlt oder ist ungültig.`);
    } else if (modus !== "produktiv" && !SYNTHETISCHE_TEST_IBAN_SET.has(cdtrIban)) {
      maengel.push(`PmtInf[${pIdx}]/CdtrAcct/IBAN ist keine synthetische Test-IBAN.`);
    }
    const cdtrSchmeId = /<CdtrSchmeId>[\s\S]*?<Othr>\s*<Id>([^<]*)<\/Id>/.exec(pmt)?.[1] ?? "";
    const gPruef = glaeubigerIdPruefen(cdtrSchmeId, { modus });
    if (!gPruef.ok) maengel.push(`PmtInf[${pIdx}]/CdtrSchmeId: ${gPruef.fehler}`);

    const pmtNbMatches = [...pmt.matchAll(/<NbOfTxs>([^<]*)<\/NbOfTxs>/g)];
    const pmtSumMatches = [...pmt.matchAll(/<CtrlSum>([^<]*)<\/CtrlSum>/g)];
    const pmtNb = pmtNbMatches.length === 1 && /^(?:0|[1-9]\d*)$/.test(pmtNbMatches[0][1]) ? BigInt(pmtNbMatches[0][1]) : null;
    const pmtSum = pmtSumMatches.length === 1 ? isoBetragZuCentBigInt(pmtSumMatches[0][1]) : null;
    if (pmtNbMatches.length !== 1 || pmtNb === null) maengel.push(`PmtInf[${pIdx}]/NbOfTxs fehlt oder ist ungültig.`);
    if (pmtSumMatches.length !== 1 || pmtSum === null) maengel.push(`PmtInf[${pIdx}]/CtrlSum fehlt oder ist ungültig.`);

    const txMatches = [...pmt.matchAll(/<DrctDbtTxInf>([\s\S]*?)<\/DrctDbtTxInf>/g)];
    if (txMatches.length === 0) maengel.push(`PmtInf[${pIdx}] enthält keine DrctDbtTxInf-Transaktionen.`);
    let pmtTxSum = 0n;

    for (let i = 0; i < txMatches.length; i++) {
      const tx = txMatches[i][1];
      const amtMatches = [...tx.matchAll(/<InstdAmt Ccy="EUR">([^<]*)<\/InstdAmt>/g)];
      const amt = amtMatches.length === 1 ? isoBetragZuCentBigInt(amtMatches[0][1]) : null;
      if (amt === null || amt <= 0n) {
        maengel.push(`PmtInf[${pIdx}].Tx[${i}]: InstdAmt mit Ccy="EUR" fehlt oder ist ungültig.`);
      } else {
        pmtTxSum += amt;
      }

      const e2eMatches = [...tx.matchAll(/<EndToEndId>([^<]*)<\/EndToEndId>/g)];
      const e2eId = e2eMatches.length === 1 ? e2eMatches[0][1].trim() : "";
      if (!e2eId || e2eId.length > SEPA_END_TO_END_MAX_LAENGE || !E2E_GUELTIG_RE.test(e2eId)
        || e2eId.startsWith("/") || e2eId.endsWith("/") || e2eId.includes("//")) {
        maengel.push(`PmtInf[${pIdx}].Tx[${i}]: EndToEndId fehlt oder überschreitet 35 Zeichen/ISO-Zeichensatz.`);
      } else if (geseheneE2e.has(e2eId.toLowerCase())) {
        maengel.push(`PmtInf[${pIdx}].Tx[${i}]: Doppelte EndToEndId innerhalb der Datei.`);
      } else {
        geseheneE2e.add(e2eId.toLowerCase());
        endToEndIds.push(e2eId);
      }

      const mndtMatches = [...tx.matchAll(/<MndtId>([^<]*)<\/MndtId>/g)];
      if (mndtMatches.length !== 1 || !mandatsReferenzPruefen(sepaXmlUnescape(mndtMatches[0][1])).ok) {
        maengel.push(`PmtInf[${pIdx}].Tx[${i}]: MndtId fehlt oder ist ungültig.`);
      }
      const dtMatches = [...tx.matchAll(/<DtOfSgntr>([^<]*)<\/DtOfSgntr>/g)];
      if (dtMatches.length !== 1 || !datumGueltig(dtMatches[0][1])) {
        maengel.push(`PmtInf[${pIdx}].Tx[${i}]: DtOfSgntr fehlt oder ist ungültig.`);
      }
      const dbtrMatches = [...tx.matchAll(/<Dbtr>([\s\S]*?)<\/Dbtr>/g)];
      const dbtrNm = dbtrMatches.length === 1
        ? /^\s*<Nm>([^<]+)<\/Nm>\s*(?:<PstlAdr>[\s\S]*?<\/PstlAdr>\s*)?$/.exec(dbtrMatches[0][1])
        : null;
      if (!dbtrNm || dbtrNm[1].trim() === "") {
        maengel.push(`PmtInf[${pIdx}].Tx[${i}]: Dbtr/Nm fehlt oder ist ungültig.`);
      }
      const ibanMatches = [...tx.matchAll(/<DbtrAcct>\s*<Id>\s*<IBAN>([^<]*)<\/IBAN>\s*<\/Id>\s*<\/DbtrAcct>/g)];
      const ibanRoh = ibanMatches.length === 1 ? ibanMatches[0][1] : "";
      if (!/^[A-Z0-9]+$/.test(ibanRoh) || !ibanNormalisieren(ibanRoh)) {
        maengel.push(`PmtInf[${pIdx}].Tx[${i}]: DbtrAcct/IBAN fehlt oder ist ungültig.`);
      } else if (modus !== "produktiv" && !SYNTHETISCHE_TEST_IBAN_SET.has(ibanRoh)) {
        maengel.push(`PmtInf[${pIdx}].Tx[${i}]: DbtrAcct/IBAN ist keine synthetische Test-IBAN.`);
      }
    }

    if (pmtNb !== null && pmtNb !== BigInt(txMatches.length)) {
      maengel.push(`PmtInf[${pIdx}]/NbOfTxs stimmt nicht mit den Transaktionen überein.`);
    }
    if (pmtSum !== null && pmtSum !== pmtTxSum) {
      maengel.push(`PmtInf[${pIdx}]/CtrlSum stimmt nicht mit der Transaktionssumme überein.`);
    }
    gesamtTx += BigInt(txMatches.length);
    gesamtSumCent += pmtTxSum;
  }

  if (keineGemischtenSchemas && schemasGefunden.size > 1) {
    maengel.push("CORE und B2B dürfen nicht in derselben SEPA-Datei gemischt werden.");
  }
  if (grpNb !== null && grpNb !== gesamtTx) {
    maengel.push("GrpHdr/NbOfTxs stimmt nicht mit der Gesamtzahl aller PmtInf-Transaktionen überein.");
  }
  if (grpSum !== null && grpSum !== gesamtSumCent) {
    maengel.push("GrpHdr/CtrlSum stimmt nicht mit der Gesamtsumme aller PmtInf-Blöcke überein.");
  }
  if (gesamtSumCent > BigInt(Number.MAX_SAFE_INTEGER)) {
    maengel.push("Gesamtsumme überschreitet den sicheren Wertebereich.");
  }

  return {
    ok: maengel.length === 0,
    schemaVersion,
    anzahl: Number(gesamtTx),
    ctrlSumCent: maengel.length === 0 ? Number(gesamtSumCent) : null,
    pmtInfAnzahl: pmtMatches.length,
    schemas: [...schemasGefunden],
    endToEndIds,
    maengel,
    hinweise,
  };
}

/**
 * Validiert einen vollständigen `pain.008.001.08`/`.02`-Lauf (einzelne XML-Datei
 * oder mehrere aufgeteilte Dateien) inkl. Modus-Gate (`"produktiv"` strikt
 * fail-closed solange `LIVE_ZAHLUNG_FREIGEGEBEN === false` oder
 * `SEPA_AUTO_EINZUG_ERLAUBT === false`). Schließt ID 66 Lücke #3.
 * @param {any} eingabe
 */
export function sepaPain008LaufValidieren(eingabe) {
  const err = eingabePruefen(eingabe);
  if (err) return err;

  const modus = eingabe.modus === undefined ? "vorschau" : eingabe.modus;
  if (!SEPA_MODI.includes(modus)) {
    return fehler(SEPA_FEHLERCODES.MODUS_UNGUELTIG, "Unbekannter SEPA-Modus.");
  }
  if (modus === "produktiv") {
    const zPruef = pruefeZahlungsFreigabe("LIVE_ZAHLUNG_FREIGEGEBEN");
    const sPruef = pruefeZahlungsFreigabe("SEPA_AUTO_EINZUG_ERLAUBT");
    const bPruef = pruefeZahlungsFreigabe("BUCHUNG_AKTIV");
    if (!zPruef.aktiv || !sPruef.aktiv || !bPruef.aktiv) {
      return fehler(
        SEPA_FEHLERCODES.LIVE_GESPERRT,
        "Produktive SEPA-Laufvalidierung/Freigabe ist gesperrt (LIVE_ZAHLUNG_FREIGEGEBEN = false, SEPA_AUTO_EINZUG_ERLAUBT = false, BUCHUNG_AKTIV = false).",
      );
    }
  }

  const lim = bankLimitsNormalisieren(eingabe.bankLimits);
  if (!lim.ok) return lim.fehlerObj;

  const xmlListe = Array.isArray(eingabe.dateien)
    ? eingabe.dateien.map((d) => (typeof d === "string" ? d : (istObjekt(d) ? d.xml : null)))
    : (typeof eingabe.xml === "string" ? [eingabe.xml] : null);
  if (!xmlListe || xmlListe.length === 0) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "xml oder dateien (mind. 1 Datei) erforderlich.");
  }

  const alleMaengel = [];
  const alleHinweise = [];
  const laufE2e = new Set();
  const dateiErgebnisse = [];
  let gesamtAnzahl = 0;
  let gesamtSumBig = 0n;

  if (lim.bankLimits.unbestaetigt) {
    alleHinweise.push("Banklimits sind als unbestaetigt: true markiert (kein bestätigtes Hausbank-/EBICS-Limit).");
  }

  for (let i = 0; i < xmlListe.length; i++) {
    const res = pain008DateiDetailPruefen(xmlListe[i], {
      modus,
      keineGemischtenSchemas: eingabe.keineGemischtenSchemas !== false,
      target2Pruefen: eingabe.target2Pruefen === true,
    });
    for (const m of res.maengel) alleMaengel.push(`Datei[${i}]: ${m}`);
    for (const h of res.hinweise) alleHinweise.push(h);
    if (res.anzahl > lim.bankLimits.maxTransaktionenJeDatei) {
      alleMaengel.push(`Datei[${i}]: ${res.anzahl} Transaktionen überschreiten maxTransaktionenJeDatei (${lim.bankLimits.maxTransaktionenJeDatei}).`);
    }
    if (res.ctrlSumCent !== null && res.ctrlSumCent > lim.bankLimits.maxBetragCentJeDatei) {
      alleMaengel.push(`Datei[${i}]: ${res.ctrlSumCent} Cent überschreiten maxBetragCentJeDatei (${lim.bankLimits.maxBetragCentJeDatei} Cent).`);
    }
    for (const e2e of res.endToEndIds) {
      const k = e2e.toLowerCase();
      if (laufE2e.has(k)) {
        alleMaengel.push(`Datei[${i}]: EndToEndId (${e2e}) ist dateiübergreifend doppelt vergeben.`);
      } else {
        laufE2e.add(k);
      }
    }
    gesamtAnzahl += res.anzahl;
    if (res.ctrlSumCent !== null) gesamtSumBig += BigInt(res.ctrlSumCent);
    dateiErgebnisse.push({
      dateiIndex: i + 1,
      ok: res.ok,
      schemaVersion: res.schemaVersion,
      anzahl: res.anzahl,
      ctrlSumCent: res.ctrlSumCent,
      pmtInfAnzahl: res.pmtInfAnzahl,
      schemas: res.schemas,
      maengel: res.maengel,
    });
  }

  if (gesamtSumBig > BigInt(Number.MAX_SAFE_INTEGER)) {
    alleMaengel.push("Gesamtsumme überschreitet den sicheren Wertebereich.");
  }

  return {
    ok: alleMaengel.length === 0,
    modus,
    buchungAktiv: buchungAktiv(),
    liveZahlungFreigegeben: liveZahlungFreigegeben(),
    autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
    bankLimits: lim.bankLimits,
    gesamtAnzahl,
    gesamtBetragCent: alleMaengel.length === 0 ? Number(gesamtSumBig) : null,
    gesamtBetragIso: alleMaengel.length === 0 ? centZuIsoBetrag(Number(gesamtSumBig)) : null,
    dateien: dateiErgebnisse,
    maengel: alleMaengel,
    hinweise: [...new Set(alleHinweise)],
  };
}

function pmtInfXmlAusGruppe({ pmtInfId, gruppe, glaeubiger, bicTag, ist08 }) {
  const txBloecke = gruppe.positionen.map((p) => {
    const txBetragIso = centZuIsoBetrag(p.betragCent);
    const dbtrAgtXml = p.schuldnerBic
      ? `<FinInstnId><${bicTag}>${sepaXmlEscape(p.schuldnerBic)}</${bicTag}></FinInstnId>`
      : `<FinInstnId><Othr><Id>NOTPROVIDED</Id></Othr></FinInstnId>`;
    const rmtInfXml = p.verwendungszweck
      ? `\n        <RmtInf><Ustrd>${sepaXmlEscape(p.verwendungszweck)}</Ustrd></RmtInf>`
      : "";
    return `      <DrctDbtTxInf>
        <PmtId><EndToEndId>${sepaXmlEscape(p.endToEndId)}</EndToEndId></PmtId>
        <InstdAmt Ccy="EUR">${txBetragIso}</InstdAmt>
        <DrctDbtTx>
          <MndtRltdInf>
            <MndtId>${sepaXmlEscape(p.mandatReferenz)}</MndtId>
            <DtOfSgntr>${sepaXmlEscape(p.unterschriftsDatum)}</DtOfSgntr>
          </MndtRltdInf>
        </DrctDbtTx>
        <DbtrAgt>${dbtrAgtXml}</DbtrAgt>
        <Dbtr><Nm>${sepaXmlEscape(p.schuldnerName)}</Nm>${p.schuldnerAdresseXml || ""}</Dbtr>
        <DbtrAcct><Id><IBAN>${sepaXmlEscape(p.schuldnerIban)}</IBAN></Id></DbtrAcct>${rmtInfXml}
      </DrctDbtTxInf>`;
  });
  return `    <PmtInf>
      <PmtInfId>${sepaXmlEscape(pmtInfId)}</PmtInfId>
      <PmtMtd>DD</PmtMtd>
      <NbOfTxs>${gruppe.anzahl}</NbOfTxs>
      <CtrlSum>${gruppe.betragIso}</CtrlSum>
      <PmtTpInf>
        <SvcLvl><Cd>SEPA</Cd></SvcLvl>
        <LclInstrm><Cd>${sepaXmlEscape(gruppe.schema)}</Cd></LclInstrm>
        <SeqTp>${sepaXmlEscape(gruppe.sequenzTyp)}</SeqTp>
      </PmtTpInf>
      <ReqdColltnDt>${sepaXmlEscape(gruppe.faelligkeitsDatum)}</ReqdColltnDt>
      <Cdtr><Nm>${sepaXmlEscape(glaeubiger.name)}</Nm>${ist08 ? (glaeubiger.adresseXml || "") : ""}</Cdtr>
      <CdtrAcct><Id><IBAN>${sepaXmlEscape(glaeubiger.iban)}</IBAN></Id></CdtrAcct>
      <CdtrAgt><FinInstnId><${bicTag}>${sepaXmlEscape(glaeubiger.bic)}</${bicTag}></FinInstnId></CdtrAgt>
      <ChrgBr>SLEV</ChrgBr>
      <CdtrSchmeId>
        <Id><PrvtId><Othr><Id>${sepaXmlEscape(glaeubiger.glaeubigerId)}</Id><SchmeNm><Prtry>SEPA</Prtry></SchmeNm></Othr></PrvtId></Id>
      </CdtrSchmeId>
${txBloecke.join("\n")}
    </PmtInf>`;
}

/**
 * Produktionsreife (für Live-Versand strikt deaktivierte) `pain.008.001.08`-
 * Sammeleinzug-Engine (W08-SEPA):
 *   - Trennt `CORE` und `B2B` strikt auf Datei- und `PmtInf`-Ebene.
 *   - Prüft Mandatslebenszyklus (aktiv, widerrufen, >36 Monate ungenutzt,
 *     fehlende Referenz, Mandantenbindung), Gläubiger-ID (DE/EU + MOD-97),
 *     TARGET2-Fälligkeit/Vorlauf, Pre-Notification (`vorankuendigungFristPruefen`),
 *     exakte `BigInt`-Cent-Summen inkl. Rabatten & Vertrags-Preisänderungen,
 *     stornierte/0-€-Rechnungen sowie Duplikat-Einzugsschutz.
 *   - Teilt automatisch nach konfigurierbaren Hausbank-Limits (Vorgabe:
 *     `unbestaetigt: true`) und validiert jede erzeugte Datei mit
 *     `sepaPain008LaufValidieren`.
 * @param {any} eingabe
 */
export function sepaSammelEinzugErstellen(eingabe) {
  const err = eingabePruefen(eingabe);
  if (err) return err;

  const modus = eingabe.modus === undefined
    ? (eingabe.nurSynthetischeVorschau === true ? "synthetisch" : "vorschau")
    : eingabe.modus;
  if (!SEPA_MODI.includes(modus)) {
    return fehler(SEPA_FEHLERCODES.MODUS_UNGUELTIG, "Unbekannter SEPA-Modus.");
  }
  if (modus === "produktiv") {
    const zPruef = pruefeZahlungsFreigabe("LIVE_ZAHLUNG_FREIGEGEBEN");
    const sPruef = pruefeZahlungsFreigabe("SEPA_AUTO_EINZUG_ERLAUBT");
    const bPruef = pruefeZahlungsFreigabe("BUCHUNG_AKTIV");
    if (!zPruef.aktiv || !sPruef.aktiv || !bPruef.aktiv) {
      return fehler(
        SEPA_FEHLERCODES.LIVE_GESPERRT,
        "Produktive SEPA-Sammeleinzug-Erstellung ist gesperrt (LIVE_ZAHLUNG_FREIGEGEBEN = false, SEPA_AUTO_EINZUG_ERLAUBT = false, BUCHUNG_AKTIV = false).",
      );
    }
  }

  const schemaVersion = eingabe.schemaVersion === undefined ? "pain.008.001.08" : eingabe.schemaVersion;
  if (!SEPA_UNTERSTUETZTE_SCHEMAVERSIONEN.includes(schemaVersion)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "schemaVersion muss pain.008.001.08 oder pain.008.001.02 sein.");
  }
  const ist08 = schemaVersion === "pain.008.001.08";
  const bicTag = ist08 ? "BICFI" : "BIC";
  const docNs = ist08 ? PAIN008_NS_2019 : PAIN008_NS_2009;

  if (typeof eingabe.erstellungsZeitIso !== "string" || Number.isNaN(Date.parse(eingabe.erstellungsZeitIso))) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "erstellungsZeitIso ist ungültig.");
  }
  const zeitMatch = ISO_ZEIT_RE.exec(eingabe.erstellungsZeitIso);
  if (!zeitMatch || !datumGueltig(zeitMatch[1])) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "erstellungsZeitIso muss ein gültiger ISO-8601-Zeitstempel sein.");
  }
  const erstellungsDatum = zeitMatch[1];

  const lim = bankLimitsNormalisieren(eingabe.bankLimits);
  if (!lim.ok) return lim.fehlerObj;

  const praefixRoh = eingabe.nachrichtenIdPraefix === undefined ? "SEPA08" : eingabe.nachrichtenIdPraefix;
  const praefix = textSauber(praefixRoh, 16);
  if (!praefix || !/^[A-Za-z0-9-]+$/.test(praefix)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "nachrichtenIdPraefix muss 1..16 Zeichen (A-Z, a-z, 0-9, -) sein.");
  }

  const gObj = istObjekt(eingabe.glaeubiger) ? eingabe.glaeubiger : eingabe;
  const gName = textSauber(gObj.name ?? eingabe.glaeubigerName, 70);
  if (!gName || ibanMusterEnthalten(gName)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Gläubigername fehlt oder enthält eine Klartext-IBAN.");
  }
  const gIban = ibanNormalisieren(gObj.iban ?? eingabe.glaeubigerIban);
  if (!gIban) return fehler(SEPA_FEHLERCODES.IBAN_UNGUELTIG, "Gläubiger-IBAN ist ungültig.");
  if (modus !== "produktiv" && !SYNTHETISCHE_TEST_IBAN_SET.has(gIban)) {
    return fehler(SEPA_FEHLERCODES.ECHTE_BANKDATEN_GESPERRT, "Im Vorschau-/Synthetikmodus sind ausschließlich synthetische Test-IBANs zulässig.");
  }
  const gBic = bicNormalisieren(gObj.bic ?? eingabe.glaeubigerBic);
  if (!gBic) return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Gläubiger-BIC ist ungültig.");
  const gIdPruef = glaeubigerIdPruefen(gObj.glaeubigerId ?? eingabe.glaeubigerId, { modus });
  if (!gIdPruef.ok) return gIdPruef;
  const gAdr = ist08 ? pstlAdrXmlBauen(gObj.adresse ?? eingabe.glaeubigerAdresse, "glaeubigerAdresse") : { ok: true, xml: "" };
  if (!gAdr.ok) return gAdr.fehlerObj;

  const positionen = eingabe.positionen;
  if (!Array.isArray(positionen) || positionen.length === 0 || positionen.length > SEPA_SAMMEL_MAX_POSITIONEN) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, `positionen muss eine Liste mit 1..${SEPA_SAMMEL_MAX_POSITIONEN} Einträgen sein.`);
  }

  const target2Pruefen = eingabe.target2Pruefen !== false;
  const autoTarget2Verschieben = eingabe.autoTarget2Verschieben === true;
  const preNotifPruefen = eingabe.preNotificationPruefen !== false;
  const alleOderNichts = eingabe.alleOderNichts === true;
  const einzugKeysEintragen = eingabe.einzugKeysEintragen === true;
  const bereitsEingezogen = eingabe.bereitsEingezogen ?? null;
  if (bereitsEingezogen !== null) {
    const hatLeser = typeof bereitsEingezogen === "object"
      && !Array.isArray(bereitsEingezogen)
      && (typeof bereitsEingezogen.has === "function" || typeof bereitsEingezogen.get === "function");
    const hatSchreiber = !einzugKeysEintragen
      || (typeof bereitsEingezogen.add === "function" || typeof bereitsEingezogen.set === "function");
    if (!hatLeser || !hatSchreiber) {
      return fehler(
        SEPA_FEHLERCODES.EINGABE_UNGUELTIG,
        "bereitsEingezogen muss has/get (und bei einzugKeysEintragen: true zusätzlich add/set) bereitstellen.",
      );
    }
  }
  const standardFaelligkeit = eingabe.faelligkeitsDatum;

  if (standardFaelligkeit !== undefined && !datumGueltig(standardFaelligkeit)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "faelligkeitsDatum ist ungültig.");
  }

  const minVorlaufOverride = eingabe.minBankarbeitstageVorlauf;
  if (minVorlaufOverride !== undefined && (!Number.isInteger(minVorlaufOverride) || minVorlaufOverride < 1 || minVorlaufOverride > 30)) {
    return fehler(SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "minBankarbeitstageVorlauf muss eine ganze Zahl zwischen 1 und 30 sein.");
  }

  const akzeptiert = [];
  const abgelehnt = [];
  const ausgeschlossen = [];
  const geseheneEinzugKeys = new Set();
  const geseheneRechnungsKeys = new Set();
  const geseheneE2e = new Set();

  const ablehnen = (index, pos, mandat, code, grund, ibanMaskiert = null) => {
    abgelehnt.push({
      index,
      mandantId: sicherMetadatenFeld(pos?.mandantId, 120),
      rechnungsNummer: sicherMetadatenFeld(pos?.rechnungsNummer, 120),
      mandatReferenz: sicherMetadatenFeld(mandat?.mandatReferenz, SEPA_MANDAT_REF_MAX_LAENGE),
      ibanMaskiert,
      code,
      grund,
    });
  };

  for (let i = 0; i < positionen.length; i++) {
    const pos = positionen[i];
    if (!istObjekt(pos) || hatVerbotenenSchluessel(pos)) {
      ablehnen(i, null, null, SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Position ist kein gültiges Objekt.");
      continue;
    }

    const mandantId = textSauber(pos.mandantId, 120);
    const rechnungsNummer = textSauber(pos.rechnungsNummer, 120);
    const mandat = istObjekt(pos.mandat) ? pos.mandat : null;
    if (!mandantId || ibanMusterEnthalten(mandantId)) {
      ablehnen(i, pos, mandat, SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "mandantId fehlt oder ist ungültig.");
      continue;
    }
    if (!rechnungsNummer || ibanMusterEnthalten(rechnungsNummer)) {
      ablehnen(i, pos, mandat, SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "rechnungsNummer fehlt oder ist ungültig.");
      continue;
    }

    // Stornierte oder nicht einzugsfähige Rechnungen sauber ausschließen.
    if (pos.storniert === true || pos.rechnungStatus === "storniert") {
      ausgeschlossen.push({
        index: i,
        mandantId,
        rechnungsNummer,
        mandatReferenz: sicherMetadatenFeld(mandat?.mandatReferenz, SEPA_MANDAT_REF_MAX_LAENGE),
        code: SEPA_FEHLERCODES.RECHNUNG_STORNIERT,
        grund: "Stornierte Rechnung wird vom Sammeleinzug ausgeschlossen.",
      });
      continue;
    }
    if (pos.rechnungStatus !== undefined && pos.rechnungStatus !== "offen" && pos.rechnungStatus !== "faellig") {
      ausgeschlossen.push({
        index: i,
        mandantId,
        rechnungsNummer,
        mandatReferenz: sicherMetadatenFeld(mandat?.mandatReferenz, SEPA_MANDAT_REF_MAX_LAENGE),
        code: SEPA_FEHLERCODES.RECHNUNG_NICHT_EINZUGSFAEHIG,
        grund: "Rechnungsstatus ist nicht einzugsfähig.",
      });
      continue;
    }

    const waehrung = pos.waehrung === undefined ? "EUR" : pos.waehrung;
    if (waehrung !== "EUR") {
      ablehnen(i, pos, mandat, SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Nur Währung EUR wird unterstützt.");
      continue;
    }

    // Exakte Integer-Cent-Rechnung inkl. Rabatt & Vertrags-Preisänderung.
    const betragErg = positionBetragBerechnen(pos);
    if (!betragErg.ok) {
      if (betragErg.ausgeschlossen) {
        ausgeschlossen.push({
          index: i,
          mandantId,
          rechnungsNummer,
          mandatReferenz: sicherMetadatenFeld(mandat?.mandatReferenz, SEPA_MANDAT_REF_MAX_LAENGE),
          code: betragErg.code,
          grund: betragErg.grund,
        });
      } else {
        ablehnen(i, pos, mandat, betragErg.code, betragErg.grund);
      }
      continue;
    }

    // Mandatsprüfung (Lebenszyklus, Mandantentrennung, Referenz, IBAN, Schema, Sequenztyp).
    if (!mandat) {
      ablehnen(i, pos, null, SEPA_FEHLERCODES.MANDAT_NICHT_GEFUNDEN, "Mandat fehlt.");
      continue;
    }
    const refPruef = mandatsReferenzPruefen(mandat.mandatReferenz);
    if (!refPruef.ok) {
      ablehnen(i, pos, mandat, SEPA_FEHLERCODES.MANDATSREF_UNGUELTIG, refPruef.fehler);
      continue;
    }
    if (typeof mandat.mandantId !== "string" || mandat.mandantId.trim() !== mandantId) {
      ablehnen(i, pos, mandat, SEPA_FEHLERCODES.MANDAT_MANDANT_KONFLIKT, "Mandat fehlt Mandantenzuordnung oder gehört zu einem anderen Mandanten.");
      continue;
    }
    if (mandat.status !== "aktiv") {
      const statusGrund = SEPA_MANDAT_STATUS.includes(mandat.status)
        ? `Mandat ist nicht aktiv (Status: ${mandat.status}).`
        : "Mandat ist nicht aktiv (ungültiger Status).";
      ablehnen(i, pos, mandat, SEPA_FEHLERCODES.MANDAT_NICHT_AKTIV, statusGrund);
      continue;
    }
    const schema = mandat.schema === undefined ? "CORE" : mandat.schema;
    if (!SEPA_SCHEMAS.includes(schema)) {
      ablehnen(i, pos, mandat, SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Mandatsschema muss CORE oder B2B sein.");
      continue;
    }
    const sequenzTyp = mandat.sequenzTyp !== undefined ? mandat.sequenzTyp : (mandat.sequenztyp ?? "RCUR");
    if (!SEPA_SEQUENZTYPEN.includes(sequenzTyp)) {
      ablehnen(i, pos, mandat, SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültiger SEPA-Sequenztyp.");
      continue;
    }

    const schuldnerIban = ibanNormalisieren(mandat.iban);
    if (!schuldnerIban) {
      ablehnen(i, pos, mandat, SEPA_FEHLERCODES.IBAN_UNGUELTIG, "Schuldner-IBAN ist ungültig.");
      continue;
    }
    const maskiert = ibanMaskieren(schuldnerIban);
    if (modus !== "produktiv" && !SYNTHETISCHE_TEST_IBAN_SET.has(schuldnerIban)) {
      ablehnen(i, pos, mandat, SEPA_FEHLERCODES.ECHTE_BANKDATEN_GESPERRT, "Nur synthetische Test-IBANs zulässig.", maskiert);
      continue;
    }
    let schuldnerBic = null;
    if (mandat.bic !== undefined && mandat.bic !== null && String(mandat.bic).trim() !== "") {
      schuldnerBic = bicNormalisieren(mandat.bic);
      if (!schuldnerBic) {
        ablehnen(i, pos, mandat, SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Schuldner-BIC ist ungültig.", maskiert);
        continue;
      }
    }
    const schuldnerName = textSauber(mandat.kontoinhaber, 70);
    if (!schuldnerName || ibanMusterEnthalten(schuldnerName)) {
      ablehnen(i, pos, mandat, SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "Kontoinhaber fehlt oder enthält Klartext-IBAN.", maskiert);
      continue;
    }
    const dbtrAdr = ist08 ? pstlAdrXmlBauen(mandat.adresse, "mandat.adresse") : { ok: true, xml: "" };
    if (!dbtrAdr.ok) {
      ablehnen(i, pos, mandat, SEPA_FEHLERCODES.EINGABE_UNGUELTIG, dbtrAdr.fehlerObj.fehler, maskiert);
      continue;
    }

    const unterschriftsDatum = mandat.unterschriftsDatum ?? mandat.zeichnungsDatum;
    if (!datumGueltig(unterschriftsDatum) || unterschriftsDatum > erstellungsDatum) {
      ablehnen(i, pos, mandat, SEPA_FEHLERCODES.DATUM_MONOTONIE_VERLETZT, "unterschriftsDatum ungültig oder nach Erstellungsdatum.", maskiert);
      continue;
    }

    // Fälligkeitsdatum & TARGET2-Vorlaufzeit.
    let faelligkeitsDatum = pos.faelligkeitsDatum ?? standardFaelligkeit;
    if (!datumGueltig(faelligkeitsDatum)) {
      ablehnen(i, pos, mandat, SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "faelligkeitsDatum fehlt oder ist ungültig.", maskiert);
      continue;
    }
    if (target2Pruefen && !istTarget2Bankarbeitstag(faelligkeitsDatum)) {
      if (autoTarget2Verschieben) {
        faelligkeitsDatum = naechsterTarget2Bankarbeitstag(faelligkeitsDatum);
      } else {
        ablehnen(i, pos, mandat, SEPA_FEHLERCODES.FAELLIGKEIT_KEIN_BANKARBEITSTAG, `ReqdColltnDt (${faelligkeitsDatum}) ist kein TARGET2-Bankarbeitstag.`, maskiert);
        continue;
      }
    }
    if (erstellungsDatum > faelligkeitsDatum) {
      ablehnen(i, pos, mandat, SEPA_FEHLERCODES.DATUM_MONOTONIE_VERLETZT, "faelligkeitsDatum liegt vor dem Erstellungsdatum.", maskiert);
      continue;
    }
    if (modus === "produktiv") {
      const zF = pruefeZahlungsFreigabe("LIVE_ZAHLUNG_FREIGEGEBEN", { faelligkeitsDatum });
      const sF = pruefeZahlungsFreigabe("SEPA_AUTO_EINZUG_ERLAUBT", { faelligkeitsDatum });
      const bF = pruefeZahlungsFreigabe("BUCHUNG_AKTIV", { faelligkeitsDatum });
      if (!zF.aktiv || !sF.aktiv || !bF.aktiv) {
        const sperre = !zF.aktiv ? zF : (!sF.aktiv ? sF : bF);
        ablehnen(
          i, pos, mandat,
          sperre.code === ADAPTER_FEHLERCODES.RUECKWIRKENDER_EINZUG_GESPERRT ? "RUECKWIRKENDER_EINZUG_GESPERRT" : SEPA_FEHLERCODES.LIVE_GESPERRT,
          sperre.grund || "Rückwirkender produktiver SEPA-Einzug ist gesperrt.",
          maskiert,
        );
        continue;
      }
    }
    if (target2Pruefen) {
      const sollVorlauf = minVorlaufOverride ?? SEPA_LEAD_TIME_TARGET2_STANDARD[schema][sequenzTyp];
      const istVorlauf = target2BankarbeitstageZwischen(erstellungsDatum, faelligkeitsDatum);
      if (istVorlauf === null || istVorlauf < sollVorlauf) {
        ablehnen(
          i, pos, mandat, SEPA_FEHLERCODES.VORLAUFZEIT_ZU_KURZ,
          `TARGET2-Vorlaufzeit zu kurz (${istVorlauf} Bankarbeitstage, mind. ${sollVorlauf} für ${schema}/${sequenzTyp}).`,
          maskiert,
        );
        continue;
      }
    }

    // Mandatsablauf (gueltigBis sowie 36-Monats-Inaktivität ab letzter Nutzung / Aktivierung / Unterschrift).
    if (mandat.gueltigBis !== undefined && mandat.gueltigBis !== null) {
      if (!datumGueltig(mandat.gueltigBis) || faelligkeitsDatum > mandat.gueltigBis) {
        ablehnen(i, pos, mandat, SEPA_FEHLERCODES.MANDAT_NICHT_AKTIV, "Mandat ist zum Fälligkeitsdatum abgelaufen (gueltigBis).", maskiert);
        continue;
      }
    }
    const inaktivAnker = mandat.letzterEinzugDatum ?? mandat.aktivierungsDatum ?? unterschriftsDatum;
    if (mandatInaktivAbgelaufen(inaktivAnker, faelligkeitsDatum)) {
      ablehnen(i, pos, mandat, SEPA_FEHLERCODES.MANDAT_NICHT_AKTIV, "Mandat ist nach >36 Monaten ohne Nutzung abgelaufen.", maskiert);
      continue;
    }

    // Pre-Notification-Frist.
    if (preNotifPruefen) {
      if (pos.versandDatum === undefined || pos.versandDatum === null) {
        ablehnen(i, pos, mandat, SEPA_FEHLERCODES.VORANKUENDIGUNG_UNGUELTIG, "versandDatum für Pre-Notification fehlt.", maskiert);
        continue;
      }
      const pnPruef = vorankuendigungFristPruefen({
        faelligkeitsDatum,
        versandDatum: pos.versandDatum,
        schema,
        ...(pos.cor1 !== undefined ? { cor1: pos.cor1 } : {}),
        ...(pos.mindestVorlaufTage !== undefined ? { mindestVorlaufTage: pos.mindestVorlaufTage } : {}),
      });
      if (!pnPruef.ok) {
        ablehnen(i, pos, mandat, pnPruef.code, pnPruef.fehler, maskiert);
        continue;
      }
    }

    // Duplikat-Einzugsschutz (Mandat+Rechnung+Versuch sowie Rechnung+Versuch über Ersatzmandate) & eindeutige EndToEndId.
    const versuch = pos.versuch === undefined ? 1 : pos.versuch;
    const dedupErg = einzugSchluesselErzeugen({ mandantId, mandatReferenz: refPruef.mandatReferenz, rechnungsNummer, versuch });
    if (!dedupErg.ok) {
      ablehnen(i, pos, mandat, dedupErg.code, dedupErg.fehler, maskiert);
      continue;
    }
    const rechnKey = rechnungsVersuchSchluessel(mandantId, rechnungsNummer, versuch);
    if (
      geseheneEinzugKeys.has(dedupErg.einzugSchluessel)
      || geseheneRechnungsKeys.has(rechnKey)
      || dedupHat(bereitsEingezogen, dedupErg.einzugSchluessel)
      || dedupHat(bereitsEingezogen, rechnKey)
    ) {
      ablehnen(i, pos, mandat, SEPA_FEHLERCODES.DUPLIKAT_EINZUG, "Doppelter Einzug für Rechnung/Versuch blockiert.", maskiert);
      continue;
    }
    let endToEndId = null;
    if (pos.endToEndId !== undefined) {
      const e2eRoh = mandatsReferenzPruefen(pos.endToEndId);
      if (e2eRoh.ok && E2E_GUELTIG_RE.test(e2eRoh.mandatReferenz)) {
        endToEndId = e2eRoh.mandatReferenz;
      }
    } else {
      const e2eErg = sepaEndToEndIdErzeugen({ rechnungsNummer, versuch });
      if (e2eErg.ok && E2E_GUELTIG_RE.test(e2eErg.endToEndId)) {
        endToEndId = e2eErg.endToEndId;
      }
    }
    if (!endToEndId) {
      ablehnen(i, pos, mandat, SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "EndToEndId fehlt oder entspricht nicht dem zulässigen ISO-Zeichensatz (ohne Leerzeichen/Apostroph).", maskiert);
      continue;
    }
    if (geseheneE2e.has(endToEndId.toLowerCase())) {
      ablehnen(i, pos, mandat, SEPA_FEHLERCODES.DUPLIKAT_EINZUG, "EndToEndId ist im Lauf bereits vergeben.", maskiert);
      continue;
    }

    const verwendungszweck = textSauber(pos.verwendungszweck ?? `${rechnungsNummer}`, 140, true);
    if (verwendungszweck === null || ibanMusterEnthalten(verwendungszweck)) {
      ablehnen(i, pos, mandat, SEPA_FEHLERCODES.EINGABE_UNGUELTIG, "verwendungszweck ungültig oder enthält Klartext-IBAN.", maskiert);
      continue;
    }
    if (betragErg.betragCent > lim.bankLimits.maxBetragCentJeDatei) {
      ablehnen(
        i, pos, mandat, SEPA_FEHLERCODES.BANK_LIMIT_UEBERSCHRITTEN,
        `Einzelbetrag (${betragErg.betragCent} Cent) überschreitet maxBetragCentJeDatei (${lim.bankLimits.maxBetragCentJeDatei} Cent).`,
        maskiert,
      );
      continue;
    }

    geseheneEinzugKeys.add(dedupErg.einzugSchluessel);
    geseheneRechnungsKeys.add(rechnKey);
    geseheneE2e.add(endToEndId.toLowerCase());
    akzeptiert.push({
      mandantId,
      rechnungsNummer,
      versuch,
      einzugSchluessel: dedupErg.einzugSchluessel,
      rechnungsSchluessel: rechnKey,
      endToEndId,
      mandatReferenz: refPruef.mandatReferenz,
      unterschriftsDatum,
      schema,
      sequenzTyp,
      faelligkeitsDatum,
      betragCent: betragErg.betragCent,
      basisBetragCent: betragErg.basisBetragCent,
      rabattCentGesamt: betragErg.rabattCentGesamt,
      vertragsPreisAenderungCent: betragErg.vertragsPreisAenderungCent,
      schuldnerName,
      schuldnerIban,
      schuldnerIbanMaskiert: maskiert,
      schuldnerBic,
      schuldnerAdresseXml: dbtrAdr.xml,
      verwendungszweck,
    });
  }

  if (alleOderNichts && abgelehnt.length > 0) {
    return fehler(
      SEPA_FEHLERCODES.LAUF_VALIDIERUNG_FEHLGESCHLAGEN,
      `Alle-oder-Nichts-Modus: ${abgelehnt.length} Position(en) abgelehnt; keine Dateien erzeugt.`,
      { abgelehnt, ausgeschlossen, bankLimits: lim.bankLimits, dateien: [], gesamtAnzahl: 0, gesamtBetragCent: 0 },
    );
  }

  if (akzeptiert.length === 0) {
    if (abgelehnt.length > 0) {
      return fehler(
        SEPA_FEHLERCODES.KEINE_GUELTIGEN_POSITIONEN,
        "Keine gültigen Positionen für den Sammeleinzug vorhanden.",
        { abgelehnt, ausgeschlossen, bankLimits: lim.bankLimits, dateien: [], gesamtAnzahl: 0, gesamtBetragCent: 0 },
      );
    }
    return {
      ok: true,
      modus,
      schemaVersion,
      istSynthetischeVorschau: modus !== "produktiv",
      buchungAktiv: buchungAktiv(),
      liveZahlungFreigegeben: liveZahlungFreigegeben(),
      autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
      bankLimits: lim.bankLimits,
      gesamtAnzahl: 0,
      gesamtBetragCent: 0,
      gesamtBetragIso: "0.00",
      dateien: [],
      abgelehnt,
      ausgeschlossen,
      einzugSchluesselListe: [],
      validierung: null,
      hinweise: lim.bankLimits.unbestaetigt
        ? ["Alle Positionen ausgeschlossen; Banklimits sind unbestätigt (unbestaetigt: true)."]
        : ["Alle Positionen ausgeschlossen."],
    };
  }

  const aufteilung = sepaSammelauftragAufteilen(akzeptiert, lim.bankLimits);
  if (!aufteilung.ok) return aufteilung;

  const glaeubigerObj = {
    name: gName,
    iban: gIban,
    bic: gBic,
    glaeubigerId: gIdPruef.glaeubigerId,
    adresseXml: gAdr.xml,
  };

  const dateien = aufteilung.teile.map((teil) => {
    const msgId = `${praefix}-${teil.schema}-${String(teil.teilIndex).padStart(3, "0")}`.slice(0, 35);
    const pmtBloecke = teil.pmtInfGruppen.map((g, gIdx) => {
      const pmtInfId = `${msgId}-P${String(gIdx + 1).padStart(2, "0")}`.slice(0, 35);
      return pmtInfXmlAusGruppe({ pmtInfId, gruppe: g, glaeubiger: glaeubigerObj, bicTag, ist08 });
    });
    const kommentar = modus === "produktiv"
      ? "<!-- SEPA PAIN.008 LAUF -->"
      : "<!-- SYNTHETISCHE VORSCHAU - KEIN ZAHLUNGSAUFTRAG - LIVE_ZAHLUNG_FREIGEGEBEN=false -->";
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
${kommentar}
<Document xmlns="${docNs}">
  <CstmrDrctDbtInitn>
    <GrpHdr>
      <MsgId>${sepaXmlEscape(msgId)}</MsgId>
      <CreDtTm>${sepaXmlEscape(eingabe.erstellungsZeitIso)}</CreDtTm>
      <NbOfTxs>${teil.anzahl}</NbOfTxs>
      <CtrlSum>${teil.betragIso}</CtrlSum>
      <InitgPty><Nm>${sepaXmlEscape(gName)}</Nm></InitgPty>
    </GrpHdr>
${pmtBloecke.join("\n")}
  </CstmrDrctDbtInitn>
</Document>`;
    const sha256 = createHash("sha256").update(xml, "utf8").digest("hex");
    return {
      dateiIndex: teil.teilIndex,
      msgId,
      schema: teil.schema,
      anzahl: teil.anzahl,
      ctrlSumCent: teil.ctrlSumCent,
      betragIso: teil.betragIso,
      pmtInfAnzahl: teil.pmtInfGruppen.length,
      sha256,
      xml,
      transaktionen: teil.positionen.map((p) => ({
        mandantId: p.mandantId,
        rechnungsNummer: p.rechnungsNummer,
        versuch: p.versuch,
        einzugSchluessel: p.einzugSchluessel,
        endToEndId: p.endToEndId,
        mandatReferenz: p.mandatReferenz,
        ibanMaskiert: p.schuldnerIbanMaskiert,
        schema: p.schema,
        sequenzTyp: p.sequenzTyp,
        faelligkeitsDatum: p.faelligkeitsDatum,
        betragCent: p.betragCent,
        basisBetragCent: p.basisBetragCent,
        rabattCentGesamt: p.rabattCentGesamt,
        vertragsPreisAenderungCent: p.vertragsPreisAenderungCent,
      })),
    };
  });

  const validierung = sepaPain008LaufValidieren({
    modus,
    dateien,
    bankLimits: lim.bankLimits,
    target2Pruefen,
    keineGemischtenSchemas: true,
  });
  if (!validierung.ok) {
    return fehler(
      SEPA_FEHLERCODES.LAUF_VALIDIERUNG_FEHLGESCHLAGEN,
      "Erzeugte SEPA-Dateien haben die Laufvalidierung nicht bestanden.",
      { validierung, abgelehnt, ausgeschlossen, bankLimits: lim.bankLimits },
    );
  }

  const einzugSchluesselListe = akzeptiert.map((p) => p.einzugSchluessel);
  if (einzugKeysEintragen && bereitsEingezogen) {
    for (const p of akzeptiert) {
      const eintrag = {
        mandantId: p.mandantId,
        rechnungsNummer: p.rechnungsNummer,
        versuch: p.versuch,
        betragCent: p.betragCent,
        faelligkeitsDatum: p.faelligkeitsDatum,
        erstellungsDatum,
      };
      dedupEintragen(bereitsEingezogen, p.einzugSchluessel, eintrag);
      dedupEintragen(bereitsEingezogen, p.rechnungsSchluessel, eintrag);
    }
  }

  return {
    ok: true,
    modus,
    schemaVersion,
    istSynthetischeVorschau: modus !== "produktiv",
    buchungAktiv: buchungAktiv(),
    liveZahlungFreigegeben: liveZahlungFreigegeben(),
    autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
    bankLimits: lim.bankLimits,
    gesamtAnzahl: aufteilung.gesamtAnzahl,
    gesamtBetragCent: aufteilung.gesamtBetragCent,
    gesamtBetragIso: aufteilung.gesamtBetragIso,
    dateien,
    abgelehnt,
    ausgeschlossen,
    einzugSchluesselListe,
    validierung,
    hinweise: validierung.hinweise,
  };
}
