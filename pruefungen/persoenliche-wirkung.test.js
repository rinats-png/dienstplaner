/* ==========================================================================
   Wirkung der persönlichen Einstellungen „Startansicht“ und „Bewegung reduzieren“
   (src/app/persoenliche-wirkung.js; Pin src/App.jsx genehmigt 2026-12-01, docs/acc45/WP48-KONFLIKT-ARCHITEKTUR.md 12.5)

   A  startansichtFuer je Rolle (Leitung, Planung, Kundenrolle, Demo, Schichtverantwortung, Betriebsrat, Beschäftigte,
      Betreiber): erlaubte Ansicht öffnet; gesperrte, unbekannte, leere oder veraltete öffnet nie etwas (bleibt „start“).
   B  Haken: einmal je Anmeldung (je Person), nicht bei jedem Neuzeichnen; Wurzelklasse an/aus, Leeren entfernt sie.
   C  Gleichlauf: die Regeln unter html.weniger-bewegung sind dieselben wie im prefers-reduced-motion-Block von App.jsx und
      von src/v4/app-stil.js; der Systemblock bleibt unverändert.
   D  App.jsx: genau die zwei genehmigten Zeilen, der Haken vor dem Effekt der Manifest-Verknüpfungen.
   Ohne DOM und ohne Uhr: React-Haken über eine kleine Nachbildung (vi.mock), Wurzel als Attrappe.
   Aufruf: TZ=UTC npx vitest run pruefungen/persoenliche-wirkung.test.js
   ========================================================================== */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";

/* Nachbildung von useRef/useEffect: Effekte laufen sofort, wenn sich eine Abhängigkeit geändert hat; Aufräumen davor. */
const haken = { refs: [], effekte: [], i: 0, j: 0 };
vi.mock("react", () => ({
  useRef: (v) => { const k = haken.i++; if (!haken.refs[k]) haken.refs[k] = { current: v }; return haken.refs[k]; },
  useEffect: (f, deps) => {
    const k = haken.j++;
    const alt = haken.effekte[k];
    if (alt && deps && alt.deps.length === deps.length && deps.every((d, n) => Object.is(d, alt.deps[n]))) return;
    if (alt && typeof alt.aufraeumen === "function") alt.aufraeumen();
    haken.effekte[k] = { deps: deps || [], aufraeumen: f() };
  },
  useLayoutEffect: (f, deps) => {
    const k = haken.j++;
    const alt = haken.effekte[k];
    if (alt && deps && alt.deps.length === deps.length && deps.every((d, n) => Object.is(d, alt.deps[n]))) return;
    if (alt && typeof alt.aufraeumen === "function") alt.aufraeumen();
    haken.effekte[k] = { deps: deps || [], aufraeumen: f() };
  },
}));

const W = await import("../src/app/persoenliche-wirkung.js");
const T = await import("../src/v4/thema.js");
const { NAV_KUNDE } = await import("../src/app/navigation.js");

/** Sitzung wie in App.jsx: Rolle der Person, Betrieb mit Standardrechten (keine eigene Matrix). */
const sitzung = (rolle, mehr = {}, sitzMehr = {}) => ({ rolle, person: { id: `p-${rolle}`, rolle, bereich: rolle === "subplaner" ? "e1" : "ALLE",
  imSchichtdienst: true, ...mehr }, mandant: { id: "m1", pakete: [] }, ...sitzMehr });
const ROLLEN = {
  Leitung: sitzung("leitung"), Planung: sitzung("planer"), Kundenrolle: sitzung("leitung", {}, { zugangRolle: "kunde" }),
  Demo: sitzung("leitung", {}, { demo: true }), Schichtverantwortung: sitzung("subplaner"), Betriebsrat: sitzung("betriebsrat"),
  Beschaeftigte: sitzung("mitarbeiter"),
};
const mit = (s, startansicht) => ({ ...s, person: { ...s.person, startansicht } });

describe("A startansichtFuer je Rolle", () => {
  for (const [name, s] of Object.entries(ROLLEN)) {
    it(`${name}: jede in der Navigation erlaubte Ansicht öffnet, jede gesperrte nicht`, async () => {
      const { ansichtErlaubt } = await import("../src/app/navigation.js");
      let erlaubt = 0, gesperrt = 0;
      for (const [id, , recht] of NAV_KUNDE) {
        if (id === "start") continue;
        const darf = ansichtErlaubt(s, recht);
        expect(W.startansichtFuer(mit(s, id)), `${name} → ${id}`).toBe(darf ? id : null);
        if (darf) erlaubt += 1; else gesperrt += 1;
      }
      expect(erlaubt, `${name}: mindestens eine erlaubte Ansicht`).toBeGreaterThan(0);
      if (name !== "Leitung" && name !== "Demo") expect(gesperrt, `${name}: mindestens eine gesperrte Ansicht`).toBeGreaterThan(0);
    });
  }
  it("Beschäftigte mit veraltetem Wert einer Leitungsansicht (Betrieb): nichts öffnet", () => {
    expect(W.startansichtFuer(mit(ROLLEN.Beschaeftigte, "betrieb"))).toBeNull();
    expect(W.startansichtFuer(mit(ROLLEN.Leitung, "betrieb"))).toBe("betrieb");
  });
  it("leer, „start“, unbekannt, kein Text, ohne Betrieb (Betreiber), ohne Person: null", () => {
    for (const w of [undefined, null, "", "start", "gibtsnicht", "__proto__", 7, { id: "plan" }])
      expect(W.startansichtFuer(mit(ROLLEN.Leitung, w)), String(w)).toBeNull();
    expect(W.startansichtFuer({ rolle: "betreiber", person: { id: "b", startansicht: "plan" }, mandant: null })).toBeNull();
    expect(W.startansichtFuer({ rolle: "leitung", person: null, mandant: { id: "m1" } })).toBeNull();
    expect(W.startansichtFuer(null)).toBeNull();
  });
});

