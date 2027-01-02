/* ==========================================================================
   W32-S3 — Verlustfreies Chunking für Altplan (55-F7A/B) & Personalimport

   Zweck:
   Verarbeitet große Tabellen (z. B. 2.500 MA × 31 Tage = 77.500 Zellen)
   vollständig und verlustfrei in strikt größenbegrenzten Paketen:
     - Jedes Paket bleibt <= CHUNK_MAX_BYTES (32.768 UTF-8-Bytes, exakt wie
       F7A_MASKIERUNG_GRENZEN.paketBytes — keine blinde Anhebung!).
     - Keine Zeile wird zwischen zwei Chunks zerschnitten; jede Zeile behält
       ihre exakte 1-basierte Quellzeilennummer und Personen-/Datumszuordnung.
     - Keine stille Zeilen- oder Zellkürzung: passt Kopf oder Einzelzeile
       nicht in maxBytes, erfolgt ein expliziter Fehler (fail closed).
     - Idempotente Wiederverarbeitung über deterministische SHA-256-Chunk-IDs
       (`idempotenzRegister`).
     - Klare, personenfreie Fehlerberichte je Chunk (`chunkFehler`).
     - Deterministischer, begrenzter Speicherverbrauch über Generator-/
       Callback-Verarbeitung (`onChunk`).

   Kein Netz, kein Dateizugriff, keine Mutation der Eingabedaten.
   ========================================================================== */
import { createHash } from "node:crypto";
import { altplanVorschau, ALTPLAN_GRENZEN } from "../intelligence/funktionen/altplan.mjs";
import { altplanZeilenAusTabelle, KOPF_SUCHE } from "../intelligence/funktionen/altplan-tabelle.mjs";
import {
  altplanTabelleMaskieren,
  f7aPaketPruefen,
  F7A_MASKIERUNG_GRENZEN,
} from "../intelligence/funktionen/altplan-maskierung.mjs";
import { sperrlisteBilden } from "../intelligence/leckpruefung.mjs";
import { norm as bezNorm } from "../bezeichnungen.mjs";
import { analysieren as personenAnalysieren, zellText, ocrNummerSchluessel } from "./personen.mjs";

export const CHUNK_SCHEMA_VERSION = 1;
export const CHUNK_MAX_BYTES = F7A_MASKIERUNG_GRENZEN.paketBytes; // 32_768 UTF-8-Bytes (unverändert!)
export const CHUNK_MAX_ZEILEN_STANDARD = ALTPLAN_GRENZEN.chunkZeilen; // 1_500

const ENCODER = new TextEncoder();
const HEX_LEER = "0".repeat(64);
const istObj = (x) => Boolean(x) && typeof x === "object" && !Array.isArray(x);
const vergleich = (s) => String(s ?? "").normalize("NFC").replace(/\u00a0/g, " ").trim().toLowerCase();
const nummerSchluessel = (s) => vergleich(s).replace(/[^a-z0-9]/g, "").replace(/^([a-z]*)0+(?=[0-9])/, "$1");
const nameVergleich = (s) => String(s ?? "").normalize("NFC").toLowerCase()
  .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
  .replace(/[\s\u00a0\-\u2010-\u2015_]+/g, " ").trim();
const namensSchluessel = (nachname, vorname) => `${nameVergleich(nachname)}|${nameVergleich(vorname)}`;
const hatZiffer = (s) => /\d/.test(vergleich(s));

/** Exakte UTF-8-Byteanzahl (multibyte-sicher, nie JS `.length`). */
export const utf8Bytes = (text) => ENCODER.encode(String(text ?? "")).byteLength;

/** Deterministische SHA-256-Prüfsumme (hex). */
export const chunkSha256 = (wert) => createHash("sha256")
  .update(typeof wert === "string" ? wert : JSON.stringify(wert))
  .digest("hex");

function berechneChunkId({ format, quelle, mandantId, kopfzeile, zeileVon, zeileBis, zeilen }) {
  return chunkSha256({
    v: CHUNK_SCHEMA_VERSION,
    format: format || "tabelle",
    quelle: quelle ?? null,
    mandantId: mandantId ?? null,
    kopfzeile,
    zeileVon,
    zeileBis,
    zeilen,
  });
}

function verpackeChunk({
  chunkIndex,
  format,
  quelle,
  mandantId,
  kopfzeile,
  zeileVon,
  zeileBis,
  zeilen,
  zellenAnzahl,
}) {
  const sha256 = chunkSha256({ kopfzeile, zeileVon, zeileBis, zeilen });
  const chunkId = berechneChunkId({ format, quelle, mandantId, kopfzeile, zeileVon, zeileBis, zeilen });
  const paket = {
    schemaVersion: CHUNK_SCHEMA_VERSION,
    chunkIndex,
    chunkId,
    format: format || "tabelle",
    ...(quelle !== null && quelle !== undefined ? { quelle } : {}),
    zeileVon,
    zeileBis,
    zeilenAnzahl: zeilen.length,
    zellenAnzahl,
    kopfzeile,
    zeilen,
    sha256,
    payloadBytes: 0,
  };
  let bytes = utf8Bytes(JSON.stringify(paket));
  while (true) {
    paket.payloadBytes = bytes;
    const neu = utf8Bytes(JSON.stringify(paket));
    if (neu === bytes) break;
    bytes = neu;
  }
  return paket;
}

function schaetzeBasisBytes({ chunkIndex, format, quelle, zeileVon, zeileBis, kopfzeile }) {
  const muster = {
    schemaVersion: CHUNK_SCHEMA_VERSION,
    chunkIndex,
    chunkId: HEX_LEER,
    format: format || "tabelle",
    ...(quelle !== null && quelle !== undefined ? { quelle } : {}),
    zeileVon,
    zeileBis,
    zeilenAnzahl: 99999,
    zellenAnzahl: 999999,
    kopfzeile,
    zeilen: [],
    sha256: HEX_LEER,
    payloadBytes: 99999,
  };
  return utf8Bytes(JSON.stringify(muster));
}

function istRegister(reg) {
  return Boolean(reg && typeof reg.has === "function" && typeof reg.add === "function");
}

function zellenInZeile(zeile) {
  return Array.isArray(zeile) ? zeile.length : 0;
}

function zeilenLeer(z) {
  return !Array.isArray(z) || z.every((c) => c === null || c === undefined || String(c).trim() === "");
}

function normalisiereGrenze(wert, standard, max) {
  if (!Number.isInteger(wert) || wert < 1) return standard;
  return max ? Math.min(wert, max) : wert;
}

/**
 * Generator: Zerlegt eine Tabelle (Kopfzeile + Datenzeilen) verlustfrei in
 * deterministische JSON-Pakete, jeweils strikt <= maxBytes (Vorgabe: 32.768 B).
 *
 * Fehlerhafte Grenzen (z. B. Kopfzeile oder Einzelzeile > maxBytes) werden
 * niemals still abgeschnitten, sondern explizit als `{ ok: false, code, ... }`
 * geliefert (fail closed).
 * @param {{ kopfzeile?: any, zeilen?: any, maxBytes?: number, maxZeilen?: number, maxZellenProChunk?: number|null, format?: string, quelle?: string|null, startZeile?: number, zeilenNummern?: number[]|null, mandantId?: string|number|null }} [opts]
 */
