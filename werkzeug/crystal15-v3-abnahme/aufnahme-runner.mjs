/* ==========================================================================
   CRYSTAL-R7 (V3 § 14, § 15 & § 19) — Aufnahme-Runner (Orchestrator)

   Verbindet alle 5 V3-Bausteine für die unabhängige Browser-Abnahme (Runde 2):
   - `aufnahmeplan.mjs` (15 Pflichtordner, 7 Desktop-, 8 Mobil-Größen, 17 Seiten, 12 Module)
   - `referenzfirma-fixture.mjs` (21/19/2-Referenzfirma + 500-MA-Großbestand)
   - `pre-screenshot-gate.mjs` (`gateInSeiteMessen()` + `pruefeScreenshotGate()` + `istSchwarzerFrame()`)
   - `vergleichsmessung.mjs` (SSIM, Pixel-%, ΔRGB, Arbeitsfläche, Monatsplanzeilen, Mobil-Sicht)
   - `v3-zip-generator.mjs` (`erstelleV3AbnahmePaket()`, SHA256SUMS.txt, chmod 600)

   CLI-Optionen:
     --dry-run                Kein Browserstart; gibt Plan, Soll-Counts & Validierung als JSON aus
     --only=<ordner[,...]>    Beschränkt auf einzelne Pflichtordner (z. B. 04-FINAL-DESKTOP)
     --out=<dir>              Ausgabe-Arbeitsordner für Bilder, Protokoll & Galerie
     --zip=<pfad>             Optionaler Zielpfad für V3-ZIP (mit chmod 600)
     --basis=<url>            Basis-URL der gebauten Ziel-App (Runde 2)
     --original=<url>         Optionale Basis-URL der Original-Referenz
     --website=<url-oder-dir> Optionale URL/Verzeichnis der gebauten Website
     --isolation=<dir>        Optionaler Ordner mit R1-A/B/C/D-Isolationsbildern
     --nachweise=<dir>        Optionaler Ordner mit Dateien für 11-PERFORMANCE … 15-RESTABWEICHUNGEN
     --final-commit=<sha>     Commit-SHA des Final-Stands
     --ist-commit=<sha>       Commit-SHA des Ausgangsstands
     --original-commit=<sha>  Kennung der Original-Referenz
   ========================================================================== */
/* global document, requestAnimationFrame */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { pngDekodieren } from "../crystal15-materialprobe.mjs";
import { baueAufnahmeplan, validiereAufnahmeplan, zaehleJeOrdner } from "./aufnahmeplan.mjs";
import { gateInSeiteMessen, istSchwarzerFrame, pruefeScreenshotGate } from "./pre-screenshot-gate.mjs";
import { baueGrossbestandSzenario, baueReferenzfirma, pruefeReferenzfirma } from "./referenzfirma-fixture.mjs";
import {
  berechneArbeitsflaeche,
  mobilSichtbarkeitVorScroll,
  monatsplanKennzahlen,
  pruefeBoundingBoxUeberlagerung,
  vergleicheBilder,
} from "./vergleichsmessung.mjs";
import { erstelleV3AbnahmePaket, PFLICHT_ORDNER_15, pruefeSicherheit } from "./v3-zip-generator.mjs";

/** Parst CLI-Flags deterministisch ohne externe Abhängigkeiten. */
export function parseCliArgs(argv = process.argv.slice(2)) {
  const opts = {
    dryRun: false,
    only: null,
    out: null,
    zip: null,
    basis: null,
    original: null,
    website: null,
    isolation: null,
    nachweise: null,
    finalCommit: "ausstehend",
    istCommit: "ausstehend",
    originalCommit: "referenz-paket",
  };
  for (const arg of argv) {
    if (arg === "--dry-run") opts.dryRun = true;
    else if (arg.startsWith("--only=")) {
      opts.only = arg.slice(7).split(",").map((s) => s.trim()).filter(Boolean);
    } else if (arg.startsWith("--out=")) opts.out = arg.slice(6);
    else if (arg.startsWith("--zip=")) opts.zip = arg.slice(6);
    else if (arg.startsWith("--basis=")) opts.basis = arg.slice(8);
    else if (arg.startsWith("--original=")) opts.original = arg.slice(11);
    else if (arg.startsWith("--website=")) opts.website = arg.slice(10);
    else if (arg.startsWith("--isolation=")) opts.isolation = arg.slice(12);
    else if (arg.startsWith("--nachweise=")) opts.nachweise = arg.slice(12);
    else if (arg.startsWith("--final-commit=")) opts.finalCommit = arg.slice(15);
    else if (arg.startsWith("--ist-commit=")) opts.istCommit = arg.slice(13);
    else if (arg.startsWith("--original-commit=")) opts.originalCommit = arg.slice(18);
    else throw new Error(`Unbekanntes CLI-Argument: ${arg}`);
  }
  return opts;
}

