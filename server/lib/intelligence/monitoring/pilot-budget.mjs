/* ==========================================================================
   INTELLIGENCE MONITORING — KI-PILOTBUDGET-LEDGER (BE-24, Strang C)

   Persistenzeinheit im Hauptstore `centric` (automatisch gesichert durch
   `werkzeug/ablage-sicherung.mjs`, keine SQL-Migration):
     - `ki:pilot:konfig`                     (Sperre `@ki-pilot-budget`)
     - `ki:pilot:index`                      (Sperre `@ki-pilot-budget`)
     - `ki:pilot:anfragen`                   (Sperre `@ki-pilot-budget:anfragen`)
     - `ki:pilot:global:<YYYY-MM>`           (Sperre `@ki-pilot-budget:global:<YYYY-MM>`, Europe/Berlin)
     - `ki:pilot:betrieb:<raum>:<mandantId>` (Sperre `@ki-pilot-budget:<raum>:<mandantId>`)

   STRANG-C-, SICHERHEITS- & FINANZ-INVARIANTEN:
   - KEINE Importe aus `gateway/`, `anbieter-live.mjs`, `http-transport.mjs` oder `gemini-laufzeit.mjs`.
   - KEINE `process.env`-Zugriffe.
   - Bestehendes Gemini-Guthaben (54,75 EUR: 40 EUR Praxistest, 3 EUR Techniktests, 11,75 EUR Reserve)
     bleibt strikt unberührt und getrennt.
   - `zugewiesenePilotFinanzierungMikroEuro` startet fail-closed bei `0` (keine Live-Freigabe ohne
     bewusste Betreiberzuweisung mit frischem 2FA).
   - Strikte Sperr-Reihenfolge gegen Verklemmungen:
     1. `@ki-pilot-budget`
     2. `@ki-pilot-budget:anfragen`
     3. `@ki-pilot-budget:global:<YYYY-MM>`
     4. `@ki-pilot-budget:<raum>:<mandantId>`
   - STRIKT ganzzahlige Mikroeuro-Arithmetik (`MIKRO_JE_EURO = 1_000_000`).
   - Keine negative Verbrauchsrechnung, keine Doppelbuchung, keine automatische
     Verlängerung, Nachbuchung oder Aufstufung.
   - Kundenprojektion enthält NIEMALS interne EUR-Kosten, Kostenlimits, Margen,
     globale Budgets oder andere Betriebe.
   ========================================================================== */

import { betriebstag, kalendertagEcht } from "../../betriebszeit.mjs";
import { unterRaumsperre } from "../../raumsperre.mjs";
import {
  CREDITS_JE_ART,
  MIKRO_JE_EURO,
  PILOT_BUDGET_STANDARD_BE24,
  pilotAusschoepfungBerechnen,
} from "../credits-vorgaben.mjs";

export const PILOT_KONFIG_KEY = "ki:pilot:konfig";
export const PILOT_INDEX_KEY = "ki:pilot:index";
export const PILOT_GESAMT_KEY = "ki:pilot:gesamt";
export const PILOT_ANFRAGEN_KEY = "ki:pilot:anfragen";
export const PILOT_BETRIEB_PREFIX = "ki:pilot:betrieb:";
export const PILOT_GLOBAL_PREFIX = "ki:pilot:global:";

export const PILOT_KONFIG_LOCK = "@ki-pilot-budget";
export const PILOT_ANFRAGEN_LOCK = "@ki-pilot-budget:anfragen";
export const pilotBetriebKey = (raum, mandantId) => `${PILOT_BETRIEB_PREFIX}${raum}:${mandantId}`;
export const pilotGlobalKey = (monat) => `${PILOT_GLOBAL_PREFIX}${monat}`;
export const pilotBetriebLock = (raum, mandantId) => `@ki-pilot-budget:${raum}:${mandantId}`;
export const pilotGlobalLock = (monat) => `@ki-pilot-budget:global:${monat}`;

export const PILOT_BETREIBER_AKTIONEN = Object.freeze([
  "credits_setzen",
  "credits_erhoehen",
  "credits_reduzieren",
  "kostenlimit_setzen",
  "kostenlimit_erhoehen",
  "kostenlimit_reduzieren",
  "pausieren",
  "freigeben",
  "gratis_vergeben",
  "reservierung_bereinigen",
]);

export const WARN_KANAL_ZUSTAENDE = Object.freeze([
  "offen",
  "unklar",
  "angenommen",
  "nicht_eingerichtet",
  "fehler_dauerhaft",
  "alt",
]);
const WARN_MAX_VERSUCHE = 5;
const WARN_BACKOFF_BASIS_MS = 60_000;
const WARN_BACKOFF_MAX_MS = 24 * 3_600_000;
const STALE_RESERVIERUNG_DEFAULT_MS = 30 * 60_000;

export const PILOT_ANFRAGE_ENTSCHEIDUNGEN = Object.freeze([
  "genehmigt",
  "teilgenehmigt",
  "abgelehnt",
]);

const PROTO_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const MONAT_RE = /^\d{4}-\d{2}$/;
const ABGERECHNET_MAX = 10_000;
const TAG_MS = 86_400_000;

const KUNDEN_HINWEIS_ERSCHOEPFT =
  "Ihr verfügbares KI-Pilotkontingent ist ausgeschöpft. Regelbasierte Funktionen bleiben weiterhin vollständig nutzbar. Sie können unverbindlich eine kostenfreie Nachbewilligung anfragen.";
const KUNDEN_HINWEIS_PAUSIERT =
  "Ihr KI-Pilotkontingent ist derzeit pausiert. Regelbasierte Funktionen bleiben weiterhin vollständig nutzbar. Bei Fragen wenden Sie sich bitte an den Support.";
const KUNDEN_HINWEIS_VORUEBERGEHEND =
  "Die KI-Funktionen sind derzeit vorübergehend nicht verfügbar. Regelbasierte Funktionen bleiben weiterhin vollständig nutzbar.";
const KUNDEN_HINWEIS_ABGELAUFEN =
  "Ihr 60-tägiger Pilotzeitraum ist beendet. Regelbasierte Funktionen bleiben weiterhin vollständig nutzbar.";

const klon = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const istObjekt = (v) => Boolean(v && typeof v === "object" && !Array.isArray(v));
const sicherNichtNegInt = (v) => Number.isSafeInteger(v) && v >= 0;
const sicherPosInt = (v) => Number.isSafeInteger(v) && v > 0;

function addiereSicher(a, b) {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) return null;
  const s = a + b;
  return Number.isSafeInteger(s) ? s : null;
}

function hatSteuerzeichen(s) {
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c < 32 || c === 127) return true;
  }
  return false;
}

function textKurz(wert, maxLen) {
  if (typeof wert !== "string") return "";
  const sauber = [...wert].map((c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? " " : c)).join("").trim();
  return sauber.slice(0, maxLen);
}

function textPflichtOk(wert, maxLen = 500) {
  if (typeof wert !== "string") return false;
  if (hatSteuerzeichen(wert)) return false;
  const t = wert.trim();
  return t.length >= 1 && t.length <= maxLen;
}

function schluesselTeilOk(wert) {
  return typeof wert === "string"
    && wert.length >= 1
    && wert.length <= 120
    && !wert.includes(":")
    && !hatSteuerzeichen(wert)
    && !PROTO_SCHLUESSEL.has(wert);
}

function funktionKey(funktion) {
  const roh = typeof funktion === "string" ? funktion.trim() : "";
  if (!roh) return "unbekannt";
  const sauber = roh.replace(/[^A-Za-z0-9_.:/-]/g, "_").slice(0, 80);
  if (!sauber || PROTO_SCHLUESSEL.has(sauber)) return "unbekannt";
  return sauber;
}

function neueId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Einheitliche Kanal-Fehlerklassifizierung (identisch mit `alarm-kanaele.mjs`). */
export function kanalZustandAusErgebnis(r) {
  if (!r || typeof r !== "object") return "unklar";
  if (r.trocken === true) return "trocken";
  if (r.ok === true) return "angenommen";
  if (r.klasse === "nicht_eingerichtet") return "nicht_eingerichtet";
  if (r.klasse === "konfiguration" || r.klasse === "gesperrt" || r.klasse === "erloschen" || r.klasse === "abgelehnt") {
    return "fehler_dauerhaft";
  }
  return "unklar";
}

function zeitstempel(jetzt) {
  let ms;
  if (jetzt === undefined || jetzt === null) {
    ms = Date.now();
  } else if (typeof jetzt === "function") {
    const r = jetzt();
    if (r === undefined || r === null) throw new RangeError("zeit_ungueltig");
    ms = r instanceof Date ? r.getTime() : (typeof r === "number" ? r : (typeof r === "string" ? Date.parse(r) : NaN));
  } else if (jetzt instanceof Date) {
    ms = jetzt.getTime();
  } else if (typeof jetzt === "string") {
    ms = Date.parse(jetzt);
  } else if (typeof jetzt === "number") {
    ms = jetzt;
  } else {
    throw new RangeError("zeit_ungueltig");
  }
  if (!Number.isFinite(ms)) throw new RangeError("zeit_ungueltig");
  const heute = betriebstag(ms);
  return { ms, iso: new Date(ms).toISOString(), heute, monat: heute.slice(0, 7) };
}

function zeitstempelSicher(jetzt) {
  try {
    return { ok: true, z: zeitstempel(jetzt) };
  } catch {
    return { ok: false, z: null };
  }
}

function tagZuUtcMs(tag) {
  if (!kalendertagEcht(tag)) return null;
  const j = Number(tag.slice(0, 4));
  const m = Number(tag.slice(5, 7));
  const t = Number(tag.slice(8, 10));
  return Date.UTC(j, m - 1, t);
}

function tageImKalendermonat(monat) {
  const j = Number(monat.slice(0, 4));
  const m = Number(monat.slice(5, 7));
  if (m === 2) return (j % 4 === 0 && j % 100 !== 0) || j % 400 === 0 ? 29 : 28;
  return m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31;
}

function verbleibendeTageBerechnen(pilotBeginn, pilotEnde, heute) {
  const startMs = tagZuUtcMs(pilotBeginn);
  const endeMs = tagZuUtcMs(pilotEnde);
  const heuteMs = tagZuUtcMs(heute);
  if (startMs === null || endeMs === null || heuteMs === null || endeMs < startMs) return 0;
  if (heuteMs > endeMs) return 0;
  if (heuteMs < startMs) return Math.round((endeMs - startMs) / TAG_MS) + 1;
  return Math.round((endeMs - heuteMs) / TAG_MS) + 1;
}

function standardKonfig() {
  return {
    version: 1,
    standardCredits: PILOT_BUDGET_STANDARD_BE24.credits,
    standardKostenLimitMikroEuro: PILOT_BUDGET_STANDARD_BE24.kostenLimitMikroEuro,
    globalesMonatsLimitMikroEuro: PILOT_BUDGET_STANDARD_BE24.globalesMonatsLimitMikroEuro,
    gesamtBetriebsLimitMikroEuro: PILOT_BUDGET_STANDARD_BE24.gesamtBetriebsLimitMikroEuro,
    zugewiesenePilotFinanzierungMikroEuro: 0,
    globalPausiert: false,
    aktualisiertAm: null,
    aktualisiertVon: null,
    historie: [],
  };
}

function normalisiereKonfig(roh) {
  const std = standardKonfig();
  if (!istObjekt(roh)) return std;
  return {
    version: 1,
    standardCredits: sicherNichtNegInt(roh.standardCredits) ? roh.standardCredits : std.standardCredits,
    standardKostenLimitMikroEuro: sicherNichtNegInt(roh.standardKostenLimitMikroEuro)
      ? roh.standardKostenLimitMikroEuro : std.standardKostenLimitMikroEuro,
    globalesMonatsLimitMikroEuro: sicherNichtNegInt(roh.globalesMonatsLimitMikroEuro)
      ? roh.globalesMonatsLimitMikroEuro : std.globalesMonatsLimitMikroEuro,
    gesamtBetriebsLimitMikroEuro: sicherNichtNegInt(roh.gesamtBetriebsLimitMikroEuro)
      ? roh.gesamtBetriebsLimitMikroEuro : std.gesamtBetriebsLimitMikroEuro,
    zugewiesenePilotFinanzierungMikroEuro: sicherNichtNegInt(roh.zugewiesenePilotFinanzierungMikroEuro)
      ? roh.zugewiesenePilotFinanzierungMikroEuro : 0,
    globalPausiert: roh.globalPausiert === true,
    aktualisiertAm: typeof roh.aktualisiertAm === "string" ? roh.aktualisiertAm : null,
    aktualisiertVon: typeof roh.aktualisiertVon === "string" ? roh.aktualisiertVon : null,
    historie: Array.isArray(roh.historie) ? klon(roh.historie) : [],
    ...(istObjekt(roh.warnAusgang) ? { warnAusgang: klon(roh.warnAusgang) } : {}),
    ...(Array.isArray(roh.warnungenGesendet)
      ? { warnungenGesendet: roh.warnungenGesendet.filter((s) => Number.isInteger(s)) }
      : {}),
    ...(istObjekt(roh.finanzWarnAusgang) ? { finanzWarnAusgang: klon(roh.finanzWarnAusgang) } : {}),
    ...(Array.isArray(roh.finanzWarnungenGesendet)
      ? { finanzWarnungenGesendet: roh.finanzWarnungenGesendet.filter((s) => Number.isInteger(s)) }
      : {}),
  };
}

function standardGlobalMonat(monat) {
  return {
    monat,
    verbrauchtMikroEuro: 0,
    reserviertMikroEuro: 0,
    verbrauchtCredits: 0,
    aufrufe: 0,
    warnungenGesendet: [],
  };
}

function normalisiereGlobalMonat(roh, monat) {
  const std = standardGlobalMonat(monat);
  if (!istObjekt(roh)) return std;
  return {
    monat: typeof roh.monat === "string" && MONAT_RE.test(roh.monat) ? roh.monat : monat,
    verbrauchtMikroEuro: sicherNichtNegInt(roh.verbrauchtMikroEuro) ? roh.verbrauchtMikroEuro : 0,
    reserviertMikroEuro: sicherNichtNegInt(roh.reserviertMikroEuro) ? roh.reserviertMikroEuro : 0,
    verbrauchtCredits: sicherNichtNegInt(roh.verbrauchtCredits) ? roh.verbrauchtCredits : 0,
    aufrufe: sicherNichtNegInt(roh.aufrufe) ? roh.aufrufe : 0,
    buchungen: istObjekt(roh.buchungen) ? klon(roh.buchungen) : {},
    abgleichDifferenzen: Array.isArray(roh.abgleichDifferenzen) ? klon(roh.abgleichDifferenzen) : [],
    ...(istObjekt(roh.warnAusgang) ? { warnAusgang: klon(roh.warnAusgang) } : {}),
    warnungenGesendet: Array.isArray(roh.warnungenGesendet)
      ? roh.warnungenGesendet.filter((s) => Number.isInteger(s))
      : [],
  };
}

function normalisiereBetrieb(roh) {
  if (!istObjekt(roh)) return null;
  if (!schluesselTeilOk(roh.raum) || !schluesselTeilOk(roh.mandantId)) return null;
  return {
    ...klon(roh),
    version: 1,
    raum: roh.raum,
    mandantId: roh.mandantId,
    unternehmensName: typeof roh.unternehmensName === "string" ? roh.unternehmensName : "",
    pilotNummer: sicherPosInt(roh.pilotNummer) ? roh.pilotNummer : null,
    pilotBeginn: typeof roh.pilotBeginn === "string" ? roh.pilotBeginn : "",
    pilotEnde: typeof roh.pilotEnde === "string" ? roh.pilotEnde : "",
    preisversion: typeof roh.preisversion === "string" ? roh.preisversion : null,
    vertragsfassung: typeof roh.vertragsfassung === "string" ? roh.vertragsfassung : null,
    zugewiesenCredits: sicherNichtNegInt(roh.zugewiesenCredits) ? roh.zugewiesenCredits : 0,
    verbrauchtCredits: sicherNichtNegInt(roh.verbrauchtCredits) ? roh.verbrauchtCredits : 0,
    kostenLimitMikroEuro: sicherNichtNegInt(roh.kostenLimitMikroEuro) ? roh.kostenLimitMikroEuro : 0,
    verbrauchtMikroEuro: sicherNichtNegInt(roh.verbrauchtMikroEuro) ? roh.verbrauchtMikroEuro : 0,
    reserviertCredits: sicherNichtNegInt(roh.reserviertCredits) ? roh.reserviertCredits : 0,
    reserviertMikroEuro: sicherNichtNegInt(roh.reserviertMikroEuro) ? roh.reserviertMikroEuro : 0,
    reservierungen: istObjekt(roh.reservierungen) ? klon(roh.reservierungen) : {},
    abgerechneteReservierungen: istObjekt(roh.abgerechneteReservierungen)
      ? klon(roh.abgerechneteReservierungen) : {},
    abgleichDifferenzen: Array.isArray(roh.abgleichDifferenzen) ? klon(roh.abgleichDifferenzen) : [],
    verbrauchHeute: istObjekt(roh.verbrauchHeute) ? klon(roh.verbrauchHeute) : {},
    verbrauchMonat: istObjekt(roh.verbrauchMonat) ? klon(roh.verbrauchMonat) : {},
    jeFunktion: istObjekt(roh.jeFunktion) ? klon(roh.jeFunktion) : {},
    erfolgAufrufe: sicherNichtNegInt(roh.erfolgAufrufe) ? roh.erfolgAufrufe : 0,
    fehlerAufrufe: sicherNichtNegInt(roh.fehlerAufrufe) ? roh.fehlerAufrufe : 0,
    letzteNutzungAm: typeof roh.letzteNutzungAm === "string" ? roh.letzteNutzungAm : null,
    pausiert: roh.pausiert === true,
    sperrgrund: typeof roh.sperrgrund === "string" ? roh.sperrgrund : null,
    warnungenGesendet: Array.isArray(roh.warnungenGesendet)
      ? roh.warnungenGesendet.filter((s) => Number.isInteger(s)) : [],
    nachbewilligungen: Array.isArray(roh.nachbewilligungen) ? klon(roh.nachbewilligungen) : [],
    aenderungsHistorie: Array.isArray(roh.aenderungsHistorie) ? klon(roh.aenderungsHistorie) : [],
  };
}

function storeGetJson(store, key) {
  return store.get(key, { type: "json" });
}

async function leseJsonStreng(store, key) {
  let roh;
  try {
    roh = await storeGetJson(store, key);
  } catch {
    return { ok: false, status: "lesefehler", grund: "lesefehler", daten: null };
  }
  if (roh === null || roh === undefined) {
    return { ok: true, status: "fehlt", grund: null, daten: null };
  }
  return { ok: true, status: "vorhanden", grund: null, daten: roh };
}

function warnStufenMapGueltig(stufen) {
  if (!istObjekt(stufen)) return false;
  for (const val of Object.values(stufen)) {
    if (!istObjekt(val)) return false;
    if (val.am !== undefined && typeof val.am !== "string") return false;
    if (val.mail !== undefined && (typeof val.mail !== "string" || !WARN_KANAL_ZUSTAENDE.includes(val.mail))) return false;
    if (val.push !== undefined && (typeof val.push !== "string" || !WARN_KANAL_ZUSTAENDE.includes(val.push))) return false;
    if (val.mailVersuche !== undefined && !sicherNichtNegInt(val.mailVersuche)) return false;
    if (val.pushVersuche !== undefined && !sicherNichtNegInt(val.pushVersuche)) return false;
    if (val.mailNaechsterVersuch !== undefined && val.mailNaechsterVersuch !== null && typeof val.mailNaechsterVersuch !== "string") return false;
    if (val.pushNaechsterVersuch !== undefined && val.pushNaechsterVersuch !== null && typeof val.pushNaechsterVersuch !== "string") return false;
  }
  return true;
}

function warnAusgangGueltig(wa) {
  if (wa === undefined) return true;
  if (!istObjekt(wa)) return false;
  if (typeof wa.stand !== "string") return false;
  if (!warnStufenMapGueltig(wa.stufen)) return false;
  if (Object.hasOwn(wa, "offen") && wa.offen !== undefined) {
    if (!Array.isArray(wa.offen)) return false;
    for (const g of wa.offen) {
      if (!istObjekt(g) || typeof g.stand !== "string" || !warnStufenMapGueltig(g.stufen)) return false;
    }
  }
  return true;
}

function pruefeGesamtStreng(gelesen) {
  if (!gelesen || !gelesen.ok) {
    return { ok: false, status: "lesefehler", grund: "gesamt_lesefehler", gesamt: null };
  }
  if (gelesen.status === "fehlt") {
    return { ok: true, status: "fehlt", grund: null, gesamt: null };
  }
  const roh = gelesen.daten;
  if (!istObjekt(roh)
    || !sicherNichtNegInt(roh.verbrauchtMikroEuro)
    || !sicherNichtNegInt(roh.reserviertMikroEuro)) {
    return { ok: false, status: "ungueltig", grund: "gesamt_ungueltig", gesamt: null };
  }
  return {
    ok: true,
    status: "vorhanden",
    grund: null,
    gesamt: {
      version: 1,
      verbrauchtMikroEuro: roh.verbrauchtMikroEuro,
      reserviertMikroEuro: roh.reserviertMikroEuro,
      verifiziertAm: typeof roh.verifiziertAm === "string" ? roh.verifiziertAm : null,
      aktualisiertAm: typeof roh.aktualisiertAm === "string" ? roh.aktualisiertAm : null,
    },
  };
}

function pruefeKonfigStreng(gelesen) {
  if (!gelesen || !gelesen.ok) {
    return { ok: false, status: "lesefehler", grund: "konfig_lesefehler", konfig: null };
  }
  if (gelesen.status === "fehlt") {
    return { ok: true, status: "fehlt", grund: null, konfig: standardKonfig() };
  }
  const roh = gelesen.daten;
  if (!istObjekt(roh)) {
    return { ok: false, status: "ungueltig", grund: "konfig_ungueltig", konfig: null };
  }
  const numFelder = [
    "standardCredits",
    "standardKostenLimitMikroEuro",
    "globalesMonatsLimitMikroEuro",
    "gesamtBetriebsLimitMikroEuro",
    "zugewiesenePilotFinanzierungMikroEuro",
  ];
  for (const k of numFelder) {
    if (Object.hasOwn(roh, k) && roh[k] !== undefined && !sicherNichtNegInt(roh[k])) {
      return { ok: false, status: "ungueltig", grund: "konfig_ungueltig", konfig: null };
    }
  }
  if (Object.hasOwn(roh, "globalPausiert") && roh.globalPausiert !== undefined && typeof roh.globalPausiert !== "boolean") {
    return { ok: false, status: "ungueltig", grund: "konfig_ungueltig", konfig: null };
  }
  if (Object.hasOwn(roh, "historie") && roh.historie !== undefined && !Array.isArray(roh.historie)) {
    return { ok: false, status: "ungueltig", grund: "konfig_ungueltig", konfig: null };
  }
  if (!warnAusgangGueltig(roh.warnAusgang) || !warnAusgangGueltig(roh.finanzWarnAusgang)) {
    return { ok: false, status: "ungueltig", grund: "konfig_ungueltig", konfig: null };
  }
  return { ok: true, status: "vorhanden", grund: null, konfig: normalisiereKonfig(roh) };
}

