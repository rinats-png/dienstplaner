/* ==========================================================================
   Regressionstest: Auth-Header (`sitzungsKopf()`) & Rollen-/Opt-in-Guards
   in `TabletNachbesetzung` und `TabletModellvergleich` (W4 Tablet-Auth).
   ========================================================================== */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const PRUEFMERKMAL = "w4-tablet-bearer-token";

const speicherState = vi.hoisted(() => ({
  zugang: null,
  token: null,
}));

vi.mock("../src/speicher.js", () => ({
  zugangsdaten: () => speicherState.zugang,
  sitzungsKopf: (extra = null) => ({
    "content-type": "application/json",
    ...(speicherState.token ? { authorization: `Bearer ${speicherState.token}` } : {}),
    ...(extra || {}),
  }),
}));

const hookState = vi.hoisted(() => ({
  slots: [],
  cursor: 0,
  effects: [],
  cleanups: [],
}));

function resetHooks() {
  for (const cleanup of hookState.cleanups) {
    if (typeof cleanup === "function") cleanup();
  }
  hookState.slots = [];
  hookState.cursor = 0;
  hookState.effects = [];
  hookState.cleanups = [];
}

function depsGleich(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!Object.is(a[i], b[i])) return false;
  }
  return true;
}

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useState(init) {
      const idx = hookState.cursor++;
      if (!(idx in hookState.slots)) {
        hookState.slots[idx] = { value: typeof init === "function" ? init() : init };
      }
      const slot = hookState.slots[idx];
      const setState = (next) => {
        slot.value = typeof next === "function" ? next(slot.value) : next;
      };
      return [slot.value, setState];
    },
    useRef(init) {
      const idx = hookState.cursor++;
      if (!(idx in hookState.slots)) {
        hookState.slots[idx] = { current: init };
      }
      return hookState.slots[idx];
    },
    useMemo(fn, deps) {
      const idx = hookState.cursor++;
      const prev = hookState.slots[idx];
      if (!prev || !depsGleich(prev.deps, deps)) {
        hookState.slots[idx] = { value: fn(), deps };
      }
      return hookState.slots[idx].value;
    },
    useCallback(fn, deps) {
      const idx = hookState.cursor++;
      const prev = hookState.slots[idx];
      if (!prev || !depsGleich(prev.deps, deps)) {
        hookState.slots[idx] = { value: fn, deps };
      }
      return hookState.slots[idx].value;
    },
    useEffect(fn, deps) {
      const idx = hookState.cursor++;
      const prev = hookState.slots[idx];
      if (!prev || !depsGleich(prev.deps, deps)) {
        hookState.slots[idx] = { deps };
        hookState.effects.push(fn);
      }
    },
  };
});

import { TabletNachbesetzung } from "../src/tablet/TabletNachbesetzung.jsx";
import { auswertungSchalterSetzen } from "../src/lib/auswertung-schalter.js";
import { TabletModellvergleich } from "../src/tablet/TabletModellvergleich.jsx";

function renderMitHooks(Komponente, props) {
  hookState.cursor = 0;
  hookState.effects = [];
  const tree = Komponente(props);
  for (const eff of hookState.effects) {
    const cleanup = eff();
    if (typeof cleanup === "function") hookState.cleanups.push(cleanup);
  }
  return tree;
}

function findeAlle(knoten, bed, out = []) {
  if (!knoten || typeof knoten !== "object") return out;
  if (Array.isArray(knoten)) {
    for (const k of knoten) findeAlle(k, bed, out);
    return out;
  }
  if (bed(knoten)) out.push(knoten);
  if (knoten.props && knoten.props.children !== undefined) {
    findeAlle(knoten.props.children, bed, out);
  }
  return out;
}

function knotenText(knoten) {
  if (knoten === null || knoten === undefined || typeof knoten === "boolean") return "";
  if (typeof knoten === "string" || typeof knoten === "number") return String(knoten);
  if (Array.isArray(knoten)) return knoten.map(knotenText).join("");
  if (knoten.props && knoten.props.children !== undefined) return knotenText(knoten.props.children);
  return "";
}

