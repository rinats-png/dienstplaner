/* ==========================================================================
   ABRECHNUNGS-API (WR-07 / W-R22 — Einheitliche Betreiber-API /api/abrechnung/*)

   Fail-closed Betreiber-Endpunkt für Stammdaten, Verträge, Angebote, Rechnungen,
   Rechnungslauf, Dokumente, Mahnwesen, Korrekturen, Ausnahmen, Excel-Import
   und Export. Standardmäßig sind die echten Fachmodule unter
   `server/lib/abrechnung/*` eingebunden; explizite `deps`-Überschreibungen
   (einschließlich `null`) behalten Vorrang (`null` → 503 `MODUL_NICHT_VERBUNDEN`).

   Sicherheitsmodell (analog `bank-abgleich.mjs`):
     - Ausschließlich `arbeitssitzungLesen(req, { store })` (nie Legacy-Sitzung).
     - Strikte Betreiber-RBAC (`401`/`403`); Demo-, Support-, Sicherungs-,
       Intelligence- und Platzhalter-Sitzungen sind immer gesperrt (`403`).
     - Frischer zweiter Faktor (`betreiberFaktorFrisch`) auf JEDER schreibenden
       POST-Anfrage (`403 ZWEIFAKTOR_EINRICHTEN` / `401`).
     - CSRF-Prüfung (`herkunftErlaubt`), Rate-Limit (`bremse`), Content-Type,
       Byte-Grenze, JSON-Tiefenprüfung (`zuTief`/`zuTiefRumpf`) und
       Prototyp-Schlüssel-Sperre.
     - Raumgebundene QA-Betreibersitzungen (`qaBetreiberRaum`): Lesezugriffe
       mandantengefiltert, Schreibzugriffe strikt gesperrt (`403 QA_RAUM_SCHREIBGESPERRT`).
     - Alle Mutationen serialisiert über `unterRaumsperre(ABRECHNUNG_SPERRE, ...)`.
     - Alle Live-/Außenwirkungs-Schalter bleiben hart geschlossen (`false`):
         AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN   = false
         AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN = false
         AUTO_MAHNUNG_LIVE_FREIGEGEBEN         = false
       (zusätzlich `LIVE_ZAHLUNG_FREIGEGEBEN`, `BUCHUNG_AKTIV`,
       `SEPA_AUTO_EINZUG_ERLAUBT`, `SELBSTBUCHUNG_FREIGEGEBEN`).
     - Keine Klartext-IBANs, BICs, Geheimnisse oder rohe Fehlerdetails in
       Antworten oder Protokollen (`auditDetailsBereinigen`).
   ========================================================================== */