export function* erzeugeTabellenChunks({
  kopfzeile,
  zeilen,
  maxBytes = CHUNK_MAX_BYTES,
  maxZeilen = CHUNK_MAX_ZEILEN_STANDARD,
  maxZellenProChunk = null,
  format = "tabelle",
  quelle = null,
  startZeile = 2,
  zeilenNummern = null,
  mandantId = null,
} = {}) {
  const bytesLimit = normalisiereGrenze(maxBytes, CHUNK_MAX_BYTES, CHUNK_MAX_BYTES);
  const zeilenLimit = normalisiereGrenze(maxZeilen, CHUNK_MAX_ZEILEN_STANDARD, null);
  const zellenLimit = Number.isInteger(maxZellenProChunk) && maxZellenProChunk >= 1 ? maxZellenProChunk : null;

  if (!Array.isArray(kopfzeile) || kopfzeile.length < 1 || !Array.isArray(zeilen)) {
    yield {
      ok: false,
      code: "CHUNK_EINGABE_UNGUELTIG",
      chunkIndex: 0,
      zeileVon: startZeile,
      zeileBis: startZeile,
      meldung: "Kopfzeile oder Datenzeilen fehlen für die Paketierung.",
    };
    return;
  }

  const kopfBytes = schaetzeBasisBytes({
    chunkIndex: 0,
    format,
    quelle,
    zeileVon: startZeile + zeilen.length,
    zeileBis: startZeile + zeilen.length,
    kopfzeile,
  });
  if (kopfBytes > bytesLimit) {
    yield {
      ok: false,
      code: "CHUNK_KOPF_ZU_GROSS",
      chunkIndex: 0,
      zeileVon: 1,
      zeileBis: 1,
      payloadBytes: kopfBytes,
      maxBytes: bytesLimit,
      meldung: `Kopfzeile überschreitet die Paketgrenze von ${bytesLimit} Bytes.`,
    };
    return;
  }

  if (zeilen.length === 0) return;

  let chunkIndex = 0;
  let aktuell = [];
  let aktNrs = [];
  let aktBytes = 0;
  let aktZellen = 0;

  const flushen = () => {
    if (!aktuell.length) return null;
    const paket = verpackeChunk({
      chunkIndex,
      format,
      quelle,
      mandantId,
      kopfzeile,
      zeileVon: aktNrs[0],
      zeileBis: aktNrs[aktNrs.length - 1],
      zeilen: aktuell,
      zellenAnzahl: aktZellen,
    });
    chunkIndex += 1;
    aktuell = [];
    aktNrs = [];
    aktBytes = 0;
    aktZellen = 0;
    return paket;
  };

  const flushenUndTeilen = () => {
    const ergebnisse = [];
    if (!aktuell.length) return { ergebnisse, ueberhang: [] };
    const nrs = aktNrs;
    const ueberhang = [];
    let paket = flushen();
    while (paket.payloadBytes > bytesLimit && paket.zeilen.length > 1) {
      const entfernte = paket.zeilen.pop();
      const entfernteNr = nrs.pop();
      ueberhang.unshift([entfernte, entfernteNr]);
      paket = verpackeChunk({
        chunkIndex: paket.chunkIndex,
        format,
        quelle,
        mandantId,
        kopfzeile,
        zeileVon: nrs[0],
        zeileBis: nrs[nrs.length - 1],
        zeilen: paket.zeilen,
        zellenAnzahl: paket.zellenAnzahl - zellenInZeile(entfernte),
      });
    }
    if (paket.payloadBytes > bytesLimit) {
      ergebnisse.push({
        ok: false,
        code: "CHUNK_ZEILE_ZU_GROSS",
        chunkIndex: paket.chunkIndex,
        zeileVon: paket.zeileVon,
        zeileBis: paket.zeileBis,
        payloadBytes: paket.payloadBytes,
        maxBytes: bytesLimit,
        meldung: `Zeile ${paket.zeileVon} überschreitet allein die Paketgrenze von ${bytesLimit} Bytes.`,
      });
    } else {
      ergebnisse.push({ ok: true, chunk: paket });
    }
    return { ergebnisse, ueberhang };
  };

  const nachlauf = [];
  let i = 0;
  while (i < zeilen.length || nachlauf.length > 0 || aktuell.length > 0) {
    if (i >= zeilen.length && nachlauf.length === 0) {
      const { ergebnisse, ueberhang } = flushenUndTeilen();
      for (const e of ergebnisse) yield e;
      if (ueberhang.length > 0) nachlauf.unshift(...ueberhang);
      continue;
    }

    let z;
    let zeilenNr;
    if (nachlauf.length > 0) {
      [z, zeilenNr] = nachlauf.shift();
    } else {
      z = zeilen[i];
      zeilenNr = Array.isArray(zeilenNummern) && Number.isInteger(zeilenNummern[i])
        ? zeilenNummern[i]
        : startZeile + i;
      i += 1;
    }

    if (!Array.isArray(z)) {
      if (aktuell.length > 0) {
        const { ergebnisse, ueberhang } = flushenUndTeilen();
        for (const e of ergebnisse) yield e;
        if (ueberhang.length > 0) {
          nachlauf.unshift(...ueberhang, [z, zeilenNr]);
          continue;
        }
      }
      yield {
        ok: false,
        code: "CHUNK_ZEILE_UNGUELTIG",
        chunkIndex,
        zeileVon: zeilenNr,
        zeileBis: zeilenNr,
        meldung: `Zeile ${zeilenNr} ist kein gültiges Zellfeld.`,
      };
      chunkIndex += 1;
      continue;
    }

    const rowBytes = utf8Bytes(JSON.stringify(z));
    const rowZellen = zellenInZeile(z);
    const basisAkt = schaetzeBasisBytes({
      chunkIndex,
      format,
      quelle,
      zeileVon: aktNrs.length ? aktNrs[0] : zeilenNr,
      zeileBis: zeilenNr,
      kopfzeile,
    });

    if (basisAkt + rowBytes > bytesLimit) {
      if (aktuell.length > 0) {
        const { ergebnisse, ueberhang } = flushenUndTeilen();
        for (const e of ergebnisse) yield e;
        if (ueberhang.length > 0) {
          nachlauf.unshift(...ueberhang, [z, zeilenNr]);
          continue;
        }
      }
      const einzelBasis = schaetzeBasisBytes({
        chunkIndex,
        format,
        quelle,
        zeileVon: zeilenNr,
        zeileBis: zeilenNr,
        kopfzeile,
      });
      yield {
        ok: false,
        code: "CHUNK_ZEILE_ZU_GROSS",
        chunkIndex,
        zeileVon: zeilenNr,
        zeileBis: zeilenNr,
        payloadBytes: einzelBasis + rowBytes,
        maxBytes: bytesLimit,
        meldung: `Zeile ${zeilenNr} überschreitet allein die Paketgrenze von ${bytesLimit} Bytes.`,
      };
      chunkIndex += 1;
      continue;
    }

    const trennerBytes = aktuell.length > 0 ? 1 : 0;
    const passtBytes = basisAkt + aktBytes + trennerBytes + rowBytes <= bytesLimit;
    const passtZeilen = aktuell.length < zeilenLimit;
    const passtZellen = zellenLimit === null || aktuell.length === 0 || aktZellen + rowZellen <= zellenLimit;

    if (aktuell.length > 0 && (!passtBytes || !passtZeilen || !passtZellen)) {
      const { ergebnisse, ueberhang } = flushenUndTeilen();
      for (const e of ergebnisse) yield e;
      if (ueberhang.length > 0) {
        nachlauf.unshift(...ueberhang, [z, zeilenNr]);
        continue;
      }
    }

    aktBytes += (aktuell.length > 0 ? 1 : 0) + rowBytes;
    aktZellen += rowZellen;
    aktuell.push(z);
    aktNrs.push(zeilenNr);
  }
}

