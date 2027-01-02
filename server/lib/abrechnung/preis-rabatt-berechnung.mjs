/* ==========================================================================
   PREIS- UND RABATTBERECHNUNG (WR-03: W-R04 + W-R05)

   Reiner Rechenkern für die serverseitige Abrechnung ohne zweite Preisquelle:
   - Alle Grundtarife, Preisversionen, Zusatzrollen, Standorte, Pakete, Add-ons,
     Support, Intelligence, Zusatzcredits, Nachbuchungen und Standardrabatte
     werden ausschließlich aus `../preise.mjs` (und `../rabatt-abrechnung.mjs`)
     bezogen.
   - Sämtliche Geldbeträge werden intern exakt in Ganzzahl-Cent als `BigInt`
     gerechnet (deterministische HALF-UP-Rundung, Überlaufprüfung gegen
     `Number.MAX_SAFE_INTEGER` vor Ausgabe als JSON-sichere Ganzzahl).
   - Zeitanteilige (Pro-rata-)Berechnung auf Basis exakter Kalenderdaten
     (UTC / `Europe/Berlin`, schaltjahrsicher) für untermonatige Tarif-,
     Mengen- und Leistungswechsel ohne Rundungsdrift.
   - Rabattreihenfolge (verbindliche Geschäftsregel):
       1. Nur der höchste aktive Standardrabatt (z. B. 10 % Jahresvorauszahlung
          oder 20 % Pilot/Pilotfolge — niemals kumuliert!).
       2. Danach aktive individuelle Prozentrabatte (multiplikativ-kaskadiert).
       3. Danach aktive Festbetragsabzüge in Cent (Untergrenze 0 Cent).
     KI-Posten (`intelligence`, `creditZusatzpaket`, `creditNachbuchung`) und
     Einmalposten (`einmalig === true`, `einrichtung`, `migration`, `services`)
     werden niemals prozentual oder durch Standardrabatte rabattiert.
   - Rückgabe immer als tief eingefrorener Snapshot (`Object.freeze`) mit
     SHA-256-Siegel (`snapshotSiegel`), sodass spätere Katalogänderungen
     historische Berechnungen niemals rückwirkend verändern.
   ========================================================================== */

import { createHash } from "node:crypto";
import {
  AKTUELLE_PREISVERSION,
  preisversion,
  preisversionBekannt,
  preisversionImMonat,
  tarifImMonat,
  tarifVon,
  preisRechnen,
  rabattEingaben,
  zuCent,
  rabattfaehig,
  istHistorischePreisversion,
} from "../preise.mjs";
import { basisKonditionenAusPreis } from "../rabatt-abrechnung.mjs";
import { intelligenceRechnungsEingaben } from "../intelligence-buchung.mjs";

export const BERECHNUNG_SCHEMA_VERSION = "wr03-preis-v1";
const MAX_SAFE_BIG = BigInt(Number.MAX_SAFE_INTEGER);
const TAG_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MONAT_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const PROTOTYP_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const STEUERZEICHEN_RE = /[\u0000-\u001F\u007F]/; // eslint-disable-line no-control-regex

const NICHT_RABATTFAEHIGE_ARTEN = Object.freeze(new Set([
  "intelligence",
  "creditZusatzpaket",
  "creditNachbuchung",
  "einrichtung",
  "migration",
  "services",
]));

const NICHT_ANTEILIGE_ARTEN = Object.freeze(new Set([
  "creditZusatzpaket",
  "creditNachbuchung",
  "einrichtung",
  "migration",
  "services",
]));

export const ABRECHNUNG_PREIS_FEHLERCODES = Object.freeze({
  EINGABE_UNGUELTIG: "EINGABE_UNGUELTIG",
  PREISVERSION_UNBEKANNT: "PREISVERSION_UNBEKANNT",
  DATUM_UNGUELTIG: "DATUM_UNGUELTIG",
  SEGMENT_KONFLIKT: "SEGMENT_KONFLIKT",
  RABATT_UNGUELTIG: "RABATT_UNGUELTIG",
  BETRAG_UEBERLAUF: "BETRAG_UEBERLAUF",
});

const BERLIN_DATUM_FORMAT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Fehlerobjekt mit stabilem, nicht-sensitivem Fehlercode. */
export class AbrechnungPreisFehler extends Error {
  /**
   * @param {string} code
   * @param {string} message
   */
  constructor(code, message) {
    super(message);
    this.name = "AbrechnungPreisFehler";
    this.code = code;
  }
}

const istObjekt = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);

const hatProtokey = (obj) => {
  if (!istObjekt(obj)) return false;
  for (const key of Object.keys(obj)) {
    if (PROTOTYP_SCHLUESSEL.has(key)) return true;
  }
  return false;
};

const saubererText = (wert, max = 240) => (
  typeof wert === "string"
  && wert.trim().length > 0
  && wert.length <= max
  && !STEUERZEICHEN_RE.test(wert)
);

/**
 * Rekursives Einfrieren eines JSON-kompatiblen Objekts/Arrays.
 * @template T
 * @param {T} wert
 * @returns {T}
 */
export function tiefEinfrieren(wert) {
  if (wert === null || typeof wert !== "object") return wert;
  if (Object.isFrozen(wert)) return wert;
  if (Array.isArray(wert)) {
    for (let i = 0; i < wert.length; i += 1) {
      tiefEinfrieren(wert[i]);
    }
    return Object.freeze(wert);
  }
  for (const key of Object.keys(wert)) {
    tiefEinfrieren(wert[key]);
  }
  return Object.freeze(wert);
}

/**
 * Kanonische JSON-Serialisierung mit sortierten Schlüsseln (deterministisch für SHA-256).
 * @param {any} wert
 * @returns {string}
 */
export function kanonischesJson(wert) {
  const normalisieren = (v, tiefe) => {
    if (tiefe > 32) {
      throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.EINGABE_UNGUELTIG, "Maximale Verschachtelungstiefe überschritten.");
    }
    if (v === null) return null;
    const typ = typeof v;
    if (typ === "string" || typ === "boolean") return v;
    if (typ === "number") {
      if (!Number.isFinite(v)) {
        throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.EINGABE_UNGUELTIG, "Nicht-endliche Zahl in kanonischer Serialisierung.");
      }
      return Object.is(v, -0) ? 0 : v;
    }
    if (typ === "bigint") {
      throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.EINGABE_UNGUELTIG, "BigInt ist nicht direkt JSON-serialisierbar.");
    }
    if (Array.isArray(v)) {
      return v.map((eintrag) => (eintrag === undefined ? null : normalisieren(eintrag, tiefe + 1)));
    }
    if (typ === "object") {
      const sortiert = {};
      const keys = Object.keys(v).sort();
      for (const k of keys) {
        if (PROTOTYP_SCHLUESSEL.has(k)) {
          throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.EINGABE_UNGUELTIG, "Unzulässiger Objektschlüssel.");
        }
        if (v[k] === undefined) continue;
        sortiert[k] = normalisieren(v[k], tiefe + 1);
      }
      return sortiert;
    }
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.EINGABE_UNGUELTIG, "Nicht serialisierbarer Werttyp.");
  };
  return JSON.stringify(normalisieren(wert, 0));
}

/**
 * SHA-256-Hex-Hash über eine kanonische JSON-Darstellung.
 * @param {any} wert
 * @returns {string}
 */
export function sha256Kanonisch(wert) {
  return createHash("sha256").update(kanonischesJson(wert), "utf8").digest("hex");
}

