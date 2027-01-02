/* ==========================================================================
   BANK- / SEPA- / ABGLEICH-VERWALTUNG (W11-UI, § 5.6)

   Eigenständige Betreiber-API auf Basis bestehender Sicherungs-, 2FA- und
   Rechnungsbausteine:
     - Liest `zahlung:zustand` ausschließlich lesend (kein paralleles Buchhaltungs-
       oder Rechnungssystem).
     - Speichert Vorschau-Läufe, Import-Metadaten, Abgleichs- und Auditdaten
       Mutex-serialisiert unter `bank:abgleich:zustand` (bewusst getrennt vom
       Core-Engine-Key `BANK_ABGLEICH_SPEICHER_KEY` = `bank:abgleich:konto`
       in `server/lib/bank/bank-abgleich.mjs`; siehe C-08 / wr14-E2E).
     - Injizierbare Abhängigkeiten (`erzeugeBankAbgleichHandler(deps)`) für
       die spätere Anbindung von `server/lib/bank/*` (PR #921).
     - Harte Sperren bleiben strikt geschlossen:
         LIVE_ZAHLUNG_FREIGEGEBEN = false
         SEPA_AUTO_EINZUG_ERLAUBT = false
         BUCHUNG_AKTIV            = false
         SELBSTBUCHUNG_FREIGEGEBEN = false
       Live-Übertragungen und automatische Einzüge werden immer mit 403
       (`LIVE_GESPERRT`) abgewiesen.
     - Manueller XML-Import arbeitet fail-closed: ohne injizierten Parser -> 503
       (`PARSER_NICHT_VERFUEGBAR`), bei XXE/Übergröße/Defekt -> 422/413.
     - Keine Klartext-IBAN, keine BIC, keine Secrets in Zustand, Logs oder Antworten.
   ========================================================================== */

import { createHash, randomBytes } from "node:crypto";
import { getStore } from "../lib/ablage.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { voruebergehend } from "../lib/bestand.mjs";
import { betreiberPflicht, betreiberFaktorFrisch } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { bremse, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { auditDetailsBereinigen, MANDAT_PRUEFEN_CODES, mandatZielStatusFuerRCode } from "../lib/zahlungsadapter.mjs";
import { istFreigegeben } from "../lib/betreiber-freigaben-leser.mjs";
import { unterRaumsperre, SPERRE_ZEITGRENZE, SPERRE_GESTOPPT } from "../lib/raumsperre.mjs";
import { bestandLesenStreng } from "../lib/bestand.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import {
  qaBetreiberRaum,
  qaRaumMandanten,
  raeumeMitMandant,
  eintragPasstZuRaum,
  istEinzelRaum,
  brauchtEinzelRaumPruefung,
} from "../lib/qa-raum.mjs";
import { zahlungLesen, ruecklastschriftAusBankEreignisBuchen } from "./zahlungsstatus.mjs";
import { iso20022XmlParsen } from "../lib/bank/iso20022-leser.mjs";
import { bankKonfigAusUmgebung } from "../lib/bank/bank-konfig.mjs";
import { GRENKE_BANK_PROFIL, protokollNameNormalisieren, grenkeProfilStatusLesen } from "../lib/bank/grenke-profil.mjs";
import { bankTreiberVertragPruefen, erzeugeBankSchnittstelle } from "../lib/bank/bank-schnittstelle.mjs";
import {
  bankSidecarKonfigAusUmgebung,
  erzeugeBankSidecarTreiberAusUmgebung,
  BANK_SIDECAR_DOWNLOAD_ARTEN,
} from "../lib/bank/bank-sidecar-treiber.mjs";
import {
  ABRECHNUNG_ZUSTAND_KEY,
  abrechnungZustandValidieren,
  abgleichMitAbrechnungSynchronisieren,
  rCodeNormalisieren,
} from "../lib/bank/bank-abgleich.mjs";
import { csvKontoauszugParsen } from "../lib/bank/csv-kontoauszug-leser.mjs";
import { rechnungSaldoBerechnen, zustandErstellen } from "../lib/abrechnung/korrektur-mahnwesen.mjs";
import { kanonischenAbrechnungZustandLaden } from "../lib/abrechnung/rechnungen-bruecke.mjs";
import {
  sepaSammelEinzugErstellen,
  vorankuendigungFristPruefen,
} from "../lib/sepa-mandat.mjs";
import {
  SEPA_ABLAGE_FEHLERCODES,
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
  ibanReferenzAufloesen,
  zahlungsartFallbackHinweisFuerMandat,
} from "../lib/sepa-mandat-ablage.mjs";
import { ABRECHNUNG_ZUSTAND_SPERRE } from "./abrechnung.mjs";

/**
 * C-08: HTTP-API-Depot (`zahlungslaeufe`, `einzuege`, `zahlungseingaenge`,
 * `ruecklastschriften`, `ungeklaerte`, `importHistorie`, `importHashes`,
 * `letzterBankabruf`, `audit`). Bewusst getrennt vom Core-Engine-Speicherkey
 * `BANK_ABGLEICH_SPEICHER_KEY` (`"bank:abgleich:konto"`) in
 * `server/lib/bank/bank-abgleich.mjs` (Vertrag:
 * `pruefungen/wr14-abgleich-mahnwesen-e2e.test.js:136-138`).
 */
export const BANK_ABGLEICH_SCHLUESSEL = "bank:abgleich:zustand";
export const BANK_ABGLEICH_SPERRE = "@bank-abgleich";
export const ABRECHNUNG_SYNC_SPERRE = ABRECHNUNG_ZUSTAND_SPERRE;
export const BANK_ABGLEICH_VERSION = 1;

class StoreBeschaedigtFehler extends Error {
  constructor(message, code = "STORE_BESCHAEDIGT") {
    super(message || "Buchhaltungszustand ist beschädigt (fail-closed).");
    this.name = "StoreBeschaedigtFehler";
    this.code = code;
    this.status = 503;
  }
}

export const BANK_ABGLEICH_PFADE = Object.freeze([
  "/api/bank-abgleich/uebersicht",
  "/api/bank-abgleich/lauf-vorbereiten",
  "/api/bank-abgleich/import",
  "/api/bank-abgleich/klaeren",
  "/api/bank-abgleich/status",
  "/api/bank-abgleich/mandate",
  "/api/bank-abgleich/mandate/detail",
  "/api/bank-abgleich/mandate/status",
  "/api/bank-abgleich/vorankuendigungen",
  "/api/bank-abgleich/vorankuendigungen/status",
  "/api/bank-abgleich/einreichung",
]);

export const BANK_FORMATE = Object.freeze([
  "camt.052",
  "camt.053",
  "camt.054",
  "pain.002",
  "csv",
]);

export const BANK_SPERREN = Object.freeze({
  get LIVE_ZAHLUNG_FREIGEGEBEN() { return istFreigegeben("LIVE_ZAHLUNG_FREIGEGEBEN") === true; },
  get SEPA_AUTO_EINZUG_ERLAUBT() { return istFreigegeben("SEPA_AUTO_EINZUG_ERLAUBT") === true; },
  get BUCHUNG_AKTIV() { return istFreigegeben("BUCHUNG_AKTIV") === true; },
  get SELBSTBUCHUNG_FREIGEGEBEN() { return istFreigegeben("SELBSTBUCHUNG_FREIGEGEBEN") === true; },
});

export const JSON_MAX_BYTES = 64 * 1024;
export const XML_MAX_BYTES = 512 * 1024;
export const CSV_MAX_BYTES = XML_MAX_BYTES;
export const IMPORT_JSON_MAX_BYTES = 768 * 1024;
export const BEGRUENDUNG_MIN = 10;
export const BEGRUENDUNG_MAX = 500;
const BANK_EINTRAG_CAP = 5000;
const AUDIT_CAP = 10000;
const PARSER_ARRAY_MAX = 2000;
const LISTE_AUSGABE_MAX = 100;

const PFAD_MENGE = new Set(BANK_ABGLEICH_PFADE);
const FORMAT_MENGE = new Set(BANK_FORMATE);
const UNGKLAERT_ARTEN = new Set([
  "crdt_eur_gebucht",
  "pain002_rjct",
  "nicht_gebucht",
  "waehrung_konflikt",
  "gebuehr",
  "ruecklastschrift",
  "sammel_unvollstaendig",
]);
const WAEHRUNG_ISO_RE = /^[A-Z]{3}$/;
const CDT_DBT_WERTE = new Set(["CRDT", "DBIT"]);
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const ID_RE = /^[A-Za-z0-9._:-]{1,80}$/;
const MONAT_RE = /^(\d{4})-(\d{2})$/;
const TAG_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const STEUERZEICHEN_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/; // eslint-disable-line no-control-regex
const STEUERZEICHEN_GLOBAL_RE = new RegExp(`${STEUERZEICHEN_RE.source}+`, "g");
const XML_VERBOTEN_RE = /<!\s*(?:DOCTYPE|ENTITY|ELEMENT|ATTLIST)\b/i;
const XML_START_RE = /^[\uFEFF\s]*<(?:[?]xml\b|[A-Za-z_][A-Za-z0-9_.:-]*[\s>/])/;
const DATEINAME_ERLAUBT_RE = /[^A-Za-z0-9._-]/g;

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const storeStandard = () => getStore({ name: "centric", consistency: "strong" });
const neueId = (praefix) => `${praefix}_${randomBytes(6).toString("hex")}`;
const jetztIsoStandard = () => new Date().toISOString(); // zeit-ok: Serverzeitstempel für Audit und Abgleich

const runde2 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 100) / 100 : 0);

function jsonAntwort(daten, status = 200, extraKopf = null) {
  return new Response(JSON.stringify(daten), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...(extraKopf || {}),
    },
  });
}

function fehler(status, code, text, extra = {}) {
  return jsonAntwort({ ok: false, code, fehler: text, ...extra }, status);
}

function methodenFehler(erlaubt) {
  return jsonAntwort({ ok: false, code: "METHODE_NICHT_ERLAUBT", fehler: "Methode nicht erlaubt." }, 405, {
    allow: erlaubt,
  });
}

function hatVerbotenenSchluessel(wert) {
  if (!wert || typeof wert !== "object") return false;
  const gesehen = new WeakSet();
  const stapel = [wert];
  while (stapel.length) {
    const x = stapel.pop();
    if (gesehen.has(x)) continue;
    gesehen.add(x);
    if (Array.isArray(x)) {
      for (const item of x) if (item && typeof item === "object") stapel.push(item);
    } else {
      for (const schl of Object.keys(x)) {
        if (VERBOTENE_SCHLUESSEL.has(schl)) return true;
        const v = x[schl];
        if (v && typeof v === "object") stapel.push(v);
      }
    }
  }
  return false;
}

const IBAN_MUSTER_RE = /\b[A-Z]{2}\d{2}(?:[ \t-][A-Z0-9]{4}){2,7}(?:[ \t-][A-Z0-9]{1,4})?\b|\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/gi;

function ibanTextMaskieren(wert) {
  if (typeof wert !== "string") return "";
  return wert.replace(IBAN_MUSTER_RE, (treffer) => {
    let kandidat = treffer;
    let suffix = "";
    const letzteGruppe = /([ \t-]([a-z]{1,4}))$/.exec(kandidat);
    if (letzteGruppe) {
      const rest = kandidat.slice(0, letzteGruppe.index).replace(/[ \t-]/g, "");
      if (rest.length >= 15 && rest.length <= 34) {
        suffix = letzteGruppe[1];
        kandidat = kandidat.slice(0, letzteGruppe.index);
      }
    }
    const kompakt = kandidat.replace(/[ \t-]/g, "");
    if (kompakt.length < 15 || kompakt.length > 34) return treffer;
    return `[IBAN]${suffix}`;
  });
}

function textBereinigen(wert, max = 300, min = 0) {
  if (typeof wert !== "string") return null;
  const roh = wert.trim();
  if (roh.length < min || roh.length > max || STEUERZEICHEN_RE.test(roh)) return null;
  const sauber = auditDetailsBereinigen(roh);
  return typeof sauber === "string" ? sauber.slice(0, max) : null;
}

function rechnungsNummerSicher(wert, rueckfall = "") {
  const sauber = textBereinigen(String(wert || ""), 80);
  if (sauber) return sauber;
  const fb = textBereinigen(String(rueckfall || ""), 80);
  return fb || "";
}

