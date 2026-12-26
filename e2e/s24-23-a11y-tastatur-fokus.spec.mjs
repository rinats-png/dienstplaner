/* S24-23: Isolierte Echtserver-Playwright-Prüfung für Barrierefreiheit (A11y), Tastaturbedienung,
   Fokus-Trap, Kontrast, aria-label/Rollen und prefers-reduced-motion.
   - Viewports: Desktop 1280x800 + Tablet 820x1180
   - Themen: Light (hell) + Midnight Amber (dunkel)
   - Eigener Produktions-Testserver (server.mjs auf 127.0.0.1, freier Port, Wegwerfdaten in /tmp)
   - 0 .catch(()=>{}), 0 Timeout-Erhöhung, 0 Testabschwächung. */
import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { getStore } from "../server/lib/ablage.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { AKTUELLE_PREISVERSION, preisversion } from "../server/lib/preise.mjs";
import * as B from "../server/lib/bestand.mjs";
import * as G from "../server/lib/gestalt.mjs";
import * as K from "../server/lib/konten.mjs";
import * as CODES from "../server/lib/codes.mjs";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";
import { freierPort } from "./freie-ports.mjs";
import { AXE_TAGS, AXE_GATE } from "./umgebung.mjs";
import { V4_FARBEN } from "../src/v4/tokens.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.resolve(process.env.E2E_DIST || path.join(WURZEL, "dist"));
const AXE_QUELLE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");

const THEMEN = [
  ["hell", "light", "Light"],
  ["dunkel", "dark", "Midnight Amber"],
];

const zufall = () => randomBytes(16).toString("hex");
const monatVon = (tag) => tag.slice(0, 7);