/**
 * Konvertiert einen Cent-Wert (Ganzzahl `number`, `bigint` oder dezimalen Ganzzahl-String) in `BigInt`.
 * @param {number|bigint|string} wert
 * @param {string} feldName
 * @returns {bigint}
 */
export function zuBigIntCent(wert, feldName = "betragCent") {
  if (typeof wert === "bigint") return wert;
  if (typeof wert === "number") {
    if (!Number.isSafeInteger(wert)) {
      throw new AbrechnungPreisFehler(
        Number.isInteger(wert) ? ABRECHNUNG_PREIS_FEHLERCODES.BETRAG_UEBERLAUF : ABRECHNUNG_PREIS_FEHLERCODES.EINGABE_UNGUELTIG,
        `Feld '${feldName}' muss eine sichere Ganzzahl in Cent sein.`,
      );
    }
    return BigInt(wert);
  }
  if (typeof wert === "string" && /^-?\d+$/.test(wert.trim())) {
    return BigInt(wert.trim());
  }
  throw new AbrechnungPreisFehler(
    ABRECHNUNG_PREIS_FEHLERCODES.EINGABE_UNGUELTIG,
    `Feld '${feldName}' muss ein ganzzahliger Cent-Wert sein.`,
  );
}

/**
 * Wandelt einen `BigInt`-Cent-Wert geprüft in eine sichere JS-Ganzzahl um (Fail-Closed bei Überlauf).
 * @param {bigint} wert
 * @param {string} feldName
 * @returns {number}
 */
export function sichereCentZahl(wert, feldName = "betragCent") {
  if (typeof wert !== "bigint") {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.EINGABE_UNGUELTIG, `Feld '${feldName}' muss BigInt sein.`);
  }
  if (wert > MAX_SAFE_BIG || wert < -MAX_SAFE_BIG) {
    throw new AbrechnungPreisFehler(
      ABRECHNUNG_PREIS_FEHLERCODES.BETRAG_UEBERLAUF,
      `Feld '${feldName}' überschreitet den sicheren Ganzzahlbereich.`,
    );
  }
  return Number(wert);
}

/**
 * Formatiert einen `BigInt`-Cent-Wert exakt als Euro-Dezimalstring (z. B. `12345n -> "123.45"`).
 * @param {bigint|number} centWert
 * @returns {string}
 */
export function bigIntCentZuEuroText(centWert) {
  const c = typeof centWert === "bigint" ? centWert : zuBigIntCent(centWert, "centWert");
  const vorzeichen = c < 0n ? "-" : "";
  const abs = c < 0n ? -c : c;
  const euro = abs / 100n;
  const rest = abs % 100n;
  return `${vorzeichen}${euro.toString()}.${rest.toString().padStart(2, "0")}`;
}

/**
 * Deterministische HALF-UP-Rundung für Brüche in `BigInt`-Cent (`floor(abs * zaehler / nenner + 0.5)`).
 * Funktioniert exakt für gerade und ungerade Nenner (z. B. 28, 29, 30, 31 Tage).
 * @param {bigint|number|string} betragCent
 * @param {bigint|number} zaehler
 * @param {bigint|number} nenner
 * @returns {bigint}
 */
export function anteilHalfUpCent(betragCent, zaehler, nenner) {
  const b = zuBigIntCent(betragCent, "betragCent");
  if (typeof zaehler !== "bigint" && !Number.isSafeInteger(zaehler)) {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.EINGABE_UNGUELTIG, "Zähler muss eine sichere Ganzzahl sein.");
  }
  if (typeof nenner !== "bigint" && !Number.isSafeInteger(nenner)) {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.EINGABE_UNGUELTIG, "Nenner muss eine sichere Ganzzahl sein.");
  }
  const z = BigInt(zaehler);
  const n = BigInt(nenner);
  if (z < 0n || n <= 0n) {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.EINGABE_UNGUELTIG, "Zähler >= 0 und Nenner > 0 erforderlich.");
  }
  if (b === 0n || z === 0n) return 0n;
  if (z === n) return b;
  const vorzeichen = b < 0n ? -1n : 1n;
  const abs = b < 0n ? -b : b;
  return vorzeichen * ((abs * z * 2n + n) / (2n * n));
}

/**
 * Berechnet einen prozentualen Rabattabzug in `BigInt`-Cent (HALF-UP, 0..100 %, bis 4 Nachkommastellen).
 * @param {bigint|number|string} basisCent
 * @param {number} prozent
 * @returns {bigint}
 */
export function prozentRabattHalfUpCent(basisCent, prozent) {
  const basis = zuBigIntCent(basisCent, "basisCent");
  if (basis < 0n) {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.RABATT_UNGUELTIG, "Rabattbasis darf nicht negativ sein.");
  }
  if (typeof prozent !== "number" || !Number.isFinite(prozent) || prozent < 0 || prozent > 100) {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.RABATT_UNGUELTIG, "Rabattprozentsatz muss zwischen 0 und 100 liegen.");
  }
  if (basis === 0n || prozent === 0) return 0n;
  const skaliert = Math.round(Number(prozent.toPrecision(15)) * 10_000);
  if (!Number.isSafeInteger(skaliert) || skaliert < 0 || skaliert > 1_000_000) {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.RABATT_UNGUELTIG, "Ungültiger Rabattprozentsatz.");
  }
  const abzug = anteilHalfUpCent(basis, BigInt(skaliert), 1_000_000n);
  return abzug > basis ? basis : abzug;
}

/**
 * Prüft ein ISO-Kalenderdatum (`JJJJ-MM-TT`) echt (inkl. Schaltjahre).
 * @param {any} tag
 * @returns {boolean}
 */
export function istGueltigerKalendertag(tag) {
  if (typeof tag !== "string" || !TAG_RE.test(tag)) return false;
  const [j, m, d] = tag.split("-").map(Number);
  const dt = new Date(Date.UTC(j, m - 1, d));
  return dt.getUTCFullYear() === j && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Prüft einen Abrechnungsmonat (`JJJJ-MM`).
 * @param {any} monat
 * @returns {boolean}
 */
export function istGueltigerMonat(monat) {
  return typeof monat === "string" && MONAT_RE.test(monat);
}

/**
 * Überführt ein Datum (`YYYY-MM-DD`) oder einen ISO-Zeitstempel in den Kalendertag in `Europe/Berlin` (oder `UTC`).
 * @param {string} wert
 * @param {"Europe/Berlin"|"UTC"} [zeitzone]
 * @returns {string}
 */
export function kalenderTagInZeitzone(wert, zeitzone = "Europe/Berlin") {
  if (typeof wert !== "string" || !wert.trim()) {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.DATUM_UNGUELTIG, "Datum fehlt oder ist ungültig.");
  }
  const sauber = wert.trim();
  if (TAG_RE.test(sauber)) {
    if (!istGueltigerKalendertag(sauber)) {
      throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.DATUM_UNGUELTIG, "Ungültiger Kalendertag.");
    }
    return sauber;
  }
  const ts = Date.parse(sauber);
  if (!Number.isFinite(ts)) {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.DATUM_UNGUELTIG, "Ungültiger ISO-Zeitstempel.");
  }
  const dt = new Date(ts);
  if (zeitzone === "UTC") {
    return dt.toISOString().slice(0, 10);
  }
  if (zeitzone !== "Europe/Berlin") {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.DATUM_UNGUELTIG, "Nur Europe/Berlin oder UTC zulässig.");
  }
  return BERLIN_DATUM_FORMAT.format(dt);
}

/**
 * Anzahl der Kalendertage im Monat (`JJJJ-MM`), schaltjahrsicher.
 * @param {string} monat
 * @returns {number}
 */
