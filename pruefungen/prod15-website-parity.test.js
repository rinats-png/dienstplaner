/* ==========================================================================
   PROD-15 — Website BE-02 Parity, SEO/OG (alle 17 Seiten), GDPR/Ads/CSP &
   /api/kontakt/marke Boundary-Haertung (01.01, 01.02, 01.03, 01.04, 61)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import vm from "node:vm";
import { pythonFinden, bauModus, PYTHON_FEHLT_TEXT, WEBSITE_QUELLE } from "../e2e/website.mjs";
import { AKTUELLE_PREISVERSION, PREISVERSION_BE02, preisRechnen, websitePreise } from "../server/lib/preise.mjs";
import { VERBOTENE_SNAPSHOT_SCHLUESSEL, oeffentlichenSnapshotErstellen } from "../server/lib/preisverwaltung.mjs";
import { kontaktHandler } from "../server/funktionen/kontakt.mjs";

const WURZEL = resolve(import.meta.dirname, "..");
const PY = pythonFinden();
const MODUS = bauModus(PY);
const bauprobe = MODUS === "lauf" ? it
  : MODUS === "fehler" ? (name) => it(name, () => { throw new Error(PYTHON_FEHLT_TEXT); })
    : it.skip;

const BASIS = "https://centric-dienstplanung.de";
const SOLL_OG_ALT = "CENTRIC — Dienstplanung für rotierende Schichtbetriebe";

function metaInhalt(html, attr, key) {
  const re = new RegExp(`<meta\\s+[^>]*${attr}="${key}"[^>]*content="([^"]*)"`, "i");
  const m = re.exec(html);
  return m ? m[1] : null;
}

function baueWebsite(extraEnv = {}) {
  const out = mkdtempSync(join(tmpdir(), "prod15-web-"));
  const env = { ...process.env, CENTRIC_OUT: out, PYTHONDONTWRITEBYTECODE: "1" };
  delete env.CENTRIC_APP;
  delete env.CENTRIC_WEBSITE;
  delete env.GOOGLE_ADS_ENABLED;
  delete env.GOOGLE_ADS_ID;
  delete env.CENTRIC_WEBSITE_KONTAKT;
  Object.assign(env, extraEnv);
  const r = spawnSync(PY, ["-B", "-I", join(WEBSITE_QUELLE, "build.py")], { env, encoding: "utf8" });
  if (r.status !== 0) {
    rmSync(out, { recursive: true, force: true });
    throw new Error(`website/build.py fehlgeschlagen (rc=${r.status}): ${r.stderr}`);
  }
  return out;
}

let distDir = null;

beforeAll(() => {
  if (MODUS === "lauf") distDir = baueWebsite();
});

afterAll(() => {
  if (distDir) rmSync(distDir, { recursive: true, force: true });
});

describe("PROD-15 (1): BE-02 Preis- & Z5-Paketparitaet (website/ vs server/lib/preise & preisverwaltung)", () => {
  it("website/preise.json und website/tarife-vorschau.json entsprechen BE-02 (2026-12-24) ohne Lecks und mit buchungAktiv=false", () => {
    expect(AKTUELLE_PREISVERSION).toBe(PREISVERSION_BE02);
    expect(AKTUELLE_PREISVERSION).toBe("2026-12-24");

    const preiseJson = JSON.parse(readFileSync(join(WEBSITE_QUELLE, "preise.json"), "utf8"));
    const vorschauJson = JSON.parse(readFileSync(join(WEBSITE_QUELLE, "tarife-vorschau.json"), "utf8"));
    const ssot = websitePreise();

    expect(preiseJson.version).toBe("2026-12-24");
    expect(preiseJson.tarife.alsPreis).toBe(false);
    expect(preiseJson.tarife.liste.map((t) => [t.id, t.grund, t.maxMitarbeiter])).toEqual([
      ["basis", 89, 50],
      ["pro", 249, 150],
      ["enterprise", 599, 300],
      ["corporate", 999, 500],
    ]);
    expect(preiseJson.individual.grund).toBe(1299);
    expect(preiseJson.intelligence.liste.map((i) => [i.id, i.preis, i.einheiten])).toEqual([
      ["intelligence", 19, 1000],
      ["plus", 39, 2500],
      ["max", 89, 5000],
    ]);
    expect(preiseJson.creditNachbuchungen.liste).toEqual([
      { id: "zusatz_500", einheiten: 500, credits: 500, preis: 15 },
      { id: "nach_1000", einheiten: 1000, credits: 1000, preis: 25 },
      { id: "nach_2500", einheiten: 2500, credits: 2500, preis: 49 },
      { id: "nach_5000", einheiten: 5000, credits: 5000, preis: 89 },
      { id: "nach_10000", einheiten: 10000, credits: 10000, preis: 159 },
    ]);

    // Exakt 8 aktive nicht-Alias Z5-Pakete
    const aktiveOhneAlias = preiseJson.pakete.liste.filter((p) => p.stufe === "buchbar" && p.alsPreis === true && !p.aliasVon);
    expect(aktiveOhneAlias.map((p) => p.id).sort()).toEqual([
      "ambulante_pflege",
      "industrie",
      "klinik",
      "komplexe_wechselschicht",
      "logistik",
      "pflege",
      "sicherheit",
      "werk_objektschutz",
    ]);

    // Keine internen Snapshot-Leck-Schluessel
    const rohText = JSON.stringify(preiseJson);
    for (const k of [...VERBOTENE_SNAPSHOT_SCHLUESSEL, "kostenloseTage"]) {
      expect(rohText, `Leck-Schluessel ${k}`).not.toContain(`"${k}"`);
    }

    // tarife-vorschau.json BE-02 + buchungAktiv: false
    expect(vorschauJson.preisversion).toBe("2026-12-24");
    expect(vorschauJson.buchungAktiv).toBe(false);
    expect(vorschauJson.tarife.map((t) => [t.id, t.grund])).toEqual([
      ["basis", 89],
      ["pro", 249],
      ["enterprise", 599],
      ["corporate", 999],
    ]);
    expect(vorschauJson.intelligence.map((i) => i.preis)).toEqual([19, 39, 89]);
    expect(vorschauJson.creditZusatzpaket.preis).toBe(15);

    // Snapshot-Builder gegen aktuelle SSOT
    const snap = oeffentlichenSnapshotErstellen({
      version: ssot.version,
      tarife: ssot.tarife.liste,
      pakete: Object.fromEntries(ssot.pakete.liste.map((p) => [p.id, p.preis])),
      intelligence: ssot.intelligence.liste,
    });
    expect(snap.tarife.map((t) => t.grund)).toEqual([89, 249, 599, 999]);
  });

  bauprobe("assets/site.js Preisrechner rechnet centgenau wie server/lib/preise.mjs und zeigt im Individual-Hinweis Euro & Planer-Schwelle", () => {
    const siteJs = readFileSync(join(distDir, "assets", "site.js"), "utf8");
    const start = siteJs.indexOf("var STUFEN =");
    const end = siteJs.indexOf('var form = document.getElementById("preisrechner")', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);

    const ctx = { Math, Number, Array, Object, Infinity };
    vm.runInNewContext(
      `${siteJs.slice(start, end)}; this.STUFEN = STUFEN; this.preisFuer = preisFuer; this.passendeStufe = passendeStufe;`,
      ctx,
    );

    const wp = websitePreise();
    const paketeById = Object.fromEntries(wp.pakete.liste.map((p) => [p.id, p]));

    const matrix = [
      { ma: 20, st: 1, pl: 2, bl: 1, pakete: [], zahlweise: "monat" },
      { ma: 50, st: 2, pl: 3, bl: 2, pakete: ["pflege"], zahlweise: "monat" },
      { ma: 120, st: 3, pl: 4, bl: 1, pakete: ["sicherheit", "logistik"], zahlweise: "monat" },
      { ma: 250, st: 4, pl: 6, bl: 1, pakete: ["klinik", "pflege", "industrie"], zahlweise: "monat" },
      { ma: 450, st: 6, pl: 10, bl: 1, pakete: ["klinik", "sicherheit", "industrie", "logistik"], zahlweise: "monat" },
      { ma: 200, st: 4, pl: 6, bl: 1, pakete: ["sicherheit"], zahlweise: "jahr", intel: "plus", intelPreis: 39 },
      { ma: 450, st: 6, pl: 10, bl: 1, pakete: ["klinik"], zahlweise: "jahr", support: "premium", supportPreis: 149 },
    ];

    for (const f of matrix) {
      const standorte = Array.from({ length: f.st }, (_, i) => (i === 0 ? f.ma : 0));
      const stufe = ctx.passendeStufe(f.pl, standorte);
      const pks = f.pakete.map((id) => ({ id, preis: paketeById[id].preis, name: id }));
      const webR = ctx.preisFuer(stufe, f.pl, standorte, pks, [], f.bl, {
        zahlweise: f.zahlweise,
        intelPreis: f.intelPreis || 0,
        supportPreis: f.supportPreis || 0,
      });
      const srvR = preisRechnen(AKTUELLE_PREISVERSION, {
        tarif: stufe.id,
        planer: f.pl,
        betriebsleiter: f.bl,
        standortPersonen: standorte,
        pakete: f.pakete,
        zahlweise: f.zahlweise,
        intelligence: f.intel || null,
        support: f.support || "standard",
      });
      expect(webR.kontakt).toBe(false);
      expect(webR.gesamt, `Fall ${JSON.stringify(f)}`).toBeCloseTo(srvR.gesamt, 2);
    }

    // Individual-Trigger ab 501 MA oder 16 Planern
    const rMa = ctx.preisFuer(ctx.passendeStufe(2, [501]), 2, [501], [], [], 1, {});
    const rPl = ctx.preisFuer(ctx.passendeStufe(16, [50]), 16, [50], [], [], 1, {});
    expect(rMa.kontakt).toBe(true);
    expect(rPl.kontakt).toBe(true);

    // Fix-Regression: Individual-Hinweis nennt Planer-Schwelle und Euro-Zeichen
    expect(siteJs).toContain('oder ab "+KONTAKT_AB_PLANER+" Planern');
    expect(siteJs).toContain('eur(INDIVIDUAL_AB)+" € netto/Mon., Preis auf Anfrage)."');
  });

  bauprobe("keine veralteten 2026-12-19/21 Grenzen oder Altpreise auf allen 17 Seiten", () => {
    const htmls = readdirSync(distDir).filter((f) => f.endsWith(".html")).sort();
    expect(htmls.length).toBe(17);
    const verboten = [
      /2026-12-19/,
      /2026-12-21/,
      /max\.?\s*100\s*je\s*Standort/i,
      /ohne\s+zusätzliche\s+Standortpauschale/i,
      /keine\s+zusätzliche\s+Standortpauschale/i,
      /apiBudget/,
      /kostenloseTage/,
    ];
    for (const f of htmls) {
      const txt = readFileSync(join(distDir, f), "utf8");
      for (const re of verboten) {
        expect(txt, `${f}: verbotenes Muster ${re}`).not.toMatch(re);
      }
    }
  });
});

describe("PROD-15 (2): SEO & OG Metadaten auf allen 17 Seiten, Sitemap, Robots & 404", () => {
  bauprobe("alle 17 Seiten tragen og:image:width/height/alt (1200x630), gueltige Canonicals/noindex, JSON-LD & Sitemap ohne danke.html", () => {
    // vorschau.png echte PNG-Masse 1200x630
    const png = readFileSync(join(distDir, "assets", "vorschau.png"));
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);

    const htmls = readdirSync(distDir).filter((f) => f.endsWith(".html")).sort();
    expect(htmls.length).toBe(17);

    const sitemap = readFileSync(join(distDir, "sitemap.xml"), "utf8");
    const robots = readFileSync(join(distDir, "robots.txt"), "utf8");
    expect(robots).toBe(`User-agent: *\nAllow: /\nSitemap: ${BASIS}/sitemap.xml\n`);
    expect(sitemap).not.toContain("danke.html");
    expect(sitemap).not.toContain("404.html");
    expect(sitemap).not.toContain("demo.html");

    const sitemapUrls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(sitemapUrls.length).toBe(14);

    for (const f of htmls) {
      const html = readFileSync(join(distDir, f), "utf8");
      expect(metaInhalt(html, "property", "og:image"), `${f}: og:image`).toBe(`${BASIS}/assets/vorschau.png`);
      expect(metaInhalt(html, "property", "og:image:width"), `${f}: og:image:width`).toBe("1200");
      expect(metaInhalt(html, "property", "og:image:height"), `${f}: og:image:height`).toBe("630");
      expect(metaInhalt(html, "property", "og:image:alt"), `${f}: og:image:alt`).toBe(SOLL_OG_ALT);

      if (f === "danke.html") {
        expect(metaInhalt(html, "name", "robots")).toBe("noindex, follow");
        expect(metaInhalt(html, "name", "referrer")).toBe("no-referrer");
        expect(html).not.toContain('rel="canonical"');
      } else if (f === "404.html" || f === "demo.html") {
        expect(metaInhalt(html, "name", "robots")).toBe("noindex");
        expect(html).not.toContain('rel="canonical"');
      } else {
        const sollUrl = f === "index.html" ? `${BASIS}/` : `${BASIS}/${f}`;
        expect(html, `${f}: canonical`).toContain(`<link rel="canonical" href="${sollUrl}">`);
        expect(metaInhalt(html, "property", "og:url"), `${f}: og:url`).toBe(sollUrl);
        expect(sitemapUrls, `${f}: in sitemap`).toContain(sollUrl);
      }

      const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
      if (f === "index.html") {
        expect(ld.length).toBe(1);
        expect(JSON.parse(ld[0][1])["@type"]).toBe("WebSite");
      } else {
        expect(ld.length).toBe(0);
      }
    }

    const html404 = readFileSync(join(distDir, "404.html"), "utf8");
    expect(html404).toContain('href="/index.html"');
    expect(html404).toContain('href="/kontakt.html"');
  });
});

describe("PROD-15 (3): DSGVO Consent/Ads (fail-closed) & strenge CSP-Invarianten", () => {
  bauprobe("Standardbau: GOOGLE_ADS_ENABLED=false, 0 externe Fonts/Tracker/Ads, 0 Inline-JS/CSS/Event-Handler", () => {
    const adsCfg = readFileSync(join(distDir, "assets", "ads-config.js"), "utf8");
    expect(adsCfg).toContain('"enabled":false');
    expect(adsCfg).toContain('"id":""');

    const htmls = readdirSync(distDir).filter((f) => f.endsWith(".html")).sort();
    for (const f of htmls) {
      const html = readFileSync(join(distDir, f), "utf8");
      // Keine externen Fonts/Tracker/Ads
      for (const ext of ["fonts.googleapis.com", "fonts.gstatic.com", "google-analytics.com", "googleadservices.com", "doubleclick.net"]) {
        expect(html, `${f}: externer Dienst ${ext}`).not.toContain(ext);
      }
      // Keine Inline-Skripte (ausser JSON-LD), keine <style>-Bloecke, keine on*=-Handler
      const scripts = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi)];
      const inlineJs = scripts.filter((m) => m[2].trim() && !/application\/ld\+json/i.test(m[1]));
      expect(inlineJs.length, `${f}: Inline-JS`).toBe(0);
      expect(html, `${f}: <style>-Block`).not.toMatch(/<style[\s>]/i);
      expect(html, `${f}: Inline-Event-Handler`).not.toMatch(/\son[a-z]+\s*=/i);
    }
  });

  it("Caddy-Site-Dateien erzwingen strenge CSP und 16KB-Limit am Kontaktpfad", () => {
    const basisCaddy = readFileSync(join(WURZEL, "deploy", "website", "centric-dienstplanung.de.caddy"), "utf8");
    const kontaktCaddy = readFileSync(join(WURZEL, "deploy", "website", "centric-dienstplanung.de.kontakt.caddy"), "utf8");
    for (const [name, txt] of [["basis", basisCaddy], ["kontakt", kontaktCaddy]]) {
      expect(txt, name).toContain("script-src 'self'");
      expect(txt, name).toContain("font-src 'self'");
      expect(txt, name).toContain("connect-src 'self'");
      expect(txt, name).toContain("frame-ancestors 'none'");
      expect(txt, name).toContain("object-src 'none'");
      expect(txt, name).toContain("base-uri 'none'");
      expect(txt, name).not.toContain("unsafe-eval");
    }
    expect(kontaktCaddy).toContain("path /api/kontakt /api/kontakt/marke");
    expect(kontaktCaddy).toContain("max_size 16KB");
  });
});

describe("PROD-15 (4): /api/kontakt/marke & /api/kontakt Origin-, CSRF- & 16KB-Limit-Haertung", () => {
  const prevEnv = {};
  const keys = ["CENTRIC_KONTAKTFORMULAR", "CENTRIC_KONTAKT_HERKUNFT", "CENTRIC_PFEFFER", "CENTRIC_DATEN"];
  let ablageTmp = null;

  afterEach(() => {
    for (const k of keys) {
      if (prevEnv[k] === undefined) delete process.env[k];
      else process.env[k] = prevEnv[k];
    }
    if (ablageTmp) {
      rmSync(ablageTmp, { recursive: true, force: true });
      ablageTmp = null;
    }
  });

  function setupEnv() {
    for (const k of keys) prevEnv[k] = process.env[k];
    ablageTmp = mkdtempSync(join(tmpdir(), "prod15-daten-"));
    process.env.CENTRIC_KONTAKTFORMULAR = "true";
    process.env.CENTRIC_KONTAKT_HERKUNFT = "https://centric-dienstplanung.de";
    process.env.CENTRIC_PFEFFER = ["prod15", "pruef", "0".repeat(32)].join("-");
    process.env.CENTRIC_DATEN = ablageTmp;
  }

  it("GET /api/kontakt/marke erzwingt Origin oder Sec-Fetch-Site: same-origin + eindeutigen Host", async () => {
    setupEnv();
    const h = kontaktHandler({ senden: async () => ({ ok: true }) });

    // 1. Erlaubter Origin -> 200 mit Marke & no-store
    const rOkOrigin = await h(new Request("https://centric-dienstplanung.de/api/kontakt/marke", {
      method: "GET",
      headers: { origin: "https://centric-dienstplanung.de" },
    }));
    expect(rOkOrigin.status).toBe(200);
    expect(rOkOrigin.headers.get("cache-control")).toBe("no-store");
    expect(rOkOrigin.headers.get("access-control-allow-origin")).toBe("https://centric-dienstplanung.de");
    const bodyOk = await rOkOrigin.json();
    expect(bodyOk.ok).toBe(true);
    expect(typeof bodyOk.marke).toBe("string");

    // 2. Browser Same-Origin GET ohne Origin-Header (Sec-Fetch-Site: same-origin + passender Host) -> 200
    const rSameOrigin = await h(new Request("https://centric-dienstplanung.de/api/kontakt/marke", {
      method: "GET",
      headers: { "sec-fetch-site": "same-origin", host: "centric-dienstplanung.de" },
    }));
    expect(rSameOrigin.status).toBe(200);

    // 3. Cross-Site ohne Origin -> 403 ohne CORS
    const rCross = await h(new Request("https://centric-dienstplanung.de/api/kontakt/marke", {
      method: "GET",
      headers: { "sec-fetch-site": "cross-site", host: "centric-dienstplanung.de" },
    }));
    expect(rCross.status).toBe(403);
    expect(rCross.headers.get("access-control-allow-origin")).toBeNull();

    // 4. Fremder Origin -> 403
    const rEvil = await h(new Request("https://centric-dienstplanung.de/api/kontakt/marke", {
      method: "GET",
      headers: { origin: "https://evil.example" },
    }));
    expect(rEvil.status).toBe(403);

    // 5. Mehrdeutiger Host mit Komma -> 403
    const rAmbigHost = await h(new Request("https://centric-dienstplanung.de/api/kontakt/marke", {
      method: "GET",
      headers: { "sec-fetch-site": "same-origin", host: "centric-dienstplanung.de, evil.example" },
    }));
    expect(rAmbigHost.status).toBe(403);

    // 6. POST auf /api/kontakt/marke -> 405
    const rWrongMethod = await h(new Request("https://centric-dienstplanung.de/api/kontakt/marke", {
      method: "POST",
      headers: { origin: "https://centric-dienstplanung.de" },
    }));
    expect(rWrongMethod.status).toBe(405);
    expect(rWrongMethod.headers.get("allow")).toBe("GET");
  });

  it("POST /api/kontakt verlangt immer Origin (kein Sec-Fetch-Site-Bypass) und erzwingt 16KB-Limit (413)", async () => {
    setupEnv();
    const h = kontaktHandler({ senden: async () => ({ ok: true }) });

    // POST ohne Origin trotz Sec-Fetch-Site: same-origin -> 403
    const rNoOrigin = await h(new Request("https://centric-dienstplanung.de/api/kontakt", {
      method: "POST",
      headers: {
        "sec-fetch-site": "same-origin",
        host: "centric-dienstplanung.de",
        "content-type": "application/json",
      },
      body: JSON.stringify({ anliegen: "kontakt" }),
    }));
    expect(rNoOrigin.status).toBe(403);

    // POST > 16 KB -> 413
    const zuGross = JSON.stringify({ nachricht: "x".repeat(17 * 1024) });
    const rBig = await h(new Request("https://centric-dienstplanung.de/api/kontakt", {
      method: "POST",
      headers: {
        origin: "https://centric-dienstplanung.de",
        "content-type": "application/json",
        "x-forwarded-for": "198.51.100.15",
      },
      body: zuGross,
    }));
    expect(rBig.status).toBe(413);
  });
});
