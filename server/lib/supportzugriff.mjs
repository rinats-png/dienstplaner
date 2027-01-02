/* ==========================================================================
   § 19 — ZEITBEGRENZTER SUPPORT-LESEZUGRIFF MIT AUSDRÜCKLICHER KUNDENFREIGABE

   Streng fail-closed, 0 Zugriff als Voreinstellung:
   - Kein Betreiber-Supportzugriff ohne ausdrücklichen, aktiven Grant der
     Kunden-`leitung` für genau EINEN `(raum, mandantId)` und genau eine
     benannte Ziel-Support-/Betreiberkennung (`berechtigung`).
   - Alle 11 §-19-Felder im Grant-Modell:
       supportfallId, freigeber, berechtigung, zweck, umfang,
       beginnMs, ablaufMs, status, widerrufenAm, widerrufenVon,
       raum, mandantId, epoche (plus id, entzugGrund, zugriffsZaehler).
   - Strikte Positivliste erlaubter Bereiche:
       "konfiguration", "planstruktur", "protokoll_meta"
     Gesundheits-, Lohn-, Bank- und Detail-Personendaten sind technisch gesperrt.
   - Harte Maximaldauer (24 h) und Fail-Closed-Prüfung gegen Uhr-Rücksprung
     (UHR_TOLERANZ_MS = 5 s).
   - Automatischer Entzug bei Ablauf (jetzt >= ablaufMs), Rollentausch der
     freigebenden Leitung, Wechsel von `faktorEpoche` oder Betriebslöschung.
   - Strenges Nur-Lesen-Projektionsfilter (0 Schreibrechte, niemals über
     PUT /api/bestand!).
   - Externes Append-Only-Audit-Log (HMAC-verkettet) unter CENTRIC_ZUSTAND:
     `<CENTRIC_ZUSTAND>/supportzugriff-audit.jsonl`.
     Ist das Buch nicht schreibbar oder manipuliert, schließt der Zugriff
     fail-closed (kein Grant, keine Einsicht).
   - `bestandSichtBetreiber` (Abrechnungsgerüst) bleibt vollständig getrennt.
   ========================================================================== */

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open } from "node:fs/promises";
import path from "node:path";
import { bestandLesenStreng, bestandSchreiben, unterRaumsperre } from "./bestand.mjs";
import { servermitteilung } from "./mitteilungen.mjs";
import { aktivePerson } from "./personengueltig.mjs";
import { qaBetreiberRaum } from "./qa-raum.mjs";
import { zustandsVerzeichnis } from "./schluesselepoche.mjs";
import { vorgang } from "./schreibhalt.mjs";
import { faktorEpoche } from "./zweifaktor.mjs";
import { heuteBerlin } from "./zeiterfassung.mjs";

/** Name des externen Append-Only-Audit-Logs unter CENTRIC_ZUSTAND. */
export const SUPPORT_AUDIT_DATEI = "supportzugriff-audit.jsonl";
/** Vorläufiger Aufbewahrungsstatus für das Support-Audit-Protokoll (kein automatischer Löschlauf). */
export const SUPPORT_AUDIT_AUFBEWAHRUNG = Object.freeze({
  status: "vorlaeufig",
  aufbewahrungTage: null,
  loeschungAutomatisch: false,
  hinweis: "Kein automatischer Löschlauf hinterlegt; Aufbewahrungs- und Löschfrist vor Produktivnutzung festlegen.",
});
/** Harte Maximaldauer eines Support-Grants: 24 Stunden. */
export const MAX_SUPPORT_DAUER_MS = 24 * 60 * 60 * 1000;
/** Standarddauer, falls keine explizite Dauer angegeben wurde: 4 Stunden. */
export const STANDARD_SUPPORT_DAUER_MS = 4 * 60 * 60 * 1000;
/** Zulässige Toleranz gegen minimale Uhrsprünge rückwärts (5 Sekunden). */
export const SUPPORT_UHR_TOLERANZ_MS = 5 * 1000;
/** Zulässige Statuswerte eines Grants. */
export const SUPPORT_STATUS = Object.freeze(["aktiv", "widerrufen", "abgelaufen", "entzogen"]);
/** Endzustände — unveränderlich nach Eintritt. */
export const SUPPORT_ENDZUSTAENDE = Object.freeze(["widerrufen", "abgelaufen", "entzogen"]);
/** Positivliste erlaubter Lese-Bereiche (0 Zugriff auf alles andere). */
export const ERLAUBTE_UMFAENGE = Object.freeze(["konfiguration", "planstruktur", "protokoll_meta"]);
/** Explizit gesperrte Bereiche (dokumentiert und aktiv abgewiesen). */
export const GESPERRTE_UMFAENGE = Object.freeze([
  "gesundheit",
  "gesundheitsdaten",
  "krankmeldung",
  "krankmeldungen",
  "au",
  "lohn",
  "gehalt",
  "lohnarten",
  "lohnvorbereitung",
  "bank",
  "iban",
  "steuer",
  "steuerid",
  "sozialversicherung",
  "notfall",
  "notfallkontakt",
  "personaldaten",
  "personendaten",
  "personen",
  "stempel",
  "zeiterfassung",
  "abwesenheiten",
  "*",
  "alle",
  "vollzugriff",
]);

const GRANT_PRAEFIX = "supportzugriff:grant:";
const RAUM_INDEX_KEY = (raum) => `supportzugriff:raum:${encodeURIComponent(String(raum || ""))}`;
const GRANT_LOCK_KEY = (id) => `supportzugriff:lock:${String(id || "")}`;
const GRANT_ID_MUSTER = /^sg-[0-9a-f]{24}$/;
const SUPPORTFALL_ID_MUSTER = /^[A-Za-z0-9][A-Za-z0-9._/-]{2,63}$/;
const BERECHTIGUNG_MUSTER = /^[A-Za-z0-9._:@/-]{4,128}$/;
const GENERISCHE_BERECHTIGUNGEN = new Set([
  "*", "alle", "all", "any", "support", "betreiber", "admin", "root", "default", "system",
]);
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);

/** Muster für Gesundheits-, Lohn- oder Bankdaten, die im Freitext `zweck` nicht erscheinen dürfen. */
const VERBOTENE_ZWECK_MUSTER = [
  /\b(icd-?10|diagnos\w*|krank|krankheit\w*|krankschreib\w*|arbeitsunf[äa]hig\w*|au-?bescheinigung|attest\w*|befund\w*|schwangerschaft\w*|behinderung\w*|pflegegrad\w*|medikation\w*|therapi\w*|psychisch\w*|burnout|depression\w*|gesundheitsdat\w*|arztbericht\w*|reha-?antrag|krankengeld)\b/i,
  /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,3})?\b/,
  /\b(iban|bic|bankverbindung|kontonummer|steuernummer|steuer-?id|sozialversicherungsnummer|sv-?nr|lohn|gehalt|entgelt|stundensatz|grundlohn|gehaltsabrechnung)\b/i,
];