describe("B Haken usePersoenlicheWirkung", () => {
  let wurzel;
  beforeEach(() => {
    haken.refs = []; haken.effekte = [];
    const klassen = new Set();
    wurzel = { classList: { toggle: (k, an) => (an ? klassen.add(k) : klassen.delete(k)), contains: (k) => klassen.has(k) } };
    vi.stubGlobal("document", { documentElement: wurzel });
  });
  const zeichnen = (sitz, setView) => { haken.i = 0; haken.j = 0; W.usePersoenlicheWirkung(sitz, setView); };

  it("Startansicht einmal je Anmeldung; weiteres Neuzeichnen und Wertänderung derselben Person öffnen nichts erneut", () => {
    const setView = vi.fn();
    zeichnen(mit(ROLLEN.Planung, "plan"), setView);
    zeichnen(mit(ROLLEN.Planung, "plan"), setView);
    zeichnen(mit(ROLLEN.Planung, "jahr"), setView);
    expect(setView.mock.calls).toEqual([["plan"]]);
    /* Andere Person (neue Anmeldung): wieder einmal. */
    zeichnen({ ...mit(ROLLEN.Leitung, "betrieb"), person: { ...ROLLEN.Leitung.person, id: "zweite", startansicht: "betrieb" } }, setView);
    expect(setView.mock.calls).toEqual([["plan"], ["betrieb"]]);
  });
  it("gesperrte oder leere Startansicht: setView wird nie gerufen (bleibt „start“)", () => {
    const setView = vi.fn();
    zeichnen(mit(ROLLEN.Beschaeftigte, "betrieb"), setView);
    zeichnen(mit({ ...ROLLEN.Leitung, person: { ...ROLLEN.Leitung.person, id: "l2" } }, ""), setView);
    zeichnen(null, setView);
    expect(setView).not.toHaveBeenCalled();
  });
  it("Bewegung reduzieren: Klasse an, beim Leeren (false, fehlt, kein Wahrheitswert) wieder aus", () => {
    const setView = () => {};
    const s = (w) => ({ ...ROLLEN.Beschaeftigte, person: { ...ROLLEN.Beschaeftigte.person, wenigerBewegung: w } });
    zeichnen(s(true), setView);
    expect(wurzel.classList.contains(W.WENIGER_BEWEGUNG_KLASSE)).toBe(true);
    zeichnen(s(false), setView);
    expect(wurzel.classList.contains(W.WENIGER_BEWEGUNG_KLASSE)).toBe(false);
    zeichnen(s(true), setView);
    zeichnen(s(undefined), setView);
    expect(wurzel.classList.contains(W.WENIGER_BEWEGUNG_KLASSE)).toBe(false);
    zeichnen(s("ja"), setView);
    expect(wurzel.classList.contains(W.WENIGER_BEWEGUNG_KLASSE), "nur true wirkt").toBe(false);
    zeichnen(s(true), setView);
    zeichnen(null, setView);   // abgemeldet
    expect(wurzel.classList.contains(W.WENIGER_BEWEGUNG_KLASSE)).toBe(false);
  });
  it("ohne Dokument (Server-Rendern): kein Fehler", () => {
    vi.stubGlobal("document", undefined);
    expect(() => W.wenigerBewegungSetzen(true)).not.toThrow();
  });
});

