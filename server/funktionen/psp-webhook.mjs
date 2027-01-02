/* ==========================================================================
   PSP-WEBHOOK — Fail-closed HTTP-Eingang (66, Vorbereitung, dunkel)

   Verarbeitet eingehende Zahlungsdienstleister-Webhooks strikt fail-closed
   über `webhookSignaturPruefen` und `erzeugePspHttpAdapter` aus
   `server/lib/zahlungs-http-transport.mjs`:
     - Ohne `CENTRIC_PSP_WEBHOOK_AN=1` liefert der Handler sofort `404`
       (sowohl über `config.aktiv()` in `server.mjs` vor dem Einlesen des
       Rumpfs als auch im Handler selbst bei direktem Aufruf).
     - Ohne konfiguriertes Geheimnis (`CENTRIC_PSP_WEBHOOK_GEHEIMNIS`,
       mindestens 24 Zeichen) antwortet der Handler fail-closed mit `503`.
     - Ausschließlich `POST` (`405`), strikt `application/json` (`415`),
       Byte-Obergrenze für den Rohrumpf (`413`), UTF-8-Prüfung (`400`),
       Tiefendeckel (`zuTief`) und Prototyp-Schlüssel-Sperre (`400`).
     - HMAC-SHA256-Prüfung in konstanter Zeit (`timingSafeEqual`) mit engem
       Replay-Zeitfenster (`x-centric-psp-zeitstempel`, `x-centric-psp-signatur`).
     - Idempotenz je `ereignisId` (Duplikat → `200`, parallel → `409`).
     - KEINE echten PSP-Netzaufrufe, KEINE echten Abbuchungen, KEIN Logging
       von Geheimnissen, Signaturen, Roh-Headern, IBANs oder BICs.

   Einbindung in `server.mjs` (bereits automatisch per `funktionenLaden()`
   geladen, solange diese Datei unter `server/funktionen/` liegt). Falls
   explizites Einhängen gewünscht ist, Modul `psp-webhook.mjs` unter
   `server/funktionen/` mit `config` (`path`, `aktiv`, `rumpfMax`,
   `ohneSitzungMax`) einbinden.
   ========================================================================== */

import { createHash, randomBytes } from "node:crypto";
import { getStore } from "../lib/ablage.mjs";
import { unterRaumsperre } from "../lib/raumsperre.mjs";
import {
  webhookSignaturPruefen,
  eingehendesWebhookEreignisNormalisieren,
} from "../lib/zahlungs-http-transport.mjs";
import {
  liveZahlungFreigegeben,
  buchungAktiv,
  EREIGNIS_TYPEN,
  RUECKLASTSCHRIFT_R_CODES,
  ADAPTER_FEHLERCODES,
  aliasFeldAufloesen,
  auditDetailsBereinigen,
} from "../lib/zahlungsadapter.mjs";
import { ruecklastschriftAusBankEreignisBuchen } from "./zahlungsstatus.mjs";
import { zuTief } from "../lib/rumpftiefe.mjs";
import { bremse, kennung, zuVielAntwort } from "../lib/schutz.mjs";

export const PSP_WEBHOOK_PFAD = "/api/psp-webhook";
export const PSP_WEBHOOK_MAX_BYTES = 64 * 1024;
export const PSP_WEBHOOK_TOLERANZ_SEK = 300;
export const PSP_WEBHOOK_SIGNATUR_KOPF = "x-centric-psp-signatur";
export const PSP_WEBHOOK_ZEITSTEMPEL_KOPF = "x-centric-psp-zeitstempel";
export const PSP_WEBHOOK_GEHEIMNIS_MIN = 24;
export const PSP_IDEMPOTENZ_MAX = 10_000;
export const PSP_IDEMPOTENZ_TTL_MS = 24 * 60 * 60 * 1000;
export const PSP_IDEMPOTENZ_LEASE_MS = 60 * 1000;
export const PSP_IDEMPOTENZ_PRAEFIX = "psp:idempotenz:";
const PSP_IDEMPOTENZ_AUFRAEUM_INTERVALL_MS = 5 * 60 * 1000;
const PSP_IDEMPOTENZ_AUFRAEUM_MAX = 25;

