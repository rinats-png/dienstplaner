/* ==========================================================================
   FB7-04 (WCAG 2.1.2 / 2.4.3): Kommandoleiste (Schnellsuche) und MBlatt
   setzen beim Öffnen den Hintergrund über hintergrundInertSetzen inert,
   halten die Tab-/Escape-Fokusfalle aktiv und geben inert beim Schließen
   oder Unmount strikt VOR der Fokusrückgabe frei.
   - src/ansichten/kommandoleiste.jsx: direkt via hintergrundInertSetzen(dialogRef.current)
   - src/ansichten/mobil.jsx (MBlatt): zentral via useDialogFokus (seit FB7-03)
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const haken = vi.hoisted(() => ({ effekte: [], refs: [] }));
vi.mock("react", async (original) => ({
  ...(await original()),
  useRef: (wert) => { const r = { current: wert }; haken.refs.push(r); return r; },
  useState: (wert) => [typeof wert === "function" ? wert() : wert, () => {}],
  useEffect: (f) => { haken.effekte.push(f); },
  useMemo: (f) => f(),
  useContext: () => null,
}));

const { Kommandoleiste } = await import("../src/ansichten/kommandoleiste.jsx");
const { MBlatt } = await import("../src/ansichten/mobil.jsx");
const { VerwerfFrage } = await import("../src/ansichten/fenster.jsx");
const { hintergrundInertSetzen } = await import("../src/ui/dialogfokus.js");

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

function ereignisZiel() {
  const hoerer = new Map();
  return {
    addEventListener(art, fn, capture = false) {
      if (!hoerer.has(art)) hoerer.set(art, []);
      hoerer.get(art).push({ fn, capture: Boolean(capture) });
    },
    removeEventListener(art, fn, capture = false) {
      const liste = hoerer.get(art);
      if (!liste) return;
      const i = liste.findIndex((x) => x.fn === fn && x.capture === Boolean(capture));
      if (i >= 0) liste.splice(i, 1);
    },
    hoererAnzahl: (art) => (hoerer.get(art) || []).length,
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
  const main = knotenNeu("main");
  const tabbar = knotenNeu("nav");
  const ausloeserFolge = [];
  const ausloeser = knotenNeu("button", {
    focusFn: (el) => {
      ausloeserFolge.push(main.inert || header.inert || tabbar.inert ? "focus-waehrend-inert" : "focus-nach-freigabe");
      dokument.activeElement = el;
    },
  });
  const dialogRahmen = knotenNeu("div");
  const dialogBlatt = knotenNeu("div");
  const input = knotenNeu("input", { focusFn: (el) => { dokument.activeElement = el; } });
  main.append(ausloeser);
  dialogBlatt.append(input);
  dialogRahmen.append(dialogBlatt);
  root.append(header, altInert, main, tabbar, dialogRahmen);
  body.append(root);

  const dokument = {
    ...ereignisZiel(),
    body,
    activeElement: ausloeser,
    contains: (x) => Boolean(x && x.isConnected),
    querySelectorAll: () => [],
  };
  return { body, root, header, altInert, main, tabbar, ausloeser, ausloeserFolge, dialogRahmen, dialogBlatt, input, dokument };
}

const SITZ_KMD = {
  rolle: "leitung",
  mandant: { id: "m1", personen: [], einheiten: [{ id: "e1", name: "Team" }], dienstarten: [], einstellungen: {} },
  person: { id: "p1", rolle: "leitung", bereich: "ALLE", kontrastmodus: false },
};

describe("FB7-04: Hintergrund-Inerting in Kommandoleiste und MBlatt", () => {
  let u;

  beforeEach(() => {
    haken.effekte.length = 0;
    haken.refs.length = 0;
    u = umgebungBauen();
    vi.stubGlobal("document", u.dokument);
    vi.stubGlobal("window", ereignisZiel());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("Kommandoleiste SSR liefert role=dialog, aria-modal=true, aria-label und combobox", () => {
    const html = renderToStaticMarkup(h(Kommandoleiste, {
      sitz: SITZ_KMD, nav: [["start", "Start"]], akt: {}, offen: true,
      onClose() {}, gehZu() {}, oeffneTag() {}, oeffnePerson() {},
    }));
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-label="Schnellsuche"');
    expect(html).toContain('role="combobox"');
  });

  it("Kommandoleiste: setzt Hintergrund inert, hält Tab-/Escape-Falle, räumt Listener und inert vor Fokusrückgabe auf", () => {
    const onClose = vi.fn();
    const baum = Kommandoleiste({
      sitz: SITZ_KMD, nav: [["start", "Start"]], akt: {}, offen: true,
      onClose, gehZu() {}, oeffneTag() {}, oeffnePerson() {},
    });
    // dialogRef am äußeren Dialog-div und feld-Ref am combobox-input setzen
    haken.refs[0].current = u.input;
    haken.refs[1].current = u.dialogRahmen;

    const raeumer = haken.effekte.map((f) => f());
    expect(istInert(u.header)).toBe(true);
    expect(istInert(u.main)).toBe(true);
    expect(istInert(u.tabbar)).toBe(true);
    expect(istInert(u.altInert)).toBe(true);
    expect(u.dialogRahmen.inert).toBe(false);
    expect(u.dialogBlatt.inert).toBe(false);
    expect(u.dokument.activeElement).toBe(u.input);
    expect(u.dokument.hoererAnzahl("keydown")).toBe(1);

    // Fokusfalle: Tab / Shift+Tab nach Klick auf Hinweistext (Fokus am Rahmen/body) holt Fokus zurück ins Eingabefeld
    u.dokument.activeElement = u.dialogBlatt;
    const tab = taste("Tab");
    u.dokument.sende("keydown", tab);
    expect(tab.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(u.input);

    u.dokument.activeElement = u.ausloeser;
    const shiftTab = taste("Tab", { shiftKey: true });
    u.dokument.sende("keydown", shiftTab);
    expect(shiftTab.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(u.input);

    // Escape schließt mit stopPropagation
    const esc = taste("Escape");
    u.dokument.sende("keydown", esc);
    expect(esc.stopPropagation).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Cleanup bei Close/Unmount: Listener weg, inert VOR focus() auf den Auslöser entfernt
    raeumer.forEach((f) => f && f());
    expect(u.dokument.hoererAnzahl("keydown")).toBe(0);
    expect(u.header.inert).toBe(false);
    expect(u.main.inert).toBe(false);
    expect(u.tabbar.inert).toBe(false);
    expect(u.altInert.inert).toBe(true);
    expect(u.ausloeserFolge).toEqual(["focus-nach-freigabe"]);
    expect(u.dokument.activeElement).toBe(u.ausloeser);
  });

  it("Kommandoleiste geschlossen (offen=false): Hintergrund bleibt interaktiv, kein keydown-Listener", () => {
    const baum = Kommandoleiste({
      sitz: SITZ_KMD, nav: [["start", "Start"]], akt: {}, offen: false,
      onClose() {}, gehZu() {}, oeffneTag() {}, oeffnePerson() {},
    });
    expect(baum).toBeNull();
    const raeumer = haken.effekte.map((f) => f());
    expect(u.main.inert).toBe(false);
    expect(u.header.inert).toBe(false);
    expect(u.dokument.hoererAnzahl("keydown")).toBe(0);
    raeumer.forEach((f) => f && f());
  });

  it("Kommandoleiste verschachtelt über offenem Sheet: Referenzzähler hält Hintergrund bis beide schließen inert", () => {
    const sheetOverlay = knotenNeu("div");
    const sheetBlatt = knotenNeu("div");
    sheetOverlay.append(sheetBlatt);
    u.root.append(sheetOverlay);
    const sheetFrei = hintergrundInertSetzen(sheetBlatt);
    expect(istInert(u.main)).toBe(true);

    const baum = Kommandoleiste({
      sitz: SITZ_KMD, nav: [["start", "Start"]], akt: {}, offen: true,
      onClose() {}, gehZu() {}, oeffneTag() {}, oeffnePerson() {},
    });
    expect(baum).not.toBeNull();
    haken.refs[0].current = u.input;
    haken.refs[1].current = u.dialogRahmen;
    const raeumer = haken.effekte.map((f) => f());

    expect(istInert(sheetOverlay)).toBe(true);
    expect(istInert(u.main)).toBe(true);

    // Kommandoleiste schließt: Sheet wieder bedienbar, Seitenhintergrund bleibt inert!
    raeumer.forEach((f) => f && f());
    expect(sheetOverlay.inert).toBe(false);
    expect(istInert(u.main)).toBe(true);

    // Sheet schließt: Seitenhintergrund endlich frei
    sheetFrei();
    expect(u.main.inert).toBe(false);
  });

  it("MBlatt SSR liefert role=dialog, aria-modal=true, aria-label und tabIndex=-1", () => {
    const html = renderToStaticMarkup(h(MBlatt, { offen: true, onClose() {}, titel: "Dienst wählen" }, h("button", null, "OK")));
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('aria-label="Dienst wählen"');
    expect(html).toContain('tabindex="-1"');
  });

  it("MBlatt: setzt Hintergrund über useDialogFokus inert, hält Fokusfalle und räumt vor Fokusrückgabe auf (inkl. VerwerfFrage)", () => {
    const knopf1 = knotenNeu("button", { focusFn: (el) => { u.dokument.activeElement = el; } });
    const knopf2 = knotenNeu("button", { focusFn: (el) => { u.dokument.activeElement = el; } });
    u.dialogBlatt.querySelectorAll = () => [knopf1, knopf2];
    u.dialogBlatt.contains = (x) => x === u.dialogBlatt || x === knopf1 || x === knopf2;
    u.dialogBlatt.focus = () => { u.dokument.activeElement = u.dialogBlatt; };

    const onClose = vi.fn();
    MBlatt({ offen: true, onClose, titel: "Dienst wählen", children: null });
    const blattRef = haken.refs[0];
    blattRef.current = u.dialogBlatt;

    const raeumer = haken.effekte.map((f) => f());
    expect(istInert(u.header)).toBe(true);
    expect(istInert(u.main)).toBe(true);
    expect(istInert(u.tabbar)).toBe(true);
    expect(istInert(u.altInert)).toBe(true);
    expect(u.dialogRahmen.inert).toBe(false);
    expect(u.dialogBlatt.inert).toBe(false);
    expect(u.dokument.activeElement).toBe(u.dialogBlatt);

    // Fokusfalle: Shift+Tab vom Blatt-Container auf letzten, Tab vom letzten auf ersten
    const shiftTab = taste("Tab", { shiftKey: true });
    u.dokument.sende("keydown", shiftTab);
    expect(shiftTab.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(knopf2);

    const tab = taste("Tab");
    u.dokument.sende("keydown", tab);
    expect(tab.preventDefault).toHaveBeenCalledTimes(1);
    expect(u.dokument.activeElement).toBe(knopf1);

    // Verschachtelte VerwerfFrage über MBlatt
    const verwerfOverlay = knotenNeu("div");
    const verwerfRahmen = knotenNeu("div", { focusFn: (el) => { u.dokument.activeElement = el; } });
    verwerfOverlay.append(verwerfRahmen);
    u.root.append(verwerfOverlay);
    const vfRefsStart = haken.refs.length;
    const vfEffStart = haken.effekte.length;
    const onWeiter = vi.fn();
    const onVerwerfen = vi.fn();
    const vfBaum = VerwerfFrage({ onWeiter, onVerwerfen });
    // Fenster aus VerwerfFrage direkt aufrufen
    const fensterBaum = vfBaum.type(vfBaum.props);
    expect(fensterBaum).not.toBeNull();
    haken.refs[vfRefsStart].current = verwerfRahmen;
    const vfRaeumer = haken.effekte.slice(vfEffStart).map((f) => f());
    expect(haken.refs.length).toBeGreaterThan(vfRefsStart);
    expect(istInert(u.dialogRahmen)).toBe(true);
    expect(istInert(u.main)).toBe(true);

    // Escape schließt nur VerwerfFrage (Capture-Phase), nicht MBlatt
    const escVf = taste("Escape");
    u.dokument.sende("keydown", escVf);
    expect(onWeiter).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    vfRaeumer.forEach((f) => f && f());
    expect(u.dialogRahmen.inert).toBe(false);
    expect(istInert(u.main)).toBe(true);

    // Escape schließt MBlatt
    const escBlatt = taste("Escape");
    u.dokument.sende("keydown", escBlatt);
    expect(escBlatt.stopPropagation).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Close/Unmount räumt inert strikt vor focus() auf den Auslöser auf
    raeumer.forEach((f) => f && f());
    expect(u.header.inert).toBe(false);
    expect(u.main.inert).toBe(false);
    expect(u.tabbar.inert).toBe(false);
    expect(u.altInert.inert).toBe(true);
    expect(u.ausloeserFolge).toEqual(["focus-nach-freigabe"]);
    expect(u.dokument.activeElement).toBe(u.ausloeser);
  });
});