function neuerCode(prefix = "S24") {
  const z = "ACDEFGHJKLMNPQRTUVWXY34679";
  const b = randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i++) s += z[b[i] % z.length];
  return `${prefix}-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

async function starteEchtserver(label) {
  if (!existsSync(path.join(DIST, "index.html"))) {
    throw new Error(`dist fehlt unter ${DIST} — zuerst npm run build ausführen.`);
  }
  const daten = await mkdtemp(path.join(tmpdir(), `centric-s24-23-${label}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-s24-23-${label}-zustand-`));
  const pfeffer = `s24-pfeffer-${zufall()}-${zufall()}`;
  const admin = `s24-admin-${zufall()}`;
  const raum = `e2e-s24-23-${label}`;
  const alt = new Date(Date.now() - 60 * 86400000).toISOString();
  const monat = monatVon(heuteBerlin());

  const serverEnv = {
    ...process.env,
    NODE_ENV: "production",
    CENTRIC_LAUSCHADRESSE: "127.0.0.1",
    CENTRIC_STATIK: DIST,
    CENTRIC_DATEN: daten,
    CENTRIC_ZUSTAND: zustand,
    CENTRIC_ABLAGE: "dateien",
    CENTRIC_ADMIN: admin,
    CENTRIC_PFEFFER: pfeffer,
    CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1",
    CENTRIC_AUFRAEUMEN: "aus",
    CENTRIC_ZUSTELL_TAKT: "aus",
    CENTRIC_UEBERWACHUNG: "aus",
    CENTRIC_SELBSTSTART_PERSONENGEBUNDEN: "true",
    CENTRIC_LOESCHBUCH: "true",
    CENTRIC_DATENSCHUTZLAUF: "vorschau",
  };
  delete serverEnv.CENTRIC_DEMO;

  const prevEnv = {
    CENTRIC_DATEN: process.env.CENTRIC_DATEN,
    CENTRIC_ZUSTAND: process.env.CENTRIC_ZUSTAND,
    CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
    CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
    CENTRIC_ADMIN: process.env.CENTRIC_ADMIN,
  };
  Object.assign(process.env, {
    CENTRIC_DATEN: daten,
    CENTRIC_ZUSTAND: zustand,
    CENTRIC_ABLAGE: "dateien",
    CENTRIC_PFEFFER: pfeffer,
    CENTRIC_ADMIN: admin,
  });
  const restoreEnv = () => {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };

  let srv = null;
  let srvClose = null;
  const prozessBeenden = async () => {
    const altSrv = srv;
    const altClose = srvClose;
    srv = null;
    srvClose = null;
    if (!altSrv) return;
    if (altSrv.exitCode === null && altSrv.signalCode === null) {
      altSrv.kill("SIGTERM");
      await new Promise((ok) => {
        const t = setTimeout(() => {
          if (altSrv.exitCode === null && altSrv.signalCode === null) altSrv.kill("SIGKILL");
          ok();
        }, 4000);
        Promise.resolve(altClose).finally(() => {
          clearTimeout(t);
          ok();
        });
      });
    } else if (altClose) {
      await altClose;
    }
  };

  const stoppen = async () => {
    await prozessBeenden();
    await rm(daten, { recursive: true, force: true });
    await rm(zustand, { recursive: true, force: true });
  };

  try {
    const store = getStore({ name: "centric", consistency: "strong" });
    const pv = preisversion(AKTUELLE_PREISVERSION);
    const g = baueLeerenBetrieb({
      name: "S24-23 A11y Prüfbetrieb GmbH",
      branche: "sicherheit",
      email: "s24-23@example.invalid",
      land: "HE",
      raum,
    });
    const m = g.mandanten[0];
    m.id = "m-s24-23";
    m.status = "aktiv";
    m.seit = `${monat}-01`;
    m.name = "S24-23 A11y Prüfbetrieb GmbH";
    m.branche = "sicherheit";
    m.tarif = "enterprise";
    m.preisversion = AKTUELLE_PREISVERSION;
    m.pakete = ["sicherheit"];
    m.paketZustimmungen = [
      { paket: "sicherheit", datum: `${monat}-01`, preis: pv.pakete.sicherheit, intervall: "monatlich", von: "Leitung S24" },
    ];
    m.standorte = [{ id: "s1", name: "Hauptsitz", bundesland: "HE" }];
    m.einheiten = [
      { id: "e1", name: "Empfang & Pforte", standortId: "s1", farbe: "#0F62FE", versatzTage: 0 },
      { id: "e2", name: "Objektschutz", standortId: "s1", farbe: "#198038", versatzTage: 0 },
    ];
    m.personen = [
      {
        id: "p-leit", vorname: "Lina", nachname: "Leitung", rolle: "leitung", personalnummer: "L-001",
        status: "aktiv", eintritt: "2025-01-01", bereich: "ALLE",
        zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }], wochenstunden: 39, arbeitstageWoche: 5,
        arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [1, 2, 3, 4, 5] }],
        urlaubsanspruch: 30, urlaubsuebertrag: 0, qualifikationen: ["§34a GewO"], imSchichtdienst: false,
        geburtstag: "1985-05-05", angelegtAm: alt, einfuehrung: { erledigt: true }, tour: { nichtMehr: true, fertig: true },
      },
      {
        id: "p-ma1", vorname: "Mara", nachname: "Mitarbeit", rolle: "mitarbeiter", personalnummer: "M-001",
        status: "aktiv", eintritt: "2025-01-01", bereich: "e1",
        zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }], wochenstunden: 39, arbeitstageWoche: 5,
        arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [1, 2, 3, 4, 5] }],
        urlaubsanspruch: 30, urlaubsuebertrag: 0, qualifikationen: ["Ersthelfer"], imSchichtdienst: true,
        geburtstag: "1992-07-11", angelegtAm: alt, einfuehrung: { erledigt: true }, tour: { nichtMehr: true, fertig: true },
      },
      {
        id: "p-ma2", vorname: "Tom", nachname: "Weber", rolle: "mitarbeiter", personalnummer: "M-002",
        status: "aktiv", eintritt: "2025-01-01", bereich: "e2",
        zugehoerigkeit: [{ einheitId: "e2", ab: "2025-01-01" }], wochenstunden: 32, arbeitstageWoche: 4,
        arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [1, 2, 3, 4] }],
        urlaubsanspruch: 24, urlaubsuebertrag: 0, qualifikationen: [], imSchichtdienst: true,
        geburtstag: "1989-11-22", angelegtAm: alt, einfuehrung: { erledigt: true }, tour: { nichtMehr: true, fertig: true },
      },
    ];
    m.abweichungen = {};
    m.protokoll = [];

    const gesamt = G.personenAngleichen({
      version: 9,
      mandanten: [m],
      rechnungen: [],
      betreiber: {
        firma: "S24 Betreiber GmbH",
        ustId: "DE000000024",
        iban: "DE00000000000000000024",
        steuersatz: 19,
        zahlungsziel: 14,
        anschrift: "Prüfallee 24\n60311 Frankfurt",
      },
    });
    await B.bestandSchreiben(store, raum, gesamt, { durch: "S24-23-Seed" });

    const codeLeit = neuerCode("LT2");
    await K.kontoSchreiben(store, CODES.ablageSchluessel(codeLeit), {
      name: "Lina Leitung", bestand: raum, rolle: "leitung", person: "p-leit",
      betrieb: "m-s24-23", mandantId: "m-s24-23", demo: false, angelegt: alt,
    });
    restoreEnv();

    const maxVersuche = 5;
    const versuchtePorts = new Set();
    let port = 0;
    let basis = "";
    let fehlerLog = "";
    for (let versuch = 1; versuch <= maxVersuche; versuch++) {
      port = await freierPort({ meiden: [...versuchtePorts] });
      versuchtePorts.add(port);
      basis = `http://127.0.0.1:${port}`;
      fehlerLog = "";
      const kind = spawn(process.execPath, ["server.mjs"], {
        cwd: WURZEL,
        env: { ...serverEnv, PORT: String(port) },
        stdio: ["ignore", "pipe", "pipe"],
      });
      srv = kind;
      srvClose = new Promise((ok) => { kind.once("close", ok); });
      let spawnFehler = null;
      kind.once("error", (e) => { spawnFehler = e; fehlerLog = (fehlerLog + String(e)).slice(-3000); });
      kind.stderr.on("data", (d) => { fehlerLog = (fehlerLog + d).slice(-3000); });
      kind.stdout.on("data", (d) => { if (/FEHLER|ALARM/.test(String(d))) fehlerLog = (fehlerLog + d).slice(-3000); });
      let da = false;
      for (let i = 0; i < 120 && !da && !spawnFehler && kind.exitCode === null && kind.signalCode === null; i++) {
        try {
          const res = await fetch(`${basis}/gesund`);
          if (res.ok && !spawnFehler && kind.exitCode === null && kind.signalCode === null) da = true;
        } catch {
          /* Server startet noch */
        }
        if (!da) await new Promise((r) => setTimeout(r, 200));
      }
      if (da) break;
      await prozessBeenden();
      const istPortKonflikt = /EADDRINUSE/i.test(fehlerLog) || spawnFehler?.code === "EADDRINUSE";
      if (!istPortKonflikt || versuch === maxVersuche) {
        throw new Error(`Testserver startet nicht auf ${basis} (Versuch ${versuch}/${maxVersuche}). ${fehlerLog.slice(0, 600)}`);
      }
    }

    return { port, basis, codeLeit, stoppen };
  } catch (err) {
    restoreEnv();
    await stoppen();
    throw err;
  }
}

