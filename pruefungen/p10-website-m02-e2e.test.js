/* ==========================================================================
   P10 — Website, M02 danke.html, POST /api/kontakt/quittung, Caddy-Vorlagen
   & W4-Rechtsseiten (IDs: 01.03, 01.04)

   Prüft Ende-zu-Ende ohne Browser/Netz:
   1. Kontaktformular -> GET /api/kontakt/marke -> POST /api/kontakt ->
      Einmal-Quittung -> POST /api/kontakt/quittung (1× 200, 2× 404, no-store,
      paralleles Race, 0 PII) inkl. echtem consent-ads.js gegen Handler.
   2. Origin-Schranke (403 ohne CORS-Kopf) & Methoden-/Schalter-Gates.
   3. Caddy-Vorlagen (basis, kontakt, ads): /api/kontakt/quittung, COOP, CORP,
      HSTS includeSubDomains, no-store, 16KB, strenge CSP & geschlossene Gates.
   4. Gebaute Website: M02 danke.html (inkl. benutzerdefiniertem
      CENTRIC_WEBSITE_KONTAKT_ZIEL), W4-Rechtsseiten-Struktur & interne Links,
      OG-Bildmaße/-Alttext (1200×630), mobiler Stepper-CSS & DIST-SHA256-Parität.
   Nur synthetische Daten (example.org).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import vm from "node:vm";
import { pythonFinden, bauModus, PYTHON_FEHLT_TEXT, WEBSITE_QUELLE, seitenDateien, sitemapSeiten } from "../e2e/website.mjs";

const WURZEL = resolve(import.meta.dirname, "..");
const PY = pythonFinden();
const MODUS = bauModus(PY);
const bauprobe = MODUS === "lauf" ? it
  : MODUS === "fehler" ? (name) => it(name, () => { throw new Error(PYTHON_FEHLT_TEXT); })
    : it.skip;

const WEBSITE = "https://centric-dienstplanung.de";
const POSTFACH = "anfragen@example.org";
const SOLL_OG_ALT = "CENTRIC — Dienstplanung für rotierende Schichtbetriebe";

let datenDir;
let getStore;
let K;
let handler;
let ipZaehler = 0;
const gesendet = [];

const neueIp = () => `198.51.100.${(ipZaehler++ % 240) + 1}`;
const lies = (rel) => readFileSync(join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");
const ohneKommentare = (txt) => txt.split("\n").filter((z) => !z.trim().startsWith("#")).join("\n");

function block(text, kopf) {
  const start = text.indexOf(kopf);
  if (start < 0) return null;
  const auf = text.indexOf("{", start);
  let tiefe = 0;
  for (let i = auf; i < text.length; i++) {
    if (text[i] === "{") tiefe++;
    else if (text[i] === "}" && --tiefe === 0) return text.slice(auf + 1, i);
  }
  return null;
}

function baueWebsite(extraEnv = {}) {
  const out = mkdtempSync(join(tmpdir(), "p10-web-"));
  const env = { ...process.env, CENTRIC_OUT: out, PYTHONDONTWRITEBYTECODE: "1" };
  for (const k of [
    "CENTRIC_APP", "CENTRIC_WEBSITE", "CENTRIC_WEBSITE_KONTAKT", "CENTRIC_WEBSITE_KONTAKT_ZIEL",
    "GOOGLE_ADS_ENABLED", "GOOGLE_ADS_ID",
    "GOOGLE_ADS_LABEL_DEMO", "GOOGLE_ADS_LABEL_TEST", "GOOGLE_ADS_LABEL_ANGEBOT",
    "GOOGLE_ADS_LABEL_KONTAKT", "GOOGLE_ADS_LABEL_AV",
  ]) {
    delete env[k];
  }
  Object.assign(env, extraEnv);
  const r = spawnSync(PY, ["-B", "-I", join(WEBSITE_QUELLE, "build.py")], { env, cwd: tmpdir(), encoding: "utf8" });
  if (r.status !== 0) {
    rmSync(out, { recursive: true, force: true });
    throw new Error(`website/build.py fehlgeschlagen (rc=${r.status}): ${r.stderr}`);
  }
  return out;
}

function metaInhalt(html, attr, key) {
  const re = new RegExp(`<meta\\s+[^>]*${attr}="${key}"[^>]*content="([^"]*)"`, "i");
  const m = re.exec(html);
  return m ? m[1] : null;
}

function shaDateien(dir, praefix = "") {
  const out = {};
  for (const name of readdirSync(dir).sort()) {
    const voll = join(dir, name);
    const rel = praefix ? `${praefix}/${name}` : name;
    if (statSync(voll).isDirectory()) Object.assign(out, shaDateien(voll, rel));
    else out[rel] = createHash("sha256").update(readFileSync(voll)).digest("hex");
  }
  return out;
}

async function flushMicrotasks() {
  for (let i = 0; i < 20; i++) await Promise.resolve();
}

function makeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem(k) { return data.has(k) ? data.get(k) : null; },
    setItem(k, v) { data.set(k, String(v)); },
    removeItem(k) { data.delete(k); },
  };
}

class MiniEl {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.attrs = {};
    this.children = [];
    this.parentNode = null;
    this.textContent = "";
    this.hidden = false;
  }
  get id() { return this.attrs.id || ""; }
  set id(v) { this.attrs.id = String(v); }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
    if (k === "hidden") this.hidden = true;
  }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  querySelectorAll(sel) {
    const out = [];
    const walk = (n) => {
      for (const c of n.children) {
        const attrEq = /^\[([a-z0-9-]+)="([^"]*)"\]$/.exec(sel);
        if (sel === "[data-danke-seite]" && c.getAttribute("data-danke-seite") !== null) out.push(c);
        else if (sel === "[data-danke-art]" && c.getAttribute("data-danke-art") !== null) out.push(c);
        else if (attrEq && c.getAttribute(attrEq[1]) === attrEq[2]) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

function makeDankeDoc(quittungZiel = null) {
  const doc = {
    readyState: "complete",
    activeElement: null,
    listeners: new Map(),
    createElement: (t) => new MiniEl(t, doc),
    getElementById(id) {
      const find = (n) => {
        if (n.id === id) return n;
        for (const c of n.children) {
          const hit = find(c);
          if (hit) return hit;
        }
        return null;
      };
      return find(doc.body);
    },
    querySelector: (s) => doc.body.querySelector(s),
    querySelectorAll: (s) => doc.body.querySelectorAll(s),
    addEventListener(type, fn) {
      if (!doc.listeners.has(type)) doc.listeners.set(type, []);
      doc.listeners.get(type).push(fn);
    },
    removeEventListener() {},
  };
  doc.head = new MiniEl("head", doc);
  doc.body = new MiniEl("body", doc);
  const card = new MiniEl("div", doc);
  card.setAttribute("data-danke-seite", "1");
  if (quittungZiel) card.setAttribute("data-quittung-ziel", quittungZiel);
  const h1 = new MiniEl("h1", doc);
  h1.id = "danke-titel";
  h1.textContent = "Keine aktuelle Anfrage übermittelt.";
  const leer = new MiniEl("div", doc);
  leer.id = "danke-leer";
  const ok = new MiniEl("div", doc);
  ok.id = "danke-ok";
  ok.hidden = true;
  for (const art of ["vorfuehrung", "testzugang", "angebot", "av", "kontakt", "support"]) {
    const p = new MiniEl("p", doc);
    p.setAttribute("data-danke-art", art);
    p.hidden = true;
    ok.appendChild(p);
  }
  const zw = new MiniEl("p", doc);
  zw.id = "danke-zustellung-weitergeleitet";
  zw.hidden = true;
  const zz = new MiniEl("p", doc);
  zz.id = "danke-zustellung-zwischengespeichert";
  zz.hidden = true;
  ok.appendChild(zw);
  ok.appendChild(zz);
  card.appendChild(h1);
  card.appendChild(leer);
  card.appendChild(ok);
  doc.body.appendChild(card);
  return doc;
}

function runDankeClient(adsCfgJs, consentJs, { ss, fetchImpl, quittungZiel = null }) {
  const doc = makeDankeDoc(quittungZiel);
  const win = {
    location: { hostname: "centric-dienstplanung.de", pathname: "/danke.html", reload() {}, assign() {} },
    localStorage: makeStorage(),
    sessionStorage: ss,
    document: doc,
    fetch: fetchImpl,
  };
  const ctx = vm.createContext({
    window: win, document: doc, fetch: fetchImpl, Date,
    Promise, Object, Array, JSON, Math, String, Number, Boolean, RegExp, encodeURIComponent, isFinite,
  });
  vm.runInContext(adsCfgJs, ctx);
  vm.runInContext(consentJs, ctx);
  return { win, doc };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-27T12:00:00Z"));
  datenDir = mkdtempSync(join(tmpdir(), "p10-kontakt-"));
  process.env.CENTRIC_DATEN = datenDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = ["p10", "pruef", "pfeffer", "0123456789abcdef"].join("-");
  process.env.CENTRIC_KONTAKTFORMULAR = "true";
  process.env.CENTRIC_KONTAKT_POSTFACH = POSTFACH;
  delete process.env.CENTRIC_KONTAKT_HERKUNFT;
  delete process.env.RESEND_API_KEY;
  delete process.env.CENTRIC_MAIL_WEG;
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  K = await import("../server/lib/kontakt.mjs");
  const F = await import("../server/funktionen/kontakt.mjs");
  handler = F.kontaktHandler({
    senden: async (an, betreff, text) => {
      gesendet.push({ an, betreff, text });
      return { ok: true, id: "p10-mail-1" };
    },
  });
});

afterAll(() => {
  vi.useRealTimers();
  rmSync(datenDir, { recursive: true, force: true });
});

beforeEach(async () => {
  gesendet.length = 0;
  K.quittungenLeeren();
  process.env.CENTRIC_KONTAKTFORMULAR = "true";
  process.env.CENTRIC_KONTAKT_POSTFACH = POSTFACH;
  delete process.env.CENTRIC_KONTAKT_HERKUNFT;
  const takt = getStore({ name: "centric-takt", consistency: "strong" });
  for (const b of (await takt.list({})).blobs) await takt.delete(b.key).catch(() => {});
});

async function httpAnfrage(pfad, { methode = "POST", origin = WEBSITE, body = null, headers = {}, ip = null } = {}) {
  const kopf = { "x-forwarded-for": ip || neueIp(), ...headers };
  if (methode === "POST" && !("content-type" in kopf)) kopf["content-type"] = "application/json";
  if (origin !== null) kopf.origin = origin;
  const res = await handler(new Request(`${WEBSITE}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" || methode === "OPTIONS" ? {} : { body: body !== null ? JSON.stringify(body) : undefined }),
  }));
  let daten = null;
  try { daten = await res.clone().json(); } catch { /* leer */ }
  return { res, status: res.status, daten };
}

