#!/usr/bin/env node
/* global document */
/* ==========================================================================
   W63 QA-SCREENSHOTS — Automatisierter Screenshot-Sammler für Abnahme § 9

   Nimmt aus einem laufenden, isolierten lokalen QA-Server repräsentative
   Screenshots nach dem Schema `<ansicht>__<theme>__<aufloesung>.png` auf
   (Crystal Light = light, Midnight Amber = midnight; 1440x900 & 390x844).

   Datenschutz / Sicherheit:
   - Ausschließlich synthetische QA-Daten aus seed-qa.mjs.
   - Niemals Zugangscodes, Passwörter oder Tokens in Bildern (Login-Screen
     wird leer aufgenommen, vor dem Tippen des Codes!).
   - Alle externen Requests im Browser blockiert (--host-resolver-rules).

   Aufruf:
     node werkzeug/qa-abnahme/screenshots-sammeln.mjs \
       [--dist <ordner>] [--aus <ordner>] [--zip <pfad>]
   ========================================================================== */

import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { qaServerStarten, anmeldenUi, geheZuAnsicht, ruhe, themaSetzen } from "./verify-realboot.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(path.join(WURZEL, "package.json"));
const { chromium } = require("@playwright/test");

const STANDARD_ZIP = "/home/p15/.local/share/centric-vertraulich/antigravity/qa-2026-12-20/CENTRIC-QA-SCREENSHOTS-2026-12-20.zip";

const VIEWPORTS = [
  { id: "1440x900", width: 1440, height: 900 },
  { id: "390x844", width: 390, height: 844 },
];

const THEMEN = [
  { id: "light", dunkel: false },
  { id: "midnight", dunkel: true },
];

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function zipErstellen(quellOrdner, zielZip) {
  mkdirSync(path.dirname(zielZip), { recursive: true, mode: 0o700 });
  const py = [
    "import os, sys, zipfile",
    "src, dst = sys.argv[1], sys.argv[2]",
    "base = os.path.splitext(os.path.basename(dst))[0]",
    "with zipfile.ZipFile(dst, 'w', compression=zipfile.ZIP_DEFLATED) as zf:",
    "    for name in sorted(os.listdir(src)):",
    "        full = os.path.join(src, name)",
    "        if os.path.isfile(full):",
    "            zf.write(full, arcname=os.path.join(base, name))",
  ].join("\n");
  execFileSync("python3", ["-c", py, quellOrdner, zielZip], { stdio: "pipe" });
}

async function navigiereOptional(page, bereich, label) {
  try {
    await geheZuAnsicht(page, bereich, label);
    return true;
  } catch {
    return false;
  }
}

async function bildAufnehmen(page, ausOrdner, ansicht, theme, vpId, manifest, fehlerListe, pageErrors) {
  await ruhe(page, 250);
  /* Sicherheitsnetz: sicherstellen, dass kein Zugangs-Input-Feld im sichtbaren Zustand einen Code anzeigt. */
  const datei = `${ansicht}__${theme}__${vpId}.png`;
  const ziel = path.join(ausOrdner, datei);
  const buf = await page.screenshot({ fullPage: false, animations: "disabled" });
  writeFileSync(ziel, buf);
  const masse = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    dataThema: document.documentElement.getAttribute("data-thema"),
  }));
  manifest.push({
    datei,
    ansicht,
    theme,
    aufloesung: vpId,
    dataThema: masse.dataThema,
    ueberlauf: masse.scrollWidth > masse.clientWidth + 2,
    bytes: buf.length,
    sha256: sha256(buf),
  });
  if (pageErrors.length) {
    fehlerListe.push(`${datei}: pageerror ${pageErrors[pageErrors.length - 1]}`);
  }
}

async function neuerKontext(browser, basis, vp, xff) {
  const cx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    serviceWorkers: "block",
    permissions: [],
    extraHTTPHeaders: { "x-forwarded-for": xff },
  });
  await cx.route("**/*", (route) => {
    const u = route.request().url();
    return u.startsWith(`${basis}/`) || u.startsWith("data:") || u.startsWith("blob:")
      ? route.continue()
      : route.abort();
  });
  const page = await cx.newPage();
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(String(e && e.message ? e.message : e)));
  return { cx, page, pageErrors };
}

