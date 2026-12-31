/* ==========================================================================
   INTELLIGENCE-MONITORING — GOOGLE CLOUD BILLING ABGLEICH & 7-SÄULEN-DATENWAHRHEIT (W-KIM-03)

   Reines Monitoring-/Reconciliation-Modul unter `server/lib/intelligence/monitoring/`.
   STRANG-C-, RECHTS- & KOSTEN-INVARIANTEN:
   - Keine Importe aus `gateway/`, `anbieter-live.mjs`, `http-transport.mjs` oder `gemini-laufzeit.mjs`.
   - Kein Browser-Scraping, kein Cookie-/Session-Hijacking, keine undokumentierten Endpunkte.
   - Kein Gemini-API-Schlüssel-Zugriff auf Cloud Billing (wird nicht unterstützt).
   - Kein Auto-Provisioning von BigQuery oder kostenpflichtigen GCP-Ressourcen.
   - Fehlende Google-Daten erscheinen NIEMALS als 0,00 EUR, sondern ehrlich als
     `status: "noch_nicht_synchronisiert"` / `"Noch nicht synchronisiert"` und `googleKostenMikro: null`.
   - Ungeklärte Abweichungen werden NIEMALS stillschweigend oder anteilig auf Kunden verteilt.
   - BigQuery-Adapter ist strikt read-only, fail-closed (`nicht_konfiguriert` ohne Konfiguration),
     RS256 Service-Account-JWT → OAuth2 (`https://oauth2.googleapis.com/token`), Dry-Run + Byte-Limit.
   ========================================================================== */

import { createHash, createPrivateKey, createSign } from "node:crypto";
import { MIKRO_JE_EURO } from "../credits-vorgaben.mjs";

export const GOOGLE_ABGLEICH_VERSION = 1;
export const GOOGLE_IMPORT_PRAEFIX = "ki:kosten:google:import:";
export const GOOGLE_VORSCHAU_PRAEFIX = "ki:kosten:google:vorschau:";
export const GOOGLE_INDEX_SCHLUESSEL = "ki:kosten:google:index";
export const GOOGLE_SPERR_RAUM = "@ki-kosten-google";
export const GOOGLE_VORSCHAU_TTL_MS = 30 * 60 * 1000;

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const MAX_IMPORT_ZEILEN = 25_000;
export const MAX_IMPORT_FELDER = 128;
export const GOOGLE_VERZOEGERUNG_STUNDEN = 48;
export const STANDARD_TOLERANZ_MIKRO = 10_000; // 0,01 EUR Rundungstoleranz
export const MAX_BQ_BYTES_BILLED_DECKEL = 10 * 1024 * 1024 * 1024; // 10 GiB harte Schutzgrenze
export const STANDARD_BQ_BYTES_BILLED = 1 * 1024 * 1024 * 1024; // 1 GiB Standard-Dry-Run-Cap

const OAUTH2_TOKEN_URL = "https://oauth2.googleapis.com/token";
const BIGQUERY_READONLY_SCOPE = "https://www.googleapis.com/auth/bigquery.readonly";
const JWT_LAUFZEIT_SEK = 3600;
const MAX_MIKRO_ABS = 1_000_000_000_000_000; // 1 Mrd. EUR Schutzgrenze
const MAX_INDEX_EINTRAEGE = 100_000;

export const ABGLEICH_STATI = Object.freeze([
  "noch_nicht_synchronisiert",
  "synchronisiert_ok",
  "abweichung",
  "veraltet",
  "fehler",
]);

export const BQ_VORAUSSETZUNGEN = Object.freeze({
  iam: Object.freeze(["roles/bigquery.dataViewer", "roles/bigquery.jobUser"]),
  oauthScope: BIGQUERY_READONLY_SCOPE,
  freeTier: Object.freeze({
    storageGiB: 10,
    queryTiBJeMonat: 1,
    hinweis: "BigQuery Free Tier: 10 GiB aktiver Speicher und 1 TiB abgefragtes Datenvolumen pro Monat (On-Demand) sind kostenfrei.",
  }),
  autoProvisioning: false,
  einrichtungHinweis:
    "Cloud Billing Export nach BigQuery muss einmalig manuell in der Google Cloud Console aktiviert werden. Es werden keine Ressourcen automatisch angelegt.",
  kostenHinweis:
    "Strikt read-only mit vorgeschaltetem Dry-Run und maximumBytesBilled-Deckel. Bei typischen Abrechnungstabellen im Free Tier 0,00 EUR Zusatzkosten.",
  apiHinweis:
    "Ein Gemini-API-Schlüssel hat keinen Zugriff auf Cloud Billing. Automatisierte Dateiexporte (CSV/JSON nach GCS) sind abgelöst; manuelle Cost-Table-/Reports-CSV-Downloads aus der Console werden weiterhin unterstützt.",
});

const PROJEKT_RE = /^[a-z][a-z0-9-]{4,62}$/;
const DATASET_RE = /^[A-Za-z_][A-Za-z0-9_]{0,1023}$/;
const TABELLE_RE = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,1023}$/;
const REGION_RE = /^[A-Za-z0-9-]{2,32}$/;
const ISO_DATUM_RE = /^\d{4}-\d{2}-\d{2}$/;
const WAEHRUNG_RE = /^[A-Z]{3}$/;
const TOKEN_WERT_RE = /^[A-Za-z0-9._~+/-]+=*$/;
const GEFAEHRLICHE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);

const LA_TZ = "America/Los_Angeles";
const BERLIN_TZ = "Europe/Berlin";

export const ZEITZONEN_HINWEIS =
  "Google Cloud rechnet Tages- und Monatsgrenzen in America/Los_Angeles (PST/PDT) ab; Anzeige umgerechnet auf Europe/Berlin (CET/CEST).";

const SPALTEN_ALIASE = Object.freeze({
  usageStart: [
    "usage start time", "usage_start_time", "usage start", "start time",
    "nutzungsstartzeit", "nutzungsbeginn", "startzeit", "datum", "date", "day", "tag",
  ],
  usageEnd: [
    "usage end time", "usage_end_time", "usage end", "end time",
    "nutzungsende", "endzeit",
  ],
  invoiceMonth: [
    "invoice month", "invoice_month", "billing month", "invoice.month",
    "rechnungsmonat", "monat",
  ],
  billingAccountId: [
    "billing account id", "billing_account_id", "rechnungskonto-id",
    "rechnungskonto id", "rechnungskonto",
  ],
  projectId: [
    "project id", "project_id", "project.id", "projekt-id", "projekt id", "projekt",
  ],
  projectName: [
    "project name", "project_name", "project.name", "projektname", "projekt-name",
  ],
  serviceDescription: [
    "service description", "service_description", "service.description", "service",
    "dienstbeschreibung", "dienst",
  ],
  serviceId: [
    "service id", "service_id", "service.id", "dienst-id", "dienst id",
  ],
  skuDescription: [
    "sku description", "sku_description", "sku.description", "sku",
    "sku-beschreibung", "sku beschreibung",
  ],
  skuId: [
    "sku id", "sku_id", "sku.id", "sku-id",
  ],
  location: [
    "location", "location.location", "region", "standort",
  ],
  usageAmount: [
    "usage amount", "usage_amount", "usage.amount", "nutzungsmenge", "menge",
  ],
  usageUnit: [
    "usage unit", "usage_unit", "usage.unit", "nutzungseinheit", "einheit",
  ],
  cost: [
    "cost", "kosten", "unrounded cost", "usage cost", "bruttokosten",
    "cost before credits", "kosten vor gutschriften", "kosten (vor gutschriften)",
  ],
  listCost: [
    "list cost", "cost_at_list", "listenkosten", "listenpreis",
  ],
  credits: [
    "credits", "gutschriften", "gutschrift", "credit amount", "total credits",
    "rabatte", "guthaben", "verrechnete gutschriften",
  ],
  netCost: [
    "subtotal", "zwischensumme", "net cost", "nettokosten",
    "cost after credits", "kosten nach gutschriften",
  ],
  currency: [
    "currency", "währung", "waehrung",
  ],
  costType: [
    "cost type", "cost_type", "kostenart", "transaction type", "transaction_type",
  ],
  adjustmentInfo: [
    "adjustment info", "adjustment_info", "adjustment description",
    "korrekturhinweis", "korrektur", "anpassung",
  ],
  exportTime: [
    "export time", "export_time", "exportzeit", "exportiert am",
  ],
  rowId: [
    "row id", "row_id", "zeilen-id", "zeilen id", "id",
  ],
});

const DE_KOPF_INDIKATOREN = new Set([
  "nutzungsstartzeit", "nutzungsbeginn", "nutzungsende", "rechnungsmonat",
  "projekt-id", "projekt id", "dienstbeschreibung", "dienst", "sku-beschreibung",
  "standort", "nutzungsmenge", "nutzungseinheit", "kosten", "gutschriften",
  "gutschrift", "zwischensumme", "währung", "waehrung", "kostenart", "datum",
]);

const EN_KOPF_INDIKATOREN = new Set([
  "usage start time", "usage_start_time", "usage end time", "usage_end_time",
  "invoice month", "invoice_month", "project id", "project_id",
  "service description", "service_description", "sku description", "sku_description",
  "location", "usage amount", "usage_amount", "usage unit", "usage_unit",
  "cost", "credits", "subtotal", "currency", "cost type", "cost_type",
]);

const BEKANNTE_MODELLE = Object.freeze([
  { muster: /gemini[-_\s]?3\.5[-_\s]?flash[-_\s]?lite/i, modell: "gemini-3.5-flash-lite" },
  { muster: /gemini[-_\s]?3\.8[-_\s]?flash/i, modell: "gemini-3.8-flash" },
  { muster: /gemini[-_\s]?4[-_\s]?hydrogen/i, modell: "gemini-4-hydrogen" },
  { muster: /gemini[-_\s]?4[-_\s]?carbon/i, modell: "gemini-4-carbon" },
  { muster: /gemini[-_\s]?4[-_\s]?neon/i, modell: "gemini-4-neon" },
  { muster: /(gemini[-_\s]?\d+(?:\.\d+)?[-_\s]?[a-z0-9]+(?:[-_\s]?lite|[-_\s]?pro|[-_\s]?flash)?)/i, modell: null },
]);

/* --- Allgemeine Hilfsfunktionen ---------------------------------------- */

