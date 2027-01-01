/* ==========================================================================
   RABATTE & AKTIONEN (W62-RABATTE-AKTIONEN)

   Individuelle Rabattverwaltung pro Mandant:
     - prozentnachlass (0..100 %, Anwendungsbereich grundtarif/gesamt/paket)
     - freimonate      (Anzahl Monate ab startMonat)
     - aktionspaket    (zeitlich kostenloses Branchenpaket; verdrängt NIEMALS
                        einen berechenbaren Enterprise-Inklusivplatz!)
     - kiGuthaben      (Kontingent-Einheiten, atomarer Verbrauch, nie < 0)
     - erweiterung     (zeitlich begrenzte Zusatz-Planer / Zusatz-Standorte)

   Dazu:
     - rabatteAufPostenAnwenden(posten, aktiveKonditionen, abrechnungsMonat, optionen)
       (rein funktional, idempotent, Cent-genau, nie negativ, nie rückwirkend)
     - ablaufBenachrichtigungenPruefen(jetztIso, optionen)
       (idempotent über dedupKey = konditionId:stufe für 14, 7, 1 und 0 Tage;
        sichtbar für Betreiber & betroffenen Kunden, kein externer E-Mail-Versand)
     - vollständiges Audit-Protokoll bei Anlage, Änderung, Beendigung,
       KI-Verbrauch, KI-Nachbuchung und Ablaufprüfung.

   Zugriffsschutz:
     - Schreibend ausschließlich Betreiber (sonst 401/403).
     - Lesende Kunden-Übersicht (Leitung / Kunde) strikt auf eigenen Mandanten
       begrenzt; fremder mandantId-Parameter liefert 403.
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
import { qaBetreiberRaum, qaRaumMandanten, raeumeMitMandant, eintragPasstZuRaum, istEinzelRaum, brauchtEinzelRaumPruefung } from "../lib/qa-raum.mjs";
import { kanonischesPaket, paketBuchbar } from "../lib/paketstand.mjs";
import { basisKonditionenValidieren } from "../lib/rabatt-abrechnung.mjs";
import { preisCacheAusStoreLaden } from "../lib/preisverwaltung.mjs";
import {
  FREIMONATE_VARIANTEN,
  RABATT_ABLAUF_HINWEIS_TAGE,
  istHistorischePreisversion,
  preisversion,
  preisversionBekannt,
  preisversionImMonat,
  prozentKaskadeCent,
  rabattfaehig,
  zuCent,
} from "../lib/preise.mjs";

export { FREIMONATE_VARIANTEN, RABATT_ABLAUF_HINWEIS_TAGE };

export const RABATTE_SCHLUESSEL = "rabatte:zustand";
export const RABATTE_VERSION = 1;

export const ARTEN = Object.freeze([
  "prozentnachlass",
  "freimonate",
  "aktionspaket",
  "kiGuthaben",
  "erweiterung",
]);

export const ANWENDUNGSBEREICHE = Object.freeze(["grundtarif", "gesamt", "paket"]);
export const KOMBINATIONS_MODI = Object.freeze(["zusaetzlich", "ersetzen"]);
export const PAKET_IDS = Object.freeze([
  "sicherheit",
  "pflege",
  "klinik",
  "industrie",
  "ambulante_pflege",
  "logistik",
  "werk_objektschutz",
  "komplexe_wechselschicht",
]);
export const ABLAUF_STUFEN = Object.freeze([14, 7, 1, 0]);
export const AUDIT_MAX = 1000;
export const BENACHRICHTIGUNGEN_MAX = 2000;
export const BEGRUENDUNG_MAX = 500;
export const MANDANT_ID_MAX = 120;
export const RUMPF_MAX_BYTES = 32 * 1024;

const HISTORISCHE_RABATTFAEHIGE_ARTEN = new Set(["grundtarif", "paket", "planer", "standort"]);
const RABATT_ART_ZU_POSTEN_ART = Object.freeze({ grund: "grundtarif" });
const NIE_RABATTFAEHIGE_ARTEN = new Set([
  "intelligence",
  "creditZusatzpaket",
  "creditNachbuchung",
  "einrichtung",
  "migration",
  "services",
  "sonderposition",
]);

/**
 * Leitet die rabattfähigen Positionsarten versionsabhängig aus `preise.mjs` ab
 * (`rabatte.gilt` via `rabattfaehig`, Mapping `"grund"` -> `"grundtarif"`).
 * Ohne bekannte oder übergebene `preisversion` gilt konservativ die historische
 * Menge (`<= 2026-12-19`), damit Altverträge niemals rückwirkend zusätzlich
 * rabattiert werden.
 *
 * @param {string | null | undefined} versionId
 * @returns {Set<string>}
 */
export function rabattfaehigeArtenFuerPreisversion(versionId) {
  if (typeof versionId !== "string" || !versionId || !preisversionBekannt(versionId) || istHistorischePreisversion(versionId)) {
    return HISTORISCHE_RABATTFAEHIGE_ARTEN;
  }
  const v = preisversion(versionId);
  const quelle = Array.isArray(v.rabatte && v.rabatte.gilt) ? v.rabatte.gilt : null;
  if (!quelle) return HISTORISCHE_RABATTFAEHIGE_ARTEN;
  const arten = new Set();
  for (const art of quelle) {
    if (typeof art !== "string" || !rabattfaehig(v, art)) continue;
    const postenArt = Object.hasOwn(RABATT_ART_ZU_POSTEN_ART, art) ? RABATT_ART_ZU_POSTEN_ART[art] : art;
    if (NIE_RABATTFAEHIGE_ARTEN.has(art) || NIE_RABATTFAEHIGE_ARTEN.has(postenArt)) continue;
    arten.add(postenArt);
  }
  return arten;
}
const KUNDEN_LESEROLLEN = new Set(["leitung", "kunde"]);
const TAG_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const RAUM_SCHLUESSEL_TEIL = /^[A-Za-z0-9_.-]{1,120}$/;
const MONAT_RE = /^(\d{4})-(\d{2})$/;
const STEUERZEICHEN_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/; // eslint-disable-line no-control-regex
const TAG_MS = 86_400_000;

const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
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
  const stapel = [wert];
  while (stapel.length) {
    const x = stapel.pop();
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
const jetztIsoStandard = () => new Date().toISOString(); // zeit-ok: Serverzeitstempel für Audit und Ablaufprüfung

/** Echtes Kalenderdatum JJJJ-MM-TT. */
export function datumGueltig(s) {
  if (typeof s !== "string") return false;
  const m = TAG_RE.exec(s);
  if (!m) return false;
  const j = Number(m[1]), mo = Number(m[2]), t = Number(m[3]);
  const d = new Date(Date.UTC(j, mo - 1, t));
  return d.getUTCFullYear() === j && d.getUTCMonth() === mo - 1 && d.getUTCDate() === t;
}

/** Gültiger Abrechnungsmonat JJJJ-MM. */
export function monatGueltig(s) {
  if (typeof s !== "string") return false;
  const m = MONAT_RE.exec(s);
  if (!m) return false;
  const mo = Number(m[2]);
  return mo >= 1 && mo <= 12;
}

function monatIndex(ym) {
  const [j, m] = ym.split("-").map(Number);
  return j * 12 + (m - 1);
}

function monatEndeTag(ym) {
  const [j, m] = ym.split("-").map(Number);
  const letzter = new Date(Date.UTC(j, m, 0)).getUTCDate();
  return `${ym}-${String(letzter).padStart(2, "0")}`;
}

function textSauber(v, max) {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!t || t.length > max || STEUERZEICHEN_RE.test(t)) return null;
  return t;
}

function tageBisDatum(vonIso, bisTag) {
  const vonTag = typeof vonIso === "string"
    ? (vonIso.includes("T") && Number.isFinite(Date.parse(vonIso))
      ? betriebstag(new Date(Date.parse(vonIso)))
      : (vonIso.length >= 10 ? vonIso.slice(0, 10) : ""))
    : "";
  if (!datumGueltig(vonTag) || !datumGueltig(bisTag)) return null;
  const a = Date.UTC(Number(vonTag.slice(0, 4)), Number(vonTag.slice(5, 7)) - 1, Number(vonTag.slice(8, 10)));
  const b = Date.UTC(Number(bisTag.slice(0, 4)), Number(bisTag.slice(5, 7)) - 1, Number(bisTag.slice(8, 10)));
  return Math.round((b - a) / TAG_MS);
}

function euroZuCent(euro) {
  if (typeof euro !== "number" || !Number.isFinite(euro)) return 0;
  return Math.max(0, zuCent(euro));
}

function centZuEuro(cent) {
  return Math.round(cent) / 100;
}

function istObjekt(x) {
  return !!x && typeof x === "object" && !Array.isArray(x);
}

function hatKombinationsModusWert(k) {
  return istObjekt(k)
    && k.kombinationsModus !== undefined
    && k.kombinationsModus !== null
    && String(k.kombinationsModus).trim() !== "";
}

function istEinzelvereinbarung(k) {
  return istObjekt(k) && (k.individuell === true || hatKombinationsModusWert(k));
}

function einzelvereinbarungValidieren(k) {
  if (!KOMBINATIONS_MODI.includes(k.kombinationsModus)) {
    return `Einzelvereinbarung benötigt einen gültigen kombinationsModus (${KOMBINATIONS_MODI.join(", ")}).`;
  }
  if (!ANWENDUNGSBEREICHE.includes(k.anwendungsbereich)) {
    return `Einzelvereinbarung benötigt einen gültigen anwendungsbereich (${ANWENDUNGSBEREICHE.join(", ")}).`;
  }
  if (!datumGueltig(k.gueltigAb)) {
    return "Einzelvereinbarung benötigt ein gültiges gueltigAb-Datum (JJJJ-MM-TT).";
  }
  if (!k.gueltigBis || !datumGueltig(k.gueltigBis) || k.gueltigBis < k.gueltigAb) {
    return "Einzelvereinbarung benötigt ein gültiges gueltigBis-Datum (>= gueltigAb).";
  }
  return null;
}

function leeresDepot() {
  return { version: RABATTE_VERSION, konditionen: [], benachrichtigungen: [], audit: [] };
}

/** Normalisiert gespeicherte Struktur; erzwingt harte Invarianten. */
export function depotNormalisieren(roh) {
  if (!istObjekt(roh)) return leeresDepot();
  const konditionen = Array.isArray(roh.konditionen)
    ? roh.konditionen.filter(istObjekt).map((k) => {
      const copy = { ...k };
      if (copy.art === "prozentnachlass") {
        const hatModus = hatKombinationsModusWert(copy);
        if (copy.individuell === undefined && !hatModus) {
          copy.individuell = false;
          copy.kombinationsModus = null;
        } else if (copy.individuell === undefined && hatModus && KOMBINATIONS_MODI.includes(copy.kombinationsModus)) {
          copy.individuell = true;
        }
      }
      if (copy.art === "aktionspaket") copy["verdrängtInklusivplatz"] = false;
      if (copy.art === "kiGuthaben") {
        const kontingent = Number.isInteger(copy.kontingent) && copy.kontingent >= 0 ? copy.kontingent : 0;
        const verbraucht = Number.isInteger(copy.verbraucht) && copy.verbraucht >= 0
          ? Math.min(copy.verbraucht, kontingent)
          : 0;
        copy.kontingent = kontingent;
        copy.verbraucht = verbraucht;
        copy.verbleibend = Math.max(0, kontingent - verbraucht);
      }
      if (copy.art === "freimonate") {
        const anzahl = Number.isInteger(copy.anzahlMonate) && copy.anzahlMonate >= 0 ? copy.anzahlMonate : 0;
        const verbrauchte = Array.isArray(copy.verbrauchteMonate) ? copy.verbrauchteMonate.filter(monatGueltig) : [];
        copy.anzahlMonate = anzahl;
        copy.verbrauchteMonate = [...new Set(verbrauchte)].sort();
        copy.verbleibend = Number.isInteger(copy.verbleibend)
          ? Math.max(0, Math.min(anzahl, copy.verbleibend))
          : Math.max(0, anzahl - copy.verbrauchteMonate.length);
        copy.freimonateVariante = FREIMONATE_VARIANTEN.includes(copy.freimonateVariante)
          ? copy.freimonateVariante
          : "preisreduzierung";
      }
      return copy;
    })
    : [];
  const benachrichtigungen = Array.isArray(roh.benachrichtigungen) ? roh.benachrichtigungen.filter(istObjekt) : [];
  const audit = Array.isArray(roh.audit) ? roh.audit.filter(istObjekt) : [];
  return { version: RABATTE_VERSION, konditionen, benachrichtigungen, audit };
}

