/* ==========================================================================
   W30-W13 — Regressionstests Mobile, Touch-Ziele & Fokus-Rückgabe (WCAG 2.4.3 / 2.5.5)
   1. ersatzFokus (src/ui/dialogfokus.js, FB7-20): fällt nach Schließen eines
      Dialogs ohne Auslöser/Nachbardialog (z. B. async 409 Konfliktfenster nach
      blur() -> document.body) sauber auf <main tabindex="-1"> zurück statt auf
      document.body zu stranden. Minimal-Stubs ohne querySelector bleiben sicher.
   2. Teilkonfliktfenster (src/ansichten/teilkonflikt.jsx): merkt sich die Stelle
      des Auslösers und ruft ersatzFokus bei fehlendem/ersetztem Auslöser oder
      document.body auf.
   3. Einstieg / Anmeldung (src/main.jsx): Touch-Ziele für „Zweiten Faktor
      einrichten oder verwalten“ sowie „Zurück“-Knöpfe >= 44 px hoch.
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const haken = vi.hoisted(() => ({ effekte: [], refs: [] }));
vi.mock("react", async (original) => ({
  ...(await original()),
  useRef: (wert) => { const r = { current: wert }; haken.refs.push(r); return r; },
  useState: (wert) => [wert, () => {}],
  useEffect: (f) => { haken.effekte.push(f); },
}));

const { ersatzFokus } = await import("../src/ui/dialogfokus.js");
const { Teilkonfliktfenster } = await import("../src/ansichten/teilkonflikt.jsx");

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");

function knoten(tag, { inert = false, attrs = {}, focusFn = null } = {}) {
  const attribute = new Map(Object.entries(attrs));
  if (inert) attribute.set("inert", "");
  const el = {
    tagName: tag.toUpperCase(),
    parentElement: null,
    children: [],
    isConnected: true,
    inert: Boolean(inert),
    hasAttribute: (k) => attribute.has(k),
    getAttribute: (k) => (attribute.has(k) ? attribute.get(k) : null),
    setAttribute: (k, v) => { attribute.set(k, String(v)); if (k === "inert") el.inert = true; },
    removeAttribute: (k) => { attribute.delete(k); if (k === "inert") el.inert = false; },
    closest: (sel) => (sel === "[inert]" && el.inert ? el : null),
    contains: (ziel) => ziel === el || el.children.some((c) => c.contains(ziel)),
    focus() { if (focusFn) focusFn(el); },
  };
  return el;
}

describe("W30-W13: ersatzFokus FB7-20 Hauptbereich-Rückfall", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it("fällt auf <main tabindex='-1'> zurück, wenn Auslöser body/fort und kein anderes Modal offen ist", () => {
    const body = knoten("body");
    const main = knoten("main", { attrs: { id: "inhalt", tabindex: "-1" }, focusFn: (el) => { doc.activeElement = el; } });
    const modal = knoten("div");
    const doc = {
      body,
      activeElement: body,
      querySelectorAll: () => [],
      querySelector: (sel) => (sel.includes("main") ? main : null),
    };
    vi.stubGlobal("document", doc);

    ersatzFokus(null, modal);
    expect(doc.activeElement).toBe(main);
  });

  it("überspringt einen <main>-Kandidaten, der inert ist oder im schließenden Modal liegt", () => {
    const body = knoten("body");
    const inertMain = knoten("main", { inert: true, attrs: { tabindex: "-1" }, focusFn: (el) => { doc.activeElement = el; } });
    const doc = {
      body,
      activeElement: body,
      querySelectorAll: () => [],
      querySelector: () => inertMain,
    };
    vi.stubGlobal("document", doc);

    ersatzFokus(null, null);
    expect(doc.activeElement).toBe(body);
  });

  it("wirft nicht, wenn ein DOM-Stub kein querySelector bereitstellt", () => {
    const body = knoten("body");
    const doc = { body, activeElement: body, querySelectorAll: () => [] };
    vi.stubGlobal("document", doc);

    expect(() => ersatzFokus(null, null)).not.toThrow();
    expect(doc.activeElement).toBe(body);
  });
});

describe("W30-W13: Teilkonfliktfenster nutzt ersatzFokus bei fehlendem Auslöser", () => {
  beforeEach(() => {
    haken.effekte.length = 0;
    haken.refs.length = 0;
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("fokussiert beim Schließen nach body-Fokus <main tabindex='-1'> statt document.body", () => {
    const body = knoten("body");
    const main = knoten("main", { attrs: { id: "inhalt", tabindex: "-1" }, focusFn: (el) => { doc.activeElement = el; } });
    const dialog = knoten("div", { focusFn: (el) => { doc.activeElement = el; } });
    const root = knoten("div");
    main.parentElement = root;
    dialog.parentElement = root;
    root.children.push(main, dialog);
    root.parentElement = body;
    body.children.push(root);

    const doc = {
      body,
      activeElement: body,
      contains: (x) => Boolean(x && x.isConnected),
      addEventListener: () => {},
      removeEventListener: () => {},
      querySelectorAll: () => [],
      querySelector: (sel) => (sel.includes("main") ? main : null),
    };
    vi.stubGlobal("document", doc);

    const baum = Teilkonfliktfenster({
      zustand: { phase: "neuLaden", konflikte: [], ausstehendBeiNeuLaden: {} },
      m: {},
      onEntscheiden: () => {},
      onSpaeter: () => {},
      onSichern: () => false,
      onNeuLaden: () => {},
    });
    const rahmenKnoten = baum.props.children;
    rahmenKnoten.props.ref.current = dialog;

    const cleanups = haken.effekte.map((f) => f()).filter(Boolean);
    expect(main.inert).toBe(true);
    expect(doc.activeElement).toBe(dialog);

    cleanups.forEach((f) => f());
    expect(main.inert).toBe(false);
    expect(doc.activeElement).toBe(main);
  });
});

describe("W30-W13: Touch-Ziele >= 44 px auf der Einstiegs-/Anmeldeseite (SURGE-W45)", () => {
  it("erzwingt min-height var(--v4-ziel) für unklassierte Knöpfe und Checkbox-Labels unter Touch/<=1024 px", () => {
    const src = lies("src/main.jsx");
    expect(src).toContain("@media (pointer: coarse), (max-width: 1024px)");
    expect(src).toContain("html[data-v4-aktiv] .c15-hintergrund button:not([class])");
    expect(src).toContain('html[data-v4-aktiv] .c15-hintergrund label:has(input[type="checkbox"])');
    expect(src).toContain("min-height:var(--v4-ziel) !important;");
  });
});
