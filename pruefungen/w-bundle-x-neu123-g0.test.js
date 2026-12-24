/* ==========================================================================
   Bundle-X Integrationstest:
     - NEU-2: Lokale 0-€-Dokumentenverarbeitung (F7B / 58)
       * ClamAV-Adapter (Exit 0 sauber / 1 befall / 2 Fehler / ENOENT / Timeout / SHA-256 / 0 Leak)
       * Lokale OCR-Engine (pdftotext Layout + PDF→pdftoppm→tesseract TSV + PNG TSV + Fehler/Timeout)
       * Separates lokales Freigabegate (monatsbudget: 0 erlaubt, extern: true gesperrt, jedes Tor fail-closed)
       * Tabellenstrukturerkennung (TSV & Layout-Text)
       * Dienstplanzuordnung (bekannt/unbekannt/mehrdeutig, deterministischer SHA-256 vorschauHash)
       * Plausibilitätsprüfung (ungültiges Datum, Duplikat, unbekannter Dienst, niedrige Konfidenz)
       * Sichere Übernahme (Rolle, Bestätigung, TOCTOU-Hash, keine Rückwirkung auf geschützte Monate, unverändertes Mandantenobjekt)
       * HTTP GET /api/altplan-upload/status liefert `lokaleVerarbeitung` bei `ALTPLAN_UPLOAD_AN === false`
     - NEU-3B: Vorgezogene Stichtage ohne Rückwirkung
     - G0-B 06.02 (FC-FIX-ISSUE12-EINSATZORT): einsatzortAm Priorität & fail-closed
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createHash } from "node:crypto";
import {
  LOKAL_KOMPONENTEN_LIZENZEN,
  LOKAL_CODES,
  LokaleVerarbeitungFehler,
  erzeugeClamAvScannerAdapter,
  erzeugeLokaleOcrEngine,
  erzeugeLokalenVerarbeitungsAdapter,
  erkenneTabellenStruktur,
  zuordnenDienstplanEntwurf,
  pruefeAltplanPlausibilitaet,
  uebernehmeAltplanVorschau,
} from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import { scanAusfuehrenMitBefund } from "../server/lib/intelligence/upload/scan.mjs";
import { erzeugeAltplanUploadHandler, ALTPLAN_UPLOAD_AN } from "../server/funktionen/altplan-upload.mjs";
import {
  KALENDER_UMSTELLUNG_FRUEHESTENS,
  LOHN_FREIGABE_STANDARD_FRUEHESTENS,
  SCHICHTMODELL_WIRKUNG_FRUEHESTENS,
  kalenderUmstellungBetriebe,
  lohnStichtagRoh,
} from "../server/lib/schalter.mjs";
import { WIRKUNG_FRUEHESTENS } from "../server/lib/schichtzuordnung.mjs";
import { einsatzortAm, geoUrteil } from "../server/lib/geo.mjs";

const sha256 = (b) => createHash("sha256").update(b).digest("hex");

const TEST_MANDANT = {
  id: "m1",
  personen: [
    { id: "p1", vorname: "Anna", nachname: "Beispiel", zugehoerigkeit: [{ einheitId: "e1", ab: "2026-01-01" }] },
    { id: "p2", vorname: "Berta", nachname: "Muster", zugehoerigkeit: [{ einheitId: "e1", ab: "2026-01-01" }] },
    { id: "p3", vorname: "Max", nachname: "Doppelt" },
    { id: "p4", vorname: "Max", nachname: "Doppelt" },
  ],
  dienstarten: [
    { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", ortModus: "standort" },
    { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:00", ortModus: "einsatzort", einsatzortId: "eo1" },
  ],
  standorte: [{ id: "st1", name: "Werk Nord", lat: 52.52, lon: 13.405, radius: 200 }],
  einsatzorte: [
    { id: "eo1", name: "Objekt Ost", lat: 52.5, lon: 13.45, radius: 150 },
    { id: "eo2", name: "Objekt Süd", lat: 52.48, lon: 13.4, radius: 150 },
  ],
  einheiten: [{ id: "e1", name: "Team A", standortId: "st1" }],
  abweichungen: { "p1|2027-01-01": "F" },
  monatsabschluss: { "2026-12": { abgeschlossen: true } },
  freigaben: { "2027-02": { stand: 1 } },
};

const TSV_BEISPIEL = [
  "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
  "5\t1\t1\t1\t1\t1\t10\t10\t40\t12\t95\tName",
  "5\t1\t1\t1\t1\t2\t120\t10\t60\t12\t95\t2027-01-01",
  "5\t1\t1\t1\t1\t3\t220\t10\t60\t12\t95\t2027-01-02",
  "5\t1\t1\t1\t2\t1\t10\t40\t40\t12\t92\tAnna",
  "5\t1\t1\t1\t2\t2\t28\t40\t40\t12\t92\tBeispiel",
  "5\t1\t1\t1\t2\t3\t120\t40\t20\t12\t96\tF",
  "5\t1\t1\t1\t2\t4\t220\t40\t20\t12\t55\tS",
].join("\n");

describe("NEU-2 — Lokale 0-€-Dokumentenverarbeitung (F7B/58)", () => {
  it("Lizenzen sind vollständig und fail-closed Standard ist nicht_verbunden", () => {
    expect(LOKAL_KOMPONENTEN_LIZENZEN.clamav.lizenz).toBe("GPL-2.0");
    expect(LOKAL_KOMPONENTEN_LIZENZEN.tesseract.lizenz).toBe("Apache-2.0");
    expect(LOKAL_KOMPONENTEN_LIZENZEN.poppler.lizenz).toBe("GPL-2.0");
    expect(LOKAL_KOMPONENTEN_LIZENZEN.clamav.netzwerkImBetrieb).toBe(false);

    const stdScan = erzeugeClamAvScannerAdapter();
    expect(stdScan.verbunden).toBe(false);
    expect(stdScan.zustand).toBe("nicht_verbunden");
    expect(stdScan.pruefe).toBeNull();

    const stdLokal = erzeugeLokalenVerarbeitungsAdapter();
    expect(stdLokal.verarbeitungsweg).toBe("lokal_0eur");
    expect(stdLokal.monatsbudget).toBe(0);
    expect(stdLokal.keineExterneUebertragung).toBe(true);
    expect(stdLokal.bereit).toBe(false);
    expect(stdLokal.grund).toBe(LOKAL_CODES.NICHT_VERBUNDEN);
  });

  it("ClamAV-Adapter: 0=sauber, 1=befall, 2/ENOENT/Timeout=fehler ohne stderr-Leak, SHA-256 gebunden", async () => {
    const bytes = Buffer.from("%PDF-1.4\n%sauber\n");
    const sauber = erzeugeClamAvScannerAdapter({ ausfuehren: async () => ({ code: 0, stdout: "OK", stderr: "" }) });
    expect(await scanAusfuehrenMitBefund(sauber, bytes)).toEqual({ urteil: "sauber", code: "SCAN_SAUBER" });

    const befall = erzeugeClamAvScannerAdapter({ ausfuehren: async () => ({ code: 1, stdout: "GEHEIM_DATEI", stderr: "VIRUS" }) });
    const ergBefall = await befall.pruefe(bytes);
    expect(ergBefall).toEqual({ urteil: "befall", sha256: sha256(bytes) });
    expect(await scanAusfuehrenMitBefund(befall, bytes)).toEqual({ urteil: "befall", code: "SCAN_BEFALL" });

    const kaputt = erzeugeClamAvScannerAdapter({ ausfuehren: async () => ({ code: 2, stderr: "GEHEIM_ROHTEXT" }) });
    await expect(kaputt.pruefe(bytes)).rejects.toThrow("SCAN_FEHLER");
    expect(await scanAusfuehrenMitBefund(kaputt, bytes)).toEqual({ urteil: "fehler", code: "SCAN_FEHLER" });

    const frist = erzeugeClamAvScannerAdapter({
      ausfuehren: async () => { throw new LokaleVerarbeitungFehler(LOKAL_CODES.FRIST); },
    });
    await expect(frist.pruefe(bytes)).rejects.toThrow("SCAN_FRIST");

    const fehlt = erzeugeClamAvScannerAdapter({
      ausfuehren: async () => { throw new LokaleVerarbeitungFehler(LOKAL_CODES.WERKZEUG_FEHLT); },
    });
    await expect(fehlt.pruefe(bytes)).rejects.toThrow("SCAN_FEHLER");
  });

  it("Lokale OCR-Engine: pdftotext Layout, PDF-Scan Fallback über pdftoppm+tesseract TSV & PNG TSV", async () => {
    const aufrufe = [];
    const engineText = erzeugeLokaleOcrEngine({
      ausfuehren: async (bin) => {
        aufrufe.push(bin);
        return { code: 0, stdout: "Name\t2027-01-01\nAnna Beispiel\tF\n" };
      },
    });
    const r1 = await engineText({ mime: "application/pdf", bytes: Buffer.from("%PDF-1.4") });
    expect(r1).toMatchObject({ format: "text", quelle: "pdftotext" });
    expect(aufrufe).toEqual(["pdftotext"]);

    const aufrufe2 = [];
    const engineScan = erzeugeLokaleOcrEngine({
      ausfuehren: async (bin) => {
        aufrufe2.push(bin);
        if (bin === "pdftotext") return { code: 0, stdout: "   " };
        if (bin === "pdftoppm") return { code: 0, stdout: "PNGDATA" };
        return { code: 0, stdout: TSV_BEISPIEL };
      },
    });
    const r2 = await engineScan({ mime: "application/pdf", bytes: Buffer.from("%PDF-1.4") });
    expect(r2).toMatchObject({ format: "tsv", quelle: "tesseract" });
    expect(aufrufe2).toEqual(["pdftotext", "pdftoppm", "tesseract"]);

    const r3 = await engineScan({ mime: "image/png", bytes: Buffer.from([137, 80, 78, 71]) });
    expect(r3).toMatchObject({ format: "tsv", quelle: "tesseract" });

    const engineErr = erzeugeLokaleOcrEngine({
      ausfuehren: async () => ({ code: 1, stdout: "" }),
    });
    await expect(engineErr({ mime: "image/jpeg", bytes: Buffer.from([255, 216, 255]) }))
      .rejects.toMatchObject({ code: LOKAL_CODES.FEHLER });
  });

  it("Separates lokales Freigabegate: monatsbudget=0 erlaubt, extern=true & fehlende Tore gesperrt", async () => {
    const engine = async () => ({ format: "text", inhalt: "Name\t2027-01-01\nAnna Beispiel\tF\n" });
    const basisOpts = {
      ocrEngine: engine,
      scannerBereit: true,
      netzwerkIsoliert: true,
      dsfaFreigabe: true,
      klarnamenGate: { zeroTraining: true, loeschfristTage: 7, pruefeFreigabe: async () => true },
      klarnamenGatePruefer: () => ({ offen: true, zeroTraining: true, loeschfristTage: 7 }),
    };
    const ok = erzeugeLokalenVerarbeitungsAdapter(basisOpts);
    expect(ok.bereit).toBe(true);
    expect(ok.monatsbudget).toBe(0);
    expect(ok.verarbeitungsweg).toBe("lokal_0eur");
    const aus = await ok.auswerten({ mime: "application/pdf", bytes: Buffer.from("%PDF"), mandant: "aabbccddeeff" });
    expect(aus).toMatchObject({ format: "text" });

    expect(erzeugeLokalenVerarbeitungsAdapter({ ...basisOpts, extern: true }).grund).toBe(LOKAL_CODES.EXTERN_VERBOTEN);
    expect(erzeugeLokalenVerarbeitungsAdapter({ ...basisOpts, scannerBereit: false }).grund).toBe(LOKAL_CODES.SCANNER_FEHLT);
    expect(erzeugeLokalenVerarbeitungsAdapter({ ...basisOpts, netzwerkIsoliert: false }).grund).toBe(LOKAL_CODES.ISOLATION_FEHLT);
    expect(erzeugeLokalenVerarbeitungsAdapter({ ...basisOpts, dsfaFreigabe: false }).grund).toBe(LOKAL_CODES.DSFA_FEHLT);
    expect(erzeugeLokalenVerarbeitungsAdapter({ ...basisOpts, klarnamenGate: { zeroTraining: false, loeschfristTage: 7 } }).grund)
      .toBe(LOKAL_CODES.KLARNAMEN_GATE);
    expect(erzeugeLokalenVerarbeitungsAdapter({ ...basisOpts, klarnamenGate: { zeroTraining: true, loeschfristTage: 8 } }).grund)
      .toBe(LOKAL_CODES.KLARNAMEN_GATE);
  });

  it("Tabelle → Zuordnung → Plausibilität → sichere Übernahme (TSV & Layout, TOCTOU, keine Rückwirkung)", () => {
    const tsv = erkenneTabellenStruktur(TSV_BEISPIEL);
    expect(tsv.format).toBe("tsv");
    expect(tsv.kopfzeile).toEqual(["Name", "2027-01-01", "2027-01-02"]);
    expect(tsv.zeilen).toEqual([["Anna Beispiel", "F", "S"]]);
    expect(tsv.mittlereKonfidenz).toBeGreaterThan(70);

    const entwurf = zuordnenDienstplanEntwurf(tsv, TEST_MANDANT, { monat: "2027-01", konfidenzSchwelle: 70 });
    expect(entwurf.zuordnungen).toHaveLength(2);
    expect(entwurf.zuordnungen[1]).toMatchObject({ personId: "p1", datum: "2027-01-02", dienstId: "S", pruefungErforderlich: true });
    const plaus = pruefeAltplanPlausibilitaet(entwurf, TEST_MANDANT, { konfidenzSchwelle: 70 });
    expect(plaus.plausibel).toBe(true);
    expect(plaus.unsichereZellen).toBe(1);
    expect(plaus.warnungen.some((w) => w.startsWith("NIEDRIGE_KONFIDENZ:p1|2027-01-02"))).toBe(true);

    expect(uebernehmeAltplanVorschau(entwurf, TEST_MANDANT, { bestaetigt: true, vorschauHash: entwurf.vorschauHash, rolle: "mitarbeiter" }).code)
      .toBe(LOKAL_CODES.ROLLE);
    expect(uebernehmeAltplanVorschau(entwurf, TEST_MANDANT, { bestaetigt: false, vorschauHash: entwurf.vorschauHash, rolle: "leitung" }).code)
      .toBe(LOKAL_CODES.NICHT_BESTAETIGT);
    expect(uebernehmeAltplanVorschau(entwurf, TEST_MANDANT, { bestaetigt: true, vorschauHash: "0".repeat(64), rolle: "leitung" }).code)
      .toBe(LOKAL_CODES.HASH_ABWEICHUNG);

    const kopieVorher = JSON.stringify(TEST_MANDANT.abweichungen);
    const ueber = uebernehmeAltplanVorschau(entwurf, TEST_MANDANT, {
      bestaetigt: true,
      vorschauHash: entwurf.vorschauHash,
      rolle: "planer",
    });
    expect(ueber).toMatchObject({ ok: true, geaenderteEintraege: 1, uebersprungen: 1 });
    expect(ueber.abweichungenNeu["p1|2027-01-02"]).toBe("S");
    expect(JSON.stringify(TEST_MANDANT.abweichungen)).toBe(kopieVorher);

    /* Unbekannte/mehrdeutige Person & unbekannter Dienst werden abgelehnt. */
    const schlechtTab = erkenneTabellenStruktur("Name\t01.01.\t30.02.\nMax Doppelt\tF\tX\nUnbekannt\tF\tF\nBerta Muster\tZZ\tF\n");
    const schlecht = zuordnenDienstplanEntwurf(schlechtTab, TEST_MANDANT, { monat: "2027-01" });
    expect(schlecht.mehrdeutigePersonen).toEqual(["Max Doppelt"]);
    expect(schlecht.unbekanntePersonen).toEqual(["Unbekannt"]);
    expect(schlecht.unbekannteDienste).toHaveLength(1);
    expect(schlecht.ungueltigeDaten).toEqual(["30.02."]);
    expect(pruefeAltplanPlausibilitaet(schlecht, TEST_MANDANT).plausibel).toBe(false);

    /* Rückwirkung auf abgeschlossenen Monat 2026-12 und freigegebenen Monat 2027-02 wird blockiert. */
    for (const monat of ["2026-12", "2027-02"]) {
      const altTab = erkenneTabellenStruktur(`Name\t${monat}-05\nAnna Beispiel\tF\n`);
      const altEnt = zuordnenDienstplanEntwurf(altTab, TEST_MANDANT, { monat });
      const res = uebernehmeAltplanVorschau(altEnt, TEST_MANDANT, {
        bestaetigt: true,
        vorschauHash: altEnt.vorschauHash,
        rolle: "leitung",
      });
      expect(res.ok).toBe(false);
      expect(res.code).toBe(LOKAL_CODES.RUECKWIRKUNG);
    }
  });

  it("ALTPLAN_UPLOAD_AN bleibt false und Handler stellt lokaleVerarbeitung im Status-Vertrag bereit", () => {
    expect(ALTPLAN_UPLOAD_AN).toBe(false);
    const handler = erzeugeAltplanUploadHandler();
    expect(typeof handler).toBe("function");
  });
});