export function tageImMonat(monat) {
  if (!istGueltigerMonat(monat)) {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.DATUM_UNGUELTIG, "Ungültiger Abrechnungsmonat (JJJJ-MM erwartet).");
  }
  const [j, m] = monat.split("-").map(Number);
  return new Date(Date.UTC(j, m, 0)).getUTCDate();
}

/**
 * Erster und letzter Kalendertag eines Monats (`JJJJ-MM`).
 * @param {string} monat
 * @returns {{ von: string, bis: string, tage: number }}
 */
export function monatsGrenzen(monat) {
  const tage = tageImMonat(monat);
  return {
    von: `${monat}-01`,
    bis: `${monat}-${String(tage).padStart(2, "0")}`,
    tage,
  };
}

/**
 * Inklusive Differenz zweier Kalendertage (`von <= bis`).
 * @param {string} von
 * @param {string} bis
 * @returns {number}
 */
export function kalenderTageInklusive(von, bis) {
  if (!istGueltigerKalendertag(von) || !istGueltigerKalendertag(bis) || von > bis) {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.DATUM_UNGUELTIG, "Ungültige Zeitspanne (von <= bis erforderlich).");
  }
  const [vj, vm, vd] = von.split("-").map(Number);
  const [bj, bm, bd] = bis.split("-").map(Number);
  const diffMs = Date.UTC(bj, bm - 1, bd) - Date.UTC(vj, vm - 1, vd);
  return Math.round(diffMs / 86_400_000) + 1;
}

/**
 * Addiert ganze Kalendertage in UTC (für Fälligkeitsdaten ohne Sommerzeit-Verschiebung).
 * @param {string} tag
 * @param {number} tage
 * @returns {string}
 */
export function kalenderTageAddieren(tag, tage) {
  if (!istGueltigerKalendertag(tag) || !Number.isSafeInteger(tage)) {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.DATUM_UNGUELTIG, "Ungültiger Tag oder Offset.");
  }
  const [j, m, d] = tag.split("-").map(Number);
  const dt = new Date(Date.UTC(j, m - 1, d + tage));
  return dt.toISOString().slice(0, 10);
}

/**
 * Prüft, ob eine Position in der gegebenen Preisversion rabattfähig ist.
 * KI-Posten und Einmalposten sind strikt ausgeschlossen.
 * @param {any} version
 * @param {any} posten
 * @returns {boolean}
 */
export function istPostenRabattfaehig(version, posten) {
  if (!istObjekt(posten)) return false;
  if (posten.einmalig === true) return false;
  if (posten.rabattfaehigOverride === false) return false;
  if (typeof posten.art !== "string" || NICHT_RABATTFAEHIGE_ARTEN.has(posten.art)) return false;
  return rabattfaehig(version, posten.art);
}

function normalisiereRabattEintrag(eintrag, index) {
  if (!istObjekt(eintrag) || hatProtokey(eintrag)) {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.RABATT_UNGUELTIG, `Rabatt[${index}] ist ungültig.`);
  }
  const art = eintrag.art;
  if (art !== "prozent" && art !== "festbetrag_cent") {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.RABATT_UNGUELTIG, `Rabatt[${index}].art muss 'prozent' oder 'festbetrag_cent' sein.`);
  }
  const kategorie = eintrag.kategorie === "standard" ? "standard" : "individuell";
  if (kategorie === "standard" && art !== "prozent") {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.RABATT_UNGUELTIG, `Standardrabatt[${index}] darf nur prozentual sein.`);
  }
  const dauer = eintrag.dauer ?? "dauerhaft";
  if (dauer !== "dauerhaft" && dauer !== "befristet" && dauer !== "einmalig") {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.RABATT_UNGUELTIG, `Rabatt[${index}].dauer ist ungültig.`);
  }
  const ziel = eintrag.ziel === undefined ? "rabattfaehig" : eintrag.ziel;
  if (ziel !== "rabattfaehig" && ziel !== "gesamt") {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.RABATT_UNGUELTIG, `Rabatt[${index}].ziel ist ungültig.`);
  }
  if (art === "prozent" && ziel !== "rabattfaehig") {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.RABATT_UNGUELTIG, `Prozentrabatt[${index}] darf nicht auf nicht-rabattfähige KI-/Einmalposten wirken.`);
  }
  const id = eintrag.id !== undefined ? String(eintrag.id) : `rabatt-${index + 1}`;
  if (!saubererText(id, 80)) {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.RABATT_UNGUELTIG, `Rabatt[${index}].id ist ungültig.`);
  }
  const grund = eintrag.grund !== undefined ? String(eintrag.grund) : id;
  if (!saubererText(grund, 160)) {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.RABATT_UNGUELTIG, `Rabatt[${index}].grund ist ungültig.`);
  }
  let gueltigAb = null;
  let gueltigBis = null;
  if (eintrag.gueltigAb !== undefined && eintrag.gueltigAb !== null) {
    if (!istGueltigerKalendertag(eintrag.gueltigAb)) {
      throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.RABATT_UNGUELTIG, `Rabatt[${index}].gueltigAb ist ungültig.`);
    }
    gueltigAb = eintrag.gueltigAb;
  }
  if (eintrag.gueltigBis !== undefined && eintrag.gueltigBis !== null) {
    if (!istGueltigerKalendertag(eintrag.gueltigBis)) {
      throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.RABATT_UNGUELTIG, `Rabatt[${index}].gueltigBis ist ungültig.`);
    }
    gueltigBis = eintrag.gueltigBis;
  }
  if (gueltigAb && gueltigBis && gueltigAb > gueltigBis) {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.RABATT_UNGUELTIG, `Rabatt[${index}]: gueltigAb liegt nach gueltigBis.`);
  }
  if (dauer === "befristet" && !gueltigBis) {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.RABATT_UNGUELTIG, `Befristeter Rabatt[${index}] erfordert gueltigBis.`);
  }

  let prozent = null;
  let betragCentBig = null;
  if (art === "prozent") {
    if (typeof eintrag.prozent !== "number" || !Number.isFinite(eintrag.prozent) || eintrag.prozent < 0 || eintrag.prozent > 100) {
      throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.RABATT_UNGUELTIG, `Rabatt[${index}].prozent muss zwischen 0 und 100 liegen.`);
    }
    prozent = eintrag.prozent;
  } else {
    betragCentBig = zuBigIntCent(eintrag.betragCent, `rabatte[${index}].betragCent`);
    if (betragCentBig < 0n) {
      throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.RABATT_UNGUELTIG, `Rabatt[${index}].betragCent darf nicht negativ sein.`);
    }
    sichereCentZahl(betragCentBig, `rabatte[${index}].betragCent`);
  }

  return {
    id,
    grund,
    art,
    kategorie,
    dauer,
    ziel,
    quelle: typeof eintrag.quelle === "string" && saubererText(eintrag.quelle, 60) ? eintrag.quelle : kategorie,
    gueltigAb,
    gueltigBis,
    prozent,
    betragCentBig,
    bereitsAngewendet: eintrag.bereitsAngewendet === true,
  };
}