/** Prüft `--only`-Ordner gegen die exakt 15 Pflichtordner. */
function pruefeOnlyOrdner(only) {
  if (!only || !only.length) return null;
  for (const o of only) {
    if (!PFLICHT_ORDNER_15.includes(o)) {
      throw new Error(`Ungültiger Ordner in --only: "${o}" (erlaubt: ${PFLICHT_ORDNER_15.join(", ")})`);
    }
  }
  return only;
}

/** Übernimmt vorhandene R1-Isolationsbilder & Nachweis-Dateien (11–15) fehlertolerant mit Protokoll. */
export function integriereExterneDateien({ plan, arbeitsOrdner, isolationDir = null, nachweiseDir = null }) {
  const uebernommen = [];
  const fehlend = [];

  for (const slot of plan.isolationSlots) {
    const quelle = isolationDir ? path.join(isolationDir, slot.datei) : null;
    if (quelle && existsSync(quelle)) {
      const ziel = path.join(arbeitsOrdner, slot.ordner, slot.datei);
      mkdirSync(path.dirname(ziel), { recursive: true });
      copyFileSync(quelle, ziel);
      uebernommen.push({ art: "isolation", id: slot.id, relPfad: `${slot.ordner}/${slot.datei}` });
    } else {
      fehlend.push({ art: "isolation", id: slot.id, erwartet: slot.datei, ordner: slot.ordner });
    }
  }

  for (const slot of plan.nachweisSlots) {
    const kandidaten = nachweiseDir
      ? [path.join(nachweiseDir, slot.ordner, slot.datei), path.join(nachweiseDir, slot.datei)]
      : [];
    const quelle = kandidaten.find((k) => existsSync(k));
    if (quelle) {
      const ziel = path.join(arbeitsOrdner, slot.ordner, slot.datei);
      mkdirSync(path.dirname(ziel), { recursive: true });
      if (/\.(md|json|txt|html)$/i.test(slot.datei)) {
        pruefeSicherheit(readFileSync(quelle, "utf8"), `${slot.ordner}/${slot.datei}`);
      }
      copyFileSync(quelle, ziel);
      uebernommen.push({ art: "nachweis", id: slot.id, relPfad: `${slot.ordner}/${slot.datei}` });
    } else {
      fehlend.push({ art: "nachweis", id: slot.id, erwartet: slot.datei, ordner: slot.ordner });
    }
  }

  return { uebernommen, fehlend };
}

