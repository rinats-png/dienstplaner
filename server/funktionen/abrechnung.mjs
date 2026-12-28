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
import { betreiberPflicht, betreiberFaktorFrisch } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { bremse, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { LIVE_ZAHLUNG_FREIGEGEBEN, BUCHUNG_AKTIV, auditDetailsBereinigen } from "../lib/zahlungsadapter.mjs";
import { SEPA_AUTO_EINZUG_ERLAUBT } from "../lib/sepa-mandat.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../lib/selbstbuchung.mjs";
import { unterRaumsperre, SPERRE_ZEITGRENZE, SPERRE_GESTOPPT } from "../lib/raumsperre.mjs";
import {
  qaBetreiberRaum,
  qaRaumMandanten,
  raeumeMitMandant,
  eintragPasstZuRaum,
  istEinzelRaum,
  brauchtEinzelRaumPruefung,
} from "../lib/qa-raum.mjs";
import { kundeStammdatenPruefen } from "../lib/abrechnung/abrechnung-modell.mjs";
import {
  vertragsLebenszyklusAnlegen,
  vertragsAenderungPlanen,
} from "../lib/abrechnung/vertrags-lebenszyklus.mjs";
import {
  angebotAnlegen,
  angebotVersionErstellen,
  angebotStatusWechseln,
  angebotInVertragUebernehmen,
} from "../lib/abrechnung/angebote-uebernahme.mjs";
import {
  rechnungErstellen,
  rechnungLesen,
} from "../lib/abrechnung/rechnung-erstellung.mjs";
import {
  RECHNUNGSLAUF_ZUSTAND_KEY,
  RECHNUNGSLAUF_TEST_KEY,
  laufVorschau,
  rechnungslaufAusfuehren,
  einzelKundeWiederholen,
} from "../lib/abrechnung/rechnungslauf-planer.mjs";
import {
  archivSuchen,
  archivEinzelLaden,
  archivSammelZipErzeugen,
} from "../lib/abrechnung/rechnung-versand-archiv.mjs";
import {
  zustandErstellen,
  stornoErstellen,
  teilkorrekturErstellen,
  gutschriftErstellen,
  offenePostenBerechnen,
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
} from "../lib/abrechnung/excel-v4-import.mjs";
import {
  EXPORT_ARTEN,
  EXPORT_FORMATE,
  betreiberKpisBerechnen,
  exportErzeugen,
} from "../lib/abrechnung/betreiber-kpi-export.mjs";

const ABRECHNUNG_KUNDEN_KEY = "abrechnung:kunden:zustand";
const ABRECHNUNG_VERTRAEGE_KEY = "abrechnung:vertraege:zustand";
const ABRECHNUNG_ANGEBOTE_KEY = "abrechnung:angebote:zustand";
const ABRECHNUNG_ZUSTAND_KEY = "abrechnung:buchhaltung:zustand";
const ABRECHNUNG_IMPORT_VORSCHAU_KEY = "abrechnung:excel-vorschauen";
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
const ISO_MONAT_RE = /^\d{4}-(?:0[1-9]|1[0-2])$/;
const ISO_JAHR_RE = /^\d{4}$/;
const MAX_IMPORT_VORSCHAUEN = 20;

export const ABRECHNUNG_SPERRE = "@abrechnung";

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
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN: AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN === true,
  AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN: AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN === true,
  AUTO_MAHNUNG_LIVE_FREIGEGEBEN: AUTO_MAHNUNG_LIVE_FREIGEGEBEN === true,
  LIVE_ZAHLUNG_FREIGEGEBEN: LIVE_ZAHLUNG_FREIGEGEBEN === true,
  SEPA_AUTO_EINZUG_ERLAUBT: SEPA_AUTO_EINZUG_ERLAUBT === true,
  BUCHUNG_AKTIV: BUCHUNG_AKTIV === true,
  SELBSTBUCHUNG_FREIGEGEBEN: SELBSTBUCHUNG_FREIGEGEBEN === true,
});

export const JSON_MAX_BYTES = 64 * 1024;
export const EXCEL_IMPORT_MAX_BYTES = 1024 * 1024;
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
const LIVE_MODI = new Set(["produktiv", "live", "echt", "auto", "produktivlauf", "echtbetrieb"]);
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