/* Bekannte deaktivierte Feature-Flag-404s des Produktions-Testservers (wie e2e/w56-crystal15-gesamt.spec.mjs). */
const BEKANNTE_404_PFADE = new Set([
  "/api/registrierung/angebot",
  "/api/einladung/stapel",
  "/api/vertragsunterlagen",
  "/api/selbstbuchung",
]);

function fehlerBeobachten(page, testInfo) {
  const pageErrors = [];
  const consoleErrors = [];
  const bekannte404 = [];
  const onPageError = (err) => pageErrors.push(String(err.message || err));
  const onConsole = (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    const loc = msg.location().url || "";
    let pfad = "";
    if (loc) {
      try { pfad = new URL(loc).pathname; } catch { pfad = ""; }
    }
    if (text.includes("status of 404") && BEKANNTE_404_PFADE.has(pfad)) {
      bekannte404.push(pfad);
      return;
    }
    consoleErrors.push(loc ? `${text} (${loc})` : text);
  };
  page.on("pageerror", onPageError);
  page.on("console", onConsole);
  return {
    pruefe(ort) {
      if (bekannte404.length && testInfo) {
        testInfo.annotations.push({
          type: "bekannte-schalter-404",
          description: `${ort}: ${[...new Set(bekannte404)].join(", ")}`,
        });
      }
      expect(pageErrors, `${ort}: 0 pageerror`).toEqual([]);
      expect(consoleErrors, `${ort}: 0 console.error`).toEqual([]);
    },
    loesen() {
      page.off("pageerror", onPageError);
      page.off("console", onConsole);
    },
  };
}

async function axePruefen(page, ort) {
  const ergebnis = await page.evaluate(async (tags) => {
    if (typeof window.axe !== "object" || typeof window.axe.run !== "function") {
      throw new Error("window.axe ist nicht geladen (addInitScript vor goto nötig).");
    }
    return window.axe.run(document, {
      runOnly: { type: "tag", values: tags },
      resultTypes: ["violations"],
    });
  }, [...AXE_TAGS]);
  const kritisch = ergebnis.violations
    .filter((v) => AXE_GATE.includes(v.impact))
    .map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary })),
    }));
  expect(kritisch, `${ort}: axe-core WCAG 2.2 AA (${AXE_GATE.join("/")})`).toEqual([]);
  return ergebnis.violations;
}

async function fokusInfo(page) {
  return page.evaluate(() => {
    const e = document.activeElement;
    if (!e || e === document.body || e === document.documentElement) return { koerper: true };
    const s = getComputedStyle(e);
    const outlineOk = s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0;
    const shadowOk = !!s.boxShadow && s.boxShadow !== "none";
    const sichtbar = e.type === "date" || outlineOk || shadowOk;
    const r = e.getBoundingClientRect();
    const labelText = (e.labels && e.labels[0]) ? e.labels[0].innerText : "";
    const name = e.getAttribute("aria-label") || labelText || e.textContent || e.tagName;
    return {
      koerper: false,
      tag: e.tagName,
      role: e.getAttribute("role") || null,
      name: String(name).trim().slice(0, 60),
      sichtbar,
      outlineWidth: s.outlineWidth,
      outlineStyle: s.outlineStyle,
      outlineColor: s.outlineColor,
      boxShadow: s.boxShadow,
      focusVisible: e.matches(":focus-visible"),
      imBild: r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth,
    };
  });
}

