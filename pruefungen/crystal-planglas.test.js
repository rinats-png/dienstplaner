/* ==========================================================================
   CRYSTAL 1.5, Paket „Start und Planung“ — PlanGlas und Planansichten (Betreiberauftrag 16.12.2026, Punkt 8)

   Geprüft wird, was React rendert (Quelle der Form: PlanGlas des Pakets, hier an CENTRIC angepasst):
     - Tastaturgitter bleibt: table role="grid", genau eine Zelle im Tabulatorlauf (Roving-Tabindex), alle Zellen mit
       data-zelle und zugänglichem Namen, kein zusätzliches tabindex durch PlanGlas; die Filterleiste steht in der Stufe
       mit dem Namen „Plan filtern“ und behält Suche, Dienstart, „nur knappe Tage“, „Personen zeigen“, „Zurücksetzen“;
     - Woche (Wochenliste) und Personen (Personenzeilen) bleiben bedienbar und sind in Glashüllen;
     - Aufbau des Stils: Container-Query (nicht Fensterbreite), Touch-Ziele über --v4-ziel, Erhöhter Kontrast, Dichte,
       reduzierte Transparenz, forced-colors, Druck; 320 px: nichts mit fester Breite über der Hülle; nur Variablen;
     - Schichtfarben über schichtTon/schichtFlaeche in beiden Themes, Signalfarben getrennt davon.
   Keine Uhr, kein Netz.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { C, C_DUNKEL, C_HELL } from "../src/farben.js";
import { V4_FARBEN } from "../src/v4/tokens.js";
import { planGlasStil, PlanGlas, SchichtChip, WochenGlas } from "../src/crystal15/PlanGlas.jsx";

const HEUTE = "2026-11-04";
const ym = "2026-11";
const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
let F, MP, WL;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  F = await import("../src/lib/fachlogik.js");
  MP = await import("../src/ansichten/monatsplan.jsx");
  WL = await import("../src/ansichten/wochenliste.jsx");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const lindenhof = () => F.demobestand().mandanten.find((m) => m.id === "m-lindenhof");
const sitzVon = (m, rolle) => ({ rolle: "kunde", mandant: m,
  person: m.personen.find((p) => p.rolle === rolle) || { ...m.personen[0], rolle, bereich: "ALLE" } });
const akt = new Proxy({}, { get: () => () => undefined });
const plan = (rolle = "leitung", extra = {}) => renderToStaticMarkup(h(MP.Monatsplan,
  { sitz: sitzVon(lindenhof(), rolle), ym, setYm() {}, oeffneTag() {}, akt, schmal: false, ...extra }));
const stil = planGlasStil().replace(/\/\*[\s\S]*?\*\//g, " ");

describe("PlanGlas im Monatsplan: Tastaturgitter und Struktur bleiben", () => {
  it("Gitter: role=grid, genau eine Zelle im Tabulatorlauf, alle Zellen benannt", () => {
    const html = plan();
    expect(html).toMatch(/<table role="grid" aria-label="Monatsplan[^"]*"/);
    const zellen = [...html.matchAll(/<(?:td|th)\b[^>]*data-zelle="ja"[^>]*>/g)].map((x) => x[0]);
    expect(zellen.length).toBeGreaterThan(100);
    expect(zellen.filter((z) => /tabindex="0"/.test(z))).toHaveLength(1);
    expect(zellen.filter((z) => /tabindex="-1"/.test(z))).toHaveLength(zellen.length - 1);
    for (const z of zellen) { expect(z).toContain('role="gridcell"'); expect(z).toMatch(/aria-label="[^"]+"/); }
  });
  it("PlanGlas selbst fügt keinen Tabstopp, keine Rolle auf Zellen und keinen Tastaturfänger hinzu", () => {
    const q = lies("src/crystal15/PlanGlas.jsx").replace(/\/\*[\s\S]*?\*\//g, " ");
    expect(q).not.toMatch(/tabIndex|onKeyDown|onKeyUp|role="gridcell"|role="grid"/);
    const html = renderToStaticMarkup(h(PlanGlas, { filter: h("div", null, "F") }, h("p", null, "Karte")));
    expect(html).not.toMatch(/tabindex/i);
  });
  it("Filterleiste in der Stufe „Plan filtern“ vor der Karte; Eingaben und Namen unverändert", () => {
    const html = plan();
    const stufe = html.indexOf('class="c15-stufe"'), tab = html.indexOf('<table role="grid"');
    expect(stufe).toBeGreaterThan(0); expect(tab).toBeGreaterThan(stufe);
    const k = html.slice(stufe, tab);
    expect(k).toContain('role="group" aria-label="Plan filtern"');
    for (const t of ['aria-label="Nach Dienstart filtern"', "alle Dienstarten", "nur knappe Tage", "Personen zeigen", "Zurücksetzen", 'class="inp"'])
      expect(k, t).toContain(t);
    expect(k).toMatch(/<svg aria-hidden="true"/);   /* Kontur der Stufe: nur Zierde */
    expect(html).toContain('class="c15-plan"');
    expect(html).toMatch(/class="c15-plan">.*<div class="karte[^"]*mk-raster/s);
  });
  it("Rollen: alle sehen dieselbe Struktur; Personenzeilen nur nach Recht (unverändert)", () => {
    for (const r of ["leitung", "planer", "subplaner", "mitarbeiter", "betriebsrat"]) {
      const html = plan(r);
      expect(html, r).toContain('class="c15-stufe"');
      expect(html, r).toContain('<table role="grid"');
    }
  });
  it("Wochenvariante (schmal oder „Woche“): Glashülle, Tageskarten mit Kopfzeile als Schaltfläche, kein Raster", () => {
    const html = plan("leitung", { schmal: true });
    expect(html).toContain('class="c15-wochen"');
    expect(html).not.toContain('<table role="grid"');
    expect(html).not.toContain('class="c15-stufe"');
    expect((html.match(/role="button"/g) || []).length).toBeGreaterThanOrEqual(7);
    const w = renderToStaticMarkup(h(WL.Wochenliste, { sitz: sitzVon(lindenhof(), "leitung"), ym, oeffneTag() {},
      bes: Object.fromEntries(["2026-11-01", "2026-11-02"].map((d) => [d, {}])), lage: { tage: [] } }));
    expect(w).toContain("c15-wochen");
  });
  it("Absatz am Wochenplan: am Rechner sitzt die Wochenwahl in derselben Stufe (eine Form), auf dem Telefon nicht", () => {
    const wl = (stufe) => renderToStaticMarkup(h(WL.Wochenliste, { sitz: sitzVon(lindenhof(), "leitung"), ym, oeffneTag() {},
      bes: Object.fromEntries(["2026-11-01", "2026-11-02"].map((d) => [d, {}])), lage: { tage: [] }, stufe }));
    const breit = wl(true);
    expect(breit).toMatch(/class="c15-plan"[\s\S]*class="c15-stufe"[\s\S]*class="c15-wnav"[\s\S]*davor[\s\S]*danach[\s\S]*class="c15-wochen"/);
    expect(breit).toContain('aria-label="Woche wählen"');
    expect(breit).toContain('<path class="c15-stufe-kante"');
    expect(wl(false)).not.toContain('class="c15-stufe"');
    expect(lies("src/ansichten/monatsplan.jsx")).toMatch(/<Wochenliste [^>]*stufe=\{!schmal\}/);
    expect(planGlasStil()).toMatch(/\.c15-stufe \+ \.c15-wochen > \.karte:first-of-type, \.c15-stufe \+ \.st-k\{border-top-left-radius:0;\}/);
  });
  it("Kapazitätsliste (Anträge): Beschriftung über der Spur statt auf der Marke; Stufe-Marke (Gelb) mit Zeichen und Text", () => {
    const q = lies("src/ansichten/antraegegeteilt.jsx");
    const beschr = q.indexOf("abwesend\n"); const spur = q.indexOf("borderRight: `2px solid ${farbe}`");
    expect(beschr).toBeGreaterThan(0); expect(spur).toBeGreaterThan(beschr);   // erst Text, dann Spur mit Marke
    expect(q).not.toMatch(/position: "relative", display: "block", padding: "3px 8px"/);   // alte Überlagerung
    expect(q).toMatch(/overflowWrap: "anywhere"/);
    expect(q).toMatch(/<span aria-hidden="true"[^>]*>◆<\/span>\}Stufe \{st\.erteilt \+ 1\} von/);
  });
  it("WochenGlas trägt nur Stil und Spalte", () => {
    const html = renderToStaticMarkup(h(WochenGlas, null, h("p", null, "x")));
    expect(html).toContain('class="c15-wochen"'); expect(html).toContain("<style>");
  });
});

