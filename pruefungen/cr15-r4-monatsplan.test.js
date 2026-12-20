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
import { planGlasStil, SchichtChip } from "../src/crystal15/PlanGlas.jsx";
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

  it("V3 § 8 Zielauflösungen (1280×720 bis 3840×2160) & Runde 1b Arbeitsflächenklassen", () => {
    const css = startStil();
    const ab = css.indexOf("Crystal 1.5 R4:");
    const r4 = css.slice(ab).replace(/\/\*[\s\S]*?\*\//g, " ");
    expect(r4).toContain("@media (min-width: 1200px) and (max-width: 1519px){");
    expect(r4).toContain(".mp-kompakt table[role=\"grid\"]{min-width:0 !important;}");
    expect(r4).toContain("@media (min-width: 1025px) and (max-height: 780px){");
    expect(r4).toContain("max-height:calc(100dvh - 200px)");
    expect(r4).toContain("@media (min-width: 1800px){");
    expect(r4).toContain("max-width:min(100%, 1920px)");
    expect(r4).toContain("@media (min-width: 2200px){");
    expect(r4).toContain("max-width:min(100%, 2480px)");
    expect(r4).toContain(":is(.sp-kompakt, .ug-kompakt, .bb-kompakt, .nw-kompakt, .ps-kompakt) :is(table, .raster) thead{");
  });

  it("Runde 1b Ansichten: Selbstplanung, Bereitschaft, Untergrenzen, Belastung, Belastbarkeit, Planstand, Sondereinsätze, Nachweise", async () => {
    const m = lindenhof();
    const sitz = sitzVon(m);
    const [SP, BR, UG, BL, BB, PS, SE, NW] = await Promise.all([
      import("../src/ansichten/selbstplanung.jsx"),
      import("../src/ansichten/bereitschaft.jsx"),
      import("../src/ansichten/untergrenzen.jsx"),
      import("../src/ansichten/belastung.jsx"),
      import("../src/ansichten/belastbarkeit.jsx"),
      import("../src/ansichten/planstand.jsx"),
      import("../src/ansichten/sondereinsaetze.jsx"),
      import("../src/ansichten/nachweise.jsx"),
    ]);
    expect(renderToStaticMarkup(h(SP.Selbstplanung, { sitz, akt, gehZu() {} }))).toContain("plan-kompakt sp-kompakt");
    expect(renderToStaticMarkup(h(BR.Bereitschaft, { sitz, akt, oeffneTag() {} }))).toContain("plan-kompakt br-kompakt");
    expect(renderToStaticMarkup(h(UG.Untergrenzen, { sitz, akt, ym }))).toContain("plan-kompakt ug-kompakt");
    expect(renderToStaticMarkup(h(BL.Belastung, { sitz, akt, gehZu() {} }))).toContain("plan-kompakt bl-kompakt");
    expect(renderToStaticMarkup(h(BB.Belastbarkeit, { sitz, akt, oeffneTag() {} }))).toContain("plan-kompakt bb-kompakt");
    const mMitPlanstand = { ...m, planstaende: { ...(m.planstaende || {}), [ym]: { zeit: `${HEUTE}T10:00:00Z`, zellen: {} } } };
    expect(renderToStaticMarkup(h(PS.Planstand, { sitz: sitzVon(mMitPlanstand), ym, akt }))).toContain("ps-kompakt");
    expect(renderToStaticMarkup(h(SE.Sondereinsaetze, { sitz, akt }))).toContain("plan-kompakt se-kompakt");
    expect(renderToStaticMarkup(h(NW.Nachweise, { sitz, akt }))).toContain("plan-kompakt nw-kompakt");
  });

  it("WCAG 1.4.12 & A11y (Worker-14-Zusatzbefund): keine festen input/select-Höhen, SchichtChip mit aria-label", () => {
    const pg = planGlasStil();
    expect(pg).toContain("min-height:36px; height:auto;");
    const css = startStil();
    expect(css).toContain(".mk-raster > .filterleiste .suchfeld .inp, .mk-raster > .filterleiste .sel{min-height:36px; height:auto;");
    expect(css).toContain("min-height:32px; height:auto; padding:0 10px;");
    const abwHtml = renderToStaticMarkup(h(SchichtChip, { abw: { art: "urlaub" }, size: 23 }));
    expect(abwHtml).toMatch(/role="img" aria-label="[^"]+"/);
    const daHtml = renderToStaticMarkup(h(SchichtChip, { da: { id: "f", name: "Frühdienst", kurz: "F", farbe: "#1D4ED8", start: "06:00", ende: "14:00" }, size: 23 }));
    expect(daHtml).toMatch(/role="img" aria-label="Frühdienst 06:00/);
  });

  it("Runde 1c Ansichten: Zeitachse, Arbeitszeitverteilung, Kontoblatt, Lenkzeiten, Prüfung", async () => {
    const m = lindenhof();
    const sitz = sitzVon(m);
    const p = m.personen[0];
    const [ZA, AZV, KB, LZ, PR] = await Promise.all([
      import("../src/ansichten/zeitachse.jsx"),
      import("../src/ansichten/arbeitszeitverteilung.jsx"),
      import("../src/ansichten/kontoblatt.jsx"),
      import("../src/ansichten/lenkzeiten.jsx"),
      import("../src/ansichten/pruefung.jsx"),
    ]);
    expect(renderToStaticMarkup(h(ZA.Zeitachse, { sitz, oeffneTag() {}, akt }))).toContain("plan-kompakt za-kompakt");
    expect(renderToStaticMarkup(h(AZV.ArbeitszeitverteilungKarte, { m, p, akt, jahr: 2026 }))).toContain("azv-kompakt");
    expect(renderToStaticMarkup(h(KB.Kontoblatt, { m, p, verlauf: [{ ym: "2026-11", kto: 2 }, { ym: "2026-12", kto: 5 }] }))).toContain("kb-kompakt");
    expect(renderToStaticMarkup(h(LZ.Lenkzeiten, { sitz, akt }))).toContain("plan-kompakt lz-kompakt");
    expect(renderToStaticMarkup(h(PR.Pruefung, { sitz, ym, setYm() {}, oeffneTag() {}, akt }))).toContain("plan-kompakt pr-kompakt");
    const css = startStil();
    const r4 = css.slice(css.indexOf("Crystal 1.5 R4:")).replace(/\/\*[\s\S]*?\*\//g, " ");
    expect(r4).toContain(":is(.lz-kompakt, .pr-kompakt) :is(table, .raster) thead{");
    expect(r4).toContain(":is(.lz-kompakt, .azv-kompakt, .pr-kompakt, .za-kompakt) :is(.inp, .sel){min-height:36px; height:auto;}");
    expect(r4).toContain(".kb-kompakt{padding:18px 20px !important;}");
  });

  it("Befund #3: Monatsplan-Aktionsleiste (.mp-werkzeugleiste) einzeilig bei 1280–1799 px", () => {
    const html = renderToStaticMarkup(h(MP.Monatsplan, {
      sitz: sitzVon(lindenhof()), ym, setYm() {}, oeffneTag() {}, akt, schmal: false,
    }));
    expect(html).toContain("noprint mp-werkzeugleiste");
    const css = startStil();
    expect(css).toContain(".mp-kompakt .mp-werkzeugleiste{gap:5px !important; align-items:center;}");
    expect(css).toContain(".mp-kompakt .mp-werkzeugleiste > .btn-primary{margin-left:auto;}");
    expect(css).toContain(".mp-kompakt .mp-werkzeugleiste .sel{max-width:136px;}");
  });
});