const EREIGNIS_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const FELD_ID_RE = /^[A-Za-z0-9._:-]{1,120}$/;
const SEPA_REF_RE = /^[A-Za-z0-9+?:().,' -]{1,35}$/;
const STEUERZEICHEN_RE = /[\u0000-\u001F\u007F]/; // eslint-disable-line no-control-regex
const ZEITSTEMPEL_RE = /^(?:0|[1-9]\d{0,11})$/;
const TAG_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MASKIERTE_IBAN_RE = /[A-Z]{2}\*\*\.\.\.[A-Z0-9]{4}/;
const BETRAG_MAX_CENT = 1_000_000_000;
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const EREIGNIS_TYP_MENGE = new Set(EREIGNIS_TYPEN);
const R_CODE_MENGE = new Set(RUECKLASTSCHRIFT_R_CODES);
const ERLAUBTE_503_FEHLERCODES = new Set([
  ...Object.values(ADAPTER_FEHLERCODES),
  "ADAPTER_FEHLER",
  "PSP_NICHT_VERFUEGBAR",
  "PSP_ANTWORT_ZU_GROSS",
  "PSP_ANTWORT_UNGUELTIG",
  "PSP_ZEITUEBERSCHREITUNG",
]);
const PSP_HTTP_CODE_RE = /^PSP_HTTP_[1-5]\d{2}$/;
const UTF8_DEKODER = new TextDecoder("utf-8", { fatal: true });

const SICHERE_KOEPFE = Object.freeze({
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
});

/**
 * Prüft ausschließlich den Aktivierungsschalter `CENTRIC_PSP_WEBHOOK_AN === "1"`.
 * @param {NodeJS.ProcessEnv | Record<string, string | undefined>} [env]
 */
export function pspWebhookAktiv(env = process.env) {
  return Boolean(env && env.CENTRIC_PSP_WEBHOOK_AN === "1");
}

/**
 * Begrenzter Idempotenzspeicher mit TTL gegen Replay und unbegrenztes Wachstum.
 * @param {{ maxEintraege?: number, ttlMs?: number }} [opt]
 */
export function erzeugeIdempotenzSpeicher(opt = {}) {
  const maxEintraege = Number.isInteger(opt.maxEintraege) && opt.maxEintraege >= 1
    ? opt.maxEintraege
    : PSP_IDEMPOTENZ_MAX;
  const ttlMs = Number.isInteger(opt.ttlMs) && opt.ttlMs >= 1000
    ? opt.ttlMs
    : PSP_IDEMPOTENZ_TTL_MS;
  /** @type {Map<string, { ablaufMs: number, signatur: string | null }>} */
  const gesehen = new Map();

  const aufraeumen = (jetztMs) => {
    for (const [id, eintrag] of gesehen) {
      if (eintrag.ablaufMs <= jetztMs) gesehen.delete(id);
    }
    while (gesehen.size > maxEintraege) {
      const aeltester = gesehen.keys().next().value;
      if (aeltester === undefined) break;
      gesehen.delete(aeltester);
    }
  };

  return Object.freeze({
    /** @param {string} id @param {number} [jetztMs] */
    hat(id, jetztMs = Date.now()) {
      aufraeumen(jetztMs);
      const eintrag = gesehen.get(id);
      return Boolean(eintrag && eintrag.ablaufMs > jetztMs);
    },
    /**
     * Prüft, ob `id` unbekannt, inhaltsgleich bereits verarbeitet oder mit
     * abweichender Nutzlast-Signatur kollidierend ist.
     * @param {string} id
     * @param {string | null} signatur
     * @param {number} [jetztMs]
     * @returns {"unbekannt" | "identisch" | "konflikt"}
     */
    abgleichen(id, signatur, jetztMs = Date.now()) {
      aufraeumen(jetztMs);
      const eintrag = gesehen.get(id);
      if (!eintrag || eintrag.ablaufMs <= jetztMs) return "unbekannt";
      if (eintrag.signatur !== null && signatur !== null && eintrag.signatur !== signatur) {
        return "konflikt";
      }
      return "identisch";
    },
    /** @param {string} id @param {number} [jetztMs] @param {string | null} [signatur] */
    merken(id, jetztMs = Date.now(), signatur = null) {
      aufraeumen(jetztMs);
      if (gesehen.has(id)) gesehen.delete(id);
      gesehen.set(id, { ablaufMs: jetztMs + ttlMs, signatur });
      aufraeumen(jetztMs);
    },
    groesse() {
      return gesehen.size;
    },
  });
}

const STANDARD_IDEMPOTENZ = erzeugeIdempotenzSpeicher();
/** @type {Set<string>} */
const STANDARD_IN_ARBEIT = new Set();

function idempotenzDateischluessel(id) {
  return `${PSP_IDEMPOTENZ_PRAEFIX}${createHash("sha256").update(String(id)).digest("hex")}`;
}

function idempotenzSperrSchluessel(dateischluessel) {
  return `@psp-idempotenz:${dateischluessel}`;
}

/** @type {Map<string, { bereinigtZuletztMs: number, sweepZeiger: number }>} */
const SWEEP_ZUSTAENDE = new Map();

function sweepZustandFuer() {
  const schluessel = `centric::${process.env.CENTRIC_DATEN || "/data"}`;
  let zustand = SWEEP_ZUSTAENDE.get(schluessel);
  if (!zustand) {
    zustand = { bereinigtZuletztMs: 0, sweepZeiger: 0 };
    SWEEP_ZUSTAENDE.set(schluessel, zustand);
  }
  return zustand;
}

/**
 * Persistenter, store-gestützter Idempotenzspeicher mit atomarer In-Flight-Lease
 * (über `store.setJSONWennNeu` + `unterRaumsperre` + per-Claim-`leaseToken`)
 * gegen Replay, Mehrfachbuchung nach Neustart, TOCTOU-Übernahmen und
 * gleichzeitige Doppelzustellungen.
 * @param {any} store
 * @param {{ ttlMs?: number, leaseMs?: number, aufraeumIntervallMs?: number, aufraeumMaxProAufruf?: number }} [opt]
 */
export function erzeugePersistenterIdempotenzSpeicher(store, opt = {}) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    throw new Error("Persistenter Idempotenzspeicher benötigt einen gültigen Store.");
  }
  const ttlMs = Number.isInteger(opt.ttlMs) && opt.ttlMs >= 1000
    ? opt.ttlMs
    : PSP_IDEMPOTENZ_TTL_MS;
  const leaseMs = Number.isInteger(opt.leaseMs) && opt.leaseMs >= 1000
    ? opt.leaseMs
    : PSP_IDEMPOTENZ_LEASE_MS;
  const aufraeumIntervallMs = Number.isInteger(opt.aufraeumIntervallMs) && opt.aufraeumIntervallMs >= 1000
    ? opt.aufraeumIntervallMs
    : PSP_IDEMPOTENZ_AUFRAEUM_INTERVALL_MS;
  const aufraeumMaxProAufruf = Number.isInteger(opt.aufraeumMaxProAufruf) && opt.aufraeumMaxProAufruf >= 1
    ? Math.min(opt.aufraeumMaxProAufruf, 500)
    : PSP_IDEMPOTENZ_AUFRAEUM_MAX;
  const hatAtomar = typeof store.setJSONWennNeu === "function";
  const hatDelete = typeof store.delete === "function";
  const hatList = typeof store.list === "function";
  const sweepZustand = sweepZustandFuer();

  async function lesenNachKey(k) {
    const roh = await store.get(k, { type: "json" });
    return roh && typeof roh === "object" && !Array.isArray(roh) ? roh : null;
  }

  async function lesen(id) {
    return lesenNachKey(idempotenzDateischluessel(id));
  }

  function aktiveLease(alt, jetztMs) {
    return Boolean(alt && alt.zustand === "in_arbeit" && Number.isFinite(alt.leaseBisMs) && alt.leaseBisMs > jetztMs);
  }

  async function abgelaufeneBereinigen(jetztMs = Date.now(), maxPruefen = aufraeumMaxProAufruf) {
    if (!hatList || !hatDelete) return 0;
    const limit = Number.isInteger(maxPruefen) && maxPruefen >= 1 ? Math.min(maxPruefen, 500) : aufraeumMaxProAufruf;
    let blobs;
    try {
      const res = await store.list({ prefix: PSP_IDEMPOTENZ_PRAEFIX });
      blobs = Array.isArray(res && res.blobs) ? res.blobs : [];
    } catch {
      return 0;
    }
    const kandidaten = blobs
      .map((b) => (b && typeof b.key === "string" ? b.key : ""))
      .filter((key) => key.startsWith(PSP_IDEMPOTENZ_PRAEFIX));
    if (!kandidaten.length) return 0;
    const start = sweepZustand.sweepZeiger % kandidaten.length;
    const anzahl = Math.min(limit, kandidaten.length);
    let geloescht = 0;
    for (let i = 0; i < anzahl; i += 1) {
      const k = kandidaten[(start + i) % kandidaten.length];
      try {
        const entfernt = await unterRaumsperre(idempotenzSperrSchluessel(k), async () => {
          const alt = await lesenNachKey(k);
          if (!alt) return false;
          if (aktiveLease(alt, jetztMs)) return false;
          if (Number.isFinite(alt.ablaufMs) && alt.ablaufMs > jetztMs) return false;
          await store.delete(k);
          return true;
        });
        if (entfernt) geloescht += 1;
      } catch {
        // Einzelner Lesefehler darf den restlichen Sweep nicht abbrechen.
      }
    }
    const rest = kandidaten.length - geloescht;
    sweepZustand.sweepZeiger = rest > 0 ? Math.max(0, start + anzahl - geloescht) % rest : 0;
    return geloescht;
  }

  async function beanspruchen(id, signatur = null, jetztMs = Date.now()) {
    if (hatList && hatDelete && jetztMs - sweepZustand.bereinigtZuletztMs >= aufraeumIntervallMs) {
      sweepZustand.bereinigtZuletztMs = jetztMs;
      await abgelaufeneBereinigen(jetztMs, aufraeumMaxProAufruf).catch(() => {});
    }
    const k = idempotenzDateischluessel(id);
    const leaseToken = randomBytes(16).toString("hex");
    const leaseDaten = {
      zustand: "in_arbeit",
      leaseToken,
      signatur,
      leaseBisMs: jetztMs + leaseMs,
      ablaufMs: jetztMs + ttlMs,
    };
    return unterRaumsperre(idempotenzSperrSchluessel(k), async () => {
      if (hatAtomar) {
        const angelegt = await store.setJSONWennNeu(k, leaseDaten);
        if (angelegt) return { status: "beansprucht", leaseToken };
      }
      const alt = await lesenNachKey(k);
      if (!alt) {
        if (hatAtomar) {
          const neu = await store.setJSONWennNeu(k, leaseDaten);
          return neu ? { status: "beansprucht", leaseToken } : { status: "in_arbeit" };
        }
        await store.setJSON(k, leaseDaten);
        return { status: "beansprucht", leaseToken };
      }
      if (aktiveLease(alt, jetztMs)) {
        return { status: "in_arbeit" };
      }
      if (!Number.isFinite(alt.ablaufMs) || alt.ablaufMs <= jetztMs) {
        if (hatAtomar && hatDelete) {
          await store.delete(k).catch(() => {});
          const neu = await store.setJSONWennNeu(k, leaseDaten);
          return neu ? { status: "beansprucht", leaseToken } : { status: "in_arbeit" };
        }
        await store.setJSON(k, leaseDaten);
        return { status: "beansprucht", leaseToken };
      }
      if (alt.zustand === "erledigt") {
        if (alt.signatur !== null && alt.signatur !== undefined && signatur !== null && alt.signatur !== signatur) {
          return { status: "konflikt" };
        }
        return { status: "identisch" };
      }
      if (alt.zustand === "in_arbeit") {
        // Lease ist abgelaufen (Serialisierung über unterRaumsperre verhindert Doppelübernahme).
        await store.setJSON(k, leaseDaten);
        return { status: "beansprucht", leaseToken };
      }
      if (hatAtomar && hatDelete) {
        await store.delete(k).catch(() => {});
        const neu = await store.setJSONWennNeu(k, leaseDaten);
        return neu ? { status: "beansprucht", leaseToken } : { status: "in_arbeit" };
      }
      await store.setJSON(k, leaseDaten);
      return { status: "beansprucht", leaseToken };
    });
  }

  async function abschliessen(id, signatur = null, jetztMs = Date.now(), leaseToken = null) {
    if (typeof leaseToken !== "string" || !leaseToken) return false;
    const k = idempotenzDateischluessel(id);
    return unterRaumsperre(idempotenzSperrSchluessel(k), async () => {
      const alt = await lesenNachKey(k);
      if (!alt || alt.zustand !== "in_arbeit" || alt.leaseToken !== leaseToken) {
        return false;
      }
      await store.setJSON(k, {
        zustand: "erledigt",
        signatur,
        ablaufMs: jetztMs + ttlMs,
      });
      return true;
    });
  }

  async function freigeben(id, leaseToken = null) {
    if (typeof leaseToken !== "string" || !leaseToken) return false;
    const k = idempotenzDateischluessel(id);
    return unterRaumsperre(idempotenzSperrSchluessel(k), async () => {
      const alt = await lesenNachKey(k);
      if (!alt || alt.zustand !== "in_arbeit" || alt.leaseToken !== leaseToken) {
        return false;
      }
      if (hatDelete) {
        await store.delete(k).catch(() => {});
        return true;
      }
      await store.setJSON(k, {
        zustand: "frei",
        signatur: null,
        ablaufMs: 0,
      });
      return true;
    });
  }

  return Object.freeze({
    persistent: true,
    async hat(id, jetztMs = Date.now()) {
      const alt = await lesen(id);
      return Boolean(alt && alt.zustand === "erledigt" && alt.ablaufMs > jetztMs);
    },
    async abgleichen(id, signatur, jetztMs = Date.now()) {
      const alt = await lesen(id);
      if (!alt || !Number.isFinite(alt.ablaufMs) || alt.ablaufMs <= jetztMs || alt.zustand !== "erledigt") {
        return "unbekannt";
      }
      if (alt.signatur !== null && alt.signatur !== undefined && signatur !== null && alt.signatur !== signatur) {
        return "konflikt";
      }
      return "identisch";
    },
    async merken(id, jetztMs = Date.now(), signatur = null) {
      const k = idempotenzDateischluessel(id);
      await unterRaumsperre(idempotenzSperrSchluessel(k), async () => {
        await store.setJSON(k, {
          zustand: "erledigt",
          signatur,
          ablaufMs: jetztMs + ttlMs,
        });
      });
    },
    beanspruchen,
    abschliessen,
    freigeben,
    bereinigen: abgelaufeneBereinigen,
  });
}

