/* ==========================================================================
   P34-W06 — Mehrseiten-PDF-OCR (`pdftoppm` → `tesseract`) & Vorschau-Verdrahtung

   Prüft:
     1. Mehrseitiger `pdftoppm -png`-Strom wird im Arbeitsspeicher in einzelne
        PNG-Seiten zerlegt und je Seite einzeln an `tesseract stdin stdout`
        übergeben (keine Temp-Dateien, keine still verlorenen Folgeseiten).
     2. Zusammengeführtes TSV enthält genau eine Kopfzeile, fortlaufendes
        `page_num` und nicht überlappende `top`-Koordinaten, sodass
        `erkenneTabellenStruktur` alle Seiten sauber in Reihenfolge erkennt.
     3. Strikte fail-closed-Ablehnung fehlerhafter/abgeschnittener/überzähliger
        PNG-Ströme sowie kumulativer Frist-, Byte- und Koordinatengrenzen.
     4. Keine Host-Pfade oder Rohtexte in `LokaleVerarbeitungFehler`.
     5. `lagebild.jsx` verdrahtet `onZuordnungBestaetigen` und `onVerworfen`
        ausschließlich als Vorschau-Bestätigung ohne stille Planänderung,
        ohne Token-/Literalverstoß und unter Beibehaltung von `ALTPLAN_UPLOAD_AN=false`.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  LOKAL_CODES,
  LokaleVerarbeitungFehler,
  erzeugeLokaleOcrEngine,
  erkenneTabellenStruktur,
} from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import { ALTPLAN_UPLOAD_AN } from "../server/funktionen/altplan-upload.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const TSV_KOPF = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext";

function pngChunk(typ, daten) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(daten.length, 0);
  const name = Buffer.from(typ, "latin1");
  const crc = Buffer.from([0xde, 0xad, 0xbe, 0xef]);
  return Buffer.concat([len, name, daten, crc]);
}

function baueSynthetischesPng(markerByte, { ihdrLen = 13, iendLen = 0, ohneIend = false, breite = 1, hoehe = 1 } = {}) {
  const ihdr = Buffer.alloc(ihdrLen, markerByte);
  if (ihdrLen === 13) {
    ihdr.writeUInt32BE(breite, 0);
    ihdr.writeUInt32BE(hoehe, 4);
  }
  const idat = Buffer.from([markerByte, 0x01, 0x02, 0x03]);
  const teile = [PNG_SIG, pngChunk("IHDR", ihdr), pngChunk("IDAT", idat)];
  if (!ohneIend) {
    teile.push(pngChunk("IEND", Buffer.alloc(iendLen, 0)));
  }
  return Buffer.concat(teile);
}

afterEach(() => {
  vi.useRealTimers();
});

describe("P34-W06 — Mehrseiten-PDF-OCR (pdftoppm → PNG-Zerlegung → tesseract)", () => {
  it("OCRt alle Seiten eines mehrseitigen pdftoppm-Stroms einzeln und führt TSV ohne Zeilenkollision zusammen", async () => {
    const seite1 = baueSynthetischesPng(0x11);
    const seite2 = baueSynthetischesPng(0x22);
    const seite3 = baueSynthetischesPng(0x33);
    const kombiniert = Buffer.concat([seite1, seite2, seite3]);

    const tsvSeiten = [
      [
        TSV_KOPF,
        "5\t1\t1\t1\t1\t1\t10\t10\t40\t12\t95\tName",
        "5\t1\t1\t1\t1\t2\t120\t10\t60\t12\t95\t2027-01-01",
        "5\t1\t1\t1\t2\t1\t10\t40\t40\t12\t93\tAnna",
        "5\t1\t1\t1\t2\t2\t120\t40\t20\t12\t94\tF",
      ].join("\n"),
      [
        TSV_KOPF,
        "5\t1\t1\t1\t1\t1\t10\t10\t40\t12\t91\tBerta",
        "5\t1\t1\t1\t1\t2\t120\t10\t20\t12\t90\tS",
      ].join("\n"),
      [
        TSV_KOPF,
        "5\t1\t1\t1\t1\t1\t10\t10\t40\t12\t89\tClara",
        "5\t1\t1\t1\t1\t2\t120\t10\t20\t12\t88\tN",
      ].join("\n"),
    ];

    const aufrufe = [];
    const ocrEingaben = [];
    let ppmArgs = null;
    let ppmEncoding = null;

    const engine = erzeugeLokaleOcrEngine({
      seitenMax: 5,
      ausfuehren: async (bin, args, opts) => {
        aufrufe.push(bin);
        if (bin === "pdftotext") return { code: 0, stdout: "   " };
        if (bin === "pdftoppm") {
          ppmArgs = args;
          ppmEncoding = opts.encoding;
          return { code: 0, stdout: kombiniert };
        }
        const idx = ocrEingaben.length;
        ocrEingaben.push(opts.input);
        return { code: 0, stdout: tsvSeiten[idx] };
      },
    });

    const erg = await engine({ mime: "application/pdf", bytes: Buffer.from("%PDF-1.4\n%%EOF", "latin1") });
    expect(erg.format).toBe("tsv");
    expect(erg.quelle).toBe("tesseract");
    expect(aufrufe).toEqual(["pdftotext", "pdftoppm", "tesseract", "tesseract", "tesseract"]);
    expect(ppmArgs).toEqual(["-png", "-r", "200", "-l", "5", "-", "-"]);
    expect(ppmEncoding).toBe("buffer");
    expect(ocrEingaben).toHaveLength(3);
    expect(ocrEingaben[0].equals(seite1)).toBe(true);
    expect(ocrEingaben[1].equals(seite2)).toBe(true);
    expect(ocrEingaben[2].equals(seite3)).toBe(true);

    const kopfZeilen = erg.inhalt.split("\n").filter((z) => z.startsWith("level\tpage_num\t"));
    expect(kopfZeilen).toHaveLength(1);
    const seitenNummern = [...new Set(
      erg.inhalt.split("\n").slice(1).filter(Boolean).map((z) => z.split("\t")[1]),
    )];
    expect(seitenNummern).toEqual(["1", "2", "3"]);

    const tab = erkenneTabellenStruktur(erg);
    expect(tab.kopfzeile).toEqual(["Name", "2027-01-01"]);
    expect(tab.zeilen).toEqual([
      ["Anna", "F"],
      ["Berta", "S"],
      ["Clara", "N"],
    ]);
  });

  it("behält Folgeseiten auch bei leerer erster Seite (nur TSV-Kopfzeile)", async () => {
    const kombiniert = Buffer.concat([baueSynthetischesPng(0x01), baueSynthetischesPng(0x02)]);
    let nr = 0;
    const engine = erzeugeLokaleOcrEngine({
      ausfuehren: async (bin) => {
        if (bin === "pdftotext") return { code: 0, stdout: "" };
        if (bin === "pdftoppm") return { code: 0, stdout: kombiniert };
        nr += 1;
        return nr === 1
          ? { code: 0, stdout: `${TSV_KOPF}\n` }
          : { code: 0, stdout: `${TSV_KOPF}\n5\t1\t1\t1\t1\t1\t10\t10\t40\t12\t92\tName\n5\t1\t1\t1\t1\t2\t120\t10\t60\t12\t92\t2027-01-02\n` };
      },
    });
    const erg = await engine({ mime: "application/pdf", bytes: Buffer.from("%PDF-1.4\n%%EOF", "latin1") });
    const datenZeilen = erg.inhalt.split("\n").slice(1).filter(Boolean);
    expect(datenZeilen.every((z) => z.split("\t")[1] === "2")).toBe(true);
    expect(erkenneTabellenStruktur(erg).kopfzeile).toEqual(["Name", "2027-01-02"]);
  });

  it("weist beschädigte, abgeschnittene, verunreinigte oder überzählige PNG-Ströme fail-closed ab", async () => {
    const fehlerFaelle = [
      ["ohne IEND", baueSynthetischesPng(0x10, { ohneIend: true })],
      ["Anhang nach PNG", Buffer.concat([baueSynthetischesPng(0x10), Buffer.from("REST")])],
      ["Vorspann vor PNG", Buffer.concat([Buffer.from("WARN"), baueSynthetischesPng(0x10)])],
      ["IHDR ungültige Länge", baueSynthetischesPng(0x10, { ihdrLen: 12 })],
      ["IHDR Breite/Höhe zu groß", baueSynthetischesPng(0x10, { breite: 20_000, hoehe: 20_000 })],
      ["IHDR Pixelbudget überschritten", baueSynthetischesPng(0x10, { breite: 10_000, hoehe: 10_000 })],
      ["IHDR Breite 0", baueSynthetischesPng(0x10, { breite: 0, hoehe: 1 })],
      ["IEND ungültige Länge", baueSynthetischesPng(0x10, { iendLen: 4 })],
      ["mehr als seitenMax", Buffer.concat([baueSynthetischesPng(0x01), baueSynthetischesPng(0x02), baueSynthetischesPng(0x03)])],
    ];
    for (const [name, buf] of fehlerFaelle) {
      let tesseractAufrufe = 0;
      const engine = erzeugeLokaleOcrEngine({
        seitenMax: 2,
        ausfuehren: async (bin) => {
          if (bin === "pdftotext") return { code: 0, stdout: "" };
          if (bin === "pdftoppm") return { code: 0, stdout: buf };
          tesseractAufrufe += 1;
          return { code: 0, stdout: TSV_KOPF };
        },
      });
      await expect(
        engine({ mime: "application/pdf", bytes: Buffer.from("%PDF-1.4\n%%EOF", "latin1") }),
        name,
      ).rejects.toMatchObject({ code: LOKAL_CODES.FEHLER });
      expect(tesseractAufrufe, name).toBe(0);
    }
  });

  it("erzwingt kumulatives Fristbudget und kumulatives Ausgabebyte-Budget über alle Seiten", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-26T00:00:00.000Z"));
    const kombiniert = Buffer.concat([baueSynthetischesPng(0x0a), baueSynthetischesPng(0x0b)]);

    /* 1. Frist läuft nach Seite 1 ab -> Seite 2 darf nicht mehr starten. */
    const fristen = [];
    const engineFrist = erzeugeLokaleOcrEngine({
      fristMs: 500,
      ausfuehren: async (bin, _args, opts) => {
        if (bin === "pdftotext") return { code: 0, stdout: "" };
        if (bin === "pdftoppm") return { code: 0, stdout: kombiniert };
        fristen.push(opts.fristMs);
        vi.advanceTimersByTime(500);
        return { code: 0, stdout: `${TSV_KOPF}\n` };
      },
    });
    await expect(
      engineFrist({ mime: "application/pdf", bytes: Buffer.from("%PDF-1.4\n%%EOF", "latin1") }),
    ).rejects.toMatchObject({ code: LOKAL_CODES.FRIST });
    expect(fristen).toEqual([500]);

    /* 2. Restfrist sinkt streng monoton zwischen Seite 1 und Seite 2. */
    const restFristen = [];
    const engineRest = erzeugeLokaleOcrEngine({
      fristMs: 1000,
      ausfuehren: async (bin, _args, opts) => {
        if (bin === "pdftotext") return { code: 0, stdout: "" };
        if (bin === "pdftoppm") return { code: 0, stdout: kombiniert };
        restFristen.push(opts.fristMs);
        vi.advanceTimersByTime(250);
        return { code: 0, stdout: `${TSV_KOPF}\n` };
      },
    });
    await engineRest({ mime: "application/pdf", bytes: Buffer.from("%PDF-1.4\n%%EOF", "latin1") });
    expect(restFristen).toEqual([1000, 750]);

    /* 3. Kumulatives Byte-Budget sperrt zu große Gesamtausgabe (auch wenn Mock maxBytes ignoriert). */
    const block = "A".repeat(580);
    const maxBytesLog = [];
    const engineBytes = erzeugeLokaleOcrEngine({
      maxAusgabeBytes: 1024,
      ausfuehren: async (bin, _args, opts) => {
        if (bin === "pdftotext") return { code: 0, stdout: "" };
        if (bin === "pdftoppm") return { code: 0, stdout: kombiniert };
        maxBytesLog.push(opts.maxBytes);
        return { code: 0, stdout: block };
      },
    });
    await expect(
      engineBytes({ mime: "application/pdf", bytes: Buffer.from("%PDF-1.4\n%%EOF", "latin1") }),
    ).rejects.toMatchObject({ code: LOKAL_CODES.FEHLER });
    expect(maxBytesLog).toEqual([1024, 444]);
  });

  it("sperrt Koordinatenüberlauf und gibt bei Werkzeugfehlern keine Host-Pfade oder Secrets preis", async () => {
    const kombiniert = Buffer.concat([baueSynthetischesPng(0x01), baueSynthetischesPng(0x02)]);
    const engineUeberlauf = erzeugeLokaleOcrEngine({
      ausfuehren: async (bin) => {
        if (bin === "pdftotext") return { code: 0, stdout: "" };
        if (bin === "pdftoppm") return { code: 0, stdout: kombiniert };
        return { code: 0, stdout: `${TSV_KOPF}\n5\t1\t1\t1\t1\t1\t10\t999950\t40\t100\t90\tLang\n` };
      },
    });
    await expect(
      engineUeberlauf({ mime: "application/pdf", bytes: Buffer.from("%PDF-1.4\n%%EOF", "latin1") }),
    ).rejects.toMatchObject({ code: LOKAL_CODES.FEHLER });

    /* Ungültiges/negatives top -> fail-closed (nie unverschoben weiterreichen). */
    const engineBadTop = erzeugeLokaleOcrEngine({
      ausfuehren: async (bin) => {
        if (bin === "pdftotext") return { code: 0, stdout: "" };
        if (bin === "pdftoppm") return { code: 0, stdout: kombiniert };
        return { code: 0, stdout: `${TSV_KOPF}\n5\t1\t1\t1\t1\t1\t10\t-5\t40\t12\t90\tBad\n` };
      },
    });
    await expect(
      engineBadTop({ mime: "application/pdf", bytes: Buffer.from("%PDF-1.4\n%%EOF", "latin1") }),
    ).rejects.toMatchObject({ code: LOKAL_CODES.FEHLER });

    /* Zu kurze TSV-Zeile (<12 Spalten) wird verworfen statt unverschoben übernommen. */
    let seite = 0;
    const engineKurz = erzeugeLokaleOcrEngine({
      ausfuehren: async (bin) => {
        if (bin === "pdftotext") return { code: 0, stdout: "" };
        if (bin === "pdftoppm") return { code: 0, stdout: kombiniert };
        seite += 1;
        return seite === 1
          ? { code: 0, stdout: `${TSV_KOPF}\n5\t1\t1\tZU_KURZ\n5\t1\t1\t1\t1\t1\t10\t10\t40\t12\t95\tName\n5\t1\t1\t1\t1\t2\t120\t10\t60\t12\t95\t2027-01-01\n` }
          : { code: 0, stdout: `${TSV_KOPF}\n5\t1\t1\t1\t1\t1\t10\t10\t40\t12\t93\tAnna\n5\t1\t1\t1\t1\t2\t120\t10\t20\t12\t94\tF\n` };
      },
    });
    const ergKurz = await engineKurz({ mime: "application/pdf", bytes: Buffer.from("%PDF-1.4\n%%EOF", "latin1") });
    expect(ergKurz.inhalt).not.toContain("ZU_KURZ");
    expect(erkenneTabellenStruktur(ergKurz).zeilen).toEqual([["Anna", "F"]]);

    const engineLeak = erzeugeLokaleOcrEngine({
      ausfuehren: async (bin) => {
        if (bin === "pdftotext") return { code: 0, stdout: "" };
        if (bin === "pdftoppm") return { code: 2, stdout: Buffer.alloc(0), stderr: "/etc/secret/hostpath SECRET_TOKEN_XYZ" };
        return { code: 0, stdout: "" };
      },
    });
    let gefangen = null;
    try {
      await engineLeak({ mime: "application/pdf", bytes: Buffer.from("%PDF-1.4\n%%EOF", "latin1") });
    } catch (e) {
      gefangen = e;
    }
    expect(gefangen).toBeInstanceOf(LokaleVerarbeitungFehler);
    expect(gefangen.code).toBe(LOKAL_CODES.FEHLER);
    expect(gefangen.message).toBe("Lokale Verarbeitung nicht verfügbar.");
    expect(gefangen.message).not.toContain("/etc/secret/hostpath");
    expect(gefangen.message).not.toContain("SECRET_TOKEN_XYZ");
  });
});