function pruefeGlobalMonatStreng(gelesen, monat) {
  if (!gelesen || !gelesen.ok) {
    return { ok: false, status: "lesefehler", grund: "global_monat_lesefehler", globalMonat: null };
  }
  if (gelesen.status === "fehlt") {
    return {
      ok: true,
      status: "fehlt",
      grund: null,
      globalMonat: { ...standardGlobalMonat(monat), buchungen: {}, abgleichDifferenzen: [] },
    };
  }
  const roh = gelesen.daten;
  if (!istObjekt(roh)) {
    return { ok: false, status: "ungueltig", grund: "global_monat_ungueltig", globalMonat: null };
  }
  if (typeof roh.monat !== "string" || !MONAT_RE.test(roh.monat) || roh.monat !== monat) {
    return { ok: false, status: "ungueltig", grund: "global_monat_ungueltig", globalMonat: null };
  }
  const numFelder = ["verbrauchtMikroEuro", "reserviertMikroEuro", "verbrauchtCredits", "aufrufe"];
  for (const k of numFelder) {
    if (Object.hasOwn(roh, k) && roh[k] !== undefined && !sicherNichtNegInt(roh[k])) {
      return { ok: false, status: "ungueltig", grund: "global_monat_ungueltig", globalMonat: null };
    }
  }
  if (Object.hasOwn(roh, "warnungenGesendet") && roh.warnungenGesendet !== undefined
    && (!Array.isArray(roh.warnungenGesendet) || !roh.warnungenGesendet.every((s) => Number.isInteger(s)))) {
    return { ok: false, status: "ungueltig", grund: "global_monat_ungueltig", globalMonat: null };
  }
  if (!warnAusgangGueltig(roh.warnAusgang)) {
    return { ok: false, status: "ungueltig", grund: "global_monat_ungueltig", globalMonat: null };
  }
  if (Object.hasOwn(roh, "buchungen") && roh.buchungen !== undefined && !istObjekt(roh.buchungen)) {
    return { ok: false, status: "ungueltig", grund: "global_monat_ungueltig", globalMonat: null };
  }
  if (Object.hasOwn(roh, "abgleichDifferenzen") && roh.abgleichDifferenzen !== undefined && !Array.isArray(roh.abgleichDifferenzen)) {
    return { ok: false, status: "ungueltig", grund: "global_monat_ungueltig", globalMonat: null };
  }
  return { ok: true, status: "vorhanden", grund: null, globalMonat: normalisiereGlobalMonat(roh, monat) };
}

function pruefeBetriebStreng(gelesen, raum, mandantId) {
  if (!gelesen || !gelesen.ok) {
    return { ok: false, status: "lesefehler", grund: "lesefehler", betrieb: null };
  }
  if (gelesen.status === "fehlt") {
    return { ok: true, status: "fehlt", grund: null, betrieb: null };
  }
  const roh = gelesen.daten;
  if (!istObjekt(roh) || roh.raum !== raum || roh.mandantId !== mandantId) {
    return { ok: false, status: "ungueltig", grund: "daten_ungueltig", betrieb: null };
  }
  const numFelder = [
    "zugewiesenCredits",
    "verbrauchtCredits",
    "kostenLimitMikroEuro",
    "verbrauchtMikroEuro",
    "reserviertCredits",
    "reserviertMikroEuro",
    "erfolgAufrufe",
    "fehlerAufrufe",
  ];
  for (const k of numFelder) {
    if (Object.hasOwn(roh, k) && roh[k] !== undefined && !sicherNichtNegInt(roh[k])) {
      return { ok: false, status: "ungueltig", grund: "daten_ungueltig", betrieb: null };
    }
  }
  for (const k of ["reservierungen", "abgerechneteReservierungen", "verbrauchHeute", "verbrauchMonat", "jeFunktion"]) {
    if (Object.hasOwn(roh, k) && roh[k] !== undefined && !istObjekt(roh[k])) {
      return { ok: false, status: "ungueltig", grund: "daten_ungueltig", betrieb: null };
    }
  }
  if (!warnAusgangGueltig(roh.warnAusgang)) {
    return { ok: false, status: "ungueltig", grund: "daten_ungueltig", betrieb: null };
  }
  if (Object.hasOwn(roh, "abgleichDifferenzen") && roh.abgleichDifferenzen !== undefined && !Array.isArray(roh.abgleichDifferenzen)) {
    return { ok: false, status: "ungueltig", grund: "daten_ungueltig", betrieb: null };
  }
  if (!kalendertagEcht(roh.pilotBeginn) || !kalendertagEcht(roh.pilotEnde) || roh.pilotBeginn > roh.pilotEnde) {
    return { ok: false, status: "ungueltig", grund: "zeitraum_ungueltig", betrieb: null };
  }
  return { ok: true, status: "vorhanden", grund: null, betrieb: normalisiereBetrieb(roh) };
}

function abgleichDifferenzHinzufuegen(ziel, eintrag) {
  if (!Array.isArray(ziel.abgleichDifferenzen)) ziel.abgleichDifferenzen = [];
  const exists = ziel.abgleichDifferenzen.some((d) =>
    istObjekt(d)
    && d.reservierungId === eintrag.reservierungId
    && d.grund === eintrag.grund
    && d.monat === eintrag.monat);
  if (exists) return false;
  ziel.abgleichDifferenzen.push(eintrag);
  return true;
}

function hatUngeklaerteDifferenz(b, globalMonat = null, zielMonat = null, scope = null) {
  if (b && Array.isArray(b.abgleichDifferenzen) && b.abgleichDifferenzen.length > 0) return true;
  if (globalMonat && Array.isArray(globalMonat.abgleichDifferenzen) && globalMonat.abgleichDifferenzen.length > 0) {
    if (scope && typeof scope.raum === "string" && typeof scope.mandantId === "string") {
      const eigene = globalMonat.abgleichDifferenzen.some((d) =>
        istObjekt(d) && d.raum === scope.raum && d.mandantId === scope.mandantId);
      if (eigene) return true;
    } else {
      return true;
    }
  }
  if (b && istObjekt(b.abgerechneteReservierungen)) {
    for (const abr of Object.values(b.abgerechneteReservierungen)) {
      if (istObjekt(abr) && abr.globalAbgeglichen === false) {
        if (!zielMonat || abr.monat !== zielMonat) return true;
      }
    }
  }
  return false;
}

function pilotOffeneVormonate(b, ausschlussMonat = null) {
  const monate = new Set();
  if (b && istObjekt(b.abgerechneteReservierungen)) {
    for (const abr of Object.values(b.abgerechneteReservierungen)) {
      if (!istObjekt(abr) || abr.globalAbgeglichen !== false) continue;
      if (typeof abr.monat === "string" && MONAT_RE.test(abr.monat) && abr.monat !== ausschlussMonat) {
        monate.add(abr.monat);
      }
    }
  }
  if (b && Array.isArray(b.abgleichDifferenzen)) {
    for (const d of b.abgleichDifferenzen) {
      if (!istObjekt(d)) continue;
      if ((d.grund === "teilabschluss_reservierung" || d.grund === "teilabschluss_anhebung")
        && typeof d.monat === "string" && MONAT_RE.test(d.monat) && d.monat !== ausschlussMonat) {
        monate.add(d.monat);
      }
    }
  }
  return [...monate].sort();
}

function begrenzeBuchungen(map) {
  const keys = Object.keys(map).filter((k) => istObjekt(map[k]) && (map[k].status === "abgerechnet" || map[k].status === "storniert_abgeglichen"));
  if (keys.length <= ABGERECHNET_MAX) return;
  const loeschen = keys.length - ABGERECHNET_MAX;
  for (let i = 0; i < loeschen; i += 1) {
    delete map[keys[i]];
  }
}

function konfigWarnungenEinreihen(konfig, gesamtBelegt, iso) {
  const warnungenNeu = [];
  if (!konfig || !sicherNichtNegInt(gesamtBelegt)) return warnungenNeu;
  // 400-EUR-Gesamt-Betriebslimit
  budgetStand(konfig, `gesamt:${konfig.gesamtBetriebsLimitMikroEuro}`, "warnAusgang", "warnungenGesendet");
  const gProzent = prozentAusInteger(gesamtBelegt, konfig.gesamtBetriebsLimitMikroEuro);
  for (const stufe of PILOT_BUDGET_STANDARD_BE24.warnstufen) {
    if (
      prozentStufeErreicht(gesamtBelegt, konfig.gesamtBetriebsLimitMikroEuro, stufe)
      && einreihen(konfig, stufe, iso, "warnAusgang")
    ) {
      warnungenNeu.push({
        bereich: "global_gesamt",
        stufe,
        prozent: gProzent,
        am: iso,
        kundenRelevant: false,
      });
    }
  }
  if (Array.isArray(konfig.warnungenGesendet)) konfig.warnungenGesendet.sort((a, c) => a - c);
  // Zugewiesene Pilotfinanzierung (nur wenn > 0 zugewiesen)
  if (konfig.zugewiesenePilotFinanzierungMikroEuro > 0) {
    budgetStand(konfig, `finanz:${konfig.zugewiesenePilotFinanzierungMikroEuro}`, "finanzWarnAusgang", "finanzWarnungenGesendet");
    const fProzent = prozentAusInteger(gesamtBelegt, konfig.zugewiesenePilotFinanzierungMikroEuro);
    for (const stufe of PILOT_BUDGET_STANDARD_BE24.warnstufen) {
      if (
        prozentStufeErreicht(gesamtBelegt, konfig.zugewiesenePilotFinanzierungMikroEuro, stufe)
        && einreihen(konfig, stufe, iso, "finanzWarnAusgang")
      ) {
        warnungenNeu.push({
          bereich: "finanzierung",
          stufe,
          prozent: fProzent,
          am: iso,
          kundenRelevant: false,
        });
      }
    }
    if (Array.isArray(konfig.finanzWarnungenGesendet)) konfig.finanzWarnungenGesendet.sort((a, c) => a - c);
  }
  return warnungenNeu;
}

function betriebWarnungenEinreihen(b, iso) {
  const warnungenNeu = [];
  const ausschoepfung = ausschoepfungVon(b);
  budgetStand(b, [b.pilotBeginn, b.zugewiesenCredits, b.kostenLimitMikroEuro].join(":"));
  const belegtCr = addiereSicher(b.verbrauchtCredits, b.reserviertCredits);
  const belegtMe = addiereSicher(b.verbrauchtMikroEuro, b.reserviertMikroEuro);
  for (const stufe of PILOT_BUDGET_STANDARD_BE24.warnstufen) {
    const crHit = prozentStufeErreicht(belegtCr, b.zugewiesenCredits, stufe);
    const meHit = prozentStufeErreicht(belegtMe, b.kostenLimitMikroEuro, stufe);
    if ((crHit || meHit) && einreihen(b, stufe, iso)) {
      warnungenNeu.push({
        bereich: "betrieb",
        raum: b.raum,
        mandantId: b.mandantId,
        stufe,
        grund: crHit && meHit ? "beide" : (crHit ? "credits" : "kosten"),
        maxProzent: ausschoepfung.maxProzent,
        am: iso,
        kundenRelevant: true,
      });
    }
  }
  b.warnungenGesendet.sort((a, c) => a - c);
  return warnungenNeu;
}

function globalMonatWarnungenEinreihen(globalMonat, konfig, resMonat, iso) {
  const warnungenNeu = [];
  budgetStand(globalMonat, [resMonat, konfig.globalesMonatsLimitMikroEuro].join(":"));
  const gBelegt = addiereSicher(globalMonat.verbrauchtMikroEuro, globalMonat.reserviertMikroEuro);
  const gProzent = prozentAusInteger(gBelegt, konfig.globalesMonatsLimitMikroEuro);
  for (const stufe of PILOT_BUDGET_STANDARD_BE24.warnstufen) {
    if (
      prozentStufeErreicht(gBelegt, konfig.globalesMonatsLimitMikroEuro, stufe)
      && einreihen(globalMonat, stufe, iso)
    ) {
      warnungenNeu.push({
        bereich: "global_monat",
        monat: resMonat,
        stufe,
        prozent: gProzent,
        am: iso,
        kundenRelevant: false,
      });
    }
  }
  globalMonat.warnungenGesendet.sort((a, c) => a - c);
  return warnungenNeu;
}

function pilotAbgleichInSpeicher({ b, globalMonat, konfig, raum, mandantId, monat, iso }) {
  let betriebChanged = false;
  let globalChanged = false;
  let storniertReserviertMikro = 0;
  const warnungenNeu = [];

  if (b && istObjekt(b.abgerechneteReservierungen)) {
    for (const [rid, abr] of Object.entries(b.abgerechneteReservierungen)) {
      if (!istObjekt(abr) || abr.globalAbgeglichen !== false) continue;
      if (abr.monat !== monat) continue;
      if (abr.skipGlobal === true) {
        abr.globalAbgeglichen = true;
        betriebChanged = true;
        continue;
      }
      const buchung = istObjekt(globalMonat.buchungen) && Object.hasOwn(globalMonat.buchungen, rid)
        ? globalMonat.buchungen[rid] : null;
      if (istObjekt(buchung) && buchung.status === "abgerechnet") {
        abr.globalAbgeglichen = true;
        betriebChanged = true;
        continue;
      }
      const resMikro = istObjekt(buchung) && sicherNichtNegInt(buchung.reserviertMikroEuro)
        ? buchung.reserviertMikroEuro
        : (sicherNichtNegInt(abr.globalResMikroEuro) ? abr.globalResMikroEuro : 0);
      const chargeMikro = sicherNichtNegInt(abr.mikroEuro) ? abr.mikroEuro : 0;
      const chargeCr = sicherNichtNegInt(abr.credits) ? abr.credits : 0;
      const aufrufDelta = sicherNichtNegInt(abr.aufrufDelta) ? abr.aufrufDelta : (abr.status === "vor_transport" ? 0 : 1);

      if (!buchung && !abr.legacyGlobal) {
        const diff = {
          reservierungId: rid,
          raum,
          mandantId,
          monat,
          grund: "global_buchung_fehlt",
          festgestelltAm: iso,
        };
        if (abgleichDifferenzHinzufuegen(b, diff)) betriebChanged = true;
        if (abgleichDifferenzHinzufuegen(globalMonat, diff)) globalChanged = true;
        continue;
      }

      const nextGMe = addiereSicher(globalMonat.verbrauchtMikroEuro, chargeMikro);
      const nextGCr = addiereSicher(globalMonat.verbrauchtCredits, chargeCr);
      if (nextGMe === null || nextGCr === null) {
        const diff = {
          reservierungId: rid,
          raum,
          mandantId,
          monat,
          grund: "betrag_ueberlauf",
          festgestelltAm: iso,
        };
        if (abgleichDifferenzHinzufuegen(b, diff)) betriebChanged = true;
        if (abgleichDifferenzHinzufuegen(globalMonat, diff)) globalChanged = true;
        continue;
      }

      if (istObjekt(buchung) && sicherNichtNegInt(abr.globalResMikroEuro)
        && buchung.reserviertMikroEuro !== abr.globalResMikroEuro) {
        const diff = {
          reservierungId: rid,
          raum,
          mandantId,
          monat,
          grund: "reservierung_betrag_differenz",
          betriebMikroEuro: abr.globalResMikroEuro,
          globalMikroEuro: buchung.reserviertMikroEuro,
          festgestelltAm: iso,
        };
        if (abgleichDifferenzHinzufuegen(b, diff)) betriebChanged = true;
        if (abgleichDifferenzHinzufuegen(globalMonat, diff)) globalChanged = true;
      }

      globalMonat.reserviertMikroEuro = Math.max(0, globalMonat.reserviertMikroEuro - resMikro);
      globalMonat.verbrauchtMikroEuro = nextGMe;
      globalMonat.verbrauchtCredits = nextGCr;
      globalMonat.aufrufe += aufrufDelta;
      if (!istObjekt(globalMonat.buchungen)) globalMonat.buchungen = {};
      globalMonat.buchungen[rid] = {
        reservierungId: rid,
        raum,
        mandantId,
        monat,
        status: "abgerechnet",
        reserviertMikroEuro: resMikro,
        chargeMikroEuro: chargeMikro,
        chargeCredits: chargeCr,
        aufrufDelta,
        abrechnungStatus: abr.status || "ok",
        aktualisiertAm: iso,
      };
      begrenzeBuchungen(globalMonat.buchungen);
      if (chargeCr > 0 || chargeMikro > 0) {
        warnungenNeu.push(...globalMonatWarnungenEinreihen(globalMonat, konfig, monat, iso));
      }
      globalChanged = true;
      abr.globalAbgeglichen = true;
      betriebChanged = true;
    }
  }

  if (b && istObjekt(b.reservierungen)) {
    for (const [rid, res] of Object.entries(b.reservierungen)) {
      if (!istObjekt(res) || res.skipGlobal === true) continue;
      if (res.monat !== monat) continue;
      const erwartet = sicherNichtNegInt(res.globalGesichertMikroEuro) ? res.globalGesichertMikroEuro : null;
      if (erwartet === null || erwartet === 0) continue;
      const buchung = istObjekt(globalMonat.buchungen) && Object.hasOwn(globalMonat.buchungen, rid)
        ? globalMonat.buchungen[rid] : null;
      if (!istObjekt(buchung)) {
        const diff = {
          reservierungId: rid,
          raum,
          mandantId,
          monat,
          grund: "global_buchung_fehlt",
          festgestelltAm: iso,
        };
        if (abgleichDifferenzHinzufuegen(b, diff)) betriebChanged = true;
        if (abgleichDifferenzHinzufuegen(globalMonat, diff)) globalChanged = true;
      } else if (buchung.status === "abgerechnet" || buchung.reserviertMikroEuro !== erwartet) {
        const diff = {
          reservierungId: rid,
          raum,
          mandantId,
          monat,
          grund: buchung.status === "abgerechnet" ? "teilabschluss_betrieb_offen" : "reservierung_betrag_differenz",
          betriebMikroEuro: erwartet,
          globalMikroEuro: sicherNichtNegInt(buchung.reserviertMikroEuro) ? buchung.reserviertMikroEuro : null,
          festgestelltAm: iso,
        };
        if (abgleichDifferenzHinzufuegen(b, diff)) betriebChanged = true;
        if (abgleichDifferenzHinzufuegen(globalMonat, diff)) globalChanged = true;
      }
    }
  }

  if (istObjekt(globalMonat.buchungen)) {
    for (const [rid, buchung] of Object.entries(globalMonat.buchungen)) {
      if (!istObjekt(buchung)) continue;
      if (buchung.raum !== raum || buchung.mandantId !== mandantId || buchung.monat !== monat) continue;
      if (buchung.status !== "reserviert" && buchung.status !== "abgleich_offen") continue;
      const inOffen = b && istObjekt(b.reservierungen) && Object.hasOwn(b.reservierungen, rid);
      const inAbr = b && istObjekt(b.abgerechneteReservierungen) && Object.hasOwn(b.abgerechneteReservierungen, rid);
      if (!inOffen && !inAbr) {
        // BUG-20: Verwaiste Reservierung auf globaler Seite (bKey wurde nie geschrieben => kein Transport erfolgt)
        // beim Abgleich sauber freigeben und Differenz auflösen.
        const freizugeben = sicherNichtNegInt(buchung.reserviertMikroEuro) ? buchung.reserviertMikroEuro : 0;
        globalMonat.reserviertMikroEuro = Math.max(0, globalMonat.reserviertMikroEuro - freizugeben);
        storniertReserviertMikro += freizugeben;
        buchung.status = "storniert_abgeglichen";
        buchung.aktualisiertAm = iso;
        globalChanged = true;
        if (Array.isArray(globalMonat.abgleichDifferenzen)) {
          const vorherLen = globalMonat.abgleichDifferenzen.length;
          globalMonat.abgleichDifferenzen = globalMonat.abgleichDifferenzen.filter((d) =>
            !(istObjekt(d) && d.reservierungId === rid && d.raum === raum && d.mandantId === mandantId && d.monat === monat
              && (d.grund === "teilabschluss_reservierung" || d.grund === "teilabschluss_anhebung")));
          if (globalMonat.abgleichDifferenzen.length !== vorherLen) globalChanged = true;
        }
        if (b && Array.isArray(b.abgleichDifferenzen)) {
          const vorherLen = b.abgleichDifferenzen.length;
          b.abgleichDifferenzen = b.abgleichDifferenzen.filter((d) =>
            !(istObjekt(d) && d.reservierungId === rid && d.monat === monat
              && (d.grund === "teilabschluss_reservierung" || d.grund === "teilabschluss_anhebung")));
          if (b.abgleichDifferenzen.length !== vorherLen) betriebChanged = true;
        }
      }
    }
  }

  const offenDifferenzen = [
    ...(b && Array.isArray(b.abgleichDifferenzen) ? b.abgleichDifferenzen : []),
    ...(Array.isArray(globalMonat.abgleichDifferenzen)
      ? globalMonat.abgleichDifferenzen.filter((d) => istObjekt(d) && d.raum === raum && d.mandantId === mandantId)
      : []),
  ];
  return { betriebChanged, globalChanged, storniertReserviertMikro, warnungenNeu, offenDifferenzen };
}

function warnGruppeHatOffen(gruppe) {
  if (!istObjekt(gruppe) || !istObjekt(gruppe.stufen)) return false;
  return Object.values(gruppe.stufen).some((w) =>
    istObjekt(w) && (w.mail === "offen" || w.mail === "unklar" || w.push === "offen" || w.push === "unklar"));
}

// Je Budgetstand höchstens drei Meldungen, keine Empfänger oder Kundentexte.
function budgetStand(daten, stand, feldAusgang = "warnAusgang", feldGesendet = "warnungenGesendet") {
  if (daten[feldAusgang]?.stand !== stand) {
    // Altmarker ohne Zustellbeleg nicht still erneut senden.
    const alt = daten[feldAusgang] ? [] : (daten[feldGesendet] || []);
    const altStand = daten[feldAusgang];
    const offen = [...(altStand?.offen || [])];
    if (altStand) offen.push({ stand: altStand.stand, stufen: altStand.stufen });
    daten[feldAusgang] = {
      stand,
      stufen: {},
      offen: offen.filter(warnGruppeHatOffen),
    };
    for (const stufe of alt) {
      daten[feldAusgang].stufen[stufe] = { mail: "alt", push: "alt" };
    }
    daten[feldGesendet] = [];
  } else if (Array.isArray(daten[feldAusgang].offen)) {
    // Abgeschlossene Gruppen bereinigen (BUG-23).
    daten[feldAusgang].offen = daten[feldAusgang].offen.filter(warnGruppeHatOffen);
  }
}

function einreihen(daten, stufe, am, feldAusgang = "warnAusgang") {
  if (Object.hasOwn(daten[feldAusgang].stufen, stufe)) return false;
  daten[feldAusgang].stufen[stufe] = {
    am,
    mail: "offen",
    push: "offen",
    mailVersuche: 0,
    pushVersuche: 0,
    mailNaechsterVersuch: null,
    pushNaechsterVersuch: null,
  };
  return true;
}

function kanalBereitZumVersand(e, weg, jetztMs) {
  if (!e || e[weg] !== "offen") return false;
  const naechster = e[`${weg}NaechsterVersuch`];
  if (typeof naechster === "string") {
    const ms = Date.parse(naechster);
    if (Number.isFinite(ms) && ms > jetztMs) return false;
  }
  return true;
}

function alleAktiviertenKanaeleAngenommen(e) {
  const werte = [e.mail, e.push];
  const angenommen = werte.filter((s) => s === "angenommen").length;
  if (angenommen < 1) return false;
  return werte.every((s) => s === "angenommen" || s === "nicht_eingerichtet");
}

