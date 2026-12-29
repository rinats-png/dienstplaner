/* ==========================================================================
   INTELLIGENCE-MONITORING — GUTHABEN- & PREPAID-STATUS (W-KIM-03)

   Speichert und validiert ausschließlich betreibergepflegte Stichtagswerte
   unter `ki:kosten:guthaben`.
   STRANG-C-, RECHTS- & KOSTEN-INVARIANTEN:
   - Keine fest einkodierten Live-Stände (weder 20,00 EUR Prepaid noch 91,06 EUR GCP-Guthaben!).
   - Keine Importe aus `gateway/`, `anbieter-live.mjs`, `http-transport.mjs` oder `gemini-laufzeit.mjs`.
   - Keine Doppelzählung von Prepaid, GCP-Guthaben, Reserven oder Projekt-Obergrenzen.
   - `anrechenbarkeitStatus === "ungeprueft"` (Standard) zählt GCP-Guthaben NIEMALS
     als gesichert verfügbares Guthaben!
   - `automatischeAufladungAktiv` ist standardmäßig `false`.
   ========================================================================== */

import { MIKRO_JE_EURO } from "../credits-vorgaben.mjs";

export const GUTHABEN_VERSION = 1;
export const GUTHABEN_SCHLUESSEL = "ki:kosten:guthaben";
export const GUTHABEN_SPERR_RAUM = "@ki-kosten-guthaben";
export const DEFAULT_GUTHABEN_VERALTET_TAGE = 7;

export const ANRECHENBARKEIT_STATI = Object.freeze([
  "ungeprueft",
  "anrechenbar",
  "nicht_anrechenbar",
  "teilweise",
]);

const ISO_DATUM_RE = /^\d{4}-\d{2}-\d{2}$/;
const WAEHRUNG_RE = /^[A-Z]{3}$/;
const MAX_EURO = 1_000_000_000;
const TAG_MS = 86_400_000;

function jetztMs(jetzt) {
  if (typeof jetzt === "function") {
    const r = jetzt();
    return r instanceof Date ? r.getTime() : Number(r);
  }
  if (jetzt instanceof Date) return jetzt.getTime();
  if (typeof jetzt === "string") return Date.parse(jetzt);
  if (typeof jetzt === "number") return jetzt;
  return Date.now();
}

function euroZuMikro(wert) {
  if (wert === null || wert === undefined) return null;
  if (typeof wert !== "number" || !Number.isFinite(wert) || wert < 0 || wert > MAX_EURO) return undefined;
  return Math.round(wert * MIKRO_JE_EURO);
}

function mikroZuEuro(mikro) {
  if (mikro === null || mikro === undefined) return null;
  return Math.round(mikro) / MIKRO_JE_EURO;
}