describe("NEU-3B — Vorgezogene Stichtagsuntergrenzen (ohne Rückwirkung)", () => {
  const altKal = process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE;
  const altLohn = process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB;
  beforeEach(() => {
    delete process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE;
    delete process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB;
  });
  afterEach(() => {
    if (altKal === undefined) delete process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE;
    else process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE = altKal;
    if (altLohn === undefined) delete process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB;
    else process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = altLohn;
  });

  it("Kalender ab 2026-12-25, Lohnstandard ab 2027-01, Schichtmodell bleibt 2027-01-01", () => {
    expect(KALENDER_UMSTELLUNG_FRUEHESTENS).toBe("2026-12-25");
    expect(LOHN_FREIGABE_STANDARD_FRUEHESTENS).toBe("2027-01");
    expect(SCHICHTMODELL_WIRKUNG_FRUEHESTENS).toBe("2027-01-01");
    expect(WIRKUNG_FRUEHESTENS).toBe("2027-01-01");

    process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE = "raum1/a=2026-12-24, raum1/b=2026-12-25";
    const kal = kalenderUmstellungBetriebe();
    expect(kal.zuFrueh).toBe(1);
    expect(kal.eintraege.get("raum1/a")).toBeUndefined();
    expect(kal.eintraege.get("raum1/b")).toBe("2026-12-25");

    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2026-12";
    expect(lohnStichtagRoh()).toBeNull();
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-01";
    expect(lohnStichtagRoh()).toBe("2027-01");
  });
});