export async function pilotWarnungenBearbeiten(store, senden, stop, { jetzt = undefined } = {}) {
  const z = zeitstempel(jetzt);
  const ziele = [
    { key: PILOT_KONFIG_KEY, lock: PILOT_KONFIG_LOCK, bereichTyp: "konfig", feldAusgang: "warnAusgang", feldGesendet: "warnungenGesendet", bereich: "global_gesamt" },
    { key: PILOT_KONFIG_KEY, lock: PILOT_KONFIG_LOCK, bereichTyp: "konfig", feldAusgang: "finanzWarnAusgang", feldGesendet: "finanzWarnungenGesendet", bereich: "finanzierung" },
  ];
  for (const prefix of [PILOT_BETRIEB_PREFIX, PILOT_GLOBAL_PREFIX]) {
    const liste = await store.list({ prefix });
    for (const b of liste.blobs) {
      if (typeof b.key !== "string" || !b.key.startsWith(prefix)) continue;
      const rest = b.key.slice(prefix.length);
      if (prefix === PILOT_GLOBAL_PREFIX) {
        if (MONAT_RE.test(rest)) {
          ziele.push({ key: b.key, lock: pilotGlobalLock(rest), monat: rest, bereichTyp: "global_monat", feldAusgang: "warnAusgang", feldGesendet: "warnungenGesendet", bereich: "global_monat" });
        }
      } else {
        const [raum, mandantId, extra] = rest.split(":");
        if (extra === undefined && schluesselTeilOk(raum) && schluesselTeilOk(mandantId)) {
          ziele.push({ key: b.key, lock: pilotBetriebLock(raum, mandantId), raum, mandantId, bereichTyp: "betrieb", feldAusgang: "warnAusgang", feldGesendet: "warnungenGesendet", bereich: "betrieb" });
        }
      }
    }
  }
  for (const ziel of ziele) {
    if (stop()) return;
    const { key, lock, raum, mandantId, monat, bereichTyp, feldAusgang, feldGesendet, bereich } = ziel;
    const passt = (d) => {
      if (!istObjekt(d)) return false;
      if (bereichTyp === "konfig") return true;
      if (bereichTyp === "global_monat") return d.monat === monat;
      return d.raum === raum && d.mandantId === mandantId;
    };
    const alt = await storeGetJson(store, key).catch(() => {
      console.error("[BE24] Budgetwarnungen nicht lesbar.");
      return null;
    });
    const ausgang = alt && alt[feldAusgang];
    if (!passt(alt) || !istObjekt(ausgang?.stufen)) continue;
    for (const { stand, stufen } of [ausgang, ...(Array.isArray(ausgang.offen) ? ausgang.offen : [])]) {
      for (const stufe of PILOT_BUDGET_STANDARD_BE24.warnstufen) {
        const w = stufen[stufe];
        if (!w || !Number.isFinite(Date.parse(w.am))) continue;
        if (w.mail === "unklar" || w.push === "unklar") {
          console.error("[BE24] Kanalannahme ungeklärt, kein automatischer Zweitversand.");
        }
        const mailBereit = kanalBereitZumVersand(w, "mail", z.ms);
        const pushBereit = kanalBereitZumVersand(w, "push", z.ms);
        if (!mailBereit && !pushBereit) continue;
        const markieren = (weg, von, nach, { erhoeheVersuch = false, setzeBackoff = false } = {}) => unterRaumsperre(lock, async () => {
          const d = await storeGetJson(store, key);
          if (!passt(d) || !d[feldAusgang]) return false;
          const gruppe = [d[feldAusgang], ...(Array.isArray(d[feldAusgang].offen) ? d[feldAusgang].offen : [])]
            .find((a) => a.stand === stand && a.stufen?.[stufe]?.am === w.am);
          const e = gruppe?.stufen?.[stufe];
          if (!e || e[weg] !== von) return false;
          let zielZustand = nach;
          if (erhoeheVersuch) {
            const vKey = `${weg}Versuche`;
            const nKey = `${weg}NaechsterVersuch`;
            const versuche = (sicherNichtNegInt(e[vKey]) ? e[vKey] : 0) + 1;
            e[vKey] = versuche;
            if (setzeBackoff) {
              if (versuche >= WARN_MAX_VERSUCHE) {
                zielZustand = "fehler_dauerhaft";
                e[nKey] = null;
              } else {
                const delay = Math.min(WARN_BACKOFF_MAX_MS, WARN_BACKOFF_BASIS_MS * (2 ** (versuche - 1)));
                e[nKey] = new Date(z.ms + delay).toISOString();
              }
            } else {
              e[nKey] = null;
            }
          }
          e[weg] = zielZustand;
          if (gruppe === d[feldAusgang] && alleAktiviertenKanaeleAngenommen(e)) {
            d[feldGesendet] = [...new Set([...(d[feldGesendet] || []), stufe])].sort((a, b) => a - b);
          }
          if (Array.isArray(d[feldAusgang].offen)) {
            d[feldAusgang].offen = d[feldAusgang].offen.filter(warnGruppeHatOffen);
          }
          await store.setJSON(key, d);
          return true;
        });
        const kanal = async (weg, transport) => {
          if (stop() || !kanalBereitZumVersand(w, weg, z.ms) || !await markieren(weg, "offen", "unklar", { erhoeheVersuch: true })) {
            return { ok: false, klasse: "nicht_bereit" };
          }
          let ergebnis;
          try {
            ergebnis = await transport();
          } catch {
            ergebnis = { ok: false, klasse: "unklar" };
          }
          const klass = kanalZustandAusErgebnis(ergebnis);
          if (klass === "angenommen") {
            await markieren(weg, "unklar", "angenommen");
          } else if (klass === "nicht_eingerichtet") {
            await markieren(weg, "unklar", "nicht_eingerichtet");
          } else if (klass === "fehler_dauerhaft") {
            await markieren(weg, "unklar", "fehler_dauerhaft");
          } else if (klass === "trocken") {
            await markieren(weg, "unklar", "offen", { setzeBackoff: true });
          }
          return ergebnis;
        };
        if (stop()) return;
        const ereignisInfo = {
          bereich,
          stand,
          ...(monat ? { monat } : {}),
          ...(raum ? { raum, mandantId } : {}),
          stufe,
          am: w.am,
        };
        const senderErg = await senden(ereignisInfo, kanal);
        // Falls ein Kanal vom Sender gar nicht aufgerufen wurde (nicht_eingerichtet / abgelehnt), Zustand dauerhaft setzen.
        if (senderErg && istObjekt(senderErg.kanalAnnahme)) {
          for (const weg of ["mail", "push"]) {
            const ks = senderErg.kanalAnnahme[weg];
            if (w[weg] === "offen" && ks === "nicht_eingerichtet") {
              await markieren(weg, "offen", "nicht_eingerichtet");
            } else if (w[weg] === "offen" && (ks === "abgelehnt" || ks === "fehler_dauerhaft")) {
              await markieren(weg, "offen", "fehler_dauerhaft");
            }
          }
        }
      }
    }
  }
}

function prozentStufeErreicht(belegt, limit, stufe) {
  if (!sicherNichtNegInt(belegt) || !sicherNichtNegInt(limit)) return true;
  if (limit === 0) return true;
  return BigInt(belegt) * 100n >= BigInt(limit) * BigInt(stufe);
}

function prozentAusInteger(belegt, limit) {
  if (!sicherNichtNegInt(belegt) || !sicherNichtNegInt(limit) || limit === 0) return 100;
  return Number((BigInt(belegt) * 10_000n) / BigInt(limit)) / 100;
}

function ausschoepfungVon(b) {
  return pilotAusschoepfungBerechnen({
    verbrauchtCredits: b.verbrauchtCredits,
    zugewiesenCredits: b.zugewiesenCredits,
    verbrauchtMikroEuro: b.verbrauchtMikroEuro,
    kostenLimitMikroEuro: b.kostenLimitMikroEuro,
    reserviertCredits: b.reserviertCredits,
    reserviertMikroEuro: b.reserviertMikroEuro,
    warnstufen: PILOT_BUDGET_STANDARD_BE24.warnstufen,
  });
}

function kundenAnfrageProjektion(a) {
  return {
    anfrageId: a.anfrageId,
    status: a.status,
    angefragtAm: a.angefragtAm,
    begruendung: a.begruendung,
    gewuenschteCredits: a.gewuenschteCredits ?? null,
    entschiedenAm: a.entschiedenAm ?? null,
    bewilligteCredits: a.bewilligteCredits ?? null,
    kommentarKunde: a.kommentarKunde ?? null,
  };
}

function baueKundenSichtAusBetrieb(b, heute, { globalPausiert = false } = {}) {
  const a = ausschoepfungVon(b);
  const abgelaufen = kalendertagEcht(b.pilotEnde) ? heute > b.pilotEnde : true;
  const pausiert = Boolean(b.pausiert || globalPausiert);
  const verbleibendeTage = verbleibendeTageBerechnen(b.pilotBeginn, b.pilotEnde, heute);
  const nachbewilligungen = Array.isArray(b.nachbewilligungen)
    ? b.nachbewilligungen.filter(istObjekt).map(kundenAnfrageProjektion)
    : [];
  return {
    istPilot: true,
    zugewiesenCredits: b.zugewiesenCredits,
    verbrauchtCredits: b.verbrauchtCredits,
    restCredits: a.restCredits,
    prozent: Math.min(100, a.maxProzent),
    warnstufe: a.warnstufe,
    erschoepft: a.erschoepft,
    erschoepfungsGrundKunde: a.erschoepft ? KUNDEN_HINWEIS_ERSCHOEPFT : null,
    pilotBeginn: b.pilotBeginn,
    pilotEnde: b.pilotEnde,
    verbleibendeTage,
    abgelaufen,
    pausiert,
    creditLogik: {
      lokal: CREDITS_JE_ART.lokal,
      einfach: CREDITS_JE_ART.einfach,
      erweitert: CREDITS_JE_ART.erweitert,
      tiefenanalyse: CREDITS_JE_ART.tiefenanalyse,
    },
    nachbewilligungen,
  };
}

async function ladePilotSchluesselStreng(store) {
  const map = new Map();
  const add = (raum, mandantId) => {
    if (schluesselTeilOk(raum) && schluesselTeilOk(mandantId)) {
      map.set(`${raum}:${mandantId}`, { raum, mandantId });
    }
  };
  const idxRes = await leseJsonStreng(store, PILOT_INDEX_KEY);
  if (!idxRes.ok) {
    return { ok: false, status: "lesefehler", grund: "index_lesefehler", schluessel: [] };
  }
  if (idxRes.status === "vorhanden") {
    if (!Array.isArray(idxRes.daten)) {
      return { ok: false, status: "ungueltig", grund: "index_ungueltig", schluessel: [] };
    }
    for (const e of idxRes.daten) {
      if (istObjekt(e)) add(e.raum, e.mandantId);
    }
  }
  if (typeof store.list === "function") {
    let liste;
    try {
      liste = await store.list({ prefix: PILOT_BETRIEB_PREFIX });
    } catch {
      return { ok: false, status: "lesefehler", grund: "list_lesefehler", schluessel: [] };
    }
    if (!liste || !Array.isArray(liste.blobs)) {
      return { ok: false, status: "lesefehler", grund: "list_lesefehler", schluessel: [] };
    }
    for (const bl of liste.blobs) {
      if (!bl || typeof bl.key !== "string" || !bl.key.startsWith(PILOT_BETRIEB_PREFIX)) continue;
      const rest = bl.key.slice(PILOT_BETRIEB_PREFIX.length);
      const sep = rest.indexOf(":");
      if (sep > 0 && sep < rest.length - 1) {
        add(rest.slice(0, sep), rest.slice(sep + 1));
      }
    }
  }
  return { ok: true, status: "ok", grund: null, schluessel: [...map.values()] };
}

async function registrierePilotImIndex(store, raum, mandantId) {
  const idxRes = await leseJsonStreng(store, PILOT_INDEX_KEY);
  if (!idxRes.ok) return { ok: false, grund: "index_lesefehler" };
  if (idxRes.status === "vorhanden" && !Array.isArray(idxRes.daten)) {
    return { ok: false, grund: "index_ungueltig" };
  }
  const liste = idxRes.status === "vorhanden"
    ? idxRes.daten.filter((e) => istObjekt(e) && schluesselTeilOk(e.raum) && schluesselTeilOk(e.mandantId))
    : [];
  const vorhanden = liste.some((e) => e.raum === raum && e.mandantId === mandantId);
  if (!vorhanden) {
    liste.push({ raum, mandantId });
    await store.setJSON(PILOT_INDEX_KEY, liste);
  }
  return { ok: true };
}

async function summiereAllePilotenMikro(store, ersatzKey, ersatzBetrieb) {
  const schluesselRes = await ladePilotSchluesselStreng(store);
  if (!schluesselRes.ok) {
    return { ok: false, grund: schluesselRes.grund };
  }
  let verbrauchtGesamt = 0;
  let reserviertGesamt = 0;
  let ersatzGesehen = false;

  for (const { raum, mandantId } of schluesselRes.schluessel) {
    const key = pilotBetriebKey(raum, mandantId);
    let b;
    if (key === ersatzKey && ersatzBetrieb) {
      b = ersatzBetrieb;
      ersatzGesehen = true;
    } else {
      const bRes = pruefeBetriebStreng(await leseJsonStreng(store, key), raum, mandantId);
      if (!bRes.ok) {
        return { ok: false, grund: bRes.grund };
      }
      b = bRes.betrieb;
    }
    if (!b) continue;
    const vSum = addiereSicher(verbrauchtGesamt, b.verbrauchtMikroEuro);
    const rSum = addiereSicher(reserviertGesamt, b.reserviertMikroEuro);
    if (vSum === null || rSum === null) return { ok: false, grund: "betrag_ueberlauf" };
    verbrauchtGesamt = vSum;
    reserviertGesamt = rSum;
  }
  if (!ersatzGesehen && ersatzBetrieb) {
    const vSum = addiereSicher(verbrauchtGesamt, ersatzBetrieb.verbrauchtMikroEuro);
    const rSum = addiereSicher(reserviertGesamt, ersatzBetrieb.reserviertMikroEuro);
    if (vSum === null || rSum === null) return { ok: false, grund: "betrag_ueberlauf" };
    verbrauchtGesamt = vSum;
    reserviertGesamt = rSum;
  }
  return { ok: true, verbrauchtGesamt, reserviertGesamt };
}

async function gesamtLedgerLesenOderAufbauen(store, ersatzKey = null, ersatzBetrieb = null, iso = null) {
  const gRes = pruefeGesamtStreng(await leseJsonStreng(store, PILOT_GESAMT_KEY));
  if (!gRes.ok) return { ok: false, grund: gRes.grund, gesamt: null };
  if (gRes.status === "vorhanden" && gRes.gesamt) {
    return { ok: true, neuAufgebaut: false, gesamt: gRes.gesamt };
  }
  const alle = await summiereAllePilotenMikro(store, ersatzKey, ersatzBetrieb);
  if (!alle.ok) return { ok: false, grund: alle.grund || "betrag_ueberlauf", gesamt: null };
  const neu = {
    version: 1,
    verbrauchtMikroEuro: alle.verbrauchtGesamt,
    reserviertMikroEuro: alle.reserviertGesamt,
    verifiziertAm: iso || new Date().toISOString(),
    aktualisiertAm: iso || new Date().toISOString(),
  };
  await store.setJSON(PILOT_GESAMT_KEY, neu);
  return { ok: true, neuAufgebaut: true, gesamt: neu };
}

/**
 * Verifiziert das O(1)-Summenledger `ki:pilot:gesamt` periodisch gegen einen
 * vollständigen Bestandsscan und korrigiert eventuelle Abweichungen unter Sperre.
 */
export async function pilotBudgetGesamtVerifizieren(store, { jetzt = undefined } = {}) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return { ok: false, grund: "store_nicht_verfuegbar" };
  }
  const zs = zeitstempelSicher(jetzt);
  if (!zs.ok) return { ok: false, grund: "zeit_ungueltig" };
  const z = zs.z;
  return unterRaumsperre(PILOT_KONFIG_LOCK, async () => {
    const alle = await summiereAllePilotenMikro(store, null, null);
    if (!alle.ok) return { ok: false, grund: alle.grund || "scan_fehler" };
    const altRes = pruefeGesamtStreng(await leseJsonStreng(store, PILOT_GESAMT_KEY));
    const korrigiert = !altRes.ok || !altRes.gesamt
      || altRes.gesamt.verbrauchtMikroEuro !== alle.verbrauchtGesamt
      || altRes.gesamt.reserviertMikroEuro !== alle.reserviertGesamt;
    const neu = {
      version: 1,
      verbrauchtMikroEuro: alle.verbrauchtGesamt,
      reserviertMikroEuro: alle.reserviertGesamt,
      verifiziertAm: z.iso,
      aktualisiertAm: z.iso,
    };
    await store.setJSON(PILOT_GESAMT_KEY, neu);
    return { ok: true, korrigiert, gesamt: neu };
  });
}

function zaehlerEintragErhoehen(karte, schluessel, { credits, mikroEuro, aufrufDelta, fehlerDelta = 0 }) {
  const alt = istObjekt(karte[schluessel]) ? karte[schluessel] : { credits: 0, mikroEuro: 0, aufrufe: 0 };
  const neu = {
    credits: (sicherNichtNegInt(alt.credits) ? alt.credits : 0) + credits,
    mikroEuro: (sicherNichtNegInt(alt.mikroEuro) ? alt.mikroEuro : 0) + mikroEuro,
    aufrufe: (sicherNichtNegInt(alt.aufrufe) ? alt.aufrufe : 0) + aufrufDelta,
  };
  if (fehlerDelta > 0 || Object.hasOwn(alt, "fehler")) {
    neu.fehler = (sicherNichtNegInt(alt.fehler) ? alt.fehler : 0) + fehlerDelta;
  }
  karte[schluessel] = neu;
}

function begrenzeAbgerechnete(map) {
  // Niemals noch nicht global abgeglichene Teilabschlüsse verdrängen!
  const keys = Object.keys(map).filter((k) => !istObjekt(map[k]) || map[k].globalAbgeglichen !== false);
  if (keys.length <= ABGERECHNET_MAX) return;
  const loeschen = keys.length - ABGERECHNET_MAX;
  for (let i = 0; i < loeschen; i += 1) {
    delete map[keys[i]];
  }
}

function csvZelle(wert) {
  const roh = wert === null || wert === undefined ? "" : String(wert);
  const neutral = /^[=+\-@\t\r]/.test(roh) ? `'${roh}` : roh;
  return `"${neutral.replace(/"/g, '""')}"`;
}

/* ==========================================================================
   KONFIGURATION
   ========================================================================== */

async function pilotBudgetKonfigLesenStreng(store) {
  if (!store || typeof store.get !== "function") {
    return { ok: false, status: "lesefehler", grund: "store_nicht_verfuegbar", konfig: null };
  }
  return pruefeKonfigStreng(await leseJsonStreng(store, PILOT_KONFIG_KEY));
}

/**
 * Liest die globale Pilotbudget-Konfiguration (`ki:pilot:konfig`).
 * Ohne gespeicherten Eintrag gelten die sicheren Standardwerte mit
 * `zugewiesenePilotFinanzierungMikroEuro = 0` (fail-closed).
 * Bei Lesefehler oder beschädigtem Bestand wird `zugewiesenePilotFinanzierungMikroEuro: null`
 * (niemals als 0 getarnt!) und `globalPausiert: true` zurückgegeben.
 */
export async function pilotBudgetKonfigLesen(store) {
  const res = await pilotBudgetKonfigLesenStreng(store);
  if (!res.ok) {
    return {
      ...standardKonfig(),
      ok: false,
      status: res.status,
      fehler: res.grund,
      zugewiesenePilotFinanzierungMikroEuro: null,
      finanzierungFehlt: null,
      globalPausiert: true,
    };
  }
  return res.konfig;
}

/**
 * Aktualisiert die globale Pilotbudget-Konfiguration gesperrt und mit Audit-Eintrag.
 * `von` und `begruendung` sind Pflichtfelder.
 */
export async function pilotBudgetKonfigAktualisieren(store, eingabe = {}) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return { ok: false, grund: "store_nicht_verfuegbar" };
  }
  const {
    von,
    begruendung,
    standardCredits,
    standardKostenLimitMikroEuro,
    globalesMonatsLimitMikroEuro,
    gesamtBetriebsLimitMikroEuro,
    zugewiesenePilotFinanzierungMikroEuro,
    globalPausiert,
    jetzt,
  } = istObjekt(eingabe) ? eingabe : {};

  if (!textPflichtOk(von, 120) || !textPflichtOk(begruendung, 500)) {
    return { ok: false, grund: "angaben_unvollstaendig" };
  }

  const zahlenFelder = [
    ["standardCredits", standardCredits],
    ["standardKostenLimitMikroEuro", standardKostenLimitMikroEuro],
    ["globalesMonatsLimitMikroEuro", globalesMonatsLimitMikroEuro],
    ["gesamtBetriebsLimitMikroEuro", gesamtBetriebsLimitMikroEuro],
    ["zugewiesenePilotFinanzierungMikroEuro", zugewiesenePilotFinanzierungMikroEuro],
  ];
  for (const [name, wert] of zahlenFelder) {
    if (wert !== undefined && !sicherNichtNegInt(wert)) {
      return { ok: false, grund: `ungueltig_${name}` };
    }
  }
  if (globalPausiert !== undefined && typeof globalPausiert !== "boolean") {
    return { ok: false, grund: "ungueltig_globalPausiert" };
  }

  const zs = zeitstempelSicher(jetzt);
  if (!zs.ok) return { ok: false, grund: "zeit_ungueltig" };
  const z = zs.z;
  return unterRaumsperre(PILOT_KONFIG_LOCK, async () => {
    const konfigRes = await pilotBudgetKonfigLesenStreng(store);
    if (!konfigRes.ok) return { ok: false, grund: konfigRes.grund };
    const aktuell = konfigRes.konfig;
    const vorher = {
      standardCredits: aktuell.standardCredits,
      standardKostenLimitMikroEuro: aktuell.standardKostenLimitMikroEuro,
      globalesMonatsLimitMikroEuro: aktuell.globalesMonatsLimitMikroEuro,
      gesamtBetriebsLimitMikroEuro: aktuell.gesamtBetriebsLimitMikroEuro,
      zugewiesenePilotFinanzierungMikroEuro: aktuell.zugewiesenePilotFinanzierungMikroEuro,
      globalPausiert: aktuell.globalPausiert,
    };
    const nextStdKosten = standardKostenLimitMikroEuro !== undefined
      ? standardKostenLimitMikroEuro : aktuell.standardKostenLimitMikroEuro;
    const nextGlobalMonat = globalesMonatsLimitMikroEuro !== undefined
      ? globalesMonatsLimitMikroEuro : aktuell.globalesMonatsLimitMikroEuro;
    const nextGesamt = gesamtBetriebsLimitMikroEuro !== undefined
      ? gesamtBetriebsLimitMikroEuro : aktuell.gesamtBetriebsLimitMikroEuro;
    const nextFinanz = zugewiesenePilotFinanzierungMikroEuro !== undefined
      ? zugewiesenePilotFinanzierungMikroEuro : aktuell.zugewiesenePilotFinanzierungMikroEuro;
    // BUG-11: Cross-field cap invariants (0 als bewusster Fail-Closed-Stopp bleibt zulässig).
    if (nextGlobalMonat > 0 && nextStdKosten > nextGlobalMonat) {
      return { ok: false, grund: "ungueltig_kappung_standard_monat" };
    }
    if (nextGesamt > 0 && nextGlobalMonat > nextGesamt) {
      return { ok: false, grund: "ungueltig_kappung_monat_gesamt" };
    }
    if (nextGesamt > 0 && nextStdKosten > nextGesamt) {
      return { ok: false, grund: "ungueltig_kappung_standard_gesamt" };
    }
    if (nextGesamt > 0 && nextFinanz > nextGesamt) {
      return { ok: false, grund: "ungueltig_kappung_finanzierung_gesamt" };
    }
    const neu = {
      ...aktuell,
      standardCredits: standardCredits !== undefined ? standardCredits : aktuell.standardCredits,
      standardKostenLimitMikroEuro: nextStdKosten,
      globalesMonatsLimitMikroEuro: nextGlobalMonat,
      gesamtBetriebsLimitMikroEuro: nextGesamt,
      zugewiesenePilotFinanzierungMikroEuro: nextFinanz,
      globalPausiert: globalPausiert !== undefined ? globalPausiert : aktuell.globalPausiert,
      aktualisiertAm: z.iso,
      aktualisiertVon: von.trim(),
      historie: [
        ...aktuell.historie,
        {
          am: z.iso,
          von: von.trim(),
          aktion: "konfig_aktualisiert",
          vorher,
          neu: {
            standardCredits: standardCredits !== undefined ? standardCredits : aktuell.standardCredits,
            standardKostenLimitMikroEuro: nextStdKosten,
            globalesMonatsLimitMikroEuro: nextGlobalMonat,
            gesamtBetriebsLimitMikroEuro: nextGesamt,
            zugewiesenePilotFinanzierungMikroEuro: nextFinanz,
            globalPausiert: globalPausiert !== undefined ? globalPausiert : aktuell.globalPausiert,
          },
          betrieb: null,
          begruendung: begruendung.trim(),
          wirksam: true,
        },
      ],
    };
    const gesamtRes = pruefeGesamtStreng(await leseJsonStreng(store, PILOT_GESAMT_KEY));
    if (gesamtRes.ok && gesamtRes.gesamt) {
      const belegt = addiereSicher(gesamtRes.gesamt.verbrauchtMikroEuro, gesamtRes.gesamt.reserviertMikroEuro);
      if (belegt !== null) konfigWarnungenEinreihen(neu, belegt, z.iso);
    }
    await store.setJSON(PILOT_KONFIG_KEY, neu);
    return { ok: true, konfig: klon(neu) };
  });
}