function kopfNormalisieren(wert) {
  return String(wert ?? "")
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function sha256Hex(text) {
  return createHash("sha256").update(String(text), "utf8").digest("hex");
}

function objOhneProtoPruefen(wert, tiefe = 0) {
  if (tiefe > 10) return false;
  if (wert === null || typeof wert !== "object") return true;
  if (Array.isArray(wert)) {
    for (const item of wert) if (!objOhneProtoPruefen(item, tiefe + 1)) return false;
    return true;
  }
  for (const k of Object.keys(wert)) {
    if (GEFAEHRLICHE_SCHLUESSEL.has(k)) return false;
    if (!objOhneProtoPruefen(wert[k], tiefe + 1)) return false;
  }
  return true;
}

function jsonParsenSicher(text) {
  try {
    const parsed = JSON.parse(text, (k, v) => (GEFAEHRLICHE_SCHLUESSEL.has(k) ? undefined : v));
    return objOhneProtoPruefen(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function jetztMs(jetzt) {
  if (typeof jetzt === "function") {
    const r = jetzt();
    return r instanceof Date ? r.getTime() : Number(r);
  }
  if (jetzt instanceof Date) return jetzt.getTime();
  if (typeof jetzt === "string") {
    const p = Date.parse(jetzt);
    return Number.isFinite(p) ? p : NaN;
  }
  if (typeof jetzt === "number") return jetzt;
  return Date.now();
}

function kanonischSortiert(wert) {
  if (wert === null || wert === undefined) return "null";
  if (typeof wert !== "object") return JSON.stringify(wert);
  if (Array.isArray(wert)) return `[${wert.map(kanonischSortiert).join(",")}]`;
  const keys = Object.keys(wert).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${kanonischSortiert(wert[k])}`).join(",")}}`;
}

/** Exakte dezimale Umrechnung in ganzzahlige Mikroeuro (ohne IEEE-754-Rundungsfehler). */
export function dezimalZuMikro(eingabe, { dezimalHinweis = "auto" } = {}) {
  if (eingabe === null || eingabe === undefined) return null;
  if (typeof eingabe === "number") {
    if (!Number.isFinite(eingabe)) return null;
    const norm = eingabe.toFixed(6);
    return dezimalZuMikro(norm, { dezimalHinweis: "en" });
  }
  if (typeof eingabe !== "string") return null;

  let s = eingabe.replace(/[\u00A0\u202F\s]/g, "").trim();
  if (!s) return null;
  // Währungssymbole / -codes am Rand entfernen
  s = s.replace(/^(?:EUR|USD|GBP|CHF|€|\$|£)+/i, "").replace(/(?:EUR|USD|GBP|CHF|€|\$|£)+$/i, "");
  if (!s) return null;

  let negativ = false;
  if (s.startsWith("(") && s.endsWith(")")) {
    negativ = true;
    s = s.slice(1, -1);
  }
  if (s.startsWith("-")) {
    negativ = !negativ;
    s = s.slice(1);
  } else if (s.startsWith("+")) {
    s = s.slice(1);
  }
  if (!s) return null;

  // Wissenschaftliche Notation (z. B. 1.2e-5 aus JSON/BigQuery) sauber zulassen
  if (/^\d+(?:[.,]\d+)?[eE][+-]?\d+$/.test(s)) {
    const n = Number(s.replace(",", "."));
    if (!Number.isFinite(n) || Math.abs(n) > MAX_MIKRO_ABS / MIKRO_JE_EURO) return null;
    const gerundet = Math.round(n * MIKRO_JE_EURO);
    const erg = negativ ? -gerundet : gerundet;
    return Math.abs(erg) <= MAX_MIKRO_ABS ? (Object.is(erg, -0) ? 0 : erg) : null;
  }

  const hatPunkt = s.includes(".");
  const hatKomma = s.includes(",");
  let normalisiert = s;

  if (hatPunkt && hatKomma) {
    const letzterPunkt = s.lastIndexOf(".");
    const letztesKomma = s.lastIndexOf(",");
    if (letztesKomma > letzterPunkt) {
      // Deutsch: 1.234,56
      normalisiert = s.replace(/\./g, "").replace(",", ".");
    } else {
      // US/EN: 1,234.56
      normalisiert = s.replace(/,/g, "");
    }
  } else if (hatKomma) {
    const teile = s.split(",");
    if (teile.length > 2) {
      // Tausendertrenner: 1,234,567
      normalisiert = teile.join("");
    } else if (dezimalHinweis === "en" && /^\d{1,3}$/.test(teile[0]) && /^\d{3}$/.test(teile[1])) {
      // EN mit Komma als Tausendertrenner: 1,234
      normalisiert = teile.join("");
    } else {
      // Deutsch oder Dezimalkomma
      normalisiert = `${teile[0]}.${teile[1]}`;
    }
  } else if (hatPunkt) {
    const teile = s.split(".");
    if (teile.length > 2) {
      // Deutsche Tausendertrenner: 1.234.567
      normalisiert = teile.join("");
    } else if (dezimalHinweis === "de" && /^\d{1,3}$/.test(teile[0]) && /^\d{3}$/.test(teile[1])) {
      normalisiert = teile.join("");
    }
  }

  if (!/^\d+(?:\.\d+)?$/.test(normalisiert)) return null;
  const [ganzStr, nachStr = ""] = normalisiert.split(".");
  if (ganzStr.length > 10) return null;

  const ganz = BigInt(ganzStr);
  const nachPad = (nachStr + "0000000").slice(0, 7);
  let mikro = ganz * 1_000_000n + BigInt(nachPad.slice(0, 6));
  if (Number(nachPad[6]) >= 5) mikro += 1n;
  if (mikro > BigInt(MAX_MIKRO_ABS)) return null;

  const zahl = Number(negativ ? -mikro : mikro);
  return Object.is(zahl, -0) ? 0 : zahl;
}

function dezimalZahl(eingabe, { dezimalHinweis = "auto" } = {}) {
  if (eingabe === null || eingabe === undefined || eingabe === "") return null;
  if (typeof eingabe === "number") return Number.isFinite(eingabe) ? eingabe : null;
  const m = dezimalZuMikro(String(eingabe), { dezimalHinweis });
  return m === null ? null : m / MIKRO_JE_EURO;
}

/* --- Zeitzonen-Umrechnung: America/Los_Angeles (PST/PDT) ↔ Europe/Berlin (CET/CEST) --- */

const formatterCache = new Map();
function tzFormatter(timeZone) {
  let f = formatterCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    formatterCache.set(timeZone, f);
  }
  return f;
}

function tzTeile(epochMs, timeZone) {
  const teile = tzFormatter(timeZone).formatToParts(new Date(epochMs));
  const out = {};
  for (const t of teile) if (t.type !== "literal") out[t.type] = Number(t.value);
  return out;
}

function tzOffsetMinuten(epochMs, timeZone) {
  const p = tzTeile(epochMs, timeZone);
  const alsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const sekunde = Math.floor(epochMs / 1000) * 1000;
  return Math.round((alsUtc - sekunde) / 60_000);
}

function offsetText(offsetMin) {
  const vorzeichen = offsetMin >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  const h = String(Math.floor(abs / 60)).padStart(2, "0");
  const m = String(abs % 60).padStart(2, "0");
  return `${vorzeichen}${h}:${m}`;
}

function lokalInZeitzoneNachUtcMs(year, month, day, hour, minute, second, timeZone) {
  const basisUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  // Zweistufige Iteration löst Sommer-/Winterzeit-Übergänge exakt auf.
  const o1 = tzOffsetMinuten(basisUtc, timeZone);
  const k1 = basisUtc - o1 * 60_000;
  const o2 = tzOffsetMinuten(k1, timeZone);
  return basisUtc - o2 * 60_000;
}

function formatDatumTeile(p) {
  const y = String(p.year).padStart(4, "0");
  const mo = String(p.month).padStart(2, "0");
  const d = String(p.day).padStart(2, "0");
  const h = String(p.hour).padStart(2, "0");
  const mi = String(p.minute).padStart(2, "0");
  const s = String(p.second).padStart(2, "0");
  return {
    datum: `${y}-${mo}-${d}`,
    monat: `${y}-${mo}`,
    zeit: `${y}-${mo}-${d}T${h}:${mi}:${s}`,
  };
}

/**
 * Konvertiert einen Google-Billing-Zeitpunkt (UTC, Offset-ISO oder Pacific-Time-Text)
 * exakt zwischen `America/Los_Angeles` (PST/PDT) und `Europe/Berlin` (CET/CEST).
 */
export function googleZeitNachBerlin(wert) {
  if (wert === null || wert === undefined) return null;
  const roh = String(wert).trim();
  if (!roh) return null;

  let epochMs = NaN;
  let eingabeQuelle = "utc";

  if (/^\d{4}-\d{2}-\d{2}$/.test(roh)) {
    const [y, m, d] = roh.split("-").map(Number);
    epochMs = lokalInZeitzoneNachUtcMs(y, m, d, 0, 0, 0, LA_TZ);
    eingabeQuelle = "la_tag";
  } else if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?\s*(?:Z|UTC)$/i.test(roh)) {
    const iso = roh.replace(" ", "T").replace(/\s*UTC$/i, "Z");
    epochMs = Date.parse(iso);
    eingabeQuelle = "utc";
  } else if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:[+-]\d{2}:?\d{2})$/.test(roh)) {
    epochMs = Date.parse(roh.replace(" ", "T"));
    eingabeQuelle = "offset_iso";
  } else if (/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/.test(roh)) {
    const m = roh.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
    epochMs = lokalInZeitzoneNachUtcMs(
      Number(m[1]), Number(m[2]), Number(m[3]),
      Number(m[4]), Number(m[5]), Number(m[6] || 0),
      LA_TZ,
    );
    eingabeQuelle = "la_lokal";
  } else if (/^(\d{2})\.(\d{2})\.(\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/.test(roh)) {
    const m = roh.match(/^(\d{2})\.(\d{2})\.(\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
    epochMs = lokalInZeitzoneNachUtcMs(
      Number(m[3]), Number(m[2]), Number(m[1]),
      Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0),
      LA_TZ,
    );
    eingabeQuelle = "la_lokal_de";
  }

  if (!Number.isFinite(epochMs)) return null;

  const laTeile = formatDatumTeile(tzTeile(epochMs, LA_TZ));
  const berlinTeile = formatDatumTeile(tzTeile(epochMs, BERLIN_TZ));
  const offsetLa = tzOffsetMinuten(epochMs, LA_TZ);
  const offsetBerlin = tzOffsetMinuten(epochMs, BERLIN_TZ);

  return {
    utcIso: new Date(epochMs).toISOString(),
    epochMs,
    eingabeQuelle,
    la: {
      datum: laTeile.datum,
      monat: laTeile.monat,
      iso: `${laTeile.zeit}${offsetText(offsetLa)}`,
      zeitzone: LA_TZ,
      kuerzel: offsetLa === -420 ? "PDT" : "PST",
      offsetMinuten: offsetLa,
    },
    berlin: {
      datum: berlinTeile.datum,
      monat: berlinTeile.monat,
      iso: `${berlinTeile.zeit}${offsetText(offsetBerlin)}`,
      zeitzone: BERLIN_TZ,
      kuerzel: offsetBerlin === 120 ? "CEST" : "CET",
      offsetMinuten: offsetBerlin,
    },
    zeitzonenHinweis: ZEITZONEN_HINWEIS,
  };
}

/**
 * Rechnet einen Google-Rechnungsmonat (`YYYYMM` oder `YYYY-MM`, Grenzen in `America/Los_Angeles`)
 * auf die exakten UTC- und `Europe/Berlin`-Grenzen um.
 */
export function googleMonatsGrenzenNachBerlin(rechnungsMonat) {
  const norm = String(rechnungsMonat ?? "").trim().replace("-", "");
  if (!/^\d{6}$/.test(norm)) return null;
  const year = Number(norm.slice(0, 4));
  const month = Number(norm.slice(4, 6));
  if (month < 1 || month > 12) return null;

  const startMs = lokalInZeitzoneNachUtcMs(year, month, 1, 0, 0, 0, LA_TZ);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const endMs = lokalInZeitzoneNachUtcMs(nextYear, nextMonth, 1, 0, 0, 0, LA_TZ);

  return {
    rechnungsMonat: `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`,
    start: googleZeitNachBerlin(new Date(startMs).toISOString()),
    endeExklusiv: googleZeitNachBerlin(new Date(endMs).toISOString()),
    zeitzonenHinweis: ZEITZONEN_HINWEIS,
  };
}

/* --- SKU → Modell Mapping --------------------------------------------- */

export function modellAusSku(skuBeschreibung, dienstBeschreibung = "") {
  const text = `${skuBeschreibung ?? ""} ${dienstBeschreibung ?? ""}`.trim();
  if (!text) return null;
  for (const eintrag of BEKANNTE_MODELLE) {
    const treffer = text.match(eintrag.muster);
    if (treffer) {
      if (eintrag.modell) return eintrag.modell;
      return treffer[1].toLowerCase().replace(/[\s_]+/g, "-");
    }
  }
  return null;
}

/* --- CSV-Schutz & RFC-4180 Parser ------------------------------------- */

/** Neutralisiert CSV-Formula-Injection für exportierte Zellen (OWASP, inkl. Fullwidth-Präfixen). */
export function csvZelleSicher(wert) {
  let s = String(wert ?? "");
  // eslint-disable-next-line no-control-regex
  if (/^(?:[\s\p{Cc}\p{Cf}"]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]|[ \u00A0\p{Cf}\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u0085"]*[\t\r])/u.test(s)) s = `'${s}`;
  if (/[;"\r\n,\t]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function googleImportAlsCsvExport(zeilen, { trennzeichen = ";" } = {}) {
  const d = trennzeichen === "," ? "," : ";";
  const kopf = [
    "usage_start_utc",
    "usage_start_berlin",
    "invoice_month_la",
    "project_id",
    "service_description",
    "sku_description",
    "modell",
    "cost_type",
    "currency",
    "cost_eur",
    "credits_eur",
    "net_eur",
  ];
  const out = [kopf.join(d)];
  for (const z of Array.isArray(zeilen) ? zeilen : []) {
    const werte = [
      z.usageStartUtcIso ?? "",
      z.usageStartBerlinIso ?? "",
      z.rechnungsMonat ?? "",
      z.projektId ?? "",
      z.dienst ?? "",
      z.sku ?? "",
      z.modell ?? "",
      z.kostenArt ?? "",
      z.waehrung ?? "",
      z.kostenMikro !== null && z.kostenMikro !== undefined ? (z.kostenMikro / MIKRO_JE_EURO).toFixed(6) : "",
      z.gutschriftenMikro !== null && z.gutschriftenMikro !== undefined ? (z.gutschriftenMikro / MIKRO_JE_EURO).toFixed(6) : "",
      z.zahlungswirksamMikro !== null && z.zahlungswirksamMikro !== undefined ? (z.zahlungswirksamMikro / MIKRO_JE_EURO).toFixed(6) : "",
    ];
    out.push(werte.map(csvZelleSicher).join(d));
  }
  return out.join("\r\n");
}

function erkenneCsvTrennzeichen(text) {
  let semikolon = 0;
  let komma = 0;
  let tab = 0;
  let inQuotes = false;
  let hatInhalt = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (inQuotes && text[i + 1] === '"') { i++; continue; }
      inQuotes = !inQuotes;
      hatInhalt = true;
    } else if (!inQuotes) {
      if (c === "\n" || c === "\r") {
        if (hatInhalt) break;
        continue;
      }
      if (c.trim() !== "") hatInhalt = true;
      if (c === ";") semikolon++;
      else if (c === ",") komma++;
      else if (c === "\t") tab++;
    }
  }
  if (tab > semikolon && tab > komma) return "\t";
  if (semikolon >= komma && semikolon > 0) return ";";
  return ",";
}

/**
 * RFC-4180 CSV-Parser mit BOM-Entfernung, Excel-`sep=`-Erkennung,
 * Semikolon-/Komma-/Tab-Erkennung sowie strikten DoS-Grenzen.
 */
export function parseGoogleCsv(rohText, optionen = {}) {
  if (typeof rohText !== "string") return { ok: false, fehler: "CSV-Eingabe ist kein Text." };
  const bytes = Buffer.byteLength(rohText, "utf8");
  if (bytes === 0) return { ok: false, fehler: "CSV-Datei ist leer." };
  if (bytes > MAX_IMPORT_BYTES) {
    return { ok: false, fehler: `CSV-Datei überschreitet das Limit von ${MAX_IMPORT_BYTES} Bytes.` };
  }

  let text = rohText.replace(/^\uFEFF/, "");
  let trennzeichen = optionen.trennzeichen || null;
  const sepMatch = text.match(/^sep=([;,\t])\r?\n/i);
  if (sepMatch) {
    if (!trennzeichen) trennzeichen = sepMatch[1];
    text = text.slice(sepMatch[0].length);
  }
  if (!trennzeichen) trennzeichen = erkenneCsvTrennzeichen(text);

  const zeilen = [];
  let aktuelleZeile = [];
  let feld = "";
  let inQuotes = false;
  let feldBegonnenMitQuote = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          feld += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        feld += c;
      }
      continue;
    }

    if (c === '"') {
      if (feld.length === 0 && !feldBegonnenMitQuote) {
        inQuotes = true;
        feldBegonnenMitQuote = true;
      } else {
        return { ok: false, fehler: `Ungültige Anführungszeichen in Zeile ${zeilen.length + 1}.` };
      }
    } else if (c === trennzeichen) {
      aktuelleZeile.push(feld);
      if (aktuelleZeile.length > MAX_IMPORT_FELDER) {
        return { ok: false, fehler: `Zu viele Spalten (> ${MAX_IMPORT_FELDER}) in Zeile ${zeilen.length + 1}.` };
      }
      feld = "";
      feldBegonnenMitQuote = false;
    } else if (c === "\r" || c === "\n") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      aktuelleZeile.push(feld);
      const nichtLeer = aktuelleZeile.some((z) => z.trim() !== "");
      if (nichtLeer) {
        zeilen.push(aktuelleZeile);
        if (zeilen.length > MAX_IMPORT_ZEILEN + 1) {
          return { ok: false, fehler: `CSV-Zeilenlimit (${MAX_IMPORT_ZEILEN}) überschritten.` };
        }
      }
      aktuelleZeile = [];
      feld = "";
      feldBegonnenMitQuote = false;
    } else {
      feld += c;
    }
  }

  if (inQuotes) return { ok: false, fehler: "Nicht geschlossenes Anführungszeichen am CSV-Ende." };
  if (feld !== "" || aktuelleZeile.length > 0) {
    aktuelleZeile.push(feld);
    if (aktuelleZeile.some((z) => z.trim() !== "")) zeilen.push(aktuelleZeile);
  }
  if (zeilen.length > MAX_IMPORT_ZEILEN + 1) {
    return { ok: false, fehler: `CSV-Zeilenlimit (${MAX_IMPORT_ZEILEN}) überschritten.` };
  }
  if (zeilen.length < 2) {
    return { ok: false, fehler: "CSV enthält keine Datenzeilen (nur Kopfzeile oder leer)." };
  }

  const kopf = zeilen[0].map((k) => k.replace(/^\uFEFF/, "").trim());
  const daten = zeilen.slice(1).map((werte) => {
    const obj = Object.create(null);
    for (let i = 0; i < kopf.length; i++) {
      const k = kopf[i] || `spalte_${i}`;
      if (!GEFAEHRLICHE_SCHLUESSEL.has(k)) obj[k] = werte[i] ?? "";
    }
    return obj;
  });

  return { ok: true, trennzeichen, kopf, daten };
}