function antwortJson(daten, status, zusatzKoepfe = {}) {
  return new Response(JSON.stringify(daten), {
    status,
    headers: { ...SICHERE_KOEPFE, ...zusatzKoepfe },
  });
}

function fehlerAntwort(status, code, fehler, zusatzKoepfe = {}) {
  return antwortJson({ ok: false, code, fehler }, status, zusatzKoepfe);
}

function istJsonInhaltstyp(headerWert) {
  if (typeof headerWert !== "string") return false;
  const medientyp = headerWert.split(";")[0].trim().toLowerCase();
  return medientyp === "application/json";
}

function hatVerbotenenSchluessel(wert) {
  if (!wert || typeof wert !== "object") return false;
  const gesehen = new WeakSet();
  const stapel = [wert];
  while (stapel.length) {
    const aktuell = stapel.pop();
    if (!aktuell || typeof aktuell !== "object" || gesehen.has(aktuell)) continue;
    gesehen.add(aktuell);
    if (Array.isArray(aktuell)) {
      for (const el of aktuell) if (el && typeof el === "object") stapel.push(el);
      continue;
    }
    for (const k of Object.keys(aktuell)) {
      if (VERBOTENE_SCHLUESSEL.has(k)) return true;
      const v = aktuell[k];
      if (v && typeof v === "object") stapel.push(v);
    }
  }
  return false;
}

