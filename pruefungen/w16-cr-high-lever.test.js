/* ==========================================================================
   W16-CR-HIGH-LEVER — Schlanke Regressionstests für die 2 größten offenen
   CR425-Fix-Cluster:
     1) W16-B-MONATSPLAN-BREITE (plan-einsatzplan, plan-monatsplan-personen,
        plan-monatsplan-woche, nav-monatsknopf, nav-standortwahl-dropdown +
        Begleitbefunde plan-monatsplan, plan-monatsplan-freigabe)
     2) W16-B-SPEICHERLAGE-STICKY (16 sys-speicher-* + Begleitbefund
        pers-betrieb-ueberblick)
   Keine Uhr im Prüfwert, kein Netz, kein Browser.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { startStil } from "../src/app/start-stil.js";
import { rahmenStil } from "../src/app/rahmen-stil.js";
import { FreigabeKnopf } from "../src/ansichten/freigabeleiste.jsx";
import { NichtGespeichert, SPEICHERLAGE } from "../src/ansichten/speicherlage.jsx";
import { grundUndHinweis } from "../src/lib/fehlertext.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");
const ohneKommentare = (s) => s.replace(/\/\*[\s\S]*?\*\//g, " ");

const testSitz = (freigaben = {}) => ({
  rolle: "kunde",
  mandant: {
    id: "m-test",
    name: "Testbetrieb",
    bundesland: "HE",
    einheiten: [{ id: "e1", name: "Einheit 1", farbe: "#1D4ED8", versatz: 0, pool: false }],
    dienstarten: [{ id: "F", name: "Frühdienst", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#1D4ED8" }],
    personen: [],
    abweichungen: {},
    abwesenheiten: [],
    freigaben,
    einstellungen: {},
  },
  person: { id: "p1", rolle: "leitung", bereich: "ALLE", vorname: "Test", nachname: "Leitung" },
});

describe("W16-B-MONATSPLAN-BREITE", () => {
  it("FreigabeKnopf bricht weder bei Erstfreigabe noch bei 'Erneut freigeben' um", () => {
    const erstHtml = renderToStaticMarkup(h(FreigabeKnopf, {
      sitz: testSitz({}),
      ym: "2026-12",
      akt: { freigeben() {} },
    }));
    expect(erstHtml).toContain("Plan freigeben");
    expect(erstHtml).toContain("white-space:nowrap");
    expect(erstHtml).toContain("flex-shrink:0");

    const erneutHtml = renderToStaticMarkup(h(FreigabeKnopf, {
      sitz: testSitz({ "2026-12": { stand: 1, zeit: "2026-12-01T08:00:00Z", durch: "Leitung" } }),
      ym: "2026-12",
      akt: { freigeben() {} },
    }));
    expect(erneutHtml).toContain("Erneut freigeben");
    expect(erneutHtml).toContain("white-space:nowrap");
    expect(erneutHtml).toContain("flex-shrink:0");
  });

  it("start-stil.js verbreitert Suchfeld, hebt min-width der Standortwahl auf und passt Personen-/Einsatzplan-Spalten an", () => {
    const css = ohneKommentare(startStil());
    expect(css).toContain(".mp-kompakt .mp-werkzeugleiste .sel{width:auto !important; min-width:0 !important; max-width:150px;");
    expect(css).toContain(".mp-kompakt .mp-werkzeugleiste{gap:3px !important;}");
    expect(css).toContain(".mp-kompakt .c15-stufe-inhalt .filterleiste .suchfeld{flex:1 1 260px; max-width:340px; min-width:0;}");
    expect(css).toContain(".mp-kompakt table[role=\"grid\"] tbody tr.mk-person th{min-width:124px !important; max-width:168px; padding-left:10px !important; padding-right:8px !important;}");
    expect(css).toContain(".mp-kompakt table[role=\"grid\"] tbody tr.mk-person td:not([data-zelle]){min-width:52px !important; padding-left:6px !important; padding-right:8px !important; white-space:nowrap;}");
    expect(css).toContain("html[data-v4-app] main.bereich:has(.ep-kompakt){padding-left:14px; padding-right:14px;}");
    expect(css).toContain(".ep-kompakt .einsatz-stapel{min-width:0 !important;}");
    expect(css).toContain(".ep-kompakt .einsatz-stapel thead th:first-child,");
    expect(css).toContain(".ep-kompakt .einsatz-stapel tbody td.einsatz-name{min-width:152px !important; padding-left:12px !important; padding-right:10px !important;}");
    expect(css).toContain(".ep-kompakt .einsatz-stapel tbody td.einsatz-tag{min-width:25px !important; padding-left:0 !important; padding-right:0 !important;}");
    expect(css).toContain(".ep-kompakt .einsatz-stapel tbody td.einsatz-summe{padding-left:10px !important; padding-right:12px !important;}");
  });

  it("tablet-monatsplan.css verdichtet das Dock ab <= 1120 px (1024×768) und erhöht den Bodenabstand bei Umbruch <= 960 px", () => {
    const css = ohneKommentare(lies("src/tablet/tablet-monatsplan.css"));
    expect(css).toMatch(/@media \(max-width: 1120px\)\s*\{[\s\S]*\.tmp-werkzeug-dock\s*\{[\s\S]*gap:\s*5px;[\s\S]*padding:\s*6px 10px;/);
    expect(css).toMatch(/@media \(max-width: 1120px\)\s*\{[\s\S]*\.tmp-knopf\s*\{[\s\S]*padding:\s*0 9px;/);
    expect(css).toMatch(/@media \(max-width: 960px\)\s*\{[\s\S]*\.tmp-werkzeug-dock\s*\{[\s\S]*flex-wrap:\s*wrap;/);
    expect(css).toMatch(/@media screen and \(max-width: 960px\)\s*\{[\s\S]*scroll-padding-bottom:\s*calc\(180px \+ env\(safe-area-inset-bottom, 0px\)\);[\s\S]*scroll-margin-bottom:\s*calc\(180px \+ env\(safe-area-inset-bottom, 0px\)\);/);
  });
});

describe("W16-B-SPEICHERLAGE-STICKY", () => {
  it("NichtGespeichert setzt scrollMarginTop, bindet 'ein.' geschützt und rendert 'Uns schreiben' als Pill-Link", () => {
    expect(SPEICHERLAGE.stempelStand.text).toContain("noch einmal\u00a0ein.");
    const html = renderToStaticMarkup(h(NichtGespeichert, {
      lage: { art: "server", text: "Interner Serverfehler.", status: 500, zeit: "2026-12-21T10:00:00Z" },
      melde() {},
      aufGeloest() {},
    }));
    expect(html).toContain("scroll-margin-top:calc(var(--kopf-hoehe) + 108px)");
    expect(html).toMatch(/<a class="btn btn-sm btn-quiet"[^>]*>Uns schreiben<\/a>/);
  });

  it("grundUndHinweis trennt unpunktiertes 'Gesperrt' sauber vom Servertext und lässt Satzende unverändert", () => {
    expect(grundUndHinweis({
      fehler: "Gesperrt",
      text: "Der Raum wird gerade gesichert. Bitte in 2 Minuten erneut versuchen.",
    })).toBe("Gesperrt — Der Raum wird gerade gesichert. Bitte in 2 Minuten erneut versuchen.");
    expect(grundUndHinweis({ fehler: "A ist so.", text: "Bitte B." })).toBe("A ist so. Bitte B.");
    expect(grundUndHinweis({ fehler: "Hinweis:", text: "Neu laden." })).toBe("Hinweis: Neu laden.");
  });

  it("rahmen-stil.js und crystal.css halten Sticky-Abstand und Pill-Rahmen für Alert-Aktionen nur mit Tokens", () => {
    const rahmen = ohneKommentare(rahmenStil());
    expect(rahmen).toContain("html:has(.kopfblock){scroll-padding-top:calc(var(--kopf-hoehe) + 108px);}");
    expect(rahmen).toContain('main.bereich > [role="status"], main.bereich > [role="alert"]{scroll-margin-top:calc(var(--kopf-hoehe) + 108px);}');

    const crystal = ohneKommentare(lies("src/crystal15/crystal.css"));
    const block = crystal.slice(crystal.indexOf(':root[data-v4-app] [role="alert"] .btn-quiet'));
    expect(block).toContain("border-color: var(--v4-line);");
    expect(block).toContain(':root[data-v4-app] [role="alert"] .btn-danger');
    expect(block).toContain("border-color: var(--v4-danger);");
    expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  });

  it("Hintergrund-Fixture pflegebetrieb-synthetisch.mjs ist frei von Alt-Petrol #017070", () => {
    expect(lies("werkzeug/pflegebetrieb-synthetisch.mjs")).not.toContain("#017070");
  });
});