function parseGoogleJson(rohDaten) {
  if (typeof rohDaten === "string") {
    const bytes = Buffer.byteLength(rohDaten, "utf8");
    if (bytes === 0) return { ok: false, fehler: "JSON-Eingabe ist leer." };
    if (bytes > MAX_IMPORT_BYTES) {
      return { ok: false, fehler: `JSON-Datei überschreitet das Limit von ${MAX_IMPORT_BYTES} Bytes.` };
    }
    const ohneBom = rohDaten.replace(/^\uFEFF/, "").trim();
    const direkt = jsonParsenSicher(ohneBom);
    if (direkt !== null) return normalisiereJsonStruktur(direkt);

    // Fallback: NDJSON (eine JSON-Zeile je Abrechnungseintrag)
    const zeilen = ohneBom.split(/\r?\n/).filter((l) => l.trim() !== "");
    if (zeilen.length > MAX_IMPORT_ZEILEN) {
      return { ok: false, fehler: `NDJSON-Zeilenlimit (${MAX_IMPORT_ZEILEN}) überschritten.` };
    }
    const ergebnisse = [];
    for (let i = 0; i < zeilen.length; i++) {
      const obj = jsonParsenSicher(zeilen[i]);
      if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
        return { ok: false, fehler: `Ungültige JSON-Zeile ${i + 1}.` };
      }
      ergebnisse.push(obj);
    }
    return normalisiereJsonStruktur(ergebnisse);
  }
  if (Array.isArray(rohDaten) || (rohDaten && typeof rohDaten === "object")) {
    if (!objOhneProtoPruefen(rohDaten)) {
      return { ok: false, fehler: "JSON enthält unzulässige Objekt-Schlüssel." };
    }
    return normalisiereJsonStruktur(rohDaten);
  }
  return { ok: false, fehler: "JSON-Eingabe hat ein ungültiges Format." };
}

function normalisiereJsonStruktur(parsed) {
  let rohZeilen = null;
  if (Array.isArray(parsed)) rohZeilen = parsed;
  else if (Array.isArray(parsed.rows) && parsed.schema && Array.isArray(parsed.schema.fields)) {
    // BigQuery-Antwortformat { schema: { fields }, rows: [{ f: [{ v }] }] }
    const felder = parsed.schema.fields;
    rohZeilen = parsed.rows.map((r) => bigQueryZeileZuObjekt(felder, r));
  } else if (Array.isArray(parsed.rows)) rohZeilen = parsed.rows;
  else if (Array.isArray(parsed.daten)) rohZeilen = parsed.daten;
  else if (Array.isArray(parsed.items)) rohZeilen = parsed.items;
  else return { ok: false, fehler: "JSON muss ein Array oder ein Objekt mit rows/daten/items sein." };

  if (rohZeilen.length === 0) return { ok: false, fehler: "JSON enthält keine Abrechnungszeilen." };
  if (rohZeilen.length > MAX_IMPORT_ZEILEN) {
    return { ok: false, fehler: `JSON-Zeilenlimit (${MAX_IMPORT_ZEILEN}) überschritten.` };
  }

  const kopfSet = new Set();
  const flach = [];
  for (const eintrag of rohZeilen) {
    if (!eintrag || typeof eintrag !== "object" || Array.isArray(eintrag)) {
      return { ok: false, fehler: "JSON-Einträge müssen Objekte sein." };
    }
    const obj = Object.create(null);
    for (const [k, v] of Object.entries(eintrag)) {
      if (GEFAEHRLICHE_SCHLUESSEL.has(k)) continue;
      if (v && typeof v === "object" && !Array.isArray(v)) {
        // Verschachtelte BigQuery-Felder (project.id, service.description, sku.id, usage.amount, invoice.month)
        for (const [subK, subV] of Object.entries(v)) {
          if (GEFAEHRLICHE_SCHLUESSEL.has(subK)) continue;
          const flatKey = `${k}.${subK}`;
          obj[flatKey] = subV;
          kopfSet.add(flatKey);
        }
      } else {
        obj[k] = v;
        kopfSet.add(k);
      }
    }
    flach.push(obj);
  }
  return { ok: true, trennzeichen: null, kopf: [...kopfSet], daten: flach };
}

function spaltenZuordnen(kopf) {
  const zuordnung = {};
  let deTreffer = 0;
  let enTreffer = 0;

  const normListe = kopf.map((orig) => ({ orig, norm: kopfNormalisieren(orig) }));
  for (const item of normListe) {
    if (DE_KOPF_INDIKATOREN.has(item.norm)) deTreffer++;
    if (EN_KOPF_INDIKATOREN.has(item.norm)) enTreffer++;
  }

  for (const [kanonisch, aliase] of Object.entries(SPALTEN_ALIASE)) {
    for (const alias of aliase) {
      const treffer = normListe.find((k) => k.norm === alias);
      if (treffer) {
        zuordnung[kanonisch] = treffer.orig;
        break;
      }
    }
  }

  const erkannteSprache =
    deTreffer > 0 && enTreffer === 0
      ? "de"
      : enTreffer > 0 && deTreffer === 0
        ? "en"
        : deTreffer > 0 && enTreffer > 0
          ? "gemischt"
          : "unbekannt";

  const fehlendeSpalten = [];
  if (!zuordnung.cost && !zuordnung.listCost) fehlendeSpalten.push("cost");
  if (!zuordnung.currency) fehlendeSpalten.push("currency");
  if (!zuordnung.usageStart && !zuordnung.invoiceMonth) fehlendeSpalten.push("usageStart/invoiceMonth");
  if (!zuordnung.credits) fehlendeSpalten.push("credits");

  return { zuordnung, erkannteSprache, fehlendeSpalten };
}

function gutschriftenAusFeld(wert, { dezimalHinweis }) {
  if (wert === null || wert === undefined || wert === "") {
    return { summeMikro: 0, eintraege: [], gueltig: true };
  }
  if (Array.isArray(wert)) {
    let summeMikro = 0;
    const eintraege = [];
    for (const item of wert) {
      if (item && typeof item === "object") {
        const betrag = dezimalZuMikro(item.amount ?? item.betrag ?? item.value, { dezimalHinweis });
        if (betrag === null) return { summeMikro: null, eintraege: [], gueltig: false };
        summeMikro += betrag;
        eintraege.push({
          art: String(item.type ?? item.art ?? "unbekannt").slice(0, 64),
          name: String(item.full_name ?? item.name ?? item.beschreibung ?? "").slice(0, 160),
          betragMikro: betrag,
        });
      } else {
        const betrag = dezimalZuMikro(item, { dezimalHinweis });
        if (betrag === null) return { summeMikro: null, eintraege: [], gueltig: false };
        summeMikro += betrag;
        eintraege.push({ art: "betrag", name: "", betragMikro: betrag });
      }
    }
    return { summeMikro, eintraege, gueltig: true };
  }
  const betrag = dezimalZuMikro(wert, { dezimalHinweis });
  if (betrag === null) return { summeMikro: null, eintraege: [], gueltig: false };
  return {
    summeMikro: betrag,
    eintraege: betrag !== 0 ? [{ art: "gesamt", name: "", betragMikro: betrag }] : [],
    gueltig: true,
  };
}

function normalizeWaehrung(wert, fallback = null) {
  const s = String(wert ?? "").trim().toUpperCase();
  if (WAEHRUNG_RE.test(s)) return s;
  if (s === "€") return "EUR";
  if (s === "$") return "USD";
  return fallback;
}

function summeNachWaehrungBilden(zeilen) {
  const nachWaehrung = {};
  for (const z of zeilen) {
    const w = z.waehrung || "UNBEKANNT";
    if (!nachWaehrung[w]) {
      nachWaehrung[w] = {
        waehrung: w,
        zeilenAnzahl: 0,
        kostenMikro: 0,
        gutschriftenMikro: null,
        gutschriftenVorhanden: false,
        zahlungswirksamMikro: null,
        korrekturenKostenMikro: 0,
        nutzungsMenge: 0,
      };
    }
    const b = nachWaehrung[w];
    b.zeilenAnzahl++;
    b.kostenMikro += z.kostenMikro;
    if (z.gutschriftenMikro !== null) {
      b.gutschriftenVorhanden = true;
      b.gutschriftenMikro = (b.gutschriftenMikro ?? 0) + z.gutschriftenMikro;
    }
    if (z.istKorrektur) b.korrekturenKostenMikro += z.kostenMikro;
    if (typeof z.nutzungsMenge === "number" && Number.isFinite(z.nutzungsMenge)) {
      b.nutzungsMenge += z.nutzungsMenge;
    }
  }
  for (const b of Object.values(nachWaehrung)) {
    b.zahlungswirksamMikro = b.gutschriftenVorhanden ? b.kostenMikro + (b.gutschriftenMikro ?? 0) : null;
  }
  return nachWaehrung;
}

function effektiveZeilenErmitteln(alleZeilen) {
  // Pro bezugsKey gewinnt die neueste Revision (exportTimeMs, dann importiertAmMs); Historie bleibt erhalten.
  // Rohzeilen ohne bezugsKey/zeilenKey (z. B. direkter Aufruf von googleAbgleichBerechnen) bleiben erhalten.
  const nachBezug = new Map();
  const ohneKey = [];
  for (const z of alleZeilen) {
    const schluessel = z.bezugsKey || z.zeilenKey;
    if (!schluessel) {
      ohneKey.push(z);
      continue;
    }
    const bisher = nachBezug.get(schluessel);
    if (!bisher) {
      nachBezug.set(schluessel, z);
      continue;
    }
    const neuZeit = z.exportTimeMs ?? z.importiertAmMs ?? 0;
    const altZeit = bisher.exportTimeMs ?? bisher.importiertAmMs ?? 0;
    if (neuZeit >= altZeit && z.zeilenKey !== bisher.zeilenKey) {
      nachBezug.set(schluessel, z);
    }
  }
  return [...nachBezug.values(), ...ohneKey];
}

