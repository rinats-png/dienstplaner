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
import { bestandLesen, voruebergehend } from "../lib/bestand.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { betreiberPflicht, rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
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
export const MAHNSTATUS = Object.freeze([
  "keine",
  "hinweis_entwurf",
  "mahnung_1_entwurf",
  "mahnung_2_entwurf",
  "geklaert",
]);
export const ANBIETER = Object.freeze(["rechnung", "testausgang"]);
export const AUDIT_MAX = 1000;
export const RUMPF_MAX_BYTES = 64 * 1024;
const BETRAG_MAX_EURO = 10000000;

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
          hinweis: r.letzteRuecklastschrift.hinweis || "",
          mahnstatus: r.letzteRuecklastschrift.mahnstatus || "keine",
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
  let einzelRaum = false;
  if (brauchtEinzelRaumPruefung(depot.rechnungen, raum, String(mandantId))) {
    const raeume = await raeumeMitMandant(s, String(mandantId));
    einzelRaum = istEinzelRaum(s, raeume, raum);
  }
  return mandantVerzugAuswerten(depot.rechnungen, mandantId, heute, { kulanzTage: bt.kulanzTage, ...(raum ? { raum, einzelRaum } : {}) });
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
    if (s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true) {
      return { fehler: jsonAntwort({ fehler: "Keine Berechtigung." }, 403) };
    }
    if (betreiberPflicht() && s.zweifaktor !== true) {
      await sitzungBeenden(merkmalAus(req));
      return { fehler: jsonAntwort({ fehler: "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401) };
    }
    const qaRaum = qaBetreiberRaum(s);
    const qaMandanten = qaRaum ? await qaRaumMandanten(store, qaRaum) : null;
    return { sitzung: s, istBetreiber: true, mandantId: null, rolle: "betreiber", qaRaum, qaMandanten };
  }
  const tor = await sitzungsRaumTor(store, s);
  if (tor) return { fehler: tor };
  if (!sitzungsRolleBekannt(s.rolle) || s.demo === true || s.nurSicherung === true
    || s.intelligence === true || s.platzhalter === true) {
    return { fehler: jsonAntwort({ fehler: "Keine Berechtigung." }, 403) };
  }
  const gelesen = await bestandLesen(store, s.bestand);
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
  return { sitzung: s, istBetreiber: false, mandantId: s.mandantId, raum: String(s.bestand), rolle };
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
    const { sitzung: s, istBetreiber, mandantId: eigeneMandantId, raum: eigenerRaum = null, qaRaum = null, qaMandanten = null } = auth;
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

      if (!istBetreiber) {
        if (filterMandant && filterMandant !== eigeneMandantId) {
          return jsonAntwort({ fehler: "Zugriff auf fremden Mandanten nicht erlaubt." }, 403);
        }
        let einzelRaum = false;
        if (brauchtEinzelRaumPruefung(depot.rechnungen, eigenerRaum, eigeneMandantId)) {
          const raeume = await raeumeMitMandant(store, eigeneMandantId);
          einzelRaum = istEinzelRaum(store, raeume, eigenerRaum);
        }
        const rechnungen = depot.rechnungen
          .filter((r) => eintragPasstZuRaum(r, eigenerRaum, eigeneMandantId, einzelRaum))
          .filter((r) => !filterStatus || r.status === filterStatus)
          .map(kundenRechnungBereinigen)
          .map(mitVerzug);
        return jsonAntwort({
          mandantId: eigeneMandantId,
          rechnungen,
          verzugStatus: mandantVerzugAuswerten(depot.rechnungen, eigeneMandantId, heute, { kulanzTage, raum: eigenerRaum, einzelRaum }),
          betreiberdaten: betreiberstammdatenFuerKunde(bt),
        });
      }

      if (filterMandant && qaMandanten && !qaMandanten.has(filterMandant)) {
        return jsonAntwort({ fehler: "Zugriff auf fremden Mandanten nicht erlaubt." }, 403);
      }
      const sichtbareRechnungen = depot.rechnungen.filter(eintragErlaubtQa);
      const rechnungen = sichtbareRechnungen
        .filter((r) => !filterMandant || r.mandantId === filterMandant)
        .filter((r) => !filterStatus || r.status === filterStatus)
        .map(mitVerzug);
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
      const ziel = depot.rechnungen.find((r) => r.id === id)
        || depot.rechnungen.find((r) => r.rechnungsNummer === id);
      if (!ziel) return jsonAntwort({ fehler: "Rechnung nicht gefunden." }, 404);
      if (!istBetreiber) {
        let einzelRaum = false;
        if (brauchtEinzelRaumPruefung([ziel], eigenerRaum, eigeneMandantId)) {
          const raeume = await raeumeMitMandant(store, eigeneMandantId);
          einzelRaum = istEinzelRaum(store, raeume, eigenerRaum);
        }
        if (!eintragPasstZuRaum(ziel, eigenerRaum, eigeneMandantId, einzelRaum)) {
          return jsonAntwort({ fehler: "Zugriff auf fremden Mandanten nicht erlaubt." }, 403);
        }
      }
      if (istBetreiber && !eintragErlaubtQa(ziel)) {
        return jsonAntwort({ fehler: "Zugriff auf fremden Mandanten nicht erlaubt." }, 403);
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

    /* Ab hier ausschließlich schreibend → strikt Betreiber (nicht Demo)! */
    if (!istBetreiber) return jsonAntwort({ fehler: "Nur für den Betreiber." }, 403);
    if (s.demo === true) return jsonAntwort({ fehler: "In der Demo nicht möglich." }, 403);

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
        return jsonAntwort(rest, status);
      }

      if (aktion === "betreiberdaten") {
        if (qaRaum) {
          return jsonAntwort({ fehler: "Globale Betreiberstammdaten dürfen durch einen raumgebundenen QA-Zugang nicht geändert werden." }, 403);
        }
        const pruef = betreiberstammdatenPruefen(r.daten.daten);
        if (!pruef.ok) return jsonAntwort({ fehler: pruef.fehler, feld: pruef.feld }, 422);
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
      const grundcode = r.daten.grundcode;
      if (!RUECKLASTSCHRIFT_CODES.includes(grundcode)) {
        return jsonAntwort({ fehler: `Ungültiger Rücklastschrift-Grundcode. Erlaubt: ${RUECKLASTSCHRIFT_CODES.join(", ")}.` }, 422);
      }
      const hinweis = r.daten.hinweis !== undefined && r.daten.hinweis !== null && String(r.daten.hinweis).trim() !== ""
        ? textSauber(String(r.daten.hinweis), 500)
        : "";
      if (hinweis === null) return jsonAntwort({ fehler: "Hinweis ist ungültig (max. 500 Zeichen)." }, 422);
      const mahnstatus = r.daten.mahnstatus === undefined ? "hinweis_entwurf" : r.daten.mahnstatus;
      if (!MAHNSTATUS.includes(mahnstatus)) {
        return jsonAntwort({ fehler: `Ungültiger Mahnstatus. Erlaubt: ${MAHNSTATUS.join(", ")}.` }, 422);
      }

      const erg = await zahlungAendern(store, (depot) => {
        const ziel = depot.rechnungen.find((x) => x.id === id);
        if (!ziel) return { ok: false, status: 404, fehler: "Rechnung nicht gefunden." };
        if (!eintragErlaubtQa(ziel)) {
          return { ok: false, status: 403, fehler: "Zugriff auf fremden Mandanten nicht erlaubt." };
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
        const eintrag = {
          id: neueId("rl"),
          datum,
          grundcode,
          hinweis,
          mahnstatus,
          erfasstAm: jetztIso,
          erfasstVon: urheber,
        };
        const alterStatus = ziel.status;
        ziel.status = "ruecklastschrift";
        ziel.mahnstatus = mahnstatus;
        ziel.letzteRuecklastschrift = eintrag;
        ziel.ruecklastschriften = Array.isArray(ziel.ruecklastschriften) ? ziel.ruecklastschriften : [];
        ziel.ruecklastschriften.unshift(eintrag);
        ziel.verlauf = Array.isArray(ziel.verlauf) ? ziel.verlauf : [];
        ziel.verlauf.push({ status: "ruecklastschrift", von: alterStatus, zeit: jetztIso, urheber, grundcode });
        ziel.geaendertAm = jetztIso;
        auditAnhaengen(depot, {
          aktion: "ruecklastschrift",
          rechnungId: ziel.id,
          mandantId: ziel.mandantId,
          raum: ziel.raum || null,
          urheber,
          zeit: jetztIso,
          details: { grundcode, datum, mahnstatus, von: alterStatus },
        });
        return { ok: true, status: 200, rechnung: ziel, ruecklastschrift: eintrag };
      });
      const { status, ...rest } = erg;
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
  lesegrenze: true,
};
