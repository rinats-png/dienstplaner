/* ==========================================================================
   ZAHLUNGSSTATUS, RÜCKLASTSCHRIFT & TESTRECHNUNG (W63-ZAHLUNG-RECHNUNG)

   Persistiert unter `zahlung:zustand` (Mutex-serialisiert, ohne externe DB).
   Strikt ehrlich:
     - anbieter: "rechnung" (Standard) oder "testausgang" (isolierte QA)
     - KEINE externen PSP-API-Aufrufe, KEIN echter E-Mail-/Inkasso-Versand.

   Lebenszyklus je Rechnung (fail-closed):
     entwurf → offen | storniert
     offen   → bezahlt | ueberfaellig | ruecklastschrift | storniert
     ueberfaellig → bezahlt | ruecklastschrift | storniert
     ruecklastschrift → offen | bezahlt | ueberfaellig | storniert
     bezahlt → ruecklastschrift | storniert
     storniert → (terminal, keine weiteren Übergänge)

   Zugriffsschutz:
     - Schreiben ausschließlich Betreiber (sonst 401/403).
     - Kunden-GET und HTML-Download strikt auf eigenen Mandanten begrenzt.
   ========================================================================== */

import { randomBytes } from "node:crypto";
import { getStore } from "../lib/ablage.mjs";
import { betriebstag } from "../lib/betriebszeit.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { bestandLesenStreng, voruebergehend } from "../lib/bestand.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { betreiberPflicht, betreiberFaktorFrisch, rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { bremse, kennungPerson, herkunftErlaubt, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { testrechnungSummenBerechnen, testrechnungHtmlErzeugen } from "../lib/testrechnung-html.mjs";
import { preisversionBekannt } from "../lib/preise.mjs";
import { preisCacheAusStoreLaden } from "../lib/preisverwaltung.mjs";
import { CRYSTAL_DRUCK_CSP_STRENG } from "../lib/crystal-druckmarke.mjs";
import { qaBetreiberRaum, qaRaumMandanten, raeumeMitMandant, eintragPasstZuRaum, istEinzelRaum, brauchtEinzelRaumPruefung } from "../lib/qa-raum.mjs";
import {
  betreiberstammdatenPruefen,
  betreiberstammdatenNormalisieren,
  betreiberstammdatenFuerKunde,
} from "../lib/betreiberstammdaten.mjs";
import {
  ZAHLUNGSZIEL_STANDARD_TAGE,
  VERZUG_STUFEN,
  faelligkeitAusDatum,
  verzugTermine,
  mandantVerzugAuswerten,
} from "../lib/zahlungsverzug.mjs";
import {
  ADAPTER_FEHLERCODES,
  EREIGNIS_TYPEN,
  MANDAT_PRUEFEN_CODES,
  MANDAT_SPERR_GRUENDE_ALLE,
  RUECKLASTSCHRIFT_R_CODES,
  auditDetailsBereinigen,
  mandatZielStatusFuerRCode,
  pspEreignisAbgleichen,
  zuBasisRuecklastschriftCode,
} from "../lib/zahlungsadapter.mjs";
import {
  sepaAutoEinzugErlaubt,
  mandatStatusUebergangErlaubt,
} from "../lib/sepa-mandat.mjs";
import {
  mandatAusRuecklastschriftAktualisieren,
  mandatNutzungVermerken,
  mandatRechnungsStatusZusammenfassen,
  mandateFuerMandantLesen,
} from "../lib/sepa-mandat-ablage.mjs";
import { unterRaumsperre } from "../lib/raumsperre.mjs";
import {
  ABRECHNUNG_ZUSTAND_KEY,
  ABRECHNUNG_ZUSTAND_SPERRE,
  abrechnungZustandValidieren,
  abgleichMitAbrechnungSynchronisieren,
} from "../lib/bank/bank-abgleich.mjs";
import { kanonischeZahlungsstatusListeLaden } from "../lib/abrechnung/rechnungen-bruecke.mjs";

export const ZAHLUNG_SCHLUESSEL = "zahlung:zustand";
export const ZAHLUNG_VERSION = 1;

export const ZAHLUNG_STATUS = Object.freeze([
  "entwurf",
  "offen",
  "bezahlt",
  "ueberfaellig",
  "ruecklastschrift",
  "storniert",
]);

export const ERLAUBTE_UEBERGAENGE = Object.freeze({
  entwurf: Object.freeze(["offen", "storniert"]),
  offen: Object.freeze(["bezahlt", "ueberfaellig", "ruecklastschrift", "storniert"]),
  ueberfaellig: Object.freeze(["bezahlt", "ruecklastschrift", "storniert"]),
  ruecklastschrift: Object.freeze(["offen", "bezahlt", "ueberfaellig", "storniert"]),
  bezahlt: Object.freeze(["ruecklastschrift", "storniert"]),
  storniert: Object.freeze([]),
});

export const RUECKLASTSCHRIFT_CODES = Object.freeze(["AC01", "AC04", "AM04", "MD01", "sonstige"]);
export const SEPA_R_CODES = RUECKLASTSCHRIFT_R_CODES;
export const MANDAT_WIDERRUF_R_CODES = Object.freeze([...MANDAT_PRUEFEN_CODES]);
export const MANDAT_SPERR_GRUENDE = MANDAT_SPERR_GRUENDE_ALLE;
export const MAHNSTATUS = Object.freeze([
  "keine",
  "hinweis_entwurf",
  "mahnung_1_entwurf",
  "mahnung_2_entwurf",
  "geklaert",
]);
export const ANBIETER = Object.freeze(["rechnung", "testausgang", "sepa_lastschrift", "ueberweisung"]);
export const AUDIT_MAX = 1000;
export const RUMPF_MAX_BYTES = 64 * 1024;
const BETRAG_MAX_EURO = 10000000;
const GEBUEHR_MAX_CENT = 100_000_000;
const EREIGNIS_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const MASKIERTE_IBAN_RE = /[A-Z]{2}\*\*\.\.\.[A-Z0-9]{4}/;
const MANDAT_WIDERRUF_SET = new Set(MANDAT_WIDERRUF_R_CODES);
const SEPA_R_CODE_SET = new Set(SEPA_R_CODES);
const EREIGNIS_TYP_SET = new Set(EREIGNIS_TYPEN);

const betragEuroGueltig = (v) =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= BETRAG_MAX_EURO
  && Math.abs(Math.round(v * 100) - v * 100) < 1e-6;

const KUNDEN_LESEROLLEN = new Set(["leitung", "kunde"]);
const TAG_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONAT_RE = /^(\d{4})-(\d{2})$/;
const DATEINAME_SAFE_RE = /[^A-Za-z0-9._-]/g;
const STEUERZEICHEN_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/; // eslint-disable-line no-control-regex

const jsonAntwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  },
});
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
function hatVerbotenenSchluessel(wert) {
  if (!wert || typeof wert !== "object") return false;
  const gesehen = new WeakSet();
  const stapel = [wert];
  while (stapel.length) {
    const x = stapel.pop();
    if (gesehen.has(x)) continue;
    gesehen.add(x);
    if (Array.isArray(x)) {
      for (const k of x) if (k && typeof k === "object") stapel.push(k);
    } else {
      for (const k of Object.keys(x)) {
        if (VERBOTENE_SCHLUESSEL.has(k)) return true;
        const v = x[k];
        if (v && typeof v === "object") stapel.push(v);
      }
    }
  }
  return false;
}

const storeStandard = () => getStore({ name: "centric", consistency: "strong" });
const neueId = (prefix) => `${prefix}_${randomBytes(6).toString("hex")}`;
const autoRechnungsNummer = (tag) => `RE-${tag.slice(0, 7).replace("-", "")}-${randomBytes(2).toString("hex").toUpperCase()}`;
const jetztIsoStandard = () => new Date().toISOString(); // zeit-ok: Serverzeitstempel für Audit und Statusverlauf

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

function datumGueltig(s) {
  if (typeof s !== "string") return false;
  const m = TAG_RE.exec(s);
  if (!m) return false;
  const j = Number(m[1]), mo = Number(m[2]), t = Number(m[3]);
  const d = new Date(Date.UTC(j, mo - 1, t));
  return d.getUTCFullYear() === j && d.getUTCMonth() === mo - 1 && d.getUTCDate() === t;
}

function monatGueltig(s) {
  if (typeof s !== "string") return false;
  const m = MONAT_RE.exec(s);
  if (!m) return false;
  const j = Number(m[1]), mo = Number(m[2]);
  return j >= 1970 && mo >= 1 && mo <= 12 && datumGueltig(`${s}-01`);
}

function textSauber(v, max, leerOk = false) {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!t && !leerOk) return null;
  if (t.length > max || STEUERZEICHEN_RE.test(t)) return null;
  return t;
}

export function statusUebergangErlaubt(von, zu) {
  if (!ZAHLUNG_STATUS.includes(von) || !ZAHLUNG_STATUS.includes(zu)) return false;
  if (von === zu) return false;
  return (ERLAUBTE_UEBERGAENGE[von] || []).includes(zu);
}

function leeresDepot() {
  return { version: ZAHLUNG_VERSION, rechnungen: [], audit: [], betreiberdaten: null };
}

function depotNormalisieren(roh) {
  if (!istObjekt(roh)) return leeresDepot();
  return {
    version: ZAHLUNG_VERSION,
    rechnungen: Array.isArray(roh.rechnungen) ? roh.rechnungen.filter(istObjekt) : [],
    audit: Array.isArray(roh.audit) ? roh.audit.filter(istObjekt) : [],
    betreiberdaten: istObjekt(roh.betreiberdaten) ? betreiberstammdatenNormalisieren(roh.betreiberdaten) : null,
  };
}

/* Serialisierte Read-Modify-Write-Kette (analog rabatte.mjs / grosskunden.mjs):
   getStore() liefert je Aufruf ein neues Wrapper-Objekt; daher nach Ablage-Wurzel serialisieren. */
const ketten = new Map();
function mutexFuer() {
  const schluessel = `centric::${process.env.CENTRIC_DATEN || "/data"}`;
  let k = ketten.get(schluessel);
  if (!k) { k = { p: Promise.resolve() }; ketten.set(schluessel, k); }
  return k;
}

export async function zahlungLesen(store = storeStandard()) {
  const roh = await store.get(ZAHLUNG_SCHLUESSEL, { type: "json" });
  return depotNormalisieren(roh);
}

export function zahlungAendern(store, fn) {
  const k = mutexFuer();
  const lauf = k.p.then(async () => {
    const depot = await zahlungLesen(store);
    const vorher = JSON.stringify(depot);
    const ergebnis = await fn(depot);
    if (depot.audit.length > AUDIT_MAX) depot.audit = depot.audit.slice(-AUDIT_MAX);
    if (JSON.stringify(depot) !== vorher) {
      await store.setJSON(ZAHLUNG_SCHLUESSEL, depot);
    }
    return ergebnis;
  });
  k.p = lauf.then(() => {}, () => {});
  return lauf;
}

function auditAnhaengen(depot, { aktion, rechnungId = null, mandantId = null, raum = null, urheber, details = {}, zeit }) {
  depot.audit.push({
    id: neueId("za"),
    zeit: zeit || jetztIsoStandard(),
    aktion,
    rechnungId,
    mandantId,
    ...(typeof raum === "string" && raum.trim() ? { raum: raum.trim() } : {}),
    urheber: urheber || "system",
    details,
  });
}