function pruefeRabattAktiv(r, stichtag, verwendeteEinmalRabatte) {
  if (r.dauer === "einmalig" && (r.bereitsAngewendet || (verwendeteEinmalRabatte && verwendeteEinmalRabatte.has(r.id)))) {
    return { aktiv: false, status: "bereits_verwendet", grund: "Einmalrabatt wurde bereits angewendet." };
  }
  const hatZeitgrenze = Boolean(r.gueltigAb || r.gueltigBis || r.dauer === "befristet");
  if (hatZeitgrenze && !stichtag) {
    return { aktiv: false, status: "stichtag_fehlt", grund: "Zeitgebundener Rabatt ohne gültigen Stichtag (fail-closed)." };
  }
  if (stichtag && r.gueltigAb && stichtag < r.gueltigAb) {
    return { aktiv: false, status: "nicht_gestartet", grund: `Gültig erst ab ${r.gueltigAb}.` };
  }
  if (stichtag && r.gueltigBis && stichtag > r.gueltigBis) {
    return { aktiv: false, status: "abgelaufen", grund: `Befristung endete am ${r.gueltigBis}.` };
  }
  if (r.art === "prozent" && r.prozent === 0) {
    return { aktiv: false, status: "wirkungslos", grund: "Prozentsatz ist 0 %." };
  }
  if (r.art === "festbetrag_cent" && r.betragCentBig === 0n) {
    return { aktiv: false, status: "wirkungslos", grund: "Festbetrag ist 0 Cent." };
  }
  return { aktiv: true, status: "angewendet", grund: null };
}

/**
 * Wendet Rabatte in der verbindlichen Reihenfolge mit exakter `BigInt`-Arithmetik an:
 *   1. Höchster aktiver Standardrabatt (nie kumuliert) nur auf `rabattfaehigBasisCent`.
 *   2. Aktive individuelle Prozentrabatte (multiplikativ-kaskadiert) nur auf verbleibende `rabattfaehig`-Basis.
 *   3. Aktive Festbetragsabzüge in Cent (standardmäßig nur auf `rabattfaehig`-Rest; bei `ziel: "gesamt"` auch
 *      auf den verbleibenden Gesamtbetrag), jeweils Untergrenze 0 Cent.
 *
 * @param {{
 *   rabattfaehigBasisCent: bigint|number|string,
 *   nichtRabattfaehigBasisCent?: bigint|number|string,
 *   stichtag?: string|null,
 *   rabatte?: Array<Record<string, any>>,
 *   verwendeteEinmalRabatte?: Set<string>|string[]|null,
 * }} eingabe
 */
export function rabatteAnwenden(eingabe) {
  if (!istObjekt(eingabe) || hatProtokey(eingabe)) {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Rabatt-Eingabe.");
  }
  const rabattfaehigBasisBig = zuBigIntCent(eingabe.rabattfaehigBasisCent, "rabattfaehigBasisCent");
  const nichtRabattfaehigBasisBig = eingabe.nichtRabattfaehigBasisCent === undefined
    ? 0n
    : zuBigIntCent(eingabe.nichtRabattfaehigBasisCent, "nichtRabattfaehigBasisCent");
  if (rabattfaehigBasisBig < 0n || nichtRabattfaehigBasisBig < 0n) {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.RABATT_UNGUELTIG, "Basisbeträge dürfen nicht negativ sein.");
  }
  sichereCentZahl(rabattfaehigBasisBig + nichtRabattfaehigBasisBig, "zwischensummeCent");

  let stichtag = null;
  if (eingabe.stichtag !== undefined && eingabe.stichtag !== null) {
    if (!istGueltigerKalendertag(eingabe.stichtag)) {
      throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.DATUM_UNGUELTIG, "Ungültiger Stichtag für Rabattprüfung.");
    }
    stichtag = eingabe.stichtag;
  }

  const verwendete = eingabe.verwendeteEinmalRabatte instanceof Set
    ? eingabe.verwendeteEinmalRabatte
    : (Array.isArray(eingabe.verwendeteEinmalRabatte) ? new Set(eingabe.verwendeteEinmalRabatte) : null);

  const rohListe = Array.isArray(eingabe.rabatte) ? eingabe.rabatte : [];
  if (rohListe.length > 100) {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.RABATT_UNGUELTIG, "Zu viele Rabatte (maximal 100).");
  }
  const normiert = rohListe.map((r, i) => normalisiereRabattEintrag(r, i));

  /** @type {Array<Record<string, any>>} */
  const historie = [];
  const standardAktiv = [];
  const individuellProzentAktiv = [];
  const festbetragAktiv = [];

  for (const r of normiert) {
    const status = pruefeRabattAktiv(r, stichtag, verwendete);
    if (!status.aktiv) {
      historie.push({
        id: r.id,
        grund: r.grund,
        art: r.art,
        kategorie: r.kategorie,
        dauer: r.dauer,
        ziel: r.ziel,
        quelle: r.quelle,
        gueltigAb: r.gueltigAb,
        gueltigBis: r.gueltigBis,
        prozent: r.prozent,
        nominalCent: r.betragCentBig !== null ? sichereCentZahl(r.betragCentBig, "nominalCent") : null,
        basisCent: 0,
        abzugCent: 0,
        restCent: null,
        status: status.status,
        hinweis: status.grund,
      });
      continue;
    }
    if (r.kategorie === "standard") {
      standardAktiv.push(r);
    } else if (r.art === "prozent") {
      individuellProzentAktiv.push(r);
    } else {
      festbetragAktiv.push(r);
    }
  }

  let restRabattfaehig = rabattfaehigBasisBig;
  let restNichtRabattfaehig = nichtRabattfaehigBasisBig;

  // Stufe 1: Nur der höchste aktive Standardrabatt gewinnt (nie kumuliert!).
  standardAktiv.sort((a, b) => (b.prozent - a.prozent) || a.id.localeCompare(b.id));
  if (standardAktiv.length > 0) {
    const gewinner = standardAktiv[0];
    const basis = restRabattfaehig;
    const abzug = prozentRabattHalfUpCent(basis, gewinner.prozent);
    restRabattfaehig -= abzug;
    historie.push({
      id: gewinner.id,
      grund: gewinner.grund,
      art: gewinner.art,
      kategorie: gewinner.kategorie,
      dauer: gewinner.dauer,
      ziel: gewinner.ziel,
      quelle: gewinner.quelle,
      gueltigAb: gewinner.gueltigAb,
      gueltigBis: gewinner.gueltigBis,
      prozent: gewinner.prozent,
      nominalCent: null,
      basisCent: sichereCentZahl(basis, "basisCent"),
      abzugCent: sichereCentZahl(abzug, "abzugCent"),
      restCent: sichereCentZahl(restRabattfaehig, "restCent"),
      status: "angewendet",
      hinweis: standardAktiv.length > 1
        ? "Höchster Standardrabatt ausgewählt (keine Kumulation)."
        : null,
    });
    for (let i = 1; i < standardAktiv.length; i += 1) {
      const verdraengt = standardAktiv[i];
      historie.push({
        id: verdraengt.id,
        grund: verdraengt.grund,
        art: verdraengt.art,
        kategorie: verdraengt.kategorie,
        dauer: verdraengt.dauer,
        ziel: verdraengt.ziel,
        quelle: verdraengt.quelle,
        gueltigAb: verdraengt.gueltigAb,
        gueltigBis: verdraengt.gueltigBis,
        prozent: verdraengt.prozent,
        nominalCent: null,
        basisCent: sichereCentZahl(basis, "basisCent"),
        abzugCent: 0,
        restCent: sichereCentZahl(restRabattfaehig, "restCent"),
        status: "verdraengt_durch_hoeheren_standardrabatt",
        hinweis: `Verdrängt durch höheren Standardrabatt '${gewinner.id}' (${gewinner.prozent} %).`,
      });
    }
  }

  // Stufe 2: Aktive individuelle Prozentrabatte (multiplikativ auf verbleibende rabattfähige Basis).
  for (const r of individuellProzentAktiv) {
    const basis = restRabattfaehig;
    const abzug = prozentRabattHalfUpCent(basis, r.prozent);
    restRabattfaehig -= abzug;
    historie.push({
      id: r.id,
      grund: r.grund,
      art: r.art,
      kategorie: r.kategorie,
      dauer: r.dauer,
      ziel: r.ziel,
      quelle: r.quelle,
      gueltigAb: r.gueltigAb,
      gueltigBis: r.gueltigBis,
      prozent: r.prozent,
      nominalCent: null,
      basisCent: sichereCentZahl(basis, "basisCent"),
      abzugCent: sichereCentZahl(abzug, "abzugCent"),
      restCent: sichereCentZahl(restRabattfaehig, "restCent"),
      status: "angewendet",
      hinweis: null,
    });
  }

  // Stufe 3: Aktive Festbetragsabzüge in Cent (Untergrenze immer 0 Cent).
  for (const r of festbetragAktiv) {
    const basis = r.ziel === "gesamt" ? (restRabattfaehig + restNichtRabattfaehig) : restRabattfaehig;
    let abzug = r.betragCentBig > basis ? basis : r.betragCentBig;
    if (abzug < 0n) abzug = 0n;
    const abzugAufRabattfaehig = abzug > restRabattfaehig ? restRabattfaehig : abzug;
    restRabattfaehig -= abzugAufRabattfaehig;
    const abzugAufNichtRabattfaehig = abzug - abzugAufRabattfaehig;
    if (abzugAufNichtRabattfaehig > 0n) {
      restNichtRabattfaehig -= abzugAufNichtRabattfaehig;
    }
    const gekappt = abzug < r.betragCentBig;
    historie.push({
      id: r.id,
      grund: r.grund,
      art: r.art,
      kategorie: r.kategorie,
      dauer: r.dauer,
      ziel: r.ziel,
      quelle: r.quelle,
      gueltigAb: r.gueltigAb,
      gueltigBis: r.gueltigBis,
      prozent: null,
      nominalCent: sichereCentZahl(r.betragCentBig, "nominalCent"),
      basisCent: sichereCentZahl(basis, "basisCent"),
      abzugCent: sichereCentZahl(abzug, "abzugCent"),
      restCent: sichereCentZahl(r.ziel === "gesamt" ? (restRabattfaehig + restNichtRabattfaehig) : restRabattfaehig, "restCent"),
      status: "angewendet",
      hinweis: gekappt ? "Abzug auf 0 Cent Untergrenze begrenzt." : null,
    });
  }

  const gesamtBasisBig = rabattfaehigBasisBig + nichtRabattfaehigBasisBig;
  const nettoBig = restRabattfaehig + restNichtRabattfaehig;
  const abzugBig = gesamtBasisBig - nettoBig;

  return tiefEinfrieren({
    zwischensummeCent: sichereCentZahl(gesamtBasisBig, "zwischensummeCent"),
    rabattfaehigBasisCent: sichereCentZahl(rabattfaehigBasisBig, "rabattfaehigBasisCent"),
    nichtRabattfaehigBasisCent: sichereCentZahl(nichtRabattfaehigBasisBig, "nichtRabattfaehigBasisCent"),
    rabattAbzugCent: sichereCentZahl(abzugBig, "rabattAbzugCent"),
    rabattfaehigRestCent: sichereCentZahl(restRabattfaehig, "rabattfaehigRestCent"),
    nichtRabattfaehigRestCent: sichereCentZahl(restNichtRabattfaehig, "nichtRabattfaehigRestCent"),
    nettoCent: sichereCentZahl(nettoBig, "nettoCent"),
    nettoEuroText: bigIntCentZuEuroText(nettoBig),
    rabattHistorie: historie,
  });
}

