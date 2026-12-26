/* ==========================================================================
   INDIVIDUAL-STAFFELN — Laufzeit-Ladung vertraulicher Großkunden-Orientierungen
   (PREISARCHITEKTUR 2027 § 22, Security Addendum PUBLIC-Repo-Schutz)

   Streng server-only (Import-Ban in src/, website/, werkzeug/website-preise.mjs).
   Enthält im Quellcode KEINERLEI reale interne Staffelwerte — Standard ist
   fail-closed `[]` („ab 1.299 €/Mon., Preis auf Anfrage“).

   Ladereihenfolge:
     1. Betreiberablage: Schlüssel `preiswerk:individual_staffeln`
        (Lesen nur Rolle "betreiber", Schreiben nur "betreiber" + 2FA)
     2. Betreiber-Umgebungsdatei: `CENTRIC_INDIVIDUAL_STAFFELN_DATEI`
        (absoluter Pfad, reguläre Datei, kein Symlink, in production
         (mode & 0o077) === 0, <= 16 KiB, striktes JSON-Schema)
     3. Fail-closed Standard: [] -> INDIVIDUAL_FALLBACK_ANZEIGE
   ========================================================================== */

import { createHash } from "node:crypto";
import { constants, openSync, fstatSync, readFileSync, closeSync } from "node:fs";
import { isAbsolute } from "node:path";

export const INDIVIDUAL_STAFFELN_KEY = "preiswerk:individual_staffeln";
export const INDIVIDUAL_STAFFELN_AUDIT_KEY = "preiswerk:individual_staffeln:audit";
export const INDIVIDUAL_STAFFELN_ENV = "CENTRIC_INDIVIDUAL_STAFFELN_DATEI";
export const INDIVIDUAL_STAFFELN_MAX_BYTES = 16 * 1024;
export const INDIVIDUAL_STAFFELN_MAX_EINTRAGE = 50;
export const INDIVIDUAL_FALLBACK_ANZEIGE = Object.freeze({
  abPreis: 1299,
  text: "ab 1.299 €/Mon., Preis auf Anfrage",
  aufAnfrage: true,
});

const PROTOTYP_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const ERLAUBTE_STAFFEL_FELDER = new Set(["bisMitarbeiter", "monatsNettoEuro", "notiz"]);

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const sauberNotiz = (s) => typeof s === "string"
  && s.length <= 160
  && [...s].every((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127 && c !== "<" && c !== ">");

function hatVerbotenenSchluessel(wert) {
  if (!wert || typeof wert !== "object") return false;
  const besucht = new WeakSet();
  const stapel = [wert];
  while (stapel.length) {
    const x = stapel.pop();
    if (!x || typeof x !== "object" || besucht.has(x)) continue;
    besucht.add(x);
    if (Array.isArray(x)) {
      for (const el of x) if (el && typeof el === "object") stapel.push(el);
    } else {
      for (const k of Object.keys(x)) {
        if (PROTOTYP_SCHLUESSEL.has(k)) return true;
        const v = x[k];
        if (v && typeof v === "object") stapel.push(v);
      }
    }
  }
  return false;
}

const istCentGenau = (n) => {
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 100_000_000) return false;
  const cent = Math.round(n * 100);
  return Math.abs(n * 100 - cent) < 1e-6;
};

/**
 * Validiert eine Liste von Individual-Staffeln nach strengem Schema.
 * @param {unknown} eingabe
 * @returns {{ ok: true, staffeln: ReadonlyArray<{ bisMitarbeiter: number|null, monatsNettoEuro: number|null, notiz?: string }> } | { ok: false, grund: string }}
 */