function kundenRechnungBereinigen(r) {
  return {
    id: r.id,
    rechnungsNummer: r.rechnungsNummer,
    mandantId: r.mandantId,
    mandantName: r.mandantName,
    abrechnungsMonat: r.abrechnungsMonat,
    datum: r.datum,
    faelligAm: r.faelligAm,
    status: r.status,
    istTestrechnung: r.istTestrechnung === true,
    anbieter: r.anbieter,
    mahnstatus: r.mahnstatus || "keine",
    letzteRuecklastschrift: istObjekt(r.letzteRuecklastschrift)
      ? {
          id: r.letzteRuecklastschrift.id,
          datum: r.letzteRuecklastschrift.datum,
          grundcode: r.letzteRuecklastschrift.grundcode,
          rTransaktionscode: r.letzteRuecklastschrift.rTransaktionscode || r.letzteRuecklastschrift.grundcode,
          gebuehrCent: Number.isSafeInteger(r.letzteRuecklastschrift.gebuehrCent) ? r.letzteRuecklastschrift.gebuehrCent : 0,
          hinweis: r.letzteRuecklastschrift.hinweis || "",
          mahnstatus: r.letzteRuecklastschrift.mahnstatus || "keine",
          mandatWiderrufenZuPruefen: r.letzteRuecklastschrift.mandatWiderrufenZuPruefen === true,
          mandatSperrGrund: r.letzteRuecklastschrift.mandatSperrGrund || null,
          erfasstAm: r.letzteRuecklastschrift.erfasstAm,
        }
      : null,
    positionen: r.positionen,
    zwischensummeEuro: r.zwischensummeEuro,
    rabattBetragEuro: r.rabattBetragEuro,
    rabattText: r.rabattText || null,
    nettoEuro: r.nettoEuro,
    steuersatz: r.steuersatz,
    steuerEuro: r.steuerEuro,
    bruttoEuro: r.bruttoEuro,
    ...(typeof r.kulanzVerlaengertBis === "string" ? { kulanzVerlaengertBis: r.kulanzVerlaengertBis } : {}),
    ...(typeof r.preisversion === "string" && r.preisversion ? { preisversion: r.preisversion } : {}),
    ...(r.quelle === "abrechnung" || r.quelle === "bestand" ? { quelle: r.quelle } : {}),
  };
}

const MAHN_RANG = Object.freeze({
  keine: 0,
  hinweis_entwurf: 1,
  mahnung_1_entwurf: 2,
  mahnung_2_entwurf: 3,
  geklaert: 99,
});

function mahnstatusFuerStufe(stufe) {
  if (stufe === null || stufe < 0) return null;
  if (stufe >= 7) return "mahnung_2_entwurf";
  if (stufe >= 3) return "mahnung_1_entwurf";
  return "hinweis_entwurf";
}

function enthaeltKlartextIban(s) {
  if (typeof s !== "string" || s.length < 15) return false;
  const bereinigt = auditDetailsBereinigen(s);
  return typeof bereinigt === "string" && bereinigt !== s && MASKIERTE_IBAN_RE.test(bereinigt);
}

function gebuehrCentPruefen(roh) {
  if (roh === undefined || roh === null) return { ok: true, wert: 0 };
  if (typeof roh !== "number" || !Number.isSafeInteger(roh) || roh < 0 || roh > GEBUEHR_MAX_CENT) {
    return { ok: false, wert: 0 };
  }
  return { ok: true, wert: roh };
}

function abstimmungsStatusFuerRechnung(r) {
  if (!r || typeof r !== "object") return "offen";
  if (r.status === "storniert") return "storniert";
  if (r.wiederholungGesperrt === true || r.abstimmungStatus === "unklar_pruefung_vor_wiederholung") {
    return "unklar_pruefung_vor_wiederholung";
  }
  if (r.status === "ruecklastschrift") return "ruecklastschrift_offen";
  if (Array.isArray(r.gegenbuchungen) && r.gegenbuchungen.length > 0 && r.status !== "bezahlt") return "gegenbuchung";
  if (r.status === "bezahlt") return "abgestimmt_bezahlt";
  if (r.status === "ueberfaellig") return "ueberfaellig";
  return "offen";
}

function mandatSperrMetadaten(rTransaktionscode) {
  const widerrufenZuPruefen = MANDAT_WIDERRUF_SET.has(rTransaktionscode);
  const mandatZielStatus = mandatZielStatusFuerRCode(rTransaktionscode);
  const mandatSperrGrund = widerrufenZuPruefen ? (MANDAT_SPERR_GRUENDE[rTransaktionscode] || null) : null;
  const mandatStatusVorschlag = mandatZielStatus === "widerrufen"
    ? (mandatStatusUebergangErlaubt("aktiv", "widerrufen") ? "widerrufen" : null)
    : mandatZielStatus;
  return {
    mandatWiderrufenZuPruefen: widerrufenZuPruefen,
    mandatSperrGrund,
    mandatZielStatus,
    mandatStatusVorschlag,
    autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
  };
}

async function sepaMandatNutzungFortschreiben(store, rechnung, { datum, ereignisId, jetztIso, akteur }) {
  if (!rechnung || typeof rechnung !== "object") return null;
  const mandatsRef = typeof rechnung.mandatsRef === "string" && rechnung.mandatsRef.trim()
    ? rechnung.mandatsRef.trim()
    : (typeof rechnung.mandatReferenz === "string" && rechnung.mandatReferenz.trim()
      ? rechnung.mandatReferenz.trim()
      : null);
  const istSepa = rechnung.anbieter === "sepa_lastschrift" || Boolean(mandatsRef);
  if (!istSepa || !rechnung.mandantId) return null;
  const raum = typeof rechnung.raum === "string" && rechnung.raum.trim() ? rechnung.raum.trim() : "standard";
  let zielRef = mandatsRef;
  if (!zielRef) {
    const liste = await mandateFuerMandantLesen(store, {
      raum,
      mandantId: rechnung.mandantId,
      ...(rechnung.vertragId ? { vertragId: rechnung.vertragId } : {}),
    });
    if (!liste.ok) return liste;
    const aktive = liste.mandate.filter((m) => m.status === "aktiv");
    if (aktive.length !== 1) return { ok: true, uebersprungen: true, grund: "KEIN_EINDEUTIGES_MANDAT" };
    zielRef = aktive[0].mandatReferenz;
  }
  return mandatNutzungVermerken(store, {
    raum,
    mandantId: rechnung.mandantId,
    mandatReferenz: zielRef,
    nutzungsDatum: datum,
    ereignisId,
    jetztIso,
    akteur,
  });
}

async function abrechnungAusZahlungSynchronisieren(store, {
  zahlungen = [],
  ruecklastschriften = [],
  urheber = "zahlungsstatus",
  stichtag,
  erzwingen = false,
  deaktiviert = false,
}) {
  if (deaktiviert || (zahlungen.length === 0 && ruecklastschriften.length === 0)) return { ok: true, uebersprungen: true };
  return unterRaumsperre(ABRECHNUNG_ZUSTAND_SPERRE, async () => {
    let roh;
    try {
      roh = await store.get(ABRECHNUNG_ZUSTAND_KEY, { type: "json" });
    } catch {
      return { ok: false, code: "STORE_BESCHAEDIGT", fehler: "Buchhaltungszustand konnte nicht gelesen werden (fail-closed)." };
    }
    const valid = abrechnungZustandValidieren(roh);
    if (!valid.ok) return { ok: false, code: valid.code, fehler: valid.fehler };
    if (!valid.vorhanden && !erzwingen) return { ok: true, uebersprungen: true };
    return abgleichMitAbrechnungSynchronisieren(
      store,
      { zahlungen, ruecklastschriften },
      { stichtag, urheber, rechnungenEinmischen: false },
    );
  });
}

function mahnstatusOhneRueckschritt(aktuell, wunsch) {
  const akt = MAHNSTATUS.includes(aktuell) ? aktuell : "keine";
  const ziel = MAHNSTATUS.includes(wunsch) ? wunsch : "hinweis_entwurf";
  if (akt === "geklaert" && ziel !== "geklaert") return ziel;
  const aktRang = MAHN_RANG[akt] ?? 0;
  const zielRang = MAHN_RANG[ziel] ?? 0;
  return zielRang > aktRang ? ziel : akt;
}

/**
 * Gleicht ein verifiziertes Bank-/PSP-Ereignis (insbesondere alle 22 SEPA-R-Codes
 * sowie bezahlt/fehlgeschlagen/widerrufen/eingereicht) strikt idempotent und
 * mandantengetrennt gegen `zahlung:zustand` ab und schreibt den Befund persistent.
 * Verletzt niemals `SEPA_AUTO_EINZUG_ERLAUBT=false` (keine automatischen Bankaufrufe).
 * @param {any} store
 * @param {Record<string, any>} ereignis
 * @param {{ jetztIso?: string, urheber?: string, raum?: string | null, mahnstatus?: string }} [opts]
 */
