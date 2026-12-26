/* FB1-14: Modellvergleich destrukturiert `akt` und lädt nach erfolgreichem
   POST /api/dienstmodell/uebernehmen den Serverbestand sauber genau einmal nach
   (mit Fehlerbehandlung und Doppelklick-Schutz, ohne Flackern).
   Kein jsdom im Repository: die echte Komponente läuft mit Hook-Ersatz
   (Muster pruefungen/e7w-aktionen-ui.test.js). */
import { describe, it, expect, vi, afterEach } from "vitest";

const RT = vi.hoisted(() => ({ i: 0, slots: [], wartend: [], aufraeumen: [] }));
vi.mock("react", async (original) => {
  const R = /** @type {any} */ (await original());
  const slot = (neu) => { const i = RT.i++; if (!(i in RT.slots)) RT.slots[i] = neu(); return RT.slots[i]; };
  const useState = (init) => {
    const s = slot(() => ({ w: typeof init === "function" ? init() : init }));
    return [s.w, (x) => { s.w = typeof x === "function" ? x(s.w) : x; }];
  };
  const useRef = (init) => slot(() => ({ current: init }));
  const useMemo = (fn, deps) => {
    const s = slot(() => ({ deps: undefined, w: undefined }));
    const gleich = Array.isArray(deps) && Array.isArray(s.deps)
      && deps.length === s.deps.length && deps.every((d, k) => Object.is(d, s.deps[k]));
    if (!gleich) { s.w = fn(); s.deps = deps; }
    return s.w;
  };
  const useEffect = (fn, deps) => {
    const s = slot(() => ({ deps: undefined, neu: true }));
    const gleich = Array.isArray(deps) && Array.isArray(s.deps)
      && deps.length === s.deps.length && deps.every((d, k) => Object.is(d, s.deps[k]));
    if (s.neu || !gleich) { s.neu = false; s.deps = deps; RT.wartend.push(fn); }
  };
  return { ...R, useState, useRef, useMemo, useEffect };
});

import { Modellvergleich } from "../src/ansichten/automatisierung/Modellvergleich.jsx";

const finde = (n, test, aus = []) => {
  if (!n || typeof n !== "object") return aus;
  if (Array.isArray(n)) { n.forEach((x) => finde(x, test, aus)); return aus; }
  if (n.props) { if (test(n)) aus.push(n); finde(n.props.children, test, aus); }
  return aus;
};
const textVon = (c) => (Array.isArray(c) ? c.map(textVon).join("") : typeof c === "string" || typeof c === "number" ? String(c)
  : c && c.props ? textVon(c.props.children) : "");
const nachlauf = () => new Promise((r) => setTimeout(r, 0));

const SITZ = {
  mandant: { id: "m-1", name: "Testbetrieb", einheiten: [{ id: "e-1", name: "Gruppe A" }] },
  rolle: "leitung",
  zugangRolle: "leitung",
  person: { id: "p-leit", rolle: "leitung" },
};
const RANGFOLGE = [{
  modellId: "fuenf-schicht",
  rang: 1,
  modellName: "5-Schicht-Modell",
  status: "empfohlen",
  gesamtScore: 88,
  harteBlocker: [],
  erklaerSaetze: ["Gute Abdeckung."],
  kategorien: { rechtskonformitaet: { status: "gemessen", score: 100 } },
  simulation: {
    legalitaet: { wochenstunden: 38, ruhezeitVerletzungen: 0 },
    besetzung: { status: "gemessen", deckungsgradPct: 98, qualifikationsLuecken: 0 },
    zuordnung: { gruppenAnzahl: 5 },
    sollzeit: { sollWochenstunden: 38, modellWochenstunden: 38 },
    stresstest: [{ modus: "gleichmaessig", anteil: 0, haltbar: true, leereSchichten: 0 }],
    abbildung: { aufBetriebAbbildbar: true, betriebsFehlend: [] },
  },
}];

function jsonAntwort(daten, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => daten };
}

function aufbau(akt) {
  RT.slots = [];
  RT.wartend = [];
  RT.aufraeumen = [];
  const rendere = () => {
    RT.i = 0;
    const baum = Modellvergleich({ sitz: SITZ, akt, initialRangfolge: RANGFOLGE });
    for (const fn of RT.wartend.splice(0)) {
      const cleanup = fn();
      if (typeof cleanup === "function") RT.aufraeumen.push(cleanup);
    }
    return baum;
  };
  const knopf = (name) => finde(rendere(), (n) => n.props.onClick && textVon(n.props.children) === name)[0];
  const checkbox = () => finde(rendere(), (n) => n.type === "input" && n.props.type === "checkbox")[0];
  const unmount = () => { RT.aufraeumen.splice(0).forEach((fn) => fn()); };
  return {
    rendere,
    knopf,
    checkbox,
    unmount,
    text: () => textVon(rendere()),
    warte: async (n = 4) => { for (let i = 0; i < n; i++) await nachlauf(); },
  };
}