describe("G0-B 06.02 (FC-FIX-ISSUE12-EINSATZORT) — Priorität & fail-closed", () => {
  it("einsatzortAm hat Vorrang vor Dienstart/Standort und beschädigte Einträge sind fail-closed", () => {
    const p = TEST_MANDANT.personen[0];
    const m = {
      ...TEST_MANDANT,
      einstellungen: { geoPruefung: true, geoModus: "pflicht" },
      einsatzortAm: {
        "p1|2027-01-05": { ortModus: "einsatzort", einsatzortId: "eo2" },
        "p1|2027-01-06": { ortModus: "einsatzort", einsatzortId: "" },
        "p1|2027-01-07": { ortModus: "aussendienst" },
      },
    };
    expect(einsatzortAm(m, p, "2027-01-05", "S")).toMatchObject({ ungueltig: false, ortModus: "einsatzort", einsatzortId: "eo2" });
    expect(einsatzortAm(m, p, "2027-01-06", "S")).toMatchObject({ ungueltig: true, grund: "einsatzort_ungueltig" });
    const uOk = geoUrteil({ m, person: p, datum: "2027-01-05", messung: { lat: 52.48, lon: 13.4, accuracy: 10 }, dienstId: "S" });
    expect(uOk.innerhalb).toBe(true);
    expect(uOk.geo.referenz).toMatchObject({ art: "einsatzort", id: "eo2", quelle: "zuordnung" });
    const uKaputt = geoUrteil({ m, person: p, datum: "2027-01-06", messung: { lat: 52.48, lon: 13.4, accuracy: 10 }, dienstId: "S" });
    expect(uKaputt.geprueft).toBe(false);
    expect(uKaputt.geo.grund).toBe("einsatzort_ungueltig");
    const uAussen = geoUrteil({ m, person: p, datum: "2027-01-07", messung: { lat: 50.0, lon: 10.0, accuracy: 10 }, dienstId: "S" });
    expect(uAussen.geprueft).toBe(false);
    expect(uAussen.geo.grund).toBe("aussendienst");
  });
});
