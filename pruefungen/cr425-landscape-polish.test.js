/* ==========================================================================
   CR425 Landscape Polish — Regressionstests für P1-1 bis P1-8
   Ohne Live-Uhr, ohne Netz, ohne Browser.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { rahmenStil } from "../src/app/rahmen-stil.js";
import { startStil } from "../src/app/start-stil.js";
import { NichtGespeichert } from "../src/ansichten/speicherlage.jsx";
import { aushangHtml } from "../src/lib/aushang.js";
import { kontoVeraltetZeilen } from "../src/lib/fachlogik.js";
import { Monatsabschluss } from "../src/ansichten/monatsabschluss.jsx";
import { MonatsKorrektur } from "../src/ansichten/monatskorrektur.jsx";
import { Planungsreife } from "../src/ansichten/planungsreife.jsx";
import { RuheWarnung } from "../src/app/ruhewarnung.jsx";
import { ruheWarnungen } from "../src/lib/ruhewarnung.js";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");
const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("CR425 Landscape Polish — CSS-Cluster (P1-1, P1-2, P1-3, P1-6, P1-7, P1-8)", () => {
  it("P1-1: rahmen-stil.js nutzt beidseitige Edge-Fade-Maske, scroll-padding-inline und kompakteres .utab-Padding ohne Farbliterale", () => {
    const rs = rahmenStil();
    expect(rs).toContain("flex-wrap:nowrap !important; overflow-x:auto !important;");
    expect(rs).toContain("scroll-padding-inline:28px 36px;");
    expect(rs).toContain("mask-image:linear-gradient(90deg, transparent, var(--v4-text) 24px, var(--v4-text) calc(100% - 32px), transparent);");
    expect(rs).toContain(".unterleiste .utab{height:34px; min-height:34px; padding:0 10px;");
    expect(rs).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/i);
  });

  it("P1-2 & P1-3 & P1-6 & P1-7: crystal.css bleibt farbliteralfrei und setzt Dialog-Footer, Wunschtag, Vor-App, Tourleiste, Lohnarten-Editor und Details-Chevron", () => {
    const css = lies("src/crystal15/crystal.css");
    const start = css.indexOf("/* === CR425-LANDSCAPE-POLISH === */");
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start);
    expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\s*\(/i);
    // P1-2
    expect(block).toContain(":root[data-v4-app] .blatt .btn-quiet");
    expect(block).toContain("position: sticky;");
    expect(block).toContain("padding: 14px 16px !important;");
    expect(block).toContain(".blatt:has(> div:last-child > .btn-quiet) {\n    padding-bottom: 0 !important;");
    expect(block).toContain("min-height: 36px;");
    expect(block).toContain("opacity: 0.72 !important;");
    // P1-3
    expect(block).toContain("max-height: min(32dvh, 136px) !important;");
    expect(block).toContain("[data-verlustweg] input[type=\"radio\"]");
    expect(block).toContain("scroll-padding-block: 16px;");
    expect(block).toContain("scroll-margin-top: 40px;");
    // P1-6
    expect(block).toContain("@media (max-width: 1180px)");
    expect(block).toContain("table.raster-stapel.lohn-editor-tabelle");
    // P1-7
    expect(block).toContain("::-webkit-details-marker");
    expect(block).toContain("display: flex;");
    expect(block).toContain("details[data-urlaubsfristen] > summary");
    expect(block).toContain("[data-faktor-nachher] details > summary");
  });

  it("P1-6 & P1-8.5: start-stil.js bricht .bt-raster bei 1200 px um und hebt .scrollbereich-Grenzen im Druck auf", () => {
    const ss = startStil();
    expect(ss).toContain("@media (max-width: 1200px){ .bt-raster{grid-template-columns:minmax(0,1fr);} }");
    expect(ss).toContain(".bt-rechts .tarif-zeile > div:first-child{min-width:0 !important;}");
    expect(ss).toContain("@media print{");
    expect(ss).toContain(".scrollbereich,");
    expect(ss).toContain("max-height:none !important; height:auto !important; overflow:visible !important;");
  });

  it("P1-8.1 & P1-8.6: rahmen-stil.js schrumpft das Lade-Gerüst auf 64 px und ergänzt scroll-margin-top für verschachtelte Abschnitte", () => {
    const rs = rahmenStil();
    expect(rs).toContain(".sw-root:has(.lesefenster-stand) > div.nur-breit:first-child");
    expect(rs).toContain("width:64px !important; border-right:1px solid var(--v4-line-soft);");
    expect(rs).toContain(':root[data-v4-app] main.bereich :is([role="status"], [role="alert"], section, h2, h3, [data-vermerk], [data-befund], .karte > div, .karte > div > div){scroll-margin-top:calc(112px + env(safe-area-inset-top));}');
  });
});

