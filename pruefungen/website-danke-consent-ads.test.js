// W-WEB-03: Unit- und Build-Prüfungen für /danke.html, Formular-Weiterleitung,
// lokalen Consent-Banner, Basic Consent Mode V2, Google-Ads-Conversion-Engine & Datenschutzabgleich.
// Läuft ohne Browser/Playwright in node:vm gegen die echten von website/build.py erzeugten Dateien.
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import vm from "node:vm";
import { pythonFinden, bauModus, PYTHON_FEHLT_TEXT, seitenDateien, sitemapSeiten } from "../e2e/website.mjs";

const WURZEL = resolve(import.meta.dirname, "..");
const WEBSITE = join(WURZEL, "website");
const PY = pythonFinden();
const MODUS = bauModus(PY);
const bauprobe = MODUS === "lauf" ? it
  : MODUS === "fehler" ? (name) => it(name, () => { throw new Error(PYTHON_FEHLT_TEXT); })
    : it.skip;

const VALID_ADS_ENV = {
  GOOGLE_ADS_ENABLED: "true",
  GOOGLE_ADS_ID: "AW-1234567890",
  GOOGLE_ADS_LABEL_DEMO: "AbCdEfGhIj_123456",
  GOOGLE_ADS_LABEL_TEST: "KlMnOpQrSt_123456",
  GOOGLE_ADS_LABEL_ANGEBOT: "UvWxYz0123_123456",
  GOOGLE_ADS_LABEL_KONTAKT: "BcDeFgHiJk_654321",
  GOOGLE_ADS_LABEL_AV: "LmNoPqRsTu_654321",
};