describe("Absatz: eine Form an genau drei Orten (Betreiberentscheidung 16.12.)", () => {
  const alle = (dir) => readdirSync(new URL(`../${dir}`, import.meta.url)).flatMap((n) => {
    const rel = `${dir}/${n}`; return statSync(new URL(`../${rel}`, import.meta.url)).isDirectory() ? alle(rel) : [rel]; });
  const quellen = alle("src").filter((d) => /\.(jsx?|css)$/.test(d));
  it("Stufe und Absatzkontur kommen nur im Baustein und an den drei Orten vor (Monatsplan, Wochenplan, Startkarte)", () => {
    const nutzer = quellen.filter((d) => /<PlanGlas|c15-stufe(?![-\w])|c15-kompakt/.test(lies(d))).sort();
    /* R3 (rahmen-stil.js) passt nur Mobilabstände der bestehenden Startseiten-Stufe an; R1 (GlasSchicht.jsx) nimmt
       .c15-stufe ausdrücklich von der WebGL-Registrierung aus — keine vierte Absatzform. */
    expect(nutzer).toEqual([
      "src/ansichten/monatsplan.jsx",
      "src/ansichten/wochenliste.jsx",
      "src/app/rahmen-stil.js",
      "src/crystal15/GlasSchicht.jsx",
      "src/crystal15/PlanGlas.jsx",
      "src/komponenten/startkacheln.jsx",
    ]);
    // keine zweite Kontur: die auslaufende Kurve (SVG-Pfad) gibt es nur einmal
    const kurven = quellen.filter((d) => /C53 0 32 100/.test(lies(d)));
    expect(kurven).toEqual(["src/crystal15/PlanGlas.jsx"]);
    expect((lies("src/crystal15/PlanGlas.jsx").match(/C53 0 32 100/g) || []).length).toBe(2);   // Fläche und Kante derselben Kurve
  });
  it("die Eckenform (oben links groß, übrige 0) steht nur in der Absatzfunktion; beide Hüllen nutzen sie", () => {
    const q = lies("src/crystal15/PlanGlas.jsx");
    expect((q.match(/var\(--c15-radius, var\(--v4-r-gross\)\) 0 0 0/g) || []).length).toBe(1);
    expect(planGlasStil()).toMatch(/@container c15plan \(min-width: 970px\)\{/);
    expect(planGlasStil()).toMatch(/@container c15kompakt \(min-width: 420px\)\{/);
    for (const d of quellen.filter((x) => x !== "src/crystal15/PlanGlas.jsx")) expect(lies(d), d).not.toMatch(/var\(--c15-radius, var\(--v4-r-gross\)\) 0 0 0/);
  });
  it("Rückfälle der Form: forced-colors ohne Kontur, Druck (Startkarte bleibt sichtbar, ohne Kontur), reduzierte Transparenz flach", () => {
    const stil = planGlasStil();
    expect(stil).toMatch(/@media \(forced-colors:active\)\{\s*\.c15-stufe > svg\{display:none;\}/);
    expect(stil).toMatch(/@media print\{[^\n]*\.c15-kompakt \.c15-stufe\{display:block;\}[^\n]*\.c15-kompakt \.c15-stufe > svg\{display:none;\}/);
    expect(stil).toMatch(/prefers-reduced-transparency:reduce[\s\S]*\.c15-stufe[^{]*\{--c15-kopf:var\(--v4-flaeche\)/);
    expect(stil).toMatch(/\.c15-stufe\{display:block; margin:0 0 12px;\}/);   // schmal: einfacher Block ohne Absatz
    // Glasqualität der Stufe: Glanz + Glas nur im Glasmodus am EINEN Element; Rückfälle ohne Verlauf (Kontrast/Transparenz), deckender Grund bleibt
    expect(stil).toMatch(/\.sw-root:not\(\.feldmodus\) \.c15-stufe\{[^}]*background-image:radial-gradient\([^}]*var\(--c15-glanz-hell\)[^}]*var\(--c15-glas-stark\)[^}]*backdrop-filter:var\(--c15-filter\)/);
    expect(stil).toMatch(/prefers-reduced-transparency:reduce[\s\S]*\.sw-root:not\(\.feldmodus\) \.c15-stufe\{background-image:none; background-color:var\(--v4-flaeche\)[^}]*backdrop-filter:none;\}/);
    // EINE zusammenhängende Fläche: ein Element trägt Glas und Maske (keine Naht), das SVG zeichnet nur die Kontur ohne Füllung
    expect(stil).toMatch(/\.c15-stufe\{position:relative; z-index:1; width:88%;[^}]*-webkit-mask:[^}]*mask:[^}]*\}/);
    expect(stil).not.toMatch(/c15-stufe-flaeche|fill:var\(--c15-kopf/);
    expect(stil).toMatch(/\.c15-stufe\{position:relative; z-index:1; width:88%; margin:0 0 calc\(-1 \* var\(--c15-kantenbreite, 1px\)\);/);   // überdeckt die Oberkante der Karte: keine Trennlinie
    expect(stil).toMatch(/\.c15-stufe > svg\{display:block; position:absolute; top:calc\(var\(--c15-kantenbreite, 1px\) \/ -2\); right:0; width:90px;\s*height:100%;/);   // Kontur mittig auf den Kantenlinien
    expect(stil).toMatch(/\.c15-stufe-kante\{fill:none; stroke:var\(--c15-licht[^}]*stroke-width:var\(--c15-kantenbreite/);
    expect(stil).toMatch(/@media \(forced-colors:active\)\{\s*\.c15-stufe\{-webkit-mask:none; mask:none;/);   // breit: Rückfall ohne Maske
    expect(stil).toMatch(/@media print\{\s*\.c15-kompakt \.c15-stufe\{-webkit-mask:none; mask:none;/);
    expect(stil).toMatch(/\.c15-stufe-inhalt\{[^}]*background:var\(--c15-kopf, var\(--v4-flaeche\)\)/);
  });
});

describe("Stil: Container-Query, Touch, Modi, 320 px, nur Variablen", () => {
  it("Container-Query statt Fensterbreite für die Stufe; Stufe nur breit", () => {
    expect(stil).toMatch(/container-type:inline-size/);
    expect(stil).toMatch(/@container c15plan \(min-width: ?970px\)\{[^@]*\.c15-stufe\{position:relative; z-index:1; width:88%/);   // nur in der Hülle; schmal bleibt es ein Block
    expect(stil).toMatch(/\.c15-stufe > svg\{display:none;\}/);
    expect(stil).not.toMatch(/@media \(min-width/);
  });
  it("Touch: Eingaben, Knöpfe und Schalter-Beschriftungen mindestens --v4-ziel bei grobem Zeiger", () => {
    const m = stil.match(/@media \(pointer:coarse\)\{([^@]*)\}/);
    expect(m).not.toBeNull();
    for (const sel of [".inp", ".sel", "label", ".btn"]) expect(m[1], sel).toContain(sel);
    expect(m[1].match(/var\(--v4-ziel\)/g).length).toBeGreaterThanOrEqual(4);
  });
  it("Erhöhter Kontrast, reduzierte Transparenz, erhöhter Kontrast des Systems, forced-colors, Druck, Dichte", () => {
    expect(stil).toMatch(/\.feldmodus \.c15-stufe[^{]*\{[^}]*--c15-kopf:var\(--v4-flaeche\); --c15-licht:var\(--v4-line-stark\)/);
    expect(stil).toMatch(/\.feldmodus \.c15-plan > \.karte[^{]*\{border-color:var\(--v4-line-stark\); box-shadow:none/);
    expect(stil).toContain("prefers-reduced-transparency:reduce");
    expect(stil).toContain("prefers-contrast:more");
    expect(stil).toMatch(/@media \(forced-colors:active\)\{[\s\S]*CanvasText/);
    expect(stil).toMatch(/@media print\{ \.c15-stufe\{display:none;\}/);
    expect(stil).toMatch(/\.dicht \.c15-stufe-inhalt\{padding-top:var\(--pad-y/);
    expect(stil).toContain("@supports ((backdrop-filter:blur(1px))");
  });
  it("320 px: Hülle ohne feste Breite, Zeilen der Woche umbrechen, Kopf umbricht lange Wörter", () => {
    expect(stil).toMatch(/\.c15-plan\{min-width:0; max-width:100%/);
    expect(stil).toMatch(/\.c15-wochen\{min-width:0; max-width:100%/);
    expect(stil).toMatch(/\.c15-wtag-kopf\{overflow-wrap:anywhere/);
    expect(stil).toMatch(/\.c15-stufe-inhalt \.filterleiste\{[^}]*flex-wrap:wrap/);
    expect(stil).not.toMatch(/(^|[;{ ])(min-)?width:\d{3,}px/);
  });
  it("Klebende Planspalte und Kopfzeilen deckend (QS-Opus B5): Variable = Flächenfarbe, alle klebenden Zellen nutzen sie", () => {
    expect(stil).toMatch(/\.c15-plan table, \.c15-wochen\{--c15-plan-fix:var\(--c15-plan-kopf, var\(--v4-flaeche\)\);/);
    expect(stil).not.toMatch(/--c15-plan-fix:\s*(transparent|none|inherit)/);
    for (const d of ["src/ansichten/monatsplan.jsx", "src/ansichten/monatsplan-personen.jsx"]) {
      const q = lies(d);
      const klebend = q.match(/position: "sticky"[^}]*?background: ("[^"]*"|[^,]+),/g) || [];
      expect(klebend.length, d).toBeGreaterThan(0);
      for (const k of klebend) expect(k, d).toContain('var(--c15-plan-fix, var(--v4-flaeche))');
    }
  });
  it("nur Variablen: kein Hex, kein rgb/hsl, Rundungen als Stufe", () => {
    expect(stil).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    for (const r of stil.matchAll(/border-radius:([^;}]+)[;}]/g))
      expect(r[1].trim(), r[0]).toMatch(/^(var\(--(v4-r-(klein|mittel|gross|pille)|c15-radius)[^)]*\)( 0 0 0)?|0|var\(--c15-radius, var\(--v4-r-gross\)\) 0 0 0)$/);
    const q = lies("src/crystal15/PlanGlas.jsx");
    expect(q.replace(/\/\*[\s\S]*?\*\//g, " ")).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  });
});

describe("Schichtfarben über schichtTon, Signalfarben getrennt", () => {
  const mitThema = (t, f) => { const alt = { ...C }; Object.assign(C, t === "dunkel" ? C_DUNKEL : C_HELL); try { return f(); } finally { Object.assign(C, alt); } };
  const chip = (da) => renderToStaticMarkup(h(SchichtChip, { da, size: 23 }));
  const DA = (farbe) => ({ id: "x", name: "Frühdienst", kurz: "F", farbe, start: "06:00", ende: "14:00" });
  it("Standardfarbe: Schichtfläche der Palette je Theme; Betriebsfarbe bleibt Tönung der eigenen Farbe", () => {
    for (const t of ["hell", "dunkel"]) {
      const html = mitThema(t, () => chip(DA("#1D4ED8")));
      expect(html, t).toContain(`background:${V4_FARBEN[t].fruehFlaeche}`);
      const eigen = mitThema(t, () => chip(DA("#017070")));
      expect(eigen, t).toContain("background:#01707022");
    }
  });
  it("Abwesenheit: gestrichelter Rand, Kürzel; ohne Dienst: stiller Punkt; Name im title", () => {
    const html = renderToStaticMarkup(h(SchichtChip, { abw: { art: "urlaub" }, size: 23 }));
    expect(html).toContain("dashed"); expect(html).toMatch(/title="[^"]+"/);
    expect(renderToStaticMarkup(h(SchichtChip, { size: 23 }))).toContain("·");
    expect(chip(DA("#1D4ED8"))).toContain('title="Frühdienst 06:00');
  });
  it("Die Schichtgruppe teilt keinen Ton mit den Signalen (Rot/Gelb/Grün) und nicht mit der Marke", () => {
    for (const t of Object.keys(V4_FARBEN)) {
      const f = V4_FARBEN[t];
      const sig = new Set([f.danger, f.warn, f.ok].map((x) => x.toLowerCase()));
      for (const s of [f.frueh, f.spaet, f.nacht]) expect(sig.has(s.toLowerCase()), `${t} ${s}`).toBe(false);
    }
    const q = lies("src/ansichten/monatsplan.jsx");
    expect(q).toContain("SchichtChip");
    expect(q).not.toMatch(/Zelle da=/);
  });
});
