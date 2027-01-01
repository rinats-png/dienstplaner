/* ==========================================================================
   P29-W10 (IDs 01.03, 01.04, 81):
   1. Härtung /api/kontakt (Origin-Check, Content-Type, UTF-8-Bytegrenze,
      Honeypot, Rate-Limit auch gegen kaputte/413/415-Fluten, CRLF-/Steuerzeichen-
      und Header-Injection-Schutz inkl. führender/nachlaufender Umbrüche, NEL,
      U+2028/U+2029, Bidi-Steuerzeichen sowie Defense-in-Depth in nachrichtBauen).
   2. A11y-Dialoge: Fokusfalle, Tab/Shift+Tab (inkl. leer/außen/Radiogruppen),
      Escape (Capture + stopPropagation), inert-Hintergrund mit Freigabe vor
      Fokusrückgabe, kein Fokus-Klau bei neuem onClose/onSpaeter-Callback und
      ARIA-Attribute in V4Dialog, RechtFenster und Teilkonfliktfenster.
   3. Nur-Lese-Abgleich rechtliches/datenschutz.md vs. website/build.py § 3
      (dokumentiert bestehenden Drift, ohne eine der Dateien zu ändern).
   Nur synthetische Daten (example.org), feste Uhr, kein Browser, keine Mails.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RECHTSTEXT_PRUEFSUMME, RECHTSTEXT_REVISION, RECHTSTEXT_STAND } from "../src/lib/rechtstext-stand.js";

const haken = vi.hoisted(() => ({ effekte: [], refs: [], captureAufrufe: [] }));
vi.mock("react", async (original) => ({
  ...(await original()),
  useRef: (wert) => { const r = { current: wert }; haken.refs.push(r); return r; },
  useState: (wert) => [wert, () => {}],
  useEffect: (f) => { haken.effekte.push(f); },
  useContext: () => null,
  useId: () => "p29-w10-id",
}));

const { V4Dialog } = await import("../src/v4/komponenten.jsx");
const { RechtFenster, oeffentlicherRechtstext } = await import("../src/rechtstexte.jsx");
const { Teilkonfliktfenster } = await import("../src/ansichten/teilkonflikt.jsx");

const WURZEL = path.resolve(import.meta.dirname, "..");
const WEBSITE = "https://centric-dienstplanung.de";
const POSTFACH = "anfragen@example.org";

let tmpDir, getStore, K, F, S, handler;
const gesendet = [];
let versandErgebnis = { ok: true, id: "pruef-p29-w10" };
let ipZaehler = 0;
const neueIp = () => `10.29.${Math.floor(++ipZaehler / 250) + 1}.${(ipZaehler % 250) + 1}`;
const marke = (vorMs = 10_000) => K.markeAusstellen(Date.now() - vorMs);

const BASIS = {
  anliegen: "kontakt",
  name: "Rina Probe",
  mail: "rina@example.org",
  nachricht: "Synthetische Anfrage zur Dienstplanung im Schichtbetrieb.",
  einwilligung: true,
};

async function anfrage(rumpf, {
  methode = "POST",
  pfad = "/api/kontakt",
  origin = WEBSITE,
  herkunft = null,
  roh = null,
  contentType = "application/json",
  extraHeaders = {},
} = {}) {
  const headers = { "x-forwarded-for": herkunft || neueIp(), ...extraHeaders };
  if (contentType !== null) headers["content-type"] = contentType;
  if (origin !== null) headers.origin = origin;
  const req = new Request(`http://127.0.0.1:3000${pfad}`, {
    method: methode,
    headers,
    ...(methode === "GET" || methode === "OPTIONS" ? {} : { body: roh !== null ? roh : JSON.stringify(rumpf) }),
  });
  const res = await handler(req);
  let daten = null;
  try { daten = await res.clone().json(); } catch { /* 204 */ }
  return { res, status: res.status, daten };
}

const senden = (felder, o) => anfrage({ ...felder, marke: marke(), website: "" }, o);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-25T12:00:00Z"));
  tmpDir = await mkdtemp(path.join(tmpdir(), "centric-p29-w10-"));
  process.env.CENTRIC_DATEN = tmpDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = ["pfeffer", "nur", "fuer", "pruefung", "p29", "w10", "0123456789"].join("-");
  delete process.env.RESEND_API_KEY;
  delete process.env.CENTRIC_MAIL_WEG;
  delete process.env.CENTRIC_KONTAKT_HERKUNFT;
  process.env.CENTRIC_KONTAKTFORMULAR = "true";
  process.env.CENTRIC_KONTAKT_POSTFACH = POSTFACH;
  ({ getStore } = await import("../server/lib/ablage.mjs"));
  K = await import("../server/lib/kontakt.mjs");
  F = await import("../server/funktionen/kontakt.mjs");
  S = await import("../server/lib/schutz.mjs");
  handler = F.kontaktHandler({
    senden: async (an, betreff, text) => { gesendet.push({ an, betreff, text }); return versandErgebnis; },
  });
});