async function flushMikrotasks() {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
}

function basisMandant({ ausfallketteAn = false } = {}) {
  return {
    id: "m-w4-test",
    name: "Testbetrieb W4",
    einheitLabel: "Team",
    einstellungen: {
      sollWochenstunden: 38.5,
      ruhezeit: 11,
      urlaubTage: 30,
      ...(ausfallketteAn ? { ausfallkette: { an: true } } : {}),
    },
    standorte: [{ id: "st-1", name: "Nord" }],
    einheiten: [{ id: "e-1", name: "Team A", standortId: "st-1" }],
    dienstarten: [{ id: "F", name: "Frühdienst", kurz: "F", start: "06:00", ende: "14:00" }],
    qualifikationen: [],
    zyklus: { wochen: 1, tage: ["F", "F", "F", "F", "F", "-", "-"] },
    personen: [
      { id: "p-leit", vorname: "Lina", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", einheit: "e-1" },
      { id: "p-plan", vorname: "Paul", nachname: "Planer", rolle: "planer", bereich: "ALLE", einheit: "e-1" },
      { id: "p-sub", vorname: "Sven", nachname: "Sub", rolle: "subplaner", bereich: "e-1", einheit: "e-1" },
      { id: "p-ma", vorname: "Mila", nachname: "Mitarbeit", rolle: "mitarbeiter", bereich: "e-1", einheit: "e-1" },
      { id: "p-br", vorname: "Bea", nachname: "Rat", rolle: "betriebsrat", bereich: "ALLE", einheit: "e-1" },
    ],
    abwesenheiten: [],
    anfragen: [],
    abweichungen: {},
    nachweise: [],
    schichtmodelle: [],
  };
}

function beispielKette() {
  return {
    id: "k-w4-1",
    datum: "2026-12-22",
    dienstId: "F",
    einheitId: "e-1",
    soll: 2,
    fehlt: 1,
    dringlichkeit: "kritisch",
    status: "WARTET_ANTWORT",
    expiresAt: "2026-12-20T14:00:00.000Z",
    rangliste: [{ personId: "p-ma", status: "aktiv" }],
    offeneAnfragen: [{ personId: "p-ma", expiresAt: "2026-12-20T14:00:00.000Z" }],
  };
}

function beispielRangfolge() {
  return [
    {
      rang: 1,
      modellId: "fuenf-schicht",
      modellName: "5-Schicht-System",
      status: "empfohlen",
      gesamtScore: 91.4,
      harteBlocker: [],
      erklaerSaetze: ["Deckungsgrad 96,5 %."],
      simulation: {
        besetzung: { status: "gemessen", deckungsgradPct: 96.5, slotsGesamt: 40, unterdeckteSchichten: 0, leereSchichten: 0, qualifikationsLuecken: 0 },
        zuordnung: { regulaerAnzahl: 10, reserveAnzahl: 2 },
        legalitaet: { ruhezeitVerletzungen: 0, tageUeberZehnStunden: 0, wochenstundenUeberschritten: 0, serieUeberschritten: 0 },
        sollzeit: { modellWochenstunden: 38.5, sollWochenstunden: 38.5, abweichungWochenstunden: 0, freischichtenVorschlagJahr: 0 },
        stresstest: [{ anteil: 0, modus: "gleichmaessig", betroffenAnzahl: 0, unterdeckteSchichten: 0, leereSchichten: 0, qualLuecken: 0, haltbar: true }],
      },
    },
  ];
}

function mockResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => "2026-12-20T12:00:00.000Z" },
    json: async () => body,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime("2026-12-20T12:00:00.000Z");
  speicherState.token = PRUEFMERKMAL;
  speicherState.zugang = { rolle: "leitung", demo: false };
  resetHooks();
});

