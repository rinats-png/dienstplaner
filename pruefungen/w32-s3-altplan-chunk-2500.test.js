/* ==========================================================================
   W32-S3 — Verlustfreies Chunking bei 2.500 MA × 31 Tagen = 77.500 Zellen

   Prüft:
   - Bestehende Einzelpaket-Schutzgrenzen bleiben unangetastet:
     CHUNK_MAX_BYTES = paketBytes = 32_768 B, ALTPLAN_GRENZEN unverändert
     (zeilen: 1500, chunkZeilen: 1500, gesamtZeilen: 20_000, personen: 2000).
   - 55-F7A `altplanTabelleInChunksVerarbeiten`: 2.500 MA × 31 Tage = 77.500
     Dienstzellen vollständig, exakt, 0 verlorene Zellen, jedes Paket
     <= 32_768 UTF-8-Bytes, maskiertes Paket <= 32_768 B, exakte
     Zeilen-/Spalten-/Personen-/Datums-Treue, Ruhezeitkonflikte im ersten und
     letzten Chunk, idempotenter Re-Import, Cross-Chunk-Duplikaterkennung,
     ehrliches `schichtPruefungScope: "personen_chunk_scope"` und bounded Heap.
   - 55-F7B `extrahiereCsvTabelleChunks` & `extrahiereXlsxTabelleChunks`:
     2.500 × 31 (82.500 Zellen inkl. PNR+Name) ohne Kürzung, jedes Paket
     <= 32_768 B, Formel-Neutralisierung, exakte Quellzeilen; Vorschau-Grenzen
     (CSV 2.000 / XLSX 500) bleiben unverändert.
   - ALT-01 `parseAltplanChunks` (CSV + XLSX): alle 82.500 Einträge inkl.
     Art.-9-DSGVO-Neutralisierung, exakte `quelle.zeile`/`quelle.zelle`,
     jedes Paket <= 32_768 B; `parseAltplanKern` bleibt ehrlich bei 50.000.
   - Personalimport `personalImportInChunks`: 2.500 MA × 31 Spalten = 77.500
     Datenzellen, jedes Paket <= 32_768 B, globale Cross-Chunk-Dubletten &
     OCR-Verdacht, idempotenter Re-Import.
   - Fehlerberichte je Chunk & Multibyte-UTF-8-Sicherheit (fail closed).
   Rein synthetische Daten; kein Netz, keine echten Personendaten.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import * as XLSX from "../vendor/sheetjs/xlsx.mjs";
import {
  CHUNK_MAX_BYTES,
  utf8Bytes,
  erzeugeTabellenChunks,
  altplanTabelleInChunksVerarbeiten,
  personalImportInChunks,
} from "../server/lib/import/chunking.mjs";
import {
  parseAltplanKern,
  parseAltplanChunks,
} from "../server/lib/import/parser-kern.mjs";
import {
  fuehreTeilergebnisseZusammen,
  erstelleZellEintrag,
} from "../server/lib/import/altplan-modell.mjs";
import {
  extrahiereCsvTabelle,
  extrahiereCsvTabelleChunks,
  extrahiereXlsxHinweise,
  extrahiereXlsxTabelleChunks,
} from "../server/lib/intelligence/lokal-dokument/tabellen.mjs";
import { ALTPLAN_GRENZEN } from "../server/lib/intelligence/funktionen/altplan.mjs";
import { F7A_MASKIERUNG_GRENZEN } from "../server/lib/intelligence/funktionen/altplan-maskierung.mjs";

const HEUTE = "2026-12-15";
const TAGE_31 = Array.from({ length: 31 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
const SCHICHTEN = ["F", "S", "N", "-"];

function baueMandant(anzahl = 2500) {
  const personen = Array.from({ length: anzahl }, (_, i) => {
    const idx = i + 1;
    return {
      id: `p${String(idx).padStart(4, "0")}`,
      personalnummer: String(100000 + idx),
      vorname: `Vor${idx}`,
      nachname: `Nach${idx}`,
      rolle: idx === 1 ? "leitung" : "mitarbeiter",
      bereich: "e1",
      wochenstunden: 38,
      imSchichtdienst: false,
      qualifikationen: [],
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    };
  });
  return {
    id: "m-w32-s3",
    name: "Synthetik Großklinik",
    einheiten: [{ id: "e1", name: "Station 1" }],
    standorte: [],
    qualifikationen: [],
    bundesland: "NW",
    einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4, sollWochenstunden: 38 },
    dienstarten: [
      { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", nacht: true, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    ],
    personen,
    abweichungen: {},
    abwesenheiten: [],
    krankmeldungen: [],
  };
}

function baueMatrix2500(anzahl = 2500, { mitKonflikten = false, mitAbwesenheit = false, mitFormel = false } = {}) {
  const header = ["Personalnummer", "Name", ...TAGE_31];
  const rows = [];
  for (let i = 0; i < anzahl; i += 1) {
    const idx = i + 1;
    const pnr = String(100000 + idx);
    const name = `Nach${idx}, Vor${idx}`;
    const cells = TAGE_31.map((_, d) => {
      // Konfliktfreies Muster ohne S->F / N->F, außer bewusst gesetzte Prüfpunkte
      const base = SCHICHTEN[(i + d) % 4];
      if (base === "F" && d > 0 && (SCHICHTEN[(i + d - 1) % 4] === "S" || SCHICHTEN[(i + d - 1) % 4] === "N")) {
        return "-";
      }
      return base;
    });
    if (mitKonflikten && idx === 1) {
      cells[29] = "S";
      cells[30] = "F";
    }
    if (mitKonflikten && idx === anzahl) {
      cells[9] = "S";
      cells[10] = "F";
    }
    if (mitAbwesenheit && idx === anzahl) {
      cells[30] = "Krank (Grippe)";
    }
    if (mitFormel && idx === 1500) {
      cells[0] = "=CMD|' /C calc'!A0";
    }
    rows.push([pnr, name, ...cells]);
  }
  return { header, rows, tabelle: [header, ...rows] };
}

describe("W32-S3: Verlustfreies Chunking 2.500 MA × 31 Tage = 77.500 Zellen", () => {
  it("hält alle bestehenden Einzelpaket- und Kern-Schutzgrenzen unverändert", () => {
    expect(CHUNK_MAX_BYTES).toBe(32_768);
    expect(F7A_MASKIERUNG_GRENZEN.paketBytes).toBe(32_768);
    expect(ALTPLAN_GRENZEN).toMatchObject({
      zeilen: 1500,
      chunkZeilen: 1500,
      gesamtZeilen: 20_000,
      personen: 2000,
      tage: 93,
    });
  });

  it("55-F7A: verarbeitet 2.500 × 31 = 77.500 Dienstzellen verlustfrei, <= 32.768 B/Paket, exakt, idempotent", async () => {
    const mandant = baueMandant(2500);
    const { rows, tabelle } = baueMatrix2500(2500, { mitKonflikten: true });
    const sitzung = { rolle: "leitung", person: "p0001", bestand: "w32-s3-raum", betrieb: 0 };

    const heapVor = process.memoryUsage().heapUsed;
    const t0 = performance.now();
    const register = new Set();
    const res = await altplanTabelleInChunksVerarbeiten({
      tabelle,
      mandant,
      sitzung,
      heute: HEUTE,
      idempotenzRegister: register,
      sammleDetails: true,
    });
    const dauerMs = performance.now() - t0;
    const heapDeltaMb = (process.memoryUsage().heapUsed - heapVor) / (1024 * 1024);

    console.info(
      `[W32-S3 F7A] chunks=${res.chunksGesamt} zellen=${res.vollstaendigkeit.verarbeitet} `
      + `maxPayloadBytes=${res.maxPayloadBytes} maxMaskiertBytes=${res.maxMaskiertPaketBytes} `
      + `dauerMs=${dauerMs.toFixed(1)} heapDeltaMb=${heapDeltaMb.toFixed(2)}`,
    );

    expect(res.ok).toBe(true);
    expect(res.aufbau).toBe("matrix");
    expect(res.chunksFehlerhaft).toBe(0);
    expect(res.chunkFehler).toEqual([]);
    expect(res.chunksVerarbeitet).toBe(res.chunksGesamt);
    expect(res.chunksGesamt).toBeGreaterThan(1);
    expect(res.maxPayloadBytes).toBeGreaterThan(0);
    expect(res.maxPayloadBytes).toBeLessThanOrEqual(32_768);
    expect(res.maxMaskiertPaketBytes).toBeGreaterThan(0);
    expect(res.maxMaskiertPaketBytes).toBeLessThanOrEqual(32_768);
    expect(res.schichtPruefungScope).toBe("personen_chunk_scope");
    expect(res.gesamtDatenZellen).toBe(2500 * 33);
    expect(res.vollstaendigkeit).toEqual({
      verarbeitet: 77_500,
      gesamt: 77_500,
      komplett: true,
      abgeschnitten: false,
    });
    expect(res.zahlen.zugeordnet).toBe(77_500);
    expect(res.zahlen.unbekanntePerson).toBe(0);
    expect(res.zahlen.unbekanntKuerzel).toBe(0);
    expect(res.zahlen.doppelt).toBe(0);
    expect(res.zahlen.crossChunkDoppelt).toBe(0);
    expect(res.uebersprungen).toEqual([]);
    expect(register.size).toBe(res.chunksGesamt);

    // Exakte Zellen-Treue: jede einzelne der 77.500 (personId, datum, zeile, spalte, vorschlag) prüfen
    expect(res.details).toHaveLength(77_500);
    const gesehen = new Set();
    for (const d of res.details) {
      const idx = d.zeile - 2;
      expect(idx).toBeGreaterThanOrEqual(0);
      expect(idx).toBeLessThan(2500);
      const spIdx = d.spalte - 3;
      expect(spIdx).toBeGreaterThanOrEqual(0);
      expect(spIdx).toBeLessThan(31);
      expect(d.personId).toBe(`p${String(idx + 1).padStart(4, "0")}`);
      expect(d.datum).toBe(TAGE_31[spIdx]);
      const sollK = rows[idx][2 + spIdx];
      expect(d.vorschlag).toBe(sollK === "-" ? null : sollK);
      gesehen.add(`${d.personId}|${d.datum}`);
    }
    expect(gesehen.size).toBe(77_500);

    // Bewusst gesetzte Ruhezeitkonflikte im ersten UND letzten Chunk wurden erkannt
    expect(res.konflikte.some((k) => k.art === "ruhezeit" && k.personId === "p0001" && k.datum === "2026-12-31")).toBe(true);
    expect(res.konflikte.some((k) => k.art === "ruhezeit" && k.personId === "p2500" && k.datum === "2026-12-11")).toBe(true);

    // Idempotenter Re-Import: alle Chunks werden übersprungen, 0 Duplikate
    const reImport = await altplanTabelleInChunksVerarbeiten({
      tabelle,
      mandant,
      sitzung,
      heute: HEUTE,
      idempotenzRegister: register,
    });
    expect(reImport.ok).toBe(true);
    expect(reImport.chunksUebersprungen).toBe(res.chunksGesamt);
    expect(reImport.chunksVerarbeitet).toBe(0);
    expect(reImport.vollstaendigkeit.verarbeitet).toBe(0);
    expect(reImport.zahlen.doppelt).toBe(0);

    // Streaming-Modus (`onChunk`, ohne `sammleDetails`)
    const heapStreamVor = process.memoryUsage().heapUsed;
    let streamedZellen = 0;
    let streamedMaxBytes = 0;
    const streamRes = await altplanTabelleInChunksVerarbeiten({
      tabelle,
      mandant,
      sitzung,
      heute: HEUTE,
      sammleDetails: false,
      onChunk: (bericht, chunkDetails) => {
        expect(bericht.payloadBytes).toBeLessThanOrEqual(32_768);
        if (bericht.payloadBytes > streamedMaxBytes) streamedMaxBytes = bericht.payloadBytes;
        streamedZellen += chunkDetails.length;
      },
    });
    const heapStreamDeltaMb = (process.memoryUsage().heapUsed - heapStreamVor) / (1024 * 1024);
    console.info(`[W32-S3 F7A-STREAM] zellen=${streamedZellen} maxPayloadBytes=${streamedMaxBytes} heapDeltaMb=${heapStreamDeltaMb.toFixed(2)}`);
    expect(streamRes.ok).toBe(true);
    expect(streamRes.details).toBeUndefined();
    expect(streamedZellen).toBe(77_500);
    expect(streamedMaxBytes).toBeLessThanOrEqual(32_768);
    expect(dauerMs).toBeLessThan(30_000);
    expect(heapDeltaMb).toBeLessThan(256);
  }, 60_000);

  it("55-F7A: erkennt Cross-Chunk-Duplikate in Matrix & Listenformat exakt", async () => {
    const mandant = baueMandant(2500);
    const { header, rows } = baueMatrix2500(2500);
    // Person p0001 taucht zusätzlich ganz am Ende (letzter Chunk) nochmals auf
    const tabelleDup = [header, ...rows, ["100001", "Nach1, Vor1", ...Array(31).fill("F")]];
    const res = await altplanTabelleInChunksVerarbeiten({
      tabelle: tabelleDup,
      mandant,
      sitzung: { rolle: "leitung", person: "p0001", bestand: "w32-s3-dup", betrieb: 0 },
      heute: HEUTE,
    });
    expect(res.ok).toBe(true);
    expect(res.zahlen.crossChunkDoppelt).toBe(31);
    expect(res.konflikte.some((k) => k.art === "doppelt_chunk" && k.personId === "p0001")).toBe(true);

    // Listenformat über mehrere 32-KB-Chunks mit Cross-Chunk-Duplikat
    const listeRows = [];
    for (let i = 0; i < 3200; i += 1) {
      const pIdx = (i % 200) + 1;
      const tag = TAGE_31[Math.floor(i / 200) % 31];
      listeRows.push([String(100000 + pIdx), tag, "F"]);
    }
    // Zeile 3201 dupliziert Zeile 1 (Person 100001 am 2026-12-01)
    listeRows.push(["100001", "2026-12-01", "S"]);
    const resListe = await altplanTabelleInChunksVerarbeiten({
      tabelle: [["Personalnummer", "Datum", "Kürzel"], ...listeRows],
      mandant,
      sitzung: { rolle: "leitung", person: "p0001", bestand: "w32-s3-tbl", betrieb: 0 },
      heute: HEUTE,
    });
    expect(resListe.ok).toBe(true);
    expect(resListe.aufbau).toBe("liste");
    expect(resListe.chunksGesamt).toBeGreaterThanOrEqual(3);
    expect(resListe.maxPayloadBytes).toBeLessThanOrEqual(32_768);
    expect(resListe.zahlen.crossChunkDoppelt).toBeGreaterThanOrEqual(1);
    expect(resListe.vollstaendigkeit).toMatchObject({ verarbeitet: 3201, gesamt: 3201, komplett: true });
  }, 60_000);

  it("55-F7B: extrahiert 2.500 × 31 CSV & XLSX verlustfrei in <= 32.768 B/Paket (Vorschau-Grenzen unverändert)", () => {
    const { header, rows } = baueMatrix2500(2500, { mitFormel: true });
    const csvBuf = Buffer.from([header, ...rows].map((r) => r.join(";")).join("\r\n"), "utf8");

    // Vorschau bleibt bewusst auf 2.000 Zeilen begrenzt (ehrlich gekuerzt: true)
    const csvPreview = extrahiereCsvTabelle(csvBuf);
    expect(csvPreview.gekuerzt).toBe(true);

    const csvChunks = extrahiereCsvTabelleChunks(csvBuf);
    console.info(
      `[W32-S3 F7B-CSV] chunks=${csvChunks.chunksGesamt} zeilen=${csvChunks.gesamtZeilen} `
      + `zellen=${csvChunks.gesamtZellen} maxPayloadBytes=${csvChunks.maxPayloadBytes}`,
    );
    expect(csvChunks.ok).toBe(true);
    expect(csvChunks.komplett).toBe(true);
    expect(csvChunks.gekuerzt).toBe(false);
    expect(csvChunks.chunkFehler).toEqual([]);
    expect(csvChunks.gesamtZeilen).toBe(2500);
    expect(csvChunks.gesamtZellen).toBe(2500 * 33);
    expect(csvChunks.maxPayloadBytes).toBeLessThanOrEqual(32_768);
    expect(csvChunks.neutralisierteFormeln).toBe(1);

    let geseheneCsvZeilen = 0;
    const csvByNr = new Map();
    for (const c of csvChunks.chunks) {
      expect(utf8Bytes(JSON.stringify(c))).toBeLessThanOrEqual(32_768);
      for (let i = 0; i < c.zeilen.length; i += 1) {
        const nr = c.zeileVon + i;
        csvByNr.set(nr, c.zeilen[i]);
        geseheneCsvZeilen += 1;
      }
    }
    expect(geseheneCsvZeilen).toBe(2500);
    expect(csvByNr.get(2)[0]).toBe("100001");
    expect(csvByNr.get(1501)[2]).toBe("'=CMD|' /C calc'!A0");
    expect(csvByNr.get(2501)[0]).toBe("102500");

    // XLSX mit 2.501 Zeilen × 33 Spalten
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([header, ...rows]), "Plan2500");
    const xlsxBuf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

    // Vorschau bleibt bewusst auf 500 Zeilen (499 Datenzeilen) begrenzt
    const xlsxPreview = extrahiereXlsxHinweise(xlsxBuf);
    expect(xlsxPreview.zeilen).toHaveLength(499);
    expect(xlsxPreview.gekuerzt).toBe(true);

    const xlsxChunks = extrahiereXlsxTabelleChunks(xlsxBuf);
    console.info(
      `[W32-S3 F7B-XLSX] chunks=${xlsxChunks.chunksGesamt} zeilen=${xlsxChunks.gesamtZeilen} `
      + `zellen=${xlsxChunks.gesamtZellen} maxPayloadBytes=${xlsxChunks.maxPayloadBytes}`,
    );
    expect(xlsxChunks.ok).toBe(true);
    expect(xlsxChunks.komplett).toBe(true);
    expect(xlsxChunks.gekuerzt).toBe(false);
    expect(xlsxChunks.chunkFehler).toEqual([]);
    expect(xlsxChunks.gesamtZeilen).toBe(2500);
    expect(xlsxChunks.gesamtZellen).toBe(2500 * 33);
    expect(xlsxChunks.maxPayloadBytes).toBeLessThanOrEqual(32_768);
    expect(xlsxChunks.neutralisierteFormeln).toBe(1);

    const xlsxByNr = new Map();
    for (const c of xlsxChunks.chunks) {
      expect(utf8Bytes(JSON.stringify(c))).toBeLessThanOrEqual(32_768);
      for (let i = 0; i < c.zeilen.length; i += 1) {
        xlsxByNr.set(c.zeileVon + i, c.zeilen[i]);
      }
    }
    expect(xlsxByNr.size).toBe(2500);
    expect(xlsxByNr.get(2)[0]).toBe("100001");
    expect(xlsxByNr.get(1501)[2]).toBe("'=CMD|' /C calc'!A0");
    expect(xlsxByNr.get(2501)[0]).toBe("102500");
  }, 60_000);

  it("ALT-01: parseAltplanChunks liest 2.500 × 31 CSV & XLSX verlustfrei (82.500 Einträge, 0 Drop, Art.-9-neutralisiert)", () => {
    const { header, rows } = baueMatrix2500(2500, { mitAbwesenheit: true });
    const csvBuf = Buffer.from([header, ...rows].map((r) => r.join(";")).join("\r\n"), "utf8");

    // Einzelaufruf bleibt ehrlich bei ALTPLAN_EINTRAEGE_MAX = 50_000 gedeckelt
    const kern = parseAltplanKern({ buffer: csvBuf, name: "plan2500.csv" });
    expect(kern.ok).toBe(true);
    expect(kern.vollstaendigkeit.abgeschnitten).toBe(true);
    expect(kern.eintraege).toHaveLength(50_000);

    // Chunked CSV
    const csvErg = parseAltplanChunks({ buffer: csvBuf, name: "plan2500.csv" });
    expect(csvErg.ok).toBe(true);
    expect(csvErg.komplett).toBe(true);
    expect(csvErg.chunkFehler).toEqual([]);
    expect(csvErg.maxPayloadBytes).toBeLessThanOrEqual(32_768);
    expect(csvErg.vollstaendigkeit).toEqual({
      verarbeitet: 82_500,
      gesamt: 82_500,
      komplett: true,
      abgeschnitten: false,
      kiZeitfensterAbgeschnitten: false,
    });
    expect(JSON.stringify(csvErg).toLowerCase().includes("grippe")).toBe(false);
    const letzteCsv = csvErg.chunks[csvErg.chunks.length - 1];
    expect(letzteCsv.zeileBis).toBe(2501);
    expect(letzteCsv.eintraege.some((e) => e.quelle.zeile === 2501 && e.zustand === "abwesenheit")).toBe(true);

    // Chunked XLSX
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([header, ...rows]), "Plan2500");
    const xlsxBuf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    const xlsxErg = parseAltplanChunks({ buffer: xlsxBuf, name: "plan2500.xlsx" });
    console.info(
      `[W32-S3 ALT-01-XLSX] chunks=${xlsxErg.chunksGesamt} eintraege=${xlsxErg.gesamtEintraege} `
      + `maxPayloadBytes=${xlsxErg.maxPayloadBytes}`,
    );
    expect(xlsxErg.ok).toBe(true);
    expect(xlsxErg.komplett).toBe(true);
    expect(xlsxErg.maxPayloadBytes).toBeLessThanOrEqual(32_768);
    expect(xlsxErg.vollstaendigkeit).toEqual({
      verarbeitet: 82_500,
      gesamt: 82_500,
      komplett: true,
      abgeschnitten: false,
      kiZeitfensterAbgeschnitten: false,
    });
    expect(JSON.stringify(xlsxErg).toLowerCase().includes("grippe")).toBe(false);
    const letzteXlsx = xlsxErg.chunks[xlsxErg.chunks.length - 1];
    expect(letzteXlsx.eintraege.some((e) => e.quelle.zeile === 2501 && e.quelle.zelle === "A2501")).toBe(true);

    // fuehreTeilergebnisseZusammen meldet chunkFehler fail-closed
    const kaputt = fuehreTeilergebnisseZusammen([
      {
        ok: true,
        blaetter: [{ name: "Plan", klassifikation: "aktiv" }],
        eintraege: [erstelleZellEintrag({ zustand: "dienst", kuerzel: "F", quelle: { format: "csv", zeile: 2, spalte: 3, erkannteRolle: "daten", zuordnungsgrund: "tabellenzelle", status: "eindeutig" } })],
        vollstaendigkeit: { verarbeitet: 1, gesamt: 1, abgeschnitten: false, kiZeitfensterAbgeschnitten: false },
      },
      { ok: false, code: "CHUNK_ZEILE_ZU_GROSS", blaetter: [], eintraege: [], vollstaendigkeit: { verarbeitet: 0, gesamt: 0, abgeschnitten: false, kiZeitfensterAbgeschnitten: false } },
    ]);
    expect(kaputt.ok).toBe(false);
    expect(kaputt.vollstaendigkeit.komplett).toBe(false);
    expect(kaputt.chunkFehler).toEqual([
      expect.objectContaining({ chunkIndex: 1, code: "CHUNK_ZEILE_ZU_GROSS" }),
    ]);
  }, 60_000);

  it("Personalimport: verarbeitet 2.500 MA × 31 Spalten = 77.500 Zellen verlustfrei, <= 32.768 B/Paket, Cross-Chunk-Dubletten & idempotent", () => {
    const mandant = {
      id: "m-pers-2500",
      einheiten: [{ id: "e1", name: "Station A" }],
      standorte: [],
      qualifikationen: [],
      einstellungen: { sollWochenstunden: 38 },
      personen: [],
    };
    const extraKoepfe = Array.from({ length: 20 }, (_, i) => `Zusatz${i + 1}`);
    const kopfzeile = [
      "Personalnummer", "Vorname", "Nachname", "Einheit", "Standort", "Email",
      "Funktion", "Wochenstunden", "Urlaubsanspruch", "Eintritt", "Qualifikationen",
      ...extraKoepfe,
    ];
    expect(kopfzeile).toHaveLength(31);

    const zeilen = Array.from({ length: 2500 }, (_, i) => {
      const idx = i + 1;
      let pnr = `PN-${10000 + idx}`;
      // Cross-Chunk-Dublette: Zeile 2499 trägt gleiche PNR wie Zeile 1
      if (idx === 2499) pnr = "PN-10001";
      // Cross-Chunk-OCR-Verdacht: Zeile 2498 nutzt O statt 0 gegenüber Zeile 2 (PN-10002 -> PN-1O002)
      if (idx === 2498) pnr = "PN-1O002";
      return [
        pnr, `Vor${idx}`, `Nach${idx}`, "Station A", "", `ma${idx}@example.invalid`,
        "Fachkraft", "38", "30", "2025-01-01", "",
        ...Array.from({ length: 20 }, (_, j) => `Z${j + 1}`),
      ];
    });

    const register = new Set();
    const t0 = performance.now();
    const res = personalImportInChunks({
      mandant,
      kopfzeile,
      zeilen,
      heute: HEUTE,
      idempotenzRegister: register,
    });
    const dauerMs = performance.now() - t0;

    console.info(
      `[W32-S3 PERSONAL] chunks=${res.chunksGesamt} datensaetze=${res.gesamtDatensaetze} `
      + `zellen=${res.gesamtZellen} maxPayloadBytes=${res.maxPayloadBytes} dauerMs=${dauerMs.toFixed(1)}`,
    );

    expect(res.ok).toBe(true);
    expect(res.komplett).toBe(true);
    expect(res.chunkFehler).toEqual([]);
    expect(res.gesamtDatensaetze).toBe(2500);
    expect(res.gesamtZellen).toBe(77_500);
    expect(res.maxPayloadBytes).toBeLessThanOrEqual(32_768);
    expect(res.chunksGesamt).toBeGreaterThan(10);

    // Exakte lückenlose 1..2500 Datensatznummerierung
    expect(res.datensaetze.map((d) => d.datensatz)).toEqual(Array.from({ length: 2500 }, (_, i) => i + 1));
    expect(res.datensaetze[0].dublette).toEqual({ art: "personalnummer-datei", datensatz: 2499 });
    expect(res.datensaetze[2498].dublette).toEqual({ art: "personalnummer-datei", datensatz: 1 });
    expect(res.datensaetze[2497].dublette).toEqual({ art: "personalnummer-ocr", datensatz: 2 });
    expect(res.datensaetze[1].dublette).toEqual({ art: "personalnummer-ocr", datensatz: 2498 });
    expect(dauerMs).toBeLessThan(30_000);

    // Idempotenter Re-Import
    const reRun = personalImportInChunks({
      mandant,
      kopfzeile,
      zeilen,
      heute: HEUTE,
      idempotenzRegister: register,
    });
    expect(reRun.ok).toBe(true);
    expect(reRun.chunksUebersprungen).toBe(res.chunksGesamt);
    expect(reRun.chunksVerarbeitet).toBe(0);
    expect(reRun.gesamtDatensaetze).toBe(0);
  }, 60_000);

  it("meldet Chunk-Fehler exakt, fail-closed und multibyte-UTF-8-sicher (kein stilles Verwerfen)", async () => {
    // 1) Multibyte-UTF-8-Pakete überschreiten 32_768 Bytes niemals
    const multiZeilen = Array.from({ length: 40 }, (_, i) => [`äöüß€${i}`, "ü".repeat(600), "F"]);
    let maxBytesSeen = 0;
    for (const s of erzeugeTabellenChunks({ kopfzeile: ["Name", "Notiz", "Schicht"], zeilen: multiZeilen })) {
      expect(s.ok).toBe(true);
      const b = utf8Bytes(JSON.stringify(s.chunk));
      expect(b).toBeLessThanOrEqual(32_768);
      if (b > maxBytesSeen) maxBytesSeen = b;
    }
    expect(maxBytesSeen).toBeGreaterThan(0);

    // 2) Zu breite/große Kopfzeile -> CHUNK_KOPF_ZU_GROSS
    const kopfGross = [...erzeugeTabellenChunks({ kopfzeile: Array.from({ length: 200 }, (_, i) => `Kopf_${"ä".repeat(120)}_${i}`), zeilen: [["x"]] })];
    expect(kopfGross).toHaveLength(1);
    expect(kopfGross[0]).toMatchObject({ ok: false, code: "CHUNK_KOPF_ZU_GROSS" });

    // 3) Einzelne übergroße Zeile zwischen gültigen Zeilen -> gültige Chunks erhalten, Fehlerzeile exakt gemeldet
    const mixed = [...erzeugeTabellenChunks({
      kopfzeile: ["Personalnummer", "Datum", "Kürzel"],
      zeilen: [
        ["100001", "2026-12-01", "F"],
        ["100002", "2026-12-02", "ä".repeat(20_000)],
        ["100003", "2026-12-03", "S"],
      ],
    })];
    expect(mixed.filter((x) => x.ok)).toHaveLength(2);
    expect(mixed.filter((x) => !x.ok)).toEqual([
      expect.objectContaining({ ok: false, code: "CHUNK_ZEILE_ZU_GROSS", zeileVon: 3, zeileBis: 3 }),
    ]);

    // 4) Transponierte Tabelle > 128 Spalten -> fail-closed CHUNK_SPALTEN_LIMIT
    const mandant = baueMandant(5);
    const rBreit = await altplanTabelleInChunksVerarbeiten({
      tabelle: [["Datum", ...Array.from({ length: 130 }, (_, i) => `P${i}`)], ["2026-12-01", ...Array(130).fill("F")]],
      mandant,
      sitzung: { rolle: "leitung", person: "p0001", bestand: "w32-s3-breit", betrieb: 0 },
      heute: HEUTE,
    });
    expect(rBreit.ok).toBe(false);
    expect(rBreit.vollstaendigkeit.komplett).toBe(false);
    expect(rBreit.chunkFehler[0].code).toBe("CHUNK_SPALTEN_LIMIT");

    // 5) Fehler in einem Chunk liefert personenfreien chunkFehler + komplett: false
    const rBadRow = await altplanTabelleInChunksVerarbeiten({
      tabelle: [
        ["Personalnummer", "Datum", "Kürzel"],
        ["100001", "2026-12-01", "F"],
        ["100002", "2026-12-02", "GEHEIM_".repeat(6000)],
      ],
      mandant,
      sitzung: { rolle: "leitung", person: "p0001", bestand: "w32-s3-err", betrieb: 0 },
      heute: HEUTE,
    });
    expect(rBadRow.ok).toBe(false);
    expect(rBadRow.vollstaendigkeit.komplett).toBe(false);
    expect(rBadRow.chunkFehler).toHaveLength(1);
    expect(rBadRow.chunkFehler[0]).toMatchObject({ code: "CHUNK_ZEILE_ZU_GROSS", zeileVon: 3, zeileBis: 3 });
    expect(JSON.stringify(rBadRow.chunkFehler)).not.toContain("GEHEIM_");
  });

  it("P2-Regression: datenCursor rückt bei fehlerhaftem Chunk weiter (Zeile/Zelle/Meta/Farbe exakt) & Überhang+Endzeile teilt sauber", async () => {
    const { deflateRawSync } = await import("node:zlib");
    const { crc32 } = await import("../server/lib/intelligence/upload/metadaten.mjs");
    const makeZip = (entries) => {
      const locals = [];
      const cds = [];
      let off = 0;
      for (const [name, content] of entries) {
        const nb = Buffer.from(name, "utf8");
        const raw = Buffer.from(content, "utf8");
        const data = deflateRawSync(raw);
        const crc = crc32(raw);
        const lh = Buffer.alloc(30);
        lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
        lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nb.length, 26);
        locals.push(lh, nb, data);
        const cd = Buffer.alloc(46);
        cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(8, 10);
        cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(data.length, 20); cd.writeUInt32LE(raw.length, 24);
        cd.writeUInt16LE(nb.length, 28); cd.writeUInt32LE(off, 42);
        cds.push(cd, nb);
        off += lh.length + nb.length + data.length;
      }
      const cdBuf = Buffer.concat(cds);
      const eocd = Buffer.alloc(22);
      eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
      eocd.writeUInt32LE(cdBuf.length, 12); eocd.writeUInt32LE(off, 16);
      return Buffer.concat([...locals, cdBuf, eocd]);
    };

    // P2 #1 (XLSX): Zeile 2 (rowA, OK), Zeile 3 (oversizedRow, > 600 B), Zeile 4 (rowC, Formel + Füllfarbe #DBEAFE)
    const ct = '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>';
    const wbXml = '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Plan" sheetId="1" r:id="rId1"/></sheets></workbook>';
    const rels = '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>';
    const styles = '<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDBEAFE"/></patternFill></fill></fills><cellXfs count="2"><xf fillId="0"/><xf fillId="2"/></cellXfs></styleSheet>';
    const sheet = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>`
      + `<row r="1"><c r="A1" t="inlineStr"><is><t>Personalnummer</t></is></c><c r="B1" t="inlineStr"><is><t>2026-12-01</t></is></c></row>`
      + `<row r="2"><c r="A2" t="inlineStr"><is><t>100001</t></is></c><c r="B2" t="inlineStr"><is><t>F</t></is></c></row>`
      + `<row r="3"><c r="A3" t="inlineStr"><is><t>100002</t></is></c><c r="B3" t="inlineStr"><is><t>${"X".repeat(500)}</t></is></c></row>`
      + `<row r="4"><c r="A4" t="inlineStr"><is><t>100003</t></is></c><c r="B4" s="1" t="str"><f>"S"</f><v>S</v></c></row>`
      + `</sheetData></worksheet>`;
    const xlsxBuf = makeZip([
      ["[Content_Types].xml", ct],
      ["xl/workbook.xml", wbXml],
      ["xl/_rels/workbook.xml.rels", rels],
      ["xl/styles.xml", styles],
      ["xl/worksheets/sheet1.xml", sheet],
    ]);
    const resXlsx = parseAltplanChunks({ buffer: xlsxBuf, name: "p2.xlsx", maxBytes: 600 });
    expect(resXlsx.ok).toBe(false);
    expect(resXlsx.komplett).toBe(false);
    expect(resXlsx.chunkFehler).toHaveLength(1);
    expect(resXlsx.chunkFehler[0]).toMatchObject({ code: "CHUNK_ZEILE_ZU_GROSS", zeileVon: 3, zeileBis: 3 });
    expect(resXlsx.chunks).toHaveLength(2);
    expect(resXlsx.chunks[0].eintraege.map((e) => [e.quelle.zeile, e.quelle.zelle])).toEqual([[2, "A2"], [2, "B2"]]);
    expect(resXlsx.chunks[1].eintraege.map((e) => [e.quelle.zeile, e.quelle.zelle])).toEqual([[4, "A4"], [4, "B4"]]);
    const b4 = resXlsx.chunks[1].eintraege.find((e) => e.quelle.zelle === "B4");
    expect(b4.formelVorhanden).toBe(true);
    expect(b4.stilHinweis?.rgb).toBe("DBEAFE");
    expect(b4.kuerzel).toBe("S");

    // P2 #1 (CSV): [rowA (line 2), oversizedRow (line 3), rowC (line 4)]
    const csvBuf = Buffer.from(`Personalnummer;2026-12-01\n100001;F\n100002;${"Y".repeat(500)}\n100003;S\n`, "utf8");
    const resCsv = parseAltplanChunks({ buffer: csvBuf, name: "p2.csv", maxBytes: 600 });
    expect(resCsv.ok).toBe(false);
    expect(resCsv.chunkFehler).toEqual([expect.objectContaining({ code: "CHUNK_ZEILE_ZU_GROSS", zeileVon: 3, zeileBis: 3 })]);
    expect(resCsv.chunks.map((c) => [c.zeileVon, c.zeileBis])).toEqual([[2, 2], [4, 4]]);
    expect(resCsv.chunks[1].eintraege.every((e) => e.quelle.zeile === 4)).toBe(true);

    // P2 #2: Einzelzeilen-Überlauf (fail closed) sowie Überhang + Endzeile sauber aufgeteilt statt false CHUNK_ZEILE_ZU_GROSS
    const kopf = ["P", "D"];
    const einzel = [["1", "a".repeat(120)]];
    const einzelBasis = utf8Bytes(JSON.stringify({
      schemaVersion: 1, chunkIndex: 0, chunkId: "0".repeat(64), format: "tabelle",
      zeileVon: 2, zeileBis: 2, zeilenAnzahl: 99999, zellenAnzahl: 999999, kopfzeile: kopf, zeilen: [],
      sha256: "0".repeat(64), payloadBytes: 99999,
    }));
    const rowLen = utf8Bytes(JSON.stringify(einzel[0]));
    // 1) Knapp unter 1 Zeile -> fail closed CHUNK_ZEILE_ZU_GROSS
    const zuKnapp = [...erzeugeTabellenChunks({ kopfzeile: kopf, zeilen: einzel, maxBytes: einzelBasis + rowLen - 1 })];
    expect(zuKnapp).toHaveLength(1);
    expect(zuKnapp[0]).toMatchObject({ ok: false, code: "CHUNK_ZEILE_ZU_GROSS", zeileVon: 2, zeileBis: 2 });

    // 2) Jede Zeile passt einzeln, aber kein Paar passt zusammen -> 3 gültige Einzelchunks (kein false CHUNK_ZEILE_ZU_GROSS)
    const dreiZeilen = [["1", "a".repeat(120)], ["2", "b".repeat(120)], ["3", "c".repeat(120)]];
    const engLimit = einzelBasis + rowLen + 20;
    const aufgeteilt = [...erzeugeTabellenChunks({ kopfzeile: kopf, zeilen: dreiZeilen, maxBytes: engLimit })];
    expect(aufgeteilt.every((x) => x.ok)).toBe(true);
    expect(aufgeteilt.map((x) => [x.chunk.zeileVon, x.chunk.zeileBis])).toEqual([[2, 2], [3, 3], [4, 4]]);
    for (const s of aufgeteilt) expect(utf8Bytes(JSON.stringify(s.chunk))).toBeLessThanOrEqual(engLimit);
  });
});