/* ==========================================================================
   INITIALISIERUNG & STATUSPRÜFUNG
   ========================================================================== */

/**
 * Initialisiert das KI-Pilotbudget für einen legitimen Pilotbetrieb genau einmal
 * (strikt idempotent: vorhandene Datensätze werden niemals neu befüllt oder zurückgesetzt).
 * Schließt `demo-*`, `pt-*`, `demo === true` und `kategorie !== "pilot"` aus.
 */
export async function pilotBudgetEinmaligInitialisieren(store, eingabe = {}) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return { ok: false, grund: "store_nicht_verfuegbar" };
  }
  const {
    raum,
    mandantId,
    unternehmensName = "",
    pilotNummer = null,
    pilotBeginn,
    pilotEnde,
    preisversion = null,
    vertragsfassung = null,
    bereitsVerbrauchtCredits = 0,
    bereitsVerbrauchtMikroEuro = 0,
    kategorie = "pilot",
    demo = false,
    durch = "Pilotstart",
    jetzt,
  } = istObjekt(eingabe) ? eingabe : {};

  if (!schluesselTeilOk(raum) || !schluesselTeilOk(mandantId)) {
    return { ok: false, grund: "betrieb_ungueltig" };
  }
  if (
    demo === true
    || raum.startsWith("demo-")
    || raum.startsWith("pt-")
    || mandantId.startsWith("pt-")
    || kategorie !== "pilot"
  ) {
    return { ok: false, grund: "kein_pilotbetrieb" };
  }
  if (!kalendertagEcht(pilotBeginn) || !kalendertagEcht(pilotEnde) || pilotBeginn > pilotEnde) {
    return { ok: false, grund: "zeitraum_ungueltig" };
  }
  if (pilotNummer !== null && !sicherPosInt(pilotNummer)) {
    return { ok: false, grund: "pilotnummer_ungueltig" };
  }
  if (!sicherNichtNegInt(bereitsVerbrauchtCredits) || !sicherNichtNegInt(bereitsVerbrauchtMikroEuro)) {
    return { ok: false, grund: "verbrauch_ungueltig" };
  }

  const zs = zeitstempelSicher(jetzt);
  if (!zs.ok) return { ok: false, grund: "zeit_ungueltig" };
  const z = zs.z;
  const bKey = pilotBetriebKey(raum, mandantId);

  return unterRaumsperre(PILOT_KONFIG_LOCK, () =>
    unterRaumsperre(pilotBetriebLock(raum, mandantId), async () => {
      const bRes = pruefeBetriebStreng(await leseJsonStreng(store, bKey), raum, mandantId);
      if (!bRes.ok) return { ok: false, grund: bRes.grund };
      if (bRes.status === "vorhanden" && bRes.betrieb) {
        const reg = await registrierePilotImIndex(store, raum, mandantId);
        if (!reg.ok) return { ok: false, grund: reg.grund };
        return { ok: true, bereitsInitialisiert: true, betrieb: klon(bRes.betrieb) };
      }

      const konfigRes = await pilotBudgetKonfigLesenStreng(store);
      if (!konfigRes.ok) return { ok: false, grund: konfigRes.grund };
      const konfig = konfigRes.konfig;
      const eintrag = {
        version: 1,
        raum,
        mandantId,
        unternehmensName: textKurz(unternehmensName, 200),
        pilotNummer: pilotNummer ?? null,
        pilotBeginn,
        pilotEnde,
        preisversion: typeof preisversion === "string" ? textKurz(preisversion, 40) : null,
        vertragsfassung: typeof vertragsfassung === "string" ? textKurz(vertragsfassung, 80) : null,
        zugewiesenCredits: konfig.standardCredits,
        verbrauchtCredits: bereitsVerbrauchtCredits,
        kostenLimitMikroEuro: konfig.standardKostenLimitMikroEuro,
        verbrauchtMikroEuro: bereitsVerbrauchtMikroEuro,
        reserviertCredits: 0,
        reserviertMikroEuro: 0,
        reservierungen: {},
        abgerechneteReservierungen: {},
        abgleichDifferenzen: [],
        verbrauchHeute: {},
        verbrauchMonat: {},
        jeFunktion: {},
        erfolgAufrufe: 0,
        fehlerAufrufe: 0,
        letzteNutzungAm: null,
        pausiert: false,
        sperrgrund: null,
        warnungenGesendet: [],
        nachbewilligungen: [],
        aenderungsHistorie: [
          {
            am: z.iso,
            von: textKurz(durch, 120) || "Pilotstart",
            aktion: "initialisiert",
            vorher: null,
            neu: {
              zugewiesenCredits: konfig.standardCredits,
              kostenLimitMikroEuro: konfig.standardKostenLimitMikroEuro,
              bereitsVerbrauchtCredits,
              bereitsVerbrauchtMikroEuro,
              pilotBeginn,
              pilotEnde,
            },
            betrieb: `${raum}:${mandantId}`,
            begruendung: "Einmalige Initialisierung des KI-Pilotbudgets",
            wirksam: true,
          },
        ],
      };

      const reg = await registrierePilotImIndex(store, raum, mandantId);
      if (!reg.ok) return { ok: false, grund: reg.grund };
      await store.setJSON(bKey, eintrag);
      // BUG-19: O(1)-Summenledger synchron fortschreiben (bei fehlendem Ledger einmalig mit neuem Datensatz aufbauen).
      const gesamtRes = await gesamtLedgerLesenOderAufbauen(store, bKey, eintrag, z.iso);
      if (gesamtRes.ok && !gesamtRes.neuAufgebaut && gesamtRes.gesamt && bereitsVerbrauchtMikroEuro > 0) {
        const nextV = addiereSicher(gesamtRes.gesamt.verbrauchtMikroEuro, bereitsVerbrauchtMikroEuro);
        if (nextV !== null) {
          gesamtRes.gesamt.verbrauchtMikroEuro = nextV;
          gesamtRes.gesamt.aktualisiertAm = z.iso;
          await store.setJSON(PILOT_GESAMT_KEY, gesamtRes.gesamt);
        }
      }
      return { ok: true, bereitsInitialisiert: false, betrieb: klon(eintrag) };
    }),
  );
}

/**
 * Schnelle lesende Prüfung, ob für `(raum, mandantId)` ein KI-Pilotbudget existiert
 * und aktuell aktiv nutzbar ist. Trennt fehlende Erstwerte (`ok: true, status: "kein_pilot", istPilot: false`)
 * strikt von Lesefehlern und beschädigten Datensätzen (`ok: false, istPilot: null`).
 */
export async function pilotBudgetAktivPruefen(store, { raum, mandantId, jetzt = undefined } = /** @type {any} */ ({})) {
  if (!store || typeof store.get !== "function" || !schluesselTeilOk(raum) || !schluesselTeilOk(mandantId)) {
    return {
      ok: false,
      status: "fehler",
      fehler: !store || typeof store.get !== "function" ? "store_nicht_verfuegbar" : "ungueltige_eingabe",
      istPilot: null,
      aktiv: false,
      abgelaufen: false,
      pausiert: false,
      kundenStand: null,
    };
  }
  const bRes = pruefeBetriebStreng(await leseJsonStreng(store, pilotBetriebKey(raum, mandantId)), raum, mandantId);
  if (!bRes.ok) {
    return {
      ok: false,
      status: bRes.status,
      fehler: bRes.grund,
      istPilot: null,
      aktiv: false,
      abgelaufen: false,
      pausiert: false,
      kundenStand: null,
    };
  }
  if (bRes.status === "fehlt" || !bRes.betrieb) {
    return { ok: true, status: "kein_pilot", istPilot: false, aktiv: false, abgelaufen: false, pausiert: false, kundenStand: null };
  }
  const b = bRes.betrieb;
  const konfigRes = await pilotBudgetKonfigLesenStreng(store);
  if (!konfigRes.ok) {
    return {
      ok: false,
      status: konfigRes.status,
      fehler: konfigRes.grund,
      istPilot: true,
      aktiv: false,
      abgelaufen: false,
      pausiert: true,
      kundenStand: null,
    };
  }
  const konfig = konfigRes.konfig;
  const zs = zeitstempelSicher(jetzt);
  if (!zs.ok) {
    return {
      ok: false,
      status: "fehler",
      fehler: "zeit_ungueltig",
      istPilot: true,
      aktiv: false,
      abgelaufen: false,
      pausiert: true,
      kundenStand: null,
    };
  }
  const { heute, monat } = zs.z;
  const gmRes = pruefeGlobalMonatStreng(await leseJsonStreng(store, pilotGlobalKey(monat)), monat);
  if (!gmRes.ok) {
    return {
      ok: false,
      status: gmRes.status,
      fehler: gmRes.grund,
      istPilot: true,
      aktiv: false,
      abgelaufen: false,
      pausiert: true,
      kundenStand: null,
    };
  }
  const globalMonat = gmRes.globalMonat;
  const gesamtRes = pruefeGesamtStreng(await leseJsonStreng(store, PILOT_GESAMT_KEY));
  let gesamtVerbraucht = null;
  let gesamtReserviert = null;
  if (!gesamtRes.ok) {
    return {
      ok: false,
      status: gesamtRes.status,
      fehler: gesamtRes.grund,
      istPilot: true,
      aktiv: false,
      abgelaufen: false,
      pausiert: true,
      kundenStand: null,
    };
  }
  if (gesamtRes.status === "vorhanden" && gesamtRes.gesamt) {
    gesamtVerbraucht = gesamtRes.gesamt.verbrauchtMikroEuro;
    gesamtReserviert = gesamtRes.gesamt.reserviertMikroEuro;
  } else {
    const alle = await summiereAllePilotenMikro(store, pilotBetriebKey(raum, mandantId), b);
    if (!alle.ok) {
      return {
        ok: false,
        status: "lesefehler",
        fehler: alle.grund || "gesamt_lesefehler",
        istPilot: true,
        aktiv: false,
        abgelaufen: false,
        pausiert: true,
        kundenStand: null,
      };
    }
    gesamtVerbraucht = alle.verbrauchtGesamt;
    gesamtReserviert = alle.reserviertGesamt;
  }
  const gmBelegt = addiereSicher(globalMonat.verbrauchtMikroEuro, globalMonat.reserviertMikroEuro);
  const gesamtBelegt = addiereSicher(gesamtVerbraucht, gesamtReserviert);
  const kundenStand = baueKundenSichtAusBetrieb(b, heute, { globalPausiert: konfig.globalPausiert });
  const abgelaufen = kundenStand.abgelaufen;
  const pausiert = kundenStand.pausiert;
  const abgleichOffen = hatUngeklaerteDifferenz(b, globalMonat, monat, { raum, mandantId });
  const gestartet = kalendertagEcht(b.pilotBeginn) && heute >= b.pilotBeginn;
  const globalMonatOk = gmBelegt !== null && konfig.globalesMonatsLimitMikroEuro > 0 && gmBelegt < konfig.globalesMonatsLimitMikroEuro;
  const gesamtLimitOk = gesamtBelegt !== null && konfig.gesamtBetriebsLimitMikroEuro > 0 && gesamtBelegt < konfig.gesamtBetriebsLimitMikroEuro;
  const finanzierungZugewiesen = konfig.zugewiesenePilotFinanzierungMikroEuro > 0;
  const finanzierungOk = gesamtBelegt !== null && finanzierungZugewiesen && gesamtBelegt < konfig.zugewiesenePilotFinanzierungMikroEuro;
  const aktiv = Boolean(
    gestartet
    && !abgelaufen
    && !pausiert
    && !abgleichOffen
    && globalMonatOk
    && gesamtLimitOk
    && finanzierungOk
    && !kundenStand.erschoepft,
  );
  const status = aktiv
    ? "aktiv"
    : (abgelaufen ? "abgelaufen"
      : (pausiert ? "pausiert"
        : (abgleichOffen ? "abgleich_offen"
          : (!finanzierungZugewiesen ? "finanzierung_fehlt"
            : (!globalMonatOk ? "globales_monatslimit_erreicht"
              : (!gesamtLimitOk ? "gesamtlimit_erreicht"
                : (!finanzierungOk ? "finanzierung_erschoepft" : "gesperrt")))))));
  return { ok: true, status, istPilot: true, aktiv, abgelaufen, pausiert, kundenStand };
}

/* ==========================================================================
   ATOMARE RESERVIERUNG & ABRECHNUNG
   ========================================================================== */

/**
 * Reserviert Credits und maximales internes Kostenrisiko atomar unter
 * streng geordneter Sperrfolge:
 * `@ki-pilot-budget` → `@ki-pilot-budget:global:<YYYY-MM>` → `@ki-pilot-budget:<raum>:<mandantId>`.
 * `kundenHinweis` enthält NIEMALS EUR-Kosten, Margen oder globale Budgets.
 */
export async function pilotBudgetReservieren(store, eingabe = {}) {
  const ablehnen = (code, grund, kundenHinweis) => ({ ok: false, code, grund, kundenHinweis });
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return ablehnen("store_nicht_verfuegbar", "Store nicht verfügbar.", KUNDEN_HINWEIS_VORUEBERGEHEND);
  }
  const { raum, mandantId, funktion = "unbekannt", credits, kostenMaxMikroEuro, jetzt } = istObjekt(eingabe)
    ? eingabe : {};
  if (!schluesselTeilOk(raum) || !schluesselTeilOk(mandantId)) {
    return ablehnen("ungueltige_eingabe", "Ungültige Betriebskennung.", KUNDEN_HINWEIS_VORUEBERGEHEND);
  }
  if (!sicherNichtNegInt(credits) || !sicherNichtNegInt(kostenMaxMikroEuro)) {
    return ablehnen("ungueltige_eingabe", "Credits und kostenMaxMikroEuro müssen nicht-negative ganze Zahlen sein.", KUNDEN_HINWEIS_VORUEBERGEHEND);
  }

  const zs = zeitstempelSicher(jetzt);
  if (!zs.ok) return ablehnen("zeit_ungueltig", "Ungültiger Zeitstempel.", KUNDEN_HINWEIS_VORUEBERGEHEND);
  const z = zs.z;
  const bKey = pilotBetriebKey(raum, mandantId);
  const gKey = pilotGlobalKey(z.monat);
  const istKostenpflichtig = credits > 0 || kostenMaxMikroEuro > 0;
  const fnName = funktionKey(funktion);

  // BUG-16: Vorab alle offenen Vormonate mit globalAbgeglichen === false in geordneter Sperrfolge abstimmen.
  if (istKostenpflichtig) {
    const peekVor = pruefeBetriebStreng(await leseJsonStreng(store, bKey), raum, mandantId);
    if (peekVor.ok && peekVor.betrieb) {
      const vormonate = pilotOffeneVormonate(peekVor.betrieb, z.monat);
      for (const vm of vormonate) {
        const abgVor = await pilotBudgetAbgleichen(store, { raum, mandantId, monat: vm, jetzt: z.ms });
        if (!abgVor.ok) {
          return ablehnen(abgVor.grund || "abgleich_offen", "Abgleich eines Vormonats fehlgeschlagen.", KUNDEN_HINWEIS_VORUEBERGEHEND);
        }
      }
    }
  }

  return unterRaumsperre(PILOT_KONFIG_LOCK, () =>
    unterRaumsperre(pilotGlobalLock(z.monat), () =>
      unterRaumsperre(pilotBetriebLock(raum, mandantId), async () => {
        const bRes = pruefeBetriebStreng(await leseJsonStreng(store, bKey), raum, mandantId);
        if (!bRes.ok) {
          return ablehnen(bRes.grund, "Pilotbudget-Datensatz nicht lesbar oder ungültig.", KUNDEN_HINWEIS_VORUEBERGEHEND);
        }
        if (bRes.status === "fehlt" || !bRes.betrieb) {
          return ablehnen("kein_pilot", "Kein Pilotbudget-Datensatz vorhanden.", "Für diesen Betrieb ist kein aktives KI-Pilotkontingent hinterlegt.");
        }
        const b = bRes.betrieb;
        if (!kalendertagEcht(b.pilotBeginn) || !kalendertagEcht(b.pilotEnde) || b.pilotBeginn > b.pilotEnde) {
          return ablehnen("zeitraum_ungueltig", "Pilotzeitraum ist ungültig.", KUNDEN_HINWEIS_VORUEBERGEHEND);
        }
        if (z.heute < b.pilotBeginn) {
          return ablehnen("pilot_nicht_gestartet", "Pilotzeitraum hat noch nicht begonnen.", "Ihr KI-Pilotkontingent ist noch nicht gestartet.");
        }
        if (z.heute > b.pilotEnde) {
          return ablehnen("pilot_abgelaufen", "Pilotzeitraum ist abgelaufen.", KUNDEN_HINWEIS_ABGELAUFEN);
        }

        const konfigRes = await pilotBudgetKonfigLesenStreng(store);
        if (!konfigRes.ok) {
          return ablehnen(konfigRes.grund, "Pilotbudget-Konfiguration nicht lesbar oder ungültig.", KUNDEN_HINWEIS_VORUEBERGEHEND);
        }
        const konfig = konfigRes.konfig;
        if (konfig.globalPausiert) {
          return ablehnen("global_pausiert", "Pilot-KI-Nutzung ist global pausiert.", KUNDEN_HINWEIS_VORUEBERGEHEND);
        }
        if (b.pausiert) {
          return ablehnen("pilot_pausiert", b.sperrgrund || "Pilotbudget ist pausiert.", KUNDEN_HINWEIS_PAUSIERT);
        }

        if (!istKostenpflichtig) {
          const reservierungId = `pr_${neueId()}`;
          b.reservierungen[reservierungId] = {
            reservierungId,
            funktion: fnName,
            credits: 0,
            kostenMaxMikroEuro: 0,
            globalGesichertMikroEuro: 0,
            skipGlobal: true,
            tag: z.heute,
            monat: z.monat,
            abrechnungsMonat: z.monat,
            angelegtAm: z.iso,
            aktualisiertAm: z.iso,
          };
          await store.setJSON(bKey, b);
          return { ok: true, reservierungId, monat: z.monat, warnstufeAktuell: ausschoepfungVon(b).warnstufe };
        }

        if (konfig.zugewiesenePilotFinanzierungMikroEuro <= 0) {
          return ablehnen(
            "finanzierung_fehlt",
            "Keine Pilotfinanzierung zugewiesen (zugewiesenePilotFinanzierungMikroEuro = 0).",
            KUNDEN_HINWEIS_VORUEBERGEHEND,
          );
        }

        const gmRes = pruefeGlobalMonatStreng(await leseJsonStreng(store, gKey), z.monat);
        if (!gmRes.ok) {
          return ablehnen(gmRes.grund, "Globaler Pilot-Monatsstand nicht lesbar oder ungültig.", KUNDEN_HINWEIS_VORUEBERGEHEND);
        }
        const globalMonat = gmRes.globalMonat;

        // Idempotente Abstimmung offener Teilabschlüsse im selben Berliner Abrechnungsmonat.
        const abg = pilotAbgleichInSpeicher({
          b,
          globalMonat,
          konfig,
          raum,
          mandantId,
          monat: z.monat,
          iso: z.iso,
        });
        if (abg.globalChanged) await store.setJSON(gKey, globalMonat);
        if (abg.betriebChanged) await store.setJSON(bKey, b);
        if (abg.storniertReserviertMikro > 0) {
          const gLedger = pruefeGesamtStreng(await leseJsonStreng(store, PILOT_GESAMT_KEY));
          if (gLedger.ok && gLedger.gesamt) {
            gLedger.gesamt.reserviertMikroEuro = Math.max(0, gLedger.gesamt.reserviertMikroEuro - abg.storniertReserviertMikro);
            gLedger.gesamt.aktualisiertAm = z.iso;
            await store.setJSON(PILOT_GESAMT_KEY, gLedger.gesamt);
          }
        }
        if (hatUngeklaerteDifferenz(b, globalMonat, z.monat, { raum, mandantId })) {
          return ablehnen(
            "abgleich_offen",
            "Ungeklärte Buchungsdifferenz oder offener Teilabschluss im Pilotbudget.",
            KUNDEN_HINWEIS_VORUEBERGEHEND,
          );
        }

        const belegtCredits = addiereSicher(b.verbrauchtCredits, b.reserviertCredits);
        const belegtMikro = addiereSicher(b.verbrauchtMikroEuro, b.reserviertMikroEuro);
        const neuCredits = belegtCredits === null ? null : addiereSicher(belegtCredits, credits);
        const neuMikro = belegtMikro === null ? null : addiereSicher(belegtMikro, kostenMaxMikroEuro);
        if (neuCredits === null || neuMikro === null) {
          return ablehnen("betrag_ueberlauf", "Zählerüberlauf im Pilotbudget.", KUNDEN_HINWEIS_VORUEBERGEHEND);
        }

        // Restriktivste Grenze gewinnt: individuelles Credit-Limit, individuelles Kostenlimit,
        // globales Monatslimit, Gesamt-Betriebslimit und zugewiesene Pilotfinanzierung.
        if (b.zugewiesenCredits === 0 || belegtCredits >= b.zugewiesenCredits || neuCredits > b.zugewiesenCredits) {
          return ablehnen("credits_erschoepft", "Individuelles Credit-Kontingent erschöpft.", KUNDEN_HINWEIS_ERSCHOEPFT);
        }
        if (b.kostenLimitMikroEuro === 0 || belegtMikro >= b.kostenLimitMikroEuro || neuMikro > b.kostenLimitMikroEuro) {
          return ablehnen("kostenlimit_erreicht", "Individuelles internes Kostenlimit erreicht.", KUNDEN_HINWEIS_ERSCHOEPFT);
        }

        const gBelegt = addiereSicher(globalMonat.verbrauchtMikroEuro, globalMonat.reserviertMikroEuro);
        const gNeu = gBelegt === null ? null : addiereSicher(gBelegt, kostenMaxMikroEuro);
        if (
          gNeu === null
          || konfig.globalesMonatsLimitMikroEuro === 0
          || gBelegt >= konfig.globalesMonatsLimitMikroEuro
          || gNeu > konfig.globalesMonatsLimitMikroEuro
        ) {
          return ablehnen("globales_monatslimit_erreicht", "Globales monatliches Pilot-Kostenlimit erreicht.", KUNDEN_HINWEIS_VORUEBERGEHEND);
        }

        // BUG-19: O(1)-Summenledger `ki:pilot:gesamt` statt O(N)-Full-Scan unter Sperre.
        const gesamtRes = await gesamtLedgerLesenOderAufbauen(store, bKey, b, z.iso);
        if (!gesamtRes.ok || !gesamtRes.gesamt) {
          return ablehnen(gesamtRes.grund || "betrag_ueberlauf", "Gesamtsumme der Pilotbudgets nicht berechenbar.", KUNDEN_HINWEIS_VORUEBERGEHEND);
        }
        const gesamtLedger = gesamtRes.gesamt;
        const gesamtBelegt = addiereSicher(gesamtLedger.verbrauchtMikroEuro, gesamtLedger.reserviertMikroEuro);
        const gesamtNeu = gesamtBelegt === null ? null : addiereSicher(gesamtBelegt, kostenMaxMikroEuro);
        if (
          gesamtNeu === null
          || konfig.gesamtBetriebsLimitMikroEuro === 0
          || gesamtBelegt >= konfig.gesamtBetriebsLimitMikroEuro
          || gesamtNeu > konfig.gesamtBetriebsLimitMikroEuro
        ) {
          return ablehnen("gesamtlimit_erreicht", "Gesamtes Pilot-Betriebslimit erreicht.", KUNDEN_HINWEIS_VORUEBERGEHEND);
        }
        if (
          gesamtBelegt >= konfig.zugewiesenePilotFinanzierungMikroEuro
          || gesamtNeu > konfig.zugewiesenePilotFinanzierungMikroEuro
        ) {
          return ablehnen("finanzierung_erschoepft", "Zugewiesene Pilotfinanzierung ausgeschöpft.", KUNDEN_HINWEIS_VORUEBERGEHEND);
        }

        const reservierungId = `pr_${neueId()}`;
        const nextBResCr = addiereSicher(b.reserviertCredits, credits);
        const nextBResMe = addiereSicher(b.reserviertMikroEuro, kostenMaxMikroEuro);
        const nextGResMe = addiereSicher(globalMonat.reserviertMikroEuro, kostenMaxMikroEuro);
        const nextGesamtResMe = addiereSicher(gesamtLedger.reserviertMikroEuro, kostenMaxMikroEuro);
        if (nextBResCr === null || nextBResMe === null || nextGResMe === null || nextGesamtResMe === null) {
          return ablehnen("betrag_ueberlauf", "Zählerüberlauf im Pilotbudget.", KUNDEN_HINWEIS_VORUEBERGEHEND);
        }
        b.reserviertCredits = nextBResCr;
        b.reserviertMikroEuro = nextBResMe;
        b.reservierungen[reservierungId] = {
          reservierungId,
          funktion: fnName,
          credits,
          kostenMaxMikroEuro,
          globalGesichertMikroEuro: kostenMaxMikroEuro,
          tag: z.heute,
          monat: z.monat,
          abrechnungsMonat: z.monat,
          angelegtAm: z.iso,
          aktualisiertAm: z.iso,
        };
        const prevGResMe = globalMonat.reserviertMikroEuro;
        const prevGesamtResMe = gesamtLedger.reserviertMikroEuro;
        globalMonat.reserviertMikroEuro = nextGResMe;
        if (!istObjekt(globalMonat.buchungen)) globalMonat.buchungen = {};
        globalMonat.buchungen[reservierungId] = {
          reservierungId,
          raum,
          mandantId,
          monat: z.monat,
          status: "reserviert",
          reserviertMikroEuro: kostenMaxMikroEuro,
          chargeMikroEuro: 0,
          chargeCredits: 0,
          aufrufDelta: 0,
          abrechnungStatus: null,
          aktualisiertAm: z.iso,
        };
        gesamtLedger.reserviertMikroEuro = nextGesamtResMe;
        gesamtLedger.aktualisiertAm = z.iso;

        await store.setJSON(gKey, globalMonat);
        await store.setJSON(PILOT_GESAMT_KEY, gesamtLedger);
        try {
          await store.setJSON(bKey, b);
        } catch (err) {
          // BUG-20: Sofortiger Rollback auf gKey und ki:pilot:gesamt unter der gehaltenen Sperre;
          // abgleichDifferenzen nur dann füllen, wenn der Rollback selbst scheitert!
          try {
            globalMonat.reserviertMikroEuro = prevGResMe;
            delete globalMonat.buchungen[reservierungId];
            await store.setJSON(gKey, globalMonat);
            gesamtLedger.reserviertMikroEuro = prevGesamtResMe;
            gesamtLedger.aktualisiertAm = z.iso;
            await store.setJSON(PILOT_GESAMT_KEY, gesamtLedger);
          } catch {
            globalMonat.reserviertMikroEuro = nextGResMe;
            globalMonat.buchungen[reservierungId] = {
              reservierungId,
              raum,
              mandantId,
              monat: z.monat,
              status: "abgleich_offen",
              reserviertMikroEuro: kostenMaxMikroEuro,
              chargeMikroEuro: 0,
              chargeCredits: 0,
              aufrufDelta: 0,
              abrechnungStatus: null,
              aktualisiertAm: z.iso,
            };
            abgleichDifferenzHinzufuegen(globalMonat, {
              reservierungId,
              raum,
              mandantId,
              monat: z.monat,
              grund: "teilabschluss_reservierung",
              globalMikroEuro: kostenMaxMikroEuro,
              festgestelltAm: z.iso,
            });
            try { await store.setJSON(gKey, globalMonat); } catch { /* bleibt reserviert */ }
          }
          throw err;
        }

        const konfigWarn = konfigWarnungenEinreihen(konfig, gesamtNeu, z.iso);
        if (konfigWarn.length > 0) {
          try { await store.setJSON(PILOT_KONFIG_KEY, konfig); } catch { /* nicht blockierend */ }
        }
        return { ok: true, reservierungId, monat: z.monat, warnstufeAktuell: ausschoepfungVon(b).warnstufe };
      }),
    ),
  );
}