/* Serialisierte Read-Modify-Write-Kette (analog alarm-historie.mjs):
   Verhindert Rennbedingungen bei parallelem KI-Verbrauch und Konditionsänderungen. */
const ketten = new Map();
function mutexFuer() {
  /* getStore() liefert je Aufruf ein neues Wrapper-Objekt; daher nach Ablage-Wurzel serialisieren. */
  const schluessel = `centric::${process.env.CENTRIC_DATEN || "/data"}`;
  let k = ketten.get(schluessel);
  if (!k) { k = { p: Promise.resolve() }; ketten.set(schluessel, k); }
  return k;
}

export async function rabatteLesen(store = storeStandard()) {
  const roh = await store.get(RABATTE_SCHLUESSEL, { type: "json" });
  return depotNormalisieren(roh);
}

/**
 * S3-01: Liest aktive Rabattkonditionen eines Mandanten für einen Stichtag
 * (`YYYY-MM-DD`) oder Abrechnungsmonat (`YYYY-MM`) rein lesend und fail-closed.
 * Ist der Store nicht vorhanden oder `rabatte:zustand` leer (`null`/`undefined`),
 * liefert der Helper `{ ok: true, konditionen: [], quelle: "leer" }` (100 %
 * abwärtskompatibel ohne Nebeneffekte). Bei beschädigtem Bestand oder
 * Lesefehler wird fail-closed `ok: false` (Status `503`) zurückgegeben.
 *
 * @param {any} store
 * @param {string} mandantId
 * @param {string} stichtagOrMonat
 * @param {{ raum?: string|null }} [optionen]
 */
export async function aktiveRabattKonditionenFuerMandant(store, mandantId, stichtagOrMonat, { raum = null } = {}) {
  const mId = typeof mandantId === "string" ? mandantId.trim() : "";
  if (!mId) return { ok: true, konditionen: [], quelle: "ohne_mandant" };
  if (!store || typeof store.get !== "function") {
    return { ok: true, konditionen: [], quelle: "kein_store" };
  }
  const ref = typeof stichtagOrMonat === "string" ? stichtagOrMonat.trim() : "";
  const istTag = datumGueltig(ref);
  const istMonat = !istTag && monatGueltig(ref);
  if (!istTag && !istMonat) {
    return {
      ok: false,
      status: 422,
      code: "RABATT_STICHTAG_UNGUELTIG",
      fehler: "Stichtag oder Abrechnungsmonat ist ungültig.",
      konditionen: [],
    };
  }
  let roh;
  try {
    roh = await store.get(RABATTE_SCHLUESSEL, { type: "json" });
  } catch {
    return {
      ok: false,
      status: 503,
      code: "RABATTE_NICHT_LESBAR",
      fehler: "Rabattverwaltung gerade nicht verfügbar (fail-closed).",
      konditionen: [],
    };
  }
  if (roh === null || roh === undefined) {
    return { ok: true, konditionen: [], quelle: "leer" };
  }
  if (!istObjekt(roh) || (roh.konditionen !== undefined && !Array.isArray(roh.konditionen))) {
    return {
      ok: false,
      status: 503,
      code: "RABATTE_BESCHAEDIGT",
      fehler: "Rabattdatenbestand ist beschädigt (fail-closed).",
      konditionen: [],
    };
  }
  const depot = depotNormalisieren(roh);
  const raumSauber = typeof raum === "string" && raum.trim() ? raum.trim() : null;
  const aktiv = depot.konditionen.filter((k) => {
    if (!istObjekt(k) || k.status !== "aktiv") return false;
    if (k.mandantId !== mId) return false;
    if (raumSauber && typeof k.raum === "string" && k.raum.trim() && k.raum.trim() !== raumSauber) return false;
    if (istTag) {
      if (k.art === "freimonate") return konditionAktivAmTag(k, ref) && freimonatGiltImMonat(k, ref.slice(0, 7));
      return konditionAktivAmTag(k, ref);
    }
    if (k.art === "freimonate") return freimonatGiltImMonat(k, ref);
    return konditionAktivImMonat(k, ref);
  });
  return { ok: true, konditionen: aktiv, quelle: "store" };
}

export function rabatteAendern(store, fn) {
  const k = mutexFuer();
  const lauf = k.p.then(async () => {
    const depot = await rabatteLesen(store);
    const vorher = JSON.stringify(depot);
    const ergebnis = await fn(depot);
    if (depot.audit.length > AUDIT_MAX) depot.audit = depot.audit.slice(-AUDIT_MAX);
    if (depot.benachrichtigungen.length > BENACHRICHTIGUNGEN_MAX) {
      depot.benachrichtigungen = depot.benachrichtigungen.slice(-BENACHRICHTIGUNGEN_MAX);
    }
    if (JSON.stringify(depot) !== vorher) {
      await store.setJSON(RABATTE_SCHLUESSEL, depot);
    }
    return ergebnis;
  });
  k.p = lauf.then(() => {}, () => {});
  return lauf;
}

function auditAnhaengen(depot, { aktion, konditionId = null, mandantId = null, raum = null, urheber, details = {}, zeit }) {
  depot.audit.push({
    id: neueId("ra"),
    zeit: zeit || jetztIsoStandard(),
    aktion,
    konditionId,
    mandantId,
    ...(typeof raum === "string" && raum.trim() ? { raum: raum.trim() } : {}),
    urheber: urheber || "system",
    details,
  });
}

function artName(art) {
  return ({
    prozentnachlass: "Prozentnachlass",
    freimonate: "Freimonate",
    aktionspaket: "Aktionspaket",
    kiGuthaben: "KI-Guthaben",
    erweiterung: "Zeitliche Erweiterung",
  })[art] || art;
}

function konditionAktivImMonat(k, abrechnungsMonat) {
  if (!istObjekt(k) || k.status !== "aktiv") return false;
  if (!monatGueltig(abrechnungsMonat)) return false;
  const monatsStart = `${abrechnungsMonat}-01`;
  const monatsEnde = monatEndeTag(abrechnungsMonat);
  if (datumGueltig(k.gueltigAb) && k.gueltigAb > monatsEnde) return false;
  if (k.gueltigBis && datumGueltig(k.gueltigBis) && k.gueltigBis < monatsStart) return false;
  return true;
}

function konditionAktivAmTag(k, tag) {
  if (!istObjekt(k) || k.status !== "aktiv") return false;
  if (!datumGueltig(tag)) return false;
  if (datumGueltig(k.gueltigAb) && k.gueltigAb > tag) return false;
  if (k.gueltigBis && datumGueltig(k.gueltigBis) && k.gueltigBis < tag) return false;
  return true;
}

function freimonatGiltImMonat(k, abrechnungsMonat) {
  if (!istObjekt(k) || k.status !== "aktiv" || k.art !== "freimonate") return false;
  if (!monatGueltig(abrechnungsMonat) || !monatGueltig(k.startMonat)) return false;
  const anzahl = Number.isInteger(k.anzahlMonate) ? k.anzahlMonate : 0;
  if (anzahl <= 0) return false;
  const diff = monatIndex(abrechnungsMonat) - monatIndex(k.startMonat);
  if (diff < 0 || diff >= anzahl) return false;
  if (datumGueltig(k.gueltigAb) && k.gueltigAb > monatEndeTag(abrechnungsMonat)) return false;
  if (k.gueltigBis && datumGueltig(k.gueltigBis) && k.gueltigBis < `${abrechnungsMonat}-01`) return false;
  return true;
}

/**
 * Validiert Anlage oder Änderung einer Kondition.
 * Erzwingt harte Invariante `verdrängtInklusivplatz: false` für Aktionspakete.
 */