/* --- Zwei-Stufen-Import: Vorschau (read-only) & Übernahme (idempotent) --- */

/**
 * Validiert und analysiert einen offiziellen Google Cloud Billing CSV-/JSON-Export
 * ohne jede Zustandsänderung (Schritt 1 des Zwei-Stufen-Imports).
 */
export function vorschauGoogleImport(rohdaten, optionen = {}) {
  const warnungen = [];
  const formatWunsch = optionen.format || "auto";
  const format =
    formatWunsch !== "auto"
      ? formatWunsch
      : typeof rohdaten === "string" && /^[\s\uFEFF]*[{[]/.test(rohdaten)
        ? "json"
        : typeof rohdaten === "object" && rohdaten !== null
          ? "json"
          : "csv";

  let rohTextFuerHash = null;
  try {
    rohTextFuerHash = typeof rohdaten === "string" ? rohdaten : JSON.stringify(rohdaten ?? null);
  } catch {
    return {
      ok: false,
      fehler: "Eingabedaten können nicht serialisiert werden.",
      warnungen,
      zeitzonenHinweis: ZEITZONEN_HINWEIS,
    };
  }
  if (typeof rohTextFuerHash !== "string" || Buffer.byteLength(rohTextFuerHash, "utf8") > MAX_IMPORT_BYTES) {
    return {
      ok: false,
      fehler: `Eingabedaten überschreiten das Limit von ${MAX_IMPORT_BYTES} Bytes.`,
      warnungen,
      zeitzonenHinweis: ZEITZONEN_HINWEIS,
    };
  }

  const inhaltSha256 = sha256Hex(rohTextFuerHash);
  const importId = `gimp_${inhaltSha256.slice(0, 16)}`;

  const geparst = format === "json" ? parseGoogleJson(rohdaten) : parseGoogleCsv(rohdaten, optionen);
  if (!geparst.ok) {
    return {
      ok: false,
      fehler: geparst.fehler,
      warnungen,
      format,
      importId,
      inhaltSha256,
      zeitzonenHinweis: ZEITZONEN_HINWEIS,
    };
  }

  const { zuordnung, erkannteSprache, fehlendeSpalten } = spaltenZuordnen(geparst.kopf);
  if (!zuordnung.cost && !zuordnung.listCost) {
    return {
      ok: false,
      fehler: "Keine Kostenspalte erkannt (erwartet z. B. 'Cost' oder 'Kosten').",
      warnungen,
      format,
      importId,
      inhaltSha256,
      spaltenZuordnung: zuordnung,
      fehlendeSpalten,
      zeitzonenHinweis: ZEITZONEN_HINWEIS,
    };
  }
  if (!zuordnung.cost && zuordnung.listCost) {
    warnungen.push("Nur Listenpreis-Spalte gefunden; es wird vorläufig die Listenpreis-Spalte ausgewertet.");
  }

  const dezimalHinweis =
    optionen.dezimalHinweis ||
    (erkannteSprache === "de" || geparst.trennzeichen === ";" ? "de" : erkannteSprache === "en" ? "en" : "auto");

  const bekannteHashes = new Set(optionen.bekannteInhaltHashes || []);
  const bekannteKeys = new Set(optionen.bekannteZeilenKeys || []);
  const bekannteBezug = optionen.bekannteBezugsMap instanceof Map
    ? optionen.bekannteBezugsMap
    : new Map(Object.entries(optionen.bekannteBezugsMap || {}));

  const dateiDuplikat = bekannteHashes.has(inhaltSha256);
  const geseheneKeysInDatei = new Set();
  const gutschriftenSpalteVorhanden = Boolean(zuordnung.credits);
  const importFallbackZeit = optionen.exportiertAmIso
    ? Date.parse(optionen.exportiertAmIso)
    : jetztMs(optionen.jetzt);

  const zeilen = [];
  const neueZeilen = [];
  const korrekturZeilen = [];
  let dublettenAnzahl = 0;
  let uebersprungeneZeilenAnzahl = 0;
  let korrekturDeltaMikro = 0;
  const waehrungenSet = new Set();
  const monateSet = new Set();
  let minBerlin = null;
  let maxBerlin = null;
  let positivGutschriftWarnung = false;
  let netAbweichungWarnung = false;

  const standardWaehrung = normalizeWaehrung(optionen.waehrung, null);

  for (let i = 0; i < geparst.daten.length; i++) {
    const roh = geparst.daten[i];
    const kostenFeld = zuordnung.cost ? roh[zuordnung.cost] : roh[zuordnung.listCost];
    const kostenMikro = dezimalZuMikro(kostenFeld, { dezimalHinweis });
    if (kostenMikro === null) {
      uebersprungeneZeilenAnzahl++;
      warnungen.push(`Zeile ${i + 2}: Ungültiger Kostenwert übersprungen.`);
      continue;
    }

    const gutschriftErgebnis = gutschriftenSpalteVorhanden
      ? gutschriftenAusFeld(roh[zuordnung.credits], { dezimalHinweis })
      : { summeMikro: null, eintraege: [], gueltig: true };
    if (!gutschriftErgebnis.gueltig) {
      uebersprungeneZeilenAnzahl++;
      warnungen.push(`Zeile ${i + 2}: Ungültiger Gutschriftenwert übersprungen.`);
      continue;
    }
    const gutschriftenMikro = gutschriftErgebnis.summeMikro;
    if (gutschriftenMikro !== null && gutschriftenMikro > 0) positivGutschriftWarnung = true;

    const waehrung = normalizeWaehrung(zuordnung.currency ? roh[zuordnung.currency] : null, standardWaehrung || "UNBEKANNT");
    waehrungenSet.add(waehrung);

    if (zuordnung.netCost && roh[zuordnung.netCost] !== "" && roh[zuordnung.netCost] !== undefined && gutschriftenMikro !== null) {
      const netMikro = dezimalZuMikro(roh[zuordnung.netCost], { dezimalHinweis });
      if (netMikro !== null && Math.abs(netMikro - (kostenMikro + gutschriftenMikro)) > 1000) {
        netAbweichungWarnung = true;
      }
    }

    const startZeit = zuordnung.usageStart ? googleZeitNachBerlin(roh[zuordnung.usageStart]) : null;
    const endZeit = zuordnung.usageEnd ? googleZeitNachBerlin(roh[zuordnung.usageEnd]) : null;
    const exportZeit = zuordnung.exportTime ? googleZeitNachBerlin(roh[zuordnung.exportTime]) : null;
    const monatsGrenze = zuordnung.invoiceMonth ? googleMonatsGrenzenNachBerlin(roh[zuordnung.invoiceMonth]) : null;

    const rechnungsMonat = monatsGrenze
      ? monatsGrenze.rechnungsMonat
      : startZeit
        ? startZeit.la.monat
        : null;
    if (rechnungsMonat) monateSet.add(rechnungsMonat);

    const berlinDatum = startZeit ? startZeit.berlin.datum : monatsGrenze?.start?.berlin?.datum ?? null;
    if (berlinDatum) {
      if (!minBerlin || berlinDatum < minBerlin) minBerlin = berlinDatum;
      if (!maxBerlin || berlinDatum > maxBerlin) maxBerlin = berlinDatum;
    }

    const projektId = zuordnung.projectId ? String(roh[zuordnung.projectId] ?? "").trim() : "";
    const projektName = zuordnung.projectName ? String(roh[zuordnung.projectName] ?? "").trim() : "";
    const dienst = zuordnung.serviceDescription ? String(roh[zuordnung.serviceDescription] ?? "").trim() : "";
    const dienstId = zuordnung.serviceId ? String(roh[zuordnung.serviceId] ?? "").trim() : "";
    const sku = zuordnung.skuDescription ? String(roh[zuordnung.skuDescription] ?? "").trim() : "";
    const skuId = zuordnung.skuId ? String(roh[zuordnung.skuId] ?? "").trim() : "";
    const standort = zuordnung.location ? String(roh[zuordnung.location] ?? "").trim() : "";
    const rechnungskontoId = zuordnung.billingAccountId ? String(roh[zuordnung.billingAccountId] ?? "").trim() : "";
    const kostenArt = (zuordnung.costType ? String(roh[zuordnung.costType] ?? "").trim().toLowerCase() : "") || "regular";
    const korrekturHinweis = zuordnung.adjustmentInfo ? String(roh[zuordnung.adjustmentInfo] ?? "").trim() : "";
    const rowId = zuordnung.rowId ? String(roh[zuordnung.rowId] ?? "").trim() : "";
    const nutzungsMenge = zuordnung.usageAmount ? dezimalZahl(roh[zuordnung.usageAmount], { dezimalHinweis }) : null;
    const nutzungsEinheit = zuordnung.usageUnit ? String(roh[zuordnung.usageUnit] ?? "").trim() : "";
    const modell = modellAusSku(sku, dienst);

    const bezugsTeile = {
      rechnungskontoId,
      rechnungsMonat: rechnungsMonat || "",
      usageStartUtcIso: startZeit ? startZeit.utcIso : "",
      usageEndUtcIso: endZeit ? endZeit.utcIso : "",
      projektId,
      dienstId,
      dienst,
      skuId,
      sku,
      standort,
      kostenArt,
      waehrung,
      rowId,
    };
    const bezugsKey = sha256Hex(kanonischSortiert(bezugsTeile));
    const zeilenKey = sha256Hex(
      kanonischSortiert({
        ...bezugsTeile,
        kostenMikro,
        gutschriftenMikro,
        nutzungsMenge,
        nutzungsEinheit,
        korrekturHinweis,
      }),
    );

    const istDublette = bekannteKeys.has(zeilenKey) || geseheneKeysInDatei.has(zeilenKey);
    if (istDublette) {
      dublettenAnzahl++;
      continue;
    }
    geseheneKeysInDatei.add(zeilenKey);

    const bisherigerEintrag = bekannteBezug.get(bezugsKey) || null;
    let istKorrektur =
      kostenArt === "adjustment" ||
      kostenArt === "rounding_error" ||
      kostenMikro < 0 ||
      korrekturHinweis !== "";
    let korrekturGrund = istKorrektur
      ? kostenArt === "adjustment"
        ? "adjustment"
        : kostenArt === "rounding_error"
          ? "rounding_error"
          : kostenMikro < 0
            ? "negative_kosten"
            : "adjustment_info"
      : null;

    if (bisherigerEintrag) {
      istKorrektur = true;
      korrekturGrund = "nachtraegliche_aenderung";
      korrekturDeltaMikro += kostenMikro - (bisherigerEintrag.kostenMikro ?? 0);
    } else if (istKorrektur) {
      korrekturDeltaMikro += kostenMikro;
    }

    const kanonisch = {
      zeilenKey,
      bezugsKey,
      importId,
      exportTimeMs: exportZeit ? exportZeit.epochMs : Number.isFinite(importFallbackZeit) ? importFallbackZeit : null,
      exportTimeIso: exportZeit ? exportZeit.utcIso : null,
      rechnungskontoId: rechnungskontoId || null,
      rechnungsMonat,
      usageStartUtcIso: startZeit ? startZeit.utcIso : null,
      usageStartLaDatum: startZeit ? startZeit.la.datum : null,
      usageStartBerlinDatum: berlinDatum,
      usageStartBerlinIso: startZeit ? startZeit.berlin.iso : null,
      usageEndUtcIso: endZeit ? endZeit.utcIso : null,
      periodeBerlin: berlinDatum ? berlinDatum.slice(0, 7) : rechnungsMonat,
      projektId: projektId || null,
      projektName: projektName || null,
      dienstId: dienstId || null,
      dienst: dienst || null,
      skuId: skuId || null,
      sku: sku || null,
      modell,
      standort: standort || null,
      nutzungsMenge,
      nutzungsEinheit: nutzungsEinheit || null,
      kostenArt,
      waehrung,
      kostenMikro,
      gutschriftenMikro,
      gutschriftenEintraege: gutschriftErgebnis.eintraege,
      zahlungswirksamMikro: gutschriftenMikro !== null ? kostenMikro + gutschriftenMikro : null,
      istKorrektur,
      korrekturGrund,
      korrekturHinweis: korrekturHinweis || null,
    };

    zeilen.push(kanonisch);
    neueZeilen.push(kanonisch);
    if (istKorrektur) korrekturZeilen.push(kanonisch);
  }

  if (positivGutschriftWarnung) {
    warnungen.push("Gutschriftenspalte enthält positiven Betrag (mögliche Gutschrift-Korrektur/Nachbelastung prüfen).");
  }
  if (netAbweichungWarnung) {
    warnungen.push("Mindestens eine Zeile weist eine Differenz zwischen Subtotal/Netto und (Kosten + Gutschriften) auf.");
  }
  if (waehrungenSet.size > 1) {
    warnungen.push(`Mehrere Währungen erkannt (${[...waehrungenSet].sort().join(", ")}); keine automatische Umrechnung durchgeführt.`);
  }
  if (waehrungenSet.has("UNBEKANNT")) {
    warnungen.push("Mindestens eine Zeile hat keine Währungsangabe (als UNBEKANNT markiert).");
  }
  if (!gutschriftenSpalteVorhanden) {
    warnungen.push("Keine Gutschriftenspalte vorhanden; Bucket E und F bleiben ehrlich null.");
  }

  const summenNachWaehrung = summeNachWaehrungBilden(neueZeilen);
  const waehrungen = [...waehrungenSet].sort();
  const hauptWaehrung = waehrungen.length === 1 ? waehrungen[0] : standardWaehrung || null;
  const hauptSumme = hauptWaehrung && summenNachWaehrung[hauptWaehrung] ? summenNachWaehrung[hauptWaehrung] : null;

  const diffVorschau =
    optionen.interneEintraege || optionen.interneKostenMikro !== undefined
      ? googleAbgleichBerechnen({
          googleZeilen: neueZeilen,
          interneEintraege: optionen.interneEintraege || [],
          interneKostenMikro: optionen.interneKostenMikro,
          waehrung: hauptWaehrung || "EUR",
          letzteAktualisierungIso: optionen.exportiertAmIso || null,
          jetzt: optionen.jetzt,
          toleranzMikro: optionen.toleranzMikro,
          veraltetNachStunden: optionen.veraltetNachStunden,
        })
      : null;

  return {
    ok: true,
    fehler: null,
    warnungen,
    format,
    trennzeichen: geparst.trennzeichen,
    erkannteSprache,
    dezimalHinweis,
    importId,
    inhaltSha256,
    dateiname: optionen.dateiname ? String(optionen.dateiname).slice(0, 160) : null,
    spaltenZuordnung: zuordnung,
    fehlendeSpalten,
    gutschriftenSpalteVorhanden,
    dateiDuplikat,
    zeilenGesamt: geparst.daten.length,
    neueZeilenAnzahl: neueZeilen.length,
    dublettenAnzahl,
    korrekturenAnzahl: korrekturZeilen.length,
    korrekturDeltaMikro,
    uebersprungeneZeilenAnzahl,
    waehrungen,
    zeitraumBerlin: {
      von: minBerlin,
      bis: maxBerlin,
      rechnungsmonate: [...monateSet].sort(),
    },
    zeitzonenHinweis: ZEITZONEN_HINWEIS,
    summen: {
      waehrung: hauptWaehrung,
      kostenMikro: hauptSumme ? hauptSumme.kostenMikro : null,
      gutschriftenMikro: hauptSumme ? hauptSumme.gutschriftenMikro : null,
      zahlungswirksamMikro: hauptSumme ? hauptSumme.zahlungswirksamMikro : null,
      korrekturDeltaMikro,
      nachWaehrung: summenNachWaehrung,
    },
    zeilen,
    diffVorschau,
  };
}

function leerenIndex() {
  return {
    v: GOOGLE_ABGLEICH_VERSION,
    inhaltHashes: [],
    zeilenKeys: [],
    bezugsMap: {},
    importe: [],
    letzteAktualisierungIso: null,
  };
}

function indexGueltig(idx) {
  if (!idx || typeof idx !== "object" || Array.isArray(idx)) return false;
  if (!objOhneProtoPruefen(idx)) return false;
  if (idx.v !== GOOGLE_ABGLEICH_VERSION) return false;
  if (!Array.isArray(idx.inhaltHashes) || idx.inhaltHashes.length > MAX_INDEX_EINTRAEGE) return false;
  if (!Array.isArray(idx.zeilenKeys) || idx.zeilenKeys.length > MAX_INDEX_EINTRAEGE) return false;
  if (!idx.bezugsMap || typeof idx.bezugsMap !== "object" || Array.isArray(idx.bezugsMap)) return false;
  if (!Array.isArray(idx.importe) || idx.importe.length > MAX_INDEX_EINTRAEGE) return false;
  return true;
}

export async function speichereGoogleVorschau(store, vorschau, { jetzt, ttlMs = GOOGLE_VORSCHAU_TTL_MS } = {}) {
  if (!store || typeof store.setJSON !== "function") {
    throw new Error("Google-Import: store.setJSON fehlt für Vorschau-Bindung");
  }
  if (!vorschau || vorschau.ok !== true || typeof vorschau.importId !== "string" || !vorschau.importId
    || typeof vorschau.inhaltSha256 !== "string" || !vorschau.inhaltSha256) {
    throw new Error("Google-Import: ungültige Vorschau für Bindung");
  }
  const ms = jetztMs(jetzt);
  const erstelltAmMs = Number.isFinite(ms) ? ms : Date.now();
  const dauerMs = Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : GOOGLE_VORSCHAU_TTL_MS;
  const eintrag = {
    v: GOOGLE_ABGLEICH_VERSION,
    importId: vorschau.importId,
    inhaltSha256: vorschau.inhaltSha256,
    erstelltAmMs,
    ablaeuftAmMs: erstelltAmMs + dauerMs,
  };
  await store.setJSON(`${GOOGLE_VORSCHAU_PRAEFIX}${vorschau.importId}`, eintrag);
  return eintrag;
}

export async function pruefeGoogleVorschauBindung(store, { importId, inhaltSha256 = null, jetzt } = {}) {
  if (typeof importId !== "string" || !importId.trim()) {
    return {
      ok: false,
      status: 400,
      code: "KI_KOSTEN_IMPORT_ID_FEHLT",
      fehler: "Import-ID aus vorheriger Vorschau ist erforderlich.",
    };
  }
  if (!store || typeof store.get !== "function") {
    return {
      ok: false,
      status: 503,
      code: "KI_KOSTEN_VORSCHAU_SPEICHER_FEHLT",
      fehler: "Vorschau-Speicher ist nicht verfügbar.",
    };
  }
  const id = importId.trim();
  const rec = await store.get(`${GOOGLE_VORSCHAU_PRAEFIX}${id}`, { type: "json" });
  if (!rec || typeof rec !== "object" || Array.isArray(rec)
    || rec.importId !== id || typeof rec.inhaltSha256 !== "string"
    || !Number.isFinite(rec.ablaeuftAmMs)) {
    return {
      ok: false,
      status: 409,
      code: "KI_KOSTEN_VORSCHAU_FEHLT",
      fehler: "Keine gültige serverseitig gespeicherte Vorschau für diese Import-ID gefunden.",
    };
  }
  const ms = jetztMs(jetzt);
  const refMs = Number.isFinite(ms) ? ms : Date.now();
  if (refMs > rec.ablaeuftAmMs) {
    return {
      ok: false,
      status: 409,
      code: "KI_KOSTEN_VORSCHAU_ABGELAUFEN",
      fehler: "Die geprüfte Vorschau ist abgelaufen. Bitte erneut prüfen.",
    };
  }
  if (typeof inhaltSha256 === "string" && inhaltSha256 && rec.inhaltSha256 !== inhaltSha256) {
    return {
      ok: false,
      status: 409,
      code: "KI_KOSTEN_IMPORT_KONFLIKT",
      fehler: "Dateiinhalt stimmt nicht mit der serverseitig geprüften Vorschau überein.",
    };
  }
  return { ok: true, eintrag: rec };
}

/**
 * Übernimmt einen geprüften Google-Billing-Import idempotent und gesperrt in den Store
 * (`ki:kosten:google:import:<id>` + `ki:kosten:google:index`).
 * Schritt 2 des Zwei-Stufen-Imports; fail-closed bei beschädigtem Index oder E/A-Fehler.
 */
export async function uebernehmeGoogleImport(store, unterSperre, rohdaten, optionen = {}) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    throw new Error("Google-Import: store.get/setJSON fehlt");
  }
  if (typeof unterSperre !== "function") {
    throw new Error("Google-Import: unterSperre fehlt");
  }

  return unterSperre(GOOGLE_SPERR_RAUM, async () => {
    const rohIndex = await store.get(GOOGLE_INDEX_SCHLUESSEL, { type: "json" });
    let index;
    if (rohIndex === null || rohIndex === undefined) {
      index = leerenIndex();
    } else if (indexGueltig(rohIndex)) {
      index = {
        v: rohIndex.v,
        inhaltHashes: [...rohIndex.inhaltHashes],
        zeilenKeys: [...rohIndex.zeilenKeys],
        bezugsMap: { ...rohIndex.bezugsMap },
        importe: [...rohIndex.importe],
        letzteAktualisierungIso: rohIndex.letzteAktualisierungIso ?? null,
      };
    } else {
      throw new Error("Google-Import: Index ist beschädigt (fail closed, nichts überschrieben).");
    }

    const vorschau = vorschauGoogleImport(rohdaten, {
      ...optionen,
      bekannteInhaltHashes: index.inhaltHashes,
      bekannteZeilenKeys: index.zeilenKeys,
      bekannteBezugsMap: index.bezugsMap,
    });

    if (!vorschau.ok) {
      return { ok: false, fehler: vorschau.fehler, vorschau };
    }

    if (optionen.erwarteteImportId && vorschau.importId !== optionen.erwarteteImportId) {
      return {
        ok: false,
        fehler: "Import-ID passt nicht zur geprüften Vorschau (fail closed).",
        vorschau,
      };
    }

    if (vorschau.dateiDuplikat || vorschau.neueZeilenAnzahl === 0) {
      return {
        ok: true,
        idempotentUebersprungen: true,
        importId: vorschau.importId,
        inhaltSha256: vorschau.inhaltSha256,
        neueZeilenAnzahl: 0,
        dublettenAnzahl: vorschau.dublettenAnzahl,
        korrekturenAnzahl: 0,
        vorschau,
      };
    }

    const importiertAmMs = jetztMs(optionen.jetzt);
    const importiertAmIso = new Date(Number.isFinite(importiertAmMs) ? importiertAmMs : Date.now()).toISOString();
    const gespeicherteZeilen = vorschau.zeilen.map((z) => ({
      ...z,
      importiertAmMs: Number.isFinite(importiertAmMs) ? importiertAmMs : Date.now(),
      importiertAmIso,
    }));

    const importSchluessel = `${GOOGLE_IMPORT_PRAEFIX}${vorschau.importId}`;
    const importDokument = {
      v: GOOGLE_ABGLEICH_VERSION,
      importId: vorschau.importId,
      inhaltSha256: vorschau.inhaltSha256,
      quelle: optionen.quelle || (vorschau.format === "json" ? "json_import" : "csv_import"),
      dateiname: vorschau.dateiname,
      format: vorschau.format,
      erkannteSprache: vorschau.erkannteSprache,
      importiertAmIso,
      exportiertAmIso: optionen.exportiertAmIso || null,
      waehrungen: vorschau.waehrungen,
      gutschriftenSpalteVorhanden: vorschau.gutschriftenSpalteVorhanden,
      zeitraumBerlin: vorschau.zeitraumBerlin,
      zeitzonenHinweis: ZEITZONEN_HINWEIS,
      summen: vorschau.summen,
      dublettenAnzahl: vorschau.dublettenAnzahl,
      korrekturenAnzahl: vorschau.korrekturenAnzahl,
      korrekturDeltaMikro: vorschau.korrekturDeltaMikro,
      zeilen: gespeicherteZeilen,
    };

    await store.setJSON(importSchluessel, importDokument);

    const hashSet = new Set(index.inhaltHashes);
    hashSet.add(vorschau.inhaltSha256);
    const keySet = new Set(index.zeilenKeys);
    for (const z of gespeicherteZeilen) {
      keySet.add(z.zeilenKey);
      index.bezugsMap[z.bezugsKey] = {
        zeilenKey: z.zeilenKey,
        importId: vorschau.importId,
        kostenMikro: z.kostenMikro,
        gutschriftenMikro: z.gutschriftenMikro,
        exportTimeMs: z.exportTimeMs,
        importiertAmMs: z.importiertAmMs,
      };
    }

    index.inhaltHashes = [...hashSet];
    index.zeilenKeys = [...keySet];
    index.importe.push({
      importId: vorschau.importId,
      schluessel: importSchluessel,
      inhaltSha256: vorschau.inhaltSha256,
      quelle: importDokument.quelle,
      dateiname: importDokument.dateiname,
      format: importDokument.format,
      zeitraumBerlin: importDokument.zeitraumBerlin,
      importiertAmIso,
      exportiertAmIso: importDokument.exportiertAmIso,
      zeilenAnzahl: gespeicherteZeilen.length,
      kostenMikro: importDokument.summen?.kostenMikro ?? null,
      dublettenAnzahl: vorschau.dublettenAnzahl,
      korrekturenAnzahl: vorschau.korrekturenAnzahl,
      waehrungen: vorschau.waehrungen,
    });
    index.letzteAktualisierungIso = importDokument.exportiertAmIso || importiertAmIso;

    await store.setJSON(GOOGLE_INDEX_SCHLUESSEL, index);

    return {
      ok: true,
      idempotentUebersprungen: false,
      importId: vorschau.importId,
      importSchluessel,
      inhaltSha256: vorschau.inhaltSha256,
      neueZeilenAnzahl: gespeicherteZeilen.length,
      dublettenAnzahl: vorschau.dublettenAnzahl,
      korrekturenAnzahl: vorschau.korrekturenAnzahl,
      korrekturDeltaMikro: vorschau.korrekturDeltaMikro,
      vorschau,
    };
  });
}