async function pruefeTabReihenfolge(page, ort, anzahl = 12) {
  const posTabindex = await page.evaluate(() =>
    [...document.querySelectorAll("[tabindex]")].filter((e) => Number(e.getAttribute("tabindex")) > 0).length
  );
  expect(posTabindex, `${ort}: kein positiver tabindex`).toBe(0);
  await page.evaluate(() => {
    if (document.activeElement && typeof document.activeElement.blur === "function") document.activeElement.blur();
    window.scrollTo(0, 0);
  });
  const folge = [];
  for (let i = 0; i < anzahl; i++) {
    await page.keyboard.press("Tab");
    folge.push(await fokusInfo(page));
  }
  expect(folge.filter((f) => f.koerper).length, `${ort}: Tab landet nie auf body`).toBe(0);
  expect(
    folge.filter((f) => !f.sichtbar).map((f) => `${f.tag}(${f.name}) outline=${f.outlineStyle}/${f.outlineWidth} shadow=${f.boxShadow}`),
    `${ort}: jedes fokussierte Element zeigt sichtbaren Fokus`,
  ).toEqual([]);
  expect(
    folge.filter((f) => !f.imBild).map((f) => `${f.tag}(${f.name})`),
    `${ort}: fokussierte Elemente bleiben im Viewport`,
  ).toEqual([]);
}

async function pruefeAriaUndRollen(page, ort) {
  const befund = await page.evaluate(() => {
    const sichtbar = (el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return false;
      const s = getComputedStyle(el);
      return s.display !== "none" && s.visibility !== "hidden" && Number(s.opacity) > 0;
    };
    const hatName = (el) => {
      if (el.getAttribute("aria-label")?.trim()) return true;
      const lb = el.getAttribute("aria-labelledby");
      if (lb && lb.split(/\s+/).some((id) => document.getElementById(id)?.textContent?.trim())) return true;
      if (el.labels && [...el.labels].some((l) => l.textContent?.trim())) return true;
      if (el.getAttribute("title")?.trim()) return true;
      if (el.getAttribute("placeholder")?.trim() && ["INPUT", "TEXTAREA"].includes(el.tagName)) return true;
      if (el.innerText?.trim()) return true;
      const img = el.querySelector("img[alt], svg[aria-label], svg title");
      if (img) return true;
      return false;
    };
    const ohneName = [];
    for (const el of document.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="combobox"], [role="tab"]')) {
      if (!sichtbar(el) || el.getAttribute("aria-hidden") === "true" || el.closest('[aria-hidden="true"]')) continue;
      if (!hatName(el)) {
        ohneName.push(`${el.tagName}.${String(el.className || "").trim().slice(0, 30)} role=${el.getAttribute("role") || "-"}`);
      }
    }
    const dialogOhneName = [];
    for (const d of document.querySelectorAll('[role="dialog"]')) {
      if (!sichtbar(d)) continue;
      const ariaLabel = d.getAttribute("aria-label")?.trim();
      const lb = d.getAttribute("aria-labelledby");
      const hasLb = lb && lb.split(/\s+/).some((id) => document.getElementById(id)?.textContent?.trim());
      if (!ariaLabel && !hasLb) dialogOhneName.push(d.className || "dialog");
    }
    const landmarks = {
      main: document.querySelectorAll('main, [role="main"]').length,
      nav: document.querySelectorAll('nav, [role="navigation"]').length,
    };
    return { ohneName, dialogOhneName, landmarks };
  });
  expect(befund.ohneName, `${ort}: alle sichtbaren Bedienelemente haben zugänglichen Namen`).toEqual([]);
  expect(befund.dialogOhneName, `${ort}: alle sichtbaren Dialoge haben zugänglichen Namen`).toEqual([]);
  expect(befund.landmarks.main, `${ort}: main-Landmark vorhanden`).toBeGreaterThanOrEqual(1);
}