export function konditionValidieren(eingabe, { urheber = "betreiber", jetztIso = jetztIsoStandard() } = {}) {
  if (!istObjekt(eingabe)) return { ok: false, fehler: "Ungültige Eingabe (Objekt erwartet)." };
  if (hatVerbotenenSchluessel(eingabe)) {
    return { ok: false, fehler: "Unzulässiges Feld." };
  }
  const mandantId = textSauber(eingabe.mandantId, MANDANT_ID_MAX);
  if (!mandantId) return { ok: false, fehler: "Mandant-ID fehlt oder ist ungültig." };
  const art = eingabe.art;
  if (!ARTEN.includes(art)) return { ok: false, fehler: `Unbekannte Konditionsart. Erlaubt: ${ARTEN.join(", ")}.` };
  const begruendung = textSauber(eingabe.begruendung, BEGRUENDUNG_MAX);
  if (!begruendung) return { ok: false, fehler: "Eine Begründung ist Pflicht (max. 500 Zeichen)." };

  const mandantName = eingabe.mandantName !== undefined && eingabe.mandantName !== null && eingabe.mandantName !== ""
    ? textSauber(String(eingabe.mandantName), 200)
    : mandantId;
  if (!mandantName) return { ok: false, fehler: "Mandantenname ist ungültig." };

  const basisTag = typeof eingabe.gueltigAb === "string" && eingabe.gueltigAb.trim() !== ""
    ? eingabe.gueltigAb.trim()
    : (art === "freimonate" && monatGueltig(eingabe.startMonat) ? `${eingabe.startMonat}-01` : betriebstag(jetztIso));
  if (!datumGueltig(basisTag)) return { ok: false, fehler: "gueltigAb muss ein gültiges Datum (JJJJ-MM-TT) sein." };

  let gueltigBis = null;
  if (eingabe.gueltigBis !== undefined && eingabe.gueltigBis !== null && String(eingabe.gueltigBis).trim() !== "") {
    gueltigBis = String(eingabe.gueltigBis).trim();
    if (!datumGueltig(gueltigBis)) return { ok: false, fehler: "gueltigBis muss ein gültiges Datum (JJJJ-MM-TT) sein." };
    if (gueltigBis < basisTag) return { ok: false, fehler: "gueltigBis darf nicht vor gueltigAb liegen." };
  }

  const base = {
    id: neueId("rk"),
    mandantId,
    ...(typeof eingabe.raum === "string" && eingabe.raum.trim() ? { raum: eingabe.raum.trim() } : {}),
    mandantName,
    art,
    status: "aktiv",
    gueltigAb: basisTag,
    gueltigBis,
    begruendung,
    urheber: textSauber(urheber, 160) || "betreiber",
    erstelltAm: jetztIso,
    geaendertAm: jetztIso,
    beendetAm: null,
    beendetVon: null,
    beendetGrund: null,
  };

  if (art === "prozentnachlass") {
    const prozent = eingabe.prozent;
    if (typeof prozent !== "number" || !Number.isFinite(prozent) || prozent < 0 || prozent > 100) {
      return { ok: false, fehler: "Prozentnachlass muss eine Zahl zwischen 0 und 100 sein." };
    }
    const bereich = eingabe.anwendungsbereich;
    if (!ANWENDUNGSBEREICHE.includes(bereich)) {
      return { ok: false, fehler: `Anwendungsbereich muss einer von ${ANWENDUNGSBEREICHE.join(", ")} sein.` };
    }
    if (eingabe.individuell !== undefined && typeof eingabe.individuell !== "boolean") {
      return { ok: false, fehler: "individuell muss ein Wahrheitswert (true/false) sein." };
    }
    const hatModus = hatKombinationsModusWert(eingabe);
    if (eingabe.individuell === false && hatModus) {
      return { ok: false, fehler: "individuell: false widerspricht einem gesetzten kombinationsModus." };
    }
    const istIndividuell = eingabe.individuell === true || hatModus;
    let kombinationsModus = null;
    if (istIndividuell) {
      kombinationsModus = typeof eingabe.kombinationsModus === "string" ? eingabe.kombinationsModus.trim() : "";
      if (typeof eingabe.gueltigAb !== "string" || !datumGueltig(eingabe.gueltigAb.trim())) {
        return { ok: false, fehler: "Einzelvereinbarung benötigt ein gültiges gueltigAb-Datum (JJJJ-MM-TT)." };
      }
      const evFehler = einzelvereinbarungValidieren({
        kombinationsModus,
        anwendungsbereich: bereich,
        gueltigAb: eingabe.gueltigAb.trim(),
        gueltigBis,
      });
      if (evFehler) return { ok: false, fehler: evFehler };
    }
    return {
      ok: true,
      kondition: {
        ...base,
        prozent: Math.round(prozent * 100) / 100,
        anwendungsbereich: bereich,
        individuell: istIndividuell,
        kombinationsModus,
      },
    };
  }

  if (art === "freimonate") {
    const anzahl = eingabe.anzahlMonate;
    if (!Number.isInteger(anzahl) || anzahl < 1 || anzahl > 60) {
      return { ok: false, fehler: "Anzahl Freimonate muss eine ganze Zahl zwischen 1 und 60 sein." };
    }
    const startMonat = typeof eingabe.startMonat === "string" ? eingabe.startMonat.trim() : "";
    if (!monatGueltig(startMonat)) return { ok: false, fehler: "startMonat muss das Format JJJJ-MM haben." };
    if (gueltigBis && gueltigBis < `${startMonat}-01`) {
      return { ok: false, fehler: "gueltigBis darf nicht vor dem Startmonat liegen." };
    }
    const rohVariante = eingabe.freimonateVariante === undefined || eingabe.freimonateVariante === null || eingabe.freimonateVariante === ""
      ? "preisreduzierung"
      : (typeof eingabe.freimonateVariante === "string" ? eingabe.freimonateVariante.trim() : eingabe.freimonateVariante);
    if (!FREIMONATE_VARIANTEN.includes(rohVariante)) {
      return { ok: false, fehler: `freimonateVariante muss eines von ${FREIMONATE_VARIANTEN.join(", ")} sein.` };
    }
    if ((rohVariante === "preisreduzierung" && eingabe.laufzeitVerlaengert === true)
      || (rohVariante === "laufzeitverlaengerung" && eingabe.preisReduziert === true)) {
      return { ok: false, fehler: "Doppelte Vergünstigung ausgeschlossen: Preisreduzierung und Laufzeitverlängerung dürfen nicht kombiniert werden." };
    }
    const endIdx = monatIndex(startMonat) + anzahl - 1;
    const endJahr = Math.floor(endIdx / 12);
    const endMonat = (endIdx % 12) + 1;
    const endTag = monatEndeTag(`${endJahr}-${String(endMonat).padStart(2, "0")}`);
    return {
      ok: true,
      kondition: {
        ...base,
        gueltigAb: `${startMonat}-01`,
        gueltigBis: gueltigBis || endTag,
        anzahlMonate: anzahl,
        startMonat,
        freimonateVariante: rohVariante,
        verbrauchteMonate: [],
        verbleibend: anzahl,
      },
    };
  }

  if (art === "aktionspaket") {
    const rohPaketId = typeof eingabe.paketId === "string" ? eingabe.paketId.trim() : "";
    const paketId = rohPaketId && !VERBOTENE_SCHLUESSEL.has(rohPaketId) ? kanonischesPaket(rohPaketId) : "";
    if (!PAKET_IDS.includes(paketId) || !paketBuchbar(paketId)) {
      return { ok: false, fehler: `paketId muss eines von ${PAKET_IDS.join(", ")} sein.` };
    }
    if (!gueltigBis) return { ok: false, fehler: "Aktionspakete müssen zeitlich begrenzt sein (gueltigBis erforderlich)." };
    return {
      ok: true,
      kondition: {
        ...base,
        paketId,
        /* Harte Invariante: Aktionspaket verdrängt NIEMALS einen berechenbaren Enterprise-Inklusivplatz! */
        verdrängtInklusivplatz: false,
      },
    };
  }

  if (art === "kiGuthaben") {
    const kontingent = eingabe.kontingent;
    if (!Number.isInteger(kontingent) || kontingent < 1 || kontingent > 1_000_000) {
      return { ok: false, fehler: "KI-Guthaben Kontingent muss eine ganze Zahl zwischen 1 und 1.000.000 sein." };
    }
    if (!gueltigBis) return { ok: false, fehler: "KI-Guthaben muss ein Ablaufdatum (gueltigBis) haben." };
    return {
      ok: true,
      kondition: {
        ...base,
        kontingent,
        verbraucht: 0,
        verbleibend: kontingent,
      },
    };
  }

  /* art === "erweiterung" */
  const zusatzPlaner = eingabe.zusatzPlaner === undefined ? 0 : eingabe.zusatzPlaner;
  const zusatzStandorte = eingabe.zusatzStandorte === undefined ? 0 : eingabe.zusatzStandorte;
  if (!Number.isInteger(zusatzPlaner) || zusatzPlaner < 0 || zusatzPlaner > 1000) {
    return { ok: false, fehler: "zusatzPlaner muss eine ganze Zahl zwischen 0 und 1000 sein." };
  }
  if (!Number.isInteger(zusatzStandorte) || zusatzStandorte < 0 || zusatzStandorte > 1000) {
    return { ok: false, fehler: "zusatzStandorte muss eine ganze Zahl zwischen 0 und 1000 sein." };
  }
  if (zusatzPlaner === 0 && zusatzStandorte === 0) {
    return { ok: false, fehler: "Mindestens zusatzPlaner oder zusatzStandorte muss größer als 0 sein." };
  }
  if (!gueltigBis) return { ok: false, fehler: "Zeitlich begrenzte Erweiterungen erfordern gueltigBis." };
  return {
    ok: true,
    kondition: {
      ...base,
      zusatzPlaner,
      zusatzStandorte,
    },
  };
}

/**
 * Rein funktionaler, idempotenter, Cent-genauer Berechnungs-Hook.
 * - Verändert Eingaben niemals (deep clone der Positionen).
 * - Nie negativ (jede Zeile und Gesamtsumme >= 0).
 * - Nie rückwirkend auf abgeschlossene Rechnungen / Monate.
 * - Aktionspakete verdrängen niemals einen Enterprise-Inklusivplatz.
 */
