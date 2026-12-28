/* ==========================================================================
   ABRECHNUNGS-API (WR-07 / W-R22 — Einheitliche Betreiber-API /api/abrechnung/*)

   Fail-closed Betreiber-Endpunkt für Stammdaten, Verträge, Angebote, Rechnungen,
   Rechnungslauf, Dokumente, Mahnwesen, Korrekturen, Ausnahmen, Excel-Import
   und Export. Die Fachlogik (`server/lib/abrechnung/*`) wird über `deps`
   eingebunden; fehlende Abhängigkeiten antworten strikt fail-closed mit
   503 (`MODUL_NICHT_VERBUNDEN`).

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

function depFunktionAufloesen(deps, route, methode, aktionNorm) {
  if (route.bereich === "excel-import") {
    if (IMPORT_VORSCHAU_AKTIONEN.has(aktionNorm)) {
      return typeof deps.excelVorschauFn === "function" ? deps.excelVorschauFn : null;
    }
    if (IMPORT_BESTAETIGUNG_AKTIONEN.has(aktionNorm)) {
      return typeof deps.excelUebernehmenFn === "function" ? deps.excelUebernehmenFn : null;
    }
    return null;
  }
  if (methode === "GET") {
    if (route.lesenDep && typeof deps[route.lesenDep] === "function") return deps[route.lesenDep];
    if (route.schreibenDep && typeof deps[route.schreibenDep] === "function") return deps[route.schreibenDep];
    return null;
  }
  return route.schreibenDep && typeof deps[route.schreibenDep] === "function"
    ? deps[route.schreibenDep]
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
        const bereinigt = auditDetailsBereinigen(nutzdaten ?? null);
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
      const ergebnisDaten = auditDetailsBereinigen(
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
  path: [...ABRECHNUNG_PFADE],
  lesegrenze: true,
};