/** Erlaubte Konfigurationsschlüssel in der Projektion `konfiguration` (Positivliste). */
const KONFIG_ERLAUBT = Object.freeze([
  "zeitzone",
  "wochenbeginn",
  "rundung",
  "nachtbeginn",
  "nachtende",
  "pausenregel",
  "ruhezeitStunden",
  "schichtwechselToleranz",
  "planfreigabePflicht",
  "automatikAktiv",
  "branche",
  "tarif",
  "bundesland",
  "waehrung",
  "stempelModus",
]);

/** Erlaubte Metadaten-Felder je Protokolleintrag (Positivliste — 0 Personendaten, 0 Freitext!). */
const PROTOKOLL_META_MAX = 50;
const SICHERE_ART_MUSTER = /^[A-Za-z0-9_.:-]{1,48}$/;

/* Injizierbare Uhr ausschließlich für deterministische Tests — nie über HTTP. */
let uhrFn = () => Date.now();
export function _supportUhrSetzen(fn) {
  uhrFn = typeof fn === "function" ? fn : () => Date.now();
}
const jetztMs = () => Number(uhrFn());

export class SupportzugriffFehler extends Error {
  /** @param {string} m @param {number} [status] @param {string} [code] */
  constructor(m, status = 403, code = "SUPPORTZUGRIFF_ABGEWIESEN") {
    super(m);
    this.name = "SupportzugriffFehler";
    this.status = status;
    this.code = code;
  }
}

const steuerzeichenEntfernen = (text) => {
  let aus = "";
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    aus += code <= 31 || code === 127 ? " " : text[i];
  }
  return aus;
};

const textSauber = (w, max = 240) => {
  if (w === null || w === undefined) return "";
  const s = steuerzeichenEntfernen(String(w)).replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max) : s;
};

const sha256Hex = (s) => createHash("sha256").update(String(s)).digest("hex");