/** Wartet auf entfernten Splashscreen + 2 Animationsframes und schließt ein aktives Tour-Overlay. */
async function bereiteSeiteVor(page, shot) {
  const start = page.locator('[aria-label="CENTRIC wird gestartet"]');
  await start.waitFor({ state: "detached", timeout: 20000 });
  const tourSchliessen = page.locator('[aria-label="Tour schließen"]');
  if (await tourSchliessen.count()) {
    await tourSchliessen.first().click({ timeout: 2000 }).catch(() => {});
  }
  await page.evaluate(async ({ thema, glas, textSkala, feldmodus }) => {
    const root = document.documentElement;
    const themeWert = thema === "midnight" ? "dunkel" : "hell";
    root.setAttribute("data-v4-thema", themeWert);
    root.setAttribute("data-thema", themeWert);
    if (glas === "standard") root.removeAttribute("data-c15-glas");
    else root.setAttribute("data-c15-glas", glas);
    root.style.fontSize = textSkala > 1 ? `${Math.round(textSkala * 100)}%` : "";
    if (feldmodus) root.classList.add("feldmodus");
    else root.classList.remove("feldmodus");
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, shot);
}

/** Erfasst Layout-Kennzahlen (§ 15) für Arbeitsfläche, Monatsplanzeilen und Mobil-Tagesbesetzung. */
async function messeLayoutKennzahlen(page, shot) {
  const boxen = await page.evaluate(() => {
    const rect = (el) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? { x: r.x, y: r.y, w: r.width, h: r.height } : null;
    };
    const chrom = [];
    const seite = rect(document.querySelector(".seitenleiste"));
    const kopf = rect(document.querySelector(".kopfblock, header"));
    const fuss = rect(document.querySelector("footer, .fussleiste"));
    if (seite) chrom.push({ art: "seite", ...seite });
    if (kopf) chrom.push({ art: "kopf", ...kopf });
    if (fuss) chrom.push({ art: "fuss", ...fuss });
    const zeilenBoxen = [...document.querySelectorAll("tbody tr, .mp-zeile")].map((el) => rect(el)).filter(Boolean);
    const kopfEl = document.querySelector("thead");
    const kopfEndeY = kopfEl ? kopfEl.getBoundingClientRect().bottom : 0;
    const tagesbesetzungBox = rect(document.querySelector(".st-aktion, .tagesbesetzung, [data-tagesbesetzung]"));
    const elemente = [...document.querySelectorAll(".st-aktion, .st-k, .karte")].slice(0, 12);
    const karten = elemente.map((el, i) => {
      const r = rect(el);
      if (!r) return null;
      const vorfahren = [];
      for (let j = 0; j < elemente.length; j++) {
        if (j !== i && elemente[j].contains(el)) vorfahren.push(`k-${j}`);
      }
      return { id: `k-${i}`, ...r, vorfahren };
    }).filter(Boolean);
    const offlineBannerSichtbar = Boolean([...document.querySelectorAll(".offlineleiste, [role='status']")]
      .find((el) => /keine verbindung|offline/i.test(el.textContent || "") && el.getBoundingClientRect().height > 0));
    return { chrom, zeilenBoxen, kopfEndeY, tagesbesetzungBox, karten, offlineBannerSichtbar };
  });

  const vp = { width: shot.breite, height: shot.hoehe };
  const kenn = {
    arbeitsflaeche: berechneArbeitsflaeche(vp, boxen.chrom),
    ueberlagerungen: pruefeBoundingBoxUeberlagerung(boxen.karten),
    offlineBannerSichtbar: boxen.offlineBannerSichtbar,
  };
  if (shot.schichtzeilenMessung) {
    kenn.monatsplan = monatsplanKennzahlen({
      zeilenBoxen: boxen.zeilenBoxen,
      viewportHeight: shot.hoehe,
      kopfEndeY: boxen.kopfEndeY,
    });
  }
  if (shot.tagesbesetzungMessung) {
    kenn.mobilTagesbesetzung = mobilSichtbarkeitVorScroll({
      tagesbesetzungBox: boxen.tagesbesetzungBox,
      viewportHeight: shot.hoehe,
    });
  }
  return kenn;
}