function geheimnisEntfernen(wert, geheimnis) {
  const sauber = auditDetailsBereinigen(wert);
  if (!geheimnis) return sauber;
  let json = JSON.stringify(sauber);
  if (!json) return sauber;
  const escaped = JSON.stringify(geheimnis).slice(1, -1);
  let geaendert = false;
  if (json.includes(geheimnis)) {
    json = json.split(geheimnis).join("[ENTFERNT]");
    geaendert = true;
  }
  if (escaped && escaped !== geheimnis && json.includes(escaped)) {
    json = json.split(escaped).join("[ENTFERNT]");
    geaendert = true;
  }
  return geaendert ? JSON.parse(json) : sauber;
}

async function rohtextEinlesen(req, maxBytes) {
  const clRoh = req.headers.get("content-length");
  if (clRoh !== null && clRoh.trim() !== "") {
    if (!/^\d+$/.test(clRoh.trim())) {
      return { ok: false, status: 400, code: "CONTENT_LENGTH_UNGUELTIG", fehler: "Content-Length ist ungültig." };
    }
    if (Number(clRoh.trim()) > maxBytes) {
      return { ok: false, status: 413, code: "RUMPF_ZU_GROSS", fehler: "Anfrage zu groß." };
    }
  }
  if (!req.body) return { ok: true, rohtext: "" };
  const reader = req.body.getReader();
  /** @type {Uint8Array[]} */
  const teile = [];
  let gesamt = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) continue;
      gesamt += value.byteLength;
      if (gesamt > maxBytes) {
        await reader.cancel().catch(() => { /* Stromabbruch bei Größenüberschreitung */ });
        return { ok: false, status: 413, code: "RUMPF_ZU_GROSS", fehler: "Anfrage zu groß." };
      }
      teile.push(value);
    }
  } catch {
    return { ok: false, status: 400, code: "ROHTEXT_NICHT_LESBAR", fehler: "Anfragerumpf nicht lesbar." };
  }
  if (gesamt === 0) return { ok: true, rohtext: "" };
  try {
    return { ok: true, rohtext: UTF8_DEKODER.decode(Buffer.concat(teile, gesamt)) };
  } catch {
    return { ok: false, status: 400, code: "ROHTEXT_UNGUELTIG_UTF8", fehler: "Anfragerumpf ist kein gültiges UTF-8." };
  }
}

function datumGueltig(s) {
  if (typeof s !== "string") return false;
  const m = TAG_RE.exec(s);
  if (!m) return false;
  const j = Number(m[1]), mo = Number(m[2]), t = Number(m[3]);
  const d = new Date(Date.UTC(j, mo - 1, t));
  return d.getUTCFullYear() === j && d.getUTCMonth() === mo - 1 && d.getUTCDate() === t;
}

function enthaeltKlartextIban(s) {
  if (typeof s !== "string" || s.length < 15) return false;
  const bereinigt = auditDetailsBereinigen(s);
  return typeof bereinigt === "string" && bereinigt !== s && MASKIERTE_IBAN_RE.test(bereinigt);
}

function kanonischeEreignisSignatur(ereignis) {
  const k = (x) => {
    if (Array.isArray(x)) return `[${x.map((e) => (e === undefined ? "null" : k(e))).join(",")}]`;
    if (x && typeof x === "object") {
      return `{${Object.keys(x).filter((s) => x[s] !== undefined).sort()
        .map((s) => `${JSON.stringify(s)}:${k(x[s])}`).join(",")}}`;
    }
    return JSON.stringify(x) ?? "undefined";
  };
  return createHash("sha256").update(k(ereignis)).digest("hex");
}

