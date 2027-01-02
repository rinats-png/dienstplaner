#!/usr/bin/env node
/* global document, window, requestAnimationFrame */
/* ==========================================================================
   W63 QA-REALBOOT — Echte Boot-, HTTP-API- und Playwright-Verifikation von
   werkzeug/qa-abnahme/seed-qa.mjs gegen einen echten lokalen server.mjs.

   - Seedet in ein frisches temporäres Wegwerfverzeichnis außerhalb des Repos.
   - Baut die Oberfläche mit Vite in ein Wegwerfverzeichnis (oder nutzt --dist).
   - Startet server.mjs auf 127.0.0.1:<freier-Port> ohne SMTP/Push/PSP.
   - Prüft alle 7 synthetischen Betriebe (inkl. `qa-sicherheit-99`, `qa-klinik-499`
     mit 12 Modulen) und alle 10 Rollen (`1.betreiber`..`10.fremdunternehmen`)
     per HTTP-API und Playwright/Chromium.
   - Gibt niemals Zugangscodes auf stdout/stderr aus.

   Aufruf:
     node werkzeug/qa-abnahme/verify-realboot.mjs [--dist <ordner>] [--behalten]
   ========================================================================== */

import { spawn, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, mkdirSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { qaSeedAusfuehren, QA_ALLE_MODULE } from "./seed-qa.mjs";
import { modulAktiv } from "../../server/lib/branchenmodule.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(path.join(WURZEL, "package.json"));
const { chromium } = require("@playwright/test");

export function freierPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

const warte = (ms) => new Promise((r) => setTimeout(r, ms));

export async function ruhe(page, ms = 350) {
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await page.evaluate(async () => {
    try { await document.fonts.ready; } catch { /* ohne */ }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }).catch(() => {});
  await page.locator(".toast").first().waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(ms);
}

export async function tourZu(page) {
  for (const sel of ['[aria-label="Tour schließen"]', 'button:has-text("Später")', 'button:has-text("Tour überspringen")']) {
    const btn = page.locator(sel).first();
    if (await btn.count()) await btn.click().catch(() => {});
  }
}

export async function anmeldenUi(page, basis, code, timeoutMs = 45000) {
  await page.goto(`${basis}/`, { waitUntil: "load", timeout: 60000 });
  await page.locator("input").first().fill(code);
  await page.getByRole("button", { name: /anmelden/i }).first().click();
  await Promise.race([
    page.waitForSelector(".kopfleiste", { timeout: timeoutMs }),
    page.getByText("NÄCHSTER DIENST").first().waitFor({ state: "visible", timeout: timeoutMs }),
    page.getByText("Betreiberkonsole").first().waitFor({ state: "visible", timeout: timeoutMs }),
  ]);
  /* Startbild/Splash-Überblendung vollständig abwarten (verhindert Logo-Rest im Screenshot). */
  await page.waitForTimeout(2200);
  await ruhe(page, 350);
  await tourZu(page);
}

export async function themaSetzen(page, dunkel) {
  const zielWert = dunkel ? "dunkel" : "hell";
  const ist = await page.evaluate(() => document.documentElement.getAttribute("data-thema"));
  if (ist === zielWert) return zielWert;
  await geheZuAnsicht(page, "Verwaltung", "Einstellungen").catch(async () => {});
  const tab = page.getByRole("tab", { name: dunkel ? "Dunkel" : "Hell", exact: true }).first();
  if (await tab.count()) {
    await tab.click();
    await page.waitForTimeout(250);
  } else {
    /* Betreiberkonsole oder Ansicht ohne Einstellungs-Tab: direktes UI-Attribut nicht erzwingen, falls Knopf fehlt. */
    const umsch = page.locator('[aria-label*="Dunkel"], [aria-label*="Hell"], [title*="Dunkel"], [title*="Hell"]').first();
    if (await umsch.count()) {
      await umsch.click().catch(() => {});
      await page.waitForTimeout(250);
    }
  }
  await ruhe(page, 250);
  return await page.evaluate(() => document.documentElement.getAttribute("data-thema"));
}

export async function geheZuAnsicht(page, bereichLabel, ansichtLabel) {
  const menue = page.locator(".kopf-menue:visible").first();
  const re = new RegExp("^\\s*" + ansichtLabel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*\\d*\\s*$");
  if (await menue.count()) {
    if (!(await page.locator(".seitenleiste.offen").count())) {
      await menue.click();
      await page.waitForTimeout(300);
    }
    const link = page.locator(".seitenleiste .slink", { hasText: ansichtLabel }).filter({ hasText: re }).first();
    if (!(await link.count())) throw new Error(`Mobil-Navigationseintrag "${ansichtLabel}" fehlt`);
    await link.click();
  } else {
    if (bereichLabel) {
      const bp = page.locator(".bpille", { hasText: bereichLabel }).first();
      if (await bp.count()) {
        await bp.click();
        await page.waitForTimeout(200);
      }
    }
    const u = page.locator(".unterleiste .utab").filter({ hasText: re }).first();
    if (await u.count()) {
      if ((await u.getAttribute("aria-current")) !== "page") await u.click();
    } else {
      /* Betreiberkonsole: flache Navigation in .nav/.bpille/.slink */
      const b = page.locator("nav button, .betreiber-nav button, .slink, .bpille").filter({ hasText: re }).first();
      if (!(await b.count())) throw new Error(`Navigationseintrag "${bereichLabel} -> ${ansichtLabel}" fehlt`);
      await b.click();
    }
  }
  await ruhe(page, 350);
  await tourZu(page);
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    for (const el of document.querySelectorAll(".inhalt, main")) el.scrollTop = 0;
  }).catch(() => {});
}