function aufloesenPreisversion(eingabe, monat) {
  if (eingabe.preisversion !== undefined && eingabe.preisversion !== null) {
    if (typeof eingabe.preisversion !== "string" || !preisversionBekannt(eingabe.preisversion)) {
      throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.PREISVERSION_UNBEKANNT, "Unbekannte Preisversion.");
    }
    return eingabe.preisversion;
  }
  if (istObjekt(eingabe.mandant)) {
    return preisversionImMonat(eingabe.mandant, monat);
  }
  return AKTUELLE_PREISVERSION;
}

function standardRabatteAusPreisErgebnis(rechnung, version, segmentMonat, zahlweise) {
  const ergebnis = [];
  const basis = basisKonditionenAusPreis({ rechnung, gestaltung: {} }, segmentMonat);
  for (const b of basis) {
    const artTeil = b.id.replace(/^preismodell:/, "");
    if (artTeil === "individuell") continue;
    // `preise.mjs` liefert `rabatt.bis` exklusiv (Monatserster nach Ablauf); hier auf inklusives `gueltigBis` umrechnen.
    const inklusivBis = artTeil === "pilot" && rechnung.rabatt && istGueltigerKalendertag(rechnung.rabatt.bis)
      ? kalenderTageAddieren(rechnung.rabatt.bis, -1)
      : (istGueltigerKalendertag(b.gueltigBis) ? b.gueltigBis : null);
    ergebnis.push({
      id: b.id,
      grund: artTeil === "jahresvorauszahlung"
        ? "Standardrabatt Jahresvorauszahlung"
        : artTeil === "pilot"
          ? "Standardrabatt Pilot/Pilotfolge"
          : `Standardrabatt ${artTeil}`,
      art: "prozent",
      kategorie: "standard",
      dauer: artTeil === "pilot" ? "befristet" : "dauerhaft",
      ziel: "rabattfaehig",
      quelle: "preismodell",
      prozent: b.prozent,
      gueltigAb: artTeil === "pilot" && istGueltigerKalendertag(b.gueltigAb) ? b.gueltigAb : null,
      gueltigBis: inklusivBis,
    });
  }
  // Falls Jahresvorauszahlung in einem Pilotmonat ebenfalls berechtigt war, als konkurrierenden Standardkandidaten ergänzen,
  // damit die Verdrängung in `rabattHistorie` transparent dokumentiert ist.
  const jahresProzent = version.rabatte && version.rabatte.jahresvorauszahlungProzent;
  if (
    zahlweise === "jahr"
    && typeof jahresProzent === "number"
    && jahresProzent > 0
    && !ergebnis.some((x) => x.id === "preismodell:jahresvorauszahlung")
  ) {
    ergebnis.push({
      id: "preismodell:jahresvorauszahlung",
      grund: "Standardrabatt Jahresvorauszahlung",
      art: "prozent",
      kategorie: "standard",
      dauer: "dauerhaft",
      ziel: "rabattfaehig",
      quelle: "preismodell",
      prozent: jahresProzent,
      gueltigAb: null,
      gueltigBis: null,
    });
  }
  return ergebnis;
}

