/* ==========================================================================
   B-11 / Crystal 1.5 Mobile & Landscape Rest — Regressionstests
   Ohne Live-Uhr, ohne Netz, ohne Browser.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { uhrzeitText } from "../src/lib/datum.js";
import { zweiterZeiten } from "../src/lib/format.js";
import { KorrekturKarte, StempelBefunde } from "../src/ansichten/korrekturen.jsx";
import { KorrekturOffene, ZweiterAbschnittOffen } from "../src/ansichten/korrekturoffene.jsx";
import { KorrekturAntraege } from "../src/ansichten/korrekturantraege.jsx";
import { Stempeluhr } from "../src/ansichten/stempeluhr.jsx";
import { Schnellbesetzung } from "../src/ansichten/schnellbesetzung.jsx";
import { Ersatzliste } from "../src/ansichten/ersatzliste.jsx";
import { Tagesdetail } from "../src/ansichten/tagesdetail.jsx";
import { MeineSchichten } from "../src/ansichten/meineschichten.jsx";
import { PlanungsreifeKarte } from "../src/ansichten/automatisierung/PlanungsreifeKarte.jsx";
import { startStil } from "../src/app/start-stil.js";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");
const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("B-11 Rest — P1-4 Uhrzeitformatierung in Stempel- und Korrekturansichten", () => {
  it("uhrzeitText formatiert ISO-UTC-Zeitstempel in Berliner Lokalzeit und belässt HH:MM/Leerwerte", () => {
    expect(uhrzeitText("2026-12-19T06:00:00.000Z")).toBe("07:00");
    expect(uhrzeitText("2026-12-21T05:10:00.000Z")).toBe("06:10");
    expect(uhrzeitText("2026-12-21T13:05:00.000Z")).toBe("14:05");
    expect(uhrzeitText("2026-07-15T06:00:00.000Z")).toBe("08:00");
    expect(uhrzeitText("06:30")).toBe("06:30");
    expect(uhrzeitText("2026-12-19T99:99:00.000Z")).toBe("–");
    expect(uhrzeitText("")).toBe("–");
    expect(uhrzeitText(null)).toBe("–");
    expect(uhrzeitText(undefined)).toBe("–");
    expect(zweiterZeiten({ zweiterAbschnitt: { start: "2026-12-19T14:00:00.000Z", ende: "2026-12-19T18:30:00.000Z" } })).toBe(" · 15:00–19:30");
  });

  it("KorrekturOffene, StempelBefunde, KorrekturAntraege, KorrekturKarte und Stempeluhr rendern keine rohen ISO-Zeitstempel", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
    vi.setSystemTime(new Date("2026-12-19T12:00:00.000Z"));
    const d = "2026-12-19";
    const ym = d.slice(0, 7);
    const m = {
      id: "m1",
      einheitLabel: "Wohnbereich",
      einheiten: [{ id: "e1", name: "WB 1" }],
      dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#2255aa" }],
      personen: [{ id: "p1", vorname: "Ada", nachname: "Test", rolle: "mitarbeiter", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
      zyklus: { tage: ["-"] },
      anker: "2026-01-05",
      abweichungen: {},
      abwesenheiten: [],
      anfragen: [],
      wuensche: [],
      tausch: [],
      aushang: [],
      einstellungen: {},
      einstempeln: {
        [`p1|${d}`]: {
          start: `${d}T05:10:00.000Z`,
          ende: `${d}T13:05:00.000Z`,
          markierungen: ["KONFLIKT"],
          antraege: [{
            id: "a1",
            status: "offen",
            gestellt: `${d}T14:00:00.000Z`,
            original: { start: `${d}T05:10:00.000Z`, ende: `${d}T13:05:00.000Z` },
            ist: { start: `${d}T05:10:00.000Z`, ende: `${d}T13:05:00.000Z` },
            vorschlag: { start: `${d}T05:10:00.000Z`, ende: `${d}T13:05:00.000Z`, pause: 30 },
            grund: "Übergabe dauerte länger (Test).",
          }],
        },
      },
      erfassung: {
        [`p1|${d}`]: {
          bestaetigt: false,
          start: `${d}T05:10:00.000Z`,
          ende: `${d}T13:05:00.000Z`,
          grund: "LANGER_DIENST",
        },
      },
    };
    const sitzLeitung = { rolle: "leitung", mandant: m, person: { id: "p0", rolle: "leitung", bereich: "ALLE", vorname: "Leit", nachname: "Ung" } };
    const sitzMa = { rolle: "mitarbeiter", mandant: m, person: m.personen[0] };

    for (const html of [
      text(renderToStaticMarkup(h(KorrekturOffene, { sitz: sitzLeitung, ym, akt: { stempelKorrigieren: async () => true } }))),
      text(renderToStaticMarkup(h(StempelBefunde, { sitz: sitzLeitung, ym, akt: { langerDienstBestaetigen: async () => {} } }))),
      text(renderToStaticMarkup(h(KorrekturAntraege, { sitz: sitzLeitung, akt: { korrekturEntscheiden: async () => true } }))),
      text(renderToStaticMarkup(h(KorrekturKarte, { sitz: sitzMa, akt: { korrekturBeantragen: async () => true, korrekturEntscheiden: async () => true } }))),
      text(renderToStaticMarkup(h(Stempeluhr, {
        sitz: sitzMa,
        akt: { stempeln: async () => {} },
        vorgang: { datum: d, st: { start: `${d}T05:10:00.000Z` }, vortag: false, veraltet: true, nachtEnde: false, abschnitt: 1 },
      }))),
      text(renderToStaticMarkup(h(Stempeluhr, {
        sitz: sitzMa,
        akt: { stempeln: async () => {} },
        vorgang: { datum: d, st: { start: `${d}T05:10:00.000Z` }, vortag: false, veraltet: false, nachtEnde: false, abschnitt: 1 },
      }))),
      text(renderToStaticMarkup(h(Stempeluhr, {
        sitz: sitzMa,
        akt: { stempeln: async () => {} },
        vorgang: { datum: d, st: { start: `${d}T05:10:00.000Z`, ende: `${d}T13:05:00.000Z` }, vortag: false, veraltet: false, nachtEnde: false, abschnitt: 1 },
      }))),
      text(renderToStaticMarkup(h(ZweiterAbschnittOffen, {
        sitz: { ...sitzLeitung, mandant: { ...m, erfassung: { [`p1|${d}`]: { start: `${d}T05:10:00.000Z`, ende: `${d}T09:00:00.000Z` } } } },
        akt: { bestaetigeZeit: async () => true },
        start: [{ personId: "p1", datum: d, start: `${d}T05:10:00.000Z`, ende: `${d}T09:00:00.000Z`, plan: { start: `${d}T14:00:00.000Z`, ende: `${d}T17:00:00.000Z` } }],
      }))),
    ]) {
      expect(html.length).toBeGreaterThan(0);
      expect(html).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
    }
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("B-11 Rest — Leerzustände & hängende Trennpunkte", () => {
  it("PlanhistorieVerwaltung rendert PlanhistorieListe nur bei nicht-leerer Liste (kein doppelter Leerzustandstext)", () => {
    const src = lies("src/komponenten/datenschutz-zusatz.jsx");
    expect(src).toContain("{eintraege && liste.length > 0 && <PlanhistorieListe");
  });

  it("Schnellbesetzung, Ersatzliste, Tagesdetail und MeineSchichten vermeiden hängenden Middot ohne da.ort", () => {
    const d = "2026-12-22";
    const m = {
      id: "m1",
      einheitLabel: "Wohnbereich",
      einheiten: [{ id: "e1", name: "WB 1", versatz: 0, farbe: "#336699" }],
      dienstarten: [{
        id: "F",
        name: "Früh",
        kurz: "F",
        start: "06:00",
        ende: "14:00",
        pause: 30,
        ort: "",
        farbe: "#336699",
        mindest: [1, 1, 1, 1, 1, 1, 1],
      }],
      qualifikationen: [],
      personen: [{ id: "p1", vorname: "Kim", nachname: "Frei", rolle: "mitarbeiter", sollWoche: 38.5, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
      zyklus: { tage: ["F"] },
      anker: "2026-01-05",
      abweichungen: {},
      abwesenheiten: [],
      anfragen: [],
      wuensche: [],
      tausch: [],
      aushang: [],
      einstellungen: {},
    };
    const sitz = { rolle: "leitung", mandant: m, person: { id: "p0", rolle: "leitung", bereich: "ALLE", vorname: "Ada", nachname: "Admin" } };
    const sitzMa = { rolle: "mitarbeiter", mandant: m, person: m.personen[0] };

    for (const html of [
      text(renderToStaticMarkup(h(Schnellbesetzung, { sitz, datum: d, dienstId: "F", akt: { anfrageVermerken: () => {} }, onClose: () => {} }))),
      text(renderToStaticMarkup(h(Ersatzliste, { sitz, datum: d, dienstId: "F", akt: {} }))),
      text(renderToStaticMarkup(h(Tagesdetail, { sitz, datum: d, akt: {} }))),
      text(renderToStaticMarkup(h(MeineSchichten, { sitz: sitzMa, ym: "2026-12", akt: {} }))),
    ]) {
      expect(html).not.toMatch(/·\s*(?:$|\n)/);
      expect(html).not.toContain("06:00–14:00 · 1/");
      expect(html).not.toContain("h Nachtanteil · ");
      expect(html).not.toContain("7,5 h · ");
    }
  });

  it("PlanungsreifeKarte zeigt bei fehlendem ym keinen hängenden Middot oder leeren Zeitraum", () => {
    const m = {
      id: "m1",
      personen: [],
      einheiten: [],
      dienstarten: [],
      einstellungen: { planer: { aktiv: true } },
      autoPlanEntwurf: {
        ym: "",
        gesetzt: [],
        offen: [],
        bericht: { zusammenfassung: { stellen: { voll: 0, gesamt: 0 } } },
      },
    };
    const sitz = { rolle: "leitung", mandant: m, person: { id: "p0", rolle: "leitung", bereich: "ALLE" } };
    const html = text(renderToStaticMarkup(h(PlanungsreifeKarte, { sitz, ym: "2026-12" })));
    expect(html).not.toContain("Auto-Entwurf ·");
    expect(html).not.toContain("Zeitraum: ·");
  });
});

describe("B-11 Rest — CSS Tablet-Tabellenbreite, Bereichsleiste, <details> & Print", () => {
  it("tablet-module-betreiber.css behält volle Tabellenbreite für .scrollbereich > table.raster außer .lohn-editor-tabelle ohne Farbliterale", () => {
    const css = lies("src/tablet/tablet-module-betreiber.css");
    expect(css).toContain("html[data-v4-app] .scrollbereich > table.raster:not(.lohn-editor-tabelle) {\n    display: table;\n    width: 100%;\n  }");
    expect(css).not.toMatch(/html\[data-v4-app\] \.scrollbereich > table\.raster\s*\{/);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/i);
  });

  it("crystal.css setzt Scroll-Auslauf für .st-bereich, gezielte .wunschtag:disabled-Deckkraft nur bei gedimmtem Stil und vollständige <details>-Selektoren", () => {
    const css = lies("src/crystal15/crystal.css");
    const block = css.slice(css.indexOf("/* === CR425-LANDSCAPE-POLISH === */"));
    expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/i);
    expect(block).not.toContain('.wunschtag:disabled[style*="opacity"]');
    expect(block).toContain('.wunschtag:disabled:is([style*="opacity: 0."], [style*="opacity: ."], [style*="opacity:0."], [style*="opacity:."])');
    expect(css).toContain("scrollbar-width: none;");
    expect(css).toContain("scroll-padding-inline: 12px 24px;");
    expect(css).toContain("details[data-urlaubsanspruch] > summary");
    expect(css).toContain("details[data-historie] > summary");
    expect(css).toContain("html[data-v4-aktiv] details:not(.c15f-hinweis-details):not(.p0-details):not(.notweg-details) > summary");
    expect(css).toContain("html[data-v4-aktiv] :is([data-faktor-schritt], .c15-hintergrund > main > div > div:has(> [data-marke-ziel]))");
  });

  it("start-stil.js hebt min-height und break-inside im Druck auf", () => {
    const ss = startStil();
    expect(ss).toContain("max-height:none !important; height:auto !important; overflow:visible !important; min-height:0 !important;");
    expect(ss).toContain(".mk-raster{break-inside:auto;}");
  });
});