function gleichFest(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** Stellt eine kurze, nicht umkehrbare Akteur-Kennung ohne Klartext-Code her. */
export function akteurKennungKurz(roh) {
  const s = String(roh || "").trim();
  if (!s) return "unbekannt";
  return sha256Hex(`support-akteur:${s}`).slice(0, 16);
}

/** Ausschließlich das bereits akzeptierte Kurzformat zur Weitergabe an die Leitung. */
export function supportZielkennung(sitzung) {
  const konto = typeof sitzung?.konto === "string" ? sitzung.konto.trim() : "";
  return sitzung?.rolle === "betreiber" && konto ? `betreiber:${sha256Hex(konto).slice(0, 16)}` : "";
}

/** Normalisierte Prüfung der Support-Berechtigung gegen eine authentifizierte Betreibersitzung. */
export function betreiberBerechtigungPasst(berechtigung, sitzung) {
  if (typeof berechtigung !== "string" || !berechtigung.trim()) return false;
  if (!sitzung || sitzung.rolle !== "betreiber") return false;
  const ziel = berechtigung.trim();
  if (GENERISCHE_BERECHTIGUNGEN.has(ziel.toLowerCase())) return false;
  const kandidaten = [
    typeof sitzung.konto === "string" ? sitzung.konto.trim() : "",
    typeof sitzung.supportKennung === "string" ? sitzung.supportKennung.trim() : "",
    typeof sitzung.konto === "string" && sitzung.konto.trim() ? `betreiber:${sitzung.konto.trim()}` : "",
    supportZielkennung(sitzung),
  ].filter(Boolean);
  return kandidaten.some((k) => gleichFest(ziel, k));
}

/** Prüft, ob eine Freitext-Angabe (`zweck`) frei von Gesundheits- und Bankdaten ist. */
export function zweckPruefen(roh) {
  if (typeof roh !== "string") {
    return { ok: false, fehler: "Der Zweck muss als Text angegeben werden." };
  }
  const z = textSauber(roh, 240);
  if (z.length < 10) {
    return { ok: false, fehler: "Der Zweck muss mindestens 10 Zeichen umfassen." };
  }
  for (const muster of VERBOTENE_ZWECK_MUSTER) {
    if (muster.test(z)) {
      return {
        ok: false,
        fehler: "Der Zweck darf keine Gesundheits-, Krankheits-, Lohn- oder Bankdaten enthalten.",
      };
    }
  }
  return { ok: true, zweck: z };
}

/** Prüft `umfang` streng gegen die Positivliste (0 stilles Weglassen!). */
export function umfangPruefen(roh) {
  if (!Array.isArray(roh) || roh.length === 0) {
    return { ok: false, fehler: "Mindestens ein erlaubter Bereich im Umfang muss ausdrücklich gewählt werden." };
  }
  const gesehen = new Set();
  const sauber = [];
  for (const eintrag of roh) {
    if (typeof eintrag !== "string") return { ok: false, fehler: "Ungültiger Eintrag im Umfang." };
    const wert = eintrag.trim().toLowerCase();
    if (!wert) return { ok: false, fehler: "Leerer Eintrag im Umfang ist nicht zulässig." };
    if (GESPERRTE_UMFAENGE.includes(wert) || !ERLAUBTE_UMFAENGE.includes(wert)) {
      return {
        ok: false,
        fehler: `Bereich „${textSauber(eintrag, 40)}" ist nicht freigabefähig. Erlaubt sind ausschließlich: ${ERLAUBTE_UMFAENGE.join(", ")}.`,
      };
    }
    if (!gesehen.has(wert)) {
      gesehen.add(wert);
      sauber.push(wert);
    }
  }
  return { ok: true, umfang: sauber };
}

/** Prüft die Ziel-Support-/Betreiberkennung (`berechtigung`). */
export function berechtigungPruefen(roh) {
  if (typeof roh !== "string") {
    return {
      ok: false,
      fehler: "Es muss eine konkrete, nicht-generische Support-/Betreiberkennung (4–128 Zeichen) benannt werden.",
    };
  }
  const b = roh.trim();
  if (!BERECHTIGUNG_MUSTER.test(b) || GENERISCHE_BERECHTIGUNGEN.has(b.toLowerCase())) {
    return {
      ok: false,
      fehler: "Es muss eine konkrete, nicht-generische Support-/Betreiberkennung (4–128 Zeichen) benannt werden.",
    };
  }
  return { ok: true, berechtigung: b };
}

/** Prüft die Pflicht-`supportfallId`. */
export function supportfallIdPruefen(roh) {
  if (typeof roh !== "string") {
    return {
      ok: false,
      fehler: "Eine gültige Supportfall-ID (3–64 Zeichen, ohne Leerzeichen oder Sonderzeichen) ist Pflicht.",
    };
  }
  const id = roh.trim();
  if (!SUPPORTFALL_ID_MUSTER.test(id)) {
    return {
      ok: false,
      fehler: "Eine gültige Supportfall-ID (3–64 Zeichen, ohne Leerzeichen oder Sonderzeichen) ist Pflicht.",
    };
  }
  return { ok: true, supportfallId: id };
}

/* --------------------------------------------------------------------------
   Externes Append-Only-Audit-Log (HMAC-verkettet) unter CENTRIC_ZUSTAND
   -------------------------------------------------------------------------- */

const auditSchluessel = () => {
  const pfeffer = String(process.env.CENTRIC_PFEFFER ?? "").trim();
  if (!pfeffer) {
    throw new SupportzugriffFehler(
      "CENTRIC_PFEFFER fehlt — Support-Audit-Schlüssel nicht verfügbar.",
      503,
      "AUDIT_SCHLUESSEL_FEHLT",
    );
  }
  return createHash("sha256").update(`centric-supportzugriff-v1:${pfeffer}`).digest();
};

const auditSiegel = (obj) =>
  createHmac("sha256", auditSchluessel()).update(JSON.stringify(obj)).digest("hex");

/** Prozessinterne Kette zur Serialisierung von Audit-Appends. */
/** @type {Promise<any>} */
let auditKette = Promise.resolve();
/** @template T @param {() => Promise<T>} arbeit @returns {Promise<T>} */
function unterAuditSperre(arbeit) {
  return vorgang(() => {
    const lauf = auditKette.then(arbeit, arbeit);
    auditKette = lauf.then(() => undefined, () => undefined);
    return lauf;
  });
}

async function auditVerzeichnis(verz) {
  return verz || zustandsVerzeichnis();
}

/**
 * Liest und verifiziert das gesamte HMAC-verkettete Audit-Log.
 * Fehlt die Datei: leere Liste. Beschädigt oder verändert: wirft SupportzugriffFehler (503).
 * @param {{verz?: string}} [o]
 */
export async function supportAuditLesen({ verz = undefined } = {}) {
  let roh;
  let fh;
  try {
    const d = await auditVerzeichnis(verz);
    const ziel = path.join(d, SUPPORT_AUDIT_DATEI);
    const lst = await lstat(ziel);
    if (lst.isSymbolicLink() || !lst.isFile()) {
      throw new SupportzugriffFehler("Support-Audit-Protokoll ist keine reguläre Datei.", 503, "AUDIT_UNLESBAR");
    }
    fh = await open(ziel, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const st = await fh.stat();
    if (!st.isFile() || st.dev !== lst.dev || st.ino !== lst.ino) {
      throw new SupportzugriffFehler("Support-Audit-Protokoll ist keine reguläre Datei.", 503, "AUDIT_UNLESBAR");
    }
    roh = await fh.readFile("utf8");
  } catch (e) {
    if (e instanceof SupportzugriffFehler) throw e;
    if (/** @type {any} */ (e).code === "ENOENT") return [];
    throw new SupportzugriffFehler("Support-Audit-Protokoll ist nicht lesbar.", 503, "AUDIT_UNLESBAR");
  } finally {
    if (fh) await fh.close();
  }
  const aus = [];
  let vor = "";
  let erwarteteNr = 1;
  for (const zeile of roh.split("\n")) {
    if (!zeile.trim()) continue;
    let eintrag;
    try {
      eintrag = JSON.parse(zeile);
    } catch {
      throw new SupportzugriffFehler("Support-Audit-Protokoll ist beschädigt.", 503, "AUDIT_BESCHAEDIGT");
    }
    if (!eintrag || typeof eintrag !== "object" || Array.isArray(eintrag)) {
      throw new SupportzugriffFehler("Support-Audit-Protokoll enthält einen ungültigen Eintrag.", 503, "AUDIT_BESCHAEDIGT");
    }
    const { hmac, ...rest } = eintrag;
    if (rest.v !== 1 || rest.nr !== erwarteteNr || rest.vor !== vor || !gleichFest(hmac, auditSiegel(rest))) {
      throw new SupportzugriffFehler("Integritätsprüfung des Support-Audit-Protokolls fehlgeschlagen.", 503, "AUDIT_MANIPULIERT");
    }
    vor = hmac;
    erwarteteNr += 1;
    aus.push(eintrag);
  }
  return aus;
}

/**
 * Hängt einen Eintrag fälschungssicher (append + fsync) an das externe Audit-Log an.
 * Fail-closed: Bei Schreibfehler oder manipulierter Kette wird ein SupportzugriffFehler (503) geworfen.
 */
export async function supportAuditSchreiben(eintrag, { verz = undefined } = {}) {
  return unterAuditSperre(async () => {
    const d = await auditVerzeichnis(verz);
    const bisher = await supportAuditLesen({ verz: d });
    const nr = bisher.length + 1;
    const vor = bisher.length ? bisher[bisher.length - 1].hmac : "";
    const zeitIso = new Date(Number.isFinite(eintrag.zeitMs) ? eintrag.zeitMs : jetztMs()).toISOString();
    const rest = {
      v: 1,
      nr,
      zeit: zeitIso,
      ereignis: String(eintrag.ereignis || "unbekannt"),
      grantId: String(eintrag.grantId || ""),
      supportfallId: String(eintrag.supportfallId || ""),
      raum: String(eintrag.raum || ""),
      mandantId: String(eintrag.mandantId || ""),
      zweck: textSauber(eintrag.zweck || "", 240),
      umfang: Array.isArray(eintrag.umfang) ? eintrag.umfang.map((x) => String(x)) : [],
      akteur: {
        art: String((eintrag.akteur && eintrag.akteur.art) || "system"),
        kennung: String((eintrag.akteur && eintrag.akteur.kennung) || "system"),
      },
      ...(eintrag.grund ? { grund: String(eintrag.grund) } : {}),
      vor,
    };
    const komplett = { ...rest, hmac: auditSiegel(rest) };
    try {
      await mkdir(d, { recursive: true, mode: 0o700 });
      const fh = await open(path.join(d, SUPPORT_AUDIT_DATEI), "a", 0o600);
      try {
        await fh.writeFile(`${JSON.stringify(komplett)}\n`);
        await fh.sync();
      } finally {
        await fh.close();
      }
      return komplett;
    } catch {
      throw new SupportzugriffFehler("Support-Audit-Protokoll ist nicht schreibbar.", 503, "AUDIT_NICHT_SCHREIBBAR");
    }
  });
}

/** Audit-Einträge strikt für genau einen `(raum, mandantId)` (optional gefiltert nach `grantId`). */
export async function supportAuditFuerMandant({ raum, mandantId, grantId = null, verz = undefined }) {
  if (typeof raum !== "string" || !raum.trim() || typeof mandantId !== "string" || !mandantId.trim()) return [];
  const alle = await supportAuditLesen({ verz });
  return alle.filter((e) =>
    e.raum === raum
    && e.mandantId === mandantId
    && (!grantId || e.grantId === String(grantId)));
}

/* --------------------------------------------------------------------------
   Persistente Grant-Ablage (je Raum getrennt indiziert)
   -------------------------------------------------------------------------- */

async function raumIndexLesen(store, raum) {
  const roh = await store.get(RAUM_INDEX_KEY(raum), { type: "json" });
  return Array.isArray(roh) ? roh.filter((id) => typeof id === "string" && GRANT_ID_MUSTER.test(id)) : [];
}

async function raumIndexEintragen(store, raum, grantId) {
  const schluessel = RAUM_INDEX_KEY(raum);
  await unterRaumsperre(schluessel, async () => {
    const alt = await raumIndexLesen(store, raum);
    if (!alt.includes(grantId)) {
      await store.setJSON(schluessel, [grantId, ...alt]);
    }
  });
}

async function grantLesen(store, grantId) {
  if (typeof grantId !== "string" || !GRANT_ID_MUSTER.test(grantId)) return null;
  const g = await store.get(`${GRANT_PRAEFIX}${grantId}`, { type: "json" });
  if (!g || typeof g !== "object" || g.id !== grantId) return null;
  return g;
}

async function grantSpeichern(store, grant) {
  await store.setJSON(`${GRANT_PRAEFIX}${grant.id}`, grant);
  return grant;
}

/** Sichere Darstellung eines Grants für die API (keine internen Roh-Kennungen). */
export function grantAnsicht(grant) {
  if (!grant) return null;
  return {
    id: grant.id,
    supportfallId: grant.supportfallId,
    freigeber: grant.freigeber
      ? {
          personId: grant.freigeber.personId,
          kennung: grant.freigeber.kennung,
          rolle: grant.freigeber.rolle,
        }
      : null,
    berechtigung: grant.berechtigung,
    zweck: grant.zweck,
    umfang: Array.isArray(grant.umfang) ? [...grant.umfang] : [],
    beginnMs: grant.beginnMs,
    ablaufMs: grant.ablaufMs,
    beginnIso: Number.isFinite(grant.beginnMs) ? new Date(grant.beginnMs).toISOString() : null,
    ablaufIso: Number.isFinite(grant.ablaufMs) ? new Date(grant.ablaufMs).toISOString() : null,
    status: grant.status,
    entzugGrund: grant.entzugGrund || null,
    widerrufenAm: grant.widerrufenAm || null,
    widerrufenVon: grant.widerrufenVon
      ? {
          personId: grant.widerrufenVon.personId,
          kennung: grant.widerrufenVon.kennung,
          rolle: grant.widerrufenVon.rolle,
        }
      : null,
    raum: grant.raum,
    mandantId: grant.mandantId,
    epoche: grant.epoche || null,
    epocheGebunden: grant.epocheGebunden === true,
    zugriffsZaehler: Number.isInteger(grant.zugriffsZaehler) ? grant.zugriffsZaehler : 0,
    letzterZugriffAm: grant.letzterZugriffAm || null,
    erstelltAm: grant.erstelltAm || null,
  };
}

/**
 * Strenges Nur-Lesen-Projektionsfilter nach Positivliste (`umfang`).
 * 0 Gesundheitsdaten, 0 Lohn-/Bankdaten, 0 Personennamen/-IDs, 0 Schreibpfade.
 */
export function projektionSupportEinsicht(mandant, umfang) {
  const bereiche = new Set(Array.isArray(umfang) ? umfang : []);
  /** @type {Record<string, any>} */
  const projektion = {
    nurLesen: true,
    mandantId: String(mandant.id || ""),
    umfang: [...bereiche].filter((b) => ERLAUBTE_UMFAENGE.includes(b)),
  };

  if (bereiche.has("konfiguration")) {
    const einst = mandant.einstellungen && typeof mandant.einstellungen === "object" && !Array.isArray(mandant.einstellungen)
      ? mandant.einstellungen
      : {};
    /** @type {Record<string, any>} */
    const sichereEinstellungen = {};
    for (const key of KONFIG_ERLAUBT) {
      if (Object.prototype.hasOwnProperty.call(einst, key)) {
        const w = einst[key];
        if (typeof w === "boolean" || typeof w === "number") sichereEinstellungen[key] = w;
        else if (typeof w === "string") sichereEinstellungen[key] = textSauber(w, 64);
      }
    }
    const moduleRoh = mandant.module && typeof mandant.module === "object" && !Array.isArray(mandant.module)
      ? mandant.module
      : {};
    /** @type {Record<string, boolean>} */
    const aktiveModule = {};
    for (const k of Object.keys(moduleRoh)) {
      if (VERBOTENE_SCHLUESSEL.has(k) || !/^[A-Za-z0-9_-]{1,40}$/.test(k)) continue;
      aktiveModule[k] = moduleRoh[k] === true || (!!moduleRoh[k] && typeof moduleRoh[k] === "object" && moduleRoh[k].aktiv === true);
    }
    projektion.konfiguration = {
      name: textSauber(mandant.name || mandant.id || "", 120),
      tarif: typeof mandant.tarif === "string" ? textSauber(mandant.tarif, 40) : null,
      preisversion: typeof mandant.preisversion === "string" ? textSauber(mandant.preisversion, 40) : null,
      branche: typeof mandant.branche === "string" ? textSauber(mandant.branche, 40) : null,
      bundesland: typeof mandant.bundesland === "string" ? textSauber(mandant.bundesland, 16) : null,
      aktiv: mandant.aktiv !== false,
      einstellungen: sichereEinstellungen,
      aktiveModule,
    };
  }

  if (bereiche.has("planstruktur")) {
    const einheiten = (Array.isArray(mandant.einheiten) ? mandant.einheiten : [])
      .filter((e) => e && typeof e === "object")
      .map((e) => ({
        id: textSauber(e.id || "", 64),
        bezeichnung: textSauber(e.name || e.bezeichnung || "", 80),
        typ: typeof e.typ === "string" ? textSauber(e.typ, 40) : null,
        aktiv: e.aktiv !== false,
      }));
    const standorte = (Array.isArray(mandant.standorte) ? mandant.standorte : [])
      .filter((s) => s && typeof s === "object")
      .map((s) => ({
        id: textSauber(s.id || "", 64),
        bezeichnung: textSauber(s.name || s.bezeichnung || "", 80),
        bundesland: typeof s.bundesland === "string" ? textSauber(s.bundesland, 16) : null,
        zeitzone: typeof s.zeitzone === "string" ? textSauber(s.zeitzone, 40) : null,
      }));
    const diensteRoh = Array.isArray(mandant.dienstarten)
      ? mandant.dienstarten
      : Array.isArray(mandant.schichtarten)
        ? mandant.schichtarten
        : [];
    const dienstarten = diensteRoh
      .filter((d) => d && typeof d === "object")
      .map((d) => ({
        id: textSauber(d.id || "", 64),
        kurz: textSauber(d.kurz || "", 12),
        name: textSauber(d.name || "", 64),
        beginn: typeof d.beginn === "string" ? textSauber(d.beginn, 10) : null,
        ende: typeof d.ende === "string" ? textSauber(d.ende, 10) : null,
        pauseMin: Number.isFinite(Number(d.pause ?? d.pauseMin)) ? Number(d.pause ?? d.pauseMin) : null,
        aktiv: d.aktiv !== false,
      }));
    const schichtmodelle = (Array.isArray(mandant.schichtmodelle) ? mandant.schichtmodelle : [])
      .filter((m) => m && typeof m === "object")
      .map((m) => ({
        id: textSauber(m.id || "", 64),
        name: textSauber(m.name || "", 80),
        aktiv: m.aktiv !== false,
      }));
    projektion.planstruktur = {
      anzahlEinheiten: einheiten.length,
      anzahlStandorte: standorte.length,
      anzahlDienstarten: dienstarten.length,
      anzahlSchichtmodelle: schichtmodelle.length,
      einheiten,
      standorte,
      dienstarten,
      schichtmodelle,
    };
  }

  if (bereiche.has("protokoll_meta")) {
    const isoMuster = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
    const protRoh = Array.isArray(mandant.protokoll) ? mandant.protokoll : [];
    const meta = protRoh
      .filter((e) => e && typeof e === "object")
      .slice(0, PROTOKOLL_META_MAX)
      .map((e) => ({
        zeit: typeof e.zeit === "string" && isoMuster.test(e.zeit) ? e.zeit : null,
        art: typeof e.art === "string" && SICHERE_ART_MUSTER.test(e.art) ? e.art : "vorgang",
        bereich: typeof e.bereich === "string" && SICHERE_ART_MUSTER.test(e.bereich) ? e.bereich : null,
      }));
    projektion.protokoll_meta = {
      gesamtEintraege: protRoh.length,
      letzterEintragAm: meta[0]?.zeit || null,
      eintraege: meta,
    };
  }

  return projektion;
}

/**
 * Legt einen neuen zeitbegrenzten Support-Lesezugriff an (streng fail-closed).
 * Die Aufrufer-Berechtigung (aktive Kunden-`leitung`, frische Sitzung + 2FA)
 * wird vorab im Handler durchgesetzt und hier strukturell gegengeprüft.
 */
export async function supportGrantErstellen({
  store,
  raum,
  mandantId,
  freigeber,
  supportfallId,
  berechtigung,
  zweck,
  umfang,
  dauerMs = STANDARD_SUPPORT_DAUER_MS,
  beginnMs = undefined,
  verz = undefined,
}) {
  if (!raum || !mandantId) {
    throw new SupportzugriffFehler("Raum und Mandant sind Pflicht.", 422, "MANDANT_FEHLT");
  }
  if (!freigeber || freigeber.rolle !== "leitung" || !freigeber.personId) {
    throw new SupportzugriffFehler("Nur eine aktive Kunden-Leitung darf eine Support-Freigabe erteilen.", 403, "NUR_LEITUNG");
  }
  const fId = supportfallIdPruefen(supportfallId);
  if (!fId.ok) throw new SupportzugriffFehler(fId.fehler, 422, "SUPPORTFALL_UNGUELTIG");
  const ber = berechtigungPruefen(berechtigung);
  if (!ber.ok) throw new SupportzugriffFehler(ber.fehler, 422, "BERECHTIGUNG_UNGUELTIG");
  const zw = zweckPruefen(zweck);
  if (!zw.ok) throw new SupportzugriffFehler(zw.fehler, 422, "ZWECK_UNGUELTIG");
  const umf = umfangPruefen(umfang);
  if (!umf.ok) throw new SupportzugriffFehler(umf.fehler, 422, "UMFANG_UNGUELTIG");

  const jetzt = jetztMs();
  if (!Number.isFinite(jetzt)) {
    throw new SupportzugriffFehler("Serveruhr nicht verfügbar.", 503, "UHR_FEHLER");
  }
  const start = beginnMs === undefined ? jetzt : Number(beginnMs);
  if (!Number.isFinite(start) || start < jetzt - SUPPORT_UHR_TOLERANZ_MS) {
    throw new SupportzugriffFehler("Ungültiger Beginnzeitpunkt (nicht in der Vergangenheit).", 422, "BEGINN_UNGUELTIG");
  }
  const dauer = Number(dauerMs);
  if (!Number.isFinite(dauer) || dauer <= 0 || dauer > MAX_SUPPORT_DAUER_MS) {
    throw new SupportzugriffFehler(
      `Die Dauer muss zwischen 1 Minute und ${Math.round(MAX_SUPPORT_DAUER_MS / 3600_000)} Stunden liegen.`,
      422,
      "DAUER_UNGUELTIG",
    );
  }
  const ablaufMs = start + dauer;

  const ep = await faktorEpoche();
  if (ep.gebunden && !ep.epoche) {
    throw new SupportzugriffFehler("Schlüsselepoche nicht feststellbar — keine Freigabe erteilt.", 503, "EPOCHE_UNBEKANNT");
  }

  /* Mandant und aktiven Leitungs-Status des Freigebers frisch prüfen. */
  const gelesen = await bestandLesenStreng(store, String(raum));
  const mandant = gelesen && gelesen.bestand && Array.isArray(gelesen.bestand.mandanten)
    ? gelesen.bestand.mandanten.find((m) => m && String(m.id) === String(mandantId))
    : null;
  if (!mandant) {
    throw new SupportzugriffFehler("Mandant existiert nicht in diesem Raum.", 404, "MANDANT_NICHT_GEFUNDEN");
  }
  const person = aktivePerson(mandant, freigeber.personId, heuteBerlin(new Date(jetzt)));
  if (!person || person.rolle !== "leitung") {
    throw new SupportzugriffFehler("Freigeber ist keine aktive Leitung dieses Mandanten.", 403, "FREIGEBER_UNGUELTIG");
  }

  const grantId = `sg-${randomBytes(12).toString("hex")}`;
  const freigeberKennung = akteurKennungKurz(freigeber.kennung || freigeber.personId);
  const grant = {
    id: grantId,
    supportfallId: fId.supportfallId,
    freigeber: {
      personId: String(freigeber.personId),
      kennung: freigeberKennung,
      rolle: "leitung",
    },
    berechtigung: ber.berechtigung,
    zweck: zw.zweck,
    umfang: umf.umfang,
    beginnMs: start,
    ablaufMs,
    status: "aktiv",
    entzugGrund: null,
    widerrufenAm: null,
    widerrufenVon: null,
    raum: String(raum),
    mandantId: String(mandantId),
    epoche: ep.gebunden ? ep.epoche : null,
    epocheGebunden: ep.gebunden === true,
    zugriffsZaehler: 0,
    letzterZugriffAm: null,
    erstelltAm: new Date(jetzt).toISOString(),
  };

  /* Fail-closed: Zuerst Audit-Eintrag schreiben, erst dann den Grant aktivieren. */
  await supportAuditSchreiben({
    zeitMs: jetzt,
    ereignis: "erteilt",
    grantId,
    supportfallId: grant.supportfallId,
    raum: grant.raum,
    mandantId: grant.mandantId,
    zweck: grant.zweck,
    umfang: grant.umfang,
    akteur: { art: "leitung", kennung: freigeberKennung },
  }, { verz });

  await grantSpeichern(store, grant);
  await raumIndexEintragen(store, grant.raum, grantId);
  return grantAnsicht(grant);
}

/**
 * Prüft einen Grant auf sämtliche automatischen Entzugs- und Ablaufbedingungen.
 * Gibt `{ grant, mandant, aktiv, grund }` zurück und persistiert Zustandsübergänge
 * in Endzustände sofort samt externem Audit-Eintrag.
 */
async function grantZustandPruefen(store, grant, { jetzt = jetztMs(), mandantVorab = undefined, verz = undefined } = {}) {
  if (!grant) return { grant: null, mandant: null, aktiv: false, grund: "nicht-gefunden" };
  if (SUPPORT_ENDZUSTAENDE.includes(grant.status)) {
    return { grant, mandant: null, aktiv: false, grund: grant.entzugGrund || grant.status };
  }
  const entziehen = async (status, grund) => {
    const neu = {
      ...grant,
      status,
      entzugGrund: grund,
      widerrufenAm: new Date(Number.isFinite(jetzt) ? jetzt : Date.now()).toISOString(),
      widerrufenVon: grant.widerrufenVon || { personId: "system", kennung: "system", rolle: "system" },
    };
    await grantSpeichern(store, neu);
    await supportAuditSchreiben({
      zeitMs: Number.isFinite(jetzt) ? jetzt : Date.now(),
      ereignis: status === "abgelaufen" ? "abgelaufen" : "entzogen",
      grantId: neu.id,
      supportfallId: neu.supportfallId,
      raum: neu.raum,
      mandantId: neu.mandantId,
      zweck: neu.zweck,
      umfang: neu.umfang,
      akteur: { art: "system", kennung: "system" },
      grund,
    }, { verz });
    return { grant: neu, mandant: null, aktiv: false, grund };
  };

  if (grant.status !== "aktiv") {
    return entziehen("entzogen", "ungueltiger-status");
  }
  if (!Number.isFinite(jetzt) || !Number.isFinite(grant.beginnMs) || !Number.isFinite(grant.ablaufMs)) {
    return entziehen("entzogen", "uhr-fehler");
  }
  if (jetzt < grant.beginnMs - SUPPORT_UHR_TOLERANZ_MS) {
    return entziehen("entzogen", "uhr-ruecksprung");
  }
  if (grant.ablaufMs <= grant.beginnMs || grant.ablaufMs - grant.beginnMs > MAX_SUPPORT_DAUER_MS) {
    return entziehen("entzogen", "dauer-ungueltig");
  }
  if (jetzt >= grant.ablaufMs) {
    return entziehen("abgelaufen", "ablauf");
  }

  const ep = await faktorEpoche();
  if ((ep.gebunden && (!ep.epoche || !grant.epocheGebunden || grant.epoche !== ep.epoche))
    || (grant.epocheGebunden === true && !ep.gebunden)) {
    return entziehen("entzogen", "epoche-wechsel");
  }

  let mandant = mandantVorab;
  if (mandant === undefined) {
    let gelesen;
    try {
      gelesen = await bestandLesenStreng(store, grant.raum);
    } catch {
      return { grant, mandant: null, aktiv: false, grund: "bestand-unlesbar" };
    }
    mandant = gelesen && gelesen.bestand && Array.isArray(gelesen.bestand.mandanten)
      ? gelesen.bestand.mandanten.find((m) => m && String(m.id) === String(grant.mandantId)) || null
      : null;
  }
  if (!mandant) {
    return entziehen("entzogen", "betrieb-geloescht");
  }

  const freigeberId = grant.freigeber && grant.freigeber.personId;
  const person = freigeberId ? aktivePerson(mandant, freigeberId, heuteBerlin(new Date(jetzt))) : null;
  if (!person || person.rolle !== "leitung") {
    return entziehen("entzogen", "rollentausch");
  }

  return { grant, mandant, aktiv: true, grund: null };
}

/**
 * Prüft fail-closed, ob eine aktive §-19-Support-Freigabe für `(raum, mandantId)`
 * und die gegebene Betreiber-Sitzung vorliegt (optional gebunden an `grantId`).
 */
export async function supportGrantAktivPruefen({
  store,
  raum,
  mandantId,
  grantId = null,
  betreiberSitzung,
  mandantVorab = undefined,
  verz = undefined,
}) {
  const zielRaum = String(raum || "").trim();
  const zielMandantId = String(mandantId || "").trim();
  if (!store || typeof store.get !== "function" || !zielRaum || !zielMandantId) {
    return { aktiv: false, grant: null, grund: "angaben-fehlen" };
  }
  const qaRaum = qaBetreiberRaum(betreiberSitzung);
  if (qaRaum && qaRaum !== zielRaum) {
    return { aktiv: false, grant: null, grund: "qa-raum-gesperrt" };
  }
  const zielGrantId = typeof grantId === "string" ? grantId.trim() : "";
  if (zielGrantId) {
    if (!GRANT_ID_MUSTER.test(zielGrantId)) {
      return { aktiv: false, grant: null, grund: "grant-ungueltig" };
    }
    const roh = await grantLesen(store, zielGrantId);
    if (!roh || roh.raum !== zielRaum || roh.mandantId !== zielMandantId) {
      return { aktiv: false, grant: null, grund: "grant-nicht-passend" };
    }
    if (!betreiberBerechtigungPasst(roh.berechtigung, betreiberSitzung)) {
      return { aktiv: false, grant: null, grund: "falsche-berechtigung" };
    }
    const pruef = await grantZustandPruefen(store, roh, { mandantVorab, verz });
    return { aktiv: Boolean(pruef.aktiv && pruef.grant), grant: pruef.grant, grund: pruef.grund || null };
  }

  const ids = await raumIndexLesen(store, zielRaum);
  for (const id of ids) {
    const roh = await grantLesen(store, id);
    if (!roh || roh.raum !== zielRaum || roh.mandantId !== zielMandantId) continue;
    if (!betreiberBerechtigungPasst(roh.berechtigung, betreiberSitzung)) continue;
    const pruef = await grantZustandPruefen(store, roh, { mandantVorab, verz });
    if (pruef.aktiv && pruef.grant) {
      return { aktiv: true, grant: pruef.grant, grund: null };
    }
  }
  return { aktiv: false, grant: null, grund: "kein-aktiver-grant" };
}

/**
 * Listet alle Grants (aktiv und vergangen) für genau einen `(raum, mandantId)`
 * sowie das externe Audit-Protokoll zur Kundentransparenz.
 */
export async function supportGrantsAuflisten({ store, raum, mandantId, verz = undefined }) {
  const ids = await raumIndexLesen(store, raum);
  const grants = [];
  for (const id of ids) {
    const roh = await grantLesen(store, id);
    if (!roh || roh.raum !== String(raum) || roh.mandantId !== String(mandantId)) continue;
    const aktualisiert = await unterRaumsperre(GRANT_LOCK_KEY(id), async () => {
      const frisch = await grantLesen(store, id);
      if (!frisch || frisch.raum !== String(raum) || frisch.mandantId !== String(mandantId)) return null;
      const erg = await grantZustandPruefen(store, frisch, { verz });
      return erg.grant;
    });
    if (aktualisiert) grants.push(grantAnsicht(aktualisiert));
  }
  const audit = await supportAuditFuerMandant({ raum, mandantId, verz });
  return { grants, audit };
}

/**
 * Sofortiger, unveränderlicher Widerruf eines Grants durch die Kunden-`leitung`.
 * Strikte Bindung an `(raum, mandantId, grantId)`.
 */
export async function supportGrantWiderrufen({ store, raum, mandantId, grantId, akteur, verz = undefined }) {
  if (!GRANT_ID_MUSTER.test(String(grantId || ""))) {
    throw new SupportzugriffFehler("Support-Freigabe nicht gefunden.", 404, "GRANT_NICHT_GEFUNDEN");
  }
  return unterRaumsperre(GRANT_LOCK_KEY(grantId), async () => {
    const grant = await grantLesen(store, grantId);
    if (!grant || grant.raum !== String(raum) || grant.mandantId !== String(mandantId)) {
      throw new SupportzugriffFehler("Support-Freigabe nicht gefunden.", 404, "GRANT_NICHT_GEFUNDEN");
    }
    const jetzt = jetztMs();
    if (grant.status === "widerrufen") {
      return grantAnsicht(grant);
    }
    if (SUPPORT_ENDZUSTAENDE.includes(grant.status)) {
      throw new SupportzugriffFehler(`Support-Freigabe ist bereits beendet (${grant.status}).`, 409, "GRANT_BEREITS_BEENDET");
    }
    /* Bereits abgelaufene oder automatisch entzogene Grants ehrlich als beendet ablehnen statt als „widerrufen“ umzudeklarieren. */
    const zustand = await grantZustandPruefen(store, grant, { jetzt, verz });
    if (!zustand.aktiv) {
      const endStatus = (zustand.grant && zustand.grant.status) || "entzogen";
      if (SUPPORT_ENDZUSTAENDE.includes(endStatus)) {
        throw new SupportzugriffFehler(`Support-Freigabe ist bereits beendet (${endStatus}).`, 409, "GRANT_BEREITS_BEENDET");
      }
      if (zustand.grund !== "bestand-unlesbar") {
        throw new SupportzugriffFehler("Support-Freigabe ist nicht mehr aktiv.", 409, "GRANT_BEREITS_BEENDET");
      }
    }
    const kennung = akteurKennungKurz((akteur && (akteur.kennung || akteur.personId)) || "leitung");
    const neu = {
      ...grant,
      status: "widerrufen",
      entzugGrund: "widerruf",
      widerrufenAm: new Date(jetzt).toISOString(),
      widerrufenVon: {
        personId: String((akteur && akteur.personId) || ""),
        kennung,
        rolle: String((akteur && akteur.rolle) || "leitung"),
      },
    };
    await supportAuditSchreiben({
      zeitMs: jetzt,
      ereignis: "widerrufen",
      grantId: neu.id,
      supportfallId: neu.supportfallId,
      raum: neu.raum,
      mandantId: neu.mandantId,
      zweck: neu.zweck,
      umfang: neu.umfang,
      akteur: { art: "leitung", kennung },
      grund: "widerruf",
    }, { verz });
    await grantSpeichern(store, neu);
    return grantAnsicht(neu);
  });
}

/** Nur für die offene Momentaufnahme. Kein Zugriff auf Inhalte, kein Ausweichen auf andere Grants. */
export async function supportEinsichtNochAktiv({ store, raum, mandantId, grantId, betreiberSitzung }) {
  if (!GRANT_ID_MUSTER.test(grantId)) return false;
  return unterRaumsperre(GRANT_LOCK_KEY(grantId), async () => {
    const status = await supportGrantAktivPruefen({ store, raum, mandantId, grantId, betreiberSitzung });
    return status.aktiv;
  });
}

/**
 * Streng lesender Support-Abruf durch einen berechtigten Betreiber.
 * Gebunden an genau `(raum, mandantId, grantId)` und die Ziel-Kennung `berechtigung`.
 * Schreibt VOR der Rückgabe das externe Audit-Log UND eine serverseitige
 * Mitteilung an jede aktive `leitung` dieses Mandanten.
 */
export async function supportEinsichtLesen({
  store,
  raum,
  mandantId,
  grantId,
  betreiberSitzung,
  verz = undefined,
}) {
  const zielRaum = String(raum || "").trim();
  const zielMandantId = String(mandantId || "").trim();
  const zielGrantId = String(grantId || "").trim();
  if (!zielRaum || !zielMandantId || !GRANT_ID_MUSTER.test(zielGrantId)) {
    throw new SupportzugriffFehler("Kein aktiver Support-Zugriff für diesen Mandanten.", 404, "GRANT_NICHT_GEFUNDEN");
  }
  const akteurId = akteurKennungKurz(betreiberSitzung && (betreiberSitzung.supportKennung || betreiberSitzung.konto));
  const jetzt = jetztMs();

  const verweigern = async (grant, grund, status = 403, code = "SUPPORTZUGRIFF_ABGEWIESEN") => {
    await supportAuditSchreiben({
      zeitMs: jetzt,
      ereignis: "abgewiesen",
      grantId: (grant && grant.id) || zielGrantId,
      supportfallId: (grant && grant.supportfallId) || "",
      raum: zielRaum,
      mandantId: zielMandantId,
      zweck: (grant && grant.zweck) || "",
      umfang: (grant && grant.umfang) || [],
      akteur: { art: "betreiber", kennung: akteurId },
      grund,
    }, { verz }).catch(() => {});
    throw new SupportzugriffFehler("Kein aktiver Support-Zugriff für diesen Mandanten.", status, code);
  };

  const qaRaum = qaBetreiberRaum(betreiberSitzung);
  if (qaRaum && qaRaum !== zielRaum) {
    return verweigern(null, "qa-raum-gesperrt", 403, "QA_RAUM_VERWEIGERT");
  }

  return unterRaumsperre(GRANT_LOCK_KEY(zielGrantId), async () => {
    const roh = await grantLesen(store, zielGrantId);
    if (!roh || roh.raum !== zielRaum || roh.mandantId !== zielMandantId) {
      return verweigern(null, "grant-nicht-passend", 404, "GRANT_NICHT_GEFUNDEN");
    }
    if (!betreiberBerechtigungPasst(roh.berechtigung, betreiberSitzung)) {
      return verweigern(roh, "falsche-berechtigung", 403, "BERECHTIGUNG_ABGEWIESEN");
    }

    const pruef = await grantZustandPruefen(store, roh, { jetzt, verz });
    if (!pruef.aktiv || !pruef.grant) {
      return verweigern(roh, pruef.grund || "inaktiv", 403, "GRANT_INAKTIV");
    }
    const grant = pruef.grant;

    /* Frisches Lesen & Benachrichtigung an die aktive Kunden-Leitung unter Raumsperre. */
    const ergebnis = await unterRaumsperre(zielRaum, async () => {
      const gelesen = await bestandLesenStreng(store, zielRaum);
      const bestand = gelesen && gelesen.bestand;
      const idx = bestand && Array.isArray(bestand.mandanten)
        ? bestand.mandanten.findIndex((m) => m && String(m.id) === zielMandantId)
        : -1;
      if (idx < 0) {
        return { fehler: "betrieb-geloescht" };
      }
      const mandant = bestand.mandanten[idx];
      /* Nochmalige Prüfung gegen den frischen Bestand unter Raumsperre. */
      const pruefFrisch = await grantZustandPruefen(store, grant, { jetzt, mandantVorab: mandant, verz });
      if (!pruefFrisch.aktiv) {
        return { fehler: pruefFrisch.grund || "inaktiv" };
      }

      const daten = projektionSupportEinsicht(mandant, grant.umfang);

      /* Audit-Log ZUERST (fail-closed — ohne Audit-Eintrag keine Datenausgabe!). */
      const auditEintrag = await supportAuditSchreiben({
        zeitMs: jetzt,
        ereignis: "zugriff",
        grantId: grant.id,
        supportfallId: grant.supportfallId,
        raum: grant.raum,
        mandantId: grant.mandantId,
        zweck: grant.zweck,
        umfang: grant.umfang,
        akteur: { art: "betreiber", kennung: akteurId },
      }, { verz });

      /* Serverseitige Mitteilung an jede aktive Kunden-Leitung dieses Mandanten. */
      const heute = heuteBerlin(new Date(jetzt));
      const basisNachrichten = Array.isArray(mandant.nachrichten) ? mandant.nachrichten : [];
      const neueNachrichten = [];
      for (const p of (Array.isArray(mandant.personen) ? mandant.personen : [])) {
        if (!p || typeof p !== "object" || p.rolle !== "leitung") continue;
        if (!aktivePerson(mandant, p.id, heute)) continue;
        neueNachrichten.push(servermitteilung({
          id: `n-support-${grant.id}-${auditEintrag.nr}-${p.id}`,
          personId: p.id,
          art: "supportEinsicht",
          titel: "Support-Lesezugriff erfolgt",
          text: `Supportfall ${grant.supportfallId}: Zeitbegrenzter Lesezugriff auf ${grant.umfang.join(", ")} (Zweck: ${grant.zweck}).`,
          ziel: "einstellungen",
          quelle: { art: "supportzugriff", grantId: grant.id, supportfallId: grant.supportfallId },
        }));
      }
      if (neueNachrichten.length > 0) {
        const aktualisierterMandant = {
          ...mandant,
          nachrichten: [...neueNachrichten, ...basisNachrichten],
        };
        const neueMandanten = bestand.mandanten.map((m, i) => (i === idx ? aktualisierterMandant : m));
        const schreibErg = await bestandSchreiben(
          store,
          zielRaum,
          { ...bestand, mandanten: neueMandanten },
          { erwarteterStand: gelesen.stand, durch: "Support-Lesezugriff" },
        );
        if (!schreibErg || schreibErg.ok !== true) {
          throw new SupportzugriffFehler(
            "Mitteilung an die Kunden-Leitung konnte nicht gespeichert werden.",
            503,
            "MITTEILUNG_FEHLER",
          );
        }
      }

      const neuerGrant = {
        ...grant,
        zugriffsZaehler: (Number.isInteger(grant.zugriffsZaehler) ? grant.zugriffsZaehler : 0) + 1,
        letzterZugriffAm: new Date(jetzt).toISOString(),
      };
      await grantSpeichern(store, neuerGrant);

      return { ok: true, daten, grant: grantAnsicht(neuerGrant), auditNr: auditEintrag.nr, mitteilungen: neueNachrichten.length };
    });

    if (ergebnis.fehler) {
      return verweigern(grant, ergebnis.fehler, 403, "GRANT_INAKTIV");
    }
    return ergebnis;
  });
}

/**
 * Entzieht und entfernt sämtliche Support-Grants eines gelöschten Raums
 * (aufgerufen aus `raumloeschung.mjs`). Das externe Audit-Protokoll unter
 * CENTRIC_ZUSTAND bleibt als Nachweis erhalten.
 */
export async function supportGrantsRaumEntziehen(store, raum, { verz = undefined } = {}) {
  const ids = await raumIndexLesen(store, raum);
  const gefunden = new Set(ids);
  try {
    const { blobs } = await store.list({ prefix: GRANT_PRAEFIX });
    for (const b of blobs) {
      const id = b.key.slice(GRANT_PRAEFIX.length);
      if (!GRANT_ID_MUSTER.test(id)) continue;
      const g = await grantLesen(store, id);
      if (g && g.raum === String(raum)) gefunden.add(id);
    }
  } catch { /* fehlende Auflistung darf den Index-Entzug nicht verhindern */ }

  let entfernt = 0;
  for (const id of gefunden) {
    const g = await grantLesen(store, id);
    if (g && g.status === "aktiv") {
      await supportAuditSchreiben({
        zeitMs: jetztMs(),
        ereignis: "entzogen",
        grantId: g.id,
        supportfallId: g.supportfallId,
        raum: g.raum,
        mandantId: g.mandantId,
        zweck: g.zweck,
        umfang: g.umfang,
        akteur: { art: "system", kennung: "raumloeschung" },
        grund: "betrieb-geloescht",
      }, { verz }).catch(() => {});
    }
    await store.delete(`${GRANT_PRAEFIX}${id}`);
    entfernt += 1;
  }
  await store.delete(RAUM_INDEX_KEY(raum));
  return { entfernt };
}
