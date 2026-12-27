/* ==========================================================================
   WAVE-32 (W11b) — Mobile / PWA / Clipboard Polish

   Deckt gezielt die 3 P2/P3-Nachbesserungen ab (ohne Seg gruppe={true} anzufassen):
     1. SwUpdateBanner: Sicherheits-Timeout auf 2500 ms angehoben; controllerchange
        löst weiterhin sofort und genau einmal aus.
     2. AnwendungsFehlerSchutz: sendet vor window.location.reload() einem wartenden
        SW { art: "aktivieren" } analog AnsichtFehlerSchutz (fail-safe bei fehlendem
        SW, Fehler in postMessage oder fehlendem window).
     3. NachrichtenWerkstatt: ehrliche, barrierefreie role="status"-Fehlermeldung,
        wenn navigator.clipboard fehlt, synchron wirft oder rejected (kein Fake-Erfolg,
        kein Hängenbleiben eines alten Erfolgs).
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import React, { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

function findeElemente(knoten, praedikat, aus = []) {
  if (!knoten || typeof knoten !== "object") return aus;
  if (Array.isArray(knoten)) {
    for (const k of knoten) findeElemente(k, praedikat, aus);
    return aus;
  }
  if (praedikat(knoten)) aus.push(knoten);
  const kinder = knoten.props && knoten.props.children;
  if (kinder !== undefined) findeElemente(kinder, praedikat, aus);
  return aus;
}

function textAusKnoten(knoten) {
  if (knoten == null || typeof knoten === "boolean") return "";
  if (typeof knoten === "string" || typeof knoten === "number") return String(knoten);
  if (Array.isArray(knoten)) return knoten.map(textAusKnoten).join("");
  if (typeof knoten === "object" && knoten.props) return textAusKnoten(knoten.props.children);
  return "";
}

/** Minimaler Hook-Treiber für funktionale React-Komponenten ohne jsdom. */
function erstelleHookTreiber() {
  const zustaende = [];
  const effekte = [];
  const aufraeumer = [];
  let slot = 0;

  const mock = async (original) => {
    const echt = await original();
    return {
      ...echt,
      default: echt,
      useState: (init) => {
        const idx = slot++;
        if (!(idx in zustaende)) zustaende[idx] = typeof init === "function" ? init() : init;
        const setze = (neu) => {
          zustaende[idx] = typeof neu === "function" ? neu(zustaende[idx]) : neu;
        };
        return [zustaende[idx], setze];
      },
      useRef: (init) => {
        const idx = slot++;
        if (!(idx in zustaende)) zustaende[idx] = { current: init };
        return zustaende[idx];
      },
      useCallback: (fn) => fn,
      useEffect: (fn) => {
        effekte.push(fn);
      },
    };
  };

  const zeichne = (komponente, props) => {
    slot = 0;
    effekte.length = 0;
    const baum = komponente(props);
    while (aufraeumer.length) {
      const fn = aufraeumer.pop();
      if (typeof fn === "function") fn();
    }
    for (const ef of effekte) {
      const clean = ef();
      if (typeof clean === "function") aufraeumer.push(clean);
    }
    return baum;
  };

  const beende = () => {
    while (aufraeumer.length) {
      const fn = aufraeumer.pop();
      if (typeof fn === "function") fn();
    }
  };

  return { mock, zeichne, beende, zustaende };
}

function sichereGlobals() {
  const win = globalThis.window;
  const doc = globalThis.document;
  const nav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  return () => {
    if (win === undefined) delete globalThis.window;
    else globalThis.window = win;
    if (doc === undefined) delete globalThis.document;
    else globalThis.document = doc;
    if (nav) Object.defineProperty(globalThis, "navigator", nav);
    else delete globalThis.navigator;
  };
}

const flusheMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetModules();
  vi.doUnmock("react");
  vi.doUnmock("../src/speicher.js");
});