/** Führt eine einzelne Aufnahme inkl. hartem Pre-Screenshot-Gate & Schwarzframe-Check aus. */
async function fuehreShotAus(page, shot, zielBasis, url) {
  await page.setViewportSize({ width: shot.breite, height: shot.hoehe });
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
  await bereiteSeiteVor(page, shot);

  const snap = await gateInSeiteMessen(page, {
    typ: shot.typ,
    route: shot.route,
    rolle: shot.rolle,
    firma: shot.art === "website" ? null : "m-ref-crystal15",
  });
  const gate = pruefeScreenshotGate(snap, {
    typ: shot.typ,
    route: shot.route,
    rolle: shot.rolle,
    tagesKoepfe: shot.tagesKoepfe || undefined,
  });

  if (!gate.ok) {
    return { id: shot.id, ordner: shot.ordner, relPfad: shot.relPfad, status: "FAIL", fehler: gate.fehler, gate };
  }

  const vollPfad = path.join(zielBasis, shot.relPfad);
  mkdirSync(path.dirname(vollPfad), { recursive: true });
  const locator = shot.cropSelektor ? page.locator(shot.cropSelektor).first() : null;
  const pngBuf = locator && (await locator.count())
    ? await locator.screenshot({ type: "png" })
    : await page.screenshot({ type: "png", fullPage: shot.art === "website" });

  const img = pngDekodieren(pngBuf);
  if (istSchwarzerFrame(img)) {
    return {
      id: shot.id, ordner: shot.ordner, relPfad: shot.relPfad, status: "FAIL",
      fehler: ["Schwarzer/leerer Frame nach Screenshot-Aufnahme erkannt"],
    };
  }

  writeFileSync(vollPfad, pngBuf);
  const kennzahlen = await messeLayoutKennzahlen(page, shot);
  return {
    id: shot.id,
    ordner: shot.ordner,
    relPfad: shot.relPfad,
    status: "OK",
    bytes: pngBuf.length,
    kennzahlen,
  };
}

/** Baut den maschinenlesbaren Dry-Run-Bericht ohne Browserstart. */
export function erstelleDryRunBericht(opts) {
  const only = pruefeOnlyOrdner(opts.only);
  const vollPlan = baueAufnahmeplan();
  const vollValid = validiereAufnahmeplan(vollPlan);
  const plan = only ? baueAufnahmeplan({ nurOrdner: only }) : vollPlan;
  const referenz = baueReferenzfirma();
  const refCheck = pruefeReferenzfirma(referenz);
  const grossbestand = baueGrossbestandSzenario({ anzahlPersonen: 500 });

  return {
    modus: "dry-run",
    browserGestartet: false,
    only: only || "alle-15-ordner",
    validierungVollplan: {
      ok: vollValid.ok,
      fehler: vollValid.fehler,
      summen: vollValid.summen,
    },
    referenzfirma: {
      ok: refCheck.ok,
      kennzahlen: refCheck.kennzahlen,
      hatZyklus: Boolean(referenz.zyklus && referenz.zyklus.tage.length === 21),
      hatMindest: referenz.dienstarten.every((d) => d.mindest && d.mindest.mo_do > 0),
      abweichungenAmStichtag: Object.keys(referenz.abweichungen || {}).length,
      grossbestandPersonen: grossbestand.personen.length,
    },
    auswahl: {
      ordner: plan.ordnerListe.length,
      aufnahmen: plan.aufnahmen.length,
      isolation: plan.isolationSlots.length,
      nachweise: plan.nachweisSlots.length,
      gesamt: plan.aufnahmen.length + plan.isolationSlots.length + plan.nachweisSlots.length,
      jeOrdner: Object.fromEntries(
        Object.entries(zaehleJeOrdner(plan)).filter(([ordner]) => plan.ordnerListe.includes(ordner)),
      ),
    },
    hinweise: [
      "Playwright wurde im --dry-run-Modus nicht importiert oder gestartet.",
      "In Runde 2 wird vor jedem Screenshot gateInSeiteMessen() + istSchwarzerFrame() erzwungen.",
    ],
  };
}

