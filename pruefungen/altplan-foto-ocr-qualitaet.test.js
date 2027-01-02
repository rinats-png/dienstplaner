/* ==========================================================================
   Altplanimport Foto/Scan-Qualität: Farbhinweise vor Graustufen,
   OCR-Verwechslungen (O/0, I/1, S/5), Perspektive/Schatten/Handschrift/Rand
   sowie gezielte alternative Segmentierung und offene Ausschnitte.
   Ausschließlich synthetische Testdaten, 0 externe APIs, 0 Netzwerkanfragen.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { deflateSync } from "node:zlib";
import {
  LOKAL_CODES,
  LOKAL_DATEITYPEN,
  PRUEFART_LOKAL_STRUKTUR,
  pruefeLokaleDokumentSicherheit,
  erzeugeLokaleOcrEngine,
  erkenneOcrVerwechslungen,
  erkenneTabellenStruktur,
  zuordnenDienstplanEntwurf,
  pruefeAltplanPlausibilitaet,
  sanitierePlausibilitaetFuerAntwort,
  verarbeiteAltplanDokumentLokal,
} from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";

const TSV_KOPF = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext";

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(typ, daten) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(daten.length, 0);
  const t = Buffer.from(typ, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, daten])), 0);
  return Buffer.concat([len, t, daten, crc]);
}

function baueRgbPng(breite, hoehe, rgb) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(breite, 0);
  ihdr.writeUInt32BE(hoehe, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc(hoehe * (1 + breite * 3));
  for (let y = 0; y < hoehe; y += 1) {
    const start = y * (1 + breite * 3) + 1;
    for (let x = 0; x < breite; x += 1) {
      raw[start + x * 3] = rgb[0];
      raw[start + x * 3 + 1] = rgb[1];
      raw[start + x * 3 + 2] = rgb[2];
    }
  }
  return Buffer.concat([sig, pngChunk("IHDR", ihdr), pngChunk("IDAT", deflateSync(raw)), pngChunk("IEND", Buffer.alloc(0))]);
}

function tsvZeile(nr, left, top, width, height, conf, text, seite = 1) {
  return `5\t${seite}\t1\t1\t1\t${nr}\t${left}\t${top}\t${width}\t${height}\t${conf}\t${text}`;
}

const BASIS_MANDANT = Object.freeze({
  personen: Object.freeze([
    Object.freeze({ id: "p1", personalnummer: "PN-104", vorname: "Anna", nachname: "Muster" }),
    Object.freeze({ id: "p2", personalnummer: "1102", vorname: "Berta", nachname: "Beispiel" }),
    Object.freeze({ id: "p3", personalnummer: "PN-504", vorname: "Clara", nachname: "Test" }),
  ]),
  dienstarten: Object.freeze([
    Object.freeze({ id: "d-f", kurz: "F", name: "Früh" }),
    Object.freeze({ id: "d-s", kurz: "S", name: "Spät" }),
    Object.freeze({ id: "d-s1", kurz: "S1", name: "Spät 1" }),
    Object.freeze({ id: "d-f0", kurz: "F0", name: "Früh 0" }),
  ]),
});

describe("Altplan Foto/Scan: Farbhinweise vor Graustufen und Originalkoordinaten", () => {
  it("sichert RGB-Farbhinweise auch bei In-Place-Graustufenmutation durch den OCR-Prozess", async () => {
    const rotesPng = baueRgbPng(10, 8, [220, 35, 35]);
    const originalKopie = Buffer.from(rotesPng);
    const engine = erzeugeLokaleOcrEngine({
      ausfuehren: async (_bin, _args, opts) => {
        // Simuliert destruktive Graustufenwandlung auf dem übergebenen Eingabepuffer
        opts.input.fill(0x80, Math.min(40, opts.input.length));
        return {
          code: 0,
          stdout: [
            TSV_KOPF,
            tsvZeile(1, 10, 10, 40, 12, 95, "Name"),
            tsvZeile(2, 120, 10, 60, 12, 94, "2027-01-01"),
          ].join("\n"),
        };
      },
    });
    const erg = await engine({ mime: "image/png", bytes: rotesPng });
    expect(rotesPng.equals(originalKopie)).toBe(true);
    expect(erg.farbhinweise).toMatchObject({
      verfuegbar: true,
      vorGraustufenErforderlich: true,
      bereitsGraustufen: false,
      koordinatenRaum: "original",
      originalGroesse: { breite: 10, hoehe: 8 },
    });
    expect(erg.farbhinweise.dominierendeFarben).toContain("rot");
  });

  it("sichert Farbhinweise und Originalkoordinaten pro Seite bei Scan-PDF und gemischtem PDF", async () => {
    const seiteRot = baueRgbPng(12, 10, [210, 30, 30]);
    const seiteGruen = baueRgbPng(12, 10, [30, 185, 55]);
    const kombiniert = Buffer.concat([seiteRot, seiteGruen]);

    const engineScan = erzeugeLokaleOcrEngine({
      seitenMax: 5,
      ausfuehren: async (bin) => {
        if (bin === "pdftotext") return { code: 0, stdout: "" };
        if (bin === "pdftoppm") return { code: 0, stdout: kombiniert };
        return {
          code: 0,
          stdout: [TSV_KOPF, tsvZeile(1, 10, 10, 40, 12, 92, "Name"), tsvZeile(2, 100, 10, 60, 12, 92, "2027-01-01")].join("\n"),
        };
      },
    });
    const scanErg = await engineScan({ mime: "application/pdf", bytes: Buffer.from("%PDF-1.4\n%%EOF", "latin1") });
    expect(scanErg.farbhinweiseSeiten).toHaveLength(2);
    expect(scanErg.farbhinweiseSeiten[0]).toMatchObject({ seite: 1, koordinatenRaum: "original", originalGroesse: { breite: 12, hoehe: 10 } });
    expect(scanErg.farbhinweiseSeiten[0].dominierendeFarben).toContain("rot");
    expect(scanErg.farbhinweiseSeiten[1]).toMatchObject({ seite: 2, koordinatenRaum: "original", originalGroesse: { breite: 12, hoehe: 10 } });
    expect(scanErg.farbhinweiseSeiten[1].dominierendeFarben).toContain("gruen");

    const xml = '<page width="600" height="800"><word xMin="10" yMin="10" xMax="60" yMax="22">Name</word></page>';
    const engineMix = erzeugeLokaleOcrEngine({
      regionenModus: true,
      bildSeiten: [1],
      ausfuehren: async (bin) => {
        if (bin === "pdftotext") return { code: 0, stdout: xml };
        if (bin === "pdftoppm") return { code: 0, stdout: baueRgbPng(300, 400, [20, 100, 220]) };
        return {
          code: 0,
          stdout: [TSV_KOPF, tsvZeile(1, 20, 20, 40, 12, 91, "F")].join("\n"),
        };
      },
    });
    const mixErg = await engineMix({ mime: "application/pdf", bytes: Buffer.from("%PDF-1.4\n%%EOF", "latin1") });
    expect(mixErg.farbhinweiseSeiten).toHaveLength(1);
    expect(mixErg.farbhinweiseSeiten[0]).toMatchObject({
      seite: 1,
      koordinatenRaum: "original",
      originalGroesse: { breite: 300, hoehe: 400 },
      pdfGroesse: { breite: 600, hoehe: 800 },
      skalaX: 2,
      skalaY: 2,
    });
    expect(mixErg.farbhinweiseSeiten[0].dominierendeFarben).toContain("blau");
  });

  it("überschreibt valide Vor-Graustufen-Farbhinweise nicht durch Graustufen-Sidecar-Antwort", () => {
    const blauesPng = baueRgbPng(6, 6, [25, 110, 220]);
    const verarb = verarbeiteAltplanDokumentLokal({
      mime: "image/png",
      bytes: blauesPng,
      mandant: BASIS_MANDANT,
      monat: "2027-01",
      ocrErgebnis: {
        format: "text",
        inhalt: "Personalnummer\t2027-01-01\nPN-104\tF\n",
        farbhinweise: { verfuegbar: true, bereitsGraustufen: true, anteilBunt: 0, dominierendeFarben: [], farbbereiche: [] },
      },
    });
    expect(verarb.farbhinweise).toMatchObject({
      verfuegbar: true,
      bereitsGraustufen: false,
      koordinatenRaum: "original",
      originalGroesse: { breite: 6, hoehe: 6 },
    });
    expect(verarb.farbhinweise.dominierendeFarben).toContain("blau");
  });

  it("meldet bei JPEG ehrlich kopf_nur ohne erfundene Farbwerte", async () => {
    const engine = erzeugeLokaleOcrEngine({
      ausfuehren: async () => ({ code: 0, stdout: `${TSV_KOPF}\n${tsvZeile(1, 10, 10, 40, 12, 95, "Name")}\n` }),
    });
    const erg = await engine({ mime: "image/jpeg", bytes: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]) });
    expect(erg.farbhinweise).toMatchObject({
      verfuegbar: false,
      methode: "kopf_nur",
      vorGraustufenErforderlich: true,
      koordinatenRaum: "original",
      dominierendeFarben: [],
    });
  });
});

describe("Altplan Foto/Scan: OCR-Verwechslungen (O/0, I/1, S/5) ohne stille Korrektur", () => {
  it("erkennt Lookalikes in Personalnummern, Uhrzeiten und Kürzeln präzise ohne Fehlalarme", () => {
    expect(erkenneOcrVerwechslungen("PN-1O4", { kontext: "personalnummer", bekannteWerte: ["PN-104"] })).toMatchObject({
      typ: "personalnummer",
      original: "PN-1O4",
      paare: ["O/0"],
      kandidaten: ["PN-104"],
      automatischKorrigiert: false,
    });
    expect(erkenneOcrVerwechslungen("1I02", { kontext: "personalnummer", bekannteWerte: ["1102"] })).toMatchObject({
      typ: "personalnummer",
      paare: ["I/1"],
      kandidaten: ["1102"],
      automatischKorrigiert: false,
    });
    expect(erkenneOcrVerwechslungen("PN-S04", { kontext: "personalnummer", bekannteWerte: ["PN-504"] })).toMatchObject({
      typ: "personalnummer",
      paare: ["S/5"],
      kandidaten: ["PN-504"],
      automatischKorrigiert: false,
    });
    expect(erkenneOcrVerwechslungen("PN-104", { kontext: "personalnummer", bekannteWerte: ["PN-104"] })).toBeNull();

    expect(erkenneOcrVerwechslungen("O6:00", { kontext: "uhrzeit" })).toMatchObject({
      typ: "uhrzeit",
      paare: ["O/0"],
      kandidaten: ["06:00"],
      automatischKorrigiert: false,
    });
    expect(erkenneOcrVerwechslungen("1I:3O-14:S0", { kontext: "uhrzeit" })).toMatchObject({
      typ: "uhrzeit",
      paare: ["I/1", "O/0", "S/5"],
      kandidaten: ["11:30", "14:50"],
      automatischKorrigiert: false,
    });
    expect(erkenneOcrVerwechslungen("06:00", { kontext: "uhrzeit" })).toBeNull();
    expect(erkenneOcrVerwechslungen("SO:IS", { kontext: "uhrzeit" })).toBeNull();

    expect(erkenneOcrVerwechslungen("5I", { kontext: "kuerzel", bekannteWerte: ["S1"] })).toMatchObject({
      typ: "kuerzel",
      paare: ["I/1", "S/5"],
      kandidaten: ["S1"],
      automatischKorrigiert: false,
    });
    expect(erkenneOcrVerwechslungen("FO", { kontext: "kuerzel", bekannteWerte: ["F0"] })).toMatchObject({
      typ: "kuerzel",
      paare: ["O/0"],
      kandidaten: ["F0"],
      automatischKorrigiert: false,
    });
    expect(erkenneOcrVerwechslungen("5", { kontext: "kuerzel", bekannteWerte: ["S"] })).toMatchObject({
      typ: "kuerzel",
      paare: ["S/5"],
      kandidaten: ["S"],
      automatischKorrigiert: false,
    });
    expect(erkenneOcrVerwechslungen("F0", { kontext: "kuerzel", bekannteWerte: ["F0", "FO"], exaktBekannt: true })).toMatchObject({
      typ: "kuerzel",
      mehrdeutig: true,
      paare: ["O/0"],
      kandidaten: ["FO"],
      automatischKorrigiert: false,
    });
    expect(erkenneOcrVerwechslungen("S1", { kontext: "kuerzel", bekannteWerte: ["S1"], exaktBekannt: true })).toBeNull();
    expect(erkenneOcrVerwechslungen("Urlaub", { kontext: "kuerzel", bekannteWerte: ["F", "S", "S1"] })).toBeNull();
    expect(erkenneOcrVerwechslungen("-", { kontext: "kuerzel", bekannteWerte: ["F", "S"] })).toBeNull();
  });

  it("korrigiert Lookalikes im Entwurf nicht still und gibt sanitiert keine Roh-Personalnummern preis", () => {
    const tsv = [
      TSV_KOPF,
      tsvZeile(1, 10, 10, 90, 12, 95, "Personalnummer"),
      tsvZeile(2, 130, 10, 65, 12, 95, "2027-01-01"),
      tsvZeile(3, 220, 10, 65, 12, 95, "2027-01-02"),
      tsvZeile(4, 310, 10, 65, 12, 95, "2027-01-03"),
      tsvZeile(5, 10, 40, 50, 12, 90, "PN-1O4"),
      tsvZeile(6, 130, 40, 20, 12, 90, "F"),
      tsvZeile(7, 10, 70, 50, 12, 92, "1102"),
      tsvZeile(8, 130, 70, 24, 12, 91, "5I"),
      tsvZeile(9, 220, 70, 38, 12, 91, "O6:00"),
      tsvZeile(10, 310, 70, 22, 12, 92, "F"),
    ].join("\n");
    const tab = erkenneTabellenStruktur({ format: "tsv", inhalt: tsv });
    const entwurf = zuordnenDienstplanEntwurf(tab, BASIS_MANDANT, { monat: "2027-01" });

    // PN-1O4 wird NICHT still auf PN-104 gemappt; 5I und O6:00 bleiben unbekannt
    expect(entwurf.unbekanntePersonen).toEqual(["PN-1O4"]);
    expect(entwurf.zuordnungen.find((z) => z.datum === "2027-01-01" && z.personId === "p2")).toMatchObject({
      dienstId: null,
      quellCode: "5I",
      ocrVerwechslung: true,
      pruefungErforderlich: true,
    });
    expect(entwurf.zuordnungen.find((z) => z.datum === "2027-01-02" && z.personId === "p2")).toMatchObject({
      dienstId: null,
      quellCode: "O6:00",
      ocrVerwechslung: true,
      pruefungErforderlich: true,
    });
    expect(entwurf.verwechslungsHinweise).toHaveLength(3);
    expect(entwurf.verwechslungsHinweise.every((h) => h.automatischKorrigiert === false && h.koordinatenRaum === "original")).toBe(true);

    const plaus = pruefeAltplanPlausibilitaet(entwurf, BASIS_MANDANT);
    expect(plaus.plausibel).toBe(false);
    expect(plaus.warnungen).toEqual(expect.arrayContaining([
      expect.stringMatching(/^OCR_VERWECHSLUNG_PERSONALNUMMER:Z2S1:O\/0$/),
      expect.stringMatching(/^OCR_VERWECHSLUNG_KUERZEL:Z3S2:I\/1,S\/5$/),
      expect.stringMatching(/^OCR_VERWECHSLUNG_UHRZEIT:Z3S3:O\/0$/),
    ]));
    expect(JSON.stringify(plaus.warnungen)).not.toContain("PN-1O4");
    expect(JSON.stringify(plaus.warnungen)).not.toContain("PN-104");

    const san = sanitierePlausibilitaetFuerAntwort(plaus);
    expect(san.warnungCodes).toEqual(expect.arrayContaining([
      "OCR_VERWECHSLUNG_PERSONALNUMMER",
      "OCR_VERWECHSLUNG_KUERZEL",
      "OCR_VERWECHSLUNG_UHRZEIT",
    ]));

    const verarb = verarbeiteAltplanDokumentLokal({
      mime: "image/png",
      bytes: baueRgbPng(4, 4, [240, 240, 240]),
      mandant: BASIS_MANDANT,
      monat: "2027-01",
      ocrErgebnis: { format: "tsv", inhalt: tsv },
    });
    expect(verarb.verwechslungsHinweiseAnzahl).toBe(3);
    expect(JSON.stringify(verarb.verwechslungsHinweise)).not.toContain("PN-1O4");
    expect(JSON.stringify(verarb.verwechslungsHinweise)).not.toContain("PN-104");
    expect(JSON.stringify(verarb.verwechslungsHinweise)).not.toContain("kandidaten");
    expect(verarb.hinweise.some((h) => h.includes("O/0, I/1, S/5") && h.includes("nicht automatisch korrigiert"))).toBe(true);
    expect(verarb.uebernahmeModus).toBe("nur_vorschau");
    expect(verarb.ueberschreibtProduktivplan).toBe(false);
  });
});

describe("Altplan Foto/Scan: Perspektive, Schatten, Handschrift, Rand und alternative Segmentierung", () => {
  it("erkennt Perspektivverzerrung, Schattencluster und Handschrift mit offenen Ausschnitten in Originalkoordinaten", () => {
    const perspektivTsv = [
      TSV_KOPF,
      tsvZeile(1, 10, 10, 50, 12, 94, "Name"),
      tsvZeile(2, 210, 12, 60, 16, 94, "2027-01-01"),
      tsvZeile(3, 10, 50, 50, 12, 93, "Anna"),
      tsvZeile(4, 210, 60, 60, 18, 93, "F"),
    ].join("\n");
    const tabPersp = erkenneTabellenStruktur({ format: "tsv", inhalt: perspektivTsv });
    expect(tabPersp.bildQualitaet.perspektiveVerdacht).toBe(true);
    expect(tabPersp.bildQualitaet.perspektiveMetrik.steigungsSpreizungGrad).toBeGreaterThanOrEqual(2);
    expect(tabPersp.bildQualitaet.offeneAusschnitte.some((a) => a.grund === "perspektive_verdacht" && a.koordinatenRaum === "original")).toBe(true);

    const schattenTsv = [
      TSV_KOPF,
      tsvZeile(1, 10, 10, 45, 12, 42, "Name"),
      tsvZeile(2, 200, 10, 65, 12, 95, "2027-01-01"),
      tsvZeile(3, 10, 40, 45, 12, 46, "Anna"),
      tsvZeile(4, 200, 40, 25, 12, 94, "F"),
      tsvZeile(5, 10, 70, 45, 12, 48, "Berta"),
      tsvZeile(6, 200, 70, 25, 12, 96, "S"),
    ].join("\n");
    const tabSchatten = erkenneTabellenStruktur({ format: "tsv", inhalt: schattenTsv });
    expect(tabSchatten.bildQualitaet.schattenVerdacht).toBe(true);
    expect(tabSchatten.bildQualitaet.schattenRegionen[0]).toMatchObject({
      bereich: "links",
      koordinatenRaum: "original",
      bbox: [10, 10, 45, 72],
    });
    expect(tabSchatten.bildQualitaet.offeneAusschnitte.some((a) => a.grund === "schatten_verdacht" && a.status === "offen")).toBe(true);

    const handschriftTsv = [
      TSV_KOPF,
      tsvZeile(1, 10, 10, 45, 10, 48, "Anna"),
      tsvZeile(2, 120, 10, 25, 22, 40, "F"),
      tsvZeile(3, 220, 10, 25, 9, 44, "S"),
    ].join("\n");
    const tabHand = erkenneTabellenStruktur({ format: "tsv", inhalt: handschriftTsv });
    expect(tabHand.bildQualitaet.handschriftVerdacht).toBe(true);
    expect(tabHand.bildQualitaet.offeneAusschnitte.some((a) => a.grund === "handschrift_unsicher")).toBe(true);

    const sauberTsv = [
      TSV_KOPF,
      tsvZeile(1, 10, 10, 45, 12, 95, "Name"),
      tsvZeile(2, 120, 10, 65, 12, 95, "2027-01-01"),
      tsvZeile(3, 10, 40, 45, 12, 94, "Anna"),
      tsvZeile(4, 120, 40, 25, 12, 95, "F"),
    ].join("\n");
    const tabSauber = erkenneTabellenStruktur({ format: "tsv", inhalt: sauberTsv });
    expect(tabSauber.bildQualitaet.perspektiveVerdacht).toBe(false);
    expect(tabSauber.bildQualitaet.schattenVerdacht).toBe(false);
    expect(tabSauber.bildQualitaet.handschriftVerdacht).toBe(false);
    expect(tabSauber.bildQualitaet.offeneAusschnitte).toEqual([]);

    const trapezTsv = [
      TSV_KOPF,
      tsvZeile(1, 10, 10, 45, 12, 95, "Name"),
      tsvZeile(2, 210, 10, 65, 12, 95, "2027-01-01"),
      tsvZeile(3, 10, 40, 45, 12, 94, "Anna"),
      tsvZeile(4, 290, 40, 25, 12, 95, "F"),
    ].join("\n");
    const tabTrapez = erkenneTabellenStruktur({ format: "tsv", inhalt: trapezTsv });
    expect(tabTrapez.bildQualitaet.perspektiveVerdacht).toBe(true);
    expect(tabTrapez.bildQualitaet.perspektiveMetrik.breitenVerhaeltnis).toBe(1.4);
  });

  it("stößt alternative Segmentierung bei lokalem Schatten/Perspektive an und markiert fehlende Alternative als offen", async () => {
    const schattenTsv = [
      TSV_KOPF,
      tsvZeile(1, 10, 10, 45, 12, 48, "Name"),
      tsvZeile(2, 200, 10, 65, 12, 95, "2027-01-01"),
      tsvZeile(3, 10, 40, 45, 12, 50, "Anna"),
      tsvZeile(4, 200, 40, 25, 12, 96, "F"),
      tsvZeile(5, 10, 70, 45, 12, 52, "Berta"),
      tsvZeile(6, 200, 70, 25, 12, 96, "S"),
    ].join("\n");
    // Durchschnittskonfidenz liegt bei ~73 (>= 65), dennoch soll Schatten-Cluster Retry auslösen!
    const psmListe = [];
    const engineRetry = erzeugeLokaleOcrEngine({
      ausfuehren: async (_bin, args) => {
        psmListe.push(args[args.indexOf("--psm") + 1]);
        return { code: 0, stdout: schattenTsv };
      },
    });
    const png = baueRgbPng(4, 4, [240, 240, 240]);
    const retryErg = await engineRetry({ mime: "image/png", bytes: png });
    expect(psmListe).toEqual(["6", "4", "11"]);
    expect(retryErg.retryAusgefuehrt).toBe(true);
    expect(retryErg.retryAusloeser).toEqual(expect.arrayContaining(["schatten_verdacht", "niedrige_konfidenz_ausschnitt"]));
    expect(retryErg.offeneAusschnitte.length).toBeGreaterThan(0);
    expect(retryErg.offeneAusschnitte.every((a) => a.alternativeSegmentierung === "versucht_offen" && a.status === "offen")).toBe(true);

    // Ohne lokale Alternative (sekundaerPsm: false): sauber als offener Ausschnitt mit abbruchGrund markiert
    const engineOhneAlt = erzeugeLokaleOcrEngine({
      sekundaerPsm: false,
      ausfuehren: async () => ({ code: 0, stdout: schattenTsv }),
    });
    const ohneAltErg = await engineOhneAlt({ mime: "image/png", bytes: png });
    expect(ohneAltErg.retryAusgefuehrt).toBe(false);
    expect(ohneAltErg.alternativeSegmentierungVerfuegbar).toBe(false);
    expect(ohneAltErg.abbruchGrund).toBe("deaktiviert");
    expect(ohneAltErg.offeneAusschnitte.every((a) => a.alternativeSegmentierung === "nicht_verfuegbar" && a.abbruchGrund === "deaktiviert" && a.status === "offen")).toBe(true);

    // Bei knapper Frist wird Retry nicht erzwungen, Budgetgrenze bleibt intakt
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-29T12:00:00.000Z"));
    try {
      const fristPsms = [];
      const engineFrist = erzeugeLokaleOcrEngine({
        fristMs: 500,
        ausfuehren: async (_bin, args) => {
          fristPsms.push(args[args.indexOf("--psm") + 1]);
          vi.advanceTimersByTime(350);
          return { code: 0, stdout: schattenTsv };
        },
      });
      const fristErg = await engineFrist({ mime: "image/png", bytes: png });
      expect(fristPsms).toEqual(["6"]);
      expect(fristErg.abbruchGrund).toBe("frist");
      expect(fristErg.offeneAusschnitte.every((a) => a.abbruchGrund === "frist" && a.status === "offen")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("erhält bestehende Strukturprüfungs- und Scannergrenzen (kein ClamAV-Fake, E-26-Bildformate)", () => {
    expect(Object.keys(LOKAL_DATEITYPEN).sort()).toEqual([
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "image/bmp",
      "image/heic",
      "image/heif",
      "image/jpeg",
      "image/png",
      "image/tiff",
      "image/webp",
      "text/csv",
    ]);
    const pngPruef = pruefeLokaleDokumentSicherheit({ mime: "image/png", bytes: baueRgbPng(4, 4, [20, 40, 60]) });
    expect(pngPruef).toMatchObject({ ok: true, mime: "image/png", pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false });
    const grossPruef = pruefeLokaleDokumentSicherheit({ mime: "image/png", bytes: Buffer.alloc(11 * 1024 * 1024) });
    expect(grossPruef).toMatchObject({ ok: false, code: "UPLOAD_GROESSE", clamavAktiv: false });
    expect(() => erzeugeLokaleOcrEngine({ tesseract: "/bin/sh" })).toThrow(expect.objectContaining({ code: LOKAL_CODES.EINGABE_UNGUELTIG }));
  });
});
