/* W42-SHEET-INERT-A11Y: Hintergrund-Inerting (inkl. Referenzzähler für verschachtelte
   Sheets, Respektierung eines bereits gesetzten inert-Zustands, Cleanup vor Fokusrückgabe),
   ARIA-Rollen und Fokusfalle/Escape-Stapel in Sheet (src/ui/leisten.jsx). */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const haken = vi.hoisted(() => ({ effekte: [], refs: [] }));
vi.mock("react", async (original) => ({
  ...(await original()),
  useRef: (wert) => { const r = { current: wert }; haken.refs.push(r); return r; },
  useState: (wert) => [wert, () => {}],
  useEffect: (f) => { haken.effekte.push(f); },
  useContext: () => null,
}));

const { Sheet, hintergrundInertSetzen, blattStapel } = await import("../src/ui/leisten.jsx");

/** Minimales DOM-Modell für Eltern/Kinder, Attribute, inert-Eigenschaft und Fokusreihenfolge. */
function knotenNeu(tag, { inert = false, attrs = {}, focusFn = null } = {}) {
  const attribute = new Map(Object.entries(attrs));
  if (inert) attribute.set("inert", "");
  const el = {
    tagName: tag.toUpperCase(),
    parentElement: null,
    children: [],
    isConnected: true,
    offsetParent: {},
    inert: Boolean(inert),
    hasAttribute: (name) => attribute.has(name),
    getAttribute: (name) => (attribute.has(name) ? attribute.get(name) : null),
    setAttribute: (name, val) => {
      attribute.set(name, String(val));
      if (name === "inert") el.inert = true;
    },
    removeAttribute: (name) => {
      attribute.delete(name);
      if (name === "inert") el.inert = false;
    },
    append(...kinder) {
      for (const k of kinder) {
        k.parentElement = el;
        el.children.push(k);
      }
      return el;
    },
    contains(ziel) {
      if (ziel === el) return true;
      return el.children.some((k) => k.contains(ziel));
    },
    querySelectorAll: () => [],
    focus() {
      if (focusFn) focusFn(el);
    },
  };
  return el;
}

function ereignisZiel() {
  const hoerer = new Map();
  return {
    addEventListener(art, fn) {
      if (!hoerer.has(art)) hoerer.set(art, new Set());
      hoerer.get(art).add(fn);
    },
    removeEventListener(art, fn) {
      hoerer.get(art)?.delete(fn);
    },
    dispatchEvent: () => true,
    sende(art, e) {
      for (const fn of [...(hoerer.get(art) || [])]) fn(e);
    },
  };
}

function domBaum() {
  const html = knotenNeu("html");
  const head = knotenNeu("head");
  const body = knotenNeu("body");
  const root = knotenNeu("div");
  const fremdRoot = knotenNeu("div");
  const kopf = knotenNeu("header");
  const seite = knotenNeu("aside", { inert: true });
  const main = knotenNeu("main");
  const ansicht = knotenNeu("div");
  const liste = knotenNeu("div");
  const select = knotenNeu("select");
  const back = knotenNeu("div");
  const blatt = knotenNeu("div");
  const toast = knotenNeu("div", { attrs: { "aria-live": "polite" } });
  const attrOnlyInert = knotenNeu("section", { attrs: { inert: "" } });

  liste.append(select);
  back.append(blatt);
  ansicht.append(liste, attrOnlyInert, back);
  main.append(ansicht);
  root.append(kopf, seite, main, toast);
  body.append(root, fremdRoot);
  html.append(head, body);

  return { html, head, body, root, fremdRoot, kopf, seite, main, ansicht, liste, select, back, blatt, toast, attrOnlyInert };
}

const istInert = (el) => Boolean(el.inert && el.hasAttribute("inert"));

