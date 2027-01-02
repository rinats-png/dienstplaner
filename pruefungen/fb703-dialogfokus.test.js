/* ==========================================================================
   FB7-03 (WCAG 2.1.2 / 2.4.3): Die 3 modalen Dialoge Konfliktfenster,
   DemoTextFenster und DruckModal nutzen denselben zentralen Fokus-Helfer
   useDialogFokus (inkl. hintergrundInertSetzen aus src/ui/dialogfokus.js,
   re-exportiert aus src/ui/leisten.jsx).

   Geprüft wird Verhalten (DOM-Nachbau + React-Hook-Ablauf) und SSR-Markup:
   - role="dialog", aria-modal="true", zugänglicher Name, tabIndex=-1
   - Initialfokus hinein (DruckModal: Schließen-Knopf), Tab/Shift+Tab-Falle
   - Escape schließt mit stopPropagation (Capture-Phase zuoberst=true)
   - Hintergrund entlang der Ahnenkette bis document.body inert (verschachtelt
     referenzgezählt, ursprüngliches inert erhalten)
   - Freigabe von inert STRIKT VOR der Fokusrückgabe auf den Auslöser
   - Konfliktfenster mit nachUebernahme: nurKnopf aktiv, keine Doppel-Sperre
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

const haken = vi.hoisted(() => ({ effekte: [], refs: [], captureAufrufe: [] }));
vi.mock("react", async (original) => ({
  ...(await original()),
  useRef: (wert) => { const r = { current: wert }; haken.refs.push(r); return r; },
  useState: (wert) => [wert, () => {}],
  useEffect: (f) => { haken.effekte.push(f); },
  useContext: () => null,
  useId: () => "id-test",
}));

const { useDialogFokus, hintergrundInertSetzen } = await import("../src/ui/dialogfokus.js");
const { hintergrundInertSetzen: inertAusLeisten, blattStapel } = await import("../src/ui/leisten.jsx");
const { Konfliktfenster } = await import("../src/ansichten/speicherlage.jsx");
const { DemoTextFenster } = await import("../src/komponenten/demo-registrierung.jsx");
const { DruckModal } = await import("../src/ansichten/betreibergrosskunden.jsx");

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

function knotenNeu(tag, { inert = false, attrs = {}, focusFn = null, querySelectorAll = () => [], querySelector = () => null } = {}) {
  const attribute = new Map(Object.entries(attrs));
  if (inert) attribute.set("inert", "");
  const el = {
    tagName: tag.toUpperCase(),
    parentElement: null,
    children: [],
    isConnected: true,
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
    querySelectorAll,
    querySelector,
    focus() {
      if (focusFn) focusFn(el);
    },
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
    dispatchEvent: () => true,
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

const istInert = (el) => Boolean(el.inert && el.hasAttribute("inert"));

function umgebungBauen() {
  const body = knotenNeu("body");
  const root = knotenNeu("div");
  const header = knotenNeu("header");
  const altInert = knotenNeu("aside", { inert: true });
  const bereich = knotenNeu("main");
  const ausloeserFolge = [];
  const ausloeser = knotenNeu("button", {
    focusFn: (el) => {
      ausloeserFolge.push(bereich.inert || header.inert ? "focus-waehrend-inert" : "focus-nach-freigabe");
      dokument.activeElement = el;
    },
  });
  const overlay = knotenNeu("div");
  const dialog = knotenNeu("div");
  bereich.append(ausloeser);
  overlay.append(dialog);
  root.append(header, altInert, bereich, overlay);
  body.append(root);

  const dokument = {
    ...ereignisZiel(true),
    body,
    activeElement: ausloeser,
    contains: (x) => Boolean(x && x.isConnected),
    querySelectorAll: () => [],
  };
  return { body, root, header, altInert, bereich, ausloeser, ausloeserFolge, overlay, dialog, dokument };
}

function fokussierbareKnöpfe(anzahl, dokument) {
  return Array.from({ length: anzahl }, () => knotenNeu("button", {
    focusFn: (el) => { dokument.activeElement = el; },
  }));
}

describe("FB7-03: Zentraler Fokus-Helfer & 3 modale Dialoge", () => {
  let u;

  beforeEach(() => {
    blattStapel.length = 0;
    haken.effekte.length = 0;
    haken.refs.length = 0;
    haken.captureAufrufe.length = 0;
    u = umgebungBauen();
    vi.stubGlobal("document", u.dokument);
    vi.stubGlobal("window", ereignisZiel());
  });

  afterEach(() => {
    blattStapel.length = 0;
    vi.unstubAllGlobals();
  });

  it("hintergrundInertSetzen stammt zentral aus dialogfokus.js und wird aus leisten.jsx re-exportiert", () => {
    expect(inertAusLeisten).toBe(hintergrundInertSetzen);
  });

  it("useDialogFokus hält Hintergrund bei verschachtelten Dialogen inert bis der letzte schließt und gibt inert vor Fokusrückgabe frei", () => {
    const innerOverlay = knotenNeu("div");
    const innerDialog = knotenNeu("div");
    const innerInhalt = knotenNeu("div");
    innerOverlay.append(innerDialog);
    u.dialog.append(innerInhalt, innerOverlay);

    const kA = fokussierbareKnöpfe(2, u.dokument);
    const kB = fokussierbareKnöpfe(1, u.dokument);
    u.dialog.querySelectorAll = () => kA;
    u.dialog.focus = () => { u.dokument.activeElement = u.dialog; };
    innerDialog.querySelectorAll = () => kB;
    innerDialog.focus = () => { u.dokument.activeElement = innerDialog; };

    const zuA = vi.fn();
    const zuB = vi.fn();
    haken.effekte.length = 0;
    useDialogFokus({ current: u.dialog }, true, zuA, false);
    const cleanupA = haken.effekte.pop()();

    expect(istInert(u.header)).toBe(true);
    expect(istInert(u.bereich)).toBe(true);
    expect(istInert(u.altInert)).toBe(true);
    expect(u.dialog.inert).toBe(false);
    expect(u.dokument.activeElement).toBe(u.dialog);

    // Fokus wechselt vor Öffnen des inneren Dialogs auf kA[0]
    u.dokument.activeElement = kA[0];
    haken.effekte.length = 0;
    useDialogFokus({ current: innerDialog }, true, zuB, true);
    const cleanupB = haken.effekte.pop()();

    expect(istInert(innerInhalt)).toBe(true);
    expect(istInert(u.bereich)).toBe(true);
    expect(innerDialog.inert).toBe(false);

    // Escape in Capture-Phase schließt nur den oberen Dialog (zuB)
    const esc = taste("Escape");
    u.dokument.sende("keydown", esc);
    expect(esc.stopPropagation).toHaveBeenCalledTimes(1);
    expect(zuB).toHaveBeenCalledTimes(1);
    expect(zuA).not.toHaveBeenCalled();

    // Innerer Dialog schließt: innerInhalt frei, Seitenhintergrund bleibt inert!
    cleanupB();
    expect(innerInhalt.inert).toBe(false);
    expect(istInert(u.bereich)).toBe(true);
    expect(istInert(u.header)).toBe(true);
    expect(u.dokument.activeElement).toBe(kA[0]);

    // Äußerer Dialog schließt: inert wird vor focus() auf den Auslöser entfernt
    cleanupA();
    expect(u.bereich.inert).toBe(false);
    expect(u.header.inert).toBe(false);
    expect(u.altInert.inert).toBe(true);
    expect(u.ausloeserFolge).toEqual(["focus-nach-freigabe"]);
    expect(u.dokument.activeElement).toBe(u.ausloeser);
  });

  it("useDialogFokus fängt Tab auch bei leerem Dialog oder Fokus außerhalb", () => {
    const leer = knotenNeu("div", { focusFn: (el) => { u.dokument.activeElement = el; } });
    u.overlay.children = [leer];
    leer.parentElement = u.overlay;

    haken.effekte.length = 0;
    useDialogFokus({ current: leer }, true, vi.fn(), true);
    const cleanup = haken.effekte.pop()();
    const tabLeer = taste("Tab");
    u.dokument.sende("keydown", tabLeer);
    expect(tabLeer.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(leer);
    cleanup();

    const knoepfe = fokussierbareKnöpfe(2, u.dokument);
    u.dialog.querySelectorAll = () => knoepfe;
    u.dialog.contains = (x) => x === u.dialog || knoepfe.includes(x);
    u.dialog.focus = () => { u.dokument.activeElement = u.dialog; };

    haken.effekte.length = 0;
    useDialogFokus({ current: u.dialog }, true, vi.fn(), true);
    const cleanup2 = haken.effekte.pop()();

    // Fokus außerhalb wird beim Tab zurückgeholt
    u.dokument.activeElement = u.ausloeser;
    const tabAussen = taste("Tab", { shiftKey: true });
    u.dokument.sende("keydown", tabAussen);
    expect(tabAussen.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(knoepfe[1]);

    // Tab am letzten springt auf erstes, Shift+Tab am ersten auf letztes
    const tabVor = taste("Tab");
    u.dokument.sende("keydown", tabVor);
    expect(u.dokument.activeElement).toBe(knoepfe[0]);
    const tabZurueck = taste("Tab", { shiftKey: true });
    u.dokument.sende("keydown", tabZurueck);
    expect(u.dokument.activeElement).toBe(knoepfe[1]);
    cleanup2();
  });

  it("1) Konfliktfenster: ARIA, Tab-Fokusfalle, Escape (zuoberst), inert und Fokusrückkehr vor inert-Aufhebung", () => {
    const html = renderToStaticMarkup(h(Konfliktfenster, {
      lage: { monate: ["2026-11"], durch: "Ada Test", ohneUebernehmen: true },
      onSchliessen() {},
      onUebernehmen() {},
      melde() {},
    }));
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-label="Gleichzeitig bearbeitet"');
    expect(html).toContain('tabindex="-1"');

    haken.effekte.length = 0;
    haken.captureAufrufe.length = 0;
    const knoepfe = fokussierbareKnöpfe(3, u.dokument);
    u.dialog.querySelectorAll = () => knoepfe;
    u.dialog.contains = (x) => x === u.dialog || knoepfe.includes(x);
    u.dialog.focus = () => { u.dokument.activeElement = u.dialog; };

    const onSchliessen = vi.fn();
    const baum = Konfliktfenster({
      lage: { monate: ["2026-11"], durch: "Ada Test", ohneUebernehmen: true },
      onSchliessen,
      onUebernehmen() {},
      melde() {},
    });
    const dialogKnoten = Array.isArray(baum.props.children) ? baum.props.children[0] : baum.props.children;
    dialogKnoten.ref.current = u.dialog;

    const raeumer = haken.effekte.map((f) => f());
    expect(haken.captureAufrufe).toContainEqual({ art: "keydown", capture: true });
    expect(istInert(u.bereich)).toBe(true);
    expect(istInert(u.header)).toBe(true);
    expect(u.dokument.activeElement).toBe(u.dialog);

    // Shift+Tab vom Container springt auf letztes Bedienelement
    const shiftTab = taste("Tab", { shiftKey: true });
    u.dokument.sende("keydown", shiftTab);
    expect(shiftTab.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(knoepfe[2]);

    // Tab am letzten Bedienelement springt auf erstes
    const tab = taste("Tab");
    u.dokument.sende("keydown", tab);
    expect(tab.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(knoepfe[0]);

    const esc = taste("Escape");
    u.dokument.sende("keydown", esc);
    expect(esc.stopPropagation).toHaveBeenCalledTimes(1);
    expect(onSchliessen).toHaveBeenCalledTimes(1);

    raeumer.forEach((f) => f && f());
    expect(u.bereich.inert).toBe(false);
    expect(u.ausloeserFolge).toEqual(["focus-nach-freigabe"]);
    expect(u.dokument.activeElement).toBe(u.ausloeser);
  });

  it("1b) Konfliktfenster mit nachUebernahme: useDialogFokus bleibt aus, UebernahmeRest nutzt Sheet mit nurKnopf", () => {
    const onSchliessen = vi.fn();
    const baum = Konfliktfenster({
      lage: { nachUebernahme: { liste: [], meiner: {} } },
      onSchliessen,
      onUebernehmen() {},
      melde() {},
    });
    const raeumer = haken.effekte.map((f) => f());
    expect(u.bereich.inert).toBe(false);
    expect(haken.captureAufrufe).toEqual([]);
    const gerendert = baum.type(baum.props);
    const blatt = gerendert && gerendert.props && gerendert.props.nurKnopf === undefined ? gerendert.props.children : gerendert;
    expect(blatt.props.nurKnopf).toBe(true);
    u.dokument.sende("keydown", taste("Escape"));
    expect(onSchliessen).not.toHaveBeenCalled();
    raeumer.forEach((f) => f && f());
  });

  it("2) DemoTextFenster: ARIA, Tab-Fokusfalle, Escape (zuoberst), inert und Fokusrückkehr vor inert-Aufhebung", () => {
    const html = renderToStaticMarkup(h(DemoTextFenster, { onClose() {} }));
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-label="Vorläufige Demotexte"');
    expect(html).toContain('tabindex="-1"');

    haken.effekte.length = 0;
    haken.captureAufrufe.length = 0;
    const knoepfe = fokussierbareKnöpfe(3, u.dokument);
    u.dialog.querySelectorAll = () => knoepfe;
    u.dialog.contains = (x) => x === u.dialog || knoepfe.includes(x);
    u.dialog.focus = () => { u.dokument.activeElement = u.dialog; };

    const onClose = vi.fn();
    const baum = DemoTextFenster({ onClose });
    baum.props.children.ref.current = u.dialog;

    const raeumer = haken.effekte.map((f) => f());
    expect(haken.captureAufrufe).toContainEqual({ art: "keydown", capture: true });
    expect(istInert(u.bereich)).toBe(true);
    expect(istInert(u.header)).toBe(true);
    expect(u.dokument.activeElement).toBe(u.dialog);

    u.dokument.activeElement = knoepfe[2];
    const tab = taste("Tab");
    u.dokument.sende("keydown", tab);
    expect(tab.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(knoepfe[0]);

    const shiftTab = taste("Tab", { shiftKey: true });
    u.dokument.sende("keydown", shiftTab);
    expect(shiftTab.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(knoepfe[2]);

    const esc = taste("Escape");
    u.dokument.sende("keydown", esc);
    expect(esc.stopPropagation).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    raeumer.forEach((f) => f && f());
    expect(u.bereich.inert).toBe(false);
    expect(u.ausloeserFolge).toEqual(["focus-nach-freigabe"]);
    expect(u.dokument.activeElement).toBe(u.ausloeser);
  });

  it("3) DruckModal: ARIA, Initialfokus auf Schließen, Tab-Fokusfalle, Escape (zuoberst), inert und Fokusrückkehr", () => {
    const html = renderToStaticMarkup(h(DruckModal, { titel: "Angebot 1", html: "<p>Test</p>", onSchliessen() {} }));
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-labelledby="id-test"');
    expect(html).toContain('id="id-test"');
    expect(html).toContain('tabindex="-1"');

    haken.effekte.length = 0;
    haken.captureAufrufe.length = 0;
    const knoepfe = fokussierbareKnöpfe(3, u.dokument);
    u.dialog.querySelectorAll = () => knoepfe;
    u.dialog.querySelector = (sel) => (sel === 'button[data-modal-schliessen="1"]' ? knoepfe[2] : null);
    u.dialog.contains = (x) => x === u.dialog || knoepfe.includes(x);
    u.dialog.focus = () => { u.dokument.activeElement = u.dialog; };

    const onSchliessen = vi.fn();
    const baum = DruckModal({ titel: "Angebot 1", html: "<p>Test</p>", onSchliessen });
    baum.ref.current = u.dialog;

    const raeumer = haken.effekte.map((f) => f());
    expect(haken.captureAufrufe).toContainEqual({ art: "keydown", capture: true });
    expect(istInert(u.bereich)).toBe(true);
    expect(istInert(u.header)).toBe(true);
    expect(u.dokument.activeElement).toBe(knoepfe[2]);

    // Tab am letzten Knopf („Schließen“) springt auf ersten („HTML laden“)
    const tab = taste("Tab");
    u.dokument.sende("keydown", tab);
    expect(tab.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(knoepfe[0]);

    const shiftTab = taste("Tab", { shiftKey: true });
    u.dokument.sende("keydown", shiftTab);
    expect(shiftTab.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(knoepfe[2]);

    const esc = taste("Escape");
    u.dokument.sende("keydown", esc);
    expect(esc.stopPropagation).toHaveBeenCalledTimes(1);
    expect(onSchliessen).toHaveBeenCalledTimes(1);

    raeumer.forEach((f) => f && f());
    expect(u.bereich.inert).toBe(false);
    expect(u.ausloeserFolge).toEqual(["focus-nach-freigabe"]);
    expect(u.dokument.activeElement).toBe(u.ausloeser);
  });

  it("Quelltext-Wächter: keiner der 3 Dialoge registriert noch einen eigenen window-Escape-Listener", () => {
    for (const datei of [
      "src/ansichten/speicherlage.jsx",
      "src/komponenten/demo-registrierung.jsx",
      "src/ansichten/betreibergrosskunden.jsx",
    ]) {
      const q = lies(datei);
      expect(q, datei).toContain("useDialogFokus(");
      expect(q, datei).not.toMatch(/window\.addEventListener\("keydown"/);
    }
  });
});