export function rabatteAufPostenAnwenden(posten, aktiveKonditionen, abrechnungsMonat, optionen = {}) {
  const eingabePosten = Array.isArray(posten) ? posten : [];
  const konditionen = Array.isArray(aktiveKonditionen) ? aktiveKonditionen : [];
  const abgeschlossene = new Set(Array.isArray(optionen.abgeschlosseneMonate) ? optionen.abgeschlosseneMonate : []);
  const istAbgeschlossen = optionen.rechnungAbgeschlossen === true || abgeschlossene.has(abrechnungsMonat);
  const rabattfaehigeArten = rabattfaehigeArtenFuerPreisversion(optionen.preisversion);

  const zeilen = eingabePosten.map((p) => {
    const betragCent = euroZuCent(Number(p && p.betragEuro));
    return {
      text: typeof (p && p.text) === "string" ? p.text : "",
      art: typeof (p && p.art) === "string" ? p.art : "sonstige",
      ...(p && p.paketId ? { paketId: p.paketId } : {}),
      ...(p && p.inklusiv === true ? { inklusiv: true } : {}),
      ...(p && p.abgeschlossen === true ? { abgeschlossen: true } : {}),
      originalCent: betragCent,
      rabattCent: 0,
      restCent: betragCent,
      originalEuro: centZuEuro(betragCent),
      rabattEuro: 0,
      endbetragEuro: centZuEuro(betragCent),
      hinweise: [],
    };
  });

  const zwischensummeCent = zeilen.reduce((s, z) => s + z.originalCent, 0);

  if (istAbgeschlossen) {
    return {
      abrechnungsMonat,
      rueckwirkendGesperrt: true,
      hinweis: "Abgeschlossene Rechnung bzw. abgeschlossener Abrechnungsmonat wird nicht rückwirkend geändert.",
      posten: zeilen.map(({ originalCent: _o, rabattCent: _r, restCent: _e, ...rest }) => rest),
      zwischensummeEuro: centZuEuro(zwischensummeCent),
      rabattBetragEuro: 0,
      endsummeEuro: centZuEuro(zwischensummeCent),
      angewendet: [],
      ungueltigeKonditionen: [],
      aktionspaketeAktiv: [],
      kiGuthabenAktiv: [],
      erweiterungenAktiv: [],
    };
  }

  const angewendet = [];
  const ungueltigeKonditionen = [];
  const aktionspaketeAktiv = [];
  const kiGuthabenAktiv = [];
  const erweiterungenAktiv = [];

  /* 1. Aktionspakete: niemals Enterprise-Inklusivplatz verdrängen! */
  const aktiveAktionen = konditionen.filter((k) => k && k.art === "aktionspaket" && konditionAktivImMonat(k, abrechnungsMonat));
  const aktionsPaketMap = new Map();
  for (const k of aktiveAktionen) {
    const kanonK = typeof k.paketId === "string" ? kanonischesPaket(k.paketId) : "";
    if (kanonK && !aktionsPaketMap.has(kanonK)) aktionsPaketMap.set(kanonK, k);
    aktionspaketeAktiv.push({
      id: k.id,
      paketId: k.paketId,
      gueltigAb: k.gueltigAb,
      gueltigBis: k.gueltigBis,
      verdrängtInklusivplatz: false,
    });
  }
  for (const z of zeilen) {
    if (z.abgeschlossen || z.art !== "paket" || !z.paketId) continue;
    const kanonZ = kanonischesPaket(z.paketId);
    /* Harte Invariante: eine bereits als inklusiv markierte Enterprise-Position bleibt unberührt inklusiv. */
    if (z.inklusiv === true) {
      if (aktionsPaketMap.has(kanonZ)) {
        z.hinweise.push("Enterprise-Inklusivplatz bleibt unverdrängt; Aktionspaket belegt keinen Inklusivplatz.");
      }
      continue;
    }
    if (aktionsPaketMap.has(kanonZ) && z.restCent > 0) {
      const abzug = z.restCent;
      z.rabattCent += abzug;
      z.restCent = 0;
      z.hinweise.push(`Aktionspaket ${z.paketId} (100 % frei)`);
      const k = aktionsPaketMap.get(kanonZ);
      angewendet.push({
        konditionId: k ? k.id : null,
        art: "aktionspaket",
        paketId: z.paketId,
        abzugEuro: centZuEuro(abzug),
        verdrängtInklusivplatz: false,
      });
    }
  }

  /* 2. Freimonate (EX-02 Option C):
        - "preisreduzierung" (Standard): setzt rabattfähige wiederkehrende Positionen auf 0 Cent.
        - "laufzeitverlaengerung": regulärer Monat bleibt unverändert; 0 Cent erst bei `imVerlaengerungszeitraum: true`.
        - Widersprüchliche Varianten oder doppelte Vergünstigung werden fail-closed abgewiesen. */
  const aktiveFreimonate = konditionen.filter((k) => freimonatGiltImMonat(k, abrechnungsMonat));
  let doppelteVerguenstigungAbgelehnt = false;
  const freimonateLaufzeitverlaengerungAktiv = [];
  if (aktiveFreimonate.length > 0) {
    const fmVarianten = new Set(aktiveFreimonate.map((k) => (
      FREIMONATE_VARIANTEN.includes(k.freimonateVariante) ? k.freimonateVariante : "preisreduzierung"
    )));
    const konflikt = fmVarianten.size > 1
      || (fmVarianten.has("preisreduzierung") && optionen.laufzeitVerlaengert === true)
      || (fmVarianten.has("laufzeitverlaengerung") && optionen.bereitsPreisreduziert === true);
    if (konflikt) {
      doppelteVerguenstigungAbgelehnt = true;
      for (const fm of aktiveFreimonate) {
        ungueltigeKonditionen.push({
          konditionId: fm.id ?? null,
          grund: "Doppelte Vergünstigung ausgeschlossen: Preisreduzierung und Laufzeitverlängerung dürfen nicht kombiniert werden.",
        });
      }
    } else {
      const fm = aktiveFreimonate[0];
      const variante = FREIMONATE_VARIANTEN.includes(fm.freimonateVariante) ? fm.freimonateVariante : "preisreduzierung";
      if (variante === "laufzeitverlaengerung" && optionen.imVerlaengerungszeitraum !== true) {
        freimonateLaufzeitverlaengerungAktiv.push({
          id: fm.id,
          anzahlMonate: fm.anzahlMonate,
          startMonat: fm.startMonat,
          freimonateVariante: "laufzeitverlaengerung",
        });
      } else {
        let fmAbzug = 0;
        for (const z of zeilen) {
          if (z.abgeschlossen || !rabattfaehigeArten.has(z.art) || z.inklusiv === true || z.restCent <= 0) continue;
          fmAbzug += z.restCent;
          z.rabattCent += z.restCent;
          z.restCent = 0;
          z.hinweise.push(`Freimonat (${abrechnungsMonat})`);
        }
        if (fmAbzug > 0) {
          angewendet.push({
            konditionId: fm.id,
            art: "freimonate",
            startMonat: fm.startMonat,
            freimonateVariante: variante,
            abzugEuro: centZuEuro(fmAbzug),
          });
        }
      }
    }
  }

  /* 3. Prozentnachlässe:
        - Standardrabatte (ohne individuell: true / kombinationsModus): je Anwendungsbereich gilt der höchste (nicht kumulativ).
        - Ausdrückliche Einzelvereinbarungen:
            * "ersetzen": ersetzt Standardrabatt(e) im selben Anwendungsbereich (auch 0 % möglich).
            * "zusaetzlich": wird nach dem effektiven Basisnachlass sequenziell auf den Restbetrag in Cent gerechnet.
        - Läuft eine befristete Einzelvereinbarung ab, lebt ein noch aktiver Standardrabatt automatisch wieder auf. */
  const aktiveProzente = konditionen.filter((k) => k && k.art === "prozentnachlass"
    && konditionAktivImMonat(k, abrechnungsMonat));

  const besteStandardJeBereich = new Map();
  const besteErsetzenJeBereich = new Map();
  const zusaetzlichJeBereich = new Map();

  for (const k of aktiveProzente) {
    if (typeof k.prozent !== "number" || !Number.isFinite(k.prozent) || k.prozent < 0 || k.prozent > 100) {
      continue;
    }
    if (istEinzelvereinbarung(k)) {
      const evFehler = einzelvereinbarungValidieren(k);
      if (evFehler) {
        ungueltigeKonditionen.push({ konditionId: k.id ?? null, grund: evFehler });
        continue;
      }
      if (k.kombinationsModus === "ersetzen") {
        const alt = besteErsetzenJeBereich.get(k.anwendungsbereich);
        const zeitNeu = String(k.geaendertAm || k.erstelltAm || "");
        const zeitAlt = alt ? String(alt.geaendertAm || alt.erstelltAm || "") : "";
        const idNeu = String(k.id || "");
        const idAlt = alt ? String(alt.id || "") : "";
        if (
          !alt
          || zeitNeu > zeitAlt
          || (zeitNeu === zeitAlt && k.prozent > alt.prozent)
          || (zeitNeu === zeitAlt && k.prozent === alt.prozent && idNeu.localeCompare(idAlt) < 0)
        ) {
          besteErsetzenJeBereich.set(k.anwendungsbereich, k);
        }
      } else if (k.kombinationsModus === "zusaetzlich" && k.prozent > 0) {
        const liste = zusaetzlichJeBereich.get(k.anwendungsbereich) || [];
        liste.push(k);
        zusaetzlichJeBereich.set(k.anwendungsbereich, liste);
      }
      continue;
    }
    if (k.prozent <= 0 || !ANWENDUNGSBEREICHE.includes(k.anwendungsbereich)) continue;
    const alt = besteStandardJeBereich.get(k.anwendungsbereich);
    if (
      !alt
      || k.prozent > alt.prozent
      || (k.prozent === alt.prozent && String(k.id || "").localeCompare(String(alt.id || "")) < 0)
    ) {
      besteStandardJeBereich.set(k.anwendungsbereich, k);
    }
  }

  /* Reihenfolge: spezifische Bereiche zuerst (grundtarif, paket), danach gesamt — Cent-genau, nie negativ. */
  const zeilePasstBereich = (z, bereich) => {
    if (z.abgeschlossen || z.inklusiv === true || z.restCent <= 0) return false;
    if (bereich === "grundtarif") return z.art === "grundtarif";
    if (bereich === "paket") return z.art === "paket";
    if (bereich === "gesamt") return rabattfaehigeArten.has(z.art);
    return false;
  };
  const prozentAufBereichAnwenden = (bereich, k, hinweisText) => {
    let abzugGesamt = 0;
    for (const z of zeilen) {
      if (!zeilePasstBereich(z, bereich)) continue;
      const abzug = Math.min(z.restCent, prozentKaskadeCent(z.restCent, [k.prozent]).rabattCent);
      if (abzug <= 0) continue;
      z.rabattCent += abzug;
      z.restCent -= abzug;
      abzugGesamt += abzug;
      z.hinweise.push(hinweisText);
    }
    return abzugGesamt;
  };

  const reihenfolge = ["grundtarif", "paket", "gesamt"];
  const basisRabattierteZeilen = new Set();
  const aktivGesamtErs = besteErsetzenJeBereich.get("gesamt") || null;
  const aktivStdGesamt = aktivGesamtErs ? null : (besteStandardJeBereich.get("gesamt") || null);
  for (const bereich of reihenfolge) {
    const std = besteStandardJeBereich.get(bereich) || null;
    const ers = besteErsetzenJeBereich.get(bereich) || null;
    if (ers) {
      /* Ein "ersetzen"-Nachlass verdrängt Standardrabatte im selben Scope und cross-scope mit "gesamt"
         (nicht jedoch eine spezifischere "ersetzen"-Einzelvereinbarung in grundtarif/paket). */
      let abzugGesamt = 0;
      for (const z of zeilen) {
        if (basisRabattierteZeilen.has(z)) continue;
        if (!zeilePasstBereich(z, bereich)) continue;
        basisRabattierteZeilen.add(z);
        const abzug = Math.min(z.restCent, prozentKaskadeCent(z.restCent, [ers.prozent]).rabattCent);
        if (abzug <= 0) continue;
        z.rabattCent += abzug;
        z.restCent -= abzug;
        abzugGesamt += abzug;
        z.hinweise.push(`${ers.prozent} % Einzelvereinbarung (ersetzen, ${bereich})`);
      }
      const verdrängtTeilStd = bereich === "gesamt"
        && (besteStandardJeBereich.has("grundtarif") || besteStandardJeBereich.has("paket"));
      const ersetztStandard = Boolean(std || verdrängtTeilStd || (bereich !== "gesamt" && aktivStdGesamt));
      if (abzugGesamt > 0 || ersetztStandard) {
        angewendet.push({
          konditionId: ers.id,
          art: "prozentnachlass",
          anwendungsbereich: bereich,
          prozent: ers.prozent,
          abzugEuro: centZuEuro(abzugGesamt),
          individuell: true,
          kombinationsModus: "ersetzen",
          ersetztStandard,
          ...(std ? { ersetzteKonditionId: std.id ?? null, ersetzteProzent: std.prozent } : {}),
        });
      }
    } else if (std) {
      /* "ersetzen" auf "gesamt" verdrängt Standardrabatte in Teilbereichen; Standardrabatte kumulieren nie. */
      const ueberschriebenVonGesamt = bereich !== "gesamt"
        && (Boolean(aktivGesamtErs) || (Boolean(aktivStdGesamt) && aktivStdGesamt.prozent >= std.prozent));
      if (!ueberschriebenVonGesamt) {
        let abzugGesamt = 0;
        for (const z of zeilen) {
          if (basisRabattierteZeilen.has(z)) continue;
          if (!zeilePasstBereich(z, bereich)) continue;
          basisRabattierteZeilen.add(z);
          const abzug = Math.min(z.restCent, prozentKaskadeCent(z.restCent, [std.prozent]).rabattCent);
          if (abzug <= 0) continue;
          z.rabattCent += abzug;
          z.restCent -= abzug;
          abzugGesamt += abzug;
          z.hinweise.push(`${std.prozent} % Nachlass (${bereich})`);
        }
        if (abzugGesamt > 0) {
          angewendet.push({
            konditionId: std.id,
            art: "prozentnachlass",
            anwendungsbereich: bereich,
            prozent: std.prozent,
            abzugEuro: centZuEuro(abzugGesamt),
            individuell: false,
            kombinationsModus: null,
          });
        }
      }
    }
  }

  for (const bereich of reihenfolge) {
    const zusListe = (zusaetzlichJeBereich.get(bereich) || []).slice().sort((a, b) => {
      const zeitA = String(a.erstelltAm || "");
      const zeitB = String(b.erstelltAm || "");
      if (zeitA !== zeitB) return zeitA.localeCompare(zeitB);
      return String(a.id || "").localeCompare(String(b.id || ""));
    });
    for (const zK of zusListe) {
      const abzugGesamt = prozentAufBereichAnwenden(bereich, zK, `${zK.prozent} % Einzelvereinbarung (zusaetzlich, ${bereich})`);
      if (abzugGesamt > 0) {
        angewendet.push({
          konditionId: zK.id,
          art: "prozentnachlass",
          anwendungsbereich: bereich,
          prozent: zK.prozent,
          abzugEuro: centZuEuro(abzugGesamt),
          individuell: true,
          kombinationsModus: "zusaetzlich",
        });
      }
    }
  }

  /* 4. Begleitende aktive KI-Guthaben & zeitliche Erweiterungen ausweisen (keine direkte Euro-Änderung). */
  for (const k of konditionen) {
    if (!k || k.status !== "aktiv") continue;
    if (k.art === "kiGuthaben" && konditionAktivImMonat(k, abrechnungsMonat)) {
      const kontingent = Number.isInteger(k.kontingent) ? k.kontingent : 0;
      const verbraucht = Number.isInteger(k.verbraucht) ? k.verbraucht : 0;
      kiGuthabenAktiv.push({
        id: k.id,
        kontingent,
        verbraucht,
        verbleibend: Math.max(0, kontingent - verbraucht),
        gueltigBis: k.gueltigBis,
      });
    } else if (k.art === "erweiterung" && konditionAktivImMonat(k, abrechnungsMonat)) {
      erweiterungenAktiv.push({
        id: k.id,
        zusatzPlaner: k.zusatzPlaner || 0,
        zusatzStandorte: k.zusatzStandorte || 0,
        gueltigAb: k.gueltigAb,
        gueltigBis: k.gueltigBis,
      });
    }
  }

  const rabattCent = zeilen.reduce((s, z) => s + z.rabattCent, 0);
  const endsummeCent = Math.max(0, zwischensummeCent - rabattCent);

  return {
    abrechnungsMonat,
    rueckwirkendGesperrt: false,
    posten: zeilen.map(({ originalCent, rabattCent: _r, restCent: e, ...rest }) => ({
      ...rest,
      rabattEuro: centZuEuro(originalCent - e),
      endbetragEuro: centZuEuro(e),
    })),
    zwischensummeEuro: centZuEuro(zwischensummeCent),
    rabattBetragEuro: centZuEuro(rabattCent),
    endsummeEuro: centZuEuro(endsummeCent),
    angewendet,
    ungueltigeKonditionen,
    aktionspaketeAktiv,
    kiGuthabenAktiv,
    erweiterungenAktiv,
    ...(doppelteVerguenstigungAbgelehnt ? { doppelteVerguenstigungAbgelehnt: true } : {}),
    ...(freimonateLaufzeitverlaengerungAktiv.length ? { freimonateLaufzeitverlaengerungAktiv } : {}),
  };
}