describe("W42 Sheet Hintergrund-Inerting & A11y", () => {
  let dokument;
  let fenster;

  beforeEach(() => {
    blattStapel.length = 0;
    haken.effekte.length = 0;
    haken.refs.length = 0;
    const html = knotenNeu("html");
    const body = knotenNeu("body");
    html.append(body);
    dokument = {
      ...ereignisZiel(),
      documentElement: html,
      body,
      activeElement: body,
      contains: (x) => Boolean(x && x.isConnected),
      querySelectorAll: () => [],
    };
    fenster = ereignisZiel();
    vi.stubGlobal("document", dokument);
    vi.stubGlobal("window", fenster);
  });

  afterEach(() => {
    blattStapel.length = 0;
    vi.unstubAllGlobals();
  });

  it("setzt alle Geschwister entlang der Ahnenkette bis document.body inert, ohne sich selbst oder body/head zu sperren", () => {
    const b = domBaum();
    dokument.documentElement = b.html;
    dokument.body = b.body;

    const frei = hintergrundInertSetzen(b.blatt);

    // Hintergrund gesperrt
    expect(istInert(b.liste)).toBe(true);
    expect(istInert(b.kopf)).toBe(true);
    expect(istInert(b.toast)).toBe(true);
    expect(istInert(b.fremdRoot)).toBe(true);

    // Vorher bereits inert (Property und Attribut) bleibt inert
    expect(istInert(b.seite)).toBe(true);
    expect(b.attrOnlyInert.hasAttribute("inert")).toBe(true);

    // Pfad zum Sheet selbst sowie body/head/html bleiben unberührt
    expect(b.blatt.inert).toBe(false);
    expect(b.back.inert).toBe(false);
    expect(b.ansicht.inert).toBe(false);
    expect(b.main.inert).toBe(false);
    expect(b.root.inert).toBe(false);
    expect(b.body.inert).toBe(false);
    expect(b.head.inert).toBe(false);
    expect(b.html.inert).toBe(false);

    frei();

    // Wiederhergestellt — außer ursprünglich schon inert gesetzten Knoten
    expect(b.liste.inert).toBe(false);
    expect(b.liste.hasAttribute("inert")).toBe(false);
    expect(b.kopf.inert).toBe(false);
    expect(b.toast.inert).toBe(false);
    expect(b.fremdRoot.inert).toBe(false);

    expect(b.seite.inert).toBe(true);
    expect(b.seite.hasAttribute("inert")).toBe(true);
    expect(b.attrOnlyInert.hasAttribute("inert")).toBe(true);
  });

  it("Referenzzähler: verschachtelte Sheets halten den Hintergrund inert bis das letzte schließt (LIFO und außer der Reihe)", () => {
    const b = domBaum();
    dokument.body = b.body;

    // Zweites Sheet innerhalb des ersten Blattes
    const blattInhalt = knotenNeu("div");
    const back2 = knotenNeu("div");
    const blatt2 = knotenNeu("div");
    back2.append(blatt2);
    b.blatt.append(blattInhalt, back2);

    const frei1 = hintergrundInertSetzen(b.blatt);
    expect(istInert(b.liste)).toBe(true);
    expect(blattInhalt.inert).toBe(false);

    const frei2 = hintergrundInertSetzen(blatt2);
    expect(istInert(b.liste)).toBe(true);
    expect(istInert(blattInhalt)).toBe(true);
    expect(blatt2.inert).toBe(false);
    expect(b.blatt.inert).toBe(false);

    // Erstes (inneres) Cleanup: blattInhalt frei, gemeinsamer Hintergrund bleibt inert!
    frei2();
    // Zweites Mal aufrufen darf den Zähler von frei1 nicht doppelt verringern (Idempotenz)
    frei2();
    expect(blattInhalt.inert).toBe(false);
    expect(istInert(b.liste)).toBe(true);
    expect(istInert(b.kopf)).toBe(true);

    frei1();
    expect(b.liste.inert).toBe(false);
    expect(b.kopf.inert).toBe(false);

    // Geschwister-Sheets, Schließen außer der Reihe (erst A, dann B)
    const backB = knotenNeu("div");
    const blattB = knotenNeu("div");
    backB.append(blattB);
    b.ansicht.append(backB);

    const freiA = hintergrundInertSetzen(b.blatt);
    const freiB = hintergrundInertSetzen(blattB);
    expect(istInert(b.back)).toBe(true);
    expect(istInert(b.liste)).toBe(true);
    expect(blattB.inert).toBe(false);

    freiA();
    expect(istInert(b.liste)).toBe(true);
    expect(istInert(b.kopf)).toBe(true);

    freiB();
    expect(b.liste.inert).toBe(false);
    expect(b.kopf.inert).toBe(false);
    expect(b.back.inert).toBe(false);
  });

  it("ohne Dokument, null-Knoten oder abgetrenntes Element ist hintergrundInertSetzen ein sicherer No-op", () => {
    expect(() => hintergrundInertSetzen(null)()).not.toThrow();
    const lose = knotenNeu("div");
    expect(() => hintergrundInertSetzen(lose)()).not.toThrow();
    vi.unstubAllGlobals();
    expect(() => hintergrundInertSetzen(lose)()).not.toThrow();
  });

  it("Sheet SSR liefert role=dialog, aria-modal=true und aria-label", () => {
    const html = renderToStaticMarkup(h(Sheet, { open: true, onClose() {}, titel: "Neuen Mandanten einrichten" }, h("p", null, "Inhalt")));
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-label="Neuen Mandanten einrichten"');
    expect(html).toContain('tabindex="-1"');
  });

  it("Sheet stellt inert beim Schließen VOR der Fokusrückgabe an den Auslöser wieder her", () => {
    const b = domBaum();
    dokument.body = b.body;

    const ereignisfolge = [];
    const ausloeser = knotenNeu("button", {
      focusFn: (el) => {
        // Browser ignoriert focus(), wenn das Element oder ein Ahne inert ist
        ereignisfolge.push(b.liste.inert || b.kopf.inert ? "focus-waehrend-inert" : "focus-nach-freigabe");
        dokument.activeElement = el;
      },
    });
    b.liste.append(ausloeser);
    dokument.activeElement = ausloeser;

    const onClose = vi.fn();
    const baum = Sheet({ open: true, onClose, titel: "Probe", children: null });
    const rahmen = baum.props.children[0].props.children;
    const knopf1 = knotenNeu("button", { focusFn: (el) => { dokument.activeElement = el; } });
    const knopf2 = knotenNeu("button", { focusFn: (el) => { dokument.activeElement = el; } });
    const blattEcht = {
      ...b.blatt,
      ...ereignisZiel(),
      querySelectorAll: () => [knopf1, knopf2],
      contains: (x) => x === blattEcht || x === knopf1 || x === knopf2,
    };
    b.back.children = [blattEcht];
    blattEcht.parentElement = b.back;
    rahmen.ref.current = blattEcht;

    const raeumer = haken.effekte.map((f) => f());
    expect(istInert(b.liste)).toBe(true);
    expect(istInert(b.kopf)).toBe(true);
    expect(b.seite.inert).toBe(true);
    expect(dokument.activeElement).toBe(knopf1);

    // Fokusfalle: Tab auf letztem Element springt auf erstes; Shift+Tab auf erstem springt auf letztes
    dokument.activeElement = knopf2;
    const tabVor = { key: "Tab", shiftKey: false, preventDefault: vi.fn(), stopPropagation: vi.fn() };
    blattEcht.sende("keydown", tabVor);
    expect(tabVor.preventDefault).toHaveBeenCalledTimes(1);
    expect(dokument.activeElement).toBe(knopf1);

    const tabZurueck = { key: "Tab", shiftKey: true, preventDefault: vi.fn(), stopPropagation: vi.fn() };
    blattEcht.sende("keydown", tabZurueck);
    expect(tabZurueck.preventDefault).toHaveBeenCalledTimes(1);
    expect(dokument.activeElement).toBe(knopf2);

    // Escape schließt nur das oberste Blatt
    const esc = { key: "Escape", stopPropagation: vi.fn(), preventDefault: vi.fn() };
    blattEcht.sende("keydown", esc);
    expect(esc.stopPropagation).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Unmount/Close räumt inert VOR focus() auf
    raeumer.forEach((f) => f && f());
    expect(b.liste.inert).toBe(false);
    expect(b.kopf.inert).toBe(false);
    expect(b.seite.inert).toBe(true);
    expect(ereignisfolge).toEqual(["focus-nach-freigabe"]);
    expect(dokument.activeElement).toBe(ausloeser);
  });
});