describe("P34-W06 — Lagebild onZuordnungBestaetigen (strikt Vorschau-only)", () => {
  it("verdrahtet Bestätigung/Verwerfen ohne stille Planmutation, ohne Schalter-Bypass und ohne Design-Literale", () => {
    expect(ALTPLAN_UPLOAD_AN).toBe(false);
    const src = readFileSync(path.join(WURZEL, "src/ansichten/lagebild.jsx"), "utf8");
    expect(src).toContain("{darfAltplanUpload && altplanUploadStatus && (");
    expect(src).toContain("<AltplanUploadPanel initialStatus={altplanUploadStatus}");
    expect(src).toContain("onZuordnungBestaetigen={bestaetigeAltplanVorschau}");
    expect(src).toContain("onVerworfen={verwerfeAltplanVorschau}");
    expect(src).toContain("payload.bestaetigt !== true");
    expect(src).toContain("Vorschau ausdrücklich bestätigt (nur Vorschau, kein Produktivplan geändert)");

    const fnStart = src.indexOf("const bestaetigeAltplanVorschau =");
    const fnEnde = src.indexOf("const uebernimmAltplanEntwurf =", fnStart);
    expect(fnStart).toBeGreaterThan(-1);
    expect(fnEnde).toBeGreaterThan(fnStart);
    const block = src.slice(fnStart, fnEnde);
    expect(block).not.toMatch(/\b(akt|bestand|sitz\.mandant)\b/);
    const ueberEnde = src.indexOf("const verwerfeAltplanVorschau =", fnEnde);
    expect(ueberEnde).toBeGreaterThan(fnEnde);
    expect(src.slice(fnEnde, ueberEnde)).not.toMatch(/\b(bestand|sitz\.mandant)\b/);

    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(src).not.toMatch(/\brgba?\s*\(/i);
    expect(src).not.toMatch(/borderRadius\s*:\s*\d/);
    expect(src).not.toMatch(/\btransition\b/i);
  });
});