/** Reine Berechnung neuer Ablaufbenachrichtigungen (idempotent über dedupKey = konditionId:stufe). */
export function ablaufBenachrichtigungenBerechnen(konditionen, vorhandene, jetztIso = jetztIsoStandard()) {
  const existierend = new Set(
    (Array.isArray(vorhandene) ? vorhandene : [])
      .filter((b) => b && typeof b.dedupKey === "string")
      .map((b) => b.dedupKey),
  );
  const neu = [];
  for (const k of Array.isArray(konditionen) ? konditionen : []) {
    if (!istObjekt(k) || k.status !== "aktiv" || !k.gueltigBis || !datumGueltig(k.gueltigBis)) continue;
    const tage = tageBisDatum(jetztIso, k.gueltigBis);
    if (tage === null || tage > 14) continue;
    const stufe = tage <= 0 ? 0 : tage <= 1 ? 1 : tage <= 7 ? 7 : 14;
    const dedupKey = `${k.id}:${stufe}`;
    if (existierend.has(dedupKey)) continue;
    existierend.add(dedupKey);
    const label = artName(k.art);
    const titel = stufe === 0
      ? `${label} abgelaufen`
      : stufe === 1
        ? `${label} läuft morgen ab`
        : `${label} läuft in ${tage} Tagen ab`;
    const text = stufe === 0
      ? `Die Kondition „${label}“ (${k.mandantName || k.mandantId}) ist am ${k.gueltigBis} abgelaufen.`
      : `Die Kondition „${label}“ (${k.mandantName || k.mandantId}) endet am ${k.gueltigBis} (noch ${tage} Tag${tage === 1 ? "" : "e"}).`;
    neu.push({
      id: neueId("rn"),
      dedupKey,
      konditionId: k.id,
      mandantId: k.mandantId,
      ...(typeof k.raum === "string" && k.raum.trim() ? { raum: k.raum.trim() } : {}),
      art: k.art,
      stufe,
      titel,
      text,
      gueltigBis: k.gueltigBis,
      tageVerbleibend: tage,
      empfaenger: ["betreiber", "kunde"],
      erzeugtAm: jetztIso,
    });
  }
  return neu;
}

/**
 * Prüft alle aktiven Konditionen auf bevorstehenden/erfolgten Ablauf (14, 7, 1, 0 Tage)
 * und persistiert neue Benachrichtigungen idempotent (keine externen E-Mails).
 */
export async function ablaufBenachrichtigungenPruefen(jetztIso = jetztIsoStandard(), optionen = {}) {
  const store = optionen.store || storeStandard();
  const urheber = optionen.urheber || "system";
  const filterFn = typeof optionen.filter === "function" ? optionen.filter : null;
  return rabatteAendern(store, (depot) => {
    const quelleKonditionen = filterFn ? depot.konditionen.filter(filterFn) : depot.konditionen;
    const neu = ablaufBenachrichtigungenBerechnen(quelleKonditionen, depot.benachrichtigungen, jetztIso);
    if (neu.length > 0) {
      depot.benachrichtigungen.push(...neu);
      auditAnhaengen(depot, {
        aktion: "ablauf_pruefung",
        urheber,
        zeit: jetztIso,
        details: { neuErzeugt: neu.length, schluessel: neu.map((n) => n.dedupKey) },
      });
    }
    return {
      ok: true,
      geprueftAm: jetztIso,
      neuErzeugt: neu.length,
      neueBenachrichtigungen: neu,
      gesamt: depot.benachrichtigungen.length,
    };
  });
}

/** Atomarer, fail-closed Verbrauch von KI-Guthaben (nie unter 0). */
export async function kiGuthabenVerbrauchen(store, { mandantId, raum = null, einzelRaum = false, konditionId = null, einheiten, urheber = "system", jetztIso = jetztIsoStandard() }) {
  if (!textSauber(mandantId, MANDANT_ID_MAX)) {
    return { ok: false, status: 400, fehler: "Mandant-ID fehlt oder ist ungültig." };
  }
  if (!Number.isInteger(einheiten) || einheiten <= 0) {
    return { ok: false, status: 400, fehler: "Einheiten müssen eine positive ganze Zahl sein." };
  }
  const tag = betriebstag(jetztIso);
  return rabatteAendern(store, (depot) => {
    const kandidaten = depot.konditionen.filter((k) => k.art === "kiGuthaben"
      && eintragPasstZuRaum(k, raum, mandantId, einzelRaum)
      && k.status === "aktiv"
      && konditionAktivAmTag(k, tag)
      && (!konditionId || k.id === konditionId));

    if (!kandidaten.length) {
      return { ok: false, status: 404, fehler: "Kein aktives KI-Guthaben für diesen Mandanten gefunden." };
    }
    /* Frühestes Ablaufdatum zuerst (FIFO nach gueltigBis); bei automatischer Wahl erschöpfte Kontingente überspringen. */
    kandidaten.sort((a, b) => String(a.gueltigBis || "9999-12-31").localeCompare(String(b.gueltigBis || "9999-12-31")));
    const restVon = (k) => {
      const kg = Number.isInteger(k.kontingent) ? k.kontingent : 0;
      const vb = Number.isInteger(k.verbraucht) ? k.verbraucht : 0;
      return Math.max(0, kg - vb);
    };
    const ziel = konditionId
      ? kandidaten[0]
      : (kandidaten.find((k) => restVon(k) >= einheiten) || kandidaten.find((k) => restVon(k) > 0) || kandidaten[0]);
    const kontingent = Number.isInteger(ziel.kontingent) ? ziel.kontingent : 0;
    const verbraucht = Number.isInteger(ziel.verbraucht) ? ziel.verbraucht : 0;
    const verbleibend = Math.max(0, kontingent - verbraucht);
    if (verbleibend < einheiten) {
      return {
        ok: false,
        status: 409,
        fehler: `Nicht genügend KI-Guthaben verfügbar (Rest: ${verbleibend}, angefragt: ${einheiten}).`,
        verbleibend,
        kontingent,
      };
    }
    ziel.verbraucht = verbraucht + einheiten;
    ziel.verbleibend = Math.max(0, kontingent - ziel.verbraucht);
    ziel.geaendertAm = jetztIso;
    auditAnhaengen(depot, {
      aktion: "ki_verbrauch",
      konditionId: ziel.id,
      mandantId,
      raum: ziel.raum || raum,
      urheber,
      zeit: jetztIso,
      details: { einheiten, verbrauchtNeu: ziel.verbraucht, verbleibend: ziel.verbleibend },
    });
    return {
      ok: true,
      status: 200,
      id: ziel.id,
      mandantId,
      kontingent,
      verbraucht: ziel.verbraucht,
      verbleibend: ziel.verbleibend,
    };
  });
}

function kundenKonditionBereinigen(k) {
  const basis = {
    id: k.id,
    mandantId: k.mandantId,
    art: k.art,
    status: k.status,
    gueltigAb: k.gueltigAb,
    gueltigBis: k.gueltigBis,
  };
  if (k.art === "prozentnachlass") {
    return {
      ...basis,
      prozent: k.prozent,
      anwendungsbereich: k.anwendungsbereich,
      individuell: k.individuell === true || hatKombinationsModusWert(k),
      kombinationsModus: k.kombinationsModus ?? null,
    };
  }
  if (k.art === "freimonate") {
    return {
      ...basis,
      anzahlMonate: k.anzahlMonate,
      startMonat: k.startMonat,
      verbleibend: k.verbleibend,
      freimonateVariante: FREIMONATE_VARIANTEN.includes(k.freimonateVariante) ? k.freimonateVariante : "preisreduzierung",
    };
  }
  if (k.art === "aktionspaket") return { ...basis, paketId: k.paketId, verdrängtInklusivplatz: false };
  if (k.art === "kiGuthaben") return { ...basis, kontingent: k.kontingent, verbraucht: k.verbraucht, verbleibend: k.verbleibend };
  if (k.art === "erweiterung") return { ...basis, zusatzPlaner: k.zusatzPlaner, zusatzStandorte: k.zusatzStandorte };
  return basis;
}

async function rumpfLesen(req) {
  const cl = Number(req.headers.get("content-length"));
  if (Number.isFinite(cl) && cl > RUMPF_MAX_BYTES) return { zuGross: true };
  const roh = await req.text();
  if (Buffer.byteLength(roh, "utf8") > RUMPF_MAX_BYTES) return { zuGross: true };
  if (!roh.trim()) return { daten: {} };
  try {
    const daten = JSON.parse(roh);
    if (zuTief(daten)) return { fehlerAntwort: antwort(zuTiefRumpf(), 400) };
    if (!istObjekt(daten)) return { fehler: "JSON-Objekt erwartet." };
    if (hatVerbotenenSchluessel(daten)) return { fehler: "Unzulässiger Schlüssel." };
    return { daten };
  } catch {
    return { fehler: "Ungültiges JSON." };
  }
}