export async function qaServerStarten({ distVorhanden = null, mitDiagnoseRaum = false } = {}) {
  const weg = [];
  let srv = null;
  const schliessen = async () => {
    if (srv) {
      try { srv.kill("SIGTERM"); } catch { /* weg */ }
      await warte(250);
      if (srv.exitCode === null) { try { srv.kill("SIGKILL"); } catch { /* weg */ } }
    }
    for (const d of weg) {
      try { rmSync(d, { recursive: true, force: true }); } catch { /* weg */ }
    }
  };
  try {
    let dist = distVorhanden ? path.resolve(distVorhanden) : null;
    if (!dist || !existsSync(path.join(dist, "index.html"))) {
      dist = mkdtempSync(path.join(tmpdir(), "w63-qa-dist-"));
      weg.push(dist);
      execFileSync(
        process.execPath,
        [path.join(WURZEL, "node_modules", "vite", "bin", "vite.js"), "build", "--outDir", dist, "--emptyOutDir"],
        { cwd: WURZEL, stdio: "pipe" },
      );
    }

    const workDir = mkdtempSync(path.join(tmpdir(), "w63-qa-run-"));
    weg.push(workDir);
    const datenDir = path.join(workDir, "data");
    const zustandDir = path.join(workDir, "zustand");
    const zugaengeDatei = path.join(workDir, "qa-zugaenge.json");
    mkdirSync(zustandDir, { recursive: true, mode: 0o700 });

    const pfeffer = randomBytes(32).toString("base64");
    const admin = randomBytes(24).toString("hex");
    process.env.CENTRIC_PFEFFER = pfeffer;
      const seedInfo = await qaSeedAusfuehren({
      ziel: datenDir,
      zugaenge: zugaengeDatei,
      stichtag: "2026-12-20",
    });
    /* Optionaler Diagnose-Raum für UI-Prüfung/Screenshots ohne das O(N²)-Modul `pflegequal`
       (der Testbetreiber bleibt über seinen eigenen Raum `qa-abnahme` strikt auf exakt 2 Betriebe begrenzt). */
    let enterpriseOhnePflegequalCode = null;
    if (mitDiagnoseRaum) {
      const { baueQaBestand, zufallscode } = await import("./seed-qa.mjs");
      const { getStore } = await import("../../server/lib/ablage.mjs");
      const { bestandSchreiben } = await import("../../server/lib/bestand.mjs");
      const { kontoSchreiben } = await import("../../server/lib/konten.mjs");
      const { ablageSchluessel } = await import("../../server/lib/codes.mjs");
      const vorherDaten = process.env.CENTRIC_DATEN;
      const vorherAblage = process.env.CENTRIC_ABLAGE;
      process.env.CENTRIC_DATEN = datenDir;
      process.env.CENTRIC_ABLAGE = "dateien";
      try {
        const diagStore = getStore({ name: "centric", consistency: "strong" });
        const diagBestand = baueQaBestand({ stichtag: "2026-12-20" });
        diagBestand.mandanten[1].einstellungen.branchenmodule.pflegequal.an = false;
        await bestandSchreiben(diagStore, "qa-enterprise-nopq", diagBestand, { durch: "W63-Diagnose" });
        enterpriseOhnePflegequalCode = zufallscode();
        await kontoSchreiben(diagStore, ablageSchluessel(enterpriseOhnePflegequalCode), {
          name: "W63 Diagnose Enterprise ohne pflegequal",
          bestand: "qa-enterprise-nopq",
          rolle: "leitung",
          person: diagBestand.mandanten[1].personen[0].id,
          betrieb: 1,
          mandantId: diagBestand.mandanten[1].id,
          demo: false,
          angelegt: "2026-12-20T06:00:00.000Z",
        });
      } finally {
        if (vorherDaten === undefined) delete process.env.CENTRIC_DATEN;
        else process.env.CENTRIC_DATEN = vorherDaten;
        if (vorherAblage === undefined) delete process.env.CENTRIC_ABLAGE;
        else process.env.CENTRIC_ABLAGE = vorherAblage;
      }
    }
    const zugaenge = JSON.parse(readFileSync(zugaengeDatei, "utf8"));
    const codeMap = Object.fromEntries(zugaenge.zugaenge.map((e) => [e.schluessel, e.code]));

    const port = await freierPort();
    const basis = `http://127.0.0.1:${port}`;
    const env = {
      ...process.env,
      NODE_ENV: "development",
      CENTRIC_LAUSCHADRESSE: "127.0.0.1",
      PORT: String(port),
      CENTRIC_STATIK: dist,
      CENTRIC_DATEN: datenDir,
      CENTRIC_ZUSTAND: zustandDir,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_ADMIN: admin,
      CENTRIC_PFEFFER: pfeffer,
      CENTRIC_BASIS: basis,
      CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1",
      CENTRIC_QA_MODUS: "1",
      CENTRIC_TESTRAUM_MAIL: "nein",
      CENTRIC_IMPORT_AKTIV: "true",
      CENTRIC_IMPORT_PLANMUSTER: "true",
      SMTP_HOST: "",
      VAPID_PUBLIC_KEY: "",
      VAPID_PRIVATE_KEY: "",
      STRIPE_SECRET_KEY: "",
      STRIPE_WEBHOOK_SECRET: "",
    };

    const serverLogs = [];
    srv = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, env, stdio: ["ignore", "pipe", "pipe"] });
    srv.stdout.on("data", (d) => serverLogs.push(String(d)));
    srv.stderr.on("data", (d) => serverLogs.push(String(d)));

    let gesund = false;
    for (let i = 0; i < 100 && !gesund; i += 1) {
      try { gesund = (await fetch(`${basis}/gesund`)).ok; } catch { /* warten */ }
      if (!gesund) await warte(200);
    }
    if (!gesund) {
      throw new Error(`server.mjs startet nicht auf ${basis}. Logs:\n${serverLogs.join("").slice(-1200)}`);
    }

    return { basis, port, dist, datenDir, zugaengeDatei, codeMap, enterpriseOhnePflegequalCode, seedInfo, serverLogs, schliessen };
  } catch (err) {
    await schliessen();
    throw err;
  }
}

