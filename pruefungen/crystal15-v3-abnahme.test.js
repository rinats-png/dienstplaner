/* ==========================================================================
   CRYSTAL-R7 (V3 § 14, § 15 & § 19) — Unit- & Dry-Run-Tests ohne Chromium
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { baueReferenzfirma, baueGrossbestandSzenario, pruefeReferenzfirma } from "../werkzeug/crystal15-v3-abnahme/referenzfirma-fixture.mjs";
import { besetzung } from "../server/lib/engine/plan.mjs";
import { istSchwarzerFrame, pruefeScreenshotGate, zaehleEchteTagesKoepfe } from "../werkzeug/crystal15-v3-abnahme/pre-screenshot-gate.mjs";
import {
  baueTestPngBuffer,
  berechneArbeitsflaeche,
  mobilSichtbarkeitVorScroll,
  monatsplanKennzahlen,
  pruefeBoundingBoxUeberlagerung,
  vergleicheBilder,
} from "../werkzeug/crystal15-v3-abnahme/vergleichsmessung.mjs";
import { pngDekodieren } from "../werkzeug/crystal15-materialprobe.mjs";
import { baueV3GalerieHtml, erstelleV3AbnahmePaket, PFLICHT_ORDNER_15, pruefeSicherheit } from "../werkzeug/crystal15-v3-abnahme/v3-zip-generator.mjs";
import { lesePngDimensionen, pruefePngVerzeichnis } from "../werkzeug/crystal15-v3-abnahme/pruefe-duplikate-png.mjs";
import {
  baueAufnahmeplan,
  BRANCHENMODULE_12,
  DESKTOP_AUFLOESUNGEN,
  GLAS_INTENSITAETEN,
  MOBIL_AUFLOESUNGEN,
  validiereAufnahmeplan,
  WEBSITE_SEITEN_17,
} from "../werkzeug/crystal15-v3-abnahme/aufnahmeplan.mjs";
import { erstelleDryRunBericht, integriereExterneDateien, parseCliArgs } from "../werkzeug/crystal15-v3-abnahme/aufnahme-runner.mjs";
import {
  baueRegelberichtFelder,
  erzeugeAbnahmeBerichte,
  extrahiereAbweichungen,
  PFLICHT_FELDER_S21,
  PFLICHT_SPALTEN_S15,
  SCHWEREGRADE_SORTIERUNG,
} from "../werkzeug/crystal15-v3-abnahme/abnahme-vergleich-bericht.mjs";

describe("CRYSTAL-R7 V3-Prüfstand (ohne Chromium)", () => {
  it("Referenzfirma erfüllt 21/19/2, 3 Standorte, 3 Schichten, 3 Anträge, Übergabe & Großbestand", () => {
    const f = baueReferenzfirma();
    const p = pruefeReferenzfirma(f);
    expect(p.ok).toBe(true);
    expect(p.kennzahlen).toEqual({ erforderlich: 21, besetzt: 19, offen: 2, offeneAntraege: 3 });
    expect(f.standorte).toHaveLength(3);
    expect(f.dienstarten).toHaveLength(3);
    expect(f.uebergabe.zeit).toBe("14:00");
    const gb = baueGrossbestandSzenario({ anzahlPersonen: 500 });
    expect(gb.personen).toHaveLength(500);
    expect(gb.istGrossbestand).toBe(true);

    // Echte CENTRIC-Engine-Probe: besetzung() muss am Stichtag exakt 19/21 (F:9/9, S:5/6, N:5/6) liefern!
    const b = besetzung(f, f.stichtag);
    expect(b.F.anzahl).toBe(9);
    expect(b.F.soll).toBe(9);
    expect(b.F.bedarfOffen).toBeUndefined();
    expect(b.S.anzahl).toBe(5);
    expect(b.S.soll).toBe(6);
    expect(b.N.anzahl).toBe(5);
    expect(b.N.soll).toBe(6);
    expect(b.F.anzahl + b.S.anzahl + b.N.anzahl).toBe(19);
    expect(b.F.soll + b.S.soll + b.N.soll).toBe(21);
    expect(f.einheiten.every((e) => e.soll && e.soll.F === 3 && e.soll.S === 2 && e.soll.N === 2)).toBe(true);
    expect(f.zyklus.tage).toHaveLength(21);
  });

  it("Pre-Screenshot-Gate lässt echte Positivfälle durch und schlägt bei Mängeln hart fehl", () => {
    const basis = {
      splashDetached: true, fontsReady: true, datenGeladen: true, fehlerseite: false,
      unerwarteteDialoge: 0, ueberlagerungen: 0, defekteBilder: 0, schwarzerFrame: false, overflowPx: 0,
    };
    expect(pruefeScreenshotGate({ ...basis, hatCodeInput: true, hatSubmitButton: true, route: "/login" }, { typ: "login", route: "/login" }).ok).toBe(true);
    expect(pruefeScreenshotGate({ ...basis, kalenderZellen: 120, tagesKoepfe: 31 }, { typ: "monatsplan", tagesKoepfe: 31 }).ok).toBe(true);

    expect(pruefeScreenshotGate({ ...basis, splashDetached: false, hauptinhaltSichtbar: true }, { typ: "start" }).ok).toBe(false);
    expect(pruefeScreenshotGate({ ...basis, hatCodeInput: true, hatSubmitButton: false }, { typ: "login" }).ok).toBe(false);
    expect(pruefeScreenshotGate({ ...basis, kalenderZellen: 90, tagesKoepfe: 28 }, { typ: "monatsplan", tagesKoepfe: 31 }).ok).toBe(false);
    expect(pruefeScreenshotGate({ ...basis, kalenderZellen: 120, tagesKoepfe: 62 }, { typ: "monatsplan", tagesKoepfe: 31 }).ok).toBe(false);
    const tage31 = [
      { text: "Bereich", ariaLabel: "" },
      ...Array.from({ length: 31 }, (_, i) => ({
        text: `Di\u2009${String(i + 1).padStart(2, "0")}`,
        ariaLabel: `${i + 1}. Dezember`,
      })),
      { text: "Std.", ariaLabel: "" },
    ];
    expect(zaehleEchteTagesKoepfe(tage31)).toBe(31);
    expect(zaehleEchteTagesKoepfe([...tage31, ...tage31])).toBe(31);
    expect(zaehleEchteTagesKoepfe([{ dataTag: "2026-12-01" }, { dataTag: "2026-12-01" }, { dataTag: "2026-12-02" }])).toBe(2);
    expect(pruefeScreenshotGate({ ...basis, unerwarteteDialoge: 1, hauptinhaltSichtbar: true }, { typ: "start" }).ok).toBe(false);
    expect(pruefeScreenshotGate({ ...basis, ueberlagerungen: 1, hauptinhaltSichtbar: true }, { typ: "start" }).ok).toBe(false);
    expect(pruefeScreenshotGate({ ...basis, schwarzerFrame: true, hauptinhaltSichtbar: true }, { typ: "start" }).ok).toBe(false);
  });

  it("SSIM-Selbsttest, schwarzer Frame, Pixelabweichung, Farbabstand, Überlagerung & Arbeitsfläche", () => {
    const imgA = pngDekodieren(baueTestPngBuffer(32, 32, (x, y) => ((x + y) % 2 === 0 ? [240, 232, 224, 255] : [167, 77, 49, 255])));
    const imgB = pngDekodieren(baueTestPngBuffer(32, 32, (x, y) => ((x + y) % 2 === 0 ? [200, 190, 180, 255] : [90, 40, 30, 255])));
    const imgBlack = pngDekodieren(baueTestPngBuffer(32, 32, () => [0, 0, 0, 255]));

    expect(istSchwarzerFrame(imgBlack)).toBe(true);
    expect(istSchwarzerFrame(imgA)).toBe(false);

    const eq = vergleicheBilder(imgA, imgA).gesamt;
    expect(eq.ssim).toBe(1);
    expect(eq.pixelAbwPct).toBe(0);
    expect(eq.farbAbstandRgb).toBe(0);

    const df = vergleicheBilder(imgA, imgB).gesamt;
    expect(df.ssim).toBeLessThan(1);
    expect(df.pixelAbwPct).toBe(100);
    expect(df.farbAbstandRgb).toBeGreaterThan(20);

    const konflikte = pruefeBoundingBoxUeberlagerung([
      { id: "k1", x: 0, y: 0, w: 100, h: 100 },
      { id: "k2", x: 75, y: 75, w: 100, h: 100 },
      { id: "k3", x: 300, y: 300, w: 50, h: 50 },
    ]);
    expect(konflikte).toHaveLength(1);
    expect(konflikte[0].flaechePx2).toBe(625);

    // Eltern-Kind-Verschachtelung (.karte um innere .karte) darf keinen Fehlalarm erzeugen
    expect(pruefeBoundingBoxUeberlagerung([
      { id: "k0", x: 0, y: 0, w: 800, h: 600, vorfahren: [] },
      { id: "k1", x: 20, y: 20, w: 300, h: 200, vorfahren: ["k0"] },
    ])).toHaveLength(0);
    expect(pruefeBoundingBoxUeberlagerung([
      { id: "p", x: 0, y: 0, w: 800, h: 600, elPfad: "0/1" },
      { id: "c", x: 20, y: 20, w: 300, h: 200, elPfad: "0/1/2" },
    ])).toHaveLength(0);

    const fl = berechneArbeitsflaeche({ width: 1440, height: 900 }, [{ art: "seite", w: 240 }, { art: "kopf", h: 60 }]);
    expect(fl.anteilPct).toBe(77.78);

    const mp = monatsplanKennzahlen({
      zeilenBoxen: Array.from({ length: 12 }, (_, i) => ({ y: 200 + i * 70, h: 56 })),
      viewportHeight: 900,
      kopfEndeY: 190,
    });
    expect(mp.vollstaendigSichtbar).toBe(10);

    expect(mobilSichtbarkeitVorScroll({ tagesbesetzungBox: { y: 180, h: 240 }, viewportHeight: 844 }).status).toBe("vollstaendig");
    expect(mobilSichtbarkeitVorScroll({ tagesbesetzungBox: { y: 900, h: 200 }, viewportHeight: 844 }).status).toBe("nicht-sichtbar");
  });

  it("V3-ZIP-Generator erzeugt exakt 15 Pflichtordner, Offline-HTML, SHA256SUMS.txt, chmod 600 & gültiges ZIP", () => {
    expect(PFLICHT_ORDNER_15).toHaveLength(15);
    expect(() => pruefeSicherheit("Pfad " + ["/home", "user"].join("/"), "t")).toThrow(/lokaler Pfad/);
    expect(() => pruefeSicherheit(["passwort", "GeheimWert123"].join("="), "t")).toThrow(/Geheimnismuster/);
    for (const s of [
      ["sk-proj", "-", "FakeKey0123456789abcdef"].join(""),
      ["FOO_sk-proj", "-", "FakeKey0123456789abcdef"].join(""),
      ["sk-ant", "-", "FakeKey0123456789abcdef"].join(""),
      ["AIza", "SyFakeTestKey0123456789abcdef"].join(""),
      ["ghp", "_", "FakeToken0123456789abcdef"].join(""),
      ["github_pat", "_", "FakeToken0123456789abcdef"].join(""),
      ["AK", "IA", "0123456789ABCDEF"].join(""),
      ["AS", "IA", "0123456789ABCDEF"].join(""),
      ["Bearer", " ", "abc123def456ghi+/="].join(""),
      ["-----BEGIN ", "PRIVATE KEY-----"].join(""),
    ]) {
      expect(() => pruefeSicherheit(`text ${s} ende`, "t"), "pruefeSicherheit").toThrow(/Geheimnismuster/);
    }
    expect(pruefeSicherheit("sauberer Bericht ticket-2026-1234 risk-assessment-matrix task-beschreibung-neu", "t")).toBe(true);

    const tmp = mkdtempSync(path.join(tmpdir(), "cr15-v3-test-"));
    try {
      const arbeitsOrdner = path.join(tmp, "abnahme");
      const zipPfad = path.join(tmp, "CENTRIC-CRYSTAL-15-FINAL-ABNAHME-V3.zip");
      mkdirSync(path.join(arbeitsOrdner, "01-ORIGINAL"), { recursive: true });
      mkdirSync(path.join(arbeitsOrdner, "04-FINAL-DESKTOP"), { recursive: true });
      const png = baueTestPngBuffer(8, 8, () => [200, 120, 80, 255]);
      writeFileSync(path.join(arbeitsOrdner, "01-ORIGINAL", "a.png"), png);
      writeFileSync(path.join(arbeitsOrdner, "04-FINAL-DESKTOP", "b.png"), png);

      const res = erstelleV3AbnahmePaket({
        arbeitsOrdner,
        zipPfad,
        meta: { originalCommit: "ref", istCommit: "9ac59089b", finalCommit: "test", umgebung: "vitest" },
        paare: [{
          titel: "Startseite", thema: "light", viewport: "desktop", glas: "standard", ansicht: "start",
          schweregrad: "info", groesse: "1440×900", originalSrc: "01-ORIGINAL/a.png", finalSrc: "04-FINAL-DESKTOP/b.png",
        }],
        chmod600: true,
      });

      expect(res.ordner).toBe(15);
      expect(res.dateien).toBe(4); // a.png, b.png, index.html, SHA256SUMS.txt
      expect(statSync(zipPfad).mode & 0o777).toBe(0o600);
      const html = readFileSync(path.join(arbeitsOrdner, "index.html"), "utf8");
      expect(html).not.toMatch(/https?:\/\//);
      expect(html).toContain("Vorher-Nachher-Schieberegler");
      expect(baueV3GalerieHtml({ meta: {}, paare: [] })).toContain("1:1-Originalzoom");

      const py = spawnSync("python3", ["-c", `import zipfile; z=zipfile.ZipFile(${JSON.stringify(zipPfad)}); assert z.testzip() is None; print(len(z.namelist()))`], { encoding: "utf8" });
      expect(py.status, py.stderr).toBe(0);
      expect(Number(py.stdout.trim())).toBe(4);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("Aufnahmeplan deckt 15 Ordner, 7 Desktop-, 8 Mobil-Größen, 3 Glasstufen, 12 Module & 17 Website-Seiten duplikatfrei ab", () => {
    const plan = baueAufnahmeplan();
    const val = validiereAufnahmeplan(plan);
    expect(val.ok, val.fehler.join("; ")).toBe(true);
    expect(val.summen.pflichtOrdner).toBe(15);
    expect(DESKTOP_AUFLOESUNGEN.map((d) => d.kurz)).toEqual([
      "1280x720", "1366x768", "1440x900", "1536x864", "1920x1080", "2560x1440", "3840x2160",
    ]);
    expect(MOBIL_AUFLOESUNGEN.map((m) => m.kurz)).toEqual([
      "320x568", "360x640", "360x800", "375x667", "390x844", "393x852", "412x915", "430x932",
    ]);
    expect(GLAS_INTENSITAETEN).toEqual(["dezent", "standard", "intensiv"]);
    expect(BRANCHENMODULE_12).toHaveLength(12);
    expect(WEBSITE_SEITEN_17).toHaveLength(17);

    // 0 Duplikate in IDs und Dateipfaden
    expect(new Set(plan.aufnahmen.map((a) => a.id)).size).toBe(plan.aufnahmen.length);
    expect(new Set(plan.aufnahmen.map((a) => a.relPfad)).size).toBe(plan.aufnahmen.length);

    // Login = echte Maske, Monatsplan = 31 Tagesköpfe, 200 %-Text vorhanden
    expect(plan.aufnahmen.some((a) => a.ansicht === "login" && a.typ === "login")).toBe(true);
    expect(plan.aufnahmen.some((a) => a.ansicht === "monatsplan" && a.typ === "monatsplan" && a.tagesKoepfe === 31 && a.schichtzeilenMessung)).toBe(true);
    expect(plan.aufnahmen.some((a) => a.textSkala === 2 && a.ordner === "04-FINAL-DESKTOP")).toBe(true);
    expect(plan.aufnahmen.some((a) => a.textSkala === 2 && a.ordner === "06-FINAL-MOBIL")).toBe(true);
    expect(plan.aufnahmen.some((a) => a.groesse === "844x390-quer")).toBe(true);
  });

  it("aufnahme-runner --dry-run, --only-Filter & externe R1/Nachweis-Integration funktionieren ohne Chromium", () => {
    const opts = parseCliArgs(["--dry-run", "--only=04-FINAL-DESKTOP,06-FINAL-MOBIL"]);
    const bericht = erstelleDryRunBericht(opts);
    expect(bericht.browserGestartet).toBe(false);
    expect(bericht.validierungVollplan.ok).toBe(true);
    expect(bericht.referenzfirma.ok).toBe(true);
    expect(bericht.auswahl.ordner).toBe(2);
    expect(() => erstelleDryRunBericht(parseCliArgs(["--dry-run", "--only=99-UNGUELTIG"]))).toThrow(/Ungültiger Ordner/);

    const cli = spawnSync("node", ["werkzeug/crystal15-v3-abnahme/aufnahme-runner.mjs", "--dry-run"], {
      cwd: process.cwd(),
      encoding: "utf8",
    });
    expect(cli.status, cli.stderr).toBe(0);
    const parsed = JSON.parse(cli.stdout);
    expect(parsed.modus).toBe("dry-run");
    expect(parsed.validierungVollplan.ok).toBe(true);
    expect(parsed.auswahl.ordner).toBe(15);

    // Externe R1-Isolation & Nachweis-Integration (fail-closed bei lokalem Pfad)
    const tmp = mkdtempSync(path.join(tmpdir(), "cr15-v3-ext-"));
    try {
      const isoDir = path.join(tmp, "iso");
      const nachDir = path.join(tmp, "nach");
      const outDir = path.join(tmp, "out");
      mkdirSync(isoDir, { recursive: true });
      mkdirSync(nachDir, { recursive: true });
      writeFileSync(path.join(isoDir, "r1-a-hintergrund.png"), baueTestPngBuffer(4, 4, () => [10, 20, 30, 255]));
      writeFileSync(path.join(nachDir, "perf-referenz.json"), JSON.stringify({ ok: true }));
      const ext = integriereExterneDateien({ plan: baueAufnahmeplan(), arbeitsOrdner: outDir, isolationDir: isoDir, nachweiseDir: nachDir });
      expect(ext.uebernommen).toHaveLength(2);
      expect(ext.fehlend.length).toBeGreaterThan(0);

      writeFileSync(path.join(nachDir, "perf-referenz.json"), `{"pfad":"${["/home", "user"].join("/")}"}`);
      expect(() => integriereExterneDateien({ plan: baueAufnahmeplan(), arbeitsOrdner: outDir, isolationDir: isoDir, nachweiseDir: nachDir })).toThrow(/lokaler Pfad/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("Abweichungs- & Regelberichts-Auswertung liefert exakt 11 §-15-Spalten, 14 §-21-Felder & ehrliche 'ausstehend'-Werte", () => {
    expect(PFLICHT_SPALTEN_S15).toHaveLength(11);
    expect(PFLICHT_FELDER_S21).toHaveLength(14);

    const manifest = {
      meta: { stand: "2026-12-20", produktiveAppRevision: "abc1234" },
      vergleichStart: { gesamt: { ssim: 0.94 } },
      ergebnisse: [
        {
          id: "final-m-390x844-light-start",
          ordner: "06-FINAL-MOBIL",
          ansicht: "start",
          groesse: "390x844",
          thema: "light",
          relPfad: "06-FINAL-MOBIL/final-m-390x844-light-start.png",
          status: "OK",
          kennzahlen: { mobilTagesbesetzung: { status: "teilweise", sichtbarPct: 60 }, ueberlagerungen: [] },
        },
        {
          id: "final-d-1440x900-light-monatsplan",
          ordner: "04-FINAL-DESKTOP",
          ansicht: "monatsplan",
          groesse: "1440x900",
          thema: "light",
          relPfad: "04-FINAL-DESKTOP/final-d-1440x900-light-monatsplan.png",
          status: "FAIL",
          fehler: ["Monatsplan-Gate: erwartet 31 Tagesköpfe, gefunden 28"],
        },
        {
          id: "final-d-1280x720-light-start",
          ordner: "04-FINAL-DESKTOP",
          ansicht: "start",
          groesse: "1280x720",
          thema: "light",
          relPfad: "04-FINAL-DESKTOP/final-d-1280x720-light-start.png",
          status: "OK",
          kennzahlen: { arbeitsflaeche: { anteilPct: 48 }, ueberlagerungen: [] },
        },
      ],
      abweichungen: [
        { komponente: "Randlinie", schweregrad: "niedrig", fundstelle: "04-FINAL-DESKTOP/a.png" },
      ],
    };

    const abw = extrahiereAbweichungen(manifest);
    expect(abw).toHaveLength(4);
    expect(abw.map((a) => a.schweregrad)).toEqual(["kritisch", "hoch", "mittel", "niedrig"]);
    for (const a of abw) {
      expect(Object.keys(a)).toEqual([...PFLICHT_SPALTEN_S15]);
      expect(SCHWEREGRADE_SORTIERUNG).toContain(a.schweregrad);
    }

    const regel = baueRegelberichtFelder(manifest, abw);
    expect(Object.keys(regel)).toEqual([...PFLICHT_FELDER_S21]);
    expect(regel.produktiveAppRevision).toBe("abc1234");
    expect(regel.produktiveWebsiteRevision).toBe("ausstehend");
    expect(regel.verifizierteWebglUmgebungen).toBe("ausstehend");
    expect(regel.preisparitaet).toBe("ausstehend");
    expect(regel.performanceVorherNachher).toBe("ausstehend");
    expect(regel.offeneBefundeNachSchweregrad).toEqual({ kritisch: 1, hoch: 1, mittel: 1, niedrig: 1 });
    expect(regel.gepruefteAnsichten).toEqual({ gesamt: 3, ok: 2, fail: 1 });

    const tmp = mkdtempSync(path.join(tmpdir(), "cr15-v3-bericht-"));
    try {
      const inJson = path.join(tmp, "ergebnisse.json");
      const outDir = path.join(tmp, "out");
      writeFileSync(inJson, JSON.stringify(manifest), "utf8");

      const erg = erzeugeAbnahmeBerichte({ manifest, ausgabeOrdner: outDir });
      expect(erg.dateien).toHaveLength(3);
      const md = readFileSync(path.join(outDir, "15-RESTABWEICHUNGEN", "RESTABWEICHUNGEN.md"), "utf8");
      expect(md).toContain("Vorher-Nachher-Nachweis");
      expect(md).toContain("kritisch: 1, hoch: 1, mittel: 1, niedrig: 1");
      const regelDisk = JSON.parse(readFileSync(path.join(outDir, "REGELBERICHT-V3-FELDER.json"), "utf8"));
      expect(Object.keys(regelDisk)).toHaveLength(14);

      const cli = spawnSync("node", ["werkzeug/crystal15-v3-abnahme/abnahme-vergleich-bericht.mjs", `--input=${inJson}`, `--out=${outDir}`], {
        cwd: process.cwd(),
        encoding: "utf8",
      });
      expect(cli.status, cli.stderr).toBe(0);
      expect(JSON.parse(cli.stdout).felderS21).toBe(14);

      const cliDry = spawnSync("node", ["werkzeug/crystal15-v3-abnahme/abnahme-vergleich-bericht.mjs", "--dry-run"], {
        cwd: process.cwd(),
        encoding: "utf8",
      });
      expect(cliDry.status, cliDry.stderr).toBe(0);
      expect(JSON.parse(cliDry.stdout).spaltenS15).toBe(11);

      expect(() => erzeugeAbnahmeBerichte({
        manifest: { abweichungen: [{ komponente: "Leak", fundstelle: ["/home", "user"].join("/") }] },
        ausgabeOrdner: outDir,
      })).toThrow(/lokaler Pfad/);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("PNG-Duplikatprüfer erkennt byte-identische Aufnahmen, schwarze Frames & Maßabweichungen (DPR-sicher)", () => {
    const tmp = mkdtempSync(path.join(tmpdir(), "cr15-v3-dup-"));
    try {
      const a = baueTestPngBuffer(32, 32, (x, y) => ((x + y) % 2 === 0 ? [220, 180, 150, 255] : [80, 40, 20, 255]));
      const b = baueTestPngBuffer(32, 32, () => [0, 0, 0, 255]);
      const c = baueTestPngBuffer(64, 64, (x, y) => ((x + y) % 2 === 0 ? [240, 200, 170, 255] : [60, 30, 15, 255]));

      expect(lesePngDimensionen(a)).toEqual({ breite: 32, hoehe: 32 });
      writeFileSync(path.join(tmp, "start-dezent.png"), a);
      writeFileSync(path.join(tmp, "start-intensiv.png"), a);
      writeFileSync(path.join(tmp, "leer.png"), b);
      writeFileSync(path.join(tmp, "view-32x32-dpr2.png"), c); // 64x64 = 2x DPR -> OK
      writeFileSync(path.join(tmp, "view-100x100-klein.png"), a); // abgeschnitten -> FAIL

      const res = pruefePngVerzeichnis(tmp);
      expect(res.ok).toBe(false);
      expect(res.anzahl).toBe(5);
      expect(res.duplikate).toHaveLength(1);
      expect(res.duplikate[0].anzahl).toBe(3); // start-dezent, start-intensiv, view-100x100-klein
      expect(res.schwarz).toEqual(["leer.png"]);
      expect(res.massAbweichungen).toHaveLength(1);
      expect(res.massAbweichungen[0].datei).toBe("view-100x100-klein.png");

      const okDir = path.join(tmp, "ok");
      mkdirSync(okDir, { recursive: true });
      writeFileSync(path.join(okDir, "ok-32x32.png"), a);
      writeFileSync(path.join(okDir, "ok-32x32-dpr2.png"), c);
      expect(pruefePngVerzeichnis(okDir).ok).toBe(true);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