function positionAusPreisPosten(p, version, { von, bis, aktiveTage, monatsTage, preisversionId, tarifId, kostenfrei }) {
  const istEinmalig = p.einmalig === true || NICHT_ANTEILIGE_ARTEN.has(p.art);
  const rohMonatCentBig = BigInt(Math.max(0, zuCent(p.betrag)));
  const effZaehler = istEinmalig ? monatsTage : aktiveTage;
  const effNenner = monatsTage;
  const anteilCentBig = kostenfrei ? 0n : anteilHalfUpCent(rohMonatCentBig, effZaehler, effNenner);
  const rabattOk = !kostenfrei && istPostenRabattfaehig(version, p);
  const mengeZahl = typeof p.menge === "number" && Number.isFinite(p.menge) && p.menge > 0 ? p.menge : 1;
  const einzelCentBig = p.einzel !== undefined
    ? BigInt(Math.max(0, zuCent(p.einzel)))
    : (mengeZahl === 1 ? anteilCentBig : rohMonatCentBig);
  return {
    art: String(p.art || "sonderposition"),
    ...(p.id !== undefined ? { id: String(p.id) } : {}),
    text: String(p.text || p.art || "Leistung"),
    mengeZahl,
    einmalig: istEinmalig,
    rabattfaehig: rabattOk,
    zeitraumVon: von,
    zeitraumBis: bis,
    anteilZaehler: effZaehler,
    anteilNenner: effNenner,
    monatsBetragCent: sichereCentZahl(rohMonatCentBig, "monatsBetragCent"),
    einzelCent: sichereCentZahl(einzelCentBig, "einzelCent"),
    betragCent: sichereCentZahl(anteilCentBig, "betragCent"),
    betragEuroText: bigIntCentZuEuroText(anteilCentBig),
    preisversion: preisversionId,
    tarif: tarifId,
    herkunft: "preismodell",
    ...(p.status !== undefined ? { status: String(p.status) } : {}),
    ...(p.credits !== undefined ? { credits: Number(p.credits) } : {}),
  };
}

/**
 * Berechnet einen Abrechnungsmonat exakt über `preise.mjs` (inkl. historischer
 * Preisversionen, individueller Sonderpreise, untermonatiger Pro-rata-Wechsel
 * und verbindlicher Rabattreihenfolge) und liefert einen tief eingefrorenen,
 * SHA-256-versiegelten Snapshot.
 *
 * @param {{
 *   abrechnungsMonat: string,
 *   stichtag?: string,
 *   preisversion?: string,
 *   mandant?: Record<string, any>,
 *   segmente?: Array<Record<string, any>>,
 *   rabatte?: Array<Record<string, any>>,
 *   verwendeteEinmalRabatte?: Set<string>|string[]|null,
 *   einmalPositionen?: Array<Record<string, any>>,
 *   zeitzone?: "Europe/Berlin"|"UTC",
 *   [key: string]: any,
 * }} eingabe
 */