function datumGueltig(str) {
  if (!ISO_DATUM_RE.test(str)) return false;
  const [y, m, d] = str.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * Validiert einen betreibergepflegten Guthaben-/Prepaid-Snapshot.
 * Keine Standard-Fantasiezahlen: fehlende Werte bleiben ehrlich `null`.
 */
export function validiereGuthabenSnapshot(eingabe, { jetzt = undefined } = {}) {
  if (!eingabe || typeof eingabe !== "object" || Array.isArray(eingabe)) {
    return { ok: false, fehler: ["Snapshot muss ein Objekt sein."], snapshot: null };
  }
  const fehler = [];

  const prepaidMikro = euroZuMikro(eingabe.prepaidEuro);
  if (prepaidMikro === undefined) fehler.push("prepaidEuro muss eine nicht-negative Zahl oder null sein.");

  const gcpGuthabenMikro = euroZuMikro(eingabe.gcpGuthabenEuro);
  if (gcpGuthabenMikro === undefined) fehler.push("gcpGuthabenEuro muss eine nicht-negative Zahl oder null sein.");

  const anrechenbarkeitStatus = eingabe.anrechenbarkeitStatus ?? "ungeprueft";
  if (!ANRECHENBARKEIT_STATI.includes(anrechenbarkeitStatus)) {
    fehler.push(`anrechenbarkeitStatus muss einer von ${ANRECHENBARKEIT_STATI.join(", ")} sein.`);
  }

  let gcpTeilMikro = euroZuMikro(eingabe.gcpGuthabenAnrechenbarEuro);
  if (gcpTeilMikro === undefined) {
    fehler.push("gcpGuthabenAnrechenbarEuro muss eine nicht-negative Zahl oder null sein.");
  } else if (anrechenbarkeitStatus === "teilweise") {
    if (gcpGuthabenMikro === null) {
      fehler.push("Bei anrechenbarkeitStatus='teilweise' muss gcpGuthabenEuro angegeben werden.");
    }
    if (gcpTeilMikro === null) {
      fehler.push("Bei anrechenbarkeitStatus='teilweise' muss gcpGuthabenAnrechenbarEuro angegeben werden.");
    } else if (gcpGuthabenMikro !== null && gcpTeilMikro > gcpGuthabenMikro) {
      fehler.push("gcpGuthabenAnrechenbarEuro darf gcpGuthabenEuro nicht überschreiten.");
    }
  } else if (gcpTeilMikro !== null && gcpGuthabenMikro !== null && gcpTeilMikro > gcpGuthabenMikro) {
    fehler.push("gcpGuthabenAnrechenbarEuro darf gcpGuthabenEuro nicht überschreiten.");
  } else if (anrechenbarkeitStatus !== "teilweise") {
    gcpTeilMikro = null;
  }

  let ablaufDatum = null;
  if (eingabe.ablaufDatum !== null && eingabe.ablaufDatum !== undefined && eingabe.ablaufDatum !== "") {
    const d = String(eingabe.ablaufDatum).trim();
    if (!datumGueltig(d)) fehler.push("ablaufDatum muss im Format YYYY-MM-DD gültig sein.");
    else ablaufDatum = d;
  }

  const entwicklungsReserveMikro = euroZuMikro(eingabe.entwicklungsReserveEuro);
  if (entwicklungsReserveMikro === undefined) {
    fehler.push("entwicklungsReserveEuro muss eine nicht-negative Zahl oder null sein.");
  }

  const reserviertAnderweitigMikro = euroZuMikro(eingabe.reserviertAnderweitigEuro);
  if (reserviertAnderweitigMikro === undefined) {
    fehler.push("reserviertAnderweitigEuro muss eine nicht-negative Zahl oder null sein.");
  }

  const projektObergrenzeMikro = euroZuMikro(eingabe.projektObergrenzeEuro);
  if (projektObergrenzeMikro === undefined) {
    fehler.push("projektObergrenzeEuro muss eine nicht-negative Zahl oder null sein.");
  }

  const automatischeAufladungAktiv =
    eingabe.automatischeAufladungAktiv === undefined ? false : Boolean(eingabe.automatischeAufladungAktiv);
  if (
    eingabe.automatischeAufladungAktiv !== undefined &&
    typeof eingabe.automatischeAufladungAktiv !== "boolean"
  ) {
    fehler.push("automatischeAufladungAktiv muss boolean sein.");
  }

  const quelle = typeof eingabe.quelle === "string" ? eingabe.quelle.trim() : "";
  if (!quelle) fehler.push("quelle ist ein Pflichtfeld (z. B. Cloud Billing Console, Kontoauszug).");
  if (quelle.length > 200) fehler.push("quelle darf höchstens 200 Zeichen haben.");

  const stichtagRoh = typeof eingabe.stichtagIso === "string" ? eingabe.stichtagIso.trim() : "";
  const stichtagMs = stichtagRoh ? Date.parse(stichtagRoh) : NaN;
  const refMs = jetztMs(jetzt);
  if (!Number.isFinite(stichtagMs)) {
    fehler.push("stichtagIso muss ein gültiger ISO-8601-Zeitstempel sein.");
  } else if (Number.isFinite(refMs) && stichtagMs > refMs + TAG_MS) {
    fehler.push("stichtagIso darf nicht mehr als 24 Stunden in der Zukunft liegen.");
  }

  const waehrung = typeof eingabe.waehrung === "string" ? eingabe.waehrung.trim().toUpperCase() : "EUR";
  if (!WAEHRUNG_RE.test(waehrung)) fehler.push("waehrung muss ein 3-stelliger ISO-Code sein.");

  const skuHinweis =
    typeof eingabe.skuAnrechenbarkeitsHinweis === "string"
      ? eingabe.skuAnrechenbarkeitsHinweis.trim().slice(0, 400)
      : null;

  if (fehler.length > 0) return { ok: false, fehler, snapshot: null };

  return {
    ok: true,
    fehler: [],
    snapshot: {
      v: GUTHABEN_VERSION,
      waehrung,
      prepaidEuro: mikroZuEuro(prepaidMikro),
      gcpGuthabenEuro: mikroZuEuro(gcpGuthabenMikro),
      gcpGuthabenAnrechenbarEuro: mikroZuEuro(gcpTeilMikro),
      anrechenbarkeitStatus,
      ablaufDatum,
      entwicklungsReserveEuro: mikroZuEuro(entwicklungsReserveMikro),
      reserviertAnderweitigEuro: mikroZuEuro(reserviertAnderweitigMikro),
      automatischeAufladungAktiv,
      quelle,
      stichtagIso: new Date(stichtagMs).toISOString(),
      projektObergrenzeEuro: mikroZuEuro(projektObergrenzeMikro),
      skuAnrechenbarkeitsHinweis: skuHinweis || null,
    },
  };
}

/**
 * Berechnet den verifizierten verfügbaren Guthabenstand ohne Doppelzählung.
 * Ungeprüftes, nicht anrechenbares oder abgelaufenes GCP-Guthaben wird strikt
 * NICHT in `verfuegbarGesichertEuro` / `verfuegbarGesichertMikro` eingerechnet.
 */
export function berechneGuthabenStatus(snapshot, { jetzt = undefined, veraltetNachTagen = DEFAULT_GUTHABEN_VERALTET_TAGE } = {}) {
  if (!snapshot) {
    return {
      konfiguriert: false,
      status: "nicht_erfasst",
      statusText: "Noch kein Guthaben-Stichtag erfasst",
      waehrung: "EUR",
      prepaidEuro: null,
      gcpGuthabenEuro: null,
      anrechenbarkeitStatus: "ungeprueft",
      gcpGuthabenAnrechenbar: false,
      anrechenbaresGcpGuthabenEuro: null,
      anrechenbaresGcpGuthabenMikro: null,
      abgelaufen: false,
      ablaufDatum: null,
      entwicklungsReserveEuro: null,
      reserviertAnderweitigEuro: null,
      automatischeAufladungAktiv: false,
      projektObergrenzeEuro: null,
      begrenztDurchProjektObergrenze: false,
      verfuegbarGesichertEuro: null,
      verfuegbarGesichertMikro: null,
      potentiellGesamtEuro: null,
      deckungUnterReserve: false,
      veraltet: false,
      alterTage: null,
      quelle: null,
      stichtagIso: null,
      warnungen: ["Noch kein betreibergepflegter Guthaben-Stichtag erfasst; keine Standardbeträge angenommen."],
      skuHinweis: "Anrechenbarkeit von GCP-Guthaben auf Gemini-/Vertex-SKUs ist ungeprüft.",
    };
  }

  const geprueft = validiereGuthabenSnapshot(snapshot, { jetzt });
  if (!geprueft.ok) {
    return {
      konfiguriert: false,
      status: "fehler",
      statusText: "Ungültiger Guthaben-Stichtag",
      fehler: geprueft.fehler,
      prepaidEuro: null,
      gcpGuthabenEuro: null,
      gcpGuthabenAnrechenbar: false,
      verfuegbarGesichertEuro: null,
      verfuegbarGesichertMikro: null,
      automatischeAufladungAktiv: false,
      warnungen: geprueft.fehler,
    };
  }

  const s = geprueft.snapshot;
  const refMs = jetztMs(jetzt);
  const stichtagMs = Date.parse(s.stichtagIso);
  const alterTage = Number.isFinite(refMs) && Number.isFinite(stichtagMs)
    ? Math.max(0, Math.round(((refMs - stichtagMs) / TAG_MS) * 100) / 100)
    : null;
  const veraltet = alterTage !== null && alterTage > veraltetNachTagen;

  let abgelaufen = false;
  if (s.ablaufDatum && Number.isFinite(refMs)) {
    const [y, m, d] = s.ablaufDatum.split("-").map(Number);
    // Gültig bis Ende des Ablauftages (23:59:59.999 UTC)
    const ablaufEndeMs = Date.UTC(y, m - 1, d, 23, 59, 59, 999);
    abgelaufen = refMs > ablaufEndeMs;
  }

  const warnungen = [];
  if (s.waehrung !== "EUR") {
    warnungen.push(`Währung ist ${s.waehrung} (keine automatische Umrechnung nach EUR).`);
  }
  if (veraltet) {
    warnungen.push(`Guthaben-Stichtag ist ${alterTage} Tage alt (älter als ${veraltetNachTagen} Tage) — bitte in Google Cloud Billing prüfen.`);
  }
  if (s.automatischeAufladungAktiv) {
    warnungen.push("Automatische Aufladung ist aktiv — Kostenrisiko beachten.");
  }
  if (s.prepaidEuro === null) {
    warnungen.push("Prepaid-Stand ist nicht angegeben; gesicherte Verfügbarkeit bleibt null.");
  }
  if (s.entwicklungsReserveEuro === null) {
    warnungen.push("Entwicklungsreserve ist nicht angegeben (für die Netto-Prüfung als 0,00 EUR angesetzt).");
  }
  if (s.reserviertAnderweitigEuro === null) {
    warnungen.push("Anderweitig reservierte Beträge sind nicht angegeben (für die Netto-Prüfung als 0,00 EUR angesetzt).");
  }

  const prepaidMikro = s.prepaidEuro !== null ? euroZuMikro(s.prepaidEuro) : null;
  const gcpMikro = s.gcpGuthabenEuro !== null ? euroZuMikro(s.gcpGuthabenEuro) : 0;
  const gcpTeilMikro = s.gcpGuthabenAnrechenbarEuro !== null ? euroZuMikro(s.gcpGuthabenAnrechenbarEuro) : 0;
  const reserveMikro = s.entwicklungsReserveEuro !== null ? euroZuMikro(s.entwicklungsReserveEuro) : 0;
  const anderweitigMikro = s.reserviertAnderweitigEuro !== null ? euroZuMikro(s.reserviertAnderweitigEuro) : 0;
  const obergrenzeMikro = s.projektObergrenzeEuro !== null ? euroZuMikro(s.projektObergrenzeEuro) : null;

  let gcpGuthabenAnrechenbar = false;
  let anrechenbaresGcpMikro = 0;
  let skuHinweis;

  if (abgelaufen) {
    gcpGuthabenAnrechenbar = false;
    anrechenbaresGcpMikro = 0;
    skuHinweis = `GCP-Guthaben ist am ${s.ablaufDatum} abgelaufen und zählt nicht als verfügbar.`;
    warnungen.push(skuHinweis);
  } else if (s.anrechenbarkeitStatus === "ungeprueft") {
    gcpGuthabenAnrechenbar = false;
    anrechenbaresGcpMikro = 0;
    skuHinweis =
      s.skuAnrechenbarkeitsHinweis ||
      "Anrechenbarkeit des GCP-Guthabens auf Gemini-/Vertex-SKUs ist ungeprüft und wird nicht in das gesicherte Guthaben eingerechnet.";
    if (gcpMikro > 0) warnungen.push(skuHinweis);
  } else if (s.anrechenbarkeitStatus === "nicht_anrechenbar") {
    gcpGuthabenAnrechenbar = false;
    anrechenbaresGcpMikro = 0;
    skuHinweis =
      s.skuAnrechenbarkeitsHinweis ||
      "GCP-Guthaben ist für die genutzten Gemini-/Vertex-SKUs nicht anrechenbar.";
  } else if (s.anrechenbarkeitStatus === "teilweise") {
    anrechenbaresGcpMikro = Math.min(gcpMikro, gcpTeilMikro);
    gcpGuthabenAnrechenbar = anrechenbaresGcpMikro > 0;
    skuHinweis =
      s.skuAnrechenbarkeitsHinweis ||
      `GCP-Guthaben ist teilweise anrechenbar (${mikroZuEuro(anrechenbaresGcpMikro)} ${s.waehrung} von ${mikroZuEuro(gcpMikro)} ${s.waehrung}).`;
  } else {
    anrechenbaresGcpMikro = gcpMikro;
    gcpGuthabenAnrechenbar = gcpMikro > 0;
    skuHinweis =
      s.skuAnrechenbarkeitsHinweis ||
      "GCP-Guthaben wurde vom Betreiber als für die genutzten SKUs anrechenbar bestätigt.";
  }

  // Keine Doppelzählung: Prepaid + bestätigtes GCP-Guthaben - Reserven, anschließend gedeckelt durch Projekt-Obergrenze.
  const abzuegeMikro = reserveMikro + anderweitigMikro;
  let rohGesichertMikro = null;
  let verfuegbarGesichertMikro = null;
  let begrenztDurchProjektObergrenze = false;
  let deckungUnterReserve = false;

  if (prepaidMikro !== null) {
    rohGesichertMikro = prepaidMikro + anrechenbaresGcpMikro - abzuegeMikro;
    if (rohGesichertMikro < 0) {
      deckungUnterReserve = true;
      warnungen.push("Gesichertes Guthaben liegt unter den angesetzten Reserven.");
      verfuegbarGesichertMikro = 0;
    } else {
      verfuegbarGesichertMikro = rohGesichertMikro;
    }
    if (obergrenzeMikro !== null && verfuegbarGesichertMikro > obergrenzeMikro) {
      verfuegbarGesichertMikro = obergrenzeMikro;
      begrenztDurchProjektObergrenze = true;
    }
  }

  // Informativ: Obergrenze inklusive noch ungeprüftem/nicht abgelaufenem GCP-Guthaben (klar getrennt!)
  const potentiellGcpMikro = s.anrechenbarkeitStatus === "teilweise" ? anrechenbaresGcpMikro : gcpMikro;
  const potentiellPoolMikro =
    prepaidMikro !== null && !abgelaufen && s.anrechenbarkeitStatus !== "nicht_anrechenbar"
      ? Math.max(0, prepaidMikro + potentiellGcpMikro - abzuegeMikro)
      : null;
  const potentiellGesamtMikro =
    potentiellPoolMikro !== null && obergrenzeMikro !== null
      ? Math.min(potentiellPoolMikro, obergrenzeMikro)
      : potentiellPoolMikro;

  return {
    konfiguriert: true,
    status: veraltet ? "veraltet" : "aktuell",
    statusText: veraltet ? "Guthaben-Stichtag veraltet" : "Guthaben-Stichtag aktuell",
    waehrung: s.waehrung,
    prepaidEuro: s.prepaidEuro,
    gcpGuthabenEuro: s.gcpGuthabenEuro,
    anrechenbarkeitStatus: s.anrechenbarkeitStatus,
    gcpGuthabenAnrechenbar,
    anrechenbaresGcpGuthabenEuro: mikroZuEuro(anrechenbaresGcpMikro),
    anrechenbaresGcpGuthabenMikro: anrechenbaresGcpMikro,
    abgelaufen,
    ablaufDatum: s.ablaufDatum,
    entwicklungsReserveEuro: s.entwicklungsReserveEuro,
    reserviertAnderweitigEuro: s.reserviertAnderweitigEuro,
    abzuegeGesamtEuro: mikroZuEuro(abzuegeMikro),
    automatischeAufladungAktiv: s.automatischeAufladungAktiv,
    projektObergrenzeEuro: s.projektObergrenzeEuro,
    begrenztDurchProjektObergrenze,
    verfuegbarGesichertEuro: mikroZuEuro(verfuegbarGesichertMikro),
    verfuegbarGesichertMikro,
    potentiellGesamtEuro: mikroZuEuro(potentiellGesamtMikro),
    deckungUnterReserve,
    veraltet,
    alterTage,
    quelle: s.quelle,
    stichtagIso: s.stichtagIso,
    warnungen,
    skuHinweis,
  };
}

/**
 * Speichert einen validierten Guthaben-Stichtag gesperrt unter `ki:kosten:guthaben`.
 */
export async function speichereGuthabenSnapshot(store, unterSperre, eingabe, optionen = {}) {
  if (!store || typeof store.setJSON !== "function") {
    throw new Error("Guthaben-Status: store.setJSON fehlt");
  }
  if (typeof unterSperre !== "function") {
    throw new Error("Guthaben-Status: unterSperre fehlt");
  }

  return unterSperre(GUTHABEN_SPERR_RAUM, async () => {
    const geprueft = validiereGuthabenSnapshot(eingabe, optionen);
    if (!geprueft.ok) {
      return { ok: false, fehler: geprueft.fehler, status: null };
    }
    await store.setJSON(GUTHABEN_SCHLUESSEL, geprueft.snapshot);
    const status = berechneGuthabenStatus(geprueft.snapshot, optionen);
    return { ok: true, fehler: [], schluessel: GUTHABEN_SCHLUESSEL, snapshot: geprueft.snapshot, status };
  });
}

/**
 * Lädt den aktuellen Guthaben-Status aus dem Store (`ki:kosten:guthaben`).
 * Fehlend → ehrlich `nicht_erfasst` (niemals fest einkodierte Beträge).
 */
export async function ladeGuthabenStatus(store, optionen = {}) {
  if (!store || typeof store.get !== "function") {
    return {
      konfiguriert: false,
      status: "fehler",
      fehler: ["store_nicht_verfuegbar"],
      prepaidEuro: null,
      gcpGuthabenEuro: null,
      gcpGuthabenAnrechenbar: false,
      verfuegbarGesichertEuro: null,
      verfuegbarGesichertMikro: null,
      automatischeAufladungAktiv: false,
    };
  }
  let roh;
  try {
    roh = await store.get(GUTHABEN_SCHLUESSEL, { type: "json" });
  } catch {
    return {
      konfiguriert: false,
      status: "fehler",
      fehler: ["lesefehler"],
      prepaidEuro: null,
      gcpGuthabenEuro: null,
      gcpGuthabenAnrechenbar: false,
      verfuegbarGesichertEuro: null,
      verfuegbarGesichertMikro: null,
      automatischeAufladungAktiv: false,
    };
  }
  if (roh === null || roh === undefined) return berechneGuthabenStatus(null, optionen);
  return berechneGuthabenStatus(roh, optionen);
}