function ereignisValidieren(daten) {
  if (!daten || typeof daten !== "object" || Array.isArray(daten)) {
    return { ok: false, code: "JSON_UNGUELTIG", fehler: "JSON-Objekt erwartet." };
  }
  if (zuTief(daten)) {
    return { ok: false, code: "RUMPF_ZU_TIEF", fehler: "JSON-Rumpf ist zu tief verschachtelt." };
  }
  if (hatVerbotenenSchluessel(daten)) {
    return { ok: false, code: ADAPTER_FEHLERCODES.PROTOTYP_SCHLUESSEL, fehler: "Unzulässiger Schlüssel im Rumpf." };
  }
  const ereignisId = typeof daten.ereignisId === "string" ? daten.ereignisId.trim() : "";
  if (!EREIGNIS_ID_RE.test(ereignisId) || enthaeltKlartextIban(ereignisId)) {
    return { ok: false, code: "EREIGNIS_ID_UNGUELTIG", fehler: "ereignisId fehlt oder ist ungültig." };
  }
  const typ = typeof daten.typ === "string" ? daten.typ.trim() : "";
  if (!EREIGNIS_TYP_MENGE.has(typ)) {
    return { ok: false, code: "EREIGNIS_TYP_UNGUELTIG", fehler: "Ereignistyp nicht unterstützt." };
  }
  /** @type {Record<string, any>} */
  const normalisiert = { ereignisId, typ };
  if (daten.mandantId !== undefined && daten.mandantId !== null) {
    if (typeof daten.mandantId !== "string" || !FELD_ID_RE.test(daten.mandantId.trim()) || enthaeltKlartextIban(daten.mandantId)) {
      return { ok: false, code: "EINGABE_UNGUELTIG", fehler: "mandantId ist ungültig." };
    }
    normalisiert.mandantId = daten.mandantId.trim();
  }
  if (daten.einzugId !== undefined && daten.einzugId !== null) {
    if (typeof daten.einzugId !== "string" || !FELD_ID_RE.test(daten.einzugId.trim()) || enthaeltKlartextIban(daten.einzugId)) {
      return { ok: false, code: "EINGABE_UNGUELTIG", fehler: "einzugId ist ungültig." };
    }
    normalisiert.einzugId = daten.einzugId.trim();
  }
  if (daten.betragCent !== undefined && daten.betragCent !== null) {
    if (typeof daten.betragCent !== "number" || !Number.isSafeInteger(daten.betragCent)
      || daten.betragCent < 0 || daten.betragCent > BETRAG_MAX_CENT) {
      return { ok: false, code: "EINGABE_UNGUELTIG", fehler: "betragCent ist ungültig." };
    }
    normalisiert.betragCent = daten.betragCent;
  }
  if (daten.gebuehrCent !== undefined && daten.gebuehrCent !== null) {
    if (typeof daten.gebuehrCent !== "number" || !Number.isSafeInteger(daten.gebuehrCent)
      || daten.gebuehrCent < 0 || daten.gebuehrCent > BETRAG_MAX_CENT) {
      return { ok: false, code: "EINGABE_UNGUELTIG", fehler: "gebuehrCent ist ungültig." };
    }
    normalisiert.gebuehrCent = daten.gebuehrCent;
  }
  if (daten.waehrung !== undefined && daten.waehrung !== null) {
    if (daten.waehrung !== "EUR") {
      return { ok: false, code: "EINGABE_UNGUELTIG", fehler: "Nur EUR wird unterstützt." };
    }
    normalisiert.waehrung = "EUR";
  }
  if (daten.datum !== undefined && daten.datum !== null) {
    if (!datumGueltig(daten.datum)) {
      return { ok: false, code: "EINGABE_UNGUELTIG", fehler: "datum muss im Format JJJJ-MM-TT sein." };
    }
    normalisiert.datum = daten.datum;
  }
  if (daten.grundcode !== undefined && daten.grundcode !== null) {
    if (typeof daten.grundcode !== "string" || !R_CODE_MENGE.has(daten.grundcode)) {
      return { ok: false, code: "EINGABE_UNGUELTIG", fehler: "grundcode ist ungültig." };
    }
    normalisiert.grundcode = daten.grundcode;
  }
  if (daten.rechnungsNummer !== undefined && daten.rechnungsNummer !== null) {
    if (typeof daten.rechnungsNummer !== "string" || STEUERZEICHEN_RE.test(daten.rechnungsNummer) || !FELD_ID_RE.test(daten.rechnungsNummer.trim()) || enthaeltKlartextIban(daten.rechnungsNummer)) {
      return { ok: false, code: "EINGABE_UNGUELTIG", fehler: "rechnungsNummer ist ungültig." };
    }
    normalisiert.rechnungsNummer = daten.rechnungsNummer.trim();
  }
  const mandatAlias = aliasFeldAufloesen(daten, "mandatReferenz", "mandatId", { max: 80 });
  if (!mandatAlias.ok) {
    return { ok: false, code: "EINGABE_UNGUELTIG", fehler: mandatAlias.fehler };
  }
  if (mandatAlias.wert) {
    if (!FELD_ID_RE.test(mandatAlias.wert) || enthaeltKlartextIban(mandatAlias.wert)) {
      return { ok: false, code: "EINGABE_UNGUELTIG", fehler: "mandatReferenz ist ungültig." };
    }
    normalisiert.mandatReferenz = mandatAlias.wert;
  }
  if (daten.endeZuEndeId !== undefined && daten.endeZuEndeId !== null) {
    if (typeof daten.endeZuEndeId !== "string" || STEUERZEICHEN_RE.test(daten.endeZuEndeId) || !SEPA_REF_RE.test(daten.endeZuEndeId.trim()) || enthaeltKlartextIban(daten.endeZuEndeId)) {
      return { ok: false, code: "EINGABE_UNGUELTIG", fehler: "endeZuEndeId ist ungültig." };
    }
    normalisiert.endeZuEndeId = daten.endeZuEndeId.trim();
  }
  if (daten.hinweis !== undefined && daten.hinweis !== null) {
    if (typeof daten.hinweis !== "string" || daten.hinweis.length > 500 || STEUERZEICHEN_RE.test(daten.hinweis)) {
      return { ok: false, code: "EINGABE_UNGUELTIG", fehler: "hinweis ist ungültig." };
    }
    normalisiert.hinweis = String(auditDetailsBereinigen(daten.hinweis.trim()));
  }
  return { ok: true, ereignis: normalisiert };
}

function protokolliere(auditFn, geheimnis, eintrag) {
  if (typeof auditFn !== "function") return;
  try {
    auditFn(geheimnisEntfernen(eintrag, geheimnis));
  } catch { /* Audit-Fehler blockieren nie die fail-closed HTTP-Antwort */ }
}

/**
 * Fail-closed Handler für eingehende PSP-Webhooks.
 * @param {Request} req
 * @param {{
 *   env?: NodeJS.ProcessEnv | Record<string, string | undefined>,
 *   store?: any,
 *   aktiv?: boolean,
 *   geheimnis?: string,
 *   jetztSek?: number | (() => number),
 *   toleranzSek?: number,
 *   maxBytes?: number,
 *   adapter?: ReturnType<typeof import("../lib/zahlungs-http-transport.mjs").erzeugePspHttpAdapter>,
 *   abgleichFn?: (e: { ereignis: Record<string, any>, ergebnis: Record<string, any> }) => Promise<Record<string, any>> | Record<string, any>,
 *   idempotenzSpeicher?: ReturnType<typeof erzeugeIdempotenzSpeicher> | ReturnType<typeof erzeugePersistenterIdempotenzSpeicher>,
 *   inArbeit?: Set<string>,
 *   audit?: (e: Record<string, any>) => void,
 * }} [opt]
 * @returns {Promise<Response>}
 */