/**
 * Hebt eine offene Pilotreservierung vor einem Folge- oder Wiederholungsversuch
 * monoton und dauerhaft über Betrieb, Berliner Pilotmonat, Gesamtlimit und
 * zugewiesene Pilotfinanzierung an. Niemals unter den bisherigen Umfang.
 */
export async function pilotBudgetAnheben(store, eingabe = {}) {
  const ablehnen = (code, grund, kundenHinweis) => ({ ok: false, code, grund, kundenHinweis });
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return ablehnen("store_nicht_verfuegbar", "Store nicht verfügbar.", KUNDEN_HINWEIS_VORUEBERGEHEND);
  }
  const {
    raum,
    mandantId,
    reservierungId,
    credits,
    kostenMaxMikroEuro,
    jetzt,
  } = istObjekt(eingabe) ? eingabe : {};
  if (!schluesselTeilOk(raum) || !schluesselTeilOk(mandantId)) {
    return ablehnen("ungueltige_eingabe", "Ungültige Betriebskennung.", KUNDEN_HINWEIS_VORUEBERGEHEND);
  }
  if (typeof reservierungId !== "string" || !reservierungId.trim() || PROTO_SCHLUESSEL.has(reservierungId)) {
    return ablehnen("reservierung_ungueltig", "Ungültige Reservierungskennung.", KUNDEN_HINWEIS_VORUEBERGEHEND);
  }
  if (!sicherNichtNegInt(credits) || !sicherNichtNegInt(kostenMaxMikroEuro)) {
    return ablehnen("ungueltige_eingabe", "Credits und kostenMaxMikroEuro müssen nicht-negative ganze Zahlen sein.", KUNDEN_HINWEIS_VORUEBERGEHEND);
  }

  const zs = zeitstempelSicher(jetzt);
  if (!zs.ok) return ablehnen("zeit_ungueltig", "Ungültiger Zeitstempel.", KUNDEN_HINWEIS_VORUEBERGEHEND);
  const z = zs.z;
  const bKey = pilotBetriebKey(raum, mandantId);

  // BUG-16: Vorab alle offenen Vormonate in geordneter Sperrfolge abstimmen.
  const peekInit = pruefeBetriebStreng(await leseJsonStreng(store, bKey), raum, mandantId);
  if (!peekInit.ok) {
    return ablehnen(peekInit.grund, "Pilotbudget-Datensatz nicht lesbar oder ungültig.", KUNDEN_HINWEIS_VORUEBERGEHEND);
  }
  if (peekInit.status === "fehlt" || !peekInit.betrieb) {
    return ablehnen("kein_pilot", "Kein Pilotbudget-Datensatz vorhanden.", KUNDEN_HINWEIS_VORUEBERGEHEND);
  }
  const peekInitEintrag = Object.hasOwn(peekInit.betrieb.reservierungen, reservierungId)
    && istObjekt(peekInit.betrieb.reservierungen[reservierungId])
    ? peekInit.betrieb.reservierungen[reservierungId] : null;
  let zielMonat = peekInitEintrag && typeof peekInitEintrag.monat === "string" && MONAT_RE.test(peekInitEintrag.monat)
    ? peekInitEintrag.monat : z.monat;
  for (const vm of pilotOffeneVormonate(peekInit.betrieb, zielMonat)) {
    const abgVor = await pilotBudgetAbgleichen(store, { raum, mandantId, monat: vm, jetzt: z.ms });
    if (!abgVor.ok) {
      return ablehnen(abgVor.grund || "abgleich_offen", "Abgleich eines Vormonats fehlgeschlagen.", KUNDEN_HINWEIS_VORUEBERGEHEND);
    }
  }

  // BUG-17: Bis zu 2 Wiederholungen bei `abrechnungsmonat_abweichung`.
  for (let versuch = 0; versuch < 3; versuch += 1) {
    const gKey = pilotGlobalKey(zielMonat);
    const erg = await unterRaumsperre(PILOT_KONFIG_LOCK, () =>
      unterRaumsperre(pilotGlobalLock(zielMonat), () =>
        unterRaumsperre(pilotBetriebLock(raum, mandantId), async () => {
          const bRes = pruefeBetriebStreng(await leseJsonStreng(store, bKey), raum, mandantId);
          if (!bRes.ok) {
            return ablehnen(bRes.grund, "Pilotbudget-Datensatz nicht lesbar oder ungültig.", KUNDEN_HINWEIS_VORUEBERGEHEND);
          }
          if (bRes.status === "fehlt" || !bRes.betrieb) {
            return ablehnen("kein_pilot", "Kein Pilotbudget-Datensatz vorhanden.", KUNDEN_HINWEIS_VORUEBERGEHEND);
          }
          const b = bRes.betrieb;
          if (Object.hasOwn(b.abgerechneteReservierungen, reservierungId)) {
            return ablehnen("bereits_abgerechnet", "Reservierung wurde bereits abgerechnet.", KUNDEN_HINWEIS_VORUEBERGEHEND);
          }
          if (!Object.hasOwn(b.reservierungen, reservierungId) || !istObjekt(b.reservierungen[reservierungId])) {
            return ablehnen("reservierung_unbekannt", "Offene Pilotreservierung nicht gefunden.", KUNDEN_HINWEIS_VORUEBERGEHEND);
          }
          const res = b.reservierungen[reservierungId];
          const resMonat = typeof res.monat === "string" && MONAT_RE.test(res.monat) ? res.monat : null;
          if (!resMonat || resMonat !== zielMonat) {
            return {
              ...ablehnen("abrechnungsmonat_abweichung", "Berliner Abrechnungsmonat der Reservierung stimmt nicht überein.", KUNDEN_HINWEIS_VORUEBERGEHEND),
              ...(resMonat ? { erwarteterMonat: resMonat } : {}),
            };
          }
          if (z.heute < b.pilotBeginn) {
            return ablehnen("pilot_nicht_gestartet", "Pilotzeitraum hat noch nicht begonnen.", "Ihr KI-Pilotkontingent ist noch nicht gestartet.");
          }
          if (z.heute > b.pilotEnde) {
            return ablehnen("pilot_abgelaufen", "Pilotzeitraum ist abgelaufen.", KUNDEN_HINWEIS_ABGELAUFEN);
          }

          const konfigRes = await pilotBudgetKonfigLesenStreng(store);
          if (!konfigRes.ok) {
            return ablehnen(konfigRes.grund, "Pilotbudget-Konfiguration nicht lesbar oder ungültig.", KUNDEN_HINWEIS_VORUEBERGEHEND);
          }
          const konfig = konfigRes.konfig;
          if (konfig.globalPausiert) {
            return ablehnen("global_pausiert", "Pilot-KI-Nutzung ist global pausiert.", KUNDEN_HINWEIS_VORUEBERGEHEND);
          }
          if (b.pausiert) {
            return ablehnen("pilot_pausiert", b.sperrgrund || "Pilotbudget ist pausiert.", KUNDEN_HINWEIS_PAUSIERT);
          }

          const resCredits = sicherNichtNegInt(res.credits) ? res.credits : 0;
          const resMikro = sicherNichtNegInt(res.kostenMaxMikroEuro) ? res.kostenMaxMikroEuro : 0;
          const deltaCredits = Math.max(0, credits - resCredits);
          const deltaMikro = Math.max(0, kostenMaxMikroEuro - resMikro);

          const gmRes = pruefeGlobalMonatStreng(await leseJsonStreng(store, gKey), zielMonat);
          if (!gmRes.ok) {
            return ablehnen(gmRes.grund, "Globaler Pilot-Monatsstand nicht lesbar oder ungültig.", KUNDEN_HINWEIS_VORUEBERGEHEND);
          }
          const globalMonat = gmRes.globalMonat;

          const abg = pilotAbgleichInSpeicher({
            b,
            globalMonat,
            konfig,
            raum,
            mandantId,
            monat: zielMonat,
            iso: z.iso,
          });
          if (abg.globalChanged) await store.setJSON(gKey, globalMonat);
          if (abg.betriebChanged) await store.setJSON(bKey, b);
          if (abg.storniertReserviertMikro > 0) {
            const gLedger = pruefeGesamtStreng(await leseJsonStreng(store, PILOT_GESAMT_KEY));
            if (gLedger.ok && gLedger.gesamt) {
              gLedger.gesamt.reserviertMikroEuro = Math.max(0, gLedger.gesamt.reserviertMikroEuro - abg.storniertReserviertMikro);
              gLedger.gesamt.aktualisiertAm = z.iso;
              await store.setJSON(PILOT_GESAMT_KEY, gLedger.gesamt);
            }
          }
          if (hatUngeklaerteDifferenz(b, globalMonat, zielMonat, { raum, mandantId })) {
            return ablehnen(
              "abgleich_offen",
              "Ungeklärte Buchungsdifferenz oder offener Teilabschluss im Pilotbudget.",
              KUNDEN_HINWEIS_VORUEBERGEHEND,
            );
          }

          if (deltaCredits === 0 && deltaMikro === 0) {
            return {
              ok: true,
              reservierungId,
              credits: resCredits,
              kostenMaxMikroEuro: resMikro,
              deltaCredits: 0,
              deltaMikro: 0,
              monat: zielMonat,
              warnstufeAktuell: ausschoepfungVon(b).warnstufe,
            };
          }

          if (konfig.zugewiesenePilotFinanzierungMikroEuro <= 0) {
            return ablehnen(
              "finanzierung_fehlt",
              "Keine Pilotfinanzierung zugewiesen (zugewiesenePilotFinanzierungMikroEuro = 0).",
              KUNDEN_HINWEIS_VORUEBERGEHEND,
            );
          }

          const belegtCredits = addiereSicher(b.verbrauchtCredits, b.reserviertCredits);
          const belegtMikro = addiereSicher(b.verbrauchtMikroEuro, b.reserviertMikroEuro);
          const neuCredits = belegtCredits === null ? null : addiereSicher(belegtCredits, deltaCredits);
          const neuMikro = belegtMikro === null ? null : addiereSicher(belegtMikro, deltaMikro);
          if (neuCredits === null || neuMikro === null) {
            return ablehnen("betrag_ueberlauf", "Zählerüberlauf im Pilotbudget.", KUNDEN_HINWEIS_VORUEBERGEHEND);
          }
          if (b.zugewiesenCredits === 0 || neuCredits > b.zugewiesenCredits) {
            return ablehnen("credits_erschoepft", "Individuelles Credit-Kontingent erschöpft.", KUNDEN_HINWEIS_ERSCHOEPFT);
          }
          if (b.kostenLimitMikroEuro === 0 || neuMikro > b.kostenLimitMikroEuro) {
            return ablehnen("kostenlimit_erreicht", "Individuelles internes Kostenlimit erreicht.", KUNDEN_HINWEIS_ERSCHOEPFT);
          }

          const gBelegt = addiereSicher(globalMonat.verbrauchtMikroEuro, globalMonat.reserviertMikroEuro);
          const gNeu = gBelegt === null ? null : addiereSicher(gBelegt, deltaMikro);
          if (gNeu === null || konfig.globalesMonatsLimitMikroEuro === 0 || gNeu > konfig.globalesMonatsLimitMikroEuro) {
            return ablehnen("globales_monatslimit_erreicht", "Globales monatliches Pilot-Kostenlimit erreicht.", KUNDEN_HINWEIS_VORUEBERGEHEND);
          }

          // BUG-19: O(1)-Summenledger `ki:pilot:gesamt`.
          const gesamtRes = await gesamtLedgerLesenOderAufbauen(store, bKey, b, z.iso);
          if (!gesamtRes.ok || !gesamtRes.gesamt) {
            return ablehnen(gesamtRes.grund || "betrag_ueberlauf", "Gesamtsumme der Pilotbudgets nicht berechenbar.", KUNDEN_HINWEIS_VORUEBERGEHEND);
          }
          const gesamtLedger = gesamtRes.gesamt;
          const gesamtBelegt = addiereSicher(gesamtLedger.verbrauchtMikroEuro, gesamtLedger.reserviertMikroEuro);
          const gesamtNeu = gesamtBelegt === null ? null : addiereSicher(gesamtBelegt, deltaMikro);
          if (gesamtNeu === null || konfig.gesamtBetriebsLimitMikroEuro === 0 || gesamtNeu > konfig.gesamtBetriebsLimitMikroEuro) {
            return ablehnen("gesamtlimit_erreicht", "Gesamtes Pilot-Betriebslimit erreicht.", KUNDEN_HINWEIS_VORUEBERGEHEND);
          }
          if (gesamtNeu > konfig.zugewiesenePilotFinanzierungMikroEuro) {
            return ablehnen("finanzierung_erschoepft", "Zugewiesene Pilotfinanzierung ausgeschöpft.", KUNDEN_HINWEIS_VORUEBERGEHEND);
          }

          const nextBResCr = addiereSicher(b.reserviertCredits, deltaCredits);
          const nextBResMe = addiereSicher(b.reserviertMikroEuro, deltaMikro);
          const nextResCr = addiereSicher(resCredits, deltaCredits);
          const nextResMe = addiereSicher(resMikro, deltaMikro);
          const nextGResMe = addiereSicher(globalMonat.reserviertMikroEuro, deltaMikro);
          const nextGesamtResMe = addiereSicher(gesamtLedger.reserviertMikroEuro, deltaMikro);
          if (nextBResCr === null || nextBResMe === null || nextResCr === null || nextResMe === null || nextGResMe === null || nextGesamtResMe === null) {
            return ablehnen("betrag_ueberlauf", "Zählerüberlauf im Pilotbudget.", KUNDEN_HINWEIS_VORUEBERGEHEND);
          }

          const prevGResMe = globalMonat.reserviertMikroEuro;
          const prevGesamtResMe = gesamtLedger.reserviertMikroEuro;
          const prevBuchung = istObjekt(globalMonat.buchungen) && Object.hasOwn(globalMonat.buchungen, reservierungId)
            ? klon(globalMonat.buchungen[reservierungId])
            : undefined;
          globalMonat.reserviertMikroEuro = nextGResMe;
          if (!istObjekt(globalMonat.buchungen)) globalMonat.buchungen = {};
          globalMonat.buchungen[reservierungId] = {
            ...(prevBuchung || {}),
            reservierungId,
            raum,
            mandantId,
            monat: zielMonat,
            status: "reserviert",
            reserviertMikroEuro: nextResMe,
            aktualisiertAm: z.iso,
          };
          gesamtLedger.reserviertMikroEuro = nextGesamtResMe;
          gesamtLedger.aktualisiertAm = z.iso;
          await store.setJSON(gKey, globalMonat);
          await store.setJSON(PILOT_GESAMT_KEY, gesamtLedger);

          b.reserviertCredits = nextBResCr;
          b.reserviertMikroEuro = nextBResMe;
          res.credits = nextResCr;
          res.kostenMaxMikroEuro = nextResMe;
          res.globalGesichertMikroEuro = nextResMe;
          res.skipGlobal = false;
          res.aktualisiertAm = z.iso;
          try {
            await store.setJSON(bKey, b);
          } catch (err) {
            // BUG-20: Sofortiger Rollback auf gKey und ki:pilot:gesamt unter der gehaltenen Sperre.
            try {
              globalMonat.reserviertMikroEuro = prevGResMe;
              if (prevBuchung === undefined) delete globalMonat.buchungen[reservierungId];
              else globalMonat.buchungen[reservierungId] = prevBuchung;
              await store.setJSON(gKey, globalMonat);
              gesamtLedger.reserviertMikroEuro = prevGesamtResMe;
              gesamtLedger.aktualisiertAm = z.iso;
              await store.setJSON(PILOT_GESAMT_KEY, gesamtLedger);
            } catch {
              abgleichDifferenzHinzufuegen(globalMonat, {
                reservierungId,
                raum,
                mandantId,
                monat: zielMonat,
                grund: "teilabschluss_anhebung",
                globalMikroEuro: nextResMe,
                festgestelltAm: z.iso,
              });
              try { await store.setJSON(gKey, globalMonat); } catch { /* bleibt konservativ gebucht */ }
            }
            throw err;
          }

          const konfigWarn = konfigWarnungenEinreihen(konfig, gesamtNeu, z.iso);
          if (konfigWarn.length > 0) {
            try { await store.setJSON(PILOT_KONFIG_KEY, konfig); } catch { /* nicht blockierend */ }
          }

          return {
            ok: true,
            reservierungId,
            credits: nextResCr,
            kostenMaxMikroEuro: nextResMe,
            deltaCredits,
            deltaMikro,
            monat: zielMonat,
            warnstufeAktuell: ausschoepfungVon(b).warnstufe,
          };
        }),
      ),
    );
    if (erg && erg.ok === false && erg.code === "abrechnungsmonat_abweichung"
      && typeof erg.erwarteterMonat === "string" && MONAT_RE.test(erg.erwarteterMonat)
      && erg.erwarteterMonat !== zielMonat && versuch < 2) {
      zielMonat = erg.erwarteterMonat;
      continue;
    }
    return erg;
  }
  return ablehnen("abrechnungsmonat_abweichung", "Berliner Abrechnungsmonat der Reservierung stimmt nicht überein.", KUNDEN_HINWEIS_VORUEBERGEHEND);
}

/**
 * Rechnet offene Teilabschlüsse und Buchungsdifferenzen eines Betriebs für
 * einen bestimmten Berliner Abrechnungsmonat (`YYYY-MM`) — oder ohne `monat`
 * für alle offenen Vormonate inkl. dem aktuellen Monat — idempotent ab.
 */
export async function pilotBudgetAbgleichen(store, { raum, mandantId, monat = undefined, jetzt = undefined } = /** @type {any} */ ({})) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return { ok: false, grund: "store_nicht_verfuegbar", warnungenNeu: [], offenDifferenzen: [] };
  }
  if (!schluesselTeilOk(raum) || !schluesselTeilOk(mandantId)) {
    return { ok: false, grund: "betrieb_ungueltig", warnungenNeu: [], offenDifferenzen: [] };
  }
  const zs = zeitstempelSicher(jetzt);
  if (!zs.ok) return { ok: false, grund: "zeit_ungueltig", warnungenNeu: [], offenDifferenzen: [] };
  const z = zs.z;
  const bKey = pilotBetriebKey(raum, mandantId);

  const einzelAbgleich = (zielMonat) => {
    const gKey = pilotGlobalKey(zielMonat);
    return unterRaumsperre(PILOT_KONFIG_LOCK, () =>
      unterRaumsperre(pilotGlobalLock(zielMonat), () =>
        unterRaumsperre(pilotBetriebLock(raum, mandantId), async () => {
          const konfigRes = await pilotBudgetKonfigLesenStreng(store);
          if (!konfigRes.ok) return { ok: false, grund: konfigRes.grund, warnungenNeu: [], offenDifferenzen: [] };
          const gmRes = pruefeGlobalMonatStreng(await leseJsonStreng(store, gKey), zielMonat);
          if (!gmRes.ok) return { ok: false, grund: gmRes.grund, warnungenNeu: [], offenDifferenzen: [] };
          const bRes = pruefeBetriebStreng(await leseJsonStreng(store, bKey), raum, mandantId);
          if (!bRes.ok) return { ok: false, grund: bRes.grund, warnungenNeu: [], offenDifferenzen: [] };
          if (bRes.status === "fehlt" || !bRes.betrieb) {
            return { ok: false, grund: "kein_pilot", warnungenNeu: [], offenDifferenzen: [] };
          }
          const abg = pilotAbgleichInSpeicher({
            b: bRes.betrieb,
            globalMonat: gmRes.globalMonat,
            konfig: konfigRes.konfig,
            raum,
            mandantId,
            monat: zielMonat,
            iso: z.iso,
          });
          if (abg.globalChanged) await store.setJSON(gKey, gmRes.globalMonat);
          if (abg.betriebChanged) await store.setJSON(bKey, bRes.betrieb);
          if (abg.storniertReserviertMikro > 0) {
            const gLedger = pruefeGesamtStreng(await leseJsonStreng(store, PILOT_GESAMT_KEY));
            if (gLedger.ok && gLedger.gesamt) {
              gLedger.gesamt.reserviertMikroEuro = Math.max(0, gLedger.gesamt.reserviertMikroEuro - abg.storniertReserviertMikro);
              gLedger.gesamt.aktualisiertAm = z.iso;
              await store.setJSON(PILOT_GESAMT_KEY, gLedger.gesamt);
            }
          }
          return {
            ok: true,
            monat: zielMonat,
            abgeglichen: abg.betriebChanged || abg.globalChanged,
            warnungenNeu: abg.warnungenNeu,
            offenDifferenzen: abg.offenDifferenzen,
          };
        }),
      ),
    );
  };

  if (typeof monat === "string" && MONAT_RE.test(monat)) {
    return einzelAbgleich(monat);
  }
  const peek = pruefeBetriebStreng(await leseJsonStreng(store, bKey), raum, mandantId);
  if (!peek.ok) return { ok: false, grund: peek.grund, warnungenNeu: [], offenDifferenzen: [] };
  if (peek.status === "fehlt" || !peek.betrieb) {
    return { ok: false, grund: "kein_pilot", warnungenNeu: [], offenDifferenzen: [] };
  }
  const monate = [...new Set([...pilotOffeneVormonate(peek.betrieb), z.monat])].sort();
  let abgeglichen = false;
  const warnungenNeu = [];
  const offenDifferenzen = [];
  for (const m of monate) {
    const erg = await einzelAbgleich(m);
    if (!erg.ok) return erg;
    if (erg.abgeglichen) abgeglichen = true;
    warnungenNeu.push(...erg.warnungenNeu);
    for (const d of erg.offenDifferenzen) {
      if (!offenDifferenzen.some((x) => istObjekt(x) && x.reservierungId === d.reservierungId && x.grund === d.grund && x.monat === d.monat)) {
        offenDifferenzen.push(d);
      }
    }
  }
  return { ok: true, monat: z.monat, monate, abgeglichen, warnungenNeu, offenDifferenzen };
}

