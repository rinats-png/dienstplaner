/* W-OP-69: Deterministische F8-Schichtmodell-Analyse (POST /api/schichtmodell-analyse)
   in src/ansichten/automatisierung/Modellvergleich.jsx (54-F8).
   Kein jsdom im Repository: Hook-Ersatz analog pruefungen/modellvergleich-uebernahme.test.js. */
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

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
import { HINWEIS_SCHICHTMODELL } from "../server/lib/schichtmodell-analyse.mjs";

const AM = "2026-12-01T08:00:00.000Z";
const KI_F8_AN = {
  betrieb: { an: true, am: AM },
  funktionen: { F8: { an: true, am: AM } },
  betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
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

const F8_OK_ANTWORT = {
  ok: true,
  stichtag: "2026-12-24",
  zyklusTage: 7,
  betrachteteTage: 7,
  zustaende: ["regelkonform"],
  ebenen: {
    legalitaet: {
      ruhezeitVerletzungen: 0,
      tageUeberZehnStunden: 0,
      wochenstunden: 38,
      laengsteSerie: 4,
      serieGrenze: 6,
      serieUeberschritten: 0,
      wochenstundenUeberschritten: 0,
      nichtPruefbareDienste: 0,
    },
    machbarkeit: {
      deckungsgrad: 96.5,
      unterdeckteDienste: 0,
      bedarfStundenJeWoche: 220,
      kapazitaetStundenJeWoche: 228,
      fehlendeQualifikationsSlots: 0,
      qualifikationenNichtAusgewiesen: 0,
    },
    robustheit: {
      unterdecktBei1Ausfaellen: 0,
      unterdecktBei2Ausfaellen: 1,
      unterdecktBei3Ausfaellen: 2,
      unterdecktBeiUrlaubsspitze: 1,
      unterdecktBeiHoehererMindestbesetzung: 0,
      qualifikationsSlotsBeiEinemAusfall: 0,
    },
    wechselbelastung: {
      nachtserie: 2,
      dienstserie: 4,
      rueckwaertswechsel: 1,
      einzeldienste: 0,
      gruppen: 3,
      versatzTage: 2,
    },
    branchenmodule: null,
  },
  bewertung: [
    "Legalität: regelkonform bei Ruhezeit, Dienstlänge, Wochenstunden und Dienstserie.",
    "Machbarkeit: Deckungsgrad 96,5 %, Bedarf 220 h gegen Kapazität 228 h je Woche.",
    "Wechselbelastung: höchstens 2 Nächte und 4 Dienste am Stück, 1 Rückwärtswechsel je Zyklus.",
  ],
  hinweis: HINWEIS_SCHICHTMODELL,
};

function erstelleSitz({ rolle = "leitung", zugangRolle = rolle, personRolle = rolle, kiSteuerung = KI_F8_AN, extra = {} } = {}) {
  return {
    mandant: {
      id: "m-f8",
      name: "Testbetrieb",
      einheiten: [{ id: "e-1", name: "Gruppe A" }],
      einstellungen: kiSteuerung ? { kiSteuerung: structuredClone(kiSteuerung) } : {},
    },
    rolle,
    zugangRolle,
    person: personRolle ? { id: "p-1", rolle: personRolle } : undefined,
    ...extra,
  };
}

const finde = (n, test, aus = []) => {
  if (!n || typeof n !== "object") return aus;
  if (Array.isArray(n)) { n.forEach((x) => finde(x, test, aus)); return aus; }
  if (n.props) { if (test(n)) aus.push(n); finde(n.props.children, test, aus); }
  return aus;
};
const textVon = (c) => (Array.isArray(c) ? c.map(textVon).join("") : typeof c === "string" || typeof c === "number" ? String(c)
  : c && c.props ? textVon(c.props.children) : "");
const nachlauf = () => new Promise((r) => setTimeout(r, 0));

function jsonAntwort(daten, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => daten };
}