describe("Wave-32 (1): SwUpdateBanner Sicherheits-Timeout 2500 ms", () => {
  it("lädt ohne controllerchange erst nach 2500 ms (nicht schon bei 300 ms) genau einmal neu", async () => {
    vi.useFakeTimers();
    const stelleZurueck = sichereGlobals();
    const win = new EventTarget();
    const doc = new EventTarget();
    doc.visibilityState = "visible";
    const swZiel = new EventTarget();
    globalThis.window = win;
    globalThis.document = doc;
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      writable: true,
      value: { serviceWorker: swZiel },
    });

    const treiber = erstelleHookTreiber();
    vi.doMock("react", treiber.mock);

    try {
      const { SwUpdateBanner } = await import("../src/komponenten/sw-update-banner.jsx");
      const SP = await import("../src/speicher.js");
      const onNeuLaden = vi.fn();

      const waiting = { postMessage: vi.fn() };
      treiber.zeichne(SwUpdateBanner, { onNeuLaden });
      win.dispatchEvent(new CustomEvent(SP.SW_UPDATE_EREIGNIS, { detail: { waiting } }));

      const baum = treiber.zeichne(SwUpdateBanner, { onNeuLaden });
      const neuLadenBtn = findeElemente(baum, (el) => el.type === "button")
        .find((b) => textAusKnoten(b).includes("Neu laden"));
      expect(neuLadenBtn).toBeTruthy();

      neuLadenBtn.props.onClick();
      expect(waiting.postMessage).toHaveBeenCalledWith({ art: "aktivieren" });
      expect(onNeuLaden).not.toHaveBeenCalled();

      vi.advanceTimersByTime(300);
      expect(onNeuLaden).not.toHaveBeenCalled();

      vi.advanceTimersByTime(2199);
      expect(onNeuLaden).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1);
      expect(onNeuLaden).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(5000);
      expect(onNeuLaden).toHaveBeenCalledTimes(1);
    } finally {
      treiber.beende();
      stelleZurueck();
    }
  });

  it("lädt bei controllerchange sofort und nach 2500 ms kein zweites Mal neu", async () => {
    vi.useFakeTimers();
    const stelleZurueck = sichereGlobals();
    const win = new EventTarget();
    const doc = new EventTarget();
    doc.visibilityState = "visible";
    const swZiel = new EventTarget();
    globalThis.window = win;
    globalThis.document = doc;
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      writable: true,
      value: { serviceWorker: swZiel },
    });

    const treiber = erstelleHookTreiber();
    vi.doMock("react", treiber.mock);

    try {
      const { SwUpdateBanner } = await import("../src/komponenten/sw-update-banner.jsx");
      const SP = await import("../src/speicher.js");
      const onNeuLaden = vi.fn();

      const waiting = {
        postMessage: vi.fn((msg) => {
          if (msg && msg.art === "aktivieren") swZiel.dispatchEvent(new Event("controllerchange"));
        }),
      };
      treiber.zeichne(SwUpdateBanner, { onNeuLaden });
      win.dispatchEvent(new CustomEvent(SP.SW_UPDATE_EREIGNIS, { detail: { waiting } }));

      const baum = treiber.zeichne(SwUpdateBanner, { onNeuLaden });
      const neuLadenBtn = findeElemente(baum, (el) => el.type === "button")
        .find((b) => textAusKnoten(b).includes("Neu laden"));
      neuLadenBtn.props.onClick();

      expect(waiting.postMessage).toHaveBeenCalledWith({ art: "aktivieren" });
      expect(onNeuLaden).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(5000);
      expect(onNeuLaden).toHaveBeenCalledTimes(1);
    } finally {
      treiber.beende();
      stelleZurueck();
    }
  });
});