afterAll(async () => {
  vi.useRealTimers();
  await rm(tmpDir, { recursive: true, force: true });
});

beforeEach(async () => {
  gesendet.length = 0;
  versandErgebnis = { ok: true, id: "pruef-p29-w10" };
  process.env.CENTRIC_KONTAKTFORMULAR = "true";
  process.env.CENTRIC_KONTAKT_POSTFACH = POSTFACH;
  delete process.env.CENTRIC_KONTAKT_HERKUNFT;
  const takt = getStore({ name: "centric-takt", consistency: "strong" });
  for (const b of (await takt.list({})).blobs) await takt.delete(b.key).catch(() => {});
  const abl = getStore({ name: "centric", consistency: "strong" });
  await abl.delete("kontakt-eingaenge").catch(() => {});
});

describe("P29-W10 /api/kontakt: Origin, Content-Type, Bytegrenze", () => {
  it("erlaubteHerkuenfte akzeptiert nur reine HTTP(S)-Origins ohne Userinfo, Pfad, Query oder Hash", () => {
    const liste = F.erlaubteHerkuenfte({
      CENTRIC_KONTAKT_HERKUNFT: [
        "https://staging.example.org/",
        "https://user:pass@evil.example",
        "https://evil.example/pfad",
        "https://evil.example?q=1",
        "https://evil.example#h",
        "ftp://files.example.org",
        "https://PORT.example.org:99999",
        "https://ok.example.org:8443",
      ].join(", "),
    });
    expect(liste).toEqual(["https://staging.example.org", "https://ok.example.org:8443"]);
  });

  it("weist Origin mit Leerzeichen, Userinfo, Fremd-Origin oder fehlendem Origin bei POST ab (403 ohne CORS)", async () => {
    for (const origin of [
      null,
      "null",
      "https://boese.example",
      "https://centric-dienstplanung.de.boese.example",
      "https://user:pass@centric-dienstplanung.de",
      "https://centric-dienstplanung.de?x=1",
    ]) {
      const r = await senden(BASIS, { origin, extraHeaders: { "sec-fetch-site": "same-origin" } });
      expect(r.status, String(origin)).toBe(403);
      expect(r.res.headers.get("access-control-allow-origin")).toBeNull();
      expect(r.res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(r.res.headers.get("cache-control")).toBe("no-store");
    }
    expect(gesendet).toHaveLength(0);
  });

  it("GET /api/kontakt/marke lehnt mehrdeutigen Host-Header mit Komma ab", async () => {
    const r = await anfrage(null, {
      methode: "GET",
      pfad: "/api/kontakt/marke",
      origin: null,
      contentType: null,
      extraHeaders: { "sec-fetch-site": "same-origin", host: "centric-dienstplanung.de, evil.example" },
    });
    expect(r.status).toBe(403);
    expect(r.res.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("POST verlangt application/json (415 für text/plain, form-urlencoded oder fehlenden Content-Type)", async () => {
    for (const ct of [null, "text/plain", "application/x-www-form-urlencoded", "multipart/form-data"]) {
      const r = await senden(BASIS, { contentType: ct });
      expect(r.status, String(ct)).toBe(415);
      expect(r.daten.fehler).toBe("medientyp");
      expect(r.res.headers.get("access-control-allow-origin")).toBe(WEBSITE);
    }
    const mitCharset = await senden(BASIS, { contentType: "application/json; charset=utf-8" });
    expect(mitCharset.status).toBe(200);
    expect(gesendet).toHaveLength(1);
  });

  it("UTF-8-Bytegrenze (16 KiB) blockt mehrbytehaltige Payloads trotz <= 16384 UTF-16-Zeichen", async () => {
    const payload = JSON.stringify({ ...BASIS, nachricht: "€".repeat(6000), marke: marke(), website: "" });
    expect(payload.length).toBeLessThan(16 * 1024);
    expect(Buffer.byteLength(payload, "utf8")).toBeGreaterThan(16 * 1024);
    const r = await anfrage(null, { roh: payload });
    expect(r.status).toBe(413);
    expect(r.daten.fehler).toBe("zu-gross");
    expect(gesendet).toHaveLength(0);
  });
});

describe("P29-W10 /api/kontakt: Honeypot, Rate-Limit, Header-Injection/CRLF & Validierung", () => {
  it("Honeypot mit nicht-leeren Werten (inkl. Leerzeichen, false, 0, {}, []) verwirft still ohne Quittung oder Mail", async () => {
    for (const wert of ["https://spam.example", "   ", false, 0, {}, []]) {
      const r = await anfrage({ ...BASIS, marke: marke(), website: wert });
      expect(r.status, JSON.stringify(wert)).toBe(200);
      expect(r.daten).toEqual({ ok: true, hinweis: K.HINWEIS_ERFOLG });
      expect(r.daten).not.toHaveProperty("quittung");
    }
    expect(gesendet).toHaveLength(0);
  });

  it("Rate-Limit je Herkunft greift auch bei kaputten JSON-, 415- und 413-Anfragen", async () => {
    const ip = "10.29.77.7";
    const grenze = S.GRENZEN.kontakt.versuche;
    for (let i = 0; i < grenze; i++) {
      const opt = i % 3 === 0 ? { roh: "{kaputt", herkunft: ip }
        : i % 3 === 1 ? { roh: "{}", contentType: "text/plain", herkunft: ip }
          : { roh: JSON.stringify({ ...BASIS, nachricht: "x".repeat(20_000) }), herkunft: ip };
      const r = await anfrage(null, opt);
      expect([400, 413, 415]).toContain(r.status);
    }
    const block = await senden(BASIS, { herkunft: ip });
    expect(block.status).toBe(429);
    expect(block.res.headers.get("retry-after")).toMatch(/^\d+$/);
    expect(block.res.headers.get("access-control-allow-origin")).toBe(WEBSITE);
    expect(gesendet).toHaveLength(0);
  });

  it("weist nachlaufende/führende CRLF-, NEL-, U+2028/U+2029-, NUL-, VT-, FF- und Bidi-Steuerzeichen ab", async () => {
    const faelle = [
      ["name", "Rina Probe\r\n"],
      ["name", "\nRina Probe"],
      ["name", "Rina\u0085Bcc: evil@example.org"],
      ["name", "Rina\u2028Probe"],
      ["name", "Rina\u202eProbe"],
      ["betrieb", "Musterbetrieb\r\n"],
      ["mail", "rina@example.org\r\n"],
      ["mail", "rina@example.org\u0000"],
      ["tel", "+49 170 0000000\r\n"],
      ["termin", "Dienstags\u2029vormittags"],
      ["standorte", "3\r\n"],
      ["nachricht", "Gültiger langer Text\u000b"],
      ["nachricht", "\u000cGültiger langer Text"],
      ["nachricht", "Gültiger Text mit\u0085Zeilenumbruch"],
      ["nachricht", "Gültiger Text mit\u2066Bidi-Steuerung"],
    ];
    for (const [feld, wert] of faelle) {
      const p = K.pruefen({ ...BASIS, anliegen: "vorfuehrung", [feld]: wert });
      expect(p.ok, `${feld}=${JSON.stringify(wert)}`).toBe(false);
      expect(p.felder[feld], `${feld} Fehlertext`).toBeTruthy();
    }
    expect(K.pruefen({ ...BASIS, name: "  Rina Probe  " }).ok).toBe(true);
    expect(K.pruefen({ ...BASIS, nachricht: "Erste Zeile\r\nZweite Zeile." }).ok).toBe(true);
  });

  it("nachrichtBauen bereinigt Steuerzeichen (Defense-in-Depth), begrenzt Betreff und lehnt Prototyp-Anliegen ab", () => {
    const gebaut = K.nachrichtBauen({
      anliegen: "toString",
      name: "Rina\r\nBcc: evil@example.org\u0085\u202e",
      betrieb: "Test\r\nX-Injected: 1",
      mail: "rina@example.org\r\nCc: x@example.org",
      tel: "01234\r\n5678",
      branche: "Pflege\r\nTest",
      termin: "Morgen\r\n10 Uhr",
      nachricht: "Hallo\u0000Welt\u0085Test\u202e",
    });
    expect(gebaut.betreff).not.toMatch(/[\r\n\0\u0085\u2028\u2029\u202a-\u202e\u2066-\u2069]/);
    expect(gebaut.betreff.startsWith("Website: Kontaktanfrage von ")).toBe(true);
    expect(gebaut.text).not.toMatch(/[\r\0\u0085\u2028\u2029\u202a-\u202e\u2066-\u2069]/);
    expect(gebaut.text).toContain("Anliegen: Kontaktanfrage");
    const lang = K.nachrichtBauen({ ...BASIS, name: "A".repeat(400) });
    expect(lang.betreff.length).toBeLessThanOrEqual(240);
  });

  it("Steuerzeichen in CENTRIC_KONTAKT_POSTFACH gelten nicht als brauchbares Postfach", async () => {
    process.env.CENTRIC_KONTAKT_POSTFACH = "anfragen@example.org\r\n";
    const r = await senden(BASIS);
    expect(r.status).toBe(200);
    expect(r.daten.zustellung).toBe("gespeichert");
    expect(gesendet).toHaveLength(0);
  });

  it("markeEinloesen räumt exakt an der Ablaufgrenze und klemmt zukünftige Zeitstempel", () => {
    const jetzt = Date.now();
    const m = K.markeAusstellen(jetzt - K.MARKE_HOECHST_MS);
    expect(K.markeEinloesen(m, jetzt)).toBe(true);
    const vorher = K.markenVermerke();
    K.markeEinloesen(K.markeAusstellen(jetzt), jetzt);
    expect(K.markenVermerke()).toBe(vorher);
    const zukunft = `${jetzt + 999_999_999}.${"a".repeat(16)}.${"0".repeat(64)}`;
    expect(K.markeEinloesen(zukunft, jetzt)).toBe(true);
    const danach = K.markenVermerke();
    K.markeEinloesen(K.markeAusstellen(jetzt + K.MARKE_HOECHST_MS + 1), jetzt + K.MARKE_HOECHST_MS + 1);
    expect(K.markenVermerke()).toBeLessThan(danach + 1);
  });
});

function knotenNeu(tag, { inert = false, attrs = {}, focusFn = null, querySelectorAll = () => [] } = {}) {
  const attribute = new Map(Object.entries(attrs));
  if (inert) attribute.set("inert", "");
  const el = {
    tagName: tag.toUpperCase(),
    type: attrs.type || "",
    name: attrs.name || "",
    parentElement: null,
    children: [],
    isConnected: true,
    inert: Boolean(inert),
    hasAttribute: (n) => attribute.has(n),
    getAttribute: (n) => (attribute.has(n) ? attribute.get(n) : null),
    setAttribute: (n, v) => { attribute.set(n, String(v)); if (n === "inert") el.inert = true; },
    removeAttribute: (n) => { attribute.delete(n); if (n === "inert") el.inert = false; },
    append(...kinder) { for (const k of kinder) { k.parentElement = el; el.children.push(k); } return el; },
    contains(ziel) { return ziel === el || el.children.some((k) => k.contains(ziel)); },
    querySelectorAll,
    querySelector: () => null,
    focus() { if (focusFn) focusFn(el); },
  };
  return el;
}

function ereignisZiel(aufzeichen = false) {
  const hoerer = new Map();
  return {
    addEventListener(art, fn, capture = false) {
      if (aufzeichen) haken.captureAufrufe.push({ art, capture: Boolean(capture) });
      if (!hoerer.has(art)) hoerer.set(art, []);
      hoerer.get(art).push({ fn, capture: Boolean(capture) });
    },
    removeEventListener(art, fn, capture = false) {
      const liste = hoerer.get(art);
      if (!liste) return;
      const i = liste.findIndex((x) => x.fn === fn && x.capture === Boolean(capture));
      if (i >= 0) liste.splice(i, 1);
    },
    sende(art, e) {
      const liste = [...(hoerer.get(art) || [])];
      const geordnet = [...liste.filter((x) => x.capture), ...liste.filter((x) => !x.capture)];
      for (const x of geordnet) {
        x.fn(e);
        if (e.gestoppt) break;
      }
    },
  };
}

const taste = (key, extra = {}) => {
  const e = {
    key,
    shiftKey: false,
    gestoppt: false,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(() => { e.gestoppt = true; }),
    ...extra,
  };
  return e;
};

function domUmgebung() {
  const body = knotenNeu("body");
  const root = knotenNeu("div");
  const header = knotenNeu("header");
  const main = knotenNeu("main");
  const folge = [];
  const ausloeser = knotenNeu("button", {
    focusFn: (el) => {
      folge.push(main.inert || header.inert ? "focus-waehrend-inert" : "focus-nach-freigabe");
      dokument.activeElement = el;
    },
  });
  const overlay = knotenNeu("div");
  const dialog = knotenNeu("div");
  main.append(ausloeser);
  overlay.append(dialog);
  root.append(header, main, overlay);
  body.append(root);
  const dokument = {
    ...ereignisZiel(true),
    body,
    activeElement: ausloeser,
    contains: (x) => Boolean(x && x.isConnected),
    querySelectorAll: () => [],
  };
  return { body, header, main, ausloeser, folge, overlay, dialog, dokument };
}

const knoepfe = (n, dok) => Array.from({ length: n }, () => knotenNeu("button", {
  focusFn: (el) => { dok.activeElement = el; },
}));

describe("P29-W10 A11y-Dialoge: Fokusfalle, Escape, inert & ARIA", () => {
  let u;

  beforeEach(() => {
    haken.effekte.length = 0;
    haken.refs.length = 0;
    haken.captureAufrufe.length = 0;
    u = domUmgebung();
    vi.stubGlobal("document", u.dokument);
    vi.stubGlobal("window", ereignisZiel());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("V4Dialog: role/aria-modal/aria-labelledby, inert, Initialfokus, Tab-Falle (inkl. außen), Escape capture & Rückgabe", () => {
    const html = renderToStaticMarkup(h(V4Dialog, { titel: "Probe", onSchliessen() {} }, h("button", null, "OK")));
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="p29-w10-id"');
    expect(html).toContain('id="p29-w10-id"');
    expect(html).toContain('tabindex="-1"');

    haken.effekte.length = 0;
    haken.captureAufrufe.length = 0;
    const felder = knoepfe(2, u.dokument);
    u.dialog.querySelectorAll = () => felder;
    u.dialog.contains = (x) => x === u.dialog || felder.includes(x);
    u.dialog.focus = () => { u.dokument.activeElement = u.dialog; };

    const onSchliessen = vi.fn();
    const baum = V4Dialog({ titel: "Probe", onSchliessen, children: null });
    baum.props.children.props.ref.current = u.dialog;
    const raeumer = haken.effekte.map((f) => f());

    expect(haken.captureAufrufe).toContainEqual({ art: "keydown", capture: true });
    expect(u.main.inert).toBe(true);
    expect(u.header.inert).toBe(true);
    expect(u.dokument.activeElement).toBe(felder[0]);

    // Shift+Tab am ersten -> letztes; Tab am letzten -> erstes
    const st = taste("Tab", { shiftKey: true });
    u.dokument.sende("keydown", st);
    expect(st.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(felder[1]);

    const t = taste("Tab");
    u.dokument.sende("keydown", t);
    expect(u.dokument.activeElement).toBe(felder[0]);

    // Fokus außerhalb wird eingefangen
    u.dokument.activeElement = u.ausloeser;
    const ta = taste("Tab");
    u.dokument.sende("keydown", ta);
    expect(ta.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(felder[0]);

    const esc = taste("Escape");
    u.dokument.sende("keydown", esc);
    expect(esc.stopPropagation).toHaveBeenCalledTimes(1);
    expect(onSchliessen).toHaveBeenCalledTimes(1);

    raeumer.forEach((f) => f && f());
    expect(u.main.inert).toBe(false);
    expect(u.folge).toEqual(["focus-nach-freigabe"]);
    expect(u.dokument.activeElement).toBe(u.ausloeser);
  });

  it("V4Dialog: überspringt versteckte, gesperrte und Zero-Rect-Elemente; Rückfallfokus beim Öffnen & Schließen (ersatzFokus)", () => {
    const mk = (tag, {
      hidden = false, inert = false, disabled = false, attrs = {},
      display = "block", visibility = "visible", checkVis = true,
      rect = { width: 80, height: 32 }, rects = null, focusFn = null,
    } = {}) => {
      const k = knotenNeu(tag, { inert, attrs, focusFn: focusFn || ((el) => { u.dokument.activeElement = el; }) });
      k.hidden = hidden;
      k.disabled = disabled;
      k.style = { display, visibility };
      k.checkVisibility = () => checkVis;
      k.getBoundingClientRect = () => rect;
      k.getClientRects = () => (rects !== null ? rects : (rect.width > 0 || rect.height > 0 ? [rect] : []));
      k.closest = (sel) => {
        let cur = k;
        while (cur) {
          if (sel.includes("fieldset[disabled]") && cur.tagName === "FIELDSET" && cur.disabled) return cur;
          if (sel.includes("[hidden]") && (cur.hidden || cur.hasAttribute("hidden"))) return cur;
          if (sel.includes("[inert]") && (cur.inert || cur.hasAttribute("inert"))) return cur;
          if (sel.includes('aria-hidden="true"') && cur.getAttribute("aria-hidden") === "true") return cur;
          cur = cur.parentElement;
        }
        return null;
      };
      return k;
    };

    vi.stubGlobal("getComputedStyle", (el) => ({ display: el.style?.display || "block", visibility: el.style?.visibility || "visible" }));

    const hiddenBtn = mk("button", { hidden: true });
    const inertBtn = mk("button", { inert: true });
    const disabledBtn = mk("button", { disabled: true });
    const ariaHiddenBtn = mk("button", { attrs: { "aria-hidden": "true" } });
    const displayNoneBtn = mk("button", { display: "none" });
    const visHiddenBtn = mk("button", { visibility: "hidden" });
    const checkVisFalseBtn = mk("button", { checkVis: false });
    const zeroRectBtn = mk("button", { rect: { width: 0, height: 0 }, rects: [{ width: 0, height: 0 }] });
    const emptyRectsBtn = mk("button", { rect: { width: 10, height: 10 }, rects: [] });
    const verstecktEltern = mk("div", { display: "none" });
    const kindImVersteckten = mk("button");
    verstecktEltern.append(kindImVersteckten);

    const fs = mk("fieldset", { disabled: true });
    const legend1 = mk("legend");
    const legendBtn = mk("button");
    const legend2 = mk("legend");
    const legend2Btn = mk("button");
    const fsBtn = mk("button");
    legend1.append(legendBtn);
    legend2.append(legend2Btn);
    fs.append(legend1, legend2, fsBtn);

    const refusedBtn = mk("button", { focusFn: () => { /* Fokus abgelehnt */ } });
    const sichtbar1 = legendBtn;
    const sichtbar2 = mk("button");
    const alle = [
      hiddenBtn, inertBtn, disabledBtn, ariaHiddenBtn, displayNoneBtn, visHiddenBtn,
      checkVisFalseBtn, zeroRectBtn, emptyRectsBtn, kindImVersteckten, fsBtn, legend2Btn,
      sichtbar1, sichtbar2,
    ];
    u.dialog.append(verstecktEltern, fs, hiddenBtn, inertBtn, disabledBtn, ariaHiddenBtn,
      displayNoneBtn, visHiddenBtn, checkVisFalseBtn, zeroRectBtn, emptyRectsBtn, refusedBtn, sichtbar2);
    u.dialog.querySelectorAll = () => alle;
    u.dialog.contains = (x) => x === u.dialog || alle.includes(x) || x === refusedBtn;
    u.dialog.focus = () => { u.dokument.activeElement = u.dialog; };

    // 1. Initialfokus überspringt ungültige Ziele -> landet auf erstem wirklich fokussierbarem Element (legendBtn)
    const baum = V4Dialog({ titel: "Probe", onSchliessen: vi.fn(), children: null });
    baum.props.children.props.ref.current = u.dialog;
    let raeumer = haken.effekte.map((f) => f());
    expect(u.dokument.activeElement).toBe(sichtbar1);

    // Tab und Shift+Tab kreisen nur zwischen sichtbar1 (legendBtn) und sichtbar2
    const t1 = taste("Tab");
    u.dokument.activeElement = sichtbar2;
    u.dokument.sende("keydown", t1);
    expect(t1.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(sichtbar1);

    const st1 = taste("Tab", { shiftKey: true });
    u.dokument.sende("keydown", st1);
    expect(st1.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(sichtbar2);

    // Schließen bei ersetztem Auslöser -> ersatzFokus fokussiert neues Element an derselben Stelle
    const ersatzKnopf = knotenNeu("button", { focusFn: (el) => { u.dokument.activeElement = el; } });
    u.ausloeser.isConnected = false;
    u.main.children[0] = ersatzKnopf;
    raeumer.forEach((f) => f && f());
    expect(u.main.inert).toBe(false);
    expect(u.dokument.activeElement).toBe(ersatzKnopf);

    // 2. Kein fokussierbares Element (nur versteckt/gesperrt/zero-rect/abgelehnt) -> Rückfall auf Dialog-Rahmen beim Öffnen,
    // und ersatzFokus auf das nächste offene Blatt beim Schließen wenn kein Auslöser vorhanden ist (document.body).
    haken.effekte.length = 0;
    const anderesBlatt = knotenNeu("div", {
      attrs: { "aria-modal": "true", tabindex: "-1" },
      focusFn: (el) => { u.dokument.activeElement = el; },
    });
    u.dokument.activeElement = u.dokument.body;
    u.dokument.querySelectorAll = (sel) => (sel.includes('aria-modal="true"') ? [anderesBlatt, u.dialog] : []);
    u.dialog.querySelectorAll = () => [hiddenBtn, inertBtn, disabledBtn, ariaHiddenBtn, displayNoneBtn, visHiddenBtn, zeroRectBtn, emptyRectsBtn];
    const baumLeer = V4Dialog({ titel: "Leer", onSchliessen: vi.fn(), children: null });
    baumLeer.props.children.props.ref.current = u.dialog;
    raeumer = haken.effekte.map((f) => f());
    expect(u.dokument.activeElement).toBe(u.dialog);

    const tLeer = taste("Tab");
    u.dokument.sende("keydown", tLeer);
    expect(tLeer.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(u.dialog);

    raeumer.forEach((f) => f && f());
    expect(u.dokument.activeElement).toBe(anderesBlatt);

    // 3. Lehnt das erste Ziel den Fokus ab, landet der Initialfokus auf dem nächsten gültigen Ziel (bzw. dem Dialog-Rahmen)
    // und die Tab-/Shift+Tab-Falle umbricht sauber über abgelehnte Randziele.
    haken.effekte.length = 0;
    u.dokument.activeElement = u.dokument.body;
    u.dialog.querySelectorAll = () => [refusedBtn, sichtbar1, sichtbar2];
    const baumFallback = V4Dialog({ titel: "Fallback", onSchliessen: vi.fn(), children: null });
    baumFallback.props.children.props.ref.current = u.dialog;
    raeumer = haken.effekte.map((f) => f());
    expect(u.dokument.activeElement).toBe(sichtbar1);
    const stWrapRefused = taste("Tab", { shiftKey: true });
    u.dokument.sende("keydown", stWrapRefused);
    expect(stWrapRefused.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(sichtbar2);
    raeumer.forEach((f) => f && f());

    haken.effekte.length = 0;
    u.dokument.activeElement = u.dokument.body;
    u.dialog.querySelectorAll = () => [sichtbar1, refusedBtn];
    const baumEndeRefused = V4Dialog({ titel: "EndeRefused", onSchliessen: vi.fn(), children: null });
    baumEndeRefused.props.children.props.ref.current = u.dialog;
    raeumer = haken.effekte.map((f) => f());
    expect(u.dokument.activeElement).toBe(sichtbar1);
    const stProbeEnd = taste("Tab", { shiftKey: true });
    u.dokument.sende("keydown", stProbeEnd);
    expect(stProbeEnd.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(sichtbar1);
    const tWrapEnd = taste("Tab");
    u.dokument.sende("keydown", tWrapEnd);
    expect(tWrapEnd.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(sichtbar1);
    raeumer.forEach((f) => f && f());

    haken.effekte.length = 0;
    u.dokument.activeElement = u.dokument.body;
    u.dialog.querySelectorAll = () => [refusedBtn];
    const baumAlleAbgelehnt = V4Dialog({ titel: "AlleAbgelehnt", onSchliessen: vi.fn(), children: null });
    baumAlleAbgelehnt.props.children.props.ref.current = u.dialog;
    raeumer = haken.effekte.map((f) => f());
    expect(u.dokument.activeElement).toBe(u.dialog);
    raeumer.forEach((f) => f && f());
  });

  it("RechtFenster: nutzt useDialogFokus (inert, Escape capture + stopPropagation, Tab-Falle, Rückgabe nach Freigabe)", () => {
    const html = renderToStaticMarkup(h(RechtFenster, { start: "impressum", onClose() {} }));
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="rechtfenster-titel"');
    expect(html).toContain('tabindex="-1"');

    haken.effekte.length = 0;
    haken.captureAufrufe.length = 0;
    const felder = knoepfe(2, u.dokument);
    u.dialog.querySelectorAll = () => felder;
    u.dialog.contains = (x) => x === u.dialog || felder.includes(x);
    u.dialog.focus = () => { u.dokument.activeElement = u.dialog; };

    const onClose = vi.fn();
    const baum = RechtFenster({ start: "impressum", onClose });
    baum.props.children.props.ref.current = u.dialog;
    const raeumer = haken.effekte.map((f) => f());

    expect(haken.captureAufrufe).toContainEqual({ art: "keydown", capture: true });
    expect(u.main.inert).toBe(true);
    expect(u.dokument.activeElement).toBe(u.dialog);

    const st = taste("Tab", { shiftKey: true });
    u.dokument.sende("keydown", st);
    expect(st.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(felder[1]);

    const t = taste("Tab");
    u.dokument.sende("keydown", t);
    expect(u.dokument.activeElement).toBe(felder[0]);

    const esc = taste("Escape");
    u.dokument.sende("keydown", esc);
    expect(esc.stopPropagation).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    raeumer.forEach((f) => f && f());
    expect(u.main.inert).toBe(false);
    expect(u.folge).toEqual(["focus-nach-freigabe"]);
    expect(u.dokument.activeElement).toBe(u.ausloeser);
  });

  it("Teilkonfliktfenster: inert, Escape capture + stopPropagation, Radiogruppen-Tab-Falle, Außenfokus & neuLaden-Zweig", () => {
    const zustand = {
      phase: "entscheiden",
      konflikte: [{ id: "k1", art: "zelle", feld: "abweichungen", k: "p1|2026-12-25", meins: "F", fremd: "S" }],
    };
    const m = { personen: [{ id: "p1", vorname: "Ada", nachname: "Test" }], dienstarten: [{ id: "F", name: "Früh" }, { id: "S", name: "Spät" }] };
    const html = renderToStaticMarkup(h(Teilkonfliktfenster, {
      zustand, m, onEntscheiden() {}, onSpaeter() {}, onSichern: () => true, onNeuLaden() {},
    }));
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="teilkonflikt-titel"');
    expect(html).toContain('aria-describedby="teilkonflikt-text"');
    expect(html).toContain('tabindex="-1"');

    haken.effekte.length = 0;
    haken.captureAufrufe.length = 0;
    const r1 = knotenNeu("input", { attrs: { type: "radio", name: "teilfrage-0" }, focusFn: (el) => { u.dokument.activeElement = el; } });
    const r2 = knotenNeu("input", { attrs: { type: "radio", name: "teilfrage-0" }, focusFn: (el) => { u.dokument.activeElement = el; } });
    const btn = knotenNeu("button", { focusFn: (el) => { u.dokument.activeElement = el; } });
    const felder = [r1, r2, btn];
    u.dialog.querySelectorAll = () => felder;
    u.dialog.contains = (x) => x === u.dialog || felder.includes(x);
    u.dialog.focus = () => { u.dokument.activeElement = u.dialog; };

    const onSpaeter = vi.fn();
    const baum = Teilkonfliktfenster({
      zustand, m, onEntscheiden() {}, onSpaeter, onSichern: () => true, onNeuLaden() {},
    });
    baum.props.children.props.ref.current = u.dialog;
    const raeumer = haken.effekte.map((f) => f());

    expect(haken.captureAufrufe).toContainEqual({ art: "keydown", capture: true });
    expect(u.main.inert).toBe(true);
    expect(u.dokument.activeElement).toBe(u.dialog);

    // Shift+Tab auf zweitem Radio derselben Gruppe gilt als Anfang -> springt ans Ende
    u.dokument.activeElement = r2;
    const stRadio = taste("Tab", { shiftKey: true });
    baum.props.onKeyDown(stRadio);
    expect(stRadio.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(btn);

    // Fokus außerhalb wird beim Tab wieder eingefangen
    u.dokument.activeElement = u.ausloeser;
    const ta = taste("Tab");
    baum.props.onKeyDown(ta);
    expect(ta.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(r1);

    const esc = taste("Escape");
    u.dokument.sende("keydown", esc);
    expect(esc.stopPropagation).toHaveBeenCalledTimes(1);
    expect(onSpaeter).toHaveBeenCalledTimes(1);

    raeumer.forEach((f) => f && f());
    expect(u.main.inert).toBe(false);
    expect(u.folge).toEqual(["focus-nach-freigabe"]);
    expect(u.dokument.activeElement).toBe(u.ausloeser);

    const neuHtml = renderToStaticMarkup(h(Teilkonfliktfenster, {
      zustand: { phase: "neuLaden", konflikte: [] }, m, onEntscheiden() {}, onSpaeter() {}, onSichern: () => true, onNeuLaden() {},
    }));
    expect(neuHtml).toContain('role="dialog"');
    expect(neuHtml).toContain('aria-modal="true"');
    expect(neuHtml).toContain('aria-labelledby="teilkonflikt-titel"');
  });
});

describe("P29-W10 Abgleich: rechtliches/datenschutz.md vs. website/build.py § 3 (nach P31-W09 synchronisiert)", () => {
  it("bestätigt Parität der Browserspeicher-Schlüssel und Google-Ads-Hinweise sowie die aktuelle Prüfsumme", async () => {
    const ds = await readFile(path.join(WURZEL, "rechtliches/datenschutz.md"), "utf8");
    const build = await readFile(path.join(WURZEL, "website/build.py"), "utf8");

    expect(RECHTSTEXT_STAND).toBe(`${RECHTSTEXT_REVISION}-${RECHTSTEXT_PRUEFSUMME}`);
    const { createHash } = await import("node:crypto");
    const { RECHTSTEXTE_ANGEZEIGT } = await import("../src/rechtstexte-anzeige.js");
    const h = createHash("sha256");
    for (const id of RECHTSTEXTE_ANGEZEIGT) {
      h.update(await readFile(path.join(WURZEL, "rechtliches", (id === "avv" ? "auftragsverarbeitung" : id) + ".md")));
    }
    const { RECHTSTEXT_BUILD_MANIFEST } = await import("../server/lib/rechtstext-build-manifest.mjs");
    const summe = h.digest("hex");
    expect(RECHTSTEXT_BUILD_MANIFEST.angezeigtSha256).toBe(summe);
    expect(RECHTSTEXT_PRUEFSUMME).toBe(summe.slice(0,8));

    // website/build.py § 3 nennt Google Ads (deaktiviert, opt-in) sowie die 4 Browserspeicher-Schlüssel.
    expect(build).toContain('<h2 id="cookies">3. Cookies, lokaler Speicher und optionale Erfolgsmessung</h2>');
    for (const schluessel of ["centric.thema", "centric_anfrage_quittung", "centric_ads_fired", "centric_consent_v1"]) {
      expect(build, schluessel).toContain(schluessel);
    }
    expect(build).toContain("googletagmanager.com/gtag/js");

    // P31-W09 hat rechtliches/datenschutz.md auf denselben Stand synchronisiert.
    expect(ds).toContain("## 3. Aufruf der Website und der Anwendung");
    for (const schluessel of ["centric.thema", "centric_anfrage_quittung", "centric_ads_fired", "centric_consent_v1", "googletagmanager.com"]) {
      expect(ds, schluessel).toContain(schluessel);
    }

    // K01–K04: öffentliche Datenschutzerklärung darf keine internen apiBudget-Kalkulationswerte leaken.
    const dsOeff = oeffentlicherRechtstext(ds, "datenschutz");
    expect(dsOeff).not.toContain("apiBudget");
    expect(dsOeff).not.toContain("8 / 20 / 35");
    expect(dsOeff).not.toContain("+4 €");
    expect(oeffentlicherRechtstext(dsOeff, "datenschutz")).toBe(dsOeff);
  });
});