function aufbau(sitz, { initialRangfolge = RANGFOLGE } = {}) {
  RT.slots = [];
  RT.wartend = [];
  RT.aufraeumen = [];
  const rendere = () => {
    RT.i = 0;
    const baum = Modellvergleich({ sitz, akt: null, initialRangfolge });
    for (const fn of RT.wartend.splice(0)) {
      const cleanup = fn();
      if (typeof cleanup === "function") RT.aufraeumen.push(cleanup);
    }
    return baum;
  };
  const unmount = () => { RT.aufraeumen.splice(0).forEach((fn) => fn()); };
  return {
    rendere,
    unmount,
    f8Karte: () => finde(rendere(), (n) => n.props["data-funktion"] === "F8")[0] || null,
    text: () => textVon(rendere()),
    warte: async (n = 4) => { for (let i = 0; i < n; i++) await nachlauf(); },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("W-OP-69: Deterministische F8-Schichtmodell-Analyse in Modellvergleich", () => {
  it("sendet 0 Fetches an /api/schichtmodell-analyse, wenn F8 aus, Hauptschalter aus oder pausiert ist", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(jsonAntwort(F8_OK_ANTWORT)));
    vi.stubGlobal("fetch", fetchMock);
    for (const kiSteuerung of [
      null,
      { ...KI_F8_AN, funktionen: { F8: { an: false, am: AM } } },
      { ...KI_F8_AN, betrieb: { an: false, am: AM } },
      { ...KI_F8_AN, pause: { aktiv: true, nr: 1, am: AM, vonRolle: "betriebsrat" } },
      { ...KI_F8_AN, leitungPause: { aktiv: true, nr: 1, am: AM, vonRolle: "leitung" } },
    ]) {
      const u = aufbau(erstelleSitz({ kiSteuerung }));
      try {
        u.rendere();
        await u.warte();
        expect(u.f8Karte()).toBeNull();
      } finally {
        u.unmount();
      }
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sendet 0 Fetches bei Demo, Sicherung, Sonderzugang oder nicht berechtigter Rolle (strikt F8_ROLLEN = leitung)", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(jsonAntwort(F8_OK_ANTWORT)));
    vi.stubGlobal("fetch", fetchMock);
    const faelle = [
      erstelleSitz({ rolle: "leitung", extra: { demo: true } }),
      erstelleSitz({ rolle: "leitung", extra: { nurSicherung: true } }),
      erstelleSitz({ rolle: "leitung", extra: { intelligence: true } }),
      erstelleSitz({ rolle: "leitung", extra: { platzhalter: true } }),
      erstelleSitz({ rolle: "mitarbeiter" }),
      erstelleSitz({ rolle: "planer" }),
      erstelleSitz({ rolle: "kunde" }),
      erstelleSitz({ rolle: "betreiber", personRolle: null }),
      erstelleSitz({ rolle: "leitung", zugangRolle: "leitung", personRolle: "mitarbeiter" }),
    ];
    for (const sitz of faelle) {
      const u = aufbau(sitz);
      try {
        u.rendere();
        await u.warte();
        expect(u.f8Karte()).toBeNull();
      } finally {
        u.unmount();
      }
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fetcht POST /api/schichtmodell-analyse bei F8 an + leitung und rendert deterministische Server-Befunde ohne KI", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(jsonAntwort(F8_OK_ANTWORT)));
    vi.stubGlobal("fetch", fetchMock);
    const u = aufbau(erstelleSitz({ rolle: "leitung" }));
    try {
      u.rendere();
      await u.warte();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("/api/schichtmodell-analyse");
      expect(init.method).toBe("POST");
      expect(init.credentials).toBe("same-origin");
      expect(init.body).toBe("{}");
      expect(init.headers).toBeTruthy();

      const karte = u.f8Karte();
      expect(karte).toBeTruthy();
      expect(karte.props.className).toContain("karte-still");
      expect(karte.props["data-funktion"]).toBe("F8");

      const t = textVon(karte);
      expect(t).toContain("deterministisch, ohne KI");
      expect(t).toContain("2026-12-24");
      expect(t).toContain("regelkonform");
      expect(t).toContain("96,50 %");
      expect(t).toContain("Legalität: regelkonform bei Ruhezeit, Dienstlänge, Wochenstunden und Dienstserie.");
      expect(t).toContain(HINWEIS_SCHICHTMODELL);
    } finally {
      u.unmount();
    }
  });

  it("blendet bei HTTP 404, 403 und Netzwerkfehler still aus ohne Modellvergleich zu stören", async () => {
    for (const antwortFn of [
      () => Promise.resolve(jsonAntwort({ fehler: "Gibt es nicht." }, 404)),
      () => Promise.resolve(jsonAntwort({ fehler: "Keine Berechtigung." }, 403)),
      () => Promise.reject(new Error("offline")),
    ]) {
      vi.stubGlobal("fetch", vi.fn(antwortFn));
      const u = aufbau(erstelleSitz({ rolle: "leitung" }));
      try {
        u.rendere();
        await u.warte();
        expect(u.f8Karte()).toBeNull();
        expect(u.text()).toContain("5-Schicht-Modell");
      } finally {
        u.unmount();
      }
    }
  });

  it("zeigt bei verdeckter Kleingruppe (machbarkeit: null) ehrlich 'nicht ausgewiesen'", async () => {
    const kleinAntwort = {
      ...F8_OK_ANTWORT,
      ebenen: { ...F8_OK_ANTWORT.ebenen, machbarkeit: null, robustheit: null },
      bewertung: ["Machbarkeit und Robustheit: nicht ausgewiesen, weil die Gruppe dafür zu klein ist."],
    };
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(jsonAntwort(kleinAntwort))));
    const u = aufbau(erstelleSitz({ rolle: "leitung" }));
    try {
      u.rendere();
      await u.warte();
      const karte = u.f8Karte();
      expect(karte).toBeTruthy();
      expect(textVon(karte)).toContain("nicht ausgewiesen");
      expect(textVon(karte)).not.toContain("96,50 %");
    } finally {
      u.unmount();
    }
  });

  it("beachtet Cleanup-Wache beim Unmount vor Fetch-Abschluss", async () => {
    let aufloesen;
    vi.stubGlobal("fetch", vi.fn(() => new Promise((r) => { aufloesen = r; })));
    const u = aufbau(erstelleSitz({ rolle: "leitung" }));
    u.rendere();
    u.unmount();
    aufloesen(jsonAntwort(F8_OK_ANTWORT));
    await u.warte();
    expect(u.f8Karte()).toBeNull();
  });

  it("rendert validierte KI-Erklärung (54-F8) gekennzeichnet und HTML-escaped; weist ungültige Felder fail-closed ab", async () => {
    const mitKi = {
      ...F8_OK_ANTWORT,
      erklaerung: {
        verfuegbar: true,
        quelle: "gemini",
        text: "<script>void(0)</script> Zyklus weist 1 Rückwärtswechsel auf.",
        kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
        saetze: F8_OK_ANTWORT.bewertung,
      },
    };
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(jsonAntwort(mitKi))));
    const uOk = aufbau(erstelleSitz({ rolle: "leitung" }));
    try {
      uOk.rendere();
      await uOk.warte();
      const karte = uOk.f8Karte();
      expect(karte.props["aria-label"]).toBe("Schichtmodell-Analyse (deterministisch, mit KI-Entwurf)");
      expect(textVon(karte)).toContain("Schichtmodell-Analyse (deterministisch, mit KI-Entwurf)");
      expect(textVon(karte)).not.toContain("deterministisch, ohne KI");

      const ki = finde(karte, (n) => n.props["data-f8-erklaerung"] === "gemini")[0];
      expect(ki).toBeTruthy();
      expect(ki.props.className).toContain("p0-auto-entwurf");
      expect(finde(ki, (n) => n.props.dangerouslySetInnerHTML !== undefined)).toHaveLength(0);
      const pNode = finde(ki, (n) => n.type === "p" && typeof n.props.className === "string" && n.props.className.includes("p0-auto-entwurf-text"))[0];
      expect(pNode).toBeTruthy();
      expect(typeof pNode.props.children).toBe("string");

      const html = renderToStaticMarkup(ki);
      expect(html).toContain("KI-Entwurf · nicht veröffentlicht");
      expect(html).toContain("geprüft");
      expect(html).toContain("&lt;script&gt;void(0)&lt;/script&gt; Zyklus weist 1 Rückwärtswechsel auf.");
      expect(html).not.toContain("<script>");
    } finally {
      uOk.unmount();
    }

    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(jsonAntwort({
      ...F8_OK_ANTWORT,
      erklaerung: {
        verfuegbar: true,
        quelle: "gemini",
        text: "Vorläufiger Hinweis.",
        kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: false },
      },
    }))));
    const uUngepr = aufbau(erstelleSitz({ rolle: "leitung" }));
    try {
      uUngepr.rendere();
      await uUngepr.warte();
      const ki = finde(uUngepr.f8Karte(), (n) => n.props["data-f8-erklaerung"] === "gemini")[0];
      expect(ki).toBeTruthy();
      expect(textVon(ki)).toContain("ungeprüft");
      expect(textVon(ki)).toContain("Vorläufiger Hinweis.");
    } finally {
      uUngepr.unmount();
    }

    const ungueltigeErklaerungen = [
      { verfuegbar: false, quelle: "gemini", text: "DarfNichtErscheinen", kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } },
      { verfuegbar: true, quelle: "fremd", text: "DarfNichtErscheinen", kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } },
      { verfuegbar: true, quelle: "gemini", text: "   ", kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true } },
      { verfuegbar: true, quelle: "gemini", text: "DarfNichtErscheinen", kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: true, geprueft: true } },
      { verfuegbar: true, quelle: "gemini", text: "DarfNichtErscheinen", kennzeichnung: { kiGestuetzt: false, entwurf: true, veroeffentlicht: false, geprueft: true } },
      { verfuegbar: true, quelle: "gemini", text: "DarfNichtErscheinen", kennzeichnung: { kiGestuetzt: true, entwurf: false, veroeffentlicht: false, geprueft: true } },
    ];
    for (const erklaerung of ungueltigeErklaerungen) {
      vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(jsonAntwort({ ...F8_OK_ANTWORT, erklaerung }))));
      const uBad = aufbau(erstelleSitz({ rolle: "leitung" }));
      try {
        uBad.rendere();
        await uBad.warte();
        const karte = uBad.f8Karte();
        expect(karte.props["aria-label"]).toBe("Schichtmodell-Analyse (ohne KI)");
        expect(textVon(karte)).toContain("deterministisch, ohne KI");
        expect(finde(karte, (n) => n.props["data-f8-erklaerung"] !== undefined)).toHaveLength(0);
        expect(textVon(karte)).not.toContain("DarfNichtErscheinen");
      } finally {
        uBad.unmount();
      }
    }
  });
});