export async function ruecklastschriftAusBankEreignisBuchen(store, ereignis, opts = {}) {
  const s = store || storeStandard();
  const o = istObjekt(opts) ? opts : {};
  const jetztIso = typeof o.jetztIso === "string" && o.jetztIso.trim() ? o.jetztIso.trim() : jetztIsoStandard();
  const urheber = typeof o.urheber === "string" && o.urheber.trim() ? o.urheber.trim() : "bank-webhook";
  const raumFilter = typeof o.raum === "string" && o.raum.trim() ? o.raum.trim() : null;

  if (!istObjekt(ereignis) || hatVerbotenenSchluessel(ereignis) || zuTief(ereignis)) {
    return { ok: false, status: 400, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Ungültiges Bankereignis." };
  }
  const ereignisId = typeof ereignis.ereignisId === "string" ? ereignis.ereignisId.trim() : "";
  if (!EREIGNIS_ID_RE.test(ereignisId) || enthaeltKlartextIban(ereignisId)) {
    return { ok: false, status: 422, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "ereignisId fehlt oder ist ungültig." };
  }
  const mandantId = textSauber(ereignis.mandantId, 120);
  if (!mandantId || enthaeltKlartextIban(mandantId)) {
    return { ok: false, status: 422, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "mandantId fehlt oder ist ungültig." };
  }
  const typ = typeof ereignis.typ === "string" ? ereignis.typ.trim() : "";
  if (!EREIGNIS_TYP_SET.has(typ)) {
    return { ok: false, status: 422, code: ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG, fehler: "Unbekannter Ereignistyp." };
  }
  const datum = ereignis.datum !== undefined && ereignis.datum !== null
    ? String(ereignis.datum).trim()
    : betriebstag(jetztIso);
  if (!datumGueltig(datum)) {
    return { ok: false, status: 422, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Datum muss JJJJ-MM-TT sein." };
  }
  if (ereignis.grundcode !== undefined && ereignis.grundcode !== null
    && (typeof ereignis.grundcode !== "string" || !SEPA_R_CODE_SET.has(ereignis.grundcode))) {
    return { ok: false, status: 422, code: ADAPTER_FEHLERCODES.R_CODE_UNGUELTIG, fehler: "Unbekannter SEPA-R-Code." };
  }
  const gebuehrPruefung = gebuehrCentPruefen(ereignis.gebuehrCent);
  if (!gebuehrPruefung.ok) {
    return { ok: false, status: 422, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "gebuehrCent muss eine nicht-negative ganze Zahl (Cent) sein." };
  }
  const wunschMahnstatus = o.mahnstatus !== undefined ? o.mahnstatus : (ereignis.mahnstatus === undefined ? "hinweis_entwurf" : ereignis.mahnstatus);
  if (!MAHNSTATUS.includes(wunschMahnstatus)) {
    return { ok: false, status: 422, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Ungültiger Mahnstatus." };
  }
  if (ereignis.hinweis !== undefined && ereignis.hinweis !== null && typeof ereignis.hinweis !== "string") {
    return { ok: false, status: 422, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Hinweis muss Text sein (max. 500 Zeichen)." };
  }
  const hinweisRoh = typeof ereignis.hinweis === "string" && ereignis.hinweis.trim() !== ""
    ? textSauber(String(auditDetailsBereinigen(ereignis.hinweis)), 500, true)
    : "";
  if (hinweisRoh === null) {
    return { ok: false, status: 422, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Hinweis ist ungültig (max. 500 Zeichen)." };
  }
  const normEreignis = {
    ...ereignis,
    ereignisId,
    mandantId,
    typ,
    datum,
    gebuehrCent: gebuehrPruefung.wert,
    hinweis: hinweisRoh,
  };

  const buchungErg = await zahlungAendern(s, (depot) => {
    const sichtbare = raumFilter
      ? depot.rechnungen.filter((r) => !r.raum || r.raum === raumFilter)
      : depot.rechnungen;

    const abgleich = pspEreignisAbgleichen(normEreignis, sichtbare);
    if (!abgleich.ok) {
      const code = abgleich.code || ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG;
      const status = (code === ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT || code === ADAPTER_FEHLERCODES.MANDAT_MANDANT_KONFLIKT)
        ? 409
        : 422;
      return { ok: false, status, code, fehler: abgleich.fehler || "Bankereignis konnte nicht abgeglichen werden." };
    }

    const ziel = depot.rechnungen.find((x) => x.id === abgleich.rechnungId);
    if (!ziel) {
      return { ok: false, status: 404, code: ADAPTER_FEHLERCODES.EINZUG_NICHT_GEFUNDEN, fehler: "Rechnung nicht gefunden." };
    }

    // Cross-Rechnungs-Idempotenzschutz über ALLE Rechnungen des Mandanten (auch außerhalb raumFilter)
    for (const r of depot.rechnungen) {
      if (r.mandantId !== mandantId || r.id === ziel.id) continue;
      const doppeltRl = Array.isArray(r.ruecklastschriften) && r.ruecklastschriften.some((x) => istObjekt(x) && x.ereignisId === ereignisId);
      const doppeltVl = Array.isArray(r.verlauf) && r.verlauf.some((x) => istObjekt(x) && x.ereignisId === ereignisId);
      if (doppeltRl || doppeltVl) {
        return {
          ok: false,
          status: 409,
          code: ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT,
          fehler: "ereignisId wurde bereits für eine andere Rechnung dieses Mandanten verbucht.",
        };
      }
    }

    if (abgleich.idempotent) {
      const vorhandenRl = Array.isArray(ziel.ruecklastschriften)
        ? ziel.ruecklastschriften.find((x) => istObjekt(x) && x.ereignisId === ereignisId) || null
        : null;
      const vorhandenRCode = vorhandenRl?.rTransaktionscode || null;
      const vorhandenSperr = vorhandenRCode ? mandatSperrMetadaten(vorhandenRCode) : {
        mandatWiderrufenZuPruefen: false,
        mandatSperrGrund: null,
        mandatStatusVorschlag: null,
      };
      return {
        ok: true,
        status: 200,
        idempotent: true,
        aktion: abgleich.aktion,
        rechnungId: ziel.id,
        rechnungsNummer: ziel.rechnungsNummer,
        mandantId: ziel.mandantId,
        vonStatus: abgleich.vonStatus,
        zuStatus: abgleich.zuStatus,
        rechnung: ziel,
        ruecklastschrift: vorhandenRl,
        mandatPruefenEmpfohlen: vorhandenRl?.mandatWiderrufenZuPruefen === true,
        mandatWiderrufenZuPruefen: vorhandenRl?.mandatWiderrufenZuPruefen ?? vorhandenSperr.mandatWiderrufenZuPruefen,
        mandatSperrGrund: vorhandenRl?.mandatSperrGrund ?? vorhandenSperr.mandatSperrGrund,
        mandatStatusVorschlag: vorhandenRl?.mandatStatusVorschlag ?? vorhandenSperr.mandatStatusVorschlag,
      };
    }

    if (abgleich.aktion === "keine_aenderung") {
      return {
        ok: true,
        status: 200,
        idempotent: false,
        aktion: abgleich.aktion,
        rechnungId: ziel.id,
        rechnungsNummer: ziel.rechnungsNummer,
        mandantId: ziel.mandantId,
        vonStatus: ziel.status,
        zuStatus: ziel.status,
        rechnung: ziel,
        ruecklastschrift: null,
        mandatPruefenEmpfohlen: false,
        mandatWiderrufenZuPruefen: false,
        mandatSperrGrund: null,
        mandatStatusVorschlag: null,
      };
    }

    if (typeof ziel.datum === "string" && datum < ziel.datum) {
      return {
        ok: false,
        status: 422,
        code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG,
        fehler: "Ereignisdatum darf nicht vor dem Rechnungsdatum liegen.",
      };
    }

    const alterStatus = ziel.status;
    ziel.verlauf = Array.isArray(ziel.verlauf) ? ziel.verlauf : [];

    if (typ === "ruecklastschrift" || typ === "widerrufen") {
      const rTransaktionscode = abgleich.ruecklastschrift?.rTransaktionscode || (typ === "widerrufen" ? "MD01" : "sonstige");
      const grundcode = zuBasisRuecklastschriftCode(rTransaktionscode);
      const sperr = mandatSperrMetadaten(rTransaktionscode);
      const neuerMahnstatus = mahnstatusOhneRueckschritt(ziel.mahnstatus, wunschMahnstatus);
      const eintrag = {
        id: neueId("rl"),
        ereignisId,
        typ,
        betragCent: abgleich.ruecklastschrift?.betragCent ?? null,
        datum,
        grundcode,
        rTransaktionscode,
        gebuehrCent: gebuehrPruefung.wert,
        hinweis: hinweisRoh,
        mahnstatus: neuerMahnstatus,
        mandatWiderrufenZuPruefen: sperr.mandatWiderrufenZuPruefen,
        mandatSperrGrund: sperr.mandatSperrGrund,
        mandatStatusVorschlag: sperr.mandatStatusVorschlag,
        erfasstAm: jetztIso,
        erfasstVon: urheber,
      };
      ziel.status = "ruecklastschrift";
      ziel.mahnstatus = neuerMahnstatus;
      ziel.letzteRuecklastschrift = eintrag;
      ziel.ruecklastschriften = Array.isArray(ziel.ruecklastschriften) ? ziel.ruecklastschriften : [];
      ziel.ruecklastschriften.unshift(eintrag);
      ziel.verlauf.push({
        status: "ruecklastschrift",
        von: alterStatus,
        zeit: jetztIso,
        datum,
        urheber,
        ereignisId,
        typ,
        grundcode,
        rTransaktionscode,
        gebuehrCent: gebuehrPruefung.wert,
        ...(abgleich.ruecklastschrift?.betragCent !== null && abgleich.ruecklastschrift?.betragCent !== undefined
          ? { betragCent: abgleich.ruecklastschrift.betragCent }
          : {}),
      });
      ziel.geaendertAm = jetztIso;
      auditAnhaengen(depot, {
        aktion: "ruecklastschrift",
        rechnungId: ziel.id,
        mandantId: ziel.mandantId,
        raum: ziel.raum || null,
        urheber,
        zeit: jetztIso,
        details: {
          ereignisId,
          typ,
          grundcode,
          rTransaktionscode,
          gebuehrCent: gebuehrPruefung.wert,
          datum,
          mahnstatus: neuerMahnstatus,
          mandatWiderrufenZuPruefen: sperr.mandatWiderrufenZuPruefen,
          mandatSperrGrund: sperr.mandatSperrGrund,
          von: alterStatus,
        },
      });
      return {
        ok: true,
        status: 200,
        idempotent: false,
        aktion: abgleich.aktion,
        rechnungId: ziel.id,
        rechnungsNummer: ziel.rechnungsNummer,
        mandantId: ziel.mandantId,
        vonStatus: alterStatus,
        zuStatus: "ruecklastschrift",
        rechnung: ziel,
        ruecklastschrift: eintrag,
        mandatPruefenEmpfohlen: abgleich.mandatPruefenEmpfohlen === true || sperr.mandatWiderrufenZuPruefen,
        mandatWiderrufenZuPruefen: sperr.mandatWiderrufenZuPruefen,
        mandatSperrGrund: sperr.mandatSperrGrund,
        mandatStatusVorschlag: sperr.mandatStatusVorschlag,
      };
    }

    if (typ === "bezahlt") {
      ziel.status = "bezahlt";
      if (ziel.mahnstatus && ziel.mahnstatus !== "keine") {
        ziel.mahnstatus = "geklaert";
      }
      ziel.verlauf.push({
        status: "bezahlt",
        von: alterStatus,
        zeit: jetztIso,
        datum,
        urheber,
        ereignisId,
        typ: "bezahlt",
        ...(normEreignis.betragCent !== undefined && normEreignis.betragCent !== null ? { betragCent: normEreignis.betragCent } : {}),
      });
      ziel.geaendertAm = jetztIso;
      auditAnhaengen(depot, {
        aktion: "statuswechsel",
        rechnungId: ziel.id,
        mandantId: ziel.mandantId,
        raum: ziel.raum || null,
        urheber,
        zeit: jetztIso,
        details: { ereignisId, typ: "bezahlt", von: alterStatus, zu: "bezahlt", datum },
      });
      return {
        ok: true,
        status: 200,
        idempotent: false,
        aktion: "bezahlt",
        rechnungId: ziel.id,
        rechnungsNummer: ziel.rechnungsNummer,
        mandantId: ziel.mandantId,
        vonStatus: alterStatus,
        zuStatus: "bezahlt",
        rechnung: ziel,
        ruecklastschrift: null,
        mandatPruefenEmpfohlen: false,
        mandatWiderrufenZuPruefen: false,
        mandatSperrGrund: null,
        mandatStatusVorschlag: null,
      };
    }

    // typ === "fehlgeschlagen"
    const neuerMahnstatus = mahnstatusOhneRueckschritt(ziel.mahnstatus, "hinweis_entwurf");
    ziel.status = "ueberfaellig";
    ziel.mahnstatus = neuerMahnstatus;
    ziel.verlauf.push({
      status: "ueberfaellig",
      von: alterStatus,
      zeit: jetztIso,
      datum,
      urheber,
      ereignisId,
      typ: "fehlgeschlagen",
    });
    ziel.geaendertAm = jetztIso;
    auditAnhaengen(depot, {
      aktion: "statuswechsel",
      rechnungId: ziel.id,
      mandantId: ziel.mandantId,
      raum: ziel.raum || null,
      urheber,
      zeit: jetztIso,
      details: { ereignisId, typ: "fehlgeschlagen", von: alterStatus, zu: "ueberfaellig", datum, mahnstatus: neuerMahnstatus },
    });
    return {
      ok: true,
      status: 200,
      idempotent: false,
      aktion: "fehlgeschlagen",
      rechnungId: ziel.id,
      rechnungsNummer: ziel.rechnungsNummer,
      mandantId: ziel.mandantId,
      vonStatus: alterStatus,
      zuStatus: "ueberfaellig",
      rechnung: ziel,
      ruecklastschrift: null,
      mandatPruefenEmpfohlen: false,
      mandatWiderrufenZuPruefen: false,
      mandatSperrGrund: null,
      mandatStatusVorschlag: null,
    };
  });

  if (buchungErg && buchungErg.ok === true && !buchungErg.idempotent
    && (typ === "ruecklastschrift" || typ === "widerrufen")
    && (buchungErg.mandatWiderrufenZuPruefen === true || typ === "widerrufen")) {
    const rZiel = buchungErg.rechnung || {};
    const rCode = buchungErg.ruecklastschrift?.rTransaktionscode || (typ === "widerrufen" ? "MD01" : "sonstige");
    const zielStatus = typ === "widerrufen"
      ? "widerrufen"
      : (mandatZielStatusFuerRCode(rCode) || "ausgesetzt");
    const mEntscheidung = await mandatAusRuecklastschriftAktualisieren(s, {
      raum: rZiel.raum || raumFilter || "standard",
      mandantId: buchungErg.mandantId,
      mandatReferenz: rZiel.mandatsRef || rZiel.mandatReferenz || normEreignis.mandatReferenz || null,
      vertragId: rZiel.vertragId || null,
      ereignisId,
      rTransaktionscode: rCode,
      mandatSperrGrund: buchungErg.mandatSperrGrund || null,
      zielStatus,
      datum,
      jetztIso,
      rolle: "betreiber",
      akteur: urheber,
    });
    const abrSync = await abrechnungAusZahlungSynchronisieren(s, {
      ruecklastschriften: [{
        ereignisId: `zs-rl:${ereignisId}`,
        rechnungId: buchungErg.rechnungId,
        mandantId: buchungErg.mandantId,
        betragCent: Number.isSafeInteger(buchungErg.ruecklastschrift?.betragCent)
          ? buchungErg.ruecklastschrift.betragCent
          : Math.round(Number(rZiel.bruttoEuro || 0) * 100),
        waehrung: "EUR",
        datum,
        referenz: rZiel.rechnungsNummer || ereignisId,
        rsnCd: rCode,
        gebuehrCent: gebuehrPruefung.wert,
        addtlInf: hinweisRoh,
        quelle: "auto",
        urheber,
      }],
      urheber,
      stichtag: datum,
      erzwingen: o.syncAbrechnung === true,
      deaktiviert: o.nurZahlungZustand === true,
    });
    return { ...buchungErg, mandatEntscheidung: mEntscheidung, ...(abrSync.uebersprungen ? {} : { abrechnungSync: { ok: abrSync.ok, ...(abrSync.code ? { code: abrSync.code } : {}) } }) };
  }
  if (buchungErg && buchungErg.ok === true && !buchungErg.idempotent && typ === "bezahlt") {
    const rZiel = buchungErg.rechnung || {};
    const nutzung = o.nurZahlungZustand === true
      ? null
      : await sepaMandatNutzungFortschreiben(s, rZiel, { datum, ereignisId, jetztIso, akteur: urheber });
    const betragCent = Number.isSafeInteger(normEreignis.betragCent) && normEreignis.betragCent > 0
      ? normEreignis.betragCent
      : Math.round(Number(rZiel.bruttoEuro || 0) * 100);
    const abrSync = await abrechnungAusZahlungSynchronisieren(s, {
      zahlungen: betragCent > 0 ? [{
        ereignisId: `zs-pay:${ereignisId}`,
        rechnungId: buchungErg.rechnungId,
        mandantId: buchungErg.mandantId,
        betragCent,
        waehrung: "EUR",
        datum,
        referenz: rZiel.rechnungsNummer || ereignisId,
        quelle: "auto",
        urheber,
      }] : [],
      urheber,
      stichtag: datum,
      erzwingen: o.syncAbrechnung === true,
      deaktiviert: o.nurZahlungZustand === true,
    });
    return {
      ...buchungErg,
      ...(nutzung && !nutzung.uebersprungen ? { mandatNutzung: { ok: nutzung.ok, idempotent: nutzung.idempotent === true } } : {}),
      ...(abrSync.uebersprungen ? {} : { abrechnungSync: { ok: abrSync.ok, ...(abrSync.code ? { code: abrSync.code } : {}) } }),
    };
  }
  if (buchungErg && buchungErg.ok === true && !buchungErg.idempotent && (typ === "ruecklastschrift" || typ === "widerrufen")) {
    const rZiel = buchungErg.rechnung || {};
    const rCode = buchungErg.ruecklastschrift?.rTransaktionscode || (typ === "widerrufen" ? "MD01" : "sonstige");
    const abrSync = await abrechnungAusZahlungSynchronisieren(s, {
      ruecklastschriften: [{
        ereignisId: `zs-rl:${ereignisId}`,
        rechnungId: buchungErg.rechnungId,
        mandantId: buchungErg.mandantId,
        betragCent: Number.isSafeInteger(buchungErg.ruecklastschrift?.betragCent)
          ? buchungErg.ruecklastschrift.betragCent
          : Math.round(Number(rZiel.bruttoEuro || 0) * 100),
        waehrung: "EUR",
        datum,
        referenz: rZiel.rechnungsNummer || ereignisId,
        rsnCd: rCode,
        gebuehrCent: gebuehrPruefung.wert,
        addtlInf: hinweisRoh,
        quelle: "auto",
        urheber,
      }],
      urheber,
      stichtag: datum,
      erzwingen: o.syncAbrechnung === true,
      deaktiviert: o.nurZahlungZustand === true,
    });
    if (!abrSync.uebersprungen) {
      return { ...buchungErg, abrechnungSync: { ok: abrSync.ok, ...(abrSync.code ? { code: abrSync.code } : {}) } };
    }
  }
  return buchungErg;
}

function verzugUebersichtBauen(rechnungen, heute, kulanzTage) {
  const mandanten = [...new Set(
    rechnungen
      .filter((r) => r && r.mandantId && ["offen", "ueberfaellig", "ruecklastschrift"].includes(r.status)
        && r.istTestrechnung !== true && r.anbieter !== "testausgang")
      .map((r) => String(r.mandantId)),
  )];
  const aus = {};
  for (const mid of mandanten) {
    const erg = mandantVerzugAuswerten(rechnungen, mid, heute, { kulanzTage });
    if (erg.offeneUeberfaellige > 0) aus[mid] = erg;
  }
  return aus;
}

/**
 * Liest den aktuellen Zahlungsverzug eines Kundenmandanten aus `zahlung:zustand`
 * (für Schreibsperre ab Tag 14 gemäß Beschluss 11.12.2026 Nr. 63 / B-16).
 */
export async function mandantVerzugLesen(store, mandantId, heute, optionen = {}) {
  const s = store || storeStandard();
  const depot = await zahlungLesen(s);
  const bt = betreiberstammdatenNormalisieren(depot.betreiberdaten);
  const opt = optionen && typeof optionen === "object" ? optionen : {};
  const raum = typeof opt.raum === "string" && opt.raum.trim() ? opt.raum.trim() : null;
  const kanErg = await kanonischeZahlungsstatusListeLaden(s, {
    depotRechnungen: depot.rechnungen,
    heute,
    nurRaum: raum,
    einschliesslichBestand: Boolean(raum),
  });
  const kandidaten = kanErg.ok === true ? kanErg.rechnungen : depot.rechnungen;
  let einzelRaum = false;
  if (brauchtEinzelRaumPruefung(kandidaten, raum, String(mandantId))) {
    const raeume = await raeumeMitMandant(s, String(mandantId));
    einzelRaum = istEinzelRaum(s, raeume, raum);
  }
  return mandantVerzugAuswerten(kandidaten, mandantId, heute, { kulanzTage: bt.kulanzTage, ...(raum ? { raum, einzelRaum } : {}) });
}

export function rechnungValidieren(eingabe, {
  urheber = "betreiber",
  jetztIso = jetztIsoStandard(),
  zahlungszielTage = ZAHLUNGSZIEL_STANDARD_TAGE,
  kleinunternehmer = false,
  standardSteuersatz = 19,
} = {}) {
  if (!istObjekt(eingabe)) return { ok: false, fehler: "Ungültige Eingabe (Objekt erwartet)." };
  if (hatVerbotenenSchluessel(eingabe)) {
    return { ok: false, fehler: "Unzulässiges Feld." };
  }
  const mandantId = textSauber(eingabe.mandantId, 120);
  if (!mandantId) return { ok: false, fehler: "Mandant-ID fehlt oder ist ungültig." };
  const mandantName = eingabe.mandantName !== undefined && eingabe.mandantName !== null && String(eingabe.mandantName).trim() !== ""
    ? textSauber(String(eingabe.mandantName), 200)
    : mandantId;
  if (!mandantName) return { ok: false, fehler: "Mandantenname ist ungültig." };

  const jetztTag = betriebstag(jetztIso);
  const rechnungsNummer = eingabe.rechnungsNummer !== undefined && eingabe.rechnungsNummer !== null && String(eingabe.rechnungsNummer).trim() !== ""
    ? textSauber(String(eingabe.rechnungsNummer), 60)
    : autoRechnungsNummer(jetztTag);
  if (!rechnungsNummer) return { ok: false, fehler: "Rechnungsnummer ist ungültig." };

  const istTestrechnung = eingabe.istTestrechnung === true;
  const anbieter = eingabe.anbieter === undefined ? (istTestrechnung ? "testausgang" : "rechnung") : eingabe.anbieter;
  if (!ANBIETER.includes(anbieter)) {
    return { ok: false, fehler: `Ungültiger Zahlungsweg. Erlaubt: ${ANBIETER.join(", ")}.` };
  }

  const startStatus = eingabe.status === undefined ? "entwurf" : eingabe.status;
  if (!["entwurf", "offen"].includes(startStatus)) {
    return { ok: false, fehler: "Neue Rechnungen dürfen nur im Status „entwurf“ oder „offen“ angelegt werden." };
  }

  const datum = eingabe.datum ? String(eingabe.datum).trim() : jetztTag;
  if (!datumGueltig(datum)) return { ok: false, fehler: "Rechnungsdatum muss JJJJ-MM-TT sein." };
  const faelligStandard = faelligkeitAusDatum(datum, zahlungszielTage) || datum;
  const faelligAm = eingabe.faelligAm ? String(eingabe.faelligAm).trim() : faelligStandard;
  if (!datumGueltig(faelligAm)) return { ok: false, fehler: "Fälligkeitsdatum muss JJJJ-MM-TT sein." };
  if (faelligAm < datum) return { ok: false, fehler: "Fälligkeitsdatum darf nicht vor dem Rechnungsdatum liegen." };
  const abrechnungsMonat = eingabe.abrechnungsMonat ? String(eingabe.abrechnungsMonat).trim() : datum.slice(0, 7);
  if (!monatGueltig(abrechnungsMonat)) return { ok: false, fehler: "abrechnungsMonat muss JJJJ-MM sein." };

  const positionen = Array.isArray(eingabe.positionen) ? eingabe.positionen : [];
  if (positionen.length > 60) return { ok: false, fehler: "Zu viele Rechnungspositionen (max. 60)." };
  for (const p of positionen) {
    if (!istObjekt(p)) return { ok: false, fehler: "Ungültige Rechnungsposition." };
    if (p.endbetragEuro !== undefined && !betragEuroGueltig(p.endbetragEuro)) {
      return { ok: false, fehler: "Positionsbetrag muss eine nicht-negative Zahl bis 10.000.000 EUR mit höchstens zwei Nachkommastellen sein." };
    }
    if (p.betragEuro !== undefined && !betragEuroGueltig(p.betragEuro)) {
      return { ok: false, fehler: "Positionsbetrag muss eine nicht-negative Zahl bis 10.000.000 EUR mit höchstens zwei Nachkommastellen sein." };
    }
  }

  const rohSteuer = kleinunternehmer
    ? 0
    : (eingabe.steuersatz === undefined ? standardSteuersatz : eingabe.steuersatz);
  if (typeof rohSteuer !== "number" || !Number.isFinite(rohSteuer) || rohSteuer < 0 || rohSteuer > 100
    || Math.abs(Math.round(rohSteuer * 100) - rohSteuer * 100) >= 1e-6) {
    return { ok: false, fehler: "Steuersatz muss zwischen 0 und 100 liegen (höchstens zwei Nachkommastellen)." };
  }

  const rabattBetragEuro = eingabe.rabattBetragEuro === undefined ? 0 : eingabe.rabattBetragEuro;
  if (!betragEuroGueltig(rabattBetragEuro)) {
    return { ok: false, fehler: "rabattBetragEuro muss eine nicht-negative Zahl bis 10.000.000 EUR mit höchstens zwei Nachkommastellen sein." };
  }

  let rabattText = null;
  if (eingabe.rabattText !== undefined && eingabe.rabattText !== null) {
    if (typeof eingabe.rabattText !== "string") return { ok: false, fehler: "Rabatttext muss ein Text sein." };
    rabattText = textSauber(eingabe.rabattText, 160, true);
    if (rabattText === null) return { ok: false, fehler: "Rabatttext ist ungültig (max. 160 Zeichen)." };
    if (rabattText === "") rabattText = null;
  }
  let mandantAnschrift = null;
  if (eingabe.mandantAnschrift !== undefined && eingabe.mandantAnschrift !== null) {
    if (typeof eingabe.mandantAnschrift !== "string") return { ok: false, fehler: "Mandantenanschrift muss ein Text sein." };
    mandantAnschrift = textSauber(eingabe.mandantAnschrift, 500, true);
    if (mandantAnschrift === null) return { ok: false, fehler: "Mandantenanschrift ist ungültig (max. 500 Zeichen)." };
    if (mandantAnschrift === "") mandantAnschrift = null;
  }
  let zahlungsreferenz = null;
  if (eingabe.zahlungsreferenz !== undefined && eingabe.zahlungsreferenz !== null) {
    if (typeof eingabe.zahlungsreferenz !== "string") return { ok: false, fehler: "Zahlungsreferenz muss ein Text sein." };
    zahlungsreferenz = textSauber(eingabe.zahlungsreferenz, 120, true);
    if (zahlungsreferenz === null) return { ok: false, fehler: "Zahlungsreferenz ist ungültig (max. 120 Zeichen)." };
    if (zahlungsreferenz === "") zahlungsreferenz = null;
  }
  let preisversionId = null;
  if (eingabe.preisversion !== undefined && eingabe.preisversion !== null && String(eingabe.preisversion).trim() !== "") {
    const pv = textSauber(String(eingabe.preisversion), 40);
    if (!pv || !preisversionBekannt(pv)) {
      return { ok: false, fehler: "Unbekannte Preisversion." };
    }
    preisversionId = pv;
  }

  const summen = testrechnungSummenBerechnen({ positionen, rabattBetragEuro, steuersatz: rohSteuer });
  if (summen.bruttoEuro > BETRAG_MAX_EURO) {
    return { ok: false, fehler: "Rechnungs-Bruttobetrag überschreitet die zulässige Obergrenze von 10.000.000 EUR." };
  }

  return {
    ok: true,
    rechnung: {
      id: neueId("zr"),
      rechnungsNummer,
      mandantId,
      ...(typeof eingabe.raum === "string" && eingabe.raum.trim() ? { raum: eingabe.raum.trim() } : {}),
      mandantName,
      mandantAnschrift,
      abrechnungsMonat,
      datum,
      faelligAm,
      status: startStatus,
      istTestrechnung,
      anbieter,
      zahlungsreferenz,
      mahnstatus: "keine",
      ruecklastschriften: [],
      letzteRuecklastschrift: null,
      positionen: summen.positionen,
      zwischensummeEuro: summen.zwischensummeEuro,
      rabattBetragEuro: summen.rabattBetragEuro,
      rabattText,
      nettoEuro: summen.nettoEuro,
      steuersatz: summen.steuersatz,
      steuerEuro: summen.steuerEuro,
      bruttoEuro: summen.bruttoEuro,
      ...(preisversionId ? { preisversion: preisversionId } : {}),
      verlauf: [{ status: startStatus, zeit: jetztIso, urheber }],
      erstelltAm: jetztIso,
      geaendertAm: jetztIso,
    },
  };
}

async function rumpfLesen(req) {
  const cl = Number(req.headers.get("content-length"));
  if (Number.isFinite(cl) && cl > RUMPF_MAX_BYTES) return { zuGross: true };
  const roh = await req.text();
  if (Buffer.byteLength(roh, "utf8") > RUMPF_MAX_BYTES) return { zuGross: true };
  if (!roh.trim()) return { daten: {} };
  try {
    const daten = JSON.parse(roh);
    if (zuTief(daten)) return { fehlerAntwort: jsonAntwort(zuTiefRumpf(), 400) };
    if (!istObjekt(daten)) return { fehler: "JSON-Objekt erwartet." };
    if (hatVerbotenenSchluessel(daten)) return { fehler: "Unzulässiger Schlüssel." };
    return { daten };
  } catch {
    return { fehler: "Ungültiges JSON." };
  }
}

async function sitzungAufloesen(req, store) {
  const s = (await arbeitssitzungLesen(req, { store })).sitzung;
  if (!s) return { fehler: jsonAntwort({ fehler: "Nicht angemeldet." }, 401) };
  if (s.rolle === "betreiber") {
    if (s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true) {
      return { fehler: jsonAntwort({ fehler: "Keine Berechtigung." }, 403) };
    }
    if (betreiberPflicht() && s.zweifaktor !== true) {
      await sitzungBeenden(merkmalAus(req));
      return { fehler: jsonAntwort({ fehler: "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401) };
    }
    const qaRaum = qaBetreiberRaum(s);
    const qaMandanten = qaRaum ? await qaRaumMandanten(store, qaRaum) : null;
    return { sitzung: s, istBetreiber: true, mandantId: null, rolle: "betreiber", qaRaum, qaMandanten, bestand: null };
  }
  const tor = await sitzungsRaumTor(store, s);
  if (tor) return { fehler: tor };
  if (!sitzungsRolleBekannt(s.rolle) || s.demo === true || s.nurSicherung === true
    || s.intelligence === true || s.platzhalter === true || s.support === true) {
    return { fehler: jsonAntwort({ fehler: "Keine Berechtigung." }, 403) };
  }
  const gelesen = await bestandLesenStreng(store, s.bestand);
  const bestand = gelesen && gelesen.bestand;
  const m = bestand ? eigenerMandant(bestand, s) : null;
  if (!m) return { fehler: jsonAntwort({ fehler: "Keine Berechtigung." }, 403) };
  const rolle = wirksameRolle(s, bestand);
  if (rollenSitzungOhneFaktor(s, rolle)) {
    await sitzungBeenden(merkmalAus(req));
    return { fehler: jsonAntwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401) };
  }
  if (!KUNDEN_LESEROLLEN.has(rolle) || !s.mandantId) {
    return { fehler: jsonAntwort({ fehler: "Keine Berechtigung." }, 403) };
  }
  return { sitzung: s, istBetreiber: false, mandantId: s.mandantId, raum: String(s.bestand), rolle, bestand };
}

const FRISCH_MS = 20 * 60 * 1000;
const frisch = (s) => !!(s && s.seit && Date.now() - s.seit < FRISCH_MS);
const neuAnmelden = () => jsonAntwort(
  { fehler: "Bitte neu anmelden.", code: "SITZUNG_NICHT_FRISCH", neuAnmelden: true },
  401,
);

function betreiberSitzungSchreibBereit(s) {
  if (s.zweifaktor !== true) {
    return jsonAntwort({
      fehler: "Diese Aktion erfordert eine Anmeldung mit zweitem Faktor und einen frischen Code aus der App.",
      zweifaktor: "einrichten",
    }, 403);
  }
  if (!frisch(s)) return neuAnmelden();
  return null;
}

async function betreiberSchreibFaktorPruefen({ store, s, k, code, aktion, faktorPruefFn }) {
  const sitzungFehler = betreiberSitzungSchreibBereit(s);
  if (sitzungFehler) {
    await protokoll("zweifaktor", k, "abgewiesen", `${aktion}: Sitzung ohne zweiten Faktor oder nicht frisch`);
    return sitzungFehler;
  }
  const pruefer = typeof faktorPruefFn === "function" ? faktorPruefFn : betreiberFaktorFrisch;
  const faktor = await pruefer({ store, k, sitzung: s, code });
  if (faktor && faktor.antwort) return faktor.antwort;
  if (!faktor || faktor.aktiv !== true) {
    await protokoll("zweifaktor", k, "abgewiesen", `${aktion}: kein zweiter Faktor eingerichtet`);
    return jsonAntwort({
      fehler: "Diese Aktion erfordert einen eingerichteten zweiten Faktor und einen frischen Code aus der App.",
      zweifaktor: "einrichten",
    }, 403);
  }
  return null;
}

function benutzerBezeichner(s) {
  if (s.rolle === "betreiber") return s.name ? `betreiber:${s.name}` : "betreiber";
  return `${s.mandantId}:${s.person || s.rolle}`;
}

export async function zahlungsstatusBehandeln(req, optionen = {}) {
  const url = new URL(req.url);
  const pfad = url.pathname;
  const store = optionen.store || storeStandard();
  const jetztIso = optionen.jetztIso || jetztIsoStandard();

  const bekanntePfade = new Set([
    "/api/zahlungsstatus",
    "/api/zahlungsstatus/ruecklastschrift",
    "/api/zahlungsstatus/rechnung-html",
  ]);
  if (!bekanntePfade.has(pfad)) return jsonAntwort({ fehler: "Unbekannter Pfad." }, 404);
  if (req.method !== "GET" && !herkunftErlaubt(req)) {
    return jsonAntwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  }

  try {
    const auth = await sitzungAufloesen(req, store);
    if (auth.fehler) return auth.fehler;
    const {
      sitzung: s,
      istBetreiber,
      mandantId: eigeneMandantId,
      raum: eigenerRaum = null,
      bestand: kundenBestand = null,
      qaRaum = null,
      qaMandanten = null,
    } = auth;
    const urheber = benutzerBezeichner(s);
    const qaEinzelRaum = new Map();
    if (qaRaum && qaMandanten) {
      for (const mid of qaMandanten) {
        const raeume = await raeumeMitMandant(store, mid);
        qaEinzelRaum.set(mid, istEinzelRaum(store, raeume, qaRaum));
      }
    }
    const eintragErlaubtQa = (e) => !qaMandanten || (
      Boolean(e && typeof e === "object" && e.mandantId)
      && qaMandanten.has(e.mandantId)
      && eintragPasstZuRaum(e, qaRaum, String(e.mandantId), qaEinzelRaum.get(String(e.mandantId)) === true)
    );

    const bz = await bremse(req.method === "GET" ? "zahlungsstatus" : "schreiben", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);

    /* ---------- GET /api/zahlungsstatus ---------- */
    if (pfad === "/api/zahlungsstatus" && req.method === "GET") {
      const filterStatus = url.searchParams.get("status");
      const filterMandant = url.searchParams.get("mandantId");
      if (filterStatus && !ZAHLUNG_STATUS.includes(filterStatus)) {
        return jsonAntwort({ fehler: "Unbekannter Status-Filter." }, 400);
      }

      const depot = await zahlungLesen(store);
      const heute = betriebstag(jetztIso);
      const bt = betreiberstammdatenNormalisieren(depot.betreiberdaten);
      const kulanzTage = bt.kulanzTage;
      const einschliesslichBestandParam = url.searchParams.get("einschliesslichBestand");
      const mitBestand = !istBetreiber
        || einschliesslichBestandParam === "1"
        || einschliesslichBestandParam === "true";
      const kanErg = await kanonischeZahlungsstatusListeLaden(store, {
        depotRechnungen: depot.rechnungen,
        heute,
        nurRaum: !istBetreiber ? eigenerRaum : qaRaum,
        bestandDirekt: !istBetreiber ? kundenBestand : null,
        einschliesslichBestand: mitBestand,
      });
      if (kanErg.ok !== true) {
        return jsonAntwort({ fehler: kanErg.fehler, code: kanErg.code }, kanErg.status || 503);
      }
      const kanonischeRechnungen = kanErg.rechnungen;
      const mitVerzug = (r) => {
        if (
          !["offen", "ueberfaellig", "ruecklastschrift"].includes(r.status)
          || r.istTestrechnung === true
          || r.anbieter === "testausgang"
          || (typeof r.bruttoEuro === "number" && (!Number.isFinite(r.bruttoEuro) || r.bruttoEuro <= 0))
        ) {
          return { ...r, verzug: null };
        }
        const vt = verzugTermine(r.faelligAm, heute, { kulanzTage });
        if (!vt) return { ...r, verzug: null };
        const kulanzAktiv = typeof r.kulanzVerlaengertBis === "string"
          && faelligkeitAusDatum(r.kulanzVerlaengertBis, 0) === r.kulanzVerlaengertBis
          && r.kulanzVerlaengertBis >= heute;
        return {
          ...r,
          verzug: kulanzAktiv
            ? { ...vt, leseUndExportNur: false, kulanzAktiv: true, kulanzVerlaengertBis: r.kulanzVerlaengertBis }
            : vt,
        };
      };

      const mitMandatUndAbstimmung = async (liste) => {
        const ergebnis = [];
        for (const r of liste) {
          const mInfo = await mandatRechnungsStatusZusammenfassen(store, {
            raum: r.raum || eigenerRaum || qaRaum || "standard",
            mandantId: r.mandantId || eigeneMandantId || "",
            vertragId: r.vertragId || null,
            mandatsRef: r.mandatsRef || r.mandatReferenz || null,
            rechnungsNummer: r.rechnungsNummer || null,
            rechnungId: r.id || null,
            stichtag: heute,
          });
          ergebnis.push({
            ...r,
            abstimmungStatus: abstimmungsStatusFuerRechnung(r),
            mandatStatusInfo: mInfo,
          });
        }
        return ergebnis;
      };

      if (!istBetreiber) {
        if (filterMandant && filterMandant !== eigeneMandantId) {
          return jsonAntwort({ fehler: "Zugriff auf fremden Mandanten nicht erlaubt." }, 403);
        }
        let einzelRaum = false;
        if (brauchtEinzelRaumPruefung(kanonischeRechnungen, eigenerRaum, eigeneMandantId)) {
          const raeume = await raeumeMitMandant(store, eigeneMandantId);
          einzelRaum = istEinzelRaum(store, raeume, eigenerRaum);
        }
        const rechnungen = await mitMandatUndAbstimmung(
          kanonischeRechnungen
            .filter((r) => eintragPasstZuRaum(r, eigenerRaum, eigeneMandantId, einzelRaum))
            .filter((r) => !filterStatus || r.status === filterStatus)
            .map(kundenRechnungBereinigen)
            .map(mitVerzug),
        );
        return jsonAntwort({
          mandantId: eigeneMandantId,
          rechnungen,
          verzugStatus: mandantVerzugAuswerten(kanonischeRechnungen, eigeneMandantId, heute, { kulanzTage, raum: eigenerRaum, einzelRaum }),
          betreiberdaten: betreiberstammdatenFuerKunde(bt),
        });
      }

      if (filterMandant && qaMandanten && !qaMandanten.has(filterMandant)) {
        return jsonAntwort({ fehler: "Zugriff auf fremden Mandanten nicht erlaubt." }, 403);
      }
      if (qaRaum && qaMandanten) {
        for (const mid of qaMandanten) {
          if (!qaEinzelRaum.has(mid) && brauchtEinzelRaumPruefung(kanonischeRechnungen, qaRaum, mid)) {
            const raeume = await raeumeMitMandant(store, mid);
            qaEinzelRaum.set(mid, istEinzelRaum(store, raeume, qaRaum));
          }
        }
      }
      const sichtbareRechnungen = kanonischeRechnungen.filter(eintragErlaubtQa);
      const rechnungen = await mitMandatUndAbstimmung(
        sichtbareRechnungen
          .filter((r) => !filterMandant || r.mandantId === filterMandant)
          .filter((r) => !filterStatus || r.status === filterStatus)
          .map(mitVerzug),
      );
      return jsonAntwort({
        rechnungen,
        erlaubteAnbieter: ANBIETER,
        betreiberdaten: bt,
        verzugRegel: {
          zahlungszielTage: bt.zahlungsziel,
          kulanzTage,
          stufen: VERZUG_STUFEN,
        },
        verzugUebersicht: verzugUebersichtBauen(sichtbareRechnungen, heute, kulanzTage),
        audit: depot.audit
          .filter((a) => (qaMandanten
            ? (eintragErlaubtQa(a) && (!filterMandant || a.mandantId === filterMandant))
            : (!a.mandantId || !filterMandant || a.mandantId === filterMandant)))
          .slice(-200)
          .reverse(),
      });
    }

    /* ---------- GET /api/zahlungsstatus/rechnung-html ---------- */
    if (pfad === "/api/zahlungsstatus/rechnung-html" && req.method === "GET") {
      const id = textSauber(url.searchParams.get("id") || "", 80);
      if (!id) return jsonAntwort({ fehler: "Rechnungs-ID fehlt." }, 400);
      const depot = await zahlungLesen(store);
      const heute = betriebstag(jetztIso);
      const kanHtmlErg = await kanonischeZahlungsstatusListeLaden(store, {
        depotRechnungen: depot.rechnungen,
        heute,
        nurRaum: !istBetreiber ? eigenerRaum : null,
        bestandDirekt: !istBetreiber ? kundenBestand : null,
        einschliesslichBestand: true,
      });
      if (kanHtmlErg.ok !== true) {
        return jsonAntwort({ fehler: kanHtmlErg.fehler, code: kanHtmlErg.code }, kanHtmlErg.status || 503);
      }
      const trefferListe = kanHtmlErg.rechnungen.filter((r) => r.id === id || r.rechnungsNummer === id);
      if (trefferListe.length === 0) return jsonAntwort({ fehler: "Rechnung nicht gefunden." }, 404);
      let ziel = null;
      if (!istBetreiber) {
        let einzelRaum = false;
        if (brauchtEinzelRaumPruefung(trefferListe, eigenerRaum, eigeneMandantId)) {
          const raeume = await raeumeMitMandant(store, eigeneMandantId);
          einzelRaum = istEinzelRaum(store, raeume, eigenerRaum);
        }
        ziel = trefferListe.find((r) => eintragPasstZuRaum(r, eigenerRaum, eigeneMandantId, einzelRaum)) || null;
        if (!ziel) {
          return jsonAntwort({ fehler: "Zugriff auf fremden Mandanten nicht erlaubt." }, 403);
        }
      } else {
        ziel = trefferListe.find((r) => eintragErlaubtQa(r)) || null;
        if (!ziel) {
          return jsonAntwort({ fehler: "Zugriff auf fremden Mandanten nicht erlaubt." }, 403);
        }
      }
      const html = testrechnungHtmlErzeugen({
        ...ziel,
        ...(depot.betreiberdaten ? { betreiber: depot.betreiberdaten } : {}),
      });
      const sichereNr = String(ziel.rechnungsNummer || ziel.id || "entwurf")
        .replace(DATEINAME_SAFE_RE, "_")
        .replace(/\.{2,}/g, "_")
        .replace(/^[._-]+|[._-]+$/g, "") || "entwurf";
      const datei = `${ziel.istTestrechnung ? "testrechnung" : "rechnung"}-${sichereNr}.html`;
      return new Response(html, {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "content-disposition": `attachment; filename="${datei}"`,
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
          "content-security-policy": CRYSTAL_DRUCK_CSP_STRENG,
        },
      });
    }

    /* Ab hier ausschließlich schreibend → strikt Betreiber (nicht Demo) + frische 2FA! */
    if (!istBetreiber) return jsonAntwort({ fehler: "Nur für den Betreiber." }, 403);
    if (s.demo === true) return jsonAntwort({ fehler: "In der Demo nicht möglich." }, 403);
    const schreibBereit = betreiberSitzungSchreibBereit(s);
    if (schreibBereit) {
      await protokoll("zweifaktor", kennungPerson(s), "abgewiesen", "Zahlungsstatus: Sitzung ohne zweiten Faktor oder nicht frisch");
      return schreibBereit;
    }
    const faktorPruefFn = typeof optionen.betreiberFaktorFrischFn === "function"
      ? optionen.betreiberFaktorFrischFn
      : betreiberFaktorFrisch;

    /* ---------- POST /api/zahlungsstatus (Anlage oder Statuswechsel) ---------- */
    if (pfad === "/api/zahlungsstatus" && req.method === "POST") {
      const r = await rumpfLesen(req);
      if (r.fehlerAntwort) return r.fehlerAntwort;
      if (r.zuGross) return jsonAntwort({ fehler: "Anfrage zu groß." }, 413);
      if (r.fehler) return jsonAntwort({ fehler: r.fehler }, 400);

      const aktion = r.daten.aktion || (r.daten.id && r.daten.status ? "status" : "anlegen");

      if (aktion === "status") {
        const id = textSauber(r.daten.id, 80);
        const neuerStatus = r.daten.status;
        if (!id) return jsonAntwort({ fehler: "Rechnungs-ID fehlt." }, 400);
        if (!ZAHLUNG_STATUS.includes(neuerStatus)) {
          return jsonAntwort({ fehler: `Ungültiger Zahlungsstatus. Erlaubt: ${ZAHLUNG_STATUS.join(", ")}.` }, 422);
        }
        const hinweisGesetzt = r.daten.hinweis !== undefined && r.daten.hinweis !== null && String(r.daten.hinweis).trim() !== "";
        const hinweis = hinweisGesetzt
          ? textSauber(String(r.daten.hinweis), 500)
          : null;
        if (hinweisGesetzt && hinweis === null) {
          return jsonAntwort({ fehler: "Hinweis ist ungültig (max. 500 Zeichen)." }, 422);
        }
        if (r.daten.mahnstatus !== undefined && !MAHNSTATUS.includes(r.daten.mahnstatus)) {
          return jsonAntwort({ fehler: `Ungültiger Mahnstatus. Erlaubt: ${MAHNSTATUS.join(", ")}.` }, 422);
        }
        const faktorFehler = await betreiberSchreibFaktorPruefen({
          store, s, k: kennungPerson(s), code: r.daten.zweifaktor, aktion: "Zahlungsstatus Statuswechsel", faktorPruefFn,
        });
        if (faktorFehler) return faktorFehler;
        const erg = await zahlungAendern(store, (depot) => {
          const ziel = depot.rechnungen.find((x) => x.id === id);
          if (!ziel) return { ok: false, status: 404, fehler: "Rechnung nicht gefunden." };
          if (!eintragErlaubtQa(ziel)) {
            return { ok: false, status: 403, fehler: "Zugriff auf fremden Mandanten nicht erlaubt." };
          }
          if (!statusUebergangErlaubt(ziel.status, neuerStatus)) {
            return {
              ok: false,
              status: 409,
              fehler: `Statusübergang von „${ziel.status}“ zu „${neuerStatus}“ ist nicht erlaubt.`,
            };
          }
          const alterStatus = ziel.status;
          ziel.status = neuerStatus;
          ziel.geaendertAm = jetztIso;
          if (neuerStatus === "bezahlt" && ziel.mahnstatus && ziel.mahnstatus !== "keine") {
            ziel.mahnstatus = "geklaert";
          }
          if (r.daten.mahnstatus && MAHNSTATUS.includes(r.daten.mahnstatus)) {
            ziel.mahnstatus = r.daten.mahnstatus;
          }
          ziel.verlauf = Array.isArray(ziel.verlauf) ? ziel.verlauf : [];
          ziel.verlauf.push({ status: neuerStatus, von: alterStatus, zeit: jetztIso, urheber, ...(hinweis ? { hinweis } : {}) });
          auditAnhaengen(depot, {
            aktion: "statuswechsel",
            rechnungId: ziel.id,
            mandantId: ziel.mandantId,
            raum: ziel.raum || null,
            urheber,
            zeit: jetztIso,
            details: { von: alterStatus, zu: neuerStatus, ...(hinweis ? { hinweis } : {}) },
          });
          return { ok: true, status: 200, rechnung: ziel };
        });
        const { status, ...rest } = erg;
        if (erg && erg.ok === true && neuerStatus === "bezahlt" && erg.rechnung) {
          const payDatum = betriebstag(jetztIso);
          const payEid = `zs-status:${erg.rechnung.id}:${erg.rechnung.geaendertAm}`;
          await sepaMandatNutzungFortschreiben(store, erg.rechnung, {
            datum: payDatum,
            ereignisId: payEid,
            jetztIso,
            akteur: urheber,
          });
          const betragCent = Math.round(Number(erg.rechnung.bruttoEuro || 0) * 100);
          if (betragCent > 0) {
            await abrechnungAusZahlungSynchronisieren(store, {
              zahlungen: [{
                ereignisId: payEid,
                rechnungId: erg.rechnung.id,
                mandantId: erg.rechnung.mandantId,
                betragCent,
                waehrung: "EUR",
                datum: payDatum,
                referenz: erg.rechnung.rechnungsNummer || erg.rechnung.id,
                quelle: "manuell",
                urheber,
              }],
              urheber,
              stichtag: payDatum,
            });
          }
        }
        return jsonAntwort(rest, status);
      }

      if (aktion === "gegenbuchung") {
        const id = textSauber(r.daten.id, 80);
        if (!id) return jsonAntwort({ fehler: "Rechnungs-ID fehlt." }, 400);
        const betragEuro = r.daten.betragEuro;
        if (!betragEuroGueltig(betragEuro) || betragEuro <= 0) {
          return jsonAntwort({ fehler: "Gegenbuchungsbetrag muss eine positive Zahl (EUR) sein." }, 422);
        }
        const datum = r.daten.datum ? String(r.daten.datum).trim() : betriebstag(jetztIso);
        if (!datumGueltig(datum)) return jsonAntwort({ fehler: "Datum muss JJJJ-MM-TT sein." }, 422);
        const ursprungsEreignisId = r.daten.ursprungsEreignisId ? textSauber(String(r.daten.ursprungsEreignisId), 128) : null;
        const grund = r.daten.hinweis ? textSauber(String(auditDetailsBereinigen(String(r.daten.hinweis))), 500) : "";
        if (r.daten.hinweis && grund === null) return jsonAntwort({ fehler: "Hinweis ist ungültig." }, 422);
        const faktorFehler = await betreiberSchreibFaktorPruefen({
          store, s, k: kennungPerson(s), code: r.daten.zweifaktor, aktion: "Zahlungsstatus Gegenbuchung", faktorPruefFn,
        });
        if (faktorFehler) return faktorFehler;
        const erg = await zahlungAendern(store, (depot) => {
          const ziel = depot.rechnungen.find((x) => x.id === id);
          if (!ziel) return { ok: false, status: 404, fehler: "Rechnung nicht gefunden." };
          if (!eintragErlaubtQa(ziel)) return { ok: false, status: 403, fehler: "Zugriff auf fremden Mandanten nicht erlaubt." };
          if (ziel.status === "entwurf" || ziel.status === "storniert") {
            return { ok: false, status: 409, fehler: `Gegenbuchung im Status „${ziel.status}“ ist nicht erlaubt.` };
          }
          const eintrag = {
            id: neueId("gb"),
            datum,
            betragEuro,
            ursprungsEreignisId,
            hinweis: grund || "",
            erfasstAm: jetztIso,
            erfasstVon: urheber,
          };
          ziel.gegenbuchungen = Array.isArray(ziel.gegenbuchungen) ? ziel.gegenbuchungen : [];
          ziel.gegenbuchungen.unshift(eintrag);
          ziel.abstimmungStatus = "gegenbuchung";
          ziel.geaendertAm = jetztIso;
          ziel.verlauf = Array.isArray(ziel.verlauf) ? ziel.verlauf : [];
          ziel.verlauf.push({ status: ziel.status, aktion: "gegenbuchung", zeit: jetztIso, datum, urheber, betragEuro, ...(ursprungsEreignisId ? { ursprungsEreignisId } : {}) });
          auditAnhaengen(depot, {
            aktion: "gegenbuchung",
            rechnungId: ziel.id,
            mandantId: ziel.mandantId,
            raum: ziel.raum || null,
            urheber,
            zeit: jetztIso,
            details: { betragEuro, datum, ursprungsEreignisId },
          });
          return { ok: true, status: 200, rechnung: ziel, gegenbuchung: eintrag };
        });
        const { status, ...rest } = erg;
        return jsonAntwort(rest, status);
      }

      if (aktion === "betreiberdaten") {
        if (qaRaum) {
          return jsonAntwort({ fehler: "Globale Betreiberstammdaten dürfen durch einen raumgebundenen QA-Zugang nicht geändert werden." }, 403);
        }
        const pruef = betreiberstammdatenPruefen(r.daten.daten);
        if (!pruef.ok) return jsonAntwort({ fehler: pruef.fehler, feld: pruef.feld }, 422);
        const faktorFehler = await betreiberSchreibFaktorPruefen({
          store, s, k: kennungPerson(s), code: r.daten.zweifaktor, aktion: "Zahlungsstatus Betreiberdaten", faktorPruefFn,
        });
        if (faktorFehler) return faktorFehler;
        const erg = await zahlungAendern(store, (depot) => {
          depot.betreiberdaten = pruef.daten;
          auditAnhaengen(depot, {
            aktion: "betreiberdaten",
            urheber,
            zeit: jetztIso,
            details: {
              gruendungsstatus: pruef.daten.gruendungsstatus,
              kleinunternehmer: pruef.daten.kleinunternehmer,
              zahlungsziel: pruef.daten.zahlungsziel,
              kulanzTage: pruef.daten.kulanzTage,
              ustIdBestaetigt: pruef.daten.ustIdBestaetigt === true,
              steuernummerBestaetigt: pruef.daten.steuernummerBestaetigt === true,
              wirtschaftsIdNrBestaetigt: pruef.daten.wirtschaftsIdNrBestaetigt === true,
            },
          });
          return { ok: true, status: 200, betreiberdaten: pruef.daten };
        });
        const { status, ...rest } = erg;
        return jsonAntwort(rest, status);
      }

      if (aktion === "kulanz") {
        const id = textSauber(r.daten.id, 80);
        if (!id) return jsonAntwort({ fehler: "Rechnungs-ID fehlt." }, 400);
        const rohBis = r.daten.kulanzVerlaengertBis;
        if (rohBis !== null && typeof rohBis !== "string") {
          return jsonAntwort({ fehler: "kulanzVerlaengertBis muss JJJJ-MM-TT oder null sein." }, 422);
        }
        const bis = rohBis === null || rohBis.trim() === "" ? null : rohBis.trim();
        if (bis !== null && !datumGueltig(bis)) {
          return jsonAntwort({ fehler: "kulanzVerlaengertBis muss JJJJ-MM-TT oder null sein." }, 422);
        }
        const faktorFehler = await betreiberSchreibFaktorPruefen({
          store, s, k: kennungPerson(s), code: r.daten.zweifaktor, aktion: "Zahlungsstatus Kulanz", faktorPruefFn,
        });
        if (faktorFehler) return faktorFehler;
        const erg = await zahlungAendern(store, (depot) => {
          const ziel = depot.rechnungen.find((x) => x.id === id);
          if (!ziel) return { ok: false, status: 404, fehler: "Rechnung nicht gefunden." };
          if (!eintragErlaubtQa(ziel)) {
            return { ok: false, status: 403, fehler: "Zugriff auf fremden Mandanten nicht erlaubt." };
          }
          if (bis !== null && typeof ziel.datum === "string" && bis < ziel.datum) {
            return { ok: false, status: 422, fehler: "Kulanzfrist darf nicht vor dem Rechnungsdatum liegen." };
          }
          ziel.kulanzVerlaengertBis = bis;
          ziel.geaendertAm = jetztIso;
          auditAnhaengen(depot, {
            aktion: "kulanz",
            rechnungId: ziel.id,
            mandantId: ziel.mandantId,
            raum: ziel.raum || null,
            urheber,
            zeit: jetztIso,
            details: { kulanzVerlaengertBis: bis },
          });
          return { ok: true, status: 200, rechnung: ziel };
        });
        const { status, ...rest } = erg;
        return jsonAntwort(rest, status);
      }

      if (aktion === "verzug_pruefen") {
        const faktorFehler = await betreiberSchreibFaktorPruefen({
          store, s, k: kennungPerson(s), code: r.daten.zweifaktor, aktion: "Zahlungsstatus Verzugsprüfung", faktorPruefFn,
        });
        if (faktorFehler) return faktorFehler;
        const heute = betriebstag(jetztIso);
        const erg = await zahlungAendern(store, (depot) => {
          const bt = betreiberstammdatenNormalisieren(depot.betreiberdaten);
          let geaendert = 0;
          for (const ziel of depot.rechnungen) {
            if (!eintragErlaubtQa(ziel)) continue;
            if (!["offen", "ueberfaellig", "ruecklastschrift"].includes(ziel.status)) continue;
            if (ziel.istTestrechnung === true || ziel.anbieter === "testausgang") continue;
            if (typeof ziel.bruttoEuro === "number" && (!Number.isFinite(ziel.bruttoEuro) || ziel.bruttoEuro <= 0)) continue;
            const v = verzugTermine(ziel.faelligAm, heute, { kulanzTage: bt.kulanzTage });
            if (!v || v.tageSeitFaellig < 0) continue;
            let touched = false;
            if (v.tageSeitFaellig > 0 && ziel.status === "offen") {
              ziel.status = "ueberfaellig";
              ziel.verlauf = Array.isArray(ziel.verlauf) ? ziel.verlauf : [];
              ziel.verlauf.push({ status: "ueberfaellig", von: "offen", zeit: jetztIso, urheber, hinweis: `Zahlungsverzug Tag ${v.tageSeitFaellig} (B-16)` });
              touched = true;
            }
            const sollMahn = mahnstatusFuerStufe(v.aktuelleStufe);
            const aktRang = MAHN_RANG[ziel.mahnstatus || "keine"] ?? 0;
            const sollRang = sollMahn ? (MAHN_RANG[sollMahn] ?? 0) : 0;
            if (sollMahn && aktRang < sollRang && ziel.mahnstatus !== "geklaert") {
              ziel.mahnstatus = sollMahn;
              touched = true;
            }
            if (touched) {
              ziel.geaendertAm = jetztIso;
              geaendert += 1;
              auditAnhaengen(depot, {
                aktion: "verzug_pruefung",
                rechnungId: ziel.id,
                mandantId: ziel.mandantId,
                raum: ziel.raum || null,
                urheber,
                zeit: jetztIso,
                details: { tageSeitFaellig: v.tageSeitFaellig, stufe: v.aktuelleStufe, mahnstatus: ziel.mahnstatus, status: ziel.status },
              });
            }
          }
          const sichtbare = depot.rechnungen.filter(eintragErlaubtQa);
          const uebersicht = verzugUebersichtBauen(sichtbare, heute, bt.kulanzTage);
          const gesperrteMandanten = Object.values(uebersicht).filter((x) => x.leseUndExportNur).map((x) => x.mandantId);
          return { ok: true, status: 200, geaendert, gesperrteMandanten, verzugUebersicht: uebersicht };
        });
        const { status, ...rest } = erg;
        return jsonAntwort(rest, status);
      }

      if (aktion === "anlegen") {
        if (qaMandanten && typeof r.daten.mandantId === "string" && r.daten.mandantId.trim() && !qaMandanten.has(r.daten.mandantId.trim())) {
          return jsonAntwort({ fehler: "Zugriff auf fremden Mandanten nicht erlaubt." }, 403);
        }
        if (r.daten.preisversion !== undefined && r.daten.preisversion !== null && String(r.daten.preisversion).trim() !== "") {
          await preisCacheAusStoreLaden(store);
        }
        const aktuellDepot = await zahlungLesen(store);
        const bt = betreiberstammdatenNormalisieren(aktuellDepot.betreiberdaten);
        const v = rechnungValidieren(r.daten, {
          urheber,
          jetztIso,
          zahlungszielTage: bt.zahlungsziel,
          kleinunternehmer: bt.kleinunternehmer,
          standardSteuersatz: bt.steuersatz,
        });
        if (!v.ok) return jsonAntwort({ fehler: v.fehler }, 422);
        if (qaMandanten && !qaMandanten.has(v.rechnung.mandantId)) {
          return jsonAntwort({ fehler: "Zugriff auf fremden Mandanten nicht erlaubt." }, 403);
        }
        const wunschRaum = typeof r.daten.raum === "string" && r.daten.raum.trim()
          ? r.daten.raum.trim()
          : (qaRaum || null);
        if (qaRaum && wunschRaum !== qaRaum) {
          return jsonAntwort({ fehler: "Zugriff auf fremden Datenraum nicht erlaubt." }, 403);
        }
        const faktorFehler = await betreiberSchreibFaktorPruefen({
          store, s, k: kennungPerson(s), code: r.daten.zweifaktor, aktion: "Zahlungsstatus Rechnung anlegen", faktorPruefFn,
        });
        if (faktorFehler) return faktorFehler;
        const raeume = await raeumeMitMandant(store, v.rechnung.mandantId);
        if (wunschRaum) {
          if (Array.isArray(raeume) && raeume.length > 0 && !raeume.includes(wunschRaum)) {
            return jsonAntwort({ fehler: "Die Mandanten-ID existiert nicht im angegebenen Datenraum." }, 422);
          }
          v.rechnung.raum = wunschRaum;
        } else if (Array.isArray(raeume) && raeume.length === 1) {
          v.rechnung.raum = raeume[0];
        } else if (raeume === null || raeume.length > 1) {
          return jsonAntwort({
            fehler: "Mehrere Datenräume enthalten diese Mandanten-ID (oder ein Raum ist nicht lesbar). Bitte 'raum' explizit angeben.",
            code: "MANDANT_MEHRDEUTIG",
          }, 409);
        }
        const nrManuell = r.daten.rechnungsNummer !== undefined && r.daten.rechnungsNummer !== null && String(r.daten.rechnungsNummer).trim() !== "";
        const erg = await zahlungAendern(store, (depot) => {
          const belegt = (nr) => {
            const norm = nr.trim().toLowerCase();
            return depot.rechnungen.some((x) => typeof x.rechnungsNummer === "string" && x.rechnungsNummer.trim().toLowerCase() === norm);
          };
          if (belegt(v.rechnung.rechnungsNummer)) {
            if (nrManuell) {
              return { ok: false, status: 409, fehler: "Diese Rechnungsnummer ist bereits vergeben." };
            }
            const tag = betriebstag(jetztIso);
            let neueNr = null;
            for (let i = 0; i < 32; i++) {
              const kandidat = autoRechnungsNummer(tag);
              if (!belegt(kandidat)) { neueNr = kandidat; break; }
            }
            if (!neueNr) {
              return { ok: false, status: 409, fehler: "Diese Rechnungsnummer ist bereits vergeben." };
            }
            v.rechnung.rechnungsNummer = neueNr;
          }
          depot.rechnungen.unshift(v.rechnung);
          auditAnhaengen(depot, {
            aktion: "anlage",
            rechnungId: v.rechnung.id,
            mandantId: v.rechnung.mandantId,
            raum: v.rechnung.raum || null,
            urheber,
            zeit: jetztIso,
            details: {
              rechnungsNummer: v.rechnung.rechnungsNummer,
              istTestrechnung: v.rechnung.istTestrechnung,
              anbieter: v.rechnung.anbieter,
              bruttoEuro: v.rechnung.bruttoEuro,
            },
          });
          return { ok: true, status: 201, rechnung: v.rechnung };
        });
        const { status, ...rest } = erg;
        return jsonAntwort(rest, status);
      }

      return jsonAntwort({ fehler: "Unbekannte Aktion." }, 400);
    }

    /* ---------- POST /api/zahlungsstatus/ruecklastschrift ---------- */
    if (pfad === "/api/zahlungsstatus/ruecklastschrift" && req.method === "POST") {
      const r = await rumpfLesen(req);
      if (r.fehlerAntwort) return r.fehlerAntwort;
      if (r.zuGross) return jsonAntwort({ fehler: "Anfrage zu groß." }, 413);
      if (r.fehler) return jsonAntwort({ fehler: r.fehler }, 400);

      const id = textSauber(r.daten.id, 80);
      if (!id) return jsonAntwort({ fehler: "Rechnungs-ID fehlt." }, 400);
      const datum = r.daten.datum ? String(r.daten.datum).trim() : betriebstag(jetztIso);
      if (!datumGueltig(datum)) return jsonAntwort({ fehler: "Datum muss JJJJ-MM-TT sein." }, 422);
      const rawGrundcode = r.daten.grundcode;
      if (typeof rawGrundcode !== "string" || !SEPA_R_CODE_SET.has(rawGrundcode)) {
        return jsonAntwort({ fehler: `Ungültiger Rücklastschrift-Grundcode. Erlaubt: ${SEPA_R_CODES.join(", ")}.` }, 422);
      }
      const rTransaktionscode = rawGrundcode;
      const grundcode = zuBasisRuecklastschriftCode(rTransaktionscode);
      const gebuehrPruefung = gebuehrCentPruefen(r.daten.gebuehrCent);
      if (!gebuehrPruefung.ok) {
        return jsonAntwort({ fehler: "gebuehrCent muss eine nicht-negative ganze Zahl (Cent) sein." }, 422);
      }
      let ereignisId = null;
      if (r.daten.ereignisId !== undefined && r.daten.ereignisId !== null && String(r.daten.ereignisId).trim() !== "") {
        const eid = typeof r.daten.ereignisId === "string" ? r.daten.ereignisId.trim() : "";
        if (!EREIGNIS_ID_RE.test(eid) || enthaeltKlartextIban(eid)) {
          return jsonAntwort({ fehler: "ereignisId ist ungültig." }, 422);
        }
        ereignisId = eid;
      }
      if (r.daten.hinweis !== undefined && r.daten.hinweis !== null && typeof r.daten.hinweis !== "string") {
        return jsonAntwort({ fehler: "Hinweis muss Text sein (max. 500 Zeichen)." }, 422);
      }
      const hinweis = typeof r.daten.hinweis === "string" && r.daten.hinweis.trim() !== ""
        ? textSauber(r.daten.hinweis, 500)
        : "";
      if (hinweis === null) return jsonAntwort({ fehler: "Hinweis ist ungültig (max. 500 Zeichen)." }, 422);
      const mahnstatus = r.daten.mahnstatus === undefined ? "hinweis_entwurf" : r.daten.mahnstatus;
      if (!MAHNSTATUS.includes(mahnstatus)) {
        return jsonAntwort({ fehler: `Ungültiger Mahnstatus. Erlaubt: ${MAHNSTATUS.join(", ")}.` }, 422);
      }
      const faktorFehler = await betreiberSchreibFaktorPruefen({
        store, s, k: kennungPerson(s), code: r.daten.zweifaktor, aktion: "Zahlungsstatus Rücklastschrift", faktorPruefFn,
      });
      if (faktorFehler) return faktorFehler;
      const sperr = mandatSperrMetadaten(rTransaktionscode);

      const erg = await zahlungAendern(store, (depot) => {
        const ziel = depot.rechnungen.find((x) => x.id === id);
        if (!ziel) return { ok: false, status: 404, fehler: "Rechnung nicht gefunden." };
        if (!eintragErlaubtQa(ziel)) {
          return { ok: false, status: 403, fehler: "Zugriff auf fremden Mandanten nicht erlaubt." };
        }
        if (ereignisId) {
          for (const inv of depot.rechnungen) {
            if (inv.mandantId !== ziel.mandantId) continue;
            const vorhanden = Array.isArray(inv.ruecklastschriften)
              ? inv.ruecklastschriften.find((x) => istObjekt(x) && x.ereignisId === ereignisId)
              : null;
            const imVerlauf = Array.isArray(inv.verlauf)
              ? inv.verlauf.some((x) => istObjekt(x) && x.ereignisId === ereignisId)
              : false;
            if (!vorhanden && !imVerlauf) continue;
            if (!vorhanden
              || inv.id !== ziel.id
              || (vorhanden.rTransaktionscode || vorhanden.grundcode) !== rTransaktionscode
              || vorhanden.datum !== datum
              || (Number.isSafeInteger(vorhanden.gebuehrCent) ? vorhanden.gebuehrCent : 0) !== gebuehrPruefung.wert) {
              return { ok: false, status: 409, code: ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT, fehler: "ereignisId wurde bereits mit abweichenden Daten verbucht." };
            }
            return { ok: true, status: 200, idempotent: true, rechnung: ziel, ruecklastschrift: vorhanden };
          }
        }
        if (!statusUebergangErlaubt(ziel.status, "ruecklastschrift")) {
          return {
            ok: false,
            status: 409,
            fehler: `Rücklastschrift im Status „${ziel.status}“ ist nicht erlaubt.`,
          };
        }
        if (typeof ziel.datum === "string" && datum < ziel.datum) {
          return {
            ok: false,
            status: 422,
            fehler: "Rücklastschrift-Datum darf nicht vor dem Rechnungsdatum liegen.",
          };
        }
        const neuerMahnstatus = mahnstatusOhneRueckschritt(ziel.mahnstatus, mahnstatus);
        const eintrag = {
          id: neueId("rl"),
          ...(ereignisId ? { ereignisId } : {}),
          datum,
          grundcode,
          rTransaktionscode,
          gebuehrCent: gebuehrPruefung.wert,
          hinweis,
          mahnstatus: neuerMahnstatus,
          mandatWiderrufenZuPruefen: sperr.mandatWiderrufenZuPruefen,
          mandatSperrGrund: sperr.mandatSperrGrund,
          mandatStatusVorschlag: sperr.mandatStatusVorschlag,
          erfasstAm: jetztIso,
          erfasstVon: urheber,
        };
        const alterStatus = ziel.status;
        ziel.status = "ruecklastschrift";
        ziel.mahnstatus = neuerMahnstatus;
        ziel.letzteRuecklastschrift = eintrag;
        ziel.ruecklastschriften = Array.isArray(ziel.ruecklastschriften) ? ziel.ruecklastschriften : [];
        ziel.ruecklastschriften.unshift(eintrag);
        ziel.verlauf = Array.isArray(ziel.verlauf) ? ziel.verlauf : [];
        ziel.verlauf.push({
          status: "ruecklastschrift",
          von: alterStatus,
          zeit: jetztIso,
          datum,
          urheber,
          ...(ereignisId ? { ereignisId } : {}),
          grundcode,
          rTransaktionscode,
          gebuehrCent: gebuehrPruefung.wert,
        });
        ziel.geaendertAm = jetztIso;
        auditAnhaengen(depot, {
          aktion: "ruecklastschrift",
          rechnungId: ziel.id,
          mandantId: ziel.mandantId,
          raum: ziel.raum || null,
          urheber,
          zeit: jetztIso,
          details: {
            ...(ereignisId ? { ereignisId } : {}),
            grundcode,
            rTransaktionscode,
            gebuehrCent: gebuehrPruefung.wert,
            datum,
            mahnstatus: neuerMahnstatus,
            mandatWiderrufenZuPruefen: sperr.mandatWiderrufenZuPruefen,
            mandatSperrGrund: sperr.mandatSperrGrund,
            von: alterStatus,
          },
        });
        return { ok: true, status: 200, rechnung: ziel, ruecklastschrift: eintrag };
      });
      const { status, ...rest } = erg;
      if (erg && erg.ok === true && !erg.idempotent && erg.rechnung) {
        const abrSync = await abrechnungAusZahlungSynchronisieren(store, {
          ruecklastschriften: [{
            ereignisId: `zs-rl:${ereignisId || erg.ruecklastschrift?.id || rTransaktionscode}`,
            rechnungId: erg.rechnung.id,
            mandantId: erg.rechnung.mandantId,
            betragCent: Math.round(Number(erg.rechnung.bruttoEuro || 0) * 100),
            waehrung: "EUR",
            datum,
            referenz: erg.rechnung.rechnungsNummer || erg.rechnung.id,
            rsnCd: rTransaktionscode,
            gebuehrCent: gebuehrPruefung.wert,
            addtlInf: hinweis,
            quelle: "manuell",
            urheber,
          }],
          urheber,
          stichtag: datum,
        });
        if (sperr.mandatWiderrufenZuPruefen === true) {
          const mEntscheidung = await mandatAusRuecklastschriftAktualisieren(store, {
            raum: erg.rechnung.raum || "standard",
            mandantId: erg.rechnung.mandantId,
            mandatReferenz: erg.rechnung.mandatsRef || erg.rechnung.mandatReferenz || (typeof r.daten.mandatReferenz === "string" ? r.daten.mandatReferenz : null),
            vertragId: erg.rechnung.vertragId || null,
            ereignisId: ereignisId || erg.ruecklastschrift?.id || rTransaktionscode,
            rTransaktionscode,
            mandatSperrGrund: sperr.mandatSperrGrund,
            zielStatus: r.daten.mandatWiderrufen === true ? "widerrufen" : (sperr.mandatZielStatus || "ausgesetzt"),
            datum,
            jetztIso,
            rolle: "betreiber",
            akteur: urheber,
          });
          return jsonAntwort({
            ...rest,
            mandatEntscheidung: mEntscheidung,
            ...(abrSync.uebersprungen ? {} : { abrechnungSync: { ok: abrSync.ok, ...(abrSync.code ? { code: abrSync.code } : {}) } }),
          }, status);
        }
        if (!abrSync.uebersprungen) {
          return jsonAntwort({ ...rest, abrechnungSync: { ok: abrSync.ok, ...(abrSync.code ? { code: abrSync.code } : {}) } }, status);
        }
      }
      return jsonAntwort(rest, status);
    }

    return jsonAntwort({ fehler: "Methode nicht erlaubt." }, 405);
  } catch (e) {
    if (voruebergehend(e)) {
      return jsonAntwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    }
    await protokoll("fehler", kennungPerson(null), "zahlungsstatus", "Fehler im Zahlungsstatus").catch(() => {});
    return jsonAntwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Bitte noch einmal versuchen." }, 500);
  }
}

export default (req) => zahlungsstatusBehandeln(req);

export const config = {
  path: [
    "/api/zahlungsstatus",
    "/api/zahlungsstatus/ruecklastschrift",
    "/api/zahlungsstatus/rechnung-html",
  ],
  rumpfMax: RUMPF_MAX_BYTES,
  lesegrenze: true,
};