describe("P10 (01.03, M02): Kontaktformular -> Einmal-Quittung -> Einmal-Verbrauch", () => {
  it("stellt nach gültiger Zeitmarke genau eine personenfreie Quittung aus und lehnt jede Zweitnutzung mit 404/no-store ab", async () => {
    // 1. Zeitmarke holen (Same-Origin GET ohne Origin-Header, wie der Browser)
    const mRes = await httpAnfrage("/api/kontakt/marke", {
      methode: "GET",
      origin: null,
      headers: { "sec-fetch-site": "same-origin", host: "centric-dienstplanung.de" },
    });
    expect(mRes.status).toBe(200);
    expect(mRes.res.headers.get("cache-control")).toBe("no-store");
    expect(mRes.daten.ok).toBe(true);

    // 2. Wartezeit überschreiten und Anfrage absenden
    vi.setSystemTime(Date.now() + K.MARKE_MINDEST_MS + 1000);
    const submitRes = await httpAnfrage("/api/kontakt", {
      body: {
        anliegen: "vorfuehrung",
        name: "Rina Probe",
        betrieb: "Musterwache",
        mail: "rina@example.org",
        nachricht: "Wir möchten die Schichtplanung mit 3 Gruppen sehen.",
        einwilligung: true,
        website: "",
        marke: mRes.daten.marke,
      },
    });
    expect(submitRes.status).toBe(200);
    expect(submitRes.res.headers.get("cache-control")).toBe("no-store");
    expect(submitRes.daten).toMatchObject({ ok: true, zustellung: "zugestellt", anliegen: "vorfuehrung" });
    const q = submitRes.daten.quittung;
    expect(q).toMatch(/^[0-9a-f]{32}$/);
    expect(gesendet).toHaveLength(1);

    // Im Arbeitsspeicher liegt ausschließlich der SHA-256-Hash ohne Klartext-Token und ohne PII
    expect(K.quittungenAnzahl()).toBe(1);
    expect(K.quittungSchluesselListe()).not.toContain(q);
    expect(K.quittungSchluesselListe()[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(K.quittungEintragWerte())).not.toMatch(/Rina|Musterwache|rina@example\.org/);

    // 3. Erste Einlösung -> 200 consumed:true, no-store
    const c1 = await httpAnfrage("/api/kontakt/quittung", { body: { quittung: q } });
    expect(c1.status).toBe(200);
    expect(c1.res.headers.get("cache-control")).toBe("no-store");
    expect(c1.res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(c1.res.headers.get("access-control-allow-origin")).toBe(WEBSITE);
    expect(c1.daten).toEqual({ ok: true, consumed: true, anliegen: "vorfuehrung", zustellung: "zugestellt" });

    // 4. Zweite Einlösung -> 404 consumed:false, no-store
    const c2 = await httpAnfrage("/api/kontakt/quittung", { body: { quittung: q } });
    expect(c2.status).toBe(404);
    expect(c2.res.headers.get("cache-control")).toBe("no-store");
    expect(c2.daten).toEqual({ ok: false, consumed: false, fehler: "quittung-ungueltig" });
    expect(K.quittungenAnzahl()).toBe(0);
  });

  it("erlaubt bei paralleler Doppeleinlösung exakt 1× 200 und 1× 404 (no-store)", async () => {
    const q = K.quittungAusstellen("angebot", "gespeichert");
    const [r1, r2] = await Promise.all([
      httpAnfrage("/api/kontakt/quittung", { body: { quittung: q } }),
      httpAnfrage("/api/kontakt/quittung", { body: { quittung: q } }),
    ]);
    expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([200, 404]);
    expect(r1.res.headers.get("cache-control")).toBe("no-store");
    expect(r2.res.headers.get("cache-control")).toBe("no-store");
    const ok = r1.status === 200 ? r1 : r2;
    const fail = r1.status === 404 ? r1 : r2;
    expect(ok.daten).toEqual({ ok: true, consumed: true, anliegen: "angebot", zustellung: "gespeichert" });
    expect(fail.daten.consumed).toBe(false);
  });

  it("Origin-Schranke (403 ohne CORS), falsche Methode (405) und Schalter-Aus (404) mit no-store", async () => {
    const q = K.quittungAusstellen("kontakt", "zugestellt");
    for (const origin of [null, "null", "https://evil.example", "https://centric-dienstplanung.de.evil.example"]) {
      const r = await httpAnfrage("/api/kontakt/quittung", {
        origin,
        body: { quittung: q },
        headers: { "sec-fetch-site": "same-origin", host: "centric-dienstplanung.de" },
      });
      expect(r.status, String(origin)).toBe(403);
      expect(r.res.headers.get("cache-control")).toBe("no-store");
      expect(r.res.headers.get("access-control-allow-origin")).toBeNull();
    }
    // Die Quittung darf durch abgelehnte 403-Versuche nicht verbraucht werden
    expect(K.quittungenAnzahl()).toBe(1);

    const getRes = await httpAnfrage("/api/kontakt/quittung", { methode: "GET" });
    expect(getRes.status).toBe(405);
    expect(getRes.res.headers.get("allow")).toBe("POST");
    expect(getRes.res.headers.get("cache-control")).toBe("no-store");

    process.env.CENTRIC_KONTAKTFORMULAR = "false";
    const offRes = await httpAnfrage("/api/kontakt/quittung", { body: { quittung: q } });
    expect(offRes.status).toBe(404);
    expect(offRes.res.headers.get("cache-control")).toBe("no-store");
  });

  bauprobe("echtes consent-ads.js auf danke.html verbraucht Server-Quittung exakt einmal; Reload fällt auf #danke-leer", async () => {
    const out = baueWebsite();
    try {
      const adsCfgJs = readFileSync(join(out, "assets/ads-config.js"), "utf8");
      const consentJs = readFileSync(join(out, "assets/consent-ads.js"), "utf8");
      const q = K.quittungAusstellen("testzugang", "zugestellt");
      const pendingFetches = [];
      const fetchToHandler = (url, opts) => {
        expect(url).toBe("/api/kontakt/quittung");
        const p = handler(new Request(`${WEBSITE}${url}`, {
          method: opts.method,
          headers: { ...opts.headers, origin: WEBSITE, "x-forwarded-for": neueIp() },
          body: opts.body,
        }));
        pendingFetches.push(p);
        return p;
      };

      const ss1 = makeStorage({
        centric_anfrage_quittung: JSON.stringify({ q, a: "kontakt", z: "zwischengespeichert", ts: Date.now() - 1000, c: false, consentAtSubmit: false }),
      });
      const e1 = runDankeClient(adsCfgJs, consentJs, { ss: ss1, fetchImpl: fetchToHandler });
      await Promise.all(pendingFetches);
      await flushMicrotasks();
      expect(e1.doc.getElementById("danke-titel").textContent).toBe("Vielen Dank für Ihre Anfrage.");
      expect(e1.doc.getElementById("danke-ok").hidden).toBe(false);
      expect(e1.doc.getElementById("danke-leer").hidden).toBe(true);
      expect(e1.doc.querySelector('[data-danke-art="testzugang"]').hidden).toBe(false);
      expect(e1.doc.getElementById("danke-zustellung-weitergeleitet").hidden).toBe(false);
      expect(ss1.getItem("centric_anfrage_quittung")).toBeNull();
      expect(e1.win.dataLayer).toBeUndefined();

      // Reload mit identischem Token -> echter Handler liefert 404 -> #danke-leer
      pendingFetches.length = 0;
      const ss2 = makeStorage({
        centric_anfrage_quittung: JSON.stringify({ q, a: "testzugang", z: "zugestellt", ts: Date.now() - 500, c: false, consentAtSubmit: false }),
      });
      const e2 = runDankeClient(adsCfgJs, consentJs, { ss: ss2, fetchImpl: fetchToHandler });
      await Promise.all(pendingFetches);
      await flushMicrotasks();
      expect(e2.doc.getElementById("danke-titel").textContent).toBe("Keine aktuelle Anfrage übermittelt.");
      expect(e2.doc.getElementById("danke-ok").hidden).toBe(true);
      expect(e2.doc.getElementById("danke-leer").hidden).toBe(false);
      expect(ss2.getItem("centric_anfrage_quittung")).toBeNull();
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});

describe("P10 (01.03, 01.04): Caddy-Vorlagen-Parität (quittung, COOP, CORP, HSTS includeSubDomains)", () => {
  it("alle drei Website-Vorlagen setzen HSTS includeSubDomains, COOP/CORP same-origin, -Server & strenge CSP", () => {
    const dateien = [
      "deploy/website/centric-dienstplanung.de.caddy",
      "deploy/website/centric-dienstplanung.de.kontakt.caddy",
      "deploy/website/centric-dienstplanung.de.ads.caddy",
    ];
    for (const rel of dateien) {
      const code = ohneKommentare(lies(rel));
      const snippet = block(code, "(centric_website_kopf)");
      expect(snippet, `${rel}: Snippet`).not.toBeNull();
      expect(snippet, `${rel}: HSTS includeSubDomains`).toContain('Strict-Transport-Security "max-age=31536000; includeSubDomains"');
      expect(snippet, `${rel}: HSTS ohne preload`).not.toMatch(/preload/i);
      expect(snippet, `${rel}: COOP`).toContain('Cross-Origin-Opener-Policy "same-origin"');
      expect(snippet, `${rel}: CORP`).toContain('Cross-Origin-Resource-Policy "same-origin"');
      expect(snippet, `${rel}: -Server`).toMatch(/^\s*-Server\s*$/m);
      expect(snippet, `${rel}: nosniff`).toContain('X-Content-Type-Options "nosniff"');
      expect(snippet, `${rel}: DENY`).toContain('X-Frame-Options "DENY"');
      expect(snippet, `${rel}: no-cache`).toContain('Cache-Control "no-cache"');
      const csp = /Content-Security-Policy "([^"]+)"/.exec(snippet)?.[1] || "";
      expect(csp, `${rel}: keine Wildcards`).not.toContain("*"); // kollision-ok: CSP-Wildcard-Zeichen
      expect(csp, `${rel}: kein unsafe-eval`).not.toContain("unsafe-eval");
      expect(csp, `${rel}: frame-ancestors none`).toContain("frame-ancestors 'none'");
      expect(csp, `${rel}: base-uri none`).toContain("base-uri 'none'");
      expect(csp, `${rel}: object-src none`).toContain("object-src 'none'");
      const scriptSrc = csp.split(";").map((s) => s.trim()).find((s) => s.startsWith("script-src")) || "";
      expect(scriptSrc, `${rel}: script-src ohne unsafe-inline`).not.toContain("unsafe-inline");
      expect(code, `${rel}: kein Zugriffslog`).not.toMatch(/^\s*log\b/m);
      expect(code, `${rel}: kein browse`).not.toMatch(/\bbrowse\b/);
    }

    // Basis-Vorlage bleibt rein statisch
    const basisCode = ohneKommentare(lies("deploy/website/centric-dienstplanung.de.caddy"));
    expect(basisCode).not.toMatch(/reverse_proxy/);
    expect(basisCode).not.toContain("/api/kontakt");

    // kontakt.caddy & ads.caddy: exakte /api/kontakt/quittung-Parität im handle @kontakt-Block
    for (const rel of [
      "deploy/website/centric-dienstplanung.de.kontakt.caddy",
      "deploy/website/centric-dienstplanung.de.ads.caddy",
    ]) {
      const code = ohneKommentare(lies(rel));
      expect(code, `${rel}: @kontakt-Pfade`).toMatch(/@kontakt path \/api\/kontakt \/api\/kontakt\/marke \/api\/kontakt\/quittung\s*$/m);
      const handleBlock = block(code, "handle @kontakt");
      expect(handleBlock, `${rel}: handle @kontakt`).not.toBeNull();
      expect(handleBlock, `${rel}: 16KB`).toContain("max_size 16KB");
      expect(handleBlock, `${rel}: HSTS includeSubDomains`).toContain('Strict-Transport-Security "max-age=31536000; includeSubDomains"');
      expect(handleBlock, `${rel}: COOP`).toContain('Cross-Origin-Opener-Policy "same-origin"');
      expect(handleBlock, `${rel}: CORP`).toContain('Cross-Origin-Resource-Policy "same-origin"');
      expect(handleBlock, `${rel}: no-referrer`).toContain('Referrer-Policy "no-referrer"');
      expect(handleBlock, `${rel}: no-store`).toContain('Cache-Control "no-store"');
      expect(handleBlock, `${rel}: X-Forwarded-For`).toContain("header_up X-Forwarded-For {remote_host}");
      expect(handleBlock, `${rel}: -Server`).toMatch(/^\s*-Server\s*$/m);
    }

    // kontakt.caddy: auf /api/kontakt* eigene Website-Header nach Upstream (defer) + -Via
    const kontaktHandle = block(ohneKommentare(lies("deploy/website/centric-dienstplanung.de.kontakt.caddy")), "handle @kontakt");
    expect(kontaktHandle).toMatch(/^\s*defer\s*$/m);
    expect(kontaktHandle).toContain('X-Frame-Options "DENY"');
    expect(kontaktHandle).toContain("frame-ancestors 'none'");
    expect(kontaktHandle).toContain('Permissions-Policy "geolocation=(), camera=(), microphone=(), payment=(), usb=()"');
    expect(kontaktHandle).toMatch(/^\s*-Via\s*$/m);

    // ads.caddy bleibt geschlossen (Opt-in erst nach Freigabe)
    const adsRoh = lies("deploy/website/centric-dienstplanung.de.ads.caddy");
    expect(adsRoh).toContain("GOOGLE_ADS_ENABLED=false");
    expect(adsRoh).toContain("LEGAL_RELEASE=false");
  });
});

describe("P10 (01.04): Website-Bau, W4-Rechtsseiten, OG-Metadaten, Stepper-CSS & DIST-SHA256", () => {
  bauprobe("Standardbau (mailto): DIST-SHA256 unverändert, danke.html M02, W4-Rechtsseiten & Links, OG 1200×630 & Stepper-CSS", () => {
    const out = baueWebsite();
    try {
      // Byte-Parität zu website/DIST-SHA256
      const soll = {};
      for (const z of lies("website/DIST-SHA256").split("\n").filter(Boolean)) {
        const [, hash, pfad] = /^([0-9a-f]{64}) {2}(\S.*)$/.exec(z);
        soll[pfad] = hash;
      }
      expect(shaDateien(out)).toEqual(soll);

      const seiten = seitenDateien(out);
      expect(seiten.length).toBe(17);
      expect(sitemapSeiten(out)).not.toContain("danke.html");

      // danke.html ohne benutzerdefiniertes data-quittung-ziel im Standardbau
      const danke = readFileSync(join(out, "danke.html"), "utf8");
      expect(danke).toContain('<meta name="robots" content="noindex, follow">');
      expect(danke).toContain('<meta name="referrer" content="no-referrer">');
      expect(danke).not.toContain("data-quittung-ziel=");
      for (const art of ["vorfuehrung", "testzugang", "angebot", "av", "kontakt", "support"]) {
        expect(danke).toContain(`data-danke-art="${art}"`);
      }

      // W4-Rechtsseiten-Vollständigkeit & Pflichtabschnitte
      const impressum = readFileSync(join(out, "impressum.html"), "utf8");
      for (const kw of ["Angaben nach § 5 DDG", "<h2>Register</h2>", "<h2>Kontakt</h2>", "§ 18 Abs. 2 MStV", "Verbraucherstreitbeilegung", "Haftung für Inhalte und Links", "vorläufig", 'href="mailto:', 'href="tel:']) {
        expect(impressum, `impressum: ${kw}`).toContain(kw);
      }
      expect(impressum).not.toMatch(/ec\.europa\.eu\/consumers\/odr/i);

      const datenschutz = readFileSync(join(out, "datenschutz.html"), "utf8");
      for (const kw of ["1. Verantwortlicher", "2. Diese Website", 'id="cookies"', "4. Kontaktaufnahme", "5. Testzugang", 'id="avv"', "7. Aufbewahrung und Löschung", "8. Empfänger und Hosting", "9. Ihre Rechte", "10. Änderungen", "centric.thema", "centric_anfrage_quittung", "centric_ads_fired", "centric_consent_v1", "Vorlage"]) {
        expect(datenschutz, `datenschutz: ${kw}`).toContain(kw);
      }

      const agb = readFileSync(join(out, "agb.html"), "utf8");
      expect(agb).toContain("Vertragsentwurf.");
      for (let i = 1; i <= 13; i++) expect(agb, `agb: § ${i}`).toContain(`§ ${i} `);
      expect(agb).toContain("[Entwurfshinweis:");

      const bf = readFileSync(join(out, "barrierefreiheit.html"), "utf8");
      for (const kw of ["Geltungsbereich", "WCAG", "2.2", "Crystal 1.5", "Bekannte Einschränkungen", "Rückmeldung", 'href="mailto:']) {
        expect(bf, `barrierefreiheit: ${kw}`).toContain(kw);
      }

      // Interne Links & Anker in Rechtsseiten, sicherheit.html und danke.html
      const idsJeSeite = new Map(seiten.map((f) => [f, new Set([...readFileSync(join(out, f), "utf8").matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]))]));
      for (const f of ["impressum.html", "datenschutz.html", "agb.html", "barrierefreiheit.html", "sicherheit.html", "danke.html"]) {
        const html = readFileSync(join(out, f), "utf8");
        for (const m of html.matchAll(/<a\b[^>]*href="([^"]+)"/g)) {
          const href = m[1];
          if (/^(https?:|mailto:|tel:)/.test(href)) continue;
          const [rawZiel, frag] = href.split("#");
          const ziel = rawZiel.split("?")[0] || f;
          expect(idsJeSeite.has(ziel), `${f}: Link ${href}`).toBe(true);
          if (frag) expect(idsJeSeite.get(ziel).has(frag), `${f}: Anker ${href}`).toBe(true);
        }
      }

      // OG-Bildmaße (echte PNG-Header 1200×630) + Alttext & Footer-Rechtslinks auf allen 17 Seiten
      const png = readFileSync(join(out, "assets/vorschau.png"));
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
      for (const f of seiten) {
        const html = readFileSync(join(out, f), "utf8");
        expect(metaInhalt(html, "property", "og:image:width"), f).toBe("1200");
        expect(metaInhalt(html, "property", "og:image:height"), f).toBe("630");
        expect(metaInhalt(html, "property", "og:image:alt"), f).toBe(SOLL_OG_ALT);
        const pfx = f === "404.html" ? "/" : "";
        for (const link of ['impressum.html', 'datenschutz.html', 'agb.html', 'sicherheit.html#av', 'barrierefreiheit.html', 'datenschutz.html#cookies']) {
          expect(html, `${f}: Footer href="${pfx}${link}"`).toContain(`href="${pfx}${link}"`);
        }
      }

      // Responsiver mobiler Stepper-CSS (@media max-width:600px)
      const styleCss = readFileSync(join(out, "assets/style.css"), "utf8");
      expect(styleCss).toContain("@media (max-width:600px){");
      expect(styleCss).toContain(".ringfeld{grid-column:1/-1;grid-template-columns:minmax(0,1fr) var(--ziel) 84px var(--ziel)");
      expect(styleCss).toContain(".rr-tasten button:first-child{grid-column:2;grid-row:1/3}");
      expect(styleCss).toContain(".rr-tasten button:last-child{grid-column:4;grid-row:1/3}");
      expect(styleCss).toContain(".rr-scheibe::before{content:attr(aria-valuenow)");
      expect(styleCss).toContain(".rr-scheibe[data-einheit]::after{content:attr(data-einheit)");
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  bauprobe("Serverbau mit benutzerdefiniertem CENTRIC_WEBSITE_KONTAKT_ZIEL verdrahtet data-quittung-ziel auf danke.html", () => {
    const out = baueWebsite({
      CENTRIC_WEBSITE_KONTAKT: "server",
      CENTRIC_WEBSITE_KONTAKT_ZIEL: "https://app.example.org/api/kontakt",
    });
    try {
      const danke = readFileSync(join(out, "danke.html"), "utf8");
      expect(danke).toContain('data-danke-seite="1" data-quittung-ziel="https://app.example.org/api/kontakt/quittung"');
      expect(readFileSync(join(out, "datenschutz.html"), "utf8")).toContain('id="kontakt"');
      expect(readFileSync(join(out, "kontakt.html"), "utf8")).toContain('data-kontakt-ziel="https://app.example.org/api/kontakt"');
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
});
