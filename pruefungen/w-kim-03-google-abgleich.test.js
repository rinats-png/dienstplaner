/* ==========================================================================
   W-KIM-03 — GOOGLE CLOUD BILLING ABGLEICH, 7-SÄULEN-DATENWAHRHEIT & GUTHABEN
   ========================================================================== */

import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { generateKeyPairSync, createVerify } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  GOOGLE_IMPORT_PRAEFIX,
  GOOGLE_INDEX_SCHLUESSEL,
  MAX_IMPORT_BYTES,
  BQ_VORAUSSETZUNGEN,
  dezimalZuMikro,
  googleZeitNachBerlin,
  googleMonatsGrenzenNachBerlin,
  modellAusSku,
  csvZelleSicher,
  googleImportAlsCsvExport,
  parseGoogleCsv,
  vorschauGoogleImport,
  uebernehmeGoogleImport,
  ladeGoogleImportStand,
  datenWahrheitBerechnen,
  googleAbgleichBerechnen,
  bigQueryAbgleichAdapter,
} from "../server/lib/intelligence/monitoring/google-abgleich.mjs";

import {
  GUTHABEN_SCHLUESSEL,
  validiereGuthabenSnapshot,
  berechneGuthabenStatus,
  speichereGuthabenSnapshot,
  ladeGuthabenStatus,
} from "../server/lib/intelligence/monitoring/guthaben-status.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MONITORING_DIR = path.join(WURZEL, "server/lib/intelligence/monitoring");

function erzeugeSpeicher() {
  const map = new Map();
  return {
    map,
    async get(k, opts) {
      if (!map.has(k)) return null;
      const v = map.get(k);
      if (opts?.type === "json") return structuredClone(v);
      return v;
    },
    async setJSON(k, v) {
      map.set(k, structuredClone(v));
    },
    async delete(k) {
      map.delete(k);
    },
    async list({ prefix = "" } = {}) {
      return {
        blobs: [...map.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })),
      };
    },
  };
}

const unterSperreDirekt = async (_raum, fn) => fn();

function erzeugeTestSa() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const sa = {
    type: "service_account",
    project_id: "centric-test-billing",
    private_key_id: "test-key-id-01",
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
    client_email: "bq-reader@centric-test-billing.iam.gserviceaccount.com",
    token_uri: "https://oauth2.googleapis.com/token",
  };
  return { saJson: JSON.stringify(sa), publicKey, sa };
}