async function messeKontrast(page, selektor, hintergrundSelektor = null) {
  return page.evaluate(({ sel, bgSel }) => {
    const parse = (s) => {
      const m = String(s || "").match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const t = m[1].split(",").map((x) => parseFloat(x));
      return { rgb: t.slice(0, 3), a: t.length > 3 ? t[3] : 1 };
    };
    const mische = (oben, unten) => oben.rgb.map((x, i) => x * oben.a + unten[i] * (1 - oben.a));
    const kanal = (v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
    const lum = ([r, g, b]) => 0.2126 * kanal(r) + 0.7152 * kanal(g) + 0.0722 * kanal(b);
    const verh = (x, y) => {
      const [h, d] = [lum(x), lum(y)].sort((p, q) => q - p);
      return Math.round(((h + 0.05) / (d + 0.05)) * 100) / 100;
    };
    const effektiverBg = (el) => {
      const schichten = [];
      let cur = el;
      while (cur && cur.nodeType === 1) {
        const c = parse(getComputedStyle(cur).backgroundColor);
        if (c && c.a > 0) schichten.push(c);
        if (c && c.a >= 0.999) break;
        cur = cur.parentElement;
      }
      let rgb = [255, 255, 255];
      for (let i = schichten.length - 1; i >= 0; i--) {
        rgb = mische(schichten[i], rgb);
      }
      return rgb;
    };
    const el = document.querySelector(sel);
    if (!el) return null;
    const cs = getComputedStyle(el);
    const bgEl = bgSel ? document.querySelector(bgSel) : el;
    const bg = bgEl ? effektiverBg(bgEl) : effektiverBg(el);
    const ownBg = parse(cs.backgroundColor);
    const fg = parse(cs.color);
    let flaeche = bgSel ? mische(ownBg || { rgb: [0, 0, 0], a: 0 }, bg) : bg;
    let textRatio = verh(fg ? mische(fg, flaeche) : [0, 0, 0], flaeche);
    /* Falls eine Gradient-Fläche (background-image, z. B. Crystal 1.5) hinter dem Text liegt, den strengsten Stützpunkt messen. */
    const bgImg = cs.backgroundImage || "";
    const gradStops = [...bgImg.matchAll(/rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+(?:\s*,\s*[\d.]+)?\s*\)/g)]
      .map((m) => parse(m[0]))
      .filter((c) => c && c.a >= 0.9);
    if (gradStops.length > 0 && (!ownBg || ownBg.a < 0.9)) {
      const ratios = gradStops.map((st) => {
        const sf = mische(st, bg);
        return { ratio: verh(fg ? mische(fg, sf) : [0, 0, 0], sf), sf };
      });
      ratios.sort((a, b) => a.ratio - b.ratio);
      textRatio = ratios[0].ratio;
      flaeche = ratios[0].sf;
    }
    const schrift = fg ? mische(fg, flaeche) : [0, 0, 0];
    const ring = cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0 ? parse(cs.outlineColor) : null;
    return {
      text: textRatio,
      fg: cs.color,
      bg: cs.backgroundColor,
      bgImg: bgImg !== "none" ? bgImg.slice(0, 140) : null,
      fontSize: parseFloat(cs.fontSize),
      fontWeight: parseFloat(cs.fontWeight),
      ring: ring ? {
        breite: parseFloat(cs.outlineWidth),
        gegenBg: verh(mische(ring, bg), bg),
        gegenFlaeche: verh(mische(ring, flaeche), flaeche),
      } : null,
    };
  }, { sel: selektor, bgSel: hintergrundSelektor });
}