/* Harte Sperren können über `deps` niemals geöffnet werden (fail-closed). */
function sperrenStand() {
  return {
    AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN: ABRECHNUNG_SPERREN.AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN === true,
    AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN: ABRECHNUNG_SPERREN.AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN === true,
    AUTO_MAHNUNG_LIVE_FREIGEGEBEN: ABRECHNUNG_SPERREN.AUTO_MAHNUNG_LIVE_FREIGEGEBEN === true,
    LIVE_ZAHLUNG_FREIGEGEBEN: ABRECHNUNG_SPERREN.LIVE_ZAHLUNG_FREIGEGEBEN === true,
    SEPA_AUTO_EINZUG_ERLAUBT: ABRECHNUNG_SPERREN.SEPA_AUTO_EINZUG_ERLAUBT === true,
    BUCHUNG_AKTIV: ABRECHNUNG_SPERREN.BUCHUNG_AKTIV === true,
    SELBSTBUCHUNG_FREIGEGEBEN: ABRECHNUNG_SPERREN.SELBSTBUCHUNG_FREIGEGEBEN === true,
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

async function rumpfLesen(req, maxBytes) {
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
      return { fehlerAntwort: fehler(413, "ZU_GROSS", "Die Anfrage ist zu groß.") };
    }
  }
  const roh = await req.text().catch(() => null);
  if (roh === null) {
    return { fehlerAntwort: fehler(400, "RUMPF_UNGUELTIG", "Die Anfrage konnte nicht gelesen werden.") };
  }
  if (Buffer.byteLength(roh, "utf8") > maxBytes) {
    return { fehlerAntwort: fehler(413, "ZU_GROSS", "Die Anfrage ist zu groß.") };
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

function livePruefungFuerEingabe(daten, route) {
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
    if (route.liveAktionen.includes(aktionNorm)) {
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
  return typeof jetztIso === "string" && /^\d{4}-\d{2}-\d{2}/.test(jetztIso)
    ? jetztIso.slice(0, 10)
    : "2026-01-01";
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
  const roh = await store.get(ABRECHNUNG_ZUSTAND_KEY, { type: "json" });
  if (roh === null || roh === undefined) return { ok: true, zustand: zustandErstellen({}) };
  if (!istObjekt(roh)) {
    return { ok: false, status: 503, code: "STORE_BESCHAEDIGT", fehler: "Buchhaltungszustand ist beschädigt (fail-closed)." };
  }
  try {
    return { ok: true, zustand: zustandErstellen(roh) };
  } catch {
    return { ok: false, status: 503, code: "STORE_BESCHAEDIGT", fehler: "Buchhaltungszustand ist beschädigt (fail-closed)." };
  }
}

function qaListeFiltern(eintraege, qaRaum, qaMandanten) {
  if (!qaRaum || !qaMandanten) return eintraege;
  return eintraege.filter((e) => {
    if (!istObjekt(e)) return false;
    if (typeof e.raum === "string" && e.raum.trim() && e.raum.trim() !== qaRaum) return false;
    if (e.mandantId !== undefined && e.mandantId !== null && e.mandantId !== "" && !qaMandanten.has(String(e.mandantId))) {
      return false;
    }
    return true;
  });
}

function zustandFuerQaFiltern(zustand, qaMandanten) {
  if (!qaMandanten) return zustand;
  const passt = (e) => istObjekt(e) && e.mandantId !== undefined && qaMandanten.has(String(e.mandantId));
  return zustandErstellen({
    rechnungen: zustand.rechnungen.filter(passt),
    korrekturBelege: zustand.korrekturBelege.filter(passt),
    buchungen: zustand.buchungen.filter(passt),
    mahnverlauf: zustand.mahnverlauf.filter(passt),
    ereignisIds: zustand.ereignisIds,
    audit: [],
  });
}

function exportFehlerCode(err) {
  const msg = String((err && err.message) || "");
  if (msg === "DATEV_AGGREGAT_NICHT_ERLAUBT") return "DATEV_AGGREGAT_NICHT_ERLAUBT";
  if (msg === "GEMISCHTE_WAEHRUNGEN") return "GEMISCHTE_WAEHRUNGEN";
  if (msg === "WAEHRUNG_UNGUELTIG") return "WAEHRUNG_UNGUELTIG";
  return "EXPORT_FEHLGESCHLAGEN";
}

function fehlerStatusFuerCode(code, standard = 422) {
  if (code === "LIVE_GESPERRT" || code === "AUTO_MAHNUNG_GESPERRT" || code === "MANDANT_ABWEICHUNG") return 403;
  if (code === "NICHT_GEFUNDEN" || code === "KEINE_DOKUMENTE" || code === "RECHNUNG_NICHT_GEFUNDEN") return 404;
  if (code === "ANGEBOT_BEREITS_UEBERNOMMEN" || code === "BEREITS_ERLEDIGT" || code === "SIEGEL_UNGUELTIG") return 409;
  if (code === "ZU_GROSS") return 413;
  if (code === "SPEICHER_UNGUELTIG") return 503;
  return standard;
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

async function qaMandantEinzelRaumPruefen(store, qaRaum, qaMandanten, mandantId) {
  const mid = typeof mandantId === "string" ? mandantId.trim() : "";
  if (!mid || !qaMandanten.has(mid)) return false;
  const raeume = await raeumeMitMandant(store, mid);
  return istEinzelRaum(store, raeume, qaRaum);
}

/** @type {Record<string, (ctx: any) => Promise<any>>} */
const STANDARD_ABRECHNUNG_DEPS = Object.freeze({
  async kpiFn({ store, query, qaRaum, qaMandanten, jetztIso }) {
    const zr = zeitraumAusEingabe(jetztIso, query);
    if (!zr.ok) return zr;
    const vtErg = await listeAusStore(store, ABRECHNUNG_VERTRAEGE_KEY);
    if (!vtErg.ok) return vtErg;
    const zuErg = await zustandAusStore(store);
    if (!zuErg.ok) return zuErg;
    const vertraege = qaListeFiltern(vtErg.eintraege, qaRaum, qaMandanten);
    const zustand = qaRaum && qaMandanten ? zustandFuerQaFiltern(zuErg.zustand, qaMandanten) : zuErg.zustand;
    try {
      const kpis = betreiberKpisBerechnen({
        vertraege,
        zustand,
        zeitraumVon: zr.zeitraumVon,
        zeitraumBis: zr.zeitraumBis,
        stichtag: zr.stichtag,
        waehrung: query.waehrung || null,
      });
      return { ok: true, daten: kpis };
    } catch (e) {
      return {
        ok: false,
        status: 422,
        code: "KPI_BERECHNUNG_FEHLGESCHLAGEN",
        fehler: e && e.message ? e.message : "KPI-Berechnung fehlgeschlagen.",
      };
    }
  },

  async kundenLesenFn({ store, query, qaRaum, qaMandanten }) {
    const erg = await listeAusStore(store, ABRECHNUNG_KUNDEN_KEY);
    if (!erg.ok) return erg;
    let eintraege = qaListeFiltern(erg.eintraege, qaRaum, qaMandanten);
    if (query.mandantId) eintraege = eintraege.filter((e) => istObjekt(e) && e.mandantId === query.mandantId);
    return { ok: true, daten: { eintraege } };
  },

  async kundeFn({ store, daten }) {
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
    const gefiltert = erg.eintraege.filter((e) => !istObjekt(e) || e.kundeId !== pr.kunde.kundeId);
    await store.setJSON(ABRECHNUNG_KUNDEN_KEY, [...gefiltert, pr.kunde]);
    return { ok: true, status: 201, daten: { eintrag: pr.kunde } };
  },

  async vertraegeLesenFn({ store, query, qaRaum, qaMandanten }) {
    const erg = await listeAusStore(store, ABRECHNUNG_VERTRAEGE_KEY);
    if (!erg.ok) return erg;
    let eintraege = qaListeFiltern(erg.eintraege, qaRaum, qaMandanten);
    if (query.mandantId) eintraege = eintraege.filter((e) => istObjekt(e) && e.mandantId === query.mandantId);
    return { ok: true, daten: { eintraege } };
  },

  async vertragFn({ store, aktion, daten, sitzung, jetztIso }) {
    const erg = await listeAusStore(store, ABRECHNUNG_VERTRAEGE_KEY);
    if (!erg.ok) return erg;
    if (aktion === "aendern" || aktion === "aenderung") {
      const vertragsId = typeof daten.vertragsId === "string" ? daten.vertragsId : "";
      const idx = erg.eintraege.findIndex((e) => istObjekt(e) && e.vertragsId === vertragsId);
      if (idx < 0) return { ok: false, status: 404, code: "NICHT_GEFUNDEN", fehler: "Vertrag nicht gefunden." };
      const aendErg = vertragsAenderungPlanen(erg.eintraege[idx], {
        ...(istObjekt(daten.aenderung) ? daten.aenderung : daten),
        durch: sitzung.akteur,
        erstelltAm: jetztIso,
      });
      if (!aendErg.ok) {
        const code = typeof aendErg.code === "string" ? aendErg.code : "VERTRAG_AENDERUNG_UNGUELTIG";
        return { ok: false, status: fehlerStatusFuerCode(code), code, fehler: aendErg.fehler || "Vertragsänderung abgewiesen." };
      }
      const neu = [...erg.eintraege];
      neu[idx] = aendErg.lebenszyklus;
      await store.setJSON(ABRECHNUNG_VERTRAEGE_KEY, neu);
      return { ok: true, status: 200, daten: { eintrag: aendErg.lebenszyklus } };
    }
    const angelegt = vertragsLebenszyklusAnlegen({
      ...(istObjekt(daten.vertrag) ? daten.vertrag : daten),
      durch: sitzung.akteur,
      erstelltAm: jetztIso,
    });
    if (!angelegt.ok) {
      const code = typeof angelegt.code === "string" ? angelegt.code : "VERTRAG_UNGUELTIG";
      return { ok: false, status: fehlerStatusFuerCode(code), code, fehler: angelegt.fehler || "Vertragsdaten ungültig." };
    }
    const rest = erg.eintraege.filter((e) => !istObjekt(e) || !angelegt.lebenszyklus.vertragsId || e.vertragsId !== angelegt.lebenszyklus.vertragsId);
    await store.setJSON(ABRECHNUNG_VERTRAEGE_KEY, [...rest, angelegt.lebenszyklus]);
    return { ok: true, status: 201, daten: { eintrag: angelegt.lebenszyklus } };
  },

  async angeboteLesenFn({ store, query, qaRaum, qaMandanten }) {
    const erg = await listeAusStore(store, ABRECHNUNG_ANGEBOTE_KEY);
    if (!erg.ok) return erg;
    let eintraege = qaListeFiltern(erg.eintraege, qaRaum, qaMandanten);
    if (query.mandantId) eintraege = eintraege.filter((e) => istObjekt(e) && e.mandantId === query.mandantId);
    return { ok: true, daten: { eintraege } };
  },

  async angebotFn({ store, aktion, daten, sitzung, jetztIso }) {
    const erg = await listeAusStore(store, ABRECHNUNG_ANGEBOTE_KEY);
    if (!erg.ok) return erg;
    if (aktion === "version" || aktion === "status" || aktion === "uebernehmen") {
      const angebotId = typeof daten.angebotId === "string" ? daten.angebotId : "";
      const idx = erg.eintraege.findIndex((e) => istObjekt(e) && e.angebotId === angebotId);
      if (idx < 0) return { ok: false, status: 404, code: "NICHT_GEFUNDEN", fehler: "Angebot nicht gefunden." };
      const aktuell = erg.eintraege[idx];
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
        res = angebotInVertragUebernehmen(aktuell, {
          ...(istObjekt(daten.optionen) ? daten.optionen : daten),
          durch: sitzung.akteur,
          erstelltAm: jetztIso,
        });
      }
      if (!res.ok) {
        const code = typeof res.code === "string" ? res.code : "ANGEBOT_FEHLER";
        return { ok: false, status: fehlerStatusFuerCode(code, res.status || 422), code, fehler: res.fehler || "Angebotsaktion abgewiesen." };
      }
      const neu = [...erg.eintraege];
      neu[idx] = res.angebot;
      await store.setJSON(ABRECHNUNG_ANGEBOTE_KEY, neu);
      if (aktion === "uebernehmen" && res.lebenszyklus) {
        const vtErg = await listeAusStore(store, ABRECHNUNG_VERTRAEGE_KEY);
        if (!vtErg.ok) return vtErg;
        await store.setJSON(ABRECHNUNG_VERTRAEGE_KEY, [...vtErg.eintraege, res.lebenszyklus]);
      }
      return {
        ok: true,
        status: 200,
        daten: res.lebenszyklus ? { angebot: res.angebot, vertrag: res.lebenszyklus } : { angebot: res.angebot },
      };
    }
    const angelegt = angebotAnlegen(istObjekt(daten.angebot) ? daten.angebot : daten);
    if (!angelegt.ok) {
      const code = typeof angelegt.code === "string" ? angelegt.code : "ANGEBOT_UNGUELTIG";
      return { ok: false, status: fehlerStatusFuerCode(code, angelegt.status || 422), code, fehler: angelegt.fehler || "Angebotsdaten ungültig." };
    }
    const rest = erg.eintraege.filter((e) => !istObjekt(e) || e.angebotId !== angelegt.angebot.angebotId);
    await store.setJSON(ABRECHNUNG_ANGEBOTE_KEY, [...rest, angelegt.angebot]);
    return { ok: true, status: 201, daten: { eintrag: angelegt.angebot } };
  },

  async rechnungenLesenFn({ store, query, qaRaum, qaMandanten }) {
    if (query.nummer) {
      const einzel = await rechnungLesen(store, query.nummer);
      if (!einzel || einzel.ok !== true || !einzel.rechnung) {
        const code = einzel && typeof einzel.code === "string" ? einzel.code : "NICHT_GEFUNDEN";
        const msg = (einzel && (einzel.nachricht || einzel.fehler)) || "Rechnung nicht gefunden.";
        const status = /nicht gefunden/i.test(String(msg)) ? 404 : fehlerStatusFuerCode(code);
        return { ok: false, status, code, fehler: msg };
      }
      const rechnung = einzel.rechnung;
      if (qaRaum && qaMandanten) {
        const erlaubt = await qaMandantEinzelRaumPruefen(store, qaRaum, qaMandanten, rechnung.mandantId);
        if (!erlaubt) {
          return { ok: false, status: 403, code: "KEINE_BERECHTIGUNG", fehler: "Zugriff außerhalb des zugewiesenen Einzel-QA-Raums ist gesperrt." };
        }
      }
      return { ok: true, daten: { eintrag: rechnung } };
    }
    const zuErg = await zustandAusStore(store);
    if (!zuErg.ok) return zuErg;
    const zustand = qaRaum && qaMandanten ? zustandFuerQaFiltern(zuErg.zustand, qaMandanten) : zuErg.zustand;
    return { ok: true, daten: { eintraege: zustand.rechnungen } };
  },

  async rechnungFn({ store, daten, jetztIso }) {
    const modusRoh = typeof daten.modus === "string" ? daten.modus.trim().toLowerCase() : "entwurf";
    if (modusRoh === "produktiv") {
      return { ok: false, status: 403, code: "LIVE_GESPERRT", fehler: "Produktive Rechnungserstellung ist gesperrt." };
    }
    const modus = modusRoh === "test" ? "test" : "entwurf";
    const erg = await rechnungErstellen(store, {
      ...(istObjekt(daten.rechnung) ? daten.rechnung : daten),
      modus,
      jetztIso,
    });
    if (!erg.ok) {
      const code = typeof erg.code === "string" ? erg.code : "RECHNUNG_FEHLER";
      return { ok: false, status: fehlerStatusFuerCode(code), code, fehler: erg.nachricht || erg.fehler || "Rechnungserstellung abgewiesen." };
    }
    if (erg.rechnung) {
      const zuErg = await zustandAusStore(store);
      if (!zuErg.ok) return zuErg;
      const r = erg.rechnung;
      if (!zuErg.zustand.rechnungen.some((x) => x.id === r.nummer)) {
        const eintrag = {
          id: r.nummer,
          rechnungsNummer: r.nummer,
          mandantId: r.mandantId,
          vertragId: r.vertragId,
          ausgestelltAm: r.datum,
          ...(r.faellig ? { faelligAm: r.faellig } : {}),
          nettoCent: r.nettoCent,
          bruttoCent: r.bruttoCent,
          waehrung: r.waehrung || "EUR",
          istEntwurf: modus === "entwurf",
          istTestrechnung: modus === "test",
        };
        const neuZustand = zustandErstellen({
          ...zuErg.zustand,
          rechnungen: [...zuErg.zustand.rechnungen, eintrag],
        });
        await store.setJSON(ABRECHNUNG_ZUSTAND_KEY, neuZustand);
      }
    }
    return { ok: true, status: 201, daten: erg };
  },

  async laeufeLesenFn({ store, qaRaum, qaMandanten }) {
    const testStand = await store.get(RECHNUNGSLAUF_TEST_KEY, { type: "json" });
    const produktivStand = await store.get(RECHNUNGSLAUF_ZUSTAND_KEY, { type: "json" });
    const laufFiltern = (doc) => {
      if (!qaRaum || !qaMandanten || !istObjekt(doc)) return doc ?? null;
      return {
        ...doc,
        ...(Array.isArray(doc.monate)
          ? {
              monate: doc.monate.map((m) => (istObjekt(m) && Array.isArray(m.eintraege)
                ? { ...m, eintraege: qaListeFiltern(m.eintraege, qaRaum, qaMandanten) }
                : m)),
            }
          : {}),
      };
    };
    return {
      ok: true,
      daten: {
        test: laufFiltern(testStand),
        produktiv: laufFiltern(produktivStand),
      },
    };
  },

  async laufFn({ store, aktion, daten, vorgangId, jetztIso }) {
    const modusRoh = typeof daten.modus === "string" ? daten.modus.trim().toLowerCase() : "vorschau";
    if (modusRoh === "produktiv") {
      return {
        ok: false,
        status: 403,
        code: "LIVE_GESPERRT",
        fehler: "Automatischer produktiver Rechnungslauf ist gesperrt (AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN=false).",
      };
    }
    if (aktion === "einzelkunde" || aktion === "wiederholen") {
      return einzelKundeWiederholen(store, {
        modus: "test",
        monat: daten.monat,
        kunde: daten.kunde,
        jetzt: jetztIso,
        ausfuehrungsId: vorgangId,
        rechnungErstellenFn: async (kunde, ctx) => rechnungErstellen(store, {
          ...(istObjekt(daten.rechnungVorlage) ? daten.rechnungVorlage : {}),
          modus: "test",
          mandantId: kunde.mandantId,
          abrechnungsMonat: ctx.monat,
          jetztIso,
        }),
      });
    }
    if (modusRoh === "test") {
      return rechnungslaufAusfuehren(store, {
        modus: "test",
        abrechnungstag: daten.abrechnungstag,
        monat: daten.monat || undefined,
        jetzt: jetztIso,
        kunden: Array.isArray(daten.kunden) ? daten.kunden : [],
        ausfuehrungsId: vorgangId,
        rechnungErstellenFn: async (kunde, ctx) => rechnungErstellen(store, {
          ...(istObjekt(daten.rechnungVorlage) ? daten.rechnungVorlage : {}),
          modus: "test",
          mandantId: kunde.mandantId,
          abrechnungsMonat: ctx.monat,
          jetztIso,
        }),
      });
    }
    return laufVorschau(store, {
      abrechnungstag: daten.abrechnungstag,
      monat: daten.monat || undefined,
      jetzt: jetztIso,
      kunden: Array.isArray(daten.kunden) ? daten.kunden : [],
      ausfuehrungsId: vorgangId,
    });
  },

  async dokumenteLesenFn({ store, query, qaRaum, qaMandanten }) {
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
    return { ok: true, daten: { eintraege: [] } };
  },

  async dokumentFn({ store, aktion, daten }) {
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
    return { ok: false, status: 400, code: "AKTION_UNGUELTIG", fehler: "Erlaubte Aktion für Dokumente: zip." };
  },

  async mahnwesenLesenFn({ store, query, qaRaum, qaMandanten, jetztIso }) {
    const zuErg = await zustandAusStore(store);
    if (!zuErg.ok) return zuErg;
    const zustand = qaRaum && qaMandanten ? zustandFuerQaFiltern(zuErg.zustand, qaMandanten) : zuErg.zustand;
    const stichtag = typeof query.stichtag === "string" && istIsoDatum(query.stichtag)
      ? query.stichtag
      : heuteAusIso(jetztIso);
    const op = offenePostenBerechnen(zustand, { stichtag });
    return { ok: true, daten: op };
  },

  async mahnFn({ store, daten, sitzung, jetztIso }) {
    const zuErg = await zustandAusStore(store);
    if (!zuErg.ok) return zuErg;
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
  },

  async korrekturenLesenFn({ store, qaRaum, qaMandanten }) {
    const zuErg = await zustandAusStore(store);
    if (!zuErg.ok) return zuErg;
    const zustand = qaRaum && qaMandanten ? zustandFuerQaFiltern(zuErg.zustand, qaMandanten) : zuErg.zustand;
    return { ok: true, daten: { eintraege: zustand.korrekturBelege } };
  },

  async korrekturFn({ store, aktion, daten, sitzung, vorgangId, jetztIso }) {
    const zuErg = await zustandAusStore(store);
    if (!zuErg.ok) return zuErg;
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
    else return { ok: false, status: 400, code: "AKTION_UNGUELTIG", fehler: "Erlaubte Aktionen: storno, teilkorrektur, gutschrift." };
    if (!erg.ok) {
      const code = typeof erg.code === "string" ? erg.code : "KORREKTUR_FEHLER";
      return { ok: false, status: fehlerStatusFuerCode(code), code, fehler: erg.fehler || "Korrekturbeleg abgewiesen." };
    }
    await store.setJSON(ABRECHNUNG_ZUSTAND_KEY, erg.zustand);
    return { ok: true, status: 201, daten: { beleg: erg.beleg, saldo: erg.saldo } };
  },

  async ausnahmenLesenFn({ store, query, qaRaum, qaMandanten }) {
    const erg = await ausnahmenAuflisten(store, {
      raum: qaRaum || query.raum || undefined,
      mandantId: query.mandantId || undefined,
      status: query.status || undefined,
      art: query.art || undefined,
    });
    if (!erg.ok) return erg;
    const eintraege = qaListeFiltern(erg.eintraege, qaRaum, qaMandanten);
    return { ok: true, daten: { zusammenfassung: erg.zusammenfassung, eintraege } };
  },

  async ausnahmeFn({ store, aktion, daten, sitzung, jetztIso }) {
    const id = typeof daten.id === "string" ? daten.id : (typeof daten.ausnahmeId === "string" ? daten.ausnahmeId : "");
    if (!id) return { ok: false, status: 422, code: "AUSNAHME_ID_FEHLT", fehler: "Ausnahme-ID fehlt." };
    const opt = {
      akteur: sitzung.akteur,
      jetzt: jetztIso,
      raum: daten.raum || undefined,
      mandantId: daten.mandantId || undefined,
    };
    if (aktion === "klaerung" || aktion === "zur_klaerung") {
      return ausnahmeZurKlaerung(store, id, { ...opt, grund: daten.grund });
    }
    if (aktion === "erledigen") {
      return ausnahmeErledigen(store, id, { ...opt, notiz: daten.notiz });
    }
    if (aktion === "wiederholen") {
      return ausnahmeWiederholen(store, id, {
        ...opt,
        wiederholenFn: async () => ({
          ok: false,
          wiederholbar: false,
          code: "WIEDERHOLUNG_OHNE_ADAPTER",
          fehler: "Kein ausführbarer Fachadapter für diese Ausnahme verbunden.",
        }),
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
    if (!b64 || b64.length % 4 !== 0 || b64.length > EXCEL_IMPORT_MAX_BYTES * 2 || !BASE64_RE.test(b64)) {
      return {
        ok: false,
        status: 422,
        code: "XLSX_BASE64_UNGUELTIG",
        fehler: "Erwartet xlsxBase64 mit gültigem Base64-Inhalt.",
      };
    }
    const buf = Buffer.from(b64, "base64");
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
    const altRoh = await store.get(ABRECHNUNG_IMPORT_VORSCHAU_KEY, { type: "json" });
    const altMap = istObjekt(altRoh) ? { ...altRoh } : {};
    const keys = Object.keys(altMap);
    if (keys.length >= MAX_IMPORT_VORSCHAUEN) {
      delete altMap[keys[0]];
    }
    altMap[vorschauId] = { vorschau, erstelltAm: jetztIso };
    await store.setJSON(ABRECHNUNG_IMPORT_VORSCHAU_KEY, altMap);
    return { ok: true, daten: { vorschauId, ...vorschau } };
  },

  async excelUebernehmenFn({ store, daten }) {
    const vorschauId = typeof daten.vorschauId === "string" ? daten.vorschauId.trim() : "";
    const altRoh = await store.get(ABRECHNUNG_IMPORT_VORSCHAU_KEY, { type: "json" });
    const eintrag = istObjekt(altRoh) ? altRoh[vorschauId] : null;
    if (!eintrag || !istObjekt(eintrag.vorschau)) {
      return { ok: false, status: 404, code: "NICHT_GEFUNDEN", fehler: "Import-Vorschau nicht gefunden." };
    }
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
    const erg = excelV4ImportUebernehmen(eintrag.vorschau, {
      bestaetigt: daten.vorschauBestaetigt === true,
      modus,
    });
    if (!erg.ok) {
      const code = typeof erg.code === "string" ? erg.code : "EXCEL_UEBERNAHME_FEHLER";
      return { ok: false, status: fehlerStatusFuerCode(code), code, fehler: erg.fehler || "Import-Übernahme abgewiesen." };
    }
    return { ok: true, daten: erg };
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
    const zuErg = await zustandAusStore(store);
    if (!zuErg.ok) return zuErg;
    const zustand = qaRaum && qaMandanten ? zustandFuerQaFiltern(zuErg.zustand, qaMandanten) : zuErg.zustand;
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
      return {
        ok: true,
        daten: {
          dateiname: erg.dateiname,
          mime: erg.mime,
          hinweis: erg.hinweis,
          zeilenAnzahl: erg.zeilenAnzahl,
          bytes: Buffer.byteLength(text, "utf8"),
          kodierung: "utf8",
          inhalt: text,
        },
      };
    } catch (e) {
      return {
        ok: false,
        status: 422,
        code: exportFehlerCode(e),
        fehler: e && e.message ? e.message : "Export fehlgeschlagen.",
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
  return fehler(status, code, text);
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
    const url = new URL(req.url);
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
        await sitzungBeendenFn(merkmalAusFn(req));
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
            await protokollFn("abrechnung", k, "gesperrt", `Live-Modus auf ${route.bereich} abgewiesen`).catch(() => {});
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
            await protokollFn("abrechnung", k, "gesperrt", `Live-Schalter (${qk}) auf ${route.bereich} abgewiesen`).catch(() => {});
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

      const livePruef = livePruefungFuerEingabe(daten, route);
      if (livePruef.fehlerAntwort) return livePruef.fehlerAntwort;
      if (livePruef.liveGesperrt) {
        await protokollFn("abrechnung", k, "gesperrt", `Live-Sperre auf ${route.bereich}`).catch(() => {});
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
            await protokollFn("abrechnung", k, "gesperrt", "Excel-Import ohne bestätigte Vorschau abgewiesen").catch(() => {});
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
        vorgangId,
        jetztIso: jetzt,
        sperren: sperrenStand(),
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
      await protokollFn("abrechnung", k, "aktion", JSON.stringify(auditKopf)).catch(() => {});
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
      await protokollFn("fehler", kennungPerson(null), "abrechnung", "Fehler in der Abrechnungs-API").catch(() => {});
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