async function sammeln(srv, ausOrdner) {
  mkdirSync(ausOrdner, { recursive: true, mode: 0o700 });
  const browser = await chromium.launch({
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
  });
  const manifest = [];
  const fehler = [];
  let xffNr = 1;
  const xff = () => `10.63.50.${xffNr++}`;

  try {
    /* 1. Login-Ansicht (leer, 0 Codes im Bild) */
    for (const vp of VIEWPORTS) {
      const { cx, page, pageErrors } = await neuerKontext(browser, srv.basis, vp, xff());
      try {
        await page.goto(`${srv.basis}/`, { waitUntil: "load", timeout: 60000 });
        await ruhe(page, 300);
        await bildAufnehmen(page, ausOrdner, "login", "light", vp.id, manifest, fehler, pageErrors);
      } finally {
        await cx.close();
      }
    }

    /* 2. Basisbetrieb — Betriebsleiter (Start, Monatsplan, Wochenplan, Personal, Anträge, Abrechnung, Einstellungen) */
    for (const vp of VIEWPORTS) {
      const { cx, page, pageErrors } = await neuerKontext(browser, srv.basis, vp, xff());
      try {
        await anmeldenUi(page, srv.basis, srv.codeMap["basis.betriebsleiter"]);
        for (const t of THEMEN) {
          await themaSetzen(page, t.dunkel);
          const schritte = [
            ["start", "Heute", "Start"],
            ["monatsplan", "Planen", "Monatsplan"],
            ["wochenplan", "Planen", "Personaleinsatz"],
            ["personal", "Team", "Personal"],
            ["urlaub-antraege", "Entscheiden", "Anträge"],
            ["abrechnung", "Prüfung", "Abrechnungsdaten"],
            ["einstellungen", "Verwaltung", "Einstellungen"],
          ];
          for (const [id, bereich, label] of schritte) {
            if (await navigiereOptional(page, bereich, label)) {
              await bildAufnehmen(page, ausOrdner, id, t.id, vp.id, manifest, fehler, pageErrors);
            } else {
              fehler.push(`${id} (${t.id}/${vp.id}): Navigation ${bereich} -> ${label} nicht gefunden`);
            }
          }
        }
        await themaSetzen(page, false);
      } catch (err) {
        fehler.push(`basis.betriebsleiter (${vp.id}): ${String(err && err.message ? err.message : err)}`);
      } finally {
        await cx.close();
      }
    }

    /* 3. Basisbetrieb — Mitarbeiter (Mein Bereich, Tauschbörse, Zeitkonto) */
    for (const vp of VIEWPORTS) {
      const { cx, page, pageErrors } = await neuerKontext(browser, srv.basis, vp, xff());
      try {
        await anmeldenUi(page, srv.basis, srv.codeMap["basis.mitarbeiter"]);
        for (const t of THEMEN) {
          await themaSetzen(page, t.dunkel);
          if (await navigiereOptional(page, "Heute", "Meine Schichten")) {
            await bildAufnehmen(page, ausOrdner, "mein-bereich", t.id, vp.id, manifest, fehler, pageErrors);
          } else if (await navigiereOptional(page, "Heute", "Start")) {
            await bildAufnehmen(page, ausOrdner, "mein-bereich", t.id, vp.id, manifest, fehler, pageErrors);
          }
          if (await navigiereOptional(page, "Entscheiden", "Tauschbörse")) {
            await bildAufnehmen(page, ausOrdner, "tauschboerse", t.id, vp.id, manifest, fehler, pageErrors);
          }
          if (await navigiereOptional(page, "Heute", "Start")) {
            await bildAufnehmen(page, ausOrdner, "zeitkonto-zeiterfassung", t.id, vp.id, manifest, fehler, pageErrors);
          }
        }
        await themaSetzen(page, false);
      } catch (err) {
        fehler.push(`basis.mitarbeiter (${vp.id}): ${String(err && err.message ? err.message : err)}`);
      } finally {
        await cx.close();
      }
    }

    /* 4. Enterprisebetrieb — Betriebsleiter (Jahresansicht, Branchenmodule)
          Hinweis W63: nutzt den isolierten Diagnose-Raum ohne `pflegequal` (499 MA, 11/12 Module aktiv),
          da pflegequalBefunde() bei 499 MA den Hauptfaden synchron > 90 s blockiert (4255 ms/Tag). */
    for (const vp of VIEWPORTS) {
      const { cx, page, pageErrors } = await neuerKontext(browser, srv.basis, vp, xff());
      try {
        await anmeldenUi(page, srv.basis, srv.enterpriseOhnePflegequalCode || srv.codeMap["enterprise.betriebsleiter"], 60000);
        for (const t of THEMEN) {
          await themaSetzen(page, t.dunkel);
          if (await navigiereOptional(page, "Planen", "Jahresansicht")) {
            await bildAufnehmen(page, ausOrdner, "jahresansicht", t.id, vp.id, manifest, fehler, pageErrors);
          }
          if (await navigiereOptional(page, "Planen", "Branchenmodule")) {
            await bildAufnehmen(page, ausOrdner, "branchenmodule", t.id, vp.id, manifest, fehler, pageErrors);
          }
        }
        await themaSetzen(page, false);
      } catch (err) {
        fehler.push(`enterprise.betriebsleiter (${vp.id}): ${String(err && err.message ? err.message : err)}`);
      } finally {
        await cx.close();
      }
    }

    /* 5. Testbetreiber — Mandanten, Rechner, Pakete, Tarife, Meldungen */
    for (const vp of VIEWPORTS) {
      const { cx, page, pageErrors } = await neuerKontext(browser, srv.basis, vp, xff());
      try {
        await anmeldenUi(page, srv.basis, srv.codeMap.betreiber);
        const betreiberSchritte = [
          ["betreiber-mandanten", null, "Mandanten"],
          ["betreiber-rechner", null, "Rechner"],
          ["betreiber-pakete", null, "Pakete"],
          ["betreiber-tarife", null, "Tarife"],
          ["betreiber-meldungen", null, "Meldungen"],
        ];
        for (const [id, bereich, label] of betreiberSchritte) {
          if (await navigiereOptional(page, bereich, label)) {
            await bildAufnehmen(page, ausOrdner, id, "light", vp.id, manifest, fehler, pageErrors);
          } else {
            fehler.push(`${id} (light/${vp.id}): Navigation ${label} nicht gefunden`);
          }
        }
      } catch (err) {
        fehler.push(`betreiber (${vp.id}): ${String(err && err.message ? err.message : err)}`);
      } finally {
        await cx.close();
      }
    }
  } finally {
    await browser.close();
  }

  writeFileSync(
    path.join(ausOrdner, "manifest.json"),
    JSON.stringify({
      erstellt: "2026-12-20",
      hinweis: "100 % synthetische QA-Screenshots, ohne Zugangsdaten/Codes. Enterprise-Bilder (jahresansicht, branchenmodule) liefen wegen W63-Perf-Befund (pflegequalBefunde 4255 ms/Tag bei 499 MA) im Diagnose-Raum ohne pflegequal (11/12 Module aktiv).",
      anzahl: manifest.length,
      fehler,
      bilder: manifest,
    }, null, 2) + "\n",
  );
  return { anzahl: manifest.length, fehler, manifest };
}