/* --------------------------------------------------------------------------
   Hilfsfunktionen für Personen-Teilmengen (55-F7A) ohne Verlust von Mehrdeutigkeit
   -------------------------------------------------------------------------- */
function bauePersonenLookup(personen) {
  const nachPnr = new Map();
  const nachName = new Map();
  const eintragen = (map, key, p) => {
    if (!key) return;
    let l = map.get(key);
    if (!l) { l = []; map.set(key, l); }
    l.push(p);
  };
  for (const p of personen) {
    if (!istObj(p)) continue;
    eintragen(nachPnr, bezNorm(p.personalnummer), p);
    const vn = bezNorm(p.vorname);
    const nn = bezNorm(p.nachname);
    if (vn && nn) {
      eintragen(nachName, `${vn} ${nn}`, p);
      eintragen(nachName, `${nn} ${vn}`, p);
    }
  }
  return { nachPnr, nachName };
}

function waehleChunkMandant(mandant, sitzungPersonId, chunkZeilen, lookup) {
  const allePersonen = Array.isArray(mandant.personen) ? mandant.personen.filter(istObj) : [];
  if (allePersonen.length <= ALTPLAN_GRENZEN.personen) {
    return { ok: true, mandant, scope: "vollstaendig" };
  }
  const ausgewaehlt = new Map();
  const merke = (p) => {
    if (p && p.id !== undefined && p.id !== null) ausgewaehlt.set(String(p.id), p);
  };
  if (sitzungPersonId !== undefined && sitzungPersonId !== null) {
    const sitzP = allePersonen.find((p) => String(p.id) === String(sitzungPersonId));
    if (sitzP) merke(sitzP);
  }
  for (const z of chunkZeilen) {
    const pnr = bezNorm(z.personalnummer);
    if (pnr) {
      for (const p of lookup.nachPnr.get(pnr) || []) merke(p);
      continue;
    }
    const name = bezNorm(z.name) || (z.vorname && z.nachname ? `${bezNorm(z.vorname)} ${bezNorm(z.nachname)}` : "");
    if (name) {
      for (const p of lookup.nachName.get(name) || []) merke(p);
    }
  }
  if (ausgewaehlt.size > ALTPLAN_GRENZEN.personen) {
    return { ok: false, code: "CHUNK_PERSONEN_LIMIT", anzahl: ausgewaehlt.size };
  }
  return {
    ok: true,
    mandant: { ...mandant, personen: [...ausgewaehlt.values()] },
    scope: "personen_chunk_scope",
  };
}

function erkenneKopfUndWochentag(tabelle, jahr) {
  const sucheEnde = Math.min(tabelle.length, KOPF_SUCHE);
  for (let i = 0; i < sucheEnde; i += 1) {
    if (!Array.isArray(tabelle[i])) continue;
    let naechsteIdx = -1;
    for (let j = i + 1; j < tabelle.length; j += 1) {
      if (!zeilenLeer(tabelle[j])) { naechsteIdx = j; break; }
    }
    const ausschnitt = naechsteIdx >= 0 ? [tabelle[i], tabelle[naechsteIdx]] : [tabelle[i]];
    const probe = altplanZeilenAusTabelle(ausschnitt, { jahr, mitKopfIdx: true });
    if (probe.status === "ok") {
      const lokalerIdx = Number.isInteger(probe.kopfIdx) ? probe.kopfIdx : 0;
      const kandidatIdx = lokalerIdx === 0 ? i : (naechsteIdx >= 0 ? naechsteIdx : i);
      if (kandidatIdx >= sucheEnde) continue;
      const transponiert = probe.aufbau === "matrix" && ausschnitt.length === 2
        && altplanZeilenAusTabelle([tabelle[kandidatIdx]], { jahr }).status !== "ok";
      const kopf = tabelle[kandidatIdx];
      let datenStart = kandidatIdx + 1;
      let wtZeile = null;
      if (probe.aufbau === "matrix" && !transponiert) {
        if (kandidatIdx > 0) {
          let vorIdx = kandidatIdx - 1;
          while (vorIdx >= 0 && zeilenLeer(tabelle[vorIdx])) vorIdx -= 1;
          if (vorIdx >= 0) {
            const wtPruef = altplanZeilenAusTabelle([tabelle[vorIdx], kopf], { jahr });
            if (wtPruef.status !== "ok" && wtPruef.grund === "wochentag_konflikt") {
              return { ok: false, code: "wochentag_konflikt" };
            }
          }
        }
        if (naechsteIdx === kandidatIdx + 1) {
          const wtUnten = altplanZeilenAusTabelle([kopf, tabelle[naechsteIdx]], { jahr });
          if (wtUnten.status !== "ok" && wtUnten.grund === "wochentag_konflikt") {
            return { ok: false, code: "wochentag_konflikt" };
          }
          const wtMuster = /^(?:mo|di|mi|do|fr|sa|so|mon|die|mit|don|fre|sam|son|montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonntag)\.?$/i;
          const wtTreffer = tabelle[naechsteIdx].filter((c) => wtMuster.test(String(c ?? "").trim())).length;
          if (wtTreffer >= 2) {
            wtZeile = tabelle[naechsteIdx];
            datenStart = naechsteIdx + 1;
          }
        }
      }
      return {
        ok: true,
        aufbau: probe.aufbau,
        kopfIdx: kandidatIdx,
        kopf,
        wtZeile,
        transponiert,
        datenStart,
      };
    }
    if (probe.grund === "jahr_fehlt" || probe.grund === "spalten_mehrdeutig" || probe.grund === "wochentag_konflikt") {
      if (naechsteIdx >= sucheEnde) {
        const allein = altplanZeilenAusTabelle([tabelle[i]], { jahr });
        const alleinNaechste = altplanZeilenAusTabelle([tabelle[naechsteIdx]], { jahr });
        if (allein.grund !== probe.grund && alleinNaechste.grund === probe.grund) continue;
      }
      return { ok: false, code: probe.grund };
    }
  }
  return { ok: false, code: "kopf" };
}

function zaehleDienstSpalten(kopf, aufbau, jahr) {
  if (aufbau !== "matrix") return 1;
  const probe = altplanZeilenAusTabelle([kopf, Array(kopf.length).fill("F")], { jahr });
  if (probe.status === "ok" && probe.zeilen.length > 0) return probe.zeilen.length;
  return Math.max(1, kopf.length - 1);
}