function referenzKurzSauber(primaer, sekundaer = "", max = 140) {
  const rein = (wert) => {
    if (typeof wert !== "string") return "";
    const ohneSteuer = wert.replace(STEUERZEICHEN_GLOBAL_RE, " ");
    const maskiert = ibanTextMaskieren(ohneSteuer).trim();
    if (!maskiert) return "";
    const ber = auditDetailsBereinigen(maskiert);
    return typeof ber === "string" ? ber.trim() : "";
  };
  const p = rein(primaer);
  const s = rein(sekundaer);
  const kombiniert = p && s && !p.includes(s) && p.length + 1 + s.length <= max
    ? `${p} ${s}`
    : (p || s);
  if (kombiniert.length <= max) return kombiniert;
  let gekuerzt = kombiniert.slice(0, max);
  gekuerzt = gekuerzt.replace(/\s*\[(?:IBAN|IBA|IB|I)?$/i, "");
  const letzterIbanRest = /(?:^|[\s,;:])[A-Z]{2}\d{2}(?:(?:[ \t-][A-Z0-9]{4})+(?:[ \t-][A-Z0-9]{1,4})?|[A-Z0-9]{10,})$/i.exec(gekuerzt);
  if (letzterIbanRest && letzterIbanRest.index >= 0) {
    gekuerzt = gekuerzt.slice(0, letzterIbanRest.index);
  }
  return gekuerzt.trimEnd();
}

function deterministischeId(praefix, teile) {
  const hash = createHash("sha256").update(JSON.stringify(teile)).digest("hex").slice(0, 16);
  return `${praefix}_${hash}`;
}

function dateinameBereinigen(wert, fallback = "manuell.xml") {
  if (typeof wert !== "string") return fallback;
  const basis = wert.split(/[/\\]/).pop() || "";
  const sauber = basis.trim().replace(DATEINAME_ERLAUBT_RE, "_").slice(0, 120);
  return sauber || fallback;
}

function gebuehrenInfoAus(quelle, fallbackWaehrung = null) {
  const roh = quelle && quelle.gebuehrenCent !== undefined && quelle.gebuehrenCent !== null
    ? quelle.gebuehrenCent
    : (quelle && quelle.gebuehrCent !== undefined && quelle.gebuehrCent !== null ? quelle.gebuehrCent : 0);
  const gebuehrenCent = Number.isSafeInteger(roh) ? roh : 0;
  const gebuehrCent = quelle && Number.isSafeInteger(quelle.gebuehrCent) && quelle.gebuehrCent !== 0
    ? quelle.gebuehrCent
    : (gebuehrenCent !== 0 ? gebuehrenCent : null);
  const ccyRoh = quelle && typeof quelle.gebuehrenWaehrung === "string"
    ? quelle.gebuehrenWaehrung.trim().toUpperCase()
    : (gebuehrenCent !== 0 && typeof fallbackWaehrung === "string" ? fallbackWaehrung.trim().toUpperCase() : "");
  const gebuehrenWaehrung = /^[A-Z]{3}$/.test(ccyRoh) ? ccyRoh : null;
  const gebuehrenDetails = Array.isArray(quelle && quelle.gebuehrenDetails)
    ? quelle.gebuehrenDetails.slice(0, 50).filter(istObjekt).map((d) => auditDetailsBereinigen(d))
    : [];
  return { gebuehrenCent, gebuehrCent, gebuehrenWaehrung, gebuehrenDetails };
}

function hatEigeneGebuehren(eintrag) {
  if (!istObjekt(eintrag)) return false;
  const hatBetrag = (eintrag.gebuehrenCent !== undefined && eintrag.gebuehrenCent !== null && eintrag.gebuehrenCent !== 0)
    || (eintrag.gebuehrCent !== undefined && eintrag.gebuehrCent !== null && eintrag.gebuehrCent !== 0);
  return hatBetrag || (Array.isArray(eintrag.gebuehrenDetails) && eintrag.gebuehrenDetails.length > 0);
}

async function abrechnungStoreVorabPruefen(store) {
  let roh;
  try {
    roh = await store.get(ABRECHNUNG_ZUSTAND_KEY, { type: "json" });
  } catch {
    return { ok: false, code: "STORE_BESCHAEDIGT", fehler: "Buchhaltungszustand konnte nicht gelesen werden (fail-closed)." };
  }
  return abrechnungZustandValidieren(roh);
}

function standardCsvParser(csv, { maxBytes = CSV_MAX_BYTES } = {}) {
  return csvKontoauszugParsen(csv, { maxBytes });
}

function csvParserAntwortZuNormal(erg, sha256 = "") {
  if (!istObjekt(erg)) {
    return { ok: false, code: "CSV_UNGUELTIG", fehler: "Ungültige CSV-Parser-Antwort." };
  }
  if (erg.ok === false) {
    return {
      ok: false,
      code: textBereinigen(String(erg.code || "CSV_UNGUELTIG"), 60) || "CSV_UNGUELTIG",
      fehler: textBereinigen(String(erg.fehler || "Die CSV-Datei konnte nicht verarbeitet werden."), 240) || "CSV ungültig.",
    };
  }
  if (!Array.isArray(erg.eintraege)) {
    return { ok: false, code: "CSV_UNGUELTIG", fehler: "CSV-Einträge fehlen." };
  }
  const zahlungseingaenge = [];
  const ruecklastschriften = [];
  const ungeklaerte = [];
  const einzuege = [];
  const basisHash = String(erg.sha256 || sha256 || "").slice(0, 12);

  for (let i = 0; i < erg.eintraege.length; i++) {
    const e = erg.eintraege[i];
    if (!istObjekt(e)) continue;
    const datum = datumKurz(e.buchungstag || e.wertstellung || "");
    const ccy = typeof e.waehrung === "string" ? e.waehrung.trim().toUpperCase() : "";
    const betragCent = Number.isSafeInteger(e.betragCent) ? Math.abs(e.betragCent) : 0;
    const betragEuro = runde2(betragCent / 100);
    const sollHaben = String(e.sollHaben || "").trim().toUpperCase();
    const ref = referenzKurzSauber(String(e.endToEndId || e.verwendungszweck || e.id || `csv-${e.rohZeileNr || i + 1}`), "", 140);
    const rlRef = referenzKurzSauber(
      String(e.verwendungszweck || ""),
      String(e.endToEndId || ""),
      140,
    ) || referenzKurzSauber(String(e.id || `csv-${e.rohZeileNr || i + 1}`), "", 140);
    const gebInfo = gebuehrenInfoAus(e, ccy);
    const istRl = e.istRuecklastschrift === true || (sollHaben === "DBIT" && Boolean(e.rsnCd));

    if (istRl) {
      if (ccy !== "EUR") {
        ungeklaerte.push({
          id: deterministischeId("uk", ["csv", basisHash, "ccy-rl", ccy, ref, betragEuro, i]),
          datum,
          betragEuro,
          referenz: ref,
          grund: `Währungskonflikt (${ccy || "unbekannt"})`,
          art: "waehrung_konflikt",
          waehrung: ccy || null,
          cdtDbtInd: CDT_DBT_WERTE.has(sollHaben) ? sollHaben : null,
          gebucht: true,
        });
      } else {
        const normCode = rCodeNormalisieren(e.rsnCd);
        ruecklastschriften.push({
          id: deterministischeId("rl", ["csv", basisHash, ref, normCode.rCode, normCode.rohCode || "", betragEuro, i]),
          datum,
          betragEuro,
          referenz: rlRef,
          grundcode: normCode.rCode,
          rCode: normCode.rCode,
          rCodeKategorie: normCode.rCodeKategorie,
          rohCode: normCode.rohCode,
          hinweis: textBereinigen(ibanTextMaskieren(String(e.addtlInf || e.verwendungszweck || "")), 240) || "",
          mandatPruefenEmpfohlen: MANDAT_PRUEFEN_CODES.has(normCode.rCode),
          gebuehrCent: gebInfo.gebuehrCent,
          gebuehrenCent: gebInfo.gebuehrenCent,
          gebuehrenWaehrung: gebInfo.gebuehrenWaehrung,
          gebuehrenDetails: gebInfo.gebuehrenDetails,
          mahnstopp: true,
        });
      }
    } else if (sollHaben === "CRDT" && betragCent > 0) {
      if (ccy !== "EUR") {
        ungeklaerte.push({
          id: deterministischeId("uk", ["csv", basisHash, "ccy", ccy, ref, betragEuro, i]),
          datum,
          betragEuro,
          referenz: ref,
          grund: `Währungskonflikt (${ccy || "unbekannt"})`,
          art: "waehrung_konflikt",
          waehrung: ccy || null,
          cdtDbtInd: "CRDT",
          gebucht: true,
        });
      } else {
        zahlungseingaenge.push({
          id: deterministischeId("ze", ["csv", basisHash, ref, betragEuro, i]),
          datum,
          betragEuro,
          referenz: ref,
          ...(gebInfo.gebuehrenCent !== 0 ? {
            gebuehrenCent: gebInfo.gebuehrenCent,
            gebuehrenWaehrung: gebInfo.gebuehrenWaehrung,
            gebuehrenDetails: gebInfo.gebuehrenDetails,
          } : {}),
        });
      }
    } else {
      ungeklaerte.push({
        id: deterministischeId("uk", ["csv", basisHash, "unbekannt", ref, betragEuro, i]),
        datum,
        betragEuro,
        referenz: ref,
        grund: "CSV-Zeile ohne eindeutige Zahlungszuordnung",
        art: "nicht_gebucht",
        waehrung: ccy || null,
        cdtDbtInd: CDT_DBT_WERTE.has(sollHaben) ? sollHaben : null,
        gebucht: false,
      });
    }
  }
  return { ok: true, zahlungseingaenge, ruecklastschriften, ungeklaerte, einzuege };
}

function monatGueltig(s) {
  if (typeof s !== "string") return false;
  const m = MONAT_RE.exec(s);
  if (!m) return false;
  const mo = Number(m[2]);
  return Number(m[1]) >= 2000 && mo >= 1 && mo <= 12;
}

function datumKurz(wert) {
  if (typeof wert !== "string") return "";
  const kopf = wert.slice(0, 10);
  return TAG_RE.test(kopf) ? kopf : "";
}

function betragWert(wert) {
  const n = Number(wert);
  return Number.isFinite(n) && n >= 0 ? runde2(n) : 0;
}

function akteurHash(sitzung) {
  if (sitzung && typeof sitzung.konto === "string" && sitzung.konto) {
    return `konto:${createHash("sha256").update(sitzung.konto).digest("hex").slice(0, 12)}`;
  }
  return "betreiber";
}

/* Dynamische Laufzeit-Auswertung gegen betreiber-freigaben.mjs (Default fail-closed false). */
function sperrenStand() {
  return {
    LIVE_ZAHLUNG_FREIGEGEBEN: istFreigegeben("LIVE_ZAHLUNG_FREIGEGEBEN") === true,
    SEPA_AUTO_EINZUG_ERLAUBT: istFreigegeben("SEPA_AUTO_EINZUG_ERLAUBT") === true,
    BUCHUNG_AKTIV: istFreigegeben("BUCHUNG_AKTIV") === true,
    SELBSTBUCHUNG_FREIGEGEBEN: istFreigegeben("SELBSTBUCHUNG_FREIGEGEBEN") === true,
  };
}

function autoSperrenStand() {
  return {
    AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN: istFreigegeben("AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN") === true,
    AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN: istFreigegeben("AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN") === true,
    AUTO_MAHNUNG_LIVE_FREIGEGEBEN: istFreigegeben("AUTO_MAHNUNG_LIVE_FREIGEGEBEN") === true,
  };
}

function liveBankFreigabeBewerten(deps = {}) {
  const sperren = sperrenStand();
  const autoSperren = autoSperrenStand();
  const profil = istObjekt(deps.profil) ? deps.profil : GRENKE_BANK_PROFIL;
  const profilStatus = grenkeProfilStatusLesen(profil);
  const blocker = [];
  for (const [k, v] of Object.entries(sperren)) {
    if (v !== true) blocker.push(`${k}_FALSE`);
  }
  if (!profilStatus.bestaetigt) blocker.push("GRENKE_PROFIL_UNBESTAETIGT");
  if (!profilStatus.liveZulaessig) blocker.push("GRENKE_PROFIL_LIVE_NICHT_ZULAESSIG");
  return {
    erlaubt: blocker.length === 0,
    sperren,
    autoSperren,
    profilStatus,
    blocker,
  };
}

function liveUebertragungErlaubt(deps = {}) {
  return liveBankFreigabeBewerten(deps).erlaubt;
}

/**
 * Standard-Statusabfrage auf Basis von `bankKonfigAusUmgebung()` und `GRENKE_BANK_PROFIL`
 * (keine Secrets/URLs/Klartext-IBANs; `unbestaetigt: true` bleibt erhalten).
 */
function standardStatusFn() {
  const konfig = bankKonfigAusUmgebung();
  const protokollNorm = protokollNameNormalisieren(konfig.protokoll || GRENKE_BANK_PROFIL.kanal);
  const profilStatus = grenkeProfilStatusLesen(GRENKE_BANK_PROFIL);
  const konfigModus = ["aus", "test", "produktiv"].includes(konfig.modus) ? konfig.modus : "aus";
  return {
    verifizierungsstatus: profilStatus.unbestaetigt
      ? "unbestaetigt"
      : (konfigModus === "produktiv" && profilStatus.liveZulaessig ? "produktiv_bereit" : "test_bereit"),
    unbestaetigt: profilStatus.unbestaetigt === true,
    konfigOk: konfig.ok === true,
    konfigModus,
    protokollNorm,
    bankProfilId: GRENKE_BANK_PROFIL.profilId,
    ibanMaskiert: konfig.ibanMaskiert || "",
  };
}

/**
 * Standard-XML-Parser über den abhängigkeitsfreien ISO-20022-Leser (`server/lib/bank/iso20022-leser.mjs`).
 * Invarianten:
 *   1. `pain.002` erzeugt NIEMALS `zahlungseingaenge`.
 *   2. Sammelgutschriften ohne vollständige `TxDtls`, nicht gebuchte Einträge und
 *      Betrags-/Währungskonflikte landen zwingend in `ungeklaerte`.
 * @param {{ xml: string, format: string, dateiname?: string, sha256?: string }} eingabe
 */
function standardXmlParser({ xml, format, sha256 = "" }) {
  const parsed = iso20022XmlParsen(xml, { maxBytes: XML_MAX_BYTES });
  if (parsed.typ !== format) {
    throw new Error("ISO20022_FORMAT_ABWEICHUNG");
  }
  const zahlungseingaenge = [];
  const ruecklastschriften = [];
  const ungeklaerte = [];
  const einzuege = [];
  const basisHash = (parsed.sha256 || sha256 || "").slice(0, 12);

  if (parsed.typ === "pain.002") {
    for (let i = 0; i < parsed.statusMeldungen.length; i++) {
      const m = parsed.statusMeldungen[i];
      const betragEuro = Number.isSafeInteger(m.betragCent) && m.betragCent > 0 ? runde2(m.betragCent / 100) : 0;
      const ref = m.origEndToEndId || m.origPmtInfId || m.origMsgId || m.msgId || "";
      const datum = datumKurz(m.reqdColltnDt || parsed.creDtTm || "");
      if (m.status === "RJCT") {
        const mWaehrung = typeof m.waehrung === "string" && WAEHRUNG_ISO_RE.test(m.waehrung.trim().toUpperCase())
          ? m.waehrung.trim().toUpperCase()
          : null;
        ungeklaerte.push({
          id: deterministischeId("uk", [format, basisHash, "rjct", m.ebene, ref, m.rsnCd || "", i]),
          datum,
          betragEuro,
          referenz: ref,
          grund: `pain.002 Ablehnung (RJCT${m.rsnCd ? `: ${m.rsnCd}` : ""})`,
          art: "pain002_rjct",
          waehrung: mWaehrung,
          cdtDbtInd: null,
          gebucht: false,
        });
      } else {
        einzuege.push({
          id: deterministischeId("ez", [format, basisHash, m.ebene, ref, m.status || "", i]),
          datum,
          betragEuro,
          status: m.status === "PDNG" || m.status === "RCVD" ? "ausstehend" : "eingereicht",
          referenz: ref,
        });
      }
    }
    return { ok: true, zahlungseingaenge, ruecklastschriften, ungeklaerte, einzuege };
  }

  for (let nIdx = 0; nIdx < parsed.eintraege.length; nIdx++) {
    const ntry = parsed.eintraege[nIdx];
    const datum = datumKurz(ntry.buchungsDatum || ntry.valutaDatum || parsed.creDtTm || "");
    const ntryEuro = Number.isSafeInteger(ntry.betragCent) ? runde2(ntry.betragCent / 100) : 0;
    const ntryRef = ntry.acctSvcrRef || ntry.ntryRef || ntry.endToEndId || ntry.ustrd || "";

    if (!ntry.gebucht) {
      ungeklaerte.push({
        id: deterministischeId("uk", [format, basisHash, "unbooked", ntryRef, ntry.status || "", nIdx]),
        datum,
        betragEuro: ntryEuro,
        referenz: ntryRef,
        grund: `Nicht gebucht (${ntry.status || "unbekannt"})`,
        art: "nicht_gebucht",
        waehrung: ntry.waehrung || null,
        cdtDbtInd: CDT_DBT_WERTE.has(ntry.cdtDbtInd) ? ntry.cdtDbtInd : null,
        gebucht: false,
      });
      continue;
    }

    if (ntry.istSammel && (ntry.sammelOhneDetails || ntry.sammelUnvollstaendig || ntry.txDetails.length === 0)) {
      const grund = ntry.waehrungsKonflikt
        ? "Währungskonflikt in Sammelbuchung"
        : (ntry.sammelUnvollstaendig ? "Sammelgutschrift unvollständig oder Summe abweichend" : "Sammelgutschrift wartet auf camt.054");
      ungeklaerte.push({
        id: deterministischeId("uk", [format, basisHash, "batch", ntryRef, ntryEuro, nIdx]),
        datum,
        betragEuro: ntryEuro,
        referenz: ntryRef,
        grund,
        art: ntry.waehrungsKonflikt ? "waehrung_konflikt" : "sammel_unvollstaendig",
        waehrung: ntry.waehrung || null,
        cdtDbtInd: CDT_DBT_WERTE.has(ntry.cdtDbtInd) ? ntry.cdtDbtInd : null,
        gebucht: true,
      });
      continue;
    }

    if (!ntry.istSammel && (ntry.sammelUnvollstaendig || ntry.waehrungsKonflikt || ntry.betragsOderWaehrungsKonflikt || !ntry.waehrung)) {
      ungeklaerte.push({
        id: deterministischeId("uk", [format, basisHash, "conflict", ntryRef, ntryEuro, nIdx]),
        datum,
        betragEuro: ntryEuro,
        referenz: ntryRef,
        grund: ntry.waehrungsKonflikt || !ntry.waehrung ? "Währungskonflikt" : "Betrags- oder Richtungskonflikt",
        art: ntry.waehrungsKonflikt || !ntry.waehrung ? "waehrung_konflikt" : "nicht_gebucht",
        waehrung: ntry.waehrung || null,
        cdtDbtInd: CDT_DBT_WERTE.has(ntry.cdtDbtInd) ? ntry.cdtDbtInd : null,
        gebucht: true,
      });
      continue;
    }

    const txListe = ntry.txDetails.length > 0
      ? ntry.txDetails
      : [{
        acctSvcrRef: ntry.acctSvcrRef,
        endToEndId: ntry.endToEndId,
        betragCent: ntry.betragCent,
        waehrung: ntry.waehrung,
        cdtDbtInd: ntry.cdtDbtInd,
        ustrd: ntry.ustrd,
        rsnCd: ntry.rsnCd,
        addtlInf: ntry.addtlInf,
        gebuehrCent: ntry.gebuehrCent,
        gebuehrenCent: ntry.gebuehrenCent,
        gebuehrenWaehrung: ntry.gebuehrenWaehrung,
        gebuehrenDetails: ntry.gebuehrenDetails,
      }];
    const ntryHatGeb = hatEigeneGebuehren(ntry);

    for (let tIdx = 0; tIdx < txListe.length; tIdx++) {
      const tx = txListe[tIdx];
      const cdtDbt = tx.cdtDbtInd || ntry.cdtDbtInd;
      const ccy = String(tx.waehrung || ntry.waehrung || "").trim().toUpperCase();
      const txCent = Number.isSafeInteger(tx.betragCent) ? tx.betragCent : ntry.betragCent;
      const txEuro = Number.isSafeInteger(txCent) ? runde2(txCent / 100) : 0;
      const ref = tx.endToEndId || tx.ustrd || tx.acctSvcrRef || ntryRef;
      const rlText = tx.ustrd || ntry.ustrd || "";
      const rlE2e = tx.endToEndId && tx.endToEndId.toUpperCase() !== "NOTPROVIDED" ? tx.endToEndId : "";
      const rlRef = referenzKurzSauber(rlText, rlE2e, 140)
        || referenzKurzSauber(String(tx.acctSvcrRef || ntryRef || ""), "", 140);
      const rsn = tx.rsnCd || ntry.rsnCd || null;
      const nutzeNtryGeb = txListe.length === 1 && !hatEigeneGebuehren(tx);
      const gebInfo = gebuehrenInfoAus(
        nutzeNtryGeb
          ? {
            gebuehrenCent: ntry.gebuehrenCent,
            gebuehrCent: ntry.gebuehrCent,
            gebuehrenWaehrung: ntry.gebuehrenWaehrung,
            gebuehrenDetails: ntry.gebuehrenDetails,
          }
          : {
            gebuehrenCent: tx.gebuehrenCent,
            gebuehrCent: tx.gebuehrCent,
            gebuehrenWaehrung: tx.gebuehrenWaehrung,
            gebuehrenDetails: tx.gebuehrenDetails,
          },
        ccy,
      );

      if (ntry.istRuecklast || (cdtDbt === "DBIT" && Boolean(rsn))) {
        if (ccy !== "EUR") {
          ungeklaerte.push({
            id: deterministischeId("uk", [format, basisHash, "ccy-rl", ccy, ref, txEuro, nIdx, tIdx]),
            datum,
            betragEuro: txEuro,
            referenz: rlRef || referenzKurzSauber(String(ref), "", 140),
            grund: `Währungskonflikt (${ccy || "unbekannt"})`,
            art: "waehrung_konflikt",
            waehrung: ccy || null,
            cdtDbtInd: CDT_DBT_WERTE.has(cdtDbt) ? cdtDbt : null,
            gebucht: true,
          });
        } else {
          const normCode = rCodeNormalisieren(rsn);
          ruecklastschriften.push({
            id: deterministischeId("rl", [format, basisHash, ref, normCode.rCode, normCode.rohCode || "", txEuro, nIdx, tIdx]),
            datum,
            betragEuro: txEuro,
            referenz: rlRef || referenzKurzSauber(String(ref), "", 140),
            grundcode: normCode.rCode,
            rCode: normCode.rCode,
            rCodeKategorie: normCode.rCodeKategorie,
            rohCode: normCode.rohCode,
            hinweis: tx.addtlInf || tx.ustrd || ntry.addtlInf || "",
            mandatPruefenEmpfohlen: MANDAT_PRUEFEN_CODES.has(normCode.rCode),
            gebuehrCent: gebInfo.gebuehrCent,
            gebuehrenCent: gebInfo.gebuehrenCent,
            gebuehrenWaehrung: gebInfo.gebuehrenWaehrung,
            gebuehrenDetails: gebInfo.gebuehrenDetails,
          });
        }
      } else if (cdtDbt === "CRDT" && txEuro > 0) {
        if (ccy !== "EUR") {
          ungeklaerte.push({
            id: deterministischeId("uk", [format, basisHash, "ccy", ccy, ref, txEuro, nIdx, tIdx]),
            datum,
            betragEuro: txEuro,
            referenz: ref,
            grund: `Währungskonflikt (${ccy || "unbekannt"})`,
            art: "waehrung_konflikt",
            waehrung: ccy || null,
            cdtDbtInd: "CRDT",
            gebucht: true,
          });
        } else {
          zahlungseingaenge.push({
            id: deterministischeId("ze", [format, basisHash, ref, txEuro, nIdx, tIdx]),
            datum,
            betragEuro: txEuro,
            referenz: ref,
            ...(gebInfo.gebuehrenCent !== 0 ? {
              gebuehrenCent: gebInfo.gebuehrenCent,
              gebuehrenWaehrung: gebInfo.gebuehrenWaehrung,
              gebuehrenDetails: gebInfo.gebuehrenDetails,
            } : {}),
          });
        }
      }
    }

    if (txListe.length > 1 && ntryHatGeb && !txListe.every(hatEigeneGebuehren)) {
      const ntryGeb = gebuehrenInfoAus(ntry, ntry.waehrung);
      ungeklaerte.push({
        id: deterministischeId("uk", [format, basisHash, "chrgs-multi", ntryRef, ntryGeb.gebuehrenCent, nIdx]),
        datum,
        betragEuro: runde2(ntryGeb.gebuehrenCent / 100),
        referenz: ntryRef,
        grund: "Gebühren auf Buchungsebene nicht eindeutig auf mehrere Einzeltransaktionen aufteilbar",
        art: "gebuehr",
        waehrung: ntryGeb.gebuehrenWaehrung || ntry.waehrung || null,
        cdtDbtInd: CDT_DBT_WERTE.has(ntry.cdtDbtInd) ? ntry.cdtDbtInd : null,
        gebucht: true,
        gebuehrCent: ntryGeb.gebuehrCent,
        gebuehrenCent: ntryGeb.gebuehrenCent,
        gebuehrenWaehrung: ntryGeb.gebuehrenWaehrung,
        gebuehrenDetails: ntryGeb.gebuehrenDetails,
      });
    }
  }

  return { ok: true, zahlungseingaenge, ruecklastschriften, ungeklaerte, einzuege };
}

function protokollAnzeigeAus(extraStatus, depot) {
  const norm = extraStatus && typeof extraStatus.protokollNorm === "string"
    ? extraStatus.protokollNorm
    : (extraStatus && typeof extraStatus.protokoll === "string" ? extraStatus.protokoll.trim().toLowerCase() : "");
  if (norm === "fints_hbci" || norm === "fints") return "FinTS/HBCI";
  if (norm === "csv" || norm === "csv_kontoauszug") return "CSV-Kontoauszug";
  if (norm === "ebics_3_0" || norm === "ebics30" || norm === "ebics 3.0") return "EBICS 3.0";
  if (extraStatus && typeof extraStatus.protokoll === "string" && extraStatus.protokoll.trim()) {
    return extraStatus.protokoll.trim();
  }
  const quelle = depot && depot.letzterBankabruf && typeof depot.letzterBankabruf.quelle === "string"
    ? depot.letzterBankabruf.quelle
    : "";
  if (quelle === "manuell_csv") return "CSV-Kontoauszug";
  const standardNorm = protokollNameNormalisieren(GRENKE_BANK_PROFIL.kanal);
  return standardNorm === "fints_hbci" ? "FinTS/HBCI" : "EBICS 3.0";
}

function bankanbindungErstellen(deps, depot) {
  const freigabe = liveBankFreigabeBewerten(deps);
  const modusEingang = deps.modus === "produktiv"
    ? (freigabe.erlaubt ? "produktiv" : "aus")
    : (deps.modus === "test" ? "test" : "aus");
  const xmlParserFn = deps.xmlParser === undefined ? standardXmlParser : deps.xmlParser;
  const statusFn = deps.statusFn === undefined ? standardStatusFn : deps.statusFn;
  const parserVerfuegbar = typeof xmlParserFn === "function";
  const extraStatus = typeof statusFn === "function" ? statusFn(depot) : null;
  const verifizierung = extraStatus && typeof extraStatus.verifizierungsstatus === "string"
    && ["unbestaetigt", "test_bereit", "produktiv_bereit"].includes(extraStatus.verifizierungsstatus)
    ? extraStatus.verifizierungsstatus
    : "unbestaetigt";
  return {
    bank: "GRENKE Business",
    protokoll: protokollAnzeigeAus(extraStatus, depot),
    verifizierungsstatus: verifizierung,
    unbestaetigt: extraStatus ? extraStatus.unbestaetigt !== false : true,
    ...(extraStatus && typeof extraStatus.konfigOk === "boolean" ? { konfigOk: extraStatus.konfigOk } : {}),
    ...(extraStatus && typeof extraStatus.protokollNorm === "string" ? { protokollNorm: extraStatus.protokollNorm } : {}),
    modus: modusEingang,
    sperren: freigabe.sperren,
    liveUebertragungErlaubt: freigabe.erlaubt,
    blocker: freigabe.blocker,
    parserVerfuegbar,
    hinweis: freigabe.erlaubt
      ? "Kommerzielle Freigaben und GRENKE-Profil sind aktiv; VEU-Freigabe bleibt pro Auftrag erforderlich."
      : "Bankanbindung im Fail-Closed-Modus. Es erfolgt keine automatische Live-Übertragung.",
  };
}

function sidecarBereitschaftErstellen(deps, { qaRaum = false } = {}) {
  const profil = istObjekt(deps.profil) ? deps.profil : GRENKE_BANK_PROFIL;
  const profilStatus = grenkeProfilStatusLesen(profil);
  const env = istObjekt(deps.sidecarEnv) ? deps.sidecarEnv : process.env;
  const harteProduktivSperre = !liveUebertragungErlaubt(deps)
    || profilStatus.unbestaetigt !== false
    || profilStatus.liveZulaessig !== true;

  if (typeof deps.sidecarStatusFn === "function") {
    const roh = deps.sidecarStatusFn({ profil, profilStatus, qaRaum });
    const sauber = istObjekt(roh) ? auditDetailsBereinigen(roh) : {};
    const status = typeof sauber.status === "string"
      && ["nicht_konfiguriert", "konfig_fehler", "gesperrt", "deaktiviert", "test_bereit", "produktiv_bereit"].includes(sauber.status)
      ? (sauber.status === "produktiv_bereit" && harteProduktivSperre ? "gesperrt" : sauber.status)
      : "nicht_konfiguriert";
    const produktivGesperrt = harteProduktivSperre || sauber.produktivGesperrt !== false;
    return {
      konfiguriert: sauber.konfiguriert === true,
      bereit: (status === "test_bereit" || status === "produktiv_bereit") && sauber.bereit === true,
      status,
      modus: ["aus", "test", "produktiv"].includes(sauber.modus) ? sauber.modus : "aus",
      host: qaRaum ? null : (typeof sauber.host === "string" ? sauber.host : null),
      istLoopback: sauber.istLoopback === true,
      treiberVertragOk: sauber.treiberVertragOk === true,
      treiberId: typeof sauber.treiberId === "string" ? sauber.treiberId : null,
      tokenHinterlegt: sauber.tokenHinterlegt === true,
      produktivGesperrt,
      liveUebertragungErlaubt: !produktivGesperrt && status === "produktiv_bereit" && sauber.bereit === true,
      unterstuetzteAbrufArten: [...BANK_SIDECAR_DOWNLOAD_ARTEN],
      blocker: Array.isArray(sauber.blocker) ? sauber.blocker.filter((b) => typeof b === "string").slice(0, 20) : [],
      hinweis: typeof sauber.hinweis === "string"
        ? sauber.hinweis.slice(0, 240)
        : "Bank-Sidecar im Fail-Closed-Modus.",
    };
  }

  if (istObjekt(deps.sidecarTreiber)) {
    const vertrag = bankTreiberVertragPruefen(deps.sidecarTreiber);
    const basis = typeof deps.sidecarTreiber.bereitschaftStatus === "function"
      ? auditDetailsBereinigen(deps.sidecarTreiber.bereitschaftStatus())
      : null;
    const rawStatus = !vertrag.ok
      ? (vertrag.code === "BANK_MODUS_GESPERRT" ? "gesperrt" : "konfig_fehler")
      : (basis && ["nicht_konfiguriert", "konfig_fehler", "gesperrt", "deaktiviert", "test_bereit", "produktiv_bereit"].includes(basis.status)
        ? basis.status
        : "deaktiviert");
    const status = rawStatus === "produktiv_bereit" && harteProduktivSperre ? "gesperrt" : rawStatus;
    const produktivGesperrt = harteProduktivSperre || !basis || basis.produktivGesperrt !== false;
    return {
      konfiguriert: basis ? basis.konfiguriert === true : true,
      bereit: vertrag.ok && Boolean(basis && basis.bereit === true && (status === "test_bereit" || status === "produktiv_bereit")),
      status,
      modus: basis && ["aus", "test", "produktiv"].includes(basis.modus) ? basis.modus : "aus",
      host: qaRaum ? null : (basis && typeof basis.host === "string" ? basis.host : null),
      istLoopback: Boolean(basis && basis.istLoopback === true),
      treiberVertragOk: vertrag.ok,
      treiberId: vertrag.ok ? vertrag.treiberId : null,
      tokenHinterlegt: Boolean(basis && basis.tokenHinterlegt === true),
      produktivGesperrt,
      liveUebertragungErlaubt: !produktivGesperrt && status === "produktiv_bereit" && Boolean(basis && basis.bereit === true),
      unterstuetzteAbrufArten: [...BANK_SIDECAR_DOWNLOAD_ARTEN],
      blocker: basis && Array.isArray(basis.blocker)
        ? basis.blocker.filter((b) => typeof b === "string").slice(0, 20)
        : (vertrag.ok ? [] : [String(vertrag.code || "BANK_TREIBER_UNGUELTIG")]),
      hinweis: basis && typeof basis.hinweis === "string"
        ? basis.hinweis.slice(0, 240)
        : (vertrag.ok ? "Injizierter Bank-Sidecar-Treiber im Fail-Closed-Modus." : "Injizierter Bank-Sidecar-Treiber verletzt den Pflichtvertrag."),
    };
  }

  const bankKonfig = bankKonfigAusUmgebung(env);
  const sidecarKonfig = bankSidecarKonfigAusUmgebung(env);
  const treiber = erzeugeBankSidecarTreiberAusUmgebung(env, { profil });
  const vertrag = bankTreiberVertragPruefen(treiber);
  const basis = treiber.bereitschaftStatus();
  const status = !sidecarKonfig.ok && basis.status !== "gesperrt"
    ? "konfig_fehler"
    : (basis.status === "produktiv_bereit" && harteProduktivSperre ? "gesperrt" : basis.status);
  const produktivGesperrt = harteProduktivSperre || basis.produktivGesperrt !== false;
  return {
    konfiguriert: basis.konfiguriert,
    bereit: (status === "test_bereit" || status === "produktiv_bereit") && vertrag.ok && basis.bereit === true,
    status,
    modus: basis.modus,
    host: qaRaum ? null : basis.host,
    istLoopback: basis.istLoopback,
    treiberVertragOk: basis.konfiguriert ? vertrag.ok : false,
    treiberId: basis.konfiguriert && vertrag.ok ? vertrag.treiberId : null,
    tokenHinterlegt: basis.tokenHinterlegt,
    konfigOk: sidecarKonfig.ok,
    bankKonfigModus: bankKonfig.modus,
    produktivGesperrt,
    liveUebertragungErlaubt: !produktivGesperrt && status === "produktiv_bereit" && basis.bereit === true,
    unterstuetzteAbrufArten: [...BANK_SIDECAR_DOWNLOAD_ARTEN],
    blocker: [...basis.blocker],
    hinweis: basis.hinweis,
  };
}

function freigabenErstellen(parserVerfuegbar, deps = {}) {
  const freigabe = liveBankFreigabeBewerten(deps);
  return {
    technisch: [
      {
        id: "tech-bank-adapter",
        bezeichnung: "Bank-/EBICS-Adapter & Parser (PR #920 / #921)",
        status: parserVerfuegbar ? "test_bereit" : "offen",
      },
      {
        id: "tech-harte-sperren",
        bezeichnung: "Harte Zahlungssperren im Quellcode geschlossen",
        status: freigabe.erlaubt ? "freigegeben" : "geschlossen",
      },
    ],
    persoenlich: [
      {
        id: "pers-live-freigabe",
        bezeichnung: "Persönliche Betreiberfreigabe für Live-Zahlungen",
        status: freigabe.sperren.LIVE_ZAHLUNG_FREIGEGEBEN ? "freigegeben" : "offen",
      },
      {
        id: "pers-auto-einzug",
        bezeichnung: "Persönliche Freigabe für automatischen SEPA-Einzug",
        status: freigabe.sperren.SEPA_AUTO_EINZUG_ERLAUBT ? "freigegeben" : "offen",
      },
      {
        id: "pers-recht",
        bezeichnung: "Rechts-/Datenschutzfreigabe & Go-Live-Abnahme",
        status: freigabe.erlaubt ? "pruefen" : "offen",
      },
    ],
    bankseitig: [
      {
        id: "bank-ebics-vertrag",
        bezeichnung: "GRENKE Business / EBICS 3.0 Zugang (unbestätigt)",
        status: freigabe.profilStatus.bestaetigt ? "bestaetigt" : "unbestaetigt",
      },
      {
        id: "bank-schluessel",
        bezeichnung: "INI / HIA / HPB Schlüsselaustausch & Teilnehmerfreischaltung",
        status: freigabe.profilStatus.profilVollstaendig && freigabe.profilStatus.bestaetigt ? "bestaetigt" : "offen",
      },
      {
        id: "bank-glaeubiger",
        bezeichnung: "Aktive Gläubiger-ID & Lastschrift-Mandatsfreigabe",
        status: !freigabe.profilStatus.fehlendeParameter.includes("glaeubigerId") && freigabe.profilStatus.bestaetigt ? "bestaetigt" : "offen",
      },
    ],
  };
}

function leeresBankDepot() {
  return {
    version: BANK_ABGLEICH_VERSION,
    zahlungslaeufe: [],
    einzuege: [],
    zahlungseingaenge: [],
    ruecklastschriften: [],
    ungeklaerte: [],
    importHistorie: [],
    importHashes: [],
    letzterBankabruf: null,
    audit: [],
  };
}

function depotNormalisieren(roh) {
  if (!istObjekt(roh)) return leeresBankDepot();
  return {
    version: BANK_ABGLEICH_VERSION,
    zahlungslaeufe: Array.isArray(roh.zahlungslaeufe) ? roh.zahlungslaeufe.filter(istObjekt) : [],
    einzuege: Array.isArray(roh.einzuege) ? roh.einzuege.filter(istObjekt) : [],
    zahlungseingaenge: Array.isArray(roh.zahlungseingaenge) ? roh.zahlungseingaenge.filter(istObjekt) : [],
    ruecklastschriften: Array.isArray(roh.ruecklastschriften) ? roh.ruecklastschriften.filter(istObjekt) : [],
    ungeklaerte: Array.isArray(roh.ungeklaerte) ? roh.ungeklaerte.filter(istObjekt) : [],
    importHistorie: Array.isArray(roh.importHistorie) ? roh.importHistorie.filter(istObjekt) : [],
    importHashes: Array.isArray(roh.importHashes) ? roh.importHashes.filter((h) => typeof h === "string" && h.length > 0) : [],
    letzterBankabruf: istObjekt(roh.letzterBankabruf) ? roh.letzterBankabruf : null,
    audit: Array.isArray(roh.audit) ? roh.audit.filter(istObjekt) : [],
  };
}

/* Serialisierte Read-Modify-Write-Kette über `unterRaumsperre`.
   Hinweis (Mehrknoten-Grenze): `ablage.mjs` bietet mit `setJSONWennNeu` nur Create-only,
   kein allgemeines Update-CAS; `unterRaumsperre` serialisiert innerhalb eines Prozesses
   (im Produktivbetrieb zusätzlich durch `prozesssperre.mjs` gegen Zweitprozesse geschützt). */
export async function bankAbgleichLesen(store = storeStandard()) {
  const roh = await store.get(BANK_ABGLEICH_SCHLUESSEL, { type: "json" });
  return depotNormalisieren(roh);
}

export function bankAbgleichAendern(store, fn) {
  return unterRaumsperre(BANK_ABGLEICH_SPERRE, async () => {
    const depot = await bankAbgleichLesen(store);
    const vorher = JSON.stringify(depot);
    const ergebnis = await fn(depot);
    if (ergebnis && typeof ergebnis.status === "number" && ergebnis.status >= 400) {
      return ergebnis;
    }
    if (JSON.stringify(depot) !== vorher) {
      await store.setJSON(BANK_ABGLEICH_SCHLUESSEL, depot);
    }
    return ergebnis;
  });
}

function kapazitaetPruefen(depot, zusatz = {}) {
  const grenzen = [
    ["zahlungslaeufe", depot.zahlungslaeufe.length + (zusatz.zahlungslaeufe || 0), BANK_EINTRAG_CAP],
    ["einzuege", depot.einzuege.length + (zusatz.einzuege || 0), BANK_EINTRAG_CAP],
    ["zahlungseingaenge", depot.zahlungseingaenge.length + (zusatz.zahlungseingaenge || 0), BANK_EINTRAG_CAP],
    ["ruecklastschriften", depot.ruecklastschriften.length + (zusatz.ruecklastschriften || 0), BANK_EINTRAG_CAP],
    ["ungeklaerte", depot.ungeklaerte.length + (zusatz.ungeklaerte || 0), BANK_EINTRAG_CAP],
    ["importHistorie", depot.importHistorie.length + (zusatz.importHistorie || 0), BANK_EINTRAG_CAP],
    ["audit", depot.audit.length + (zusatz.audit || 0), AUDIT_CAP],
  ];
  for (const [bereich, gesamt, max] of grenzen) {
    if (gesamt > max) {
      return {
        status: 409,
        code: "KAPAZITAETSGRENZE_ERREICHT",
        fehler: `Sicherheitsgrenze für ${bereich} erreicht (${max}). Es werden keine Daten stillschweigend verworfen.`,
      };
    }
  }
  return null;
}

function rechnungKurz(r) {
  const status = String(r.status || "");
  const abstimmungStatus = status === "storniert"
    ? "storniert"
    : (r.wiederholungGesperrt === true || r.inKlaerung === true
      ? "unklar_pruefung_vor_wiederholung"
      : (status === "ruecklastschrift"
        ? "ruecklastschrift_offen"
        : (status === "bezahlt" ? "abgestimmt_bezahlt" : (status === "ueberfaellig" ? "ueberfaellig" : "offen"))));
  return {
    id: String(r.id || ""),
    rechnungsNummer: rechnungsNummerSicher(r.rechnungsNummer, r.id),
    mandantName: textBereinigen(String(r.mandantName || r.mandantId || "Unbekannt"), 160) || "Unbekannt",
    abrechnungsMonat: monatGueltig(r.abrechnungsMonat) ? r.abrechnungsMonat : datumKurz(r.datum).slice(0, 7),
    datum: datumKurz(r.datum),
    faelligAm: datumKurz(r.faelligAm),
    status,
    abstimmungStatus,
    bruttoEuro: betragWert(r.bruttoEuro),
    mahnstatus: String(r.mahnstatus || "keine"),
    istTestrechnung: r.istTestrechnung === true,
    grundcode: istObjekt(r.letzteRuecklastschrift) ? textBereinigen(String(r.letzteRuecklastschrift.grundcode || ""), 20) : null,
  };
}

function abrechnungInfosAusZustand(abrZustand) {
  const mahnstoppNachId = new Map();
  const gebuehrenNachId = new Map();
  if (!istObjekt(abrZustand)) return { mahnstoppNachId, gebuehrenNachId };
  if (Array.isArray(abrZustand.rechnungen)) {
    for (const r of abrZustand.rechnungen) {
      if (!istObjekt(r) || !r.id) continue;
      mahnstoppNachId.set(String(r.id), {
        mahnstopp: r.mahnstopp === true,
        mahnstoppGrund: textBereinigen(String(r.mahnstoppGrund || ""), 240) || null,
      });
    }
  }
  if (Array.isArray(abrZustand.buchungen)) {
    for (const b of abrZustand.buchungen) {
      if (!istObjekt(b) || !b.rechnungId || b.art !== "gebuehren") continue;
      const bCcy = typeof b.waehrung === "string" && b.waehrung.trim() ? b.waehrung.trim().toUpperCase() : "EUR";
      if (bCcy !== "EUR") continue;
      const rid = String(b.rechnungId);
      const wert = Number.isSafeInteger(b.betragCent) ? b.betragCent : 0;
      gebuehrenNachId.set(rid, (gebuehrenNachId.get(rid) || 0) + wert);
    }
  }
  return { mahnstoppNachId, gebuehrenNachId };
}

function uebersichtAuswerten(rechnungen, bankDepot, heuteTag, abrZustand = null) {
  const { mahnstoppNachId, gebuehrenNachId } = abrechnungInfosAusZustand(abrZustand);
  const offen = [];
  const bezahlt = [];
  const ueberfaellig = [];
  const ruecklastRechnungen = [];
  const rlEreignisIdSet = new Set();
  const naechsteFaelligkeiten = [];
  const monatsMap = new Map();

  const monatEintrag = (monat) => {
    const schl = monatGueltig(monat) ? monat : "unbekannt";
    let e = monatsMap.get(schl);
    if (!e) {
      e = {
        monat: schl,
        rechnungenAnzahl: 0,
        offenEuro: 0,
        bezahltEuro: 0,
        ruecklastschriftEuro: 0,
        eingaengeEuro: 0,
        gesamtEuro: 0,
      };
      monatsMap.set(schl, e);
    }
    return e;
  };

  for (const roh of rechnungen) {
    if (!istObjekt(roh) || !roh.id) continue;
    const msInfo = mahnstoppNachId.get(String(roh.id)) || { mahnstopp: roh.mahnstopp === true, mahnstoppGrund: null };
    const gebCent = gebuehrenNachId.get(String(roh.id)) || 0;
    const r = {
      ...rechnungKurz(roh),
      mahnstopp: msInfo.mahnstopp,
      mahnstoppGrund: msInfo.mahnstoppGrund,
      gebuehrenCent: gebCent,
    };
    const m = monatEintrag(r.abrechnungsMonat);
    if (r.status !== "storniert") {
      m.rechnungenAnzahl += 1;
      m.gesamtEuro = runde2(m.gesamtEuro + r.bruttoEuro);
    }
    if (r.status === "offen") {
      offen.push(r);
      m.offenEuro = runde2(m.offenEuro + r.bruttoEuro);
      if (r.faelligAm) {
        naechsteFaelligkeiten.push({
          rechnungId: r.id,
          rechnungsNummer: r.rechnungsNummer,
          mandantName: r.mandantName,
          faelligAm: r.faelligAm,
          bruttoEuro: r.bruttoEuro,
          status: r.status,
          istUeberfaellig: Boolean(heuteTag && r.faelligAm < heuteTag),
        });
      }
    } else if (r.status === "ueberfaellig") {
      ueberfaellig.push(r);
      offen.push(r);
      m.offenEuro = runde2(m.offenEuro + r.bruttoEuro);
      if (r.faelligAm) {
        naechsteFaelligkeiten.push({
          rechnungId: r.id,
          rechnungsNummer: r.rechnungsNummer,
          mandantName: r.mandantName,
          faelligAm: r.faelligAm,
          bruttoEuro: r.bruttoEuro,
          status: r.status,
          istUeberfaellig: true,
        });
      }
    } else if (r.status === "bezahlt") {
      bezahlt.push(r);
      m.bezahltEuro = runde2(m.bezahltEuro + r.bruttoEuro);
    } else if (r.status === "ruecklastschrift") {
      offen.push(r);
      m.offenEuro = runde2(m.offenEuro + r.bruttoEuro);
      m.ruecklastschriftEuro = runde2(m.ruecklastschriftEuro + r.bruttoEuro);
      const rlRohGrund = (istObjekt(roh.letzteRuecklastschrift) && textBereinigen(String(roh.letzteRuecklastschrift.grundcode || ""), 40)) || "unbekannt";
      const normCode = rCodeNormalisieren(rlRohGrund === "unbekannt" ? null : rlRohGrund);
      const rlGeb = gebuehrenInfoAus(roh.letzteRuecklastschrift, "EUR");
      if (Array.isArray(roh.rlEreignisIds)) {
        for (const eid of roh.rlEreignisIds) {
          if (typeof eid === "string" && eid) rlEreignisIdSet.add(eid);
        }
      }
      ruecklastRechnungen.push({
        id: `rl_re_${r.id}`,
        rechnungId: r.id,
        rechnungsNummer: r.rechnungsNummer,
        mandantName: r.mandantName,
        datum: (istObjekt(roh.letzteRuecklastschrift) && datumKurz(roh.letzteRuecklastschrift.datum)) || r.datum,
        grundcode: normCode.rCode,
        rCode: normCode.rCode,
        rCodeKategorie: normCode.rCodeKategorie,
        rohCode: normCode.rohCode,
        betragEuro: r.bruttoEuro,
        gebuehrCent: rlGeb.gebuehrCent,
        gebuehrenCent: gebCent > 0 ? Math.max(rlGeb.gebuehrenCent, gebCent) : rlGeb.gebuehrenCent,
        gebuehrenWaehrung: rlGeb.gebuehrenWaehrung,
        gebuehrenDetails: rlGeb.gebuehrenDetails,
        mahnstopp: msInfo.mahnstopp,
        mahnstoppGrund: msInfo.mahnstoppGrund,
        mahnstatus: msInfo.mahnstopp ? "mahnstopp" : r.mahnstatus,
        hinweis: (istObjekt(roh.letzteRuecklastschrift) && textBereinigen(String(roh.letzteRuecklastschrift.hinweis || ""), 240)) || "",
        quelle: "zahlung:zustand",
      });
      if (r.faelligAm) {
        naechsteFaelligkeiten.push({
          rechnungId: r.id,
          rechnungsNummer: r.rechnungsNummer,
          mandantName: r.mandantName,
          faelligAm: r.faelligAm,
          bruttoEuro: r.bruttoEuro,
          status: r.status,
          istUeberfaellig: Boolean(heuteTag && r.faelligAm < heuteTag),
        });
      }
    }
  }

  for (const eing of bankDepot.zahlungseingaenge) {
    const mon = datumKurz(eing.datum).slice(0, 7);
    if (mon) {
      const m = monatEintrag(mon);
      m.eingaengeEuro = runde2(m.eingaengeEuro + betragWert(eing.betragEuro));
    }
  }

  const rlSchluessel = new Set(ruecklastRechnungen.map((x) => `${x.rechnungId}:${x.datum}:${x.grundcode}`));
  const rlNrSchluessel = new Set(
    ruecklastRechnungen
      .filter((x) => x.rechnungsNummer)
      .map((x) => `${x.rechnungsNummer}:${x.datum}:${x.grundcode}`),
  );
  const rechnungsNummerImText = (text, nummer) => {
    if (!text || !nummer) return false;
    const esc = nummer.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const muster = /^\d{1,3}$/.test(nummer)
      ? new RegExp(`(?<![A-Za-z0-9/-])(?<!\\d\\.)${esc}(?![A-Za-z0-9/-])(?!\\.\\d)`, "i")
      : new RegExp(`(?<![A-Za-z0-9])${esc}(?![A-Za-z0-9])`, "i");
    return muster.test(text);
  };
  const ruecklastschriften = [...ruecklastRechnungen];
  for (const rl of bankDepot.ruecklastschriften) {
    const normCode = rCodeNormalisieren(rl.rohCode || rl.rCode || rl.grundcode);
    const rlDatum = datumKurz(rl.datum);
    const rlNr = rechnungsNummerSicher(rl.rechnungsNummer, "");
    const k = rl.rechnungId ? `${String(rl.rechnungId)}:${rlDatum}:${normCode.rCode}` : "";
    const kNr = rlNr ? `${rlNr}:${rlDatum}:${normCode.rCode}` : "";
    const ereignisMatch = (typeof rl.ereignisId === "string" && rlEreignisIdSet.has(rl.ereignisId))
      || (typeof rl.id === "string" && rlEreignisIdSet.has(`bank-rl:${rl.id}`));
    let kRefTreffer = false;
    if (!ereignisMatch && !rl.rechnungId && !rlNr) {
      const suchKandidaten = [rl.referenz, rl.hinweis]
        .filter((s) => typeof s === "string" && s.trim().length > 0)
        .map((s) => s.trim());
      for (const suchText of suchKandidaten) {
        const treffer = ruecklastRechnungen.filter((x) => (
          x.datum === rlDatum
          && x.grundcode === normCode.rCode
          && x.rechnungsNummer
          && rechnungsNummerImText(suchText, x.rechnungsNummer)
        ));
        if (treffer.length === 1) {
          kRefTreffer = true;
          break;
        }
        if (treffer.length > 1) {
          kRefTreffer = false;
          break;
        }
      }
    }
    if (!ereignisMatch && !(k && rlSchluessel.has(k)) && !(kNr && rlNrSchluessel.has(kNr)) && !kRefTreffer) {
      if (k) rlSchluessel.add(k);
      if (kNr) rlNrSchluessel.add(kNr);
      const msInfo = rl.rechnungId && mahnstoppNachId.has(String(rl.rechnungId))
        ? mahnstoppNachId.get(String(rl.rechnungId))
        : { mahnstopp: rl.mahnstopp === true, mahnstoppGrund: rl.mahnstoppGrund || null };
      const gebInfo = gebuehrenInfoAus(rl, "EUR");
      ruecklastschriften.push({
        ...rl,
        grundcode: normCode.rCode,
        rCode: normCode.rCode,
        rCodeKategorie: normCode.rCodeKategorie,
        rohCode: normCode.rohCode,
        gebuehrCent: gebInfo.gebuehrCent,
        gebuehrenCent: gebInfo.gebuehrenCent,
        gebuehrenWaehrung: gebInfo.gebuehrenWaehrung,
        gebuehrenDetails: gebInfo.gebuehrenDetails,
        mahnstopp: msInfo.mahnstopp,
        mahnstoppGrund: msInfo.mahnstoppGrund,
      });
    }
  }
  let gebuehrenGesamtCent = 0;
  let gebuehrenWaehrungKonflikt = false;
  for (const x of ruecklastschriften) {
    if (!Number.isSafeInteger(x.gebuehrenCent) || x.gebuehrenCent === 0) continue;
    const ccy = typeof x.gebuehrenWaehrung === "string" ? x.gebuehrenWaehrung.trim().toUpperCase() : "";
    if (ccy && ccy !== "EUR") {
      gebuehrenWaehrungKonflikt = true;
      continue;
    }
    gebuehrenGesamtCent += x.gebuehrenCent;
  }
  const anzahlMahnstopp = [...mahnstoppNachId.values()].filter((x) => x.mahnstopp).length;

  naechsteFaelligkeiten.sort((a, b) => a.faelligAm.localeCompare(b.faelligAm));
  const monatlicheSummen = [...monatsMap.values()]
    .sort((a, b) => b.monat.localeCompare(a.monat))
    .slice(0, 24);

  const summe = (liste) => runde2(liste.reduce((s, x) => s + betragWert(x.bruttoEuro), 0));
  const eingereicht = bankDepot.einzuege.filter((e) => e.status === "eingereicht");
  const ausstehend = bankDepot.einzuege.filter((e) => e.status === "ausstehend" || e.status === "vorgemerkt");

  const zuordnungsZiele = rechnungen
    .filter((r) => istObjekt(r) && r.id && r.status !== "storniert" && r.status !== "entwurf" && r.istEntwurf !== true)
    .slice(0, LISTE_AUSGABE_MAX)
    .map((r) => ({
      id: String(r.id),
      rechnungsNummer: rechnungsNummerSicher(r.rechnungsNummer, r.id),
      mandantName: textBereinigen(String(r.mandantName || r.mandantId || ""), 120) || "Unbekannt",
      bruttoEuro: betragWert(r.bruttoEuro),
      status: String(r.status || ""),
    }));

  return {
    rechnungen: {
      offen: offen.slice(0, LISTE_AUSGABE_MAX),
      bezahlt: bezahlt.slice(0, LISTE_AUSGABE_MAX),
      ueberfaellig: ueberfaellig.slice(0, LISTE_AUSGABE_MAX),
      ruecklastschrift: ruecklastRechnungen.slice(0, LISTE_AUSGABE_MAX),
      zusammenfassung: {
        anzahlGesamt: rechnungen.filter(istObjekt).length,
        anzahlOffen: offen.length,
        anzahlBezahlt: bezahlt.length,
        anzahlUeberfaellig: ueberfaellig.length,
        anzahlRuecklastschrift: ruecklastRechnungen.length,
        anzahlMahnstopp,
        offenEuro: summe(offen),
        bezahltEuro: summe(bezahlt),
        ueberfaelligEuro: summe(ueberfaellig),
        ruecklastschriftEuro: summe(ruecklastRechnungen.map((x) => ({ bruttoEuro: x.betragEuro }))),
        gebuehrenEuro: gebuehrenWaehrungKonflikt ? null : runde2(gebuehrenGesamtCent / 100),
        ...(gebuehrenWaehrungKonflikt ? { gebuehrenWaehrungKonflikt: true } : {}),
      },
    },
    zahlungslaeufe: [...bankDepot.zahlungslaeufe].reverse().slice(0, LISTE_AUSGABE_MAX),
    einzuege: {
      eingereicht: eingereicht.slice(0, LISTE_AUSGABE_MAX),
      ausstehend: ausstehend.slice(0, LISTE_AUSGABE_MAX),
      gesamtEuro: runde2([...eingereicht, ...ausstehend].reduce((s, e) => s + betragWert(e.betragEuro), 0)),
    },
    zahlungseingaenge: [...bankDepot.zahlungseingaenge].reverse().slice(0, LISTE_AUSGABE_MAX),
    ruecklastschriften: ruecklastschriften.slice(0, LISTE_AUSGABE_MAX),
    ungeklaerte: [...bankDepot.ungeklaerte].reverse().slice(0, LISTE_AUSGABE_MAX),
    zuordnungsZiele,
    naechsteFaelligkeiten: naechsteFaelligkeiten.slice(0, 20),
    monatlicheSummen,
    letzterBankabruf: bankDepot.letzterBankabruf,
    importHistorie: [...bankDepot.importHistorie].reverse().slice(0, 50),
  };
}

async function rumpfLesen(req, maxBytes) {
  const cl = Number(req.headers.get("content-length"));
  if (Number.isFinite(cl) && cl > maxBytes) {
    return { fehlerAntwort: fehler(413, "ZU_GROSS", "Die Anfrage ist zu groß.") };
  }
  const roh = await req.text().catch(() => null);
  if (roh === null) return { fehlerAntwort: fehler(400, "RUMPF_UNGUELTIG", "Die Anfrage konnte nicht gelesen werden.") };
  if (Buffer.byteLength(roh, "utf8") > maxBytes) {
    return { fehlerAntwort: fehler(413, "ZU_GROSS", "Die Anfrage ist zu groß.") };
  }
  let daten;
  try {
    daten = JSON.parse(roh);
  } catch {
    return { fehlerAntwort: fehler(400, "RUMPF_UNGUELTIG", "Ungültiges JSON-Objekt.") };
  }
  if (zuTief(daten)) return { fehlerAntwort: jsonAntwort(zuTiefRumpf(), 400) };
  if (!istObjekt(daten)) return { fehlerAntwort: fehler(400, "RUMPF_UNGUELTIG", "JSON-Objekt erwartet.") };
  if (hatVerbotenenSchluessel(daten)) {
    return { fehlerAntwort: fehler(400, "SCHLUESSEL_VERBOTEN", "Unzulässiger Objektschlüssel.") };
  }
  return { daten };
}

function parserErgebnisNormalisieren(erg, format, jetzt, importId) {
  if (!istObjekt(erg) || erg.ok === false) return null;
  for (const feld of ["zahlungseingaenge", "ruecklastschriften", "ungeklaerte", "einzuege"]) {
    if (erg[feld] !== undefined && !Array.isArray(erg[feld])) return null;
    if (Array.isArray(erg[feld]) && erg[feld].length > PARSER_ARRAY_MAX) {
      return { fehlerCode: "ZU_VIELE_BUCHUNGEN" };
    }
  }
  const eingaenge = [];
  const ruecklastschriften = [];
  const ungeklaerte = [];
  const einzuege = [];

  if (Array.isArray(erg.zahlungseingaenge)) {
    for (let i = 0; i < erg.zahlungseingaenge.length; i++) {
      const x = erg.zahlungseingaenge[i];
      if (!istObjekt(x)) continue;
      const betragEuro = betragWert(x.betragEuro);
      if (betragEuro <= 0) continue;
      const datum = datumKurz(x.datum) || jetzt.slice(0, 10);
      const referenz = textBereinigen(String(x.referenz || ""), 140) || "";
      const rechnungId = ID_RE.test(String(x.rechnungId || "")) ? String(x.rechnungId) : null;
      const gebInfo = gebuehrenInfoAus(x, "EUR");
      const id = ID_RE.test(String(x.id || ""))
        ? String(x.id)
        : deterministischeId("ze", [format, "ze", datum, betragEuro, referenz, rechnungId, i]);
      eingaenge.push(auditDetailsBereinigen({
        id,
        datum,
        betragEuro,
        referenz,
        rechnungId,
        quelle: format,
        importId,
        gebuchtAm: jetzt,
        ...(gebInfo.gebuehrenCent !== 0 ? {
          gebuehrenCent: gebInfo.gebuehrenCent,
          gebuehrenWaehrung: gebInfo.gebuehrenWaehrung,
          gebuehrenDetails: gebInfo.gebuehrenDetails,
        } : {}),
      }));
    }
  }

  if (Array.isArray(erg.ruecklastschriften)) {
    for (let i = 0; i < erg.ruecklastschriften.length; i++) {
      const x = erg.ruecklastschriften[i];
      if (!istObjekt(x)) continue;
      const datum = datumKurz(x.datum) || jetzt.slice(0, 10);
      const betragEuro = betragWert(x.betragEuro);
      const normCode = rCodeNormalisieren(x.rohCode || x.rCode || x.grundcode);
      const mandatPruefenEmpfohlen = typeof x.mandatPruefenEmpfohlen === "boolean"
        ? x.mandatPruefenEmpfohlen
        : MANDAT_PRUEFEN_CODES.has(normCode.rCode);
      const gebInfo = gebuehrenInfoAus(x, "EUR");
      const rechnungId = ID_RE.test(String(x.rechnungId || "")) ? String(x.rechnungId) : null;
      const rechnungsNummer = rechnungsNummerSicher(x.rechnungsNummer, "");
      const referenz = referenzKurzSauber(String(x.referenz || ""), "", 140);
      const hinweis = textBereinigen(String(x.hinweis || ""), 240) || "";
      const id = ID_RE.test(String(x.id || ""))
        ? String(x.id)
        : deterministischeId("rl", [format, "rl", datum, betragEuro, normCode.rCode, normCode.rohCode || "", rechnungId, rechnungsNummer, i]);
      ruecklastschriften.push(auditDetailsBereinigen({
        id,
        datum,
        betragEuro,
        ...(referenz ? { referenz } : {}),
        grundcode: normCode.rCode,
        rCode: normCode.rCode,
        rCodeKategorie: normCode.rCodeKategorie,
        rohCode: normCode.rohCode,
        mandatPruefenEmpfohlen,
        gebuehrCent: gebInfo.gebuehrCent,
        gebuehrenCent: gebInfo.gebuehrenCent,
        gebuehrenWaehrung: gebInfo.gebuehrenWaehrung,
        gebuehrenDetails: gebInfo.gebuehrenDetails,
        mahnstopp: x.mahnstopp !== false,
        rechnungId,
        rechnungsNummer,
        hinweis,
        quelle: format,
        importId,
      }));
    }
  }

  if (Array.isArray(erg.ungeklaerte)) {
    for (let i = 0; i < erg.ungeklaerte.length; i++) {
      const x = erg.ungeklaerte[i];
      if (!istObjekt(x)) continue;
      const datum = datumKurz(x.datum) || jetzt.slice(0, 10);
      const betragEuro = betragWert(x.betragEuro);
      const referenz = textBereinigen(String(x.referenz || ""), 140) || "";
      const grund = textBereinigen(String(x.grund || "Keine eindeutige Rechnungszuordnung"), 200) || "Ungeklärt";
      const artRoh = typeof x.art === "string" ? x.art.trim() : "";
      const art = UNGKLAERT_ARTEN.has(artRoh) ? artRoh : "nicht_gebucht";
      const waehrungRoh = typeof x.waehrung === "string" ? x.waehrung.trim().toUpperCase() : "";
      const waehrung = WAEHRUNG_ISO_RE.test(waehrungRoh) ? waehrungRoh : null;
      const cdtDbtRoh = typeof x.cdtDbtInd === "string" ? x.cdtDbtInd.trim().toUpperCase() : "";
      const cdtDbtInd = CDT_DBT_WERTE.has(cdtDbtRoh) ? cdtDbtRoh : null;
      const gebucht = x.gebucht === true;
      const gebInfo = gebuehrenInfoAus(x, waehrung || "EUR");
      const id = ID_RE.test(String(x.id || ""))
        ? String(x.id)
        : deterministischeId("uk", [format, "uk", datum, betragEuro, referenz, grund, i]);
      ungeklaerte.push(auditDetailsBereinigen({
        id,
        datum,
        betragEuro,
        referenz,
        grund,
        art,
        waehrung,
        cdtDbtInd,
        gebucht,
        quelle: format,
        importId,
        status: "offen",
        zuordnung: null,
        ...(gebInfo.gebuehrenCent !== 0 || gebInfo.gebuehrenDetails.length > 0 ? {
          gebuehrCent: gebInfo.gebuehrCent,
          gebuehrenCent: gebInfo.gebuehrenCent,
          gebuehrenWaehrung: gebInfo.gebuehrenWaehrung,
          gebuehrenDetails: gebInfo.gebuehrenDetails,
        } : {}),
      }));
    }
  }

  if (Array.isArray(erg.einzuege)) {
    for (let i = 0; i < erg.einzuege.length; i++) {
      const x = erg.einzuege[i];
      if (!istObjekt(x)) continue;
      const datum = datumKurz(x.datum) || jetzt.slice(0, 10);
      const betragEuro = betragWert(x.betragEuro);
      const status = ["eingereicht", "ausstehend", "vorgemerkt"].includes(x.status) ? x.status : "ausstehend";
      const referenz = textBereinigen(String(x.referenz || ""), 140) || "";
      const id = ID_RE.test(String(x.id || ""))
        ? String(x.id)
        : deterministischeId("ez", [format, "ez", datum, betragEuro, status, referenz, i]);
      einzuege.push(auditDetailsBereinigen({
        id,
        datum,
        betragEuro,
        status,
        referenz,
        quelle: format,
        importId,
      }));
    }
  }

  return { eingaenge, ruecklastschriften, ungeklaerte, einzuege };
}

function zeitAusDeps(deps) {
  if (typeof deps.jetztIso === "string" && deps.jetztIso) return deps.jetztIso;
  if (typeof deps.jetzt === "function") return String(deps.jetzt());
  if (typeof deps.jetzt === "string" && deps.jetzt) return deps.jetzt;
  return jetztIsoStandard();
}

function abrechnungRechnungZuBankShape(r, abrZustand, stichtag, legacy = null) {
  const saldo = rechnungSaldoBerechnen(abrZustand, r.id, { stichtag });
  let status = "offen";
  if (saldo.status === "storniert") status = "storniert";
  else if (saldo.status === "bezahlt" || saldo.status === "erstattet") status = "bezahlt";
  else if (saldo.status === "ruecklastschrift" || r.ruecklastschriftOffen === true) status = "ruecklastschrift";
  else if (r.istEntwurf === true || saldo.status === "entwurf") status = "entwurf";
  else if (saldo.tageUeberfaellig > 0) status = "ueberfaellig";

  const mandantKey = String(r.mandantId || "").trim();
  const legacyPassend = legacy && String(legacy.mandantId || "").trim() === mandantKey ? legacy : null;
  const datum = datumKurz(r.ausgestelltAm);
  const rechnungsNummer = rechnungsNummerSicher(r.rechnungsNummer, r.id);
  const raum = typeof r.raum === "string" && r.raum.trim()
    ? r.raum.trim()
    : (legacyPassend && typeof legacyPassend.raum === "string" && legacyPassend.raum.trim() ? legacyPassend.raum.trim() : "");
  let letzteRuecklastschrift = legacyPassend && istObjekt(legacyPassend.letzteRuecklastschrift)
    ? legacyPassend.letzteRuecklastschrift
    : null;
  const rlEreignisIds = [];
  if (status === "ruecklastschrift") {
    const rlBuchungen = Array.isArray(abrZustand.buchungen)
      ? abrZustand.buchungen.filter((b) => istObjekt(b) && String(b.rechnungId) === String(r.id) && b.art === "ruecklastschrift")
      : [];
    const gebBuchungen = Array.isArray(abrZustand.buchungen)
      ? abrZustand.buchungen.filter((b) => istObjekt(b) && String(b.rechnungId) === String(r.id) && b.art === "gebuehren")
      : [];
    const rlHistorie = Array.isArray(abrZustand.historie)
      ? abrZustand.historie.filter((h) => istObjekt(h) && String(h.rechnungId) === String(r.id) && h.aktion === "ruecklastschrift")
      : [];
    for (const b of rlBuchungen) if (typeof b.ereignisId === "string" && b.ereignisId) rlEreignisIds.push(b.ereignisId);
    for (const h of rlHistorie) if (typeof h.ereignisId === "string" && h.ereignisId) rlEreignisIds.push(h.ereignisId);
    if (!letzteRuecklastschrift) {
      const lastBuch = rlBuchungen.length > 0 ? rlBuchungen[rlBuchungen.length - 1] : null;
      const lastHist = rlHistorie.length > 0 ? rlHistorie[rlHistorie.length - 1] : null;
      const letzteRl = lastHist && (!lastBuch || String(lastHist.datum || "") >= String(lastBuch.datum || ""))
        ? lastHist
        : (lastBuch || lastHist);
      const letzteGeb = gebBuchungen.length > 0 ? gebBuchungen[gebBuchungen.length - 1] : null;
      if (letzteRl || letzteGeb) {
        const quelle = letzteRl || letzteGeb;
        const gebQuelle = letzteRl && Number.isSafeInteger(letzteRl.gebuehrenCent) && letzteRl.gebuehrenCent > 0
          ? letzteRl
          : (letzteGeb ? {
            gebuehrenCent: letzteGeb.betragCent,
            gebuehrenWaehrung: letzteGeb.waehrung || "EUR",
            gebuehrenDetails: letzteGeb.gebuehrenDetails,
          } : quelle);
        const gebInfo = gebuehrenInfoAus(gebQuelle, quelle.waehrung || "EUR");
        letzteRuecklastschrift = {
          datum: datumKurz(quelle.datum),
          grundcode: quelle.rohCode || quelle.rCode || "sonstige",
          rCode: quelle.rCode || "sonstige",
          rCodeKategorie: quelle.rCodeKategorie || "sonstige",
          rohCode: quelle.rohCode || null,
          gebuehrCent: gebInfo.gebuehrCent,
          gebuehrenCent: gebInfo.gebuehrenCent,
          gebuehrenWaehrung: gebInfo.gebuehrenWaehrung,
          gebuehrenDetails: gebInfo.gebuehrenDetails,
          hinweis: textBereinigen(String(quelle.addtlInf || quelle.notiz || ""), 240) || "",
        };
      }
    }
  }
  return {
    id: String(r.id),
    rechnungsNummer,
    mandantId: String(r.mandantId || (legacyPassend && legacyPassend.mandantId) || ""),
    mandantName: textBereinigen(
      String(r.mandantName || r.mandant || (legacyPassend && legacyPassend.mandantName) || r.mandantId || "Unbekannt"),
      160,
    ) || "Unbekannt",
    ...(raum ? { raum } : {}),
    abrechnungsMonat: monatGueltig(r.abrechnungsMonat) ? r.abrechnungsMonat : datum.slice(0, 7),
    datum,
    faelligAm: datumKurz(r.faelligAm),
    status,
    bruttoEuro: runde2(Number(r.bruttoCent || 0) / 100),
    mahnstatus: r.mahnstopp === true
      ? "mahnstopp"
      : ((legacyPassend && typeof legacyPassend.mahnstatus === "string" && legacyPassend.mahnstatus) ? legacyPassend.mahnstatus : "keine"),
    mahnstopp: r.mahnstopp === true,
    mahnstoppGrund: textBereinigen(String(r.mahnstoppGrund || ""), 240) || null,
    istTestrechnung: r.istTestrechnung === true,
    anbieter: legacyPassend && typeof legacyPassend.anbieter === "string" && legacyPassend.anbieter ? legacyPassend.anbieter : "rechnung",
    letzteRuecklastschrift,
    ...(rlEreignisIds.length > 0 ? { rlEreignisIds } : {}),
    quelle: ABRECHNUNG_ZUSTAND_KEY,
  };
}

async function standardRechnungenLesen(store, stichtagRoh) {
  const stichtag = datumKurz(stichtagRoh) || jetztIsoStandard().slice(0, 10);
  const zahlung = await zahlungLesen(store);
  const legacyListe = Array.isArray(zahlung && zahlung.rechnungen) ? zahlung.rechnungen.filter(istObjekt) : [];
  const abrErg = await kanonischenAbrechnungZustandLaden(store);
  if (!abrErg.ok) {
    throw new StoreBeschaedigtFehler(abrErg.fehler, abrErg.code || "STORE_BESCHAEDIGT");
  }
  if (!abrErg.vorhanden || !istObjekt(abrErg.zustand) || !Array.isArray(abrErg.zustand.rechnungen)) {
    return legacyListe;
  }

  const mandantSchluessel = (mandantId, wert) => `${String(mandantId || "").trim()}\0${String(wert)}`;
  const legacyNachId = new Map();
  const legacyNachNummer = new Map();
  for (const l of legacyListe) {
    if (l.id) legacyNachId.set(mandantSchluessel(l.mandantId, l.id), l);
    if (l.rechnungsNummer) legacyNachNummer.set(mandantSchluessel(l.mandantId, l.rechnungsNummer), l);
  }

  const zusammengefuehrt = [];
  const gesehenIds = new Set();
  const gesehenNummern = new Set();
  for (const r of abrErg.zustand.rechnungen) {
    if (!istObjekt(r) || !r.id) continue;
    const id = String(r.id);
    const nr = rechnungsNummerSicher(r.rechnungsNummer, id);
    const idKey = mandantSchluessel(r.mandantId, id);
    const nrKey = nr ? mandantSchluessel(r.mandantId, nr) : "";
    const legacy = legacyNachId.get(idKey) || (nrKey ? legacyNachNummer.get(nrKey) : null) || null;
    zusammengefuehrt.push(abrechnungRechnungZuBankShape(r, abrErg.zustand, stichtag, legacy));
    gesehenIds.add(idKey);
    if (nrKey) gesehenNummern.add(nrKey);
  }
  for (const l of legacyListe) {
    const idKey = l.id ? mandantSchluessel(l.mandantId, l.id) : "";
    const nrKey = l.rechnungsNummer ? mandantSchluessel(l.mandantId, l.rechnungsNummer) : "";
    if ((idKey && gesehenIds.has(idKey)) || (nrKey && gesehenNummern.has(nrKey))) continue;
    zusammengefuehrt.push(l);
  }
  return zusammengefuehrt;
}

function httpStatusFuerSepaAblageCode(code) {
  if (
    code === SEPA_ABLAGE_FEHLERCODES.STORE_FEHLT
    || code === SEPA_ABLAGE_FEHLERCODES.STORE_BESCHAEDIGT
    || code === SEPA_ABLAGE_FEHLERCODES.IBAN_REFERENZ_NICHT_VERFUEGBAR
  ) return 503;
  if (
    code === SEPA_ABLAGE_FEHLERCODES.MANDAT_NICHT_GEFUNDEN
    || code === SEPA_ABLAGE_FEHLERCODES.VORANKUENDIGUNG_NICHT_GEFUNDEN
  ) return 404;
  if (
    code === SEPA_ABLAGE_FEHLERCODES.MANDAT_MANDANT_KONFLIKT
    || code === SEPA_ABLAGE_FEHLERCODES.MANDAT_VERTRAG_KONFLIKT
    || code === SEPA_ABLAGE_FEHLERCODES.MANDAT_ROLLE_VERBOTEN
    || code === SEPA_ABLAGE_FEHLERCODES.ECHTE_BANKDATEN_GESPERRT
    || code === SEPA_ABLAGE_FEHLERCODES.LIVE_GESPERRT
  ) return 403;
  if (
    code === SEPA_ABLAGE_FEHLERCODES.MANDAT_BEREITS_VORHANDEN
    || code === SEPA_ABLAGE_FEHLERCODES.IDEMPOTENZ_KONFLIKT
    || code === SEPA_ABLAGE_FEHLERCODES.MANDAT_VERSION_KONFLIKT
    || code === SEPA_ABLAGE_FEHLERCODES.MANDAT_STATUS_UNGUELTIG
    || code === SEPA_ABLAGE_FEHLERCODES.MANDAT_NICHT_AKTIV
    || code === SEPA_ABLAGE_FEHLERCODES.VORANKUENDIGUNG_STATUS_UNGUELTIG
    || code === SEPA_ABLAGE_FEHLERCODES.VORANKUENDIGUNG_ABSTIMMUNG_ERFORDERLICH
  ) return 409;
  return 422;
}

/**
 * Bestimmt den Zahlungskanal je Rechnung (`rechnung`, `ueberweisung`,
 * `sepa_lastschrift` über GRENKE/Direktbank bzw. PSP).
 * @param {Record<string, any> | null | undefined} rechnung
 * @param {Record<string, any>} [deps]
 */
export function zahlungskanalFuerRechnung(rechnung, deps = {}) {
  const roh = rechnung && typeof rechnung === "object"
    ? String(rechnung.zahlungsart || rechnung.anbieter || "").trim().toLowerCase()
    : "";
  if (roh === "rechnung") {
    return { zahlungsart: "rechnung", kanal: "rechnung", anbieter: "rechnung", sepaErforderlich: false };
  }
  if (roh === "ueberweisung") {
    return { zahlungsart: "ueberweisung", kanal: "ueberweisung", anbieter: "ueberweisung", sepaErforderlich: false };
  }
  const bevorzugt = deps && typeof deps.bevorzugterKanal === "string" ? deps.bevorzugterKanal.trim().toLowerCase() : "bank";
  if (bevorzugt === "psp") {
    return { zahlungsart: "sepa_lastschrift", kanal: "psp", anbieter: "psp", sepaErforderlich: true };
  }
  return { zahlungsart: "sepa_lastschrift", kanal: "bank", anbieter: "GRENKE Business", sepaErforderlich: true };
}

async function zahlungsartFallbackInAbrechnungVermerken(store, { mandantId, mandatReferenz, mandatStatus, grund, jetzt, akteur }) {
  const fallback = zahlungsartFallbackHinweisFuerMandat(mandatStatus, grund);
  if (!fallback) return null;
  const tag = datumKurz(jetzt) || jetzt.slice(0, 10);
  await unterRaumsperre(ABRECHNUNG_ZUSTAND_SPERRE, async () => {
    let roh;
    try {
      roh = await store.get(ABRECHNUNG_ZUSTAND_KEY, { type: "json" });
    } catch {
      return;
    }
    const val = abrechnungZustandValidieren(roh);
    if (!val.ok || !val.vorhanden) return;
    const eid = `mndt-fallback:${mandantId}:${mandatReferenz}:${mandatStatus}:${tag}`;
    if (val.zustand.ereignisIds.includes(eid)) return;
    const eintrag = auditDetailsBereinigen({
      datum: tag,
      ereignisId: eid,
      aktion: "zahlungsart_fallback_hinweis",
      mandantId,
      mandatReferenz,
      mandatStatus,
      zahlungsartEmpfehlung: fallback.zahlungsart,
      preisUnveraendert: true,
      grund: fallback.grund || mandatStatus,
      akteur,
    });
    const neu = zustandErstellen({
      ...val.zustand,
      ereignisIds: [...val.zustand.ereignisIds, eid],
      audit: [...val.zustand.audit, { id: `wr06-aud-${val.zustand.audit.length + 1}`, zeit: tag, ...eintrag }],
      historie: [...(Array.isArray(val.zustand.historie) ? val.zustand.historie : []), { id: `wr06-his-${(val.zustand.historie || []).length + 1}`, ...eintrag }],
    });
    await store.setJSON(ABRECHNUNG_ZUSTAND_KEY, neu);
  }).catch(() => {});
  return fallback;
}

async function zahlungZustandAusAbgleichSpiegeln(store, { zahlungen = [], ruecklastschriften = [], jetzt, akteur }) {
  if (zahlungen.length === 0 && ruecklastschriften.length === 0) return { ok: true, anzahl: 0 };
  let zDepot;
  try {
    zDepot = await zahlungLesen(store);
  } catch {
    return { ok: false, anzahl: 0 };
  }
  const liste = Array.isArray(zDepot && zDepot.rechnungen) ? zDepot.rechnungen : [];
  if (liste.length === 0) return { ok: true, anzahl: 0 };
  const byId = new Map(liste.map((r) => [String(r.id), r]));
  let anzahl = 0;
  for (const z of zahlungen) {
    const r = byId.get(String(z.rechnungId || ""));
    if (!r || !r.mandantId) continue;
    const erg = await ruecklastschriftAusBankEreignisBuchen(store, {
      ereignisId: String(z.ereignisId || `bank-ze:${r.id}:${z.datum}:${z.betragCent}`),
      mandantId: r.mandantId,
      rechnungsNummer: r.rechnungsNummer,
      typ: "bezahlt",
      datum: datumKurz(z.datum) || jetzt.slice(0, 10),
      betragCent: Number.isSafeInteger(z.betragCent) ? z.betragCent : undefined,
      hinweis: z.notiz || "Aus Bankabgleich übernommen",
    }, { jetztIso: jetzt, urheber: akteur, nurZahlungZustand: true });
    if (erg && erg.ok && !erg.idempotent) anzahl += 1;
  }
  for (const rl of ruecklastschriften) {
    const r = byId.get(String(rl.rechnungId || ""));
    if (!r || !r.mandantId) continue;
    const normCode = rCodeNormalisieren(rl.rohCode || rl.rCode || rl.grundcode || rl.rsnCd);
    const erg = await ruecklastschriftAusBankEreignisBuchen(store, {
      ereignisId: String(rl.ereignisId || `bank-rl:${r.id}:${rl.datum}:${normCode.rCode}`),
      mandantId: r.mandantId,
      rechnungsNummer: r.rechnungsNummer,
      typ: "ruecklastschrift",
      datum: datumKurz(rl.datum) || jetzt.slice(0, 10),
      grundcode: normCode.rCode,
      betragCent: Number.isSafeInteger(rl.betragCent) ? rl.betragCent : undefined,
      gebuehrCent: Number.isSafeInteger(rl.gebuehrenCent) ? rl.gebuehrenCent : (Number.isSafeInteger(rl.gebuehrCent) ? rl.gebuehrCent : 0),
      hinweis: rl.hinweis || rl.addtlInf || "",
    }, { jetztIso: jetzt, urheber: akteur, nurZahlungZustand: true });
    if (erg && erg.ok && !erg.idempotent) anzahl += 1;
  }
  return { ok: true, anzahl };
}

function bankSchnittstelleAufloesen(deps, store, modus, jetzt) {
  if (istObjekt(deps.bankSchnittstelle)) return deps.bankSchnittstelle;
  const profil = istObjekt(deps.profil) ? deps.profil : GRENKE_BANK_PROFIL;
  const env = istObjekt(deps.sidecarEnv) ? deps.sidecarEnv : process.env;
  const treiber = istObjekt(deps.sidecarTreiber)
    ? deps.sidecarTreiber
    : erzeugeBankSidecarTreiberAusUmgebung(env, { profil, modus });
  return erzeugeBankSchnittstelle({
    profil,
    treiber,
    modus,
    store,
    jetzt: () => jetzt,
  });
}

function pfadErlaubtFuerLeitungLesen(pfad, methode) {
  return methode === "GET" && (
    pfad === "/api/bank-abgleich/mandate"
    || pfad === "/api/bank-abgleich/mandate/detail"
    || pfad === "/api/bank-abgleich/vorankuendigungen"
  );
}

export function erzeugeBankAbgleichHandler(deps = {}) {
  const sitzungLesenFn = typeof deps.sitzungLesenFn === "function" ? deps.sitzungLesenFn : arbeitssitzungLesen;
  const sitzungBeendenFn = typeof deps.sitzungBeendenFn === "function" ? deps.sitzungBeendenFn : sitzungBeenden;
  const merkmalAusFn = typeof deps.merkmalAusFn === "function" ? deps.merkmalAusFn : merkmalAus;
  const betreiberPflichtFn = typeof deps.betreiberPflichtFn === "function" ? deps.betreiberPflichtFn : betreiberPflicht;
  const faktorPruefFn = typeof deps.faktorPruefFn === "function" ? deps.faktorPruefFn : betreiberFaktorFrisch;
  const bremseFn = typeof deps.bremseFn === "function" ? deps.bremseFn : bremse;
  const herkunftFn = typeof deps.herkunftFn === "function" ? deps.herkunftFn : herkunftErlaubt;
  const protokollFn = typeof deps.protokollFn === "function" ? deps.protokollFn : protokoll;
  const xmlParserFn = deps.xmlParser === undefined ? standardXmlParser : deps.xmlParser;
  const csvParserFn = deps.csvParser === undefined ? standardCsvParser : deps.csvParser;
  const syncAktiv = deps.syncAbrechnung !== false;
  const erzwingeSync = deps.syncAbrechnung === true;
  const rechnungenLesenFn = typeof deps.rechnungenLesenFn === "function"
    ? deps.rechnungenLesenFn
    : async (store) => standardRechnungenLesen(store, zeitAusDeps(deps).slice(0, 10));

  async function frischerFaktor({ store, k, sitzung, code }) {
    const faktor = await faktorPruefFn({ store, k, sitzung, code });
    if (faktor && faktor.antwort) return { antwort: faktor.antwort };
    if (!faktor || faktor.aktiv !== true) {
      return {
        antwort: fehler(
          403,
          "ZWEIFAKTOR_EINRICHTEN",
          "Diese Aktion erfordert einen eingerichteten zweiten Faktor und einen frischen Code aus der App.",
          { zweifaktor: "einrichten" },
        ),
      };
    }
    return { ok: true };
  }

  return async function bankAbgleichAnfrage(req) {
    const url = new URL(req.url);
    const pfad = url.pathname.replace(/\/+$/, "");
    const methode = (req.method || "GET").toUpperCase();

    if (!PFAD_MENGE.has(pfad)) return fehler(404, "NICHT_GEFUNDEN", "Gibt es nicht.");

    const istGetRoute = pfad === "/api/bank-abgleich/uebersicht"
      || pfad === "/api/bank-abgleich/status"
      || (pfad === "/api/bank-abgleich/mandate" && methode === "GET")
      || pfad === "/api/bank-abgleich/mandate/detail"
      || (pfad === "/api/bank-abgleich/vorankuendigungen" && methode === "GET");
    const istGetOderPost = pfad === "/api/bank-abgleich/mandate" || pfad === "/api/bank-abgleich/vorankuendigungen";
    if (istGetOderPost) {
      if (methode !== "GET" && methode !== "POST") return methodenFehler("GET, POST");
    } else if (istGetRoute && methode !== "GET") {
      return methodenFehler("GET");
    } else if (!istGetRoute && methode !== "POST") {
      return methodenFehler("POST");
    }

    if (methode === "POST" && !herkunftFn(req)) {
      return fehler(403, "HERKUNFT", "Diese Anfrage kommt nicht von der Anwendung.");
    }

    try {
      const store = deps.store || storeStandard();
      const sitzungErg = await sitzungLesenFn(req, { store });
      const s = sitzungErg && sitzungErg.sitzung;
      if (!s) return fehler(401, "NICHT_ANGEMELDET", "Nicht angemeldet.");
      if (s.demo === true || s.support === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true) {
        return fehler(403, "KEINE_BERECHTIGUNG", "Keine Berechtigung.");
      }
      let istLeitungLeser = false;
      let leitungMandantId = null;
      let leitungRaum = null;
      if (s.rolle !== "betreiber") {
        if (!pfadErlaubtFuerLeitungLesen(pfad, methode) || !sitzungsRolleBekannt(s.rolle)) {
          return fehler(403, "KEINE_BERECHTIGUNG", "Nur für den Betreiber.");
        }
        const tor = await sitzungsRaumTor(store, s);
        if (tor) return tor;
        const gelesen = await bestandLesenStreng(store, s.bestand);
        const bestand = gelesen && gelesen.bestand;
        const m = bestand ? eigenerMandant(bestand, s) : null;
        if (!m) return fehler(403, "KEINE_BERECHTIGUNG", "Keine Berechtigung.");
        const rolle = wirksameRolle(s, bestand);
        if (rollenSitzungOhneFaktor(s, rolle)) {
          await sitzungBeendenFn(merkmalAusFn(req));
          return fehler(401, "ZWEIFAKTOR_PFLICHT", "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", {
            zweifaktor: "neu-anmelden",
          });
        }
        if (rolle !== "leitung" || !s.mandantId) {
          return fehler(403, "KEINE_BERECHTIGUNG", "Keine Berechtigung.");
        }
        istLeitungLeser = true;
        leitungMandantId = String(s.mandantId);
        leitungRaum = String(s.bestand);
      } else if (betreiberPflichtFn() && s.zweifaktor !== true) {
        await sitzungBeendenFn(merkmalAusFn(req));
        return fehler(401, "ZWEIFAKTOR_PFLICHT", "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", {
          zweifaktor: "neu-anmelden",
        });
      }

      const k = kennungPerson(s);
      const b = await bremseFn(methode === "GET" ? "lesen" : "schreiben", k);
      if (!b || !b.frei) return zuVielAntwort(b ? b.wartet : 60);

      const qaRaum = istLeitungLeser ? null : qaBetreiberRaum(s);
      if (qaRaum && methode === "POST") {
        return fehler(
          403,
          "QA_RAUM_SCHREIBGESPERRT",
          "Im raumgebundenen QA-Modus sind Schreibaktionen auf dem globalen Bankabgleich gesperrt.",
        );
      }

      const jetzt = zeitAusDeps(deps);
      const heuteTag = datumKurz(jetzt);
      const akteur = akteurHash(s);

      if (pfad === "/api/bank-abgleich/mandate" && methode === "GET") {
        const paramMandant = (url.searchParams.get("mandantId") || "").trim();
        const paramRaum = (url.searchParams.get("raum") || "").trim();
        const paramVertrag = (url.searchParams.get("vertragId") || "").trim();
        const paramStatus = (url.searchParams.get("status") || "").trim();
        const zielMandant = istLeitungLeser ? leitungMandantId : paramMandant;
        const zielRaum = istLeitungLeser ? leitungRaum : (qaRaum || paramRaum || "standard");
        if (istLeitungLeser && paramMandant && paramMandant !== leitungMandantId) {
          return fehler(403, "KEINE_BERECHTIGUNG", "Zugriff auf fremden Mandanten nicht erlaubt.");
        }
        if (istLeitungLeser && paramRaum && paramRaum !== leitungRaum) {
          return fehler(403, "KEINE_BERECHTIGUNG", "Zugriff auf fremden Datenraum nicht erlaubt.");
        }
        if (qaRaum && paramRaum && paramRaum !== qaRaum) {
          return fehler(403, "KEINE_BERECHTIGUNG", "Zugriff auf fremden Datenraum nicht erlaubt.");
        }
        if (!zielMandant) {
          return fehler(400, "MANDANT_FEHLT", "Bitte mandantId angeben.");
        }
        if (qaRaum) {
          const qaMandanten = await qaRaumMandanten(store, qaRaum);
          if (!qaMandanten.has(zielMandant)) {
            return fehler(403, "KEINE_BERECHTIGUNG", "Zugriff auf fremden Mandanten nicht erlaubt.");
          }
        }
        const erg = await mandateFuerMandantLesen(store, {
          raum: zielRaum,
          mandantId: zielMandant,
          ...(paramVertrag ? { vertragId: paramVertrag } : {}),
          ...(paramStatus ? { status: paramStatus } : {}),
        });
        if (!erg.ok) return fehler(httpStatusFuerSepaAblageCode(erg.code), erg.code, erg.fehler);
        const mandate = erg.mandate.map((m) => ({
          ...m,
          zahlungsartFallback: zahlungsartFallbackHinweisFuerMandat(m.status, m.widerrufsGrund || m.aussetzungsGrund || null),
        }));
        return jsonAntwort({
          ok: true,
          stand: jetzt,
          raum: zielRaum,
          mandantId: zielMandant,
          mandate,
          sperren: sperrenStand(),
        });
      }

      if (pfad === "/api/bank-abgleich/mandate/detail" && methode === "GET") {
        const paramMandant = (url.searchParams.get("mandantId") || "").trim();
        const paramRaum = (url.searchParams.get("raum") || "").trim();
        const mandatReferenz = (url.searchParams.get("mandatReferenz") || "").trim();
        const paramVertrag = (url.searchParams.get("vertragId") || "").trim();
        const zielMandant = istLeitungLeser ? leitungMandantId : paramMandant;
        const zielRaum = istLeitungLeser ? leitungRaum : (qaRaum || paramRaum || "standard");
        if (istLeitungLeser && ((paramMandant && paramMandant !== leitungMandantId) || (paramRaum && paramRaum !== leitungRaum))) {
          return fehler(403, "KEINE_BERECHTIGUNG", "Zugriff auf fremden Mandanten oder Raum nicht erlaubt.");
        }
        if (qaRaum && paramRaum && paramRaum !== qaRaum) {
          return fehler(403, "KEINE_BERECHTIGUNG", "Zugriff auf fremden Datenraum nicht erlaubt.");
        }
        if (!zielMandant || !mandatReferenz) {
          return fehler(400, "EINGABE_UNGUELTIG", "mandantId und mandatReferenz sind erforderlich.");
        }
        if (qaRaum) {
          const qaMandanten = await qaRaumMandanten(store, qaRaum);
          if (!qaMandanten.has(zielMandant)) {
            return fehler(403, "KEINE_BERECHTIGUNG", "Zugriff auf fremden Mandanten nicht erlaubt.");
          }
        }
        const erg = await mandatAusAblageLesen(store, {
          raum: zielRaum,
          mandantId: zielMandant,
          mandatReferenz,
          ...(paramVertrag ? { vertragId: paramVertrag } : {}),
        });
        if (!erg.ok) return fehler(httpStatusFuerSepaAblageCode(erg.code), erg.code, erg.fehler);
        const pnRes = await vorankuendigungenFuerMandantLesen(store, {
          raum: zielRaum,
          mandantId: zielMandant,
          mandatReferenz,
        });
        return jsonAntwort({
          ok: true,
          stand: jetzt,
          mandat: {
            ...erg.mandat,
            zahlungsartFallback: zahlungsartFallbackHinweisFuerMandat(
              erg.mandat.status,
              erg.mandat.widerrufsGrund || erg.mandat.aussetzungsGrund || null,
            ),
          },
          preNotifications: pnRes.ok ? pnRes.preNotifications : [],
          sperren: sperrenStand(),
        });
      }

      if (pfad === "/api/bank-abgleich/vorankuendigungen" && methode === "GET") {
        const paramMandant = (url.searchParams.get("mandantId") || "").trim();
        const paramRaum = (url.searchParams.get("raum") || "").trim();
        const mandatReferenz = (url.searchParams.get("mandatReferenz") || "").trim();
        const rechnungsNummer = (url.searchParams.get("rechnungsNummer") || "").trim();
        const rechnungId = (url.searchParams.get("rechnungId") || "").trim();
        const zielMandant = istLeitungLeser ? leitungMandantId : paramMandant;
        const zielRaum = istLeitungLeser ? leitungRaum : (qaRaum || paramRaum || "standard");
        if (istLeitungLeser && ((paramMandant && paramMandant !== leitungMandantId) || (paramRaum && paramRaum !== leitungRaum))) {
          return fehler(403, "KEINE_BERECHTIGUNG", "Zugriff auf fremden Mandanten oder Raum nicht erlaubt.");
        }
        if (qaRaum && paramRaum && paramRaum !== qaRaum) {
          return fehler(403, "KEINE_BERECHTIGUNG", "Zugriff auf fremden Datenraum nicht erlaubt.");
        }
        if (!zielMandant) {
          return fehler(400, "MANDANT_FEHLT", "Bitte mandantId angeben.");
        }
        if (qaRaum) {
          const qaMandanten = await qaRaumMandanten(store, qaRaum);
          if (!qaMandanten.has(zielMandant)) {
            return fehler(403, "KEINE_BERECHTIGUNG", "Zugriff auf fremden Mandanten nicht erlaubt.");
          }
        }
        const erg = await vorankuendigungenFuerMandantLesen(store, {
          raum: zielRaum,
          mandantId: zielMandant,
          ...(mandatReferenz ? { mandatReferenz } : {}),
          ...(rechnungsNummer ? { rechnungsNummer } : {}),
          ...(rechnungId ? { rechnungId } : {}),
        });
        if (!erg.ok) return fehler(httpStatusFuerSepaAblageCode(erg.code), erg.code, erg.fehler);
        return jsonAntwort({
          ok: true,
          stand: jetzt,
          raum: zielRaum,
          mandantId: zielMandant,
          preNotifications: erg.preNotifications,
          sperren: sperrenStand(),
        });
      }

      if (pfad === "/api/bank-abgleich/status") {
        const depot = qaRaum ? leeresBankDepot() : await bankAbgleichLesen(store);
        const bankanbindung = bankanbindungErstellen(deps, depot);
        const grenkeProfilStatus = grenkeProfilStatusLesen(istObjekt(deps.profil) ? deps.profil : GRENKE_BANK_PROFIL);
        const sidecarBereitschaft = sidecarBereitschaftErstellen(deps, { qaRaum: Boolean(qaRaum) });
        return jsonAntwort({
          ok: true,
          stand: jetzt,
          bankanbindung,
          grenkeProfilStatus,
          sidecarBereitschaft,
          sperren: bankanbindung.sperren,
          autoSperren: autoSperrenStand(),
          kanalRouting: {
            standardSepaKanal: deps.bevorzugterKanal === "psp" ? "psp" : "bank",
            bankAnbieter: "GRENKE Business",
            unterstuetzteVerfahren: ["rechnung", "ueberweisung", "sepa_lastschrift"],
          },
          letzterBankabruf: qaRaum ? null : depot.letzterBankabruf,
          freigaben: freigabenErstellen(bankanbindung.parserVerfuegbar, deps),
          unterstuetzteFormate: BANK_FORMATE,
          maxXmlBytes: XML_MAX_BYTES,
        });
      }

      if (pfad === "/api/bank-abgleich/uebersicht") {
        const abrVorab = await abrechnungStoreVorabPruefen(store);
        if (!abrVorab.ok) {
          return fehler(503, abrVorab.code || "STORE_BESCHAEDIGT", abrVorab.fehler || "Buchhaltungszustand ist beschädigt (fail-closed).");
        }
        const [rechnungenRoh, depotRoh] = await Promise.all([
          rechnungenLesenFn(store),
          qaRaum ? Promise.resolve(leeresBankDepot()) : bankAbgleichLesen(store),
        ]);
        const abrRoh = (!qaRaum && abrVorab.vorhanden) ? abrVorab.zustand : null;
        let sichereRechnungen = Array.isArray(rechnungenRoh) ? rechnungenRoh : [];
        if (qaRaum) {
          const qaMandanten = await qaRaumMandanten(store, qaRaum);
          const qaEinzelRaum = new Map();
          for (const mid of qaMandanten) {
            if (brauchtEinzelRaumPruefung(sichereRechnungen, qaRaum, mid)) {
              const raeume = await raeumeMitMandant(store, mid);
              qaEinzelRaum.set(mid, istEinzelRaum(store, raeume, qaRaum));
            }
          }
          sichereRechnungen = sichereRechnungen.filter((e) => Boolean(e && typeof e === "object" && e.mandantId)
            && qaMandanten.has(String(e.mandantId))
            && eintragPasstZuRaum(e, qaRaum, String(e.mandantId), qaEinzelRaum.get(String(e.mandantId)) === true));
        }
        const bankanbindung = bankanbindungErstellen(deps, depotRoh);
        const grenkeProfilStatus = grenkeProfilStatusLesen(istObjekt(deps.profil) ? deps.profil : GRENKE_BANK_PROFIL);
        const sidecarBereitschaft = sidecarBereitschaftErstellen(deps, { qaRaum: Boolean(qaRaum) });
        const daten = uebersichtAuswerten(sichereRechnungen, depotRoh, heuteTag, abrRoh);
        return jsonAntwort({
          ok: true,
          stand: jetzt,
          ...daten,
          bankanbindung,
          grenkeProfilStatus,
          sidecarBereitschaft,
          sperren: bankanbindung.sperren,
          autoSperren: autoSperrenStand(),
          freigaben: freigabenErstellen(bankanbindung.parserVerfuegbar, deps),
          unterstuetzteFormate: BANK_FORMATE,
          maxXmlBytes: XML_MAX_BYTES,
        });
      }

      const maxBytes = pfad === "/api/bank-abgleich/import" ? IMPORT_JSON_MAX_BYTES : JSON_MAX_BYTES;
      const rumpf = await rumpfLesen(req, maxBytes);
      if (rumpf.fehlerAntwort) return rumpf.fehlerAntwort;
      const daten = rumpf.daten;

      const faktorErg = await frischerFaktor({
        store,
        k,
        sitzung: s,
        code: daten.zweifaktorCode !== undefined ? daten.zweifaktorCode : daten.zweifaktor,
      });
      if (faktorErg.antwort) return faktorErg.antwort;

      if (pfad === "/api/bank-abgleich/mandate" && methode === "POST") {
        const raum = typeof daten.raum === "string" && daten.raum.trim() ? daten.raum.trim() : "standard";
        const erg = await mandatInAblageAnlegen(store, {
          ...daten,
          raum,
          rolle: "betreiber",
          akteur,
          jetztIso: jetzt,
          stichtag: heuteTag,
        }, {
          raum,
          jetzt: () => jetzt,
          nurSynthetisch: !(sperrenStand().LIVE_ZAHLUNG_FREIGEGEBEN === true),
        });
        if (!erg.ok) return fehler(httpStatusFuerSepaAblageCode(erg.code), erg.code, erg.fehler);
        await protokollFn("bank-abgleich", k, "mandat_anlegen", `Mandat ${erg.mandat?.mandatReferenz || ""} (${erg.mandat?.status || ""})`).catch(() => {});
        return jsonAntwort({
          ok: true,
          idempotent: erg.idempotent === true,
          mandat: erg.mandat,
          sperren: sperrenStand(),
        }, erg.idempotent ? 200 : 201);
      }

      if (pfad === "/api/bank-abgleich/mandate/status" && methode === "POST") {
        const raum = typeof daten.raum === "string" && daten.raum.trim() ? daten.raum.trim() : "standard";
        const erg = await mandatInAblageStatusWechseln(store, {
          ...daten,
          raum,
          rolle: "betreiber",
          akteur,
          jetztIso: jetzt,
          stichtag: heuteTag,
        }, { raum, jetzt: () => jetzt });
        if (!erg.ok) return fehler(httpStatusFuerSepaAblageCode(erg.code), erg.code, erg.fehler);
        let zahlungsartFallback = null;
        if (erg.mandat && (erg.mandat.status === "ausgesetzt" || erg.mandat.status === "widerrufen" || erg.mandat.status === "abgelaufen")) {
          zahlungsartFallback = await zahlungsartFallbackInAbrechnungVermerken(store, {
            mandantId: erg.mandat.mandantId,
            mandatReferenz: erg.mandat.mandatReferenz,
            mandatStatus: erg.mandat.status,
            grund: erg.mandat.widerrufsGrund || erg.mandat.aussetzungsGrund || daten.grund || null,
            jetzt,
            akteur,
          });
        }
        await protokollFn("bank-abgleich", k, "mandat_status", `Mandat ${erg.mandat?.mandatReferenz || ""} -> ${erg.mandat?.status || ""}`).catch(() => {});
        return jsonAntwort({
          ok: true,
          idempotent: erg.idempotent === true,
          mandat: erg.mandat,
          ...(zahlungsartFallback ? { zahlungsartFallback } : {}),
          sperren: sperrenStand(),
        });
      }

      if (pfad === "/api/bank-abgleich/vorankuendigungen" && methode === "POST") {
        const raum = typeof daten.raum === "string" && daten.raum.trim() ? daten.raum.trim() : "standard";
        const erg = await vorankuendigungInAblageAnlegen(store, {
          ...daten,
          raum,
          rolle: "betreiber",
          akteur,
          jetztIso: jetzt,
        }, { raum, jetzt: () => jetzt });
        if (!erg.ok) return fehler(httpStatusFuerSepaAblageCode(erg.code), erg.code, erg.fehler);
        await protokollFn("bank-abgleich", k, "vorankuendigung_anlegen", `Pre-Notification ${erg.preNotification?.id || ""}`).catch(() => {});
        return jsonAntwort({
          ok: true,
          idempotent: erg.idempotent === true,
          preNotification: erg.preNotification,
          sperren: sperrenStand(),
        }, erg.idempotent ? 200 : 201);
      }

      if (pfad === "/api/bank-abgleich/vorankuendigungen/status" && methode === "POST") {
        const raum = typeof daten.raum === "string" && daten.raum.trim() ? daten.raum.trim() : "standard";
        const erg = await vorankuendigungInAblageStatusWechseln(store, {
          ...daten,
          raum,
          rolle: "betreiber",
          akteur,
          jetztIso: jetzt,
        }, { raum, jetzt: () => jetzt });
        if (!erg.ok) return fehler(httpStatusFuerSepaAblageCode(erg.code), erg.code, erg.fehler);
        await protokollFn("bank-abgleich", k, "vorankuendigung_status", `Pre-Notification ${erg.preNotification?.id || ""} -> ${erg.preNotification?.status || ""}`).catch(() => {});
        return jsonAntwort({
          ok: true,
          idempotent: erg.idempotent === true,
          preNotification: erg.preNotification,
          sperren: sperrenStand(),
        });
      }

      if (pfad === "/api/bank-abgleich/einreichung" && methode === "POST") {
        const aktion = typeof daten.aktion === "string" ? daten.aktion.trim() : "";
        const freigabe = liveBankFreigabeBewerten(deps);
        const modusEingabe = typeof daten.modus === "string" ? daten.modus.trim().toLowerCase() : "test";
        if (aktion === "sammel_erstellen") {
          if (modusEingabe !== "vorschau" && modusEingabe !== "synthetisch" && modusEingabe !== "produktiv") {
            return fehler(400, "MODUS_UNGUELTIG", "Erlaubte Modi: vorschau, synthetisch, produktiv.");
          }
          if (modusEingabe === "produktiv" && (!freigabe.erlaubt || freigabe.sperren.SEPA_AUTO_EINZUG_ERLAUBT !== true)) {
            return fehler(403, "LIVE_GESPERRT", "Produktive SEPA-Sammeleinzug-Erstellung ist gesperrt.", {
              sperren: freigabe.sperren,
              blocker: freigabe.blocker,
            });
          }
          const rohPositionen = Array.isArray(daten.positionen) ? daten.positionen : [];
          if (rohPositionen.length === 0) {
            return fehler(400, "EINGABE_UNGUELTIG", "Mindestens eine Position ist erforderlich.");
          }
          const aufgeloestePositionen = [];
          for (const pos of rohPositionen) {
            if (!istObjekt(pos)) return fehler(400, "EINGABE_UNGUELTIG", "Position muss ein Objekt sein.");
            const mRef = pos.mandat && istObjekt(pos.mandat) ? (pos.mandat.mandatReferenz || pos.mandat.mandatId) : pos.mandatReferenz;
            const mId = pos.mandantId;
            const raum = typeof pos.raum === "string" && pos.raum.trim() ? pos.raum.trim() : "standard";
            if (!pos.mandat || !pos.mandat.iban) {
              const ibanErg = await ibanReferenzAufloesen(deps.ibanReferenzResolver, {
                raum,
                mandantId: mId,
                mandatReferenz: mRef,
                kontoreferenz: pos.mandat?.kontoreferenz ?? pos.kontoreferenz ?? null,
                nurSynthetisch: modusEingabe !== "produktiv",
              });
              if (!ibanErg.ok) {
                return fehler(httpStatusFuerSepaAblageCode(ibanErg.code), ibanErg.code, ibanErg.fehler);
              }
              const gespeichert = await mandatAusAblageLesen(store, { raum, mandantId: mId, mandatReferenz: mRef });
              if (!gespeichert.ok) {
                return fehler(httpStatusFuerSepaAblageCode(gespeichert.code), gespeichert.code, gespeichert.fehler);
              }
              aufgeloestePositionen.push({
                ...pos,
                mandat: {
                  ...gespeichert.mandat,
                  ...(istObjekt(pos.mandat) ? pos.mandat : {}),
                  iban: ibanErg.iban,
                  ...(ibanErg.bic ? { bic: ibanErg.bic } : {}),
                },
              });
            } else {
              aufgeloestePositionen.push(pos);
            }
          }
          const sammelErg = sepaSammelEinzugErstellen({
            ...daten,
            modus: modusEingabe,
            erstellungsZeitIso: daten.erstellungsZeitIso || jetzt,
            positionen: aufgeloestePositionen,
          });
          if (!sammelErg.ok) {
            return fehler(
              sammelErg.code === "LIVE_GESPERRT" || sammelErg.code === "ECHTE_BANKDATEN_GESPERRT" ? 403 : 422,
              sammelErg.code || "EINGABE_UNGUELTIG",
              sammelErg.fehler || "SEPA-Sammeleinzug konnte nicht erstellt werden.",
              { abgelehnt: sammelErg.abgelehnt || [], ausgeschlossen: sammelErg.ausgeschlossen || [] },
            );
          }
          const sichereDateien = (sammelErg.dateien || []).map((d) => ({
            dateiIndex: d.dateiIndex,
            msgId: d.msgId,
            schema: d.schema,
            anzahl: d.anzahl,
            ctrlSumCent: d.ctrlSumCent,
            betragIso: d.betragIso,
            pmtInfAnzahl: d.pmtInfAnzahl,
            sha256: d.sha256,
            xmlLaengeBytes: Buffer.byteLength(d.xml || "", "utf8"),
            transaktionen: d.transaktionen,
          }));
          if (typeof deps.sammelXmlUebergebenFn === "function" && modusEingabe === "produktiv") {
            await deps.sammelXmlUebergebenFn({ dateien: sammelErg.dateien, akteur, jetzt });
          }
          await protokollFn("bank-abgleich", k, "sammel_erstellen", `pain.008 (${modusEingabe}, ${sammelErg.gesamtAnzahl} Tx)`).catch(() => {});
          return jsonAntwort({
            ok: true,
            modus: sammelErg.modus,
            schemaVersion: sammelErg.schemaVersion,
            istSynthetischeVorschau: sammelErg.istSynthetischeVorschau,
            gesamtAnzahl: sammelErg.gesamtAnzahl,
            gesamtBetragCent: sammelErg.gesamtBetragCent,
            gesamtBetragIso: sammelErg.gesamtBetragIso,
            dateien: sichereDateien,
            abgelehnt: sammelErg.abgelehnt,
            ausgeschlossen: sammelErg.ausgeschlossen,
            sperren: freigabe.sperren,
          });
        }

        const bankAktionen = new Set([
          "einreichen",
          "freigabe_status",
          "freigabe_bestaetigen",
          "uebertragung_pruefen",
          "wiederholen",
          "umsaetze_holen",
        ]);
        if (!bankAktionen.has(aktion)) {
          return fehler(400, "AKTION_UNGUELTIG", "Erlaubte Aktionen: sammel_erstellen, einreichen, freigabe_status, freigabe_bestaetigen, uebertragung_pruefen, wiederholen, umsaetze_holen.");
        }
        const istProduktiv = modusEingabe === "produktiv" || daten.produktiv === true;
        if ((istProduktiv || aktion === "einreichen" || aktion === "wiederholen") && (!freigabe.erlaubt || freigabe.sperren.SEPA_AUTO_EINZUG_ERLAUBT !== true)) {
          if (istProduktiv || !istObjekt(deps.bankSchnittstelle) || deps.bankSchnittstelle.modus !== "test") {
            return fehler(403, "LIVE_GESPERRT", "Bank-Einreichung ist gesperrt (LIVE_ZAHLUNG_FREIGEGEBEN / SEPA_AUTO_EINZUG_ERLAUBT / GRENKE-Profil).", {
              sperren: freigabe.sperren,
              blocker: freigabe.blocker,
            });
          }
        }
        const schnittstelle = bankSchnittstelleAufloesen(deps, store, istProduktiv ? "produktiv" : "test", jetzt);
        let erg;
        if (aktion === "einreichen") {
          erg = await schnittstelle.auftragEinreichen(daten.auftrag || daten);
        } else if (aktion === "freigabe_status") {
          erg = await schnittstelle.freigabeStatus(daten);
        } else if (aktion === "freigabe_bestaetigen") {
          erg = await schnittstelle.freigabeBestaetigen({ ...daten, bestaetigtDurch: akteur });
        } else if (aktion === "uebertragung_pruefen") {
          erg = await schnittstelle.uebertragungPruefen(daten);
        } else if (aktion === "wiederholen") {
          erg = await schnittstelle.wiederholen(daten);
        } else {
          erg = await schnittstelle.umsaetzeAbrufen(daten);
        }
        if (!erg || erg.ok === false) {
          const code = (erg && erg.code) || "BANK_MODUS_GESPERRT";
          const status = (code === "BANK_MODUS_GESPERRT" || code === "LIVE_GESPERRT" || code === "BANK_FREIGABE_ERFORDERLICH")
            ? 403
            : (code === "BANK_AUFTRAG_NICHT_GEFUNDEN" ? 404 : (code === "EINGABE_UNGUELTIG" ? 422 : 409));
          return fehler(status, code, (erg && erg.fehler) || "Bankaktion fehlgeschlagen.", { sperren: freigabe.sperren });
        }
        await protokollFn("bank-abgleich", k, `einreichung_${aktion}`, `Bankaktion ${aktion}`).catch(() => {});
        return jsonAntwort({ ok: true, aktion, ergebnis: auditDetailsBereinigen(erg), sperren: freigabe.sperren });
      }

      if (pfad === "/api/bank-abgleich/lauf-vorbereiten") {
        let modusWahl = "test";
        let produktivAnfrage = false;
        if (daten.modus !== undefined && daten.modus !== null && daten.modus !== "") {
          if (typeof daten.modus !== "string") {
            return fehler(400, "MODUS_UNGUELTIG", "Erlaubte Modi: test, aus oder live.");
          }
          const modusNorm = daten.modus.trim().toLowerCase();
          if (modusNorm === "live") {
            produktivAnfrage = true;
            modusWahl = "live";
          } else if (modusNorm !== "test" && modusNorm !== "aus") {
            return fehler(400, "MODUS_UNGUELTIG", "Erlaubte Modi: test oder aus.");
          } else {
            modusWahl = modusNorm;
          }
        }
        if (daten.einreichen === true || daten.uebertragen === true || daten.autoEinzug === true) {
          produktivAnfrage = true;
        }
        const freigabe = liveBankFreigabeBewerten(deps);
        if (produktivAnfrage && !freigabe.erlaubt) {
          await protokollFn("bank-abgleich", k, "gesperrt", "Live-Zahlungslauf durch dynamische Freigabeprüfung abgewiesen").catch(() => {});
          return fehler(
            403,
            "LIVE_GESPERRT",
            "Live-Zahlungsläufe und automatischer SEPA-Einzug sind gesperrt (kommerzielle Freigaben oder GRENKE-Profil nicht bestätigt).",
            { sperren: freigabe.sperren, autoSperren: freigabe.autoSperren, liveUebertragungErlaubt: false, blocker: freigabe.blocker },
          );
        }

        let monatFilter = null;
        if (daten.monat !== undefined && daten.monat !== null && daten.monat !== "") {
          if (!monatGueltig(daten.monat)) return fehler(400, "MONAT_UNGUELTIG", "Ungültiger Monat (JJJJ-MM erwartet).");
          monatFilter = daten.monat;
        }
        let zielIds = null;
        if (daten.rechnungIds !== undefined) {
          if (!Array.isArray(daten.rechnungIds) || daten.rechnungIds.length > 200
            || daten.rechnungIds.some((id) => typeof id !== "string" || !ID_RE.test(id))) {
            return fehler(400, "RECHNUNG_IDS_UNGUELTIG", "Ungültige Rechnungsliste.");
          }
          zielIds = new Set(daten.rechnungIds);
        }

        const abrVorab = await abrechnungStoreVorabPruefen(store);
        if (!abrVorab.ok) {
          return fehler(503, abrVorab.code || "STORE_BESCHAEDIGT", abrVorab.fehler || "Buchhaltungszustand ist beschädigt (fail-closed).");
        }
        const alleRechnungen = await rechnungenLesenFn(store);
        const liste = Array.isArray(alleRechnungen) ? alleRechnungen.filter(istObjekt) : [];
        const geeignet = liste.filter((r) => {
          if (!["offen", "ueberfaellig"].includes(r.status)) return false;
          const reMonat = monatGueltig(r.abrechnungsMonat) ? r.abrechnungsMonat : datumKurz(r.datum).slice(0, 7);
          if (monatFilter && reMonat !== monatFilter) return false;
          if (zielIds && !zielIds.has(String(r.id))) return false;
          return true;
        });

        if (zielIds && geeignet.length !== zielIds.size) {
          return fehler(400, "RECHNUNG_NICHT_OFFEN", "Mindestens eine ausgewählte Rechnung fehlt oder ist nicht offen.");
        }
        if (geeignet.length === 0) {
          return fehler(409, "KEINE_OFFENEN_RECHNUNGEN", "Keine offenen Rechnungen für einen Vorschau-Lauf gefunden.");
        }

        const kanalVerteilung = { bank: 0, psp: 0, ueberweisung: 0, rechnung: 0 };
        for (const r of geeignet) {
          const kInfo = zahlungskanalFuerRechnung(r, deps);
          kanalVerteilung[kInfo.kanal] = (kanalVerteilung[kInfo.kanal] || 0) + 1;
        }

        if (produktivAnfrage) {
          for (const r of geeignet) {
            const kInfo = zahlungskanalFuerRechnung(r, deps);
            if (!kInfo.sepaErforderlich) continue;
            const mInfo = await mandatRechnungsStatusZusammenfassen(store, {
              raum: r.raum || "standard",
              mandantId: r.mandantId,
              vertragId: r.vertragId || null,
              mandatsRef: r.mandatsRef || r.mandatReferenz || null,
              rechnungsNummer: r.rechnungsNummer || null,
              rechnungId: r.id || null,
              stichtag: heuteTag,
            });
            if (!mInfo.istEinzugsfaehig) {
              return fehler(
                409,
                "MANDAT_NICHT_AKTIV",
                `Rechnung ${r.rechnungsNummer || r.id}: kein aktives, dauerhaft gespeichertes SEPA-Mandat (${mInfo.mandatStatus}).`,
                { rechnungId: String(r.id), mandatStatus: mInfo.mandatStatus },
              );
            }
            if (mInfo.vorankuendigungAbstimmungErforderlich) {
              return fehler(
                409,
                "ABSTIMMUNG_ERFORDERLICH",
                `Rechnung ${r.rechnungsNummer || r.id}: unklarer Vorankündigungs-Zustellstatus muss vor Einreichung abgestimmt werden.`,
                { rechnungId: String(r.id) },
              );
            }
            if (!mInfo.vorankuendigungId) {
              return fehler(
                409,
                "VORANKUENDIGUNG_FEHLT",
                `Rechnung ${r.rechnungsNummer || r.id}: keine gültige SEPA-Vorankündigung (Pre-Notification) vorhanden.`,
                { rechnungId: String(r.id) },
              );
            }
            if (mInfo.vorankuendigungStatus !== "versendet" && mInfo.vorankuendigungStatus !== "zugestellt") {
              return fehler(
                409,
                "VORANKUENDIGUNG_NICHT_VERSENDET",
                `Rechnung ${r.rechnungsNummer || r.id}: SEPA-Vorankündigung hat Status „${mInfo.vorankuendigungStatus}“ (erforderlich: versendet oder zugestellt).`,
                { rechnungId: String(r.id), vorankuendigungStatus: mInfo.vorankuendigungStatus },
              );
            }
            const pnFrist = vorankuendigungFristPruefen({
              faelligkeitsDatum: r.faelligAm || mInfo.vorankuendigungFaelligkeitsDatum,
              versandDatum: mInfo.vorankuendigungVersandDatum,
              schema: mInfo.mandatSchema || "CORE",
              cor1: mInfo.vorankuendigungCor1Aktiv === true,
              ...(Number.isSafeInteger(mInfo.vorankuendigungMindestVorlaufTage)
                ? { mindestVorlaufTage: mInfo.vorankuendigungMindestVorlaufTage }
                : {}),
            });
            if (!pnFrist.ok) {
              return fehler(
                409,
                "VORANKUENDIGUNG_FRIST_ZU_KURZ",
                `Rechnung ${r.rechnungsNummer || r.id}: Vorankündigungsfrist nicht eingehalten (${pnFrist.code}).`,
                { rechnungId: String(r.id), fristCode: pnFrist.code },
              );
            }
          }
        }

        const lauf = {
          id: neueId("lauf"),
          erstelltAm: jetzt,
          erstelltVon: akteur,
          monat: monatFilter || (heuteTag ? heuteTag.slice(0, 7) : ""),
          anzahl: geeignet.length,
          summeEuro: runde2(geeignet.reduce((s0, r) => s0 + betragWert(r.bruttoEuro), 0)),
          rechnungIds: geeignet.map((r) => String(r.id)),
          modus: modusWahl,
          kanalVerteilung,
          nurVorschau: !produktivAnfrage,
          gesperrt: !produktivAnfrage,
          status: produktivAnfrage ? "freigabebereit_produktiv" : "vorschau_gesperrt",
          hinweis: produktivAnfrage
            ? "Technisch zur persönlichen VEU-Freigabe vorbereitet. Keine automatische Ausführung ohne Einzelbestätigung."
            : "Nur Vorschau. Keine Bankübertragung und kein automatischer SEPA-Einzug.",
        };

        const schreibErg = await bankAbgleichAendern(store, (depot) => {
          const cap = kapazitaetPruefen(depot, { zahlungslaeufe: 1, audit: 1 });
          if (cap) return cap;
          depot.zahlungslaeufe.push(lauf);
          depot.audit.push(auditDetailsBereinigen({
            id: neueId("ba"),
            zeit: jetzt,
            aktion: "lauf_vorbereitet",
            laufId: lauf.id,
            urheber: akteur,
            details: { anzahl: lauf.anzahl, summeEuro: lauf.summeEuro, modus: modusWahl, nurVorschau: !produktivAnfrage },
          }));
          return { status: 201, ok: true };
        });
        if (schreibErg.status !== 201) return fehler(schreibErg.status, schreibErg.code, schreibErg.fehler);

        await protokollFn("bank-abgleich", k, produktivAnfrage ? "produktiv_vorbereitet" : "vorschau", `Lauf ${lauf.id} (${lauf.anzahl} Rechnungen)`).catch(() => {});
        return jsonAntwort({
          ok: true,
          lauf,
          sperren: freigabe.sperren,
          liveUebertragungErlaubt: freigabe.erlaubt,
        }, 201);
      }

      if (pfad === "/api/bank-abgleich/import") {
        if (daten.mandantId !== undefined && daten.mandantId !== null && daten.mandantId !== "") {
          if (typeof daten.mandantId !== "string" || daten.mandantId.includes("|") || !ID_RE.test(daten.mandantId.trim())) {
            return fehler(400, "MANDANT_UNGUELTIG", "Ungültige Mandanten-ID (Trennzeichen '|' nicht erlaubt).");
          }
        }
        const format = typeof daten.format === "string" ? daten.format.trim().toLowerCase() : "";
        if (!FORMAT_MENGE.has(format)) {
          return fehler(400, "FORMAT_UNGUELTIG", "Unterstützte Formate: camt.052, camt.053, camt.054, pain.002, csv.");
        }

        const istCsv = format === "csv";
        let rohInhalt;
        let byteLaenge;
        let dateiname;
        let sha256;
        let geparst;

        if (istCsv) {
          const csvText = typeof daten.csv === "string"
            ? daten.csv
            : (typeof daten.inhalt === "string" ? daten.inhalt : "");
          if (!csvText.trim()) {
            return fehler(400, "CSV_FEHLT", "Bitte eine CSV-Datei oder CSV-Inhalt angeben.");
          }
          byteLaenge = Buffer.byteLength(csvText, "utf8");
          if (byteLaenge > CSV_MAX_BYTES) {
            return fehler(413, "CSV_ZU_GROSS", "Die CSV-Datei überschreitet die zulässige Größe von 512 KB.");
          }
          rohInhalt = csvText;
          dateiname = dateinameBereinigen(daten.dateiname, "manuell.csv");
          sha256 = createHash("sha256").update(csvText, "utf8").digest("hex");

          if (typeof csvParserFn !== "function") {
            await protokollFn("bank-abgleich", k, "import-gesperrt", "CSV-Parser fehlt").catch(() => {});
            return fehler(
              503,
              "PARSER_NICHT_VERFUEGBAR",
              "Der CSV-Parser ist in diesem Stand noch nicht eingebunden. Die Datei wurde sicher abgewiesen.",
              { format, sha256, dateiname, groesseBytes: byteLaenge },
            );
          }

          let csvRohErg;
          try {
            csvRohErg = await csvParserFn(rohInhalt, { dateiname, sha256, maxBytes: CSV_MAX_BYTES });
          } catch (e) {
            if (e && e.code === "PARSER_NICHT_VERFUEGBAR") {
              return fehler(
                503,
                "PARSER_NICHT_VERFUEGBAR",
                "Der CSV-Parser ist in diesem Stand noch nicht eingebunden. Die Datei wurde sicher abgewiesen.",
                { format, sha256, dateiname, groesseBytes: byteLaenge },
              );
            }
            return fehler(422, "CSV_UNGUELTIG", "Die CSV-Datei konnte nicht sicher verarbeitet werden.", { format, sha256 });
          }
          const csvNormal = csvParserAntwortZuNormal(csvRohErg, sha256);
          if (!csvNormal.ok) {
            return fehler(422, csvNormal.code, csvNormal.fehler, { format, sha256 });
          }
          geparst = csvNormal;
        } else {
          if (typeof daten.xml !== "string" || !daten.xml.trim()) {
            return fehler(400, "XML_FEHLT", "Bitte eine XML-Datei oder XML-Inhalt angeben.");
          }
          byteLaenge = Buffer.byteLength(daten.xml, "utf8");
          if (byteLaenge > XML_MAX_BYTES) {
            return fehler(413, "XML_ZU_GROSS", "Die XML-Datei überschreitet die zulässige Größe von 512 KB.");
          }
          const xmlTrim = daten.xml.trim();
          if (XML_VERBOTEN_RE.test(xmlTrim)) {
            return fehler(422, "XML_UNZULAESSIG", "XML mit externen Entitäten oder DOCTYPE wird abgelehnt.");
          }
          if (!XML_START_RE.test(xmlTrim) || !xmlTrim.endsWith(">")) {
            return fehler(422, "XML_UNGUELTIG", "Die übergebene Datei ist kein wohlgeformtes XML-Dokument.");
          }

          dateiname = dateinameBereinigen(daten.dateiname, "manuell.xml");
          sha256 = createHash("sha256").update(daten.xml, "utf8").digest("hex");

          if (typeof xmlParserFn !== "function") {
            await protokollFn("bank-abgleich", k, "import-gesperrt", `XML-Parser fehlt (${format})`).catch(() => {});
            return fehler(
              503,
              "PARSER_NICHT_VERFUEGBAR",
              "Der XML-Parser ist in diesem Stand noch nicht eingebunden. Die Datei wurde sicher abgewiesen.",
              { format, sha256, dateiname, groesseBytes: byteLaenge },
            );
          }

          try {
            geparst = await xmlParserFn({ xml: xmlTrim, format, dateiname, sha256 });
          } catch {
            return fehler(422, "XML_UNGUELTIG", "Die XML-Datei konnte nicht sicher verarbeitet werden.", { format, sha256 });
          }
        }

        const importId = neueId("imp");
        const norm = parserErgebnisNormalisieren(geparst, format, jetzt, importId);
        if (!norm || norm.fehlerCode === "ZU_VIELE_BUCHUNGEN") {
          return fehler(
            422,
            norm && norm.fehlerCode ? norm.fehlerCode : (istCsv ? "CSV_UNGUELTIG" : "XML_UNGUELTIG"),
            norm && norm.fehlerCode
              ? `Die Datei enthält zu viele Einträge (max. ${PARSER_ARRAY_MAX} je Kategorie).`
              : "Die Datei entspricht nicht dem erwarteten Format.",
            { format, sha256 },
          );
        }

        const importEintrag = {
          id: importId,
          format,
          dateiname,
          groesseBytes: byteLaenge,
          sha256,
          ergebnis: "ok",
          buchungenAnzahl: norm.eingaenge.length,
          ruecklastschriftenAnzahl: norm.ruecklastschriften.length,
          ungeklaertAnzahl: norm.ungeklaerte.length,
          einzuegeAnzahl: norm.einzuege.length,
          importiertAm: jetzt,
          importiertVon: akteur,
        };

        let abrVorab = { ok: true, vorhanden: false };
        if (syncAktiv) {
          abrVorab = await abrechnungStoreVorabPruefen(store);
          if (!abrVorab.ok) {
            return fehler(503, abrVorab.code || "STORE_BESCHAEDIGT", abrVorab.fehler || "Buchhaltungszustand ist beschädigt (fail-closed).");
          }
        }

        const importErg = await bankAbgleichAendern(store, (depot) => {
          if (depot.importHashes.includes(sha256) || depot.importHistorie.some((imp) => imp && imp.sha256 === sha256)) {
            return {
              status: 409,
              code: "IMPORT_DUPLIKAT",
              fehler: "Diese Datei (gleicher SHA-256-Prüfwert) wurde bereits importiert.",
            };
          }
          const bekanntZe = new Set(depot.zahlungseingaenge.map((x) => x.id));
          const bekanntRl = new Set(depot.ruecklastschriften.map((x) => x.id));
          const bekanntUk = new Set(depot.ungeklaerte.map((x) => x.id));
          const bekanntEz = new Set(depot.einzuege.map((x) => x.id));
          const neuZe = norm.eingaenge.filter((e) => !bekanntZe.has(e.id));
          const neuRl = norm.ruecklastschriften.filter((r) => !bekanntRl.has(r.id));
          const neuUk = norm.ungeklaerte.filter((u) => !bekanntUk.has(u.id));
          const neuEz = norm.einzuege.filter((z) => !bekanntEz.has(z.id));
          const cap = kapazitaetPruefen(depot, {
            zahlungseingaenge: neuZe.length,
            ruecklastschriften: neuRl.length,
            ungeklaerte: neuUk.length,
            einzuege: neuEz.length,
            importHistorie: 1,
            audit: 1,
          });
          if (cap) return cap;

          for (const e of neuZe) depot.zahlungseingaenge.push(e);
          for (const r of neuRl) depot.ruecklastschriften.push(r);
          for (const u of neuUk) depot.ungeklaerte.push(u);
          for (const z of neuEz) depot.einzuege.push(z);
          depot.importHistorie.push(importEintrag);
          depot.importHashes.push(sha256);
          depot.letzterBankabruf = {
            zeitpunkt: jetzt,
            quelle: istCsv ? "manuell_csv" : `manuell_xml:${format}`,
            status: "ok",
            hinweis: `Manueller Import (${dateiname})`,
          };
          depot.audit.push(auditDetailsBereinigen({
            id: neueId("ba"),
            zeit: jetzt,
            aktion: istCsv ? "csv_import" : "xml_import",
            importId,
            urheber: akteur,
            details: {
              format,
              groesseBytes: byteLaenge,
              sha256,
              buchungenAnzahl: norm.eingaenge.length,
              ruecklastschriftenAnzahl: norm.ruecklastschriften.length,
              ungeklaertAnzahl: norm.ungeklaerte.length,
            },
          }));
          return { status: 200, ok: true };
        });

        if (importErg.status !== 200) {
          return fehler(importErg.status, importErg.code, importErg.fehler, { format, sha256 });
        }

        let abrechnungSync = null;
        if (syncAktiv) {
          const abrVorhanden = erzwingeSync || daten.synchronisieren === true || abrVorab.vorhanden;
          if (abrVorhanden) {
            const syncMandantId = typeof daten.mandantId === "string" && daten.mandantId.trim()
              ? daten.mandantId.trim()
              : null;
            const mitMandant = (liste) => (syncMandantId ? liste.map((e) => ({ ...e, mandantId: syncMandantId })) : liste);
            const syncErg = await unterRaumsperre(ABRECHNUNG_ZUSTAND_SPERRE, () => abgleichMitAbrechnungSynchronisieren(
              store,
              {
                zahlungseingaenge: mitMandant(norm.eingaenge),
                ruecklastschriften: mitMandant(norm.ruecklastschriften),
                ungeklaerte: mitMandant(norm.ungeklaerte),
              },
              {
                mandantId: syncMandantId,
                stichtag: heuteTag,
                urheber: akteur,
                rechnungenEinmischen: false,
              },
            ));
            if (!syncErg.ok) {
              return fehler(503, syncErg.code || "STORE_BESCHAEDIGT", syncErg.fehler || "Abrechnungsabgleich fehlgeschlagen.");
            }
            const ungeklaerteRuecklastschriftenAnzahl = Array.isArray(syncErg.ungeklaerteRuecklastschriften)
              ? syncErg.ungeklaerteRuecklastschriften.length
              : 0;
            if (ungeklaerteRuecklastschriftenAnzahl > 0) {
              const neueUkRl = syncErg.ungeklaerteRuecklastschriften.map((u) => {
                const gebInfo = gebuehrenInfoAus(u, u.waehrung || "EUR");
                const normCode = rCodeNormalisieren(u.rohCode || u.rsnCd || u.rCode || u.grundcode);
                return auditDetailsBereinigen({
                  id: ID_RE.test(String(u.id || "")) ? String(u.id) : deterministischeId("uk", ["rl-unmatched", format, u.referenz || "", u.betragCent]),
                  datum: datumKurz(u.datum) || heuteTag,
                  betragEuro: Number.isSafeInteger(u.betragCent) ? runde2(u.betragCent / 100) : 0,
                  referenz: referenzKurzSauber(String(u.referenz || ""), "", 140),
                  grund: "Rücklastschrift ohne eindeutige Rechnungszuordnung",
                  art: "ruecklastschrift",
                  rsnCd: normCode.rohCode || normCode.rCode,
                  rCode: normCode.rCode,
                  waehrung: typeof u.waehrung === "string" && WAEHRUNG_ISO_RE.test(u.waehrung) ? u.waehrung : "EUR",
                  cdtDbtInd: "DBIT",
                  gebucht: true,
                  quelle: format,
                  importId,
                  status: "offen",
                  zuordnung: null,
                  ...(gebInfo.gebuehrenCent !== 0 || gebInfo.gebuehrenDetails.length > 0 ? {
                    gebuehrCent: gebInfo.gebuehrCent,
                    gebuehrenCent: gebInfo.gebuehrenCent,
                    gebuehrenWaehrung: gebInfo.gebuehrenWaehrung,
                    gebuehrenDetails: gebInfo.gebuehrenDetails,
                  } : {}),
                });
              });
              const ukErg = await bankAbgleichAendern(store, (depot) => {
                const bekannt = new Set(depot.ungeklaerte.map((x) => String(x.id)));
                const hinz = neueUkRl.filter((x) => !bekannt.has(String(x.id)));
                if (hinz.length === 0) return { status: 200, ok: true };
                const cap = kapazitaetPruefen(depot, { ungeklaerte: hinz.length });
                if (cap) return cap;
                for (const item of hinz) depot.ungeklaerte.push(item);
                return { status: 200, ok: true };
              });
              if (!ukErg || ukErg.status !== 200) {
                return fehler(
                  ukErg && Number.isInteger(ukErg.status) ? ukErg.status : 503,
                  (ukErg && ukErg.code) || "KAPAZITAETSGRENZE_ERREICHT",
                  (ukErg && ukErg.fehler) || "Ungeklärte Rücklastschriften konnten nicht gespeichert werden.",
                );
              }
            }
            const mandatEntscheidungen = [];
            if (Array.isArray(syncErg.mandatPruefenHinweise) && syncErg.mandatPruefenHinweise.length > 0) {
              const abrRechnungen = Array.isArray(abrVorab.zustand?.rechnungen) ? abrVorab.zustand.rechnungen : [];
              for (const hinweis of syncErg.mandatPruefenHinweise) {
                if (!hinweis || !hinweis.mandantId) continue;
                const rAbr = abrRechnungen.find((x) => istObjekt(x) && String(x.id) === String(hinweis.rechnungId));
                const zielStatus = hinweis.zielStatus || mandatZielStatusFuerRCode(hinweis.rCode) || "ausgesetzt";
                const mEnt = await mandatAusRuecklastschriftAktualisieren(store, {
                  raum: (rAbr && typeof rAbr.raum === "string" && rAbr.raum.trim()) ? rAbr.raum.trim() : "standard",
                  mandantId: hinweis.mandantId,
                  mandatReferenz: (rAbr && typeof rAbr.mandatsRef === "string" && rAbr.mandatsRef.trim()) ? rAbr.mandatsRef.trim() : null,
                  vertragId: (rAbr && typeof rAbr.vertragId === "string" && rAbr.vertragId.trim()) ? rAbr.vertragId.trim() : null,
                  ereignisId: hinweis.ereignisId || hinweis.rCode,
                  rTransaktionscode: hinweis.rCode,
                  mandatSperrGrund: `Rücklastschrift ${hinweis.rCode}`,
                  zielStatus,
                  datum: hinweis.datum || heuteTag,
                  jetztIso: jetzt,
                  rolle: "betreiber",
                  akteur,
                });
                if (mEnt && mEnt.dokumentiert === true && mEnt.mandatReferenz) {
                  await zahlungsartFallbackInAbrechnungVermerken(store, {
                    mandantId: hinweis.mandantId,
                    mandatReferenz: mEnt.mandatReferenz,
                    mandatStatus: mEnt.neuerStatus || zielStatus,
                    grund: mEnt.grund || `Rücklastschrift ${hinweis.rCode}`,
                    jetzt,
                    akteur,
                  });
                }
                mandatEntscheidungen.push({ rechnungId: hinweis.rechnungId, ...mEnt });
              }
            }
            if (Array.isArray(syncErg.abgeglicheneSepaZahlungen)) {
              for (const sz of syncErg.abgeglicheneSepaZahlungen) {
                if (!sz || !sz.mandantId || !sz.mandatReferenz || !sz.datum) continue;
                await mandatNutzungVermerken(store, {
                  raum: sz.raum || "standard",
                  mandantId: sz.mandantId,
                  mandatReferenz: sz.mandatReferenz,
                  nutzungsDatum: sz.datum,
                  ereignisId: sz.ereignisId || `sepa-ze:${sz.rechnungId}`,
                  jetztIso: jetzt,
                  akteur,
                });
              }
            }
            await zahlungZustandAusAbgleichSpiegeln(store, {
              zahlungen: mitMandant(norm.eingaenge).map((e) => ({
                ...e,
                betragCent: Math.round(betragWert(e.betragEuro) * 100),
              })).filter((e) => Boolean(e.rechnungId) && e.betragCent > 0),
              ruecklastschriften: mitMandant(norm.ruecklastschriften).map((r) => ({
                ...r,
                betragCent: Math.round(betragWert(r.betragEuro) * 100),
              })).filter((r) => Boolean(r.rechnungId)),
              jetzt,
              akteur,
            });
            abrechnungSync = {
              anzahlSynchronisiert: syncErg.anzahlSynchronisiert,
              uebersprungenDuplikate: syncErg.uebersprungenDuplikate,
              ungeklaerteRuecklastschriftenAnzahl,
              fehlerAnzahl: syncErg.fehlerListe.length,
              autoMahnungLiveFreigegeben: syncErg.autoMahnungLiveFreigegeben,
              ...(mandatEntscheidungen.length > 0 ? { mandatEntscheidungen } : {}),
            };
          }
        }

        await protokollFn("bank-abgleich", k, "import", `${istCsv ? "CSV" : "XML"}-Import ${format} (${importId})`).catch(() => {});
        return jsonAntwort({
          ok: true,
          import: importEintrag,
          ...(abrechnungSync ? { abrechnungSync } : {}),
        });
      }

      if (pfad === "/api/bank-abgleich/klaeren") {
        const vorgangId = typeof daten.vorgangId === "string" ? daten.vorgangId.trim() : "";
        const rechnungId = typeof daten.rechnungId === "string" ? daten.rechnungId.trim() : "";
        const begruendung = textBereinigen(daten.begruendung, BEGRUENDUNG_MAX, BEGRUENDUNG_MIN);
        const aufloesungRoh = daten.aufloesung === undefined || daten.aufloesung === null || daten.aufloesung === ""
          ? "zahlung_zuordnen"
          : (typeof daten.aufloesung === "string" ? daten.aufloesung.trim().toLowerCase() : "");
        const erlaubteAufloesungen = new Set([
          "zahlung_zuordnen",
          "ruecklastschrift_zuordnen",
          "ablehnung_bestaetigen",
          "sammel_zuordnen",
          "klaeren_ohne_zahlung",
        ]);
        if (!ID_RE.test(vorgangId)) return fehler(400, "VORGANG_UNGUELTIG", "Ungültige Vorgangs-ID.");
        if (!ID_RE.test(rechnungId)) return fehler(400, "RECHNUNG_UNGUELTIG", "Ungültige Rechnungs-ID.");
        if (!erlaubteAufloesungen.has(aufloesungRoh)) {
          return fehler(400, "AUFLOESUNG_UNGUELTIG", "Ungültige Auflösungsart.");
        }
        if (!begruendung) {
          return fehler(
            400,
            "BEGRUENDUNG_UNGUELTIG",
            `Bitte eine dokumentierte Begründung angeben (${BEGRUENDUNG_MIN}–${BEGRUENDUNG_MAX} Zeichen).`,
          );
        }

        const abrVorab = await abrechnungStoreVorabPruefen(store);
        if (!abrVorab.ok) {
          return fehler(503, abrVorab.code || "STORE_BESCHAEDIGT", abrVorab.fehler || "Buchhaltungszustand ist beschädigt (fail-closed).");
        }

        const alleRechnungen = await rechnungenLesenFn(store);
        const zielRechnung = (Array.isArray(alleRechnungen) ? alleRechnungen : [])
          .find((r) => istObjekt(r) && String(r.id) === rechnungId);
        if (!zielRechnung) {
          return fehler(404, "RECHNUNG_NICHT_GEFUNDEN", "Die ausgewählte Rechnung wurde nicht gefunden.");
        }
        if (zielRechnung.status === "storniert") {
          return fehler(409, "RECHNUNG_STORNIERT", "Eine stornierte Rechnung kann nicht manuell zugeordnet werden.");
        }
        if (zielRechnung.status === "entwurf" || zielRechnung.istEntwurf === true) {
          return fehler(409, "RECHNUNG_ENTWURF", "Eine Entwurfsrechnung kann nicht manuell zugeordnet werden.");
        }

        const zielNummer = rechnungsNummerSicher(zielRechnung.rechnungsNummer, zielRechnung.id);
        const auditId = neueId("ba");
        const erg = await bankAbgleichAendern(store, (depot) => {
          const vorgang = depot.ungeklaerte.find((v) => String(v.id) === vorgangId);
          if (!vorgang) return { status: 404, code: "VORGANG_NICHT_GEFUNDEN", fehler: "Ungeklärter Vorgang nicht gefunden." };
          if (vorgang.status === "zugeordnet") {
            return { status: 409, code: "BEREITS_ZUGEORDNET", fehler: "Dieser Vorgang ist bereits zugeordnet." };
          }
          const istCrdtEurBuchbar = vorgang.art === "crdt_eur_gebucht"
            && vorgang.waehrung === "EUR"
            && vorgang.cdtDbtInd === "CRDT"
            && vorgang.gebucht === true;
          const istRlBuchbar = vorgang.art === "ruecklastschrift"
            && vorgang.waehrung === "EUR"
            && vorgang.cdtDbtInd === "DBIT"
            && vorgang.gebucht === true;
          const istRjct = vorgang.art === "pain002_rjct";
          const istSammel = vorgang.art === "sammel_unvollstaendig";
          const istSammelBuchbar = istSammel
            && vorgang.waehrung === "EUR"
            && vorgang.cdtDbtInd === "CRDT"
            && vorgang.gebucht === true;

          const zulaessig = (aufloesungRoh === "zahlung_zuordnen" && istCrdtEurBuchbar)
            || (aufloesungRoh === "ruecklastschrift_zuordnen" && istRlBuchbar)
            || (aufloesungRoh === "ablehnung_bestaetigen" && istRjct)
            || (aufloesungRoh === "sammel_zuordnen" && istSammelBuchbar)
            || (aufloesungRoh === "klaeren_ohne_zahlung" && (istRlBuchbar || istRjct || istSammel));
          if (!zulaessig) {
            return {
              status: 409,
              code: "VORGANG_NICHT_BUCHBAR",
              fehler: "Dieser Klärungsvorgang ist für die gewählte Auflösung nicht zulässig (z. B. pain.002 RJCT darf niemals als bezahlt gebucht werden).",
            };
          }
          const cap = kapazitaetPruefen(depot, { audit: 1 });
          if (cap) return cap;
          vorgang.status = "zugeordnet";
          vorgang.zuordnung = auditDetailsBereinigen({
            rechnungId: String(zielRechnung.id),
            rechnungsNummer: zielNummer,
            aufloesung: aufloesungRoh,
            begruendung,
            zugeordnetAm: jetzt,
            zugeordnetVon: akteur,
            auditId,
          });
          depot.audit.push(auditDetailsBereinigen({
            id: auditId,
            zeit: jetzt,
            aktion: aufloesungRoh === "zahlung_zuordnen" ? "manuellZuordnen" : `manuell_${aufloesungRoh}`,
            vorgangId,
            rechnungId: String(zielRechnung.id),
            urheber: akteur,
            details: {
              rechnungsNummer: zielNummer,
              art: vorgang.art,
              aufloesung: aufloesungRoh,
              betragEuro: betragWert(vorgang.betragEuro),
              begruendung,
            },
          }));
          return { status: 200, ok: true, vorgang, auditId };
        });

        if (erg.status !== 200) return fehler(erg.status, erg.code, erg.fehler);
        let abrechnungSync = null;
        if (syncAktiv) {
          const abrVorhanden = erzwingeSync || daten.synchronisieren === true || abrVorab.vorhanden;
          if (abrVorhanden) {
            const betragCent = Math.round(betragWert(erg.vorgang.betragEuro) * 100);
            const vDatum = datumKurz(erg.vorgang.datum) || heuteTag;
            let syncPayload = null;
            let spiegelZahlungen = [];
            let spiegelRl = [];
            if (aufloesungRoh === "zahlung_zuordnen" || aufloesungRoh === "sammel_zuordnen") {
              const payObj = {
                ereignisId: `bank-manuell:${vorgangId}:${rechnungId}`,
                rechnungId,
                mandantId: zielRechnung.mandantId || null,
                betragCent,
                waehrung: "EUR",
                datum: vDatum,
                referenz: erg.vorgang.referenz || vorgangId,
                quelle: "manuell",
                urheber: akteur,
                notiz: begruendung,
              };
              syncPayload = { zahlungen: betragCent > 0 ? [payObj] : [] };
              spiegelZahlungen = betragCent > 0 ? [payObj] : [];
            } else if (aufloesungRoh === "ruecklastschrift_zuordnen") {
              const normCode = rCodeNormalisieren(erg.vorgang.rsnCd || erg.vorgang.rCode || erg.vorgang.grundcode || "sonstige");
              const gebInfo = gebuehrenInfoAus(erg.vorgang, "EUR");
              const rlObj = {
                ereignisId: `bank-manuell-rl:${vorgangId}:${rechnungId}`,
                rechnungId,
                mandantId: zielRechnung.mandantId || null,
                betragCent,
                waehrung: "EUR",
                datum: vDatum,
                referenz: erg.vorgang.referenz || vorgangId,
                rsnCd: normCode.rohCode || normCode.rCode,
                gebuehrenCent: gebInfo.gebuehrenCent,
                gebuehrenWaehrung: gebInfo.gebuehrenWaehrung || "EUR",
                gebuehrenDetails: gebInfo.gebuehrenDetails,
                addtlInf: begruendung,
                quelle: "manuell",
                urheber: akteur,
              };
              syncPayload = { ruecklastschriften: [rlObj] };
              spiegelRl = [rlObj];
            } else {
              syncPayload = {
                mahnstopps: [{
                  ereignisId: `bank-manuell-kl:${vorgangId}:${rechnungId}`,
                  rechnungId,
                  mandantId: zielRechnung.mandantId || null,
                  grund: `${aufloesungRoh}: ${begruendung}`.slice(0, 200),
                  datum: vDatum,
                  urheber: akteur,
                }],
              };
            }
            const syncErg = await unterRaumsperre(ABRECHNUNG_ZUSTAND_SPERRE, () => abgleichMitAbrechnungSynchronisieren(
              store,
              syncPayload,
              {
                mandantId: zielRechnung.mandantId || null,
                stichtag: heuteTag,
                urheber: akteur,
                rechnungenEinmischen: false,
              },
            ));
            if (!syncErg.ok) {
              return fehler(503, syncErg.code || "STORE_BESCHAEDIGT", syncErg.fehler || "Abrechnungsabgleich fehlgeschlagen.");
            }
            if (Array.isArray(syncErg.mandatPruefenHinweise)) {
              for (const hinweis of syncErg.mandatPruefenHinweise) {
                if (!hinweis || !hinweis.mandantId) continue;
                const zielStatus = hinweis.zielStatus || mandatZielStatusFuerRCode(hinweis.rCode) || "ausgesetzt";
                const mEnt = await mandatAusRuecklastschriftAktualisieren(store, {
                  raum: zielRechnung.raum || "standard",
                  mandantId: hinweis.mandantId,
                  mandatReferenz: zielRechnung.mandatsRef || zielRechnung.mandatReferenz || null,
                  vertragId: zielRechnung.vertragId || null,
                  ereignisId: hinweis.ereignisId || hinweis.rCode,
                  rTransaktionscode: hinweis.rCode,
                  mandatSperrGrund: `Rücklastschrift ${hinweis.rCode}`,
                  zielStatus,
                  datum: hinweis.datum || heuteTag,
                  jetztIso: jetzt,
                  rolle: "betreiber",
                  akteur,
                });
                if (mEnt && mEnt.dokumentiert === true && mEnt.mandatReferenz) {
                  await zahlungsartFallbackInAbrechnungVermerken(store, {
                    mandantId: hinweis.mandantId,
                    mandatReferenz: mEnt.mandatReferenz,
                    mandatStatus: mEnt.neuerStatus || zielStatus,
                    grund: mEnt.grund || `Rücklastschrift ${hinweis.rCode}`,
                    jetzt,
                    akteur,
                  });
                }
              }
            }
            if (Array.isArray(syncErg.abgeglicheneSepaZahlungen)) {
              for (const sz of syncErg.abgeglicheneSepaZahlungen) {
                if (!sz || !sz.mandantId || !sz.mandatReferenz || !sz.datum) continue;
                await mandatNutzungVermerken(store, {
                  raum: sz.raum || "standard",
                  mandantId: sz.mandantId,
                  mandatReferenz: sz.mandatReferenz,
                  nutzungsDatum: sz.datum,
                  ereignisId: sz.ereignisId || `sepa-manuell:${vorgangId}`,
                  jetztIso: jetzt,
                  akteur,
                });
              }
            }
            await zahlungZustandAusAbgleichSpiegeln(store, {
              zahlungen: spiegelZahlungen,
              ruecklastschriften: spiegelRl,
              jetzt,
              akteur,
            });
            abrechnungSync = {
              anzahlSynchronisiert: syncErg.anzahlSynchronisiert,
              uebersprungenDuplikate: syncErg.uebersprungenDuplikate,
              fehlerAnzahl: syncErg.fehlerListe.length,
              autoMahnungLiveFreigegeben: syncErg.autoMahnungLiveFreigegeben,
            };
          }
        }
        await protokollFn("bank-abgleich", k, "klaeren", `Manuelle Auflösung (${aufloesungRoh}) ${vorgangId} -> ${rechnungId}`).catch(() => {});
        return jsonAntwort({
          ok: true,
          aufloesung: aufloesungRoh,
          vorgang: erg.vorgang,
          auditId: erg.auditId,
          ...(abrechnungSync ? { abrechnungSync } : {}),
        });
      }

      return fehler(404, "NICHT_GEFUNDEN", "Gibt es nicht.");
    } catch (e) {
      if (e instanceof StoreBeschaedigtFehler || (e && e.code === "STORE_BESCHAEDIGT")) {
        return fehler(503, e.code || "STORE_BESCHAEDIGT", e.message || "Buchhaltungszustand ist beschädigt (fail-closed).");
      }
      if (voruebergehend(e) || (e && (e.code === SPERRE_ZEITGRENZE || e.code === SPERRE_GESTOPPT))) {
        return fehler(503, "NICHT_VERFUEGBAR", "Gerade nicht verfügbar. Bitte in einigen Sekunden noch einmal versuchen.");
      }
      await protokollFn("fehler", kennungPerson(null), "bank-abgleich", "Fehler im Bankabgleich").catch(() => {});
      return fehler(500, "SERVERFEHLER", "Das hat nicht geklappt. Bitte noch einmal versuchen.");
    }
  };
}

export function bankAbgleichBehandeln(req, deps = {}) {
  return erzeugeBankAbgleichHandler(deps)(req);
}

export default (req) => bankAbgleichBehandeln(req);

export const config = {
  path: [...BANK_ABGLEICH_PFADE],
  lesegrenze: true,
};
