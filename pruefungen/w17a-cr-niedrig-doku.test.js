/* ==========================================================================
   W17A-CR-NIEDRIG-DOKU — Kompakte Regressionstests für CSS-Tokens, pin-freie
   Minimalfixes und Priority-#5-Doku-Korrekturen (0 SHA-Pin-Konflikte).
   Keine Uhr im Prüfwert, kein Netz, kein Browser.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { uebersichtStil } from "../src/komponenten/uebersichten-stil.js";
import { UMSETZEN_TEXTE } from "../src/lib/planer-umsetzen.js";
import { EINFUEHRUNG } from "../src/ansichten/ablauf.jsx";
import { Kapazitaetsvorschau } from "../src/ansichten/kapazitaetsvorschau.jsx";
import { ImportVorlage } from "../src/komponenten/import-vorlage.jsx";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (p) => readFileSync(path.join(WURZEL, p), "utf8").replace(/\r\n/g, "\n");
const ohneKommentar = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");

describe("W17A CSS-Tokens in crystal.css", () => {
  it("setzt Token-Rahmen für .karte-still .btn-plain, .btn-danger, einzeiligen Desktop-.st-bereich und mobilen Alert-Puffer", () => {
    const css = ohneKommentar(lies("src/crystal15/crystal.css"));
    const block = css.slice(css.indexOf(":root[data-v4-app] .karte-still .btn-plain"));
    expect(block).toContain(":root[data-v4-app] .karte-still .btn-plain {\n  border-color: var(--v4-line);\n}");
    expect(block).toContain(":root[data-v4-app] .btn-danger {\n  border-color: var(--v4-danger);\n}");
    expect(block).toMatch(/@media \(min-width: 1025px\)\s*\{[\s\S]*:root\[data-v4-app\] \.st-bereich\s*\{[\s\S]*flex-wrap:\s*nowrap;[\s\S]*overflow-x:\s*auto;/);
    expect(block).toMatch(/@media \(min-width: 1025px\)\s*\{[\s\S]*:root\[data-v4-app\] \.st-bereich-knopf\s*\{[\s\S]*white-space:\s*nowrap;[\s\S]*flex-shrink:\s*0;/);
    expect(block).toMatch(/@media \(max-width: 640px\), \(max-height: 500px\) and \(orientation: landscape\)\s*\{[\s\S]*scroll-margin-top:\s*calc\(var\(--kopf-hoehe, 60px\) \+ 16px \+ env\(safe-area-inset-top, 0px\)\);/);
    expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|color-mix)\s*\(/i);
  });
});

describe("W17A pin-freie UI-Minimalfixes", () => {
  it("W16-B-INTEL-DRAHTRAHMEN: alle vier RAHMEN-Definitionen nutzen sanfte Flächentokens statt currentColor", () => {
    const dateien = [
      "src/ansichten/intelligence/AusfallVorschlag.jsx",
      "src/ansichten/intelligence/FragenAnDaten.jsx",
      "src/ansichten/intelligence/NachrichtenWerkstatt.jsx",
      "src/module/betriebsrat-sicht.js",
    ];
    for (const d of dateien) {
      const q = lies(d);
      expect(q, d).not.toContain('border: "1px solid currentColor"');
      expect(q, d).toContain('border: "1px solid var(--v4-line-soft)", background: "var(--v4-flaeche-still)"');
    }
  });

  it("W16-B-ABLAUF-SCHRITT-WRAP: flexibles Raster, Umbruchschutz und geschütztes Leerzeichen bei Schrittnummer", () => {
    const css = ohneKommentar(uebersichtStil());
    expect(css).toContain(".uv-6{grid-template-columns:repeat(6, minmax(0, 1fr));}");
    expect(css).toContain(".uv-zeile-k{display:flex; align-items:flex-start; justify-content:space-between; gap:10px; flex-wrap:wrap;}");
    expect(css).toContain(".uv-schritt{gap:10px; padding:18px; overflow-wrap:anywhere;}");
    expect(lies("src/komponenten/uebersichten-2.jsx")).toContain('<span className="uv-leise" style={{ whiteSpace: "nowrap" }}>Schritt{"\\u00a0"}{s.nr}</span>');
  });

  it("W16-B-MODUL-FELD-BREITE: Auswahlfelder in rotation-pflege.js begrenzen sich auf min(100%, 420px)", () => {
    const q = lies("src/module/rotation-pflege.js");
    expect(q.match(/style: \{ \.\.\.EINGABE, maxWidth: "min\(100%, 420px\)" \}/g) || []).toHaveLength(3);
  });

  it("W16-B-INTERNE-PFADE-TEXT: keine internen Dateipfade/Matrix-Verweise in Nutzertexten (gepinnte Stellen unberührt)", () => {
    expect(lies("server/lib/branchenmodule.mjs")).toContain("0 = keine Meldung (standardmäßig aus).");
    expect(lies("server/lib/branchenmodule.mjs")).not.toContain("Matrix W5 b");
    const gk = lies("src/ansichten/betreibergrosskunden.jsx");
    const gkOhneImports = gk.split("\n").filter((z) => !/^\s*(?:import\b|export\b.*from\b)/.test(z)).join("\n");
    expect(gkOhneImports).not.toContain("server/lib/preise.mjs");
    expect(gk).toContain("Basispreise stammen weiterhin aus der aktuellen Preisliste");
    expect(gk).toContain("<Lab>Basis (Standardpreisliste · Version {AKTUELLE_PREISVERSION})</Lab>");
    expect(gkOhneImports).not.toContain("server/lib/planer-zaehlung.mjs");
  });

  it("W16-B-TEXT-KLEIN-FEHLER, korrekturen.jsx und import-vorlage.jsx", () => {
    expect(UMSETZEN_TEXTE.hinweis).toContain("Jede Umsetzung können Sie einzeln übernehmen oder verwerfen.");
    expect(EINFUEHRUNG.leitung[0].text).toContain("in sechs Schritten");
    expect(EINFUEHRUNG.leitung).toHaveLength(6);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-21T10:00:00Z"));
    let kHtml = "";
    try {
      kHtml = renderToStaticMarkup(h(Kapazitaetsvorschau, {
        sitz: {
          mandant: {
            personen: [{ id: "p1", vorname: "A", nachname: "B", eintritt: "2020-01-01", status: "aktiv", einheitId: "e1", wochenstunden: 40, qualifikationen: [] }],
            einheiten: [{ id: "e1", name: "E1", versatz: 0 }],
            dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
            qualifikationen: [],
            zyklus: { tage: ["F", "F", "F", "F", "F", "F", "F"] },
            anker: "2026-01-05",
            abweichungen: {},
            abwesenheiten: [],
            anfragen: [{ id: "a1", personId: "p1", typ: "abwesenheit", art: "urlaub", von: "2026-12-22", bis: "2026-12-22", status: "offen" }],
            einstellungen: {},
          },
        },
      }));
    } finally {
      vi.useRealTimers();
    }
    expect(kHtml).toContain("1 offener Antrag einbezogen");
    expect(kHtml).toContain("1 Antrag, tragbar");
    expect(kHtml).not.toContain("1 offene Anträge");
    expect(kHtml).not.toContain("1 Anträge, tragbar");
    const ks = lies("src/ansichten/kapazitaetsvorschau.jsx");
    expect(ks).toContain('{w.dann === 1 ? "Befund" : "Befunde"}');
    expect(ks).toContain('`+${w.neu} durch ${w.antraege === 1 ? "Antrag" : "Anträge"}`');

    expect(lies("src/ansichten/korrekturen.jsx")).toContain('<span style={{ display: "inline-flex", alignItems: "center", gap: 4, whiteSpace: "nowrap" }}><Icon n="haken" size={13} style={{ verticalAlign: "-2px" }} /> bestätigt</span>');
    expect(renderToStaticMarkup(h(ImportVorlage, { speichern: () => true }))).toMatch(/class="btn btn-plain\b/);
  });
});

describe("W17A Priority-#5-Doku-Korrekturen", () => {
  it("schalter.mjs JSDoc entspricht !== \"aus\" und .env.example hat keinen doppelten CENTRIC_LOESCHBUCH-Block", () => {
    const schalter = lies("server/lib/schalter.mjs");
    expect(schalter).toContain('Schalter nicht `"aus"` (`!== "aus"`, Vorgabe an) UND gültiger Stichtag.');
    expect(schalter).not.toContain("Schalter genau `true` UND gültiger Stichtag.");
    const env = lies(".env.example");
    expect((env.match(/^# CENTRIC_LOESCHBUCH=true/gm) || [])).toHaveLength(1);
  });

  it("funktionen.json Z10 und design.json Zeile 2 sind konsistent, einzeilig und ohne Privatpfade", () => {
    const fn = JSON.parse(lies("docs/kennzahlen/funktionen.json"));
    const z10 = fn.funktionen.find((f) => f.nr === "Z10");
    expect(z10.geprueft).toBe("nein");
    expect(z10.beleg).toContain("W13-Z10-FIX");
    expect(z10.beleg).toContain("w52-e7w-notwege-mobil.spec.mjs");
    expect(z10.beleg).toContain("bd01b1a1e");

    const rawDesign = lies("docs/kennzahlen/design.json");
    const zeilen = rawDesign.split("\n");
    expect(zeilen[1].startsWith('"stand": {')).toBe(true);
    expect(zeilen[1]).not.toContain(["/home/", "p15/"].join(""));
    const dj = JSON.parse(rawDesign);
    expect(dj.stand.datum).toBe("2026-12-03");
    expect(dj.ansichten).toHaveLength(47);
    const cr = dj.stand.crystal15Uebergang.cr425Zusammenfassung;
    expect(cr.befundStatus).toEqual({ abgenommen: 376, offen: 34, nicht_erreichbar: 15, behoben_lokal: 0 });
    expect(cr.prueftiefe).toEqual({ vollstaendig_ansicht: 409, nicht_erreichbar: 15, teil_in_kompositscreenshot: 1 });
    expect(cr.offenSchweregradVerteilung).toEqual({ hoch: 0, mittel: 6, niedrig: 26, info: 2, ok: 0 });
    expect(cr.imBrowserGeoeffnet).toBe(410);
    expect(cr.screenshotVorhanden).toBe(410);
    expect(cr.visuellGegenCrystalGeprueft).toBe(410);
    expect(cr.relevanteZustaendeDargestellt).toBe(376);
    expect(cr.shardCommits["W16-CR-RECAP-37"]).toBe("888bb1380");
    expect(cr.shardCommits["W16-W15-NE13"]).toBe("559590f15");
    expect(cr.shardCommits["W16-CR-NE-28"]).toBe("888bb1380");
    expect(cr.shardCommits["W16A-CR-RECAP"]).toBe("93b9d8e72");
    expect(cr.shardCommits["W16A-SPEICHER-BEHOBEN-RECAP"]).toBe("ec0be8224");
    expect(cr.shardCommits["W17A-CR-RECAP"]).toBe("7c05e6a36");
    expect(cr.shardCommits["W17B-CR-RECAP"]).toBe("d853ad358");
    expect(cr.shardCommits["W17A-MOD-RECAP"]).toBe("d853ad358");
    expect(cr.shardCommits["W17C-CR-RECAP"]).toBe("22b6b6b4b");
    expect(cr.shardCommits["W17D-CR-RECAP"]).toBe("96dc13d61");
    expect(cr.shardCommits["W18C-PRECHECK"]).toBe("f35e58569");
    expect(cr.shardCommits["W18C-CR-RECAP-5"]).toBe("9c1f79b0d");
  });
});