/** Hauptablauf für CLI und Runde-2-Integration. */
export async function runAufnahme(opts) {
  if (opts.dryRun) {
    return erstelleDryRunBericht(opts);
  }
  if (!opts.out) throw new Error("--out=<dir> ist im Capture-Modus erforderlich.");
  if (!opts.basis) throw new Error("--basis=<url> ist im Capture-Modus erforderlich.");

  const only = pruefeOnlyOrdner(opts.only);
  const plan = baueAufnahmeplan({ nurOrdner: only });
  const vollValid = validiereAufnahmeplan(baueAufnahmeplan());
  if (!vollValid.ok) {
    throw new Error(`Aufnahmeplan ungültig: ${vollValid.fehler.join("; ")}`);
  }

  mkdirSync(opts.out, { recursive: true });
  for (const ordner of PFLICHT_ORDNER_15) {
    mkdirSync(path.join(opts.out, ordner), { recursive: true });
  }

  const extern = integriereExterneDateien({
    plan,
    arbeitsOrdner: opts.out,
    isolationDir: opts.isolation,
    nachweiseDir: opts.nachweise,
  });

  // Dynamischer Import: Dry-Run und Unit-Tests berühren Playwright niemals.
  const { chromium } = await import("playwright");
  const browser = await chromium.launch({
    headless: true,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });

  const ergebnisse = [];
  const paare = [];
  // Reguläre Start-/Monatsplan-Shots laufen im Online-Zustand (kein unbeabsichtigtes Offline-Banner).
  const context = await browser.newContext({ deviceScaleFactor: 1, offline: false });
  try {
    const page = await context.newPage();

    for (const shot of plan.aufnahmen) {
      const zielUrl = shot.art === "original" && opts.original
        ? opts.original
        : shot.art === "website" && opts.website
          ? `${opts.website.replace(/\/$/, "")}/${shot.route}`
          : opts.basis;
      const erg = await fuehreShotAus(page, shot, opts.out, zielUrl);
      ergebnisse.push(erg);
      if (erg.status === "OK" && shot.ordner === "04-FINAL-DESKTOP") {
        paare.push({
          titel: `${shot.ansicht} (${shot.groesse}, ${shot.thema})`,
          thema: shot.thema,
          viewport: shot.viewport,
          glas: shot.glas,
          ansicht: shot.ansicht,
          schweregrad: shot.schweregrad,
          groesse: shot.groesse,
          originalSrc: null,
          finalSrc: shot.relPfad,
        });
      }
    }

    // Beispielhafter SSIM-/Pixel-Vergleich, wenn Original- & Final-Startseite existieren
    const origStart = path.join(opts.out, "01-ORIGINAL", "orig-desktop-light-start-standard.png");
    const finalStart = path.join(opts.out, "04-FINAL-DESKTOP", "final-d-1440x900-light-start-standard.png");
    let vergleichStart = null;
    if (existsSync(origStart) && existsSync(finalStart)) {
      vergleichStart = vergleicheBilder(
        pngDekodieren(readFileSync(origStart)),
        pngDekodieren(readFileSync(finalStart)),
      );
    }

    const failCount = ergebnisse.filter((e) => e.status === "FAIL").length;
    const protokoll = {
      status: failCount === 0 ? "OK" : "FAIL",
      aufnahmenGesamt: ergebnisse.length,
      okCount: ergebnisse.length - failCount,
      failCount,
      externeUebernommen: extern.uebernommen.length,
      externeFehlend: extern.fehlend.length,
      vergleichStart,
      ergebnisse,
    };
    writeFileSync(path.join(opts.out, "protokoll.json"), JSON.stringify(protokoll, null, 2), "utf8");

    let zipErgebnis = null;
    if (opts.zip) {
      zipErgebnis = erstelleV3AbnahmePaket({
        arbeitsOrdner: opts.out,
        zipPfad: opts.zip,
        meta: {
          originalCommit: opts.originalCommit,
          istCommit: opts.istCommit,
          finalCommit: opts.finalCommit,
          umgebung: "headless-chromium-swiftshader",
        },
        paare,
        chmod600: true,
      });
    }
    return { ...protokoll, zipErgebnis };
  } finally {
    await browser.close();
  }
}

const istDirektAufruf = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (istDirektAufruf) {
  const opts = parseCliArgs();
  runAufnahme(opts)
    .then((res) => {
      process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
      if (res.status === "FAIL" || (res.validierungVollplan && !res.validierungVollplan.ok)) {
        process.exitCode = 1;
      }
    })
    .catch((err) => {
      process.stderr.write(`Fehler: ${err.message}\n`);
      process.exitCode = 1;
    });
}