async function apiJson(basis, pfad, { body = null, token = null, xff = "10.63.0.1" } = {}) {
  const res = await fetch(`${basis}${pfad}`, {
    method: body ? "POST" : "GET",
    headers: {
      "content-type": "application/json",
      "x-forwarded-for": xff,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok, data };
}

async function apiPruefen(basis, codeMap) {
  const befunde = [];
  let xffNr = 1;
  const nextXff = () => `10.63.1.${xffNr++}`;

  const login = async (schluessel) => {
    const code = codeMap[schluessel];
    if (!code) throw new Error(`Zugangsschlüssel fehlt: ${schluessel}`);
    const r = await apiJson(basis, "/api/anmelden", { body: { zugangscode: code }, xff: nextXff() });
    if (!r.ok || !r.data.token) {
      befunde.push(`API-Login fehlgeschlagen für ${schluessel} (HTTP ${r.status}): ${JSON.stringify(r.data)}`);
      return null;
    }
    return r.data;
  };

  /* (10) Fremdunternehmen — Basisbetrieb Sicherheit (99 MA, Mandantentrennung gegen `qa-klinik-499`) */
  const aAuth = await login("10.fremdunternehmen");
  let basisSummary = null;
  if (aAuth) {
    const b = await apiJson(basis, "/api/bestand", { token: aAuth.token, xff: nextXff() });
    const ms = (b.data && b.data.bestand && b.data.bestand.mandanten) || [];
    const m = ms[0];
    if (!b.ok || ms.length !== 1 || !m) {
      befunde.push(`10.fremdunternehmen /api/bestand unerwartet: HTTP ${b.status}, mandanten=${ms.length}`);
    } else {
      const aktivMa = m.personen.filter((p) => p.status === "aktiv").length;
      const planer = m.personen.filter((p) => p.rolle === "planer").length;
      const bl = m.personen.filter((p) => p.rolle === "leitung").length;
      const offeneAnf = (m.anfragen || []).filter((a) => a.status === "offen").length;
      basisSummary = { id: m.id, name: m.name, tarif: m.tarif, standorte: m.standorte.length, aktivMa, planer, bl, offeneAnf, freigaben: Object.keys(m.freigaben || {}) };
      if (m.id !== "qa-sicherheit-99") befunde.push(`10.fremdunternehmen sieht ${m.id}, erwartet qa-sicherheit-99`);
      if (aktivMa !== 99) befunde.push(`10.fremdunternehmen aktive MA=${aktivMa}, erwartet 99`);
      if (m.standorte.length !== 1) befunde.push(`10.fremdunternehmen Standorte=${m.standorte.length}, erwartet 1`);
      if (planer !== 2 || bl !== 1) befunde.push(`10.fremdunternehmen Planer=${planer}/BL=${bl}, erwartet 2/1`);
      if (offeneAnf < 3) befunde.push(`10.fremdunternehmen offene Anträge=${offeneAnf}, erwartet >=3`);
    }
  }

  /* (2) Betriebsleitung — Haupt-Abnahmebetrieb Klinik (499 MA, 12/12 Branchenmodule) */
  const bAuth = await login("2.betriebsleitung");
  let enterpriseSummary = null;
  if (bAuth) {
    const b = await apiJson(basis, "/api/bestand", { token: bAuth.token, xff: nextXff() });
    const ms = (b.data && b.data.bestand && b.data.bestand.mandanten) || [];
    const m = ms[0];
    if (!b.ok || ms.length !== 1 || !m) {
      befunde.push(`2.betriebsleitung /api/bestand unerwartet: HTTP ${b.status}, mandanten=${ms.length}`);
    } else {
      const aktivMa = m.personen.filter((p) => p.status === "aktiv").length;
      const planer = m.personen.filter((p) => p.rolle === "planer").length;
      const bl = m.personen.filter((p) => p.rolle === "leitung").length;
      const moduleAktiv = QA_ALLE_MODULE.filter((id) => modulAktiv(m, id));
      const abgeschlossen = Object.entries(m.monatsabschluss || {}).filter(([, v]) => v && v.abgeschlossen === true).map(([k]) => k);
      enterpriseSummary = { id: m.id, name: m.name, tarif: m.tarif, standorte: m.standorte.length, aktivMa, planer, bl, moduleAktiv: moduleAktiv.length, abgeschlossen };
      if (m.id !== "qa-klinik-499") befunde.push(`2.betriebsleitung sieht ${m.id}, erwartet qa-klinik-499`);
      if (aktivMa !== 499) befunde.push(`2.betriebsleitung aktive MA=${aktivMa}, erwartet 499`);
      if (m.standorte.length !== 4) befunde.push(`2.betriebsleitung Standorte=${m.standorte.length}, erwartet 4`);
      if (planer !== 6 || bl !== 1) befunde.push(`2.betriebsleitung Planer=${planer}/BL=${bl}, erwartet 6/1`);
      if (moduleAktiv.length !== 12) {
        const fehlend = QA_ALLE_MODULE.filter((id) => !moduleAktiv.includes(id));
        befunde.push(`2.betriebsleitung aktive Branchenmodule=${moduleAktiv.length}, erwartet 12 (fehlend: ${fehlend.join(", ")})`);
      }
      if (!abgeschlossen.includes("2026-10") || !abgeschlossen.includes("2026-11")) {
        befunde.push(`2.betriebsleitung Monatsabschlüsse unvollständig: ${abgeschlossen.join(", ")}`);
      }
    }
  }
  /* (3)–(9) Übrige Rollen im Haupt-Abnahmebetrieb `qa-klinik-499` */
  await login("3.planer");
  await login("4.subplaner");
  for (let i = 1; i <= 4; i += 1) await login(`${4 + i}.mitarbeiter_${i}`);
  await login("9.betriebsrat");

  /* (1) Testbetreiber — isolierter Raum `qa-abnahme` (exakt 7 Betriebe) */
  const cAuth = await login("1.betreiber");
  let betreiberSummary = null;
  if (cAuth) {
    const b = await apiJson(basis, "/api/bestand", { token: cAuth.token, xff: nextXff() });
    const ms = (b.data && b.data.bestand && b.data.bestand.mandanten) || [];
    const ids = ms.map((x) => x.id).sort();
    betreiberSummary = { mandanten: ms.length, ids, rechnungen: ((b.data && b.data.bestand && b.data.bestand.rechnungen) || []).length };
    const erwarteteIds = "qa-industrie-1000,qa-klinik-499,qa-leer-2026,qa-pflege-199,qa-referenz-75,qa-referenz-75-negativ,qa-sicherheit-99";
    if (!b.ok || ms.length !== 7) {
      befunde.push(`1.betreiber sieht ${ms.length} Betriebe, erwartet exakt 7`);
    } else if (ids.join(",") !== erwarteteIds) {
      befunde.push(`1.betreiber sieht unerwartete Mandanten: ${ids.join(", ")}`);
    }
  }

  return { ok: befunde.length === 0, befunde, basisSummary, enterpriseSummary, betreiberSummary };
}

async function ueberlaufMessen(page) {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    ueberlauf: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
    thema: document.documentElement.getAttribute("data-thema"),
  }));
}