describe("Wave-32 (2): AnwendungsFehlerSchutz aktiviert wartenden SW vor Reload", () => {
  it("sendet { art: 'aktivieren' } vor window.location.reload() und bleibt fail-safe ohne SW / bei Fehlern", async () => {
    const stelleZurueck = sichereGlobals();
    const reihenfolge = [];
    const reload = vi.fn(() => { reihenfolge.push("reload"); });
    const swMock = { current: null };

    vi.doMock("../src/speicher.js", () => ({
      SW_UPDATE_EREIGNIS: "centric:sw-update",
      ausstehend: () => false,
      swUpdateWartend: () => swMock.current,
    }));

    globalThis.window = {
      location: { reload },
      addEventListener: () => {},
      removeEventListener: () => {},
    };

    try {
      const { AnwendungsFehlerSchutz } = await import("../src/komponenten/sw-update-banner.jsx");
      const klickNeuLaden = () => {
        const instanz = new AnwendungsFehlerSchutz({ children: h("div", null, "ok") });
        instanz.state = AnwendungsFehlerSchutz.getDerivedStateFromError(new Error("chunk"));
        const baum = instanz.render();
        const btn = findeElemente(baum, (el) => el.type === "button")
          .find((b) => textAusKnoten(b).includes("Seite neu laden"));
        expect(btn).toBeTruthy();
        btn.props.onClick();
      };

      // Fall A: Wartender SW vorhanden -> aktivieren vor reload
      const postMessage = vi.fn((msg) => { reihenfolge.push(`post:${msg.art}`); });
      swMock.current = { postMessage };
      klickNeuLaden();
      expect(postMessage).toHaveBeenCalledWith({ art: "aktivieren" });
      expect(reihenfolge).toEqual(["post:aktivieren", "reload"]);

      // Fall B: Kein wartender SW -> kein Absturz, reload läuft
      reihenfolge.length = 0;
      swMock.current = null;
      klickNeuLaden();
      expect(reihenfolge).toEqual(["reload"]);

      // Fall C: postMessage wirft -> abgefangen, reload läuft trotzdem
      reihenfolge.length = 0;
      swMock.current = { postMessage: vi.fn(() => { throw new Error("kaputt"); }) };
      expect(() => klickNeuLaden()).not.toThrow();
      expect(reihenfolge).toEqual(["reload"]);

      // Fall D: window fehlt -> kein Absturz
      delete globalThis.window;
      swMock.current = { postMessage: vi.fn() };
      expect(() => klickNeuLaden()).not.toThrow();
    } finally {
      stelleZurueck();
    }
  });
});