/**
 * Lädt den aktuellen Google-Abrechnungsstand aus dem Store (read-only).
 * Gibt bei fehlendem Index ehrlich `synchronisiert: false` und `kostenMikro: null` zurück.
 */
export async function ladeGoogleImportStand(store, { waehrung = "EUR", zeitraum = null } = {}) {
  if (!store || typeof store.get !== "function") {
    return {
      synchronisiert: false,
      fehler: "store_nicht_verfuegbar",
      kostenMikro: null,
      gutschriftenMikro: null,
      zeilen: [],
      letzteAktualisierungIso: null,
      quelle: null,
      zeitzonenHinweis: ZEITZONEN_HINWEIS,
    };
  }
  let rohIndex;
  try {
    rohIndex = await store.get(GOOGLE_INDEX_SCHLUESSEL, { type: "json" });
  } catch {
    return {
      synchronisiert: false,
      fehler: "index_lesefehler",
      kostenMikro: null,
      gutschriftenMikro: null,
      zeilen: [],
      letzteAktualisierungIso: null,
      quelle: null,
      zeitzonenHinweis: ZEITZONEN_HINWEIS,
    };
  }
  if (rohIndex === null || rohIndex === undefined) {
    return {
      synchronisiert: false,
      fehler: null,
      kostenMikro: null,
      gutschriftenMikro: null,
      zeilen: [],
      letzteAktualisierungIso: null,
      quelle: null,
      zeitzonenHinweis: ZEITZONEN_HINWEIS,
    };
  }
  if (!indexGueltig(rohIndex)) {
    return {
      synchronisiert: false,
      fehler: "index_beschaedigt",
      kostenMikro: null,
      gutschriftenMikro: null,
      zeilen: [],
      letzteAktualisierungIso: null,
      quelle: null,
      zeitzonenHinweis: ZEITZONEN_HINWEIS,
    };
  }

  const alleZeilen = [];
  let quelle = null;
  for (const meta of rohIndex.importe) {
    let doc;
    try {
      doc = await store.get(meta.schluessel, { type: "json" });
    } catch {
      return {
        synchronisiert: false,
        fehler: "import_lesefehler",
        kostenMikro: null,
        gutschriftenMikro: null,
        zeilen: [],
        letzteAktualisierungIso: rohIndex.letzteAktualisierungIso,
        quelle: meta.quelle || null,
        zeitzonenHinweis: ZEITZONEN_HINWEIS,
      };
    }
    if (!doc || !Array.isArray(doc.zeilen)) {
      return {
        synchronisiert: false,
        fehler: "import_dokument_beschaedigt",
        kostenMikro: null,
        gutschriftenMikro: null,
        zeilen: [],
        letzteAktualisierungIso: rohIndex.letzteAktualisierungIso,
        quelle: meta.quelle || null,
        zeitzonenHinweis: ZEITZONEN_HINWEIS,
      };
    }
    quelle = doc.quelle || meta.quelle || quelle;
    for (const z of doc.zeilen) alleZeilen.push(z);
  }

  const effektiv = effektiveZeilenErmitteln(alleZeilen).filter((z) => {
    if (!zeitraum || (!zeitraum.von && !zeitraum.bis)) return true;
    const d = z.usageStartBerlinDatum;
    if (!d) return false;
    if (zeitraum.von) {
      const cmp = zeitraum.von.length === 7 ? d.slice(0, 7) : d;
      if (cmp < zeitraum.von) return false;
    }
    if (zeitraum.bis) {
      const cmp = zeitraum.bis.length === 7 ? d.slice(0, 7) : d;
      if (cmp > zeitraum.bis) return false;
    }
    return true;
  });

  const importeMeta = rohIndex.importe.map((meta) => ({
    importId: meta.importId,
    quelle: meta.quelle || null,
    dateiname: meta.dateiname || null,
    format: meta.format || null,
    importiertAmIso: meta.importiertAmIso || null,
    zeitraumBerlin: meta.zeitraumBerlin || null,
    zeilenAnzahl: meta.zeilenAnzahl ?? meta.neueZeilenAnzahl ?? null,
    kostenMikro: meta.kostenMikro ?? meta.summen?.kostenMikro ?? null,
  }));

  if (effektiv.length === 0) {
    return {
      synchronisiert: false,
      fehler: null,
      kostenMikro: null,
      gutschriftenMikro: null,
      zeilen: [],
      importe: importeMeta,
      bekannteInhaltHashes: rohIndex.inhaltHashes,
      bekannteZeilenKeys: rohIndex.zeilenKeys,
      bekannteBezugsMap: rohIndex.bezugsMap,
      letzteAktualisierungIso: rohIndex.letzteAktualisierungIso,
      quelle,
      zeitzonenHinweis: ZEITZONEN_HINWEIS,
    };
  }

  const summen = summeNachWaehrungBilden(effektiv);
  const waehrungen = Object.keys(summen).sort();
  const s = summen[waehrung] || null;
  if (!s) {
    return {
      synchronisiert: true,
      fehler: null,
      waehrung: waehrungen.length === 1 ? waehrungen[0] : "GEMISCHT",
      waehrungen,
      kostenMikro: null,
      gutschriftenMikro: null,
      zeilen: effektiv,
      zeilenAnzahl: effektiv.length,
      importe: importeMeta,
      bekannteInhaltHashes: rohIndex.inhaltHashes,
      bekannteZeilenKeys: rohIndex.zeilenKeys,
      bekannteBezugsMap: rohIndex.bezugsMap,
      letzteAktualisierungIso: rohIndex.letzteAktualisierungIso,
      quelle,
      zeitzonenHinweis: ZEITZONEN_HINWEIS,
    };
  }

  return {
    synchronisiert: true,
    fehler: null,
    waehrung,
    waehrungen,
    kostenMikro: s.kostenMikro,
    gutschriftenMikro: s.gutschriftenMikro,
    zahlungswirksamMikro: s.zahlungswirksamMikro,
    zeilen: effektiv,
    zeilenAnzahl: effektiv.length,
    importe: importeMeta,
    bekannteInhaltHashes: rohIndex.inhaltHashes,
    bekannteZeilenKeys: rohIndex.zeilenKeys,
    bekannteBezugsMap: rohIndex.bezugsMap,
    letzteAktualisierungIso: rohIndex.letzteAktualisierungIso,
    quelle,
    zeitzonenHinweis: ZEITZONEN_HINWEIS,
  };
}