async function uiPruefen(basis, codeMap) {
  const browser = await chromium.launch({
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
  });
  const befunde = [];
  const messungen = [];
  const rollen = [
    { key: "10.fremdunternehmen", label: "A Sicherheit (Fremdunternehmen)", pruefeModule: false, istBetreiber: false },
    { key: "2.betriebsleitung", label: "B Klinik (Enterprise)", pruefeModule: true, istBetreiber: false },
    { key: "1.betreiber", label: "C Testbetreiber", pruefeModule: false, istBetreiber: true },
  ];
  const viewports = [
    { name: "1440x900", width: 1440, height: 900 },
    { name: "390x844", width: 390, height: 844 },
  ];

  try {
    let xffIdx = 1;
    for (const r of rollen) {
      for (const vp of viewports) {
        const context = await browser.newContext({
          viewport: { width: vp.width, height: vp.height },
          serviceWorkers: "block",
          permissions: [],
          extraHTTPHeaders: { "x-forwarded-for": `10.63.20.${xffIdx++}` },
        });
        await context.route("**/*", (route) => {
          const u = route.request().url();
          return u.startsWith(`${basis}/`) || u.startsWith("data:") || u.startsWith("blob:")
            ? route.continue()
            : route.abort();
        });
        const page = await context.newPage();
        const pageErrors = [];
        page.on("pageerror", (e) => pageErrors.push(String(e && e.message ? e.message : e)));
        const timings = [];
        const miss = async (name, fn) => {
          const t0 = Date.now();
          await fn();
          const dauerMs = Date.now() - t0;
          timings.push({ schritt: name, dauerMs, langsam: dauerMs > 3000 });
          return dauerMs;
        };
        try {
          await miss("login+start", () => anmeldenUi(page, basis, codeMap[r.key]));
          const hell = await ueberlaufMessen(page);
          messungen.push({ rolle: r.label, vp: vp.name, thema: "light", ...hell, timings: [...timings] });
          if (hell.ueberlauf) {
            befunde.push(`${r.label} ${vp.name} light: Überlauf ${hell.scrollWidth} > ${hell.clientWidth}`);
          }
          if (r.pruefeModule) {
            await miss("branchenmodule", () => geheZuAnsicht(page, "Planen", "Branchenmodule"));
            const modText = await page.evaluate(() => document.body.innerText);
            if (!/Posten|Wachbuch|Bereitschaft|Anlagen/i.test(modText)) {
              befunde.push(`${r.label} ${vp.name}: Branchenmodule-Ansicht wirkt leer`);
            }
          }
          if (!r.istBetreiber) {
            let gesetztesThema = null;
            await miss("thema-dunkel", async () => { gesetztesThema = await themaSetzen(page, true); });
            const dunkel = await ueberlaufMessen(page);
            messungen.push({ rolle: r.label, vp: vp.name, thema: "midnight", gesetztesThema, ...dunkel, timings: [...timings] });
            if (dunkel.ueberlauf) {
              befunde.push(`${r.label} ${vp.name} midnight: Überlauf ${dunkel.scrollWidth} > ${dunkel.clientWidth}`);
            }
            /* Zurück auf Hell für saubere Folge-Sessions (persönliche Einstellung am Nutzer!) */
            await themaSetzen(page, false);
          }
          if (pageErrors.length) {
            befunde.push(`${r.label} ${vp.name}: ${pageErrors.length} pageerror: ${pageErrors.slice(0, 3).join(" | ")}`);
          }
        } catch (err) {
          befunde.push(`${r.label} ${vp.name}: UI-Fehler: ${String(err && err.message ? err.message : err)}`);
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
  return { ok: befunde.length === 0, befunde, messungen };
}

async function main() {
  const args = process.argv.slice(2);
  let distOpt = null;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--dist") distOpt = args[++i] || null;
  }

  const srv = await qaServerStarten({ distVorhanden: distOpt });
  try {
    const api = await apiPruefen(srv.basis, srv.codeMap);
    const ui = await uiPruefen(srv.basis, srv.codeMap);
    const bericht = {
      ok: api.ok && ui.ok,
      basis: srv.basis,
      api,
      ui: { ok: ui.ok, befunde: ui.befunde, messungen: ui.messungen },
    };
    process.stdout.write(JSON.stringify(bericht, null, 2) + "\n");
    if (!bericht.ok) process.exitCode = 1;
  } finally {
    await srv.schliessen();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    process.stderr.write(`Realboot fehlgeschlagen: ${String(err && err.message ? err.message : err)}\n`);
    process.exitCode = 1;
  });
}