export async function pspWebhookBehandeln(req, opt = {}) {
  const env = opt.env || process.env;
  const auditFn = opt.audit;
  const geheimnisRoh = opt.geheimnis !== undefined ? opt.geheimnis : env.CENTRIC_PSP_WEBHOOK_GEHEIMNIS;
  const geheimnisSauber = typeof geheimnisRoh === "string" ? geheimnisRoh.trim() : "";

  const istAktiv = opt.aktiv !== undefined ? opt.aktiv === true : pspWebhookAktiv(env);
  if (!istAktiv) {
    protokolliere(auditFn, geheimnisSauber, { bereich: "psp_webhook", status: 404, code: "NICHT_AKTIV" });
    return fehlerAntwort(404, "NICHT_AKTIV", "Nicht gefunden.");
  }

  if (!req || req.method !== "POST") {
    protokolliere(auditFn, geheimnisSauber, { bereich: "psp_webhook", status: 405, code: "METHODE_NICHT_ERLAUBT" });
    return fehlerAntwort(405, "METHODE_NICHT_ERLAUBT", "Nur POST ist erlaubt.", { allow: "POST" });
  }

  /* W58 F-05: Rate-Limit je Herkunft VOR Rumpf-Einlesen und HMAC-Pruefung (W33 Webhook-DoS); Art „schreiben“. */
  const bz = await bremse("schreiben", kennung(req, null));
  if (!bz.frei) {
    protokolliere(auditFn, geheimnisSauber, { bereich: "psp_webhook", status: 429, code: "ZU_VIELE_ANFRAGEN" });
    return zuVielAntwort(bz.wartet);
  }

  if (geheimnisSauber.length < PSP_WEBHOOK_GEHEIMNIS_MIN) {
    protokolliere(auditFn, geheimnisSauber, { bereich: "psp_webhook", status: 503, code: "WEBHOOK_NICHT_KONFIGURIERT" });
    return fehlerAntwort(503, "WEBHOOK_NICHT_KONFIGURIERT", "Webhook ist nicht konfiguriert.");
  }

  if (!istJsonInhaltstyp(req.headers.get("content-type"))) {
    protokolliere(auditFn, geheimnisSauber, { bereich: "psp_webhook", status: 415, code: "INHALTSTYP_UNGUELTIG" });
    return fehlerAntwort(415, "INHALTSTYP_UNGUELTIG", "Content-Type muss application/json sein.");
  }

  const maxBytes = Number.isInteger(opt.maxBytes) && opt.maxBytes >= 1 && opt.maxBytes <= PSP_WEBHOOK_MAX_BYTES
    ? opt.maxBytes
    : PSP_WEBHOOK_MAX_BYTES;
  const gelesen = await rohtextEinlesen(req, maxBytes);
  if (!gelesen.ok) {
    protokolliere(auditFn, geheimnisSauber, { bereich: "psp_webhook", status: gelesen.status, code: gelesen.code });
    return fehlerAntwort(gelesen.status, gelesen.code, gelesen.fehler);
  }
  if (!gelesen.rohtext.length) {
    protokolliere(auditFn, geheimnisSauber, { bereich: "psp_webhook", status: 400, code: "ROHTEXT_LEER" });
    return fehlerAntwort(400, "ROHTEXT_LEER", "Anfragerumpf darf nicht leer sein.");
  }

  const zeitstempelRoh = (req.headers.get(PSP_WEBHOOK_ZEITSTEMPEL_KOPF) || "").trim();
  if (!ZEITSTEMPEL_RE.test(zeitstempelRoh)) {
    protokolliere(auditFn, geheimnisSauber, { bereich: "psp_webhook", status: 403, code: "ZEITSTEMPEL_UNGUELTIG" });
    return fehlerAntwort(403, "ZEITSTEMPEL_UNGUELTIG", "Webhook-Zeitstempel fehlt oder ist ungültig.");
  }
  const zeitstempelSek = Number(zeitstempelRoh);
  const jetztSek = typeof opt.jetztSek === "function"
    ? opt.jetztSek()
    : (Number.isFinite(opt.jetztSek) ? opt.jetztSek : Math.floor(Date.now() / 1000));
  const toleranzSek = Number.isInteger(opt.toleranzSek) && opt.toleranzSek >= 1 && opt.toleranzSek <= 3600
    ? opt.toleranzSek
    : PSP_WEBHOOK_TOLERANZ_SEK;
  const signaturHeader = (req.headers.get(PSP_WEBHOOK_SIGNATUR_KOPF) || "").trim();

  const sigPruefung = webhookSignaturPruefen({
    rohtext: gelesen.rohtext,
    signaturHeader,
    geheimnis: geheimnisSauber,
    zeitstempelSek,
    jetztSek,
    toleranzSek,
  });
  if (!sigPruefung.ok) {
    protokolliere(auditFn, geheimnisSauber, { bereich: "psp_webhook", status: 403, code: sigPruefung.grund });
    return fehlerAntwort(403, sigPruefung.grund || "SIGNATUR_UNGUELTIG", "Webhook-Signatur abgelehnt.");
  }

  let rohDaten;
  try {
    rohDaten = JSON.parse(gelesen.rohtext);
  } catch {
    protokolliere(auditFn, geheimnisSauber, { bereich: "psp_webhook", status: 400, code: "JSON_UNGUELTIG" });
    return fehlerAntwort(400, "JSON_UNGUELTIG", "Anfragerumpf ist kein gültiges JSON.");
  }

  const valid = ereignisValidieren(rohDaten);
  if (!valid.ok) {
    protokolliere(auditFn, geheimnisSauber, { bereich: "psp_webhook", status: 400, code: valid.code });
    return fehlerAntwort(400, valid.code, valid.fehler);
  }

  const { ereignis } = valid;
  const ereignisSignatur = kanonischeEreignisSignatur(ereignis);
  const idempotenzSchluessel = ereignis.mandantId
    ? JSON.stringify([ereignis.mandantId, ereignis.ereignisId])
    : ereignis.ereignisId;
  const store = opt.store || null;
  const idempotenz = opt.idempotenzSpeicher
    || (store ? erzeugePersistenterIdempotenzSpeicher(store) : STANDARD_IDEMPOTENZ);
  const inArbeit = opt.inArbeit || STANDARD_IN_ARBEIT;
  const jetztMs = Math.round(jetztSek * 1000);
  const nutztPersistenteLease = typeof idempotenz.beanspruchen === "function";

  let leaseGehalten = false;
  let leaseToken = null;
  let commitErfolgt = false;

  if (nutztPersistenteLease) {
    let claim;
    try {
      claim = await idempotenz.beanspruchen(idempotenzSchluessel, ereignisSignatur, jetztMs);
    } catch {
      protokolliere(auditFn, geheimnisSauber, {
        bereich: "psp_webhook",
        status: 503,
        code: "IDEMPOTENZ_NICHT_VERFUEGBAR",
        ereignisId: ereignis.ereignisId,
        typ: ereignis.typ,
      });
      return fehlerAntwort(503, "IDEMPOTENZ_NICHT_VERFUEGBAR", "Idempotenzspeicher ist derzeit nicht verfügbar.");
    }
    if (claim.status === "konflikt") {
      protokolliere(auditFn, geheimnisSauber, {
        bereich: "psp_webhook",
        status: 409,
        code: ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT,
        ereignisId: ereignis.ereignisId,
        typ: ereignis.typ,
      });
      return fehlerAntwort(409, ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT, "ereignisId wurde bereits mit abweichendem Inhalt verarbeitet.");
    }
    if (claim.status === "identisch") {
      protokolliere(auditFn, geheimnisSauber, {
        bereich: "psp_webhook",
        status: 200,
        code: "EREIGNIS_BEREITS_VERARBEITET",
        ereignisId: ereignis.ereignisId,
        typ: ereignis.typ,
        duplikat: true,
      });
      return antwortJson({
        ok: true,
        duplikat: true,
        verarbeitet: false,
        ereignisId: ereignis.ereignisId,
        typ: ereignis.typ,
        code: "EREIGNIS_BEREITS_VERARBEITET",
        liveZahlungFreigegeben: liveZahlungFreigegeben(),
        buchungAktiv: buchungAktiv(),
      }, 200);
    }
    if (claim.status === "in_arbeit") {
      protokolliere(auditFn, geheimnisSauber, {
        bereich: "psp_webhook",
        status: 409,
        code: "EREIGNIS_IN_BEARBEITUNG",
        ereignisId: ereignis.ereignisId,
        typ: ereignis.typ,
      });
      return fehlerAntwort(409, "EREIGNIS_IN_BEARBEITUNG", "Ereignis wird bereits verarbeitet.");
    }
    leaseGehalten = true;
    leaseToken = typeof claim.leaseToken === "string" && claim.leaseToken ? claim.leaseToken : null;
  } else {
    const idemStatus = typeof idempotenz.abgleichen === "function"
      ? await idempotenz.abgleichen(idempotenzSchluessel, ereignisSignatur, jetztMs)
      : ((await idempotenz.hat(idempotenzSchluessel, jetztMs)) ? "identisch" : "unbekannt");

    if (idemStatus === "konflikt") {
      protokolliere(auditFn, geheimnisSauber, {
        bereich: "psp_webhook",
        status: 409,
        code: ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT,
        ereignisId: ereignis.ereignisId,
        typ: ereignis.typ,
      });
      return fehlerAntwort(409, ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT, "ereignisId wurde bereits mit abweichendem Inhalt verarbeitet.");
    }

    if (idemStatus === "identisch") {
      protokolliere(auditFn, geheimnisSauber, {
        bereich: "psp_webhook",
        status: 200,
        code: "EREIGNIS_BEREITS_VERARBEITET",
        ereignisId: ereignis.ereignisId,
        typ: ereignis.typ,
        duplikat: true,
      });
      return antwortJson({
        ok: true,
        duplikat: true,
        verarbeitet: false,
        ereignisId: ereignis.ereignisId,
        typ: ereignis.typ,
        code: "EREIGNIS_BEREITS_VERARBEITET",
        liveZahlungFreigegeben: liveZahlungFreigegeben(),
        buchungAktiv: buchungAktiv(),
      }, 200);
    }

    if (inArbeit.has(idempotenzSchluessel)) {
      protokolliere(auditFn, geheimnisSauber, {
        bereich: "psp_webhook",
        status: 409,
        code: "EREIGNIS_IN_BEARBEITUNG",
        ereignisId: ereignis.ereignisId,
        typ: ereignis.typ,
      });
      return fehlerAntwort(409, "EREIGNIS_IN_BEARBEITUNG", "Ereignis wird bereits verarbeitet.");
    }
  }

  inArbeit.add(idempotenzSchluessel);
  const idempotenzAbschliessen = async () => {
    if (nutztPersistenteLease && typeof idempotenz.abschliessen === "function") {
      const ok = await idempotenz.abschliessen(idempotenzSchluessel, ereignisSignatur, jetztMs, leaseToken);
      if (ok === false) return false;
    } else {
      await idempotenz.merken(idempotenzSchluessel, jetztMs, ereignisSignatur);
    }
    commitErfolgt = true;
    return true;
  };
  try {
    // Eingehende Webhooks werden lokal normalisiert (kein ausgehendes POST /ereignisse zurück zum PSP).
    // Ohne injizierten Adapter bleiben die harten Sperren strikt geschlossen (202 LIVE_GESPERRT).
    const ergebnis = opt.adapter
      ? await opt.adapter.ereignisVerarbeiten(geheimnisEntfernen(ereignis, geheimnisSauber))
      : ((!liveZahlungFreigegeben() || !buchungAktiv())
        ? { ok: false, code: ADAPTER_FEHLERCODES.LIVE_GESPERRT, fehler: "Live-Zahlungsbetrieb ist gesperrt (fail-closed)." }
        : eingehendesWebhookEreignisNormalisieren(geheimnisEntfernen(ereignis, geheimnisSauber)));

    if (ergebnis && ergebnis.ok === true) {
      const abgleichRoh = typeof opt.abgleichFn === "function"
        ? await opt.abgleichFn({
            ereignis: geheimnisEntfernen(ereignis, geheimnisSauber),
            ergebnis: geheimnisEntfernen(ergebnis, geheimnisSauber),
          })
        : null;
      if (abgleichRoh && abgleichRoh.ok === false) {
        const rohAbgleichCode = typeof abgleichRoh.code === "string" ? abgleichRoh.code : "ADAPTER_FEHLER";
        const abgleichStatus = (
          rohAbgleichCode === ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT
          || rohAbgleichCode === ADAPTER_FEHLERCODES.MANDAT_MANDANT_KONFLIKT
        )
          ? 409
          : (
              rohAbgleichCode === ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG
              || rohAbgleichCode === ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG
              || rohAbgleichCode === ADAPTER_FEHLERCODES.R_CODE_UNGUELTIG
              || rohAbgleichCode === ADAPTER_FEHLERCODES.EINZUG_NICHT_GEFUNDEN
              || rohAbgleichCode === ADAPTER_FEHLERCODES.PROTOTYP_SCHLUESSEL
            )
            ? 422
            : 503;
        const abgleichCode = abgleichStatus === 503
          ? (ERLAUBTE_503_FEHLERCODES.has(rohAbgleichCode) ? rohAbgleichCode : "ADAPTER_FEHLER")
          : rohAbgleichCode;
        protokolliere(auditFn, geheimnisSauber, {
          bereich: "psp_webhook",
          status: abgleichStatus,
          code: abgleichCode,
          ereignisId: ereignis.ereignisId,
          typ: ereignis.typ,
        });
        return fehlerAntwort(
          abgleichStatus,
          abgleichCode,
          abgleichStatus === 503 ? "Abgleich konnte derzeit nicht durchgeführt werden." : "Ereignis konnte fachlich nicht abgeglichen werden.",
        );
      }
      const abgeschlossen = await idempotenzAbschliessen();
      if (!abgeschlossen) {
        protokolliere(auditFn, geheimnisSauber, {
          bereich: "psp_webhook",
          status: 409,
          code: "EREIGNIS_IN_BEARBEITUNG",
          ereignisId: ereignis.ereignisId,
          typ: ereignis.typ,
        });
        return fehlerAntwort(409, "EREIGNIS_IN_BEARBEITUNG", "Lease wurde während der Verarbeitung abgelöst.");
      }
      const quelleMeta = ergebnis.daten && typeof ergebnis.daten === "object" ? ergebnis.daten : ergebnis;
      const zusatzMeta = {};
      if (typeof quelleMeta.mandatPruefenEmpfohlen === "boolean" || (abgleichRoh && typeof abgleichRoh.mandatPruefenEmpfohlen === "boolean")) {
        zusatzMeta.mandatPruefenEmpfohlen = quelleMeta.mandatPruefenEmpfohlen === true
          || (abgleichRoh ? abgleichRoh.mandatPruefenEmpfohlen === true : false);
      }
      if (typeof quelleMeta.zahlungsstatusUebergang === "string") {
        zusatzMeta.zahlungsstatusUebergang = quelleMeta.zahlungsstatusUebergang;
      }
      if (quelleMeta.ereignis && typeof quelleMeta.ereignis.basisCode === "string") {
        zusatzMeta.basisCode = quelleMeta.ereignis.basisCode;
      } else if (abgleichRoh && abgleichRoh.ruecklastschrift && typeof abgleichRoh.ruecklastschrift.grundcode === "string") {
        zusatzMeta.basisCode = abgleichRoh.ruecklastschrift.grundcode;
      }
      if (abgleichRoh && abgleichRoh.ok === true) {
        zusatzMeta.abgleich = {
          ok: true,
          ...(typeof abgleichRoh.aktion === "string" ? { aktion: abgleichRoh.aktion } : {}),
          ...(typeof abgleichRoh.zuStatus === "string" ? { zuStatus: abgleichRoh.zuStatus } : {}),
          ...(typeof abgleichRoh.idempotent === "boolean" ? { idempotent: abgleichRoh.idempotent } : {}),
          ...(typeof abgleichRoh.mandatWiderrufenZuPruefen === "boolean" ? { mandatWiderrufenZuPruefen: abgleichRoh.mandatWiderrufenZuPruefen } : {}),
          ...(typeof abgleichRoh.mandatSperrGrund === "string" ? { mandatSperrGrund: abgleichRoh.mandatSperrGrund } : {}),
        };
      }
      protokolliere(auditFn, geheimnisSauber, {
        bereich: "psp_webhook",
        status: 200,
        code: "EREIGNIS_VERARBEITET",
        ereignisId: ereignis.ereignisId,
        typ: ereignis.typ,
        duplikat: false,
      });
      return antwortJson({
        ok: true,
        angenommen: true,
        verarbeitet: true,
        duplikat: false,
        ereignisId: ereignis.ereignisId,
        typ: ereignis.typ,
        code: "EREIGNIS_VERARBEITET",
        ...zusatzMeta,
        liveZahlungFreigegeben: liveZahlungFreigegeben(),
        buchungAktiv: buchungAktiv(),
      }, 200);
    }

    if (ergebnis && ergebnis.code === ADAPTER_FEHLERCODES.LIVE_GESPERRT) {
      const abgeschlossen = await idempotenzAbschliessen();
      if (!abgeschlossen) {
        protokolliere(auditFn, geheimnisSauber, {
          bereich: "psp_webhook",
          status: 409,
          code: "EREIGNIS_IN_BEARBEITUNG",
          ereignisId: ereignis.ereignisId,
          typ: ereignis.typ,
        });
        return fehlerAntwort(409, "EREIGNIS_IN_BEARBEITUNG", "Lease wurde während der Verarbeitung abgelöst.");
      }
      protokolliere(auditFn, geheimnisSauber, {
        bereich: "psp_webhook",
        status: 202,
        code: ADAPTER_FEHLERCODES.LIVE_GESPERRT,
        ereignisId: ereignis.ereignisId,
        typ: ereignis.typ,
        duplikat: false,
      });
      return antwortJson({
        ok: true,
        angenommen: true,
        verarbeitet: false,
        duplikat: false,
        ereignisId: ereignis.ereignisId,
        typ: ereignis.typ,
        code: ADAPTER_FEHLERCODES.LIVE_GESPERRT,
        liveZahlungFreigegeben: liveZahlungFreigegeben(),
        buchungAktiv: buchungAktiv(),
      }, 202);
    }

    const rohFehlerCode = ergebnis && typeof ergebnis.code === "string"
      ? ergebnis.code
      : "ADAPTER_FEHLER";
    const status = (
      rohFehlerCode === ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT
      || rohFehlerCode === ADAPTER_FEHLERCODES.MANDAT_MANDANT_KONFLIKT
    )
      ? 409
      : (
          rohFehlerCode === ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG
          || rohFehlerCode === ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG
          || rohFehlerCode === ADAPTER_FEHLERCODES.R_CODE_UNGUELTIG
          || rohFehlerCode === ADAPTER_FEHLERCODES.EINZUG_NICHT_GEFUNDEN
          || rohFehlerCode === ADAPTER_FEHLERCODES.PROTOTYP_SCHLUESSEL
        )
        ? 422
        : 503;
    const fehlerCode = status === 503
      ? (ERLAUBTE_503_FEHLERCODES.has(rohFehlerCode) || PSP_HTTP_CODE_RE.test(rohFehlerCode) ? rohFehlerCode : "ADAPTER_FEHLER")
      : rohFehlerCode;
    protokolliere(auditFn, geheimnisSauber, {
      bereich: "psp_webhook",
      status,
      code: fehlerCode,
      ereignisId: ereignis.ereignisId,
      typ: ereignis.typ,
    });
    return fehlerAntwort(
      status,
      fehlerCode,
      status === 503 ? "Ereignis konnte derzeit nicht verarbeitet werden." : "Ereignis wurde fachlich abgewiesen.",
    );
  } catch {
    protokolliere(auditFn, geheimnisSauber, {
      bereich: "psp_webhook",
      status: 500,
      code: "WEBHOOK_FEHLER",
      ereignisId: ereignis.ereignisId,
      typ: ereignis.typ,
    });
    return fehlerAntwort(500, "WEBHOOK_FEHLER", "Interner Fehler bei der Webhook-Verarbeitung.");
  } finally {
    if (leaseGehalten && !commitErfolgt && typeof idempotenz.freigeben === "function") {
      await idempotenz.freigeben(idempotenzSchluessel, leaseToken).catch(() => {});
    }
    inArbeit.delete(idempotenzSchluessel);
  }
}

/** @param {Request} req */
export default async function pspWebhookDefault(req) {
  if (!pspWebhookAktiv(process.env)) {
    return fehlerAntwort(404, "NICHT_AKTIV", "Nicht gefunden.");
  }
  try {
    const store = getStore({ name: "centric", consistency: "strong" });
    return await pspWebhookBehandeln(req, {
      env: process.env,
      store,
      abgleichFn: ({ ereignis }) => ruecklastschriftAusBankEreignisBuchen(store, ereignis, {
        urheber: "psp-webhook",
        syncAbrechnung: true,
      }),
    });
  } catch {
    return fehlerAntwort(503, "WEBHOOK_NICHT_KONFIGURIERT", "Webhook ist derzeit nicht verfügbar.");
  }
}

export const config = {
  path: "/api/psp-webhook",
  aktiv: () => pspWebhookAktiv(),
  rumpfMax: PSP_WEBHOOK_MAX_BYTES,
  ohneSitzungMax: PSP_WEBHOOK_MAX_BYTES,
};