describe("Wave-32 (3): NachrichtenWerkstatt ehrliche role='status'-Fehlermeldung beim Kopieren", () => {
  const KATALOG = {
    verfuegbar: true,
    sprachen: ["de"],
    stichworte: { min: 3, max: 200 },
    vorlagen: [{ id: "dienstplan_veroeffentlicht", titel: "Dienstplan veröffentlicht", parameter: ["monat"] }],
  };
  const ERGEBNIS = {
    status: "ok",
    vorlage: { id: "dienstplan_veroeffentlicht", titel: "Dienstplan veröffentlicht" },
    entwurf: { betreff: "Betreff", text: "Entwurfstext" },
    empfaenger: [{ personId: "a1", name: "Anna Weberknecht" }],
    herkunft: { herkunft: "systemgestuetzt" },
  };

  it("WerkstattEntwurf zeigt kopierenFehler mit role='status' und ohne Fake-Erfolg (auch falls beide Flags wahr sind)", async () => {
    const { WerkstattEntwurf, WERKSTATT_TEXTE } = await import("../src/ansichten/intelligence/NachrichtenWerkstatt.jsx");

    expect(WERKSTATT_TEXTE.kopierenFehler).toBe(WERKSTATT_TEXTE.kopierenFehler.normalize("NFC"));
    expect(WERKSTATT_TEXTE.kopierenFehler).not.toMatch(/\bKI\b|Intelligence|<|>/i);

    const leerHtml = renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: ERGEBNIS, kopiert: false, kopierFehler: false }));
    expect(leerHtml).not.toContain(WERKSTATT_TEXTE.kopiert);
    expect(leerHtml).not.toContain(WERKSTATT_TEXTE.kopierenFehler);

    const okHtml = renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: ERGEBNIS, kopiert: true, kopierFehler: false }));
    expect(okHtml).toContain(`role="status" aria-live="polite"> ${WERKSTATT_TEXTE.kopiert}</span>`);

    const fehlerHtml = renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: ERGEBNIS, kopiert: false, kopierFehler: true }));
    expect(fehlerHtml).toContain(`role="status" aria-live="polite"> ${WERKSTATT_TEXTE.kopierenFehler}</span>`);
    expect(fehlerHtml).not.toContain(WERKSTATT_TEXTE.kopiert);

    const widerspruchHtml = renderToStaticMarkup(h(WerkstattEntwurf, { rolle: "leitung", ergebnis: ERGEBNIS, kopiert: true, kopierFehler: true }));
    expect(widerspruchHtml).toContain(WERKSTATT_TEXTE.kopierenFehler);
    expect(widerspruchHtml).not.toContain(WERKSTATT_TEXTE.kopiert);
  });

  it("NachrichtenWerkstattKarte meldet rejected, fehlendes clipboard und synchronen Fehler ehrlich statt stumm zu versagen", async () => {
    const stelleZurueck = sichereGlobals();
    const treiber = erstelleHookTreiber();
    vi.doMock("react", treiber.mock);

    const setClipboard = (wert) => {
      Object.defineProperty(globalThis, "navigator", {
        configurable: true,
        writable: true,
        value: wert === undefined ? {} : { clipboard: wert },
      });
    };

    try {
      const { NachrichtenWerkstattKarte, WerkstattFormular, WerkstattEntwurf, WERKSTATT_TEXTE } = await import(
        "../src/ansichten/intelligence/NachrichtenWerkstatt.jsx"
      );

      const props = {
        rolle: "leitung",
        einheiten: [],
        dienstarten: [],
        status: async () => KATALOG,
        laden: async () => ({ status: 200, daten: ERGEBNIS }),
      };

      const renderForm = () => {
        const karte = treiber.zeichne(NachrichtenWerkstattKarte, props);
        if (!karte) return null;
        const formEl = karte.props.children;
        return formEl.props;
      };

      const renderEntwurfHtml = (fp) => {
        const formBaum = WerkstattFormular({ ...fp, ergebnis: ERGEBNIS });
        const entwurfEl = findeElemente(formBaum, (el) => el.type === WerkstattEntwurf)[0];
        return renderToStaticMarkup(h(WerkstattEntwurf, entwurfEl.props));
      };

      // Status laden
      treiber.zeichne(NachrichtenWerkstattKarte, props);
      await flusheMicrotasks();
      let fp = renderForm();
      expect(fp).toBeTruthy();

      // 1. writeText rejected -> ehrliche role="status"-Fehlermeldung, kein "Kopiert."
      setClipboard({ writeText: vi.fn(async () => { throw new Error("verweigert"); }) });
      fp.onKopieren("Hallo");
      await flusheMicrotasks();
      fp = renderForm();
      expect(fp.kopiert).toBe(false);
      expect(fp.kopierFehler).toBe(true);
      const htmlReject = renderEntwurfHtml(fp);
      expect(htmlReject).toContain('role="status"');
      expect(htmlReject).toContain(WERKSTATT_TEXTE.kopierenFehler);
      expect(htmlReject).not.toContain(WERKSTATT_TEXTE.kopiert);

      // 2. Retry erfolgreich -> Fehler weg, "Kopiert." da
      setClipboard({ writeText: vi.fn(async () => {}) });
      fp.onKopieren("Hallo");
      await flusheMicrotasks();
      fp = renderForm();
      expect(fp.kopiert).toBe(true);
      expect(fp.kopierFehler).toBe(false);
      expect(renderEntwurfHtml(fp)).toContain(WERKSTATT_TEXTE.kopiert);

      // 3. Zweiter Versuch ohne clipboard API -> alter Erfolg wird entfernt, Fehler erscheint
      setClipboard(undefined);
      fp.onKopieren("Hallo");
      fp = renderForm();
      expect(fp.kopiert).toBe(false);
      expect(fp.kopierFehler).toBe(true);
      const htmlFehlt = renderEntwurfHtml(fp);
      expect(htmlFehlt).toContain(WERKSTATT_TEXTE.kopierenFehler);
      expect(htmlFehlt).not.toContain(WERKSTATT_TEXTE.kopiert);

      // 4. Synchroner Fehler in writeText -> Fehler, kein Crash, kein Fake-Erfolg
      setClipboard({ writeText: vi.fn(() => { throw new Error("sync"); }) });
      expect(() => fp.onKopieren("Hallo")).not.toThrow();
      fp = renderForm();
      expect(fp.kopiert).toBe(false);
      expect(fp.kopierFehler).toBe(true);
    } finally {
      treiber.beende();
      stelleZurueck();
    }
  });
});