afterEach(() => {
  resetHooks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("TabletNachbesetzung — Auth-Header & Guards", () => {
  beforeEach(() => {
    auswertungSchalterSetzen({ ausfallketteMaster: true });
  });

  afterEach(() => {
    auswertungSchalterSetzen(null);
  });

  it("sendet Authorization: Bearer über sitzungsKopf() bei GET status und POST steuern", async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === "/api/ausfallkette-status") {
        return mockResponse({ ok: true, serverZeit: "2026-12-20T12:00:00.000Z", ketten: [beispielKette()] });
      }
      if (url === "/api/ausfallkette-steuern") {
        return mockResponse({ ok: true });
      }
      return mockResponse({ ok: false }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    const m = basisMandant({ ausfallketteAn: true });
    const sitz = { rolle: "kunde", zugangRolle: "leitung", mandant: m, person: m.personen[0] };

    renderMitHooks(TabletNachbesetzung, { sitz });
    await flushMikrotasks();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [statusUrl, statusInit] = fetchMock.mock.calls[0];
    expect(statusUrl).toBe("/api/ausfallkette-status");
    expect(statusInit.method).toBe("GET");
    expect(statusInit.credentials).toBe("same-origin");
    expect(statusInit.headers.authorization).toBe(`Bearer ${PRUEFMERKMAL}`);

    // Re-Render mit geladenen Server-Ketten und Steueraktion auslösen
    const tree = renderMitHooks(TabletNachbesetzung, { sitz });
    const pauseBtn = findeAlle(tree, (el) => el.props && typeof el.props.onClick === "function" && knotenText(el).includes("Suche pausieren"))[0];
    expect(pauseBtn).toBeTruthy();

    await pauseBtn.props.onClick();
    await flushMikrotasks();

    const steuerCall = fetchMock.mock.calls.find(([u]) => u === "/api/ausfallkette-steuern");
    expect(steuerCall).toBeTruthy();
    expect(steuerCall[1].method).toBe("POST");
    expect(steuerCall[1].credentials).toBe("same-origin");
    expect(steuerCall[1].headers["content-type"]).toBe("application/json");
    expect(steuerCall[1].headers.authorization).toBe(`Bearer ${PRUEFMERKMAL}`);
    expect(JSON.parse(steuerCall[1].body)).toEqual({ ketteId: "k-w4-1", aktion: "pause" });
  });

  it("setzt ohne Betriebs-Opt-in (ausfallkette.an !== true) keinen GET-Request ab", async () => {
    const fetchMock = vi.fn(async () => mockResponse({ ok: true, ketten: [] }));
    vi.stubGlobal("fetch", fetchMock);

    const m = basisMandant({ ausfallketteAn: false });
    const sitz = { rolle: "kunde", zugangRolle: "leitung", mandant: m, person: m.personen[0] };
    renderMitHooks(TabletNachbesetzung, { sitz });
    await flushMikrotasks();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["sitz.demo", { demo: true }, { rolle: "leitung" }, "p-leit"],
    ["zugangsdaten.demo", {}, { rolle: "leitung", demo: true }, "p-leit"],
    ["sitz.nurSicherung", { nurSicherung: true }, { rolle: "leitung" }, "p-leit"],
    ["zugangsdaten.nurSicherung", {}, { rolle: "leitung", nurSicherung: true }, "p-leit"],
    ["sitz.intelligence", { intelligence: true }, { rolle: "leitung" }, "p-leit"],
    ["sitz.platzhalter", { platzhalter: true }, { rolle: "leitung" }, "p-leit"],
    ["zugangsdaten.intelligence", {}, { rolle: "leitung", intelligence: true }, "p-leit"],
    ["zugangsdaten.platzhalter", {}, { rolle: "leitung", platzhalter: true }, "p-leit"],
    ["Rolle mitarbeiter", { zugangRolle: "mitarbeiter" }, { rolle: "mitarbeiter" }, "p-ma"],
    ["Rolle betriebsrat", { zugangRolle: "betriebsrat" }, { rolle: "betriebsrat" }, "p-br"],
    ["Zugangsrolle mitarbeiter trotz Leitungsperson", { zugangRolle: "mitarbeiter" }, { rolle: "mitarbeiter" }, "p-leit"],
    ["Zugangsrolle betriebsrat trotz Leitungsperson", { zugangRolle: "betriebsrat" }, { rolle: "betriebsrat" }, "p-leit"],
  ])("setzt bei %s keinen /api/ausfallkette-status-Request ab", async (_name, sitzExtra, zugang, personId) => {
    const fetchMock = vi.fn(async () => mockResponse({ ok: true, ketten: [] }));
    vi.stubGlobal("fetch", fetchMock);
    speicherState.zugang = zugang;

    const m = basisMandant({ ausfallketteAn: true });
    const person = m.personen.find((p) => p.id === personId);
    const sitz = { rolle: "kunde", mandant: m, person, ...sitzExtra };

    renderMitHooks(TabletNachbesetzung, { sitz });
    await flushMikrotasks();

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("TabletModellvergleich — Auth-Header & Guards", () => {
  it("sendet Authorization: Bearer über sitzungsKopf() bei vergleichen, uebernehmen-vorschau und uebernehmen", async () => {
    const fetchMock = vi.fn(async (url) => {
      if (url === "/api/dienstmodell/vergleichen") {
        return mockResponse({ ok: true, rangfolge: beispielRangfolge(), meta: { seed: 42 } });
      }
      if (url === "/api/dienstmodell/uebernehmen-vorschau") {
        return mockResponse({
          ok: true,
          vorschau: { betroffenePersonen: 5, reservePoolUnveraendert: 1, deckungsgradVorher: 90, deckungsgradNachher: 96.5, vorschauHash: "hash-w4" },
        });
      }
      if (url === "/api/dienstmodell/uebernehmen") {
        return mockResponse({ ok: true, uebernommen: { name: "5-Schicht-System" }, rueckweg: null });
      }
      return mockResponse({ ok: false }, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    const m = basisMandant();
    const sitz = { rolle: "kunde", zugangRolle: "leitung", mandant: m, person: m.personen[0] };

    renderMitHooks(TabletModellvergleich, { sitz });
    expect(fetchMock).not.toHaveBeenCalled();

    vi.advanceTimersByTime(150);
    await flushMikrotasks();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [vergleichUrl, vergleichInit] = fetchMock.mock.calls[0];
    expect(vergleichUrl).toBe("/api/dienstmodell/vergleichen");
    expect(vergleichInit.method).toBe("POST");
    expect(vergleichInit.credentials).toBe("same-origin");
    expect(vergleichInit.headers["content-type"]).toBe("application/json");
    expect(vergleichInit.headers.authorization).toBe(`Bearer ${PRUEFMERKMAL}`);

    // Modell übernehmen -> Vorschau laden
    let tree = renderMitHooks(TabletModellvergleich, { sitz });
    const vorschauBtn = findeAlle(tree, (el) => el.props && typeof el.props.onClick === "function" && knotenText(el).trim() === "Modell übernehmen")[0];
    expect(vorschauBtn).toBeTruthy();

    await vorschauBtn.props.onClick();
    await flushMikrotasks();

    const vorschauCall = fetchMock.mock.calls.find(([u]) => u === "/api/dienstmodell/uebernehmen-vorschau");
    expect(vorschauCall).toBeTruthy();
    expect(vorschauCall[1].headers["content-type"]).toBe("application/json");
    expect(vorschauCall[1].headers.authorization).toBe(`Bearer ${PRUEFMERKMAL}`);

    // Checkliste anhaken -> verbindlich übernehmen
    tree = renderMitHooks(TabletModellvergleich, { sitz });
    const check = findeAlle(tree, (el) => el.type === "input" && el.props && el.props.type === "checkbox")[0];
    expect(check).toBeTruthy();
    check.props.onChange({ target: { checked: true } });

    tree = renderMitHooks(TabletModellvergleich, { sitz });
    const uebernehmenBtn = findeAlle(tree, (el) => el.props && typeof el.props.onClick === "function" && knotenText(el).trim() === "Verbindlich übernehmen")[0];
    expect(uebernehmenBtn).toBeTruthy();

    await uebernehmenBtn.props.onClick();
    await flushMikrotasks();

    const uebernehmenCall = fetchMock.mock.calls.find(([u]) => u === "/api/dienstmodell/uebernehmen");
    expect(uebernehmenCall).toBeTruthy();
    expect(uebernehmenCall[1].headers["content-type"]).toBe("application/json");
    expect(uebernehmenCall[1].headers.authorization).toBe(`Bearer ${PRUEFMERKMAL}`);
  });

  it("erlaubt Planer den Vergleich mit Auth-Header, blendet Übernahme aber aus", async () => {
    const fetchMock = vi.fn(async () => mockResponse({ ok: true, rangfolge: beispielRangfolge(), meta: { seed: 7 } }));
    vi.stubGlobal("fetch", fetchMock);
    speicherState.zugang = { rolle: "planer", demo: false };

    const m = basisMandant();
    const sitz = { rolle: "kunde", zugangRolle: "planer", mandant: m, person: m.personen[1] };

    renderMitHooks(TabletModellvergleich, { sitz });
    vi.advanceTimersByTime(150);
    await flushMikrotasks();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].headers.authorization).toBe(`Bearer ${PRUEFMERKMAL}`);

    const tree = renderMitHooks(TabletModellvergleich, { sitz });
    const vorschauBtns = findeAlle(tree, (el) => el.props && typeof el.props.onClick === "function" && knotenText(el).trim() === "Modell übernehmen");
    expect(vorschauBtns).toHaveLength(0);
  });

  it.each([
    ["sitz.demo", { demo: true }, { rolle: "leitung" }, "p-leit"],
    ["zugangsdaten.demo", {}, { rolle: "leitung", demo: true }, "p-leit"],
    ["sitz.nurSicherung", { nurSicherung: true }, { rolle: "leitung" }, "p-leit"],
    ["zugangsdaten.nurSicherung", {}, { rolle: "leitung", nurSicherung: true }, "p-leit"],
    ["sitz.intelligence", { intelligence: true }, { rolle: "leitung" }, "p-leit"],
    ["sitz.platzhalter", { platzhalter: true }, { rolle: "leitung" }, "p-leit"],
    ["zugangsdaten.intelligence", {}, { rolle: "leitung", intelligence: true }, "p-leit"],
    ["zugangsdaten.platzhalter", {}, { rolle: "leitung", platzhalter: true }, "p-leit"],
    ["Rolle subplaner", { zugangRolle: "subplaner" }, { rolle: "subplaner" }, "p-sub"],
    ["Rolle mitarbeiter", { zugangRolle: "mitarbeiter" }, { rolle: "mitarbeiter" }, "p-ma"],
    ["Rolle betriebsrat", { zugangRolle: "betriebsrat" }, { rolle: "betriebsrat" }, "p-br"],
    ["Zugangsrolle kunde mit Mitarbeiter-Person", { zugangRolle: "kunde" }, { rolle: "kunde" }, "p-ma"],
  ])("setzt bei %s keinen Auto-Fetch auf /api/dienstmodell/vergleichen ab", async (_name, sitzExtra, zugang, personId) => {
    const fetchMock = vi.fn(async () => mockResponse({ ok: true, rangfolge: [] }));
    vi.stubGlobal("fetch", fetchMock);
    speicherState.zugang = zugang;

    const m = basisMandant();
    const person = m.personen.find((p) => p.id === personId);
    const sitz = { rolle: "kunde", mandant: m, person, ...sitzExtra };

    const tree = renderMitHooks(TabletModellvergleich, { sitz });
    vi.advanceTimersByTime(300);
    await flushMikrotasks();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(knotenText(tree)).toContain("Noch keine Simulationsergebnisse verfügbar.");
    expect(knotenText(tree)).toContain("nur für Leitung, Planung und Betreiber außerhalb des Demo-Modus verfügbar");
  });
});
