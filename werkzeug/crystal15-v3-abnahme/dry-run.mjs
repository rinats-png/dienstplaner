/* ==========================================================================
   CRYSTAL-R7 (V3) — Synthetischer Dry-Run ohne Chromium/Playwright

   Prüft alle Module Ende-zu-Ende mit synthetischen Mini-PNGs:
   - Referenzfirma (21/19/2, 3 Standorte, 3 Schichten, 3 Anträge, Übergabe)
   - Pre-Screenshot-Gate (Positiv- und harte FAIL-Fälle)
   - SSIM-Selbsttest, Pixelabweichung, Farbabstand, Überlagerung,
     Arbeitsfläche %, Monatsplan-Zeilen, Mobil-Tagesbesetzung vor Scroll
   - V3-ZIP-Generator (alle 15 Pflichtordner, Offline-HTML, SHA256SUMS.txt)
   ========================================================================== */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { writeFileSync } from "node:fs";
import { baueReferenzfirma, baueGrossbestandSzenario, pruefeReferenzfirma } from "./referenzfirma-fixture.mjs";
import { istSchwarzerFrame, pruefeScreenshotGate } from "./pre-screenshot-gate.mjs";
import {
  baueTestPngBuffer,
  berechneArbeitsflaeche,
  mobilSichtbarkeitVorScroll,
  monatsplanKennzahlen,
  pruefeBoundingBoxUeberlagerung,
  vergleicheBilder,
} from "./vergleichsmessung.mjs";
import { pngDekodieren } from "../crystal15-materialprobe.mjs";
import { erstelleV3AbnahmePaket, PFLICHT_ORDNER_15 } from "./v3-zip-generator.mjs";

export function runDryRun() {
  const firma = baueReferenzfirma();
  const firmaPruefung = pruefeReferenzfirma(firma);
  const gross = baueGrossbestandSzenario({ anzahlPersonen: 500 });

  const pngA = baueTestPngBuffer(32, 32, (x, y) => ((x + y) % 2 === 0 ? [240, 232, 224, 255] : [167, 77, 49, 255]));
  const pngB = baueTestPngBuffer(32, 32, (x, y) => ((x + y) % 2 === 0 ? [220, 210, 200, 255] : [120, 60, 40, 255]));
  const pngSchwarz = baueTestPngBuffer(32, 32, () => [0, 0, 0, 255]);
  const imgA = pngDekodieren(pngA);
  const imgB = pngDekodieren(pngB);
  const imgSchwarz = pngDekodieren(pngSchwarz);

  const ssimIdent = vergleicheBilder(imgA, imgA).gesamt;
  const ssimDiff = vergleicheBilder(imgA, imgB).gesamt;

  const gateLoginOk = pruefeScreenshotGate({
    splashDetached: true, fontsReady: true, datenGeladen: true, fehlerseite: false,
    unerwarteteDialoge: 0, ueberlagerungen: 0, defekteBilder: 0, schwarzerFrame: false,
    overflowPx: 0, hatCodeInput: true, hatSubmitButton: true, route: "/login",
  }, { typ: "login", route: "/login" });

  const gateSchwarzFail = pruefeScreenshotGate({
    splashDetached: true, fontsReady: true, datenGeladen: true,
    schwarzerFrame: istSchwarzerFrame(imgSchwarz), hauptinhaltSichtbar: true,
  }, { typ: "start" });

  const gateMonatsplanFail = pruefeScreenshotGate({
    splashDetached: true, fontsReady: true, datenGeladen: true,
    kalenderZellen: 120, tagesKoepfe: 28,
  }, { typ: "monatsplan", tagesKoepfe: 31 });

  const arbeitsflaeche = berechneArbeitsflaeche(
    { width: 1440, height: 900 },
    [{ art: "seite", w: 240 }, { art: "kopf", h: 64 }],
  );
  const mp = monatsplanKennzahlen({
    zeilenBoxen: Array.from({ length: 12 }, (_, i) => ({ y: 200 + i * 70, h: 56 })),
    viewportHeight: 900,
    kopfEndeY: 190,
  });
  const mobilSicht = mobilSichtbarkeitVorScroll({ tagesbesetzungBox: { y: 180, h: 240 }, viewportHeight: 844 });
  const konflikte = pruefeBoundingBoxUeberlagerung([
    { id: "a", x: 0, y: 0, w: 100, h: 100 },
    { id: "b", x: 80, y: 80, w: 100, h: 100 },
  ]);

  const tmp = mkdtempSync(path.join(tmpdir(), "cr15-v3-dry-"));
  let paket;
  try {
    const arbeitsOrdner = path.join(tmp, "paket");
    const zipPfad = path.join(tmp, "CENTRIC-CRYSTAL-15-FINAL-ABNAHME-V3.zip");
    const sampleA = path.join(arbeitsOrdner, "01-ORIGINAL", "sample-a.png");
    const sampleB = path.join(arbeitsOrdner, "04-FINAL-DESKTOP", "sample-b.png");
    paket = erstelleV3AbnahmePaket({
      arbeitsOrdner,
      zipPfad,
      meta: { originalCommit: "referenz-paket", istCommit: "9ac59089b", finalCommit: "dry-run", umgebung: "node-dry-run" },
      paare: [],
    });
    writeFileSync(sampleA, pngA);
    writeFileSync(sampleB, pngB);
    paket = erstelleV3AbnahmePaket({
      arbeitsOrdner,
      zipPfad,
      meta: { originalCommit: "referenz-paket", istCommit: "9ac59089b", finalCommit: "dry-run", umgebung: "node-dry-run" },
      paare: [{
        titel: "Dry-Run Startseite",
        thema: "light",
        viewport: "desktop",
        glas: "standard",
        ansicht: "start",
        schweregrad: "info",
        groesse: "32x32",
        originalSrc: "01-ORIGINAL/sample-a.png",
        finalSrc: "04-FINAL-DESKTOP/sample-b.png",
      }],
    });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  return {
    firmaOk: firmaPruefung.ok,
    kennzahlen: firmaPruefung.kennzahlen,
    grossbestandPersonen: gross.personen.length,
    ssimIdent: ssimIdent.ssim,
    ssimDiff: ssimDiff.ssim,
    farbAbstandDiff: ssimDiff.farbAbstandRgb,
    gateLoginOk: gateLoginOk.ok,
    gateSchwarzFailOk: gateSchwarzFail.ok,
    gateMonatsplanFailOk: gateMonatsplanFail.ok,
    arbeitsflaechePct: arbeitsflaeche.anteilPct,
    monatsplanVollSichtbar: mp.vollstaendigSichtbar,
    mobilSicht: mobilSicht.status,
    ueberlagerungen: konflikte.length,
    pflichtOrdner: PFLICHT_ORDNER_15.length,
    paketDateien: paket.dateien,
    paketBytes: paket.zipBytes,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]).endsWith("dry-run.mjs")) {
  console.log(JSON.stringify(runDryRun(), null, 2));
}