async function vorschauUndHaken(u) {
  u.rendere();
  u.knopf("Auswirkung prüfen").props.onClick();
  await u.warte();
  u.checkbox().props.onChange({ target: { checked: true } });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("FB1-14: Modellvergleich lädt Bestand nach erfolgreicher Übernahme neu", () => {
  it("ruft akt.entwurfKontext().serverstandNachladen(null) genau einmal auf und blockt Doppelklick", async () => {
    let uebernehmenFertig;
    const uebernehmenPromise = new Promise((r) => { uebernehmenFertig = r; });
    const fetchMock = vi.fn((url) => {
      if (url === "/api/dienstmodell/uebernehmen-vorschau") {
        return Promise.resolve(jsonAntwort({ ok: true, vorschau: { vorschauHash: "vh-1", abDatum: "2026-12-21" } }));
      }
      if (url === "/api/dienstmodell/uebernehmen") return uebernehmenPromise;
      throw new Error(`Unerwartete URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    const serverstandNachladen = vi.fn(async () => true);
    const akt = { entwurfKontext: () => ({ serverstandNachladen }) };
    const u = aufbau(akt);
    try {
      await vorschauUndHaken(u);
      const uebernehmenBtn = u.knopf("Als Planungsgrundlage übernehmen");
      const klick1 = uebernehmenBtn.props.onClick();
      const klick2 = uebernehmenBtn.props.onClick();
      expect(u.knopf("Übernimmt …").props.disabled).toBe(true);
      expect(u.knopf("Auswirkung prüfen").props.disabled).toBe(true);

      uebernehmenFertig(jsonAntwort({ ok: true, uebernommen: { id: "sm-1" } }));
      await Promise.all([klick1, klick2]);
      await u.warte();

      const postAufrufe = fetchMock.mock.calls.filter(([url]) => url === "/api/dienstmodell/uebernehmen");
      expect(postAufrufe).toHaveLength(1);
      expect(serverstandNachladen).toHaveBeenCalledTimes(1);
      expect(serverstandNachladen).toHaveBeenCalledWith(null);
      expect(u.text()).toContain("5-Schicht-Modell ab ");
      expect(u.text()).toContain("übernommen.");
      expect(u.text()).not.toContain("bitte neu laden");
      expect(u.knopf("Als Planungsgrundlage übernehmen").props.disabled).toBe(true);
    } finally {
      u.unmount();
    }
  });

  it("gibt bei fehlgeschlagenem Nachladen (false oder Fehler) eine ehrliche Aktualisierungsmeldung aus", async () => {
    for (const [label, impl] of [
      ["liefert false", async () => false],
      ["wirft Fehler", async () => { throw new Error("Netz weg"); }],
    ]) {
      vi.stubGlobal("fetch", vi.fn((url) => {
        if (url === "/api/dienstmodell/uebernehmen-vorschau") {
          return Promise.resolve(jsonAntwort({ ok: true, vorschau: { vorschauHash: "vh-2", abDatum: "2026-12-21" } }));
        }
        return Promise.resolve(jsonAntwort({ ok: true, uebernommen: { id: "sm-2" } }));
      }));
      const serverstandNachladen = vi.fn(impl);
      const u = aufbau({ entwurfKontext: () => ({ serverstandNachladen }) });
      try {
        await vorschauUndHaken(u);
        await u.knopf("Als Planungsgrundlage übernehmen").props.onClick();
        await u.warte();
        expect(serverstandNachladen, label).toHaveBeenCalledTimes(1);
        expect(u.text(), label).toContain("übernommen.");
        expect(u.text(), label).toContain("bitte neu laden");
        expect(u.text(), label).not.toContain("Server derzeit nicht erreichbar.");
      } finally {
        u.unmount();
      }
    }
  });

  it("lädt den Bestand bei fehlgeschlagener Übernahme (422) nicht unnötig neu", async () => {
    vi.stubGlobal("fetch", vi.fn((url) => {
      if (url === "/api/dienstmodell/uebernehmen-vorschau") {
        return Promise.resolve(jsonAntwort({ ok: true, vorschau: { vorschauHash: "vh-3", abDatum: "2026-12-21" } }));
      }
      return Promise.resolve(jsonAntwort({ ok: false, fehler: "Vorschau veraltet." }, 422));
    }));
    const serverstandNachladen = vi.fn(async () => true);
    const u = aufbau({ entwurfKontext: () => ({ serverstandNachladen }) });
    try {
      await vorschauUndHaken(u);
      await u.knopf("Als Planungsgrundlage übernehmen").props.onClick();
      await u.warte();
      expect(serverstandNachladen).not.toHaveBeenCalled();
      expect(u.text()).toContain("Vorschau veraltet.");
    } finally {
      u.unmount();
    }
  });

  it("W-OP-52: nicht-abbildbares Modell springt über Button 'Dienstarten öffnen' zu 'dienste' (nur mit org.edit)", () => {
    const unabbildbar = [{
      ...RANGFOLGE[0],
      modellId: "geteilter-dienst-flex",
      modellName: "Geteilter Dienst",
      simulation: {
        ...RANGFOLGE[0].simulation,
        abbildung: { aufBetriebAbbildbar: false, betriebsFehlend: ["G1"] },
      },
    }];
    const setView = vi.fn();
    RT.slots = [];
    RT.wartend = [];
    RT.aufraeumen = [];
    RT.i = 0;
    const baum = Modellvergleich({
      sitz: SITZ,
      akt: { entwurfKontext: () => ({ setView }) },
      initialRangfolge: unabbildbar,
    });
    const knopf = finde(baum, (n) => n.props.onClick && textVon(n.props.children) === "Dienstarten öffnen")[0];
    expect(knopf).toBeTruthy();
    expect(knopf.props.disabled).toBeFalsy();
    knopf.props.onClick();
    expect(setView).toHaveBeenCalledTimes(1);
    expect(setView).toHaveBeenCalledWith("dienste");
  });

  it("W-OP-79: aria-label, Checkbox-Sperre während Übernahme, Vorschau-Race und Mandantenwechsel-Reset", async () => {
    const zweites = {
      ...RANGFOLGE[0],
      modellId: "drei-schicht",
      rang: 2,
      modellName: "3-Schicht-Modell",
    };
    let loeseA;
    let loeseUebernahme;
    const fetchMock = vi.fn((url, init) => {
      const rumpf = JSON.parse(init.body);
      if (url === "/api/dienstmodell/uebernehmen-vorschau") {
        if (rumpf.modellId === "fuenf-schicht") return new Promise((r) => { loeseA = r; });
        return Promise.resolve(jsonAntwort({ ok: true, vorschau: { vorschauHash: "vh-b", abDatum: "2026-12-22" } }));
      }
      if (url === "/api/dienstmodell/uebernehmen") return new Promise((r) => { loeseUebernahme = r; });
      throw new Error(`Unerwartete URL: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    let aktuellerSitz = SITZ;
    RT.slots = [];
    RT.wartend = [];
    RT.aufraeumen = [];
    const rendere = () => {
      RT.i = 0;
      const baum = Modellvergleich({ sitz: aktuellerSitz, akt: null, initialRangfolge: [RANGFOLGE[0], zweites] });
      for (const fn of RT.wartend.splice(0)) {
        const cleanup = fn();
        if (typeof cleanup === "function") RT.aufraeumen.push(cleanup);
      }
      return baum;
    };
    const knopfNachLabel = (label) => finde(rendere(), (n) => n.props.onClick && n.props["aria-label"] === label)[0];
    const checkbox = () => finde(rendere(), (n) => n.type === "input" && n.props.type === "checkbox")[0];
    try {
      rendere();
      expect(knopfNachLabel("Auswirkung prüfen: 5-Schicht-Modell")).toBeTruthy();
      expect(knopfNachLabel("Auswirkung prüfen: 3-Schicht-Modell")).toBeTruthy();

      const pA = knopfNachLabel("Auswirkung prüfen: 5-Schicht-Modell").props.onClick();
      expect(textVon(rendere())).toContain("Auswirkungsvorschau wird vom Server geladen …");
      await knopfNachLabel("Auswirkung prüfen: 3-Schicht-Modell").props.onClick();
      loeseA(jsonAntwort({ ok: true, vorschau: { vorschauHash: "vh-a-alt", abDatum: "2026-12-22" } }));
      await pA;

      const textNachRace = textVon(rendere());
      expect(textNachRace).toContain("vh-b");
      expect(textNachRace).not.toContain("vh-a-alt");
      expect(knopfNachLabel("Auswirkungsvorschau schließen: 3-Schicht-Modell")).toBeTruthy();

      checkbox().props.onChange({ target: { checked: true } });
      const uebernahme = finde(rendere(), (n) => n.props.onClick && textVon(n.props.children) === "Als Planungsgrundlage übernehmen")[0].props.onClick();
      expect(checkbox().props.disabled).toBe(true);
      loeseUebernahme(jsonAntwort({ ok: false, fehler: "Abgebrochen" }, 422));
      await uebernahme;
      expect(checkbox().props.disabled).toBe(false);

      aktuellerSitz = { ...SITZ, mandant: { ...SITZ.mandant, id: "m-2" } };
      rendere();
      const nachWechsel = textVon(rendere());
      expect(nachWechsel).not.toContain("vh-b");
      expect(nachWechsel).not.toContain("Abgebrochen");
    } finally {
      RT.aufraeumen.splice(0).forEach((fn) => fn());
    }
  });
});