/**
 * Rechnet offene Teilabschlüsse aller Pilotbetriebe über alle offenen Monate ab
 * und verifiziert das O(1)-Summenledger `ki:pilot:gesamt`.
 */
export async function pilotBudgetAlleAbgleichen(store, { jetzt = undefined } = {}) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return { ok: false, grund: "store_nicht_verfuegbar", abgeglichenAnzahl: 0, fehlerAnzahl: 0, offenDifferenzen: [] };
  }
  const zs = zeitstempelSicher(jetzt);
  if (!zs.ok) return { ok: false, grund: "zeit_ungueltig", abgeglichenAnzahl: 0, fehlerAnzahl: 0, offenDifferenzen: [] };
  const schluesselRes = await ladePilotSchluesselStreng(store);
  if (!schluesselRes.ok) {
    return { ok: false, grund: schluesselRes.grund, abgeglichenAnzahl: 0, fehlerAnzahl: 0, offenDifferenzen: [] };
  }
  let abgeglichenAnzahl = 0;
  let fehlerAnzahl = 0;
  const offenDifferenzen = [];
  for (const { raum, mandantId } of schluesselRes.schluessel) {
    const erg = await pilotBudgetAbgleichen(store, { raum, mandantId, jetzt: zs.z.ms }).catch(() => ({ ok: false }));
    if (!erg || erg.ok !== true) {
      fehlerAnzahl += 1;
      continue;
    }
    if (erg.abgeglichen) abgeglichenAnzahl += 1;
    for (const d of erg.offenDifferenzen || []) {
      if (!offenDifferenzen.some((x) => istObjekt(x) && x.reservierungId === d.reservierungId && x.grund === d.grund && x.monat === d.monat)) {
        offenDifferenzen.push(d);
      }
    }
  }
  const ver = await pilotBudgetGesamtVerifizieren(store, { jetzt: zs.z.ms }).catch(() => ({ ok: false, korrigiert: false }));
  return {
    ok: fehlerAnzahl === 0 && ver.ok === true,
    abgeglichenAnzahl,
    fehlerAnzahl,
    gesamtVerifiziert: ver.ok === true,
    gesamtKorrigiert: ver.korrigiert === true,
    offenDifferenzen,
  };
}

/**
 * Rechnet eine offene Reservierung idempotent ab (`ok`, `fehler`, `vor_transport`).
 * Unbekannte oder bereits abgerechnete `reservierungId` bewirken niemals Doppelbelastung
 * oder Doppelgutschrift. `vor_transport` berechnet strikt `0`. Bei `fehler` nach Transport
 * bleibt die konservative Reservierung erhalten, sofern kein explizit niedrigerer verifizierter
 * Betrag übergeben wurde.
 */
export async function pilotBudgetAbrechnen(store, eingabe = {}) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return { ok: false, grund: "store_nicht_verfuegbar", warnungenNeu: [] };
  }
  const {
    raum,
    mandantId,
    reservierungId,
    funktion,
    tatsaechlichCredits,
    erstatteteCredits = 0,
    tatsaechlichMikroEuro,
    bekannteKostenMikroEuro = null,
    gedecktMikroEuro = null,
    versuchAnzahl = null,
    kostenUnbekannt = undefined,
    status = "ok",
    jetzt,
  } = istObjekt(eingabe) ? eingabe : {};

  if (!schluesselTeilOk(raum) || !schluesselTeilOk(mandantId)) {
    return { ok: false, grund: "betrieb_ungueltig", warnungenNeu: [] };
  }
  if (typeof reservierungId !== "string" || !reservierungId.trim() || PROTO_SCHLUESSEL.has(reservierungId)) {
    return { ok: false, grund: "reservierung_ungueltig", warnungenNeu: [] };
  }
  if (status !== "ok" && status !== "fehler" && status !== "vor_transport") {
    return { ok: false, grund: "status_ungueltig", warnungenNeu: [] };
  }
  if (tatsaechlichCredits !== undefined && tatsaechlichCredits !== null && !sicherNichtNegInt(tatsaechlichCredits)) {
    return { ok: false, grund: "credits_ungueltig", warnungenNeu: [] };
  }
  if (!sicherNichtNegInt(erstatteteCredits)) {
    return { ok: false, grund: "credits_ungueltig", warnungenNeu: [] };
  }
  if (tatsaechlichMikroEuro !== undefined && tatsaechlichMikroEuro !== null && !sicherNichtNegInt(tatsaechlichMikroEuro)) {
    return { ok: false, grund: "kosten_ungueltig", warnungenNeu: [] };
  }
  if (bekannteKostenMikroEuro !== null && !sicherNichtNegInt(bekannteKostenMikroEuro)) {
    return { ok: false, grund: "kosten_ungueltig", warnungenNeu: [] };
  }
  if (gedecktMikroEuro !== null && !sicherNichtNegInt(gedecktMikroEuro)) {
    return { ok: false, grund: "kosten_ungueltig", warnungenNeu: [] };
  }
  if (versuchAnzahl !== null && !sicherNichtNegInt(versuchAnzahl)) {
    return { ok: false, grund: "versuch_ungueltig", warnungenNeu: [] };
  }

  const zs = zeitstempelSicher(jetzt);
  if (!zs.ok) return { ok: false, grund: "zeit_ungueltig", warnungenNeu: [] };
  const z = zs.z;
  const bKey = pilotBetriebKey(raum, mandantId);

  // Sperr-Reihenfolge bleibt strikt 1 -> 3 -> 4; ursprünglichen Berliner Abrechnungsmonat
  // sowohl in offenen Reservierungen als auch in abgerechneten Teilabschlüssen ermitteln.
  const peekRes = pruefeBetriebStreng(await leseJsonStreng(store, bKey), raum, mandantId);
  if (!peekRes.ok) {
    return { ok: false, grund: peekRes.grund, warnungenNeu: [] };
  }
  if (peekRes.status === "fehlt" || !peekRes.betrieb) {
    return { ok: false, grund: "kein_pilot", warnungenNeu: [] };
  }
  const peek = peekRes.betrieb;
  const peekOffen = Object.hasOwn(peek.reservierungen, reservierungId) && istObjekt(peek.reservierungen[reservierungId])
    ? peek.reservierungen[reservierungId] : null;
  const peekAbr = !peekOffen && Object.hasOwn(peek.abgerechneteReservierungen, reservierungId)
    && istObjekt(peek.abgerechneteReservierungen[reservierungId])
    ? peek.abgerechneteReservierungen[reservierungId] : null;
  const explizitMonat = typeof eingabe.erwarteterMonat === "string" && MONAT_RE.test(eingabe.erwarteterMonat)
    ? eingabe.erwarteterMonat : null;
  let zielMonat = explizitMonat
    || ((peekOffen && typeof peekOffen.monat === "string" && MONAT_RE.test(peekOffen.monat))
      ? peekOffen.monat
      : ((peekAbr && typeof peekAbr.monat === "string" && MONAT_RE.test(peekAbr.monat)) ? peekAbr.monat : z.monat));

  // BUG-17: Bis zu 2 Wiederholungen bei `abrechnungsmonat_abweichung`.
  for (let versuch = 0; versuch < 3; versuch += 1) {
    const gKey = pilotGlobalKey(zielMonat);
    const erg = await unterRaumsperre(PILOT_KONFIG_LOCK, () =>
      unterRaumsperre(pilotGlobalLock(zielMonat), () =>
        unterRaumsperre(pilotBetriebLock(raum, mandantId), async () => {
          const bRes = pruefeBetriebStreng(await leseJsonStreng(store, bKey), raum, mandantId);
          if (!bRes.ok) {
            return { ok: false, grund: bRes.grund, warnungenNeu: [] };
          }
          if (bRes.status === "fehlt" || !bRes.betrieb) {
            return { ok: false, grund: "kein_pilot", warnungenNeu: [] };
          }
          const b = bRes.betrieb;
          const konfigRes = await pilotBudgetKonfigLesenStreng(store);
          if (!konfigRes.ok) {
            return { ok: false, grund: konfigRes.grund, warnungenNeu: [] };
          }
          const konfig = konfigRes.konfig;
          const gmRes = pruefeGlobalMonatStreng(await leseJsonStreng(store, gKey), zielMonat);
          if (!gmRes.ok) {
            return { ok: false, grund: gmRes.grund, warnungenNeu: [] };
          }
          const globalMonat = gmRes.globalMonat;

          if (Object.hasOwn(b.abgerechneteReservierungen, reservierungId)) {
            const abr = b.abgerechneteReservierungen[reservierungId];
            if (istObjekt(abr) && typeof abr.monat === "string" && MONAT_RE.test(abr.monat) && abr.monat !== zielMonat) {
              return { ok: false, grund: "abrechnungsmonat_abweichung", erwarteterMonat: abr.monat, warnungenNeu: [] };
            }
            if (istObjekt(abr) && abr.globalAbgeglichen === false) {
              const abg = pilotAbgleichInSpeicher({
                b,
                globalMonat,
                konfig,
                raum,
                mandantId,
                monat: zielMonat,
                iso: z.iso,
              });
              if (abg.globalChanged) await store.setJSON(gKey, globalMonat);
              if (abg.betriebChanged) await store.setJSON(bKey, b);
              return {
                ok: true,
                bereitsAbgerechnet: true,
                teilabschlussFortgesetzt: true,
                freigegebenMikroEuro: 0,
                warnungenNeu: abg.warnungenNeu,
                abgleichOffen: hatUngeklaerteDifferenz(b, globalMonat, zielMonat, { raum, mandantId }),
              };
            }
            return { ok: true, bereitsAbgerechnet: true, freigegebenMikroEuro: 0, warnungenNeu: [] };
          }
          if (!Object.hasOwn(b.reservierungen, reservierungId) || !istObjekt(b.reservierungen[reservierungId])) {
            return { ok: false, bereitsAbgerechnet: false, grund: "reservierung_unbekannt", warnungenNeu: [] };
          }

          const res = b.reservierungen[reservierungId];
          const resCredits = sicherNichtNegInt(res.credits) ? res.credits : 0;
          const resMikro = sicherNichtNegInt(res.kostenMaxMikroEuro) ? res.kostenMaxMikroEuro : 0;
          const resTag = typeof res.tag === "string" && kalendertagEcht(res.tag) ? res.tag : z.heute;
          const resMonat = typeof res.monat === "string" && MONAT_RE.test(res.monat) ? res.monat : zielMonat;
          if (resMonat !== zielMonat) {
            return { ok: false, grund: "abrechnungsmonat_abweichung", erwarteterMonat: resMonat, warnungenNeu: [] };
          }
          const fnName = funktionKey(funktion || res.funktion);
          const skipGlobal = res.skipGlobal === true || (resCredits === 0 && resMikro === 0 && res.globalGesichertMikroEuro === 0);
          const buchung = istObjekt(globalMonat.buchungen) && Object.hasOwn(globalMonat.buchungen, reservierungId)
            ? globalMonat.buchungen[reservierungId] : null;
          const legacyGlobal = !skipGlobal && !buchung && res.globalGesichertMikroEuro === undefined;
          const heldGlobalMikro = istObjekt(buchung) && sicherNichtNegInt(buchung.reserviertMikroEuro)
            ? buchung.reserviertMikroEuro
            : (skipGlobal ? 0 : resMikro);
          // BUG-13: bekannteKostenMikroEuro immer in maxCoveredMikro und als Untergrenze einbeziehen.
          const bekannteFloor = bekannteKostenMikroEuro ?? 0;
          const maxCoveredMikro = Math.max(resMikro, heldGlobalMikro, gedecktMikroEuro ?? 0, bekannteFloor);

          let chargeCredits;
          let chargeMikroEuro;
          let istKostenUnbekannt;
          if (status === "vor_transport") {
            chargeCredits = 0;
            chargeMikroEuro = 0;
            istKostenUnbekannt = false;
          } else {
            chargeCredits = tatsaechlichCredits !== undefined && tatsaechlichCredits !== null
              ? tatsaechlichCredits : resCredits;
            istKostenUnbekannt = kostenUnbekannt === true
              || tatsaechlichMikroEuro === undefined
              || tatsaechlichMikroEuro === null;
            chargeMikroEuro = istKostenUnbekannt
              ? maxCoveredMikro
              : Math.max(tatsaechlichMikroEuro, bekannteFloor);
          }

          const freigegebenCredits = Math.max(0, resCredits - chargeCredits);
          const freigegebenMikroEuro = Math.max(0, resMikro - chargeMikroEuro);
          const nextVerbrCr = addiereSicher(b.verbrauchtCredits, chargeCredits);
          const nextVerbrMe = addiereSicher(b.verbrauchtMikroEuro, chargeMikroEuro);
          if (nextVerbrCr === null || nextVerbrMe === null) {
            return { ok: false, grund: "betrag_ueberlauf", warnungenNeu: [] };
          }
          const nextGlobalMe = skipGlobal ? globalMonat.verbrauchtMikroEuro : addiereSicher(globalMonat.verbrauchtMikroEuro, chargeMikroEuro);
          const nextGlobalCr = skipGlobal ? globalMonat.verbrauchtCredits : addiereSicher(globalMonat.verbrauchtCredits, chargeCredits);
          if (nextGlobalMe === null || nextGlobalCr === null) {
            return { ok: false, grund: "betrag_ueberlauf", warnungenNeu: [] };
          }

          b.reserviertCredits = Math.max(0, b.reserviertCredits - resCredits);
          b.reserviertMikroEuro = Math.max(0, b.reserviertMikroEuro - resMikro);
          b.verbrauchtCredits = nextVerbrCr;
          b.verbrauchtMikroEuro = nextVerbrMe;
          if (status === "ok") {
            b.erfolgAufrufe += 1;
            b.letzteNutzungAm = z.iso;
          } else if (status === "fehler") {
            b.fehlerAufrufe += 1;
            b.letzteNutzungAm = z.iso;
          }

          const aufrufDelta = status === "vor_transport" ? 0 : 1;
          zaehlerEintragErhoehen(b.verbrauchHeute, resTag, {
            credits: chargeCredits,
            mikroEuro: chargeMikroEuro,
            aufrufDelta,
          });
          zaehlerEintragErhoehen(b.verbrauchMonat, resMonat, {
            credits: chargeCredits,
            mikroEuro: chargeMikroEuro,
            aufrufDelta,
          });
          zaehlerEintragErhoehen(b.jeFunktion, fnName, {
            credits: chargeCredits,
            mikroEuro: chargeMikroEuro,
            aufrufDelta,
            fehlerDelta: status === "fehler" ? 1 : 0,
          });

          delete b.reservierungen[reservierungId];
          b.abgerechneteReservierungen[reservierungId] = {
            am: z.iso,
            status,
            monat: resMonat,
            credits: chargeCredits,
            mikroEuro: chargeMikroEuro,
            reserviertCredits: resCredits,
            reserviertMikroEuro: resMikro,
            freigegebenCredits,
            freigegebenMikroEuro,
            erstatteteCredits,
            bekannteKostenMikroEuro: status === "vor_transport"
              ? 0
              : (bekannteKostenMikroEuro !== null ? bekannteKostenMikroEuro : (istKostenUnbekannt ? null : chargeMikroEuro)),
            kostenUnbekannt: istKostenUnbekannt,
            ...(versuchAnzahl !== null ? { versuchAnzahl } : {}),
            globalResMikroEuro: heldGlobalMikro,
            aufrufDelta,
            skipGlobal,
            legacyGlobal,
            globalAbgeglichen: skipGlobal ? true : false,
          };
          begrenzeAbgerechnete(b.abgerechneteReservierungen);

          const ausschoepfung = ausschoepfungVon(b);
          const warnungenNeu = [];
          if (chargeCredits > 0 || chargeMikroEuro > 0) {
            warnungenNeu.push(...betriebWarnungenEinreihen(b, z.iso));
          }

          // Schritt 1: Betriebsseite mit `globalAbgeglichen: false` sichern (nie Doppelbelastung bei Abbruch).
          await store.setJSON(bKey, b);

          // Schritt 2: Globale Monatsseite & O(1)-Summenledger ohne O(N)-Full-Scan abstimmen (BUG-19).
          let abgleichOffen = hatUngeklaerteDifferenz(b, globalMonat, resMonat, { raum, mandantId });
          if (!skipGlobal) {
            const abg = pilotAbgleichInSpeicher({
              b,
              globalMonat,
              konfig,
              raum,
              mandantId,
              monat: resMonat,
              iso: z.iso,
            });
            warnungenNeu.push(...abg.warnungenNeu);
            if (abg.globalChanged) await store.setJSON(gKey, globalMonat);
            if (abg.betriebChanged) await store.setJSON(bKey, b);
            const gesamtRes = pruefeGesamtStreng(await leseJsonStreng(store, PILOT_GESAMT_KEY));
            if (gesamtRes.ok && gesamtRes.gesamt) {
              const nextGesamtRes = Math.max(0, gesamtRes.gesamt.reserviertMikroEuro - heldGlobalMikro);
              const nextGesamtVerbr = addiereSicher(gesamtRes.gesamt.verbrauchtMikroEuro, chargeMikroEuro);
              if (nextGesamtVerbr !== null) {
                gesamtRes.gesamt.reserviertMikroEuro = nextGesamtRes;
                gesamtRes.gesamt.verbrauchtMikroEuro = nextGesamtVerbr;
                gesamtRes.gesamt.aktualisiertAm = z.iso;
                await store.setJSON(PILOT_GESAMT_KEY, gesamtRes.gesamt);
                const gesamtBelegt = addiereSicher(nextGesamtVerbr, nextGesamtRes);
                if (gesamtBelegt !== null) {
                  const kw = konfigWarnungenEinreihen(konfig, gesamtBelegt, z.iso);
                  if (kw.length > 0) {
                    warnungenNeu.push(...kw);
                    try { await store.setJSON(PILOT_KONFIG_KEY, konfig); } catch { /* nicht blockierend */ }
                  }
                }
              }
            }
            abgleichOffen = hatUngeklaerteDifferenz(b, globalMonat, resMonat, { raum, mandantId });
          }

          return {
            ok: true,
            bereitsAbgerechnet: false,
            monat: resMonat,
            chargeCredits,
            chargeMikroEuro,
            freigegebenCredits,
            freigegebenMikroEuro,
            erstatteteCredits,
            kostenUnbekannt: istKostenUnbekannt,
            abgleichOffen,
            warnungenNeu,
            ausschoepfung,
          };
        }),
      ),
    );
    if (erg && erg.ok === false && erg.grund === "abrechnungsmonat_abweichung"
      && typeof erg.erwarteterMonat === "string" && MONAT_RE.test(erg.erwarteterMonat)
      && erg.erwarteterMonat !== zielMonat && versuch < 2) {
      zielMonat = erg.erwarteterMonat;
      continue;
    }
    return erg;
  }
  return { ok: false, grund: "abrechnungsmonat_abweichung", warnungenNeu: [] };
}

/**
 * BUG-21: Bereinigt verwaiste offene Reservierungen (älter als `maxAlterMs` oder
 * vor `prozessStartMs` angelegt). 0-Credit/0-Kosten-Einträge werden als
 * `vor_transport` (0) geschlossen, kostenpflichtige konservativ mit
 * `kostenUnbekannt: true` (Höchstwert bleibt belastet).
 */
export async function pilotBudgetVerwaisteReservierungenBereinigen(
  store,
  { maxAlterMs = STALE_RESERVIERUNG_DEFAULT_MS, prozessStartMs = null, raum = null, mandantId = null, jetzt = undefined } = {},
) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return { ok: false, grund: "store_nicht_verfuegbar", bereinigt: 0, fehler: 0, eintraege: [] };
  }
  if (!Number.isFinite(maxAlterMs) || maxAlterMs < 0) {
    return { ok: false, grund: "max_alter_ungueltig", bereinigt: 0, fehler: 0, eintraege: [] };
  }
  const zs = zeitstempelSicher(jetzt);
  if (!zs.ok) return { ok: false, grund: "zeit_ungueltig", bereinigt: 0, fehler: 0, eintraege: [] };
  const z = zs.z;
  let ziele = [];
  if (typeof raum === "string" && raum && typeof mandantId === "string" && mandantId) {
    if (!schluesselTeilOk(raum) || !schluesselTeilOk(mandantId)) {
      return { ok: false, grund: "betrieb_ungueltig", bereinigt: 0, fehler: 0, eintraege: [] };
    }
    ziele = [{ raum, mandantId }];
  } else {
    const schluesselRes = await ladePilotSchluesselStreng(store);
    if (!schluesselRes.ok) {
      return { ok: false, grund: schluesselRes.grund, bereinigt: 0, fehler: 0, eintraege: [] };
    }
    ziele = schluesselRes.schluessel;
  }

  let bereinigt = 0;
  let fehler = 0;
  const eintraege = [];
  for (const ziel of ziele) {
    const bRes = pruefeBetriebStreng(await leseJsonStreng(store, pilotBetriebKey(ziel.raum, ziel.mandantId)), ziel.raum, ziel.mandantId);
    if (!bRes.ok) { fehler += 1; continue; }
    if (!bRes.betrieb) continue;
    for (const [rid, res] of Object.entries(bRes.betrieb.reservierungen)) {
      if (!istObjekt(res)) continue;
      const angelegtMs = typeof res.angelegtAm === "string" ? Date.parse(res.angelegtAm) : NaN;
      const vorStart = Number.isFinite(prozessStartMs) && Number.isFinite(angelegtMs) && angelegtMs < prozessStartMs;
      const zuAlt = Number.isFinite(angelegtMs) && z.ms - angelegtMs >= maxAlterMs;
      if (!vorStart && !zuAlt) continue;
      const istGratis = res.skipGlobal === true
        || ((sicherNichtNegInt(res.credits) ? res.credits : 0) === 0
          && (sicherNichtNegInt(res.kostenMaxMikroEuro) ? res.kostenMaxMikroEuro : 0) === 0);
      const abr = await pilotBudgetAbrechnen(store, {
        raum: ziel.raum,
        mandantId: ziel.mandantId,
        reservierungId: rid,
        funktion: res.funktion,
        status: istGratis ? "vor_transport" : "fehler",
        ...(istGratis ? { tatsaechlichCredits: 0, tatsaechlichMikroEuro: 0 } : { kostenUnbekannt: true }),
        jetzt: z.ms,
      }).catch(() => ({ ok: false }));
      if (abr && abr.ok === true) {
        bereinigt += 1;
        eintraege.push({ raum: ziel.raum, mandantId: ziel.mandantId, reservierungId: rid, status: istGratis ? "vor_transport" : "fehler" });
      } else {
        fehler += 1;
      }
    }
  }
  return { ok: fehler === 0, bereinigt, fehler, eintraege };
}