async function sitzungAufloesen(req, store) {
  const s = (await arbeitssitzungLesen(req, { store })).sitzung;
  if (!s) return { fehler: antwort({ fehler: "Nicht angemeldet." }, 401) };
  if (s.rolle === "betreiber") {
    if (s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || s.support === true) {
      return { fehler: antwort({ fehler: "Keine Berechtigung." }, 403) };
    }
    if (betreiberPflicht() && s.zweifaktor !== true) {
      await sitzungBeenden(merkmalAus(req));
      return { fehler: antwort({ fehler: "Für Betreiber ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401) };
    }
    const qaRaum = qaBetreiberRaum(s);
    const qaMandanten = qaRaum ? await qaRaumMandanten(store, qaRaum) : null;
    return { sitzung: s, istBetreiber: true, mandantId: null, rolle: "betreiber", qaRaum, qaMandanten };
  }
  const tor = await sitzungsRaumTor(store, s);
  if (tor) return { fehler: tor };
  if (!sitzungsRolleBekannt(s.rolle) || s.demo === true || s.nurSicherung === true
    || s.intelligence === true || s.platzhalter === true || s.support === true) {
    return { fehler: antwort({ fehler: "Keine Berechtigung." }, 403) };
  }
  const gelesen = await bestandLesenStreng(store, s.bestand);
  const bestand = gelesen && gelesen.bestand ? gelesen.bestand : null;
  const m = bestand ? eigenerMandant(bestand, s) : null;
  if (!m) return { fehler: antwort({ fehler: "Keine Berechtigung." }, 403) };
  const rolle = wirksameRolle(s, bestand);
  if (rollenSitzungOhneFaktor(s, rolle)) {
    await sitzungBeenden(merkmalAus(req));
    return { fehler: antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401) };
  }
  if (!KUNDEN_LESEROLLEN.has(rolle) || !s.mandantId) {
    return { fehler: antwort({ fehler: "Keine Berechtigung." }, 403) };
  }
  return { sitzung: s, istBetreiber: false, mandantId: s.mandantId, raum: String(s.bestand), rolle };
}

const FRISCH = 20 * 60 * 1000;
const frisch = (s) => !!(s && s.seit && Date.now() - s.seit < FRISCH);
const neuAnmelden = () => antwort(
  { fehler: "Bitte neu anmelden.", code: "SITZUNG_NICHT_FRISCH", neuAnmelden: true },
  401,
);

function betreiberSitzungSchreibBereit(s) {
  if (s.zweifaktor !== true) {
    return antwort({
      fehler: "Diese Aktion erfordert eine Anmeldung mit zweitem Faktor und einen frischen Code aus der App.",
      zweifaktor: "einrichten",
    }, 403);
  }
  if (!frisch(s)) return neuAnmelden();
  return null;
}

async function betreiberSchreibFaktorPruefen({ store, s, k, code, aktion }) {
  const sitzungFehler = betreiberSitzungSchreibBereit(s);
  if (sitzungFehler) {
    await protokoll("zweifaktor", k, "abgewiesen", `${aktion}: Sitzung ohne zweiten Faktor oder nicht frisch`);
    return sitzungFehler;
  }
  const faktor = await betreiberFaktorFrisch({ store, k, sitzung: s, code });
  if (faktor && faktor.antwort) return faktor.antwort;
  if (!faktor || faktor.aktiv !== true) {
    await protokoll("zweifaktor", k, "abgewiesen", `${aktion}: kein zweiter Faktor eingerichtet`);
    return antwort({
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

export async function rabatteBehandeln(req, optionen = {}) {
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return antwort({ fehler: "Ungültige Anfrageadresse." }, 400);
  }
  const pfad = url.pathname;
  const store = optionen.store || storeStandard();
  const jetztIso = optionen.jetztIso || jetztIsoStandard();

  const bekanntePfade = new Set([
    "/api/rabatte",
    "/api/rabatte/beenden",
    "/api/rabatte/ki-verbrauch",
    "/api/rabatte/ablauf-pruefen",
    "/api/rabatte/vorschau",
  ]);
  if (!bekanntePfade.has(pfad)) return antwort({ fehler: "Unbekannter Pfad." }, 404);
  if (req.method !== "GET" && !herkunftErlaubt(req)) {
    return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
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

    const bz = await bremse(req.method === "GET" ? "rabatte" : "schreiben", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);

    /* ---------- GET /api/rabatte ---------- */
    if (pfad === "/api/rabatte" && req.method === "GET") {
      const angefragt = url.searchParams.get("mandantId");
      const depot = await rabatteLesen(store);

      if (!istBetreiber) {
        /* Strikte Mandanten- und Raumtrennung: Kunde darf niemals einen fremden Mandanten oder Raum abfragen! */
        if (angefragt && angefragt !== eigeneMandantId) {
          return antwort({ fehler: "Zugriff auf fremden Mandanten nicht erlaubt." }, 403);
        }
        let einzelRaum = false;
        if (brauchtEinzelRaumPruefung(depot.konditionen, eigenerRaum, eigeneMandantId)
          || brauchtEinzelRaumPruefung(depot.benachrichtigungen.filter((b) => !b.konditionId), eigenerRaum, eigeneMandantId)) {
          const raeume = await raeumeMitMandant(store, eigeneMandantId);
          einzelRaum = istEinzelRaum(store, raeume, eigenerRaum);
        }
        const konditionen = depot.konditionen
          .filter((k) => eintragPasstZuRaum(k, eigenerRaum, eigeneMandantId, einzelRaum) && k.status === "aktiv")
          .map(kundenKonditionBereinigen);
        const erlaubteKonditionIds = new Set(depot.konditionen
          .filter((k) => eintragPasstZuRaum(k, eigenerRaum, eigeneMandantId, einzelRaum))
          .map((k) => k.id));
        const benachrichtigungen = depot.benachrichtigungen
          .filter((b) => (b.konditionId ? erlaubteKonditionIds.has(b.konditionId) : eintragPasstZuRaum(b, eigenerRaum, eigeneMandantId, einzelRaum)))
          .map(({ id, konditionId, art, stufe, titel, text, gueltigBis, tageVerbleibend, erzeugtAm }) => ({
            id, konditionId, art, stufe, titel, text, gueltigBis, tageVerbleibend, erzeugtAm,
          }))
          .sort((a, b) => {
            const sa = String(a.erzeugtAm || "");
            const sb = String(b.erzeugtAm || "");
            return sa < sb ? 1 : sa > sb ? -1 : 0;
          });
        return antwort({ mandantId: eigeneMandantId, konditionen, benachrichtigungen });
      }

      if (angefragt && qaMandanten && !qaMandanten.has(angefragt)) {
        return antwort({ fehler: "Zugriff auf fremden Mandanten nicht erlaubt." }, 403);
      }
      const konditionen = depot.konditionen
        .filter((k) => eintragErlaubtQa(k) && (!angefragt || k.mandantId === angefragt));
      const benachrichtigungen = depot.benachrichtigungen
        .filter((b) => eintragErlaubtQa(b) && (!angefragt || b.mandantId === angefragt))
        .slice().sort((a, b) => {
          const sa = String(a.erzeugtAm || "");
          const sb = String(b.erzeugtAm || "");
          return sa < sb ? 1 : sa > sb ? -1 : 0;
        });
      const audit = depot.audit
        .filter((a) => (qaMandanten
          ? (eintragErlaubtQa(a) && (!angefragt || a.mandantId === angefragt))
          : (!a.mandantId || !angefragt || a.mandantId === angefragt)))
        .slice(-200).reverse();
      return antwort({ konditionen, benachrichtigungen, audit });
    }

    /* Alle schreibenden Wege (außer KI-Verbrauch für eigenen Mandanten) sind ausschließlich Betreiber! */
    if (pfad === "/api/rabatte/ki-verbrauch") {
      if (req.method !== "POST") return antwort({ fehler: "Methode nicht erlaubt." }, 405);
      if (s.demo === true) return antwort({ fehler: "In der Demo nicht möglich." }, 403);
      if (istBetreiber) {
        const bereit = betreiberSitzungSchreibBereit(s);
        if (bereit) return bereit;
      }
      const r = await rumpfLesen(req);
      if (r.fehlerAntwort) return r.fehlerAntwort;
      if (r.zuGross) return antwort({ fehler: "Anfrage zu groß." }, 413);
      if (r.fehler) return antwort({ fehler: r.fehler }, 400);
      const zielMandant = istBetreiber ? r.daten.mandantId : eigeneMandantId;
      if (!istBetreiber && r.daten.mandantId && r.daten.mandantId !== eigeneMandantId) {
        return antwort({ fehler: "Zugriff auf fremden Mandanten nicht erlaubt." }, 403);
      }
      if (istBetreiber && qaMandanten && (!zielMandant || !qaMandanten.has(zielMandant))) {
        return antwort({ fehler: "Zugriff auf fremden Mandanten nicht erlaubt." }, 403);
      }
      if (istBetreiber) {
        if (!textSauber(zielMandant, MANDANT_ID_MAX)) {
          return antwort({ fehler: "Mandant-ID fehlt oder ist ungültig." }, 400);
        }
        if (!Number.isInteger(r.daten.einheiten) || r.daten.einheiten <= 0) {
          return antwort({ fehler: "Einheiten müssen eine positive ganze Zahl sein." }, 400);
        }
        const faktorFehler = await betreiberSchreibFaktorPruefen({
          store, s, k: kennungPerson(s), code: r.daten.zweifaktor, aktion: "Rabatte KI-Verbrauch",
        });
        if (faktorFehler) return faktorFehler;
      }
      let verbrauchRaum = istBetreiber ? (qaRaum || null) : eigenerRaum;
      if (istBetreiber && typeof r.daten.raum === "string" && r.daten.raum.trim()) {
        if (qaRaum && r.daten.raum.trim() !== qaRaum) {
          return antwort({ fehler: "Zugriff auf fremden Datenraum nicht erlaubt." }, 403);
        }
        verbrauchRaum = r.daten.raum.trim();
      }
      let einzelRaum = false;
      if (verbrauchRaum) {
        const depotVerbrauch = await rabatteLesen(store);
        if (brauchtEinzelRaumPruefung(depotVerbrauch.konditionen, verbrauchRaum, zielMandant)) {
          const verbrauchRaeume = await raeumeMitMandant(store, zielMandant);
          einzelRaum = istEinzelRaum(store, verbrauchRaeume, verbrauchRaum);
        }
      }
      const erg = await kiGuthabenVerbrauchen(store, {
        mandantId: zielMandant,
        raum: verbrauchRaum,
        einzelRaum,
        konditionId: typeof r.daten.konditionId === "string" ? r.daten.konditionId : null,
        einheiten: r.daten.einheiten,
        urheber,
        jetztIso,
      });
      const { status, ...rest } = erg;
      return antwort(rest, status);
    }

    /* Ab hier: strikt Betreiber (nicht Demo)! */
    if (!istBetreiber) return antwort({ fehler: "Nur für den Betreiber." }, 403);
    if (s.demo === true) return antwort({ fehler: "In der Demo nicht möglich." }, 403);

    /* ---------- POST /api/rabatte (Anlage) ---------- */
    if (pfad === "/api/rabatte" && req.method === "POST") {
      const bereit = betreiberSitzungSchreibBereit(s);
      if (bereit) return bereit;
      const r = await rumpfLesen(req);
      if (r.fehlerAntwort) return r.fehlerAntwort;
      if (r.zuGross) return antwort({ fehler: "Anfrage zu groß." }, 413);
      if (r.fehler) return antwort({ fehler: r.fehler }, 400);
      if (qaMandanten && typeof r.daten.mandantId === "string" && r.daten.mandantId.trim() && !qaMandanten.has(r.daten.mandantId.trim())) {
        return antwort({ fehler: "Zugriff auf fremden Mandanten nicht erlaubt." }, 403);
      }
      const { zweifaktor: code, ...konditionEingabe } = r.daten;
      const v = konditionValidieren(konditionEingabe, { urheber, jetztIso });
      if (!v.ok) return antwort({ fehler: v.fehler }, 422);
      if (qaMandanten && !qaMandanten.has(v.kondition.mandantId)) {
        return antwort({ fehler: "Zugriff auf fremden Mandanten nicht erlaubt." }, 403);
      }
      const wunschRaum = typeof r.daten.raum === "string" && r.daten.raum.trim()
        ? r.daten.raum.trim()
        : (qaRaum || null);
      if (qaRaum && wunschRaum !== qaRaum) {
        return antwort({ fehler: "Zugriff auf fremden Datenraum nicht erlaubt." }, 403);
      }
      const raeume = await raeumeMitMandant(store, v.kondition.mandantId);
      if (wunschRaum) {
        if (Array.isArray(raeume) && raeume.length > 0 && !raeume.includes(wunschRaum)) {
          return antwort({ fehler: "Die Mandanten-ID existiert nicht im angegebenen Datenraum." }, 422);
        }
        v.kondition.raum = wunschRaum;
      } else if (Array.isArray(raeume) && raeume.length === 1) {
        v.kondition.raum = raeume[0];
      } else if (raeume === null || raeume.length > 1) {
        return antwort({
          fehler: "Mehrere Datenräume enthalten diese Mandanten-ID (oder ein Raum ist nicht lesbar). Bitte 'raum' explizit angeben.",
          code: "MANDANT_MEHRDEUTIG",
        }, 409);
      }
      const faktorFehler = await betreiberSchreibFaktorPruefen({
        store, s, k: kennungPerson(s), code, aktion: "Rabatt anlegen",
      });
      if (faktorFehler) return faktorFehler;
      const erg = await rabatteAendern(store, (depot) => {
        if (v.kondition.art === "freimonate") {
          const neueVariante = "freimonateVariante" in v.kondition && v.kondition.freimonateVariante
            ? v.kondition.freimonateVariante
            : "preisreduzierung";
          const konflikt = depot.konditionen.find((k) => k.art === "freimonate"
            && k.status === "aktiv"
            && k.mandantId === v.kondition.mandantId
            && (!v.kondition.raum || !k.raum || k.raum === v.kondition.raum)
            && (k.freimonateVariante || "preisreduzierung") !== neueVariante);
          if (konflikt) {
            return { ok: false, status: 422, fehler: "Doppelte Vergünstigung ausgeschlossen: Aktive Freimonats-Kondition mit abweichender Variante für diesen Mandanten vorhanden." };
          }
        }
        depot.konditionen.unshift(v.kondition);
        auditAnhaengen(depot, {
          aktion: "anlage",
          konditionId: v.kondition.id,
          mandantId: v.kondition.mandantId,
          raum: v.kondition.raum || null,
          urheber,
          zeit: jetztIso,
          details: { art: v.kondition.art, begruendung: v.kondition.begruendung },
        });
        return { ok: true, kondition: v.kondition };
      });
      if (!erg.ok) return antwort({ fehler: erg.fehler }, erg.status);
      return antwort({ ok: true, kondition: erg.kondition }, 201);
    }

    /* ---------- PATCH /api/rabatte (Änderung / KI-Nachbuchung) ---------- */
    if (pfad === "/api/rabatte" && req.method === "PATCH") {
      const bereit = betreiberSitzungSchreibBereit(s);
      if (bereit) return bereit;
      const r = await rumpfLesen(req);
      if (r.fehlerAntwort) return r.fehlerAntwort;
      if (r.zuGross) return antwort({ fehler: "Anfrage zu groß." }, 413);
      if (r.fehler) return antwort({ fehler: r.fehler }, 400);
      const id = textSauber(r.daten.id, 80);
      if (!id) return antwort({ fehler: "Konditions-ID fehlt." }, 400);
      const faktorFehler = await betreiberSchreibFaktorPruefen({
        store, s, k: kennungPerson(s), code: r.daten.zweifaktor, aktion: "Rabatt ändern",
      });
      if (faktorFehler) return faktorFehler;
      const erg = await rabatteAendern(store, (depot) => {
        const ziel = depot.konditionen.find((k) => k.id === id);
        if (!ziel) return { ok: false, status: 404, fehler: "Kondition nicht gefunden." };
        if (!eintragErlaubtQa(ziel)) {
          return { ok: false, status: 403, fehler: "Zugriff auf fremden Mandanten nicht erlaubt." };
        }
        if (ziel.status !== "aktiv") return { ok: false, status: 409, fehler: "Beendete Konditionen können nicht geändert werden." };
        const aenderungen = {};
        let neuBegruendung = ziel.begruendung;
        let neuGueltigAb = ziel.gueltigAb;
        let neuGueltigBis = ziel.gueltigBis;
        let neuProzent = ziel.prozent;
        let neuBereich = ziel.anwendungsbereich;
        let neuIndividuell = ziel.individuell === true || hatKombinationsModusWert(ziel);
        let neuKombinationsModus = ziel.kombinationsModus ?? null;

        if (r.daten.begruendung !== undefined) {
          const b = textSauber(r.daten.begruendung, BEGRUENDUNG_MAX);
          if (!b) return { ok: false, status: 422, fehler: "Begründung ist ungültig." };
          neuBegruendung = b;
          aenderungen.begruendung = b;
        }
        if (r.daten.gueltigAb !== undefined) {
          const ga = typeof r.daten.gueltigAb === "string" ? r.daten.gueltigAb.trim() : "";
          if (!datumGueltig(ga)) {
            return { ok: false, status: 422, fehler: "gueltigAb muss ein gültiges Datum (JJJJ-MM-TT) sein." };
          }
          neuGueltigAb = ga;
          aenderungen.gueltigAb = ga;
        }
        if (r.daten.gueltigBis !== undefined) {
          if (r.daten.gueltigBis === null || r.daten.gueltigBis === "") {
            if (["freimonate", "aktionspaket", "kiGuthaben", "erweiterung"].includes(ziel.art)) {
              return { ok: false, status: 422, fehler: "Ablaufdatum darf bei dieser Art nicht entfernt werden." };
            }
            neuGueltigBis = null;
            aenderungen.gueltigBis = null;
          } else {
            const g = String(r.daten.gueltigBis).trim();
            if (!datumGueltig(g)) {
              return { ok: false, status: 422, fehler: "gueltigBis ist ungültig." };
            }
            neuGueltigBis = g;
            aenderungen.gueltigBis = g;
          }
        }
        if (neuGueltigBis !== null && neuGueltigBis < neuGueltigAb) {
          return { ok: false, status: 422, fehler: "gueltigBis darf nicht vor gueltigAb liegen." };
        }
        if (ziel.art === "freimonate" && monatGueltig(ziel.startMonat) && (!neuGueltigBis || neuGueltigBis < `${ziel.startMonat}-01`)) {
          return { ok: false, status: 422, fehler: "gueltigBis darf nicht vor dem Startmonat liegen." };
        }
        if (ziel.art === "prozentnachlass") {
          if (r.daten.prozent !== undefined) {
            if (typeof r.daten.prozent !== "number" || !Number.isFinite(r.daten.prozent) || r.daten.prozent < 0 || r.daten.prozent > 100) {
              return { ok: false, status: 422, fehler: "Prozentnachlass muss zwischen 0 und 100 liegen." };
            }
            neuProzent = Math.round(r.daten.prozent * 100) / 100;
            aenderungen.prozent = neuProzent;
          }
          if (r.daten.anwendungsbereich !== undefined) {
            if (!ANWENDUNGSBEREICHE.includes(r.daten.anwendungsbereich)) {
              return { ok: false, status: 422, fehler: `Anwendungsbereich muss einer von ${ANWENDUNGSBEREICHE.join(", ")} sein.` };
            }
            neuBereich = r.daten.anwendungsbereich;
            aenderungen.anwendungsbereich = neuBereich;
          }
          if (r.daten.individuell !== undefined && typeof r.daten.individuell !== "boolean") {
            return { ok: false, status: 422, fehler: "individuell muss ein Wahrheitswert (true/false) sein." };
          }
          if (r.daten.kombinationsModus !== undefined) {
            if (r.daten.kombinationsModus === null || String(r.daten.kombinationsModus).trim() === "") {
              neuKombinationsModus = null;
              aenderungen.kombinationsModus = null;
            } else {
              const modus = typeof r.daten.kombinationsModus === "string" ? r.daten.kombinationsModus.trim() : "";
              if (!KOMBINATIONS_MODI.includes(modus)) {
                return { ok: false, status: 422, fehler: `kombinationsModus muss einer von ${KOMBINATIONS_MODI.join(", ")} sein.` };
              }
              neuKombinationsModus = modus;
              aenderungen.kombinationsModus = modus;
              if (r.daten.individuell === undefined) {
                neuIndividuell = true;
                aenderungen.individuell = true;
              }
            }
          }
          if (r.daten.individuell !== undefined) {
            neuIndividuell = r.daten.individuell;
            aenderungen.individuell = neuIndividuell;
          }
          if (neuIndividuell === false && neuKombinationsModus !== null) {
            return { ok: false, status: 422, fehler: "individuell: false widerspricht einem gesetzten kombinationsModus." };
          }
          if (neuIndividuell) {
            const evFehler = einzelvereinbarungValidieren({
              kombinationsModus: neuKombinationsModus,
              anwendungsbereich: neuBereich,
              gueltigAb: neuGueltigAb,
              gueltigBis: neuGueltigBis,
            });
            if (evFehler) return { ok: false, status: 422, fehler: evFehler };
          }
        }
        let neuFreimonateVariante = ziel.freimonateVariante || "preisreduzierung";
        if (ziel.art === "freimonate") {
          if (r.daten.freimonateVariante !== undefined) {
            const fv = typeof r.daten.freimonateVariante === "string" ? r.daten.freimonateVariante.trim() : r.daten.freimonateVariante;
            if (!FREIMONATE_VARIANTEN.includes(fv)) {
              return { ok: false, status: 422, fehler: `freimonateVariante muss eines von ${FREIMONATE_VARIANTEN.join(", ")} sein.` };
            }
            neuFreimonateVariante = fv;
            aenderungen.freimonateVariante = fv;
          }
          if ((neuFreimonateVariante === "preisreduzierung" && r.daten.laufzeitVerlaengert === true)
            || (neuFreimonateVariante === "laufzeitverlaengerung" && r.daten.preisReduziert === true)) {
            return { ok: false, status: 422, fehler: "Doppelte Vergünstigung ausgeschlossen: Preisreduzierung und Laufzeitverlängerung dürfen nicht kombiniert werden." };
          }
          const konflikt = depot.konditionen.find((k) => k.id !== ziel.id
            && k.art === "freimonate"
            && k.status === "aktiv"
            && k.mandantId === ziel.mandantId
            && (!ziel.raum || !k.raum || k.raum === ziel.raum)
            && eintragErlaubtQa(k)
            && (k.freimonateVariante || "preisreduzierung") !== neuFreimonateVariante);
          if (konflikt) {
            return { ok: false, status: 422, fehler: "Doppelte Vergünstigung ausgeschlossen: Aktive Freimonats-Kondition mit abweichender Variante für diesen Mandanten vorhanden." };
          }
        }
        let aktion = "aenderung";
        let kiNachbuchen = 0;
        if (ziel.art === "kiGuthaben" && r.daten.nachbuchen !== undefined) {
          const n = r.daten.nachbuchen;
          if (!Number.isInteger(n) || n <= 0 || n > 1_000_000) {
            return { ok: false, status: 422, fehler: "Nachbuchung muss eine positive ganze Zahl sein." };
          }
          kiNachbuchen = n;
          aktion = "ki_nachbuchung";
        }

        ziel.begruendung = neuBegruendung;
        ziel.gueltigAb = neuGueltigAb;
        ziel.gueltigBis = neuGueltigBis;
        if (ziel.art === "prozentnachlass") {
          ziel.prozent = neuProzent;
          ziel.anwendungsbereich = neuBereich;
          ziel.individuell = neuIndividuell;
          ziel.kombinationsModus = neuKombinationsModus;
        }
        if (ziel.art === "freimonate") {
          ziel.freimonateVariante = neuFreimonateVariante;
        }
        if (ziel.art === "aktionspaket") {
          ziel["verdrängtInklusivplatz"] = false;
        }
        if (kiNachbuchen > 0) {
          ziel.kontingent = (ziel.kontingent || 0) + kiNachbuchen;
          ziel.verbleibend = Math.max(0, ziel.kontingent - (ziel.verbraucht || 0));
          aenderungen.nachbuchen = kiNachbuchen;
          aenderungen.kontingent = ziel.kontingent;
        }

        ziel.geaendertAm = jetztIso;
        auditAnhaengen(depot, {
          aktion,
          konditionId: ziel.id,
          mandantId: ziel.mandantId,
          raum: ziel.raum || null,
          urheber,
          zeit: jetztIso,
          details: aenderungen,
        });
        return { ok: true, status: 200, kondition: ziel };
      });
      const { status, ...rest } = erg;
      return antwort(rest, status);
    }

    /* ---------- POST /api/rabatte/beenden ---------- */
    if (pfad === "/api/rabatte/beenden") {
      if (req.method !== "POST") return antwort({ fehler: "Methode nicht erlaubt." }, 405);
      const bereit = betreiberSitzungSchreibBereit(s);
      if (bereit) return bereit;
      const r = await rumpfLesen(req);
      if (r.fehlerAntwort) return r.fehlerAntwort;
      if (r.zuGross) return antwort({ fehler: "Anfrage zu groß." }, 413);
      if (r.fehler) return antwort({ fehler: r.fehler }, 400);
      const id = textSauber(r.daten.id, 80);
      if (!id) return antwort({ fehler: "Konditions-ID fehlt." }, 400);
      const grund = r.daten.begruendung !== undefined && String(r.daten.begruendung).trim() !== ""
        ? textSauber(String(r.daten.begruendung), BEGRUENDUNG_MAX)
        : "Manuell durch Betreiber beendet";
      if (!grund) return antwort({ fehler: "Begründung ist ungültig." }, 422);
      const faktorFehler = await betreiberSchreibFaktorPruefen({
        store, s, k: kennungPerson(s), code: r.daten.zweifaktor, aktion: "Rabatt beenden",
      });
      if (faktorFehler) return faktorFehler;

      const erg = await rabatteAendern(store, (depot) => {
        const ziel = depot.konditionen.find((k) => k.id === id);
        if (!ziel) return { ok: false, status: 404, fehler: "Kondition nicht gefunden." };
        if (!eintragErlaubtQa(ziel)) {
          return { ok: false, status: 403, fehler: "Zugriff auf fremden Mandanten nicht erlaubt." };
        }
        if (ziel.status === "beendet") return { ok: false, status: 409, fehler: "Kondition ist bereits beendet." };
        ziel.status = "beendet";
        ziel.beendetAm = jetztIso;
        ziel.beendetVon = urheber;
        ziel.beendetGrund = grund;
        ziel.geaendertAm = jetztIso;
        auditAnhaengen(depot, {
          aktion: "beendigung",
          konditionId: ziel.id,
          mandantId: ziel.mandantId,
          raum: ziel.raum || null,
          urheber,
          zeit: jetztIso,
          details: { grund },
        });
        return { ok: true, status: 200, kondition: ziel };
      });
      const { status, ...rest } = erg;
      return antwort(rest, status);
    }

    /* ---------- POST /api/rabatte/ablauf-pruefen ---------- */
    if (pfad === "/api/rabatte/ablauf-pruefen") {
      if (req.method !== "POST") return antwort({ fehler: "Methode nicht erlaubt." }, 405);
      const bereit = betreiberSitzungSchreibBereit(s);
      if (bereit) return bereit;
      const r = await rumpfLesen(req);
      if (r.fehlerAntwort) return r.fehlerAntwort;
      if (r.zuGross) return antwort({ fehler: "Anfrage zu groß." }, 413);
      if (r.fehler) return antwort({ fehler: r.fehler }, 400);
      const faktorFehler = await betreiberSchreibFaktorPruefen({
        store, s, k: kennungPerson(s), code: r.daten.zweifaktor, aktion: "Rabatt Ablauf prüfen",
      });
      if (faktorFehler) return faktorFehler;
      let pruefIso = jetztIso;
      if (r.daten.jetztIso !== undefined && r.daten.jetztIso !== null && r.daten.jetztIso !== "") {
        const rohIso = typeof r.daten.jetztIso === "string" ? r.daten.jetztIso.trim() : "";
        const gueltigesDatum = /^\d{4}-\d{2}-\d{2}$/.test(rohIso) && datumGueltig(rohIso);
        const gueltigerZeitstempel = /^\d{4}-\d{2}-\d{2}T/.test(rohIso)
          && datumGueltig(rohIso.slice(0, 10))
          && Number.isFinite(Date.parse(rohIso));
        if (!gueltigesDatum && !gueltigerZeitstempel) {
          return antwort({ fehler: "jetztIso muss ein gültiges Datum (JJJJ-MM-TT) oder ISO-Zeitstempel sein." }, 422);
        }
        pruefIso = rohIso;
      }
      const erg = await ablaufBenachrichtigungenPruefen(pruefIso, {
        store,
        urheber,
        ...(qaRaum && qaMandanten ? { filter: eintragErlaubtQa } : {}),
      });
      if (qaRaum && qaMandanten && Array.isArray(erg.neueBenachrichtigungen)) {
        const eigene = erg.neueBenachrichtigungen.filter(eintragErlaubtQa);
        return antwort({ ...erg, neuErzeugt: eigene.length, neueBenachrichtigungen: eigene }, 200);
      }
      return antwort(erg, 200);
    }

    /* ---------- POST /api/rabatte/vorschau ---------- */
    if (pfad === "/api/rabatte/vorschau") {
      if (req.method !== "POST") return antwort({ fehler: "Methode nicht erlaubt." }, 405);
      const r = await rumpfLesen(req);
      if (r.fehlerAntwort) return r.fehlerAntwort;
      if (r.zuGross) return antwort({ fehler: "Anfrage zu groß." }, 413);
      if (r.fehler) return antwort({ fehler: r.fehler }, 400);
      const mandantId = textSauber(r.daten.mandantId, MANDANT_ID_MAX);
      const monat = typeof r.daten.abrechnungsMonat === "string" && monatGueltig(r.daten.abrechnungsMonat)
        ? r.daten.abrechnungsMonat
        : betriebstag(jetztIso).slice(0, 7);
      if (!mandantId) return antwort({ fehler: "Mandant-ID fehlt." }, 400);
      if (qaMandanten && !qaMandanten.has(mandantId)) {
        return antwort({ fehler: "Zugriff auf fremden Mandanten nicht erlaubt." }, 403);
      }
      const depot = await rabatteLesen(store);
      const vorschauRaum = typeof r.daten.raum === "string" && r.daten.raum.trim()
        ? r.daten.raum.trim()
        : (qaRaum || null);
      if (qaRaum && vorschauRaum && vorschauRaum !== qaRaum) {
        return antwort({ fehler: "Zugriff auf fremden Datenraum nicht erlaubt." }, 403);
      }
      let vorschauEinzelRaum = false;
      if (brauchtEinzelRaumPruefung(depot.konditionen, vorschauRaum, mandantId)) {
        const vorschauRaeume = await raeumeMitMandant(store, mandantId);
        vorschauEinzelRaum = istEinzelRaum(store, vorschauRaeume, vorschauRaum);
      }
      const aktive = depot.konditionen.filter((k) => k.status === "aktiv"
        && eintragErlaubtQa(k)
        && (vorschauRaum ? eintragPasstZuRaum(k, vorschauRaum, mandantId, vorschauEinzelRaum) : k.mandantId === mandantId));
      const basisRes = basisKonditionenValidieren(r.daten.basisKonditionen, monat);
      if (!basisRes.ok) return antwort({ fehler: basisRes.fehler }, 422);
      const cacheErg = await preisCacheAusStoreLaden(store);
      if (cacheErg && cacheErg.ok === false) {
        return antwort({ fehler: "Preisverwaltung gerade nicht verfügbar." }, 503);
      }
      if (r.daten.preisversion !== undefined && r.daten.preisversion !== null) {
        if (typeof r.daten.preisversion !== "string" || !preisversionBekannt(r.daten.preisversion)) {
          return antwort({ fehler: "Unbekannte Preisversion." }, 422);
        }
      }
      const findeVersionInRaum = async (raumName) => {
        if (typeof raumName !== "string" || !RAUM_SCHLUESSEL_TEIL.test(raumName) || raumName === "." || raumName.includes("..")) {
          return undefined;
        }
        const daten = ((await bestandLesenStreng(store, raumName)) || {}).bestand;
        if (daten && Array.isArray(daten.mandanten)) {
          const mandant = daten.mandanten.find((m) => m && m.id === mandantId);
          if (mandant) return preisversionImMonat(mandant, monat);
        }
        return undefined;
      };
      let effektiveVersion;
      if (vorschauRaum) {
        effektiveVersion = await findeVersionInRaum(vorschauRaum);
      } else {
        effektiveVersion = await findeVersionInRaum(s.bestand);
        if (!effektiveVersion) {
          const trefferRaeume = await raeumeMitMandant(store, mandantId);
          if (Array.isArray(trefferRaeume) && trefferRaeume.length === 1) {
            effektiveVersion = await findeVersionInRaum(trefferRaeume[0]);
          }
        }
      }
      const posten = Array.isArray(r.daten.posten) ? r.daten.posten : [];
      const ergebnis = rabatteAufPostenAnwenden(posten, [...aktive, ...basisRes.konditionen], monat, {
        abgeschlosseneMonate: Array.isArray(r.daten.abgeschlosseneMonate) ? r.daten.abgeschlosseneMonate : [],
        rechnungAbgeschlossen: r.daten.rechnungAbgeschlossen === true,
        laufzeitVerlaengert: r.daten.laufzeitVerlaengert === true,
        bereitsPreisreduziert: r.daten.bereitsPreisreduziert === true,
        imVerlaengerungszeitraum: r.daten.imVerlaengerungszeitraum === true,
        ...(effektiveVersion ? { preisversion: effektiveVersion } : {}),
      });
      return antwort({ ok: true, mandantId, ...ergebnis }, 200);
    }

    return antwort({ fehler: "Methode nicht erlaubt." }, 405);
  } catch (e) {
    if (voruebergehend(e)) {
      return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    }
    await protokoll("fehler", kennungPerson(null), "rabatte", "Fehler in der Rabattverwaltung").catch(() => {});
    return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Bitte noch einmal versuchen." }, 500);
  }
}

export default (req) => rabatteBehandeln(req);

export const config = {
  path: [
    "/api/rabatte",
    "/api/rabatte/beenden",
    "/api/rabatte/ki-verbrauch",
    "/api/rabatte/ablauf-pruefen",
    "/api/rabatte/vorschau",
  ],
  lesegrenze: true,
};