describe("C Gleichlauf der CSS-Regeln", () => {
  const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  const stil = readFileSync(new URL("../src/v4/app-stil.js", import.meta.url), "utf8");
  const block = (text, kopf) => { const i = text.indexOf(kopf); const a = text.indexOf("{", i); let t = 1, j = a + 1;
    for (; t > 0; j++) { if (text[j] === "{") t++; else if (text[j] === "}") t--; } return text.slice(a + 1, j - 1); };
  const regeln = (css) => [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((m) => [m[1].trim().replace(/\s+/g, " "), m[2].replace(/\s+/g, " ").trim()]);
  it("jede Regel des Systemblocks in App.jsx steht unter html.weniger-bewegung (gleicher Wähler, gleiche Erklärung)", () => {
    const system = regeln(block(app, "@media (prefers-reduced-motion: reduce){"));
    expect(system.length).toBe(5);
    const eigen = regeln(stil.slice(stil.indexOf("html.weniger-bewegung *")));
    for (const [w, d] of system) expect(eigen, w).toContainEqual([`html.weniger-bewegung ${w}`, d]);
  });
  it("auch die Regel des V4-Blocks (Knöpfe, Navigation); der Systemblock steht weiter da", () => {
    const v4 = regeln(block(stil, "@media (prefers-reduced-motion: reduce){"));
    expect(v4).toEqual([["html[data-v4-app] .btn, html[data-v4-app] .slink", "transition:none;"]]);
    expect(stil).toContain("html.weniger-bewegung[data-v4-app] .btn, html.weniger-bewegung[data-v4-app] .slink{transition:none;}");
    expect(app).toContain("@media (prefers-reduced-motion: reduce){");
  });
});

describe("D App.jsx: genau die genehmigten zwei Zeilen", () => {
  const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
  it("Import und Aufruf je genau einmal, der Aufruf vor dem Effekt der Manifest-Verknüpfungen", () => {
    const imp = 'import { usePersoenlicheWirkung } from "./app/persoenliche-wirkung.js";';
    const ruf = "  usePersoenlicheWirkung(sitz, setView);";
    expect(app.split(imp).length).toBe(2);
    expect(app.split(ruf).length).toBe(2);
    expect(app.indexOf(ruf)).toBeLessThan(app.indexOf("const verknuepfungErledigt = useRef(false);"));
    expect(app.indexOf(ruf)).toBeGreaterThan(app.indexOf("const sitz = useMemo("));
  });
});

describe("E Glasintensität (thema.js und persoenliche-wirkung.js)", () => {
  let speicher;
  let attrs;
  let dok;
  beforeEach(() => {
    speicher = new Map();
    attrs = new Map();
    dok = {
      documentElement: {
        setAttribute: (k, v) => attrs.set(k, v),
        removeAttribute: (k) => attrs.delete(k),
        getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
        classList: { toggle: () => {} },
      },
    };
    vi.stubGlobal("document", dok);
    vi.stubGlobal("localStorage", {
      getItem: (k) => (speicher.has(k) ? speicher.get(k) : null),
      setItem: (k, v) => speicher.set(k, String(v)),
    });
    haken.refs = []; haken.effekte = []; haken.i = 0; haken.j = 0;
  });

  it("v4GlasAufloesen: gültige Werte bleiben, Unbekanntes/Fehlendes fällt auf standard zurück", () => {
    expect(T.v4GlasAufloesen("dezent")).toBe("dezent");
    expect(T.v4GlasAufloesen("standard")).toBe("standard");
    expect(T.v4GlasAufloesen("intensiv")).toBe("intensiv");
    for (const x of [null, undefined, "", "stark", 42]) expect(T.v4GlasAufloesen(x)).toBe("standard");
  });

  it("v4GlasMerken/v4GlasGemerkt: speichert unter centric.glas, ignoriert Unbekanntes", () => {
    expect(T.v4GlasGemerkt()).toBeNull();
    T.v4GlasMerken("intensiv");
    expect(speicher.get("centric.glas")).toBe("intensiv");
    expect(T.v4GlasGemerkt()).toBe("intensiv");
    T.v4GlasMerken("ungueltig");
    expect(T.v4GlasGemerkt()).toBe("intensiv");
    T.v4GlasMerken("standard");
    expect(T.v4GlasGemerkt()).toBe("standard");
  });

  it("v4GlasAnwenden & glasIntensitaetSetzen: Attribut für dezent/intensiv, entfernt für standard", () => {
    expect(T.v4GlasAnwenden("dezent")).toBe("dezent");
    expect(attrs.get("data-c15-glas")).toBe("dezent");
    expect(W.glasIntensitaetSetzen("intensiv")).toBe("intensiv");
    expect(attrs.get("data-c15-glas")).toBe("intensiv");
    expect(T.v4GlasAnwenden("standard")).toBe("standard");
    expect(attrs.has("data-c15-glas")).toBe(false);
    // Ohne Argument liest es den Gerätespeicher
    T.v4GlasMerken("dezent");
    expect(T.v4GlasAnwenden()).toBe("dezent");
    expect(attrs.get("data-c15-glas")).toBe("dezent");
  });

  it("usePersoenlicheWirkung: wendet Personeneinstellung an und behält beim Betreiber die Gerätewahl", () => {
    const zeichnen = (sitz) => { haken.i = 0; haken.j = 0; W.usePersoenlicheWirkung(sitz, () => {}); };
    zeichnen({ ...ROLLEN.Beschaeftigte, person: { ...ROLLEN.Beschaeftigte.person, glasIntensitaet: "intensiv" } });
    expect(attrs.get("data-c15-glas")).toBe("intensiv");
    expect(T.v4GlasGemerkt()).toBe("intensiv");
    // Betreiber ohne sitz.person behält Gerätewahl
    T.v4GlasMerken("dezent");
    zeichnen({ ...ROLLEN.Betreiber, person: null });
    expect(attrs.get("data-c15-glas")).toBe("dezent");
    expect(T.v4GlasGemerkt()).toBe("dezent");
  });
});