function baue(extraEnv = {}) {
  const out = mkdtempSync(join(tmpdir(), "w-web-03-"));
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

function adsConfigAuswerten(code) {
  const ctx = vm.createContext({ window: {} });
  vm.runInContext(code, ctx);
  return ctx.window.CENTRIC_ADS_CONFIG;
}

function makeStorage({ throwOnAccess = false, initial = {} } = {}) {
  const data = new Map(Object.entries(initial));
  return {
    _data: data,
    getItem(k) {
      if (throwOnAccess) throw new Error("SecurityError");
      return data.has(k) ? data.get(k) : null;
    },
    setItem(k, v) {
      if (throwOnAccess) throw new Error("SecurityError");
      data.set(k, String(v));
    },
    removeItem(k) {
      if (throwOnAccess) throw new Error("SecurityError");
      data.delete(k);
    },
  };
}

class MiniEl {
  constructor(tagName, owner) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = owner;
    this.attrs = {};
    this.children = [];
    this.parentNode = null;
    this.listeners = new Map();
    this.textContent = "";
    this.hidden = false;
    this.checked = false;
    this.disabled = false;
    this.value = "";
    this.focused = false;
    this.offsetParent = {};
  }
  get id() { return this.attrs.id || ""; }
  set id(v) { this.attrs.id = String(v); }
  get className() { return this.attrs.class || ""; }
  set className(v) { this.attrs.class = String(v); }
  get src() { return this.attrs.src || ""; }
  set src(v) { this.attrs.src = String(v); }
  get async() { return Boolean(this._async); }
  set async(v) { this._async = Boolean(v); }
  get type() { return this.attrs.type || ""; }
  set type(v) { this.attrs.type = String(v); }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
    if (k === "checked") this.checked = true;
    if (k === "disabled") this.disabled = true;
    if (k === "hidden") this.hidden = true;
    if (k === "value") this.value = String(v);
  }
  getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child) {
    const i = this.children.indexOf(child);
    if (i >= 0) {
      this.children.splice(i, 1);
      child.parentNode = null;
    }
    return child;
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const arr = this.listeners.get(type);
    if (!arr) return;
    const i = arr.indexOf(fn);
    if (i >= 0) arr.splice(i, 1);
  }
  dispatch(type, ev = {}) {
    const event = {
      type,
      target: ev.target || this,
      key: ev.key,
      shiftKey: !!ev.shiftKey,
      defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
      ...ev,
    };
    const arr = [...(this.listeners.get(type) || [])];
    for (const fn of arr) fn.call(this, event);
    return event;
  }
  click() { return this.dispatch("click"); }
  focus() {
    this.focused = true;
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
  }
  contains(node) {
    let cur = node;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentNode;
    }
    return false;
  }
  closest(sel) {
    let cur = this;
    while (cur) {
      if (matchesSimple(cur, sel)) return cur;
      cur = cur.parentNode;
    }
    return null;
  }
  querySelectorAll(sel) {
    const parts = sel.split(",").map((s) => s.trim()).filter(Boolean);
    const out = [];
    const walk = (n) => {
      for (const c of n.children) {
        if (c.tagName !== "#TEXT" && parts.some((p) => matchesSimple(c, p))) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
}

function matchesSimple(el, sel) {
  if (!el || el.tagName === "#TEXT") return false;
  if (sel === "[data-consent-open]") return el.getAttribute("data-consent-open") !== null;
  if (sel === "[data-danke-seite]") return el.getAttribute("data-danke-seite") !== null;
  if (sel === "[data-danke-art]") return el.getAttribute("data-danke-art") !== null;
  if (sel === "[data-nur]") return el.getAttribute("data-nur") !== null;
  if (sel === "input[name=anliegen]:checked") return el.tagName === "INPUT" && el.getAttribute("name") === "anliegen" && el.checked;
  if (sel === "input[name=anliegen]") return el.tagName === "INPUT" && el.getAttribute("name") === "anliegen";
  if (sel === "button[type=submit]") return el.tagName === "BUTTON" && el.getAttribute("type") === "submit";
  if (sel === 'script[src*="googletagmanager.com/gtag/js"]') return el.tagName === "SCRIPT" && el.src.includes("googletagmanager.com/gtag/js");
  if (sel === "a[href]") return el.tagName === "A" && el.getAttribute("href") !== null;
  if (sel === "button:not([disabled])") return el.tagName === "BUTTON" && !el.disabled && el.getAttribute("disabled") === null;
  if (sel === "input:not([disabled])") return el.tagName === "INPUT" && !el.disabled && el.getAttribute("disabled") === null;
  if (sel === "select:not([disabled])") return el.tagName === "SELECT" && !el.disabled;
  if (sel === "textarea:not([disabled])") return el.tagName === "TEXTAREA" && !el.disabled;
  if (sel === '[tabindex]:not([tabindex="-1"])') {
    const t = el.getAttribute("tabindex");
    return t !== null && t !== "-1";
  }
  const attrEq = /^\[([a-z0-9-]+)="([^"]*)"\]$/.exec(sel);
  if (attrEq) return el.getAttribute(attrEq[1]) === attrEq[2];
  return el.tagName === sel.toUpperCase();
}

function makeDocument({ danke = false } = {}) {
  const doc = {
    readyState: "complete",
    activeElement: null,
    cookieLog: [],
    _cookies: new Map(),
    get cookie() {
      return [...this._cookies.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    },
    set cookie(str) {
      this.cookieLog.push(str);
      const eq = str.indexOf("=");
      if (eq < 0) return;
      const name = str.slice(0, eq).trim();
      const rest = str.slice(eq + 1);
      if (/Max-Age=0|expires=Thu, 01 Jan 1970/i.test(rest)) {
        this._cookies.delete(name);
      } else {
        this._cookies.set(name, rest.split(";")[0]);
      }
    },
    listeners: new Map(),
    createElement(tag) { return new MiniEl(tag, doc); },
    createTextNode(t) {
      const n = new MiniEl("#text", doc);
      n.textContent = t;
      return n;
    },
    getElementById(id) {
      const find = (n) => {
        if (n.id === id) return n;
        for (const c of n.children) {
          const hit = find(c);
          if (hit) return hit;
        }
        return null;
      };
      return find(doc.documentElement);
    },
    querySelector(sel) { return doc.documentElement.querySelector(sel); },
    querySelectorAll(sel) { return doc.documentElement.querySelectorAll(sel); },
    addEventListener(type, fn) {
      if (!doc.listeners.has(type)) doc.listeners.set(type, []);
      doc.listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = doc.listeners.get(type);
      if (!arr) return;
      const i = arr.indexOf(fn);
      if (i >= 0) arr.splice(i, 1);
    },
    dispatch(type, ev = {}) {
      const event = {
        type,
        target: ev.target || doc.body,
        key: ev.key,
        shiftKey: !!ev.shiftKey,
        defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        ...ev,
      };
      for (const fn of [...(doc.listeners.get(type) || [])]) fn(event);
      return event;
    },
  };
  doc.documentElement = new MiniEl("html", doc);
  doc.head = new MiniEl("head", doc);
  doc.body = new MiniEl("body", doc);
  doc.documentElement.appendChild(doc.head);
  doc.documentElement.appendChild(doc.body);
  doc.activeElement = doc.body;

  const footerBtn = new MiniEl("a", doc);
  footerBtn.setAttribute("href", "datenschutz.html#cookies");
  footerBtn.setAttribute("data-consent-open", "");
  footerBtn.textContent = "Datenschutzeinstellungen";
  doc.body.appendChild(footerBtn);
  doc.footerTrigger = footerBtn;

  if (danke) {
    const card = new MiniEl("div", doc);
    card.setAttribute("data-danke-seite", "1");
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
      p.textContent = `Text ${art}`;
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
  }
  return doc;
}

function textDump(el) {
  let out = el.textContent || "";
  for (const c of el.children) out += ` ${textDump(c)}`;
  return out.replace(/\s+/g, " ").trim();
}

function runConsentEngine(adsConfigJs, consentJs, { danke = false, localStorage, sessionStorage, cookies = {}, nowMs = 1_700_000_000_000, fetchImpl } = {}) {
  const doc = makeDocument({ danke });
  for (const [k, v] of Object.entries(cookies)) doc._cookies.set(k, v);
  const reloads = [];
  const win = {
    location: {
      hostname: "centric-dienstplanung.de",
      pathname: danke ? "/danke.html" : "/",
      reload() { reloads.push(true); },
      assign() {},
    },
    localStorage: localStorage || makeStorage(),
    sessionStorage: sessionStorage || makeStorage(),
    document: doc,
  };
  if (fetchImpl) win.fetch = fetchImpl;
  const fakeDate = class extends Date {
    constructor(...args) { super(...(args.length ? args : [nowMs])); }
    static now() { return nowMs; }
  };
  const ctx = vm.createContext({
    window: win, document: doc, Date: fakeDate,
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
    Promise, Object, Array, JSON, Math, String, Number, Boolean, RegExp, encodeURIComponent, isFinite,
  });
  vm.runInContext(adsConfigJs, ctx);
  vm.runInContext(consentJs, ctx);
  return { win, doc, reloads, ls: win.localStorage, ss: win.sessionStorage };
}

async function flushMicrotasks() {
  for (let i = 0; i < 16; i++) await Promise.resolve();
}

describe("W-WEB-03: Build-Konfiguration (assets/ads-config.js, fail-closed)", () => {
  bauprobe("Vorgabe GOOGLE_ADS_ENABLED=false liefert deaktivierte Konfiguration mit leeren Strings", () => {
    const dir = baue();
    try {
      const cfg = adsConfigAuswerten(readFileSync(join(dir, "assets", "ads-config.js"), "utf8"));
      expect(cfg).toEqual({
        enabled: false,
        id: "",
        labels: { vorfuehrung: "", testzugang: "", angebot: "", kontakt: "", av: "" },
      });
      expect(Object.isFrozen(cfg)).toBe(true);
      expect(Object.isFrozen(cfg.labels)).toBe(true);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  bauprobe("fail-closed bei ungueltigem enabled, ID oder fehlenden/ungueltigen Labels", () => {
    const cases = [
      { ...VALID_ADS_ENV, GOOGLE_ADS_ENABLED: "false" },
      { ...VALID_ADS_ENV, GOOGLE_ADS_ENABLED: "1" },
      { ...VALID_ADS_ENV, GOOGLE_ADS_ID: "AW-12345" },
      { ...VALID_ADS_ENV, GOOGLE_ADS_ID: "G-1234567890" },
      { ...VALID_ADS_ENV, GOOGLE_ADS_ID: "AW-123456789012345" },
      { ...VALID_ADS_ENV, GOOGLE_ADS_LABEL_AV: "" },
      { ...VALID_ADS_ENV, GOOGLE_ADS_LABEL_DEMO: "kurz" },
      { ...VALID_ADS_ENV, GOOGLE_ADS_LABEL_TEST: "bad label!" },
      { ...VALID_ADS_ENV, GOOGLE_ADS_LABEL_ANGEBOT: "x".repeat(41) },
    ];
    for (const env of cases) {
      const dir = baue(env);
      try {
        const cfg = adsConfigAuswerten(readFileSync(join(dir, "assets", "ads-config.js"), "utf8"));
        expect(cfg.enabled, JSON.stringify(env)).toBe(false);
        expect(cfg.id, JSON.stringify(env)).toBe("");
        expect(Object.values(cfg.labels).every((v) => v === ""), JSON.stringify(env)).toBe(true);
      } finally { rmSync(dir, { recursive: true, force: true }); }
    }
  });

  bauprobe("gueltige Konfiguration schaltet Tracking-Config frei (ohne support-Label)", () => {
    const dir = baue(VALID_ADS_ENV);
    try {
      const cfg = adsConfigAuswerten(readFileSync(join(dir, "assets", "ads-config.js"), "utf8"));
      expect(cfg).toEqual({
        enabled: true,
        id: VALID_ADS_ENV.GOOGLE_ADS_ID,
        labels: {
          vorfuehrung: VALID_ADS_ENV.GOOGLE_ADS_LABEL_DEMO,
          testzugang: VALID_ADS_ENV.GOOGLE_ADS_LABEL_TEST,
          angebot: VALID_ADS_ENV.GOOGLE_ADS_LABEL_ANGEBOT,
          kontakt: VALID_ADS_ENV.GOOGLE_ADS_LABEL_KONTAKT,
          av: VALID_ADS_ENV.GOOGLE_ADS_LABEL_AV,
        },
      });
      expect("support" in cfg.labels).toBe(false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe("W-WEB-03: danke.html, Scripts, Footer & Datenschutzabgleich", () => {
  bauprobe("danke.html: noindex/follow, no-referrer, nicht in sitemap.xml, 0 Inline-Skripte, 0 externe Ressourcen, alle Texte", () => {
    const dir = baue();
    try {
      const seiten = seitenDateien(dir);
      expect(seiten).toContain("danke.html");
      expect(sitemapSeiten(dir)).not.toContain("danke.html");
      const danke = readFileSync(join(dir, "danke.html"), "utf8");
      expect(danke).toContain('<meta name="robots" content="noindex, follow">');
      expect(danke).toContain('<meta name="referrer" content="no-referrer">');
      expect(danke).not.toMatch(/rel="canonical"|og:url|application\/ld\+json/);
      expect(danke).toContain("Keine aktuelle Anfrage übermittelt.");
      expect(danke).toContain("Ihre Anfrage ist erfolgreich bei uns eingegangen.");
      expect(danke).toContain("Es entstehen Ihnen dadurch keine Kosten oder vertraglichen Verpflichtungen.");
      for (const art of ["vorfuehrung", "testzugang", "angebot", "av", "kontakt", "support"]) {
        expect(danke).toContain(`data-danke-art="${art}"`);
      }
      expect(danke).toContain("Ein Testzugang wird nicht automatisch angelegt");
      expect(danke).toContain("Funktionen entdecken");
      expect(danke).toContain("Preise ansehen");
      expect(danke).toContain("Zur Startseite");
      expect(danke).not.toMatch(/zwei Werktagen|24 Stunden|48 Stunden/i);

      for (const f of seiten) {
        const html = readFileSync(join(dir, f), "utf8");
        const pfx = f === "404.html" ? "/" : "";
        expect(html, `${f}: ads-config.js defer`).toContain(`<script src="${pfx}assets/ads-config.js" defer></script>`);
        expect(html, `${f}: consent-ads.js defer`).toContain(`<script src="${pfx}assets/consent-ads.js" defer></script>`);
        expect(html, `${f}: Footer-Link`).toContain('data-consent-open>Datenschutzeinstellungen</a>');
        expect(html, `${f}: keine Google-Ressourcen/Prefetch/Preconnect`).not.toMatch(/<(?:script|link|img|source|iframe)\b[^>]*(?:googletagmanager|google-analytics|dns-prefetch|preconnect)/i);
        expect(html, `${f}: kein altes Footer-Versprechen`).not.toContain("Ohne Tracker, ohne Werbe-Cookies, Server in der EU.");
      }

      const sich = readFileSync(join(dir, "sicherheit.html"), "utf8");
      expect(sich).toContain("app.centric-dienstplanung.de");
      expect(sich).toContain("centric-dienstplanung.de");
      expect(sich).toContain("Google-Ads-Erfolgsmessung");
      const ds = readFileSync(join(dir, "datenschutz.html"), "utf8");
      expect(ds).toContain("centric_consent_v1");
      expect(ds).toContain("centric_anfrage_quittung");
      expect(ds).toContain("centric_ads_fired");
      expect(ds).toContain("§ 25 Abs. 1 TDDDG");
      expect(ds).toContain("Basic Consent Mode V2");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe("W-WEB-03: Consent-Banner, Basic Consent Mode V2 & Conversion-Engine", () => {
  bauprobe("deaktiviert (Default): kein Banner, kein dataLayer, kein gtag/js, Footer-Dialog öffnet & Escape schließt", () => {
    const dir = baue();
    try {
      const env = runConsentEngine(
        readFileSync(join(dir, "assets", "ads-config.js"), "utf8"),
        readFileSync(join(dir, "assets", "consent-ads.js"), "utf8"),
      );
      expect(env.doc.getElementById("consent-banner")).toBeNull();
      expect(env.win.dataLayer).toBeUndefined();
      expect(env.win.gtag).toBeUndefined();
      expect(env.doc.getElementById("centric-gtag-js")).toBeNull();
      expect(env.win.CENTRIC_CONSENT.isAdsEnabled()).toBe(false);
      expect(env.win.CENTRIC_CONSENT.hasAdsConsent()).toBe(false);

      env.doc.dispatch("click", { target: env.doc.footerTrigger });
      const dlg = env.doc.getElementById("consent-dialog");
      expect(dlg).not.toBeNull();
      expect(textDump(dlg)).toContain("kein optionales Tracking und kein Werbe-Cookie aktiv");
      expect(textDump(dlg)).toContain("app.centric-dienstplanung.de");
      env.doc.dispatch("keydown", { key: "Escape" });
      expect(env.doc.getElementById("consent-dialog")).toBeNull();
      expect(env.doc.activeElement).toBe(env.doc.footerTrigger);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  bauprobe("aktiv ohne Zustimmung: Default-Signale denied, 0 gtag/js-Script, 3 gleichwertige Buttons, Ebene-2 nicht vorausgewählt", () => {
    const dir = baue(VALID_ADS_ENV);
    try {
      const env = runConsentEngine(
        readFileSync(join(dir, "assets", "ads-config.js"), "utf8"),
        readFileSync(join(dir, "assets", "consent-ads.js"), "utf8"),
      );
      expect(env.doc.getElementById("centric-gtag-js")).toBeNull();
      const banner = env.doc.getElementById("consent-banner");
      expect(banner).not.toBeNull();
      const btns = banner.querySelectorAll("button");
      expect(btns.map((b) => b.textContent)).toEqual(["Alle akzeptieren", "Alle ablehnen", "Einstellungen"]);
      expect(new Set(btns.map((b) => b.className)).size).toBe(1);
      const links = banner.querySelectorAll("a[href]").map((a) => a.getAttribute("href"));
      expect(links).toEqual(["datenschutz.html", "impressum.html"]);

      const dl = env.win.dataLayer.map((args) => Array.from(args));
      expect(dl).toContainEqual(["consent", "default", {
        ad_storage: "denied",
        analytics_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
      }]);
      expect(dl).toContainEqual(["set", "allow_google_signals", false]);
      expect(dl).toContainEqual(["set", "allow_ad_personalization_signals", false]);
      expect(dl).toContainEqual(["set", "allow_enhanced_conversions", false]);

      btns[2].click();
      const dlg = env.doc.getElementById("consent-dialog");
      expect(dlg).not.toBeNull();
      const adsToggle = env.doc.getElementById("consent-ads-toggle");
      expect(adsToggle.checked).toBe(false);
      const txt = textDump(dlg);
      for (const kw of ["Verantwortlicher", "Zweck", "Google Ireland Limited", "180 Tage", "USA", "freiwillig", "Widerruf"]) {
        expect(txt, kw).toContain(kw);
      }
      env.doc.dispatch("keydown", { key: "Escape" });
      expect(env.doc.getElementById("consent-dialog")).toBeNull();
      expect(env.ls.getItem("centric_consent_v1")).toBeNull();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  bauprobe("Zustimmung lädt gtag/js mit host-only Cookie, Widerruf räumt auf & lädt neu", () => {
    const dir = baue(VALID_ADS_ENV);
    try {
      const env = runConsentEngine(
        readFileSync(join(dir, "assets", "ads-config.js"), "utf8"),
        readFileSync(join(dir, "assets", "consent-ads.js"), "utf8"),
        { cookies: { _gcl_aw: "GCL.123", session_other: "keep" } },
      );
      const acceptBtn = env.doc.getElementById("consent-banner").querySelector('[data-consent-action="accept"]');
      acceptBtn.click();

      const saved = JSON.parse(env.ls.getItem("centric_consent_v1"));
      expect(saved.version).toBe(1);
      expect(saved.categories).toEqual({ ads: true });
      expect(saved.expiresAt - saved.ts).toBe(180 * 24 * 60 * 60 * 1000);
      expect(env.doc.getElementById("consent-banner")).toBeNull();

      const script = env.doc.getElementById("centric-gtag-js");
      expect(script).not.toBeNull();
      expect(script.src).toBe(`https://www.googletagmanager.com/gtag/js?id=${VALID_ADS_ENV.GOOGLE_ADS_ID}`);
      const dl = env.win.dataLayer.map((args) => Array.from(args));
      expect(dl).toContainEqual(["consent", "update", {
        ad_storage: "granted",
        ad_user_data: "granted",
        analytics_storage: "denied",
        ad_personalization: "denied",
      }]);
      const cfgCall = dl.find((a) => a[0] === "config");
      expect(cfgCall[1]).toBe(VALID_ADS_ENV.GOOGLE_ADS_ID);
      expect(cfgCall[2]).toMatchObject({
        cookie_domain: "centric-dienstplanung.de",
        cookie_flags: "SameSite=Lax;Secure",
        send_page_view: false,
      });

      env.doc.dispatch("click", { target: env.doc.footerTrigger });
      env.doc.getElementById("consent-dialog").querySelector('[data-consent-action="reject"]').click();
      expect(env.win[`ga-disable-${VALID_ADS_ENV.GOOGLE_ADS_ID}`]).toBe(true);
      expect(env.doc.getElementById("centric-gtag-js")).toBeNull();
      expect(env.doc._cookies.has("_gcl_aw")).toBe(false);
      expect(env.doc._cookies.get("session_other")).toBe("keep");
      expect(env.reloads.length).toBe(1);
      const after = env.win.dataLayer.map((args) => Array.from(args));
      expect(after).toEqual([["consent", "update", {
        ad_storage: "denied",
        analytics_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied",
      }]]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  bauprobe("abgelaufene oder versionsfremde Einwilligung fragt erneut ohne gtag/js", () => {
    const dir = baue(VALID_ADS_ENV);
    try {
      const adsCfg = readFileSync(join(dir, "assets", "ads-config.js"), "utf8");
      const consentJs = readFileSync(join(dir, "assets", "consent-ads.js"), "utf8");
      const now = 1_700_000_000_000;
      for (const bad of [
        { version: 99, infoVersion: "2026-12-24", ts: now - 1000, expiresAt: now + 10000, categories: { ads: true } },
        { version: 1, infoVersion: "2020-01-01", ts: now - 1000, expiresAt: now + 10000, categories: { ads: true } },
        { version: 1, infoVersion: "2026-12-24", ts: now - 200000, expiresAt: now - 1, categories: { ads: true } },
      ]) {
        const env = runConsentEngine(adsCfg, consentJs, {
          nowMs: now,
          localStorage: makeStorage({ initial: { centric_consent_v1: JSON.stringify(bad) } }),
        });
        expect(env.doc.getElementById("centric-gtag-js")).toBeNull();
        expect(env.doc.getElementById("consent-banner")).not.toBeNull();
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  bauprobe("Conversion-Gate auf danke.html: serverseitiger Einmalverbrauch (fail-closed), keine Duplikate, kein Support, kein Rückwirken, kein Ablauf", async () => {
    const dir = baue(VALID_ADS_ENV);
    try {
      const adsCfg = readFileSync(join(dir, "assets", "ads-config.js"), "utf8");
      const consentJs = readFileSync(join(dir, "assets", "consent-ads.js"), "utf8");
      const now = 1_700_000_000_000;
      const validConsent = JSON.stringify({
        version: 1, infoVersion: "2026-12-24", ts: now - 1000, expiresAt: now + 100000, categories: { ads: true },
      });
      const q = "quittung_0123456789abcdef";
      const makeConsumeFetch = (map) => (url, opts) => {
        expect(url).toBe("/api/kontakt/quittung");
        expect(opts.method).toBe("POST");
        const body = JSON.parse(opts.body);
        const rec = map.get(body.quittung);
        if (!rec) return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ ok: false, consumed: false }) });
        map.delete(body.quittung);
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, consumed: true, ...rec }) });
      };

      // 1. Gültiger Fall: Server entwertet einmalig -> feuert exakt einmal + löscht Receipt aus sessionStorage
      const serverTokens1 = new Map([[q, { anliegen: "vorfuehrung", zustellung: "zugestellt" }]]);
      const ss1 = makeStorage({
        initial: {
          centric_anfrage_quittung: JSON.stringify({ q, a: "kontakt", z: "zwischengespeichert", ts: now - 5000, c: false, consentAtSubmit: true }),
        },
      });
      const env1 = runConsentEngine(adsCfg, consentJs, {
        danke: true, nowMs: now, localStorage: makeStorage({ initial: { centric_consent_v1: validConsent } }), sessionStorage: ss1,
        fetchImpl: makeConsumeFetch(serverTokens1),
      });
      await flushMicrotasks();
      expect(env1.doc.getElementById("danke-titel").textContent).toBe("Vielen Dank für Ihre Anfrage.");
      expect(env1.doc.getElementById("danke-zustellung-weitergeleitet").hidden).toBe(false);
      expect(env1.doc.getElementById("danke-zustellung-zwischengespeichert").hidden).toBe(true);
      /* Manipulierte sessionStorage-Art wird durch Serverantwort übersteuert */
      expect(env1.doc.querySelector('[data-danke-art="vorfuehrung"]').hidden).toBe(false);
      expect(textDump(env1.doc.body)).not.toContain(q);
      const conv1 = env1.win.dataLayer.map((a) => Array.from(a)).filter((a) => a[0] === "event" && a[1] === "conversion");
      expect(conv1).toEqual([["event", "conversion", {
        send_to: `${VALID_ADS_ENV.GOOGLE_ADS_ID}/${VALID_ADS_ENV.GOOGLE_ADS_LABEL_DEMO}`,
        transaction_id: q,
      }]]);
      expect(ss1.getItem("centric_anfrage_quittung")).toBeNull();
      expect(JSON.parse(ss1.getItem("centric_ads_fired"))).toEqual([q]);

      // 1b. Während des laufenden Fetch: neutraler Prüfzustand (kein Flackern von „Keine aktuelle Anfrage“)
      let resolvePending;
      const pendingEnv = runConsentEngine(adsCfg, consentJs, {
        danke: true,
        nowMs: now,
        localStorage: makeStorage({ initial: { centric_consent_v1: validConsent } }),
        sessionStorage: makeStorage({
          initial: {
            centric_anfrage_quittung: JSON.stringify({ q: "quittung_pending_1234567890", a: "vorfuehrung", z: "weitergeleitet", ts: now - 1000, c: false, consentAtSubmit: true }),
          },
        }),
        fetchImpl: () => new Promise((r) => { resolvePending = r; }),
      });
      expect(pendingEnv.doc.getElementById("danke-titel").textContent).toBe("Bestätigung wird geprüft …");
      expect(pendingEnv.doc.getElementById("danke-leer").hidden).toBe(true);
      expect(pendingEnv.doc.getElementById("danke-ok").hidden).toBe(true);
      resolvePending({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, consumed: true, anliegen: "vorfuehrung", zustellung: "zugestellt" }) });
      await flushMicrotasks();
      expect(pendingEnv.doc.getElementById("danke-ok").hidden).toBe(false);

      // 2. Reload / 2. Versuch mit derselben Quittung -> Server 404, fail-closed, 0 Conversions
      const ssReplay = makeStorage({
        initial: {
          centric_anfrage_quittung: JSON.stringify({ q, a: "vorfuehrung", z: "weitergeleitet", ts: now - 4000, c: false, consentAtSubmit: true }),
        },
      });
      const envReload = runConsentEngine(adsCfg, consentJs, {
        danke: true, nowMs: now + 1000, localStorage: makeStorage({ initial: { centric_consent_v1: validConsent } }), sessionStorage: ssReplay,
        fetchImpl: makeConsumeFetch(serverTokens1),
      });
      await flushMicrotasks();
      expect(envReload.doc.getElementById("danke-titel").textContent).toBe("Keine aktuelle Anfrage übermittelt.");
      expect(envReload.doc.getElementById("danke-ok").hidden).toBe(true);
      expect(ssReplay.getItem("centric_anfrage_quittung")).toBeNull();
      expect(envReload.win.dataLayer.map((a) => Array.from(a)).filter((a) => a[0] === "event")).toEqual([]);

      // 2b. Manipuliertes sessionStorage (support als vorfuehrung getarnt) -> Server erzwingt support, 0 Conversions
      const serverTokensTamper = new Map([["quittung_tamper_1234567890", { anliegen: "support", zustellung: "zugestellt" }]]);
      const envTamper = runConsentEngine(adsCfg, consentJs, {
        danke: true, nowMs: now,
        localStorage: makeStorage({ initial: { centric_consent_v1: validConsent } }),
        sessionStorage: makeStorage({
          initial: {
            centric_anfrage_quittung: JSON.stringify({ q: "quittung_tamper_1234567890", a: "vorfuehrung", z: "weitergeleitet", ts: now - 1000, c: false, consentAtSubmit: true }),
          },
        }),
        fetchImpl: makeConsumeFetch(serverTokensTamper),
      });
      await flushMicrotasks();
      expect(envTamper.doc.querySelector('[data-danke-art="support"]').hidden).toBe(false);
      expect(envTamper.doc.querySelector('[data-danke-art="vorfuehrung"]').hidden).toBe(true);
      expect(envTamper.win.dataLayer.map((a) => Array.from(a)).filter((a) => a[0] === "event")).toEqual([]);

      // 2b2. Fehlendes Backend-Routing (404 ohne M02-Ablehnung { ok:false, consumed:false }): lokale Bestätigung bleibt erhalten,
      // ehrlicher Hinweis auf fehlende Serverprüfung, sessionStorage bleibt 5 Min. erhalten, 0 Conversions
      for (const unrouted404 of [
        () => Promise.resolve({ ok: false, status: 404 }),
        () => Promise.resolve({ ok: false, status: 404, json: () => Promise.reject(new SyntaxError("HTML 404")) }),
        () => Promise.resolve({ ok: false, status: 404, json: () => { throw new SyntaxError("sync HTML 404"); } }),
        () => Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: "Not Found" }) }),
      ]) {
        const ss404 = makeStorage({
          initial: {
            centric_anfrage_quittung: JSON.stringify({ q: "quittung_unrouted_12345678", a: "vorfuehrung", z: "zwischengespeichert", ts: now - 1000, c: false, consentAtSubmit: true }),
          },
        });
        const env404 = runConsentEngine(adsCfg, consentJs, {
          danke: true, nowMs: now,
          localStorage: makeStorage({ initial: { centric_consent_v1: validConsent } }),
          sessionStorage: ss404,
          fetchImpl: unrouted404,
        });
        await flushMicrotasks();
        expect(env404.doc.getElementById("danke-titel").textContent).toBe("Vielen Dank für Ihre Anfrage.");
        expect(env404.doc.getElementById("danke-leer").hidden).toBe(true);
        expect(env404.doc.getElementById("danke-ok").hidden).toBe(false);
        expect(env404.doc.querySelector('[data-danke-art="vorfuehrung"]').hidden).toBe(false);
        expect(env404.doc.getElementById("danke-zustellung-zwischengespeichert").hidden).toBe(true);
        expect(env404.doc.getElementById("danke-zustellung-weitergeleitet").hidden).toBe(true);
        expect(env404.doc.getElementById("danke-quittung-hinweis").textContent).toMatch(/404/);
        expect(textDump(env404.doc.body)).not.toContain("quittung_unrouted_12345678");
        expect(ss404.getItem("centric_anfrage_quittung")).not.toBeNull();
        expect(env404.win.dataLayer.map((a) => Array.from(a)).filter((a) => a[0] === "event")).toEqual([]);
      }
      for (const unverifiedRec of [
        { q: "quittung_missingz_123456789", a: "vorfuehrung", ts: now - 1000, c: false, consentAtSubmit: true },
        { q: "quittung_tamperz_1234567890", a: "vorfuehrung", z: "zugestellt", ts: now - 1000, c: false, consentAtSubmit: true },
      ]) {
        const ssUnv = makeStorage({
          initial: { centric_anfrage_quittung: JSON.stringify(unverifiedRec) },
        });
        const envUnv = runConsentEngine(adsCfg, consentJs, {
          danke: true, nowMs: now,
          localStorage: makeStorage({ initial: { centric_consent_v1: validConsent } }),
          sessionStorage: ssUnv,
          fetchImpl: () => Promise.resolve({ ok: false, status: 404 }),
        });
        await flushMicrotasks();
        expect(envUnv.doc.getElementById("danke-zustellung-zwischengespeichert").hidden).toBe(true);
        expect(envUnv.doc.getElementById("danke-zustellung-weitergeleitet").hidden).toBe(true);
        expect(envUnv.doc.getElementById("danke-quittung-hinweis").textContent).toMatch(/404/);
        expect(envUnv.win.dataLayer.map((a) => Array.from(a)).filter((a) => a[0] === "event")).toEqual([]);
      }

      // 2c. Transiente Fehler (429/500/502/Netzwerk/fehlendes fetch): sessionStorage bleibt erhalten, ehrlicher Hinweis, 0 Conversions
      for (const transientFetch of [
        undefined,
        () => Promise.reject(new Error("offline")),
        () => Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ ok: false }) }),
        () => Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ ok: false }) }),
        () => Promise.resolve({ ok: false, status: 502, json: () => Promise.resolve({ ok: false }) }),
      ]) {
        const ssTr = makeStorage({
          initial: {
            centric_anfrage_quittung: JSON.stringify({ q: "quittung_transient_1234567", a: "vorfuehrung", z: "weitergeleitet", ts: now - 1000, c: false, consentAtSubmit: true }),
          },
        });
        const envTr = runConsentEngine(adsCfg, consentJs, {
          danke: true, nowMs: now,
          localStorage: makeStorage({ initial: { centric_consent_v1: validConsent } }),
          sessionStorage: ssTr,
          fetchImpl: transientFetch,
        });
        await flushMicrotasks();
        expect(envTr.doc.getElementById("danke-ok").hidden).toBe(true);
        expect(envTr.doc.getElementById("danke-leer").hidden).toBe(true);
        expect(envTr.doc.getElementById("danke-titel").textContent).toMatch(/nicht erneut ab.*5 Minuten/i);
        expect(ssTr.getItem("centric_anfrage_quittung")).not.toBeNull();
        expect(envTr.win.dataLayer.map((a) => Array.from(a)).filter((a) => a[0] === "event")).toEqual([]);
      }

      // 2d. Ungültige Server-Antwort (consumed:false, ungültiges anliegen/zustellung) -> sessionStorage gelöscht, #danke-leer, 0 Conversions
      for (const badBody of [
        { ok: true, consumed: false, anliegen: "vorfuehrung", zustellung: "zugestellt" },
        { ok: true, consumed: true, anliegen: "evil", zustellung: "zugestellt" },
        { ok: true, consumed: true, anliegen: "vorfuehrung", zustellung: "unbekannt" },
        { ok: true, consumed: true, anliegen: "vorfuehrung" },
      ]) {
        const ssBad = makeStorage({
          initial: {
            centric_anfrage_quittung: JSON.stringify({ q: "quittung_badbody_123456789", a: "vorfuehrung", z: "weitergeleitet", ts: now - 1000, c: false, consentAtSubmit: true }),
          },
        });
        const envBad = runConsentEngine(adsCfg, consentJs, {
          danke: true, nowMs: now,
          localStorage: makeStorage({ initial: { centric_consent_v1: validConsent } }),
          sessionStorage: ssBad,
          fetchImpl: () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(badBody) }),
        });
        await flushMicrotasks();
        expect(envBad.doc.getElementById("danke-ok").hidden, JSON.stringify(badBody)).toBe(true);
        expect(envBad.doc.getElementById("danke-leer").hidden, JSON.stringify(badBody)).toBe(false);
        expect(ssBad.getItem("centric_anfrage_quittung"), JSON.stringify(badBody)).toBeNull();
        expect(envBad.win.dataLayer.map((a) => Array.from(a)).filter((a) => a[0] === "event")).toEqual([]);
      }

      // 2e. GOOGLE_ADS_ENABLED=false mit gültiger Server-Einlösung: #danke-ok sichtbar, 0 Google-Script / 0 dataLayer
      const dirOff = baue();
      try {
        const adsOff = readFileSync(join(dirOff, "assets", "ads-config.js"), "utf8");
        const consentOff = readFileSync(join(dirOff, "assets", "consent-ads.js"), "utf8");
        const serverOff = new Map([["quittung_adsoff_1234567890", { anliegen: "kontakt", zustellung: "zugestellt" }]]);
        const envOff = runConsentEngine(adsOff, consentOff, {
          danke: true, nowMs: now,
          localStorage: makeStorage({ initial: { centric_consent_v1: validConsent } }),
          sessionStorage: makeStorage({
            initial: {
              centric_anfrage_quittung: JSON.stringify({ q: "quittung_adsoff_1234567890", a: "kontakt", z: "weitergeleitet", ts: now - 1000, c: false, consentAtSubmit: true }),
            },
          }),
          fetchImpl: makeConsumeFetch(serverOff),
        });
        await flushMicrotasks();
        expect(envOff.doc.getElementById("danke-ok").hidden).toBe(false);
        expect(envOff.doc.getElementById("centric-gtag-js")).toBeNull();
        expect(envOff.win.dataLayer).toBeUndefined();
      } finally { rmSync(dirOff, { recursive: true, force: true }); }

      // 3. Support -> 0 Conversions, aber Bestätigung + zwischengespeichert sichtbar
      const serverTokensSup = new Map([["quittung_support_123456789", { anliegen: "support", zustellung: "gespeichert" }]]);
      const envSup = runConsentEngine(adsCfg, consentJs, {
        danke: true,
        nowMs: now,
        localStorage: makeStorage({ initial: { centric_consent_v1: validConsent } }),
        sessionStorage: makeStorage({
          initial: {
            centric_anfrage_quittung: JSON.stringify({ q: "quittung_support_123456789", a: "support", z: "zwischengespeichert", ts: now - 1000, c: false, consentAtSubmit: true }),
          },
        }),
        fetchImpl: makeConsumeFetch(serverTokensSup),
      });
      await flushMicrotasks();
      expect(envSup.doc.getElementById("danke-zustellung-zwischengespeichert").hidden).toBe(false);
      expect(envSup.win.dataLayer.map((a) => Array.from(a)).filter((a) => a[0] === "event")).toEqual([]);

      // 4. consentAtSubmit=false, nachträgliche Zustimmung auf danke.html -> KEIN rückwirkendes Senden
      const serverTokensNR = new Map([["quittung_noretro_123456789", { anliegen: "angebot", zustellung: "zugestellt" }]]);
      const envNoRetro = runConsentEngine(adsCfg, consentJs, {
        danke: true,
        nowMs: now,
        sessionStorage: makeStorage({
          initial: {
            centric_anfrage_quittung: JSON.stringify({ q: "quittung_noretro_123456789", a: "angebot", z: "weitergeleitet", ts: now - 1000, c: false, consentAtSubmit: false }),
          },
        }),
        fetchImpl: makeConsumeFetch(serverTokensNR),
      });
      await flushMicrotasks();
      envNoRetro.doc.getElementById("consent-banner").querySelector('[data-consent-action="accept"]').click();
      expect(envNoRetro.win.dataLayer.map((a) => Array.from(a)).filter((a) => a[0] === "event")).toEqual([]);

      // 5. Abgelaufene Quittung (>= 5 min) oder Direktaufruf -> neutraler Zustand, 0 Conversions
      const envExpired = runConsentEngine(adsCfg, consentJs, {
        danke: true,
        nowMs: now,
        localStorage: makeStorage({ initial: { centric_consent_v1: validConsent } }),
        sessionStorage: makeStorage({
          initial: {
            centric_anfrage_quittung: JSON.stringify({ q: "quittung_expired_123456789", a: "kontakt", z: "weitergeleitet", ts: now - 5 * 60 * 1000, c: false, consentAtSubmit: true }),
          },
        }),
      });
      await flushMicrotasks();
      expect(envExpired.doc.getElementById("danke-titel").textContent).toBe("Keine aktuelle Anfrage übermittelt.");
      expect(envExpired.doc.getElementById("danke-ok").hidden).toBe(true);
      expect(envExpired.win.dataLayer.map((a) => Array.from(a)).filter((a) => a[0] === "event")).toEqual([]);

      // 6. Blockierter Storage -> kein Absturz
      const envBlocked = runConsentEngine(adsCfg, consentJs, {
        danke: true,
        nowMs: now,
        localStorage: makeStorage({ throwOnAccess: true }),
        sessionStorage: makeStorage({ throwOnAccess: true }),
      });
      await flushMicrotasks();
      expect(envBlocked.doc.getElementById("danke-titel").textContent).toBe("Keine aktuelle Anfrage übermittelt.");
      expect(envBlocked.doc.getElementById("consent-banner")).not.toBeNull();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe("W-WEB-03: Formular-Weiterleitung (KONTAKT_JS_SERVER)", () => {
  function runKontaktForm(siteJs, { fetchImpl, hasAdsConsent = false, throwSession = false, nowStart = 1_700_000_000_000 } = {}) {
    const doc = makeDocument();
    const form = new MiniEl("form", doc);
    form.id = "kform";
    form.setAttribute("data-kontakt-weg", "server");
    form.setAttribute("data-kontakt-ziel", "/api/kontakt");
    const hinweis = new MiniEl("p", doc);
    hinweis.id = "k-hinweis";
    const btn = new MiniEl("button", doc);
    btn.setAttribute("type", "submit");
    form.appendChild(btn);
    form.appendChild(hinweis);
    const radio = new MiniEl("input", doc);
    radio.id = "k-art-angebot";
    radio.setAttribute("name", "anliegen");
    radio.setAttribute("value", "angebot");
    radio.checked = true;
    form.appendChild(radio);
    const radioVorf = new MiniEl("input", doc);
    radioVorf.id = "k-art-vorfuehrung";
    radioVorf.setAttribute("name", "anliegen");
    radioVorf.setAttribute("value", "vorfuehrung");
    form.appendChild(radioVorf);
    const radioKontakt = new MiniEl("input", doc);
    radioKontakt.id = "k-art-kontakt";
    radioKontakt.setAttribute("name", "anliegen");
    radioKontakt.setAttribute("value", "kontakt");
    form.appendChild(radioKontakt);
    for (const id of ["k-name", "k-betrieb", "k-mail", "k-tel", "k-branche", "k-standorte", "k-termin", "k-text", "k-ds"]) {
      const f = new MiniEl("input", doc);
      f.id = id;
      const err = new MiniEl("p", doc);
      err.id = `${id}-fehler`;
      form.appendChild(f);
      form.appendChild(err);
    }
    form.elements = {
      name: { value: "Max Mustermann" },
      betrieb: { value: "Musterbetrieb GmbH" },
      mail: { value: "max@example.invalid" },
      tel: { value: "" },
      branche: { value: "Pflege" },
      standorte: { value: "2" },
      termin: { value: "" },
      nachricht: { value: "Wir möchten gerne ein Angebot anfragen." },
      einwilligung: { checked: true },
      website: { value: "" },
    };
    form.reset = () => {};
    doc.body.appendChild(form);

    const assigned = [];
    const ss = makeStorage({ throwOnAccess: throwSession });
    let now = nowStart;
    const win = {
      location: { hash: "", search: "", assign(url) { assigned.push(url); } },
      sessionStorage: ss,
      CENTRIC_CONSENT: { hasAdsConsent: () => hasAdsConsent },
      addEventListener() {},
      removeEventListener() {},
      matchMedia() { return { matches: false, addEventListener() {}, removeEventListener() {} }; },
    };
    const fakeDate = class extends Date {
      constructor(...a) { super(...(a.length ? a : [now])); }
      static now() { return now; }
    };
    const ctx = vm.createContext({
      window: win,
      document: doc,
      location: win.location,
      fetch: fetchImpl,
      Date: fakeDate,
      setTimeout(fn) { now += 4000; fn(); return 1; },
      Promise, JSON, Object, Array, Error, String, Number, Boolean, RegExp, Math,
    });
    vm.runInContext(siteJs, ctx);
    return { form, hinweis, btn, assigned, ss, advance: (ms) => { now += ms; } };
  }

  async function flushPromises() {
    for (let i = 0; i < 12; i++) await Promise.resolve();
  }

  bauprobe("weiterleiten nur mit res.ok && ok===true && gültiger Quittung; Doppelklick-Schutz; 0 PII im Receipt", async () => {
    const dir = baue({ CENTRIC_WEBSITE_KONTAKT: "server" });
    try {
      const siteJs = readFileSync(join(dir, "assets", "site.js"), "utf8");
      const q = "quittung_server_9876543210";

      // Gültig + Doppelklick
      let posts = 0;
      const run1 = runKontaktForm(siteJs, {
        hasAdsConsent: true,
        fetchImpl: (url, opts) => {
          if (String(url).endsWith("/marke")) {
            return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ marke: "m-1" }) });
          }
          if (opts && opts.method === "POST") posts += 1;
          return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, quittung: q, zustellung: "gespeichert" }) });
        },
      });
      await flushPromises();
      run1.advance(4000);
      run1.form.dispatch("submit");
      run1.form.dispatch("submit");
      await flushPromises();
      expect(posts).toBe(1);
      expect(run1.assigned).toEqual(["danke.html"]);
      const rec = JSON.parse(run1.ss.getItem("centric_anfrage_quittung"));
      expect(Object.keys(rec).sort()).toEqual(["a", "c", "consentAtSubmit", "q", "ts", "z"]);
      expect(rec).toMatchObject({ q, a: "angebot", z: "zwischengespeichert", c: false, consentAtSubmit: true });
      expect(JSON.stringify(rec)).not.toMatch(/Mustermann|example\.invalid|Musterbetrieb/);

      // Spam-Drop / 429 / 502 / 503 / Netzwerkfehler / kurze Quittung -> KEINE Weiterleitung
      for (const mode of [
        { ok: true, status: 200, body: { ok: true } },
        { ok: true, status: 200, body: { ok: true, quittung: "zu-kurz" } },
        { ok: false, status: 400, body: { ok: false, felder: { mail: "ungueltig" } } },
        { ok: false, status: 429, body: { ok: false, hinweis: "Limit" } },
        { ok: false, status: 502, body: {} },
        { ok: false, status: 503, body: {} },
        { reject: true },
      ]) {
        const r = runKontaktForm(siteJs, {
          fetchImpl: (url) => {
            if (String(url).endsWith("/marke")) {
              return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ marke: "m-2" }) });
            }
            if (mode.reject) return Promise.reject(new Error("offline"));
            return Promise.resolve({ ok: mode.ok, status: mode.status, json: () => Promise.resolve(mode.body) });
          },
        });
        await flushPromises();
        r.advance(4000);
        r.form.dispatch("submit");
        await flushPromises();
        expect(r.assigned, JSON.stringify(mode)).toEqual([]);
        expect(r.ss.getItem("centric_anfrage_quittung"), JSON.stringify(mode)).toBeNull();
        expect(r.btn.disabled, JSON.stringify(mode)).toBe(false);
      }

      // Blockierter sessionStorage -> kein Absturz, keine irreführende Weiterleitung
      const runBlocked = runKontaktForm(siteJs, {
        throwSession: true,
        fetchImpl: (url) => {
          if (String(url).endsWith("/marke")) {
            return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ marke: "m-3" }) });
          }
          return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, quittung: q, zustellung: "weitergeleitet" }) });
        },
      });
      await flushPromises();
      runBlocked.advance(4000);
      runBlocked.form.dispatch("submit");
      await flushPromises();
      expect(runBlocked.assigned).toEqual([]);
      expect(runBlocked.hinweis.textContent).toContain("angekommen");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