/**
 * 55-F7A: Verlustfreies Chunking einer Altplan-Tabelle (z. B. 2.500 MA × 31 Tage = 77.500 Zellen).
 *
 * - Jedes Datenpaket bleibt strikt <= CHUNK_MAX_BYTES (32.768 UTF-8-Bytes).
 * - Jeder Chunk hält <= ALTPLAN_GRENZEN.zeilen (1.500) Dienstzeilen, sodass
 *   `altplanTabelleMaskieren`, `altplanZeilenAusTabelle` und `altplanVorschau`
 *   unverändert mit ihren bestehenden harten Schutzgrenzen laufen.
 * - Globale Duplikaterkennung (`personId|datum`) über Chunkgrenzen hinweg.
 * - Personenfreie Fehlerberichte je Chunk (`chunkFehler`).
 * - Idempotenz über optionales `idempotenzRegister` (`Set` / `{ has, add }`).
 * @param {{ tabelle?: any, mandant?: any, sitzung?: any, heute?: any, jahr?: number|null, sperrliste?: any, maxBytes?: number, maxZeilen?: number, idempotenzRegister?: any, beiFehler?: string, onChunk?: any, sammleDetails?: boolean, format?: string, quelle?: string|null }} [opts]
 */
export async function altplanTabelleInChunksVerarbeiten({
  tabelle,
  mandant,
  sitzung,
  heute,
  jahr = null,
  sperrliste = null,
  maxBytes = CHUNK_MAX_BYTES,
  maxZeilen = CHUNK_MAX_ZEILEN_STANDARD,
  idempotenzRegister = null,
  beiFehler = "sammeln",
  onChunk = null,
  sammleDetails = false,
  format = "tabelle",
  quelle = null,
} = {}) {
  const bytesLimit = normalisiereGrenze(maxBytes, CHUNK_MAX_BYTES, CHUNK_MAX_BYTES);
  const zeilenLimit = normalisiereGrenze(maxZeilen, CHUNK_MAX_ZEILEN_STANDARD, ALTPLAN_GRENZEN.chunkZeilen);
  const chunkBerichte = [];
  const chunkFehler = [];
  const details = sammleDetails ? [] : null;
  const konflikte = [];
  const uebersprungen = [];
  const gesehenKonflikte = new Set();
  const gesehenPersonDatum = new Map();
  const seenTransDaten = new Set();
  const hinweise = [];
  const hinweiseKeys = new Set();
  const merkeHinweis = (h) => {
    const k = JSON.stringify(h);
    if (!hinweiseKeys.has(k) && hinweise.length < ALTPLAN_GRENZEN.bericht) {
      hinweiseKeys.add(k);
      hinweise.push(h);
    }
  };

  if (!Array.isArray(tabelle) || tabelle.length < 1) {
    chunkFehler.push({ chunkIndex: 0, chunkId: null, zeileVon: 1, zeileBis: 1, code: "leer", meldung: "Keine Tabellenzeilen übergeben." });
    return {
      ok: false,
      aufbau: null,
      chunksGesamt: 0,
      chunksVerarbeitet: 0,
      chunksUebersprungen: 0,
      chunksFehlerhaft: 1,
      maxPayloadBytes: 0,
      maxMaskiertPaketBytes: 0,
      schichtPruefungScope: "nicht_ausgefuehrt",
      vollstaendigkeit: { verarbeitet: 0, gesamt: 0, komplett: false, abgeschnitten: false },
      zahlen: { gesamt: 0, zugeordnet: 0, abwesenheit: 0, unbekanntKuerzel: 0, mehrdeutigKuerzel: 0, unbekanntePerson: 0, mehrdeutigePerson: 0, doppelt: 0, crossChunkDoppelt: 0 },
      unterschiedZaehler: { gleich: 0, neu: 0, geaendert: 0, entfaellt: 0, nicht_vergleichbar: 0 },
      einstufungZaehler: { sicher: 0, bittePruefen: 0, nichtErkannt: 0 },
      konflikte,
      uebersprungen,
      chunkBerichte,
      chunkFehler,
      hinweise,
      ...(sammleDetails ? { details } : {}),
      ergebnisHash: chunkSha256({ fehler: chunkFehler }),
    };
  }

  const kopfInfo = erkenneKopfUndWochentag(tabelle, jahr);
  if (!kopfInfo.ok) {
    chunkFehler.push({ chunkIndex: 0, chunkId: null, zeileVon: 1, zeileBis: Math.min(tabelle.length, KOPF_SUCHE), code: kopfInfo.code, meldung: `Kopfzeile konnte nicht eindeutig erkannt werden (${kopfInfo.code}).` });
    return {
      ok: false,
      aufbau: null,
      chunksGesamt: 0,
      chunksVerarbeitet: 0,
      chunksUebersprungen: 0,
      chunksFehlerhaft: 1,
      maxPayloadBytes: 0,
      maxMaskiertPaketBytes: 0,
      schichtPruefungScope: "nicht_ausgefuehrt",
      vollstaendigkeit: { verarbeitet: 0, gesamt: 0, komplett: false, abgeschnitten: false },
      zahlen: { gesamt: 0, zugeordnet: 0, abwesenheit: 0, unbekanntKuerzel: 0, mehrdeutigKuerzel: 0, unbekanntePerson: 0, mehrdeutigePerson: 0, doppelt: 0, crossChunkDoppelt: 0 },
      unterschiedZaehler: { gleich: 0, neu: 0, geaendert: 0, entfaellt: 0, nicht_vergleichbar: 0 },
      einstufungZaehler: { sicher: 0, bittePruefen: 0, nichtErkannt: 0 },
      konflikte,
      uebersprungen,
      chunkBerichte,
      chunkFehler,
      hinweise,
      ...(sammleDetails ? { details } : {}),
      ergebnisHash: chunkSha256({ fehler: chunkFehler }),
    };
  }

  const { aufbau, kopf, wtZeile, transponiert, datenStart } = kopfInfo;
  if (kopf.length > F7A_MASKIERUNG_GRENZEN.spalten) {
    chunkFehler.push({
      chunkIndex: 0,
      chunkId: null,
      zeileVon: kopfInfo.kopfIdx + 1,
      zeileBis: kopfInfo.kopfIdx + 1,
      code: "CHUNK_SPALTEN_LIMIT",
      meldung: `Tabellenbreite überschreitet ${F7A_MASKIERUNG_GRENZEN.spalten} Spalten.`,
    });
    return {
      ok: false,
      aufbau,
      chunksGesamt: 0,
      chunksVerarbeitet: 0,
      chunksUebersprungen: 0,
      chunksFehlerhaft: 1,
      maxPayloadBytes: 0,
      maxMaskiertPaketBytes: 0,
      schichtPruefungScope: "nicht_ausgefuehrt",
      vollstaendigkeit: { verarbeitet: 0, gesamt: 0, komplett: false, abgeschnitten: false },
      zahlen: { gesamt: 0, zugeordnet: 0, abwesenheit: 0, unbekanntKuerzel: 0, mehrdeutigKuerzel: 0, unbekanntePerson: 0, mehrdeutigePerson: 0, doppelt: 0, crossChunkDoppelt: 0 },
      unterschiedZaehler: { gleich: 0, neu: 0, geaendert: 0, entfaellt: 0, nicht_vergleichbar: 0 },
      einstufungZaehler: { sicher: 0, bittePruefen: 0, nichtErkannt: 0 },
      konflikte,
      uebersprungen,
      chunkBerichte,
      chunkFehler,
      hinweise,
      ...(sammleDetails ? { details } : {}),
      ergebnisHash: chunkSha256({ fehler: chunkFehler }),
    };
  }

  const dienstSpaltenJeZeile = zaehleDienstSpalten(kopf, aufbau, jahr);
  const chunkZeilenEff = aufbau === "matrix"
    ? Math.max(1, Math.min(zeilenLimit, Math.floor(ALTPLAN_GRENZEN.zeilen / dienstSpaltenJeZeile)))
    : Math.min(zeilenLimit, ALTPLAN_GRENZEN.zeilen);
  const datenZeilen = tabelle.slice(datenStart);
  const lookup = bauePersonenLookup(Array.isArray(mandant?.personen) ? mandant.personen : []);
  const effSperrliste = sperrliste || (istObj(mandant) ? sperrlisteBilden(mandant, { raum: sitzung?.bestand || "chunk" }) : null);
  const register = istRegister(idempotenzRegister) ? idempotenzRegister : null;

  let chunksGesamt = 0;
  let chunksVerarbeitet = 0;
  let chunksUebersprungen = 0;
  let chunksFehlerhaft = 0;
  let maxPayloadBytes = 0;
  let maxMaskiertPaketBytes = 0;
  let gesamtDatenZellen = 0;
  let gesamtDienstZellen = 0;
  let verarbeiteteDienstZellen = 0;
  let schichtPruefungScope = Array.isArray(mandant?.personen) && mandant.personen.length <= ALTPLAN_GRENZEN.personen
    ? "vollstaendig"
    : "personen_chunk_scope";

  const zahlen = {
    gesamt: 0, zugeordnet: 0, abwesenheit: 0, unbekanntKuerzel: 0, mehrdeutigKuerzel: 0,
    unbekanntePerson: 0, mehrdeutigePerson: 0, doppelt: 0, crossChunkDoppelt: 0,
  };
  const unterschiedZaehler = { gleich: 0, neu: 0, geaendert: 0, entfaellt: 0, nicht_vergleichbar: 0 };
  const einstufungZaehler = { sicher: 0, bittePruefen: 0, nichtErkannt: 0 };
  const hashFort = createHash("sha256");

  const gen = erzeugeTabellenChunks({
    kopfzeile: kopf,
    zeilen: datenZeilen,
    maxBytes: bytesLimit,
    maxZeilen: chunkZeilenEff,
    format,
    quelle,
    startZeile: datenStart + 1,
    mandantId: mandant?.id ?? null,
  });

  for (const schritt of gen) {
    chunksGesamt += 1;
    if (!schritt.ok) {
      chunksFehlerhaft += 1;
      const err = {
        chunkIndex: schritt.chunkIndex,
        chunkId: null,
        zeileVon: schritt.zeileVon,
        zeileBis: schritt.zeileBis,
        zeilenAnzahl: 0,
        zellenAnzahl: 0,
        code: schritt.code,
        meldung: schritt.meldung,
      };
      chunkFehler.push(err);
      chunkBerichte.push({ ...err, ok: false, bereitsImportiert: false });
      if (beiFehler === "abbrechen") break;
      continue;
    }

    const chunk = schritt.chunk;
    if (chunk.payloadBytes > maxPayloadBytes) maxPayloadBytes = chunk.payloadBytes;
    gesamtDatenZellen += chunk.zellenAnzahl;

    if (register && register.has(chunk.chunkId)) {
      chunksUebersprungen += 1;
      const bericht = {
        chunkIndex: chunk.chunkIndex,
        chunkId: chunk.chunkId,
        zeileVon: chunk.zeileVon,
        zeileBis: chunk.zeileBis,
        zeilenAnzahl: chunk.zeilenAnzahl,
        zellenAnzahl: chunk.zellenAnzahl,
        payloadBytes: chunk.payloadBytes,
        maskiertPaketBytes: 0,
        dienstZellen: 0,
        ok: true,
        bereitsImportiert: true,
      };
      chunkBerichte.push(bericht);
      hashFort.update(`skip:${chunk.chunkId}\n`);
      if (typeof onChunk === "function") await onChunk(bericht, null);
      continue;
    }

    const teilTabelle = wtZeile ? [kopf, wtZeile, ...chunk.zeilen] : [kopf, ...chunk.zeilen];
    const maskiert = altplanTabelleMaskieren({ tabelle: teilTabelle, sperrliste: effSperrliste, jahr, proben: 0 });
    if (!maskiert.ok) {
      chunksFehlerhaft += 1;
      const err = {
        chunkIndex: chunk.chunkIndex,
        chunkId: chunk.chunkId,
        zeileVon: chunk.zeileVon,
        zeileBis: chunk.zeileBis,
        zeilenAnzahl: chunk.zeilenAnzahl,
        zellenAnzahl: chunk.zellenAnzahl,
        code: maskiert.code || "KI_LECK",
        meldung: `Maskierungsprüfung für Chunk ${chunk.chunkIndex} fehlgeschlagen (${maskiert.code || "KI_LECK"}).`,
      };
      chunkFehler.push(err);
      chunkBerichte.push({ ...err, ok: false, bereitsImportiert: false, payloadBytes: chunk.payloadBytes });
      if (beiFehler === "abbrechen") break;
      continue;
    }
    const maskJson = JSON.stringify(maskiert.paket);
    const maskBytes = utf8Bytes(maskJson);
    if (maskBytes > maxMaskiertPaketBytes) maxMaskiertPaketBytes = maskBytes;
    if (maskBytes > bytesLimit || !f7aPaketPruefen(maskJson)) {
      chunksFehlerhaft += 1;
      const err = {
        chunkIndex: chunk.chunkIndex,
        chunkId: chunk.chunkId,
        zeileVon: chunk.zeileVon,
        zeileBis: chunk.zeileBis,
        zeilenAnzahl: chunk.zeilenAnzahl,
        zellenAnzahl: chunk.zellenAnzahl,
        code: maskBytes > bytesLimit ? "KI_GROESSE" : "KI_LECK",
        meldung: `Maskiertes Paket für Chunk ${chunk.chunkIndex} überschreitet Grenze oder besteht Gegenprobe nicht.`,
      };
      chunkFehler.push(err);
      chunkBerichte.push({ ...err, ok: false, bereitsImportiert: false, payloadBytes: chunk.payloadBytes });
      if (beiFehler === "abbrechen") break;
      continue;
    }

    const parsed = altplanZeilenAusTabelle(teilTabelle, { jahr });
    if (parsed.status !== "ok") {
      chunksFehlerhaft += 1;
      const err = {
        chunkIndex: chunk.chunkIndex,
        chunkId: chunk.chunkId,
        zeileVon: chunk.zeileVon,
        zeileBis: chunk.zeileBis,
        zeilenAnzahl: chunk.zeilenAnzahl,
        zellenAnzahl: chunk.zellenAnzahl,
        code: parsed.grund || "nicht_erkannt",
        meldung: `Tabellenprüfung für Chunk ${chunk.chunkIndex} fehlgeschlagen (${parsed.grund || "nicht_erkannt"}).`,
      };
      chunkFehler.push(err);
      chunkBerichte.push({ ...err, ok: false, bereitsImportiert: false, payloadBytes: chunk.payloadBytes });
      if (beiFehler === "abbrechen") break;
      continue;
    }

    if (transponiert) {
      let dupDatum = false;
      const chunkDaten = new Set();
      for (const zl of parsed.zeilen) {
        if (!zl.datum) continue;
        if (seenTransDaten.has(zl.datum)) { dupDatum = true; break; }
        chunkDaten.add(zl.datum);
      }
      if (dupDatum) {
        chunksFehlerhaft += 1;
        const err = {
          chunkIndex: chunk.chunkIndex,
          chunkId: chunk.chunkId,
          zeileVon: chunk.zeileVon,
          zeileBis: chunk.zeileBis,
          zeilenAnzahl: chunk.zeilenAnzahl,
          zellenAnzahl: chunk.zellenAnzahl,
          code: "spalten_mehrdeutig",
          meldung: `Doppeltes Datum über Chunkgrenze in Chunk ${chunk.chunkIndex}.`,
        };
        chunkFehler.push(err);
        chunkBerichte.push({ ...err, ok: false, bereitsImportiert: false, payloadBytes: chunk.payloadBytes });
        if (beiFehler === "abbrechen") break;
        continue;
      }
      for (const d of chunkDaten) seenTransDaten.add(d);
    }

    for (const h of parsed.hinweise || []) merkeHinweis(h);
    const lokalOffset = wtZeile ? 2 : 1;
    const herkunftRebased = parsed.herkunft.map((h) => ({
      ...h,
      zeile: chunk.zeileVon + (h.zeile - (lokalOffset + 1)),
    }));
    for (const u of parsed.uebersprungen || []) {
      if (uebersprungen.length < ALTPLAN_GRENZEN.bericht) {
        uebersprungen.push({ ...u, zeile: chunk.zeileVon + (u.zeile - (lokalOffset + 1)) });
      }
    }

    if (parsed.zeilen.length === 0) {
      chunksVerarbeitet += 1;
      if (register) register.add(chunk.chunkId);
      const bericht = {
        chunkIndex: chunk.chunkIndex,
        chunkId: chunk.chunkId,
        zeileVon: chunk.zeileVon,
        zeileBis: chunk.zeileBis,
        zeilenAnzahl: chunk.zeilenAnzahl,
        zellenAnzahl: chunk.zellenAnzahl,
        payloadBytes: chunk.payloadBytes,
        maskiertPaketBytes: maskBytes,
        dienstZellen: 0,
        ok: true,
        bereitsImportiert: false,
      };
      chunkBerichte.push(bericht);
      hashFort.update(`empty:${chunk.chunkId}\n`);
      if (typeof onChunk === "function") await onChunk(bericht, null);
      continue;
    }

    const mandantAuswahl = waehleChunkMandant(mandant, sitzung?.person, parsed.zeilen, lookup);
    if (!mandantAuswahl.ok) {
      chunksFehlerhaft += 1;
      const err = {
        chunkIndex: chunk.chunkIndex,
        chunkId: chunk.chunkId,
        zeileVon: chunk.zeileVon,
        zeileBis: chunk.zeileBis,
        zeilenAnzahl: chunk.zeilenAnzahl,
        zellenAnzahl: chunk.zellenAnzahl,
        code: mandantAuswahl.code,
        meldung: `Chunk ${chunk.chunkIndex} überschreitet die Personengrenze (${ALTPLAN_GRENZEN.personen}).`,
      };
      chunkFehler.push(err);
      chunkBerichte.push({ ...err, ok: false, bereitsImportiert: false, payloadBytes: chunk.payloadBytes });
      if (beiFehler === "abbrechen") break;
      continue;
    }
    if (mandantAuswahl.scope === "personen_chunk_scope") schichtPruefungScope = "personen_chunk_scope";

    let vorschau;
    try {
      vorschau = await altplanVorschau({
        sitzung,
        anfrage: { zeilen: parsed.zeilen },
        heute,
        ladeBestand: async () => ({ mandanten: [mandantAuswahl.mandant] }),
        schalter: { prozess: () => "an", laufzeit: () => "an" },
        funktionenFreigegeben: ["F7A"],
      });
    } catch (e) {
      chunksFehlerhaft += 1;
      const code = e && typeof e.code === "string" ? e.code : "CHUNK_FEHLER";
      const err = {
        chunkIndex: chunk.chunkIndex,
        chunkId: chunk.chunkId,
        zeileVon: chunk.zeileVon,
        zeileBis: chunk.zeileBis,
        zeilenAnzahl: chunk.zeilenAnzahl,
        zellenAnzahl: chunk.zellenAnzahl,
        code,
        meldung: `Vorschau für Chunk ${chunk.chunkIndex} fehlgeschlagen (${code}).`,
      };
      chunkFehler.push(err);
      chunkBerichte.push({ ...err, ok: false, bereitsImportiert: false, payloadBytes: chunk.payloadBytes });
      if (beiFehler === "abbrechen") break;
      continue;
    }

    gesamtDienstZellen += vorschau.vollstaendigkeit.gesamt;
    verarbeiteteDienstZellen += vorschau.vollstaendigkeit.verarbeitet;
    for (const k of ["gesamt", "zugeordnet", "abwesenheit", "unbekanntKuerzel", "mehrdeutigKuerzel", "unbekanntePerson", "mehrdeutigePerson", "doppelt"]) {
      zahlen[k] += vorschau.zahlen[k] || 0;
    }
    for (const k of ["gleich", "neu", "geaendert", "entfaellt", "nicht_vergleichbar"]) {
      unterschiedZaehler[k] += vorschau.unterschied.summe[k] || 0;
    }
    einstufungZaehler.sicher += vorschau.einstufung.sicher.length;
    einstufungZaehler.bittePruefen += vorschau.einstufung.bittePruefen.length;
    einstufungZaehler.nichtErkannt += vorschau.einstufung.nichtErkannt.length;

    const mehrfachImChunk = new Set(vorschau.nichtZugeordnet?.zeilenMehrfachschicht || []);
    const chunkDetails = [];
    for (const d of vorschau.unterschied.zeilen) {
      const h = herkunftRebased[d.zeile - 1] || { zeile: chunk.zeileVon };
      const key = `${d.personId}|${d.datum}`;
      const vorher = gesehenPersonDatum.get(key);
      if (vorher !== undefined && vorher !== chunk.chunkIndex) {
        zahlen.crossChunkDoppelt += 1;
        const cKey = `cross_dup|${chunk.chunkIndex}|${h.zeile}|${d.datum}`;
        if (!gesehenKonflikte.has(cKey) && konflikte.length < ALTPLAN_GRENZEN.bericht) {
          gesehenKonflikte.add(cKey);
          konflikte.push({ art: "doppelt_chunk", datum: d.datum, personId: d.personId, ref: `chunk:${vorher}->${chunk.chunkIndex}`, schwere: "danger" });
        }
      } else if (vorher === undefined && !mehrfachImChunk.has(d.zeile)) {
        gesehenPersonDatum.set(key, chunk.chunkIndex);
      }
      if (sammleDetails || typeof onChunk === "function") {
        const eintrag = {
          chunkIndex: chunk.chunkIndex,
          zeile: h.zeile,
          ...(h.spalte !== undefined ? { spalte: h.spalte } : {}),
          personId: d.personId,
          datum: d.datum,
          status: d.status,
          vorschlag: d.vorschlag,
        };
        if (sammleDetails) details.push(eintrag);
        if (typeof onChunk === "function") chunkDetails.push(eintrag);
      }
    }

    for (const k of vorschau.konflikte || []) {
      const sig = `${k.art}|${k.datum}|${k.personId ?? ""}|${k.ref ?? ""}`;
      if (!gesehenKonflikte.has(sig) && konflikte.length < ALTPLAN_GRENZEN.bericht) {
        gesehenKonflikte.add(sig);
        konflikte.push(k);
      }
    }

    if (vorschau.vollstaendigkeit.abgeschnitten || !vorschau.vollstaendigkeit.komplett) {
      chunksFehlerhaft += 1;
      chunkFehler.push({
        chunkIndex: chunk.chunkIndex,
        chunkId: chunk.chunkId,
        zeileVon: chunk.zeileVon,
        zeileBis: chunk.zeileBis,
        zeilenAnzahl: chunk.zeilenAnzahl,
        zellenAnzahl: chunk.zellenAnzahl,
        code: "CHUNK_UNVOLLSTAENDIG",
        meldung: `Chunk ${chunk.chunkIndex} wurde nicht vollständig verarbeitet.`,
      });
    } else {
      chunksVerarbeitet += 1;
      if (register) register.add(chunk.chunkId);
    }

    const bericht = {
      chunkIndex: chunk.chunkIndex,
      chunkId: chunk.chunkId,
      zeileVon: chunk.zeileVon,
      zeileBis: chunk.zeileBis,
      zeilenAnzahl: chunk.zeilenAnzahl,
      zellenAnzahl: chunk.zellenAnzahl,
      payloadBytes: chunk.payloadBytes,
      maskiertPaketBytes: maskBytes,
      dienstZellen: vorschau.vollstaendigkeit.verarbeitet,
      ok: vorschau.vollstaendigkeit.komplett,
      bereitsImportiert: false,
    };
    chunkBerichte.push(bericht);
    hashFort.update(`${chunk.chunkId}:${vorschau.vollstaendigkeit.verarbeitet}\n`);
    if (typeof onChunk === "function") await onChunk(bericht, chunkDetails);
  }

  if (schichtPruefungScope === "personen_chunk_scope") {
    merkeHinweis({
      code: "SCHICHTPRUEFUNG_CHUNK_SCOPE",
      hinweis: "Mandant hat > 2.000 Personen: Personenregeln (Ruhezeit, Folge, Doppelbelegung) wurden vollständig geprüft; übergreifende Schicht-/Quotenregeln liefen je Chunk.",
    });
  }

  const ok = chunksFehlerhaft === 0 && (chunksVerarbeitet + chunksUebersprungen) === chunksGesamt && chunksGesamt > 0;
  return {
    ok,
    aufbau,
    chunksGesamt,
    chunksVerarbeitet,
    chunksUebersprungen,
    chunksFehlerhaft,
    maxPayloadBytes,
    maxMaskiertPaketBytes,
    schichtPruefungScope,
    gesamtDatenZellen,
    vollstaendigkeit: {
      verarbeitet: verarbeiteteDienstZellen,
      gesamt: gesamtDienstZellen,
      komplett: ok && verarbeiteteDienstZellen === gesamtDienstZellen,
      abgeschnitten: false,
    },
    zahlen,
    unterschiedZaehler,
    einstufungZaehler,
    konflikte,
    uebersprungen,
    chunkBerichte,
    chunkFehler,
    hinweise,
    ...(sammleDetails ? { details } : {}),
    ergebnisHash: hashFort.digest("hex"),
  };
}