describe("CR425 Landscape Polish — Produktlogik & Markup (P1-4, P1-5, P1-7, P1-8)", () => {
  it("P1-4.1 & P1-4.2: NichtGespeichert übersetzt rohe Fehlerkennungen und ISO-Daten in der Anzeige, behält den Rohwert im Support-Link", () => {
    const abgemeldet = text(renderToStaticMarkup(h(NichtGespeichert, {
      lage: { art: "abgemeldet", text: "nicht-angemeldet" }, melde() {}, aufGeloest() {},
    })));
    expect(abgemeldet).toContain("Sitzung nicht angemeldet");
    expect(abgemeldet).not.toContain("nicht-angemeldet");

    const netz = text(renderToStaticMarkup(h(NichtGespeichert, {
      lage: { art: "netz", text: "Failed to fetch" }, melde() {}, aufGeloest() {},
    })));
    expect(netz).toContain("Server nicht erreichbar");
    expect(netz).not.toContain("Failed to fetch");

    const sperreHtml = renderToStaticMarkup(h(NichtGespeichert, {
      lage: { art: "server", text: "RAUM_GESPERRT", zeit: "2026-12-22T09:00:00.000Z" }, melde() {}, aufGeloest() {},
    }));
    expect(text(sperreHtml)).toContain("Datenraum vorübergehend gesperrt");
    expect(text(sperreHtml)).not.toContain("RAUM_GESPERRT");
    expect(sperreHtml).toContain("RAUM_GESPERRT"); // roh im mailto-Link

    const kal = text(renderToStaticMarkup(h(NichtGespeichert, {
      lage: { art: "kalendertag", text: "Datum 2026-02-30 existiert nicht." }, melde() {}, aufGeloest() {},
    })));
    expect(kal).toContain("Datum 2026-02-30 existiert nicht.");
    expect(kal).not.toContain("30.02.2026");

    const regel = text(renderToStaticMarkup(h(NichtGespeichert, {
      lage: { art: "regel", text: "Einteilung am 2026-12-22 nicht möglich: Ruhezeit unter 11 Stunden." }, melde() {}, aufGeloest() {},
    })));
    expect(regel).toContain("Einteilung am 22.12.2026 nicht möglich");
    expect(regel).not.toContain("2026-12-22");

    const isoZeit = text(renderToStaticMarkup(h(NichtGespeichert, {
      lage: { art: "server", text: "Stand 2026-12-22T09:00:00.000Z am 2026-12-22" }, melde() {}, aufGeloest() {},
    })));
    expect(isoZeit).toContain("2026-12-22T09:00:00.000Z");
    expect(isoZeit).toContain("am 22.12.2026");
    expect(isoZeit).not.toContain("22.12.2026T09:00");
  });

  it("P1-4.3: aushangHtml formatiert ISO-UTC-Freigabezeitpunkt auf Europe/Berlin statt Roh-ISO", () => {
    const html = aushangHtml({
      m: { name: "Testbetrieb", dienstarten: [], einheiten: [{ id: "e1", name: "Station A" }], zyklus: { tage: ["-"] } },
      e: { id: "e1", name: "Station A" },
      ym2: "2026-12",
      einheitId: "e1",
      fg: { stand: 2, zeit: "2026-12-01T08:00:00.000Z" },
    });
    expect(html).not.toContain("2026-12-01T08:00:00.000Z");
    expect(html).toContain("01.12.2026");
    expect(html).toContain("09:00");
  });

  it("P1-5: kontoVeraltetZeilen, Monatsabschluss und MonatsKorrektur rendern niemals (Revision undefined)", () => {
    const mOhneRev = {
      id: "m1",
      personen: [],
      monatsabschluss: {
        "2026-12": {
          abgeschlossen: true,
          am: "2026-12-01T08:00:00.000Z",
          revision: 2,
          revisionen: [{ revision: 1 }],
          lohnexport: { am: "2026-12-01T09:00:00.000Z" },
          verlauf: [],
          kontoVeraltet: [{ durch: "2026-11" }],
        },
      },
    };
    const zeilen = kontoVeraltetZeilen(mOhneRev, "2026-12");
    expect(zeilen[0]).not.toContain("undefined");
    expect(zeilen[0]).toContain("November 2026 wurde nach diesem Export korrigiert.");

    const sitz = { rolle: "leitung", mandant: mOhneRev, person: { id: "p1", rolle: "leitung", bereich: "ALLE", vorname: "Ada", nachname: "Admin" } };
    const absHtml = text(renderToStaticMarkup(h(Monatsabschluss, { sitz, ym: "2026-12", akt: {} })));
    expect(absHtml).toContain("November 2026 korrigiert");
    expect(absHtml).not.toContain("Revision undefined");

    const korHtml = text(renderToStaticMarkup(h(MonatsKorrektur, { sitz, ym: "2026-12", akt: { monatKorrektur: async () => {} } })));
    expect(korHtml).toContain("November 2026 korrigiert");
    expect(korHtml).not.toContain("Revision undefined");

    const mMitRev = { ...mOhneRev, monatsabschluss: { "2026-12": { ...mOhneRev.monatsabschluss["2026-12"], kontoVeraltet: [{ durch: "2026-11", revision: 3 }] } } };
    expect(kontoVeraltetZeilen(mMitRev, "2026-12")[0]).toContain("(Revision 3)");
    for (const bad of ["", " ", false, []]) {
      const mBad = { ...mOhneRev, monatsabschluss: { "2026-12": { ...mOhneRev.monatsabschluss["2026-12"], kontoVeraltet: [{ durch: "2026-11", revision: bad }] } } };
      expect(kontoVeraltetZeilen(mBad, "2026-12")[0]).not.toContain("(Revision");
      expect(text(renderToStaticMarkup(h(Monatsabschluss, { sitz: { ...sitz, mandant: mBad }, ym: "2026-12", akt: {} })))).not.toContain("(Revision");
      expect(text(renderToStaticMarkup(h(MonatsKorrektur, { sitz: { ...sitz, mandant: mBad }, ym: "2026-12", akt: { monatKorrektur: async () => {} } })))).not.toContain("(Revision");
    }
    const sitzMitRev = { ...sitz, mandant: mMitRev };
    expect(text(renderToStaticMarkup(h(Monatsabschluss, { sitz: sitzMitRev, ym: "2026-12", akt: {} })))).toContain("November 2026 korrigiert (Revision 3)");
    expect(text(renderToStaticMarkup(h(MonatsKorrektur, { sitz: sitzMitRev, ym: "2026-12", akt: { monatKorrektur: async () => {} } })))).toContain("November 2026 korrigiert (Revision 3)");
  });

  it("P1-7: Planungsreife rendert Tabler-SVG-Icon statt roher Unicode-Dreiecke", () => {
    const html = renderToStaticMarkup(h(Planungsreife, { m: { personen: [] }, ym: "2026-12", heute: "2026-11-21" }));
    expect(html).toContain("<svg");
    expect(html).not.toContain("▲"); // kollision-ok: fester Unicode-Statusmarker aus Planungsreife
    expect(html).not.toContain("◆"); // kollision-ok: fester Unicode-Statusmarker aus Planungsreife
    expect(html).not.toContain("●"); // kollision-ok: fester Unicode-Statusmarker aus Planungsreife
  });

  it("P1-8.2: RuheWarnung sitzt unterhalb des fixierten Kopfblocks und ruheWarnungen vermeidet doppelten Punkt", () => {
    const html = renderToStaticMarkup(h(RuheWarnung, { warnungen: [{ schluessel: "k1", text: "Hinweis" }], onClose() {} }));
    expect(html).toContain("top:calc(var(--kopf-hoehe, 64px) + var(--unter-hoehe, 48px) + 8px)");

    const m = {
      id: "m1",
      personen: [{ id: "p1", vorname: "Kim", nachname: "Test", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
      einheiten: [{ id: "e1", name: "E1" }],
      dienstarten: [
        { id: "G", name: "Geteilt", kurz: "G", start: "07:00", ende: "11:00", zweiterAbschnitt: { start: "17:00", ende: "21:30" } },
        { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00" },
      ],
      zyklus: { tage: ["-"] },
      anker: "2026-01-05",
      abweichungen: { "p1|2026-12-22": "G" },
      abwesenheiten: [],
      einstellungen: {},
    };
    const w = ruheWarnungen(m, [{ pid: "p1", d: "2026-12-23", wert: "F" }], null);
    expect(w).toHaveLength(1);
    const rwHtml = renderToStaticMarkup(h(RuheWarnung, { warnungen: w, onClose() {} }));
    expect(rwHtml).toContain("am 23.12.");
    expect(rwHtml).not.toContain("23.12..");
  });

  it("P1-8.3: Zahlungsstatus-Karte baut Kopf- und Metadatenzeile ohne hängenden Middot", () => {
    const src = lies("src/komponenten/zahlungsstatus-karte.jsx");
    expect(src).toContain('{[r.rechnungsNummer, r.mandantName || r.mandantId].filter(Boolean).join(" · ")}');
    expect(src).toContain("(r.abrechnungsMonat || r.monat)");
    expect(src).toContain('.filter(Boolean).join(" · ")');
  });

  it("P1-8.4: fremdVerworfen unterdrückt den doppelten Toast bei lage.art === 'fremd'", () => {
    const src = lies("src/ansichten/speicherlage.jsx");
    expect(src).toContain("function fremdVerworfen(melde, still = false)");
    expect(src.match(/fremdVerworfen\(melde, lage\.art === "fremd"\)/g)).toHaveLength(4);
  });
});
