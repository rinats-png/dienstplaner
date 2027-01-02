/* ==========================================================================
   VERTRAGSANNAHME — Externer Hash-Anker (V4-09-A, Vorbereitung, dunkel)

   Ergänzt `server/lib/vertragsannahme.mjs` (`vertragsannahme:<raum>:<betrieb>`)
   um einen deterministischen, kanonischen SHA-256-Nachweis (Vertrags-ID,
   Versions-Hash, Zeitstempel, Hash-Verkettung zum Vorgänger-Anker) sowie eine
   optionale, fail-closed gesiegelte Ankerdatei (`vertragsannahme-anker.json`)
   außerhalb der gesicherten Datenablage (`CENTRIC_ZUSTAND` oder injizierter
   Pfad), angelehnt an `vertragsstatus-anker.json` (`vertragsstatus-ablage.mjs`).

   Schutzgrenzen bleiben unverändert:
   - KEINE Produktiv-Aktivierung, KEINE Verdrahtung in `daten.mjs`.
   - `FREIGEGEBENE_UNTERLAGEN` bleibt `null`, `SELBSTBUCHUNG_FREIGEGEBEN` bleibt `false`.
   - In der Ankerdatei stehen nur HMAC-Kennungen (kein Klartext-Raum-/Betriebsname,
     keine Personenkennung, kein Pfeffer).
   - Restrisiko: Ein gleichzeitiger Rollback von Store und lokaler Ankerdatei
     (bzw. Vollzugriff auf beide samt `CENTRIC_PFEFFER`) wird nur durch einen
     getrennten externen Anker (z. B. separates Backup/WORM- oder Remote-Zeuge)
     abgefangen.
   ========================================================================== */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { constants } from "node:fs";
import { access, lstat, mkdir, open, rename, rm } from "node:fs/promises";
import path from "node:path";
import { kettePruefen, annahmeLesen, annahmeSchreiben } from "./vertragsannahme.mjs";
import { vertragSchluessel } from "./vertragsstatus-ablage.mjs";

export const ANNAHME_ANKER_DATEI = "vertragsannahme-anker.json";
export const ANNAHME_ANKER_FORMAT = 1;
export const ANNAHME_NULL_HASH = "0".repeat(64);
export const ANKER_MAX_BYTES = 16 * 1024 * 1024;
const ANKER_LESE_CHUNK = 64 * 1024;

/**
 * Einheitliche POSIX-Rechte- und Besitzerprüfung für Ankerdateien (`0600` + eigene UID).
 * @param {import("node:fs").Stats} st
 */
export function ankerDateiRechtePruefen(st) {
  if (process.platform === "win32") {
    return { ok: true, code: "ANKER_DATEIRECHTE_NICHT_POSIX", modusOktal: null, dateiSchreibbar: null };
  }
  const mode = st.mode & 0o777;
  const modusOktal = `0${mode.toString(8).padStart(3, "0")}`;
  const dateiSchreibbar = (mode & 0o200) !== 0;
  if ((mode & 0o077) !== 0) {
    return { ok: false, code: "ANKER_DATEIRECHTE_ZU_OFFEN", modusOktal, dateiSchreibbar };
  }
  if (mode !== 0o600) {
    return { ok: false, code: "ANKER_DATEIRECHTE_UNGUELTIG", modusOktal, dateiSchreibbar };
  }
  if (typeof process.getuid === "function" && st.uid !== process.getuid()) {
    return { ok: false, code: "ANKER_DATEIBESITZER_FALSCH", modusOktal, dateiSchreibbar };
  }
  return { ok: true, code: "ANKER_DATEIRECHTE_OK", modusOktal, dateiSchreibbar };
}

/**
 * Liest aus einem bereits sicher geöffneten `FileHandle` maximal `maxBytes` Bytes in Chunks.
 * Bricht sofort fail-closed bei `maxBytes + 1` Bytes ab (schützt gegen TOCTOU-Größenwachstum)
 * und dekodiert erst nach bestandener Byte-Grenze als UTF-8.
 * @param {import("node:fs/promises").FileHandle} fh
 * @param {number} [maxBytes]
 * @returns {Promise<{ok: true, inhalt: string} | {ok: false, code: "ANKER_ZU_GROSS", inhalt: null}>}
 */
export async function ankerBegrenztLesen(fh, maxBytes = ANKER_MAX_BYTES) {
  const teile = [];
  let gesamt = 0;
  const grenze = maxBytes + 1;
  while (gesamt < grenze) {
    const verbleibend = grenze - gesamt;
    const schritt = Math.min(ANKER_LESE_CHUNK, verbleibend);
    const puffer = Buffer.allocUnsafe(schritt);
    const { bytesRead } = await fh.read(puffer, 0, schritt, null);
    if (bytesRead <= 0) break;
    gesamt += bytesRead;
    if (gesamt > maxBytes) {
      return { ok: false, code: "ANKER_ZU_GROSS", inhalt: null };
    }
    teile.push(bytesRead === schritt ? puffer : puffer.subarray(0, bytesRead));
  }
  return { ok: true, inhalt: Buffer.concat(teile, gesamt).toString("utf8") };
}

const ID_FORM = /^[0-9a-f]{32}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const VERTRAGS_ID_FORM = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/;
const ISO_EINGABE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/;
const ISO_KANON = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

const NACHWEIS_FELDER = Object.freeze([
  "nr", "vertragsId", "anzahl", "versionsHash", "kopfHash", "hashes", "zeitstempel", "vorgaengerHash", "nachweisHash",
]);
const EINTRAG_FELDER = Object.freeze([
  "anzahl", "kopfHash", "hashes", "versionsHash", "zeitstempel", "nachweisHash", "nachweise",
]);
const ANKER_FELDER = Object.freeze(["fassung", "id", "ids", "annahmen", "aktualisiert", "siegel"]);

const zufall = () => randomBytes(16).toString("hex");
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const genauFelder = (o, soll) => {
  const keys = Object.keys(o);
  return keys.length === soll.length && keys.every((k) => soll.includes(k));
};

export class VertragsannahmeAnkerFehler extends Error {
  /** @param {string} m */
  constructor(m) {
    super(m);
    this.code = "BESTAND_UNLESBAR";
    this.vertragsannahmeAnker = true;
  }
}

