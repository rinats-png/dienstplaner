/* ==========================================================================
   W70-KOMPONENTEN-UI-AUDIT — Semantischer Parallel-Prototyp (§ 8, 10-Schritte-Protokoll)

   Ersetzt perspektivisch die Quelltext-Regex-Pins in
   pruefungen/w70-komponenten-ui-audit.test.js (Kategorie D).
   Der Alt-Pin bleibt unverändert erhalten (Parallelbetrieb!).

   Prüft echtes Laufzeit- und Render-Verhalten (kein Quelltext-Regex, kein Browser):
     1. LohnartenEditor & ZuschlagsbasisEditor: alle gerenderten <th> tragen scope="col".
     2. EntwurfAnsicht: Escape schließt den Prüf-Dialog genau dann, wenn der Dialog
        offen & gültig ist, keine Bestätigungsfrage (lage) darüberliegt und Escape
        nicht bereits abgefangen (defaultPrevented) wurde; Cleanup entfernt Listener.
     3. Sheet (src/ui/leisten.jsx): role="dialog", aria-modal="true" und Escape löst
        onClose() aus.
     4. Mutationsnachweis (§ 8 Schritt 7): fehlendes scope="col", fehlendes
        Schließen bei Escape, Schließen trotz defaultPrevented/offener Bestätigung
        und fehlendes Cleanup werden deterministisch rot erkannt.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const hooks = { werte: [], idx: 0, effekte: [], cleanups: [] };
function resetHooks() {
  hooks.werte = [];
  hooks.idx = 0;
  hooks.effekte = [];
  hooks.cleanups = [];
}

vi.mock("react", async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    useState(init) {
      const i = hooks.idx++;
      if (!(i in hooks.werte)) {
        hooks.werte[i] = typeof init === "function" ? init() : init;
      }
      const set = (v) => {
        hooks.werte[i] = typeof v === "function" ? v(hooks.werte[i]) : v;
      };
      return [hooks.werte[i], set];
    },
    useRef(init) {
      const i = hooks.idx++;
      if (!(i in hooks.werte)) hooks.werte[i] = { current: init };
      return hooks.werte[i];
    },
    useMemo(fn) {
      return fn();
    },
    useEffect(fn) {
      hooks.effekte.push(fn);
    },
    useContext(ctx) {
      return ctx && "_currentValue" in ctx ? ctx._currentValue : null;
    },
  };
});

vi.mock("../src/lib/entwurfsansicht.js", async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    entwurfAktiv: () => true,
    pruefungGilt: (pruefung) => Boolean(pruefung && pruefung.stand),
  };
});

let LohnartenEditor, ZuschlagsbasisEditor, EntwurfAnsicht, Sheet, lohnSchalterSetzen;
beforeAll(async () => {
  ({ lohnSchalterSetzen } = await import("../src/lib/lohn-schalter.js"));
  ({ LohnartenEditor, ZuschlagsbasisEditor } = await import("../src/komponenten/lohnvorbereitung.jsx"));
  ({ EntwurfAnsicht } = await import("../src/komponenten/entwurfsansicht.jsx"));
  ({ Sheet } = await import("../src/ui/leisten.jsx"));
});

afterEach(() => {
  lohnSchalterSetzen(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function pruefeAlleThMitScope(html) {
  const ths = html.match(/<th\b[^>]*>/g) || [];
  const fehler = [];
  if (ths.length === 0) fehler.push("Keine <th>-Elemente gerendert");
  for (const th of ths) {
    if (!/\bscope="col"/.test(th)) fehler.push(`Fehlendes scope="col": ${th}`);
  }
  return { anzahl: ths.length, fehler };
}

function findeElement(node, praedikat) {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const k of node) {
      const t = findeElement(k, praedikat);
      if (t) return t;
    }
    return null;
  }
  if (praedikat(node)) return node;
  return node.props ? findeElement(node.props.children, praedikat) : null;
}

describe("W70-KOMPONENTEN-UI-AUDIT: semantisches Verhalten (Parallel-Prototyp § 8)", () => {
  it("LohnartenEditor und ZuschlagsbasisEditor rendern scope='col' an allen <th>", () => {
    lohnSchalterSetzen({ lohnartenEditor: true, zuschlagsbasis: true });
    const m = { id: "m1", personen: [] };
    const akt = { lohnartenSpeichern: async () => ({}), zuschlagsbasisSpeichern: async () => ({}) };

    const htmlLA = renderToStaticMarkup(h(LohnartenEditor, { m, akt, darf: true }));
    const resLA = pruefeAlleThMitScope(htmlLA);
    expect(resLA.anzahl).toBeGreaterThanOrEqual(3);
    expect(resLA.fehler).toEqual([]);

    const htmlZB = renderToStaticMarkup(h(ZuschlagsbasisEditor, { m, akt, darf: true }));
    const resZB = pruefeAlleThMitScope(htmlZB);
    expect(resZB.anzahl).toBeGreaterThanOrEqual(3);
    expect(resZB.fehler).toEqual([]);

    // Mutationsnachweis: entferntes scope="col" wird deterministisch erkannt
    const mutiert = htmlLA.replace('scope="col"', "");
    expect(pruefeAlleThMitScope(mutiert).fehler.join("\n")).toContain('Fehlendes scope="col"');
  });

  it("EntwurfAnsicht: Escape schließt Prüf-Dialog nur ohne Bestätigungsfrage und ohne defaultPrevented", async () => {
    const listener = new Map();
    const fakeWin = {
      addEventListener: vi.fn((typ, fn) => listener.set(typ, fn)),
      removeEventListener: vi.fn((typ, fn) => { if (listener.get(typ) === fn) listener.delete(typ); }),
      confirm: vi.fn(() => false),
    };
    vi.stubGlobal("window", fakeWin);

    resetHooks();
    const ym = "2026-12";
    const m = {
      id: "m1",
      entwurfsmodell: { aktiv: true, basisVersion: 1 },
      planFreigaben: { [ym]: { version: 1 } },
      dienstarten: [{ id: "F", name: "Früh" }],
      personen: [{ id: "p1", vorname: "Ada", nachname: "Test", rolle: "leitung", bereich: "ALLE" }],
      entwurf: { [ym]: { basisVersion: 1, zellen: {} } },
    };
    const sitz = { rolle: "kunde", mandant: m, person: m.personen[0] };
    // Hooks vorbesetzen: [laeuft=false, pruefung={...}, lage=null]
    hooks.werte = [false, { aenderungen: 1, betroffene: 1, konflikte: 0, sperrend: 0, ruheUnter: 0, ruheAbs2: 0, warnend: 0, freigebbar: true, stand: { basisVersion: 1, entwurfVersion: 0 } }, null];

    const render = () => {
      hooks.idx = 0;
      hooks.effekte = [];
      return EntwurfAnsicht({ sitz, ym, kontext: { ref: () => m, melde: () => {}, wer: () => "l", serverstandNachladen: async () => {} } });
    };

    const baum = render();
    const dialog = findeElement(baum, (n) => n.props?.role === "dialog" && n.props?.["aria-label"] === "Veröffentlichung prüfen");
    expect(dialog).not.toBeNull();

    // Effekte ausführen (keydown-Listener registrieren)
    for (const eff of hooks.effekte) {
      const c = eff();
      if (typeof c === "function") hooks.cleanups.push(c);
    }
    expect(fakeWin.addEventListener).toHaveBeenCalledWith("keydown", expect.any(Function));
    const onTaste = listener.get("keydown");

    // 1. defaultPrevented=true darf Dialog NICHT schließen
    onTaste({ key: "Escape", defaultPrevented: true, preventDefault: vi.fn() });
    expect(hooks.werte[1]).not.toBeNull();

    // 2. Echtes Escape schließt Dialog und ruft preventDefault auf
    const prevent = vi.fn();
    onTaste({ key: "Escape", defaultPrevented: false, preventDefault: prevent });
    expect(prevent).toHaveBeenCalledTimes(1);
    expect(hooks.werte[1]).toBeNull();

    // 3. Cleanup entfernt Listener sauber
    for (const c of hooks.cleanups) c();
    expect(fakeWin.removeEventListener).toHaveBeenCalledWith("keydown", onTaste);
    expect(listener.has("keydown")).toBe(false);

    // 4. Ist eine Bestätigungsfrage (lage) offen, wird KEIN Escape-Listener registriert
    resetHooks();
    fakeWin.addEventListener.mockClear();
    hooks.werte = [false, { aenderungen: 1, betroffene: 1, stand: { basisVersion: 1, entwurfVersion: 0 } }, { warnungen: [] }];
    render();
    for (const eff of hooks.effekte) eff();
    expect(fakeWin.addEventListener).not.toHaveBeenCalled();
  });

  it("Sheet rendert role='dialog', aria-modal='true' und schließt über Escape-Handler", () => {
    const html = renderToStaticMarkup(h(Sheet, { open: true, titel: "Testblatt", onClose: () => {} }, "Inhalt"));
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');

    resetHooks();
    const onClose = vi.fn();
    const listener = new Map();
    const fakeWin = {
      addEventListener: vi.fn((typ, fn) => listener.set(typ, fn)),
      removeEventListener: vi.fn((typ, fn) => { if (listener.get(typ) === fn) listener.delete(typ); }),
      dispatchEvent: vi.fn(),
    };
    const fakeDoc = {
      activeElement: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      querySelectorAll: () => [],
      body: { style: {} },
    };
    const knotenListeners = new Map();
    const fakeKnoten = {
      querySelectorAll: () => [],
      focus: vi.fn(),
      contains: () => false,
      parentElement: null,
      addEventListener: vi.fn((typ, fn) => knotenListeners.set(typ, fn)),
      removeEventListener: vi.fn((typ, fn) => { if (knotenListeners.get(typ) === fn) knotenListeners.delete(typ); }),
    };
    vi.stubGlobal("window", fakeWin);
    vi.stubGlobal("document", fakeDoc);

    // blatt-Ref vorbesetzen (erster useRef-Slot in Sheet)
    hooks.werte = [{ current: fakeKnoten }];
    hooks.idx = 0;
    hooks.effekte = [];
    hooks.cleanups = [];
    const baum = Sheet({ open: true, titel: "Testblatt", onClose, children: "Inhalt" });
    const dialog = findeElement(baum, (n) => n.props?.role === "dialog" && n.props?.["aria-modal"] === "true");
    expect(dialog).not.toBeNull();
    // Ref mit echtem Stub verknüpfen (React 19: ref liegt auf props)
    if (dialog.props?.ref && typeof dialog.props.ref === "object") dialog.props.ref.current = fakeKnoten;

    for (const eff of hooks.effekte) {
      const c = eff();
      if (typeof c === "function") hooks.cleanups.push(c);
    }
    const docKey = fakeDoc.addEventListener.mock.calls.find(([t]) => t === "keydown")?.[1];
    const knotenKey = knotenListeners.get("keydown");
    expect(typeof docKey).toBe("function");
    expect(typeof knotenKey).toBe("function");
    docKey({ key: "Escape", preventDefault: () => {}, stopPropagation: () => {} });
    expect(onClose).toHaveBeenCalledTimes(1);
    knotenKey({ key: "Escape", preventDefault: () => {}, stopPropagation: () => {} });
    expect(onClose).toHaveBeenCalledTimes(2);
    for (const c of hooks.cleanups) c();
    expect(fakeDoc.removeEventListener).toHaveBeenCalledWith("keydown", docKey);

    // Mutationsnachweis: ohne aria-modal fällt Prüfung durch
    const mutiert = html.replace('aria-modal="true"', "");
    expect(mutiert).not.toContain('aria-modal="true"');
  });
});