/* --- 7-Säulen-Datenwahrheit (A–G) ------------------------------------- */

function tokensNormalisieren(tokens) {
  if (!tokens || typeof tokens !== "object") return null;
  const feld = (v) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : 0);
  const hatZahl = ["eingabe", "ausgabe", "thinking", "gecacht", "gesamt"].some(
    (k) => typeof tokens[k] === "number" && Number.isInteger(tokens[k]) && tokens[k] >= 0,
  );
  if (!hatZahl) return null;
  const eingabe = feld(tokens.eingabe);
  const ausgabe = feld(tokens.ausgabe);
  const thinking = feld(tokens.thinking);
  const gecacht = feld(tokens.gecacht);
  const gesamt =
    typeof tokens.gesamt === "number" && Number.isInteger(tokens.gesamt) && tokens.gesamt >= 0
      ? tokens.gesamt
      : eingabe + ausgabe + thinking;
  return { eingabe, ausgabe, thinking, gecacht, gesamt };
}

function ganzeMikroOderNull(wert) {
  return typeof wert === "number" && Number.isInteger(wert) && Math.abs(wert) <= MAX_MIKRO_ABS ? wert : null;
}

/**
 * Erzeugt die 7-Säulen-Datenwahrheit (Buckets A bis G).
 * Fehlende Google-Abrechnungsdaten werden NIEMALS als 0,00 EUR ausgegeben, sondern
 * ehrlich mit `null` und `"Noch nicht synchronisiert"` gekennzeichnet.
 */
export function datenWahrheitBerechnen(eingabe = {}) {
  const waehrung = normalizeWaehrung(eingabe.waehrung, "EUR") || "EUR";
  const zeitraum = eingabe.zeitraum || { von: null, bis: null };
  const veraltetNachStunden =
    typeof eingabe.veraltetNachStunden === "number" && eingabe.veraltetNachStunden > 0
      ? eingabe.veraltetNachStunden
      : GOOGLE_VERZOEGERUNG_STUNDEN;
  const toleranzMikro =
    typeof eingabe.toleranzMikro === "number" && eingabe.toleranzMikro >= 0
      ? eingabe.toleranzMikro
      : STANDARD_TOLERANZ_MIKRO;

  const tokens = tokensNormalisieren(eingabe.tokens);
  const internMikro = ganzeMikroOderNull(eingabe.internKalkuliertMikro);
  const reserviertMikro = ganzeMikroOderNull(eingabe.reserviertMikro);
  const g = eingabe.googleStand && typeof eingabe.googleStand === "object" ? eingabe.googleStand : null;

  const fehlendeDaten = [];
  if (tokens === null) fehlendeDaten.push("tokenverbrauch");
  if (internMikro === null) fehlendeDaten.push("interne_kostenkalkulation");
  if (reserviertMikro === null) fehlendeDaten.push("reservierte_kosten");

  let googleFehler = g && g.fehler ? String(g.fehler) : null;
  const letzteAktualisierungIso = g && g.letzteAktualisierungIso ? String(g.letzteAktualisierungIso) : null;
  const googleWaehrung = g && g.waehrung ? normalizeWaehrung(g.waehrung, null) : waehrung;
  const waehrungsAbweichung = Boolean(g && g.synchronisiert && googleWaehrung && googleWaehrung !== waehrung);

  let googleKostenMikro = null;
  let googleGutschriftenMikro = null;
  let zahlungswirksamMikro = null;
  let abweichungMikro = null;
  let abgleichStatus = "noch_nicht_synchronisiert";
  let datenqualitaet = "unvollstaendig";

  if (googleFehler) {
    abgleichStatus = "fehler";
    datenqualitaet = "fehlerhaft";
    fehlendeDaten.push("google_abrechnungsdaten");
  } else if (!g || !g.synchronisiert || ganzeMikroOderNull(g.kostenMikro) === null) {
    if (waehrungsAbweichung) {
      googleFehler = `waehrungsabweichung:${googleWaehrung}!=${waehrung}`;
      abgleichStatus = "fehler";
      datenqualitaet = "fehlerhaft";
      fehlendeDaten.push("google_waehrung_passend");
    } else {
      abgleichStatus = "noch_nicht_synchronisiert";
      datenqualitaet = "unvollstaendig";
      fehlendeDaten.push("google_abrechnungsdaten");
    }
  } else if (waehrungsAbweichung) {
    abgleichStatus = "fehler";
    datenqualitaet = "fehlerhaft";
    googleFehler = `waehrungsabweichung:${googleWaehrung}!=${waehrung}`;
    fehlendeDaten.push("google_waehrung_passend");
  } else {
    googleKostenMikro = ganzeMikroOderNull(g.kostenMikro);
    googleGutschriftenMikro = ganzeMikroOderNull(g.gutschriftenMikro);
    if (googleGutschriftenMikro === null) {
      fehlendeDaten.push("google_gutschriften");
    } else {
      zahlungswirksamMikro = googleKostenMikro + googleGutschriftenMikro;
    }
    if (internMikro !== null) {
      abweichungMikro = googleKostenMikro - internMikro;
    }

    const aktMs = letzteAktualisierungIso ? Date.parse(letzteAktualisierungIso) : NaN;
    const refMs = jetztMs(eingabe.jetzt);
    const alterStunden =
      Number.isFinite(aktMs) && Number.isFinite(refMs) ? (refMs - aktMs) / 3_600_000 : null;
    const istVeraltet = alterStunden !== null && alterStunden > veraltetNachStunden;

    if (istVeraltet) {
      abgleichStatus = "veraltet";
      datenqualitaet = "vorlaeufig";
    } else if (abweichungMikro !== null && Math.abs(abweichungMikro) > toleranzMikro) {
      abgleichStatus = "abweichung";
      datenqualitaet = "vorlaeufig";
    } else if (googleGutschriftenMikro !== null && internMikro !== null) {
      abgleichStatus = "synchronisiert_ok";
      datenqualitaet = "verifiziert";
    } else {
      abgleichStatus = "abweichung";
      datenqualitaet = "unvollstaendig";
    }
  }

  const statusTexte = {
    noch_nicht_synchronisiert: "Noch nicht synchronisiert",
    synchronisiert_ok: "Synchronisiert (abgeglichen)",
    abweichung: "Abweichung erkannt",
    veraltet: "Veraltet (Google-Abrechnungsverzögerung)",
    fehler: "Abgleichfehler",
  };
  const nichtSyncHinweis =
    abgleichStatus === "noch_nicht_synchronisiert"
      ? "Noch nicht synchronisiert"
      : abgleichStatus === "fehler"
        ? "Nicht verfügbar (Fehler)"
        : null;

  return {
    version: GOOGLE_ABGLEICH_VERSION,
    waehrung,
    zeitraum,
    abgleichStatus,
    statusText: statusTexte[abgleichStatus],
    fehler: googleFehler,
    datenquelle: {
      intern: tokens !== null || internMikro !== null ? eingabe.interneQuelle || "interne_messung" : null,
      google: g && g.synchronisiert ? g.quelle || "google_billing_import" : null,
    },
    letzteAktualisierungIso,
    datenqualitaet,
    fehlendeDaten,
    zeitzonenHinweis: g?.zeitzonenHinweis || ZEITZONEN_HINWEIS,
    googleKostenMikro,
    buckets: {
      A: {
        id: "A",
        bezeichnung: "Tatsächlich gemessener Tokenverbrauch",
        einheit: "tokens",
        wert: tokens,
        vorhanden: tokens !== null,
        anzeige: tokens === null ? "Keine Messdaten" : null,
      },
      B: {
        id: "B",
        bezeichnung: "Intern kalkulierte Anbieteraufwendungen",
        einheit: "mikro_eur",
        wertMikro: internMikro,
        vorhanden: internMikro !== null,
        anzeige: internMikro === null ? "Nicht berechnet" : null,
      },
      C: {
        id: "C",
        bezeichnung: "Reservierte, noch nicht endgültig abgerechnete Kosten",
        einheit: "mikro_eur",
        wertMikro: reserviertMikro,
        vorhanden: reserviertMikro !== null,
        anzeige: reserviertMikro === null ? "Nicht erfasst" : null,
      },
      D: {
        id: "D",
        bezeichnung: "Von Google tatsächlich ausgewiesene Kosten",
        einheit: "mikro_eur",
        wertMikro: googleKostenMikro,
        vorhanden: googleKostenMikro !== null,
        anzeige: googleKostenMikro === null ? nichtSyncHinweis : null,
      },
      E: {
        id: "E",
        bezeichnung: "Verrechnete Google-Gutschriften und Guthaben",
        einheit: "mikro_eur",
        wertMikro: googleGutschriftenMikro,
        vorhanden: googleGutschriftenMikro !== null,
        anzeige:
          googleGutschriftenMikro === null
            ? nichtSyncHinweis || "Gutschriften nicht im Export enthalten"
            : null,
      },
      F: {
        id: "F",
        bezeichnung: "Tatsächlich zahlungswirksame Kosten",
        einheit: "mikro_eur",
        formel: "D + E",
        wertMikro: zahlungswirksamMikro,
        vorhanden: zahlungswirksamMikro !== null,
        anzeige:
          zahlungswirksamMikro === null
            ? nichtSyncHinweis || "Gutschriften fehlen für Netto-Berechnung"
            : null,
      },
      G: {
        id: "G",
        bezeichnung: "Noch ungeklärte Abweichungen",
        einheit: "mikro_eur",
        formel: "D - B",
        wertMikro: abweichungMikro,
        vorhanden: abweichungMikro !== null,
        anzeige:
          abweichungMikro === null
            ? nichtSyncHinweis || "Interne Kostenkalkulation fehlt"
            : null,
      },
    },
  };
}