/**
 * Personalimport: Verlustfreies Chunking über `erzeugeTabellenChunks` +
 * `personen.mjs#analysieren` mit globaler dateiinterner Dublettenprüfung
 * über Chunkgrenzen hinweg, exakten 1-basierten Datensatznummern, Idempotenz
 * und personenfreien Fehlerberichten je Chunk.
 * @param {{ mandant?: any, kopfzeile?: any, zeilen?: any, heute?: any, zuordnung?: any, maxBytes?: number, maxZeilen?: number, idempotenzRegister?: any, beiFehler?: string, onChunk?: any }} [opts]
 */
export function personalImportInChunks({
  mandant,
  kopfzeile,
  zeilen,
  heute,
  zuordnung = undefined,
  maxBytes = CHUNK_MAX_BYTES,
  maxZeilen = CHUNK_MAX_ZEILEN_STANDARD,
  idempotenzRegister = null,
  beiFehler = "sammeln",
  onChunk = null,
} = {}) {
  const bytesLimit = normalisiereGrenze(maxBytes, CHUNK_MAX_BYTES, CHUNK_MAX_BYTES);
  const zeilenLimit = normalisiereGrenze(maxZeilen, CHUNK_MAX_ZEILEN_STANDARD, null);
  const register = istRegister(idempotenzRegister) ? idempotenzRegister : null;

  const chunkBerichte = [];
  const chunkFehler = [];
  const datensaetze = [];
  let chunksGesamt = 0;
  let chunksVerarbeitet = 0;
  let chunksUebersprungen = 0;
  let chunksFehlerhaft = 0;
  let maxPayloadBytes = 0;
  let gesamtZellen = 0;
  const hashFort = createHash("sha256");

  const gen = erzeugeTabellenChunks({
    kopfzeile,
    zeilen,
    maxBytes: bytesLimit,
    maxZeilen: zeilenLimit,
    format: "personal",
    startZeile: 2,
    mandantId: mandant?.id ?? null,
  });

  for (const schritt of gen) {
    chunksGesamt += 1;
    if (!schritt.ok) {
      chunksFehlerhaft += 1;
      const err = {
        chunkIndex: schritt.chunkIndex,
        chunkId: null,
        zeileVon: schritt.zeileVon,
        zeileBis: schritt.zeileBis,
        zeilenAnzahl: 0,
        zellenAnzahl: 0,
        code: schritt.code,
        meldung: schritt.meldung,
      };
      chunkFehler.push(err);
      chunkBerichte.push({ ...err, ok: false, bereitsImportiert: false });
      if (beiFehler === "abbrechen") break;
      continue;
    }

    const chunk = schritt.chunk;
    if (chunk.payloadBytes > maxPayloadBytes) maxPayloadBytes = chunk.payloadBytes;
    gesamtZellen += chunk.zellenAnzahl;

    if (register && register.has(chunk.chunkId)) {
      chunksUebersprungen += 1;
      const bericht = {
        chunkIndex: chunk.chunkIndex,
        chunkId: chunk.chunkId,
        zeileVon: chunk.zeileVon,
        zeileBis: chunk.zeileBis,
        zeilenAnzahl: chunk.zeilenAnzahl,
        zellenAnzahl: chunk.zellenAnzahl,
        payloadBytes: chunk.payloadBytes,
        ok: true,
        bereitsImportiert: true,
      };
      chunkBerichte.push(bericht);
      hashFort.update(`skip:${chunk.chunkId}\n`);
      if (typeof onChunk === "function") onChunk(bericht, []);
      continue;
    }

    const ana = personenAnalysieren({
      mandant,
      zeilen: [kopfzeile, ...chunk.zeilen],
      zuordnung,
      heute,
    });
    if (!ana.ok) {
      chunksFehlerhaft += 1;
      const err = {
        chunkIndex: chunk.chunkIndex,
        chunkId: chunk.chunkId,
        zeileVon: chunk.zeileVon,
        zeileBis: chunk.zeileBis,
        zeilenAnzahl: chunk.zeilenAnzahl,
        zellenAnzahl: chunk.zellenAnzahl,
        code: ana.code || "ANALYSE_FEHLER",
        meldung: `Personalimport-Chunk ${chunk.chunkIndex} fehlgeschlagen (${ana.code || "ANALYSE_FEHLER"}).`,
      };
      chunkFehler.push(err);
      chunkBerichte.push({ ...err, ok: false, bereitsImportiert: false, payloadBytes: chunk.payloadBytes });
      if (beiFehler === "abbrechen") break;
      continue;
    }

    if (ana.fehlendePflicht && ana.fehlendePflicht.length > 0) {
      chunksFehlerhaft += 1;
      const err = {
        chunkIndex: chunk.chunkIndex,
        chunkId: chunk.chunkId,
        zeileVon: chunk.zeileVon,
        zeileBis: chunk.zeileBis,
        zeilenAnzahl: chunk.zeilenAnzahl,
        zellenAnzahl: chunk.zellenAnzahl,
        code: "PFLICHTSPALTE_FEHLT",
        meldung: `Pflichtspalten fehlen in Chunk ${chunk.chunkIndex}.`,
      };
      chunkFehler.push(err);
      chunkBerichte.push({ ...err, ok: false, bereitsImportiert: false, payloadBytes: chunk.payloadBytes });
      if (beiFehler === "abbrechen") break;
      continue;
    }

    const basisNr = chunk.zeileVon - 2;
    const chunkSatz = ana.datensaetze.map((d) => ({
      ...d,
      datensatz: basisNr + d.datensatz,
      chunkIndex: chunk.chunkIndex,
      ...(d.dublette && Number.isInteger(d.dublette.datensatz)
        ? { dublette: { ...d.dublette, datensatz: basisNr + d.dublette.datensatz } }
        : {}),
    }));
    for (const d of chunkSatz) datensaetze.push(d);

    chunksVerarbeitet += 1;
    if (register) register.add(chunk.chunkId);
    const bericht = {
      chunkIndex: chunk.chunkIndex,
      chunkId: chunk.chunkId,
      zeileVon: chunk.zeileVon,
      zeileBis: chunk.zeileBis,
      zeilenAnzahl: chunk.zeilenAnzahl,
      zellenAnzahl: chunk.zellenAnzahl,
      payloadBytes: chunk.payloadBytes,
      ok: true,
      bereitsImportiert: false,
    };
    chunkBerichte.push(bericht);
    hashFort.update(`${chunk.chunkId}:${chunkSatz.length}\n`);
    if (typeof onChunk === "function") onChunk(bericht, chunkSatz);
  }

  /* Globale dateiinterne Dublettenprüfung über alle Chunkgrenzen hinweg. */
  const nummernInDatei = new Map();
  const ocrInDatei = new Map();
  const namenInDatei = new Map();
  const byNr = new Map();
  for (const d of datensaetze) {
    byNr.set(d.datensatz, d);
    const nrSchl = nummerSchluessel(d.werte?.personalnummer);
    const nrOcr = ocrNummerSchluessel(d.werte?.personalnummer);
    const nameNorm = d.werte?.nachname && d.werte?.vorname ? namensSchluessel(d.werte.nachname, d.werte.vorname) : "";
    if (nrSchl) {
      let l = nummernInDatei.get(nrSchl);
      if (!l) { l = []; nummernInDatei.set(nrSchl, l); }
      l.push(d.datensatz);
    }
    if (nrOcr) {
      let l = ocrInDatei.get(nrOcr);
      if (!l) { l = []; ocrInDatei.set(nrOcr, l); }
      l.push(d.datensatz);
    }
    if (nameNorm) {
      let l = namenInDatei.get(nameNorm);
      if (!l) { l = []; namenInDatei.set(nameNorm, l); }
      l.push(d.datensatz);
    }
  }
  for (const d of datensaetze) {
    if (d.fehler.length) continue;
    const nrSchl = nummerSchluessel(d.werte?.personalnummer);
    const nrOcr = ocrNummerSchluessel(d.werte?.personalnummer);
    const nameNorm = d.werte?.nachname && d.werte?.vorname ? namensSchluessel(d.werte.nachname, d.werte.vorname) : "";
    const gleicheNr = nrSchl ? (nummernInDatei.get(nrSchl) || []).filter((x) => x !== d.datensatz) : [];
    const ocrInD = nrOcr
      ? (ocrInDatei.get(nrOcr) || []).filter((x) => x !== d.datensatz && !gleicheNr.includes(x) && (hatZiffer(d.werte?.personalnummer) || hatZiffer(byNr.get(x)?.werte?.personalnummer)))
      : [];
    const gleicherName = nameNorm ? (namenInDatei.get(nameNorm) || []).filter((x) => x !== d.datensatz) : [];
    if (gleicheNr.length) {
      d.dublette = { art: "personalnummer-datei", datensatz: gleicheNr[0] };
      d.erlaubt = ["ueberspringen", "klaeren"];
      d.vorgabe = "klaeren";
    } else if (ocrInD.length && (!d.dublette || d.dublette.art === "name" || d.dublette.art === "name-datei")) {
      d.dublette = { art: "personalnummer-ocr", datensatz: ocrInD[0] };
      d.erlaubt = ["ueberspringen", "klaeren"];
      d.vorgabe = "klaeren";
    } else if (gleicherName.length && !d.dublette) {
      d.dublette = { art: "name-datei", datensatz: gleicherName[0] };
      d.erlaubt = ["neu", "ueberspringen", "klaeren"];
      d.vorgabe = "klaeren";
    }
  }

  const ok = chunksFehlerhaft === 0 && (chunksVerarbeitet + chunksUebersprungen) === chunksGesamt && chunksGesamt > 0;
  return {
    ok,
    komplett: ok,
    chunksGesamt,
    chunksVerarbeitet,
    chunksUebersprungen,
    chunksFehlerhaft,
    maxPayloadBytes,
    gesamtDatensaetze: datensaetze.length,
    gesamtZellen,
    datensaetze,
    chunkBerichte,
    chunkFehler,
    zaehler: {
      gesamt: datensaetze.length,
      fehlerhaft: datensaetze.filter((d) => d.fehler.length).length,
      dubletten: datensaetze.filter((d) => d.dublette).length,
      konflikte: datensaetze.filter((d) => d.konflikte.length).length,
    },
    ergebnisHash: hashFort.digest("hex"),
  };
}

/** Zählt nicht-leere Zellen eines 2D-Ausschnitts (Hilfsfunktion). */
export function zaehleZellen(zeilen) {
  let n = 0;
  if (!Array.isArray(zeilen)) return 0;
  for (const z of zeilen) {
    if (!Array.isArray(z)) continue;
    for (const c of z) if (zellText(c) !== "") n += 1;
  }
  return n;
}