describe("Strang-C-Modulgrenzen & harte Kosten-Invarianten", () => {
  const ohneKommentare = (q) => q.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  it("keine verbotenen Importe, kein process.env, keine fest einkodierten Live-Guthaben", () => {
    for (const datei of ["google-abgleich.mjs", "guthaben-status.mjs"]) {
      const roh = readFileSync(path.join(MONITORING_DIR, datei), "utf8");
      const code = ohneKommentare(roh);
      expect(code, datei).not.toMatch(/gateway\/|anbieter-live\.mjs|http-transport\.mjs|gemini-laufzeit\.mjs/);
      expect(code, datei).not.toMatch(/process\.env|process\s*\[\s*["']env|import\.meta\.env/);
      expect(code, datei).not.toMatch(/\b91[.,]06\b/);
    }
    const guthabenCode = ohneKommentare(readFileSync(path.join(MONITORING_DIR, "guthaben-status.mjs"), "utf8"));
    expect(guthabenCode).not.toMatch(/\b20(?:[.,]00)?\b/);
  });
});

describe("7-Säulen-Datenwahrheit (A–G)", () => {
  const JETZT = "2026-12-28T12:00:00Z";

  it("zeigt bei fehlenden Google-Daten niemals 0,00 EUR sondern 'Noch nicht synchronisiert' und null", () => {
    const dw = datenWahrheitBerechnen({
      zeitraum: { von: "2026-12-01", bis: "2026-12-28" },
      tokens: { eingabe: 12000, ausgabe: 3000, thinking: 500, gecacht: 1000 },
      internKalkuliertMikro: 450_000,
      reserviertMikro: 50_000,
      googleStand: null,
      jetzt: JETZT,
    });

    expect(dw.abgleichStatus).toBe("noch_nicht_synchronisiert");
    expect(dw.statusText).toBe("Noch nicht synchronisiert");
    expect(dw.googleKostenMikro).toBeNull();
    expect(dw.datenqualitaet).toBe("unvollstaendig");
    expect(dw.fehlendeDaten).toContain("google_abrechnungsdaten");

    expect(dw.buckets.A.wert).toEqual({
      eingabe: 12000,
      ausgabe: 3000,
      thinking: 500,
      gecacht: 1000,
      gesamt: 15500,
    });
    expect(dw.buckets.B.wertMikro).toBe(450_000);
    expect(dw.buckets.C.wertMikro).toBe(50_000);
    expect(dw.buckets.D.wertMikro).toBeNull();
    expect(dw.buckets.D.anzeige).toBe("Noch nicht synchronisiert");
    expect(dw.buckets.E.wertMikro).toBeNull();
    expect(dw.buckets.F.wertMikro).toBeNull();
    expect(dw.buckets.G.wertMikro).toBeNull();
  });

  it("berechnet synchronisiert_ok exakt inklusive F = D + E und G = D - B", () => {
    const dw = datenWahrheitBerechnen({
      zeitraum: { von: "2026-12-01", bis: "2026-12-28" },
      tokens: { eingabe: 10000, ausgabe: 2000, thinking: 0, gecacht: 0 },
      internKalkuliertMikro: 2_000_000,
      reserviertMikro: 0,
      googleStand: {
        synchronisiert: true,
        waehrung: "EUR",
        kostenMikro: 2_005_000, // innerhalb 0,01 EUR Toleranz
        gutschriftenMikro: -500_000,
        quelle: "csv_import",
        letzteAktualisierungIso: "2026-12-28T06:00:00Z",
      },
      jetzt: JETZT,
    });

    expect(dw.abgleichStatus).toBe("synchronisiert_ok");
    expect(dw.datenqualitaet).toBe("verifiziert");
    expect(dw.googleKostenMikro).toBe(2_005_000);
    expect(dw.buckets.D.wertMikro).toBe(2_005_000);
    expect(dw.buckets.E.wertMikro).toBe(-500_000);
    expect(dw.buckets.F.wertMikro).toBe(1_505_000); // D + E
    expect(dw.buckets.G.wertMikro).toBe(5_000); // D - B
    expect(dw.fehlendeDaten).toEqual([]);
  });

  it("meldet abweichung, veraltet (>48h), fehlende Gutschriften, Währungsabweichung und Fehler sauber", () => {
    const abw = datenWahrheitBerechnen({
      tokens: { eingabe: 10, ausgabe: 5 },
      internKalkuliertMikro: 1_000_000,
      reserviertMikro: 0,
      googleStand: {
        synchronisiert: true,
        waehrung: "EUR",
        kostenMikro: 1_250_000,
        gutschriftenMikro: 0,
        letzteAktualisierungIso: "2026-12-28T06:00:00Z",
      },
      jetzt: JETZT,
    });
    expect(abw.abgleichStatus).toBe("abweichung");
    expect(abw.buckets.G.wertMikro).toBe(250_000);

    const veraltet = datenWahrheitBerechnen({
      tokens: { eingabe: 10, ausgabe: 5 },
      internKalkuliertMikro: 1_000_000,
      reserviertMikro: 0,
      googleStand: {
        synchronisiert: true,
        waehrung: "EUR",
        kostenMikro: 1_000_000,
        gutschriftenMikro: 0,
        letzteAktualisierungIso: "2026-12-25T10:00:00Z", // > 48h
      },
      jetzt: JETZT,
    });
    expect(veraltet.abgleichStatus).toBe("veraltet");
    expect(veraltet.datenqualitaet).toBe("vorlaeufig");

    const ohneGutschrift = datenWahrheitBerechnen({
      tokens: { eingabe: 10, ausgabe: 5 },
      internKalkuliertMikro: 1_000_000,
      reserviertMikro: 0,
      googleStand: {
        synchronisiert: true,
        waehrung: "EUR",
        kostenMikro: 1_000_000,
        gutschriftenMikro: null,
        letzteAktualisierungIso: "2026-12-28T10:00:00Z",
      },
      jetzt: JETZT,
    });
    expect(ohneGutschrift.buckets.E.wertMikro).toBeNull();
    expect(ohneGutschrift.buckets.F.wertMikro).toBeNull();
    expect(ohneGutschrift.fehlendeDaten).toContain("google_gutschriften");

    const fremdWaehrung = datenWahrheitBerechnen({
      waehrung: "EUR",
      tokens: { eingabe: 10, ausgabe: 5 },
      internKalkuliertMikro: 1_000_000,
      reserviertMikro: 0,
      googleStand: {
        synchronisiert: true,
        waehrung: "USD",
        kostenMikro: 1_000_000,
        gutschriftenMikro: 0,
        letzteAktualisierungIso: "2026-12-28T10:00:00Z",
      },
      jetzt: JETZT,
    });
    expect(fremdWaehrung.abgleichStatus).toBe("fehler");
    expect(fremdWaehrung.googleKostenMikro).toBeNull();
    expect(fremdWaehrung.fehler).toContain("waehrungsabweichung");
  });
});

describe("Zeitzonen-Umrechnung (America/Los_Angeles ↔ Europe/Berlin)", () => {
  it("rechnet Winterzeit (PST → CET, +9h) inklusive Tageswechsel exakt um", () => {
    const erg = googleZeitNachBerlin("2026-01-15T20:00:00-08:00");
    expect(erg.utcIso).toBe("2026-01-16T04:00:00.000Z");
    expect(erg.la.kuerzel).toBe("PST");
    expect(erg.la.datum).toBe("2026-01-15");
    expect(erg.berlin.kuerzel).toBe("CET");
    expect(erg.berlin.datum).toBe("2026-01-16");
    expect(erg.berlin.iso).toBe("2026-01-16T05:00:00+01:00");
    expect(erg.zeitzonenHinweis).toContain("America/Los_Angeles");
    expect(erg.zeitzonenHinweis).toContain("Europe/Berlin");
  });

  it("rechnet Sommerzeit (PDT → CEST, +9h) und Übergangswoche (PDT → CET, +8h) exakt um", () => {
    const sommer = googleZeitNachBerlin("2026-07-01 16:30:00");
    expect(sommer.la.kuerzel).toBe("PDT");
    expect(sommer.berlin.kuerzel).toBe("CEST");
    expect(sommer.berlin.iso).toBe("2026-07-02T01:30:00+02:00");

    // 15. März 2026: USA bereits PDT (UTC-7), Deutschland noch CET (UTC+1) -> +8h
    const uebergang = googleZeitNachBerlin("2026-03-15 10:00:00");
    expect(uebergang.la.kuerzel).toBe("PDT");
    expect(uebergang.berlin.kuerzel).toBe("CET");
    expect(uebergang.berlin.iso).toBe("2026-03-15T18:00:00+01:00");
  });

  it("rechnet Rechnungsmonatsgrenzen in Pacific Time nach Berlin um", () => {
    const mg = googleMonatsGrenzenNachBerlin("202612");
    expect(mg.rechnungsMonat).toBe("2026-12");
    expect(mg.start.utcIso).toBe("2026-12-01T08:00:00.000Z");
    expect(mg.start.berlin.iso).toBe("2026-12-01T09:00:00+01:00");
    expect(mg.endeExklusiv.utcIso).toBe("2027-01-01T08:00:00.000Z");
    expect(mg.endeExklusiv.berlin.iso).toBe("2027-01-01T09:00:00+01:00");
  });
});

describe("Zahlen-, CSV-/JSON-Import, Dubletten & nachträgliche Korrekturen", () => {
  it("parst deutsche und US-amerikanische Dezimalformate exakt als Mikroeuro", () => {
    expect(dezimalZuMikro("1.234,56", { dezimalHinweis: "de" })).toBe(1_234_560_000);
    expect(dezimalZuMikro("-0,000123", { dezimalHinweis: "de" })).toBe(-123);
    expect(dezimalZuMikro("1,234.56", { dezimalHinweis: "en" })).toBe(1_234_560_000);
    expect(dezimalZuMikro("1,234", { dezimalHinweis: "en" })).toBe(1_234_000_000);
    expect(dezimalZuMikro("1,234", { dezimalHinweis: "de" })).toBe(1_234_000);
    expect(dezimalZuMikro("1.5e-5", { dezimalHinweis: "en" })).toBe(15);
    expect(dezimalZuMikro("19,99 EUR", { dezimalHinweis: "de" })).toBe(19_990_000);
    expect(dezimalZuMikro("ungueltig")).toBeNull();
  });

  it("importiert englische RFC-4180 CSV mit Quotes, BOM, Gemini-SKU-Mapping & Gutschriften", () => {
    const csv = [
      "\uFEFFUsage start time,Project ID,Service description,SKU description,Usage amount,Usage unit,Cost,Credits,Currency,Cost type,Location",
      '2026-12-10T20:00:00-08:00,centric-prod,Vertex AI,"Gemini 3.5 Flash-Lite, Text Input",1000000,tokens,"1,234.50",-34.50,EUR,regular,europe-west3',
      '2026-12-11T10:00:00Z,centric-prod,Vertex AI,"Gemini 4 Carbon Output",50000,tokens,1.20,0,EUR,adjustment,europe-west3',
    ].join("\r\n");

    const vorschau = vorschauGoogleImport(csv, { dateiname: "billing-en.csv" });
    expect(vorschau.ok).toBe(true);
    expect(vorschau.erkannteSprache).toBe("en");
    expect(vorschau.trennzeichen).toBe(",");
    expect(vorschau.neueZeilenAnzahl).toBe(2);
    expect(vorschau.korrekturenAnzahl).toBe(1);
    expect(vorschau.summen.kostenMikro).toBe(1_235_700_000);
    expect(vorschau.summen.gutschriftenMikro).toBe(-34_500_000);
    expect(vorschau.summen.zahlungswirksamMikro).toBe(1_201_200_000);
    expect(vorschau.zeilen[0].modell).toBe("gemini-3.5-flash-lite");
    expect(vorschau.zeilen[0].usageStartBerlinDatum).toBe("2026-12-11"); // PST 20:00 -> CET +9h
    expect(vorschau.zeilen[1].modell).toBe("gemini-4-carbon");
    expect(vorschau.zeilen[1].kostenArt).toBe("adjustment");
  });

  it("importiert deutsche CSV mit sep=;-Präambel, Semikolon & Dezimalkomma", () => {
    const csv = [
      "sep=;",
      "Nutzungsstartzeit;Rechnungsmonat;Projekt-ID;Dienstbeschreibung;SKU-Beschreibung;Kosten;Gutschriften;Währung;Standort",
      "2026-12-15 08:00:00;2026-12;centric-prod;Vertex AI;Gemini 4 Neon Input;12,50;-2,50;EUR;europe-west3",
      "2026-12-15 09:00:00;2026-12;centric-prod;Vertex AI;Gemini 3.8 Flash Output;0,75;;EUR;europe-west3",
    ].join("\n");

    const vorschau = vorschauGoogleImport(csv, { dateiname: "billing-de.csv" });
    expect(vorschau.ok).toBe(true);
    expect(vorschau.erkannteSprache).toBe("de");
    expect(vorschau.trennzeichen).toBe(";");
    expect(vorschau.summen.kostenMikro).toBe(13_250_000);
    expect(vorschau.summen.gutschriftenMikro).toBe(-2_500_000);
    expect(vorschau.summen.zahlungswirksamMikro).toBe(10_750_000);
    expect(vorschau.zeilen[0].modell).toBe("gemini-4-neon");
    expect(vorschau.zeilen[1].modell).toBe("gemini-3.8-flash");
  });

  it("erkennt JSON- & BigQuery-Credits-Array, blockt ungeschlossene Quotes & DoS-Größen", () => {
    const json = JSON.stringify([
      {
        usage_start_time: "2026-12-12T10:00:00Z",
        project: { id: "centric-prod" },
        service: { description: "Vertex AI" },
        sku: { description: "Gemini 3.5 Flash-Lite Text Output" },
        cost: 5.0,
        currency: "EUR",
        credits: [
          { type: "PROMOTION", name: "Promo A", amount: -1.5 },
          { type: "DISCOUNT", name: "CUD", amount: -0.5 },
        ],
      },
    ]);
    const v = vorschauGoogleImport(json);
    expect(v.ok).toBe(true);
    expect(v.format).toBe("json");
    expect(v.summen.kostenMikro).toBe(5_000_000);
    expect(v.summen.gutschriftenMikro).toBe(-2_000_000);
    expect(v.summen.zahlungswirksamMikro).toBe(3_000_000);
    expect(v.zeilen[0].gutschriftenEintraege).toHaveLength(2);

    expect(parseGoogleCsv('Cost,Currency\n"unclosed,EUR').ok).toBe(false);
    const riesig = "a".repeat(MAX_IMPORT_BYTES + 10);
    expect(parseGoogleCsv(riesig).ok).toBe(false);
  });

  it("neutralisiert CSV-Formula-Injection beim Export", () => {
    expect(csvZelleSicher("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(csvZelleSicher("+1+1")).toBe("'+1+1");
    expect(csvZelleSicher("-2")).toBe("'-2");
    expect(csvZelleSicher("@SUM(A1)")).toBe("'@SUM(A1)");
    const exp = googleImportAlsCsvExport([
      {
        projektId: "=EVIL()",
        dienst: "Vertex;AI",
        kostenMikro: 1_500_000,
        gutschriftenMikro: -500_000,
        zahlungswirksamMikro: 1_000_000,
        waehrung: "EUR",
      },
    ]);
    expect(exp).toContain("'=EVIL()");
    expect(exp).toContain('"Vertex;AI"');
  });

  it("verhindert Dubletten (innerhalb & über Re-Import) und verarbeitet nachträgliche Korrekturen revisionssicher", async () => {
    const store = erzeugeSpeicher();
    const csv1 = [
      "Usage start time,Export time,Project ID,Service description,SKU description,Cost,Credits,Currency",
      "2026-12-10T10:00:00Z,2026-12-11T08:00:00Z,centric-prod,Vertex AI,Gemini 3.5 Flash-Lite,4.00,-1.00,EUR",
      "2026-12-10T10:00:00Z,2026-12-11T08:00:00Z,centric-prod,Vertex AI,Gemini 3.5 Flash-Lite,4.00,-1.00,EUR", // intra-file Dublette
    ].join("\n");

    const r1 = await uebernehmeGoogleImport(store, unterSperreDirekt, csv1, {
      jetzt: "2026-12-11T09:00:00Z",
    });
    expect(r1.ok).toBe(true);
    expect(r1.idempotentUebersprungen).toBe(false);
    expect(r1.neueZeilenAnzahl).toBe(1);
    expect(r1.dublettenAnzahl).toBe(1);
    expect(store.map.has(GOOGLE_INDEX_SCHLUESSEL)).toBe(true);
    expect(store.map.has(`${GOOGLE_IMPORT_PRAEFIX}${r1.importId}`)).toBe(true);

    // Exakter Re-Import -> idempotent übersprungen
    const r1Dup = await uebernehmeGoogleImport(store, unterSperreDirekt, csv1, {
      jetzt: "2026-12-11T10:00:00Z",
    });
    expect(r1Dup.ok).toBe(true);
    expect(r1Dup.idempotentUebersprungen).toBe(true);
    expect(r1Dup.neueZeilenAnzahl).toBe(0);

    // Nachträgliche Korrektur (neueres Export-Datum, geänderter Betrag für denselben bezugsKey)
    const csvKorrektur = [
      "Usage start time,Export time,Project ID,Service description,SKU description,Cost,Credits,Currency",
      "2026-12-10T10:00:00Z,2026-12-13T08:00:00Z,centric-prod,Vertex AI,Gemini 3.5 Flash-Lite,3.50,-0.50,EUR",
    ].join("\n");
    const r2 = await uebernehmeGoogleImport(store, unterSperreDirekt, csvKorrektur, {
      jetzt: "2026-12-13T09:00:00Z",
    });
    expect(r2.ok).toBe(true);
    expect(r2.neueZeilenAnzahl).toBe(1);
    expect(r2.korrekturenAnzahl).toBe(1);
    expect(r2.korrekturDeltaMikro).toBe(-500_000); // 3,50 - 4,00

    // Beide Import-Dokumente bleiben unveränderlich erhalten, der effektive Stand nutzt die neuere Korrektur!
    const importDocs = [...store.map.keys()].filter((k) => k.startsWith(GOOGLE_IMPORT_PRAEFIX));
    expect(importDocs).toHaveLength(2);

    const stand = await ladeGoogleImportStand(store, { waehrung: "EUR" });
    expect(stand.synchronisiert).toBe(true);
    expect(stand.kostenMikro).toBe(3_500_000);
    expect(stand.gutschriftenMikro).toBe(-500_000);
    expect(stand.zahlungswirksamMikro).toBe(3_000_000);
    expect(stand.zeilenAnzahl).toBe(1);

    // Ältere Revision nachträglich eingespielt darf neuere nicht überschreiben!
    const csvAlt = [
      "Usage start time,Export time,Project ID,Service description,SKU description,Cost,Credits,Currency",
      "2026-12-10T10:00:00Z,2026-12-10T12:00:00Z,centric-prod,Vertex AI,Gemini 3.5 Flash-Lite,9.99,0,EUR",
    ].join("\n");
    await uebernehmeGoogleImport(store, unterSperreDirekt, csvAlt, {
      jetzt: "2026-12-14T09:00:00Z",
    });
    const standNachAlt = await ladeGoogleImportStand(store, { waehrung: "EUR" });
    expect(standNachAlt.kostenMikro).toBe(3_500_000);
  });

  it("reagiert auf beschädigten Index fail-closed", async () => {
    const store = erzeugeSpeicher();
    await store.setJSON(GOOGLE_INDEX_SCHLUESSEL, { kaputt: true });
    await expect(
      uebernehmeGoogleImport(store, unterSperreDirekt, "Cost,Currency\n1.00,EUR"),
    ).rejects.toThrow(/beschädigt/i);
    const stand = await ladeGoogleImportStand(store);
    expect(stand.synchronisiert).toBe(false);
    expect(stand.fehler).toBe("index_beschaedigt");
    expect(stand.kostenMikro).toBeNull();
  });
});

describe("Abgleich-/Differenz-Engine (keine Verteilung auf Kunden)", () => {
  it("trennt Gutschriften, Anpassungen, Steuern & Rundungen und verteilt Abweichungen niemals auf Kunden", () => {
    const erg = googleAbgleichBerechnen({
      waehrung: "EUR",
      letzteAktualisierungIso: "2026-12-20T00:00:00Z",
      jetzt: "2026-12-28T12:00:00Z",
      googleZeilen: [
        {
          periodeBerlin: "2026-12",
          waehrung: "EUR",
          projektId: "centric-prod",
          modell: "gemini-3.5-flash-lite",
          kostenArt: "regular",
          kostenMikro: 10_000_000,
          gutschriftenMikro: -2_000_000,
        },
        {
          periodeBerlin: "2026-12",
          waehrung: "EUR",
          projektId: "centric-prod",
          modell: "gemini-4-carbon",
          kostenArt: "adjustment",
          kostenMikro: 1_500_000,
          gutschriftenMikro: 0,
        },
        {
          periodeBerlin: "2026-12",
          waehrung: "EUR",
          projektId: "centric-prod",
          modell: "tax",
          kostenArt: "tax",
          kostenMikro: 1_900_000,
          gutschriftenMikro: 0,
        },
      ],
      interneEintraege: [
        {
          periode: "2026-12",
          waehrung: "EUR",
          projektId: "centric-prod",
          modell: "gemini-3.5-flash-lite",
          kostenMikro: 9_500_000,
        },
      ],
    });

    expect(erg.googleKostenMikro).toBe(13_400_000);
    expect(erg.googleGutschriftenMikro).toBe(-2_000_000);
    expect(erg.googleZahlungswirksamMikro).toBe(11_400_000);
    expect(erg.internKostenMikro).toBe(9_500_000);
    expect(erg.gesamtDifferenzMikro).toBe(3_900_000);
    expect(erg.nichtZugeordneteDifferenzMikro).toBe(3_900_000);
    expect(erg.anpassungenMikro).toBe(1_500_000);
    expect(erg.steuernMikro).toBe(1_900_000);
    expect(erg.aufKundenVerteilt).toBe(false);
    expect(erg.verteilungAufKunden).toBe("nicht_erlaubt");
    expect(erg.verteilteBetraege).toBeNull();
    expect(erg.veraltet).toBe(true);
    expect(erg.verzoegerungsHinweis).toContain("48 Stunden");
    expect(modellAusSku("Gemini 4 Hydrogen Output")).toBe("gemini-4-hydrogen");
  });

  it("summiert unterschiedliche Währungen niemals stillschweigend zusammen", () => {
    const erg = googleAbgleichBerechnen({
      waehrung: "EUR",
      googleZeilen: [
        { periodeBerlin: "2026-12", waehrung: "EUR", projektId: "p1", modell: "gemini-3.5-flash-lite", kostenMikro: 1_000_000, gutschriftenMikro: 0 },
        { periodeBerlin: "2026-12", waehrung: "USD", projektId: "p1", modell: "gemini-3.5-flash-lite", kostenMikro: 2_000_000, gutschriftenMikro: 0 },
      ],
      interneEintraege: [],
    });
    expect(erg.fremdwaehrungZeilen).toBe(1);
    expect(erg.googleKostenMikro).toBeNull();
    expect(erg.positionen.some((p) => p.status === "waehrungsabweichung")).toBe(true);
  });
});

describe("Optionaler read-only BigQuery-Adapter (fail-closed)", () => {
  it("meldet unkonfiguriert fail-closed mit IAM-/Free-Tier-Voraussetzungen ohne Netzaufrufe", async () => {
    const adapter = bigQueryAbgleichAdapter({ env: {} });
    expect(adapter.konfiguriert).toBe(false);
    expect(adapter.status).toBe("nicht_konfiguriert");
    expect(adapter.voraussetzungen.iam).toEqual(["roles/bigquery.dataViewer", "roles/bigquery.jobUser"]);
    expect(adapter.voraussetzungen.freeTier.storageGiB).toBe(10);
    expect(adapter.voraussetzungen.freeTier.queryTiBJeMonat).toBe(1);
    expect(adapter.voraussetzungen.autoProvisioning).toBe(false);
    expect(BQ_VORAUSSETZUNGEN.oauthScope).toBe("https://www.googleapis.com/auth/bigquery.readonly");

    const erg = await adapter.abfragen({ von: "2026-12-01", bis: "2026-12-28" });
    expect(erg.ok).toBe(false);
    expect(erg.status).toBe("nicht_konfiguriert");
  });

  it("verweigert fehlerhaften SA/token_uri ohne Geheimnis-Leck und blockt fehlenden Transport", async () => {
    const { sa } = erzeugeTestSa();
    const manipuliert = { ...sa, token_uri: "https://evil.example/token" };
    const bad = bigQueryAbgleichAdapter({
      env: {
        CENTRIC_KI_BQ_SA_JSON: JSON.stringify(manipuliert),
        CENTRIC_KI_BQ_PROJEKT_ID: "centric-test-billing",
        CENTRIC_KI_BQ_DATASET: "billing_export",
        CENTRIC_KI_BQ_TABELLE: "gcp_billing_export_v1_012345_ABCDEF_012345",
      },
    });
    expect(bad.konfiguriert).toBe(false);
    expect(bad.status).toBe("konfigurationsfehler");
    expect(bad.fehler).not.toContain("PRIVATE KEY");

    const ohneNetz = bigQueryAbgleichAdapter({
      env: {
        CENTRIC_KI_BQ_SA_JSON: JSON.stringify(sa),
        CENTRIC_KI_BQ_PROJEKT_ID: "centric-test-billing",
        CENTRIC_KI_BQ_DATASET: "billing_export",
        CENTRIC_KI_BQ_TABELLE: "gcp_billing_export_v1_012345_ABCDEF_012345",
      },
    });
    expect(ohneNetz.konfiguriert).toBe(true);
    expect(ohneNetz.status).toBe("transport_nicht_freigegeben");
    const r = await ohneNetz.abfragen({ von: "2026-12-01", bis: "2026-12-28" });
    expect(r.ok).toBe(false);
    expect(r.status).toBe("transport_nicht_freigegeben");
  });

  it("signiert RS256-JWT, prüft Dry-Run vor Ausführung und liefert kanonische Zeilen", async () => {
    const { saJson, publicKey } = erzeugeTestSa();
    const aufrufe = [];
    const fetchMock = vi.fn(async (url, opts) => {
      aufrufe.push({ url, body: opts.body, headers: opts.headers });
      if (url === "https://oauth2.googleapis.com/token") {
        const params = new URLSearchParams(opts.body);
        const jwt = params.get("assertion");
        const [h, p, s] = jwt.split(".");
        const payload = JSON.parse(Buffer.from(p, "base64url").toString("utf8"));
        expect(payload.aud).toBe("https://oauth2.googleapis.com/token");
        expect(payload.scope).toBe("https://www.googleapis.com/auth/bigquery.readonly");
        const verify = createVerify("RSA-SHA256");
        verify.update(`${h}.${p}`, "utf8");
        expect(verify.verify(publicKey, s, "base64url")).toBe(true);
        return {
          ok: true,
          status: 200,
          async json() {
            return { access_token: "ya29.mock_access_token_xyz", token_type: "Bearer", expires_in: 3600 };
          },
        };
      }
      const reqBody = JSON.parse(opts.body);
      if (reqBody.dryRun === true) {
        return {
          ok: true,
          status: 200,
          async json() {
            return { totalBytesProcessed: "102400" };
          },
        };
      }
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            jobComplete: true,
            totalBytesBilled: "10485760",
            schema: {
              fields: [
                { name: "usage_start_time", type: "TIMESTAMP" },
                { name: "project_id", type: "STRING" },
                { name: "service_description", type: "STRING" },
                { name: "sku_description", type: "STRING" },
                { name: "cost", type: "FLOAT" },
                { name: "currency", type: "STRING" },
                { name: "cost_type", type: "STRING" },
                { name: "invoice_month", type: "STRING" },
                {
                  name: "credits",
                  type: "RECORD",
                  mode: "REPEATED",
                  fields: [
                    { name: "type", type: "STRING" },
                    { name: "name", type: "STRING" },
                    { name: "amount", type: "FLOAT" },
                  ],
                },
              ],
            },
            rows: [
              {
                f: [
                  { v: "2026-12-20T12:00:00Z" },
                  { v: "centric-prod" },
                  { v: "Vertex AI" },
                  { v: "Gemini 3.5 Flash-Lite Input" },
                  { v: "2.5" },
                  { v: "EUR" },
                  { v: "regular" },
                  { v: "202612" },
                  {
                    v: [
                      {
                        v: {
                          f: [{ v: "PROMOTION" }, { v: "Testkredit" }, { v: "-0.5" }],
                        },
                      },
                    ],
                  },
                ],
              },
            ],
          };
        },
      };
    });

    const adapter = bigQueryAbgleichAdapter({
      env: {
        CENTRIC_KI_BQ_SA_JSON: saJson,
        CENTRIC_KI_BQ_PROJEKT_ID: "centric-test-billing",
        CENTRIC_KI_BQ_DATASET: "billing_export",
        CENTRIC_KI_BQ_TABELLE: "gcp_billing_export_v1_012345_ABCDEF_012345",
        CENTRIC_KI_BQ_REGION: "EU",
      },
      fetchFn: fetchMock,
      jetzt: () => Date.parse("2026-12-28T12:00:00Z"),
      maxBytesBilled: 5 * 1024 * 1024,
    });

    // Injection-Filter wird vor jedem Netzaufruf abgewiesen
    const inj = await adapter.abfragen({ von: "2026-12-01", bis: "2026-12-28", projektFilter: "a'; DROP TABLE x; --" });
    expect(inj.ok).toBe(false);
    expect(inj.status).toBe("eingabefehler");
    expect(fetchMock).toHaveBeenCalledTimes(0);

    const res = await adapter.abfragen({
      von: "2026-12-01",
      bis: "2026-12-28",
      projektFilter: "centric-prod",
    });
    expect(res.ok).toBe(true);
    expect(res.status).toBe("ok");
    expect(res.zeilenAnzahl).toBe(1);
    expect(res.zeilen[0].kostenMikro).toBe(2_500_000);
    expect(res.zeilen[0].gutschriftenMikro).toBe(-500_000);
    expect(res.zeilen[0].zahlungswirksamMikro).toBe(2_000_000);
    expect(res.zeilen[0].modell).toBe("gemini-3.5-flash-lite");

    expect(aufrufe).toHaveLength(3);
    expect(aufrufe[0].url).toBe("https://oauth2.googleapis.com/token");
    expect(JSON.parse(aufrufe[1].body).dryRun).toBe(true);
    expect(JSON.parse(aufrufe[2].body).dryRun).toBe(false);
    expect(JSON.parse(aufrufe[2].body).destinationTable).toBeUndefined();
    expect(JSON.parse(aufrufe[2].body).queryParameters.some((p) => p.name === "projektFilter")).toBe(true);
    expect(JSON.stringify(res)).not.toContain("ya29.mock_access_token_xyz");
  });

  it("bricht ab, sobald der Dry-Run das maximumBytesBilled-Limit überschreitet", async () => {
    const { saJson } = erzeugeTestSa();
    const fetchMock = vi.fn(async (url) => {
      if (url === "https://oauth2.googleapis.com/token") {
        return { ok: true, status: 200, async json() { return { access_token: "ya29.ok", token_type: "Bearer", expires_in: 3600 }; } };
      }
      return { ok: true, status: 200, async json() { return { totalBytesProcessed: "99999999999" }; } };
    });
    const adapter = bigQueryAbgleichAdapter({
      env: {
        CENTRIC_KI_BQ_SA_JSON: saJson,
        CENTRIC_KI_BQ_PROJEKT_ID: "centric-test-billing",
        CENTRIC_KI_BQ_DATASET: "billing_export",
        CENTRIC_KI_BQ_TABELLE: "gcp_billing_export_v1_012345_ABCDEF_012345",
      },
      fetchFn: fetchMock,
      maxBytesBilled: 1024,
    });
    const res = await adapter.abfragen({ von: "2026-12-01", bis: "2026-12-28" });
    expect(res.ok).toBe(false);
    expect(res.status).toBe("kostenlimit_ueberschritten");
    expect(fetchMock).toHaveBeenCalledTimes(2); // Token + Dry-Run, KEINE kostenpflichtige Ausführung
  });
});

describe("Guthaben- & Prepaid-Status (keine Doppelzählung, keine Fantasiezahlen)", () => {
  const JETZT = "2026-12-28T12:00:00Z";

  it("liefert ohne gespeicherten Snapshot ehrlich 'nicht_erfasst' mit null-Werten", async () => {
    const store = erzeugeSpeicher();
    const status = await ladeGuthabenStatus(store, { jetzt: JETZT });
    expect(status.konfiguriert).toBe(false);
    expect(status.status).toBe("nicht_erfasst");
    expect(status.prepaidEuro).toBeNull();
    expect(status.gcpGuthabenEuro).toBeNull();
    expect(status.verfuegbarGesichertEuro).toBeNull();
    expect(status.gcpGuthabenAnrechenbar).toBe(false);
    expect(status.automatischeAufladungAktiv).toBe(false);
  });

  it("rechnet ungeprüftes GCP-Guthaben niemals als gesichert verfügbar ein", async () => {
    const store = erzeugeSpeicher();
    const res = await speichereGuthabenSnapshot(
      store,
      unterSperreDirekt,
      {
        prepaidEuro: 25,
        gcpGuthabenEuro: 100,
        anrechenbarkeitStatus: "ungeprueft",
        entwicklungsReserveEuro: 5,
        reserviertAnderweitigEuro: 2,
        projektObergrenzeEuro: 40,
        quelle: "Manuell in Cloud Billing abgelesen",
        stichtagIso: "2026-12-28T10:00:00Z",
      },
      { jetzt: JETZT },
    );
    expect(res.ok).toBe(true);
    expect(store.map.has(GUTHABEN_SCHLUESSEL)).toBe(true);
    expect(res.status.gcpGuthabenAnrechenbar).toBe(false);
    expect(res.status.anrechenbaresGcpGuthabenEuro).toBe(0);
    expect(res.status.verfuegbarGesichertEuro).toBe(18); // 25 - 5 - 2 (OHNE 100 ungeprüft!)
    expect(res.status.potentiellGesamtEuro).toBe(40); // min(25+100-7=118, Cap 40)
    expect(res.status.automatischeAufladungAktiv).toBe(false);
  });

  it("verhindert Doppelzählung, berücksichtigt Teil-/Voll-Anrechenbarkeit, Ablaufdatum, Cap & Alter", () => {
    const voll = berechneGuthabenStatus(
      {
        prepaidEuro: 30,
        gcpGuthabenEuro: 50,
        anrechenbarkeitStatus: "anrechenbar",
        ablaufDatum: "2027-06-30",
        entwicklungsReserveEuro: 10,
        reserviertAnderweitigEuro: 0,
        projektObergrenzeEuro: 60, // Obergrenze deckelt, addiert sich NICHT!
        quelle: "Rechnungskonto",
        stichtagIso: "2026-12-28T08:00:00Z",
      },
      { jetzt: JETZT },
    );
    expect(voll.gcpGuthabenAnrechenbar).toBe(true);
    expect(voll.verfuegbarGesichertEuro).toBe(60); // min(30+50-10=70, 60)
    expect(voll.begrenztDurchProjektObergrenze).toBe(true);

    const teilweise = berechneGuthabenStatus(
      {
        prepaidEuro: 10,
        gcpGuthabenEuro: 50,
        gcpGuthabenAnrechenbarEuro: 15,
        anrechenbarkeitStatus: "teilweise",
        entwicklungsReserveEuro: 5,
        reserviertAnderweitigEuro: 0,
        quelle: "Rechnungskonto",
        stichtagIso: "2026-12-10T08:00:00Z", // > 7 Tage alt
      },
      { jetzt: JETZT },
    );
    expect(teilweise.verfuegbarGesichertEuro).toBe(20); // 10 + 15 - 5
    expect(teilweise.potentiellGesamtEuro).toBe(20); // verworfener GCP-Anteil (35 EUR) nicht mitzählen
    expect(teilweise.veraltet).toBe(true);
    expect(teilweise.status).toBe("veraltet");

    const teilweiseOhneGesamt = berechneGuthabenStatus(
      {
        prepaidEuro: 10,
        gcpGuthabenEuro: null,
        gcpGuthabenAnrechenbarEuro: 15,
        anrechenbarkeitStatus: "teilweise",
        quelle: "Rechnungskonto",
        stichtagIso: "2026-12-28T08:00:00Z",
      },
      { jetzt: JETZT },
    );
    expect(teilweiseOhneGesamt.status).toBe("fehler");
    expect(teilweiseOhneGesamt.fehler.some((f) => f.includes("gcpGuthabenEuro"))).toBe(true);

    const abgelaufen = berechneGuthabenStatus(
      {
        prepaidEuro: 10,
        gcpGuthabenEuro: 50,
        anrechenbarkeitStatus: "anrechenbar",
        ablaufDatum: "2026-12-27",
        entwicklungsReserveEuro: 12,
        reserviertAnderweitigEuro: 0,
        quelle: "Rechnungskonto",
        stichtagIso: "2026-12-28T08:00:00Z",
      },
      { jetzt: JETZT },
    );
    expect(abgelaufen.abgelaufen).toBe(true);
    expect(abgelaufen.gcpGuthabenAnrechenbar).toBe(false);
    expect(abgelaufen.deckungUnterReserve).toBe(true);
    expect(abgelaufen.verfuegbarGesichertEuro).toBe(0);
  });

  it("lehnt ungültige Eingaben und beschädigte Store-Einträge fail-closed ab", async () => {
    expect(validiereGuthabenSnapshot({ prepaidEuro: -1, quelle: "x", stichtagIso: JETZT }).ok).toBe(false);
    expect(validiereGuthabenSnapshot({ prepaidEuro: 10, stichtagIso: JETZT }).ok).toBe(false);
    expect(
      validiereGuthabenSnapshot({
        prepaidEuro: 10,
        gcpGuthabenEuro: 20,
        anrechenbarkeitStatus: "teilweise",
        gcpGuthabenAnrechenbarEuro: 30,
        quelle: "x",
        stichtagIso: JETZT,
      }).ok,
    ).toBe(false);
    expect(
      validiereGuthabenSnapshot({
        prepaidEuro: 10,
        quelle: "x",
        stichtagIso: "2027-01-15T00:00:00Z",
      }, { jetzt: JETZT }).ok,
    ).toBe(false);

    const store = erzeugeSpeicher();
    await store.setJSON(GUTHABEN_SCHLUESSEL, { ungueltig: true });
    const defekt = await ladeGuthabenStatus(store, { jetzt: JETZT });
    expect(defekt.konfiguriert).toBe(false);
    expect(defekt.status).toBe("fehler");
    expect(defekt.verfuegbarGesichertEuro).toBeNull();
  });
});