/* --- Abgleich-/Differenz-Engine (KEINE Verteilung auf Kunden!) -------- */

/**
 * Gleicht interne Kalkulationen nach Periode, Währung, Projekt und Modell/Dienst
 * gegen Google-Abrechnungszeilen ab.
 * Trennt Gutschriften, Anpassungen, Steuern und Rundungsdifferenzen strikt.
 * Verteilungs-Invariante: Ungeklärte Abweichungen werden NIEMALS auf Kunden verteilt.
 */
export function googleAbgleichBerechnen({
  googleZeilen = [],
  interneEintraege = [],
  interneKostenMikro = undefined,
  waehrung = "EUR",
  letzteAktualisierungIso = null,
  jetzt = undefined,
  toleranzMikro = STANDARD_TOLERANZ_MIKRO,
  veraltetNachStunden = GOOGLE_VERZOEGERUNG_STUNDEN,
} = {}) {
  const zielWaehrung = normalizeWaehrung(waehrung, "EUR") || "EUR";
  const effektivGoogle = effektiveZeilenErmitteln(Array.isArray(googleZeilen) ? googleZeilen : []);
  const gruppen = new Map();

  let googleGesamtKostenMikro = 0;
  let googleGesamtGutschriftenMikro = null;
  let gutschriftenVorhanden = false;
  let anpassungenMikro = 0;
  let steuernMikro = 0;
  let rundungenMikro = 0;
  let fremdwaehrungZeilen = 0;

  const gruppeHolen = (periode, w, projektId, modellOderDienst) => {
    const k = `${periode || "ohne_periode"}|${w}|${projektId || "ohne_projekt"}|${modellOderDienst || "unbekannt"}`;
    let g = gruppen.get(k);
    if (!g) {
      g = {
        schluessel: k,
        periode: periode || null,
        waehrung: w,
        projektId: projektId || null,
        modellOderDienst: modellOderDienst || null,
        internMikro: 0,
        googleKostenMikro: 0,
        googleGutschriftenMikro: 0,
        hatGutschriften: false,
        anpassungenMikro: 0,
        steuernMikro: 0,
        rundungenMikro: 0,
        hatIntern: false,
        hatGoogle: false,
      };
      gruppen.set(k, g);
    }
    return g;
  };

  for (const z of effektivGoogle) {
    const w = normalizeWaehrung(z.waehrung, "UNBEKANNT");
    const grp = gruppeHolen(z.periodeBerlin || z.rechnungsMonat, w, z.projektId, z.modell || z.dienst || z.sku);
    grp.hatGoogle = true;
    grp.googleKostenMikro += z.kostenMikro;
    if (z.gutschriftenMikro !== null && z.gutschriftenMikro !== undefined) {
      grp.hatGutschriften = true;
      grp.googleGutschriftenMikro += z.gutschriftenMikro;
    }
    if (z.kostenArt === "adjustment") grp.anpassungenMikro += z.kostenMikro;
    else if (z.kostenArt === "tax") grp.steuernMikro += z.kostenMikro;
    else if (z.kostenArt === "rounding_error") grp.rundungenMikro += z.kostenMikro;

    if (w !== zielWaehrung) {
      fremdwaehrungZeilen++;
      continue;
    }
    googleGesamtKostenMikro += z.kostenMikro;
    if (z.gutschriftenMikro !== null && z.gutschriftenMikro !== undefined) {
      gutschriftenVorhanden = true;
      googleGesamtGutschriftenMikro = (googleGesamtGutschriftenMikro ?? 0) + z.gutschriftenMikro;
    }
    if (z.kostenArt === "adjustment") anpassungenMikro += z.kostenMikro;
    else if (z.kostenArt === "tax") steuernMikro += z.kostenMikro;
    else if (z.kostenArt === "rounding_error") rundungenMikro += z.kostenMikro;
  }

  let internGesamtMikro = 0;
  const internListe = Array.isArray(interneEintraege) ? interneEintraege : [];
  for (const e of internListe) {
    const w = normalizeWaehrung(e.waehrung, zielWaehrung);
    const grp = gruppeHolen(e.periode, w, e.projektId, e.modell || e.dienst);
    grp.hatIntern = true;
    grp.internMikro += ganzeMikroOderNull(e.kostenMikro) ?? 0;
    if (w === zielWaehrung) internGesamtMikro += ganzeMikroOderNull(e.kostenMikro) ?? 0;
  }
  if (internListe.length === 0 && ganzeMikroOderNull(interneKostenMikro) !== null) {
    internGesamtMikro = interneKostenMikro;
  }

  const positionen = [];
  let nichtZugeordneteDifferenzMikro = 0;
  let abweichungsAnzahl = 0;

  for (const grp of gruppen.values()) {
    let status = "ok";
    let differenzMikro = null;
    if (grp.waehrung !== zielWaehrung) {
      status = "waehrungsabweichung";
      abweichungsAnzahl++;
    } else if (grp.hatGoogle && !grp.hatIntern) {
      status = "nur_google";
      differenzMikro = grp.googleKostenMikro;
      nichtZugeordneteDifferenzMikro += differenzMikro;
      abweichungsAnzahl++;
    } else if (!grp.hatGoogle && grp.hatIntern) {
      status = "nur_intern";
      differenzMikro = -grp.internMikro;
      nichtZugeordneteDifferenzMikro += differenzMikro;
      abweichungsAnzahl++;
    } else {
      differenzMikro = grp.googleKostenMikro - grp.internMikro;
      if (Math.abs(differenzMikro) > toleranzMikro) {
        status = "abweichung";
        nichtZugeordneteDifferenzMikro += differenzMikro;
        abweichungsAnzahl++;
      }
    }

    positionen.push({
      ...grp,
      googleGutschriftenMikro: grp.hatGutschriften ? grp.googleGutschriftenMikro : null,
      googleZahlungswirksamMikro: grp.hatGutschriften
        ? grp.googleKostenMikro + grp.googleGutschriftenMikro
        : null,
      differenzMikro,
      status,
    });
  }

  const gesamtDifferenzMikro =
    effektivGoogle.length > 0 && fremdwaehrungZeilen === 0
      ? googleGesamtKostenMikro - internGesamtMikro
      : null;

  const refMs = jetztMs(jetzt);
  const aktMs = letzteAktualisierungIso ? Date.parse(letzteAktualisierungIso) : NaN;
  const alterStunden =
    Number.isFinite(aktMs) && Number.isFinite(refMs) ? Math.max(0, (refMs - aktMs) / 3_600_000) : null;
  const veraltet = alterStunden !== null && alterStunden > veraltetNachStunden;

  return {
    waehrung: zielWaehrung,
    googleKostenMikro: effektivGoogle.length > 0 && fremdwaehrungZeilen === 0 ? googleGesamtKostenMikro : null,
    googleGutschriftenMikro:
      effektivGoogle.length > 0 && fremdwaehrungZeilen === 0 && gutschriftenVorhanden
        ? googleGesamtGutschriftenMikro
        : null,
    googleZahlungswirksamMikro:
      effektivGoogle.length > 0 && fremdwaehrungZeilen === 0 && gutschriftenVorhanden
        ? googleGesamtKostenMikro + (googleGesamtGutschriftenMikro ?? 0)
        : null,
    internKostenMikro: internGesamtMikro,
    gesamtDifferenzMikro,
    nichtZugeordneteDifferenzMikro,
    anpassungenMikro,
    steuernMikro,
    rundungenMikro,
    fremdwaehrungZeilen,
    abweichungsAnzahl,
    veraltet,
    alterStunden,
    verzoegerungsHinweis: veraltet
      ? `Google-Abrechnungsdaten sind älter als ${veraltetNachStunden} Stunden (übliche Abrechnungsverzögerung berücksichtigen).`
      : null,
    zeitzonenHinweis: ZEITZONEN_HINWEIS,
    aufKundenVerteilt: false,
    verteilungAufKunden: "nicht_erlaubt",
    verteilteBetraege: null,
    hinweis: "Ungeklärte Abweichungen werden niemals automatisch oder anteilig auf Kunden verteilt.",
    positionen,
  };
}

/* --- Optionaler read-only BigQuery Billing Export Adapter (fail-closed) --- */

function serviceAccountPruefen(rohJson) {
  if (typeof rohJson !== "string" || !rohJson.trim().startsWith("{")) {
    return { ok: false, fehler: "Service-Account-JSON fehlt oder ist kein JSON-Objekt." };
  }
  const obj = jsonParsenSicher(rohJson);
  if (!obj || obj.type !== "service_account") {
    return { ok: false, fehler: "Service-Account-JSON hat nicht type='service_account'." };
  }
  if (typeof obj.client_email !== "string" || !/^[^@\s]+@[^@\s]+\.iam\.gserviceaccount\.com$/i.test(obj.client_email.trim())) {
    return { ok: false, fehler: "Ungültige client_email im Service-Account-JSON." };
  }
  if (obj.token_uri !== undefined && String(obj.token_uri).trim() !== OAUTH2_TOKEN_URL) {
    return { ok: false, fehler: `token_uri muss strikt ${OAUTH2_TOKEN_URL} sein.` };
  }
  if (typeof obj.private_key !== "string" || !obj.private_key.includes("PRIVATE KEY")) {
    return { ok: false, fehler: "private_key fehlt im Service-Account-JSON." };
  }
  let privateKeyObj;
  try {
    privateKeyObj = createPrivateKey({ key: obj.private_key, format: "pem" });
  } catch {
    return { ok: false, fehler: "private_key konnte nicht als PEM gelesen werden." };
  }
  const modulus = privateKeyObj.asymmetricKeyDetails?.modulusLength;
  if (privateKeyObj.asymmetricKeyType !== "rsa" || !Number.isInteger(modulus) || modulus < 2048) {
    return { ok: false, fehler: "private_key muss ein RSA-Schlüssel mit mindestens 2048 Bit sein." };
  }
  return {
    ok: true,
    clientEmail: obj.client_email.trim(),
    keyId: typeof obj.private_key_id === "string" && obj.private_key_id.trim() ? obj.private_key_id.trim() : null,
    privateKeyObj,
    tokenUri: OAUTH2_TOKEN_URL,
  };
}

function rs256JwtErstellen(sa, jetztSek) {
  const header = sa.keyId ? { alg: "RS256", typ: "JWT", kid: sa.keyId } : { alg: "RS256", typ: "JWT" };
  const payload = {
    iss: sa.clientEmail,
    scope: BIGQUERY_READONLY_SCOPE,
    aud: sa.tokenUri,
    iat: jetztSek,
    exp: jetztSek + JWT_LAUFZEIT_SEK,
  };
  const h = Buffer.from(JSON.stringify(header), "utf8").toString("base64url");
  const p = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const text = `${h}.${p}`;
  const signer = createSign("RSA-SHA256");
  signer.update(text, "utf8");
  signer.end();
  return `${text}.${signer.sign(sa.privateKeyObj, "base64url")}`;
}