export function berechnungErstellen(eingabe) {
  if (!istObjekt(eingabe) || hatProtokey(eingabe)) {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Berechnungseingabe.");
  }
  const monat = eingabe.abrechnungsMonat;
  if (!istGueltigerMonat(monat)) {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.DATUM_UNGUELTIG, "abrechnungsMonat muss im Format JJJJ-MM vorliegen.");
  }
  const grenzen = monatsGrenzen(monat);
  const zeitzone = eingabe.zeitzone || "Europe/Berlin";
  const stichtag = eingabe.stichtag !== undefined && eingabe.stichtag !== null
    ? kalenderTagInZeitzone(eingabe.stichtag, zeitzone)
    : grenzen.von;

  const rohSegmente = Array.isArray(eingabe.segmente) && eingabe.segmente.length > 0
    ? eingabe.segmente
    : [eingabe];

  if (rohSegmente.length > 31) {
    throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.SEGMENT_KONFLIKT, "Maximal 31 Segmente pro Abrechnungsmonat zulässig.");
  }

  // Segmente normalisieren, Kalendertage prüfen und Überlappungen fail-closed abweisen.
  const normSegmente = rohSegmente.map((seg, idx) => {
    if (!istObjekt(seg) || hatProtokey(seg)) {
      throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.EINGABE_UNGUELTIG, `Segment[${idx}] ist ungültig.`);
    }
    const von = seg.von !== undefined ? kalenderTagInZeitzone(seg.von, zeitzone) : grenzen.von;
    const bis = seg.bis !== undefined ? kalenderTagInZeitzone(seg.bis, zeitzone) : grenzen.bis;
    if (von < grenzen.von || bis > grenzen.bis || von > bis) {
      throw new AbrechnungPreisFehler(
        ABRECHNUNG_PREIS_FEHLERCODES.DATUM_UNGUELTIG,
        `Segment[${idx}] liegt außerhalb des Abrechnungsmonats ${monat}.`,
      );
    }
    return { seg, von, bis, aktiveTage: kalenderTageInklusive(von, bis) };
  }).sort((a, b) => a.von.localeCompare(b.von) || a.bis.localeCompare(b.bis));

  for (let i = 1; i < normSegmente.length; i += 1) {
    if (normSegmente[i].von <= normSegmente[i - 1].bis) {
      throw new AbrechnungPreisFehler(
        ABRECHNUNG_PREIS_FEHLERCODES.SEGMENT_KONFLIKT,
        "Untermonatige Segmente dürfen sich nicht überlappen.",
      );
    }
  }

  const allePositionen = [];
  const segmentBerichte = [];
  const verwendetePreisversionen = new Set();
  const expliziteRabatte = Array.isArray(eingabe.rabatte) ? eingabe.rabatte : [];
  const expliziteStandardRabatte = expliziteRabatte.filter((r) => istObjekt(r) && r.kategorie === "standard");
  const expliziteNichtStandardRabatte = expliziteRabatte.filter((r) => !istObjekt(r) || r.kategorie !== "standard");
  const mehrSegmentig = normSegmente.length > 1;
  let nachStandardRabattfaehigBig = 0n;
  let nachStandardNichtRabattfaehigBig = 0n;
  const standardRabattHistorie = [];

  for (let segIdx = 0; segIdx < normSegmente.length; segIdx += 1) {
    const { seg, von, bis, aktiveTage } = normSegmente[segIdx];
    const pvId = aufloesenPreisversion({
      preisversion: seg.preisversion ?? eingabe.preisversion,
      mandant: seg.mandant ?? eingabe.mandant,
    }, monat);
    verwendetePreisversionen.add(pvId);
    const v = preisversion(pvId);

    const mandantObj = istObjekt(seg.mandant) ? seg.mandant : (istObjekt(eingabe.mandant) ? eingabe.mandant : null);
    const tarifId = typeof seg.tarif === "string" && seg.tarif
      ? seg.tarif
      : (mandantObj ? (tarifImMonat(mandantObj, monat) || "pro") : "pro");
    if (!tarifVon(v, tarifId)) {
      throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.EINGABE_UNGUELTIG, `Unbekannter Tarif '${tarifId}' in Preisversion ${pvId}.`);
    }

    const basisMandantRabatt = mandantObj ? rabattEingaben(pvId, mandantObj, monat) : {};
    const mandantIntel = mandantObj ? intelligenceRechnungsEingaben(pvId, mandantObj, monat) : {};
    const effIntelligence = seg.intelligence !== undefined ? seg.intelligence : mandantIntel.intelligence;
    const effCreditPakete = seg.creditPakete !== undefined
      ? seg.creditPakete
      : (segIdx === 0 ? mandantIntel.creditPakete : undefined);
    const effCreditNachbuchungen = Array.isArray(seg.creditNachbuchungen)
      ? seg.creditNachbuchungen
      : (segIdx === 0 ? mandantIntel.creditNachbuchungen : undefined);
    const zahlweise = seg.zahlweise ?? basisMandantRabatt.zahlweise ?? "monat";
    const pilotrabatt = seg.pilotrabatt !== undefined ? seg.pilotrabatt : (basisMandantRabatt.pilotrabatt ?? null);
    const pruefStichtag = seg.stichtag !== undefined ? kalenderTagInZeitzone(seg.stichtag, zeitzone) : stichtag;

    const rechnung = preisRechnen(pvId, {
      tarif: tarifId,
      planer: seg.planer ?? (mandantObj && mandantObj.planer) ?? 1,
      ...(seg.betriebsleiter !== undefined ? { betriebsleiter: seg.betriebsleiter } : {}),
      standortPersonen: Array.isArray(seg.standortPersonen) ? seg.standortPersonen : [],
      ...(seg.standorte !== undefined ? { standorte: seg.standorte } : {}),
      ...(seg.aktiveMitarbeiter !== undefined ? { aktiveMitarbeiter: seg.aktiveMitarbeiter } : {}),
      ...(Array.isArray(seg.pakete) ? { pakete: seg.pakete } : {}),
      ...(seg.inklusivPaket !== undefined ? { inklusivPaket: seg.inklusivPaket } : {}),
      ...(Array.isArray(seg.inklusivPakete) ? { inklusivPakete: seg.inklusivPakete } : {}),
      ...(Array.isArray(seg.addons) ? { addons: seg.addons } : {}),
      ...(seg.support !== undefined ? { support: seg.support } : {}),
      ...(effIntelligence !== undefined && effIntelligence !== null ? { intelligence: effIntelligence } : {}),
      ...(effCreditPakete !== undefined ? { creditPakete: effCreditPakete } : {}),
      ...(Array.isArray(effCreditNachbuchungen) ? { creditNachbuchungen: effCreditNachbuchungen } : {}),
      ...(seg.individuelleEinheiten !== undefined ? { individuelleEinheiten: seg.individuelleEinheiten } : {}),
      ...(Array.isArray(seg.einmalig) ? { einmalig: seg.einmalig } : {}),
      ...(seg.berechenbar ? { berechenbar: seg.berechenbar } : {}),
      ...(seg.bestandsschutz !== undefined ? { bestandsschutz: seg.bestandsschutz } : {}),
      ...(seg.testbetrieb !== undefined ? { testbetrieb: seg.testbetrieb } : {}),
      ...(seg.istPilot !== undefined ? { istPilot: seg.istPilot } : {}),
      ...(seg.testphaseTag !== undefined ? { testphaseTag: seg.testphaseTag } : {}),
      ...(seg.testphaseStartDatum !== undefined ? { testphaseStartDatum: seg.testphaseStartDatum } : {}),
      ...(seg.testphase !== undefined ? { testphase: seg.testphase } : {}),
      ...(seg.override !== undefined ? { override: seg.override } : {}),
      zahlweise,
      pilotrabatt,
      stichtag: pruefStichtag,
    });

    const tp = rechnung.testphase && typeof rechnung.testphase === "object" ? rechnung.testphase : null;
    /* Legacy-Testbetrieb (ohne § 11 D-07 `testphase`) und Freimonat setzen den ganzen Monat auf 0 €;
       bei `testphase` sind nur die von `preise.mjs` markierten Posten kostenfrei (z. B. `grund`, nicht KI/Einmaliges). */
    const kostenfreiDurchVertrag = (rechnung.testbetrieb === true && !tp)
      || rechnung.freimonat === true
      || rechnung.freimonatAngewendet === true;
    const tpBlockiertGrund = Boolean(
      tp && (
        (tp.aktiv && tp.grundtarifKostenlos)
        || (tp.abgelaufen && tp.status !== "umgewandelt")
        || (Array.isArray(rechnung.posten) && rechnung.posten.some(
          (p) => p && p.art === "grund" && (p.kostenlosDurchTestphase || p.nichtAutomatischUmgewandelt),
        ))
      ),
    );
    const segPositionen = [];

    // Sonderpreis ersetzt ausschließlich den wiederkehrenden Tarifanteil; KI & Einmalposten bleiben unverändert erhalten.
    const sonder = istObjekt(seg.sonderpreis) ? seg.sonderpreis : null;
    if (sonder) {
      if (!tpBlockiertGrund) {
        const sonderMonatCentBig = sonder.monatsBetragCent !== undefined
          ? zuBigIntCent(sonder.monatsBetragCent, "sonderpreis.monatsBetragCent")
          : BigInt(zuCent(Number(sonder.monatsBetragEuro)));
        if (sonderMonatCentBig < 0n) {
          throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.EINGABE_UNGUELTIG, "Sonderpreis darf nicht negativ sein.");
        }
        const effSonderCentBig = kostenfreiDurchVertrag ? 0n : anteilHalfUpCent(sonderMonatCentBig, aktiveTage, grenzen.tage);
        const sonderText = typeof sonder.bezeichnung === "string" && saubererText(sonder.bezeichnung, 240)
          ? sonder.bezeichnung
          : "Individuell vereinbarter Monatspreis";
        segPositionen.push({
          art: "grund",
          text: sonderText,
          mengeZahl: 1,
          einmalig: false,
          rabattfaehig: !kostenfreiDurchVertrag && sonder.rabattfaehig === true,
          zeitraumVon: von,
          zeitraumBis: bis,
          anteilZaehler: aktiveTage,
          anteilNenner: grenzen.tage,
          monatsBetragCent: sichereCentZahl(sonderMonatCentBig, "monatsBetragCent"),
          einzelCent: sichereCentZahl(effSonderCentBig, "einzelCent"),
          betragCent: sichereCentZahl(effSonderCentBig, "betragCent"),
          betragEuroText: bigIntCentZuEuroText(effSonderCentBig),
          preisversion: pvId,
          tarif: tarifId,
          herkunft: "sonderpreis",
        });
      }
      for (const p of Array.isArray(rechnung.posten) ? rechnung.posten : []) {
        if (!p || typeof p !== "object") continue;
        if (p.kostenlosDurchTestphase || p.nichtAutomatischUmgewandelt) continue;
        if (p.status === "nicht berechnet" || p.status === "inklusive" || String(p.status || "").startsWith("in ")) continue;
        if (NICHT_RABATTFAEHIGE_ARTEN.has(p.art) || p.einmalig === true) {
          segPositionen.push(positionAusPreisPosten(p, v, {
            von, bis, aktiveTage, monatsTage: grenzen.tage, preisversionId: pvId, tarifId, kostenfrei: kostenfreiDurchVertrag,
          }));
        }
      }
    } else {
      for (const p of Array.isArray(rechnung.posten) ? rechnung.posten : []) {
        if (!p || typeof p !== "object") continue;
        if (p.kostenlosDurchTestphase || p.nichtAutomatischUmgewandelt) continue;
        if (p.status === "nicht berechnet") continue;
        if (p.art === "paket" && (p.status === "inklusive" || String(p.status || "").startsWith("in "))) continue;
        if (p.betrag === 0 && !p.kostenlosDurchOverride) continue;
        segPositionen.push(positionAusPreisPosten(p, v, {
          von, bis, aktiveTage, monatsTage: grenzen.tage, preisversionId: pvId, tarifId, kostenfrei: kostenfreiDurchVertrag,
        }));
      }
    }

    let segRabattfaehigBig = 0n;
    let segNichtRabattfaehigBig = 0n;
    for (const pos of segPositionen) {
      allePositionen.push(pos);
      if (pos.rabattfaehig) {
        segRabattfaehigBig += BigInt(pos.betragCent);
      } else {
        segNichtRabattfaehigBig += BigInt(pos.betragCent);
      }
    }

    // Standardrabatte strikt je Segment auf dessen eigene rabattfähige Basis anwenden (kein Überschwappen zwischen Segmenten!).
    if (!kostenfreiDurchVertrag && (segRabattfaehigBig > 0n || segNichtRabattfaehigBig > 0n)) {
      const segStandardKandidaten = standardRabatteAusPreisErgebnis(rechnung, v, von.slice(0, 7), zahlweise);
      if (segStandardKandidaten.length > 0 || expliziteStandardRabatte.length > 0) {
        const segRabatt = rabatteAnwenden({
          rabattfaehigBasisCent: segRabattfaehigBig,
          nichtRabattfaehigBasisCent: segNichtRabattfaehigBig,
          stichtag: pruefStichtag,
          rabatte: [...segStandardKandidaten, ...expliziteStandardRabatte],
          verwendeteEinmalRabatte: eingabe.verwendeteEinmalRabatte || null,
        });
        nachStandardRabattfaehigBig += BigInt(segRabatt.rabattfaehigRestCent);
        nachStandardNichtRabattfaehigBig += BigInt(segRabatt.nichtRabattfaehigRestCent);
        for (const h of segRabatt.rabattHistorie) {
          standardRabattHistorie.push(mehrSegmentig ? { ...h, zeitraumVon: von, zeitraumBis: bis } : h);
        }
      } else {
        nachStandardRabattfaehigBig += segRabattfaehigBig;
        nachStandardNichtRabattfaehigBig += segNichtRabattfaehigBig;
      }
    } else {
      nachStandardRabattfaehigBig += segRabattfaehigBig;
      nachStandardNichtRabattfaehigBig += segNichtRabattfaehigBig;
    }

    segmentBerichte.push({
      von,
      bis,
      aktiveTage,
      tageImMonat: grenzen.tage,
      preisversion: pvId,
      istHistorisch: istHistorischePreisversion(pvId),
      tarif: tarifId,
      beschreibung: typeof seg.beschreibung === "string" && saubererText(seg.beschreibung, 160) ? seg.beschreibung : null,
      hatSonderpreis: Boolean(sonder),
      kostenfreiDurchVertrag,
      ...(tpBlockiertGrund ? { testphaseBlockiertGrund: true } : {}),
    });
  }

  // Zusätzliche explizite Einmalpositionen (nie anteilig, nie prozentual rabattierbar).
  if (Array.isArray(eingabe.einmalPositionen)) {
    for (let i = 0; i < eingabe.einmalPositionen.length; i += 1) {
      const ep = eingabe.einmalPositionen[i];
      if (!istObjekt(ep) || hatProtokey(ep) || !saubererText(ep.text, 240)) {
        throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.EINGABE_UNGUELTIG, `einmalPositionen[${i}] ist ungültig.`);
      }
      const mengeZahl = ep.menge === undefined ? 1 : ep.menge;
      if (!Number.isSafeInteger(mengeZahl) || mengeZahl <= 0) {
        throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.EINGABE_UNGUELTIG, `einmalPositionen[${i}].menge ist ungültig.`);
      }
      const einzelCentBig = zuBigIntCent(ep.einzelCent, `einmalPositionen[${i}].einzelCent`);
      if (einzelCentBig < 0n) {
        throw new AbrechnungPreisFehler(ABRECHNUNG_PREIS_FEHLERCODES.EINGABE_UNGUELTIG, `einmalPositionen[${i}].einzelCent darf nicht negativ sein.`);
      }
      const betragCentBig = einzelCentBig * BigInt(mengeZahl);
      allePositionen.push({
        art: typeof ep.art === "string" && saubererText(ep.art, 40) ? ep.art : "services",
        ...(typeof ep.id === "string" && saubererText(ep.id, 60) ? { id: ep.id } : {}),
        text: ep.text,
        mengeZahl,
        einmalig: true,
        rabattfaehig: false,
        zeitraumVon: grenzen.von,
        zeitraumBis: grenzen.bis,
        anteilZaehler: grenzen.tage,
        anteilNenner: grenzen.tage,
        monatsBetragCent: sichereCentZahl(betragCentBig, "monatsBetragCent"),
        einzelCent: sichereCentZahl(einzelCentBig, "einzelCent"),
        betragCent: sichereCentZahl(betragCentBig, "betragCent"),
        betragEuroText: bigIntCentZuEuroText(betragCentBig),
        preisversion: [...verwendetePreisversionen][0] || AKTUELLE_PREISVERSION,
        tarif: null,
        herkunft: "einmalposition",
      });
      nachStandardNichtRabattfaehigBig += betragCentBig;
    }
  }

  let rabattfaehigBasisBig = 0n;
  let nichtRabattfaehigBasisBig = 0n;
  for (const pos of allePositionen) {
    const betragBig = BigInt(pos.betragCent);
    if (pos.rabattfaehig) {
      rabattfaehigBasisBig += betragBig;
    } else {
      nichtRabattfaehigBasisBig += betragBig;
    }
  }

  const folgeRabattErgebnis = rabatteAnwenden({
    rabattfaehigBasisCent: nachStandardRabattfaehigBig,
    nichtRabattfaehigBasisCent: nachStandardNichtRabattfaehigBig,
    stichtag,
    rabatte: expliziteNichtStandardRabatte,
    verwendeteEinmalRabatte: eingabe.verwendeteEinmalRabatte || null,
  });

  const gesamtBasisBig = rabattfaehigBasisBig + nichtRabattfaehigBasisBig;
  const nettoBig = BigInt(folgeRabattErgebnis.nettoCent);
  const abzugBig = gesamtBasisBig - nettoBig;

  const basisSnapshot = {
    schemaVersion: BERECHNUNG_SCHEMA_VERSION,
    abrechnungsMonat: monat,
    stichtag,
    zeitzone,
    tageImMonat: grenzen.tage,
    preisversionen: [...verwendetePreisversionen].sort(),
    segmente: segmentBerichte,
    positionen: allePositionen,
    zwischensummeCent: sichereCentZahl(gesamtBasisBig, "zwischensummeCent"),
    rabattfaehigBasisCent: sichereCentZahl(rabattfaehigBasisBig, "rabattfaehigBasisCent"),
    nichtRabattfaehigBasisCent: sichereCentZahl(nichtRabattfaehigBasisBig, "nichtRabattfaehigBasisCent"),
    rabattAbzugCent: sichereCentZahl(abzugBig, "rabattAbzugCent"),
    nettoCent: sichereCentZahl(nettoBig, "nettoCent"),
    nettoEuroText: bigIntCentZuEuroText(nettoBig),
    rabattHistorie: [...standardRabattHistorie, ...folgeRabattErgebnis.rabattHistorie],
  };

  const snapshotSiegel = sha256Kanonisch(basisSnapshot);
  return tiefEinfrieren({
    ...basisSnapshot,
    snapshotSiegel,
  });
}

/**
 * Verifiziert das SHA-256-Siegel eines Berechnungssnapshots (Manipulationsprüfung).
 * @param {any} snapshot
 * @returns {{ ok: boolean, gueltig: boolean, erwartet: string|null, berechnet: string|null }}
 */
export function berechnungSiegelPruefen(snapshot) {
  if (!istObjekt(snapshot) || typeof snapshot.snapshotSiegel !== "string" || !/^[a-f0-9]{64}$/.test(snapshot.snapshotSiegel)) {
    return { ok: false, gueltig: false, erwartet: null, berechnet: null };
  }
  const kopie = { ...snapshot };
  const erwartet = kopie.snapshotSiegel;
  delete kopie.snapshotSiegel;
  let berechnet;
  try {
    berechnet = sha256Kanonisch(kopie);
  } catch {
    return { ok: false, gueltig: false, erwartet, berechnet: null };
  }
  const gueltig = berechnet === erwartet;
  return { ok: gueltig, gueltig, erwartet, berechnet };
}
