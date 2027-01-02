/* ==========================================================================
   W17C-CR-REST-POLISH — Regressionstests für die 19 pin-freien Gruppe-A-
   Kandidaten, den Grammatik-Nebenbefund (W16A-SB18) und die drei W17A-
   Nacharbeiten (Monatsplan-Personen, Anträge-Kapazität, Stempelbefunde).
   Keine Uhr im Prüfwert, kein Netz, kein Browser.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { uebersichtStil } from "../src/komponenten/uebersichten-stil.js";
import { startStil } from "../src/app/start-stil.js";
import { V4_FARBEN } from "../src/v4/tokens.js";
import { kontrastVon } from "../src/gestalt/lesbar.js";
import { mehrzahl } from "../src/lib/rollen.js";
import { Schnellbesetzung } from "../src/ansichten/schnellbesetzung.jsx";
import { KorrekturKarte, StempelBefunde } from "../src/ansichten/korrekturen.jsx";
import { Schichtfolge } from "../src/ansichten/schichtfolge.jsx";
import { StandorteSpiegel } from "../src/ansichten/standortespiegel.jsx";
import { berlinZeitpunkt } from "../server/lib/zeiterfassung.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (p) => readFileSync(path.join(WURZEL, p), "utf8").replace(/\r\n/g, "\n");
const ohneKommentar = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const nurText = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const akt = new Proxy({}, { get: () => () => {} });

function testMandant(extra = {}) {
  return {
    id: "m1",
    name: "Testbetrieb",
    einheitLabel: "Bereich",
    bundesland: "HE",
    einheiten: [{ id: "e1", name: "Nord", farbe: "#1D4ED8", versatz: 0, pool: false }],
    standorte: [{ id: "s1", name: "Sehr langer Standortname Westflügel Hauptgebäude", bundesland: "HE" }],
    dienstarten: [
      { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, ort: "Station A", farbe: "#1D4ED8",
        mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    ],
    qualifikationen: [],
    personen: [],
    zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
    anker: "2026-11-02",
    abweichungen: {},
    abwesenheiten: [],
    erfassung: {},
    einstempeln: {},
    einstellungen: { sollWochenstunden: 38.5, maxFolge: 5, ruhezeit: 11 },
    ...extra,
  };
}

describe("W17C CSS-Block in src/crystal15/crystal.css", () => {
  const crystal = ohneKommentar(lies("src/crystal15/crystal.css"));
  const block = crystal.slice(crystal.indexOf(':root[data-v4-app] button[aria-expanded="true"] + div:has(> [role="group"][aria-label="Farbe wählen"])'));

  it("enthält keine Farbliterale oder Netzadressen", () => {
    expect(block.length).toBeGreaterThan(200);
    expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|color-mix)\s*\(/i);
    expect(block).not.toMatch(/\burl\s*\(/i);
    expect(block).not.toMatch(/\b(?:black|white)\b(?!-space)/i);
  });

  it("deckt Farbpunkt-Popover, Schnellbesetzung, Monatsklärung, Ausnahmeweg, Einsatzauswertung, Teilkonflikt, Hilfe-Frage, Datenmitnahme und Verfügbarkeit ab", () => {
    expect(block).toContain(':root[data-v4-app] button[aria-expanded="true"] + div:has(> [role="group"][aria-label="Farbe wählen"])');
    expect(block).toContain("width: 185px;");
    expect(block).toContain(":root[data-v4-app] .c15-schnellbesetzung-liste");
    expect(block).toContain("padding-bottom: 28px;");
    expect(block).toContain("mask-image: linear-gradient(to bottom, currentColor 0, currentColor calc(100% - 28px), transparent 100%);");
    expect(block).toContain(':root[data-v4-app] [data-vermerk="klaerung"] > div:has(> div > label) > .sel');
    expect(block).toContain(':root[data-v4-app] [data-vermerk="ausnahme-gesetzlich"] .skopf:has(> .btn-primary)');
    expect(block).toContain(":root[data-v4-app] [data-einsatz-auswertung] .zeilenkachel");
    expect(block).toContain(':root[data-v4-app] [aria-labelledby="teilkonflikt-titel"] fieldset.karte > legend');
    expect(block).toContain("margin-bottom: 6px;");
    expect(block).not.toContain("padding: 0 0 6px;");
    expect(block).toContain(':root[data-v4-app] form:has(+ [role="region"][aria-label="Antwort der Hilfe"])');
    expect(block).toContain(":root[data-v4-app] .c15-feld-zeile > .btn");
    expect(block).toContain("margin-top: calc(12.5px * 1.2 + 6px);");
    expect(block).toContain(':root[data-v4-app] div:has(> .vf-raster)[style*="opacity"]');
    expect(block).toContain("opacity: 0.42;");
  });

  it("sichert Light-Mode-.btn-danger Kontrast >= 4,5:1 (ohne Alert-Pille) und .seg ab 821 px ohne Doppelrahmen", () => {
    expect(block).toContain(':root[data-v4-app][data-thema="hell"] .btn-danger:not(:disabled):not([role="alert"] .btn-danger)');
    expect(block).toContain(':root[data-v4-app][data-thema="hell"] .btn-danger:hover:not(:disabled):not([role="alert"] .btn-danger)');
    expect(kontrastVon(V4_FARBEN.hell.danger, V4_FARBEN.hell.dangerLight)).toBeGreaterThanOrEqual(4.5);
    expect(kontrastVon(V4_FARBEN.hell.flaeche, V4_FARBEN.hell.danger)).toBeGreaterThanOrEqual(4.5);

    const segMedia = block.match(/@media \(min-width: 821px\)\s*\{([\s\S]*?)\n\}/);
    expect(segMedia, "@media (min-width: 821px) für .seg").toBeTruthy();
    expect(segMedia[1]).toContain(":root[data-v4-app] .seg {");
    expect(segMedia[1]).toContain("overflow-x: auto;");
    expect(segMedia[1]).toContain(":root[data-v4-app] .seg > button {");
    expect(segMedia[1]).toContain("white-space: nowrap;");
    expect(segMedia[1]).toContain("flex-shrink: 0;");
    expect(segMedia[1]).toContain(":root[data-v4-app] .uv-einst-zeile .seg > button {");
    expect(block).toContain(":root[data-v4-app] .seg > button.on {\n  border-color: var(--v4-steuer);\n  box-shadow: none;\n}");
    expect(block).not.toContain("@media (max-width: 640px)");
  });
});

describe("W17C Komponenten-, Stil- und Textkorrekturen", () => {
  it("Schnellbesetzung: Singular '1 fehlt' bei diff=-1, Plural bei diff=-2, Scroll-Fade-Klasse erst ab >3 Einträgen", () => {
    const personen = (n) => Array.from({ length: n }, (_, i) => ({
      id: `p${i}`, vorname: `Vor${i}`, nachname: `Nach${i}`, rolle: "mitarbeiter", status: "aktiv",
      einheitId: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [], eintritt: "2020-01-01",
    }));
    const m1 = testMandant({ personen: personen(3) });
    const h1 = renderToStaticMarkup(h(Schnellbesetzung, {
      sitz: { mandant: m1, person: { id: "l1", rolle: "leitung" } },
      datum: "2026-11-06", dienstId: "F", akt, onClose() {},
    }));
    expect(nurText(h1)).toContain("1 fehlt");
    expect(nurText(h1)).not.toContain("1 fehlen");
    expect(h1).not.toContain("c15-schnellbesetzung-liste");

    const m2 = testMandant({
      personen: personen(4),
      dienstarten: [{ ...testMandant().dienstarten[0], mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } }],
    });
    const h2 = renderToStaticMarkup(h(Schnellbesetzung, {
      sitz: { mandant: m2, person: { id: "l1", rolle: "leitung" } },
      datum: "2026-11-06", dienstId: "F", akt, onClose() {},
    }));
    expect(nurText(h2)).toContain("2 fehlen");
    expect(h2).toContain('class="c15-schnellbesetzung-liste"');
  });

  it("uebersichten-stil.js: .uv-jahr-h bleibt einzeilig ohne .uv-6 zu verändern", () => {
    const css = ohneKommentar(uebersichtStil());
    expect(css).toContain(".uv-jahr-h{font-size:14px; font-weight:600; font-variant-numeric:tabular-nums; white-space:nowrap; flex-shrink:0;}");
    expect(css).toContain(".uv-6{grid-template-columns:repeat(6, minmax(0, 1fr));}");
  });

  it("start-stil.js: Monatsplan-Personenzeilen verdichten Namens-/Tages-/Std.-Spalten bei 1200–1519 px", () => {
    const css = ohneKommentar(startStil());
    expect(css).toContain("width:152px; max-width:152px;");
    expect(css).toContain('.mp-kompakt table[role="grid"] thead th[data-zelle]');
    expect(css).toContain('.mp-kompakt table[role="grid"] tbody tr.mk-person td[data-zelle] > div > div{width:22px !important; height:22px !important; font-size:10px !important; box-sizing:border-box;}');
    expect(css).toContain("min-width:46px !important; padding-left:4px !important; padding-right:6px !important; font-size:11.5px !important; white-space:nowrap;");
  });

  it("KorrekturKarte: offenes Ende zeigt 'bis offen' statt Doppelstrich; fehlender Beginn bleibt kompatibel", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(berlinZeitpunkt("2026-11-10", "11:00")));
    try {
      const m = testMandant({
        einstempeln: {
          "p1|2026-11-09": { start: "06:00", startAm: "2026-11-09T05:00:00Z" },
          "p1|2026-11-08": { ende: "14:00", endeAm: "2026-11-08T13:00:00Z", markierungen: ["START_FEHLT"] },
        },
      });
      const t = nurText(renderToStaticMarkup(h(KorrekturKarte, {
        sitz: { mandant: m, person: { id: "p1", rolle: "mitarbeiter", vorname: "A", nachname: "B" } },
        akt,
      })));
      expect(t).toContain("Stempel 06:00 bis offen");
      expect(t).not.toContain("06:00––");
      expect(t).not.toContain("06:00–—");
      expect(t).toContain("Stempel ––14:00");
    } finally {
      vi.useRealTimers();
    }
  });

  it("StempelBefunde: Haken-Icon und 'bestätigt' sitzen inline-flex nebeneinander", () => {
    const html = renderToStaticMarkup(h(StempelBefunde, {
      sitz: { mandant: testMandant(), person: { id: "l1", rolle: "leitung" } },
      ym: "2026-11",
      akt,
    }));
    expect(html).toContain('display:inline-flex;align-items:center;gap:4px;white-space:nowrap');
    expect(html).toContain("bestätigt");
  });

  it("Schichtfolge: geschlechtsneutrale Formulierungen für beliebige einheitLabel und mehrzahl()-Grenzfälle", () => {
    expect(mehrzahl("Team")).toBe("Teams");
    expect(mehrzahl("Einheit")).toBe("Einheiten");
    expect(mehrzahl("Bereich")).toBe("Bereiche");
    expect(mehrzahl("Station")).toBe("Stationen");
    expect(mehrzahl("Schichtgruppe")).toBe("Schichtgruppen");
    const m = testMandant({
      einheitLabel: "Bereich",
      zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
    });
    const t = nurText(renderToStaticMarkup(h(Schichtfolge, {
      sitz: { mandant: m, person: { id: "l1", rolle: "leitung" } },
      akt,
    })));
    expect(t).toContain("ohne Bereich besetzt.");
    expect(t).not.toContain("von keiner Bereich");
    expect(lies("src/ansichten/schichtfolge.jsx")).toContain('m.einheitLabel || "Einheit"');
    expect(lies("src/ansichten/schichtfolge.jsx")).toContain('Das betrifft alle {mehrzahl(m.einheitLabel || "Einheit")}.');
    expect(lies("src/ansichten/schichtfolge.jsx")).not.toContain("Das trifft jede");
  });

  it("StandorteSpiegel, Großkunden-Placeholder, SicherungAußerHaus und AntraegeGeteilt", () => {
    const html = renderToStaticMarkup(h(StandorteSpiegel, {
      m: testMandant(),
      p: { stufe: { name: "Basis", standorteInklusive: 1 }, summeStandorte: 0 },
    }));
    expect(html).toContain("overflow-wrap:anywhere");
    expect(html).toContain("white-space:nowrap");
    expect(html).toContain("margin-left:auto");

    /* W19-01: Bei p.tarifFehlt (summeStandorte === 0) darf kein lokales +X €-Standortzuschlag-Schild erscheinen. */
    const mGross = testMandant({
      standorte: [
        { id: "s1", name: "Standort Alpha", bundesland: "HE" },
        { id: "s2", name: "Standort Beta", bundesland: "HE" },
      ],
      einheiten: [
        { id: "e1", name: "Nord", farbe: "#1D4ED8", versatz: 0, pool: false, standortId: "s1" },
        { id: "e2", name: "Süd", farbe: "#1D4ED8", versatz: 0, pool: false, standortId: "s2" },
      ],
      personen: Array.from({ length: 40 }, (_, i) => ({
        id: `p${i}`,
        vorname: "T",
        nachname: `${i}`,
        rolle: "mitarbeiter",
        bereich: i < 20 ? "e1" : "e2",
        eintritt: "2020-01-01",
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: i < 20 ? "e1" : "e2" }],
      })),
    });
    const htmlOhneTarif = renderToStaticMarkup(h(StandorteSpiegel, {
      m: mGross,
      p: { tarifFehlt: true, stufe: { id: null, name: "Ohne Tarif", standorteInklusive: 0 }, summeStandorte: 0 },
    }));
    expect(htmlOhneTarif).toContain("ohne Tarif");
    expect(htmlOhneTarif).toContain("es werden keine Standortzuschläge berechnet");
    expect(htmlOhneTarif).not.toMatch(/\+\d/);
    expect(htmlOhneTarif).not.toContain("kostenlos enthalten");

    expect(lies("src/ansichten/betreibergrosskunden.jsx")).toContain('placeholder="z. B. Rahmenvertrag"');
    expect(lies("src/ansichten/betreibergrosskunden.jsx")).not.toContain("Rahmenvertrag ab 10 Standorten");
    expect(lies("src/ansichten/sicherungausserhaus.jsx")).toContain('className="c15-feld-zeile"');
    expect(lies("src/ansichten/sicherungausserhaus.jsx")).toContain('alignItems: "flex-start"');
    expect(lies("src/ansichten/antraegegeteilt.jsx")).toContain('`${w.dann} ${w.dann === 1 ? "Befund" : "Befunde"}`');
  });
});