/* ==========================================================================
   BETREIBERAKTIONEN & NACHBEWILLIGUNGEN
   ========================================================================== */

/**
 * Führt eine betreiberautorisierte Anpassung an einem einzelnen Pilotbudget aus.
 * Bisheriger Verbrauch und Pilotzeitraum werden niemals reduziert bzw. verlängert;
 * ein Senken des Limits unter den bisherigen Verbrauch sperrt weitere kostenpflichtige
 * Aufrufe fail-closed.
 */
export async function pilotBudgetBetreiberAktion(store, eingabe = {}) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return { ok: false, grund: "store_nicht_verfuegbar" };
  }
  const {
    raum,
    mandantId,
    aktion,
    credits,
    kostenLimitMikroEuro,
    grund,
    von,
    jetzt,
  } = istObjekt(eingabe) ? eingabe : {};

  if (!schluesselTeilOk(raum) || !schluesselTeilOk(mandantId)) {
    return { ok: false, grund: "betrieb_ungueltig" };
  }
  if (!PILOT_BETREIBER_AKTIONEN.includes(aktion)) {
    return { ok: false, grund: "aktion_ungueltig" };
  }
  if (!textPflichtOk(von, 120) || !textPflichtOk(grund, 500)) {
    return { ok: false, grund: "angaben_unvollstaendig" };
  }

  const zs = zeitstempelSicher(jetzt);
  if (!zs.ok) return { ok: false, grund: "zeit_ungueltig" };
  const z = zs.z;
  const bKey = pilotBetriebKey(raum, mandantId);

  if (aktion === "reservierung_bereinigen") {
    const erg = await pilotBudgetVerwaisteReservierungenBereinigen(store, {
      raum,
      mandantId,
      maxAlterMs: 0,
      jetzt: z.ms,
    });
    if (!erg.ok) return { ok: false, grund: erg.grund || "bereinigung_fehlgeschlagen" };
    return unterRaumsperre(pilotBetriebLock(raum, mandantId), async () => {
      const bRes = pruefeBetriebStreng(await leseJsonStreng(store, bKey), raum, mandantId);
      if (!bRes.ok || !bRes.betrieb) return { ok: false, grund: bRes.grund || "kein_pilot" };
      const b = bRes.betrieb;
      b.aenderungsHistorie.push({
        am: z.iso,
        von: von.trim(),
        aktion,
        vorher: null,
        neu: { bereinigt: erg.bereinigt },
        betrieb: `${raum}:${mandantId}`,
        begruendung: grund.trim(),
        wirksam: true,
      });
      await store.setJSON(bKey, b);
      return { ok: true, betrieb: klon(b), ausschoepfung: ausschoepfungVon(b), bereinigt: erg.bereinigt };
    });
  }

  return unterRaumsperre(pilotBetriebLock(raum, mandantId), async () => {
    const bRes = pruefeBetriebStreng(await leseJsonStreng(store, bKey), raum, mandantId);
    if (!bRes.ok) return { ok: false, grund: bRes.grund };
    if (bRes.status === "fehlt" || !bRes.betrieb) return { ok: false, grund: "kein_pilot" };
    const b = bRes.betrieb;

    const vorher = {
      zugewiesenCredits: b.zugewiesenCredits,
      kostenLimitMikroEuro: b.kostenLimitMikroEuro,
      verbrauchtCredits: b.verbrauchtCredits,
      verbrauchtMikroEuro: b.verbrauchtMikroEuro,
      pausiert: b.pausiert,
      sperrgrund: b.sperrgrund,
    };

    switch (aktion) {
      case "credits_setzen":
        if (!sicherNichtNegInt(credits)) return { ok: false, grund: "credits_ungueltig" };
        b.zugewiesenCredits = credits;
        break;
      case "credits_erhoehen": {
        if (!sicherPosInt(credits)) return { ok: false, grund: "credits_ungueltig" };
        const n = addiereSicher(b.zugewiesenCredits, credits);
        if (n === null) return { ok: false, grund: "betrag_ueberlauf" };
        b.zugewiesenCredits = n;
        break;
      }
      case "credits_reduzieren":
        if (!sicherPosInt(credits)) return { ok: false, grund: "credits_ungueltig" };
        b.zugewiesenCredits = Math.max(0, b.zugewiesenCredits - credits);
        break;
      case "kostenlimit_setzen":
        if (!sicherNichtNegInt(kostenLimitMikroEuro)) return { ok: false, grund: "kosten_ungueltig" };
        b.kostenLimitMikroEuro = kostenLimitMikroEuro;
        break;
      case "kostenlimit_erhoehen": {
        if (!sicherPosInt(kostenLimitMikroEuro)) return { ok: false, grund: "kosten_ungueltig" };
        const n = addiereSicher(b.kostenLimitMikroEuro, kostenLimitMikroEuro);
        if (n === null) return { ok: false, grund: "betrag_ueberlauf" };
        b.kostenLimitMikroEuro = n;
        break;
      }
      case "kostenlimit_reduzieren":
        if (!sicherPosInt(kostenLimitMikroEuro)) return { ok: false, grund: "kosten_ungueltig" };
        b.kostenLimitMikroEuro = Math.max(0, b.kostenLimitMikroEuro - kostenLimitMikroEuro);
        break;
      case "pausieren":
        b.pausiert = true;
        b.sperrgrund = grund.trim();
        break;
      case "freigeben":
        b.pausiert = false;
        b.sperrgrund = null;
        break;
      case "gratis_vergeben": {
        const cr = credits === undefined || credits === null ? 0 : credits;
        const me = kostenLimitMikroEuro === undefined || kostenLimitMikroEuro === null ? 0 : kostenLimitMikroEuro;
        if (!sicherNichtNegInt(cr) || !sicherNichtNegInt(me) || (cr === 0 && me === 0)) {
          return { ok: false, grund: "gratis_betrag_ungueltig" };
        }
        const nCr = addiereSicher(b.zugewiesenCredits, cr);
        const nMe = addiereSicher(b.kostenLimitMikroEuro, me);
        if (nCr === null || nMe === null) return { ok: false, grund: "betrag_ueberlauf" };
        b.zugewiesenCredits = nCr;
        b.kostenLimitMikroEuro = nMe;
        break;
      }
      default:
        return { ok: false, grund: "aktion_ungueltig" };
    }

    const neu = {
      zugewiesenCredits: b.zugewiesenCredits,
      kostenLimitMikroEuro: b.kostenLimitMikroEuro,
      verbrauchtCredits: b.verbrauchtCredits,
      verbrauchtMikroEuro: b.verbrauchtMikroEuro,
      pausiert: b.pausiert,
      sperrgrund: b.sperrgrund,
    };

    b.aenderungsHistorie.push({
      am: z.iso,
      von: von.trim(),
      aktion,
      vorher,
      neu,
      betrieb: `${raum}:${mandantId}`,
      begruendung: grund.trim(),
      wirksam: true,
    });

    // BUG-22: Bei Limitreduzierungen sofort Schwellenwarnungen (75/90/100 %) einreihen.
    const warnungenNeu = (
      aktion === "credits_setzen"
      || aktion === "credits_reduzieren"
      || aktion === "kostenlimit_setzen"
      || aktion === "kostenlimit_reduzieren"
    ) ? betriebWarnungenEinreihen(b, z.iso) : [];

    await store.setJSON(bKey, b);
    return { ok: true, betrieb: klon(b), ausschoepfung: ausschoepfungVon(b), warnungenNeu };
  });
}

/**
 * Erstellt eine kostenfreie Nachbewilligungsanfrage für einen Pilotbetrieb.
 */
export async function pilotNachbewilligungAnfragen(store, eingabe = {}) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return { ok: false, grund: "store_nicht_verfuegbar" };
  }
  const { raum, mandantId, von, begruendung, gewuenschteCredits, jetzt } = istObjekt(eingabe) ? eingabe : {};
  if (!schluesselTeilOk(raum) || !schluesselTeilOk(mandantId)) {
    return { ok: false, grund: "betrieb_ungueltig" };
  }
  if (!textPflichtOk(von, 120) || !textPflichtOk(begruendung, 1000)) {
    return { ok: false, grund: "angaben_unvollstaendig" };
  }
  let gewCredits = null;
  if (gewuenschteCredits !== undefined && gewuenschteCredits !== null) {
    if (!sicherPosInt(gewuenschteCredits)) return { ok: false, grund: "credits_ungueltig" };
    gewCredits = gewuenschteCredits;
  }

  const zs = zeitstempelSicher(jetzt);
  if (!zs.ok) return { ok: false, grund: "zeit_ungueltig" };
  const z = zs.z;
  const bKey = pilotBetriebKey(raum, mandantId);

  return unterRaumsperre(PILOT_ANFRAGEN_LOCK, () =>
    unterRaumsperre(pilotBetriebLock(raum, mandantId), async () => {
      const bRes = pruefeBetriebStreng(await leseJsonStreng(store, bKey), raum, mandantId);
      if (!bRes.ok) return { ok: false, grund: bRes.grund };
      if (bRes.status === "fehlt" || !bRes.betrieb) return { ok: false, grund: "kein_pilot" };
      const b = bRes.betrieb;

      const anfRes = await leseJsonStreng(store, PILOT_ANFRAGEN_KEY);
      if (!anfRes.ok) return { ok: false, grund: "lesefehler" };
      if (anfRes.status === "vorhanden" && !Array.isArray(anfRes.daten)) return { ok: false, grund: "daten_ungueltig" };
      const anfragen = anfRes.status === "vorhanden" ? klon(anfRes.daten) : [];

      const anfrage = {
        anfrageId: `pna_${neueId()}`,
        raum,
        mandantId,
        status: "offen",
        angefragtAm: z.iso,
        von: von.trim(),
        begruendung: begruendung.trim(),
        gewuenschteCredits: gewCredits,
        entschiedenAm: null,
        entschiedenVon: null,
        bewilligteCredits: null,
        bewilligteKostenLimitErhoehungMikroEuro: null,
        kommentarKunde: null,
        internVermerk: null,
      };

      anfragen.push(anfrage);
      b.nachbewilligungen.push(klon(anfrage));

      await store.setJSON(bKey, b);
      await store.setJSON(PILOT_ANFRAGEN_KEY, anfragen);
      return { ok: true, anfrage: klon(anfrage) };
    }),
  );
}

/**
 * Entscheidet über eine offene Nachbewilligungsanfrage (`genehmigt`, `teilgenehmigt`, `abgelehnt`).
 * Verlängert NIEMALS die 60-Tage-Pilotlaufzeit oder globale Kostenobergrenzen.
 */
export async function pilotNachbewilligungEntscheiden(store, eingabe = {}) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return { ok: false, grund: "store_nicht_verfuegbar" };
  }
  const {
    anfrageId,
    entscheidung,
    bewilligteCredits,
    bewilligteKostenLimitErhoehungMikroEuro,
    kommentarKunde = null,
    internVermerk = null,
    von,
    begruendung,
    jetzt,
  } = istObjekt(eingabe) ? eingabe : {};

  if (typeof anfrageId !== "string" || !anfrageId.trim()) {
    return { ok: false, grund: "anfrage_ungueltig" };
  }
  if (!PILOT_ANFRAGE_ENTSCHEIDUNGEN.includes(entscheidung)) {
    return { ok: false, grund: "entscheidung_ungueltig" };
  }
  if (!textPflichtOk(von, 120) || !textPflichtOk(begruendung, 500)) {
    return { ok: false, grund: "angaben_unvollstaendig" };
  }
  if (kommentarKunde !== null && kommentarKunde !== undefined && typeof kommentarKunde !== "string") {
    return { ok: false, grund: "kommentar_ungueltig" };
  }
  if (internVermerk !== null && internVermerk !== undefined && typeof internVermerk !== "string") {
    return { ok: false, grund: "vermerk_ungueltig" };
  }

  let bewCr = 0;
  let bewMe = 0;
  if (entscheidung !== "abgelehnt") {
    bewCr = bewilligteCredits === undefined || bewilligteCredits === null ? 0 : bewilligteCredits;
    bewMe = bewilligteKostenLimitErhoehungMikroEuro === undefined || bewilligteKostenLimitErhoehungMikroEuro === null
      ? 0 : bewilligteKostenLimitErhoehungMikroEuro;
    if (!sicherNichtNegInt(bewCr) || !sicherNichtNegInt(bewMe) || (bewCr === 0 && bewMe === 0)) {
      return { ok: false, grund: "bewilligung_ungueltig" };
    }
  }

  const zs = zeitstempelSicher(jetzt);
  if (!zs.ok) return { ok: false, grund: "zeit_ungueltig" };
  const z = zs.z;

  return unterRaumsperre(PILOT_ANFRAGEN_LOCK, async () => {
    const anfRes = await leseJsonStreng(store, PILOT_ANFRAGEN_KEY);
    if (!anfRes.ok) return { ok: false, grund: "lesefehler" };
    if (anfRes.status === "vorhanden" && !Array.isArray(anfRes.daten)) return { ok: false, grund: "daten_ungueltig" };
    const anfragen = anfRes.status === "vorhanden" ? klon(anfRes.daten) : [];
    const idx = anfragen.findIndex((a) => istObjekt(a) && a.anfrageId === anfrageId);
    if (idx < 0) return { ok: false, grund: "anfrage_nicht_gefunden" };
    const anfrage = anfragen[idx];
    if (anfrage.status !== "offen") return { ok: false, grund: "bereits_entschieden" };
    if (!schluesselTeilOk(anfrage.raum) || !schluesselTeilOk(anfrage.mandantId)) {
      return { ok: false, grund: "betrieb_ungueltig" };
    }

    const bKey = pilotBetriebKey(anfrage.raum, anfrage.mandantId);
    return unterRaumsperre(pilotBetriebLock(anfrage.raum, anfrage.mandantId), async () => {
      const bRes = pruefeBetriebStreng(await leseJsonStreng(store, bKey), anfrage.raum, anfrage.mandantId);
      if (!bRes.ok) return { ok: false, grund: bRes.grund };
      if (bRes.status === "fehlt" || !bRes.betrieb) return { ok: false, grund: "kein_pilot" };
      const b = bRes.betrieb;
      // BUG-20b: bKey idempotent VOR PILOT_ANFRAGEN_KEY schreiben (kein Doppel-Gutschrift bei Abbruch).
      const bSchon = b.nachbewilligungen.find((x) => istObjekt(x) && x.anfrageId === anfrageId);
      let aktualisiert;
      if (bSchon && bSchon.status !== "offen") {
        aktualisiert = klon(bSchon);
      } else {
        let vorher = null;
        let neu = null;
        if (entscheidung !== "abgelehnt") {
          const nCr = addiereSicher(b.zugewiesenCredits, bewCr);
          const nMe = addiereSicher(b.kostenLimitMikroEuro, bewMe);
          if (nCr === null || nMe === null) return { ok: false, grund: "betrag_ueberlauf" };
          vorher = {
            zugewiesenCredits: b.zugewiesenCredits,
            kostenLimitMikroEuro: b.kostenLimitMikroEuro,
          };
          b.zugewiesenCredits = nCr;
          b.kostenLimitMikroEuro = nMe;
          neu = {
            zugewiesenCredits: b.zugewiesenCredits,
            kostenLimitMikroEuro: b.kostenLimitMikroEuro,
          };
          b.aenderungsHistorie.push({
            am: z.iso,
            von: von.trim(),
            aktion: `nachbewilligung_${entscheidung}`,
            vorher,
            neu,
            betrieb: `${anfrage.raum}:${anfrage.mandantId}`,
            begruendung: begruendung.trim(),
            wirksam: true,
          });
        }

        aktualisiert = {
          ...anfrage,
          status: entscheidung,
          entschiedenAm: z.iso,
          entschiedenVon: von.trim(),
          bewilligteCredits: bewCr,
          bewilligteKostenLimitErhoehungMikroEuro: bewMe,
          kommentarKunde: kommentarKunde ? textKurz(kommentarKunde, 1000) : null,
          internVermerk: internVermerk ? textKurz(internVermerk, 1000) : null,
        };

        const bIdx = b.nachbewilligungen.findIndex((x) => istObjekt(x) && x.anfrageId === anfrageId);
        if (bIdx >= 0) b.nachbewilligungen[bIdx] = klon(aktualisiert);
        else b.nachbewilligungen.push(klon(aktualisiert));

        await store.setJSON(bKey, b);
      }

      anfragen[idx] = aktualisiert;
      await store.setJSON(PILOT_ANFRAGEN_KEY, anfragen);
      return { ok: true, anfrage: klon(aktualisiert), betrieb: klon(b) };
    });
  });
}

/* ==========================================================================
   BETREIBER-ÜBERSICHT, DETAIL, KUNDENSICHT & EXPORT
   ========================================================================== */

/**
 * Liefert die vollständige Betreiber-Übersicht über alle Pilotbudgets inkl.
 * Warnungen, Überbelegungsrechnung und linearer Monatsprognose.
 */