import { createHash, randomBytes } from "node:crypto";
import { getStore } from "../lib/ablage.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { voruebergehend } from "../lib/bestand.mjs";
import { isoKalendertag } from "../lib/betriebszeit.mjs";
import { betreiberPflicht, betreiberFaktorFrisch } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { bremse, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import {
  auditDetailsBereinigen,
  liveZahlungFreigegeben,
  buchungAktiv,
  pruefeZahlungsFreigabe,
} from "../lib/zahlungsadapter.mjs";
import { istFreigegeben } from "../lib/betreiber-freigaben-leser.mjs";
import {
  autoRechnungslaufLiveFreigegeben,
  autoRechnungsversandLiveFreigegeben,
  autoMahnungLiveFreigegeben,
  pruefeAutoRechnungslaufLive,
} from "../lib/abrechnung/abrechnung-freigaben.mjs";
import {
  BETREIBER_STAMMDATEN_LEER,
  betreiberstammdatenPruefen,
} from "../lib/betreiberstammdaten.mjs";
import { preisversion, preisversionBekannt, tarifVon, prozentKaskadeCent } from "../lib/preise.mjs";
import {
  preisCacheAusStoreLaden,
  kundenOverrideFuerTarifpruefung,
} from "../lib/preisverwaltung.mjs";
import { aktiveRabattKonditionenFuerMandant } from "./rabatte.mjs";
import { monatsGrenzen, kalenderTageInklusive } from "../lib/abrechnung/preis-rabatt-berechnung.mjs";
import { sepaAutoEinzugErlaubt } from "../lib/sepa-mandat.mjs";
import { mandatRechnungsStatusZusammenfassen } from "../lib/sepa-mandat-ablage.mjs";
import { unterRaumsperre, SPERRE_ZEITGRENZE, SPERRE_GESTOPPT } from "../lib/raumsperre.mjs";
import {
  qaBetreiberRaum,
  qaRaumMandanten,
  raeumeMitMandant,
  eintragPasstZuRaum,
  istEinzelRaum,
  brauchtEinzelRaumPruefung,
} from "../lib/qa-raum.mjs";
import {
  kanonischeIdNormalisieren,
  kundeStammdatenPruefen,
  textOhneKlartextIban,
} from "../lib/abrechnung/abrechnung-modell.mjs";
import {
  vertragsLebenszyklusAnlegen,
  vertragsAenderungPlanen,
  vertragStandAm,
  tageAddieren,
} from "../lib/abrechnung/vertrags-lebenszyklus.mjs";
import {
  angebotAnlegen,
  angebotVersionErstellen,
  angebotStatusWechseln,
  angebotInVertragUebernehmen,
} from "../lib/abrechnung/angebote-uebernahme.mjs";
import {
  finaleRechnungsFreigabePruefen,
  rechnungErstellen,
  rechnungLesen,
} from "../lib/abrechnung/rechnung-erstellung.mjs";
import { kanonischenAbrechnungZustandLaden } from "../lib/abrechnung/rechnungen-bruecke.mjs";
import {
  RECHNUNGSLAUF_ZUSTAND_KEY,
  RECHNUNGSLAUF_TEST_KEY,
  laufVorschau,
  rechnungslaufAusfuehren,
  einzelKundeWiederholen,
} from "../lib/abrechnung/rechnungslauf-planer.mjs";
import {
  archivAblegen,
  empfaengerAdressePruefen,
  mahnungVersenden,
  rechnungVersenden,
  versandStatusLesen,
  versandKonfigVoraussetzungen,
  archivSuchen,
  archivEinzelLaden,
  archivSammelZipErzeugen,
} from "../lib/abrechnung/rechnung-versand-archiv.mjs";
import { istProduktion } from "../lib/umgebung.mjs";
import {
  KONFORMITAETS_HINWEIS,
  centZuDezimal,
  rechnungPdfErzeugen,
  xmlEscape,
  xrechnungXmlErzeugen,
} from "../lib/abrechnung/rechnung-pdf-erechnung.mjs";
import { pdfText } from "../lib/angebot-pdf.mjs";
import {
  STANDARD_MAHNSTUFEN,
  zustandErstellen,
  stornoErstellen,
  teilkorrekturErstellen,
  gutschriftErstellen,
  zahlungVerbuchen,
  rechnungSaldoBerechnen,
  offenePostenBerechnen,
  mahnstoppSetzen,
  mahnstoppAufheben,
  mahnungAusloesen,
  istIsoDatum,
} from "../lib/abrechnung/korrektur-mahnwesen.mjs";
import {
  ausnahmenAuflisten,
  ausnahmeWiederholen,
  ausnahmeZurKlaerung,
  ausnahmeErledigen,
} from "../lib/abrechnung/ausnahme-warteschlange.mjs";
import {
  excelV4ImportVorschau,
  excelV4ImportUebernehmen,
  excelSerienDatumZuIso,
} from "../lib/abrechnung/excel-v4-import.mjs";
import {
  EXPORT_ARTEN,
  EXPORT_FORMATE,
  betreiberKpisBerechnen,
  exportErzeugen,
} from "../lib/abrechnung/betreiber-kpi-export.mjs";
import {
  ABRECHNUNG_ZUSTAND_KEY,
  ABRECHNUNG_ZUSTAND_SPERRE,
  abrechnungZustandValidieren,
} from "../lib/bank/bank-abgleich.mjs";

const ABRECHNUNG_KUNDEN_KEY = "abrechnung:kunden:zustand";
const ABRECHNUNG_VERTRAEGE_KEY = "abrechnung:vertraege:zustand";
const ABRECHNUNG_ANGEBOTE_KEY = "abrechnung:angebote:zustand";
const ABRECHNUNG_IMPORT_VORSCHAU_KEY = "abrechnung:excel-vorschauen";
const ABRECHNUNG_IMPORT_VORSCHAU_INDEX_KEY = "abrechnung:excel-vorschauen:index";
const ABRECHNUNG_IMPORT_VORSCHAU_EINZEL_PRAEFIX = "abr:vorschau:";
const IMPORT_VORSCHAU_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const ZAHLUNG_SCHLUESSEL = "zahlung:zustand";
const EMAIL_EINFACH_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/;
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
const ISO_MONAT_RE = /^\d{4}-(?:0[1-9]|1[0-2])$/;
const ISO_JAHR_RE = /^\d{4}$/;
const MAX_IMPORT_VORSCHAUEN = 20;
const IMPORT_VORSCHAU_TTL_MS = 24 * 60 * 60 * 1000;
const IMPORT_VORSCHAU_MAX_BYTES = 400 * 1024;
const MAX_KUNDE_HISTORIE = 50;
const ERLAUBTE_MAHNENTWURF_STUFEN = new Set([1, 2, 3]);
const UNVERAENDERLICHE_KUNDEN_FELDER = Object.freeze([
  "raum",
  "importQuelle",
  "importHash",
  "importZeile",
  "importiertAm",
  "istTestimport",
]);

export const ABRECHNUNG_SPERRE = "@abrechnung";
export { ABRECHNUNG_ZUSTAND_SPERRE };

export const AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN = false;
export const AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN = false;
export const AUTO_MAHNUNG_LIVE_FREIGEGEBEN = false;

export const ABRECHNUNG_PFADE = Object.freeze([
  "/api/abrechnung/uebersicht",
  "/api/abrechnung/kunden",
  "/api/abrechnung/vertraege",
  "/api/abrechnung/angebote",
  "/api/abrechnung/rechnungen",
  "/api/abrechnung/rechnungslauf",
  "/api/abrechnung/dokumente",
  "/api/abrechnung/mahnwesen",
  "/api/abrechnung/korrekturen",
  "/api/abrechnung/ausnahmen",
  "/api/abrechnung/excel-import",
  "/api/abrechnung/export",
]);

export const ABRECHNUNG_SPERREN = Object.freeze({
  get AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN() { return autoRechnungslaufLiveFreigegeben(); },
  get AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN() { return autoRechnungsversandLiveFreigegeben(); },
  get AUTO_MAHNUNG_LIVE_FREIGEGEBEN() { return autoMahnungLiveFreigegeben(); },
  get LIVE_ZAHLUNG_FREIGEGEBEN() { return liveZahlungFreigegeben(); },
  get SEPA_AUTO_EINZUG_ERLAUBT() { return sepaAutoEinzugErlaubt(); },
  get BUCHUNG_AKTIV() { return buchungAktiv(); },
  get SELBSTBUCHUNG_FREIGEGEBEN() { return istFreigegeben("SELBSTBUCHUNG_FREIGEGEBEN") === true; },
});

export const JSON_MAX_BYTES = 64 * 1024;
export const EXCEL_IMPORT_MAX_BYTES = 1024 * 1024;
export const EXCEL_IMPORT_ROH_EMPFOHLEN_BYTES = 740 * 1024;
export const DOWNLOAD_MAX_BYTES = 2 * 1024 * 1024;

const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const EINGABE_GEHEIM_SCHLUESSEL = new Set([
  "zweifaktor",
  "zweifaktorcode",
  "totp",
  "passwort",
  "password",
  "secret",
  "token",
  "apikey",
  "api_key",
  "clientsecret",
  "webhookgeheimnis",
]);
const LIVE_MODI = new Set(["produktiv", "prod", "live", "echt", "auto", "produktivlauf", "echtbetrieb"]);
const LIVE_BOOLEANS = Object.freeze([
  "live",
  "produktiv",
  "echtVersand",
  "emailSenden",
  "sofortSenden",
  "versenden",
  "liveVersand",
  "liveEinzug",
  "autoEinzug",
  "einreichen",
  "uebertragen",
  "autoMahnung",
  "mahnungSenden",
  "liveAusfuehren",
  "sofortAktivieren",
  "liveUebernehmen",
]);
const ERLAUBTE_MODI = new Set(["vorschau", "test", "entwurf", "simulation", "trockenlauf", "aus"]);
const ERLAUBTE_DEP_FEHLERSTATUS = new Set([400, 401, 403, 404, 409, 413, 422, 429, 503]);
const FEHLERCODE_RE = /^[A-Z0-9_]{2,64}$/;
const ID_RE = /^[A-Za-z0-9._:-]{1,80}$/;
const AKTION_RE = /^[a-z0-9._-]{1,48}$/;
const STEUERZEICHEN_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/; // eslint-disable-line no-control-regex
const IMPORT_BESTAETIGUNG_AKTIONEN = new Set(["uebernehmen", "importieren", "bestaetigen"]);
const IMPORT_VORSCHAU_AKTIONEN = new Set(["vorschau", "pruefen"]);

const ROUTEN = Object.freeze({
  "/api/abrechnung/uebersicht": Object.freeze({
    bereich: "uebersicht",
    methoden: Object.freeze(["GET"]),
    lesenDep: "kpiFn",
    schreibenDep: null,
    liveAktionen: Object.freeze([]),
    liveSperre: null,
  }),
  "/api/abrechnung/kunden": Object.freeze({
    bereich: "kunden",
    methoden: Object.freeze(["GET", "POST"]),
    lesenDep: "kundenLesenFn",
    schreibenDep: "kundeFn",
    liveAktionen: Object.freeze(["live_einziehen", "einziehen"]),
    liveSperre: "LIVE_ZAHLUNG_FREIGEGEBEN",
  }),
  "/api/abrechnung/vertraege": Object.freeze({
    bereich: "vertraege",
    methoden: Object.freeze(["GET", "POST"]),
    lesenDep: "vertraegeLesenFn",
    schreibenDep: "vertragFn",
    liveAktionen: Object.freeze(["live_aktivieren", "auto_lauf"]),
    liveSperre: "AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN",
  }),
  "/api/abrechnung/angebote": Object.freeze({
    bereich: "angebote",
    methoden: Object.freeze(["GET", "POST"]),
    lesenDep: "angeboteLesenFn",
    schreibenDep: "angebotFn",
    liveAktionen: Object.freeze(["versenden", "email_versenden", "live_versand", "senden"]),
    liveSperre: "AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN",
  }),
  "/api/abrechnung/rechnungen": Object.freeze({
    bereich: "rechnungen",
    methoden: Object.freeze(["GET", "POST"]),
    lesenDep: "rechnungenLesenFn",
    schreibenDep: "rechnungFn",
    liveAktionen: Object.freeze(["versenden", "email_versenden", "live_versand", "senden", "live_buchen", "live_einziehen"]),
    liveSperre: "AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN",
  }),
  "/api/abrechnung/rechnungslauf": Object.freeze({
    bereich: "rechnungslauf",
    methoden: Object.freeze(["GET", "POST"]),
    lesenDep: "laeufeLesenFn",
    schreibenDep: "laufFn",
    liveAktionen: Object.freeze(["live", "produktiv", "auto_lauf", "freigeben_live", "einziehen", "starten_live"]),
    liveSperre: "AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN",
  }),
  "/api/abrechnung/dokumente": Object.freeze({
    bereich: "dokumente",
    methoden: Object.freeze(["GET", "POST"]),
    lesenDep: "dokumenteLesenFn",
    schreibenDep: "dokumentFn",
    liveAktionen: Object.freeze(["versenden", "email_versenden", "live_versand", "senden"]),
    liveSperre: "AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN",
  }),
  "/api/abrechnung/mahnwesen": Object.freeze({
    bereich: "mahnwesen",
    methoden: Object.freeze(["GET", "POST"]),
    lesenDep: "mahnwesenLesenFn",
    schreibenDep: "mahnFn",
    liveAktionen: Object.freeze(["versenden", "mahnung_versenden", "live_mahnung", "eskalieren_live", "senden"]),
    liveSperre: "AUTO_MAHNUNG_LIVE_FREIGEGEBEN",
  }),
  "/api/abrechnung/korrekturen": Object.freeze({
    bereich: "korrekturen",
    methoden: Object.freeze(["GET", "POST"]),
    lesenDep: "korrekturenLesenFn",
    schreibenDep: "korrekturFn",
    liveAktionen: Object.freeze(["versenden", "live_versand", "live_erstatten", "erstatten_live"]),
    liveSperre: "LIVE_ZAHLUNG_FREIGEGEBEN",
  }),
  "/api/abrechnung/ausnahmen": Object.freeze({
    bereich: "ausnahmen",
    methoden: Object.freeze(["GET", "POST"]),
    lesenDep: "ausnahmenLesenFn",
    schreibenDep: "ausnahmeFn",
    liveAktionen: Object.freeze(["live_freigeben", "auto_einzug"]),
    liveSperre: "LIVE_ZAHLUNG_FREIGEGEBEN",
  }),
  "/api/abrechnung/excel-import": Object.freeze({
    bereich: "excel-import",
    methoden: Object.freeze(["POST"]),
    lesenDep: null,
    schreibenDep: "excelVorschauFn",
    liveAktionen: Object.freeze(["live_import", "produktiv_import"]),
    liveSperre: "LIVE_ZAHLUNG_FREIGEGEBEN",
    maxBytes: EXCEL_IMPORT_MAX_BYTES,
  }),
  "/api/abrechnung/export": Object.freeze({
    bereich: "export",
    methoden: Object.freeze(["GET", "POST"]),
    lesenDep: "exportFn",
    schreibenDep: "exportFn",
    liveAktionen: Object.freeze(["live_uebertragen", "uebertragen", "ebics_senden"]),
    liveSperre: "LIVE_ZAHLUNG_FREIGEGEBEN",
  }),
});

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const storeStandard = () => getStore({ name: "centric", consistency: "strong" });
const neueId = (praefix) => `${praefix}_${randomBytes(6).toString("hex")}`;
const jetztIsoStandard = () => new Date().toISOString(); // zeit-ok: Serverzeitstempel für Audit und Abrechnung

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

function methodenFehler(erlaubtListe) {
  return jsonAntwort({ ok: false, code: "METHODE_NICHT_ERLAUBT", fehler: "Methode nicht erlaubt." }, 405, {
    allow: erlaubtListe.join(", "),
  });
}

function istJsonInhaltstyp(headerWert) {
  if (typeof headerWert !== "string") return false;
  return headerWert.split(";")[0].trim().toLowerCase() === "application/json";
}

function hatVerbotenenSchluessel(wert) {
  if (!wert || typeof wert !== "object") return false;
  const gesehen = new WeakSet();
  const stapel = [wert];
  while (stapel.length) {
    const x = stapel.pop();
    if (!x || typeof x !== "object" || gesehen.has(x)) continue;
    gesehen.add(x);
    if (Array.isArray(x)) {
      for (const el of x) if (el && typeof el === "object") stapel.push(el);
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

function eingabeGeheimnisseEntfernen(wert, tiefe = 0, gesehen = new WeakSet()) {
  if (wert === null || wert === undefined || typeof wert !== "object") return wert;
  if (tiefe > 16 || gesehen.has(wert)) return null;
  gesehen.add(wert);
  try {
    if (Array.isArray(wert)) {
      return wert.map((el) => eingabeGeheimnisseEntfernen(el, tiefe + 1, gesehen));
    }
    const aus = {};
    for (const [k, v] of Object.entries(wert)) {
      if (VERBOTENE_SCHLUESSEL.has(k)) continue;
      if (EINGABE_GEHEIM_SCHLUESSEL.has(k.toLowerCase())) continue;
      aus[k] = eingabeGeheimnisseEntfernen(v, tiefe + 1, gesehen);
    }
    return aus;
  } finally {
    gesehen.delete(wert);
  }
}

/* Dynamische Laufzeit-Auswertung gegen betreiber-freigaben.mjs (Default fail-closed false). */
function sperrenStand() {
  return {
    AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN: autoRechnungslaufLiveFreigegeben(),
    AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN: autoRechnungsversandLiveFreigegeben(),
    AUTO_MAHNUNG_LIVE_FREIGEGEBEN: autoMahnungLiveFreigegeben(),
    LIVE_ZAHLUNG_FREIGEGEBEN: liveZahlungFreigegeben(),
    SEPA_AUTO_EINZUG_ERLAUBT: sepaAutoEinzugErlaubt(),
    BUCHUNG_AKTIV: buchungAktiv(),
    SELBSTBUCHUNG_FREIGEGEBEN: istFreigegeben("SELBSTBUCHUNG_FREIGEGEBEN") === true,
  };
}

function akteurHash(sitzung) {
  if (sitzung && typeof sitzung.konto === "string" && sitzung.konto) {
    return `konto:${createHash("sha256").update(sitzung.konto).digest("hex").slice(0, 12)}`;
  }
  return "betreiber";
}

function zeitAusDeps(deps) {
  if (typeof deps.jetztIso === "string" && deps.jetztIso) return deps.jetztIso;
  if (typeof deps.jetzt === "function") return String(deps.jetzt());
  if (typeof deps.jetzt === "string" && deps.jetzt) return deps.jetzt;
  return jetztIsoStandard();
}

function queryParameterSicher(url) {
  const aus = {};
  for (const [k, v] of url.searchParams.entries()) {
    if (VERBOTENE_SCHLUESSEL.has(k)) continue;
    if (EINGABE_GEHEIM_SCHLUESSEL.has(k.toLowerCase())) continue;
    if (STEUERZEICHEN_RE.test(k) || STEUERZEICHEN_RE.test(v)) continue;
    aus[k.slice(0, 64)] = v.slice(0, 200);
  }
  return aus;
}

function excelImportZuGrossFehler() {
  return fehler(
    413,
    "ZU_GROSS",
    "Base64-Inhalt überschreitet das zulässige Größenlimit (max. 1 MiB Base64 / ca. 740 KiB .xlsx-Datei roh).",
    {
      details: {
        maxBase64Bytes: EXCEL_IMPORT_MAX_BYTES,
        maxDateiBytesEmpfohlen: EXCEL_IMPORT_ROH_EMPFOHLEN_BYTES,
      },
    },
  );
}

async function rumpfLesen(req, maxBytes, bereich = null) {
  if (!istJsonInhaltstyp(req.headers.get("content-type"))) {
    return { fehlerAntwort: fehler(415, "MEDIENTYP_NICHT_ERLAUBT", "Es wird application/json erwartet.") };
  }
  const clRoh = req.headers.get("content-length");
  if (clRoh !== null && clRoh !== "") {
    const cl = Number(clRoh);
    if (!Number.isFinite(cl) || cl < 0) {
      return { fehlerAntwort: fehler(400, "RUMPF_UNGUELTIG", "Ungültige Content-Length-Angabe.") };
    }
    if (cl > maxBytes) {
      return { fehlerAntwort: bereich === "excel-import" ? excelImportZuGrossFehler() : fehler(413, "ZU_GROSS", "Die Anfrage ist zu groß.") };
    }
  }
  const roh = await req.text().catch(() => null);
  if (roh === null) {
    return { fehlerAntwort: fehler(400, "RUMPF_UNGUELTIG", "Die Anfrage konnte nicht gelesen werden.") };
  }
  if (Buffer.byteLength(roh, "utf8") > maxBytes) {
    return { fehlerAntwort: bereich === "excel-import" ? excelImportZuGrossFehler() : fehler(413, "ZU_GROSS", "Die Anfrage ist zu groß.") };
  }
  let daten;
  try {
    daten = JSON.parse(roh);
  } catch {
    return { fehlerAntwort: fehler(400, "RUMPF_UNGUELTIG", "Ungültiges JSON-Objekt.") };
  }
  if (!istObjekt(daten)) {
    return { fehlerAntwort: fehler(400, "RUMPF_UNGUELTIG", "Es wird ein JSON-Objekt erwartet.") };
  }
  if (zuTief(daten)) {
    const info = zuTiefRumpf();
    return { fehlerAntwort: fehler(400, "RUMPF_ZU_TIEF", info.fehler, { text: info.text }) };
  }
  if (hatVerbotenenSchluessel(daten)) {
    return { fehlerAntwort: fehler(400, "VERBOTENER_SCHLUESSEL", "Die Anfrage enthält unzulässige Schlüssel.") };
  }
  return { daten };
}

const LIVE_BOOLEANS_LOWER = new Set(LIVE_BOOLEANS.map((k) => k.toLowerCase()));

function istLiveWahrWert(wert) {
  if (wert === true || wert === 1) return true;
  if (typeof wert === "string") {
    const norm = wert.trim().toLowerCase();
    return norm === "true" || norm === "1";
  }
  return false;
}

function findeLiveSchalterRekursiv(wert, gesehen = new WeakSet()) {
  if (wert === null || wert === undefined || typeof wert !== "object") return null;
  if (gesehen.has(wert)) return null;
  gesehen.add(wert);
  if (Array.isArray(wert)) {
    for (const el of wert) {
      const treffer = findeLiveSchalterRekursiv(el, gesehen);
      if (treffer) return treffer;
    }
    return null;
  }
  for (const [k, v] of Object.entries(wert)) {
    if (LIVE_BOOLEANS_LOWER.has(k.toLowerCase()) && istLiveWahrWert(v)) {
      return k;
    }
    if (v && typeof v === "object") {
      const treffer = findeLiveSchalterRekursiv(v, gesehen);
      if (treffer) return treffer;
    }
  }
  return null;
}

function livePruefungFuerEingabe(daten, route, opt = {}) {
  if (daten.modus !== undefined && daten.modus !== null && daten.modus !== "") {
    if (typeof daten.modus !== "string") {
      return { fehlerAntwort: fehler(400, "MODUS_UNGUELTIG", "Ungültiger Modus.") };
    }
    const modusNorm = daten.modus.trim().toLowerCase();
    if (LIVE_MODI.has(modusNorm)) {
      return {
        liveGesperrt: true,
        grund: `Modus „${modusNorm}“ ist durch harte Sperre geschlossen.`,
      };
    }
    if (!ERLAUBTE_MODI.has(modusNorm)) {
      return { fehlerAntwort: fehler(400, "MODUS_UNGUELTIG", "Erlaubte Modi: vorschau, test, entwurf, simulation, trockenlauf, aus.") };
    }
  }
  const liveFeld = findeLiveSchalterRekursiv(daten);
  if (liveFeld) {
    return {
      liveGesperrt: true,
      grund: `Außenwirkung (${liveFeld}) ist durch harte Sperre geschlossen.`,
    };
  }
  if (daten.aktion !== undefined && daten.aktion !== null && daten.aktion !== "") {
    if (typeof daten.aktion !== "string") {
      return { fehlerAntwort: fehler(400, "AKTION_UNGUELTIG", "Ungültige Aktion.") };
    }
    const aktionNorm = daten.aktion.trim().toLowerCase();
    if (!AKTION_RE.test(aktionNorm)) {
      return { fehlerAntwort: fehler(400, "AKTION_UNGUELTIG", "Ungültige Aktion.") };
    }
    const testVersandErlaubt = (route.bereich === "dokumente" || route.bereich === "mahnwesen")
      && aktionNorm === "versenden"
      && opt.versandTestTransportAktiv === true;
    if (route.liveAktionen.includes(aktionNorm) && !testVersandErlaubt) {
      const sperreName = route.liveSperre;
      const offen = sperreName ? sperrenStand()[sperreName] === true : false;
      if (!offen) {
        return {
          liveGesperrt: true,
          grund: `Aktion „${aktionNorm}“ ist durch harte Sperre (${sperreName || "LIVE_GESPERRT"}) geschlossen.`,
        };
      }
    }
    return { aktionNorm };
  }
  return { aktionNorm: null };
}

function hasOwn(obj, key) {
  return !!key && Object.prototype.hasOwnProperty.call(obj, key);
}

function heuteAusIso(jetztIso) {
  return isoKalendertag(jetztIso) || "2026-01-01";
}

function monatsEnde(monat) {
  const jahr = Number(monat.slice(0, 4));
  const mon = Number(monat.slice(5, 7));
  const letzterTag = new Date(Date.UTC(jahr, mon, 0)).getUTCDate();
  return `${monat}-${String(letzterTag).padStart(2, "0")}`;
}

function zeitraumAusEingabe(jetztIso, eingabe = {}) {
  const heute = heuteAusIso(jetztIso);
  const src = istObjekt(eingabe) ? eingabe : {};
  let zeitraumVon = typeof src.zeitraumVon === "string" ? src.zeitraumVon.trim() : "";
  let zeitraumBis = typeof src.zeitraumBis === "string" ? src.zeitraumBis.trim() : "";
  if (!zeitraumVon && !zeitraumBis) {
    if (typeof src.jahr === "string" && ISO_JAHR_RE.test(src.jahr.trim())) {
      const j = src.jahr.trim();
      zeitraumVon = `${j}-01-01`;
      zeitraumBis = `${j}-12-31`;
    } else {
      const monat = typeof src.monat === "string" && ISO_MONAT_RE.test(src.monat.trim())
        ? src.monat.trim()
        : heute.slice(0, 7);
      zeitraumVon = `${monat}-01`;
      zeitraumBis = monatsEnde(monat);
    }
  }
  const stichtag = typeof src.stichtag === "string" && src.stichtag.trim()
    ? src.stichtag.trim()
    : zeitraumBis;
  if (!istIsoDatum(zeitraumVon) || !istIsoDatum(zeitraumBis) || zeitraumBis < zeitraumVon || !istIsoDatum(stichtag)) {
    return {
      ok: false,
      status: 422,
      code: "ZEITRAUM_UNGUELTIG",
      fehler: "zeitraumVon, zeitraumBis und stichtag müssen gültige ISO-Daten (JJJJ-MM-TT) mit bis >= von sein.",
    };
  }
  return { ok: true, zeitraumVon, zeitraumBis, stichtag };
}

async function listeAusStore(store, key) {
  const roh = await store.get(key, { type: "json" });
  if (roh === null || roh === undefined) return { ok: true, eintraege: [] };
  if (!Array.isArray(roh)) {
    return { ok: false, status: 503, code: "STORE_BESCHAEDIGT", fehler: "Abrechnungsliste ist beschädigt (fail-closed)." };
  }
  return { ok: true, eintraege: roh };
}

async function zustandAusStore(store) {
  let roh;
  try {
    roh = await store.get(ABRECHNUNG_ZUSTAND_KEY, { type: "json" });
  } catch {
    return { ok: false, status: 503, code: "STORE_BESCHAEDIGT", fehler: "Buchhaltungszustand konnte nicht gelesen werden (fail-closed)." };
  }
  const valid = abrechnungZustandValidieren(roh);
  if (!valid.ok) {
    return { ok: false, status: 503, code: valid.code || "STORE_BESCHAEDIGT", fehler: valid.fehler || "Buchhaltungszustand ist beschädigt (fail-closed)." };
  }
  return { ok: true, zustand: valid.zustand };
}

/**
 * @param {any} store
 * @param {{ qaRaum?: string | null }} [opt]
 */
async function kanonischerZustandAusStore(store, { qaRaum = null } = {}) {
  return kanonischenAbrechnungZustandLaden(store, { nurRaum: qaRaum || null });
}

async function qaMandantEinzelRaumPruefen(store, qaRaum, qaMandanten, mandantId, einzelRaumCache = null) {
  const mid = typeof mandantId === "string" ? mandantId.trim() : "";
  if (!mid || !qaMandanten.has(mid)) return false;
  if (einzelRaumCache && einzelRaumCache.has(mid)) return einzelRaumCache.get(mid) === true;
  const raeume = await raeumeMitMandant(store, mid);
  const erlaubt = istEinzelRaum(store, raeume, qaRaum);
  if (einzelRaumCache) einzelRaumCache.set(mid, erlaubt);
  return erlaubt;
}

async function qaListeFiltern(store, eintraege, qaRaum, qaMandanten, einzelRaumCache = new Map()) {
  if (!qaRaum || !qaMandanten) return eintraege;
  const ziel = [];
  for (const e of eintraege) {
    if (!istObjekt(e)) continue;
    const er = typeof e.raum === "string" && e.raum.trim() ? e.raum.trim() : null;
    if (er && er !== qaRaum) continue;
    const mid = e.mandantId !== undefined && e.mandantId !== null && e.mandantId !== ""
      ? String(e.mandantId).trim()
      : "";
    if (!mid) {
      if (er === qaRaum) ziel.push(e);
      continue;
    }
    if (!qaMandanten.has(mid)) continue;
    const einzelRaum = er ? false : await qaMandantEinzelRaumPruefen(store, qaRaum, qaMandanten, mid, einzelRaumCache);
    if (eintragPasstZuRaum(e, qaRaum, mid, einzelRaum)) ziel.push(e);
  }
  return ziel;
}

async function zustandFuerQaFiltern(store, zustand, qaRaum, qaMandanten, einzelRaumCache = new Map()) {
  if (!qaRaum || !qaMandanten) return zustand;
  const filtern = async (liste) => {
    const out = [];
    for (const e of liste) {
      if (!istObjekt(e)) continue;
      if (e.mandantId === undefined || e.mandantId === null || e.mandantId === "") continue;
      const mid = String(e.mandantId).trim();
      if (!mid || !qaMandanten.has(mid)) continue;
      const er = typeof e.raum === "string" && e.raum.trim() ? e.raum.trim() : null;
      if (er && er !== qaRaum) continue;
      const einzelRaum = er ? false : await qaMandantEinzelRaumPruefen(store, qaRaum, qaMandanten, mid, einzelRaumCache);
      if (eintragPasstZuRaum(e, qaRaum, mid, einzelRaum)) out.push(e);
    }
    return out;
  };
  return zustandErstellen({
    rechnungen: await filtern(zustand.rechnungen),
    korrekturBelege: await filtern(zustand.korrekturBelege),
    buchungen: await filtern(zustand.buchungen),
    mahnverlauf: await filtern(zustand.mahnverlauf),
    ...(Array.isArray(zustand.historie) ? { historie: await filtern(zustand.historie) } : {}),
    ereignisIds: [],
    audit: [],
  });
}

function exportFehlerCode(err) {
  const msg = String((err && err.message) || "");
  if (msg === "DATEV_AGGREGAT_NICHT_ERLAUBT") return "DATEV_AGGREGAT_NICHT_ERLAUBT";
  if (msg === "DATEV_NUR_EUR_UNTERSTUETZT") return "DATEV_NUR_EUR_UNTERSTUETZT";
  if (msg === "DATEV_WAEHRUNG_SPALTE_FEHLT") return "DATEV_WAEHRUNG_SPALTE_FEHLT";
  if (msg === "GEMISCHTE_WAEHRUNGEN") return "GEMISCHTE_WAEHRUNGEN";
  if (msg === "WAEHRUNG_UNGUELTIG") return "WAEHRUNG_UNGUELTIG";
  return "EXPORT_FEHLGESCHLAGEN";
}

export function exportFehlerText(err, standard = "Export fehlgeschlagen.") {
  const code = exportFehlerCode(err);
  if (code === "DATEV_AGGREGAT_NICHT_ERLAUBT") {
    return "DATEV EXTF ist für Monats- und Jahresauswertungen nicht zulässig. Bitte CSV, XLSX oder ZIP wählen.";
  }
  if (code === "DATEV_NUR_EUR_UNTERSTUETZT") {
    return "DATEV EXTF unterstützt ausschließlich Buchungen in EUR.";
  }
  if (code === "DATEV_WAEHRUNG_SPALTE_FEHLT") {
    return "DATEV EXTF kann nicht erstellt werden, weil die Währungsspalte fehlt.";
  }
  if (code === "GEMISCHTE_WAEHRUNGEN") {
    return "Gemischte Währungen erkannt. Bitte nach einer einzelnen Währung filtern (z. B. EUR).";
  }
  if (code === "WAEHRUNG_UNGUELTIG") {
    return "Ungültiger Währungscode (3-stelliger ISO-Code erwartet, z. B. EUR).";
  }
  return err && err.message ? err.message : standard;
}

export function fehlerStatusFuerCode(code, standard = 422) {
  if (
    code === "LIVE_GESPERRT"
    || code === "AUTO_MAHNUNG_GESPERRT"
    || code === "MANDANT_ABWEICHUNG"
    || code === "MANDANT_KONFLIKT"
    || code === "VERSAND_GESPERRT"
  ) return 403;
  if (code === "NICHT_GEFUNDEN" || code === "KEINE_DOKUMENTE" || code === "RECHNUNG_NICHT_GEFUNDEN") return 404;
  if (
    code === "ANGEBOT_BEREITS_UEBERNOMMEN"
    || code === "BEREITS_ERLEDIGT"
    || code === "SIEGEL_UNGUELTIG"
    || code === "DOPPELVERSAND_BLOCKIERT"
    || code === "DUPLIKAT_EREIGNIS"
    || code === "NICHT_WIEDERHOLBAR"
    || code === "KLAERUNG_ERFORDERLICH"
    || code === "BEREITS_IN_ARBEIT"
    || code === "MAX_VERSUCHE_ERREICHT"
    || code === "MANDANT_ZUORDNUNG_KONFLIKT"
    || code === "MAHNUNG_GESTOPPT"
    || code === "VERSAND_UNSICHER"
    || code === "VERSAND_UNSICHER_GESPERRT"
    || code === "IDEMPOTENZ_KONFLIKT"
  ) return 409;
  if (code === "ZU_GROSS") return 413;
  if (code === "VERSUCHE_ERSCHOEPFT") return 429;
  if (
    code === "SPEICHER_UNGUELTIG"
    || code === "ABLAGE_LESEFEHLER"
    || code === "MAILWEG_NICHT_KONFIGURIERT"
    || code === "TRANSPORT_FEHLT"
    || code === "VERSAND_FEHLGESCHLAGEN"
  ) return 503;
  return standard;
}

export function versandFehlerDetails(versandErg) {
  const e = istObjekt(versandErg) ? versandErg : {};
  return {
    ...(e.status ? { status: e.status } : {}),
    ...(e.klasse ? { klasse: e.klasse } : {}),
    ...(e.idempotenzKey ? { idempotenzKey: e.idempotenzKey } : {}),
    ...(Number.isInteger(e.versuche) ? { versuche: e.versuche } : {}),
    ...(Number.isInteger(e.maxVersuche) ? { maxVersuche: e.maxVersuche } : {}),
    ...(e.bereitsGesendet === true ? { bereitsGesendet: true } : {}),
    ...(e.dauerhaftAbgebrochen === true ? { dauerhaftAbgebrochen: true } : {}),
    ...(e.unsicher === true ? { unsicher: true } : {}),
    ...(e.inhaltsKonflikt === true ? { inhaltsKonflikt: true } : {}),
    ...(e.empfaengerHash ? { empfaengerHash: e.empfaengerHash } : {}),
  };
}

async function kundenEmpfaengerAusStore(store, mandantId, kundeIdRoh) {
  const kundenErg = await listeAusStore(store, ABRECHNUNG_KUNDEN_KEY);
  if (!kundenErg.ok) return kundenErg;
  const kundeId = typeof kundeIdRoh === "string" && kundeIdRoh.trim() ? kundeIdRoh.trim() : "";
  const kandidaten = kundenErg.eintraege.filter((e) => (
    istObjekt(e)
    && e.mandantId === mandantId
    && (!kundeId || e.kundeId === kundeId)
  ));
  if (!kandidaten.length) {
    return { ok: false, status: 404, code: "NICHT_GEFUNDEN", fehler: "Kein passender Kundenstammsatz für diesen Mandanten gefunden." };
  }
  const kunde = kandidaten.find((e) => typeof e.rechnungsempfaenger === "string" && e.rechnungsempfaenger.trim()) || kandidaten[0];
  const empfaenger = typeof kunde.rechnungsempfaenger === "string" ? kunde.rechnungsempfaenger : "";
  if (!empfaenger.trim()) {
    return { ok: false, status: 422, code: "EMPFAENGER_FEHLT", fehler: "Im Kundenstamm ist kein Rechnungsempfänger hinterlegt." };
  }
  return { ok: true, empfaenger };
}

function antwortBereinigenOhneBinaer(wert) {
  if (istObjekt(wert) && wert.kodierung === "base64" && typeof wert.inhaltBase64 === "string") {
    const { inhaltBase64, ...rest } = wert;
    const bereinigtRest = auditDetailsBereinigen(rest);
    if (!BASE64_RE.test(inhaltBase64)) {
      return { ...bereinigtRest, inhaltBase64: "[ENTFERNT]" };
    }
    return { ...bereinigtRest, inhaltBase64 };
  }
  return auditDetailsBereinigen(wert);
}

function auditFehlerLoggen(art, ausgang, extra = {}) {
  console.error(JSON.stringify({ ereignis: "abrechnung_audit_fehler", art, ausgang, ...extra }));
}

async function auditProtokollSchreiben(protokollFn, art, kennung, ausgang, zusatz, extra = {}) {
  try {
    await protokollFn(art, kennung, ausgang, zusatz);
  } catch {
    auditFehlerLoggen(art, ausgang, extra);
  }
}

function rechnungZeitraumTeile(rechnung) {
  const mon = typeof rechnung.abrechnungsMonat === "string" && ISO_MONAT_RE.test(rechnung.abrechnungsMonat)
    ? rechnung.abrechnungsMonat
    : (typeof rechnung.monat === "string" && ISO_MONAT_RE.test(rechnung.monat) ? rechnung.monat : "");
  if (mon) {
    return { jahr: mon.slice(0, 4), monat: mon.slice(5, 7) };
  }
  if (typeof rechnung.datum === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rechnung.datum)) {
    return { jahr: rechnung.datum.slice(0, 4), monat: rechnung.datum.slice(5, 7) };
  }
  const jahr = Number.isInteger(rechnung.jahr) ? String(rechnung.jahr) : "2026";
  return { jahr, monat: "01" };
}

function betragZiffernDe(cent) {
  const dez = centZuDezimal(cent);
  const negativ = dez.startsWith("-");
  const [ganz, nach] = (negativ ? dez.slice(1) : dez).split(".");
  const gruppiert = ganz.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${negativ ? "-" : ""}${gruppiert},${nach}`;
}

function rechnungZuDokumentInput(rechnung, istTestrechnung = true) {
  const istTestEff = istTestrechnung !== false || rechnung.modus !== "produktiv";
  const monat = typeof rechnung.abrechnungsMonat === "string" && rechnung.abrechnungsMonat
    ? rechnung.abrechnungsMonat
    : (typeof rechnung.monat === "string" ? rechnung.monat : "");
  const zeitraum = typeof rechnung.zeitraum === "string" && rechnung.zeitraum
    ? rechnung.zeitraum
    : (rechnung.leistungszeitraumVon && rechnung.leistungszeitraumBis
      ? `${rechnung.leistungszeitraumVon} bis ${rechnung.leistungszeitraumBis}`
      : monat);
  return {
    nummer: rechnung.nummer,
    art: rechnung.art === "storno" ? "storno" : "rechnung",
    status: rechnung.modus === "entwurf" ? "entwurf" : (rechnung.modus === "test" ? "test" : rechnung.status),
    modus: istTestEff ? (rechnung.modus === "entwurf" ? "entwurf" : "test") : "produktiv",
    istTestrechnung: istTestEff,
    mandantId: rechnung.mandantId,
    mandant: rechnung.mandant || rechnung.mandantName || rechnung.mandantId,
    anschrift: rechnung.anschrift || rechnung.mandantAnschrift || "",
    vertragId: rechnung.vertragId,
    datum: rechnung.datum,
    ...(rechnung.faellig ? { faellig: rechnung.faellig } : {}),
    ...(monat ? { monat } : {}),
    ...(zeitraum ? { zeitraum } : {}),
    steuersatz: rechnung.steuersatz !== undefined ? rechnung.steuersatz : rechnung.ustSatz,
    nettoCent: rechnung.nettoCent,
    steuerCent: rechnung.steuerCent,
    bruttoCent: rechnung.bruttoCent,
    waehrung: rechnung.waehrung || "EUR",
    betreiber: istObjekt(rechnung.betreiber) ? rechnung.betreiber : {},
    // Hinweis: rabattAbzugCent aus rechnungErstellen ist bereits als negative Position enthalten (kein rabattCent setzen).
    positionen: Array.isArray(rechnung.positionen) ? rechnung.positionen : [],
    ...(typeof rechnung.leitwegId === "string" && rechnung.leitwegId ? { leitwegId: rechnung.leitwegId } : {}),
    ...(typeof rechnung.mandatsRef === "string" && rechnung.mandatsRef ? { mandatsRef: rechnung.mandatsRef } : {}),
    ...(rechnung.sepaEinzug === true ? { sepaEinzug: true } : {}),
    ...(typeof rechnung.endToEndId === "string" && rechnung.endToEndId ? { endToEndId: rechnung.endToEndId } : {}),
    ...(typeof rechnung.strasse === "string" && rechnung.strasse ? { strasse: rechnung.strasse } : {}),
    ...(typeof rechnung.plz === "string" && rechnung.plz ? { plz: rechnung.plz } : {}),
    ...(typeof rechnung.ort === "string" && rechnung.ort ? { ort: rechnung.ort } : {}),
    ...(typeof rechnung.land === "string" && rechnung.land ? { land: rechnung.land } : {}),
    ...(typeof rechnung.empfaengerEmail === "string" && rechnung.empfaengerEmail ? { empfaengerEmail: rechnung.empfaengerEmail } : {}),
    ...(typeof rechnung.empfaengerUstId === "string" && rechnung.empfaengerUstId ? { empfaengerUstId: rechnung.empfaengerUstId } : {}),
    ...(typeof rechnung.buyerUstId === "string" && rechnung.buyerUstId ? { buyerUstId: rechnung.buyerUstId } : {}),
    ...(rechnung.euLeistung === true ? { euLeistung: true } : {}),
    ...(rechnung.reverseCharge === true ? { reverseCharge: true } : {}),
    ...(typeof rechnung.endpointId === "string" && rechnung.endpointId ? { endpointId: rechnung.endpointId } : {}),
    ...(typeof rechnung.endpointScheme === "string" && rechnung.endpointScheme ? { endpointScheme: rechnung.endpointScheme } : {}),
    ...(typeof rechnung.bezug === "string" && rechnung.bezug ? { bezug: rechnung.bezug } : {}),
  };
}

function dokumentKonsistenzPruefen(dokRechnung, pdfErg, xmlErg) {
  const waehrung = dokRechnung.waehrung || "EUR";
  const sollNetto = centZuDezimal(dokRechnung.nettoCent);
  const sollSteuer = centZuDezimal(dokRechnung.steuerCent);
  const sollBrutto = centZuDezimal(dokRechnung.bruttoCent);
  if (xmlErg.summen.netto !== sollNetto || xmlErg.summen.steuer !== sollSteuer || xmlErg.summen.brutto !== sollBrutto) {
    return { ok: false, grund: "Summenabweichung zwischen Rechnung und XRechnung-XML." };
  }
  const xml = xmlErg.xml;
  const buyerRef = String(dokRechnung.leitwegId || dokRechnung.vertragId || dokRechnung.mandantId || "OHNE-REFERENZ").slice(0, 80);
  const xmlPflicht = [
    `<cbc:ID>${xmlEscape(dokRechnung.nummer)}</cbc:ID>`,
    `<cbc:DocumentCurrencyCode>${xmlEscape(waehrung)}</cbc:DocumentCurrencyCode>`,
    `<cbc:TaxExclusiveAmount currencyID="${xmlEscape(waehrung)}">${sollNetto}</cbc:TaxExclusiveAmount>`,
    `<cbc:TaxAmount currencyID="${xmlEscape(waehrung)}">${sollSteuer}</cbc:TaxAmount>`,
    `<cbc:TaxInclusiveAmount currencyID="${xmlEscape(waehrung)}">${sollBrutto}</cbc:TaxInclusiveAmount>`,
    `<cbc:PayableAmount currencyID="${xmlEscape(waehrung)}">${sollBrutto}</cbc:PayableAmount>`,
    `<cbc:BuyerReference>${xmlEscape(buyerRef)}</cbc:BuyerReference>`,
    `<cbc:RegistrationName>${xmlEscape(dokRechnung.mandant)}</cbc:RegistrationName>`,
  ];
  if (dokRechnung.monat) {
    xmlPflicht.push(`<cbc:Note>Leistungszeitraum: ${xmlEscape(dokRechnung.zeitraum || dokRechnung.monat)}</cbc:Note>`);
  }
  const mandatsRef = typeof dokRechnung.mandatsRef === "string"
    ? dokRechnung.mandatsRef.trim().slice(0, 35)
    : "";
  const betreiberIban = istObjekt(dokRechnung.betreiber) && typeof dokRechnung.betreiber.iban === "string"
    ? dokRechnung.betreiber.iban.replace(/\s+/g, "").toUpperCase()
    : "";
  if (mandatsRef) {
    xmlPflicht.push("<cbc:PaymentMeansCode>59</cbc:PaymentMeansCode>", "<cac:PaymentMandate>", `<cbc:ID>${xmlEscape(mandatsRef)}</cbc:ID>`);
    if (xml.includes("<cac:PayeeFinancialAccount>")) {
      return { ok: false, grund: "XRechnung-XML verletzt BR-DE-25-b (PayeeFinancialAccount bei Lastschrift)." };
    }
  } else if (betreiberIban) {
    xmlPflicht.push("<cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>", "<cac:PayeeFinancialAccount>", `<cbc:ID>${xmlEscape(betreiberIban)}</cbc:ID>`);
  }
  for (const teil of xmlPflicht) {
    if (!xml.includes(teil)) {
      return { ok: false, grund: "XRechnung-XML stimmt nicht mit Rechnungsdaten überein." };
    }
  }
  const pdfTextRoh = Buffer.from(pdfErg.pdf).toString("latin1");
  if (!pdfTextRoh.startsWith("%PDF-")) {
    return { ok: false, grund: "Erzeugtes PDF hat keinen gültigen Header." };
  }
  const pdfPflicht = [
    pdfText(String(dokRechnung.nummer || "").slice(0, 40)),
    pdfText(String(dokRechnung.vertragId || "").slice(0, 40)),
    pdfText(String(dokRechnung.datum || "").slice(0, 20)),
    pdfText(String(dokRechnung.zeitraum || dokRechnung.monat || "").slice(0, 40)),
    betragZiffernDe(dokRechnung.nettoCent),
    betragZiffernDe(dokRechnung.steuerCent),
    betragZiffernDe(dokRechnung.bruttoCent),
    ...(betreiberIban ? [pdfText(`IBAN: ${betreiberIban.slice(0, 34)}`)] : []),
  ].filter(Boolean);
  for (const teil of pdfPflicht) {
    if (!pdfTextRoh.includes(teil)) {
      return { ok: false, grund: "PDF-Inhalt stimmt nicht mit Rechnungsdaten überein." };
    }
  }
  if (dokRechnung.istTestrechnung && (pdfErg.wasserzeichen !== true || xmlErg.istTestrechnung !== true)) {
    return { ok: false, grund: "Test-/Entwurfskennzeichnung in PDF oder XRechnung fehlt." };
  }
  return { ok: true };
}

function rechnungDokumenteErzeugenUndPruefen(rechnung, { istTestrechnung = true } = {}) {
  if (!istObjekt(rechnung) || !rechnung.nummer || !rechnung.mandantId || !rechnung.vertragId) {
    return { ok: false, status: 422, code: "RECHNUNG_UNGUELTIG", fehler: "Rechnungsdaten für Dokumentenerzeugung sind unvollständig." };
  }
  const waehrung = rechnung.waehrung || "EUR";
  if (waehrung !== "EUR") {
    return { ok: false, status: 422, code: "WAEHRUNG_UNGUELTIG", fehler: "XRechnung unterstützt ausschließlich EUR." };
  }
  const dokRechnung = rechnungZuDokumentInput(rechnung, istTestrechnung);
  if (!dokRechnung.istTestrechnung) {
    const freigabe = finaleRechnungsFreigabePruefen(dokRechnung, { istErechnung: true, nurBestaetigt: true });
    if (!freigabe.ok) {
      return {
        ok: false,
        status: 422,
        code: freigabe.code || "STEUERKENNUNG_UNGUELTIG",
        fehler: freigabe.grund || "Finale Rechnungsfreigabe abgewiesen.",
      };
    }
  }
  const genOpt = {
    istTestrechnung: dokRechnung.istTestrechnung,
    modus: dokRechnung.modus,
    ...(dokRechnung.leitwegId ? { leitwegId: dokRechnung.leitwegId } : {}),
  };
  let pdfErg;
  let xmlErg;
  try {
    pdfErg = rechnungPdfErzeugen(dokRechnung, genOpt);
    xmlErg = xrechnungXmlErzeugen(dokRechnung, genOpt);
  } catch (e) {
    return {
      ok: false,
      status: 422,
      code: "DOKUMENT_ERZEUGUNG_FEHLGESCHLAGEN",
      fehler: e && e.message ? e.message : "PDF-/XRechnung-Erzeugung fehlgeschlagen.",
    };
  }
  const konsistenz = dokumentKonsistenzPruefen(dokRechnung, pdfErg, xmlErg);
  if (!konsistenz.ok) {
    return { ok: false, status: 422, code: "DOKUMENT_KONSISTENZFEHLER", fehler: konsistenz.grund };
  }
  return {
    ok: true,
    dokRechnung,
    pdfErg,
    xmlErg,
    konformitaetsHinweis: pdfErg.konformitaetsHinweis || KONFORMITAETS_HINWEIS,
  };
}

async function rechnungDokumenteErzeugenUndArchivieren(store, rechnung, { zeit, istTestrechnung = true } = {}) {
  const gen = rechnungDokumenteErzeugenUndPruefen(rechnung, { istTestrechnung });
  if (!gen.ok) return gen;
  const { jahr, monat } = rechnungZeitraumTeile(rechnung);
  const archErg = await archivAblegen(store, {
    mandantId: rechnung.mandantId,
    vertragId: rechnung.vertragId,
    jahr,
    monat,
    rechnungNummer: rechnung.nummer,
    art: gen.dokRechnung.art,
    istTestrechnung: gen.dokRechnung.istTestrechnung,
    pdf: gen.pdfErg.pdf,
    xml: gen.xmlErg.xml,
    zeit,
  });
  if (!archErg.ok) {
    const code = typeof archErg.code === "string" ? archErg.code : "ARCHIV_FEHLER";
    return {
      ok: false,
      status: fehlerStatusFuerCode(code),
      code,
      fehler: archErg.fehler || "Archivierung fehlgeschlagen.",
    };
  }
  return {
    ok: true,
    archId: archErg.eintrag.archId,
    pdfSha256: archErg.eintrag.pdfSha256,
    xmlSha256: archErg.eintrag.xmlSha256,
    konformitaetsHinweis: gen.konformitaetsHinweis,
    pdfBytes: gen.pdfErg.bytes,
    xmlBytes: gen.xmlErg.bytes,
    pdf: gen.pdfErg.pdf,
    xml: gen.xmlErg.xml,
    metadaten: archErg.eintrag,
  };
}

function dokumentKurzMeta(dokErg) {
  return {
    archId: dokErg.archId,
    pdfSha256: dokErg.pdfSha256,
    xmlSha256: dokErg.xmlSha256,
    konformitaetsHinweis: dokErg.konformitaetsHinweis,
  };
}

async function bestehendesArchivKurzMeta(store, rechnung) {
  const { jahr, monat } = rechnungZeitraumTeile(rechnung);
  const treffer = await archivSuchen(store, {
    mandantId: rechnung.mandantId,
    jahr,
    monat,
    rechnungNummer: rechnung.nummer,
    nurAktuellste: true,
  });
  if (!treffer.length) return null;
  const eintrag = treffer[treffer.length - 1];
  return {
    archId: eintrag.archId,
    pdfSha256: eintrag.pdfSha256,
    xmlSha256: eintrag.xmlSha256,
    konformitaetsHinweis: KONFORMITAETS_HINWEIS,
  };
}

function binaerDokumentAntwort({ metadaten, dateiname, mime, datenBuf, sha256, quelle, konformitaetsHinweis }) {
  if (datenBuf.byteLength > DOWNLOAD_MAX_BYTES) {
    return { ok: false, status: 413, code: "ZU_GROSS", fehler: "Dokument überschreitet das Download-Limit." };
  }
  return {
    ok: true,
    daten: {
      metadaten,
      dateiname,
      mime,
      kodierung: "base64",
      inhaltBase64: datenBuf.toString("base64"),
      bytes: datenBuf.byteLength,
      sha256,
      quelle,
      konformitaetsHinweis,
    },
  };
}

async function snapshotZuruecksetzen(store, key, existierte, altWert) {
  if (!existierte && typeof store.delete === "function") {
    await store.delete(key);
  } else {
    await store.setJSON(key, altWert);
  }
}

function positionenSicherKopieren(liste) {
  return liste.map((p) => {
    if (!istObjekt(p)) return p;
    const kopie = {};
    for (const [k, v] of Object.entries(p)) {
      if (VERBOTENE_SCHLUESSEL.has(k)) continue;
      kopie[k] = Array.isArray(v) ? [...v] : (istObjekt(v) ? { ...v } : v);
    }
    return kopie;
  });
}

function anschriftZuText(wert) {
  if (typeof wert === "string" && wert.trim()) return wert.trim();
  if (!istObjekt(wert)) return "";
  const strasse = typeof wert.strasse === "string" ? wert.strasse.trim() : "";
  const plz = typeof wert.plz === "string" ? wert.plz.trim() : "";
  const ort = typeof wert.ort === "string" ? wert.ort.trim() : "";
  const land = typeof wert.land === "string" ? wert.land.trim() : "";
  return [strasse, [plz, ort].filter(Boolean).join(" "), land && land !== "DE" ? land : ""]
    .filter(Boolean)
    .join(", ");
}

function ersteTextAngabe(...werte) {
  for (const w of werte) {
    if (typeof w === "string" && w.trim()) return w.trim();
  }
  return "";
}

function ersteEmailAngabe(...werte) {
  for (const w of werte) {
    if (typeof w === "string") {
      const t = w.trim();
      if (t && EMAIL_EINFACH_RE.test(t)) return t;
    }
  }
  return "";
}

async function betreiberStandardAusStoreLaden(store) {
  const leer = {
    ok: true,
    vorhanden: false,
    betreiber: null,
    kleinunternehmer: BETREIBER_STAMMDATEN_LEER.kleinunternehmer === true,
    steuersatz: BETREIBER_STAMMDATEN_LEER.steuersatz,
    zahlungsziel: BETREIBER_STAMMDATEN_LEER.zahlungsziel,
  };
  if (!store || typeof store.get !== "function") {
    return {
      ok: false,
      status: 503,
      code: "ABLAGE_LESEFEHLER",
      fehler: "Ablage für Betreiberstammdaten nicht verfügbar.",
    };
  }
  let roh;
  try {
    roh = await store.get(ZAHLUNG_SCHLUESSEL, { type: "json" });
  } catch {
    return {
      ok: false,
      status: 503,
      code: "ABLAGE_LESEFEHLER",
      fehler: "Betreiberstammdaten konnten nicht aus der Ablage gelesen werden.",
    };
  }
  if (roh === null || roh === undefined) return leer;
  if (!istObjekt(roh)) {
    return {
      ok: false,
      status: 503,
      code: "STORE_BESCHAEDIGT",
      fehler: "Gespeicherter Zahlungszustand ist beschädigt (fail-closed).",
    };
  }
  if (roh.betreiberdaten === undefined || roh.betreiberdaten === null) return leer;
  const pr = betreiberstammdatenPruefen(roh.betreiberdaten);
  if (!pr.ok || !pr.daten) {
    return {
      ok: false,
      status: 422,
      code: "BETREIBERDATEN_UNGUELTIG",
      fehler: pr.fehler || "Gespeicherte Betreiberstammdaten sind ungültig (fail-closed).",
    };
  }
  const bt = pr.daten;
  const betreiber = {
    ...(bt.firma ? { firma: bt.firma } : {}),
    ...(bt.anschrift ? { anschrift: bt.anschrift } : {}),
    ...(bt.ustId ? { ustId: bt.ustId } : {}),
    ustIdBestaetigt: bt.ustIdBestaetigt === true,
    ...(bt.steuernummer ? { steuernummer: bt.steuernummer } : {}),
    steuernummerBestaetigt: bt.steuernummerBestaetigt === true,
    ...(bt.wirtschaftsIdNr ? { wirtschaftsIdNr: bt.wirtschaftsIdNr } : {}),
    wirtschaftsIdNrBestaetigt: bt.wirtschaftsIdNrBestaetigt === true,
    ...(bt.email ? { email: bt.email } : {}),
    ...(bt.telefon ? { telefon: bt.telefon } : {}),
    ...(bt.bankname ? { bankname: bt.bankname } : {}),
    ...(bt.iban ? { iban: bt.iban } : {}),
    ...(bt.bic ? { bic: bt.bic } : {}),
    ...(bt.glaeubigerId ? { glaeubigerId: bt.glaeubigerId } : {}),
    kleinunternehmer: bt.kleinunternehmer === true,
  };
  return {
    ok: true,
    vorhanden: true,
    betreiber,
    kleinunternehmer: bt.kleinunternehmer === true,
    steuersatz: bt.steuersatz,
    zahlungsziel: bt.zahlungsziel,
  };
}

const STEUER_WERT_FLAG_PAARE = Object.freeze([
  ["ustId", "ustIdBestaetigt", (v) => String(v ?? "").replace(/\s+/g, "").toUpperCase()],
  ["steuernummer", "steuernummerBestaetigt", (v) => String(v ?? "").trim().replace(/\s*\/\s*/g, "/").replace(/\s+/g, " ")],
  ["wirtschaftsIdNr", "wirtschaftsIdNrBestaetigt", (v) => String(v ?? "").replace(/\s+/g, "").toUpperCase()],
]);

export function betreiberZusammenfuehren(storeBetreiber, explizitBetreiber) {
  if (explizitBetreiber === undefined) {
    return storeBetreiber || undefined;
  }
  if (!istObjekt(explizitBetreiber) || hatVerbotenenSchluessel(explizitBetreiber)) {
    return explizitBetreiber;
  }
  if (!storeBetreiber) return explizitBetreiber;
  const zusammen = { ...storeBetreiber, ...explizitBetreiber };
  for (const [wertKey, flagKey, normFn] of STEUER_WERT_FLAG_PAARE) {
    if (!Object.hasOwn(explizitBetreiber, wertKey) || Object.hasOwn(explizitBetreiber, flagKey)) continue;
    if (normFn(explizitBetreiber[wertKey]) !== normFn(storeBetreiber[wertKey])) {
      zusammen[flagKey] = false;
    }
  }
  return zusammen;
}

function flachesKuendigungsDatum(v) {
  const gueltige = [];
  for (const feld of ["gekuendigtZum", "kuendigungZum"]) {
    const roh = v[feld];
    if (roh === undefined || roh === null) continue;
    if (typeof roh !== "string") return { ok: false };
    const t = roh.trim();
    if (t === "") continue;
    if (!istIsoDatum(t)) return { ok: false };
    gueltige.push(t);
  }
  if (gueltige.length === 0) return { ok: true, datum: null };
  gueltige.sort();
  return { ok: true, datum: gueltige[0] };
}

function abrechnungsDatenAusVertrag(v, zielMonat) {
  if (!istObjekt(v) || typeof zielMonat !== "string" || !ISO_MONAT_RE.test(zielMonat)) {
    return {
      ok: false,
      code: "VERTRAG_PREISDATEN_FEHLEN",
      fehler: "Kein gültiger Vertrag oder Abrechnungsmonat für die automatische Rechnungserstellung vorhanden.",
    };
  }
  const grenzen = monatsGrenzen(zielMonat);

  if (Array.isArray(v.versionen) && v.versionen.length > 0) {
    const ueberlappende = [];
    for (let i = 0; i < v.versionen.length; i += 1) {
      const verItem = v.versionen[i];
      if (!istObjekt(verItem) || typeof verItem.gueltigAb !== "string") continue;
      const naechste = v.versionen[i + 1] ?? null;
      if (naechste && typeof naechste.gueltigAb === "string" && naechste.gueltigAb === verItem.gueltigAb) continue;
      const abgeleitetBis = naechste && typeof naechste.gueltigAb === "string"
        ? tageAddieren(naechste.gueltigAb, -1)
        : null;
      const effektivBis = verItem.gueltigBis && abgeleitetBis
        ? (verItem.gueltigBis < abgeleitetBis ? verItem.gueltigBis : abgeleitetBis)
        : (verItem.gueltigBis ?? abgeleitetBis);
      if (verItem.gueltigAb <= grenzen.bis && (effektivBis === null || effektivBis >= grenzen.von)) {
        const segVon = verItem.gueltigAb > grenzen.von ? verItem.gueltigAb : grenzen.von;
        const segBis = effektivBis !== null && effektivBis < grenzen.bis ? effektivBis : grenzen.bis;
        if (segVon <= segBis) ueberlappende.push({ ver: verItem, segVon, segBis });
      }
    }
    if (ueberlappende.length > 1) {
      const segmente = [];
      const rabatteMulti = [];
      let hatPositionen = false;
      for (const item of ueberlappende) {
        const st = vertragStandAm(v, item.segVon);
        if (!st.ok || !istObjekt(st.version)) continue;
        if (st.phaseStatus?.aktiv && st.phaseStatus?.modus === "pilot") {
          return {
            ok: false,
            code: "PILOT_KEINE_ABRECHNUNG",
            fehler: `Vertrag befindet sich im Monat ${zielMonat} in einer aktiven Pilotphase und wird ohne ausdrückliche Umwandlung nicht abgerechnet.`,
          };
        }
        const verSeg = st.version;
        const basisStatusSeg = istObjekt(verSeg.vertragBasis) ? verSeg.vertragBasis.status : "";
        const segAktiv = basisStatusSeg === "aktiv"
          || (basisStatusSeg === "testbetrieb" && verSeg.geplanterStatus === "aktiv");
        if (st.abrechnungErlaubt !== true || !segAktiv) continue;
        if (Array.isArray(verSeg.positionen) && verSeg.positionen.length > 0) {
          hatPositionen = true;
          break;
        }
        const pvSeg = typeof verSeg.preisversion === "string" ? verSeg.preisversion : "";
        const tarifSeg = typeof verSeg.tarifId === "string" ? verSeg.tarifId : "";
        const tarifObjSeg = pvSeg && preisversionBekannt(pvSeg) && tarifSeg
          ? tarifVon(preisversion(pvSeg), tarifSeg)
          : null;
        if (!tarifObjSeg || tarifObjSeg.abPreis === true || tarifObjSeg.aufAnfrage === true) {
          return {
            ok: false,
            code: "VERTRAG_PREISDATEN_FEHLEN",
            fehler: `Vertrag (${tarifSeg || "ohne Tarif"}) enthält weder abrechenbare Positionen noch einen festen Katalogtarif.`,
          };
        }
        if (!Number.isSafeInteger(verSeg.standorte) || verSeg.standorte < 1 || !Number.isSafeInteger(verSeg.planer) || verSeg.planer < 1) {
          return {
            ok: false,
            code: "VERTRAG_PREISDATEN_UNGUELTIG",
            fehler: "Vertragsangaben zu standorte oder planer fehlen oder sind ungültig.",
          };
        }
        const zahlweiseSeg = verSeg.zahlweise === "jahr" ? "jahr" : "monat";
        segmente.push({
          von: item.segVon,
          bis: item.segBis,
          preisversion: pvSeg,
          tarif: tarifSeg,
          standorte: verSeg.standorte,
          planer: verSeg.planer,
          zahlweise: zahlweiseSeg,
        });
        if (typeof verSeg.rabattProzent === "number" && Number.isFinite(verSeg.rabattProzent) && verSeg.rabattProzent > 0) {
          const refV = ersteTextAngabe(v.vertragsId, v.vertragId, v.mandantId) || "vertrag";
          const rId = `vertrag:${refV}:v${verSeg.version || segmente.length}:rabatt`;
          if (!rabatteMulti.some((x) => x.id === rId)) {
            rabatteMulti.push({
              id: rId,
              grund: `Vertragsrabatt (${verSeg.rabattProzent} %)`,
              art: "prozent",
              kategorie: "standard",
              dauer: "befristet",
              gueltigAb: item.segVon,
              gueltigBis: item.segBis,
              ziel: "rabattfaehig",
              prozent: verSeg.rabattProzent,
            });
          }
        }
      }
      if (hatPositionen) {
        return {
          ok: false,
          code: "VERTRAG_MEHRERE_VERSIONEN_IM_MONAT",
          fehler: `Vertrag wechselt im Monat ${zielMonat} zwischen mehreren Versionen mit Einzelpositionen; automatische Ableitung ohne rechnungVorlage ist gesperrt.`,
        };
      }
      if (segmente.length === 0) {
        return {
          ok: false,
          code: "VERTRAG_NICHT_AKTIV",
          fehler: `Keine aktive Vertragsversion für Abrechnungsmonat ${zielMonat} gefunden.`,
        };
      }
      return {
        ok: true,
        art: "anteilig",
        leistungszeitraumVon: segmente[0].von,
        leistungszeitraumBis: segmente[segmente.length - 1].bis,
        preisEingabe: {
          abrechnungsMonat: zielMonat,
          segmente,
          ...(rabatteMulti.length > 0 ? { rabatte: rabatteMulti } : {}),
        },
      };
    }

    const pruefTag = ueberlappende.length === 1 ? ueberlappende[0].segVon : grenzen.von;
    const stand = vertragStandAm(v, pruefTag);
    if (!stand.ok || !istObjekt(stand.version)) {
      return {
        ok: false,
        code: "VERTRAG_NICHT_AKTIV",
        fehler: `Keine aktive Vertragsversion für Abrechnungsmonat ${zielMonat} gefunden.`,
      };
    }
    const ver = stand.version;
    if (stand.phaseStatus?.aktiv && stand.phaseStatus?.modus === "pilot") {
      return {
        ok: false,
        code: "PILOT_KEINE_ABRECHNUNG",
        fehler: `Vertrag befindet sich im Monat ${zielMonat} in einer aktiven Pilotphase und wird ohne ausdrückliche Umwandlung nicht abgerechnet.`,
      };
    }
    const basisStatus = istObjekt(ver.vertragBasis) ? ver.vertragBasis.status : "";
    const versionIstAktiv = basisStatus === "aktiv"
      || (basisStatus === "testbetrieb" && ver.geplanterStatus === "aktiv");
    if (stand.abrechnungErlaubt !== true || !versionIstAktiv) {
      return {
        ok: false,
        code: "VERTRAG_NICHT_AKTIV",
        fehler: `Vertrag ist im Monat ${zielMonat} nicht abrechenbar bzw. nicht aktiv.`,
      };
    }
    const segVon = stand.effektivGueltigAb && stand.effektivGueltigAb > grenzen.von ? stand.effektivGueltigAb : grenzen.von;
    const segBis = stand.effektivGueltigBis && stand.effektivGueltigBis < grenzen.bis ? stand.effektivGueltigBis : grenzen.bis;
    const teilMonat = segVon > grenzen.von || segBis < grenzen.bis;

    if (Array.isArray(ver.positionen) && ver.positionen.length > 0) {
      const aktiveTage = teilMonat ? kalenderTageInklusive(segVon, segBis) : grenzen.tage;
      const versionenSortiert = [...v.versionen]
        .filter((verItem) => istObjekt(verItem) && typeof verItem.gueltigAb === "string")
        .sort((a, b) => a.gueltigAb.localeCompare(b.gueltigAb));
      const fruehesterEinmalMonatNachId = new Map();
      for (const verItem of versionenSortiert) {
        if (!Array.isArray(verItem.positionen)) continue;
        const verMonat = verItem.gueltigAb.slice(0, 7);
        for (const pos of verItem.positionen) {
          if (!istObjekt(pos) || pos.intervall !== "einmalig") continue;
          const posKey = typeof pos.id === "string" && pos.id.trim() ? pos.id.trim() : "";
          if (posKey && !fruehesterEinmalMonatNachId.has(posKey)) {
            fruehesterEinmalMonatNachId.set(posKey, verMonat);
          }
        }
      }
      const startMonat = typeof ver.gueltigAb === "string" ? ver.gueltigAb.slice(0, 7) : "";
      const jahresBasis = typeof ver.jahresAb === "string" && ver.jahresAb
        ? ver.jahresAb
        : (typeof ver.gueltigAb === "string" ? ver.gueltigAb : "");
      const jahresMonatNr = jahresBasis.slice(5, 7);
      const zielMonatNr = zielMonat.slice(5, 7);
      const faellige = ver.positionen.filter((p) => {
        if (!istObjekt(p)) return false;
        if (p.intervall === "einmalig") {
          const posKey = typeof p.id === "string" && p.id.trim() ? p.id.trim() : "";
          const ankerMonat = (posKey && fruehesterEinmalMonatNachId.get(posKey)) || startMonat;
          return ankerMonat === zielMonat;
        }
        if (p.intervall === "jaehrlich") return jahresMonatNr === zielMonatNr;
        return true;
      });
      if (faellige.length === 0) {
        return {
          ok: false,
          code: "VERTRAG_KEINE_ABRECHENBAREN_POSITIONEN",
          fehler: `Vertrag enthält keine im Monat ${zielMonat} fälligen Positionen.`,
        };
      }
      const hatUnstrukturiertenPositionsRabatt = faellige.some((p) => p.art === "rabatt" || (Number.isSafeInteger(p.einzelpreisCent) && p.einzelpreisCent < 0));
      if (hatUnstrukturiertenPositionsRabatt) {
        return {
          ok: false,
          code: "VERTRAG_RABATT_POSITIONEN_MANUELL",
          fehler: "Vertrag enthält unstrukturierte Rabattpositionen; automatische Ableitung ohne rechnungVorlage ist gesperrt.",
        };
      }
      const vertragsRabattProzent = typeof ver.rabattProzent === "number" && Number.isFinite(ver.rabattProzent) && ver.rabattProzent > 0
        ? Math.min(100, ver.rabattProzent)
        : 0;
      const positionen = [];
      for (const p of faellige) {
        const text = typeof p.bezeichnung === "string" ? p.bezeichnung.trim() : "";
        const mengeZahl = p.menge;
        const einzelCent = p.einzelpreisCent;
        if (!text || !Number.isSafeInteger(mengeZahl) || mengeZahl <= 0 || !Number.isSafeInteger(einzelCent) || einzelCent < 0) {
          return {
            ok: false,
            code: "VERTRAG_PREISDATEN_UNGUELTIG",
            fehler: "Vertragspositionen enthalten ungültige Mengen- oder Preisangaben.",
          };
        }
        const istEinmalig = p.intervall === "einmalig";
        const gesamtRohBig = BigInt(einzelCent) * BigInt(mengeZahl);
        const anteilGesamtBig = !istEinmalig && teilMonat
          ? (gesamtRohBig * BigInt(aktiveTage) + BigInt(grenzen.tage) / 2n) / BigInt(grenzen.tage)
          : gesamtRohBig;
        const istRabattOk = !istEinmalig && (p.rabattfaehig === true
          || (p.rabattfaehig !== false && p.art !== "einrichtung" && p.art !== "migration" && p.art !== "intelligence" && p.art !== "creditZusatzpaket" && p.art !== "creditNachbuchung"));
        const rabattAbzug = istRabattOk && vertragsRabattProzent > 0
          ? prozentKaskadeCent(Number(anteilGesamtBig), [vertragsRabattProzent]).rabattCent
          : 0;
        const endGesamtCent = Math.max(0, Number(anteilGesamtBig) - rabattAbzug);
        const teileExakt = endGesamtCent % mengeZahl === 0;
        const ausText = (teilMonat && !istEinmalig)
          ? `${text} (anteilig ${aktiveTage}/${grenzen.tage} Tage)`
          : text;
        positionen.push({
          art: typeof p.art === "string" && p.art ? p.art : "sonderposition",
          text: (rabattAbzug > 0 ? `${ausText} (inkl. ${vertragsRabattProzent} % Rabatt)` : ausText).slice(0, 240),
          mengeZahl: teileExakt ? mengeZahl : 1,
          einzelCent: teileExakt ? endGesamtCent / mengeZahl : endGesamtCent,
          einmalig: istEinmalig,
          rabattfaehig: istRabattOk,
        });
      }
      const nurEinmalig = faellige.every((p) => p.intervall === "einmalig");
      return {
        ok: true,
        art: nurEinmalig ? "einmalig" : (teilMonat ? "anteilig" : "monatlich"),
        leistungszeitraumVon: segVon,
        leistungszeitraumBis: segBis,
        positionen,
      };
    }

    const pvId = typeof ver.preisversion === "string" ? ver.preisversion : "";
    const tarifId = typeof ver.tarifId === "string" ? ver.tarifId : "";
    const tarifObj = pvId && preisversionBekannt(pvId) && tarifId
      ? tarifVon(preisversion(pvId), tarifId)
      : null;
    if (!tarifObj || tarifObj.abPreis === true || tarifObj.aufAnfrage === true) {
      return {
        ok: false,
        code: "VERTRAG_PREISDATEN_FEHLEN",
        fehler: `Vertrag (${tarifId || "ohne Tarif"}) enthält weder abrechenbare Positionen noch einen festen Katalogtarif.`,
      };
    }
    if (!Number.isSafeInteger(ver.standorte) || ver.standorte < 1 || !Number.isSafeInteger(ver.planer) || ver.planer < 1) {
      return {
        ok: false,
        code: "VERTRAG_PREISDATEN_UNGUELTIG",
        fehler: "Vertragsangaben zu standorte oder planer fehlen oder sind ungültig.",
      };
    }
    const zahlweise = ver.zahlweise === "jahr" ? "jahr" : "monat";
    const vertragRef = ersteTextAngabe(v.vertragsId, v.vertragId, v.mandantId) || "vertrag";
    const rabatte = typeof ver.rabattProzent === "number" && Number.isFinite(ver.rabattProzent) && ver.rabattProzent > 0
      ? [{
          id: `vertrag:${vertragRef}:rabatt`,
          grund: `Vertragsrabatt (${ver.rabattProzent} %)`,
          art: "prozent",
          kategorie: "individuell",
          dauer: "dauerhaft",
          ziel: "rabattfaehig",
          prozent: ver.rabattProzent,
        }]
      : [];
    return {
      ok: true,
      art: teilMonat ? "anteilig" : "monatlich",
      leistungszeitraumVon: segVon,
      leistungszeitraumBis: segBis,
      preisEingabe: {
        abrechnungsMonat: zielMonat,
        preisversion: pvId,
        tarif: tarifId,
        standorte: ver.standorte,
        planer: ver.planer,
        zahlweise,
        ...(teilMonat ? {
          segmente: [{
            von: segVon,
            bis: segBis,
            preisversion: pvId,
            tarif: tarifId,
            standorte: ver.standorte,
            planer: ver.planer,
            zahlweise,
          }],
        } : {}),
        ...(rabatte.length > 0 ? { rabatte } : {}),
      },
    };
  }

  const flachStart = ersteTextAngabe(v.gueltigAb, v.beginnAm);
  if (v.istPilot === true) {
    return {
      ok: false,
      code: "PILOT_KEINE_ABRECHNUNG",
      fehler: "Pilotvertrag (istPilot=true) wird ohne ausdrückliche Umwandlung nicht abgerechnet.",
    };
  }
  if (v.status !== undefined && v.status !== "aktiv") {
    return {
      ok: false,
      code: "VERTRAG_NICHT_AKTIV",
      fehler: `Vertrag ist nicht aktiv (Status: „${String(v.status).slice(0, 40)}“).`,
    };
  }
  const flachKuend = flachesKuendigungsDatum(v);
  if (!flachKuend.ok) {
    return {
      ok: false,
      code: "VERTRAG_PREISDATEN_UNGUELTIG",
      fehler: "Kündigungsdatum (gekuendigtZum/kuendigungZum) ist ungültig.",
    };
  }
  if (flachKuend.datum !== null && flachKuend.datum <= grenzen.von) {
    return {
      ok: false,
      code: "VERTRAG_NICHT_AKTIV",
      fehler: `Vertrag ist zum ${flachKuend.datum} gekündigt und im Monat ${zielMonat} nicht mehr aktiv.`,
    };
  }
  const flachSegVon = flachStart && istIsoDatum(flachStart) && flachStart > grenzen.von
    ? flachStart
    : grenzen.von;
  let flachSegBis = typeof v.gueltigBis === "string" && istIsoDatum(v.gueltigBis) && v.gueltigBis < grenzen.bis
    ? v.gueltigBis
    : grenzen.bis;
  if (flachKuend.datum !== null && flachKuend.datum <= grenzen.bis) {
    const letzterAktiverTag = tageAddieren(flachKuend.datum, -1);
    if (letzterAktiverTag < flachSegBis) flachSegBis = letzterAktiverTag;
  }
  if (flachSegVon > flachSegBis) {
    return {
      ok: false,
      code: "VERTRAG_NICHT_AKTIV",
      fehler: `Vertrag hat im Monat ${zielMonat} keinen aktiven Leistungszeitraum.`,
    };
  }
  const flachTeilMonat = flachSegVon > grenzen.von || flachSegBis < grenzen.bis;

  if (Array.isArray(v.positionen) && v.positionen.length > 0) {
    if (flachTeilMonat) {
      return {
        ok: false,
        code: "VERTRAG_TEILMONAT_POSITIONEN_MANUELL",
        fehler: `Vertrag mit Einzelpositionen ist im Monat ${zielMonat} nur anteilig aktiv (${flachSegVon} bis ${flachSegBis}); automatische Ableitung ohne rechnungVorlage ist gesperrt.`,
      };
    }
    if (v.rabattProzent !== undefined && v.rabattProzent !== null) {
      if (typeof v.rabattProzent !== "number" || !Number.isFinite(v.rabattProzent) || v.rabattProzent < 0 || v.rabattProzent > 100) {
        return { ok: false, code: "VERTRAG_PREISDATEN_UNGUELTIG", fehler: "rabattProzent ist ungültig." };
      }
      if (v.rabattProzent > 0) {
        return {
          ok: false,
          code: "VERTRAG_RABATT_POSITIONEN_MANUELL",
          fehler: "Vertrag enthält Rabatte auf Einzelpositionen; automatische Ableitung ohne rechnungVorlage ist gesperrt.",
        };
      }
    }
    const startDatum = ersteTextAngabe(v.gueltigAb, v.beginnAm);
    const startMonat = istIsoDatum(startDatum) ? startDatum.slice(0, 7) : "";
    const jahresBasis = ersteTextAngabe(v.jahresAb, v.gueltigAb, v.beginnAm);
    const jahresMonatNr = istIsoDatum(jahresBasis) ? jahresBasis.slice(5, 7) : "";
    const zielMonatNr = zielMonat.slice(5, 7);

    const faellige = [];
    for (const p of v.positionen) {
      if (!istObjekt(p)) {
        return { ok: false, code: "VERTRAG_PREISDATEN_UNGUELTIG", fehler: "Ungültige Vertragsposition." };
      }
      const intervall = p.intervall !== undefined
        ? p.intervall
        : (p.einmalig === true ? "einmalig" : "monatlich");
      if (intervall !== "monatlich" && intervall !== "jaehrlich" && intervall !== "einmalig") {
        return { ok: false, code: "VERTRAG_PREISDATEN_UNGUELTIG", fehler: "Unbekanntes Positionsintervall." };
      }
      if (intervall === "einmalig") {
        if (!startMonat) {
          return { ok: false, code: "VERTRAG_PREISDATEN_UNGUELTIG", fehler: "Einmalposition erfordert ein gültiges Vertragsstartdatum." };
        }
        if (startMonat !== zielMonat) continue;
      } else if (intervall === "jaehrlich") {
        if (!jahresMonatNr) {
          return { ok: false, code: "VERTRAG_PREISDATEN_UNGUELTIG", fehler: "Jährliche Position erfordert ein gültiges Start- oder Jahresdatum." };
        }
        if (jahresMonatNr !== zielMonatNr) continue;
      }
      faellige.push({ p, intervall });
    }
    if (faellige.length === 0) {
      return {
        ok: false,
        code: "VERTRAG_KEINE_ABRECHENBAREN_POSITIONEN",
        fehler: `Vertrag enthält keine im Monat ${zielMonat} fälligen Positionen.`,
      };
    }

    const positionen = [];
    for (const { p, intervall } of faellige) {
      const einzelCent = p.einzelpreisCent !== undefined ? p.einzelpreisCent : p.einzelCent;
      if (p.art === "rabatt" || (Number.isSafeInteger(einzelCent) && einzelCent < 0)) {
        return {
          ok: false,
          code: "VERTRAG_RABATT_POSITIONEN_MANUELL",
          fehler: "Vertrag enthält Rabattpositionen; automatische Ableitung ohne rechnungVorlage ist gesperrt.",
        };
      }
      const text = ersteTextAngabe(p.bezeichnung, p.text);
      const mengeZahl = p.menge !== undefined ? p.menge : p.mengeZahl;
      if (!text || !Number.isSafeInteger(mengeZahl) || mengeZahl <= 0 || !Number.isSafeInteger(einzelCent) || einzelCent < 0) {
        return {
          ok: false,
          code: "VERTRAG_PREISDATEN_UNGUELTIG",
          fehler: "Vertragspositionen enthalten fehlende oder ungültige Mengen- oder Preisangaben.",
        };
      }
      positionen.push({
        art: typeof p.art === "string" && p.art ? p.art : "sonderposition",
        text,
        mengeZahl,
        einzelCent,
        einmalig: intervall === "einmalig",
        rabattfaehig: p.rabattfaehig === true,
      });
    }
    const nurEinmalig = faellige.every(({ intervall }) => intervall === "einmalig");
    return {
      ok: true,
      art: (nurEinmalig || v.zahlweise === "einmalig") ? "einmalig" : "monatlich",
      positionen,
    };
  }

  const pvId = typeof v.preisversion === "string" ? v.preisversion : "";
  const tarifId = ersteTextAngabe(v.tarifId, v.tarif);
  const flachTarifObj = pvId && preisversionBekannt(pvId) && tarifId
    ? tarifVon(preisversion(pvId), tarifId)
    : null;
  if (
    flachTarifObj
    && flachTarifObj.abPreis !== true
    && flachTarifObj.aufAnfrage !== true
    && Number.isSafeInteger(v.standorte)
    && v.standorte >= 1
    && Number.isSafeInteger(v.planer)
    && v.planer >= 1
  ) {
    let zahlweise;
    const zRoh = v.zahlweise === undefined || v.zahlweise === null ? "" : String(v.zahlweise).trim().toLowerCase();
    if (zRoh === "" || zRoh === "monat" || zRoh === "monatlich") {
      zahlweise = "monat";
    } else if (zRoh === "jahr" || zRoh === "jaehrlich") {
      zahlweise = "jahr";
    } else {
      return {
        ok: false,
        code: "VERTRAG_PREISDATEN_UNGUELTIG",
        fehler: `Nicht unterstützte Zahlweise „${zRoh}“ ohne explizite Vertragspositionen.`,
      };
    }
    if (v.rabattProzent !== undefined && v.rabattProzent !== null) {
      if (typeof v.rabattProzent !== "number" || !Number.isFinite(v.rabattProzent) || v.rabattProzent < 0 || v.rabattProzent > 100) {
        return { ok: false, code: "VERTRAG_PREISDATEN_UNGUELTIG", fehler: "rabattProzent ist ungültig." };
      }
    }
    const vertragRef = ersteTextAngabe(v.vertragsId, v.vertragId, v.mandantId) || "vertrag";
    const rabatte = typeof v.rabattProzent === "number" && v.rabattProzent > 0
      ? [{
          id: `vertrag:${vertragRef}:rabatt`,
          grund: `Vertragsrabatt (${v.rabattProzent} %)`,
          art: "prozent",
          kategorie: "individuell",
          dauer: "dauerhaft",
          ziel: "rabattfaehig",
          prozent: v.rabattProzent,
        }]
      : [];
    return {
      ok: true,
      art: flachTeilMonat ? "anteilig" : "monatlich",
      leistungszeitraumVon: flachSegVon,
      leistungszeitraumBis: flachSegBis,
      preisEingabe: {
        abrechnungsMonat: zielMonat,
        preisversion: pvId,
        tarif: tarifId,
        standorte: v.standorte,
        planer: v.planer,
        zahlweise,
        ...(flachTeilMonat ? {
          segmente: [{
            von: flachSegVon,
            bis: flachSegBis,
            preisversion: pvId,
            tarif: tarifId,
            standorte: v.standorte,
            planer: v.planer,
            zahlweise,
          }],
        } : {}),
        ...(rabatte.length > 0 ? { rabatte } : {}),
      },
    };
  }

  return {
    ok: false,
    code: "VERTRAG_PREISDATEN_FEHLEN",
    fehler: "Vertrag enthält keine vollständigen Preis- oder Positionsdaten für die automatische Abrechnung.",
  };
}

async function laufKundenAusStoreLaden(store, zielMonat, { qaRaum = null, qaMandanten = null, stichtag = "" } = {}) {
  const aktiverQaRaum = typeof qaRaum === "string" && qaRaum.trim() ? qaRaum.trim() : null;
  if (aktiverQaRaum && !(qaMandanten instanceof Set)) {
    return { ok: true, kunden: [] };
  }
  const kErg = await listeAusStore(store, ABRECHNUNG_KUNDEN_KEY);
  if (!kErg.ok) return kErg;
  const vErg = await listeAusStore(store, ABRECHNUNG_VERTRAEGE_KEY);
  if (!vErg.ok) return vErg;

  const kundenNachMandant = new Map();
  const kundenNachKundeId = new Map();
  for (const k of kErg.eintraege) {
    if (!istObjekt(k) || typeof k.mandantId !== "string" || !k.mandantId.trim()) continue;
    const mid = k.mandantId.trim();
    const kRaum = typeof k.raum === "string" && k.raum.trim() ? k.raum.trim() : "";
    if (aktiverQaRaum && (kRaum !== aktiverQaRaum || !qaMandanten.has(mid))) continue;
    const raumSchluessel = kRaum || "standard";
    const key = `${raumSchluessel}::${mid}`;
    if (!kundenNachMandant.has(key)) kundenNachMandant.set(key, k);
    for (const kid of [k.kundeId, k.kundenNummer]) {
      if (typeof kid === "string" && kid.trim()) {
        const kKey = `${raumSchluessel}::${mid}::${kid.trim()}`;
        if (!kundenNachKundeId.has(kKey)) kundenNachKundeId.set(kKey, k);
      }
    }
  }

  const monatStart = typeof zielMonat === "string" && ISO_MONAT_RE.test(zielMonat)
    ? `${zielMonat}-01`
    : (typeof stichtag === "string" && /^\d{4}-\d{2}-\d{2}$/.test(stichtag) ? stichtag : "");
  const gesehen = new Set();
  const kunden = [];
  for (const v of vErg.eintraege) {
    if (!istObjekt(v) || typeof v.mandantId !== "string" || !v.mandantId.trim()) continue;
    const mandantId = v.mandantId.trim();
    const vRaum = typeof v.raum === "string" && v.raum.trim() ? v.raum.trim() : "";
    if (aktiverQaRaum && (vRaum !== aktiverQaRaum || !qaMandanten.has(mandantId))) continue;

    let aktiv = false;
    if (Array.isArray(v.versionen) && v.versionen.length > 0) {
      if (!monatStart) continue;
      const stand = vertragStandAm(v, monatStart);
      aktiv = stand.ok === true
        && istObjekt(stand.version)
        && stand.abrechnungErlaubt === true
        && (
          (istObjekt(stand.version.vertragBasis) && stand.version.vertragBasis.status === "aktiv")
          || stand.version.geplanterStatus === "aktiv"
        );
    } else {
      if (v.istPilot === true) continue;
      aktiv = v.status === "aktiv";
      const gueltigAb = ersteTextAngabe(v.gueltigAb, v.beginnAm) || null;
      const gueltigBis = typeof v.gueltigBis === "string" ? v.gueltigBis : null;
      const kuendErg = flachesKuendigungsDatum(v);
      if (!kuendErg.ok) continue;
      if (monatStart && gueltigAb && gueltigAb > monatStart) continue;
      if (monatStart && gueltigBis && gueltigBis < monatStart) continue;
      if (monatStart && kuendErg.datum !== null && kuendErg.datum <= monatStart) continue;
    }
    if (!aktiv) continue;

    const raumRoh = vRaum || "standard";
    const schluessel = `${raumRoh}::${mandantId}`;
    if (gesehen.has(schluessel)) continue;
    gesehen.add(schluessel);

    const vKundeId = ersteTextAngabe(v.kundenId, v.kundeId, v.kundenNummer);
    const stamm = vKundeId
      ? (kundenNachKundeId.get(`${raumRoh}::${mandantId}::${vKundeId}`) || null)
      : (kundenNachMandant.get(schluessel) || null);
    const vertragId = typeof v.vertragsId === "string" && v.vertragsId.trim()
      ? v.vertragsId.trim()
      : (typeof v.vertragId === "string" && v.vertragId.trim() ? v.vertragId.trim() : "");
    const mandantName = stamm
      ? (stamm.unternehmensname || stamm.firma || stamm.name || "")
      : "";
    const anschriftQuelle = stamm
      ? (stamm.abweichendeRechnungsAnschrift || stamm.rechnungsAnschrift || stamm.anschrift || null)
      : null;
    const mandantAnschrift = anschriftQuelle ? anschriftZuText(anschriftQuelle) : "";
    const strasse = istObjekt(anschriftQuelle) && typeof anschriftQuelle.strasse === "string" ? anschriftQuelle.strasse.trim() : "";
    const plz = istObjekt(anschriftQuelle) && typeof anschriftQuelle.plz === "string" ? anschriftQuelle.plz.trim() : "";
    const ort = istObjekt(anschriftQuelle) && typeof anschriftQuelle.ort === "string" ? anschriftQuelle.ort.trim() : "";
    const land = istObjekt(anschriftQuelle) && typeof anschriftQuelle.land === "string" ? anschriftQuelle.land.trim().toUpperCase() : "";
    const empfaengerEmail = stamm
      ? ersteEmailAngabe(stamm.empfaengerEmail, stamm.rechnungsempfaenger, stamm.email)
      : "";
    const zahlungszielTage = stamm && istObjekt(stamm.zahlungsbedingungen)
      && Number.isSafeInteger(stamm.zahlungsbedingungen.zahlungszielTage)
      && stamm.zahlungsbedingungen.zahlungszielTage >= 0
      && stamm.zahlungsbedingungen.zahlungszielTage <= 365
      ? stamm.zahlungsbedingungen.zahlungszielTage
      : null;
    const mandatsRef = ersteTextAngabe(v.mandatsRef, v.mandatReferenz, stamm && stamm.mandatsRef, stamm && stamm.mandatReferenz);
    const mandatStatusInfo = await mandatRechnungsStatusZusammenfassen(store, {
      raum: raumRoh,
      mandantId,
      vertragId: typeof v.vertragsId === "string" && v.vertragsId.trim()
        ? v.vertragsId.trim()
        : (typeof v.vertragId === "string" && v.vertragId.trim() ? v.vertragId.trim() : null),
      mandatsRef: mandatsRef || null,
      stichtag: monatStart || stichtag || null,
    });
    const sepaEinzug = v.sepaEinzug === true
      || Boolean(stamm && (stamm.sepaEinzug === true || stamm.zahlungsart === "sepa_lastschrift"));
    const endToEndId = ersteTextAngabe(v.endToEndId, stamm && stamm.endToEndId);
    const leitwegId = ersteTextAngabe(v.leitwegId, stamm && stamm.leitwegId);

    kunden.push({
      raum: raumRoh,
      mandantId,
      ...(vertragId ? { vertragId } : {}),
      ...(mandantName ? { mandantName: String(mandantName) } : {}),
      ...(mandantAnschrift ? { mandantAnschrift } : {}),
      ...(strasse ? { strasse } : {}),
      ...(plz ? { plz } : {}),
      ...(ort ? { ort } : {}),
      ...(land ? { land } : {}),
      ...(empfaengerEmail ? { empfaengerEmail } : {}),
      ...(zahlungszielTage !== null ? { zahlungszielTage } : {}),
      ...(mandatsRef ? { mandatsRef } : {}),
      ...(sepaEinzug ? { sepaEinzug: true } : {}),
      sepaEinzugBereit: Boolean(sepaEinzug && mandatStatusInfo.istEinzugsfaehig),
      mandatStatusInfo,
      ...(endToEndId ? { endToEndId } : {}),
      ...(leitwegId ? { leitwegId } : {}),
      vertragDaten: v,
    });
  }
  return { ok: true, kunden };
}

function importVorschauEinzelKey(id) {
  return `${ABRECHNUNG_IMPORT_VORSCHAU_EINZEL_PRAEFIX}${id}`;
}

function importVorschauIdGueltig(id) {
  return typeof id === "string" && IMPORT_VORSCHAU_ID_RE.test(id) && !VERBOTENE_SCHLUESSEL.has(id);
}

function importVorschauByteGroesse(eintrag) {
  return Buffer.byteLength(JSON.stringify(eintrag), "utf8");
}

function importVorschauIstAbgelaufen(eintrag, jetztMs) {
  if (!istObjekt(eintrag) || typeof eintrag.erstelltAm !== "string") return true;
  const erstelltMs = Date.parse(eintrag.erstelltAm);
  if (!Number.isFinite(erstelltMs)) return true;
  return (jetztMs - erstelltMs) > IMPORT_VORSCHAU_TTL_MS;
}

function importVorschauIndexValidieren(roh) {
  if (roh === null || roh === undefined) return { ok: true, eintraege: [], existierte: false };
  if (!istObjekt(roh) || !Array.isArray(roh.eintraege)) {
    return { ok: false, status: 503, code: "STORE_BESCHAEDIGT", fehler: "Vorschauindex ist beschädigt (fail-closed)." };
  }
  const eintraege = [];
  const gesehen = new Set();
  for (const e of roh.eintraege) {
    if (!istObjekt(e) || !importVorschauIdGueltig(e.id) || typeof e.erstelltAm !== "string" || gesehen.has(e.id)) {
      return { ok: false, status: 503, code: "STORE_BESCHAEDIGT", fehler: "Vorschauindex ist beschädigt (fail-closed)." };
    }
    gesehen.add(e.id);
    const bytes = Number.isSafeInteger(e.bytes) && e.bytes >= 0 ? e.bytes : 0;
    eintraege.push({ id: e.id, erstelltAm: e.erstelltAm, bytes });
  }
  return { ok: true, eintraege, existierte: true };
}

async function importVorschauSpeicherLaden(store) {
  const indexRoh = await store.get(ABRECHNUNG_IMPORT_VORSCHAU_INDEX_KEY, { type: "json" });
  const indexErg = importVorschauIndexValidieren(indexRoh);
  if (!indexErg.ok) return indexErg;
  const legacyRoh = await store.get(ABRECHNUNG_IMPORT_VORSCHAU_KEY, { type: "json" });
  if (legacyRoh !== null && legacyRoh !== undefined && !istObjekt(legacyRoh)) {
    return { ok: false, status: 503, code: "STORE_BESCHAEDIGT", fehler: "Vorschauspeicher ist beschädigt (fail-closed)." };
  }
  return {
    ok: true,
    indexRoh,
    indexExistierte: indexErg.existierte,
    indexEintraege: indexErg.eintraege,
    legacyRoh,
    legacyExistierte: legacyRoh !== null && legacyRoh !== undefined,
    legacyMap: istObjekt(legacyRoh) ? legacyRoh : {},
  };
}

async function importVorschauEintragLesen(store, vorschauId) {
  const speicher = await importVorschauSpeicherLaden(store);
  if (!speicher.ok) return speicher;
  if (!importVorschauIdGueltig(vorschauId)) {
    return { ok: true, eintrag: null, einzelExistierte: false, speicher };
  }
  const einzelRoh = await store.get(importVorschauEinzelKey(vorschauId), { type: "json" });
  if (einzelRoh !== null && einzelRoh !== undefined && !istObjekt(einzelRoh)) {
    return { ok: false, status: 503, code: "STORE_BESCHAEDIGT", fehler: "Vorschauspeicher ist beschädigt (fail-closed)." };
  }
  if (istObjekt(einzelRoh)) {
    if (!speicher.indexEintraege.some((e) => e.id === vorschauId)) {
      return { ok: true, eintrag: null, einzelExistierte: false, speicher };
    }
    return { ok: true, eintrag: einzelRoh, einzelExistierte: true, speicher };
  }
  const altEintrag = hasOwn(speicher.legacyMap, vorschauId) ? speicher.legacyMap[vorschauId] : null;
  return {
    ok: true,
    eintrag: istObjekt(altEintrag) ? altEintrag : null,
    einzelExistierte: false,
    speicher,
  };
}

function importVorschauIndexPlanen(speicher, jetztIso, { extraId, extraEintrag, behaltenId = null }) {
  const extraBytes = importVorschauByteGroesse(extraEintrag);
  if (extraBytes > IMPORT_VORSCHAU_MAX_BYTES) {
    return {
      ok: false,
      status: 413,
      code: "ZU_GROSS",
      fehler: "Import-Vorschau überschreitet das zulässige Speicherbudget.",
    };
  }
  const jetztMs = Number.isFinite(Date.parse(jetztIso)) ? Date.parse(jetztIso) : 0;
  const paare = [];
  const gesehen = new Set([extraId]);
  const zuLoeschen = new Set();
  const migrieren = [];

  for (const e of speicher.indexEintraege) {
    if (e.id === extraId) continue;
    if (e.id !== behaltenId && importVorschauIstAbgelaufen(e, jetztMs)) {
      zuLoeschen.add(e.id);
      continue;
    }
    const ts = Number.isFinite(Date.parse(e.erstelltAm)) ? Date.parse(e.erstelltAm) : 0;
    paare.push({ id: e.id, erstelltAm: e.erstelltAm, bytes: e.bytes, ts, ausIndex: true });
    gesehen.add(e.id);
  }

  for (const [k, v] of Object.entries(speicher.legacyMap)) {
    if (!importVorschauIdGueltig(k) || gesehen.has(k)) continue;
    if (!istObjekt(v)) continue;
    if (k !== behaltenId && importVorschauIstAbgelaufen(v, jetztMs)) continue;
    const bytes = importVorschauByteGroesse(v);
    if (bytes > IMPORT_VORSCHAU_MAX_BYTES) continue;
    const ts = typeof v.erstelltAm === "string" && Number.isFinite(Date.parse(v.erstelltAm))
      ? Date.parse(v.erstelltAm)
      : 0;
    paare.push({ id: k, erstelltAm: v.erstelltAm, bytes, ts, ausIndex: false, eintrag: v });
    gesehen.add(k);
  }

  paare.sort((a, b) => a.ts - b.ts);
  const extraTs = typeof extraEintrag.erstelltAm === "string" && Number.isFinite(Date.parse(extraEintrag.erstelltAm))
    ? Date.parse(extraEintrag.erstelltAm)
    : jetztMs;
  paare.push({ id: extraId, erstelltAm: extraEintrag.erstelltAm, bytes: extraBytes, ts: extraTs, ausIndex: false, neu: true });

  while (paare.length > MAX_IMPORT_VORSCHAUEN) {
    const idx = paare.findIndex((x) => x.id !== behaltenId && x.id !== extraId);
    if (idx < 0) break;
    const [verworfen] = paare.splice(idx, 1);
    if (verworfen.ausIndex) zuLoeschen.add(verworfen.id);
  }

  for (const p of paare) {
    if (!p.neu && !p.ausIndex && p.eintrag) {
      migrieren.push([p.id, p.eintrag]);
    }
  }

  const eintraege = paare.map(({ id, erstelltAm, bytes }) => ({ id, erstelltAm, bytes }));
  return {
    ok: true,
    indexObjekt: { v: 1, eintraege },
    migrieren,
    zuLoeschen: [...zuLoeschen],
    legacyLeeren: speicher.legacyExistierte && Object.keys(speicher.legacyMap).length > 0,
  };
}

async function importVorschauenLoeschenNachCommit(store, ids) {
  if (typeof store.delete !== "function" || !Array.isArray(ids) || ids.length === 0) return;
  for (const id of ids) {
    if (!importVorschauIdGueltig(id)) continue;
    try {
      await store.delete(importVorschauEinzelKey(id));
    } catch { /* Best-effort nach erfolgreichem Index-Commit */ }
  }
}

async function rechnungInZustandProjizieren(store, r, modus = "test") {
  return unterRaumsperre(ABRECHNUNG_ZUSTAND_SPERRE, async () => {
    const zuErg = await zustandAusStore(store);
    if (!zuErg.ok) return zuErg;
    const bereitsVorhanden = zuErg.zustand.rechnungen.some((x) => (
      x.id === r.nummer
      || x.rechnungsNummer === r.nummer
      || (typeof r.siegel === "string" && r.siegel && x.siegel === r.siegel)
    ));
    if (bereitsVorhanden) return { ok: true, angelegt: false };
    const mwstCent = Number.isSafeInteger(r.mwstCent)
      ? r.mwstCent
      : (Number.isSafeInteger(r.steuerCent) ? r.steuerCent : undefined);
    const ustSatzProzent = typeof r.ustSatzProzent === "number" && Number.isFinite(r.ustSatzProzent)
      ? r.ustSatzProzent
      : (typeof r.ustSatz === "number" && Number.isFinite(r.ustSatz) ? r.ustSatz : undefined);
    const eintrag = {
      id: r.nummer,
      rechnungsNummer: r.nummer,
      mandantId: r.mandantId,
      ...(typeof r.mandantName === "string" && r.mandantName.trim() ? { mandantName: r.mandantName.trim() } : {}),
      ...(typeof r.raum === "string" && r.raum.trim() ? { raum: r.raum.trim() } : {}),
      ...(typeof r.abrechnungsMonat === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(r.abrechnungsMonat) ? { abrechnungsMonat: r.abrechnungsMonat } : {}),
      vertragId: r.vertragId,
      ausgestelltAm: r.datum,
      ...(r.faellig ? { faelligAm: r.faellig } : {}),
      nettoCent: r.nettoCent,
      ...(mwstCent !== undefined ? { mwstCent } : {}),
      ...(ustSatzProzent !== undefined ? { ustSatzProzent } : {}),
      bruttoCent: r.bruttoCent,
      waehrung: r.waehrung || "EUR",
      ...(Array.isArray(r.positionen) ? { positionen: positionenSicherKopieren(r.positionen) } : {}),
      ...(typeof r.mandatsRef === "string" && r.mandatsRef.trim() ? { mandatsRef: r.mandatsRef.trim() } : {}),
      ...(r.sepaEinzug === true ? { sepaEinzug: true } : {}),
      ...(typeof r.endToEndId === "string" && r.endToEndId.trim() ? { endToEndId: r.endToEndId.trim() } : {}),
      ...(typeof r.siegel === "string" && r.siegel ? { siegel: r.siegel } : {}),
      istEntwurf: modus === "entwurf",
      istTestrechnung: modus === "test",
    };
    const neuZustand = zustandErstellen({
      ...zuErg.zustand,
      rechnungen: [...zuErg.zustand.rechnungen, eintrag],
    });
    await store.setJSON(ABRECHNUNG_ZUSTAND_KEY, neuZustand);
    return { ok: true, angelegt: true };
  });
}

async function rechnungAusZustandZuruecknehmen(store, nummer) {
  if (!nummer) return;
  try {
    await unterRaumsperre(ABRECHNUNG_ZUSTAND_SPERRE, async () => {
      const zuErg = await zustandAusStore(store);
      if (!zuErg.ok) return;
      const rest = zuErg.zustand.rechnungen.filter((x) => x.id !== nummer && x.rechnungsNummer !== nummer);
      if (rest.length === zuErg.zustand.rechnungen.length) return;
      const neuZustand = zustandErstellen({
        ...zuErg.zustand,
        rechnungen: rest,
      });
      await store.setJSON(ABRECHNUNG_ZUSTAND_KEY, neuZustand);
    });
  } catch {
    auditFehlerLoggen("abrechnung", "rollback_fehler", { vorgang: "rechnung_projektion" });
  }
}

/* C-03: Lädt vor der Track-B-Preisberechnung den validierten Preiscache sowie
   den mandantenspezifischen Preis-Override (fail-closed bei Lesefehler;
   statischer Rückfall auf Codepreise bzw. null bei fehlendem Override/Raum). */
async function rechnungenMitMandatUndAbstimmungAnreichern(store, eintraege, zustand, stichtag) {
  const ergebnis = [];
  for (const r of eintraege) {
    if (!istObjekt(r)) continue;
    const mInfo = await mandatRechnungsStatusZusammenfassen(store, {
      raum: typeof r.raum === "string" && r.raum.trim() ? r.raum.trim() : "standard",
      mandantId: String(r.mandantId || ""),
      vertragId: typeof r.vertragId === "string" && r.vertragId.trim() ? r.vertragId.trim() : null,
      mandatsRef: typeof r.mandatsRef === "string" && r.mandatsRef.trim() ? r.mandatsRef.trim() : null,
      rechnungsNummer: typeof r.rechnungsNummer === "string" && r.rechnungsNummer.trim() ? r.rechnungsNummer.trim() : null,
      rechnungId: typeof r.id === "string" && r.id.trim() ? r.id.trim() : null,
      stichtag,
    });
    const saldo = zustand && r.id ? rechnungSaldoBerechnen(zustand, r.id, { stichtag }) : null;
    const hatGegenbuchung = Boolean(saldo && saldo.erstattetCent > 0);
    const wiederholungGesperrt = Boolean(mInfo.vorankuendigungAbstimmungErforderlich || (r.inKlaerung === true));
    let abstimmungStatus = "offen";
    if (saldo) {
      if (saldo.hatVollstorno || saldo.status === "storniert") abstimmungStatus = "storniert";
      else if (wiederholungGesperrt) abstimmungStatus = "unklar_pruefung_vor_wiederholung";
      else if (saldo.status === "ruecklastschrift") abstimmungStatus = "ruecklastschrift_offen";
      else if (hatGegenbuchung && saldo.status !== "bezahlt") abstimmungStatus = "gegenbuchung";
      else if (saldo.status === "bezahlt") abstimmungStatus = "abgestimmt_bezahlt";
      else if (saldo.tageUeberfaellig > 0) abstimmungStatus = "ueberfaellig";
    }
    const abstimmungInfo = saldo
      ? {
          status: abstimmungStatus,
          offenerSaldoCent: saldo.offenerSaldoCent,
          eingegangenCent: saldo.eingegangenCent,
          ruecklastCent: saldo.ruecklastCent,
          erstattetCent: saldo.erstattetCent,
          hatVollstorno: saldo.hatVollstorno === true,
          hatGegenbuchung,
          wiederholungGesperrt,
          faelligAm: typeof r.faelligAm === "string" ? r.faelligAm : null,
          zahlungszielTage: Number.isSafeInteger(r.zahlungszielTage) ? r.zahlungszielTage : null,
        }
      : null;
    ergebnis.push({
      ...r,
      mandatStatusInfo: mInfo,
      ...(abstimmungInfo ? { abstimmungInfo } : {}),
    });
  }
  return ergebnis;
}

async function preisKontextVorBerechnungLaden(store, { raum = "", mandantId = "" } = {}) {
  let cacheErg;
  try {
    cacheErg = await preisCacheAusStoreLaden(store);
  } catch {
    return {
      ok: false,
      status: 503,
      code: "PREISVERWALTUNG_NICHT_VERFUEGBAR",
      fehler: "Preisverwaltung gerade nicht verfügbar (fail-closed).",
    };
  }
  if (cacheErg && cacheErg.ok === false) {
    return {
      ok: false,
      status: 503,
      code: "PREISVERWALTUNG_NICHT_VERFUEGBAR",
      fehler: "Preisverwaltung gerade nicht verfügbar (fail-closed).",
    };
  }
  const raumSauber = typeof raum === "string" ? raum.trim() : "";
  const mandantSauber = mandantId !== undefined && mandantId !== null ? String(mandantId).trim() : "";
  if (!raumSauber || !mandantSauber) {
    return { ok: true, kundenOverride: null };
  }
  const ovErg = await kundenOverrideFuerTarifpruefung(store, {
    raum: raumSauber,
    mandantId: mandantSauber,
  });
  if (!ovErg.ok) {
    return {
      ok: false,
      status: ovErg.status || 503,
      code: ovErg.code || "OVERRIDE_NICHT_LESBAR",
      fehler: "Kundenspezifischer Preis-Override konnte nicht gelesen werden (fail-closed).",
    };
  }
  const kundenOverride = ovErg.vertrag && istObjekt(ovErg.vertrag.aktuell)
    ? ovErg.vertrag.aktuell
    : null;
  return { ok: true, kundenOverride };
}

function preisEingabeMitOverride(preisEingabe, kundenOverride) {
  if (!istObjekt(preisEingabe) || !istObjekt(kundenOverride)) return preisEingabe;
  const kopie = preisEingabe.override === undefined
    ? { ...preisEingabe, override: kundenOverride }
    : { ...preisEingabe };
  if (Array.isArray(preisEingabe.segmente)) {
    kopie.segmente = preisEingabe.segmente.map((seg) => (
      istObjekt(seg) && seg.override === undefined
        ? { ...seg, override: kundenOverride }
        : seg
    ));
  }
  return kopie;
}

/* S3-01: Liest aktive Rabattkonditionen aus `rabatte:zustand` fail-closed.
   Nur `prozentnachlass` auf `anwendungsbereich: "gesamt"` ohne `ersetzen`-Modus
   wird automatisch in `preisEingabe.rabatte` (ziel: "rabattfaehig") gemappt;
   alle übrigen aktiven Konditionen werden transparent in `eintraege` ausgewiesen. */
async function rabattKontextVorBerechnungLaden(store, { raum = "", mandantId = "", stichtag = "" } = {}) {
  const ref = typeof stichtag === "string" && stichtag.trim() ? stichtag.trim() : "";
  const erg = await aktiveRabattKonditionenFuerMandant(store, mandantId, ref, {
    raum: typeof raum === "string" && raum.trim() ? raum.trim() : null,
  });
  if (!erg.ok) {
    return {
      ok: false,
      status: erg.status || 503,
      code: erg.code || "RABATTE_NICHT_LESBAR",
      fehler: erg.fehler || "Rabattverwaltung gerade nicht verfügbar (fail-closed).",
    };
  }
  const rabattePreisEingabe = [];
  const aktionspakete = [];
  const erweiterungen = [];
  const eintraege = [];
  for (const k of erg.konditionen) {
    if (!istObjekt(k)) continue;
    const rawId = typeof k.id === "string" && k.id.trim()
      ? k.id.trim().replace(/[\u0000-\u001F\u007F]/g, "").slice(0, 64) // eslint-disable-line no-control-regex
      : "";
    const gueltigAb = typeof k.gueltigAb === "string" && istIsoDatum(k.gueltigAb) ? k.gueltigAb : null;
    const gueltigBis = typeof k.gueltigBis === "string" && istIsoDatum(k.gueltigBis) ? k.gueltigBis : null;
    const bereich = k.anwendungsbereich === "grundtarif" || k.anwendungsbereich === "paket" ? k.anwendungsbereich : "gesamt";
    const istIndividuellZusatz = k.individuell === true && k.kombinationsModus === "zusaetzlich";
    const istIndividuellErsetzen = k.individuell === true && k.kombinationsModus === "ersetzen";
    let autoProzent = false;
    let hinweis = null;
    if (k.art === "prozentnachlass" && rawId && typeof k.prozent === "number" && Number.isFinite(k.prozent) && k.prozent >= 0 && k.prozent <= 100) {
      if (istIndividuellErsetzen) {
        autoProzent = true;
        rabattePreisEingabe.push({
          id: `rabatt-store:${rawId}`,
          grund: `Einzelvereinbarung (${k.prozent} %, ersetzen, ${bereich})`.slice(0, 160),
          art: "prozent",
          kategorie: "individuell",
          kombinationsModus: "ersetzen",
          bereich,
          dauer: gueltigBis ? "befristet" : "dauerhaft",
          ...(gueltigAb ? { gueltigAb } : {}),
          ...(gueltigBis ? { gueltigBis } : {}),
          ziel: "rabattfaehig",
          prozent: k.prozent,
          quelle: "rabatte:zustand",
        });
      } else if (istIndividuellZusatz && k.prozent > 0) {
        autoProzent = true;
        rabattePreisEingabe.push({
          id: `rabatt-store:${rawId}`,
          grund: `Einzelvereinbarung (${k.prozent} %, zusätzlich, ${bereich})`.slice(0, 160),
          art: "prozent",
          kategorie: "individuell",
          kombinationsModus: "zusaetzlich",
          bereich,
          dauer: gueltigBis ? "befristet" : "dauerhaft",
          ...(gueltigAb ? { gueltigAb } : {}),
          ...(gueltigBis ? { gueltigBis } : {}),
          ziel: "rabattfaehig",
          prozent: k.prozent,
          quelle: "rabatte:zustand",
        });
      } else if (k.prozent > 0) {
        /* Standardrabatte (individuell !== true) konkurrieren im höher-gewinnt-Vergleich (nie kumuliert!). */
        autoProzent = true;
        rabattePreisEingabe.push({
          id: `rabatt-store:${rawId}`,
          grund: `Standard-/Aktionsrabatt (${k.prozent} %, ${bereich})`.slice(0, 160),
          art: "prozent",
          kategorie: "standard",
          kombinationsModus: "standard",
          bereich,
          dauer: gueltigBis ? "befristet" : "dauerhaft",
          ...(gueltigAb ? { gueltigAb } : {}),
          ...(gueltigBis ? { gueltigBis } : {}),
          ziel: "rabattfaehig",
          prozent: k.prozent,
          quelle: "rabatte:zustand",
        });
        if (k.individuell === true) {
          hinweis = "individueller_modus_fehlt_als_standard";
        }
      }
    } else if (k.art === "freimonate" && rawId) {
      const variante = k.freimonateVariante === "laufzeitverlaengerung" ? "laufzeitverlaengerung" : "preisreduzierung";
      if (variante === "preisreduzierung") {
        autoProzent = true;
        rabattePreisEingabe.push({
          id: `rabatt-store:${rawId}`,
          grund: "Freimonat (Preisreduzierung)",
          art: "prozent",
          kategorie: "individuell",
          kombinationsModus: "ersetzen",
          bereich: "gesamt",
          dauer: gueltigBis ? "befristet" : "dauerhaft",
          ...(gueltigAb ? { gueltigAb } : {}),
          ...(gueltigBis ? { gueltigBis } : {}),
          ziel: "rabattfaehig",
          prozent: 100,
          quelle: "rabatte:zustand",
        });
        hinweis = "freimonate_preisreduzierung_eingerechnet";
      } else {
        hinweis = "freimonate_laufzeitverlaengerung_im_kontext";
      }
    } else if (k.art === "aktionspaket") {
      aktionspakete.push({
        id: rawId || null,
        paketId: typeof k.paketId === "string" ? k.paketId : null,
        gueltigAb,
        gueltigBis,
        verdrängtInklusivplatz: false,
      });
      hinweis = "aktionspaket_im_kontext_ausgewiesen";
    } else if (k.art === "erweiterung") {
      erweiterungen.push({
        id: rawId || null,
        zusatzPlaner: Number.isInteger(k.zusatzPlaner) ? k.zusatzPlaner : 0,
        zusatzStandorte: Number.isInteger(k.zusatzStandorte) ? k.zusatzStandorte : 0,
        gueltigAb,
        gueltigBis,
      });
      hinweis = "erweiterung_im_kontext_ausgewiesen";
    } else if (k.art !== "prozentnachlass") {
      hinweis = `${String(k.art || "kondition")}_im_kontext_ausgewiesen`;
    }
    eintraege.push({
      id: rawId || null,
      art: k.art || null,
      ...(typeof k.prozent === "number" ? { prozent: k.prozent } : {}),
      ...(typeof k.anwendungsbereich === "string" ? { anwendungsbereich: k.anwendungsbereich } : {}),
      ...(typeof k.individuell === "boolean" ? { individuell: k.individuell } : {}),
      ...(typeof k.kombinationsModus === "string" ? { kombinationsModus: k.kombinationsModus } : {}),
      ...(typeof k.freimonateVariante === "string" ? { freimonateVariante: k.freimonateVariante } : {}),
      ...(typeof k.startMonat === "string" ? { startMonat: k.startMonat } : {}),
      ...(Number.isInteger(k.anzahlMonate) ? { anzahlMonate: k.anzahlMonate } : {}),
      ...(typeof k.paketId === "string" ? { paketId: k.paketId } : {}),
      ...(Number.isInteger(k.verbleibend) ? { verbleibend: k.verbleibend } : {}),
      ...(Number.isInteger(k.zusatzPlaner) ? { zusatzPlaner: k.zusatzPlaner } : {}),
      ...(Number.isInteger(k.zusatzStandorte) ? { zusatzStandorte: k.zusatzStandorte } : {}),
      gueltigAb,
      gueltigBis,
      automatischEingerechnet: autoProzent,
      ...(hinweis ? { hinweis } : {}),
    });
  }
  return {
    ok: true,
    quelle: erg.quelle || "store",
    aktiveAnzahl: eintraege.length,
    rabattePreisEingabe,
    aktionspakete,
    erweiterungen,
    eintraege,
  };
}

function preisEingabeMitRabatten(preisEingabe, rabattePreisEingabe, stichtag = "") {
  if (!istObjekt(preisEingabe) || !Array.isArray(rabattePreisEingabe) || rabattePreisEingabe.length === 0) {
    return preisEingabe;
  }
  const bestehende = Array.isArray(preisEingabe.rabatte) ? preisEingabe.rabatte : [];
  const bekannteIds = new Set(
    bestehende
      .filter((r) => istObjekt(r) && typeof r.id === "string")
      .map((r) => r.id),
  );
  const neu = rabattePreisEingabe.filter((r) => r && typeof r.id === "string" && !bekannteIds.has(r.id));
  if (neu.length === 0) return preisEingabe;
  const brauchtStichtag = neu.some((r) => Boolean(r.gueltigAb || r.gueltigBis || r.dauer === "befristet"));
  const hatStichtag = preisEingabe.stichtag !== undefined && preisEingabe.stichtag !== null;
  const tagSauber = typeof stichtag === "string" && istIsoDatum(stichtag) ? stichtag : null;
  return {
    ...preisEingabe,
    rabatte: [...bestehende, ...neu],
    ...(!hatStichtag && brauchtStichtag && tagSauber ? { stichtag: tagSauber } : {}),
  };
}

/* S3-02: Wertet Tarifwechsel-Metadaten aus `abrechnung:buchhaltung:zustand`
   (`historie`, Fallback `audit`, dedupliziert über `ereignisId`) gegen die
   vorhandenen Track-B-Verträge aus. Rein lesend; verändert keine Rechnungen. */
function tarifAusTrackBVertragAm(vertrag, stichtag) {
  if (!istObjekt(vertrag)) return null;
  if (Array.isArray(vertrag.versionen) && vertrag.versionen.length > 0) {
    try {
      const stand = vertragStandAm(vertrag, stichtag);
      if (stand && stand.ok === true && istObjekt(stand.version)) {
        return typeof stand.version.tarifId === "string" ? stand.version.tarifId : null;
      }
    } catch { /* fallback */ }
    const letzte = vertrag.versionen[vertrag.versionen.length - 1];
    return istObjekt(letzte) && typeof letzte.tarifId === "string" ? letzte.tarifId : null;
  }
  return ersteTextAngabe(vertrag.tarifId, vertrag.tarif) || null;
}

function tarifwechselHistorieAusZustand(zustand, vertraege = [], stichtag = "") {
  const quellen = [];
  if (zustand && Array.isArray(zustand.historie)) quellen.push(...zustand.historie);
  if (zustand && Array.isArray(zustand.audit)) quellen.push(...zustand.audit);
  const gesehen = new Set();
  const ergebnis = [];
  const tagEff = typeof stichtag === "string" && istIsoDatum(stichtag) ? stichtag : "";
  for (const e of quellen) {
    if (!istObjekt(e)) continue;
    if (e.aktion !== "tarifwechsel_vollzogen" && e.aktion !== "tarifwechsel_zustimmung") continue;
    const key = typeof e.ereignisId === "string" && e.ereignisId
      ? e.ereignisId
      : `${e.aktion}:${e.mandantId || ""}:${e.wirksamAb || ""}:${e.zuTarif || ""}:${e.ausfuehrungsId || ""}`;
    if (gesehen.has(key)) continue;
    gesehen.add(key);
    const mandantId = typeof e.mandantId === "string" ? e.mandantId : "";
    const raum = typeof e.raum === "string" && e.raum.trim() ? e.raum.trim() : null;
    const zuTarif = typeof e.zuTarif === "string" ? e.zuTarif : null;
    const wirksamAb = typeof e.wirksamAb === "string" ? e.wirksamAb : null;
    const trefferVertraege = (Array.isArray(vertraege) ? vertraege : []).filter((v) => (
      istObjekt(v)
      && v.mandantId === mandantId
      && (!raum || !v.raum || v.raum === raum)
    ));
    const istWirksam = Boolean(tagEff && wirksamAb && wirksamAb <= tagEff);
    const aktuellerVertragTarif = trefferVertraege.length > 0
      ? tarifAusTrackBVertragAm(trefferVertraege[trefferVertraege.length - 1], tagEff || wirksamAb || "")
      : null;
    const vertragsSyncOffen = Boolean(
      istWirksam
      && trefferVertraege.length > 0
      && zuTarif
      && aktuellerVertragTarif !== zuTarif,
    );
    ergebnis.push({
      ereignisId: typeof e.ereignisId === "string" ? e.ereignisId : key,
      aktion: e.aktion,
      mandantId,
      raum,
      vonTarif: typeof e.vonTarif === "string" ? e.vonTarif : null,
      zuTarif,
      wirksamAb,
      preisversion: typeof e.preisversion === "string" ? e.preisversion : null,
      datum: typeof e.datum === "string" ? e.datum : (typeof e.zeit === "string" ? e.zeit : null),
      istWirksam,
      ohneTrackBVertrag: trefferVertraege.length === 0,
      aktuellerVertragTarif,
      vertragsSyncOffen,
    });
  }
  ergebnis.sort((a, b) => (
    String(b.wirksamAb || "").localeCompare(String(a.wirksamAb || ""))
    || String(a.mandantId || "").localeCompare(String(b.mandantId || ""))
    || String(a.ereignisId || "").localeCompare(String(b.ereignisId || ""))
  ));
  return ergebnis;
}

function rechnungFuerLaufErstellenUndArchivieren(store, {
  vorlage = {},
  archivierte = new Map(),
  jetztIso,
  betreiberStd: betreiberStdVorab = null,
  erlaubterModus = "test",
}) {
  const { modus: _ignoriertModus, vertragId: _ignoriertVertragId, ...vorlageSauber } = istObjekt(vorlage) ? vorlage : {};
  const zielModusMax = erlaubterModus === "produktiv" ? "produktiv" : "test";
  let projektionKette = Promise.resolve();
  let betreiberStdVersprechen = betreiberStdVorab ? Promise.resolve(betreiberStdVorab) : null;
  const hatExplizitePreisQuelle = vorlageSauber.preisBerechnung !== undefined
    || vorlageSauber.preisEingabe !== undefined
    || vorlageSauber.positionen !== undefined;

  return async (kunde, ctx = {}) => {
    const laufJetztIso = typeof ctx.jetztIso === "string" && ctx.jetztIso
      ? ctx.jetztIso
      : (jetztIso || jetztIsoStandard());
    if (ctx.modus === "produktiv") {
      const laufPruef = pruefeAutoRechnungslaufLive({
        monat: typeof ctx.monat === "string" ? ctx.monat : undefined,
        stichtag: heuteAusIso(laufJetztIso),
      });
      if (zielModusMax !== "produktiv" || !laufPruef.aktiv) {
        return {
          ok: false,
          status: 403,
          code: laufPruef.code === "RUECKWIRKUNG_GESPERRT" ? "RUECKWIRKUNG_GESPERRT" : "LIVE_GESPERRT",
          fehler: laufPruef.code === "RUECKWIRKUNG_GESPERRT"
            ? laufPruef.grund
            : "Produktiver Rechnungslauf (RE-...) ist gesperrt.",
          wiederholbar: false,
        };
      }
    }
    if (!betreiberStdVersprechen) {
      betreiberStdVersprechen = betreiberStandardAusStoreLaden(store);
    }
    const betreiberStd = await betreiberStdVersprechen;
    if (!betreiberStd.ok) {
      betreiberStdVersprechen = null;
      return {
        ok: false,
        status: betreiberStd.status,
        code: betreiberStd.code,
        fehler: betreiberStd.fehler,
        wiederholbar: betreiberStd.status >= 500,
      };
    }
    const betreiberEff = betreiberZusammenfuehren(betreiberStd.betreiber, vorlageSauber.betreiber);
    const kleinunternehmerEff = istObjekt(betreiberEff)
      ? betreiberEff.kleinunternehmer === true
      : betreiberStd.kleinunternehmer === true;

    const kundeRaum = typeof kunde.raum === "string" && kunde.raum.trim()
      ? kunde.raum.trim()
      : (istObjekt(kunde.vertragDaten) && typeof kunde.vertragDaten.raum === "string" ? kunde.vertragDaten.raum.trim() : "");
    const preisKontext = await preisKontextVorBerechnungLaden(store, {
      raum: kundeRaum,
      mandantId: kunde.mandantId,
    });
    if (!preisKontext.ok) {
      return {
        ok: false,
        status: preisKontext.status,
        code: preisKontext.code,
        fehler: preisKontext.fehler,
        wiederholbar: preisKontext.status >= 500,
      };
    }
    const rabattStichtag = typeof ctx.stichtag === "string" && istIsoDatum(ctx.stichtag)
      ? ctx.stichtag
      : (typeof ctx.monat === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(ctx.monat)
        ? ctx.monat
        : heuteAusIso(laufJetztIso));
    const rabattKontext = await rabattKontextVorBerechnungLaden(store, {
      raum: kundeRaum,
      mandantId: kunde.mandantId,
      stichtag: rabattStichtag,
    });
    if (!rabattKontext.ok) {
      return {
        ok: false,
        status: rabattKontext.status,
        code: rabattKontext.code,
        fehler: rabattKontext.fehler,
        wiederholbar: rabattKontext.status >= 500,
      };
    }

    let abgeleitet = null;
    if (!hatExplizitePreisQuelle) {
      abgeleitet = abrechnungsDatenAusVertrag(kunde.vertragDaten, ctx.monat);
      if (!abgeleitet.ok) {
        return {
          ok: false,
          code: abgeleitet.code,
          fehler: abgeleitet.fehler,
          wiederholbar: false,
        };
      }
    }

    if (ctx.vorschau === true) {
      return {
        ok: true,
        vorschau: true,
        art: (abgeleitet && abgeleitet.art) || "monatlich",
        ...(abgeleitet && abgeleitet.leistungszeitraumVon ? { leistungszeitraumVon: abgeleitet.leistungszeitraumVon } : {}),
        ...(abgeleitet && abgeleitet.leistungszeitraumBis ? { leistungszeitraumBis: abgeleitet.leistungszeitraumBis } : {}),
        rabattKontext: {
          aktiveAnzahl: rabattKontext.aktiveAnzahl,
          eintraege: rabattKontext.eintraege,
        },
      };
    }

    const zielModus = zielModusMax === "produktiv" && ctx.modus === "produktiv"
      ? "produktiv"
      : "test";
    const ausstellungsDatumAbgeleitet = typeof ctx.stichtag === "string" && istIsoDatum(ctx.stichtag)
      ? ctx.stichtag
      : heuteAusIso(laufJetztIso);
    const artAbgeleitet = (abgeleitet && abgeleitet.art) || "monatlich";
    const ustSatzStandard = (betreiberStd.kleinunternehmer === true && betreiberStd.steuersatz === 0)
      ? 19
      : betreiberStd.steuersatz;
    const ustSatzAbgeleitet = kleinunternehmerEff ? 0 : ustSatzStandard;
    const zahlungszielAbgeleitet = Number.isSafeInteger(kunde.zahlungszielTage)
      ? kunde.zahlungszielTage
      : betreiberStd.zahlungsziel;

    const { ustSatz: vorlageUstSatz, ...vorlageOhneUndefinedUst } = vorlageSauber;
    const rohPreisEingabe = vorlageOhneUndefinedUst.preisEingabe !== undefined
      ? vorlageOhneUndefinedUst.preisEingabe
      : (abgeleitet ? abgeleitet.preisEingabe : undefined);
    const kannPreisAnreichern = (
      vorlageOhneUndefinedUst.preisBerechnung === undefined
      && vorlageOhneUndefinedUst.positionen === undefined
      && istObjekt(rohPreisEingabe)
    );
    const preisEingabeMitOv = kannPreisAnreichern
      ? preisEingabeMitOverride(rohPreisEingabe, preisKontext.kundenOverride)
      : rohPreisEingabe;
    const preisRabattStichtag = typeof ctx.stichtag === "string" && istIsoDatum(ctx.stichtag)
      ? ctx.stichtag
      : (abgeleitet && istIsoDatum(abgeleitet.leistungszeitraumBis)
        ? abgeleitet.leistungszeitraumBis
        : ausstellungsDatumAbgeleitet);
    const preisEingabeEff = kannPreisAnreichern
      ? preisEingabeMitRabatten(preisEingabeMitOv, rabattKontext.rabattePreisEingabe, preisRabattStichtag)
      : preisEingabeMitOv;
    const rErg = await rechnungErstellen(store, {
      art: artAbgeleitet,
      ausstellungsDatum: ausstellungsDatumAbgeleitet,
      ...(abgeleitet && abgeleitet.leistungszeitraumVon ? { leistungszeitraumVon: abgeleitet.leistungszeitraumVon } : {}),
      ...(abgeleitet && abgeleitet.leistungszeitraumBis ? { leistungszeitraumBis: abgeleitet.leistungszeitraumBis } : {}),
      ustSatz: ustSatzAbgeleitet,
      ...(Number.isSafeInteger(zahlungszielAbgeleitet) ? { zahlungszielTage: zahlungszielAbgeleitet } : {}),
      ...(typeof kunde.strasse === "string" && kunde.strasse ? { strasse: kunde.strasse } : {}),
      ...(typeof kunde.plz === "string" && kunde.plz ? { plz: kunde.plz } : {}),
      ...(typeof kunde.ort === "string" && kunde.ort ? { ort: kunde.ort } : {}),
      ...(typeof kunde.land === "string" && kunde.land ? { land: kunde.land } : {}),
      ...(typeof kunde.empfaengerEmail === "string" && kunde.empfaengerEmail ? { empfaengerEmail: kunde.empfaengerEmail } : {}),
      ...(typeof kunde.leitwegId === "string" && kunde.leitwegId ? { leitwegId: kunde.leitwegId } : {}),
      ...(typeof kunde.mandatsRef === "string" && kunde.mandatsRef ? { mandatsRef: kunde.mandatsRef } : {}),
      ...(kunde.sepaEinzug === true ? { sepaEinzug: true } : {}),
      ...(typeof kunde.endToEndId === "string" && kunde.endToEndId ? { endToEndId: kunde.endToEndId } : {}),
      ...(abgeleitet && abgeleitet.positionen ? { positionen: abgeleitet.positionen } : {}),
      ...vorlageOhneUndefinedUst,
      ...(preisEingabeEff !== undefined && preisEingabeEff !== null ? { preisEingabe: preisEingabeEff } : {}),
      ...(vorlageUstSatz !== undefined && vorlageUstSatz !== null ? { ustSatz: vorlageUstSatz } : {}),
      ...(betreiberEff !== undefined ? { betreiber: betreiberEff } : {}),
      ...(typeof kunde.vertragId === "string" && kunde.vertragId ? { vertragId: kunde.vertragId } : {}),
      ...(typeof kunde.mandantName === "string" && kunde.mandantName ? { mandantName: kunde.mandantName } : {}),
      ...(typeof kunde.mandantAnschrift === "string" && kunde.mandantAnschrift ? { mandantAnschrift: kunde.mandantAnschrift } : {}),
      modus: zielModus,
      mandantId: kunde.mandantId,
      abrechnungsMonat: ctx.monat,
      jetztIso: laufJetztIso,
    });
    if (!rErg.ok || !rErg.rechnung) {
      return {
        ...rErg,
        ok: false,
        code: (rErg && rErg.code) || "RECHNUNG_FEHLER",
        fehler: (rErg && (rErg.nachricht || rErg.fehler)) || "Rechnungserzeugung fehlgeschlagen.",
      };
    }
    const r = rErg.rechnung;
    let dokMeta = rErg.idempotent === true ? await bestehendesArchivKurzMeta(store, r) : null;
    if (!dokMeta) {
      const dokErg = await rechnungDokumenteErzeugenUndArchivieren(store, r, {
        zeit: laufJetztIso,
        istTestrechnung: zielModus !== "produktiv",
      });
      if (!dokErg.ok) {
        return { ok: false, code: dokErg.code, fehler: dokErg.fehler };
      }
      dokMeta = dokumentKurzMeta(dokErg);
    }
    let projErg = { ok: true };
    const rMitRaum = typeof kunde.raum === "string" && kunde.raum.trim() && !r.raum
      ? { ...r, raum: kunde.raum.trim() }
      : r;
    const aufgabe = projektionKette.then(async () => {
      projErg = await rechnungInZustandProjizieren(store, rMitRaum, zielModus);
    });
    projektionKette = aufgabe.catch(() => {});
    await aufgabe;
    if (!projErg.ok) {
      return { ok: false, code: projErg.code, fehler: projErg.fehler };
    }
    if (archivierte instanceof Map) {
      archivierte.set(r.nummer, dokMeta);
      archivierte.set(`${ctx.monat}::${kunde.raum}::${kunde.mandantId}`, dokMeta);
    }
    return { ...rErg, rechnungsNr: r.nummer, dokumente: dokMeta };
  };
}

/**
 * Erzeugt den produktionsgleichen Kunden-/Rechnungs-Adapter für den
 * Hintergrund-Scheduler (`W-R09`). Öffnet keine Compile-Time-Sperren:
 * `rechnungErstellen` weist `modus: "produktiv"` weiterhin fail-closed mit
 * `LIVE_GESPERRT` ab, solange `AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN` `false` ist.
 * @param {any} store
 * @param {{ vorlage?: Record<string, any>, erlaubterModus?: "test"|"produktiv" }} [opt]
 */
export function rechnungslaufAdapterErzeugen(store, { vorlage = {}, erlaubterModus = "test" } = {}) {
  const zielModusMax = erlaubterModus === "produktiv" ? "produktiv" : "test";
  let letzterCacheKey = null;
  let cachedFn = null;
  const kundenLadenFn = (monat, ctx = {}) => laufKundenAusStoreLaden(store, monat, {
    stichtag: ctx && typeof ctx.stichtag === "string" ? ctx.stichtag : "",
  });
  const rechnungErstellenFn = (kunde, ctx = {}) => {
    const cacheKey = typeof ctx.ausfuehrungsId === "string" && ctx.ausfuehrungsId
      ? ctx.ausfuehrungsId
      : null;
    if (!cacheKey || cacheKey !== letzterCacheKey || !cachedFn) {
      letzterCacheKey = cacheKey;
      cachedFn = rechnungFuerLaufErstellenUndArchivieren(store, {
        vorlage,
        archivierte: null,
        erlaubterModus: zielModusMax,
      });
    }
    return cachedFn(kunde, ctx);
  };
  return { kundenLadenFn, rechnungErstellenFn };
}

/**
 * Hook für `server.mjs` (`funktionenLaden()`): bindet den produktionsgleichen
 * Rechnungslauf-Adapter an den Hintergrund-Takt, ohne Livesperren zu öffnen.
 * @param {any} store
 */
export function rechnungslaufAdapterHaken(store) {
  return rechnungslaufAdapterErzeugen(store, { erlaubterModus: "produktiv" });
}

async function archivAlleMandantenSuchen(store, filter = {}) {
  const jahrFilter = filter.jahr !== undefined && filter.jahr !== null && String(filter.jahr).trim()
    ? String(filter.jahr).trim()
    : null;
  const monatFilter = filter.monat !== undefined && filter.monat !== null && String(filter.monat).trim()
    ? String(filter.monat).trim().padStart(2, "0")
    : null;
  const vertragFilter = typeof filter.vertragId === "string" && filter.vertragId.trim() ? filter.vertragId.trim() : null;
  const nummerFilter = typeof filter.rechnungNummer === "string" && filter.rechnungNummer.trim()
    ? filter.rechnungNummer.trim()
    : null;

  const bekanntMandanten = new Set();
  const kErg = await listeAusStore(store, ABRECHNUNG_KUNDEN_KEY);
  if (!kErg.ok) return kErg;
  for (const k of kErg.eintraege) {
    if (istObjekt(k) && typeof k.mandantId === "string" && k.mandantId.trim()) {
      bekanntMandanten.add(k.mandantId.trim());
    }
  }
  const vErg = await listeAusStore(store, ABRECHNUNG_VERTRAEGE_KEY);
  if (!vErg.ok) return vErg;
  for (const v of vErg.eintraege) {
    if (istObjekt(v) && typeof v.mandantId === "string" && v.mandantId.trim()) {
      bekanntMandanten.add(v.mandantId.trim());
    }
  }

  const nachArchId = new Map();
  const aufnehmen = (eintraege) => {
    for (const x of eintraege) {
      if (!istObjekt(x) || typeof x.archId !== "string" || !x.archId) continue;
      if (jahrFilter && x.jahr !== jahrFilter) continue;
      if (monatFilter && x.monat !== monatFilter) continue;
      if (vertragFilter && x.vertragId !== vertragFilter) continue;
      if (nummerFilter && x.rechnungNummer !== nummerFilter) continue;
      nachArchId.set(x.archId, x);
    }
  };

  try {
    if (typeof store.list === "function") {
      const { blobs } = await store.list({ prefix: "recharchidx:" });
      for (const b of Array.isArray(blobs) ? blobs : []) {
        const d = await store.get(b.key, { type: "json" });
        if (d !== null && d !== undefined && !Array.isArray(d)) {
          return { ok: false, status: 503, code: "ABLAGE_LESEFEHLER", fehler: "Archivindex ist beschädigt (fail-closed)." };
        }
        if (Array.isArray(d)) aufnehmen(d);
      }
    } else if (jahrFilter) {
      for (const mandantId of bekanntMandanten) {
        const treffer = await archivSuchen(store, {
          mandantId,
          vertragId: vertragFilter || undefined,
          jahr: jahrFilter,
          monat: monatFilter || undefined,
          rechnungNummer: nummerFilter || undefined,
          nurAktuellste: filter.nurAktuellste === true,
        });
        aufnehmen(treffer);
      }
    }
  } catch {
    return { ok: false, status: 503, code: "ABLAGE_LESEFEHLER", fehler: "Archivindex konnte nicht gelesen werden (fail-closed)." };
  }

  let treffer = [...nachArchId.values()];
  treffer.sort((a, b) => (
    String(a.jahr || "").localeCompare(String(b.jahr || ""))
    || String(a.monat || "").localeCompare(String(b.monat || ""))
    || String(a.rechnungNummer || "").localeCompare(String(b.rechnungNummer || ""))
    || ((Number(a.version) || 0) - (Number(b.version) || 0))
    || String(a.mandantId || "").localeCompare(String(b.mandantId || ""))
  ));
  if (filter.nurAktuellste === true) {
    const letzte = new Map();
    for (const t of treffer) letzte.set(`${t.mandantId}:${t.jahr}:${t.monat}:${t.rechnungNummer}`, t);
    treffer = [...letzte.values()];
  }
  return { ok: true, eintraege: treffer };
}

/** @type {Record<string, (ctx: any) => Promise<any>>} */
const STANDARD_ABRECHNUNG_DEPS = Object.freeze({
  async kpiFn({ store, query, qaRaum, qaMandanten, jetztIso }) {
    const zr = zeitraumAusEingabe(jetztIso, query);
    if (!zr.ok) return zr;
    const vtErg = await listeAusStore(store, ABRECHNUNG_VERTRAEGE_KEY);
    if (!vtErg.ok) return vtErg;
    const zuErg = await kanonischerZustandAusStore(store, { qaRaum });
    if (!zuErg.ok) return zuErg;
    const einzelRaumCache = new Map();
    const vertraege = await qaListeFiltern(store, vtErg.eintraege, qaRaum, qaMandanten, einzelRaumCache);
    const zustand = qaRaum && qaMandanten
      ? await zustandFuerQaFiltern(store, zuErg.zustand, qaRaum, qaMandanten, einzelRaumCache)
      : zuErg.zustand;
    const preisKontext = await preisKontextVorBerechnungLaden(store, {
      raum: typeof query.raum === "string" ? query.raum : "",
      mandantId: typeof query.mandantId === "string" ? query.mandantId : "",
    });
    if (!preisKontext.ok) return preisKontext;
    const rabattMandant = typeof query.mandantId === "string" && query.mandantId.trim()
      ? query.mandantId.trim()
      : "";
    const rabattEintraegeGesamt = [];
    if (rabattMandant) {
      const rErg = await rabattKontextVorBerechnungLaden(store, {
        raum: typeof query.raum === "string" ? query.raum : "",
        mandantId: rabattMandant,
        stichtag: zr.stichtag,
      });
      if (!rErg.ok) return rErg;
      rabattEintraegeGesamt.push(...rErg.eintraege);
    } else {
      const eindeutigeMap = new Map();
      for (const v of vertraege) {
        if (!istObjekt(v) || typeof v.mandantId !== "string" || !v.mandantId.trim()) continue;
        const raumK = typeof v.raum === "string" ? v.raum.trim() : "";
        const mandantK = v.mandantId.trim();
        const key = JSON.stringify([raumK, mandantK]);
        if (!eindeutigeMap.has(key) && eindeutigeMap.size < 50) {
          eindeutigeMap.set(key, [raumK, mandantK]);
        }
      }
      if (eindeutigeMap.size === 0) {
        const pruefErg = await rabattKontextVorBerechnungLaden(store, {
          mandantId: "_check",
          stichtag: zr.stichtag,
        });
        if (!pruefErg.ok) return pruefErg;
      } else {
        const geseheneRabattIds = new Set();
        for (const [raumK, mandantK] of eindeutigeMap.values()) {
          const rErg = await rabattKontextVorBerechnungLaden(store, {
            raum: raumK,
            mandantId: mandantK,
            stichtag: zr.stichtag,
          });
          if (!rErg.ok) return rErg;
          for (const e of rErg.eintraege) {
            const rid = e && typeof e.id === "string" && e.id ? e.id : null;
            if (rid) {
              if (geseheneRabattIds.has(rid)) continue;
              geseheneRabattIds.add(rid);
            }
            rabattEintraegeGesamt.push(e);
          }
        }
      }
    }
    const tarifwechselHistorie = tarifwechselHistorieAusZustand(zustand, vertraege, zr.stichtag);
    const tarifwechselOffenAnzahl = tarifwechselHistorie.filter((t) => t.vertragsSyncOffen === true).length;
    try {
      const kpis = betreiberKpisBerechnen({
        vertraege,
        zustand,
        zeitraumVon: zr.zeitraumVon,
        zeitraumBis: zr.zeitraumBis,
        stichtag: zr.stichtag,
        waehrung: query.waehrung || null,
      });
      return {
        ok: true,
        daten: {
          ...kpis,
          tarifwechselHistorie,
          tarifwechselOffenAnzahl,
          preisKontext: {
            kundenOverrideVorhanden: Boolean(preisKontext.kundenOverride),
          },
          rabattKontext: {
            aktiveAnzahl: rabattEintraegeGesamt.length,
            eintraege: rabattEintraegeGesamt,
          },
        },
      };
    } catch (e) {
      const code = exportFehlerCode(e);
      return {
        ok: false,
        status: 422,
        code: code === "EXPORT_FEHLGESCHLAGEN" ? "KPI_BERECHNUNG_FEHLGESCHLAGEN" : code,
        fehler: exportFehlerText(e, "KPI-Berechnung fehlgeschlagen."),
      };
    }
  },

  async kundenLesenFn({ store, query, qaRaum, qaMandanten }) {
    const erg = await listeAusStore(store, ABRECHNUNG_KUNDEN_KEY);
    if (!erg.ok) return erg;
    let eintraege = await qaListeFiltern(store, erg.eintraege, qaRaum, qaMandanten);
    if (query.mandantId) eintraege = eintraege.filter((e) => istObjekt(e) && e.mandantId === query.mandantId);
    return { ok: true, daten: { eintraege } };
  },

  async kundeFn({ store, daten, sitzung, jetztIso }) {
    const eingabe = istObjekt(daten.kunde) ? daten.kunde : daten;
    const pr = kundeStammdatenPruefen(eingabe);
    if (!pr.ok || !pr.kunde) {
      return {
        ok: false,
        status: 422,
        code: "KUNDE_UNGUELTIG",
        fehler: pr.fehler.join(" ") || "Ungültige Kundendaten.",
      };
    }
    const erg = await listeAusStore(store, ABRECHNUNG_KUNDEN_KEY);
    if (!erg.ok) return erg;
    const bestehend = erg.eintraege.find((e) => istObjekt(e) && e.kundeId === pr.kunde.kundeId) || null;
    let gespeichert = pr.kunde;
    if (bestehend) {
      const altMandant = typeof bestehend.mandantId === "string" ? bestehend.mandantId.trim() : "";
      const neuMandant = typeof pr.kunde.mandantId === "string" ? pr.kunde.mandantId.trim() : "";
      if (altMandant && neuMandant && altMandant !== neuMandant) {
        return {
          ok: false,
          status: 409,
          code: "MANDANT_ZUORDNUNG_KONFLIKT",
          fehler: "Ein bestehender Kunde kann nicht stillschweigend einem anderen Mandanten zugeordnet werden.",
        };
      }
      const unveraenderlich = {};
      for (const feld of UNVERAENDERLICHE_KUNDEN_FELDER) {
        if (hasOwn(bestehend, feld) && bestehend[feld] !== undefined) {
          unveraenderlich[feld] = bestehend[feld];
        }
      }
      const altHistorie = Array.isArray(bestehend.aenderungsHistorie)
        ? bestehend.aenderungsHistorie.filter(istObjekt)
        : [];
      const geaenderteFelder = Object.keys(pr.kunde)
        .filter((k) => (
          k !== "aenderungsHistorie"
          && !hasOwn(unveraenderlich, k)
          && JSON.stringify(bestehend[k]) !== JSON.stringify(pr.kunde[k])
        ))
        .slice(0, 30);
      const historienEintrag = {
        zeit: jetztIso || jetztIsoStandard(),
        aktion: "aktualisiert",
        durch: (sitzung && sitzung.akteur) ? String(sitzung.akteur).slice(0, 80) : "unbekannt",
        felder: geaenderteFelder,
      };
      gespeichert = {
        ...pr.kunde,
        ...(altMandant && !neuMandant ? { mandantId: altMandant } : {}),
        ...unveraenderlich,
        aenderungsHistorie: [...altHistorie, historienEintrag].slice(-MAX_KUNDE_HISTORIE),
      };
    }
    const gefiltert = erg.eintraege.filter((e) => !istObjekt(e) || e.kundeId !== pr.kunde.kundeId);
    await store.setJSON(ABRECHNUNG_KUNDEN_KEY, [...gefiltert, gespeichert]);
    return { ok: true, status: bestehend ? 200 : 201, daten: { eintrag: gespeichert } };
  },

  async vertraegeLesenFn({ store, query, qaRaum, qaMandanten, jetztIso }) {
    const erg = await listeAusStore(store, ABRECHNUNG_VERTRAEGE_KEY);
    if (!erg.ok) return erg;
    const zuErg = await zustandAusStore(store);
    if (!zuErg.ok) return zuErg;
    const einzelRaumCache = new Map();
    let eintraege = await qaListeFiltern(store, erg.eintraege, qaRaum, qaMandanten, einzelRaumCache);
    if (query.mandantId) eintraege = eintraege.filter((e) => istObjekt(e) && e.mandantId === query.mandantId);
    const zustandGefiltert = qaRaum && qaMandanten
      ? await zustandFuerQaFiltern(store, zuErg.zustand, qaRaum, qaMandanten, einzelRaumCache)
      : zuErg.zustand;
    const stichtag = heuteAusIso(jetztIso || jetztIsoStandard());
    let tarifwechselHistorie = tarifwechselHistorieAusZustand(zustandGefiltert, eintraege, stichtag);
    if (query.mandantId) {
      tarifwechselHistorie = tarifwechselHistorie.filter((t) => t.mandantId === query.mandantId);
    }
    const mitHinweisen = eintraege.map((v) => {
      if (!istObjekt(v)) return v;
      const treffer = tarifwechselHistorie.find((t) => (
        t.mandantId === v.mandantId
        && (!t.raum || !v.raum || t.raum === v.raum)
      ));
      return treffer ? { ...v, tarifwechselHinweis: treffer } : v;
    });
    return { ok: true, daten: { eintraege: mitHinweisen, tarifwechselHistorie } };
  },

  async vertragFn({ store, aktion, daten, sitzung, jetztIso }) {
    const erg = await listeAusStore(store, ABRECHNUNG_VERTRAEGE_KEY);
    if (!erg.ok) return erg;
    if (aktion === "aendern" || aktion === "aenderung") {
      const vertragsId = typeof daten.vertragsId === "string" ? daten.vertragsId : "";
      const idx = erg.eintraege.findIndex((e) => istObjekt(e) && e.vertragsId === vertragsId);
      if (idx < 0) return { ok: false, status: 404, code: "NICHT_GEFUNDEN", fehler: "Vertrag nicht gefunden." };
      const bestVertrag = erg.eintraege[idx];
      const preisKontextAend = await preisKontextVorBerechnungLaden(store, {
        raum: typeof bestVertrag.raum === "string" ? bestVertrag.raum : "",
        mandantId: typeof bestVertrag.mandantId === "string" ? bestVertrag.mandantId : "",
      });
      if (!preisKontextAend.ok) return preisKontextAend;
      const rabattKontextAend = await rabattKontextVorBerechnungLaden(store, {
        raum: typeof bestVertrag.raum === "string" ? bestVertrag.raum : "",
        mandantId: typeof bestVertrag.mandantId === "string" ? bestVertrag.mandantId : "",
        stichtag: heuteAusIso(jetztIso),
      });
      if (!rabattKontextAend.ok) return rabattKontextAend;
      const aendErg = vertragsAenderungPlanen(bestVertrag, {
        ...(istObjekt(daten.aenderung) ? daten.aenderung : daten),
        durch: sitzung.akteur,
        erstelltAm: jetztIso,
      });
      if (!aendErg.ok) {
        const code = typeof aendErg.code === "string" ? aendErg.code : "VERTRAG_AENDERUNG_UNGUELTIG";
        return { ok: false, status: fehlerStatusFuerCode(code, aendErg.status || 422), code, fehler: aendErg.fehler || aendErg.grund || "Vertragsänderung abgewiesen." };
      }
      const neu = [...erg.eintraege];
      neu[idx] = aendErg.lebenszyklus;
      await store.setJSON(ABRECHNUNG_VERTRAEGE_KEY, neu);
      return {
        ok: true,
        status: 200,
        daten: {
          eintrag: aendErg.lebenszyklus,
          preisKontext: { kundenOverrideVorhanden: Boolean(preisKontextAend.kundenOverride) },
          rabattKontext: { aktiveAnzahl: rabattKontextAend.aktiveAnzahl, eintraege: rabattKontextAend.eintraege },
        },
      };
    }
    const vEingabe = istObjekt(daten.vertrag) ? daten.vertrag : daten;
    const preisKontextNeu = await preisKontextVorBerechnungLaden(store, {
      raum: typeof vEingabe.raum === "string" ? vEingabe.raum : "",
      mandantId: vEingabe.mandantId !== undefined && vEingabe.mandantId !== null ? String(vEingabe.mandantId) : "",
    });
    if (!preisKontextNeu.ok) return preisKontextNeu;
    const rabattKontextNeu = await rabattKontextVorBerechnungLaden(store, {
      raum: typeof vEingabe.raum === "string" ? vEingabe.raum : "",
      mandantId: vEingabe.mandantId !== undefined && vEingabe.mandantId !== null ? String(vEingabe.mandantId) : "",
      stichtag: typeof vEingabe.gueltigAb === "string" && istIsoDatum(vEingabe.gueltigAb) ? vEingabe.gueltigAb : heuteAusIso(jetztIso),
    });
    if (!rabattKontextNeu.ok) return rabattKontextNeu;
    const rawKundenId = vEingabe.kundenId !== undefined ? vEingabe.kundenId : vEingabe.kundeId;
    if (rawKundenId !== undefined && rawKundenId !== null && rawKundenId !== "") {
      const kundenId = typeof rawKundenId === "string" ? rawKundenId.trim() : "";
      if (!kundenId) {
        return {
          ok: false,
          status: 422,
          code: "KUNDE_UNBEKANNT",
          fehler: "Die angegebene kundenId ist ungültig oder im Kundenstamm nicht vorhanden.",
        };
      }
      const kErg = await listeAusStore(store, ABRECHNUNG_KUNDEN_KEY);
      if (!kErg.ok) return kErg;
      const mandantFilter = typeof vEingabe.mandantId === "string" ? vEingabe.mandantId.trim() : "";
      const vorhanden = kErg.eintraege.some((e) => (
        istObjekt(e)
        && (e.kundeId === kundenId || e.kundenId === kundenId || e.kundenNummer === kundenId)
        && (!mandantFilter || e.mandantId === mandantFilter)
      ));
      if (!vorhanden) {
        return {
          ok: false,
          status: 422,
          code: "KUNDE_UNBEKANNT",
          fehler: "Die angegebene kundenId ist im Kundenstamm nicht vorhanden.",
        };
      }
    }
    const angelegt = vertragsLebenszyklusAnlegen({
      ...vEingabe,
      durch: sitzung.akteur,
      erstelltAm: jetztIso,
    });
    if (!angelegt.ok) {
      const code = typeof angelegt.code === "string" ? angelegt.code : "VERTRAG_UNGUELTIG";
      return { ok: false, status: fehlerStatusFuerCode(code, angelegt.status || 422), code, fehler: angelegt.fehler || angelegt.grund || "Vertragsdaten ungültig." };
    }
    const neuVertrag = angelegt.lebenszyklus;
    if (neuVertrag.vertragsId && erg.eintraege.some((e) => istObjekt(e) && e.vertragsId === neuVertrag.vertragsId)) {
      return {
        ok: false,
        status: 409,
        code: "VERTRAG_VORHANDEN",
        fehler: "Ein Vertrag mit dieser vertragsId existiert bereits (kein Überschreiben).",
      };
    }
    if (neuVertrag.versionen?.[0]?.phase?.modus === "pilot" && erg.eintraege.some((e) => (
      istObjekt(e)
      && e.raum === neuVertrag.raum
      && e.mandantId === neuVertrag.mandantId
      && Array.isArray(e.versionen)
      && e.versionen.some((v) => istObjekt(v) && istObjekt(v.phase) && v.phase.modus === "pilot")
    ))) {
      return {
        ok: false,
        status: 409,
        code: "PILOT_BEREITS_AKTIVIERT",
        fehler: "Für diesen Betrieb existiert bereits eine aktive oder beanspruchte 60-Tage-Pilotphase.",
      };
    }
    await store.setJSON(ABRECHNUNG_VERTRAEGE_KEY, [...erg.eintraege, neuVertrag]);
    return {
      ok: true,
      status: 201,
      daten: {
        eintrag: neuVertrag,
        preisKontext: { kundenOverrideVorhanden: Boolean(preisKontextNeu.kundenOverride) },
        rabattKontext: { aktiveAnzahl: rabattKontextNeu.aktiveAnzahl, eintraege: rabattKontextNeu.eintraege },
      },
    };
  },

  async angeboteLesenFn({ store, query, qaRaum, qaMandanten }) {
    const erg = await listeAusStore(store, ABRECHNUNG_ANGEBOTE_KEY);
    if (!erg.ok) return erg;
    let eintraege = await qaListeFiltern(store, erg.eintraege, qaRaum, qaMandanten);
    if (query.mandantId) eintraege = eintraege.filter((e) => istObjekt(e) && e.mandantId === query.mandantId);
    /* W-R19: Explizites read-only Server-Flag (fail-closed false; öffnet keine kommerzielle Sperre). */
    return { ok: true, daten: { eintraege, umwandlungFreigegeben: false } };
  },

  async angebotFn({ store, aktion, daten, sitzung, jetztIso }) {
    const erg = await listeAusStore(store, ABRECHNUNG_ANGEBOTE_KEY);
    if (!erg.ok) return erg;
    if (aktion === "version" || aktion === "status" || aktion === "uebernehmen") {
      const angebotId = typeof daten.angebotId === "string" ? daten.angebotId : "";
      const idx = erg.eintraege.findIndex((e) => istObjekt(e) && e.angebotId === angebotId);
      if (idx < 0) return { ok: false, status: 404, code: "NICHT_GEFUNDEN", fehler: "Angebot nicht gefunden." };
      const aktuell = erg.eintraege[idx];
      const preisKontextAng = await preisKontextVorBerechnungLaden(store, {
        raum: typeof aktuell.raum === "string" ? aktuell.raum : "",
        mandantId: typeof aktuell.mandantId === "string" ? aktuell.mandantId : "",
      });
      if (!preisKontextAng.ok) return preisKontextAng;
      const rabattKontextAng = await rabattKontextVorBerechnungLaden(store, {
        raum: typeof aktuell.raum === "string" ? aktuell.raum : "",
        mandantId: typeof aktuell.mandantId === "string" ? aktuell.mandantId : "",
        stichtag: heuteAusIso(jetztIso),
      });
      if (!rabattKontextAng.ok) return rabattKontextAng;
      let vertraegeExistierte = false;
      let vertraegeAlt = null;
      let res;
      if (aktion === "version") {
        res = angebotVersionErstellen(aktuell, istObjekt(daten.aenderung) ? daten.aenderung : daten);
      } else if (aktion === "status") {
        res = angebotStatusWechseln(aktuell, {
          ...(istObjekt(daten.wechsel) ? daten.wechsel : daten),
          durch: sitzung.akteur,
          am: heuteAusIso(jetztIso),
        });
      } else {
        /* W-R19 Idempotenz: bestehende Verträge VOR angebotInVertragUebernehmen laden
           und niemals ungeprüft aus dem Client-Rumpf übernehmen. */
        const vtRoh = await store.get(ABRECHNUNG_VERTRAEGE_KEY, { type: "json" });
        if (vtRoh !== null && vtRoh !== undefined && !Array.isArray(vtRoh)) {
          return { ok: false, status: 503, code: "STORE_BESCHAEDIGT", fehler: "Abrechnungsliste ist beschädigt (fail-closed)." };
        }
        vertraegeExistierte = vtRoh !== null && vtRoh !== undefined;
        vertraegeAlt = Array.isArray(vtRoh) ? vtRoh : [];
        res = angebotInVertragUebernehmen(aktuell, {
          ...(istObjekt(daten.optionen) ? daten.optionen : daten),
          bestehendeVertraege: vertraegeAlt,
          durch: sitzung.akteur,
          erstelltAm: jetztIso,
        });
      }
      if (!res.ok) {
        const code = typeof res.code === "string" ? res.code : "ANGEBOT_FEHLER";
        return { ok: false, status: fehlerStatusFuerCode(code, res.status || 422), code, fehler: res.fehler || "Angebotsaktion abgewiesen." };
      }
      const neuerVertrag = res.vertrag || res.lebenszyklus || null;
      if (aktion === "uebernehmen" && (res.idempotent === true || res.wiederholung === true)) {
        return {
          ok: true,
          status: 200,
          daten: {
            angebot: res.angebot,
            ...(neuerVertrag ? { vertrag: neuerVertrag } : {}),
            idempotent: true,
            wiederholung: true,
          },
        };
      }
      const neu = [...erg.eintraege];
      neu[idx] = res.angebot;
      if (aktion === "uebernehmen" && neuerVertrag) {
        let angeboteCommitOk = false;
        let vertraegeCommitOk = false;
        try {
          await store.setJSON(ABRECHNUNG_ANGEBOTE_KEY, neu);
          angeboteCommitOk = true;
          await store.setJSON(ABRECHNUNG_VERTRAEGE_KEY, [...(vertraegeAlt || []), neuerVertrag]);
          vertraegeCommitOk = true;
        } catch {
          let rollbackOk = true;
          if (vertraegeCommitOk) {
            try {
              await snapshotZuruecksetzen(store, ABRECHNUNG_VERTRAEGE_KEY, vertraegeExistierte, vertraegeAlt || []);
            } catch {
              rollbackOk = false;
            }
          }
          if (angeboteCommitOk) {
            try {
              await snapshotZuruecksetzen(store, ABRECHNUNG_ANGEBOTE_KEY, true, erg.eintraege);
            } catch {
              rollbackOk = false;
            }
          }
          return {
            ok: false,
            status: 503,
            code: rollbackOk ? "ANGEBOT_UEBERNAHME_SPEICHERFEHLER" : "ANGEBOT_UEBERNAHME_ROLLBACK_FEHLER",
            fehler: rollbackOk
              ? "Vertragsübernahme fehlgeschlagen; vorheriger Stand wurde vollständig wiederhergestellt."
              : "Vertragsübernahme und automatisches Zurücksetzen sind fehlgeschlagen (manuelle Prüfung erforderlich).",
          };
        }
      } else {
        await store.setJSON(ABRECHNUNG_ANGEBOTE_KEY, neu);
      }
      return {
        ok: true,
        status: 200,
        daten: {
          ...(neuerVertrag ? { angebot: res.angebot, vertrag: neuerVertrag } : { angebot: res.angebot }),
          preisKontext: { kundenOverrideVorhanden: Boolean(preisKontextAng.kundenOverride) },
          rabattKontext: { aktiveAnzahl: rabattKontextAng.aktiveAnzahl, eintraege: rabattKontextAng.eintraege },
        },
      };
    }
    const aEingabe = istObjekt(daten.angebot) ? daten.angebot : daten;
    const preisKontextAngNeu = await preisKontextVorBerechnungLaden(store, {
      raum: typeof aEingabe.raum === "string" ? aEingabe.raum : "",
      mandantId: aEingabe.mandantId !== undefined && aEingabe.mandantId !== null ? String(aEingabe.mandantId) : "",
    });
    if (!preisKontextAngNeu.ok) return preisKontextAngNeu;
    const rabattKontextAngNeu = await rabattKontextVorBerechnungLaden(store, {
      raum: typeof aEingabe.raum === "string" ? aEingabe.raum : "",
      mandantId: aEingabe.mandantId !== undefined && aEingabe.mandantId !== null ? String(aEingabe.mandantId) : "",
      stichtag: heuteAusIso(jetztIso),
    });
    if (!rabattKontextAngNeu.ok) return rabattKontextAngNeu;
    const angelegt = angebotAnlegen(aEingabe);
    if (!angelegt.ok) {
      const code = typeof angelegt.code === "string" ? angelegt.code : "ANGEBOT_UNGUELTIG";
      return { ok: false, status: fehlerStatusFuerCode(code, angelegt.status || 422), code, fehler: angelegt.fehler || "Angebotsdaten ungültig." };
    }
    const rest = erg.eintraege.filter((e) => !istObjekt(e) || e.angebotId !== angelegt.angebot.angebotId);
    await store.setJSON(ABRECHNUNG_ANGEBOTE_KEY, [...rest, angelegt.angebot]);
    return {
      ok: true,
      status: 201,
      daten: {
        eintrag: angelegt.angebot,
        preisKontext: { kundenOverrideVorhanden: Boolean(preisKontextAngNeu.kundenOverride) },
        rabattKontext: { aktiveAnzahl: rabattKontextAngNeu.aktiveAnzahl, eintraege: rabattKontextAngNeu.eintraege },
      },
    };
  },

  async rechnungenLesenFn({ store, query, qaRaum, qaMandanten, jetztIso }) {
    if (query.nummer) {
      const einzel = await rechnungLesen(store, query.nummer);
      if (!einzel || einzel.ok !== true || !einzel.rechnung) {
        const code = einzel && typeof einzel.code === "string" ? einzel.code : "NICHT_GEFUNDEN";
        const msg = (einzel && (einzel.nachricht || einzel.fehler)) || "Rechnung nicht gefunden.";
        const istNichtGefunden = /nicht gefunden/i.test(String(msg));
        if (istNichtGefunden && (query.format === undefined || query.format === "")) {
          const kanErg = await kanonischerZustandAusStore(store, { qaRaum });
          if (!kanErg.ok) return kanErg;
          const kanZustand = qaRaum && qaMandanten
            ? await zustandFuerQaFiltern(store, kanErg.zustand, qaRaum, qaMandanten)
            : kanErg.zustand;
          const nrSuch = String(query.nummer).trim().toLowerCase();
          const bestandTreffer = kanZustand.rechnungen.find((x) => (
            String(x.rechnungsNummer || "").trim().toLowerCase() === nrSuch
            || String(x.id || "").trim().toLowerCase() === nrSuch
          ));
          if (bestandTreffer) {
            return { ok: true, daten: { eintrag: bestandTreffer } };
          }
        }
        const status = istNichtGefunden ? 404 : fehlerStatusFuerCode(code);
        return { ok: false, status, code, fehler: msg };
      }
      const rechnung = einzel.rechnung;
      if (qaRaum && qaMandanten) {
        const einzelRaum = await qaMandantEinzelRaumPruefen(store, qaRaum, qaMandanten, rechnung.mandantId);
        const erlaubt = einzelRaum && eintragPasstZuRaum(rechnung, qaRaum, String(rechnung.mandantId || "").trim(), true);
        if (!erlaubt) {
          return { ok: false, status: 403, code: "KEINE_BERECHTIGUNG", fehler: "Zugriff außerhalb des zugewiesenen Einzel-QA-Raums ist gesperrt." };
        }
      }
      if (query.format !== undefined && query.format !== "") {
        const formatNorm = String(query.format).trim().toLowerCase();
        if (formatNorm !== "pdf" && formatNorm !== "xrechnung") {
          return { ok: false, status: 422, code: "FORMAT_UNGUELTIG", fehler: "Erlaubte Formate: pdf, xrechnung." };
        }
        const { jahr, monat } = rechnungZeitraumTeile(rechnung);
        const treffer = await archivSuchen(store, {
          mandantId: rechnung.mandantId,
          jahr,
          monat,
          rechnungNummer: rechnung.nummer,
          nurAktuellste: true,
        });
        if (treffer.length > 0) {
          const arch = await archivEinzelLaden(store, {
            mandantId: rechnung.mandantId,
            archId: treffer[treffer.length - 1].archId,
          });
          if (!arch.ok) {
            const code = typeof arch.code === "string" ? arch.code : "ARCHIV_FEHLER";
            return { ok: false, status: fehlerStatusFuerCode(code), code, fehler: arch.fehler || "Archivdokument nicht lesbar." };
          }
          if (formatNorm === "pdf") {
            return binaerDokumentAntwort({
              metadaten: arch.metadaten,
              dateiname: `${arch.metadaten.dateinameBasis}.pdf`,
              mime: "application/pdf",
              datenBuf: Buffer.from(arch.pdf),
              sha256: arch.metadaten.pdfSha256,
              quelle: "archiv",
              konformitaetsHinweis: KONFORMITAETS_HINWEIS,
            });
          }
          if (arch.xml !== null) {
            return binaerDokumentAntwort({
              metadaten: arch.metadaten,
              dateiname: `${arch.metadaten.dateinameBasis}.xml`,
              mime: "application/xml; charset=utf-8",
              datenBuf: Buffer.from(arch.xml, "utf8"),
              sha256: arch.metadaten.xmlSha256,
              quelle: "archiv",
              konformitaetsHinweis: KONFORMITAETS_HINWEIS,
            });
          }
        }
        const gen = rechnungDokumenteErzeugenUndPruefen(rechnung, { istTestrechnung: rechnung.modus !== "produktiv" });
        if (!gen.ok) return gen;
        const metaOnDemand = {
          rechnungNummer: rechnung.nummer,
          mandantId: rechnung.mandantId,
          vertragId: rechnung.vertragId,
          jahr,
          monat,
          istTestrechnung: gen.dokRechnung.istTestrechnung,
        };
        if (formatNorm === "pdf") {
          return binaerDokumentAntwort({
            metadaten: metaOnDemand,
            dateiname: `${rechnung.nummer}.pdf`,
            mime: "application/pdf",
            datenBuf: Buffer.from(gen.pdfErg.pdf),
            sha256: gen.pdfErg.sha256,
            quelle: "on_demand",
            konformitaetsHinweis: gen.konformitaetsHinweis,
          });
        }
        return binaerDokumentAntwort({
          metadaten: metaOnDemand,
          dateiname: `${rechnung.nummer}.xml`,
          mime: "application/xml; charset=utf-8",
          datenBuf: Buffer.from(gen.xmlErg.xml, "utf8"),
          sha256: gen.xmlErg.sha256,
          quelle: "on_demand",
          konformitaetsHinweis: gen.konformitaetsHinweis,
        });
      }
      return { ok: true, daten: { eintrag: rechnung } };
    }
    const zuErg = await kanonischerZustandAusStore(store, { qaRaum });
    if (!zuErg.ok) return zuErg;
    const einzelRaumCache = new Map();
    const zustandGefiltert = qaRaum && qaMandanten
      ? await zustandFuerQaFiltern(store, zuErg.zustand, qaRaum, qaMandanten, einzelRaumCache)
      : zuErg.zustand;
    const mandantFilter = typeof query.mandantId === "string" && query.mandantId.trim()
      ? query.mandantId.trim()
      : "";
    const zustand = mandantFilter
      ? {
          ...zustandGefiltert,
          rechnungen: zustandGefiltert.rechnungen.filter((r) => String(r.mandantId || "").trim() === mandantFilter),
        }
      : zustandGefiltert;
    const pruefeSiegelRoh = query.pruefeSiegel === undefined || query.pruefeSiegel === null
      ? ""
      : String(query.pruefeSiegel).trim().toLowerCase();
    if (pruefeSiegelRoh && pruefeSiegelRoh !== "0" && pruefeSiegelRoh !== "false" && pruefeSiegelRoh !== "1" && pruefeSiegelRoh !== "true") {
      return { ok: false, status: 422, code: "EINGABE_UNGUELTIG", fehler: "Erlaubte Werte für pruefeSiegel: 0, 1, false, true." };
    }
    const RECHNUNGEN_SIEGEL_PRUEF_LIMIT = 50;
    const sollSiegelPruefen = pruefeSiegelRoh === "1" || pruefeSiegelRoh === "true";
    const stichtagJetzt = heuteAusIso(jetztIso || jetztIsoStandard());
    if (!sollSiegelPruefen) {
      const basisListe = zustand.rechnungen.map((r) => ({
        ...r,
        siegelStatus: r.quelle === "bestand" ? "altbestand" : "unprueft_liste",
      }));
      const eintraegeAngereichert = await rechnungenMitMandatUndAbstimmungAnreichern(store, basisListe, zuErg.zustand, stichtagJetzt);
      return {
        ok: true,
        daten: {
          eintraege: eintraegeAngereichert,
          siegelPruefung: {
            geprueft: false,
            limit: RECHNUNGEN_SIEGEL_PRUEF_LIMIT,
            status: "unprueft_liste",
          },
        },
      };
    }
    const rohOffsetA = query.siegelOffset === undefined || query.siegelOffset === null ? "" : String(query.siegelOffset).trim();
    const rohOffsetB = query.offset === undefined || query.offset === null ? "" : String(query.offset).trim();
    if (rohOffsetA && rohOffsetB && rohOffsetA !== rohOffsetB) {
      return { ok: false, status: 422, code: "EINGABE_UNGUELTIG", fehler: "Widersprüchliche Werte für siegelOffset und offset." };
    }
    const rohOffset = rohOffsetA || rohOffsetB;
    let siegelOffset = 0;
    if (rohOffset) {
      if (!/^\d+$/.test(rohOffset)) {
        return { ok: false, status: 422, code: "EINGABE_UNGUELTIG", fehler: "offset/siegelOffset muss eine nicht-negative Ganzzahl sein." };
      }
      const parsed = Number.parseInt(rohOffset, 10);
      if (!Number.isSafeInteger(parsed) || parsed < 0) {
        return { ok: false, status: 422, code: "EINGABE_UNGUELTIG", fehler: "offset/siegelOffset ist außerhalb des gültigen Bereichs." };
      }
      siegelOffset = parsed;
    }
    const rohLimitA = query.siegelLimit === undefined || query.siegelLimit === null ? "" : String(query.siegelLimit).trim();
    const rohLimitB = query.limit === undefined || query.limit === null ? "" : String(query.limit).trim();
    if (rohLimitA && rohLimitB && rohLimitA !== rohLimitB) {
      return { ok: false, status: 422, code: "EINGABE_UNGUELTIG", fehler: "Widersprüchliche Werte für siegelLimit und limit." };
    }
    const rohLimit = rohLimitA || rohLimitB;
    let siegelLimit = RECHNUNGEN_SIEGEL_PRUEF_LIMIT;
    if (rohLimit) {
      if (!/^\d+$/.test(rohLimit)) {
        return { ok: false, status: 422, code: "EINGABE_UNGUELTIG", fehler: "limit/siegelLimit muss eine Ganzzahl zwischen 1 und 50 sein." };
      }
      const parsed = Number.parseInt(rohLimit, 10);
      if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > RECHNUNGEN_SIEGEL_PRUEF_LIMIT) {
        return { ok: false, status: 422, code: "EINGABE_UNGUELTIG", fehler: "limit/siegelLimit muss zwischen 1 und 50 liegen." };
      }
      siegelLimit = parsed;
    }
    const gesamt = zustand.rechnungen.length;
    const eintraege = [];
    let anzahlGeprueft = 0;
    let geprueftBis = Math.min(siegelOffset, gesamt);
    let limitErreicht = false;
    let gueltig = 0;
    let ungueltig = 0;
    let nichtGefunden = 0;
    let fehler = 0;
    let nichtGeprueftLimit = 0;
    for (let i = 0; i < gesamt; i += 1) {
      const r = zustand.rechnungen[i];
      if (i < siegelOffset) {
        eintraege.push({ ...r, siegelStatus: "unprueft_liste" });
        continue;
      }
      if (r.quelle === "bestand" && !r.siegel) {
        eintraege.push({ ...r, siegelStatus: "altbestand" });
        if (!limitErreicht) geprueftBis = i + 1;
        continue;
      }
      if (anzahlGeprueft >= siegelLimit) {
        limitErreicht = true;
        nichtGeprueftLimit += 1;
        eintraege.push({ ...r, siegelStatus: "nicht_geprueft_limit" });
        continue;
      }
      anzahlGeprueft += 1;
      geprueftBis = i + 1;
      const nummer = r.rechnungsNummer || r.id;
      if (qaRaum && qaMandanten) {
        const erlaubtVorab = await qaMandantEinzelRaumPruefen(store, qaRaum, qaMandanten, r.mandantId, einzelRaumCache);
        if (!erlaubtVorab) {
          return { ok: false, status: 403, code: "KEINE_BERECHTIGUNG", fehler: "Zugriff außerhalb des zugewiesenen Einzel-QA-Raums ist gesperrt." };
        }
      }
      const einzel = await rechnungLesen(store, nummer);
      if (qaRaum && qaMandanten && einzel && einzel.ok === true && einzel.rechnung) {
        const einzelRaum = await qaMandantEinzelRaumPruefen(store, qaRaum, qaMandanten, einzel.rechnung.mandantId, einzelRaumCache);
        const selbeMandant = String(einzel.rechnung.mandantId || "").trim() === String(r.mandantId || "").trim();
        if (!einzelRaum || !selbeMandant || !eintragPasstZuRaum(einzel.rechnung, qaRaum, String(einzel.rechnung.mandantId || "").trim(), true)) {
          return { ok: false, status: 403, code: "KEINE_BERECHTIGUNG", fehler: "Zugriff außerhalb des zugewiesenen Einzel-QA-Raums ist gesperrt." };
        }
      }
      if (einzel && einzel.ok === true && einzel.rechnung) {
        const siegelDrift = typeof r.siegel === "string" && r.siegel && einzel.rechnung.siegel !== r.siegel;
        if (siegelDrift) {
          ungueltig += 1;
          eintraege.push({ ...r, siegelStatus: "ungueltig" });
        } else {
          gueltig += 1;
          eintraege.push({ ...r, siegelStatus: "gueltig" });
        }
      } else if (einzel && einzel.code === "SIEGEL_UNGUELTIG") {
        ungueltig += 1;
        eintraege.push({ ...r, siegelStatus: "ungueltig" });
      } else if (/nicht gefunden/i.test(String((einzel && (einzel.nachricht || einzel.fehler)) || ""))) {
        nichtGefunden += 1;
        eintraege.push({ ...r, siegelStatus: "nicht_gefunden" });
      } else {
        fehler += 1;
        eintraege.push({ ...r, siegelStatus: "fehler" });
      }
    }
    const hatWeitere = geprueftBis < gesamt;
    const vollstaendig = siegelOffset === 0 && !hatWeitere;
    const eintraegeAngereichert = await rechnungenMitMandatUndAbstimmungAnreichern(store, eintraege, zuErg.zustand, stichtagJetzt);
    return {
      ok: true,
      daten: {
        eintraege: eintraegeAngereichert,
        siegelPruefung: {
          geprueft: true,
          offset: siegelOffset,
          limit: siegelLimit,
          gesamt,
          geprueftBis,
          naechsterOffset: hatWeitere ? geprueftBis : null,
          hatWeitere,
          anzahlGeprueft,
          gueltig,
          ungueltig,
          nichtGefunden,
          fehler,
          nichtGeprueftLimit,
          vollstaendig,
          warnung: ungueltig === 0 && fehler === 0 && (nichtGefunden > 0 || nichtGeprueftLimit > 0),
          ok: ungueltig === 0 && fehler === 0 && nichtGefunden === 0 && nichtGeprueftLimit === 0 && vollstaendig,
        },
      },
    };
  },

  async rechnungFn({ store, daten, jetztIso }) {
    const modusRoh = typeof daten.modus === "string" ? daten.modus.trim().toLowerCase() : "entwurf";
    if (modusRoh === "produktiv") {
      return { ok: false, status: 403, code: "LIVE_GESPERRT", fehler: "Produktive Rechnungserstellung ist gesperrt." };
    }
    const modus = modusRoh === "test" ? "test" : "entwurf";
    const basisEingabe = istObjekt(daten.rechnung) ? daten.rechnung : daten;
    const betreiberStd = await betreiberStandardAusStoreLaden(store);
    if (!betreiberStd.ok) return betreiberStd;
    const hatPreisEingabe = basisEingabe.preisBerechnung === undefined
      && basisEingabe.positionen === undefined
      && istObjekt(basisEingabe.preisEingabe);
    let preisEingabeEff = basisEingabe.preisEingabe;
    let rechnungRabattKontext = null;
    if (hatPreisEingabe) {
      const preisKontext = await preisKontextVorBerechnungLaden(store, {
        raum: basisEingabe.raum,
        mandantId: basisEingabe.mandantId,
      });
      if (!preisKontext.ok) return preisKontext;
      const rechnungStichtag = typeof basisEingabe.ausstellungsDatum === "string" && istIsoDatum(basisEingabe.ausstellungsDatum)
        ? basisEingabe.ausstellungsDatum
        : (typeof basisEingabe.abrechnungsMonat === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(basisEingabe.abrechnungsMonat)
          ? basisEingabe.abrechnungsMonat
          : heuteAusIso(jetztIso));
      const rabattKontext = await rabattKontextVorBerechnungLaden(store, {
        raum: basisEingabe.raum,
        mandantId: basisEingabe.mandantId,
        stichtag: rechnungStichtag,
      });
      if (!rabattKontext.ok) return rabattKontext;
      rechnungRabattKontext = {
        aktiveAnzahl: rabattKontext.aktiveAnzahl,
        eintraege: rabattKontext.eintraege,
        ...(rabattKontext.aktionspakete.length ? { aktionspakete: rabattKontext.aktionspakete } : {}),
        ...(rabattKontext.erweiterungen.length ? { erweiterungen: rabattKontext.erweiterungen } : {}),
      };
      const preisMitOv = preisEingabeMitOverride(basisEingabe.preisEingabe, preisKontext.kundenOverride);
      preisEingabeEff = preisEingabeMitRabatten(
        preisMitOv,
        rabattKontext.rabattePreisEingabe,
        typeof basisEingabe.ausstellungsDatum === "string" && istIsoDatum(basisEingabe.ausstellungsDatum)
          ? basisEingabe.ausstellungsDatum
          : heuteAusIso(jetztIso),
      );
    }
    const betreiberEff = betreiberZusammenfuehren(betreiberStd.betreiber, basisEingabe.betreiber);
    const erg = await rechnungErstellen(store, {
      ...basisEingabe,
      ...(hatPreisEingabe ? { preisEingabe: preisEingabeEff } : {}),
      ...(betreiberEff !== undefined ? { betreiber: betreiberEff } : {}),
      modus,
      jetztIso,
    });
    if (!erg.ok) {
      const code = typeof erg.code === "string" ? erg.code : "RECHNUNG_FEHLER";
      return { ok: false, status: fehlerStatusFuerCode(code), code, fehler: erg.nachricht || erg.fehler || "Rechnungserstellung abgewiesen." };
    }
    let dokumente = null;
    if (erg.rechnung) {
      const r = erg.rechnung;
      const projErg = await rechnungInZustandProjizieren(store, r, modus);
      if (!projErg.ok) return projErg;
      dokumente = erg.idempotent === true ? await bestehendesArchivKurzMeta(store, r) : null;
      if (!dokumente) {
        const dokErg = await rechnungDokumenteErzeugenUndArchivieren(store, r, {
          zeit: jetztIso,
          istTestrechnung: true,
        });
        if (!dokErg.ok) {
          if (projErg.angelegt === true) {
            await rechnungAusZustandZuruecknehmen(store, r.nummer);
          }
          return dokErg;
        }
        dokumente = dokumentKurzMeta(dokErg);
      }
    }
    return {
      ok: true,
      status: 201,
      daten: {
        ...erg,
        ...(dokumente ? { dokumente } : {}),
        ...(rechnungRabattKontext ? { rabattKontext: rechnungRabattKontext } : {}),
      },
    };
  },

  async laeufeLesenFn({ store, qaRaum, qaMandanten }) {
    const testStand = await store.get(RECHNUNGSLAUF_TEST_KEY, { type: "json" });
    const produktivStand = await store.get(RECHNUNGSLAUF_ZUSTAND_KEY, { type: "json" });
    const einzelRaumCache = new Map();
    const laufFiltern = async (doc) => {
      if (!qaRaum || !qaMandanten || !istObjekt(doc)) return doc ?? null;
      const laeufeGefiltert = {};
      if (istObjekt(doc.laeufe)) {
        for (const [monat, lauf] of Object.entries(doc.laeufe)) {
          if (!istObjekt(lauf) || !istObjekt(lauf.kunden)) {
            laeufeGefiltert[monat] = lauf;
            continue;
          }
          const kundenGefiltert = {};
          for (const [kk, kv] of Object.entries(lauf.kunden)) {
            if ((await qaListeFiltern(store, [kv], qaRaum, qaMandanten, einzelRaumCache)).length === 1) {
              kundenGefiltert[kk] = kv;
            }
          }
          laeufeGefiltert[monat] = { ...lauf, kunden: kundenGefiltert };
        }
      }
      const monateGefiltert = [];
      if (Array.isArray(doc.monate)) {
        for (const m of doc.monate) {
          if (istObjekt(m) && Array.isArray(m.eintraege)) {
            monateGefiltert.push({ ...m, eintraege: await qaListeFiltern(store, m.eintraege, qaRaum, qaMandanten, einzelRaumCache) });
          } else {
            monateGefiltert.push(m);
          }
        }
      }
      return {
        ...doc,
        ...(istObjekt(doc.laeufe) ? { laeufe: laeufeGefiltert } : {}),
        ...(Array.isArray(doc.monate) ? { monate: monateGefiltert } : {}),
      };
    };
    return {
      ok: true,
      daten: {
        test: await laufFiltern(testStand),
        produktiv: await laufFiltern(produktivStand),
      },
    };
  },

  async laufFn({ store, aktion, daten, vorgangId, jetztIso, qaRaum = null, qaMandanten = null }) {
    const modusRoh = typeof daten.modus === "string" ? daten.modus.trim().toLowerCase() : "vorschau";
    if (modusRoh === "produktiv") {
      const laufPruef = pruefeAutoRechnungslaufLive({
        monat: typeof daten.monat === "string" ? daten.monat : undefined,
        stichtag: heuteAusIso(jetztIso),
      });
      if (!laufPruef.aktiv) {
        return {
          ok: false,
          status: 403,
          code: laufPruef.code === "RUECKWIRKUNG_GESPERRT" ? "RUECKWIRKUNG_GESPERRT" : "LIVE_GESPERRT",
          fehler: laufPruef.code === "RUECKWIRKUNG_GESPERRT" || laufPruef.code === "NOTAUS_AKTIV" || laufPruef.code === "AKTIVIERT_AM_UNGUELTIG"
            ? laufPruef.grund
            : "Automatischer produktiver Rechnungslauf ist gesperrt (AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN=false).",
        };
      }
    }
    if (daten.rechnungVorlage !== undefined && daten.rechnungVorlage !== null) {
      if (!istObjekt(daten.rechnungVorlage) || hatVerbotenenSchluessel(daten.rechnungVorlage)) {
        return {
          ok: false,
          status: 400,
          code: "RECHNUNG_VORLAGE_UNGUELTIG",
          fehler: "rechnungVorlage muss ein gültiges Objekt ohne unzulässige Schlüssel sein.",
        };
      }
    }
    const { modus: _ignVorlageModus, ...vorlage } = istObjekt(daten.rechnungVorlage) ? daten.rechnungVorlage : {};
    const brauchtBetreiberStd = aktion === "einzelkunde" || aktion === "wiederholen" || modusRoh === "test" || modusRoh === "produktiv";
    let betreiberStdVorab = null;
    if (brauchtBetreiberStd) {
      betreiberStdVorab = await betreiberStandardAusStoreLaden(store);
      if (!betreiberStdVorab.ok) return betreiberStdVorab;
    }
    const archivierte = new Map();
    const erstellenUndArchivieren = rechnungFuerLaufErstellenUndArchivieren(store, {
      vorlage,
      archivierte,
      jetztIso,
      betreiberStd: betreiberStdVorab,
      erlaubterModus: modusRoh === "produktiv" ? "produktiv" : "test",
    });
    if (aktion === "einzelkunde" || aktion === "wiederholen") {
      if (qaRaum) {
        const kRaum = istObjekt(daten.kunde) && typeof daten.kunde.raum === "string" ? daten.kunde.raum.trim() : "";
        const kMandant = istObjekt(daten.kunde) && typeof daten.kunde.mandantId === "string" ? daten.kunde.mandantId.trim() : "";
        if (!(qaMandanten instanceof Set) || kRaum !== qaRaum || !qaMandanten.has(kMandant)) {
          return { ok: false, status: 403, code: "KEINE_BERECHTIGUNG", fehler: "Zugriff außerhalb des zugewiesenen QA-Raums ist gesperrt." };
        }
      }
      let einzelKunde = daten.kunde;
      if (
        istObjekt(einzelKunde)
        && !einzelKunde.vertragDaten
        && vorlage.preisBerechnung === undefined
        && vorlage.preisEingabe === undefined
        && vorlage.positionen === undefined
      ) {
        const autoErg = await laufKundenAusStoreLaden(store, daten.monat, {
          qaRaum,
          qaMandanten,
          stichtag: heuteAusIso(jetztIso),
        });
        if (!autoErg.ok) return autoErg;
        const einzelRaumNorm = typeof einzelKunde.raum === "string" && einzelKunde.raum.trim()
          ? einzelKunde.raum.trim()
          : "standard";
        const einzelMandantNorm = typeof einzelKunde.mandantId === "string"
          ? einzelKunde.mandantId.trim()
          : "";
        const treffer = autoErg.kunden.find((k) => k.mandantId === einzelMandantNorm && k.raum === einzelRaumNorm);
        if (treffer) {
          const nichtLeereFelder = {};
          for (const [k, val] of Object.entries(einzelKunde)) {
            if (val === undefined || val === null) continue;
            if (typeof val === "string" && val.trim() === "") continue;
            nichtLeereFelder[k] = val;
          }
          einzelKunde = {
            ...treffer,
            ...nichtLeereFelder,
            raum: einzelRaumNorm,
          };
        }
      }
      const erg = await einzelKundeWiederholen(store, {
        modus: "test",
        monat: daten.monat,
        kunde: einzelKunde,
        jetzt: jetztIso,
        ausfuehrungsId: vorgangId,
        rechnungErstellenFn: erstellenUndArchivieren,
      });
      if (erg && erg.ok === true) {
        const key = `${erg.monat}::${erg.raum}::${erg.mandantId}`;
        const dokMeta = (erg.rechnungsNr && archivierte.get(erg.rechnungsNr)) || archivierte.get(key) || null;
        return dokMeta ? { ...erg, dokumente: dokMeta } : erg;
      }
      return erg;
    }
    let laufKunden;
    if (Array.isArray(daten.kunden) && daten.kunden.length > 0) {
      if (qaRaum) {
        laufKunden = qaMandanten instanceof Set
          ? daten.kunden.filter((k) => (
              istObjekt(k)
              && typeof k.raum === "string" && k.raum.trim() === qaRaum
              && typeof k.mandantId === "string" && qaMandanten.has(k.mandantId.trim())
            ))
          : [];
      } else {
        laufKunden = daten.kunden;
      }
    } else {
      const autoErg = await laufKundenAusStoreLaden(store, daten.monat, {
        qaRaum,
        qaMandanten,
        stichtag: heuteAusIso(jetztIso),
      });
      if (!autoErg.ok) return autoErg;
      laufKunden = autoErg.kunden;
    }
    if (modusRoh === "test") {
      const erg = await rechnungslaufAusfuehren(store, {
        modus: "test",
        abrechnungstag: daten.abrechnungstag,
        monat: daten.monat || undefined,
        jetzt: jetztIso,
        kunden: laufKunden,
        ausfuehrungsId: vorgangId,
        rechnungErstellenFn: erstellenUndArchivieren,
      });
      if (erg && erg.ok === true && Array.isArray(erg.monate)) {
        const monate = erg.monate.map((m) => ({
          ...m,
          eintraege: Array.isArray(m.eintraege)
            ? m.eintraege.map((e) => {
                const dokMeta = (e.rechnungsNr && archivierte.get(e.rechnungsNr))
                  || archivierte.get(`${m.monat}::${e.raum}::${e.mandantId}`)
                  || null;
                return dokMeta ? { ...e, dokumente: dokMeta } : e;
              })
            : m.eintraege,
        }));
        return { ...erg, monate };
      }
      return erg;
    }
    const vorschauStichtag = heuteAusIso(jetztIso);
    const vorschauRef = typeof daten.monat === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(daten.monat)
      ? daten.monat
      : vorschauStichtag;
    const preisKontextJeKunde = {};
    const rabattKontextJeKunde = {};
    const gesehenKunden = new Set();
    if (Array.isArray(laufKunden) && laufKunden.length > 0) {
      for (const k of laufKunden) {
        if (!istObjekt(k)) continue;
        const kRaum = typeof k.raum === "string" && k.raum.trim()
          ? k.raum.trim()
          : (istObjekt(k.vertragDaten) && typeof k.vertragDaten.raum === "string" ? k.vertragDaten.raum.trim() : "");
        const kMandant = k.mandantId !== undefined && k.mandantId !== null ? String(k.mandantId).trim() : "";
        const kKey = `${kRaum}::${kMandant}`;
        if (gesehenKunden.has(kKey)) continue;
        gesehenKunden.add(kKey);
        const pk = await preisKontextVorBerechnungLaden(store, { raum: kRaum, mandantId: kMandant });
        if (!pk.ok) return pk;
        const rk = await rabattKontextVorBerechnungLaden(store, { raum: kRaum, mandantId: kMandant, stichtag: vorschauRef });
        if (!rk.ok) return rk;
        preisKontextJeKunde[kKey] = { kundenOverrideVorhanden: Boolean(pk.kundenOverride) };
        rabattKontextJeKunde[kKey] = { aktiveAnzahl: rk.aktiveAnzahl, eintraege: rk.eintraege };
      }
    } else {
      const preisKontextVorschau = await preisKontextVorBerechnungLaden(store);
      if (!preisKontextVorschau.ok) return preisKontextVorschau;
      const rabattKontextLeer = await rabattKontextVorBerechnungLaden(store, { mandantId: "_check", stichtag: vorschauRef });
      if (!rabattKontextLeer.ok) return rabattKontextLeer;
    }
    const zuErgVorschau = await zustandAusStore(store);
    if (!zuErgVorschau.ok) return zuErgVorschau;
    const zustandVorschau = qaRaum && qaMandanten
      ? await zustandFuerQaFiltern(store, zuErgVorschau.zustand, qaRaum, qaMandanten)
      : zuErgVorschau.zustand;
    const vertraegeVorschau = Array.isArray(laufKunden)
      ? laufKunden
        .filter((k) => istObjekt(k) && istObjekt(k.vertragDaten))
        .map((k) => (k.vertragDaten.mandantId
          ? k.vertragDaten
          : { ...k.vertragDaten, mandantId: k.mandantId, ...(k.raum ? { raum: k.raum } : {}) }))
      : [];
    const kundenMandantSet = new Set(
      (Array.isArray(laufKunden) ? laufKunden : [])
        .filter((k) => istObjekt(k) && typeof k.mandantId === "string" && k.mandantId.trim())
        .map((k) => k.mandantId.trim()),
    );
    const tarifwechselHinweise = tarifwechselHistorieAusZustand(zustandVorschau, vertraegeVorschau, vorschauStichtag)
      .filter((t) => (qaRaum ? kundenMandantSet.has(t.mandantId) : (kundenMandantSet.size === 0 || kundenMandantSet.has(t.mandantId))));
    const vorschauErg = await laufVorschau(store, {
      abrechnungstag: daten.abrechnungstag,
      monat: daten.monat || undefined,
      jetzt: jetztIso,
      kunden: laufKunden,
      ausfuehrungsId: vorgangId,
    });
    if (vorschauErg && typeof vorschauErg === "object" && vorschauErg.ok === true) {
      return {
        ...vorschauErg,
        preisKontextJeKunde,
        rabattKontextJeKunde,
        tarifwechselHinweise,
      };
    }
    return vorschauErg;
  },

  async dokumenteLesenFn({ store, query, qaRaum, qaMandanten }) {
    if (query.ansicht === "versandstatus") {
      if (!query.mandantId && !query.idempotenzKey && !query.rechnungNummer) {
        return {
          ok: true,
          daten: {
            status: null,
            voraussetzungen: versandKonfigVoraussetzungen(),
          },
        };
      }
      if (!query.mandantId) {
        return { ok: false, status: 422, code: "MANDANT_ID_FEHLT", fehler: "mandantId ist für den Versandstatus Pflicht." };
      }
      if (qaRaum && qaMandanten) {
        const erlaubt = await qaMandantEinzelRaumPruefen(store, qaRaum, qaMandanten, query.mandantId);
        if (!erlaubt) {
          return { ok: false, status: 403, code: "KEINE_BERECHTIGUNG", fehler: "Zugriff in geteiltem oder fremdem QA-Raum ist gesperrt." };
        }
      }
      if (query.version !== undefined && query.version !== "" && (!/^\d+$/.test(query.version) || Number(query.version) < 1)) {
        return { ok: false, status: 422, code: "EINGABE_UNGUELTIG", fehler: "version muss eine positive ganze Zahl sein." };
      }
      if (!query.idempotenzKey && !query.rechnungNummer) {
        return { ok: false, status: 422, code: "EINGABE_UNGUELTIG", fehler: "rechnungNummer oder idempotenzKey ist für den Versandstatus Pflicht." };
      }
      const version = query.version ? Number(query.version) : 1;
      const status = await versandStatusLesen(store, {
        mandantId: query.mandantId,
        idempotenzKey: query.idempotenzKey,
        rechnungNummer: query.rechnungNummer,
        version,
      });
      if (!status.ok) {
        const code = typeof status.code === "string" ? status.code : "ABLAGE_LESEFEHLER";
        return { ok: false, status: fehlerStatusFuerCode(code), code, fehler: status.fehler || "Versandstatus konnte nicht gelesen werden." };
      }
      return {
        ok: true,
        daten: {
          status,
          voraussetzungen: versandKonfigVoraussetzungen(),
        },
      };
    }
    if (query.archId && !query.mandantId) {
      return { ok: false, status: 422, code: "MANDANT_ID_FEHLT", fehler: "mandantId ist für Einzelabruf eines Archivdokuments Pflicht." };
    }
    if (query.archId && query.mandantId) {
      if (qaRaum && qaMandanten) {
        const erlaubt = await qaMandantEinzelRaumPruefen(store, qaRaum, qaMandanten, query.mandantId);
        if (!erlaubt) {
          return { ok: false, status: 403, code: "KEINE_BERECHTIGUNG", fehler: "Zugriff in geteiltem oder fremdem QA-Raum ist gesperrt." };
        }
      }
      const einzel = await archivEinzelLaden(store, { mandantId: query.mandantId, archId: query.archId });
      if (!einzel.ok) {
        const code = typeof einzel.code === "string" ? einzel.code : "ARCHIV_FEHLER";
        return { ok: false, status: fehlerStatusFuerCode(code), code, fehler: einzel.fehler || "Archivdokument nicht lesbar." };
      }
      if (query.format === "pdf") {
        if (einzel.pdf.byteLength > DOWNLOAD_MAX_BYTES) {
          return { ok: false, status: 413, code: "ZU_GROSS", fehler: "PDF überschreitet das Download-Limit." };
        }
        const pdfBuf = Buffer.from(einzel.pdf);
        return {
          ok: true,
          daten: {
            metadaten: einzel.metadaten,
            dateiname: `${einzel.metadaten.dateinameBasis}.pdf`,
            mime: "application/pdf",
            kodierung: "base64",
            inhaltBase64: pdfBuf.toString("base64"),
            bytes: pdfBuf.byteLength,
          },
        };
      }
      if (query.format === "xrechnung") {
        if (einzel.xml === null) {
          return { ok: false, status: 404, code: "NICHT_GEFUNDEN", fehler: "Kein XRechnung-XML für dieses Dokument archiviert." };
        }
        const xmlBytes = Buffer.byteLength(einzel.xml, "utf8");
        if (xmlBytes > DOWNLOAD_MAX_BYTES) {
          return { ok: false, status: 413, code: "ZU_GROSS", fehler: "XRechnung-XML überschreitet das Download-Limit." };
        }
        const xmlBuf = Buffer.from(einzel.xml, "utf8");
        return {
          ok: true,
          daten: {
            metadaten: einzel.metadaten,
            dateiname: `${einzel.metadaten.dateinameBasis}.xml`,
            mime: "application/xml; charset=utf-8",
            kodierung: "base64",
            inhaltBase64: xmlBuf.toString("base64"),
            bytes: xmlBuf.byteLength,
          },
        };
      }
      return {
        ok: true,
        daten: {
          metadaten: einzel.metadaten,
          pdfBytes: einzel.pdf.byteLength,
          hatXml: einzel.xml !== null,
        },
      };
    }
    if (query.mandantId) {
      if (qaRaum && qaMandanten) {
        const erlaubt = await qaMandantEinzelRaumPruefen(store, qaRaum, qaMandanten, query.mandantId);
        if (!erlaubt) {
          return { ok: false, status: 403, code: "KEINE_BERECHTIGUNG", fehler: "Zugriff in geteiltem oder fremdem QA-Raum ist gesperrt." };
        }
      }
      const eintraege = await archivSuchen(store, {
        mandantId: query.mandantId,
        vertragId: query.vertragId,
        jahr: query.jahr,
        monat: query.monat,
        rechnungNummer: query.rechnungNummer,
        nurAktuellste: query.nurAktuellste === "true",
      });
      return { ok: true, daten: { eintraege } };
    }
    if (qaRaum && qaMandanten) {
      const gesamt = [];
      for (const mandantId of qaMandanten) {
        const erlaubt = await qaMandantEinzelRaumPruefen(store, qaRaum, qaMandanten, mandantId);
        if (!erlaubt) continue;
        const treffer = await archivSuchen(store, {
          mandantId,
          vertragId: query.vertragId,
          jahr: query.jahr,
          monat: query.monat,
          rechnungNummer: query.rechnungNummer,
          nurAktuellste: query.nurAktuellste === "true",
        });
        gesamt.push(...treffer);
      }
      return { ok: true, daten: { eintraege: gesamt } };
    }
    const alleErg = await archivAlleMandantenSuchen(store, {
      vertragId: query.vertragId,
      jahr: query.jahr,
      monat: query.monat,
      rechnungNummer: query.rechnungNummer,
      nurAktuellste: query.nurAktuellste === "true",
    });
    if (!alleErg.ok) return alleErg;
    return { ok: true, daten: { eintraege: alleErg.eintraege } };
  },

  async dokumentFn({ store, aktion, daten, jetztIso, versandTestTransport }) {
    if (aktion === "erzeugen") {
      const rechnungNummer = typeof daten.rechnungNummer === "string" ? daten.rechnungNummer.trim() : "";
      if (!rechnungNummer) {
        return { ok: false, status: 422, code: "RECHNUNG_NUMMER_FEHLT", fehler: "rechnungNummer ist Pflicht." };
      }
      const einzel = await rechnungLesen(store, rechnungNummer);
      if (!einzel || einzel.ok !== true || !einzel.rechnung) {
        const code = einzel && typeof einzel.code === "string" ? einzel.code : "NICHT_GEFUNDEN";
        const msg = (einzel && (einzel.nachricht || einzel.fehler)) || "Rechnung nicht gefunden.";
        const status = /nicht gefunden/i.test(String(msg)) ? 404 : fehlerStatusFuerCode(code);
        return { ok: false, status, code, fehler: msg };
      }
      if (typeof daten.mandantId === "string" && daten.mandantId.trim() && daten.mandantId.trim() !== einzel.rechnung.mandantId) {
        return { ok: false, status: 403, code: "MANDANT_ABWEICHUNG", fehler: "Rechnung gehört zu einem anderen Mandanten." };
      }
      const dokErg = await rechnungDokumenteErzeugenUndArchivieren(store, einzel.rechnung, {
        zeit: jetztIso,
        istTestrechnung: einzel.rechnung.modus !== "produktiv",
      });
      if (!dokErg.ok) return dokErg;
      return {
        ok: true,
        status: 201,
        daten: {
          archId: dokErg.archId,
          version: dokErg.metadaten.version,
          pdfSha256: dokErg.pdfSha256,
          xmlSha256: dokErg.xmlSha256,
          pdfBytes: dokErg.pdfBytes,
          xmlBytes: dokErg.xmlBytes,
          konformitaetsHinweis: dokErg.konformitaetsHinweis,
          metadaten: dokErg.metadaten,
        },
      };
    }
    if (aktion === "versenden") {
      const mandantId = typeof daten.mandantId === "string" ? daten.mandantId.trim() : "";
      if (!mandantId) {
        return { ok: false, status: 422, code: "MANDANT_ID_FEHLT", fehler: "mandantId ist für den Rechnungsversand Pflicht." };
      }
      if (daten.empfaenger !== undefined && daten.empfaenger !== null && daten.empfaenger !== "") {
        const empfCheck = empfaengerAdressePruefen(daten.empfaenger);
        if (!empfCheck.ok) {
          return { ok: false, status: 422, code: empfCheck.grund, fehler: "Empfängeradresse abgewiesen." };
        }
      }
      const empfErg = await kundenEmpfaengerAusStore(store, mandantId, daten.kundeId);
      if (!empfErg.ok) return empfErg;
      const empfaenger = empfErg.empfaenger;

      let archId = typeof daten.archId === "string" && daten.archId.trim() ? daten.archId.trim() : "";
      if (!archId) {
        const rechnungNummer = typeof daten.rechnungNummer === "string" ? daten.rechnungNummer.trim() : "";
        if (!rechnungNummer) {
          return { ok: false, status: 422, code: "ARCHIV_EINGABE_UNGUELTIG", fehler: "archId oder rechnungNummer ist für den Versand Pflicht." };
        }
        if (daten.version !== undefined && daten.version !== null && (!Number.isInteger(daten.version) || daten.version < 1)) {
          return { ok: false, status: 422, code: "EINGABE_UNGUELTIG", fehler: "version muss eine positive ganze Zahl sein." };
        }
        let treffer;
        try {
          treffer = await archivSuchen(store, {
            mandantId,
            rechnungNummer,
            jahr: daten.jahr,
            monat: daten.monat,
          });
        } catch {
          return { ok: false, status: 503, code: "ABLAGE_LESEFEHLER", fehler: "Archivindex konnte nicht gelesen werden (fail-closed)." };
        }
        if (Number.isInteger(daten.version)) {
          treffer = treffer.filter((t) => t.version === daten.version);
        }
        if (!treffer.length) {
          return { ok: false, status: 404, code: "NICHT_GEFUNDEN", fehler: "Kein archiviertes Dokument gefunden." };
        }
        archId = treffer[treffer.length - 1].archId;
      }

      const geladen = await archivEinzelLaden(store, { mandantId, archId });
      if (!geladen.ok) {
        const code = typeof geladen.code === "string" ? geladen.code : "ARCHIV_FEHLER";
        return { ok: false, status: fehlerStatusFuerCode(code), code, fehler: geladen.fehler || "Archivdokument nicht lesbar." };
      }

      const betreff = typeof daten.betreff === "string" && daten.betreff.length > 0
        ? daten.betreff
        : `Ihre Rechnung ${geladen.metadaten.rechnungNummer}`;
      const text = typeof daten.text === "string" && daten.text.length > 0
        ? daten.text
        : `Anbei erhalten Sie Ihre Rechnung ${geladen.metadaten.rechnungNummer} (Version ${geladen.metadaten.version}) im PDF-Format${geladen.xml !== null ? " sowie als XRechnung-XML" : ""}.`;
      const nutzeTestTransport = typeof versandTestTransport === "function" && !istProduktion();
      // Ohne versandTestTransport nutzt rechnungVersenden() den gemeinsamen post.mjs/post-smtp.mjs-Adapter
      // hinter AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN = false.
      const versandErg = await rechnungVersenden(store, {
        mandantId,
        empfaenger,
        rechnungNummer: geladen.metadaten.rechnungNummer,
        version: geladen.metadaten.version,
        betreff,
        text,
        pdf: geladen.pdf,
        xml: geladen.xml,
        idempotenzKey: typeof daten.idempotenzKey === "string" ? daten.idempotenzKey : undefined,
        zeit: jetztIso,
      }, nutzeTestTransport ? { testTransport: true, sendeMail: versandTestTransport } : {});

      if (!versandErg.ok) {
        const code = typeof versandErg.code === "string" ? versandErg.code : "VERSAND_FEHLGESCHLAGEN";
        const status = code === "VERSAND_FEHLGESCHLAGEN" && versandErg.klasse === "dauerhaft"
          ? 422
          : fehlerStatusFuerCode(code);
        return {
          ok: false,
          status,
          code,
          fehler: versandErg.fehler || "Rechnungsversand wurde abgewiesen.",
          details: versandFehlerDetails(versandErg),
        };
      }
      return {
        ok: true,
        status: 200,
        daten: {
          ...versandErg,
          archId: geladen.metadaten.archId,
          rechnungNummer: geladen.metadaten.rechnungNummer,
          version: geladen.metadaten.version,
          testTransport: nutzeTestTransport,
        },
      };
    }
    if (aktion === "zip" || aktion === "sammel_zip") {
      const zipErg = await archivSammelZipErzeugen(store, {
        mandantId: daten.mandantId,
        vertragId: daten.vertragId,
        jahr: daten.jahr,
        monat: daten.monat,
        rechnungNummer: daten.rechnungNummer,
        nurAktuellste: daten.nurAktuellste === true,
      });
      if (!zipErg.ok) {
        const code = typeof zipErg.code === "string" ? zipErg.code : "ARCHIV_ZIP_FEHLER";
        return { ok: false, status: fehlerStatusFuerCode(code), code, fehler: zipErg.fehler || "ZIP-Erstellung fehlgeschlagen." };
      }
      if (zipErg.bytes > DOWNLOAD_MAX_BYTES) {
        return { ok: false, status: 413, code: "ZU_GROSS", fehler: "ZIP-Archiv überschreitet das Download-Limit." };
      }
      return {
        ok: true,
        daten: {
          bytes: zipErg.bytes,
          sha256: zipErg.sha256,
          anzahlDokumente: zipErg.anzahlDokumente,
          anzahlDateien: zipErg.anzahlDateien,
          kodierung: "base64",
          inhaltBase64: Buffer.from(zipErg.zip).toString("base64"),
        },
      };
    }
    return { ok: false, status: 400, code: "AKTION_UNGUELTIG", fehler: "Erlaubte Aktionen für Dokumente: erzeugen, zip, versenden." };
  },

  async mahnwesenLesenFn({ store, query, qaRaum, qaMandanten, jetztIso }) {
    const zuErg = await kanonischerZustandAusStore(store, { qaRaum });
    if (!zuErg.ok) return zuErg;
    const zustand = qaRaum && qaMandanten ? await zustandFuerQaFiltern(store, zuErg.zustand, qaRaum, qaMandanten) : zuErg.zustand;
    const stichtag = typeof query.stichtag === "string" && istIsoDatum(query.stichtag)
      ? query.stichtag
      : heuteAusIso(jetztIso);
    // Testrechnungen bleiben im Mahnwesen-Überblick (mit stoppGrund: "testrechnung") sichtbar; KPIs & Exporte klammern sie weiter aus.
    const op = offenePostenBerechnen(zustand, { stichtag, inklusiveTestrechnungen: true });
    const rechnungenAuswahl = zustand.rechnungen.map((r) => {
      const saldo = rechnungSaldoBerechnen(zustand, r.id, { stichtag });
      return {
        id: r.id,
        rechnungsNummer: r.rechnungsNummer,
        mandantId: r.mandantId,
        ausgestelltAm: r.ausgestelltAm,
        faelligAm: r.faelligAm,
        bruttoCent: r.bruttoCent,
        bruttoEuro: r.bruttoCent / 100,
        offenCent: saldo.offenerSaldoCent,
        offenEuro: saldo.offenerSaldoCent / 100,
        status: saldo.status,
        istEntwurf: r.istEntwurf === true,
        istTestrechnung: r.istTestrechnung === true,
        mahnstopp: r.mahnstopp === true,
        mahnstoppGrund: r.mahnstoppGrund || null,
      };
    });
    return { ok: true, daten: { ...op, rechnungenAuswahl } };
  },

  async mahnFn({ store, aktion, daten, sitzung, vorgangId, jetztIso, versandTestTransport }) {
    return unterRaumsperre(ABRECHNUNG_ZUSTAND_SPERRE, async () => {
      const zuErg = await zustandAusStore(store);
      if (!zuErg.ok) return zuErg;
      const aktionEff = typeof aktion === "string" && aktion
        ? aktion.trim().toLowerCase()
        : (typeof daten.aktion === "string" ? daten.aktion.trim().toLowerCase() : "");
      const modusEff = typeof daten.modus === "string" ? daten.modus.trim().toLowerCase() : "";
      const stichtag = daten.datum !== undefined
        ? daten.datum
        : (daten.stichtag !== undefined ? daten.stichtag : heuteAusIso(jetztIso));

      if (aktionEff === "mahnstopp" || aktionEff === "mahnstopp_aufheben") {
        const zielRechnung = zuErg.zustand.rechnungen.find((x) => x.id === String(daten.rechnungId || ""));
        const fn = aktionEff === "mahnstopp" ? mahnstoppSetzen : mahnstoppAufheben;
        const erg = fn(zuErg.zustand, {
          ...daten,
          mandantId: daten.mandantId || (zielRechnung ? zielRechnung.mandantId : undefined),
          ereignisId: daten.ereignisId || vorgangId,
          datum: stichtag,
          urheber: sitzung.akteur,
        });
        if (!erg.ok) {
          const code = typeof erg.code === "string" ? erg.code : "MAHNSTOPP_FEHLER";
          return { ok: false, status: fehlerStatusFuerCode(code), code, fehler: erg.fehler || "Mahnstopp-Aktion abgewiesen." };
        }
        await store.setJSON(ABRECHNUNG_ZUSTAND_KEY, erg.zustand);
        return {
          ok: true,
          status: 200,
          daten: {
            aktion: aktionEff,
            rechnung: erg.rechnung,
            saldo: erg.saldo,
            historieEintrag: erg.historieEintrag,
            liveFreigegeben: false,
          },
        };
      }

      if (aktionEff === "entwurf" || (!aktionEff && modusEff === "entwurf")) {
        if (modusEff === "produktiv") {
          return { ok: false, status: 403, code: "AUTO_MAHNUNG_GESPERRT", fehler: "Automatisches Mahnwesen ist nicht freigegeben." };
        }
        const zielRechnung = zuErg.zustand.rechnungen.find((x) => x.id === String(daten.rechnungId || ""));
        if (!zielRechnung) {
          return { ok: false, status: 404, code: "RECHNUNG_NICHT_GEFUNDEN", fehler: "Rechnung nicht gefunden." };
        }
        if (daten.mandantId !== undefined && daten.mandantId !== null && String(daten.mandantId) !== String(zielRechnung.mandantId)) {
          return { ok: false, status: 403, code: "MANDANT_ABWEICHUNG", fehler: "Mandant stimmt nicht mit der Rechnung überein." };
        }
        if (!istIsoDatum(stichtag)) {
          return { ok: false, status: 422, code: "DATUM_UNGUELTIG", fehler: "stichtag/datum muss JJJJ-MM-TT sein." };
        }
        const stufe = daten.stufe === undefined || daten.stufe === null ? 1 : daten.stufe;
        if (!Number.isInteger(stufe) || !ERLAUBTE_MAHNENTWURF_STUFEN.has(stufe)) {
          return { ok: false, status: 422, code: "MAHNSTUFE_UNGUELTIG", fehler: "Unbekannte Mahnstufe (erlaubt: 1, 2, 3)." };
        }
        const bereinigteEreignisId = typeof daten.ereignisId === "string"
          ? daten.ereignisId.replace(/\p{Cc}+/gu, "").trim().slice(0, 120)
          : "";
        const ereignisId = bereinigteEreignisId || (vorgangId || neueId("mhe"));
        if (zuErg.zustand.ereignisIds.includes(ereignisId)) {
          return { ok: false, status: 409, code: "DUPLIKAT_EREIGNIS", fehler: "Dieser Mahnentwurf wurde bereits erstellt." };
        }
        const saldo = rechnungSaldoBerechnen(zuErg.zustand, zielRechnung.id, { stichtag });
        if (
          zielRechnung.istEntwurf === true
          || zielRechnung.inKlaerung === true
          || zielRechnung.mahnstopp === true
          || saldo.offenerSaldoCent <= 0
          || saldo.status === "bezahlt"
          || saldo.status === "storniert"
          || saldo.status === "erstattet"
        ) {
          return {
            ok: false,
            status: 409,
            code: zielRechnung.istEntwurf === true ? "RECHNUNG_IST_ENTWURF" : "MAHNUNG_GESTOPPT",
            fehler: zielRechnung.istEntwurf === true
              ? "Für eine Entwurfsrechnung kann kein Mahnentwurf erstellt werden."
              : "Rechnung ist ausgeglichen, storniert, gestoppt oder in Klärung.",
          };
        }
        const entwurf = {
          id: `mhe-${ereignisId}`,
          ereignisId,
          rechnungId: zielRechnung.id,
          rechnungsNummer: zielRechnung.rechnungsNummer,
          mandantId: zielRechnung.mandantId,
          stufe,
          datum: stichtag,
          offenerSaldoCent: saldo.offenerSaldoCent,
          mahngebuehrCent: 0,
          status: "entwurf",
          versendet: false,
          liveFreigegeben: false,
          istTestentwurf: zielRechnung.istTestrechnung === true,
          urheber: sitzung.akteur,
        };
        const auditObj = auditDetailsBereinigen({
          id: `wr06-aud-${zuErg.zustand.audit.length + 1}`,
          zeit: stichtag,
          aktion: "mahnentwurf_erstellt",
          mandantId: zielRechnung.mandantId,
          rechnungId: zielRechnung.id,
          ereignisId,
          stufe,
          versendet: false,
          liveFreigegeben: false,
          urheber: sitzung.akteur,
        });
        const altHistorie = Array.isArray(zuErg.zustand.historie) ? zuErg.zustand.historie : [];
        const hisObj = auditDetailsBereinigen({
          id: `wr06-his-${altHistorie.length + 1}`,
          datum: stichtag,
          aktion: "mahnentwurf_erstellt",
          mandantId: zielRechnung.mandantId,
          rechnungId: zielRechnung.id,
          ereignisId,
          stufe,
          versendet: false,
          liveFreigegeben: false,
          urheber: sitzung.akteur,
        });
        const neuZustand = zustandErstellen({
          ...zuErg.zustand,
          ereignisIds: [...zuErg.zustand.ereignisIds, ereignisId],
          audit: [...zuErg.zustand.audit, auditObj],
          historie: [...altHistorie, hisObj],
        });
        await store.setJSON(ABRECHNUNG_ZUSTAND_KEY, neuZustand);
        return { ok: true, status: 200, daten: { entwurf, versendet: false, liveFreigegeben: false } };
      }

      if (aktionEff === "versenden" || aktionEff === "mahnung_versenden") {
        if (daten.empfaenger !== undefined && daten.empfaenger !== null && daten.empfaenger !== "") {
          const empfCheck = empfaengerAdressePruefen(daten.empfaenger);
          if (!empfCheck.ok) {
            return { ok: false, status: 422, code: empfCheck.grund, fehler: "Empfängeradresse abgewiesen." };
          }
        }
        const zielRechnung = zuErg.zustand.rechnungen.find((x) => x.id === String(daten.rechnungId || ""));
        if (!zielRechnung) {
          return { ok: false, status: 404, code: "RECHNUNG_NICHT_GEFUNDEN", fehler: "Rechnung nicht gefunden." };
        }
        if (daten.mandantId !== undefined && daten.mandantId !== null && String(daten.mandantId) !== String(zielRechnung.mandantId)) {
          return { ok: false, status: 403, code: "MANDANT_ABWEICHUNG", fehler: "Mandant stimmt nicht mit der Rechnung überein." };
        }
        if (!istIsoDatum(stichtag)) {
          return { ok: false, status: 422, code: "DATUM_UNGUELTIG", fehler: "stichtag/datum muss JJJJ-MM-TT sein." };
        }
        const stufe = daten.stufe === undefined || daten.stufe === null ? 1 : daten.stufe;
        if (!Number.isInteger(stufe) || stufe < 0 || stufe > 3) {
          return { ok: false, status: 422, code: "MAHNSTUFE_UNGUELTIG", fehler: "Unbekannte Mahnstufe (erlaubt: 0, 1, 2, 3)." };
        }
        const saldo = rechnungSaldoBerechnen(zuErg.zustand, zielRechnung.id, { stichtag });
        const nutzeTestTransport = typeof versandTestTransport === "function" && !istProduktion();
        if (
          zielRechnung.istEntwurf === true
          || zielRechnung.inKlaerung === true
          || zielRechnung.mahnstopp === true
          || (!nutzeTestTransport && zielRechnung.istTestrechnung === true)
          || saldo.offenerSaldoCent <= 0
          || saldo.status === "bezahlt"
          || saldo.status === "storniert"
          || saldo.status === "erstattet"
        ) {
          return {
            ok: false,
            status: 409,
            code: zielRechnung.istEntwurf === true ? "RECHNUNG_IST_ENTWURF" : "MAHNUNG_GESTOPPT",
            fehler: zielRechnung.istEntwurf === true
              ? "Für eine Entwurfsrechnung kann keine Mahnung versendet werden."
              : "Rechnung ist ausgeglichen, storniert, gestoppt oder in Klärung.",
          };
        }
        if (zuErg.zustand.mahnverlauf.some((m) => m.rechnungId === zielRechnung.id && m.stufe === stufe)) {
          return {
            ok: false,
            status: 409,
            code: "DOPPELVERSAND_BLOCKIERT",
            fehler: "Diese Mahnstufe wurde für die Rechnung bereits versendet.",
          };
        }
        const empfErg = await kundenEmpfaengerAusStore(store, zielRechnung.mandantId, daten.kundeId);
        if (!empfErg.ok) return empfErg;
        // Ohne versandTestTransport nutzt mahnungVersenden() denselben post.mjs/post-smtp.mjs-Adapter
        // hinter AUTO_MAHNUNG_LIVE_FREIGEGEBEN = false.
        // Kanonischer Idempotenzschlüssel wird serverseitig in mahnungVersenden() erzwungen (nie aus daten.idempotenzKey).
        const versandErg = await mahnungVersenden(store, {
          mandantId: zielRechnung.mandantId,
          empfaenger: empfErg.empfaenger,
          rechnungNummer: zielRechnung.rechnungsNummer,
          stufe,
          ...(typeof daten.betreff === "string" && daten.betreff.length > 0 ? { betreff: daten.betreff } : {}),
          ...(typeof daten.text === "string" && daten.text.length > 0 ? { text: daten.text } : {}),
          rechnungsDatum: zielRechnung.ausgestelltAm,
          faelligAm: zielRechnung.faelligAm,
          offenerSaldoCent: saldo.offenerSaldoCent,
          mahngebuehrCent: 0,
          zeit: jetztIso,
        }, nutzeTestTransport ? { testTransport: true, sendeMail: versandTestTransport } : {});
        if (!versandErg.ok) {
          const code = typeof versandErg.code === "string" ? versandErg.code : "VERSAND_FEHLGESCHLAGEN";
          const status = code === "VERSAND_FEHLGESCHLAGEN" && versandErg.klasse === "dauerhaft"
            ? 422
            : fehlerStatusFuerCode(code);
          return {
            ok: false,
            status,
            code,
            fehler: versandErg.fehler || "Mahnungsversand wurde abgewiesen.",
            details: versandFehlerDetails(versandErg),
          };
        }
        const stufeMeta = STANDARD_MAHNSTUFEN.find((s) => s.stufe === stufe);
        const mahnEintrag = {
          id: `wr06-mh-${zuErg.zustand.mahnverlauf.length + 1}`,
          rechnungId: zielRechnung.id,
          mandantId: zielRechnung.mandantId,
          stufe,
          schluessel: stufeMeta ? stufeMeta.schluessel : `stufe_${stufe}`,
          datum: stichtag,
          mahngebuehrCent: 0,
          offenerSaldoCent: saldo.offenerSaldoCent,
          urheber: sitzung.akteur,
          status: "gesendet",
          versendet: true,
          idempotenzKey: versandErg.idempotenzKey,
          ...(nutzeTestTransport ? { testTransport: true } : {}),
        };
        const auditObj = auditDetailsBereinigen({
          id: `wr06-aud-${zuErg.zustand.audit.length + 1}`,
          zeit: stichtag,
          aktion: "mahnung_versendet",
          mandantId: zielRechnung.mandantId,
          rechnungId: zielRechnung.id,
          stufe,
          versendet: true,
          idempotenzKey: versandErg.idempotenzKey,
          ...(nutzeTestTransport ? { testTransport: true } : {}),
          urheber: sitzung.akteur,
        });
        const altHistorie = Array.isArray(zuErg.zustand.historie) ? zuErg.zustand.historie : [];
        const hisObj = auditDetailsBereinigen({
          id: `wr06-his-${altHistorie.length + 1}`,
          datum: stichtag,
          aktion: "mahnung_versendet",
          mandantId: zielRechnung.mandantId,
          rechnungId: zielRechnung.id,
          stufe,
          versendet: true,
          idempotenzKey: versandErg.idempotenzKey,
          ...(nutzeTestTransport ? { testTransport: true } : {}),
          urheber: sitzung.akteur,
        });
        const neuZustand = zustandErstellen({
          ...zuErg.zustand,
          mahnverlauf: [...zuErg.zustand.mahnverlauf, mahnEintrag],
          audit: [...zuErg.zustand.audit, auditObj],
          historie: [...altHistorie, hisObj],
        });
        await store.setJSON(ABRECHNUNG_ZUSTAND_KEY, neuZustand);
        return {
          ok: true,
          status: 200,
          daten: {
            ...versandErg,
            mahnung: mahnEintrag,
            rechnungId: zielRechnung.id,
            rechnungNummer: zielRechnung.rechnungsNummer,
            testTransport: nutzeTestTransport,
          },
        };
      }

      const erg = mahnungAusloesen(zuErg.zustand, {
        ...daten,
        stichtag: typeof daten.stichtag === "string" ? daten.stichtag : heuteAusIso(jetztIso),
        urheber: sitzung.akteur,
        liveFreigegeben: false,
      });
      if (!erg.ok) {
        const code = typeof erg.code === "string" ? erg.code : "MAHNUNG_FEHLER";
        return { ok: false, status: fehlerStatusFuerCode(code), code, fehler: erg.fehler || "Mahnung abgewiesen." };
      }
      return { ok: false, status: 403, code: "AUTO_MAHNUNG_GESPERRT", fehler: "Automatisches Mahnwesen ist nicht freigegeben." };
    });
  },

  async korrekturenLesenFn({ store, qaRaum, qaMandanten }) {
    const zuErg = await kanonischerZustandAusStore(store, { qaRaum });
    if (!zuErg.ok) return zuErg;
    const zustand = qaRaum && qaMandanten ? await zustandFuerQaFiltern(store, zuErg.zustand, qaRaum, qaMandanten) : zuErg.zustand;
    return { ok: true, daten: { eintraege: zustand.korrekturBelege } };
  },

  async korrekturFn({ store, aktion, daten, sitzung, vorgangId, jetztIso }) {
    return unterRaumsperre(ABRECHNUNG_ZUSTAND_SPERRE, async () => {
      const zuErg = await zustandAusStore(store);
      if (!zuErg.ok) return zuErg;
      if (aktion === "zahlung") {
        const modusRoh = daten.modus === undefined || daten.modus === null
          ? "test"
          : (typeof daten.modus === "string" ? daten.modus.trim().toLowerCase() : "");
        const quelleRoh = daten.quelle === undefined || daten.quelle === null
          ? ""
          : (typeof daten.quelle === "string" ? daten.quelle.trim().toLowerCase() : "__ungueltig__");
        const zahlungsDatum = typeof daten.datum === "string" ? daten.datum : heuteAusIso(jetztIso);
        const zielRechnung = zuErg.zustand.rechnungen.find((x) => x.id === String(daten.rechnungId || ""));
        if (modusRoh !== "test") {
          const zPruef = pruefeZahlungsFreigabe("LIVE_ZAHLUNG_FREIGEGEBEN", { datum: zahlungsDatum });
          const bPruef = pruefeZahlungsFreigabe("BUCHUNG_AKTIV", { datum: zahlungsDatum });
          if (!zPruef.aktiv || !bPruef.aktiv) {
            const sperre = !zPruef.aktiv ? zPruef : bPruef;
            return {
              ok: false,
              status: 403,
              code: sperre.code === "RUECKWIRKENDER_EINZUG_GESPERRT" ? "RUECKWIRKUNG_GESPERRT" : "LIVE_GESPERRT",
              fehler: sperre.code === "RUECKWIRKENDER_EINZUG_GESPERRT"
                ? sperre.grund
                : "Nur Test-Zahlungsbuchungen sind freigegeben (LIVE_ZAHLUNG_FREIGEGEBEN=false).",
            };
          }
          if (modusRoh !== "produktiv") {
            return { ok: false, status: 400, code: "MODUS_UNGUELTIG", fehler: "Erlaubte Modi: test, produktiv." };
          }
        }
        const istExterneQuelle = quelleRoh !== "" && quelleRoh !== "manuell" && quelleRoh !== "test";
        if (istExterneQuelle) {
          const zPruef = pruefeZahlungsFreigabe("LIVE_ZAHLUNG_FREIGEGEBEN", { datum: zahlungsDatum });
          const bPruef = pruefeZahlungsFreigabe("BUCHUNG_AKTIV", { datum: zahlungsDatum });
          const istSepaQuelle = quelleRoh === "sepa" || quelleRoh === "sepa_lastschrift" || quelleRoh === "lastschrift";
          const sPruef = istSepaQuelle ? pruefeZahlungsFreigabe("SEPA_AUTO_EINZUG_ERLAUBT", { datum: zahlungsDatum }) : { aktiv: true, code: null, grund: null };
          if (!zPruef.aktiv || !bPruef.aktiv || !sPruef.aktiv) {
            const sperre = !zPruef.aktiv ? zPruef : (!bPruef.aktiv ? bPruef : sPruef);
            return {
              ok: false,
              status: 403,
              code: sperre.code === "RUECKWIRKENDER_EINZUG_GESPERRT" ? "RUECKWIRKUNG_GESPERRT" : "LIVE_GESPERRT",
              fehler: sperre.code === "RUECKWIRKENDER_EINZUG_GESPERRT"
                ? sperre.grund
                : "Automatische oder externe Zahlungsbuchungen sind gesperrt (LIVE_ZAHLUNG_FREIGEGEBEN=false).",
            };
          }
        }
        if (!zielRechnung) {
          return { ok: false, status: 404, code: "NICHT_GEFUNDEN", fehler: "Rechnung nicht gefunden." };
        }
        if (modusRoh === "produktiv" && zielRechnung.istTestrechnung === true) {
          return { ok: false, status: 403, code: "TEST_PRODUKTIV_TRENNUNG", fehler: "Produktive Zahlungsbuchung auf einer Testrechnung ist gesperrt." };
        }
        if (zielRechnung.istTestrechnung !== true) {
          const zPruef = pruefeZahlungsFreigabe("LIVE_ZAHLUNG_FREIGEGEBEN", {
            datum: zahlungsDatum,
            faelligkeitsDatum: zielRechnung.ausgestelltAm,
          });
          const bPruef = pruefeZahlungsFreigabe("BUCHUNG_AKTIV", {
            datum: zahlungsDatum,
            faelligkeitsDatum: zielRechnung.ausgestelltAm,
          });
          if (!zPruef.aktiv || !bPruef.aktiv) {
            const sperre = !zPruef.aktiv ? zPruef : bPruef;
            return {
              ok: false,
              status: 403,
              code: sperre.code === "RUECKWIRKENDER_EINZUG_GESPERRT" ? "RUECKWIRKUNG_GESPERRT" : "LIVE_GESPERRT",
              fehler: sperre.code === "RUECKWIRKENDER_EINZUG_GESPERRT"
                ? sperre.grund
                : "Zahlungsbuchungen auf Nicht-Testrechnungen sind gesperrt (LIVE_ZAHLUNG_FREIGEGEBEN=false).",
            };
          }
        }
        const istProduktiveBuchung = modusRoh === "produktiv" || zielRechnung.istTestrechnung !== true;
        const istSepaQuelle = quelleRoh === "sepa" || quelleRoh === "sepa_lastschrift" || quelleRoh === "lastschrift";
        if (istSepaQuelle && (zielRechnung.mandatsRef || daten.mandatReferenz)) {
          const mPruef = await mandatRechnungsStatusZusammenfassen(store, {
            raum: typeof zielRechnung.raum === "string" && zielRechnung.raum.trim() ? zielRechnung.raum.trim() : "standard",
            mandantId: daten.mandantId || zielRechnung.mandantId,
            vertragId: zielRechnung.vertragId || null,
            mandatsRef: daten.mandatReferenz || zielRechnung.mandatsRef || null,
            rechnungsNummer: zielRechnung.rechnungsNummer || null,
            rechnungId: zielRechnung.id || null,
            stichtag: zahlungsDatum,
          });
          if (!mPruef.mandatBelegt) {
            return {
              ok: false,
              status: 409,
              code: "MANDAT_NICHT_GEFUNDEN",
              fehler: "SEPA-Zahlung blockiert: referenziertes Mandat wurde nicht gefunden (fail-closed).",
            };
          }
          if (!mPruef.istEinzugsfaehig) {
            return {
              ok: false,
              status: 409,
              code: "MANDAT_NICHT_AKTIV",
              fehler: `SEPA-Zahlung blockiert: gespeichertes Mandat ist im Status „${mPruef.mandatStatus}“.`,
            };
          }
          if (mPruef.vorankuendigungAbstimmungErforderlich) {
            return {
              ok: false,
              status: 409,
              code: "ABSTIMMUNG_ERFORDERLICH",
              fehler: "Unklarer Vorankündigungs-Zustellstatus muss vor erneuter SEPA-Buchung abgestimmt werden.",
            };
          }
          if (
            !mPruef.vorankuendigungId
            || mPruef.vorankuendigungStatus === "entwurf"
            || mPruef.vorankuendigungStatus === "fehlgeschlagen"
            || mPruef.vorankuendigungStatus === "storniert"
            || !mPruef.vorankuendigungNachweisVorhanden
          ) {
            return {
              ok: false,
              status: 409,
              code: "PRE_NOTIFICATION_UNGUELTIG",
              fehler: "SEPA-Zahlung blockiert: gültige Pre-Notification mit Zustellnachweis fehlt (fail-closed).",
            };
          }
        }
        const erg = zahlungVerbuchen(zuErg.zustand, {
          ...daten,
          mandantId: daten.mandantId || zielRechnung.mandantId,
          waehrung: daten.waehrung || zielRechnung.waehrung,
          ereignisId: daten.ereignisId || vorgangId,
          art: typeof daten.art === "string" && daten.art.trim() ? daten.art.trim() : "zahlung",
          quelle: istExterneQuelle ? quelleRoh : "manuell",
          istTestbuchung: !istProduktiveBuchung,
          datum: zahlungsDatum,
          urheber: sitzung.akteur,
        });
        if (!erg.ok) {
          const code = typeof erg.code === "string" ? erg.code : "ZAHLUNG_FEHLER";
          return { ok: false, status: fehlerStatusFuerCode(code), code, fehler: erg.fehler || "Zahlungsbuchung abgewiesen." };
        }
        await store.setJSON(ABRECHNUNG_ZUSTAND_KEY, erg.zustand);
        return { ok: true, status: 201, daten: { buchung: erg.buchung, saldo: erg.saldo, istTestbuchung: !istProduktiveBuchung } };
      }
      if (aktion === "gegenbuchung") {
        const zielRechnung = zuErg.zustand.rechnungen.find((x) => x.id === String(daten.rechnungId || ""));
        if (!zielRechnung) {
          return { ok: false, status: 404, code: "NICHT_GEFUNDEN", fehler: "Rechnung nicht gefunden." };
        }
        const erg = zahlungVerbuchen(zuErg.zustand, {
          ...daten,
          mandantId: daten.mandantId || zielRechnung.mandantId,
          waehrung: daten.waehrung || zielRechnung.waehrung,
          ereignisId: daten.ereignisId || vorgangId,
          art: "erstattung",
          quelle: "manuell",
          referenz: daten.referenz || daten.ursprungsEreignisId || vorgangId,
          notiz: daten.notiz || (daten.ursprungsEreignisId ? `Gegenbuchung zu ${daten.ursprungsEreignisId}` : "Gegenbuchung"),
          datum: typeof daten.datum === "string" ? daten.datum : heuteAusIso(jetztIso),
          urheber: sitzung.akteur,
        });
        if (!erg.ok) {
          const code = typeof erg.code === "string" ? erg.code : "GEGENBUCHUNG_FEHLER";
          return { ok: false, status: fehlerStatusFuerCode(code), code, fehler: erg.fehler || "Gegenbuchung abgewiesen." };
        }
        await store.setJSON(ABRECHNUNG_ZUSTAND_KEY, erg.zustand);
        return { ok: true, status: 201, daten: { buchung: erg.buchung, saldo: erg.saldo } };
      }
      const zielRechnung = zuErg.zustand.rechnungen.find((x) => x.id === String(daten.rechnungId || ""));
      const eingabe = {
        ...daten,
        mandantId: daten.mandantId || (zielRechnung ? zielRechnung.mandantId : undefined),
        waehrung: daten.waehrung || (zielRechnung ? zielRechnung.waehrung : undefined),
        ereignisId: daten.ereignisId || vorgangId,
        korrekturNummer: daten.korrekturNummer || `KB-${vorgangId}`,
        datum: typeof daten.datum === "string" ? daten.datum : heuteAusIso(jetztIso),
        urheber: sitzung.akteur,
      };
      let erg;
      if (aktion === "storno") erg = stornoErstellen(zuErg.zustand, eingabe);
      else if (aktion === "teilkorrektur") erg = teilkorrekturErstellen(zuErg.zustand, eingabe);
      else if (aktion === "gutschrift") erg = gutschriftErstellen(zuErg.zustand, eingabe);
      else return { ok: false, status: 400, code: "AKTION_UNGUELTIG", fehler: "Erlaubte Aktionen: storno, teilkorrektur, gutschrift, zahlung, gegenbuchung." };
      if (!erg.ok) {
        const code = typeof erg.code === "string" ? erg.code : "KORREKTUR_FEHLER";
        return { ok: false, status: fehlerStatusFuerCode(code), code, fehler: erg.fehler || "Korrekturbeleg abgewiesen." };
      }
      await store.setJSON(ABRECHNUNG_ZUSTAND_KEY, erg.zustand);
      return { ok: true, status: 201, daten: { beleg: erg.beleg, saldo: erg.saldo } };
    });
  },

  async ausnahmenLesenFn({ store, query, qaRaum, qaMandanten }) {
    const erg = await ausnahmenAuflisten(store, {
      raum: qaRaum || query.raum || undefined,
      mandantId: query.mandantId || undefined,
      status: query.status || undefined,
      art: query.art || undefined,
    });
    if (!erg.ok) return erg;
    const eintraege = await qaListeFiltern(store, erg.eintraege, qaRaum, qaMandanten);
    return { ok: true, daten: { zusammenfassung: erg.zusammenfassung, eintraege } };
  },

  async ausnahmeFn({ store, aktion, daten, sitzung, vorgangId, jetztIso, qaRaum = null, qaMandanten = null }) {
    const id = typeof daten.id === "string" ? daten.id : (typeof daten.ausnahmeId === "string" ? daten.ausnahmeId : "");
    if (!id) return { ok: false, status: 422, code: "AUSNAHME_ID_FEHLT", fehler: "Ausnahme-ID fehlt." };
    const aktiverQaRaum = typeof qaRaum === "string" && qaRaum.trim() ? qaRaum.trim() : null;
    if (aktiverQaRaum) {
      if (!(qaMandanten instanceof Set)) {
        return { ok: false, status: 403, code: "KEINE_BERECHTIGUNG", fehler: "Zugriff außerhalb des zugewiesenen QA-Raums ist gesperrt." };
      }
      if (typeof daten.raum === "string" && daten.raum.trim() && daten.raum.trim() !== aktiverQaRaum) {
        return { ok: false, status: 403, code: "KEINE_BERECHTIGUNG", fehler: "Zugriff außerhalb des zugewiesenen QA-Raums ist gesperrt." };
      }
      if (typeof daten.mandantId === "string" && daten.mandantId.trim() && !qaMandanten.has(daten.mandantId.trim())) {
        return { ok: false, status: 403, code: "KEINE_BERECHTIGUNG", fehler: "Zugriff außerhalb des zugewiesenen QA-Raums ist gesperrt." };
      }
    }
    const opt = {
      akteur: sitzung.akteur,
      jetzt: jetztIso,
      raum: aktiverQaRaum || daten.raum || undefined,
      mandantId: daten.mandantId || undefined,
    };
    if (aktion === "klaerung" || aktion === "zur_klaerung") {
      return ausnahmeZurKlaerung(store, id, { ...opt, grund: daten.grund });
    }
    if (aktion === "erledigen") {
      return ausnahmeErledigen(store, id, { ...opt, notiz: daten.notiz });
    }
    if (aktion === "wiederholen") {
      const modusRoh = daten.modus === undefined || daten.modus === null
        ? "test"
        : (typeof daten.modus === "string" ? daten.modus.trim().toLowerCase() : "");
      if (modusRoh !== "test") {
        return { ok: false, status: 403, code: "LIVE_GESPERRT", fehler: "Nur Test-Ausnahme-Wiederholungen sind freigegeben." };
      }
      if (daten.rechnungVorlage !== undefined && daten.rechnungVorlage !== null) {
        if (!istObjekt(daten.rechnungVorlage) || hatVerbotenenSchluessel(daten.rechnungVorlage)) {
          return {
            ok: false,
            status: 400,
            code: "RECHNUNG_VORLAGE_UNGUELTIG",
            fehler: "rechnungVorlage muss ein gültiges Objekt ohne unzulässige Schlüssel sein.",
          };
        }
      }
      const { modus: _ignVorlageModus, ...vorlage } = istObjekt(daten.rechnungVorlage) ? daten.rechnungVorlage : {};
      const archivierte = new Map();
      const erstellenUndArchivieren = rechnungFuerLaufErstellenUndArchivieren(store, {
        vorlage,
        archivierte,
        jetztIso,
      });
      return ausnahmeWiederholen(store, id, {
        ...opt,
        sofort: daten.sofort === true,
        wiederholenFn: async (eintrag) => {
          if (aktiverQaRaum && (eintrag.raum !== aktiverQaRaum || !qaMandanten.has(eintrag.mandantId))) {
            return {
              ok: false,
              wiederholbar: false,
              code: "KEINE_BERECHTIGUNG",
              fehler: "Zugriff außerhalb des zugewiesenen QA-Raums ist gesperrt.",
            };
          }
          if (eintrag.art === "zahlungs_timeout" || eintrag.art === "zahlung_unklar") {
            return {
              ok: false,
              wiederholbar: false,
              code: "NICHT_WIEDERHOLBAR",
              fehler: "Unklare Zahlung / Timeout darf nicht automatisch wiederholt werden.",
            };
          }
          if (eintrag.art === "rechnungslauf") {
            if (!eintrag.monat || !eintrag.raum || !eintrag.mandantId) {
              return {
                ok: false,
                wiederholbar: false,
                code: "WIEDERHOLUNG_DATEN_UNVOLLSTAENDIG",
                fehler: "Monat, Raum oder Mandant fehlen für die Rechnungslauf-Wiederholung.",
              };
            }
            const autoErg = await laufKundenAusStoreLaden(store, eintrag.monat, {
              qaRaum: aktiverQaRaum,
              qaMandanten,
              stichtag: heuteAusIso(jetztIso),
            });
            const treffer = autoErg && autoErg.ok === true
              ? autoErg.kunden.find((k) => k.mandantId === eintrag.mandantId && k.raum === eintrag.raum)
              : null;
            const kunde = {
              ...(treffer || {}),
              raum: eintrag.raum,
              mandantId: eintrag.mandantId,
            };
            const erg = await einzelKundeWiederholen(store, {
              modus: "test",
              monat: eintrag.monat,
              kunde,
              jetzt: jetztIso,
              ausfuehrungsId: vorgangId,
              rechnungErstellenFn: erstellenUndArchivieren,
            });
            if (erg && erg.ok === true) return erg;
            const code = erg && typeof erg.code === "string" ? erg.code : "RECHNUNGSLAUF_FEHLER";
            return {
              ok: false,
              wiederholbar: code !== "NICHT_WIEDERHOLBAR" && code !== "LIVE_GESPERRT" && code !== "MODUS_UNGUELTIG",
              code,
              fehler: (erg && erg.fehler) || "Einzelkunden-Wiederholung fehlgeschlagen.",
            };
          }
          if (eintrag.art === "versand") {
            if (!autoRechnungsversandLiveFreigegeben()) {
              return {
                ok: false,
                wiederholbar: false,
                code: "VERSAND_LIVE_GESPERRT",
                fehler: "Versand-Wiederholung ist ohne Live-Freigabe (AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN=false) gesperrt.",
              };
            }
            return {
              ok: false,
              wiederholbar: false,
              code: "VERSAND_ADAPTER_NICHT_KONFIGURIERT",
              fehler: "Für die automatische Versand-Wiederholung aus der Ausnahmewarteschlange fehlt der Archiv-/Mailkontext.",
            };
          }
          if (eintrag.art === "bankimport") {
            return {
              ok: false,
              wiederholbar: false,
              code: "BANKIMPORT_MANUELL_ERFORDERLICH",
              fehler: "Bankimport-Ausnahmen erfordern eine manuelle Prüfung im Bankabgleich.",
            };
          }
          return {
            ok: false,
            wiederholbar: false,
            code: "ART_NICHT_WIEDERHOLBAR",
            fehler: "Für diese Ausnahmeart ist kein automatischer Wiederholungsadapter verfügbar.",
          };
        },
      });
    }
    return { ok: false, status: 400, code: "AKTION_UNGUELTIG", fehler: "Erlaubte Aktionen: klaerung, erledigen, wiederholen." };
  },

  async excelVorschauFn({ store, daten, jetztIso }) {
    const rohB64 = typeof daten.xlsxBase64 === "string"
      ? daten.xlsxBase64
      : (typeof daten.dateiBase64 === "string"
          ? daten.dateiBase64
          : (typeof daten.inhaltBase64 === "string" ? daten.inhaltBase64 : ""));
    const b64 = rohB64.replace(/\s+/g, "");
    if (!b64) {
      return {
        ok: false,
        status: 422,
        code: "XLSX_BASE64_UNGUELTIG",
        fehler: "Erwartet xlsxBase64 mit gültigem Base64-Inhalt.",
      };
    }
    if (b64.length > EXCEL_IMPORT_MAX_BYTES) {
      return {
        ok: false,
        status: 413,
        code: "ZU_GROSS",
        fehler: "Base64-Inhalt überschreitet das zulässige Größenlimit (max. 1 MiB Base64 / ca. 740 KiB .xlsx-Datei roh).",
        details: {
          maxBase64Bytes: EXCEL_IMPORT_MAX_BYTES,
          maxDateiBytesEmpfohlen: EXCEL_IMPORT_ROH_EMPFOHLEN_BYTES,
        },
      };
    }
    if (b64.length % 4 !== 0 || !BASE64_RE.test(b64)) {
      return {
        ok: false,
        status: 422,
        code: "XLSX_BASE64_UNGUELTIG",
        fehler: "Erwartet xlsxBase64 mit gültigem Base64-Inhalt.",
      };
    }
    const buf = Buffer.from(b64, "base64");
    if (buf.length > EXCEL_IMPORT_MAX_BYTES) {
      return {
        ok: false,
        status: 413,
        code: "ZU_GROSS",
        fehler: "Datei überschreitet das zulässige Größenlimit (max. 1 MiB).",
        details: { maxDateiBytes: EXCEL_IMPORT_MAX_BYTES },
      };
    }
    const kErg = await listeAusStore(store, ABRECHNUNG_KUNDEN_KEY);
    if (!kErg.ok) return kErg;
    const vErg = await listeAusStore(store, ABRECHNUNG_VERTRAEGE_KEY);
    if (!vErg.ok) return vErg;
    const vorschau = excelV4ImportVorschau(buf, {
      bestehendeKunden: kErg.eintraege,
      bestehendeVertraege: vErg.eintraege,
      maxBytes: EXCEL_IMPORT_MAX_BYTES,
    });
    if (!vorschau.ok) {
      const erster = Array.isArray(vorschau.fehler) && vorschau.fehler[0] ? vorschau.fehler[0] : null;
      const code = erster && typeof erster.code === "string" ? erster.code : "EXCEL_IMPORT_UNGUELTIG";
      return {
        ok: false,
        status: 422,
        code,
        fehler: (erster && erster.meldung) || "Excel-V4-Vorschau fehlgeschlagen.",
      };
    }
    const vorschauId = neueId("vor");
    const neuerEintrag = { vorschau, erstelltAm: jetztIso };
    const speicherErg = await unterRaumsperre("@abrechnung-excel-import", async () => {
      const speicher = await importVorschauSpeicherLaden(store);
      if (!speicher.ok) return speicher;
      const plan = importVorschauIndexPlanen(speicher, jetztIso, {
        extraId: vorschauId,
        extraEintrag: neuerEintrag,
      });
      if (!plan.ok) return plan;
      let einzelCommitOk = false;
      let indexCommitOk = false;
      let legacyCommitOk = false;
      const migrierteKeys = [];
      try {
        for (const [altId, altEintrag] of plan.migrieren) {
          const altKey = importVorschauEinzelKey(altId);
          await store.setJSON(altKey, altEintrag);
          migrierteKeys.push(altKey);
        }
        await store.setJSON(importVorschauEinzelKey(vorschauId), neuerEintrag);
        einzelCommitOk = true;
        await store.setJSON(ABRECHNUNG_IMPORT_VORSCHAU_INDEX_KEY, plan.indexObjekt);
        indexCommitOk = true;
        if (plan.legacyLeeren) {
          await store.setJSON(ABRECHNUNG_IMPORT_VORSCHAU_KEY, {});
          legacyCommitOk = true;
        }
      } catch {
        let rollbackOk = true;
        if (legacyCommitOk) {
          try {
            await snapshotZuruecksetzen(store, ABRECHNUNG_IMPORT_VORSCHAU_KEY, speicher.legacyExistierte, speicher.legacyRoh);
          } catch {
            rollbackOk = false;
          }
        }
        if (indexCommitOk) {
          try {
            await snapshotZuruecksetzen(store, ABRECHNUNG_IMPORT_VORSCHAU_INDEX_KEY, speicher.indexExistierte, speicher.indexRoh);
          } catch {
            rollbackOk = false;
          }
        }
        if (einzelCommitOk) {
          try {
            await snapshotZuruecksetzen(store, importVorschauEinzelKey(vorschauId), false, null);
          } catch {
            rollbackOk = false;
          }
        }
        for (const altKey of migrierteKeys) {
          try {
            await snapshotZuruecksetzen(store, altKey, false, null);
          } catch {
            rollbackOk = false;
          }
        }
        return {
          ok: false,
          status: 503,
          code: rollbackOk ? "EXCEL_IMPORT_SPEICHERFEHLER" : "EXCEL_IMPORT_ROLLBACK_FEHLER",
          fehler: rollbackOk
            ? "Vorschau konnte nicht gespeichert werden; vorheriger Stand wurde vollständig wiederhergestellt."
            : "Vorschau und automatisches Zurücksetzen sind fehlgeschlagen (manuelle Prüfung erforderlich).",
        };
      }
      await importVorschauenLoeschenNachCommit(store, plan.zuLoeschen);
      return { ok: true };
    });
    if (!speicherErg.ok) return speicherErg;
    return { ok: true, daten: { vorschauId, ...vorschau } };
  },

  async excelUebernehmenFn({ store, daten, jetztIso }) {
    const vorschauId = typeof daten.vorschauId === "string" ? daten.vorschauId.trim() : "";
    const modusRoh = typeof daten.modus === "string" ? daten.modus.trim().toLowerCase() : "vorschau";
    if (modusRoh === "produktiv") {
      return {
        ok: false,
        status: 403,
        code: "LIVE_GESPERRT",
        fehler: "Produktive Übernahme ist gesperrt.",
      };
    }
    const modus = modusRoh === "test" ? "test" : "vorschau";
    const bestaetigt = daten.vorschauBestaetigt === true;

    if (modus !== "test" || !bestaetigt) {
      const gelesen = await importVorschauEintragLesen(store, vorschauId);
      if (!gelesen.ok) return gelesen;
      const eintrag = gelesen.eintrag;
      const jetztMs = Number.isFinite(Date.parse(jetztIso)) ? Date.parse(jetztIso) : 0;
      if (!eintrag || !istObjekt(eintrag.vorschau) || importVorschauIstAbgelaufen(eintrag, jetztMs)) {
        return { ok: false, status: 404, code: "NICHT_GEFUNDEN", fehler: "Import-Vorschau nicht gefunden." };
      }
      const erg = excelV4ImportUebernehmen(eintrag.vorschau, { bestaetigt, modus });
      if (!erg.ok) {
        const code = typeof erg.code === "string" ? erg.code : "EXCEL_UEBERNAHME_FEHLER";
        return { ok: false, status: fehlerStatusFuerCode(code), code, fehler: erg.fehler || "Import-Übernahme abgewiesen." };
      }
      return { ok: true, daten: erg };
    }

    const spaltenWert = (row, kandidaten) => {
      if (!istObjekt(row)) return null;
      for (const k of kandidaten) {
        if (hasOwn(row, k) && row[k] !== null && row[k] !== undefined && String(row[k]).trim() !== "") {
          const ber = textOhneKlartextIban(String(row[k]).trim());
          return STEUERZEICHEN_RE.test(ber) ? null : ber;
        }
      }
      return null;
    };
    const normWert = (wert) => (wert === null || wert === undefined ? "" : String(wert).trim().toLowerCase().replace(/\s+/g, " "));
    const kundenNrNorm = (roh) => kanonischeIdNormalisieren(roh, "kundenNummer") || kanonischeIdNormalisieren(roh, "kundeId");
    const sicherKurzText = (wert, max = 40) => (
      typeof wert === "string" && wert.length > 0 && wert.length <= max && !STEUERZEICHEN_RE.test(wert) ? wert : null
    );

    return unterRaumsperre("@abrechnung-excel-import", async () => {
      const gelesen = await importVorschauEintragLesen(store, vorschauId);
      if (!gelesen.ok) return gelesen;
      const { eintrag, einzelExistierte, speicher } = gelesen;
      const jetztMs = Number.isFinite(Date.parse(jetztIso)) ? Date.parse(jetztIso) : 0;
      if (!eintrag || !istObjekt(eintrag.vorschau) || importVorschauIstAbgelaufen(eintrag, jetztMs)) {
        return { ok: false, status: 404, code: "NICHT_GEFUNDEN", fehler: "Import-Vorschau nicht gefunden." };
      }
      if (hatVerbotenenSchluessel(eintrag.vorschau)) {
        return { ok: false, status: 422, code: "VORSCHAU_UNGUELTIG", fehler: "Import-Vorschau enthält unzulässige Schlüssel." };
      }

      const strukturCheck = excelV4ImportUebernehmen(
        { ...eintrag.vorschau, dubletten: [] },
        { bestaetigt: true, modus: "vorschau" },
      );
      if (!strukturCheck.ok) {
        const code = typeof strukturCheck.code === "string" ? strukturCheck.code : "EXCEL_UEBERNAHME_FEHLER";
        return { ok: false, status: fehlerStatusFuerCode(code), code, fehler: strukturCheck.fehler || "Import-Übernahme abgewiesen." };
      }

      const rohKunden = Array.isArray(eintrag.vorschau.blaetter?.Kunden?.eintraege)
        ? eintrag.vorschau.blaetter.Kunden.eintraege
        : [];
      const rohVertraege = Array.isArray(eintrag.vorschau.blaetter?.Vertraege?.eintraege)
        ? eintrag.vorschau.blaetter.Vertraege.eintraege
        : [];
      const quelleHash = eintrag.vorschau.quelleHash;

      if (eintrag.uebernommen === true) {
        const duplikate = [];
        for (const row of rohKunden) {
          const kNr = spaltenWert(row, ["Kunden-ID", "kundenNr", "kundenNummer", "kundeId"]) || "";
          const mId = spaltenWert(row, ["CENTRIC Betriebs-ID", "mandantId"]) || "";
          duplikate.push({
            blatt: "Kunden",
            art: kNr ? "kundenNummer" : "mandantId",
            schluessel: normWert(kNr || mId),
            zeile: istObjekt(row) && Number.isInteger(row._zeile) ? row._zeile : null,
            grund: "bereits_uebernommen",
          });
        }
        for (const row of rohVertraege) {
          const vId = spaltenWert(row, ["Vertrags-ID", "vertragId", "vertragsId"]) || "";
          duplikate.push({
            blatt: "Vertraege",
            art: "vertragId",
            schluessel: normWert(vId),
            zeile: istObjekt(row) && Number.isInteger(row._zeile) ? row._zeile : null,
            grund: "bereits_uebernommen",
          });
        }
        return {
          ok: true,
          daten: {
            ok: true,
            ausgefuehrt: false,
            persistiert: false,
            bereitsUebernommen: true,
            modus: "test",
            vorschauId,
            quelleHash,
            uebernommenAm: eintrag.uebernommenAm || null,
            kundenAnzahl: 0,
            vertraegeAnzahl: 0,
            angelegteKundenIds: [],
            angelegteVertraegeIds: [],
            duplikate,
            uebersprungeneKunden: rohKunden.length,
            uebersprungeneVertraege: rohVertraege.length,
          },
        };
      }

      const kundenRoh = await store.get(ABRECHNUNG_KUNDEN_KEY, { type: "json" });
      const kundenExistierte = kundenRoh !== null && kundenRoh !== undefined;
      if (kundenExistierte && !Array.isArray(kundenRoh)) {
        return { ok: false, status: 503, code: "STORE_BESCHAEDIGT", fehler: "Abrechnungsliste ist beschädigt (fail-closed)." };
      }
      const vertraegeRoh = await store.get(ABRECHNUNG_VERTRAEGE_KEY, { type: "json" });
      const vertraegeExistierte = vertraegeRoh !== null && vertraegeRoh !== undefined;
      if (vertraegeExistierte && !Array.isArray(vertraegeRoh)) {
        return { ok: false, status: 503, code: "STORE_BESCHAEDIGT", fehler: "Abrechnungsliste ist beschädigt (fail-closed)." };
      }
      const kundenAlt = kundenExistierte ? [...kundenRoh] : [];
      const vertraegeAlt = vertraegeExistierte ? [...vertraegeRoh] : [];

      const bestehendKundeByNr = new Map();
      const bestehendKundeByMandant = new Map();
      const bestehendKundeByNamePlz = new Map();
      const gueltigKundenNr = new Map();
      for (const k of kundenAlt) {
        if (!istObjekt(k)) continue;
        const nr = k.kundenNr || k.kundenNummer || k.kundeId || "";
        const mId = k.mandantId || "";
        const name = k.unternehmensname || k.firma || "";
        const plz = (istObjekt(k.rechnungsAnschrift) && k.rechnungsAnschrift.plz) || k.plz || "";
        const nrN = normWert(nr);
        const mN = normWert(mId);
        if (nrN && !bestehendKundeByNr.has(nrN)) bestehendKundeByNr.set(nrN, k);
        if (mN && !bestehendKundeByMandant.has(mN)) bestehendKundeByMandant.set(mN, k);
        if (nrN && mN && !gueltigKundenNr.has(nrN)) gueltigKundenNr.set(nrN, { kundenNr: String(nr), mandantId: String(mId) });
        const npN = name && plz ? `${normWert(name)}|${normWert(plz)}` : "";
        if (npN && !bestehendKundeByNamePlz.has(npN)) bestehendKundeByNamePlz.set(npN, k);
      }

      const bestehendVertragById = new Map();
      const bestehendVertragByAngebot = new Map();
      for (const v of vertraegeAlt) {
        if (!istObjekt(v)) continue;
        const vIdN = normWert(v.vertragId || v.vertragsId);
        const aIdN = normWert(v.angebotId);
        if (vIdN && !bestehendVertragById.has(vIdN)) bestehendVertragById.set(vIdN, v);
        if (aIdN && !bestehendVertragByAngebot.has(aIdN)) bestehendVertragByAngebot.set(aIdN, v);
      }

      const jetztWert = typeof jetztIso === "string" && jetztIso ? jetztIso : null;
      const neueKunden = [];
      const angelegteKundenIds = [];
      const neueVertraege = [];
      const angelegteVertraegeIds = [];
      const duplikate = [];
      let uebersprungeneKunden = 0;
      let uebersprungeneVertraege = 0;

      const batchKundeByNr = new Map();
      const batchKundeByMandant = new Map();
      const batchKundeByNamePlz = new Map();

      for (const row of rohKunden) {
        if (!istObjekt(row) || hatVerbotenenSchluessel(row)) {
          return { ok: false, status: 422, code: "EXCEL_IMPORT_UNGUELTIG", fehler: "Kundenzeile ist ungültig oder enthält unzulässige Schlüssel." };
        }
        const kundenNr = kundenNrNorm(spaltenWert(row, ["Kunden-ID", "kundenNr", "kundenNummer", "kundeId"]));
        const mandantId = kanonischeIdNormalisieren(spaltenWert(row, ["CENTRIC Betriebs-ID", "mandantId"]), "mandantId");
        const firma = spaltenWert(row, ["Firma", "Unternehmensname", "unternehmensname", "firma"]);
        const zeile = Number.isInteger(row._zeile) ? row._zeile : null;
        if (!kundenNr || !mandantId || !firma) {
          return {
            ok: false,
            status: 422,
            code: "EXCEL_IMPORT_UNGUELTIG",
            fehler: `Kundenzeile${zeile ? ` ${zeile}` : ""}: Kunden-ID, CENTRIC Betriebs-ID (mandantId) und Firma sind Pflicht.`,
          };
        }
        const plz = spaltenWert(row, ["PLZ", "plz"]);
        const strasse = spaltenWert(row, ["Strasse", "Straße", "strasse"]);
        const ort = spaltenWert(row, ["Ort", "ort"]);
        const landRoh = spaltenWert(row, ["Land", "land"]);
        const land = landRoh ? landRoh.toUpperCase() : "DE";
        if (landRoh && !/^[A-Z]{2}$/.test(land)) {
          return { ok: false, status: 422, code: "EXCEL_IMPORT_UNGUELTIG", fehler: `Kundenzeile${zeile ? ` ${zeile}` : ""}: ungültiger Ländercode.` };
        }
        const raum = spaltenWert(row, ["Raum", "raum"]);
        if (raum && (!ID_RE.test(raum) || raum.includes(".."))) {
          return { ok: false, status: 422, code: "EXCEL_IMPORT_UNGUELTIG", fehler: `Kundenzeile${zeile ? ` ${zeile}` : ""}: ungültige Raumkennung.` };
        }
        const statusRoh = spaltenWert(row, ["Status", "status"]);
        const status = statusRoh ? sicherKurzText(statusRoh.toLowerCase(), 40) : null;
        if (statusRoh && !status) {
          return { ok: false, status: 422, code: "EXCEL_IMPORT_UNGUELTIG", fehler: `Kundenzeile${zeile ? ` ${zeile}` : ""}: ungültiger Status.` };
        }

        const kNrN = normWert(kundenNr);
        const mN = normWert(mandantId);
        const npN = plz ? `${normWert(firma)}|${normWert(plz)}` : "";

        const altByNr = bestehendKundeByNr.get(kNrN);
        if (altByNr && normWert(altByNr.mandantId) && normWert(altByNr.mandantId) !== mN) {
          return {
            ok: false,
            status: 422,
            code: "EXCEL_REFERENZ_UNGUELTIG",
            fehler: `Kunden-ID „${kundenNr}“ ist bereits mit einer abweichenden mandantId verknüpft.`,
          };
        }
        const altByM = bestehendKundeByMandant.get(mN);
        const altByMNr = altByM ? normWert(altByM.kundenNr || altByM.kundenNummer || altByM.kundeId) : "";
        if (altByM && altByMNr && altByMNr !== kNrN) {
          return {
            ok: false,
            status: 422,
            code: "EXCEL_REFERENZ_UNGUELTIG",
            fehler: `mandantId „${mandantId}“ ist bereits mit einer abweichenden Kunden-ID verknüpft.`,
          };
        }
        const batchByNr = batchKundeByNr.get(kNrN);
        if (batchByNr && normWert(batchByNr.mandantId) !== mN) {
          return {
            ok: false,
            status: 422,
            code: "EXCEL_REFERENZ_UNGUELTIG",
            fehler: `Widersprüchliche mandantId für Kunden-ID „${kundenNr}“ innerhalb des Imports.`,
          };
        }
        const batchByM = batchKundeByMandant.get(mN);
        if (batchByM && normWert(batchByM.kundenNr) !== kNrN) {
          return {
            ok: false,
            status: 422,
            code: "EXCEL_REFERENZ_UNGUELTIG",
            fehler: `Widersprüchliche Kunden-ID für mandantId „${mandantId}“ innerhalb des Imports.`,
          };
        }

        const dupArtAlt = altByM ? "mandantId" : (altByNr ? "kundenNummer" : (npN && bestehendKundeByNamePlz.has(npN) ? "name_plz" : null));
        if (dupArtAlt) {
          uebersprungeneKunden += 1;
          duplikate.push({
            blatt: "Kunden",
            art: dupArtAlt,
            schluessel: dupArtAlt === "mandantId" ? mN : (dupArtAlt === "kundenNummer" ? kNrN : npN),
            kundenNr,
            mandantId,
            zeile,
            grund: "bereits_vorhanden",
          });
          continue;
        }
        const dupArtBatch = batchByM ? "mandantId" : (batchByNr ? "kundenNummer" : (npN && batchKundeByNamePlz.has(npN) ? "name_plz" : null));
        if (dupArtBatch) {
          uebersprungeneKunden += 1;
          duplikate.push({
            blatt: "Kunden",
            art: dupArtBatch,
            schluessel: dupArtBatch === "mandantId" ? mN : (dupArtBatch === "kundenNummer" ? kNrN : npN),
            kundenNr,
            mandantId,
            zeile,
            grund: "batch_duplikat",
          });
          continue;
        }

        const kundeObj = auditDetailsBereinigen({
          kundeId: kundenNr,
          kundenNr,
          kundenNummer: kundenNr,
          mandantId,
          unternehmensname: firma,
          firma,
          ...(plz ? { plz } : {}),
          ...(strasse && plz && ort ? { rechnungsAnschrift: { strasse, plz, ort, land } } : {}),
          ...(raum ? { raum } : {}),
          ...(status ? { status } : {}),
          ...(zeile !== null ? { importZeile: zeile } : {}),
          importQuelle: "excel-v4",
          importHash: quelleHash,
          importiertAm: jetztWert,
          istTestimport: true,
        });
        neueKunden.push(kundeObj);
        angelegteKundenIds.push(kundenNr);
        batchKundeByNr.set(kNrN, kundeObj);
        batchKundeByMandant.set(mN, kundeObj);
        if (npN) batchKundeByNamePlz.set(npN, kundeObj);
        gueltigKundenNr.set(kNrN, { kundenNr, mandantId });
      }

      const batchVertragById = new Map();
      const batchVertragByAngebot = new Map();

      for (const row of rohVertraege) {
        if (!istObjekt(row) || hatVerbotenenSchluessel(row)) {
          return { ok: false, status: 422, code: "EXCEL_IMPORT_UNGUELTIG", fehler: "Vertragszeile ist ungültig oder enthält unzulässige Schlüssel." };
        }
        const vertragId = kanonischeIdNormalisieren(spaltenWert(row, ["Vertrags-ID", "vertragId", "vertragsId"]), "vertragId");
        const kundenNr = kundenNrNorm(spaltenWert(row, ["Kunden-ID", "kundenNr", "kundenNummer", "kundeId"]));
        const zeile = Number.isInteger(row._zeile) ? row._zeile : null;
        if (!vertragId || !kundenNr) {
          return {
            ok: false,
            status: 422,
            code: "EXCEL_REFERENZ_UNGUELTIG",
            fehler: `Vertragszeile${zeile ? ` ${zeile}` : ""}: Vertrags-ID und Kunden-ID sind Pflicht.`,
          };
        }
        const mandantIdInputRoh = spaltenWert(row, ["CENTRIC Betriebs-ID", "mandantId"]);
        const mandantIdInput = mandantIdInputRoh ? kanonischeIdNormalisieren(mandantIdInputRoh, "mandantId") : null;
        if (mandantIdInputRoh && !mandantIdInput) {
          return { ok: false, status: 422, code: "EXCEL_IMPORT_UNGUELTIG", fehler: `Vertragszeile${zeile ? ` ${zeile}` : ""}: ungültige mandantId.` };
        }

        const kNrN = normWert(kundenNr);
        const kundeRef = gueltigKundenNr.get(kNrN);
        if (!kundeRef) {
          return {
            ok: false,
            status: 422,
            code: "EXCEL_REFERENZ_UNGUELTIG",
            fehler: `Vertrag „${vertragId}“ verweist auf unbekannten Kunden „${kundenNr}“.`,
          };
        }
        if (mandantIdInput && normWert(mandantIdInput) !== normWert(kundeRef.mandantId)) {
          return {
            ok: false,
            status: 422,
            code: "EXCEL_REFERENZ_UNGUELTIG",
            fehler: `Vertrag „${vertragId}“: mandantId stimmt nicht mit Kunde „${kundenNr}“ überein.`,
          };
        }
        const mandantId = kundeRef.mandantId;
        const mN = normWert(mandantId);

        const altByM = bestehendKundeByMandant.get(mN);
        const altByMNr = altByM ? normWert(altByM.kundenNr || altByM.kundenNummer || altByM.kundeId) : "";
        if (altByM && altByMNr && altByMNr !== kNrN) {
          return { ok: false, status: 422, code: "EXCEL_REFERENZ_UNGUELTIG", fehler: `Vertrag „${vertragId}“: widersprüchliche Kunden-/Mandantenzuordnung.` };
        }
        const batchByM = batchKundeByMandant.get(mN);
        if (batchByM && normWert(batchByM.kundenNr) !== kNrN) {
          return { ok: false, status: 422, code: "EXCEL_REFERENZ_UNGUELTIG", fehler: `Vertrag „${vertragId}“: widersprüchliche Kunden-/Mandantenzuordnung.` };
        }

        const angebotIdRoh = spaltenWert(row, ["Angebots-ID", "angebotId"]);
        const angebotId = angebotIdRoh ? kanonischeIdNormalisieren(angebotIdRoh, "angebotId") : null;
        if (angebotIdRoh && !angebotId) {
          return { ok: false, status: 422, code: "EXCEL_IMPORT_UNGUELTIG", fehler: `Vertragszeile${zeile ? ` ${zeile}` : ""}: ungültige Angebots-ID.` };
        }
        const tarifRoh = spaltenWert(row, ["Tarif", "Tarif-ID", "tarif"]);
        const tarif = tarifRoh ? sicherKurzText(tarifRoh, 80) : null;
        if (tarifRoh && !tarif) {
          return { ok: false, status: 422, code: "EXCEL_IMPORT_UNGUELTIG", fehler: `Vertragszeile${zeile ? ` ${zeile}` : ""}: ungültiger Tarif.` };
        }
        const statusRoh = spaltenWert(row, ["Status", "status"]);
        const status = statusRoh ? sicherKurzText(statusRoh.toLowerCase(), 40) : "entwurf";
        if (statusRoh && !status) {
          return { ok: false, status: 422, code: "EXCEL_IMPORT_UNGUELTIG", fehler: `Vertragszeile${zeile ? ` ${zeile}` : ""}: ungültiger Status.` };
        }
        const beginnAmRoh = spaltenWert(row, ["Beginn", "Vertragsbeginn", "beginnAm", "gueltigAb"]);
        const beginnAm = beginnAmRoh && !istIsoDatum(beginnAmRoh) && /^\d{1,7}(?:\.\d+)?$/.test(beginnAmRoh)
          ? (excelSerienDatumZuIso(beginnAmRoh, { date1904: eintrag.vorschau.date1904 === true, plausibel: true }) || beginnAmRoh)
          : beginnAmRoh;
        if (beginnAm && !istIsoDatum(beginnAm)) {
          return { ok: false, status: 422, code: "EXCEL_IMPORT_UNGUELTIG", fehler: `Vertragszeile${zeile ? ` ${zeile}` : ""}: beginnAm muss JJJJ-MM-TT sein.` };
        }
        const raum = spaltenWert(row, ["Raum", "raum"]);
        if (raum && (!ID_RE.test(raum) || raum.includes(".."))) {
          return { ok: false, status: 422, code: "EXCEL_IMPORT_UNGUELTIG", fehler: `Vertragszeile${zeile ? ` ${zeile}` : ""}: ungültige Raumkennung.` };
        }

        const vIdN = normWert(vertragId);
        const aIdN = angebotId ? normWert(angebotId) : "";

        const altV = bestehendVertragById.get(vIdN);
        if (altV) {
          const altVKNr = normWert(altV.kundenNr || altV.kundenNummer || altV.kundeId);
          const altVMId = normWert(altV.mandantId);
          if ((altVKNr && altVKNr !== kNrN) || (altVMId && altVMId !== mN)) {
            return {
              ok: false,
              status: 422,
              code: "EXCEL_REFERENZ_UNGUELTIG",
              fehler: `Vertrag „${vertragId}“ ist bereits mit einem anderen Kunden oder Mandanten verknüpft.`,
            };
          }
        }
        const altVA = aIdN ? bestehendVertragByAngebot.get(aIdN) : null;
        if (altVA) {
          const altVAKNr = normWert(altVA.kundenNr || altVA.kundenNummer || altVA.kundeId);
          const altVAMId = normWert(altVA.mandantId);
          if ((altVAKNr && altVAKNr !== kNrN) || (altVAMId && altVAMId !== mN)) {
            return {
              ok: false,
              status: 422,
              code: "EXCEL_REFERENZ_UNGUELTIG",
              fehler: `Angebots-ID „${angebotId}“ ist bereits mit einem anderen Kunden oder Mandanten verknüpft.`,
            };
          }
        }
        const batchV = batchVertragById.get(vIdN);
        if (batchV && (normWert(batchV.kundenNr) !== kNrN || normWert(batchV.mandantId) !== mN)) {
          return {
            ok: false,
            status: 422,
            code: "EXCEL_REFERENZ_UNGUELTIG",
            fehler: `Widersprüchliche Verknüpfung für Vertrag „${vertragId}“ innerhalb des Imports.`,
          };
        }
        const batchVA = aIdN ? batchVertragByAngebot.get(aIdN) : null;
        if (batchVA && (normWert(batchVA.kundenNr) !== kNrN || normWert(batchVA.mandantId) !== mN)) {
          return {
            ok: false,
            status: 422,
            code: "EXCEL_REFERENZ_UNGUELTIG",
            fehler: `Widersprüchliche Verknüpfung für Angebots-ID „${angebotId}“ innerhalb des Imports.`,
          };
        }

        const dupArtAlt = altV ? "vertragId" : (altVA ? "angebotId" : null);
        if (dupArtAlt) {
          uebersprungeneVertraege += 1;
          duplikate.push({
            blatt: "Vertraege",
            art: dupArtAlt,
            schluessel: dupArtAlt === "vertragId" ? vIdN : aIdN,
            vertragId,
            kundenNr,
            mandantId,
            zeile,
            grund: "bereits_vorhanden",
          });
          continue;
        }
        const dupArtBatch = batchV ? "vertragId" : (batchVA ? "angebotId" : null);
        if (dupArtBatch) {
          uebersprungeneVertraege += 1;
          duplikate.push({
            blatt: "Vertraege",
            art: dupArtBatch,
            schluessel: dupArtBatch === "vertragId" ? vIdN : aIdN,
            vertragId,
            kundenNr,
            mandantId,
            zeile,
            grund: "batch_duplikat",
          });
          continue;
        }

        const vertragObj = auditDetailsBereinigen({
          vertragId,
          vertragsId: vertragId,
          kundenNr,
          kundeId: kundenNr,
          kundenNummer: kundenNr,
          mandantId,
          ...(angebotId ? { angebotId } : {}),
          ...(tarif ? { tarif } : {}),
          status,
          ...(beginnAm ? { beginnAm } : {}),
          ...(raum ? { raum } : {}),
          ...(zeile !== null ? { importZeile: zeile } : {}),
          importQuelle: "excel-v4",
          importHash: quelleHash,
          importiertAm: jetztWert,
          istTestimport: true,
        });
        neueVertraege.push(vertragObj);
        angelegteVertraegeIds.push(vertragId);
        batchVertragById.set(vIdN, vertragObj);
        if (aIdN) batchVertragByAngebot.set(aIdN, vertragObj);
      }

      const kundenGeschrieben = neueKunden.length > 0;
      const vertraegeGeschrieben = neueVertraege.length > 0;
      const kundenGesamt = kundenGeschrieben ? [...kundenAlt, ...neueKunden] : kundenAlt;
      const vertraegeGesamt = vertraegeGeschrieben ? [...vertraegeAlt, ...neueVertraege] : vertraegeAlt;

      const aktualisierterEintrag = {
        ...eintrag,
        uebernommen: true,
        uebernommenAm: jetztWert,
        uebernommenModus: "test",
        uebernommenErgebnis: {
          kundenAnzahl: angelegteKundenIds.length,
          vertraegeAnzahl: angelegteVertraegeIds.length,
          angelegteKundenIds,
          angelegteVertraegeIds,
          uebersprungeneKunden,
          uebersprungeneVertraege,
        },
      };
      const planNeu = importVorschauIndexPlanen(speicher, jetztWert, {
        extraId: vorschauId,
        extraEintrag: aktualisierterEintrag,
        behaltenId: vorschauId,
      });
      if (!planNeu.ok) return planNeu;

      let kundenCommitOk = false;
      let vertraegeCommitOk = false;
      let einzelCommitOk = false;
      let indexCommitOk = false;
      let legacyCommitOk = false;
      const migrierteKeys = [];
      try {
        if (kundenGeschrieben) {
          await store.setJSON(ABRECHNUNG_KUNDEN_KEY, kundenGesamt);
          kundenCommitOk = true;
        }
        if (vertraegeGeschrieben) {
          await store.setJSON(ABRECHNUNG_VERTRAEGE_KEY, vertraegeGesamt);
          vertraegeCommitOk = true;
        }
        for (const [altId, altEintrag] of planNeu.migrieren) {
          const altKey = importVorschauEinzelKey(altId);
          await store.setJSON(altKey, altEintrag);
          migrierteKeys.push(altKey);
        }
        await store.setJSON(importVorschauEinzelKey(vorschauId), aktualisierterEintrag);
        einzelCommitOk = true;
        await store.setJSON(ABRECHNUNG_IMPORT_VORSCHAU_INDEX_KEY, planNeu.indexObjekt);
        indexCommitOk = true;
        if (planNeu.legacyLeeren) {
          await store.setJSON(ABRECHNUNG_IMPORT_VORSCHAU_KEY, {});
          legacyCommitOk = true;
        }
      } catch {
        let rollbackOk = true;
        if (legacyCommitOk) {
          try {
            await snapshotZuruecksetzen(store, ABRECHNUNG_IMPORT_VORSCHAU_KEY, speicher.legacyExistierte, speicher.legacyRoh);
          } catch {
            rollbackOk = false;
          }
        }
        if (indexCommitOk) {
          try {
            await snapshotZuruecksetzen(store, ABRECHNUNG_IMPORT_VORSCHAU_INDEX_KEY, speicher.indexExistierte, speicher.indexRoh);
          } catch {
            rollbackOk = false;
          }
        }
        if (einzelCommitOk) {
          try {
            await snapshotZuruecksetzen(store, importVorschauEinzelKey(vorschauId), einzelExistierte, eintrag);
          } catch {
            rollbackOk = false;
          }
        }
        for (const altKey of migrierteKeys) {
          try {
            await snapshotZuruecksetzen(store, altKey, false, null);
          } catch {
            rollbackOk = false;
          }
        }
        if (vertraegeCommitOk) {
          try {
            await snapshotZuruecksetzen(store, ABRECHNUNG_VERTRAEGE_KEY, vertraegeExistierte, vertraegeAlt);
          } catch {
            rollbackOk = false;
          }
        }
        if (kundenCommitOk) {
          try {
            await snapshotZuruecksetzen(store, ABRECHNUNG_KUNDEN_KEY, kundenExistierte, kundenAlt);
          } catch {
            rollbackOk = false;
          }
        }
        return {
          ok: false,
          status: 503,
          code: rollbackOk ? "EXCEL_IMPORT_SPEICHERFEHLER" : "EXCEL_IMPORT_ROLLBACK_FEHLER",
          fehler: rollbackOk
            ? "Import fehlgeschlagen; vorheriger Stand wurde vollständig wiederhergestellt."
            : "Import und automatisches Zurücksetzen sind fehlgeschlagen (manuelle Prüfung erforderlich).",
        };
      }
      await importVorschauenLoeschenNachCommit(store, planNeu.zuLoeschen);

      return {
        ok: true,
        daten: {
          ok: true,
          ausgefuehrt: true,
          persistiert: true,
          bereitsUebernommen: false,
          modus: "test",
          vorschauId,
          quelleHash,
          kundenAnzahl: angelegteKundenIds.length,
          vertraegeAnzahl: angelegteVertraegeIds.length,
          angelegteKundenIds,
          angelegteVertraegeIds,
          duplikate,
          uebersprungeneKunden,
          uebersprungeneVertraege,
        },
      };
    });
  },

  async exportFn({ store, methode, query, daten, qaRaum, qaMandanten, jetztIso }) {
    const quelle = methode === "GET" ? query : (istObjekt(daten) ? daten : {});
    const art = typeof quelle.art === "string" && quelle.art.trim() ? quelle.art.trim() : "offene_posten";
    const format = typeof quelle.format === "string" && quelle.format.trim() ? quelle.format.trim() : "csv";
    if (!EXPORT_ARTEN.includes(art)) {
      return { ok: false, status: 422, code: "EXPORT_ART_UNGUELTIG", fehler: "Unbekannte Exportart." };
    }
    if (!EXPORT_FORMATE.includes(format)) {
      return { ok: false, status: 422, code: "EXPORT_FORMAT_UNGUELTIG", fehler: "Unbekanntes Exportformat." };
    }
    const zr = zeitraumAusEingabe(jetztIso, quelle);
    if (!zr.ok) return zr;
    const zuErg = await kanonischerZustandAusStore(store, { qaRaum });
    if (!zuErg.ok) return zuErg;
    const zustand = qaRaum && qaMandanten ? await zustandFuerQaFiltern(store, zuErg.zustand, qaRaum, qaMandanten) : zuErg.zustand;
    try {
      const erg = exportErzeugen({
        art,
        format,
        zustand,
        zeitraumVon: zr.zeitraumVon,
        zeitraumBis: zr.zeitraumBis,
        stichtag: zr.stichtag,
        waehrung: quelle.waehrung || null,
      });
      if (Buffer.isBuffer(erg.daten) || erg.daten instanceof Uint8Array) {
        const buf = Buffer.from(erg.daten);
        if (buf.byteLength > DOWNLOAD_MAX_BYTES) {
          return { ok: false, status: 413, code: "ZU_GROSS", fehler: "Export überschreitet das Download-Limit." };
        }
        return {
          ok: true,
          daten: {
            dateiname: erg.dateiname,
            mime: erg.mime,
            hinweis: erg.hinweis,
            zeilenAnzahl: erg.zeilenAnzahl,
            bytes: buf.byteLength,
            kodierung: "base64",
            inhaltBase64: buf.toString("base64"),
          },
        };
      }
      const text = String(erg.daten ?? "");
      const textBytes = Buffer.byteLength(text, "utf8");
      if (textBytes > DOWNLOAD_MAX_BYTES) {
        return { ok: false, status: 413, code: "ZU_GROSS", fehler: "Export überschreitet das Download-Limit." };
      }
      return {
        ok: true,
        daten: {
          dateiname: erg.dateiname,
          mime: erg.mime,
          hinweis: erg.hinweis,
          zeilenAnzahl: erg.zeilenAnzahl,
          bytes: textBytes,
          kodierung: "utf8",
          inhalt: text,
        },
      };
    } catch (e) {
      return {
        ok: false,
        status: 422,
        code: exportFehlerCode(e),
        fehler: exportFehlerText(e, "Export fehlgeschlagen."),
      };
    }
  },
});

function depFunktionAufloesen(deps, route, methode, aktionNorm) {
  if (route.bereich === "excel-import") {
    const depName = IMPORT_VORSCHAU_AKTIONEN.has(aktionNorm)
      ? "excelVorschauFn"
      : (IMPORT_BESTAETIGUNG_AKTIONEN.has(aktionNorm) ? "excelUebernehmenFn" : null);
    if (!depName) return null;
    if (hasOwn(deps, depName)) return typeof deps[depName] === "function" ? deps[depName] : null;
    return typeof STANDARD_ABRECHNUNG_DEPS[depName] === "function" ? STANDARD_ABRECHNUNG_DEPS[depName] : null;
  }
  if (methode === "GET") {
    if (hasOwn(deps, route.lesenDep)) {
      return typeof deps[route.lesenDep] === "function" ? deps[route.lesenDep] : null;
    }
    if (route.lesenDep && typeof STANDARD_ABRECHNUNG_DEPS[route.lesenDep] === "function") {
      return STANDARD_ABRECHNUNG_DEPS[route.lesenDep];
    }
    return null;
  }
  if (hasOwn(deps, route.schreibenDep)) {
    return typeof deps[route.schreibenDep] === "function" ? deps[route.schreibenDep] : null;
  }
  return route.schreibenDep && typeof STANDARD_ABRECHNUNG_DEPS[route.schreibenDep] === "function"
    ? STANDARD_ABRECHNUNG_DEPS[route.schreibenDep]
    : null;
}

async function qaWertFiltern(wert, { store, qaRaum, qaMandanten, einzelRaumCache, kandidaten, tiefe = 0, gesehen = new WeakSet() }) {
  if (wert === null || wert === undefined || typeof wert !== "object") return { ok: true, wert };
  if (tiefe > 8 || gesehen.has(wert)) return { ok: true, wert: null };
  gesehen.add(wert);
  try {
    const erlaubtFuerObjekt = async (obj) => {
      if (!istObjekt(obj)) return true;
      if (typeof obj.raum === "string" && obj.raum.trim() && obj.raum.trim() !== qaRaum) {
        return false;
      }
      if (obj.mandantId === undefined || obj.mandantId === null || obj.mandantId === "") {
        return true;
      }
      const mid = String(obj.mandantId);
      if (!qaMandanten.has(mid)) return false;
      const quelle = Array.isArray(kandidaten) && kandidaten.length ? kandidaten : [obj];
      if (!einzelRaumCache.has(mid) && brauchtEinzelRaumPruefung(quelle, qaRaum, mid)) {
        const raeume = await raeumeMitMandant(store, mid);
        einzelRaumCache.set(mid, istEinzelRaum(store, raeume, qaRaum));
      }
      return eintragPasstZuRaum(obj, qaRaum, mid, einzelRaumCache.get(mid) === true);
    };

    if (Array.isArray(wert)) {
      const aus = [];
      for (const el of wert) {
        if (istObjekt(el) && !(await erlaubtFuerObjekt(el))) continue;
        const gef = await qaWertFiltern(el, {
          store,
          qaRaum,
          qaMandanten,
          einzelRaumCache,
          kandidaten: Array.isArray(wert) ? wert : kandidaten,
          tiefe: tiefe + 1,
          gesehen,
        });
        if (gef.ok) aus.push(gef.wert);
      }
      return { ok: true, wert: aus };
    }

    if (!(await erlaubtFuerObjekt(wert))) {
      return { ok: false, wert: null };
    }
    const aus = {};
    for (const [k, v] of Object.entries(wert)) {
      if (VERBOTENE_SCHLUESSEL.has(k)) continue;
      const gef = await qaWertFiltern(v, {
        store,
        qaRaum,
        qaMandanten,
        einzelRaumCache,
        kandidaten: Array.isArray(v) ? v : kandidaten,
        tiefe: tiefe + 1,
        gesehen,
      });
      if (gef.ok) aus[k] = gef.wert;
    }
    return { ok: true, wert: aus };
  } finally {
    gesehen.delete(wert);
  }
}

function depErgebnisFehlerAntwort(erg) {
  const status = ERLAUBTE_DEP_FEHLERSTATUS.has(erg.status) ? erg.status : 422;
  const code = typeof erg.code === "string" && FEHLERCODE_RE.test(erg.code) ? erg.code : "ABRECHNUNG_FEHLER";
  const textRoh = typeof erg.fehler === "string" ? erg.fehler : "Die Aktion wurde abgewiesen.";
  const text = String(auditDetailsBereinigen(textRoh)).slice(0, 300) || "Die Aktion wurde abgewiesen.";
  const extra = {};
  if (istObjekt(erg.details)) {
    const sauberDetails = auditDetailsBereinigen(erg.details);
    if (istObjekt(sauberDetails)) extra.details = sauberDetails;
  }
  return fehler(status, code, text, extra);
}

/**
 * Erzeugt den fail-closed Betreiber-Handler für `/api/abrechnung/*`.
 * @param {Record<string, any>} [deps]
 */
export function erzeugeAbrechnungHandler(deps = {}) {
  const sitzungLesenFn = typeof deps.sitzungLesenFn === "function" ? deps.sitzungLesenFn : arbeitssitzungLesen;
  const sitzungBeendenFn = typeof deps.sitzungBeendenFn === "function" ? deps.sitzungBeendenFn : sitzungBeenden;
  const merkmalAusFn = typeof deps.merkmalAusFn === "function" ? deps.merkmalAusFn : merkmalAus;
  const betreiberPflichtFn = typeof deps.betreiberPflichtFn === "function" ? deps.betreiberPflichtFn : betreiberPflicht;
  const faktorPruefFn = typeof deps.faktorPruefFn === "function" ? deps.faktorPruefFn : betreiberFaktorFrisch;
  const bremseFn = typeof deps.bremseFn === "function" ? deps.bremseFn : bremse;
  const herkunftFn = typeof deps.herkunftFn === "function" ? deps.herkunftFn : herkunftErlaubt;
  const protokollFn = typeof deps.protokollFn === "function" ? deps.protokollFn : protokoll;
  const versandTestTransport = typeof deps.versandTestTransport === "function" && !istProduktion()
    ? deps.versandTestTransport
    : null;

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

  return async function abrechnungAnfrage(req) {
    let url;
    try {
      url = new URL(req.url);
    } catch {
      return fehler(400, "URL_UNGUELTIG", "Anfrage-URL ist ungültig.");
    }
    const pfad = url.pathname.replace(/\/+$/, "");
    const methode = (req.method || "GET").toUpperCase();

    const route = ROUTEN[pfad];
    if (!route) return fehler(404, "NICHT_GEFUNDEN", "Gibt es nicht.");
    if (!route.methoden.includes(methode)) return methodenFehler(route.methoden);

    if (methode === "POST" && !herkunftFn(req)) {
      return fehler(403, "HERKUNFT", "Diese Anfrage kommt nicht von der Anwendung.");
    }

    try {
      const store = deps.store || storeStandard();
      const sitzungErg = await sitzungLesenFn(req, { store });
      const s = sitzungErg && sitzungErg.sitzung;
      if (!s) return fehler(401, "NICHT_ANGEMELDET", "Nicht angemeldet.");
      if (
        s.demo === true
        || s.support === true
        || s.nurSicherung === true
        || s.intelligence === true
        || s.platzhalter === true
      ) {
        return fehler(403, "KEINE_BERECHTIGUNG", "Keine Berechtigung.");
      }
      if (s.rolle !== "betreiber") {
        return fehler(403, "KEINE_BERECHTIGUNG", "Nur für den Betreiber.");
      }
      if (betreiberPflichtFn() && s.zweifaktor !== true) {
        try {
          await sitzungBeendenFn(merkmalAusFn(req));
        } catch {
          return fehler(503, "NICHT_VERFUEGBAR", "Sitzung konnte nicht sicher beendet werden. Bitte erneut versuchen.");
        }
        return fehler(401, "ZWEIFAKTOR_PFLICHT", "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", {
          zweifaktor: "neu-anmelden",
        });
      }

      const k = kennungPerson(s);
      const b = await bremseFn(methode === "GET" ? "lesen" : "schreiben", k);
      if (!b || !b.frei) return zuVielAntwort(b ? b.wartet : 60);

      const qaRaum = qaBetreiberRaum(s);
      if (qaRaum && methode === "POST") {
        return fehler(
          403,
          "QA_RAUM_SCHREIBGESPERRT",
          "Im raumgebundenen QA-Modus sind Schreibaktionen auf der globalen Abrechnung gesperrt.",
        );
      }

      const jetzt = zeitAusDeps(deps);
      const akteur = akteurHash(s);

      if (methode === "GET") {
        const query = queryParameterSicher(url);
        if (query.modus !== undefined && query.modus !== "") {
          const modusNorm = query.modus.trim().toLowerCase();
          if (LIVE_MODI.has(modusNorm)) {
            await auditProtokollSchreiben(protokollFn, "abrechnung", k, "gesperrt", `Live-Modus auf ${route.bereich} abgewiesen`, { bereich: route.bereich });
            return fehler(
              403,
              "LIVE_GESPERRT",
              "Live-Ausführung ist durch harte Sperren geschlossen.",
              { sperren: sperrenStand() },
            );
          }
          if (!ERLAUBTE_MODI.has(modusNorm)) {
            return fehler(400, "MODUS_UNGUELTIG", "Erlaubte Modi: vorschau, test, entwurf, simulation, trockenlauf, aus.");
          }
        }
        for (const [qk, qv] of Object.entries(query)) {
          if (LIVE_BOOLEANS_LOWER.has(qk.toLowerCase()) && istLiveWahrWert(qv)) {
            await auditProtokollSchreiben(protokollFn, "abrechnung", k, "gesperrt", `Live-Schalter (${qk}) auf ${route.bereich} abgewiesen`, { bereich: route.bereich });
            return fehler(
              403,
              "LIVE_GESPERRT",
              `Außenwirkung (${qk}) ist durch harte Sperre geschlossen.`,
              { sperren: sperrenStand() },
            );
          }
        }

        const qaMandanten = qaRaum ? await qaRaumMandanten(store, qaRaum) : null;
        if (qaRaum && qaMandanten) {
          if (typeof query.raum === "string" && query.raum.trim() && query.raum.trim() !== qaRaum) {
            return fehler(403, "KEINE_BERECHTIGUNG", "Zugriff außerhalb des zugewiesenen QA-Raums ist gesperrt.");
          }
          if (typeof query.mandantId === "string" && query.mandantId.trim() && !qaMandanten.has(query.mandantId.trim())) {
            return fehler(403, "KEINE_BERECHTIGUNG", "Zugriff außerhalb des zugewiesenen QA-Raums ist gesperrt.");
          }
        }
        const leseFn = depFunktionAufloesen(deps, route, "GET", null);
        if (!leseFn) {
          return fehler(
            503,
            "MODUL_NICHT_VERBUNDEN",
            "Dieses Abrechnungsmodul ist in diesem Stand noch nicht eingebunden.",
            { bereich: route.bereich, sperren: sperrenStand() },
          );
        }

        const rawErg = await leseFn({
          store,
          methode: "GET",
          bereich: route.bereich,
          aktion: "liste",
          query,
          sitzung: { rolle: s.rolle, akteur },
          qaRaum,
          qaMandanten,
          jetztIso: jetzt,
          sperren: sperrenStand(),
        });
        if (rawErg && rawErg.ok === false) return depErgebnisFehlerAntwort(rawErg);

        let nutzdaten = rawErg && rawErg.ok === true && rawErg.daten !== undefined ? rawErg.daten : rawErg;
        if (qaRaum && qaMandanten) {
          const gef = await qaWertFiltern(nutzdaten, {
            store,
            qaRaum,
            qaMandanten,
            einzelRaumCache: new Map(),
            kandidaten: Array.isArray(nutzdaten) ? nutzdaten : [],
          });
          if (!gef.ok) {
            return fehler(403, "KEINE_BERECHTIGUNG", "Zugriff außerhalb des zugewiesenen QA-Raums ist gesperrt.");
          }
          nutzdaten = gef.wert;
        }
        const bereinigt = antwortBereinigenOhneBinaer(nutzdaten ?? null);
        return jsonAntwort({
          ok: true,
          bereich: route.bereich,
          stand: jetzt,
          daten: bereinigt,
          sperren: sperrenStand(),
        });
      }

      const maxBytes = route.maxBytes || JSON_MAX_BYTES;
      const rumpf = await rumpfLesen(req, maxBytes, route.bereich);
      if (rumpf.fehlerAntwort) return rumpf.fehlerAntwort;
      const daten = rumpf.daten;

      const faktorErg = await frischerFaktor({
        store,
        k,
        sitzung: s,
        code: daten.zweifaktorCode !== undefined ? daten.zweifaktorCode : daten.zweifaktor,
      });
      if (faktorErg.antwort) return faktorErg.antwort;

      const livePruef = livePruefungFuerEingabe(daten, route, {
        versandTestTransportAktiv: versandTestTransport !== null,
      });
      if (livePruef.fehlerAntwort) return livePruef.fehlerAntwort;
      if (livePruef.liveGesperrt) {
        await auditProtokollSchreiben(protokollFn, "abrechnung", k, "gesperrt", `Live-Sperre auf ${route.bereich}`, { bereich: route.bereich });
        return fehler(403, "LIVE_GESPERRT", livePruef.grund, { sperren: sperrenStand() });
      }
      const aktionNorm = livePruef.aktionNorm;

      if (route.bereich === "excel-import") {
        if (!aktionNorm || (!IMPORT_VORSCHAU_AKTIONEN.has(aktionNorm) && !IMPORT_BESTAETIGUNG_AKTIONEN.has(aktionNorm))) {
          return fehler(400, "AKTION_UNGUELTIG", "Erlaubte Aktionen für Excel-Import: vorschau, uebernehmen.");
        }
        if (IMPORT_BESTAETIGUNG_AKTIONEN.has(aktionNorm)) {
          const vorschauId = typeof daten.vorschauId === "string" ? daten.vorschauId.trim() : "";
          if (!ID_RE.test(vorschauId) || daten.vorschauBestaetigt !== true) {
            await auditProtokollSchreiben(protokollFn, "abrechnung", k, "gesperrt", "Excel-Import ohne bestätigte Vorschau abgewiesen", { bereich: route.bereich });
            return fehler(
              403,
              "LIVE_GESPERRT",
              "Die Übernahme eines Kundenimports erfordert eine geprüfte Vorschau und explizite Bestätigung.",
              { sperren: sperrenStand() },
            );
          }
        }
      }

      const schreibFn = depFunktionAufloesen(deps, route, "POST", aktionNorm);
      if (!schreibFn) {
        return fehler(
          503,
          "MODUL_NICHT_VERBUNDEN",
          "Dieses Abrechnungsmodul ist in diesem Stand noch nicht eingebunden.",
          { bereich: route.bereich, sperren: sperrenStand() },
        );
      }

      const eingabeSauber = eingabeGeheimnisseEntfernen(daten);
      const vorgangId = neueId("abr");
      const rawErg = await unterRaumsperre(ABRECHNUNG_SPERRE, () => schreibFn({
        store,
        methode: "POST",
        bereich: route.bereich,
        aktion: aktionNorm,
        daten: eingabeSauber,
        sitzung: { rolle: s.rolle, akteur },
        qaRaum,
        qaMandanten: null,
        vorgangId,
        jetztIso: jetzt,
        sperren: sperrenStand(),
        ...((route.bereich === "dokumente" || route.bereich === "mahnwesen") && versandTestTransport ? { versandTestTransport } : {}),
      }));

      if (rawErg && rawErg.ok === false) return depErgebnisFehlerAntwort(rawErg);
      const ergebnisDaten = antwortBereinigenOhneBinaer(
        rawErg && rawErg.ok === true && rawErg.daten !== undefined ? rawErg.daten : (rawErg ?? null),
      );
      const auditKopf = auditDetailsBereinigen({
        bereich: route.bereich,
        aktion: aktionNorm || "schreiben",
        vorgangId,
        akteur,
      });
      await auditProtokollSchreiben(
        protokollFn,
        "abrechnung",
        k,
        "aktion",
        JSON.stringify(auditKopf),
        { bereich: route.bereich, aktion: aktionNorm || "schreiben", vorgangId },
      );
      const antwortStatus = rawErg && Number.isInteger(rawErg.status) && rawErg.status >= 200 && rawErg.status < 300
        ? rawErg.status
        : 200;
      return jsonAntwort({
        ok: true,
        bereich: route.bereich,
        vorgangId,
        stand: jetzt,
        daten: ergebnisDaten,
        sperren: sperrenStand(),
      }, antwortStatus);
    } catch (e) {
      if (voruebergehend(e) || (e && (e.code === SPERRE_ZEITGRENZE || e.code === SPERRE_GESTOPPT))) {
        return fehler(503, "NICHT_VERFUEGBAR", "Gerade nicht verfügbar. Bitte in einigen Sekunden noch einmal versuchen.");
      }
      await auditProtokollSchreiben(protokollFn, "fehler", kennungPerson(null), "abrechnung", "Fehler in der Abrechnungs-API");
      return fehler(500, "SERVERFEHLER", "Das hat nicht geklappt. Bitte noch einmal versuchen.");
    }
  };
}

/** @param {Request} req @param {Record<string, any>} [deps] */
export function abrechnungBehandeln(req, deps = {}) {
  return erzeugeAbrechnungHandler(deps)(req);
}

/** @param {Request} req */
export default function abrechnungDefault(req) {
  return abrechnungBehandeln(req);
}

export const config = {
  path: [
    "/api/abrechnung/uebersicht",
    "/api/abrechnung/kunden",
    "/api/abrechnung/vertraege",
    "/api/abrechnung/angebote",
    "/api/abrechnung/rechnungen",
    "/api/abrechnung/rechnungslauf",
    "/api/abrechnung/dokumente",
    "/api/abrechnung/mahnwesen",
    "/api/abrechnung/korrekturen",
    "/api/abrechnung/ausnahmen",
    "/api/abrechnung/excel-import",
    "/api/abrechnung/export",
  ],
  lesegrenze: true,
};