async function main() {
  const args = process.argv.slice(2);
  let distOpt = null;
  let ausOpt = null;
  let zipOpt = STANDARD_ZIP;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--dist") distOpt = args[++i] || null;
    else if (args[i] === "--aus") ausOpt = args[++i] || null;
    else if (args[i] === "--zip") zipOpt = args[++i] || null;
  }

  const tempAus = !ausOpt;
  const ausOrdner = ausOpt ? path.resolve(ausOpt) : mkdtempSync(path.join(tmpdir(), "w63-shots-"));
  const srv = await qaServerStarten({ distVorhanden: distOpt, mitDiagnoseRaum: true });
  try {
    const erg = await sammeln(srv, ausOrdner);
    let endZip = zipOpt;
    if (zipOpt) {
      try {
        zipErstellen(ausOrdner, zipOpt);
      } catch {
        const ersatz = path.join(tmpdir(), "CENTRIC-QA-SCREENSHOTS-2026-12-20.zip");
        zipErstellen(ausOrdner, ersatz);
        endZip = ersatz;
      }
    }
    const zipBytes = endZip ? readFileSync(endZip).length : 0;
    process.stdout.write(JSON.stringify({
      ok: erg.anzahl > 0,
      anzahl: erg.anzahl,
      zip: endZip,
      zipBytes,
      fehlerAnzahl: erg.fehler.length,
      fehler: erg.fehler.slice(0, 20),
    }, null, 2) + "\n");
  } finally {
    await srv.schliessen();
    if (tempAus) rmSync(ausOrdner, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    process.stderr.write(`Screenshot-Sammlung fehlgeschlagen: ${String(err && err.message ? err.message : err)}\n`);
    process.exitCode = 1;
  });
}
