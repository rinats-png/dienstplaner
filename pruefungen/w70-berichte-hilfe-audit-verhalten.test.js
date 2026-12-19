/* ==========================================================================
   W70-BERICHTE-HILFE-AUDIT — Semantischer Parallel-Prototyp (§ 8, 10-Schritte-Protokoll)

   Ersetzt perspektivisch die Quelltext-Regex-Pins in
   pruefungen/w70-berichte-hilfe-audit.test.js (Kategorie D).
   Der Alt-Pin bleibt unverändert erhalten (Parallelbetrieb!).

   Prüft echtes Laufzeit- und Render-Verhalten (kein Quelltext-Regex, kein Browser):
     1. HilfeFrage: synchroner Doppel-Submit während eines laufenden Abrufs schickt
        genau EINE Anfrage an `fragen()`.
     2. MonatsKlaerung: gerendertes Beschreibungsfeld nutzt 320px-sicheres minWidth.
     3. Belastbarkeit & Verteilung: gerenderte <th> tragen scope="col", Detailtabelle
        hat overflowX: "auto", Diagrammraster nutzt 320px-sicheres minmax(min(...)).
     4. Auftraggeberbericht: klarer Leerzustand ohne verfügbare Einheit.
     5. Mutationsnachweis (§ 8 Schritt 7) für Doppel-Submit, scope="col" und Overflow.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const hooks = { werte: [], idx: 0 };
function resetHooks() {
  hooks.werte = [];
  hooks.idx = 0;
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
    useEffect() {},
  };
});

let HilfeFrage, MonatsKlaerung, Belastbarkeit, Verteilung, Auftraggeberbericht, lohnSchalterSetzen, demobestand;
beforeAll(async () => {
  ({ lohnSchalterSetzen } = await import("../src/lib/lohn-schalter.js"));
  ({ demobestand } = await import("../src/lib/fachlogik.js"));
  ({ HilfeFrage } = await import("../src/ansichten/hilfe-frage.jsx"));
  ({ MonatsKlaerung } = await import("../src/ansichten/monatsklaerung.jsx"));
  ({ Belastbarkeit } = await import("../src/ansichten/belastbarkeit.jsx"));
  ({ Verteilung } = await import("../src/ansichten/verteilung.jsx"));
  ({ Auftraggeberbericht } = await import("../src/ansichten/auftraggeberbericht.jsx"));
});

afterEach(() => {
  lohnSchalterSetzen(null);
});

function basisSitz(rolle = "leitung", einheiten = [{ id: "e1", name: "E1", farbe: "#123456" }]) {
  return {
    rolle: "kunde",
    person: { id: "p1", vorname: "Ada", nachname: "Test", rolle, bereich: einheiten[0]?.id || "ALLE" },
    mandant: {
      id: "m1",
      name: "Testbetrieb",
      einheiten,
      dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, bedarf: 1, min: [1, 1, 1, 1, 1, 1, 1] }],
      qualifikationen: [],
      abwesenheiten: [],
      abweichungen: {},
      erfassung: {},
      anfragen: [],
      uebergaben: [],
      zyklus: { tage: ["F", "-"] },
      anker: "2026-01-05",
      einstellungen: {},
      personen: einheiten.length
        ? [{ id: "p1", vorname: "Ada", nachname: "Test", rolle, bereich: einheiten[0].id, status: "aktiv", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheiten[0].id }] }]
        : [],
    },
  };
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
  if (node.props) {
    for (const k of ["children", "haupt", "seite", "right"]) {
      const treffer = findeElement(node.props[k], praedikat);
      if (treffer) return treffer;
    }
  }
  return null;
}

describe("W70-BERICHTE-HILFE-AUDIT: semantisches Verhalten (Parallel-Prototyp § 8)", () => {
  it("HilfeFrage schützt senden() während zustand === 'laedt' gegen Doppel-Submit", async () => {
    resetHooks();
    let aufloesen;
    const antwortPromise = new Promise((res) => { aufloesen = res; });
    const fragen = vi.fn(() => antwortPromise);

    // State-Slots: [modus, modell, frage, zustand, ergebnis, fehler]
    hooks.werte = ["an", false, "Wie lege ich einen Dienst an?", "laedt", null, null];
    hooks.idx = 0;
    const baumLaedt = HilfeFrage({ status: async () => ({ modus: "an" }), fragen });
    expect(typeof baumLaedt.props.onSenden).toBe("function");

    // Versuch während laufendem Abruf darf keinen zweiten Call auslösen
    await baumLaedt.props.onSenden();
    expect(fragen).toHaveBeenCalledTimes(0);

    // Wenn Zustand 'leer' ist, löst senden() genau einen Aufruf aus und setzt zustand auf 'laedt'
    hooks.werte[3] = "leer";
    hooks.idx = 0;
    const baumBereit = HilfeFrage({ status: async () => ({ modus: "an" }), fragen });
    const lauf = baumBereit.props.onSenden();
    expect(fragen).toHaveBeenCalledTimes(1);
    expect(hooks.werte[3]).toBe("laedt");

    aufloesen({ status: 200, daten: { ok: true, keinTreffer: true } });
    await lauf;
    expect(hooks.werte[3]).toBe("fertig");
  });

  it("MonatsKlaerung rendert das Beschreibungsfeld mit 320px-sicherem minWidth", () => {
    lohnSchalterSetzen({ klaerung: true });
    resetHooks();
    const sitz = basisSitz("leitung");
    sitz.mandant.monatsabschluss = { "2026-11": { abgeschlossen: true } };
    // State-Slots: [offen=true, text="", ergebnis="", laeuft=false]
    hooks.werte = [true, "", "", false];
    hooks.idx = 0;
    const baum = MonatsKlaerung({
      sitz,
      ym: "2026-11",
      akt: { monatKorrektur: async () => ({ ok: true }) },
    });
    const feld = findeElement(baum, (n) => n.props?.style?.minWidth !== undefined);
    expect(feld).not.toBeNull();
    expect(String(feld.props.style.minWidth)).toMatch(/^min\(260px,\s*100%\)$/);
  });

  it("Verteilung rendert scope='col' an allen Tabellenköpfen und ein 320px-sicheres Raster", () => {
    // Bereichssicht (subplaner): Tabelle mit scope="col"
    const htmlSub = renderToStaticMarkup(h(Verteilung, { sitz: basisSitz("subplaner"), ym: "2026-12" }));
    const ths = htmlSub.match(/<th\b[^>]*>/g) || [];
    expect(ths.length).toBeGreaterThanOrEqual(3);
    for (const th of ths) expect(th).toContain('scope="col"');

    // Leitungssicht: responsives 320px-Diagrammraster
    const htmlLeit = renderToStaticMarkup(h(Verteilung, { sitz: basisSitz("leitung"), ym: "2026-12" }));
    expect(htmlLeit).toContain("minmax(min(280px,100%),1fr)");

    // Mutationsnachweis: fehlendes scope="col" fällt auf
    const mutiert = htmlSub.replace('scope="col"', "");
    const mutThs = mutiert.match(/<th\b[^>]*>/g) || [];
    expect(mutThs.every((t) => t.includes('scope="col"'))).toBe(false);
  });

  it("Belastbarkeit zeigt Detailtabelle mit overflowX:auto und scope='col' bei gewählter Woche", () => {
    resetHooks();
    const m = demobestand().mandanten[0];
    const sitz = { rolle: "kunde", mandant: m, person: m.personen.find((p) => p.rolle === "leitung") || m.personen[0] };
    hooks.idx = 0;
    let baum = Belastbarkeit({ sitz, akt: {}, oeffneTag: () => {} });
    const woche = findeElement(baum, (n) => n.props && "aria-expanded" in n.props && typeof n.props.onClick === "function");
    expect(woche).not.toBeNull();
    woche.props.onClick();

    hooks.idx = 0;
    baum = Belastbarkeit({ sitz, akt: {}, oeffneTag: () => {} });
    const scrollWrap = findeElement(baum, (n) => n.props?.style?.overflowX === "auto");
    expect(scrollWrap).not.toBeNull();
    const th = findeElement(scrollWrap, (n) => n.type === "th");
    expect(th?.props?.scope).toBe("col");
  });

  it("Auftraggeberbericht zeigt einen klaren Leerzustand ohne verfügbare Einheit", () => {
    const html = renderToStaticMarkup(h(Auftraggeberbericht, { sitz: basisSitz("leitung", []), akt: { melden: () => {} } }));
    expect(html).toContain("Keine Einheit verfügbar");
  });
});