export function individualStaffelnValidieren(eingabe) {
  if (!Array.isArray(eingabe)) return { ok: false, grund: "Staffeln müssen eine Liste sein." };
  if (eingabe.length > INDIVIDUAL_STAFFELN_MAX_EINTRAGE) {
    return { ok: false, grund: `Höchstens ${INDIVIDUAL_STAFFELN_MAX_EINTRAGE} Staffelbänder erlaubt.` };
  }
  if (hatVerbotenenSchluessel(eingabe)) {
    return { ok: false, grund: "Unzulässiger Objektschlüssel." };
  }

  /** @type {Array<{ bisMitarbeiter: number|null, monatsNettoEuro: number|null, notiz?: string }>} */
  const bereinigt = [];
  let letztesBis = 0;
  let offenesEndeGesehen = false;

  for (let i = 0; i < eingabe.length; i++) {
    const roh = eingabe[i];
    if (!istObjekt(roh)) return { ok: false, grund: `Staffel ${i + 1}: Objekt erwartet.` };
    for (const k of Object.keys(roh)) {
      if (!ERLAUBTE_STAFFEL_FELDER.has(k)) {
        return { ok: false, grund: `Staffel ${i + 1}: Unbekanntes Feld.` };
      }
    }
    if (offenesEndeGesehen) {
      return { ok: false, grund: "Offene Obergrenze (null) ist nur beim letzten Staffelband erlaubt." };
    }

    const bis = roh.bisMitarbeiter;
    if (bis === null) {
      offenesEndeGesehen = true;
    } else if (typeof bis !== "number" || !Number.isSafeInteger(bis) || bis <= 0) {
      return { ok: false, grund: `Staffel ${i + 1}: bisMitarbeiter muss positive Ganzzahl oder null sein.` };
    } else if (bis <= letztesBis) {
      return { ok: false, grund: `Staffel ${i + 1}: bisMitarbeiter muss streng aufsteigend sein.` };
    } else {
      letztesBis = bis;
    }

    const preis = roh.monatsNettoEuro;
    if (preis !== null && !istCentGenau(preis)) {
      return { ok: false, grund: `Staffel ${i + 1}: monatsNettoEuro muss >= 0, centgenau oder null sein.` };
    }

    /** @type {{ bisMitarbeiter: number|null, monatsNettoEuro: number|null, notiz?: string }} */
    const eintrag = {
      bisMitarbeiter: bis,
      monatsNettoEuro: preis === null ? null : Math.round(preis * 100) / 100,
    };
    if (roh.notiz !== undefined) {
      if (!sauberNotiz(roh.notiz)) {
        return { ok: false, grund: `Staffel ${i + 1}: Ungültige Notiz (max. 160 Zeichen, keine Steuerzeichen oder spitzen Klammern).` };
      }
      eintrag.notiz = roh.notiz;
    }
    bereinigt.push(Object.freeze(eintrag));
  }

  return { ok: true, staffeln: Object.freeze(bereinigt) };
}

function ausEnvDateiLaden(env) {
  const pfad = env && typeof env[INDIVIDUAL_STAFFELN_ENV] === "string"
    ? env[INDIVIDUAL_STAFFELN_ENV].trim()
    : "";
  if (!pfad) return { vorhanden: false };
  if (!isAbsolute(pfad)) {
    return { vorhanden: true, ok: false, fehler: "env_pfad_nicht_absolut" };
  }
  let fd = null;
  let roh;
  try {
    fd = openSync(pfad, constants.O_RDONLY | constants.O_NOFOLLOW | (constants.O_NONBLOCK || 0));
    const stat = fstatSync(fd);
    if (!stat.isFile()) {
      return { vorhanden: true, ok: false, fehler: "env_datei_kein_regulaeres_file" };
    }
    if (env.NODE_ENV === "production" && (stat.mode & 0o077) !== 0) {
      return { vorhanden: true, ok: false, fehler: "env_datei_rechte_zu_offen" };
    }
    if (stat.size > INDIVIDUAL_STAFFELN_MAX_BYTES) {
      return { vorhanden: true, ok: false, fehler: "env_datei_zu_gross" };
    }
    roh = readFileSync(fd, "utf8");
  } catch (e) {
    const code = e && typeof e === "object" && "code" in e ? e.code : "";
    if (code === "ELOOP") return { vorhanden: true, ok: false, fehler: "env_datei_kein_regulaeres_file" };
    return { vorhanden: true, ok: false, fehler: "env_datei_nicht_lesbar" };
  } finally {
    if (fd !== null) {
      try { closeSync(fd); } catch { /* noop */ }
    }
  }
  let parsed;
  try {
    if (Buffer.byteLength(roh, "utf8") > INDIVIDUAL_STAFFELN_MAX_BYTES) {
      return { vorhanden: true, ok: false, fehler: "env_datei_zu_gross" };
    }
    parsed = JSON.parse(roh);
  } catch {
    return { vorhanden: true, ok: false, fehler: "env_datei_json_ungueltig" };
  }
  if (hatVerbotenenSchluessel(parsed)) {
    return { vorhanden: true, ok: false, fehler: "env_datei_schluessel_verboten" };
  }
  let liste = null;
  if (Array.isArray(parsed)) {
    liste = parsed;
  } else if (istObjekt(parsed) && parsed.format === 1 && Array.isArray(parsed.staffeln)) {
    liste = parsed.staffeln;
  } else {
    return { vorhanden: true, ok: false, fehler: "env_datei_schema_ungueltig" };
  }
  const val = individualStaffelnValidieren(liste);
  if (!val.ok) return { vorhanden: true, ok: false, fehler: "env_datei_schema_ungueltig" };
  return { vorhanden: true, ok: true, staffeln: val.staffeln };
}