export async function pilotBudgetUebersicht(
  store,
  { guthabenStatus = null, raumFilter = null, mandantFilter = null, jetzt = undefined } = /** @type {any} */ ({}),
) {
  const zs = zeitstempelSicher(jetzt);
  if (!zs.ok) {
    return {
      ok: /** @type {const} */ (false),
      grund: "zeit_ungueltig",
      fehlerStatus: "zeit_ungueltig",
      lesefehlerAnzahl: 1,
      abgleichOffen: false,
      abgleichDifferenzen: [],
      monat: null,
      aktivePiloten: 0,
      abgelaufenePiloten: 0,
      gesperrteKontingente: 0,
      offeneAnfragen: null,
      creditsZugewiesenGesamt: null,
      creditsVerbrauchtGesamt: null,
      creditsRestGesamt: null,
      kostenMonatMikroEuro: null,
      kostenSeitBeginnMikroEuro: null,
      globalesMonatsLimitMikroEuro: null,
      globalesMonatsRestMikroEuro: null,
      gesamtBetriebsLimitMikroEuro: null,
      reserviertGesamtMikroEuro: null,
      reserviertMonatMikroEuro: null,
      zugesagteBudgetsGesamtMikroEuro: null,
      gesamtExpositionMikroEuro: null,
      rechnerischeUeberbelegungMikroEuro: null,
      rechnerischeUeberbelegungFinanzierungMikroEuro: null,
      prognoseMonatMikroEuro: null,
      zugewiesenePilotFinanzierungMikroEuro: null,
      finanzierungRestMikroEuro: null,
      finanzierungFehlt: null,
      guthabenStand: guthabenStatus ?? null,
      warnungenUndSperrgruende: [{ ebene: "global", code: "zeit_ungueltig", text: "Ungültiger Zeitstempel." }],
      globalPausiert: null,
      piloten: [],
    };
  }
  const z = zs.z;
  const qaModus = typeof raumFilter === "string" && raumFilter.length > 0;
  if (!store || typeof store.get !== "function") {
    return {
      ok: /** @type {const} */ (false),
      grund: "store_nicht_verfuegbar",
      fehlerStatus: "store_nicht_verfuegbar",
      lesefehlerAnzahl: 1,
      abgleichOffen: false,
      abgleichDifferenzen: [],
      monat: z.monat,
      aktivePiloten: 0,
      abgelaufenePiloten: 0,
      gesperrteKontingente: 0,
      offeneAnfragen: null,
      creditsZugewiesenGesamt: null,
      creditsVerbrauchtGesamt: null,
      creditsRestGesamt: null,
      kostenMonatMikroEuro: null,
      kostenSeitBeginnMikroEuro: null,
      globalesMonatsLimitMikroEuro: null,
      globalesMonatsRestMikroEuro: null,
      gesamtBetriebsLimitMikroEuro: null,
      reserviertGesamtMikroEuro: null,
      reserviertMonatMikroEuro: null,
      zugesagteBudgetsGesamtMikroEuro: null,
      rechnerischeUeberbelegungMikroEuro: null,
      prognoseMonatMikroEuro: null,
      zugewiesenePilotFinanzierungMikroEuro: null,
      finanzierungRestMikroEuro: null,
      finanzierungFehlt: null,
      guthabenStand: guthabenStatus ?? null,
      warnungenUndSperrgruende: [{ ebene: "global", code: "store_nicht_verfuegbar", text: "Speicher nicht verfügbar." }],
      globalPausiert: null,
      piloten: [],
    };
  }

  const konfigRes = qaModus ? { ok: true, status: "fehlt", grund: null, konfig: null } : await pilotBudgetKonfigLesenStreng(store);
  const gmRes = qaModus ? { ok: true, status: "fehlt", grund: null, globalMonat: null } : pruefeGlobalMonatStreng(await leseJsonStreng(store, pilotGlobalKey(z.monat)), z.monat);
  const anfRes = qaModus ? { ok: true, status: "fehlt", grund: null, daten: [] } : await leseJsonStreng(store, PILOT_ANFRAGEN_KEY);
  const schluesselRes = await ladePilotSchluesselStreng(store);

  /** @type {Array<{ ebene: string, code: string, text: string, raum?: string, mandantId?: string }>} */
  const warnungenUndSperrgruende = [];
  const abgleichDifferenzen = [];
  let lesefehlerAnzahl = 0;
  let fehlerStatus = null;

  if (!konfigRes.ok) {
    lesefehlerAnzahl += 1;
    fehlerStatus = fehlerStatus || konfigRes.grund;
    warnungenUndSperrgruende.push({
      ebene: "global",
      code: konfigRes.grund,
      text: "Pilotbudget-Konfiguration konnte nicht gelesen werden oder ist beschädigt (fail-closed gesperrt).",
    });
  }
  if (!gmRes.ok) {
    lesefehlerAnzahl += 1;
    fehlerStatus = fehlerStatus || gmRes.grund;
    warnungenUndSperrgruende.push({
      ebene: "global_monat",
      code: gmRes.grund,
      text: `Globaler Pilot-Monatsstand (${z.monat}) nicht lesbar oder beschädigt (fail-closed gesperrt).`,
    });
  }
  if (!anfRes.ok || (anfRes.status === "vorhanden" && !Array.isArray(anfRes.daten))) {
    lesefehlerAnzahl += 1;
    fehlerStatus = fehlerStatus || (anfRes.ok ? "anfragen_ungueltig" : "anfragen_lesefehler");
    warnungenUndSperrgruende.push({
      ebene: "global",
      code: anfRes.ok ? "anfragen_ungueltig" : "anfragen_lesefehler",
      text: "Nachbewilligungsanfragen nicht lesbar oder beschädigt.",
    });
  }
  if (!schluesselRes.ok) {
    lesefehlerAnzahl += 1;
    fehlerStatus = fehlerStatus || schluesselRes.grund;
    warnungenUndSperrgruende.push({
      ebene: "global",
      code: schluesselRes.grund,
      text: "Pilotbudget-Index nicht lesbar oder beschädigt.",
    });
  }

  const konfig = !qaModus && konfigRes.ok ? konfigRes.konfig : null;
  const globalMonat = !qaModus && gmRes.ok ? gmRes.globalMonat : null;
  if (globalMonat && Array.isArray(globalMonat.abgleichDifferenzen) && globalMonat.abgleichDifferenzen.length > 0) {
    abgleichDifferenzen.push(...klon(globalMonat.abgleichDifferenzen));
  }
  // BUG-17: Auch alle Vormonats-`ki:pilot:global:*`-Einträge auf ungelöste Differenzen prüfen.
  if (!qaModus && typeof store.list === "function") {
    try {
      const gmListe = await store.list({ prefix: PILOT_GLOBAL_PREFIX });
      if (gmListe && Array.isArray(gmListe.blobs)) {
        for (const bl of gmListe.blobs) {
          if (!bl || typeof bl.key !== "string" || !bl.key.startsWith(PILOT_GLOBAL_PREFIX)) continue;
          const m = bl.key.slice(PILOT_GLOBAL_PREFIX.length);
          if (!MONAT_RE.test(m) || m === z.monat) continue;
          const altGmRes = pruefeGlobalMonatStreng(await leseJsonStreng(store, bl.key), m);
          if (!altGmRes.ok) {
            lesefehlerAnzahl += 1;
            fehlerStatus = fehlerStatus || altGmRes.grund;
            warnungenUndSperrgruende.push({
              ebene: "global_monat",
              code: altGmRes.grund,
              text: `Globaler Pilot-Monatsstand (${m}) nicht lesbar oder beschädigt.`,
            });
            continue;
          }
          if (altGmRes.globalMonat && Array.isArray(altGmRes.globalMonat.abgleichDifferenzen)) {
            for (const d of altGmRes.globalMonat.abgleichDifferenzen) {
              const dup = abgleichDifferenzen.some((x) =>
                istObjekt(x) && x.reservierungId === d.reservierungId && x.grund === d.grund && x.monat === d.monat);
              if (!dup) abgleichDifferenzen.push(klon(d));
            }
          }
        }
      }
    } catch {
      lesefehlerAnzahl += 1;
      fehlerStatus = fehlerStatus || "global_monat_list_fehler";
    }
  }
  const anfragen = !qaModus && anfRes.ok && anfRes.status === "vorhanden" && Array.isArray(anfRes.daten)
    ? anfRes.daten.filter(istObjekt) : [];
  const offeneAnfragen = !qaModus && anfRes.ok && (anfRes.status === "fehlt" || Array.isArray(anfRes.daten))
    ? anfragen.filter((a) => a.status === "offen").length : null;

  let aktivePiloten = 0;
  let abgelaufenePiloten = 0;
  let gesperrteKontingente = 0;
  let creditsZugewiesenGesamt = 0;
  let creditsVerbrauchtGesamt = 0;
  let creditsRestGesamt = 0;
  let kostenSeitBeginnMikroEuro = 0;
  let reserviertGesamtMikroEuro = 0;
  let zugesagteBudgetsGesamtMikroEuro = 0;
  let gesamtExpositionMikroEuro = 0;

  if (konfig) {
    if (konfig.zugewiesenePilotFinanzierungMikroEuro <= 0) {
      warnungenUndSperrgruende.push({
        ebene: "global",
        code: "finanzierung_fehlt",
        text: "Keine Pilotfinanzierung zugewiesen (0 EUR). Live-Aufrufe von Pilotbetrieben sind fail-closed gesperrt.",
      });
    }
    if (konfig.globalPausiert) {
      warnungenUndSperrgruende.push({
        ebene: "global",
        code: "global_pausiert",
        text: "Pilot-KI-Nutzung ist global pausiert.",
      });
    }
  }

  if (konfig && globalMonat) {
    const gBelegt = globalMonat.verbrauchtMikroEuro + globalMonat.reserviertMikroEuro;
    const gProzent = prozentAusInteger(gBelegt, konfig.globalesMonatsLimitMikroEuro);
    if (gProzent >= 75 || konfig.globalesMonatsLimitMikroEuro === 0) {
      warnungenUndSperrgruende.push({
        ebene: "global_monat",
        code: gProzent >= 100 || konfig.globalesMonatsLimitMikroEuro === 0
          ? "globales_monatslimit_erreicht" : "globales_monatslimit_warnung",
        text: `Globales Monatslimit (${z.monat}): ${gProzent} % belegt.`,
      });
    }
  }

  const piloten = [];
  for (const { raum, mandantId } of schluesselRes.schluessel) {
    // BUG-29: QA-Ansicht liest ausschließlich den eigenen QA-Raum (keine Fremdraum-Fehler oder -Lecks).
    if (qaModus && (raum !== raumFilter || (mandantFilter instanceof Set && !mandantFilter.has(mandantId)))) {
      continue;
    }
    const bRes = pruefeBetriebStreng(await leseJsonStreng(store, pilotBetriebKey(raum, mandantId)), raum, mandantId);
    if (!bRes.ok) {
      lesefehlerAnzahl += 1;
      fehlerStatus = fehlerStatus || bRes.grund;
      warnungenUndSperrgruende.push({
        ebene: "betrieb",
        raum,
        mandantId,
        code: bRes.grund,
        text: `Pilotbudget-Datensatz (${raum}:${mandantId}) nicht lesbar oder beschädigt.`,
      });
      continue;
    }
    if (bRes.status === "fehlt" || !bRes.betrieb) continue;
    const b = bRes.betrieb;
    if (Array.isArray(b.abgleichDifferenzen) && b.abgleichDifferenzen.length > 0) {
      for (const d of b.abgleichDifferenzen) {
        const dup = abgleichDifferenzen.some((x) =>
          istObjekt(x) && x.reservierungId === d.reservierungId && x.grund === d.grund && x.monat === d.monat);
        if (!dup) abgleichDifferenzen.push(klon(d));
      }
      warnungenUndSperrgruende.push({
        ebene: "betrieb",
        raum,
        mandantId,
        code: "abgleich_offen",
        text: `Ungeklärte Buchungsdifferenz (${b.abgleichDifferenzen.length}) — weitere ungedeckte Aufrufe gesperrt.`,
      });
    }
    const a = ausschoepfungVon(b);
    const abgelaufen = kalendertagEcht(b.pilotEnde) ? z.heute > b.pilotEnde : true;
    const gestartet = kalendertagEcht(b.pilotBeginn) && z.heute >= b.pilotBeginn;
    const verbleibendeTage = verbleibendeTageBerechnen(b.pilotBeginn, b.pilotEnde, z.heute);

    if (abgelaufen) {
      abgelaufenePiloten += 1;
    } else if (gestartet && !b.pausiert) {
      aktivePiloten += 1;
    }
    if (b.pausiert || a.erschoepft || hatUngeklaerteDifferenz(b)) {
      gesperrteKontingente += 1;
    }
    const belegtBetrieb = b.verbrauchtMikroEuro + b.reserviertMikroEuro;
    if (!abgelaufen) {
      zugesagteBudgetsGesamtMikroEuro += b.kostenLimitMikroEuro;
      gesamtExpositionMikroEuro += Math.max(b.kostenLimitMikroEuro, belegtBetrieb);
    } else {
      gesamtExpositionMikroEuro += belegtBetrieb;
    }

    creditsZugewiesenGesamt += b.zugewiesenCredits;
    creditsVerbrauchtGesamt += b.verbrauchtCredits;
    creditsRestGesamt += a.restCredits;
    kostenSeitBeginnMikroEuro += b.verbrauchtMikroEuro;
    reserviertGesamtMikroEuro += b.reserviertMikroEuro;

    if (b.pausiert) {
      warnungenUndSperrgruende.push({
        ebene: "betrieb",
        raum,
        mandantId,
        code: "pilot_pausiert",
        text: b.sperrgrund || "Pilotbudget pausiert.",
      });
    }
    if (abgelaufen) {
      warnungenUndSperrgruende.push({
        ebene: "betrieb",
        raum,
        mandantId,
        code: "pilot_abgelaufen",
        text: `Pilotzeitraum beendet am ${b.pilotEnde}.`,
      });
    } else if (a.erschoepft) {
      warnungenUndSperrgruende.push({
        ebene: "betrieb",
        raum,
        mandantId,
        code: "pilot_erschoepft",
        text: `Pilotbudget erschöpft (Grund: ${a.erschoepfungsGrund}).`,
      });
    } else if (a.warnstufe >= 75) {
      warnungenUndSperrgruende.push({
        ebene: "betrieb",
        raum,
        mandantId,
        code: `warnstufe_${a.warnstufe}`,
        text: `Warnstufe ${a.warnstufe} % erreicht (${a.maxProzent} %).`,
      });
    }

    piloten.push({
      raum,
      mandantId,
      unternehmensName: b.unternehmensName,
      pilotNummer: b.pilotNummer,
      pilotBeginn: b.pilotBeginn,
      pilotEnde: b.pilotEnde,
      verbleibendeTage,
      abgelaufen,
      pausiert: b.pausiert,
      sperrgrund: b.sperrgrund,
      abgleichOffen: hatUngeklaerteDifferenz(b),
      abgleichDifferenzenAnzahl: b.abgleichDifferenzen.length,
      zugewiesenCredits: b.zugewiesenCredits,
      verbrauchtCredits: b.verbrauchtCredits,
      reserviertCredits: b.reserviertCredits,
      restCredits: a.restCredits,
      kostenLimitMikroEuro: b.kostenLimitMikroEuro,
      verbrauchtMikroEuro: b.verbrauchtMikroEuro,
      reserviertMikroEuro: b.reserviertMikroEuro,
      restMikroEuro: a.restMikroEuro,
      warnstufe: a.warnstufe,
      erschoepft: a.erschoepft,
      erschoepfungsGrund: a.erschoepfungsGrund,
      letzteNutzungAm: b.letzteNutzungAm,
    });
  }

  if (abgleichDifferenzen.length > 0 && !warnungenUndSperrgruende.some((w) => w.code === "abgleich_offen")) {
    warnungenUndSperrgruende.push({
      ebene: "global_monat",
      code: "abgleich_offen",
      text: `Ungeklärte Buchungsdifferenzen (${abgleichDifferenzen.length}) im Pilotbudget-Ledger.`,
    });
  }

  piloten.sort((x, y) => {
    const d = y.pilotBeginn.localeCompare(x.pilotBeginn);
    return d !== 0 ? d : x.raum.localeCompare(y.raum);
  });

  const gesamtBelegt = kostenSeitBeginnMikroEuro + reserviertGesamtMikroEuro;
  if (konfig) {
    const gesamtProzent = prozentAusInteger(gesamtBelegt, konfig.gesamtBetriebsLimitMikroEuro);
    if (gesamtProzent >= 75 || konfig.gesamtBetriebsLimitMikroEuro === 0) {
      warnungenUndSperrgruende.push({
        ebene: "global_gesamt",
        code: gesamtProzent >= 100 || konfig.gesamtBetriebsLimitMikroEuro === 0
          ? "gesamtlimit_erreicht" : "gesamtlimit_warnung",
        text: `Gesamt-Betriebslimit: ${gesamtProzent} % belegt.`,
      });
    }
  }

  const rechnerischeUeberbelegungMikroEuro = konfig
    ? Math.max(0, gesamtExpositionMikroEuro - konfig.gesamtBetriebsLimitMikroEuro)
    : null;
  const rechnerischeUeberbelegungFinanzierungMikroEuro = konfig
    ? Math.max(0, gesamtExpositionMikroEuro - konfig.zugewiesenePilotFinanzierungMikroEuro)
    : null;
  if (konfig && rechnerischeUeberbelegungMikroEuro > 0) {
    warnungenUndSperrgruende.push({
      ebene: "global_gesamt",
      code: "ueberbelegung_gesamtlimit",
      text: `Rechnerische Überbelegung gegenüber dem Gesamt-Betriebslimit (${rechnerischeUeberbelegungMikroEuro} Mikroeuro).`,
    });
  }
  if (konfig && rechnerischeUeberbelegungFinanzierungMikroEuro > 0) {
    warnungenUndSperrgruende.push({
      ebene: "global_finanzierung",
      code: "ueberbelegung_finanzierung",
      text: `Rechnerische Überbelegung gegenüber der zugewiesenen Pilotfinanzierung (${rechnerischeUeberbelegungFinanzierungMikroEuro} Mikroeuro).`,
    });
  }
  const tagImMonat = Math.max(1, Number(z.heute.slice(8, 10)));
  const tageGesamt = tageImKalendermonat(z.monat);
  const prognoseMonatMikroEuro = globalMonat
    ? (globalMonat.verbrauchtMikroEuro === 0
      ? 0
      : Number((BigInt(globalMonat.verbrauchtMikroEuro) * BigInt(tageGesamt)) / BigInt(tagImMonat)))
    : null;

  const ergebnis = {
    lesefehlerAnzahl,
    abgleichOffen: abgleichDifferenzen.length > 0,
    abgleichDifferenzen,
    standIso: z.iso,
    monat: z.monat,
    aktivePiloten,
    abgelaufenePiloten,
    gesperrteKontingente,
    offeneAnfragen,
    creditsZugewiesenGesamt,
    creditsVerbrauchtGesamt,
    creditsRestGesamt,
    kostenMonatMikroEuro: globalMonat ? globalMonat.verbrauchtMikroEuro : null,
    kostenSeitBeginnMikroEuro,
    globalesMonatsLimitMikroEuro: konfig ? konfig.globalesMonatsLimitMikroEuro : null,
    globalesMonatsRestMikroEuro: konfig && globalMonat
      ? Math.max(0, konfig.globalesMonatsLimitMikroEuro - globalMonat.verbrauchtMikroEuro - globalMonat.reserviertMikroEuro)
      : null,
    gesamtBetriebsLimitMikroEuro: konfig ? konfig.gesamtBetriebsLimitMikroEuro : null,
    reserviertGesamtMikroEuro,
    reserviertMonatMikroEuro: globalMonat ? globalMonat.reserviertMikroEuro : null,
    zugesagteBudgetsGesamtMikroEuro,
    gesamtExpositionMikroEuro,
    rechnerischeUeberbelegungMikroEuro,
    rechnerischeUeberbelegungFinanzierungMikroEuro,
    prognoseMonatMikroEuro,
    zugewiesenePilotFinanzierungMikroEuro: konfig ? konfig.zugewiesenePilotFinanzierungMikroEuro : null,
    finanzierungRestMikroEuro: konfig
      ? Math.max(0, konfig.zugewiesenePilotFinanzierungMikroEuro - gesamtBelegt)
      : null,
    finanzierungFehlt: konfig ? konfig.zugewiesenePilotFinanzierungMikroEuro <= 0 : null,
    guthabenStand: guthabenStatus ?? null,
    warnungenUndSperrgruende,
    globalPausiert: konfig ? konfig.globalPausiert : null,
    konfig: konfig ? {
      version: konfig.version,
      standardCredits: konfig.standardCredits,
      standardKostenLimitMikroEuro: konfig.standardKostenLimitMikroEuro,
      globalesMonatsLimitMikroEuro: konfig.globalesMonatsLimitMikroEuro,
      gesamtBetriebsLimitMikroEuro: konfig.gesamtBetriebsLimitMikroEuro,
      zugewiesenePilotFinanzierungMikroEuro: konfig.zugewiesenePilotFinanzierungMikroEuro,
      globalPausiert: konfig.globalPausiert,
      aktualisiertAm: konfig.aktualisiertAm,
      aktualisiertVon: konfig.aktualisiertVon,
    } : null,
    piloten,
  };
  if (lesefehlerAnzahl > 0) {
    return {
      ok: /** @type {const} */ (false),
      ...(fehlerStatus ? { grund: fehlerStatus, fehlerStatus } : {}),
      ...ergebnis,
    };
  }
  return {
    ok: /** @type {const} */ (true),
    ...ergebnis,
  };
}

/**
 * BUG-8: Trennt fehlende Einträge (`status: "fehlt"`, 404) strikt von Lese- oder
 * Schemafehlern (`status: "lesefehler" | "ungueltig"`, 503).
 */
export async function pilotBudgetDetailErgebnis(store, { raum, mandantId, jetzt = undefined } = /** @type {any} */ ({})) {
  if (!store || typeof store.get !== "function" || !schluesselTeilOk(raum) || !schluesselTeilOk(mandantId)) {
    return { ok: false, status: "fehler", grund: !store || typeof store.get !== "function" ? "store_nicht_verfuegbar" : "ungueltige_eingabe", detail: null };
  }
  const zs = zeitstempelSicher(jetzt);
  if (!zs.ok) return { ok: false, status: "fehler", grund: "zeit_ungueltig", detail: null };
  const z = zs.z;
  const bRes = pruefeBetriebStreng(await leseJsonStreng(store, pilotBetriebKey(raum, mandantId)), raum, mandantId);
  if (!bRes.ok) return { ok: false, status: bRes.status, grund: bRes.grund, detail: null };
  if (bRes.status === "fehlt" || !bRes.betrieb) return { ok: false, status: "fehlt", grund: "kein_pilot", detail: null };
  const b = bRes.betrieb;
  const a = ausschoepfungVon(b);
  const abgelaufen = kalendertagEcht(b.pilotEnde) ? z.heute > b.pilotEnde : true;
  const verbleibendeTage = verbleibendeTageBerechnen(b.pilotBeginn, b.pilotEnde, z.heute);
  const heuteZaehler = istObjekt(b.verbrauchHeute[z.heute])
    ? b.verbrauchHeute[z.heute] : { credits: 0, mikroEuro: 0, aufrufe: 0 };
  const monatZaehler = istObjekt(b.verbrauchMonat[z.monat])
    ? b.verbrauchMonat[z.monat] : { credits: 0, mikroEuro: 0, aufrufe: 0 };

  return {
    ok: true,
    status: "ok",
    grund: null,
    detail: {
      raum: b.raum,
      mandantId: b.mandantId,
      unternehmensName: b.unternehmensName,
      pilotNummer: b.pilotNummer,
      pilotBeginn: b.pilotBeginn,
      pilotEnde: b.pilotEnde,
      verbleibendeTage,
      abgelaufen,
      preisversion: b.preisversion,
      vertragsfassung: b.vertragsfassung,
      zugewiesenCredits: b.zugewiesenCredits,
      verbrauchtCredits: b.verbrauchtCredits,
      reserviertCredits: b.reserviertCredits,
      restCredits: a.restCredits,
      kostenLimitMikroEuro: b.kostenLimitMikroEuro,
      verbrauchtMikroEuro: b.verbrauchtMikroEuro,
      reserviertMikroEuro: b.reserviertMikroEuro,
      restMikroEuro: a.restMikroEuro,
      ausschoepfung: a,
      verbrauchHeute: heuteZaehler,
      verbrauchHeuteAlle: b.verbrauchHeute,
      verbrauchMonat: monatZaehler,
      verbrauchMonatAlle: b.verbrauchMonat,
      jeFunktion: b.jeFunktion,
      erfolgAufrufe: b.erfolgAufrufe,
      fehlerAufrufe: b.fehlerAufrufe,
      letzteNutzungAm: b.letzteNutzungAm,
      pausiert: b.pausiert,
      sperrgrund: b.sperrgrund,
      warnungenGesendet: b.warnungenGesendet,
      offeneReservierungenAnzahl: Object.keys(b.reservierungen).length,
      abgleichOffen: hatUngeklaerteDifferenz(b),
      abgleichDifferenzen: b.abgleichDifferenzen,
      nachbewilligungen: b.nachbewilligungen,
      aenderungsHistorie: b.aenderungsHistorie,
    },
  };
}

/**
 * Liefert alle Detailkennzahlen (§ 3), Nachbewilligungen und die vollständige
 * Änderungshistorie eines einzelnen Pilotbetriebs (nur für Betreibersicht).
 */
export async function pilotBudgetDetail(store, { raum, mandantId, jetzt = undefined } = /** @type {any} */ ({})) {
  const erg = await pilotBudgetDetailErgebnis(store, { raum, mandantId, jetzt });
  return erg.ok ? erg.detail : null;
}

/**
 * Strikt kundensichere Projektion eines Pilotbudgets:
 * KEINE EUR-Kosten, KEINE internen Kostenlimits, KEINE Margen, KEINE globalen
 * Budgets, KEINE fremden Betriebe, KEINE internen Vermerke.
 */
export async function pilotBudgetKundenSicht(store, { raum, mandantId, jetzt = undefined } = /** @type {any} */ ({})) {
  if (!store || typeof store.get !== "function" || !schluesselTeilOk(raum) || !schluesselTeilOk(mandantId)) {
    return { ok: false, status: "fehler", istPilot: null };
  }
  const bRes = pruefeBetriebStreng(await leseJsonStreng(store, pilotBetriebKey(raum, mandantId)), raum, mandantId);
  if (!bRes.ok) {
    return { ok: false, status: bRes.status, istPilot: null };
  }
  if (bRes.status === "fehlt" || !bRes.betrieb) return { istPilot: false };
  const konfigRes = await pilotBudgetKonfigLesenStreng(store);
  if (!konfigRes.ok) {
    return { ok: false, status: konfigRes.status, istPilot: true };
  }
  const zs = zeitstempelSicher(jetzt);
  if (!zs.ok) return { ok: false, status: "zeit_ungueltig", istPilot: true };
  return baueKundenSichtAusBetrieb(bRes.betrieb, zs.z.heute, { globalPausiert: konfigRes.konfig.globalPausiert });
}

/**
 * Exportiert Pilotbudget-Daten als JSON oder formel-neutralisiertes CSV
 * (Betreiberexport).
 */
export async function pilotBudgetExportDaten(store, { format = "json", jetzt = undefined } = /** @type {any} */ ({})) {
  if (format !== "json" && format !== "csv") {
    return { ok: /** @type {const} */ (false), grund: "format_ungueltig" };
  }
  const zs = zeitstempelSicher(jetzt);
  if (!zs.ok) return { ok: /** @type {const} */ (false), grund: "zeit_ungueltig" };
  const z = zs.z;
  const uebersicht = await pilotBudgetUebersicht(store, { jetzt: z.ms });
  if (!uebersicht.ok) return uebersicht;

  const details = [];
  for (const p of uebersicht.piloten) {
    const dRes = await pilotBudgetDetailErgebnis(store, { raum: p.raum, mandantId: p.mandantId, jetzt: z.ms });
    if (!dRes.ok) {
      if (dRes.status === "fehlt") continue;
      return { ok: /** @type {const} */ (false), grund: dRes.grund || "lesefehler" };
    }
    if (dRes.detail) details.push(dRes.detail);
  }
  const anfRes = await leseJsonStreng(store, PILOT_ANFRAGEN_KEY);
  if (!anfRes.ok) return { ok: /** @type {const} */ (false), grund: "anfragen_lesefehler" };
  if (anfRes.status === "vorhanden" && !Array.isArray(anfRes.daten)) {
    return { ok: /** @type {const} */ (false), grund: "anfragen_ungueltig" };
  }
  const anfragen = anfRes.status === "vorhanden" ? klon(anfRes.daten) : [];

  if (format === "json") {
    return {
      ok: /** @type {const} */ (true),
      format: "json",
      contentType: "application/json; charset=utf-8",
      dateiname: `ki-pilotbudget-${z.heute}.json`,
      daten: {
        standIso: z.iso,
        uebersicht,
        piloten: details,
        anfragen,
      },
    };
  }

  const spalten = [
    "raum",
    "mandantId",
    "unternehmensName",
    "pilotNummer",
    "pilotBeginn",
    "pilotEnde",
    "verbleibendeTage",
    "abgelaufen",
    "pausiert",
    "sperrgrund",
    "zugewiesenCredits",
    "verbrauchtCredits",
    "reserviertCredits",
    "restCredits",
    "kostenLimitMikroEuro",
    "verbrauchtMikroEuro",
    "reserviertMikroEuro",
    "restMikroEuro",
    "kostenLimitEuro",
    "verbrauchtEuro",
    "warnstufe",
    "erschoepft",
    "erschoepfungsGrund",
    "erfolgAufrufe",
    "fehlerAufrufe",
    "letzteNutzungAm",
  ];
  const zeilen = [spalten.map(csvZelle).join(",")];
  for (const d of details) {
    zeilen.push([
      d.raum,
      d.mandantId,
      d.unternehmensName,
      d.pilotNummer ?? "",
      d.pilotBeginn,
      d.pilotEnde,
      d.verbleibendeTage,
      d.abgelaufen,
      d.pausiert,
      d.sperrgrund ?? "",
      d.zugewiesenCredits,
      d.verbrauchtCredits,
      d.reserviertCredits,
      d.restCredits,
      d.kostenLimitMikroEuro,
      d.verbrauchtMikroEuro,
      d.reserviertMikroEuro,
      d.restMikroEuro,
      (d.kostenLimitMikroEuro / MIKRO_JE_EURO).toFixed(6),
      (d.verbrauchtMikroEuro / MIKRO_JE_EURO).toFixed(6),
      d.ausschoepfung.warnstufe,
      d.ausschoepfung.erschoepft,
      d.ausschoepfung.erschoepfungsGrund ?? "",
      d.erfolgAufrufe,
      d.fehlerAufrufe,
      d.letzteNutzungAm ?? "",
    ].map(csvZelle).join(","));
  }
  return {
    ok: /** @type {const} */ (true),
    format: "csv",
    contentType: "text/csv; charset=utf-8",
    dateiname: `ki-pilotbudget-${z.heute}.csv`,
    csv: zeilen.join("\n"),
  };
}