function bigQueryFeldWert(feld, zelle) {
  const wert = zelle && typeof zelle === "object" ? zelle.v : null;
  if (wert === null || wert === undefined) return null;
  if (feld.mode === "REPEATED" && Array.isArray(wert)) {
    return wert.map((item) => {
      const inner = item && typeof item === "object" ? item.v : item;
      if (feld.type === "RECORD" && Array.isArray(feld.fields) && inner && Array.isArray(inner.f)) {
        return bigQueryZeileZuObjekt(feld.fields, inner);
      }
      return inner;
    });
  }
  if (feld.type === "RECORD" && Array.isArray(feld.fields) && wert && Array.isArray(wert.f)) {
    return bigQueryZeileZuObjekt(feld.fields, wert);
  }
  return wert;
}

function bigQueryZeileZuObjekt(felder, zeile) {
  const obj = Object.create(null);
  const zellen = Array.isArray(zeile?.f) ? zeile.f : [];
  for (let i = 0; i < felder.length; i++) {
    const f = felder[i];
    if (!f || GEFAEHRLICHE_SCHLUESSEL.has(f.name)) continue;
    obj[f.name] = bigQueryFeldWert(f, zellen[i]);
  }
  return obj;
}

/**
 * Optionaler, strikt read-only BigQuery-Billing-Export-Adapter (fail-closed).
 * - Unkonfiguriert → `{ konfiguriert: false, status: "nicht_konfiguriert", voraussetzungen }`.
 * - Keine Ressourcenanlage, kein globaler `process.env`-Zugriff, keine Netzaufrufe ohne
 *   injizierte `fetchFn` oder explizites Opt-in (`CENTRIC_KI_BQ_NETZ_FREIGABE === "1"`).
 */
export function bigQueryAbgleichAdapter({
  env = {},
  fetchFn = null,
  jetzt = () => Date.now(),
  maxBytesBilled = STANDARD_BQ_BYTES_BILLED,
} = {}) {
  const safeEnv = env && typeof env === "object" ? env : {};
  const saJson = typeof safeEnv.CENTRIC_KI_BQ_SA_JSON === "string" ? safeEnv.CENTRIC_KI_BQ_SA_JSON.trim() : "";
  const projektId = typeof safeEnv.CENTRIC_KI_BQ_PROJEKT_ID === "string" ? safeEnv.CENTRIC_KI_BQ_PROJEKT_ID.trim() : "";
  const datasetId = typeof safeEnv.CENTRIC_KI_BQ_DATASET === "string" ? safeEnv.CENTRIC_KI_BQ_DATASET.trim() : "";
  const tabelleId = typeof safeEnv.CENTRIC_KI_BQ_TABELLE === "string" ? safeEnv.CENTRIC_KI_BQ_TABELLE.trim() : "";
  const region = typeof safeEnv.CENTRIC_KI_BQ_REGION === "string" ? safeEnv.CENTRIC_KI_BQ_REGION.trim() : "";

  if (!saJson || !projektId || !datasetId || !tabelleId) {
    return {
      konfiguriert: false,
      status: "nicht_konfiguriert",
      hinweis: "BigQuery Billing Export ist nicht konfiguriert. Es erfolgen keine Netzaufrufe und kein Auto-Provisioning.",
      voraussetzungen: BQ_VORAUSSETZUNGEN,
      async abfragen() {
        return {
          ok: false,
          konfiguriert: false,
          status: "nicht_konfiguriert",
          voraussetzungen: BQ_VORAUSSETZUNGEN,
          zeilen: null,
        };
      },
    };
  }

  const fehler = [];
  if (!PROJEKT_RE.test(projektId)) fehler.push("Ungültige BigQuery Projekt-ID.");
  if (!DATASET_RE.test(datasetId)) fehler.push("Ungültiger BigQuery Dataset-Name.");
  if (!TABELLE_RE.test(tabelleId)) fehler.push("Ungültiger BigQuery Tabellen-Name.");
  if (region && !REGION_RE.test(region)) fehler.push("Ungültige BigQuery Region.");

  const sa = serviceAccountPruefen(saJson);
  if (!sa.ok) fehler.push(sa.fehler);

  const envCap = safeEnv.CENTRIC_KI_BQ_MAX_BYTES_BILLED ? Number(safeEnv.CENTRIC_KI_BQ_MAX_BYTES_BILLED) : maxBytesBilled;
  const bytesCap =
    Number.isInteger(envCap) && envCap > 0
      ? Math.min(envCap, MAX_BQ_BYTES_BILLED_DECKEL)
      : STANDARD_BQ_BYTES_BILLED;

  if (fehler.length > 0) {
    return {
      konfiguriert: false,
      status: "konfigurationsfehler",
      fehler: fehler.join(" "),
      voraussetzungen: BQ_VORAUSSETZUNGEN,
      async abfragen() {
        return {
          ok: false,
          konfiguriert: false,
          status: "konfigurationsfehler",
          fehler: fehler.join(" "),
          voraussetzungen: BQ_VORAUSSETZUNGEN,
          zeilen: null,
        };
      },
    };
  }

  const netzOptIn = safeEnv.CENTRIC_KI_BQ_NETZ_FREIGABE === "1";
  const transport = typeof fetchFn === "function" ? fetchFn : netzOptIn ? globalThis.fetch : null;
  const queryUrl = `https://bigquery.googleapis.com/bigquery/v2/projects/${projektId}/queries`;

  let tokenCache = null;

  async function holeToken() {
    const sek = Math.floor(jetztMs(jetzt) / 1000);
    if (tokenCache && tokenCache.gueltigBisSek > sek + 60) return { ok: true, token: tokenCache.token };
    const jwt = rs256JwtErstellen(sa, sek);
    const body = new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }).toString();

    const resp = await transport(OAUTH2_TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
      redirect: "error",
    });
    if (!resp || !resp.ok) {
      return { ok: false, fehler: `OAuth2-Tokenaustausch fehlgeschlagen (HTTP ${resp?.status ?? "unbekannt"}).` };
    }
    const daten = await resp.json();
    if (
      !daten ||
      typeof daten.access_token !== "string" ||
      !TOKEN_WERT_RE.test(daten.access_token) ||
      (daten.token_type && String(daten.token_type).toLowerCase() !== "bearer")
    ) {
      return { ok: false, fehler: "Ungültige OAuth2-Tokenantwort erhalten." };
    }
    const exp = Number(daten.expires_in);
    const laufzeit = Number.isFinite(exp) && exp > 0 ? Math.min(JWT_LAUFZEIT_SEK, Math.floor(exp)) : 300;
    tokenCache = { token: daten.access_token, gueltigBisSek: sek + laufzeit };
    return { ok: true, token: tokenCache.token };
  }

  return {
    konfiguriert: true,
    status: transport ? "bereit" : "transport_nicht_freigegeben",
    projektId,
    datasetId,
    tabelleId,
    region: region || null,
    maxBytesBilled: bytesCap,
    voraussetzungen: BQ_VORAUSSETZUNGEN,
    async abfragen({ von, bis, projektFilter = null, maxErgebnisse = 5000 } = {}) {
      if (!transport) {
        return {
          ok: false,
          konfiguriert: true,
          status: "transport_nicht_freigegeben",
          fehler: "Kein Fetch-Transport injiziert und CENTRIC_KI_BQ_NETZ_FREIGABE nicht auf '1' gesetzt.",
          zeilen: null,
        };
      }
      if (!ISO_DATUM_RE.test(String(von || "")) || !ISO_DATUM_RE.test(String(bis || ""))) {
        return {
          ok: false,
          konfiguriert: true,
          status: "eingabefehler",
          fehler: "von und bis müssen im Format YYYY-MM-DD angegeben werden.",
          zeilen: null,
        };
      }
      if (von > bis) {
        return { ok: false, konfiguriert: true, status: "eingabefehler", fehler: "von darf nicht nach bis liegen.", zeilen: null };
      }
      if (projektFilter !== null && !PROJEKT_RE.test(String(projektFilter))) {
        return { ok: false, konfiguriert: true, status: "eingabefehler", fehler: "Ungültiger projektFilter.", zeilen: null };
      }
      const limit = Math.min(Math.max(1, Math.floor(Number(maxErgebnisse) || 5000)), MAX_IMPORT_ZEILEN);

      const tabelleVoll = `\`${projektId}.${datasetId}.${tabelleId}\``;
      const queryParameters = [
        { name: "von", parameterType: { type: "STRING" }, parameterValue: { value: String(von) } },
        { name: "bis", parameterType: { type: "STRING" }, parameterValue: { value: String(bis) } },
        { name: "limit", parameterType: { type: "INT64" }, parameterValue: { value: String(limit) } },
      ];
      let projektBedingung = "";
      if (projektFilter) {
        projektBedingung = "AND project.id = @projektFilter";
        queryParameters.push({
          name: "projektFilter",
          parameterType: { type: "STRING" },
          parameterValue: { value: String(projektFilter) },
        });
      }

      const sql = [
        "SELECT",
        "  billing_account_id,",
        "  service.id AS service_id,",
        "  service.description AS service_description,",
        "  sku.id AS sku_id,",
        "  sku.description AS sku_description,",
        "  usage_start_time,",
        "  usage_end_time,",
        "  project.id AS project_id,",
        "  project.name AS project_name,",
        "  location.location AS location,",
        "  export_time,",
        "  cost,",
        "  currency,",
        "  cost_type,",
        "  invoice.month AS invoice_month,",
        "  usage.amount AS usage_amount,",
        "  usage.unit AS usage_unit,",
        "  credits",
        `FROM ${tabelleVoll}`,
        "WHERE DATE(usage_start_time, 'America/Los_Angeles') >= DATE(@von)",
        "  AND DATE(usage_start_time, 'America/Los_Angeles') <= DATE(@bis)",
        projektBedingung,
        "ORDER BY usage_start_time ASC",
        "LIMIT @limit",
      ]
        .filter(Boolean)
        .join("\n");

      const basisBody = {
        query: sql,
        useLegacySql: false,
        parameterMode: "NAMED",
        queryParameters,
        maximumBytesBilled: String(bytesCap),
        ...(region ? { location: region } : {}),
      };

      const tok = await holeToken();
      if (!tok.ok) {
        return { ok: false, konfiguriert: true, status: "fehler", fehler: tok.fehler, zeilen: null };
      }
      const headers = {
        authorization: `Bearer ${tok.token}`,
        "content-type": "application/json",
      };

      // Schritt 1: Strikt vorgeschalteter Dry-Run zur 0-EUR-/Byte-Cap-Prüfung
      const dryResp = await transport(queryUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({ ...basisBody, dryRun: true }),
        redirect: "error",
      });
      if (!dryResp || !dryResp.ok) {
        return {
          ok: false,
          konfiguriert: true,
          status: "fehler",
          fehler: `BigQuery Dry-Run fehlgeschlagen (HTTP ${dryResp?.status ?? "unbekannt"}).`,
          zeilen: null,
        };
      }
      const dryDaten = await dryResp.json();
      const geschaetzteBytes = Number(dryDaten?.totalBytesProcessed ?? 0);
      if (!Number.isFinite(geschaetzteBytes) || geschaetzteBytes > bytesCap) {
        return {
          ok: false,
          konfiguriert: true,
          status: "kostenlimit_ueberschritten",
          geschaetzteBytes,
          maxBytesBilled: bytesCap,
          fehler: `Abfrage überschreitet maximumBytesBilled (${bytesCap} Bytes).`,
          zeilen: null,
        };
      }

      // Schritt 2: Read-Only-Ausführung ohne destinationTable
      const runResp = await transport(queryUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({ ...basisBody, dryRun: false, maxResults: limit }),
        redirect: "error",
      });
      if (!runResp || !runResp.ok) {
        return {
          ok: false,
          konfiguriert: true,
          status: "fehler",
          fehler: `BigQuery-Abfrage fehlgeschlagen (HTTP ${runResp?.status ?? "unbekannt"}).`,
          zeilen: null,
        };
      }
      const erg = await runResp.json();
      if (erg?.jobComplete === false) {
        return {
          ok: false,
          konfiguriert: true,
          status: "unvollstaendig",
          fehler: "BigQuery-Job wurde nicht rechtzeitig abgeschlossen.",
          zeilen: null,
        };
      }

      const normalisiert = normalisiereJsonStruktur({
        schema: erg?.schema || { fields: [] },
        rows: Array.isArray(erg?.rows) ? erg.rows : [],
      });
      if (!normalisiert.ok && Array.isArray(erg?.rows) && erg.rows.length > 0) {
        return { ok: false, konfiguriert: true, status: "fehler", fehler: normalisiert.fehler, zeilen: null };
      }

      const rohZeilen = normalisiert.ok ? normalisiert.daten : [];
      const vorschau = rohZeilen.length
        ? vorschauGoogleImport(rohZeilen, {
            format: "json",
            jetzt,
            exportiertAmIso: new Date(jetztMs(jetzt)).toISOString(),
          })
        : null;

      return {
        ok: true,
        konfiguriert: true,
        status: "ok",
        quelle: "bigquery_export",
        geschaetzteBytes,
        abgerechneteBytes: Number(erg?.totalBytesBilled ?? geschaetzteBytes),
        maxBytesBilled: bytesCap,
        zeitzonenHinweis: ZEITZONEN_HINWEIS,
        zeilenAnzahl: vorschau?.ok ? vorschau.zeilen.length : 0,
        zeilen: vorschau?.ok ? vorschau.zeilen : [],
        vorschau,
      };
    },
  };
}