/**
 * Lädt die internen Individual-Staffeln streng zur Laufzeit (Betreiber-only).
 * Reihenfolge: Store -> Env-Datei -> fail-closed `[]`.
 * @param {{ store?: any, env?: NodeJS.ProcessEnv, sitzung?: any }} [o]
 */
export async function individualStaffelnLaden({ store = null, env = process.env, sitzung = null } = {}) {
  if (!sitzung || typeof sitzung !== "object" || sitzung.rolle !== "betreiber") {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      fehler: "Zugriff auf interne Individual-Staffeln ist nur für Betreiber erlaubt.",
    };
  }

  let storeFehler = null;
  if (store && typeof store.get === "function") {
    try {
      const stand = await store.get(INDIVIDUAL_STAFFELN_KEY, { type: "json" });
      if (stand !== null && stand !== undefined) {
        if (!istObjekt(stand) || hatVerbotenenSchluessel(stand) || stand.format !== 1) {
          storeFehler = "store_format_ungueltig";
        } else {
          const val = individualStaffelnValidieren(stand.staffeln);
          if (!val.ok) {
            storeFehler = "store_schema_ungueltig";
          } else {
            return {
              ok: true,
              quelle: "store",
              staffeln: val.staffeln,
              anzeige: INDIVIDUAL_FALLBACK_ANZEIGE,
              aktualisiertAm: typeof stand.aktualisiertAm === "string" ? stand.aktualisiertAm : null,
            };
          }
        }
      }
    } catch {
      storeFehler = "store_lesefehler";
    }
  }

  const ausEnv = ausEnvDateiLaden(env);
  if (ausEnv.vorhanden) {
    if (ausEnv.ok) {
      return {
        ok: true,
        quelle: "env",
        staffeln: ausEnv.staffeln,
        anzeige: INDIVIDUAL_FALLBACK_ANZEIGE,
        ...(storeFehler ? { fehler: storeFehler } : {}),
      };
    }
    return {
      ok: true,
      quelle: "fallback",
      staffeln: Object.freeze([]),
      anzeige: INDIVIDUAL_FALLBACK_ANZEIGE,
      fehler: storeFehler || ausEnv.fehler,
    };
  }

  return {
    ok: true,
    quelle: "fallback",
    staffeln: Object.freeze([]),
    anzeige: INDIVIDUAL_FALLBACK_ANZEIGE,
    ...(storeFehler ? { fehler: storeFehler } : {}),
  };
}

/**
 * Speichert interne Individual-Staffeln in der Betreiberablage (nur Betreiber + frischer 2FA-Code).
 * Schreibt ein hashverkettetes Audit-Log OHNE Klartext-Beträge.
 * @param {{
 *   store: any,
 *   staffeln: unknown,
 *   sitzung: any,
 *   zweifaktorCode?: unknown,
 *   k?: string,
 *   jetzt?: string,
 *   faktorPruefFn?: (a: { store: any, k: string, sitzung: any, code?: unknown }) => Promise<{ antwort?: Response, aktiv?: boolean }>,
 * }} o
 */
