/* ==========================================================================
   Crystal 1.6 — W-C03 (Smartphone & Mobile Nutzerführung), D-06 (.menue über
   .tabbar im Querformat), D-07 (eingeklappte Tourleiste auf 390×844) &
   1440-px-Betreiber-Unterleiste.
   Ohne Live-Uhr, ohne Netz, ohne Browser.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MHeute } from "../src/ansichten/mobil.jsx";
import { gestaltStil } from "../src/gestalt/stil.js";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");
const ohneKommentar = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");

function basisMandant() {
  return {
    id: "m-test",
    name: "Testbetrieb",
    bundesland: "BE",
    einheitLabel: "Wohnbereich",
    einheiten: [{ id: "e1", name: "WB 1", versatz: 0 }],
    dienstarten: [{
      id: "F",
      name: "Früh",
      kurz: "F",
      start: "06:00",
      ende: "14:00",
      pause: 30,
      ort: "Haus A",
      farbe: "#1f4e99",
      mindest: [2, 2, 2, 2, 2, 2, 2],
    }],
    qualifikationen: [],
    personen: [
      { id: "p-leit", vorname: "Lina", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", wochenstunden: 40, qualifikationen: [], imSchichtdienst: true, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "p-plan", vorname: "Paul", nachname: "Planer", rolle: "planer", bereich: "ALLE", wochenstunden: 38, qualifikationen: [], imSchichtdienst: true, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "p-sub", vorname: "Sina", nachname: "Sub", rolle: "subplaner", bereich: "e1", wochenstunden: 38, qualifikationen: [], imSchichtdienst: true, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "p-ma", vorname: "Mila", nachname: "Mitarbeit", rolle: "mitarbeiter", wochenstunden: 35, qualifikationen: [], imSchichtdienst: true, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
      { id: "p-fremd", vorname: "Finn", nachname: "Fremd", rolle: "mitarbeiter", wochenstunden: 35, qualifikationen: [], imSchichtdienst: true, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    ],
    zyklus: { tage: ["F"] },
    anker: "2026-01-05",
    abweichungen: {},
    abwesenheiten: [],
    ausschreibungen: [{ id: "aus-1", datum: "2026-12-29", dienstId: "F", status: "offen", bewerbungen: [] }],
    anfragen: [
      { id: "req-own", typ: "abwesenheit", art: "urlaub", status: "offen", personId: "p-ma", von: "2026-12-30", bis: "2026-12-30", erstellt: "2026-12-28" },
      { id: "req-swap", typ: "tausch", status: "offen", personId: "p-fremd", partnerId: "p-ma", von: "2026-12-30", bis: "2026-12-30", erstellt: "2026-12-28" },
    ],
    nachrichten: [
      { id: "n-ma", personId: "p-ma", gelesen: false, titel: "Dienstplan", text: "Hinweis", zeit: "2026-12-29T06:00:00.000Z" },
      { id: "n-fremd", personId: "p-fremd", gelesen: false, titel: "Fremd", text: "Nicht sichtbar", zeit: "2026-12-29T06:00:00.000Z" },
    ],
    wuensche: [],
    tausch: [],
    aushang: [],
    einstempeln: {},
    erfassung: {},
    freigaben: { "2026-12": { stand: 1 } },
    einstellungen: {},
  };
}

const dummyAkt = new Proxy({}, { get: () => () => {} });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("W-C03: Mobile Prioritäten für Führung/Planung und Beschäftigte", () => {
  it("ordnet Führung/Planung strikt: Besetzung -> Offene Schichten -> Dringende Entscheidungen -> Anträge -> Dienstplan -> Eigene Schichten", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-29T09:00:00.000Z"));
    const m = basisMandant();

    for (const pid of ["p-leit", "p-plan", "p-sub"]) {
      const p = m.personen.find((x) => x.id === pid);
      const html = renderToStaticMarkup(h(MHeute, {
        sitz: { rolle: p.rolle, mandant: m, person: p },
        akt: dummyAkt,
        setTab: () => {},
        oeffnen: () => {},
        aufRechner: () => {},
      }));
      expect(html).toContain('data-mobil-prioritaet="leitung"');
      expect(html).not.toContain('data-mobil-prioritaet="mitarbeiter"');
      const labels = [
        "Heutige Besetzung",
        "Offene Schichten",
        "Dringende Entscheidungen",
        ...(pid === "p-sub" ? [] : ["Aktuelle Anträge"]),
        "Dienstplan öffnen",
        "Eigene Schichten",
      ];
      const pos = labels.map((label) => {
        const i = html.indexOf(label);
        expect(i, `${pid}: ${label}`).toBeGreaterThanOrEqual(0);
        return i;
      });
      for (let i = 1; i < pos.length; i += 1) {
        expect(pos[i], `${pid}: Reihenfolge Index ${i}`).toBeGreaterThan(pos[i - 1]);
      }
    }
  });

  it("ordnet Beschäftigte strikt: Schicht/Nächster Dienst -> Zeiterfassung -> Eigene Anträge -> Diensttausch -> Persönliche Mitteilungen", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-29T09:00:00.000Z"));
    const m = basisMandant();
    const p = m.personen.find((x) => x.id === "p-ma");
    const html = renderToStaticMarkup(h(MHeute, {
      sitz: { rolle: "mitarbeiter", mandant: m, person: p },
      akt: dummyAkt,
      setTab: () => {},
      oeffnen: () => {},
    }));
    expect(html).toContain('data-mobil-prioritaet="mitarbeiter"');
    expect(html).not.toContain('data-mobil-prioritaet="leitung"');
    const pos = [
      "Dein Dienst heute",
      "Einstempeln",
      "Eigene Anträge",
      "Diensttausch",
      "Persönliche Mitteilungen",
    ].map((label) => {
      const i = html.indexOf(label);
      expect(i, label).toBeGreaterThanOrEqual(0);
      return i;
    });
    for (let i = 1; i < pos.length; i += 1) {
      expect(pos[i], `Reihenfolge Index ${i}`).toBeGreaterThan(pos[i - 1]);
    }
    // Mandanten-/Personen-Trennung: nur 1 eigene ungelesene Mitteilung (nicht die fremde)
    expect(html).toContain("1 ungelesen");
    expect(html).not.toContain("2 ungelesen");
  });

  it("blendet Zeiterfassung aus, wenn imSchichtdienst === false", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-29T09:00:00.000Z"));
    const m = basisMandant();
    const p = { ...m.personen.find((x) => x.id === "p-ma"), imSchichtdienst: false };
    const html = renderToStaticMarkup(h(MHeute, {
      sitz: { rolle: "mitarbeiter", mandant: m, person: p },
      akt: dummyAkt,
      setTab: () => {},
      oeffnen: () => {},
    }));
    expect(html).not.toContain("Einstempeln");
    expect(html).not.toContain("Ausstempeln");
    expect(html).toContain("Eigene Anträge");
  });

  it("hält das generische Tablet-/Rechner-Hinweisband mobil kompakt ohne Funktionsverlust", () => {
    const css = gestaltStil();
    expect(css).toContain("@media (max-width: 820px), (max-height: 500px) and (orientation: landscape)");
    expect(css).toContain('main.bereich > .karte[style*="margin-bottom: 20px"]');
    expect(css).toContain("border-left:3px solid var(--v4-warn)");
    expect(css).not.toMatch(/main\.bereich > \.karte\[style\*="margin-bottom: 20px"\]\{[^}]*display\s*:\s*none/);
  });

  it("lässt die Betreiber-Unterleiste ab 1440 px unbeschnitten umbrechen (ohne Farbliterale/URLs)", () => {
    const bm = ohneKommentar(lies("src/crystal15/betreiber-mobil.css"));
    expect(bm).toMatch(/@media \(min-width:\s*1440px\)\s*\{\s*html\[data-v4-app\] \.unterleiste nav\[aria-label="Ansichten in Betreiberkonsole"\]\s*\{[^}]*flex-wrap:\s*wrap;[^}]*overflow-x:\s*visible;[^}]*-webkit-mask-image:\s*none;[^}]*mask-image:\s*none;/);
    expect(bm).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|color-mix)\s*\(/i);
    expect(bm).not.toMatch(/url\s*\(/i);
  });
});

describe("D-06: .menue über .tabbar im 844×390-Querformat ohne Durchscheinen", () => {
  it("hebt .kopfblock nur bei offenem .menue über .tabbar/.seitenleiste/.m-tabs und begrenzt die Höhe im Querformat", () => {
    const css = gestaltStil();
    const raw = lies("src/gestalt/stil.js");
    expect(css).toMatch(/\.menue\{[^}]*z-index:70;[^}]*isolation:isolate;/);
    expect(css).toMatch(/\.kopfblock\{[^}]*z-index:30;/);
    expect(css).toContain(".kopfblock:has(.menue){z-index:70;}");
    expect(css).toMatch(/\.tabbar\{[^}]*z-index:28;/);
    expect(css).toContain("@media (max-width: 1024px) and (max-height: 500px) and (orientation: landscape)");
    expect(css).toContain("max-height:calc(100dvh - 124px - env(safe-area-inset-top) - env(safe-area-inset-bottom));");
    expect(css).toContain("@media (max-width: 1024px) and (max-height: 500px) and (orientation: landscape) and (forced-colors: none)");
    expect(css).toContain("background-color:var(--v4-flaeche);");
    // Guardrail: null harte Hexfarben & null URLs in src/gestalt/stil.js
    expect(raw.match(/#[0-9A-Fa-f]{6}\b/g) || []).toEqual([]);
    expect(raw).not.toMatch(/https?:\/\//);
  });
});

describe("D-07: Eingeklappte Tourleiste kompakt & sauber angedockt auf 390×844", () => {
  it("rendert eingeklappte Tourleiste im Hochformat kompakt unten rechts mit Touch-Zielen >= 44 px", async () => {
    vi.resetModules();
    vi.doMock("../src/lib/tour.js", () => ({
      _tour: {
        mitarbeiter: {
          kapitel: [{ name: "Start", punkte: [{ id: "s1", titel: "Willkommen", text: "Testtext" }] }],
        },
      },
      tourLaden: () => Promise.resolve({
        mitarbeiter: {
          kapitel: [{ name: "Start", punkte: [{ id: "s1", titel: "Willkommen", text: "Testtext" }] }],
        },
      }),
      tourKapitel: () => [{ idx: 0, name: "Start", von: 0, bis: 0, anzahl: 1, gesehen: 0, fertig: false }],
      tourStand: () => ({
        idx: 0,
        gesamt: 13,
        gesehen: [],
        alle: [{ id: "s1", kapitel: "Start", titel: "Willkommen", text: "Testtext" }],
      }),
      ohnePersonenbezug: () => false,
    }));
    const { TourLeiste: MockTourLeiste } = await import("../src/ansichten/tourleiste.jsx");
    vi.stubGlobal("window", {
      matchMedia: (q) => ({
        matches: q === "(max-width: 768px), (max-height: 540px)",
      }),
    });
    const m = basisMandant();
    const sitz = {
      rolle: "mitarbeiter",
      mandant: m,
      person: { ...m.personen.find((x) => x.id === "p-ma"), tour: { offen: true, eingeklappt: true, schritt: 0, gesehen: [] } },
    };
    const html = renderToStaticMarkup(h(MockTourLeiste, { sitz, akt: dummyAkt, gehZu: () => {} }));
    expect(html).toContain('data-eingeklappt="ja"');
    expect(html).toContain("left:auto");
    expect(html).toContain("right:max(12px, env(safe-area-inset-right))");
    expect(html).toContain("width:fit-content");
    expect(html).toContain("flex-wrap:nowrap");
    expect(html).toContain("min-width:44px;min-height:44px");
    expect(html).toContain("Aufklappen");
    expect(html).toContain("Weiter");
    expect(html).toContain('aria-label="Tour schließen"');
    expect(html).toContain("1/13");

    // Im niedrigen Querformat (844×390) greift kein Hochformat-Rechtsdocking per Inline-Stil
    vi.stubGlobal("window", {
      matchMedia: (q) => ({
        matches: q === "(max-width: 768px), (max-height: 540px)" || q === "(max-height: 500px)",
      }),
    });
    const htmlQuer = renderToStaticMarkup(h(MockTourLeiste, { sitz, akt: dummyAkt, gehZu: () => {} }));
    expect(htmlQuer).toContain('data-eingeklappt="ja"');
    expect(htmlQuer).toContain("left:16px;right:16px");
    vi.doUnmock("../src/lib/tour.js");

    const css = gestaltStil();
    expect(css).toContain("@media (max-width: 768px) and (min-height: 501px)");
    expect(css).toMatch(/\.tourleiste\[aria-label\$="eingeklappt"\]\{[^}]*left:auto;[^}]*right:max\(12px, env\(safe-area-inset-right\)\);[^}]*width:fit-content;/);
    expect(css).toContain("bottom:calc(74px + env(safe-area-inset-bottom)) !important;");
    expect(css).toContain("flex-wrap:nowrap;");
    expect(css).toContain("min-height:var(--v4-ziel, 44px);");
    expect(css).toContain("padding-bottom:calc(148px + env(safe-area-inset-bottom));");

    const src = lies("src/ansichten/tourleiste.jsx");
    expect(src).not.toMatch(/>×<\/(Btn|button)>/);
    expect(src).not.toMatch(/[✓✕]/);
  });
});