function kanonisch(x) {
  if (x === undefined) return "null";
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(kanonisch).join(",")}]`;
  return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${kanonisch(x[k])}`).join(",")}}`;
}

const sha256Kanonisch = (x) => createHash("sha256").update(kanonisch(x)).digest("hex");

const hexGleich = (a, b) => typeof a === "string" && typeof b === "string" && HEX64.test(a) && HEX64.test(b)
  && timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));

/** Strikte ISO-8601-Validierung inkl. Kalenderdatum und Zeitzone; gibt kanonisches UTC (`...sssZ`) zurück. */
function zeitstempelNormalisieren(wert) {
  if (typeof wert !== "string") throw new VertragsannahmeAnkerFehler("Vertragsannahme-Anker: Zeitstempel fehlt oder ist ungültig.");
  const m = ISO_EINGABE.exec(wert);
  if (!m) throw new VertragsannahmeAnkerFehler("Vertragsannahme-Anker: Zeitstempel muss ISO-8601 mit Zeitzone sein.");
  const jahr = Number(m[1]);
  const monat = Number(m[2]);
  const tag = Number(m[3]);
  const std = Number(m[4]);
  const min = Number(m[5]);
  const sek = Number(m[6]);
  const check = new Date(Date.UTC(jahr, monat - 1, tag));
  if (check.getUTCFullYear() !== jahr || check.getUTCMonth() !== monat - 1 || check.getUTCDate() !== tag
    || std > 23 || min > 59 || sek > 59) {
    throw new VertragsannahmeAnkerFehler("Vertragsannahme-Anker: Zeitstempel ist kein gültiger Kalendertag.");
  }
  if (m[8] !== "Z" && (Number(m[10]) > 23 || Number(m[11]) > 59)) {
    throw new VertragsannahmeAnkerFehler("Vertragsannahme-Anker: Zeitzonenversatz ist ungültig.");
  }
  const ms = Date.parse(wert);
  if (Number.isNaN(ms)) throw new VertragsannahmeAnkerFehler("Vertragsannahme-Anker: Zeitstempel nicht lesbar.");
  return new Date(ms).toISOString();
}

const isoKanonischGueltig = (s) => typeof s === "string" && ISO_KANON.test(s)
  && !Number.isNaN(Date.parse(s)) && new Date(Date.parse(s)).toISOString() === s;

const berechneVersionsHash = (hashes) => sha256Kanonisch(hashes);

/** Deterministischer SHA-256-Versions-Hash über eine unversehrte `vertragsannahme`-Kette. */
export function annahmeVersionsHash(kette) {
  if (!kettePruefen(kette)) throw new VertragsannahmeAnkerFehler("Vertragsannahme: Kette nicht unversehrt.");
  return berechneVersionsHash(kette.map((e) => e.hash));
}

const berechneNachweisHash = (n) => {
  const { nachweisHash: _h, ...rest } = n;
  void _h;
  return sha256Kanonisch(rest);
};

/**
 * Prüft einen einzelnen kanonischen Nachweis (und optional dessen Vertrags-ID und Vorgänger-Anker).
 * @param {any} nachweis
 * @param {{vertragsId?: string, vorgaenger?: any}} [opt]
 * @returns {{ok: true} | {ok: false, grund: string}}
 */
export function annahmeNachweisPruefen(nachweis, opt = {}) {
  const f = (/** @type {string} */ grund) => ({ ok: false, grund });
  if (!objekt(nachweis) || !genauFelder(nachweis, NACHWEIS_FELDER)) return f("Nachweis-Aufbau ungültig");
  if (!Number.isInteger(nachweis.nr) || nachweis.nr < 1) return f("Nachweis-Nummer ungültig");
  if (typeof nachweis.vertragsId !== "string" || !VERTRAGS_ID_FORM.test(nachweis.vertragsId)) return f("Vertrags-ID ungültig");
  if (opt.vertragsId !== undefined && nachweis.vertragsId !== opt.vertragsId) return f("Vertrags-ID weicht ab");
  if (!Number.isInteger(nachweis.anzahl) || nachweis.anzahl < 0) return f("Eintragsanzahl ungültig");
  if (!Array.isArray(nachweis.hashes) || nachweis.hashes.length !== nachweis.anzahl
    || !nachweis.hashes.every((h) => typeof h === "string" && HEX64.test(h))) return f("Hash-Liste ungültig");
  const sollKopf = nachweis.anzahl > 0 ? nachweis.hashes[nachweis.anzahl - 1] : ANNAHME_NULL_HASH;
  if (!hexGleich(nachweis.kopfHash, sollKopf)) return f("Kopf-Hash weicht ab");
  if (!hexGleich(nachweis.versionsHash, berechneVersionsHash(nachweis.hashes))) return f("Versions-Hash weicht ab");
  if (!isoKanonischGueltig(nachweis.zeitstempel)) return f("Zeitstempel ungültig");
  if (typeof nachweis.vorgaengerHash !== "string" || !HEX64.test(nachweis.vorgaengerHash)) return f("Vorgänger-Hash ungültig");
  if (nachweis.nr === 1 ? !hexGleich(nachweis.vorgaengerHash, ANNAHME_NULL_HASH) : hexGleich(nachweis.vorgaengerHash, ANNAHME_NULL_HASH)) {
    return f("Vorgänger-Hash passt nicht zur Nachweis-Nummer");
  }
  if (!hexGleich(nachweis.nachweisHash, berechneNachweisHash(nachweis))) return f("Nachweis-Hash weicht ab");

  if (opt.vorgaenger === null) {
    if (nachweis.nr !== 1 || !hexGleich(nachweis.vorgaengerHash, ANNAHME_NULL_HASH)) {
      return f("Erster Nachweis muss Nr. 1 mit Null-Vorgänger sein");
    }
  } else if (opt.vorgaenger !== undefined) {
    const pv = annahmeNachweisPruefen(opt.vorgaenger, { vertragsId: nachweis.vertragsId });
    if (pv.ok !== true) return f(`Vorgänger-Nachweis ungültig (${pv.grund})`);
    if (nachweis.vertragsId !== opt.vorgaenger.vertragsId) return f("Vertrags-ID weicht vom Vorgänger ab");
    if (nachweis.nr !== opt.vorgaenger.nr + 1) return f("Reihenfolge weicht vom Vorgänger ab");
    if (!hexGleich(nachweis.vorgaengerHash, opt.vorgaenger.nachweisHash)) return f("Vorgänger-Hash-Verkettung gebrochen");
    if (Date.parse(nachweis.zeitstempel) < Date.parse(opt.vorgaenger.zeitstempel)) return f("Zeitstempel-Rücksprung");
    if (nachweis.anzahl < opt.vorgaenger.anzahl) return f("Kürzung oder Rücksprung");
    for (let i = 0; i < opt.vorgaenger.anzahl; i++) {
      if (nachweis.hashes[i] !== opt.vorgaenger.hashes[i]) return f(`Hash-Abweichung bei Eintrag ${i + 1}`);
    }
    if (nachweis.anzahl === opt.vorgaenger.anzahl) return f("Nachweis verlängert den Vorgänger nicht");
  }
  return { ok: true };
}

/**
 * Prüft eine vollständige Nachweiskette (lückenlos ab Nr. 1, monoton steigende Zeit und Länge).
 * @param {any} nachweise
 * @param {{vertragsId?: string}} [opt]
 * @returns {{ok: true} | {ok: false, grund: string}}
 */
export function annahmeNachweisKettePruefen(nachweise, opt = {}) {
  const f = (/** @type {string} */ grund) => ({ ok: false, grund });
  if (!Array.isArray(nachweise) || nachweise.length === 0) return f("Nachweiskette leer oder ungültig");
  const erst = annahmeNachweisPruefen(nachweise[0], { vertragsId: opt.vertragsId, vorgaenger: null });
  if (erst.ok !== true) return erst;
  const id = nachweise[0].vertragsId;
  for (let i = 1; i < nachweise.length; i++) {
    const p = annahmeNachweisPruefen(nachweise[i], { vertragsId: id, vorgaenger: nachweise[i - 1] });
    if (p.ok !== true) return f(`Nachweis ${i + 1}: ${p.grund}`);
  }
  return { ok: true };
}

/**
 * Erstellt einen deterministischen kanonischen SHA-256-Nachweis für den aktuellen Kettenstand.
 * Mit `vorgaenger` werden Reihenfolge, Zeitstempel-Monotonie, Präfix-Unveränderlichkeit und Wachstum fail-closed geprüft.
 * @param {any[]} kette
 * @param {{vertragsId: string, zeitstempel?: string, vorgaenger?: any}} opt
 */
export function annahmeNachweisErstellen(kette, { vertragsId, zeitstempel = new Date().toISOString(), vorgaenger = null } = /** @type {any} */ ({})) {
  if (!kettePruefen(kette)) throw new VertragsannahmeAnkerFehler("Vertragsannahme: Kette nicht unversehrt, nicht verankert.");
  if (typeof vertragsId !== "string" || !VERTRAGS_ID_FORM.test(vertragsId)) {
    throw new VertragsannahmeAnkerFehler("Vertragsannahme-Anker: Vertrags-ID ungültig.");
  }
  const normZeit = zeitstempelNormalisieren(zeitstempel);
  const hashes = kette.map((e) => e.hash);
  const anzahl = hashes.length;
  const kopfHash = anzahl > 0 ? hashes[anzahl - 1] : ANNAHME_NULL_HASH;
  const versionsHash = berechneVersionsHash(hashes);

  let nr = 1;
  let vorgaengerHash = ANNAHME_NULL_HASH;
  if (vorgaenger !== null && vorgaenger !== undefined) {
    const pv = annahmeNachweisPruefen(vorgaenger, { vertragsId });
    if (pv.ok !== true) throw new VertragsannahmeAnkerFehler(`Vertragsannahme-Anker: Vorgänger ungültig (${pv.grund}).`);
    if (Date.parse(normZeit) < Date.parse(vorgaenger.zeitstempel)) {
      throw new VertragsannahmeAnkerFehler("Vertragsannahme-Anker lehnt Stand ab (Zeitstempel-Rücksprung).");
    }
    if (anzahl < vorgaenger.anzahl) {
      throw new VertragsannahmeAnkerFehler("Vertragsannahme-Anker lehnt Stand ab (Kürzung oder Rücksprung).");
    }
    for (let i = 0; i < vorgaenger.anzahl; i++) {
      if (hashes[i] !== vorgaenger.hashes[i]) {
        throw new VertragsannahmeAnkerFehler(`Vertragsannahme-Anker lehnt Stand ab (Hash-Abweichung bei Eintrag ${i + 1}).`);
      }
    }
    if (anzahl === vorgaenger.anzahl) {
      throw new VertragsannahmeAnkerFehler("Vertragsannahme-Anker lehnt Stand ab (Kette verlängert den Vorgänger nicht).");
    }
    nr = vorgaenger.nr + 1;
    vorgaengerHash = vorgaenger.nachweisHash;
  }

  const basis = { nr, vertragsId, anzahl, versionsHash, kopfHash, hashes, zeitstempel: normZeit, vorgaengerHash };
  return { ...basis, nachweisHash: berechneNachweisHash(basis) };
}

/* --------------------------------------------------------------------------
   Externer, HMAC-gesiegelter Dateianker (Muster vertragsstatus-anker.json)
   -------------------------------------------------------------------------- */

function pfefferPruefen(pfeffer) {
  const wert = pfeffer === undefined ? process.env.CENTRIC_PFEFFER : pfeffer;
  if (typeof wert !== "string" || wert.trim() === "") {
    throw new VertragsannahmeAnkerFehler("Vertragsannahme-Anker nicht prüfbar (CENTRIC_PFEFFER fehlt oder ist leer).");
  }
  return wert;
}

const ankerSiegelSchluessel = (pfeffer) => createHash("sha256").update(`centric-vertragsannahme-anker-v1:${pfeffer}`).digest();
const kennungsSchluessel = (pfeffer) => createHash("sha256").update(`centric-vertragsannahme-kennung-v1:${pfeffer}`).digest();
const annahmeSchluessel = (raum, mandantId) => `vertragsannahme:${vertragSchluessel(raum, mandantId).slice("vertrag:".length)}`;

/** HMAC-Kennung für Raum×Betrieb im externen Anker (kein Klartext im Zustandsverzeichnis). */
export const annahmeAnkerKennung = (raum, mandantId, pfeffer) => {
  vertragSchluessel(raum, mandantId);
  const p = pfefferPruefen(pfeffer);
  return createHmac("sha256", kennungsSchluessel(p)).update(`vertragsannahme|${raum}|${mandantId}`).digest("hex");
};

/** @param {any} anker @param {string} [pfeffer] */
export function annahmeAnkerSiegel(anker, pfeffer) {
  const p = pfefferPruefen(pfeffer);
  const { siegel: _s, ...rest } = anker;
  void _s;
  return createHmac("sha256", ankerSiegelSchluessel(p)).update(kanonisch(rest)).digest("hex");
}

/** @param {any} o @param {{pfeffer?: string}} [opt] */
export function annahmeAnkerValidieren(o, { pfeffer } = {}) {
  const p = pfefferPruefen(pfeffer);
  const kaputt = (w) => new VertragsannahmeAnkerFehler(`Vertragsannahme-Anker ${ANNAHME_ANKER_DATEI} ${w}.`);
  // Siegel per timingSafeEqual vor jeder Auswertung des Inhalts prüfen.
  if (!objekt(o) || typeof o.siegel !== "string" || !HEX64.test(o.siegel)) {
    throw kaputt("ist beschädigt");
  }
  let soll;
  try {
    soll = Buffer.from(annahmeAnkerSiegel(o, p), "hex");
  } catch {
    throw kaputt("ist beschädigt");
  }
  if (!timingSafeEqual(soll, Buffer.from(o.siegel, "hex"))) {
    throw kaputt("trägt ein falsches Siegel (verändert oder anderer Pfeffer)");
  }
  if (!genauFelder(o, ANKER_FELDER)
    || o.fassung !== ANNAHME_ANKER_FORMAT || !ID_FORM.test(o.id) || !Array.isArray(o.ids)
    || !o.ids.every((i) => ID_FORM.test(i)) || !o.ids.includes(o.id)
    || !objekt(o.annahmen)
    || (o.aktualisiert !== null && !isoKanonischGueltig(o.aktualisiert))) {
    throw kaputt("ist beschädigt");
  }
  for (const [k, e] of Object.entries(o.annahmen)) {
    if (!HEX64.test(k) || !objekt(e) || !genauFelder(e, EINTRAG_FELDER)) throw kaputt("ist beschädigt");
    const pk = annahmeNachweisKettePruefen(e.nachweise, { vertragsId: k });
    if (pk.ok !== true) throw kaputt(`hat beschädigte Nachweiskette (${pk.grund})`);
    const letzter = e.nachweise[e.nachweise.length - 1];
    if (e.anzahl !== letzter.anzahl
      || !hexGleich(e.kopfHash, letzter.kopfHash)
      || !hexGleich(e.versionsHash, letzter.versionsHash)
      || e.zeitstempel !== letzter.zeitstempel
      || !hexGleich(e.nachweisHash, letzter.nachweisHash)
      || kanonisch(e.hashes) !== kanonisch(letzter.hashes)) {
      throw kaputt("ist inkonsistent");
    }
  }
  return o;
}

/**
 * Einzelne Vertragsannahme-Kette gegen den externen Anker prüfen (fail-closed).
 * @param {string} raum @param {string} mandantId @param {any[]} kette @param {any} anker
 * @param {{pfeffer?: string}} [opt]
 * @returns {{ok: true} | {ok: false, grund: string}}
 */
export function annahmeAnkerPruefen(raum, mandantId, kette, anker, { pfeffer } = {}) {
  const f = (/** @type {string} */ grund) => ({ ok: false, grund });
  try { vertragSchluessel(raum, mandantId); } catch { return f("Kennung"); }
  if (!kettePruefen(kette)) return f("Vertragsannahme-Kette nicht unversehrt");
  if (anker === null || anker === undefined) return f("Anker fehlt");
  let a;
  let k;
  try {
    a = annahmeAnkerValidieren(anker, { pfeffer });
    k = annahmeAnkerKennung(raum, mandantId, pfeffer);
  } catch (e) { return f(/** @type {Error} */ (e).message); }
  if (!Object.hasOwn(a.annahmen, k)) return f("Anker fehlt für diese Vertragsannahme");
  const eintrag = a.annahmen[k];
  if (kette.length < eintrag.anzahl) return f("Anker weicht ab (Kürzung oder Rücksprung)");
  for (let i = 0; i < eintrag.anzahl; i++) {
    if (kette[i].hash !== eintrag.hashes[i]) return f(`Anker weicht ab (Hash-Abweichung bei Eintrag ${i + 1})`);
  }
  const prefixHashes = kette.slice(0, eintrag.anzahl).map((e) => e.hash);
  const sollKopf = eintrag.anzahl > 0 ? prefixHashes[eintrag.anzahl - 1] : ANNAHME_NULL_HASH;
  if (!hexGleich(sollKopf, eintrag.kopfHash)) return f("Anker weicht ab (Kopf-Hash)");
  if (!hexGleich(berechneVersionsHash(prefixHashes), eintrag.versionsHash)) return f("Anker weicht ab (Versions-Hash)");
  return { ok: true };
}

/** @param {{ankerPfad?: string, zustandVerz?: string, pfeffer?: string}} [opt] */
export async function annahmeAnkerPfad({ ankerPfad, zustandVerz, pfeffer } = {}) {
  if (typeof ankerPfad === "string" && ankerPfad.trim()) return path.resolve(ankerPfad);
  if (typeof zustandVerz === "string" && zustandVerz.trim()) return path.join(path.resolve(zustandVerz), ANNAHME_ANKER_DATEI);
  if (typeof process.env.CENTRIC_ZUSTAND === "string" && process.env.CENTRIC_ZUSTAND.trim()) {
    pfefferPruefen(pfeffer);
    const { zustandsVerzeichnis } = await import("./schluesselepoche.mjs");
    try { return path.join(zustandsVerzeichnis(), ANNAHME_ANKER_DATEI); }
    catch (e) { throw new VertragsannahmeAnkerFehler(/** @type {Error} */ (e).message); }
  }
  return null;
}

/** @param {{ankerPfad?: string, zustandVerz?: string, pfeffer?: string}} [opt] */
export async function annahmeAnkerLesen(opt = {}) {
  const ziel = await annahmeAnkerPfad(opt);
  if (!ziel) return null;
  let roh;
  let fh;
  try {
    const lst = await lstat(ziel);
    if (lst.isSymbolicLink() || !lst.isFile()) {
      throw new VertragsannahmeAnkerFehler(`Vertragsannahme-Anker ${ANNAHME_ANKER_DATEI} ist keine reguläre Datei.`);
    }
    fh = await open(ziel, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const st = await fh.stat();
    if (!st.isFile() || st.dev !== lst.dev || st.ino !== lst.ino) {
      throw new VertragsannahmeAnkerFehler(`Vertragsannahme-Anker ${ANNAHME_ANKER_DATEI} ist keine reguläre Datei.`);
    }
    const rechte = ankerDateiRechtePruefen(st);
    if (!rechte.ok) {
      if (rechte.code === "ANKER_DATEIRECHTE_ZU_OFFEN") {
        throw new VertragsannahmeAnkerFehler(`Vertragsannahme-Anker ${ANNAHME_ANKER_DATEI} hat zu lockere Dateirechte (erwartet 0600).`);
      }
      throw new VertragsannahmeAnkerFehler(`Vertragsannahme-Anker ${ANNAHME_ANKER_DATEI}: ${rechte.code} (erwartet 0600, eigener Besitzer).`);
    }
    if (st.size > ANKER_MAX_BYTES) {
      throw new VertragsannahmeAnkerFehler(`Vertragsannahme-Anker ${ANNAHME_ANKER_DATEI} überschreitet die Größenobergrenze.`);
    }
    const gelesen = await ankerBegrenztLesen(fh, ANKER_MAX_BYTES);
    if (!gelesen.ok) {
      throw new VertragsannahmeAnkerFehler(`Vertragsannahme-Anker ${ANNAHME_ANKER_DATEI} überschreitet die Größenobergrenze.`);
    }
    roh = gelesen.inhalt;
  } catch (e) {
    if (e instanceof VertragsannahmeAnkerFehler) throw e;
    if (/** @type {any} */ (e).code === "ENOENT") return null;
    throw new VertragsannahmeAnkerFehler(`Vertragsannahme-Anker nicht lesbar (${/** @type {any} */ (e).code || e}).`);
  } finally {
    if (fh) await fh.close();
  }
  let o = null;
  try { o = JSON.parse(roh); } catch { /* unten */ }
  return annahmeAnkerValidieren(o, { pfeffer: opt.pfeffer });
}

/** @type {Promise<any>} */
let ankerReihe = Promise.resolve();
/** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
function ankerNacheinander(fn) {
  const r = ankerReihe.then(fn, fn);
  ankerReihe = r.catch(() => {});
  return r;
}

/** @type {Promise<any>} */
let schreibReihe = Promise.resolve();
/** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
function schreibNacheinander(fn) {
  const r = schreibReihe.then(fn, fn);
  schreibReihe = r.catch(() => {});
  return r;
}

/**
 * Vertragsannahme-Kette atomar, idempotent und monoton im externen Anker vermerken.
 * @param {string} raum @param {string} mandantId @param {any[]} kette
 * @param {{ankerPfad?: string, zustandVerz?: string, pfeffer?: string, am?: string}} [opt]
 */
export function annahmeAnkerSchreiben(raum, mandantId, kette, opt = {}) {
  return ankerNacheinander(async () => {
    if (!kettePruefen(kette)) throw new VertragsannahmeAnkerFehler("Vertragsannahme: nicht unversehrt, nicht verankert.");
    const ziel = await annahmeAnkerPfad(opt);
    if (!ziel) return null;
    const p = pfefferPruefen(opt.pfeffer);
    const k = annahmeAnkerKennung(raum, mandantId, p);
    const normZeit = zeitstempelNormalisieren(opt.am ?? new Date().toISOString());
    const alt = await annahmeAnkerLesen({ ...opt, ankerPfad: ziel, pfeffer: p });

    let id = zufall();
    let ids = [id];
    /** @type {Record<string, any>} */
    let annahmen = {};
    let vorgaenger = null;
    let bisherigeNachweise = [];

    if (alt !== null) {
      id = alt.id;
      ids = [...alt.ids];
      annahmen = { ...alt.annahmen };
      if (Object.hasOwn(alt.annahmen, k)) {
        const eintragAlt = alt.annahmen[k];
        const abgleich = annahmeAnkerPruefen(raum, mandantId, kette, alt, { pfeffer: p });
        if (abgleich.ok !== true) throw new VertragsannahmeAnkerFehler(`Vertragsannahme-Anker lehnt Stand ab (${abgleich.grund}).`);
        if (Date.parse(normZeit) < Date.parse(eintragAlt.zeitstempel)) {
          throw new VertragsannahmeAnkerFehler("Vertragsannahme-Anker lehnt Stand ab (Zeitstempel-Rücksprung).");
        }
        if (kette.length === eintragAlt.anzahl) return alt;
        bisherigeNachweise = eintragAlt.nachweise;
        vorgaenger = bisherigeNachweise[bisherigeNachweise.length - 1];
      }
    }

    const nachweis = annahmeNachweisErstellen(kette, { vertragsId: k, zeitstempel: normZeit, vorgaenger });
    annahmen[k] = {
      anzahl: nachweis.anzahl,
      kopfHash: nachweis.kopfHash,
      hashes: nachweis.hashes,
      versionsHash: nachweis.versionsHash,
      zeitstempel: nachweis.zeitstempel,
      nachweisHash: nachweis.nachweisHash,
      nachweise: [...bisherigeNachweise, nachweis],
    };
    const basis = {
      fassung: ANNAHME_ANKER_FORMAT,
      id,
      ids,
      annahmen,
      aktualisiert: normZeit,
      siegel: "",
    };
    const fertig = { ...basis, siegel: annahmeAnkerSiegel(basis, p) };
    const json = JSON.stringify(fertig);
    if (Buffer.byteLength(json, "utf8") > ANKER_MAX_BYTES) {
      throw new VertragsannahmeAnkerFehler(`Vertragsannahme-Anker ${ANNAHME_ANKER_DATEI} überschreitet die Größenobergrenze.`);
    }
    const verz = path.dirname(ziel);
    /** @type {string | null} */
    let tmp = null;
    try {
      await mkdir(verz, { recursive: true, mode: 0o700 });
      tmp = `${ziel}.${process.pid}.${zufall()}.tmp`;
      const fh = await open(tmp, "wx", 0o600);
      try { await fh.writeFile(json); await fh.sync(); } finally { await fh.close(); }
      await rename(tmp, ziel);
      tmp = null;
      try { const dh = await open(verz, "r"); try { await dh.sync(); } finally { await dh.close(); } } catch { /* Windows */ }
    } catch (e) {
      if (tmp) await rm(tmp, { force: true }).catch(() => {});
      if (e instanceof VertragsannahmeAnkerFehler) throw e;
      throw new VertragsannahmeAnkerFehler(`Vertragsannahme-Anker nicht schreibbar (${/** @type {any} */ (e).code || e}).`);
    }
    return fertig;
  });
}

const ankerGewuenscht = (opt) => Boolean(opt && (opt.mitAnker === true || opt.ankerPfad || opt.zustandVerz));

/**
 * Opt-in-Lesehülle um `annahmeLesen` mit fail-closed Prüfung gegen den externen Hash-Anker.
 * @param {any} store @param {string} raum @param {string} mandantId
 * @param {{mitAnker?: boolean, ankerPfad?: string, zustandVerz?: string, pfeffer?: string}} [opt]
 * @returns {Promise<{ok: true, kette: any[], verankert?: boolean} | {ok: false, grund: string}>}
 */
export async function annahmeLesenVerankert(store, raum, mandantId, opt = {}) {
  const gelesen = await annahmeLesen(store, raum, mandantId);
  if (gelesen.ok !== true) return { ok: false, grund: "Vertragsannahme nicht lesbar oder Hashkette beschädigt" };
  if (!ankerGewuenscht(opt)) return { ok: true, kette: gelesen.kette };
  try {
    const ziel = await annahmeAnkerPfad(opt);
    if (!ziel) return { ok: true, kette: gelesen.kette, verankert: false };
    const anker = await annahmeAnkerLesen({ ...opt, ankerPfad: ziel });
    if (gelesen.kette.length === 0) {
      if (anker === null) return { ok: true, kette: [], verankert: false };
      const k = annahmeAnkerKennung(raum, mandantId, opt.pfeffer);
      if (!Object.hasOwn(anker.annahmen, k)) return { ok: true, kette: [], verankert: false };
      if (anker.annahmen[k].anzahl === 0) {
        const abLeer = annahmeAnkerPruefen(raum, mandantId, [], anker, { pfeffer: opt.pfeffer });
        return abLeer.ok === true ? { ok: true, kette: [], verankert: true } : { ok: false, grund: abLeer.grund };
      }
      return { ok: false, grund: "Anker weicht ab (Vertragsannahme fehlt oder ist leer, obwohl externer Anker einen Stand kennt)" };
    }
    const ab = annahmeAnkerPruefen(raum, mandantId, gelesen.kette, anker, { pfeffer: opt.pfeffer });
    if (ab.ok !== true) return { ok: false, grund: ab.grund };
    return { ok: true, kette: gelesen.kette, verankert: true };
  } catch (e) {
    return { ok: false, grund: /** @type {Error} */ (e).message };
  }
}

/**
 * Opt-in-Schreibhülle um `annahmeSchreiben` mit Vorab-Ankerprüfung, serieller Ausführung und Best-Effort-Rollback.
 * @param {any} store @param {string} raum @param {string} mandantId @param {any[]} kette
 * @param {{mitAnker?: boolean, ankerPfad?: string, zustandVerz?: string, pfeffer?: string, am?: string}} [opt]
 */
export function annahmeSchreibenVerankert(store, raum, mandantId, kette, opt = {}) {
  return schreibNacheinander(async () => {
    if (!kettePruefen(kette)) throw new VertragsannahmeAnkerFehler("Vertragsannahme: nicht unversehrt, nicht geschrieben.");
    const schluessel = annahmeSchluessel(raum, mandantId);
    const mitAnker = ankerGewuenscht(opt);
    let vorher = undefined;
    let ziel = null;

    if (mitAnker) {
      ziel = await annahmeAnkerPfad(opt);
      if (ziel) {
        const p = pfefferPruefen(opt.pfeffer);
        const anker = await annahmeAnkerLesen({ ...opt, ankerPfad: ziel, pfeffer: p });
        const k = annahmeAnkerKennung(raum, mandantId, p);
        if (anker !== null && Object.hasOwn(anker.annahmen, k)) {
          const abgleich = annahmeAnkerPruefen(raum, mandantId, kette, anker, { pfeffer: p });
          if (abgleich.ok !== true) throw new VertragsannahmeAnkerFehler(`Vertragsannahme-Anker lehnt Stand ab (${abgleich.grund}).`);
          const normZeit = zeitstempelNormalisieren(opt.am ?? new Date().toISOString());
          if (Date.parse(normZeit) < Date.parse(anker.annahmen[k].zeitstempel)) {
            throw new VertragsannahmeAnkerFehler("Vertragsannahme-Anker lehnt Stand ab (Zeitstempel-Rücksprung).");
          }
        }
      }
      vorher = await store.get(schluessel, { type: "json" });
    }

    const storeGeaendert = kette.length > 0;
    if (storeGeaendert) {
      await annahmeSchreiben(store, raum, mandantId, kette);
    } else {
      const alt = await annahmeLesen(store, raum, mandantId);
      if (!alt.ok) throw new VertragsannahmeAnkerFehler("Vertragsannahme: gespeicherte Kette nicht lesbar oder nicht unversehrt, nicht geschrieben.");
      if (alt.kette.length > 0) throw new VertragsannahmeAnkerFehler("Vertragsannahme: Kette verlängert den gespeicherten Stand nicht, nicht geschrieben.");
    }

    if (mitAnker && ziel) {
      try {
        await annahmeAnkerSchreiben(raum, mandantId, kette, { ...opt, ankerPfad: ziel });
      } catch (e) {
        if (storeGeaendert) {
          try {
            if (vorher === null || vorher === undefined) {
              if (typeof store.delete === "function") await store.delete(schluessel);
            } else {
              await store.setJSON(schluessel, vorher);
            }
          } catch { /* Rollback best-effort; ursprünglichen Fehler nicht verschlucken */ }
        }
        throw e;
      }
    }
  });
}

/* --------------------------------------------------------------------------
   Operative Selbstprüfung (nur lesend, ohne Pfade/Secrets/Kennungen)
   -------------------------------------------------------------------------- */

const SPEICHER_SCHLUESSEL_FORM = /^vertragsannahme:([A-Za-z0-9._-]{1,120}):([A-Za-z0-9._-]{1,120})$/;

const fehlerCodeAusValidierung = (nachricht) => {
  if (nachricht.includes("falsches Siegel")) return { code: "ANKER_SIEGEL_UNGUELTIG", siegelOk: false, ketteOk: null };
  if (nachricht.includes("Nachweiskette")) return { code: "ANKER_KETTE_UNGUELTIG", siegelOk: true, ketteOk: false };
  if (nachricht.includes("inkonsistent")) return { code: "ANKER_INKONSISTENT", siegelOk: true, ketteOk: false };
  return { code: "ANKER_BESCHAEDIGT", siegelOk: false, ketteOk: false };
};

/**
 * Prüft schreibfrei das nächste vorhandene Verzeichnis auf Les-/Schreib-/Durchlaufrecht und offene Rechte.
 * Gibt keine Dateipfade zurück.
 * @param {string} verz
 */
async function verzeichnisSelbstpruefen(verz) {
  let aktuell = path.resolve(verz);
  let fehltDirekt = false;
  for (;;) {
    try {
      const lst = await lstat(aktuell);
      if (!lst.isDirectory()) {
        return { ok: false, stufe: /** @type {"kritisch"} */ ("kritisch"), code: "ANKER_VERZEICHNIS_UNGUELTIG", schreibbar: false, rechteOk: false, vorhanden: !fehltDirekt };
      }
      const rechte = fehltDirekt ? (constants.W_OK | constants.X_OK) : (constants.R_OK | constants.W_OK | constants.X_OK);
      let schreibbar = false;
      try { await access(aktuell, rechte); schreibbar = true; } catch { schreibbar = false; }
      const posix = process.platform !== "win32";
      const offenSchreibbar = posix && (lst.mode & 0o022) !== 0 && (lst.mode & 0o1000) === 0;
      const rechteStrengOk = !posix || (lst.mode & 0o077) === 0;
      if (!schreibbar) {
        return { ok: false, stufe: /** @type {"kritisch"} */ ("kritisch"), code: "ANKER_NICHT_SCHREIBBAR", schreibbar: false, rechteOk: rechteStrengOk, vorhanden: !fehltDirekt };
      }
      if (offenSchreibbar && !fehltDirekt) {
        return { ok: false, stufe: /** @type {"kritisch"} */ ("kritisch"), code: "ANKER_VERZEICHNIS_ZU_OFFEN", schreibbar: true, rechteOk: false, vorhanden: true };
      }
      return {
        ok: fehltDirekt || rechteStrengOk,
        stufe: /** @type {"ok"|"warnung"} */ (fehltDirekt || rechteStrengOk ? "ok" : "warnung"),
        code: fehltDirekt ? "ANKER_VERZEICHNIS_NOCH_NICHT_ANGELEGT" : (rechteStrengOk ? "ANKER_VERZEICHNIS_OK" : "ANKER_VERZEICHNIS_RECHTE_WARNUNG"),
        schreibbar: true,
        rechteOk: fehltDirekt ? null : rechteStrengOk,
        vorhanden: !fehltDirekt,
      };
    } catch (e) {
      if (/** @type {any} */ (e).code !== "ENOENT") {
        return { ok: false, stufe: /** @type {"kritisch"} */ ("kritisch"), code: "ANKER_VERZEICHNIS_UNGUELTIG", schreibbar: false, rechteOk: null, vorhanden: false };
      }
      fehltDirekt = true;
      const oben = path.dirname(aktuell);
      if (oben === aktuell) {
        return { ok: false, stufe: /** @type {"kritisch"} */ ("kritisch"), code: "ANKER_NICHT_SCHREIBBAR", schreibbar: false, rechteOk: null, vorhanden: false };
      }
      aktuell = oben;
    }
  }
}

/**
 * Rein lesende, fail-closed Selbstprüfung des externen Vertragsannahme-Ankers für Betreiberkonsole/Diagnose.
 * Prüft Pfadtrennung, `CENTRIC_PFEFFER`, Verzeichnis-Schreibbarkeit, Dateityp (kein Symlink/FIFO/Verzeichnis),
 * `0600`-Dateirechte, effektive Les-/Schreibbarkeit, JSON, HMAC-Siegel, vollständige Nachweiskette und optional
 * den Abgleich gegen `vertragsannahme:*` im Store — ohne Pfade, Secrets, HMAC-Kennungen oder Raum-/Betriebsnamen auszugeben.
 * @param {{ankerPfad?: string, zustandVerz?: string, pfeffer?: string, erwarteDatei?: boolean, store?: any}} [opt]
 */
export async function annahmeAnkerSelbstpruefungMitStand(opt = {}) {
  const baue = (stufe, code, extra) => Object.freeze({
    ok: stufe === "ok",
    stufe,
    code,
    konfiguriert: false,
    vorhanden: false,
    pfefferVorhanden: false,
    dateiTypOk: null,
    dateiRechteOk: null,
    dateiSchreibbar: null,
    verzeichnisSchreibbar: null,
    verzeichnisRechteOk: null,
    siegelOk: null,
    ketteOk: null,
    eintraege: 0,
    nachweise: 0,
    aktualisiert: null,
    abgleich: null,
    ...extra,
  });
  const ergebnis = (selbstpruefung, dateirechte = null, ankerStand = null) => ({
    selbstpruefung,
    dateirechte,
    anker: ankerStand,
  });

  const pWert = opt.pfeffer === undefined ? process.env.CENTRIC_PFEFFER : opt.pfeffer;
  const pfefferVorhanden = typeof pWert === "string" && pWert.trim() !== "";
  const explizitZiel = typeof opt.ankerPfad === "string" && opt.ankerPfad.trim()
    ? path.resolve(opt.ankerPfad)
    : (typeof opt.zustandVerz === "string" && opt.zustandVerz.trim()
      ? path.join(path.resolve(opt.zustandVerz), ANNAHME_ANKER_DATEI)
      : null);
  const envZustand = typeof process.env.CENTRIC_ZUSTAND === "string" && process.env.CENTRIC_ZUSTAND.trim() !== "";

  if (!explizitZiel && !envZustand) {
    return ergebnis(baue("warnung", "ANKER_NICHT_KONFIGURIERT", { pfefferVorhanden }));
  }
  if (!pfefferVorhanden) {
    return ergebnis(baue("kritisch", "ANKER_PFEFFER_FEHLT", { konfiguriert: true, pfefferVorhanden: false }));
  }

  let ziel = explizitZiel;
  try {
    if (!ziel) {
      ziel = await annahmeAnkerPfad({ pfeffer: pWert });
    } else if (typeof process.env.CENTRIC_DATEN === "string" && process.env.CENTRIC_DATEN.trim() !== "") {
      const [{ ueberlappen }, { ablageWurzel }] = await Promise.all([
        import("./schluesselepoche.mjs"),
        import("./ablage.mjs"),
      ]);
      if (ueberlappen(path.dirname(ziel), path.resolve(ablageWurzel()))) {
        return ergebnis(baue("kritisch", "ANKER_UEBERLAPPUNG", { konfiguriert: true, pfefferVorhanden: true }));
      }
    }
  } catch {
    return ergebnis(baue("kritisch", "ANKER_UEBERLAPPUNG", { konfiguriert: true, pfefferVorhanden: true }));
  }
  if (!ziel) {
    return ergebnis(baue("warnung", "ANKER_NICHT_KONFIGURIERT", { pfefferVorhanden: true }));
  }

  const verzPr = await verzeichnisSelbstpruefen(path.dirname(ziel));
  let stufe = /** @type {"ok"|"warnung"|"kritisch"} */ (verzPr.stufe);
  let code = verzPr.ok ? "ANKER_OK" : verzPr.code;
  const eskaliere = (neueStufe, neuerCode) => {
    const rang = { ok: 0, warnung: 1, kritisch: 2 };
    if (rang[neueStufe] > rang[stufe]) {
      stufe = neueStufe;
      code = neuerCode;
    } else if (rang[neueStufe] === rang[stufe] && code === "ANKER_OK") {
      code = neuerCode;
    }
  };

  let vorhanden = false;
  let dateiTypOk = null;
  let dateiRechteOk = null;
  let dateiSchreibbar = null;
  let dateirechte = null;
  let siegelOk = null;
  let ketteOk = null;
  let eintraege = 0;
  let nachweise = 0;
  let aktualisiert = null;
  /** @type {any} */
  let anker = null;
  let dateiBlockiert = false;

  try {
    const lst = await lstat(ziel);
    vorhanden = true;
    if (lst.isSymbolicLink()) {
      dateiTypOk = false;
      dateiBlockiert = true;
      dateirechte = Object.freeze({ ok: false, code: "ANKER_SYMLINK", modusOktal: null, dateiTypOk: false, rechteOk: null });
      eskaliere("kritisch", "ANKER_SYMLINK");
    } else if (!lst.isFile()) {
      dateiTypOk = false;
      dateiBlockiert = true;
      dateirechte = Object.freeze({ ok: false, code: "ANKER_KEINE_DATEI", modusOktal: null, dateiTypOk: false, rechteOk: null });
      eskaliere("kritisch", "ANKER_KEINE_DATEI");
    } else {
      let fh;
      try {
        fh = await open(ziel, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
        const st = await fh.stat();
        if (!st.isFile() || st.dev !== lst.dev || st.ino !== lst.ino) {
          dateiTypOk = false;
          dateiBlockiert = true;
          dateirechte = Object.freeze({ ok: false, code: "ANKER_KEINE_DATEI", modusOktal: null, dateiTypOk: false, rechteOk: null });
          eskaliere("kritisch", "ANKER_KEINE_DATEI");
        } else {
          dateiTypOk = true;
          const rechte = ankerDateiRechtePruefen(st);
          dateirechte = Object.freeze({
            ok: rechte.ok,
            code: rechte.code,
            modusOktal: rechte.modusOktal,
            dateiTypOk: true,
            rechteOk: rechte.ok,
          });
          if (!rechte.ok) {
            dateiRechteOk = false;
            dateiSchreibbar = rechte.dateiSchreibbar;
            dateiBlockiert = true;
            eskaliere("kritisch", rechte.code);
          } else {
            dateiRechteOk = true;
            try {
              await access(ziel, constants.R_OK | constants.W_OK);
              dateiSchreibbar = true;
            } catch {
              dateiSchreibbar = false;
              eskaliere("kritisch", "ANKER_DATEI_NICHT_SCHREIBBAR");
            }
          }

          if (!dateiBlockiert && st.size > ANKER_MAX_BYTES) {
            dateiBlockiert = true;
            dateirechte = Object.freeze({
              ok: false,
              code: "ANKER_ZU_GROSS",
              modusOktal: rechte.modusOktal,
              dateiTypOk: true,
              rechteOk: true,
            });
            eskaliere("kritisch", "ANKER_ZU_GROSS");
          }

          if (!dateiBlockiert) {
            const begrenzt = await ankerBegrenztLesen(fh, ANKER_MAX_BYTES);
            if (!begrenzt.ok) {
              dateiBlockiert = true;
              dateirechte = Object.freeze({
                ok: false,
                code: "ANKER_ZU_GROSS",
                modusOktal: rechte.modusOktal,
                dateiTypOk: true,
                rechteOk: true,
              });
              eskaliere("kritisch", "ANKER_ZU_GROSS");
            } else {
              let parsed;
              try { parsed = JSON.parse(begrenzt.inhalt); } catch {
                parsed = undefined;
                siegelOk = false;
                ketteOk = false;
                dateiBlockiert = true;
                eskaliere("kritisch", "ANKER_BESCHAEDIGT");
              }
              if (!dateiBlockiert) {
                try {
                  anker = annahmeAnkerValidieren(parsed, { pfeffer: pWert });
                  siegelOk = true;
                  ketteOk = true;
                  const werte = Object.values(anker.annahmen);
                  eintraege = werte.length;
                  nachweise = werte.reduce((sum, e) => sum + e.nachweise.length, 0);
                  aktualisiert = anker.aktualisiert;
                } catch (e) {
                  const klass = fehlerCodeAusValidierung(/** @type {Error} */ (e).message || "");
                  siegelOk = klass.siegelOk;
                  ketteOk = klass.ketteOk;
                  dateiBlockiert = true;
                  eskaliere("kritisch", klass.code);
                }
              }
            }
          }
        }
      } catch (e) {
        const ec = /** @type {any} */ (e).code;
        dateiBlockiert = true;
        if (ec === "ELOOP") {
          dateiTypOk = false;
          dateirechte = Object.freeze({ ok: false, code: "ANKER_SYMLINK", modusOktal: null, dateiTypOk: false, rechteOk: null });
          eskaliere("kritisch", "ANKER_SYMLINK");
        } else {
          dateirechte = Object.freeze({ ok: false, code: "ANKER_NICHT_LESBAR", modusOktal: null, dateiTypOk: dateiTypOk, rechteOk: dateiRechteOk });
          eskaliere("kritisch", "ANKER_NICHT_LESBAR");
        }
      } finally {
        if (fh) await fh.close();
      }
    }
  } catch (e) {
    if (/** @type {any} */ (e).code === "ENOENT") {
      vorhanden = false;
      if (opt.erwarteDatei === true) eskaliere("kritisch", "ANKER_DATEI_FEHLT");
    } else {
      dateiBlockiert = true;
      eskaliere("kritisch", "ANKER_NICHT_LESBAR");
    }
  }

  let abgleich = null;
  if (opt.store !== undefined && !dateiBlockiert) {
    if (!opt.store || typeof opt.store.list !== "function" || typeof opt.store.get !== "function") {
      eskaliere("kritisch", "ANKER_SPEICHER_FEHLER");
    } else {
      let synchron = 0;
      let abweichend = 0;
      let nurImSpeicher = 0;
      let beschaedigt = 0;
      const gesehen = new Set();
      let listeFehler = false;
      let blobs = [];
      try {
        const res = await opt.store.list({ prefix: "vertragsannahme:" });
        blobs = Array.isArray(res && res.blobs) ? res.blobs : [];
      } catch {
        listeFehler = true;
      }
      if (listeFehler) {
        eskaliere("kritisch", "ANKER_SPEICHER_FEHLER");
      } else {
        for (const b of blobs) {
          const m = typeof b?.key === "string" ? SPEICHER_SCHLUESSEL_FORM.exec(b.key) : null;
          if (!m) { beschaedigt++; continue; }
          const [, raum, mandantId] = m;
          let schluesselOk = false;
          try { schluesselOk = annahmeSchluessel(raum, mandantId) === b.key; } catch { schluesselOk = false; }
          if (!schluesselOk) { beschaedigt++; continue; }
          const gelesen = await annahmeLesen(opt.store, raum, mandantId);
          if (gelesen.ok !== true) { beschaedigt++; continue; }
          const k = annahmeAnkerKennung(raum, mandantId, pWert);
          if (gesehen.has(k)) { beschaedigt++; continue; }
          gesehen.add(k);
          if (!anker || !Object.hasOwn(anker.annahmen, k)) {
            if (gelesen.kette.length === 0) synchron++;
            else nurImSpeicher++;
            continue;
          }
          const pr = annahmeAnkerPruefen(raum, mandantId, gelesen.kette, anker, { pfeffer: pWert });
          if (pr.ok === true && gelesen.kette.length === anker.annahmen[k].anzahl) synchron++;
          else abweichend++;
        }
        const nurImAnker = anker
          ? Object.entries(anker.annahmen).filter(([k, e]) => !gesehen.has(k) && e.anzahl > 0).length
          : 0;
        abgleich = Object.freeze({ synchron, abweichend, nurImSpeicher, nurImAnker, beschaedigt });
        if (beschaedigt > 0 || abweichend > 0 || nurImSpeicher > 0 || nurImAnker > 0) {
          eskaliere("kritisch", "ANKER_ABWEICHEND");
        }
      }
    }
  }

  return ergebnis(baue(stufe, code, {
    konfiguriert: true,
    vorhanden,
    pfefferVorhanden: true,
    dateiTypOk,
    dateiRechteOk,
    dateiSchreibbar,
    verzeichnisSchreibbar: verzPr.schreibbar,
    verzeichnisRechteOk: verzPr.rechteOk,
    siegelOk,
    ketteOk,
    eintraege,
    nachweise,
    aktualisiert,
    abgleich,
  }), dateirechte, anker);
}

/**
 * Rein lesende, fail-closed Selbstprüfung des externen Vertragsannahme-Ankers für Betreiberkonsole/Diagnose.
 * Gibt keine Pfade, Secrets, HMAC-Kennungen, Raum-/Betriebsnamen oder Roh-Ankerinhalte aus.
 * @param {{ankerPfad?: string, zustandVerz?: string, pfeffer?: string, erwarteDatei?: boolean, store?: any}} [opt]
 */
export async function annahmeAnkerSelbstpruefung(opt = {}) {
  return (await annahmeAnkerSelbstpruefungMitStand(opt)).selbstpruefung;
}
