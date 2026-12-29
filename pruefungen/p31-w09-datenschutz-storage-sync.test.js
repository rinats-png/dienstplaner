/* ==========================================================================
   P31-W09 (§ 7, M03–M06): Datenschutz-, Storage- und Consent-Mode-V2-Abgleich

   Prüft ohne Browser und ohne Netz:
   1. Behebung des P29-W10-Drifts: rechtliches/datenschutz.md (§ 3, § 5, § 10),
      docs/legal/ENDGERAETE-SPEICHER.md, docs/legal/KONTAKTFORMULAR-DATENSCHUTZ-ENTWURF.md,
      website/build.py (§ 2, § 3, § 4, § 8) und website/quelle/consent-ads.js
      führen dieselben Browserspeicher-Schlüssel, Fristen und Empfänger.
   2. Consent Mode V2 Basic (M04/M06):
      - Default GOOGLE_ADS_ENABLED=false und buchungAktiv/buchung_aktiv=false;
      - Default alle 4 Signale (ad_storage, analytics_storage, ad_user_data,
        ad_personalization) = "denied", Signals/Personalization/Enhanced = false;
      - bei Ads-Einwilligung wechseln ausschließlich ad_storage und ad_user_data
        auf "granted", analytics_storage und ad_personalization bleiben "denied";
      - bei Widerruf alle 4 Signale zurück auf "denied", _gcl_*-Cookies gelöscht.
   3. Sicherheit & CSP:
      - 0 ausführbare Inline-Skripte und 0 Google-Tags vor Einwilligung im Bau;
      - keine Wildcards (*), kein 'unsafe-eval', kein 'unsafe-inline' in script-src
        der Website-Caddy-CSP-Vorlagen;
      - website/DIST-SHA256 stimmt byte-genau mit einem frischen Bau überein.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import vm from "node:vm";
import { pythonFinden, bauModus, PYTHON_FEHLT_TEXT, seitenDateien } from "../e2e/website.mjs";
import { RECHTSTEXT_REVISION, RECHTSTEXT_PRUEFSUMME, RECHTSTEXT_STAND } from "../src/lib/rechtstext-stand.js";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";

const WURZEL = resolve(import.meta.dirname, "..");
const WEBSITE = join(WURZEL, "website");
const PY = pythonFinden();
const MODUS = bauModus(PY);
const bauprobe = MODUS === "lauf" ? it
  : MODUS === "fehler" ? (name) => it(name, () => { throw new Error(PYTHON_FEHLT_TEXT); })
    : it.skip;

const lies = (rel) => readFileSync(join(WURZEL, rel), "utf8");

function baueWebsite(extraEnv = {}) {
  const out = mkdtempSync(join(tmpdir(), "p31-w09-web-"));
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
  const r = spawnSync(PY, ["-B", "-I", join(WEBSITE, "build.py")], { env, cwd: tmpdir(), encoding: "utf8" });
  if (r.status !== 0) {
    rmSync(out, { recursive: true, force: true });
    throw new Error(`build.py fehlgeschlagen (rc=${r.status}): ${r.stderr}`);
  }
  return out;
}

function shaDateien(wurzel) {
  const out = {};
  const geh = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) geh(p);
      else out[relative(wurzel, p).split(sep).join("/")] = createHash("sha256").update(readFileSync(p)).digest("hex");
    }
  };
  geh(wurzel);
  return out;
}

function erstelleMiniDom() {
  const makeEl = (tag) => {
    const attrs = {};
    const listeners = new Map();
    const el = {
      tagName: tag.toUpperCase(),
      attrs,
      children: [],
      parentNode: null,
      textContent: "",
      hidden: false,
      checked: false,
      disabled: false,
      offsetParent: {},
      get id() { return attrs.id || ""; },
      set id(v) { attrs.id = String(v); },
      get src() { return attrs.src || ""; },
      set src(v) { attrs.src = String(v); },
      get className() { return attrs.class || ""; },
      set className(v) { attrs.class = String(v); },
      setAttribute(k, v) { attrs[k] = String(v); if (k === "hidden") el.hidden = true; },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
      appendChild(c) { c.parentNode = el; el.children.push(c); return c; },
      removeChild(c) { const i = el.children.indexOf(c); if (i >= 0) { el.children.splice(i, 1); c.parentNode = null; } return c; },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      removeEventListener(t, fn) { const a = listeners.get(t); if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } },
      click() { for (const fn of [...(listeners.get("click") || [])]) fn({ target: el, preventDefault() {} }); },
      focus() {},
      contains(n) { return n === el || el.children.some((c) => c.contains(n)); },
      closest() { return null; },
      querySelectorAll(sel) {
        const res = [];
        const walk = (node) => {
          for (const c of node.children) {
            if (sel === 'script[src*="googletagmanager.com/gtag/js"]' && c.tagName === "SCRIPT" && c.src.includes("googletagmanager.com/gtag/js")) res.push(c);
            else if (sel.includes("button") && c.tagName === "BUTTON") res.push(c);
            else if (/^\[([a-z-]+)="([^"]+)"\]$/.test(sel)) {
              const m = /^\[([a-z-]+)="([^"]+)"\]$/.exec(sel);
              if (c.getAttribute(m[1]) === m[2]) res.push(c);
            }
            walk(c);
          }
        };
        walk(el);
        return res;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
    };
    return el;
  };
  const doc = {
    readyState: "complete",
    activeElement: null,
    _cookies: new Map([["_gcl_aw", "GCL.test.123"]]),
    get cookie() { return [...doc._cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; "); },
    set cookie(str) {
      const eq = str.indexOf("=");
      if (eq < 0) return;
      const name = str.slice(0, eq).trim();
      const rest = str.slice(eq + 1);
      if (/Max-Age=0|expires=Thu, 01 Jan 1970/i.test(rest)) doc._cookies.delete(name);
      else doc._cookies.set(name, rest.split(";")[0]);
    },
    createElement: (t) => makeEl(t),
    createTextNode: (t) => { const n = makeEl("#text"); n.textContent = t; return n; },
    addEventListener() {},
    removeEventListener() {},
    getElementById(id) {
      const find = (n) => {
        if (n.id === id) return n;
        for (const c of n.children) { const h = find(c); if (h) return h; }
        return null;
      };
      return find(doc.documentElement);
    },
    querySelector: (s) => doc.documentElement.querySelector(s),
    querySelectorAll: (s) => doc.documentElement.querySelectorAll(s),
  };
  doc.documentElement = makeEl("html");
  doc.head = makeEl("head");
  doc.body = makeEl("body");
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;
  return doc;
}

function speicherAttrappe() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}

describe("P31-W09: Datenschutz-, Storage- und Consent-Mode-V2-Abgleich", () => {
  it("rechtliches/datenschutz.md, docs/legal/ENDGERAETE-SPEICHER.md und website/build.py nennen alle 4 Website-Speicherschlüssel und Basic Consent Mode V2", () => {
    const ds = lies("rechtliches/datenschutz.md");
    const build = lies("website/build.py");
    const inventur = lies("docs/legal/ENDGERAETE-SPEICHER.md");
    const kontaktEntwurf = lies("docs/legal/KONTAKTFORMULAR-DATENSCHUTZ-ENTWURF.md");

    for (const schluessel of ["centric.thema", "centric_anfrage_quittung", "centric_ads_fired", "centric_consent_v1"]) {
      expect(ds, `rechtliches/datenschutz.md: ${schluessel}`).toContain(schluessel);
      expect(build, `website/build.py: ${schluessel}`).toContain(schluessel);
      expect(inventur, `ENDGERAETE-SPEICHER.md: ${schluessel}`).toContain(`\`${schluessel}\``);
    }

    for (const signal of ["ad_storage", "ad_user_data", "analytics_storage", "ad_personalization"]) {
      expect(ds, `rechtliches/datenschutz.md: ${signal}`).toContain(signal);
      expect(build, `website/build.py: ${signal}`).toContain(signal);
      expect(inventur, `ENDGERAETE-SPEICHER.md: ${signal}`).toContain(signal);
    }

    for (const dok of [ds, build, inventur]) {
      expect(dok).toContain("Basic Consent Mode V2");
      expect(dok).toContain("googletagmanager.com/gtag/js");
    }
    for (const dok of [ds, inventur]) {
      expect(dok).toContain("GOOGLE_ADS_ENABLED=false");
    }
    // Öffentlicher HTML-Text in website/build.py nennt kein rohes Env-Literal mehr, sichert aber den inaktiven Stand sachlich.
    expect(build).toMatch(/Derzeit ist kein\s+optionales Tracking und kein Werbe-Cookie aktiv/);
    expect(build).not.toContain("GOOGLE_ADS_ENABLED=false");

    // Caddy-Betriebsprotokoll-Aussage und Hosting-Hinweise sind in datenschutz.md § 3 und build.py § 2 angeglichen
    expect(ds).toContain("drei Dateien zu je 10 MB");
    expect(build).toContain("drei Dateien zu je 10 MB");

    // Kontaktformular-Entwurf stimmt mit DATENSCHUTZ_KONTAKT_SERVER in build.py überein
    expect(kontaktEntwurf).toContain("1&1 Mail & Media GmbH gemäß IONOS-AVV Anhang 2");
    expect(kontaktEntwurf).toContain("Basic Consent Mode V2");
    expect(kontaktEntwurf).toContain("centric_anfrage_quittung");
  });

  it("RECHTSTEXT_PRUEFSUMME passt exakt zu rechtliches/impressum.md + datenschutz.md; Entwurfsstatus & Freigabeschranke bleiben intakt", () => {
    const imp = lies("rechtliches/impressum.md");
    const ds = lies("rechtliches/datenschutz.md");
    const erwartet = createHash("sha256").update(imp).update(ds).digest("hex").slice(0, 8);
    expect(RECHTSTEXT_PRUEFSUMME).toBe(erwartet);
    expect(RECHTSTEXT_STAND).toBe(`${RECHTSTEXT_REVISION}-${erwartet}`);
    expect(FREIGEGEBENER_STAND).toBeNull();
    expect(ds).toMatch(/Status:\s*ENTWURF/);
    expect(ds).not.toContain("[ZU_KLAEREN");
  });

  it("Schutzgrenzen M04/M06: GOOGLE_ADS_ENABLED=false und buchungAktiv/buchung_aktiv=false strikt gesichert", () => {
    const build = lies("website/build.py");
    expect(build).toContain('os.environ.get("GOOGLE_ADS_ENABLED", "false")');
    expect(build).toContain('for k in ("buchungAktiv", "buchung_aktiv")');
    for (const datei of ["website/preise.json", "website/tarife-vorschau.json"]) {
      const json = JSON.parse(lies(datei));
      if ("buchungAktiv" in json) expect(json.buchungAktiv, datei).toBe(false);
      if ("buchung_aktiv" in json) expect(json.buchung_aktiv, datei).toBe(false);
    }
  });

  it("CSP-Vorlagen der Website enthalten keine Wildcards, kein unsafe-eval und kein unsafe-inline in script-src", () => {
    for (const datei of [
      "deploy/website/centric-dienstplanung.de.caddy",
      "deploy/website/centric-dienstplanung.de.kontakt.caddy",
      "deploy/website/centric-dienstplanung.de.ads.caddy",
    ]) {
      const inhalt = lies(datei);
      const m = /Content-Security-Policy\s+"([^"]+)"/.exec(inhalt);
      expect(m, datei).not.toBeNull();
      const csp = m[1];
      expect(csp, `${datei}: keine Wildcards`).not.toContain("*"); // kollision-ok: CSP-Wildcard-Stern verboten
      expect(csp, `${datei}: kein unsafe-eval`).not.toContain("unsafe-eval");
      const scriptSrc = csp.split(";").map((s) => s.trim()).find((s) => s.startsWith("script-src"));
      expect(scriptSrc, `${datei}: script-src vorhanden`).toBeTruthy();
      expect(scriptSrc, `${datei}: script-src ohne unsafe-inline`).not.toContain("unsafe-inline");
      expect(csp, `${datei}: frame-ancestors none`).toContain("frame-ancestors 'none'");
      expect(csp, `${datei}: base-uri none`).toContain("base-uri 'none'");
      expect(csp, `${datei}: object-src none`).toContain("object-src 'none'");
    }
  });
});

describe("P31-W09: Build, DIST-SHA256, HTML-Inhaltsfreiheit & Consent-Mode-V2-Laufzeit", () => {
  bauprobe("frischer Bau entspricht website/DIST-SHA256; 0 Inline-JS und 0 Google-Tags vor Einwilligung", () => {
    const out = baueWebsite();
    try {
      const soll = {};
      for (const z of lies("website/DIST-SHA256").split("\n").filter(Boolean)) {
        const [, hash, pfad] = /^([0-9a-f]{64}) {2}(\S.*)$/.exec(z);
        soll[pfad] = hash;
      }
      expect(shaDateien(out)).toEqual(soll);

      for (const seite of seitenDateien(out)) {
        const html = readFileSync(join(out, seite), "utf8");
        const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
        for (const [, attrs, body] of scripts) {
          if (/type="application\/ld\+json"/i.test(attrs)) continue;
          expect(attrs, `${seite}: externes script mit src`).toMatch(seite === "404.html" ? /\bsrc="\/assets\/[^"]+"/ : /\bsrc="assets\/[^"]+"/);
          expect(body.trim(), `${seite}: kein Inline-JS`).toBe("");
        }
        expect(html, `${seite}: kein Google-Tag vor Einwilligung`).not.toMatch(/<(?:script|link|img|source|iframe)\b[^>]*(?:googletagmanager|google-analytics|googleadservices|doubleclick|preconnect|dns-prefetch)/i);
      }
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  bauprobe("Basic Consent Mode V2: Default 4x denied; Ads-Consent öffnet nur ad_storage + ad_user_data; Widerruf schließt alle", () => {
    const outDefault = baueWebsite();
    const outEnabled = baueWebsite({
      GOOGLE_ADS_ENABLED: "true",
      GOOGLE_ADS_ID: "AW-1234567890",
      GOOGLE_ADS_LABEL_DEMO: "AbCdEfGhIj_123456",
      GOOGLE_ADS_LABEL_TEST: "KlMnOpQrSt_123456",
      GOOGLE_ADS_LABEL_ANGEBOT: "UvWxYz0123_123456",
      GOOGLE_ADS_LABEL_KONTAKT: "BcDeFgHiJk_654321",
      GOOGLE_ADS_LABEL_AV: "LmNoPqRsTu_654321",
    });
    try {
      const consentJs = readFileSync(join(outDefault, "assets", "consent-ads.js"), "utf8");

      // 1. Default GOOGLE_ADS_ENABLED=false: kein dataLayer, kein gtag, kein Script
      const docDef = erstelleMiniDom();
      const winDef = { location: { hostname: "centric-dienstplanung.de", pathname: "/", reload() {} }, localStorage: speicherAttrappe(), sessionStorage: speicherAttrappe(), document: docDef };
      const ctxDef = vm.createContext({ window: winDef, document: docDef, Date, Object, Array, JSON, Math, String, Number, Boolean, RegExp, encodeURIComponent, isFinite });
      vm.runInContext(readFileSync(join(outDefault, "assets", "ads-config.js"), "utf8"), ctxDef);
      vm.runInContext(consentJs, ctxDef);
      expect(winDef.CENTRIC_ADS_CONFIG.enabled).toBe(false);
      expect(winDef.dataLayer).toBeUndefined();
      expect(docDef.getElementById("centric-gtag-js")).toBeNull();

      // 2. Aktiviert ohne Zustimmung: alle 4 Signale denied, 0 gtag-Script, danach Zustimmung -> nur ad_storage & ad_user_data granted
      const docEn = erstelleMiniDom();
      const lsEn = speicherAttrappe();
      const winEn = { location: { hostname: "centric-dienstplanung.de", pathname: "/", reload() {} }, localStorage: lsEn, sessionStorage: speicherAttrappe(), document: docEn };
      const ctxEn = vm.createContext({ window: winEn, document: docEn, Date, Object, Array, JSON, Math, String, Number, Boolean, RegExp, encodeURIComponent, isFinite });
      vm.runInContext(readFileSync(join(outEnabled, "assets", "ads-config.js"), "utf8"), ctxEn);
      vm.runInContext(consentJs, ctxEn);

      expect(docEn.getElementById("centric-gtag-js")).toBeNull();
      const dlBefore = winEn.dataLayer.map((a) => Array.from(a));
      expect(dlBefore).toContainEqual(["consent", "default", {
        ad_storage: "denied",
        analytics_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
      }]);

      docEn.getElementById("consent-banner").querySelector('[data-consent-action="accept"]').click();
      expect(docEn.getElementById("centric-gtag-js")).not.toBeNull();
      const dlAfter = winEn.dataLayer.map((a) => Array.from(a));
      expect(dlAfter).toContainEqual(["consent", "update", {
        ad_storage: "granted",
        ad_user_data: "granted",
        analytics_storage: "denied",
        ad_personalization: "denied",
      }]);

      // 3. Widerruf setzt alle 4 Signale wieder auf denied und entfernt _gcl_aw & gtag-Script
      winEn.CENTRIC_CONSENT.openSettings();
      docEn.getElementById("consent-dialog").querySelector('[data-consent-action="reject"]').click();
      expect(docEn.getElementById("centric-gtag-js")).toBeNull();
      expect(docEn._cookies.has("_gcl_aw")).toBe(false);
      expect(winEn.dataLayer.map((a) => Array.from(a))).toEqual([["consent", "update", {
        ad_storage: "denied",
        analytics_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
      }]]);
    } finally {
      rmSync(outDefault, { recursive: true, force: true });
      rmSync(outEnabled, { recursive: true, force: true });
    }
  });
});