export async function individualStaffelnSpeichern({
  store,
  staffeln,
  sitzung,
  zweifaktorCode,
  k = "individual-staffeln",
  jetzt = new Date().toISOString(),
  faktorPruefFn = null,
}) {
  if (!sitzung || typeof sitzung !== "object" || sitzung.rolle !== "betreiber") {
    return { ok: false, status: 403, code: "FORBIDDEN", fehler: "Nur Betreiber dürfen Individual-Staffeln speichern." };
  }
  if (!store || typeof store.setJSON !== "function" || typeof store.get !== "function") {
    return { ok: false, status: 500, code: "STORE_FEHLT", fehler: "Betreiberablage nicht verfügbar." };
  }
  const val = individualStaffelnValidieren(staffeln);
  if (!val.ok) {
    return { ok: false, status: 422, code: "SCHEMA_UNGUELTIG", fehler: /** @type {{ ok: false, grund: string }} */ (val).grund };
  }

  const pruefer = typeof faktorPruefFn === "function"
    ? faktorPruefFn
    : (await import("./betreiber-zweifaktor.mjs")).betreiberFaktorFrisch;
  const faktor = await pruefer({ store, k, sitzung, code: zweifaktorCode });
  if (faktor && faktor.antwort) {
    return {
      ok: false,
      status: faktor.antwort.status,
      code: "ZWEIFAKTOR_ERFORDERLICH",
      fehler: "Frischer zweiter Faktor erforderlich.",
      antwort: faktor.antwort,
    };
  }

  /* Append-only Hash-Audit ohne Klartext-Beträge — strikt fail-closed! */
  let audit = [];
  let rohAudit;
  try {
    rohAudit = await store.get(INDIVIDUAL_STAFFELN_AUDIT_KEY, { type: "json" });
  } catch {
    return { ok: false, status: 500, code: "AUDIT_FEHLER", fehler: "Audit-Kette nicht lesbar (fail-closed)." };
  }
  if (rohAudit !== null && rohAudit !== undefined) {
    if (!Array.isArray(rohAudit)) {
      return { ok: false, status: 500, code: "AUDIT_FEHLER", fehler: "Audit-Kette beschädigt (fail-closed)." };
    }
    let erwartetVorher = "0".repeat(64);
    for (const eintrag of rohAudit) {
      if (!istObjekt(eintrag) || typeof eintrag.hash !== "string" || eintrag.vorher !== erwartetVorher) {
        return { ok: false, status: 500, code: "AUDIT_FEHLER", fehler: "Audit-Kette beschädigt (fail-closed)." };
      }
      const { hash: gespeichertHash, ...ohneHash } = eintrag;
      const berechnet = createHash("sha256").update(JSON.stringify(ohneHash)).digest("hex");
      if (berechnet !== gespeichertHash) {
        return { ok: false, status: 500, code: "AUDIT_FEHLER", fehler: "Audit-Kette beschädigt (fail-closed)." };
      }
      erwartetVorher = gespeichertHash;
    }
    audit = [...rohAudit];
  }
  const aktualisiertVon = typeof sitzung.konto === "string" && sitzung.konto
    ? `konto:${createHash("sha256").update(sitzung.konto).digest("hex").slice(0, 12)}`
    : "betreiber";
  const stand = {
    format: 1,
    staffeln: val.staffeln,
    aktualisiertAm: String(jetzt),
    aktualisiertVon,
  };
  const vorher = audit.length ? audit[audit.length - 1].hash : "0".repeat(64);
  const eintragOhneHash = {
    zeit: String(jetzt),
    ereignis: "individual_staffeln_gespeichert",
    anzahlBaender: val.staffeln.length,
    von: aktualisiertVon,
    vorher,
  };
  const hash = createHash("sha256").update(JSON.stringify(eintragOhneHash)).digest("hex");
  audit.push({ ...eintragOhneHash, hash });
  await store.setJSON(INDIVIDUAL_STAFFELN_KEY, stand);
  await store.setJSON(INDIVIDUAL_STAFFELN_AUDIT_KEY, audit);

  return { ok: true, anzahlBaender: val.staffeln.length, aktualisiertAm: stand.aktualisiertAm };
}

/**
 * Empfiehlt das kleinste passende interne Staffelband (nur intern in Betreiberkonsole).
 * Bei `[]`, Überschreitung oder `monatsNettoEuro === null` immer fail-closed auf Anfrage.
 * @param {ReadonlyArray<{ bisMitarbeiter: number|null, monatsNettoEuro: number|null }>} staffeln
 * @param {number} aktiveMitarbeiter
 */
export function individualStaffelEmpfehlen(staffeln, aktiveMitarbeiter) {
  const ma = Number(aktiveMitarbeiter);
  if (!Array.isArray(staffeln) || staffeln.length === 0 || !Number.isFinite(ma) || ma < 0) {
    return {
      gefunden: false,
      monatsNettoEuro: null,
      aufAnfrage: true,
      hinweis: INDIVIDUAL_FALLBACK_ANZEIGE.text,
    };
  }
  const band = staffeln.find((b) => b && (b.bisMitarbeiter === null || ma <= b.bisMitarbeiter));
  if (!band || typeof band.monatsNettoEuro !== "number" || !Number.isFinite(band.monatsNettoEuro)) {
    return {
      gefunden: false,
      monatsNettoEuro: null,
      aufAnfrage: true,
      hinweis: INDIVIDUAL_FALLBACK_ANZEIGE.text,
    };
  }
  return {
    gefunden: true,
    bisMitarbeiter: band.bisMitarbeiter,
    monatsNettoEuro: Math.round(band.monatsNettoEuro * 100) / 100,
    aufAnfrage: false,
    hinweis: null,
  };
}
