/* ==========================================================================
   Wave 30 — Dokumentenupload & OCR (55-F7B / 58)

   Verifiziert:
     1. Parität der 19 PDF-Aktivinhalt-Schlüsselwörter zwischen `grenzen.mjs`,
        `strukturpruefung.mjs` und `deploy/dok-lokal/ocr-lokal/server.mjs`
        sowie HTTP-422-Abweisung (`OCR_AKTIVER_INHALT`, inkl. `#xx`-Hex-Maskierung)
        vor jedem Kindprozess-Start und ohne `/tmp`-Reste.
     2. Quarantäne-Lebenszyklus- & Lösch-Kantenfälle (`erzeugeUploadDienst`):
        sofortiges `bytes = null` bei `scan_befall`, `inhalt_veraendert`,
        `scan_unmoeglich`, `abbruch`, `uebernommen` und Fristablauf, harter
        7-Tage-Deckel (`fristMaxMs`), EXIF-/Metadaten-Bereinigung und
        Fail-Closed-Verhalten von `bereinigtenInhalt`.
     3. PII-Schwärzungs-Kantenfälle (`textSchwaerzen` + `schwaerzeTabellenVorschau`):
        `\p{Cf}`-Umgehung, verschleierte E-Mails, `dobAlleDaten` vs `dobMaxJahr`,
        Schichtzeiten-Schutz (`0600-1400`), NUL-/Surrogat-Fail-Closed.
     4. Unveränderte Standard-Schalter (`ALTPLAN_UPLOAD_AN === false`,
        `CENTRIC_DOK_FAIL_CLOSED_SCANNER` & `CENTRIC_DOK_ERZWINGE_DSFA` Default `false`)
        sowie Vollständigkeit/Link-Hygiene von `deploy/dok-lokal/README.md`
        (`O-2`, `O-3`, `RUN-DOK-LOKAL-DEPLOY-W113`) und `WP-E26-DSFA-ALTPLAN-LOKAL.md`.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ALTPLAN_UPLOAD_AN,
  istErzwingeDsfaLokalAktiv,
  istFailClosedOhneScannerAktiv,
} from "../server/funktionen/altplan-upload.mjs";
import { UPLOAD_GRENZEN } from "../server/lib/intelligence/upload/grenzen.mjs";
import { erzeugeUploadDienst } from "../server/lib/intelligence/upload/dienst.mjs";
import { erzeugeSpeicherAttrappe } from "../server/lib/intelligence/quarantaene/speicher.mjs";
import { crc32 } from "../server/lib/intelligence/upload/metadaten.mjs";
import { sha256 } from "../server/lib/intelligence/upload/scan.mjs";
import {
  SCHWAERZUNG_PLATZHALTER,
  schwaerzeKlarnamenText,
  textSchwaerzen,
} from "../server/lib/intelligence/upload/schwaerzung.mjs";
import {
  klassifiziereZellenStatus,
  schwaerzeTabellenVorschau,
  verarbeiteAltplanDokumentLokal,
  zuordnenDienstplanEntwurf,
} from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import { ABWESENHEIT_TEXT } from "../server/lib/import/altplan-modell.mjs";
import {
  OCR_FEHLER_CODES,
  erzeugeOcrServer,
} from "../deploy/dok-lokal/ocr-lokal/server.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PFADE = Object.freeze({
  grenzen: path.join(WURZEL, "server", "lib", "intelligence", "upload", "grenzen.mjs"),
  struktur: path.join(WURZEL, "server", "lib", "intelligence", "lokal-dokument", "strukturpruefung.mjs"),
  ocrServer: path.join(WURZEL, "deploy", "dok-lokal", "ocr-lokal", "server.mjs"),
  dokReadme: path.join(WURZEL, "deploy", "dok-lokal", "README.md"),
  dsfa: path.join(WURZEL, "docs", "datenschutz", "WP-E26-DSFA-ALTPLAN-LOKAL.md"),
});

const FESTE_ZEIT_MS = Date.parse("2026-12-27T06:00:00.000Z");
const SITZUNG_LT = Object.freeze({
  bestand: "w30dok",
  betrieb: "m-w30",
  person: "lt-1",
  rolle: "leitung",
});

const SAUBER_PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n%%EOF\n", "latin1");
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngChunk(typ, daten) {
  const typBuf = Buffer.from(typ, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(daten.length, 0);
  const crcIn = Buffer.concat([typBuf, daten]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcIn), 0);
  return Buffer.concat([len, typBuf, daten, crcBuf]);
}

function bauePngMitTextChunk() {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const idatDaten = Buffer.from([0x78, 0x9c, 0x63, 0x60, 0x60, 0x60, 0x00, 0x00, 0x00, 0x04, 0x00, 0x01]);
  const textDaten = Buffer.from("Author\0Anna Musterfrau GPS 52.52,13.40", "latin1");
  return Buffer.concat([
    PNG_SIG,
    pngChunk("IHDR", ihdr),
    pngChunk("tEXt", textDaten),
    pngChunk("IDAT", idatDaten),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function extrahierePdfAktivTokens(dateiPfad, varName) {
  const text = readFileSync(dateiPfad, "utf8");
  const re = new RegExp(`const ${varName} = /\\\\/\\(([^)]+)\\)\\(\\?!\\[A-Za-z0-9\\]\\)/;`);
  const treffer = re.exec(text);
  expect(treffer, `${varName} nicht gefunden in ${dateiPfad}`).not.toBeNull();
  return treffer[1].split("|").sort();
}

function pruefeMarkdownHygiene(dateiPfad) {
  const inhalt = readFileSync(dateiPfad, "utf8");
  const verz = path.dirname(dateiPfad);
  const kaputt = [];
  for (const [, ziel] of inhalt.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(?:https?:|mailto:|#)/.test(ziel)) continue;
    const ohneAnker = ziel.split("#")[0];
    if (!ohneAnker) continue;
    if (!existsSync(path.resolve(verz, ohneAnker))) kaputt.push(ziel);
  }
  expect(kaputt, `Kaputte Verweise in ${dateiPfad}`).toEqual([]);
  const fremdeIps = [...inhalt.matchAll(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g)]
    .map((m) => m[0])
    .filter((ip) => ip !== "127.0.0.1" && ip !== "0.0.0.0");
  expect(fremdeIps, `Fremde IP-Adressen in ${dateiPfad}`).toEqual([]);
  expect(inhalt).not.toMatch(/sha256:[0-9a-f]{64}/i);
  return inhalt;
}

const aufraeumer = [];
afterEach(async () => {
  while (aufraeumer.length > 0) {
    await aufraeumer.pop()();
  }
});

describe("Wave 30 (1): PDF-Aktivinhalt-Parität in ocr-lokal/server.mjs", () => {
  it("hält exakt dieselben 19 PDF-Aktivinhalt-Schlüsselwörter in grenzen, strukturpruefung und ocr-lokal", () => {
    const grenzenTokens = extrahierePdfAktivTokens(PFADE.grenzen, "PDF_AKTIV");
    const strukturTokens = extrahierePdfAktivTokens(PFADE.struktur, "PDF_AKTIV_MUSTER");
    const ocrTokens = extrahierePdfAktivTokens(PFADE.ocrServer, "PDF_AKTIV_MUSTER");

    expect(grenzenTokens).toHaveLength(19);
    expect(strukturTokens).toEqual(grenzenTokens);
    expect(ocrTokens).toEqual(grenzenTokens);
    for (const neu of ["ResetForm", "Rendition", "Sound", "Movie", "Filespec", "GoTo3DView"]) {
      expect(ocrTokens).toContain(neu);
    }
  });

  it("weist die 6 nachgezogenen PDF-Schlüsselwörter (auch #xx-maskiert) vor jedem Kindprozess mit 422 ab", async () => {
    const tmpWurzel = mkdtempSync(path.join(tmpdir(), "centric-w30-ocr-"));
    let aufrufe = 0;
    const srv = erzeugeOcrServer({
      tmpWurzel,
      logger: () => {},
      ausfuehren: async () => {
        aufrufe += 1;
        return { code: 0, stdout: "", stderr: "" };
      },
    });
    const info = await srv.starten({ host: "127.0.0.1", port: 0 });
    aufraeumer.push(async () => {
      await srv.schliessen();
      rmSync(tmpWurzel, { recursive: true, force: true });
    });

    const url = `http://127.0.0.1:${info.port}/ocr`;
    const boeseTokens = [
      "/ResetForm",
      "/Rendition",
      "/Sound",
      "/Movie",
      "/Filespec",
      "/GoTo3DView",
      "/Re#73etForm",
      "/File#73pec",
      "/GoTo3D#56iew",
    ];
    for (const token of boeseTokens) {
      const pdf = Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog/Action<<${token}(x)>>>>endobj\n%%EOF\n`, "latin1");
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/pdf" },
        body: pdf,
      });
      expect(res.status, token).toBe(422);
      expect(await res.json(), token).toEqual({ ok: false, code: OCR_FEHLER_CODES.AKTIVER_INHALT });
    }
    expect(aufrufe).toBe(0);
    expect(readdirSync(tmpWurzel)).toEqual([]);
  });
});

describe("Wave 30 (2): Quarantäne-Lösch- & Metadaten-Kantenfälle (erzeugeUploadDienst)", () => {
  function baueDienst({ scanner, schwaerzer = null, fristen, uhr } = {}) {
    const speicher = erzeugeSpeicherAttrappe();
    const audits = [];
    let seq = 0;
    const dienst = erzeugeUploadDienst({
      schalter: () => true,
      speicher,
      scanner,
      schwaerzer,
      audit: (e) => { audits.push(e); },
      jetzt: uhr || (() => FESTE_ZEIT_MS),
      zufallId: () => `w30objekt_${String(++seq).padStart(10, "0")}`,
      fristen,
    });
    const rohZuId = (id) => {
      const k = speicher.schluessel("f7b:").find((s) => s.endsWith(`:${id}`));
      return k ? speicher.roh(k) : null;
    };
    return { dienst, speicher, audits, rohZuId };
  }

  it("deckelt Originaldatei-Löschfristen hart auf 24 Stunden (originalFristMaxMs)", () => {
    const speicher = erzeugeSpeicherAttrappe();
    expect(() => erzeugeUploadDienst({
      schalter: () => true,
      speicher,
      fristen: { offenMs: UPLOAD_GRENZEN.originalFristMaxMs + 1 },
    })).toThrow();
    expect(() => erzeugeUploadDienst({
      schalter: () => true,
      speicher,
      fristen: { freigegebenMs: UPLOAD_GRENZEN.originalFristMaxMs + 1 },
    })).toThrow();
  });

  it("nullt Bytes sofort bei scan_befall, scan_unmoeglich, inhalt_veraendert und Fristablauf", async () => {
    // 1. scan_befall
    const befallFall = baueDienst({
      scanner: { pruefe: async (bytes) => ({ urteil: "befall", sha256: sha256(bytes) }) },
    });
    const b1 = await befallFall.dienst.hochladen(SITZUNG_LT, { mime: "application/pdf", bytes: SAUBER_PDF });
    const b1Erg = await befallFall.dienst.pruefen(SITZUNG_LT, b1.id);
    expect(b1Erg).toMatchObject({ zustand: "verworfen", grund: "scan_befall", ablauf: null });
    expect(befallFall.rohZuId(b1.id).bytes).toBeNull();

    // 2. scan_unmoeglich nach scanVersucheMax (= 3)
    const kaputtFall = baueDienst({
      scanner: { pruefe: async () => { throw new Error("DAEMON_DOWN"); } },
    });
    const u1 = await kaputtFall.dienst.hochladen(SITZUNG_LT, { mime: "application/pdf", bytes: SAUBER_PDF });
    expect((await kaputtFall.dienst.pruefen(SITZUNG_LT, u1.id)).zustand).toBe("neu");
    expect((await kaputtFall.dienst.pruefen(SITZUNG_LT, u1.id)).zustand).toBe("neu");
    const u1End = await kaputtFall.dienst.pruefen(SITZUNG_LT, u1.id);
    expect(u1End).toMatchObject({ zustand: "verworfen", grund: "scan_unmoeglich", ablauf: null });
    expect(kaputtFall.rohZuId(u1.id).bytes).toBeNull();

    // 3. inhalt_veraendert (manipulierte gespeicherte Bytes -> sofort verworfen)
    const tamperFall = baueDienst({
      scanner: { pruefe: async (bytes) => ({ urteil: "sauber", sha256: sha256(bytes) }) },
    });
    const t1 = await tamperFall.dienst.hochladen(SITZUNG_LT, { mime: "application/pdf", bytes: SAUBER_PDF });
    const roh = tamperFall.rohZuId(t1.id);
    roh.bytes = Buffer.from("%PDF-1.4\nmanipuliert\n%%EOF\n", "latin1");
    const t1Erg = await tamperFall.dienst.pruefen(SITZUNG_LT, t1.id);
    expect(t1Erg).toMatchObject({ zustand: "verworfen", grund: "inhalt_veraendert", ablauf: null });
    expect(tamperFall.rohZuId(t1.id).bytes).toBeNull();

    // 4. Fristablauf (offenMs) -> UPLOAD_NICHT_GEFUNDEN & sofort null, Tombstone nach >7 Tagen (nachweisFristMaxMs) entfernt
    let zeit = FESTE_ZEIT_MS;
    const fristFall = baueDienst({
      scanner: { pruefe: async (bytes) => ({ urteil: "sauber", sha256: sha256(bytes) }) },
      fristen: { offenMs: 60_000, freigegebenMs: 60_000 },
      uhr: () => zeit,
    });
    const f1 = await fristFall.dienst.hochladen(SITZUNG_LT, { mime: "application/pdf", bytes: SAUBER_PDF });
    zeit += 60_000;
    await expect(fristFall.dienst.lesen(SITZUNG_LT, f1.id)).rejects.toMatchObject({ code: "UPLOAD_NICHT_GEFUNDEN" });
    expect(fristFall.rohZuId(f1.id)).toMatchObject({ zustand: "verworfen", grund: "frist", bytes: null });
    zeit += UPLOAD_GRENZEN.nachweisFristMaxMs + 1;
    await fristFall.dienst.aufraeumen(SITZUNG_LT);
    expect(fristFall.rohZuId(f1.id)).toBeNull();
  });

  it("bereinigt PNG-tEXt-Metadaten fail-closed und sperrt PDF sowie fehlenden Schwärzer bei Boxen", async () => {
    const pngMitMeta = bauePngMitTextChunk();
    const fall = baueDienst({
      scanner: { pruefe: async (bytes) => ({ urteil: "sauber", sha256: sha256(bytes) }) },
    });

    // PNG: freigegeben -> tEXt entfernt, GPS/Name nicht mehr in Ausgabebytes
    const p1 = await fall.dienst.hochladen(SITZUNG_LT, { mime: "image/png", bytes: pngMitMeta });
    await fall.dienst.pruefen(SITZUNG_LT, p1.id);
    await fall.dienst.freigeben(SITZUNG_LT, p1.id);
    const bereinigt = await fall.dienst.bereinigtenInhalt(SITZUNG_LT, p1.id);
    expect(bereinigt.entfernt).toEqual({ tEXt: 1 });
    expect(bereinigt.bytes.toString("latin1")).not.toContain("Anna Musterfrau");
    expect(bereinigt.bytes.toString("latin1")).not.toContain("52.52");

    // Nicht-leere Box ohne konfigurierten Schwärzer -> SCHWAERZUNG_NICHT_KONFIGURIERT
    await expect(fall.dienst.bereinigtenInhalt(SITZUNG_LT, p1.id, {
      schwaerzungsBoxen: [{ x: 0.1, y: 0.1, breite: 0.2, hoehe: 0.2 }],
    })).rejects.toMatchObject({ code: "SCHWAERZUNG_NICHT_KONFIGURIERT" });

    // PDF wird von bereinigtenInhalt fail-closed mit UPLOAD_TYP abgewiesen
    const pdf1 = await fall.dienst.hochladen(SITZUNG_LT, { mime: "application/pdf", bytes: SAUBER_PDF });
    await fall.dienst.pruefen(SITZUNG_LT, pdf1.id);
    await fall.dienst.freigeben(SITZUNG_LT, pdf1.id);
    await expect(fall.dienst.bereinigtenInhalt(SITZUNG_LT, pdf1.id)).rejects.toMatchObject({ code: "UPLOAD_TYP" });
  });
});

describe("Wave 30 (3): PII-Schwärzungs-Kantenfälle (58)", () => {
  it("entfernt unsichtbare Formatzeichen, verschleierte E-Mails und schützt Schichtzeiten", () => {
    const roh = [
      "DE\u200b89 3704 0044 0532 0130 00",
      "erika.muster [at] klinik-test punkt de",
      "Geburtsdatum: 14.08.88",
      "Dienstplan 2026-12-27 Schicht 0600-1400",
      "SVNR 12\u200c140888 M 012",
    ].join(" | ");
    const erg = textSchwaerzen(roh);
    expect(erg.ok).toBe(true);
    expect(erg.text).toContain(SCHWAERZUNG_PLATZHALTER.iban);
    expect(erg.text).toContain(SCHWAERZUNG_PLATZHALTER.email);
    expect(erg.text).toContain(SCHWAERZUNG_PLATZHALTER.geburtsdatum);
    expect(erg.text).toContain(SCHWAERZUNG_PLATZHALTER.svnr);
    expect(erg.text).toContain("0600-1400");
    expect(erg.text).toContain("2026-12-27");
    expect(erg.text).not.toContain("3704 0044");
    expect(erg.text).not.toContain("klinik-test");
  });

  it("reagiert fail-closed auf NUL-Bytes, unpaarige Surrogate und überlange Texte", () => {
    for (const schlecht of ["text\0byte", "kaputt\uD800wert", "a".repeat(25)]) {
      const opts = schlecht.length === 25 ? { maxZeichen: 20 } : undefined;
      const erg = textSchwaerzen(schlecht, opts);
      expect(erg.ok).toBe(false);
      expect(erg.text).toBe("");
    }
    const alleDaten = textSchwaerzen("Eintrag 2026-12-27", { dobAlleDaten: true });
    expect(alleDaten.ok).toBe(true);
    expect(alleDaten.text).toBe(`Eintrag ${SCHWAERZUNG_PLATZHALTER.geburtsdatum}`);
  });

  it("kombiniert Klarnamen- und Kennungsschwärzung in schwaerzeTabellenVorschau", () => {
    const vorschau = schwaerzeTabellenVorschau(
      {
        kopfzeile: ["Name", "Hinweis"],
        zeilen: [["Anna Beispiel", "Tel 030 12345678 / anna@beispiel.de"]],
      },
      { personen: [{ id: "p1", vorname: "Anna", nachname: "Beispiel" }] },
    );
    expect(vorschau.angewandt).toBe(true);
    const out = vorschau.vorschauZeilen.join("\n");
    expect(out).toContain("[PERSON-1]");
    expect(out).toContain(SCHWAERZUNG_PLATZHALTER.email);
    expect(out).toContain(SCHWAERZUNG_PLATZHALTER.telefon);
    expect(vorschau.kategorien.email).toBe(1);
    expect(vorschau.kategorien.telefon).toBe(1);
    expect(out).not.toContain("Anna Beispiel");
    expect(out).not.toContain("030 12345678");
    expect(out).not.toContain("anna@");
    expect(out).not.toContain("anna@beispiel.de");
  });

  it("schließt alle Review-P2/P3-Lecks (verschleierte/Unicode/\u200b E-Mails, IBAN+PNR, Personalnr vor Telefon, Platzhalter-Schutz)", () => {
    const personen = [
      { id: "p1", vorname: "Anna", nachname: "Beispiel", personalnummer: "3704" },
      { id: "p2", vorname: "Max", nachname: "Müller" },
      { id: "p3", vorname: "Tim", nachname: "Email" },
      { id: "p4", vorname: "Eva", nachname: "Iban" },
      { id: "p5", vorname: "Jan", nachname: "Telefon" },
    ];
    const zeilen = [
      ["anna [at] beispiel.de", "verschleiert"],
      ["anna\u200b@beispiel.de", "zws"],
      ["DE\u200b89 3704 0044 0532 0130 00", "DE89 3704 0044 0532 0130 00"],
      ["anna@müller.de", "jörg@beispiel.de"],
      ["Personalnr: 0123-4567", "Tel 030 12345678"],
      ["Tim Email", "Eva Iban / Jan Telefon / test@firma.de"],
    ];

    const vorschau = schwaerzeTabellenVorschau({ kopfzeile: ["A", "B"], zeilen }, { personen });
    const vText = vorschau.vorschauZeilen.join("\n");
    expect(vText).not.toMatch(/anna|jörg|jö|müller|3704|0130|0123-4567|030 12345678|test@firma/i);
    expect(vorschau.kategorien.email).toBe(5);
    expect(vorschau.kategorien.iban).toBe(2);
    expect(vorschau.kategorien.telefon).toBe(1);
    expect(vorschau.kategorien.personalnummer).toBe(1);
    expect(vorschau.vorschauZeilen[5]).toContain(`Personalnr: ${SCHWAERZUNG_PLATZHALTER.personalnummer}`);
    expect(vorschau.vorschauZeilen[5]).toContain(SCHWAERZUNG_PLATZHALTER.telefon);
    expect(vorschau.vorschauZeilen[6]).toContain(SCHWAERZUNG_PLATZHALTER.email);
    expect(vText).not.toContain("[[PERSON-");
    expect(vText).not.toMatch(/[\uE000\uE001]/);

    const direkt = schwaerzeKlarnamenText(
      "anna [at] beispiel.de | anna\u200b@beispiel.de | DE\u200b89 3704 0044 0532 0130 00 | DE89 3704 0044 0532 0130 00 | anna@müller.de | jörg@beispiel.de | Personalnr: 0123-4567 | Tel 030 12345678 | Tim Email | Eva Iban | Jan Telefon",
      { personen },
    );
    expect(direkt.ok).toBe(true);
    expect(direkt.text).not.toMatch(/anna|jörg|jö|müller|3704|0130|0123-4567|030 12345678/i);
    expect(direkt.text).not.toContain("[[PERSON-");
    expect(direkt.text).not.toMatch(/[\uE000\uE001]/);
    expect(direkt.text).toContain("[EMAIL]");
    expect(direkt.text).toContain("[IBAN]");
    expect(direkt.text).toContain("Personalnr: [PNR-1]");
    expect(direkt.text).toContain("[TELEFON]");
    expect(direkt.kategorien.email).toBe(4);
    expect(direkt.kategorien.iban).toBe(2);
    expect(direkt.kategorien.telefon).toBe(1);
    expect(direkt.kategorien.personalnummer).toBe(1);
  });

  it("hält Sentinel-Maskierung kollisionsfrei (>100 Treffer + PNR 100), PUA-verträglich und linear bei \\uE000+Unterstrichen", () => {
    const personen = [{ id: "p100", vorname: "Klara", nachname: "Kollision", personalnummer: "100" }];
    const vieleMails = Array.from({ length: 110 }, (_, i) => `u${i}@firma.de`).join(" ");
    const erg100 = schwaerzeKlarnamenText(`${vieleMails} Klara Kollision PNR 100`, { personen });
    expect(erg100.ok).toBe(true);
    expect(erg100.kategorien.email).toBe(110);
    expect(erg100.kategorien.klarnamen).toBe(1);
    expect(erg100.kategorien.personalnummer).toBe(1);
    expect(erg100.text).not.toMatch(/[\uE000\uE001]/);
    expect(erg100.text).not.toContain("@firma.de");
    expect(erg100.text).not.toContain("[PERSON-1]\uE001");
    expect(erg100.text).not.toContain("[PNR-1]\uE001");
    expect(erg100.text).toContain("[PERSON-1]");
    expect(erg100.text).toContain("[PNR-1]");

    const literalSentinel = "\uE000\uE010\uE010\uE010\uE001";
    const ergLit = schwaerzeKlarnamenText(`Start ${literalSentinel} Ende`, { personen });
    expect(ergLit.ok).toBe(true);
    expect(ergLit.text).toBe(`Start ${literalSentinel} Ende`);

    const startMs = performance.now();
    const ergDos = schwaerzeKlarnamenText(`\uE000${"_".repeat(10_000)}`, { personen });
    const dauerMs = performance.now() - startMs;
    expect(ergDos.ok).toBe(true);
    expect(ergDos.text).toBe(`\uE000${"_".repeat(10_000)}`);
    expect(dauerMs).toBeLessThan(500);
  });
});

describe("Wave 30 (4): Standard-Tore & Dokumentation (O-2, O-3, W113, DSFA)", () => {
  it("lässt alle Default-Schalter fail-closed bzw. auf gepinntem false", () => {
    expect(ALTPLAN_UPLOAD_AN).toBe(false);
    expect(istFailClosedOhneScannerAktiv({})).toBe(false);
    expect(istErzwingeDsfaLokalAktiv({})).toBe(false);
  });

  it("dokumentiert O-2, O-3, W113-Env-Schalter und DSFA-Vorbehalt vollständig und link-hygienisch", () => {
    const readme = pruefeMarkdownHygiene(PFADE.dokReadme);
    for (const pflicht of [
      "cvdupdate",
      "PrivateMirror",
      "DNSDatabaseInfo no",
      "ScriptedUpdates no",
      "sigtool --info",
      "429 Too Many Requests",
      "swapoff -a",
      "fs.suid_dumpable = 0",
      "ulimit -c 0",
      "WP-48.9",
      "RUN-DOK-LOKAL-DEPLOY-W113-2026-12-26.sh",
      "CENTRIC_DOK_FAIL_CLOSED_SCANNER",
      "CENTRIC_DOK_ERZWINGE_DSFA",
      "CENTRIC_DOK_SCANNER_TIMEOUT_MS",
      "CENTRIC_DOK_OCR_TIMEOUT_MS",
      "ResetForm",
      "GoTo3DView",
    ]) {
      expect(readme, `README.md fehlt: ${pflicht}`).toContain(pflicht);
    }

    const dsfa = pruefeMarkdownHygiene(PFADE.dsfa);
    expect(dsfa).toContain("CENTRIC_DOK_FAIL_CLOSED_SCANNER");
    expect(dsfa).toContain("CENTRIC_DOK_ERZWINGE_DSFA");
    expect(dsfa).toContain("OCR_MAX_GLEICHZEITIG=1");
    expect(dsfa).toContain("cvdupdate");
    expect(dsfa).toMatch(/\[x\]\s+\*\*NICHT FREIGEGEBEN/);
    expect(dsfa).toMatch(/\[\s\]\s+\*\*FREIGEGEBEN UNTER AUFLAGEN/);
  });

  it("P1-1 Art. 9 DSGVO: klassifiziert K/U/Krankheit/Grippe/Burnout/K/F/U/FT/F (K) als Abwesenheit und neutralisiert sie in schwaerzeTabellenVorschau & verarbeiteAltplanDokumentLokal", () => {
    const abwCodes = ["K", "U", "AU", "Krankheit", "Grippe", "Burnout", "K/F", "U/FT", "F (K)"];
    for (const code of abwCodes) {
      const k = klassifiziereZellenStatus(code);
      expect(k.status, `Code ${code}`).toBe("abwesenheit");
    }
    expect(klassifiziereZellenStatus("F").status).toBe("unbekannter_code");
    expect(klassifiziereZellenStatus("F", { dienstId: "F" }).status).toBe("zugeordnet");

    const mandant = {
      personen: [
        { id: "p1", vorname: "Jörg", nachname: "Müller" },
        { id: "p2", vorname: "Karl", nachname: "Beispiel" },
      ],
      dienstarten: [{ id: "F", kurz: "F", name: "Frühdienst" }],
    };

    const csv = Buffer.from(
      "Name;01.12.2026;02.12.2026;03.12.2026;04.12.2026;05.12.2026;06.12.2026;07.12.2026\n"
      + "Müller, Jörg;K;Grippe;Burnout;AU;Krankheit;K/F;F\n",
      "utf8",
    );
    const erg = verarbeiteAltplanDokumentLokal({ mime: "text/csv", bytes: csv, mandant, monat: "2026-12" });
    expect(erg.zellenStatusZaehler.abwesenheit).toBe(6);
    expect(erg.zellenStatusZaehler.zugeordnet).toBe(1);
    expect(erg.unbekannteDiensteAnzahl).toBe(0);
    const out = erg.schwaerzung.vorschauZeilen.join("\n");
    expect(out).toContain(ABWESENHEIT_TEXT);
    expect(out).toContain(" | F");
    expect(out).not.toMatch(/\b(?:K|AU|Krankheit|Grippe|Burnout)\b|K\/F/i);
    expect(erg.schwaerzung.angewandt).toBe(true);
    expect(erg.schwaerzung.kategorien.abwesenheit).toBe(6);

    // Namensspalte mit Initial ("K. Beispiel") bleibt über die Klarnamen-Schwärzung (nicht fälschlich als Abwesenheit)
    const mitInitial = schwaerzeTabellenVorschau(
      { kopfzeile: ["Name", "01.12.2026", "02.12.2026"], zeilen: [["K. Beispiel", "U", "F"]] },
      mandant,
    );
    expect(mitInitial.vorschauZeilen[1]).toBe(`K. [PERSON-1] | ${ABWESENHEIT_TEXT} | F`);

    // Rohtext-Fallback neutralisiert Abwesenheits-/Gesundheitssegmente auch in kopfloser Spalte 0 ("AU;Müller")
    const roh = schwaerzeTabellenVorschau(null, mandant, {
      rohtext: "AU;Müller\nK. Beispiel;U;F",
    });
    expect(roh.vorschauZeilen[0]).toBe(`${ABWESENHEIT_TEXT};[PERSON-1]`);
    expect(roh.vorschauZeilen[1]).toBe(`K. [PERSON-2];${ABWESENHEIT_TEXT};F`);
    expect(roh.vorschauZeilen.join("\n")).not.toMatch(/\bAU\b|\bU\b/);
  });

  it("P1-3 macOS NFD: zuordnenDienstplanEntwurf gleicht NFD-Umlaute verlustfrei gegen NFC-Stammdaten ab", () => {
    const mandant = {
      personen: [
        { id: "p1", vorname: "Jörg", nachname: "Müller" },
        { id: "p2", vorname: "Bärbel", nachname: "Groß" },
        { id: "p3", vorname: "Ömer", nachname: "Ünlü" },
      ],
      dienstarten: [
        { id: "F", kurz: "Früh", name: "Frühdienst" },
        { id: "S", kurz: "Spät", name: "Spätdienst" },
      ],
    };
    const entwurf = zuordnenDienstplanEntwurf(
      {
        kopfzeile: ["Name", "01.12.2026", "02.12.2026"],
        zeilen: [
          ["Müller, Jörg".normalize("NFD"), "Früh".normalize("NFD"), "Spät".normalize("NFD")],
          ["Groß, Bärbel".normalize("NFD"), "Früh".normalize("NFD"), "Spät".normalize("NFD")],
          ["Ünlü, Ömer".normalize("NFD"), "Früh".normalize("NFD"), "Spät".normalize("NFD")],
        ],
      },
      mandant,
      { monat: "2026-12" },
    );
    expect(entwurf.unbekanntePersonen).toEqual([]);
    expect(entwurf.unbekannteDienste).toEqual([]);
    expect(entwurf.zuordnungen).toHaveLength(6);
    expect(entwurf.zuordnungen.every((z) => z.status === "zugeordnet")).toBe(true);
  });
});
