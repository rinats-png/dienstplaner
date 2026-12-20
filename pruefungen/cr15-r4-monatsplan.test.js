/* ==========================================================================
   CRYSTAL 1.5 R4 — Kompakte Plan-Arbeitsflächen & ruhige Kalenderflächen im Hell-Modus

   Geprüft (ohne Browser / Playwright; echte Viewport-Messung folgt durch R7):
     - PlanGlas.jsx: keine weißen Glanz-Radialverläufe (--c15-glanz) mehr über Plankarten/Kalendertabellen;
       opaker .scrollbereich (var(--v4-flaeche)); Hell-Modus ohne Hintergrundlinien-Durchschein; kompakte Stufe (46 px).
     - Monatsplan: kompakte Hülle (.mp-kompakt), sekundäre Kennzahlen/Freigabe/Standorte in <details class="mp-details">
       (standardmäßig zu, bei aktivem Entwurf offen), alle 31 Tagesköpfe & Bedienelemente erhalten.
     - Wochenliste, Jahresansicht, Personaleinsatz und Schichtfolge tragen kompakte Arbeitsflächenklassen.
     - start-stil.js: R4-Regeln nur über Tokens (keine Farbliterale), klebende Tabellenköpfe, Touch-Ziele (>= --v4-ziel).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { planGlasStil } from "../src/crystal15/PlanGlas.jsx";
import { startStil } from "../src/app/start-stil.js";

const HEUTE = "2026-12-10";
const ym = "2026-12";
let F, MP, WL, JA, EP, SF;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  F = await import("../src/lib/fachlogik.js");
  MP = await import("../src/ansichten/monatsplan.jsx");
  WL = await import("../src/ansichten/wochenliste.jsx");
  JA = await import("../src/ansichten/jahresansicht.jsx");
  EP = await import("../src/ansichten/einsatzplan.jsx");
  SF = await import("../src/ansichten/schichtfolge.jsx");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const lindenhof = () => F.demobestand().mandanten.find((m) => m.id === "m-lindenhof");
const sitzVon = (m, rolle = "leitung") => ({
  rolle: "kunde",
  mandant: m,
  person: m.personen.find((p) => p.rolle === rolle) || { ...m.personen[0], rolle, bereich: "ALLE" },
});
const akt = new Proxy({}, { get: () => () => undefined });

describe("Crystal 1.5 R4: PlanGlas ruhig und kompakt", () => {
  const stil = planGlasStil().replace(/\/\*[\s\S]*?\*\//g, " ");

  it("entfernt weiße Glanzschlieren über Kalenderdaten und macht .scrollbereich opak", () => {
    expect(stil).not.toMatch(/\.c15-plan > \.karte[^{]*\{[^}]*var\(--c15-glanz\)/);
    expect(stil).not.toMatch(/\.c15-wochen > \.karte:nth-child\(even\)\{[^}]*var\(--c15-glanz\)/);
    expect(stil).toContain(".c15-plan > .karte:not(.c15-ohne-glas) .scrollbereich{background:var(--v4-flaeche);}");
  });

  it("unterdrückt Hintergrundlinien im Hell-Modus auf Stufe und Plankarten", () => {
    expect(stil).toMatch(/html\[data-v4-app\]\[data-thema="hell"\] \.sw-root:not\(\.feldmodus\) \.c15-stufe\{[^}]*background-color:var\(--v4-flaeche\); background-image:none;/);
    expect(stil).toMatch(/html\[data-v4-app\]\[data-thema="hell"\] \.sw-root:not\(\.feldmodus\) :is\(\.c15-plan > \.karte, \.c15-wochen > \.karte\)\{[^}]*background-color:var\(--v4-flaeche\); background-image:none;/);
  });

  it("kompaktiert die Filterstufe (.c15-stufe-inhalt) auf min-height:46px", () => {
    expect(stil).toContain("min-height:46px;");
  });
});

describe("Crystal 1.5 R4: Monatsplan & Nachbaransichten kompakt", () => {
  it("Monatsplan: .mp-kompakt, <details class=\"mp-details\"> zu (bei Entwurf offen), 31 Tagesköpfe erhalten", () => {
    const htmlZu = renderToStaticMarkup(h(MP.Monatsplan, {
      sitz: sitzVon(lindenhof()), ym, setYm() {}, oeffneTag() {}, akt, schmal: false,
    }));
    expect(htmlZu).toContain('class="mp-kompakt"');
    expect(htmlZu).toMatch(/<details class="mp-details">/);
    expect(htmlZu).toContain('class="mp-details-kopf noprint"');
    expect(htmlZu).toContain('aria-label="Kennzahlen des Monats"');
    expect(htmlZu).toContain('aria-label="Plan filtern"');
    expect(htmlZu).toMatch(/(Plan|Erneut) freigeben/);
    expect((htmlZu.match(/aria-label="Tag · /g) || []).length).toBe(31);

    const mMarkiert = lindenhof();
    mMarkiert.einstellungen = { ...(mMarkiert.einstellungen || {}), entwurfsmodell: { aktiv: true, am: "2026-10-01T08:00:00Z", von: "x" } };
    const htmlOffen = renderToStaticMarkup(h(MP.Monatsplan, {
      sitz: sitzVon(mMarkiert), ym, setYm() {}, oeffneTag() {}, akt, schmal: false,
      entwurf: h("div", { "data-testid": "entwurf-aktiv" }, "Entwurf"),
    }));
    expect(htmlOffen).toMatch(/<details class="mp-details" open="">/);
    expect(htmlOffen).toContain('data-testid="entwurf-aktiv"');
  });

  it("Wochenliste, Jahresansicht, Personaleinsatz und Schichtfolge tragen kompakte Klassen", () => {
    const m = lindenhof();
    const sitz = sitzVon(m);
    const wlBreit = renderToStaticMarkup(h(WL.Wochenliste, {
      sitz, ym, oeffneTag() {}, bes: { "2026-12-01": {} }, lage: { tage: [] }, stufe: true,
    }));
    expect(wlBreit).toContain("wl-kompakt");
    const wlMobil = renderToStaticMarkup(h(WL.Wochenliste, {
      sitz, ym, oeffneTag() {}, bes: { "2026-12-01": {} }, lage: { tage: [] }, stufe: false,
    }));
    expect(wlMobil).toContain("wl-kompakt");

    expect(renderToStaticMarkup(h(JA.Jahresansicht, { sitz, ym, oeffnePerson() {} }))).toContain("plan-kompakt ja-kompakt");
    expect(renderToStaticMarkup(h(EP.Einsatzplan, { sitz, ym, setYm() {}, akt, oeffnePerson() {} }))).toContain("plan-kompakt ep-kompakt");
    expect(renderToStaticMarkup(h(SF.Schichtfolge, { sitz, akt }))).toContain("plan-kompakt sf-kompakt");
  });

  it("start-stil.js R4-Block: keine Farbliterale, klebende Köpfe, Touch-Ziele >= --v4-ziel", () => {
    const css = startStil();
    const ab = css.indexOf("Crystal 1.5 R4:");
    expect(ab).toBeGreaterThan(0);
    const r4 = css.slice(ab).replace(/\/\*[\s\S]*?\*\//g, " ");
    expect(r4).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    expect(r4).toContain('.mp-kompakt table[role="grid"] thead{position:sticky; top:0;');
    expect(r4).toContain(".ep-kompakt .einsatz-stapel thead{position:sticky; top:0;");
    expect(r4).toContain(".ja-kompakt [data-jahresuebersicht] .raster thead th{position:sticky; top:0;");
    expect(r4).toContain(".sf-kompakt .raster thead th{position:sticky; top:0;");
    expect(r4).toMatch(/@media \(pointer: coarse\)\{[\s\S]*var\(--v4-ziel\)/);
  });
});