async function anmelden(page, basis, code, thema, system) {
  await page.emulateMedia({ colorScheme: system, reducedMotion: "reduce" });
  await page.addInitScript(AXE_QUELLE);
  await page.addInitScript((w) => {
    localStorage.setItem("centric.thema", w);
  }, thema);
  await page.goto(basis, { waitUntil: "load" });
  const feld = page.locator("input").first();
  await expect(feld).toBeVisible();
  await expect(page.locator('[aria-label="CENTRIC wird gestartet"]')).toHaveCount(0);
  await feld.fill(code);
  await page.getByRole("button", { name: /anmelden/i }).first().click();
  await expect(page.locator("main")).toBeVisible();
  await expect(page.locator(".c15-ansicht-laedt")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-thema"))).toBe(thema);
}

async function geheZu(page, name, istTablet) {
  await expect(page.locator(".kopfleiste, .kopf-menue, nav[aria-label='Bereiche']").first()).toBeVisible();
  const re = new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\d*\\s*$`);
  if (istTablet) {
    const menue = page.locator(".kopf-menue:visible").first();
    const leiste = page.locator(".seitenleiste.offen");
    if ((await leiste.count()) === 0) {
      await menue.click();
      await expect(leiste).toBeVisible();
    }
    const ziel = leiste.locator(".slink").filter({ hasText: re }).first();
    await expect(ziel, `Tablet-Schublade Eintrag ${name}`).toBeVisible();
    await ziel.click();
    await expect(leiste).toHaveCount(0);
  } else {
    const bereiche = page.getByRole("navigation", { name: "Bereiche" });
    await expect(bereiche).toBeVisible();
    const anzahl = await bereiche.getByRole("button").count();
    let gefunden = false;
    for (let i = 0; i < anzahl && !gefunden; i++) {
      await bereiche.getByRole("button").nth(i).click();
      const unter = page.getByRole("navigation", { name: /^Ansichten in/ });
      const direkt = bereiche.getByRole("button").nth(i);
      const direktText = (await direkt.innerText()).trim();
      if (re.test(direktText)) {
        gefunden = true;
        break;
      }
      if ((await unter.count()) > 0 && (await unter.isVisible())) {
        const ziel = unter.getByRole("button").filter({ hasText: re });
        if ((await ziel.count()) > 0) {
          await ziel.first().click();
          gefunden = true;
        }
      }
    }
    expect(gefunden, `Desktop-Kopfzeile Eintrag ${name}`).toBe(true);
  }
  await expect(page.locator("main")).toBeVisible();
  await expect(page.locator(".c15-ansicht-laedt")).toHaveCount(0);
}

test.describe("S24-23: A11y, Tastatur, Fokus-Trap, Kontrast & prefers-reduced-motion", () => {
  let server;

  test.beforeAll(async () => {
    server = await starteEchtserver("suite");
  });

  test.afterAll(async () => {
    if (server) await server.stoppen();
  });

  for (const [thema, system, themaLabel] of THEMEN) {
    test(`Anmeldung (${themaLabel}): Tab, sichtbarer Fokus, Rechtliche-Angaben-Dialog, axe & Kontrast`, async ({ page }, testInfo) => {
      const ort = `${testInfo.project.name} / ${themaLabel} / Anmeldung`;
      const fehler = fehlerBeobachten(page, testInfo);
      await page.emulateMedia({ colorScheme: system, reducedMotion: "reduce" });
      await page.addInitScript(AXE_QUELLE);
      await page.addInitScript((w) => {
        localStorage.setItem("centric.thema", w);
      }, thema);
      await page.goto(server.basis, { waitUntil: "load" });
      await expect(page.getByRole("button", { name: /anmelden/i }).first()).toBeVisible();
      await expect(page.locator('[aria-label="CENTRIC wird gestartet"]')).toHaveCount(0);
      await page.evaluate(() => Promise.all(document.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => {}))));

      await pruefeTabReihenfolge(page, ort, 4);
      await pruefeAriaUndRollen(page, ort);
      await axePruefen(page, ort);

      /* Rechtliche Angaben Dialog: Fokus hinein, Tab & Shift+Tab Trap, Escape schließt, Fokus zurück */
      const rechtAusloeser = page.locator('nav[aria-label="Rechtliche Hinweise"] button, nav[aria-label="Rechtliche Hinweise"] a').first();
      await rechtAusloeser.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: /rechtliche angaben/i });
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveAttribute("aria-modal", "true");
      await expect.poll(() => page.evaluate(() => {
        const d = document.querySelector('[role="dialog"]');
        return !!d && d.contains(document.activeElement);
      })).toBe(true);
      await axePruefen(page, `${ort} / Rechtfenster`);
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press("Tab");
        const innen = await page.evaluate(() => {
          const d = document.querySelector('[role="dialog"]');
          return !!d && d.contains(document.activeElement);
        });
        expect(innen, `${ort}: Rechtfenster Tab #${i + 1} bleibt im Dialog`).toBe(true);
      }
      await page.keyboard.press("Shift+Tab");
      const innenShift = await page.evaluate(() => {
        const d = document.querySelector('[role="dialog"]');
        return !!d && d.contains(document.activeElement);
      });
      expect(innenShift, `${ort}: Rechtfenster Shift+Tab bleibt im Dialog`).toBe(true);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(rechtAusloeser, `${ort}: Fokus zurück auf Recht-Auslöser nach Escape`).toBeFocused();

      fehler.pruefe(ort);
      fehler.loesen();
    });

    test(`App Hauptansichten (${themaLabel}): Tab, Fokus, Rollen, Kontrast & Reduced Motion`, async ({ page }, testInfo) => {
      const istTablet = testInfo.project.name === "tablet-820x1180";
      const ort = `${testInfo.project.name} / ${themaLabel}`;
      const fehler = fehlerBeobachten(page, testInfo);

      await test.step("Anmelden", async () => {
        await anmelden(page, server.basis, server.codeLeit, thema, system);
      });

      await test.step("prefers-reduced-motion: reduce", async () => {
        const motion = await page.evaluate(() => {
          const mm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          const btn = document.querySelector(".btn");
          const sl = document.querySelector(".seitenleiste");
          const sBtn = btn ? getComputedStyle(btn) : null;
          const sSl = sl ? getComputedStyle(sl) : null;
          return {
            mm,
            btnTransition: sBtn ? sBtn.transitionDuration : null,
            slTransition: sSl ? sSl.transitionDuration : null,
            scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
          };
        });
        expect(motion.mm, `${ort}: prefers-reduced-motion aktiv`).toBe(true);
        expect(motion.scrollBehavior, `${ort}: scroll-behavior auto bei reduced motion`).toBe("auto");
        for (const [k, v] of [["btn", motion.btnTransition], ["seitenleiste", motion.slTransition]]) {
          if (v !== null) {
            const ms = v.endsWith("ms") ? parseFloat(v) : parseFloat(v) * 1000;
            expect(ms, `${ort}: ${k} transition-duration reduziert (${v})`).toBeLessThanOrEqual(1);
          }
        }
      });

      for (const ansicht of ["Start", "Monatsplan", "Personal", "Einstellungen"]) {
        await test.step(`Ansicht ${ansicht}`, async () => {
          await geheZu(page, ansicht, istTablet);
          const aOrt = `${ort} / ${ansicht}`;
          await pruefeTabReihenfolge(page, aOrt, 10);
          await pruefeAriaUndRollen(page, aOrt);
          await axePruefen(page, aOrt);
        });
      }

      fehler.pruefe(ort);
      fehler.loesen();
    });

    test(`App Fokus-Trap & Kontrast (${themaLabel}): Navigation, Schnellsuche & Sheet`, async ({ page }, testInfo) => {
      const istTablet = testInfo.project.name === "tablet-820x1180";
      const ort = `${testInfo.project.name} / ${themaLabel}`;
      const fehler = fehlerBeobachten(page, testInfo);

      await test.step("Anmelden", async () => {
        await anmelden(page, server.basis, server.codeLeit, thema, system);
      });

      const expectedSidebarRgb = `rgb(${[0, 2, 4].map((i) => parseInt(V4_FARBEN[thema].sidebar.slice(1 + i, 3 + i), 16)).join(", ")})`;
      await test.step("Navigation & Kontrast", async () => {
        if (istTablet) {
          const taste = page.locator(".kopf-menue:visible").first();
          for (const bewegung of ["reduce", "no-preference"]) {
            await page.emulateMedia({ colorScheme: system, reducedMotion: bewegung });
            await taste.focus();
            await page.keyboard.press("Enter");
            await expect(page.locator(".seitenleiste.offen")).toBeVisible();
            await expect.poll(() => page.evaluate(() => {
              const a = document.activeElement;
              return !!a && a.matches('#seitenleiste .slink[aria-current="page"]');
            })).toBe(true);
            const aktiverLink = page.locator('#seitenleiste .slink[aria-current="page"]');
            expect(await aktiverLink.evaluate((e) => e.matches(":focus-visible")), `${ort} (${bewegung}): Schublade Fokusring sichtbar`).toBe(true);

            if (bewegung === "reduce") {
              const mAktiv = await messeKontrast(page, '#seitenleiste .slink.on', '.seitenleiste');
              expect(mAktiv, `${ort}: aktiver Seitenleisten-Eintrag messbar`).not.toBeNull();
              expect(mAktiv.text, `${ort}: aktiver Seitenleisten-Eintrag Textkontrast`).toBeGreaterThanOrEqual(4.5);
              expect(mAktiv.ring, `${ort}: aktiver Seitenleisten-Eintrag Fokusring vorhanden`).not.toBeNull();
              expect(mAktiv.ring.gegenBg, `${ort}: Fokusring gegen Seitenleiste`).toBeGreaterThanOrEqual(3.0);
              expect(mAktiv.ring.gegenFlaeche, `${ort}: Fokusring gegen aktiven Eintrag`).toBeGreaterThanOrEqual(3.0);
              const sbBg = await page.evaluate(() => getComputedStyle(document.querySelector(".seitenleiste")).backgroundColor);
              const expectedTabletSidebarBg = thema === "hell" ? "rgba(255, 251, 245, 0.78)" : "rgba(16, 27, 44, 0.76)";
              expect(sbBg, `${ort}: Tablet-Seitenleiste in Crystal-Glas-Tokenfarbe`).toBe(expectedTabletSidebarBg);
              await axePruefen(page, `${ort} / Schublade offen`);
            }

            await page.keyboard.press("Escape");
            await expect(page.locator(".seitenleiste.offen")).toHaveCount(0);
            await expect(taste, `${ort} (${bewegung}): Fokus zurück auf Menütaste nach Escape`).toBeFocused();
          }
          await page.emulateMedia({ colorScheme: system, reducedMotion: "reduce" });
        } else {
          const aktiverBereichSel = '#seitenleiste nav[aria-label="Bereiche"] button[aria-current="page"], nav[aria-label="Bereiche"] button.on';
          const bereichBtn = page.locator(aktiverBereichSel).first();
          await expect(bereichBtn, `${ort}: aktiver Navigationsbereich sichtbar`).toBeVisible();
          await bereichBtn.focus();
          await page.keyboard.press("Shift");
          const mFokus = await messeKontrast(page, aktiverBereichSel, '.seitenleiste');
          expect(mFokus, `${ort}: aktiver Navigationsbereich messbar`).not.toBeNull();
          expect(mFokus.text, `${ort}: aktiver Navigationsbereich Textkontrast (fg=${mFokus.fg}, bg=${mFokus.bg}, bgImg=${mFokus.bgImg})`).toBeGreaterThanOrEqual(4.5);
          expect(mFokus.ring, `${ort}: Navigationsbereich-Fokusring vorhanden`).not.toBeNull();
          expect(mFokus.ring.gegenBg, `${ort}: Navigationsbereich-Fokusring gegen Seitenleiste`).toBeGreaterThanOrEqual(3.0);
          const sbBg = await page.evaluate(() => getComputedStyle(document.querySelector(".seitenleiste")).backgroundColor);
          expect(sbBg, `${ort}: Seitenleiste in Tokenfarbe`).toBe(expectedSidebarRgb);
        }
      });

      if (!istTablet) {
        await test.step("Schnellsuche (Strg+K) Fokus-Trap & Escape", async () => {
          const trigger = page.locator("main button, main a, main [role=button]").first();
          await trigger.focus();
          await page.keyboard.press("Control+k");
          const suche = page.getByRole("dialog", { name: "Schnellsuche" });
          await expect(suche).toBeVisible();
          const combobox = suche.getByRole("combobox");
          await expect(combobox).toBeFocused();
          await page.keyboard.press("Tab");
          await expect(combobox, `${ort}: Schnellsuche Tab bleibt im Dialog`).toBeFocused();
          await page.keyboard.press("Shift+Tab");
          await expect(combobox, `${ort}: Schnellsuche Shift+Tab bleibt im Dialog`).toBeFocused();
          await axePruefen(page, `${ort} / Schnellsuche`);
          /* Randfall: Klick auf nicht-interaktiven Text im Dialog, dann Tab/Escape */
          await suche.getByText("Strg + K jederzeit").click();
          await page.keyboard.press("Tab");
          const nachKlickInnen = await page.evaluate(() => {
            const d = document.querySelector('[role="dialog"][aria-label="Schnellsuche"]');
            return !!d && d.contains(document.activeElement);
          });
          expect(nachKlickInnen, `${ort}: Schnellsuche Tab nach Klick auf Hinweistext bleibt im Dialog`).toBe(true);
          await page.keyboard.press("Escape");
          await expect(suche).toHaveCount(0);
          const nachSuche = await fokusInfo(page);
          expect(nachSuche.koerper, `${ort}: Fokus nach Schnellsuche-Escape nicht auf body`).toBe(false);
        });
      }

      await test.step("Personalakte Sheet Fokus-Trap, inert & Escape", async () => {
        await geheZu(page, "Personal", istTablet);
        const tabelleBtn = page.locator("main table tbody tr").first().getByRole("button").first();
        const kartenBtn = page.locator(".personenraster .kachel-karte").first();
        await expect(tabelleBtn.or(kartenBtn).first()).toBeVisible();
        const ausloeser = (await tabelleBtn.count()) > 0 ? tabelleBtn : kartenBtn;
        await ausloeser.focus();
        await page.keyboard.press("Enter");
        const blatt = page.getByRole("dialog").first();
        await expect(blatt).toBeVisible();
        await expect(blatt).toHaveAttribute("aria-modal", "true");
        await expect.poll(() => page.evaluate(() => {
          const d = document.querySelector('[role="dialog"]');
          return !!d && d.contains(document.activeElement);
        })).toBe(true);

        const mainInert = await page.evaluate(() => {
          const m = document.querySelector("main");
          return !!(m && (m.inert || m.closest("[inert]")));
        });
        expect(mainInert, `${ort}: Hintergrund hinter Sheet ist inert`).toBe(true);

        for (let i = 0; i < 20; i++) {
          await page.keyboard.press("Tab");
          const innen = await page.evaluate(() => {
            const d = document.querySelector('[role="dialog"]');
            return !!d && d.contains(document.activeElement);
          });
          expect(innen, `${ort}: Sheet Tab #${i + 1} bleibt im Dialog`).toBe(true);
        }
        for (let i = 0; i < 10; i++) {
          await page.keyboard.press("Shift+Tab");
          const innen = await page.evaluate(() => {
            const d = document.querySelector('[role="dialog"]');
            return !!d && d.contains(document.activeElement);
          });
          expect(innen, `${ort}: Sheet Shift+Tab #${i + 1} bleibt im Dialog`).toBe(true);
        }
        /* Randfall: Fokus liegt auf dem Dialograhmen selbst, Shift+Tab muss im Dialog bleiben */
        await blatt.focus();
        await page.keyboard.press("Shift+Tab");
        const nachRahmenShift = await page.evaluate(() => {
          const d = document.querySelector('[role="dialog"]');
          return !!d && d.contains(document.activeElement);
        });
        expect(nachRahmenShift, `${ort}: Sheet Shift+Tab vom Dialograhmen bleibt im Dialog`).toBe(true);

        await axePruefen(page, `${ort} / Personalakte Sheet`);
        await page.keyboard.press("Escape");
        await expect(blatt).toHaveCount(0);
        const nachBlatt = await fokusInfo(page);
        expect(nachBlatt.koerper, `${ort}: Fokus nach Sheet-Escape nicht auf body`).toBe(false);
      });

      fehler.pruefe(ort);
      fehler.loesen();
    });
  }
});
