/* ==========================================================================
   WP-21 Teil 6: Telefonfreigabe weiterer Ansichten (17.12.2026). Vertrag ohne Browser.
   Geprüft: Die Stilregeln der Telefonfreigabe (Umbruch der Umschaltgruppen, Kartenform des Personaleinsatzes, Tippflächen, Untergrenzen-
   Raster) stehen in geraeteStil() und nur dort, nicht außerhalb der Telefon- und Schmalbreiten (außer der Zeitachse im Scrollbereich); der
   Personaleinsatz liefert je Person eine Zeile mit Namens-, Tages- und Summenzelle samt Tageskürzel (data-tag) und Wochentagsversatz;
   die Personenliste beginnt auf dem Telefon mit den Karten; der Rückrechnungs-Nachtrag nimmt den Stilblock genau einmal heraus;
   die Gerätematrix belegt jede freigegebene Ansicht mit der Browsermessung. Die Browsermessung selbst:
   pruefungen/browser/geraete-wp21-ablaeufe.mjs (Aufgaben „tel-…“), Rundlauf: e2e/ansichten-rundlauf-200.spec.mjs (E2E_RUNDLAUF_STRENG=1).
   Rein deterministisch: kein Browser, kein Netz.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { demobestand } from "../src/lib/fachlogik.js";
import { Einsatzplan } from "../src/ansichten/einsatzplan.jsx";
import { geraeteStil, UMBRUCH, TELEFON_ANSICHTEN, TELEFON_ANSICHTEN_BETREIBER } from "../src/ui/geraete.js";
import { BEREICHE, NAV_BETREIBER } from "../src/app/navigation.js";
import { ohneTelefonFreigabe, TELEFON_FREIGABE_ANFANG, TELEFON_FREIGABE_ENDE } from "./telefon-freigabe-nachtrag.mjs";

const lies = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const css = geraeteStil();
const block = css.slice(css.indexOf(TELEFON_FREIGABE_ANFANG.trim()), css.indexOf(TELEFON_FREIGABE_ENDE.trim()));

beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-09-29T07:00:00Z")); });
afterAll(() => { vi.useRealTimers(); });

describe("Telefonfreigabe: Stilregeln", () => {
  it("der Block steht in geraeteStil() und beginnt mit der Marke des Nachtrags", () => {
    expect(block.length).toBeGreaterThan(800);
    expect(css.split(TELEFON_FREIGABE_ANFANG.trim()).length).toBe(2);
  });
  it("bis 820 px: Umschaltgruppen brechen um, Untergrenzen-Raster mit schmaler Namensspalte; bis 1024 px: Auswahlkästchen 24 px, Zusammenfassungen 32 px", () => {
    const schmal = block.match(new RegExp(`@media \\(max-width: ${UMBRUCH.schmal}px\\)\\{([\\s\\S]*?)\\n\\}`));
    expect(schmal).not.toBeNull();
    expect(schmal[1]).toContain(".seg{flex-wrap:wrap; overflow-x:visible;}");
    expect(schmal[1]).toMatch(/\.uv-raster\{grid-template-columns:minmax\(40px, 15%\) repeat\(7, minmax\(0, 1fr\)\) !important;/);
    const breit = block.match(new RegExp(`@media \\(max-width: ${UMBRUCH.seitenleiste}px\\)\\{([\\s\\S]*?)\\n\\}`));
    expect(breit).not.toBeNull();
    expect(breit[1]).toMatch(/main input\[type="checkbox"\], main input\[type="radio"\], \[role=dialog\] input\[type="checkbox"\], \[role=dialog\] input\[type="radio"\]\{width:24px; height:24px; flex:none;\}/);
    expect(breit[1]).toContain('main summary, [role=dialog] summary{min-height:32px;');
  });
  it("bis 560 px: Eingabefelder 44 px, kleine Knöpfe 40 bis 44 px, Personaleinsatz als Kartenkalender mit sieben Spalten", () => {
    const tel = block.match(new RegExp(`@media \\(max-width: ${UMBRUCH.telefon}px\\)\\{([\\s\\S]*?)\\n\\}`));
    expect(tel).not.toBeNull();
    expect(tel[1]).toContain("main .inp, main .sel{min-height:44px !important;}");
    expect(tel[1]).toMatch(/main select, main textarea, main input:not\(\[type="checkbox"\]\)[^{]*\{min-height:44px;\}/);
    expect(tel[1]).toContain("main .chip, main .uv-pill, main .uv-knopf.klein, main .st-bereich-knopf{min-height:40px;}");
    expect(tel[1]).toContain("table.einsatz-stapel td.einsatz-tag{flex:0 0 14.2857%;");
    expect(tel[1]).toContain("var(--einsatz-versatz, 0)");
    expect(tel[1]).toContain("content:attr(data-tag)");
  });
  it("kein Radius, keine Farbliterale, kein Übergang im Block (V4-Pins)", () => {
    const quelle = lies("src/ui/geraete.js");
    const q = quelle.slice(quelle.indexOf(TELEFON_FREIGABE_ANFANG.trim()), quelle.indexOf(TELEFON_FREIGABE_ENDE.trim()));
    expect(q.length).toBeGreaterThan(800);
    expect(q).not.toMatch(/border-radius|transition|#[0-9a-fA-F]{3,6}\b|rgba?\(/);   // Farben nur als C.… aus der Palette
  });
});

describe("Telefonfreigabe Teil 7: Betrieb, Betreiberkonsole", () => {
  const schmal = block.split(`@media (max-width: ${UMBRUCH.schmal}px){`).slice(1).map((t) => t.split("\n}")[0]).join("\n");
  const matrix = 'table[style*="min-width: 780px"]:has(button[aria-pressed])';
  it("Matrix „Rollen und Rechte“ wird bis 820 px zur Karte je Recht (reine Stilregel, die Rollenfolge steht im Kopf von App.jsx)", () => {
    expect(schmal).toContain(matrix);
    expect(schmal).toContain("min-width:0 !important");
    expect(schmal).toMatch(/grid-template-columns:repeat\(5, minmax\(0, 1fr\)\)/);
    expect(schmal).toMatch(/width:44px !important; height:44px !important/);
    const app = lies("src/App.jsx");
    expect(app).toContain("minWidth: 780");                                  /* der Selektor passt auf die Matrix in Betrieb() */
    for (const k of ["OL", "PL", "SP", "MA", "BR"]) expect(schmal).toContain(`"${k}"`);
  });
  it("Startsalden, Jahreswechsel-Vorschau und Rechnungsausgang sind gestapelte Tabellen mit Beschriftung je Zelle", () => {
    const o = lies("src/ansichten/offline-schalter.jsx");
    expect(o).toMatch(/data-tabelle="startsalden"/);
    expect(o).toMatch(/data-vorschau="jahreswechsel" className="raster-stapel"/);
    expect(o).toContain('data-label="Neu eintragen (h)"');
    const r = lies("src/ansichten/betreiberrechnungen.jsx");
    expect(r).toContain('className="raster-stapel"');
    expect(r).toContain("<Scrollbereich");
    for (const l of ["Nummer", "Mandant", "Zeitraum", "Zugänge", "Netto", "USt", "Brutto", "Fällig", "Ausgabe"]) expect(r, l).toContain(`data-label="${l}"`);
  });
  it("Schrittleiste der Mandantenansicht bricht bis 820 px um", () => {
    expect(schmal).toContain('.reiterreihe:has(> div > span[style*="height: 1.5px"]){flex-wrap:wrap; overflow-x:visible;}');
    expect(lies("src/ansichten/schrittleiste.jsx")).toContain('<span style={{ width: 24, height: 1.5,');     /* der Selektor passt auf die Verbindungslinie, schrittleiste.jsx bleibt unverändert */
  });
  it("Zugangscodes des neuen Mandanten: Zeile bricht um, die Rollenbezeichnung behält mindestens 180 px", () => {
    const q = lies("src/ansichten/mandantneuanlegen.jsx");
    expect(q).toMatch(/flexWrap: "wrap"/);
    expect(q).toContain('flex: "1 1 180px"');
  });
});

describe("Telefonfreigabe: Nachtrag für die Rückrechnung", () => {
  it("nimmt den Block genau einmal heraus und lässt andere Dateien unberührt", () => {
    const roh = lies("src/ui/geraete.js");
    const ohne = ohneTelefonFreigabe("src/ui/geraete.js", roh);
    expect(ohne.length).toBeLessThan(roh.length);
    expect(ohne).not.toContain("WP-21 Teil 6");
    expect(ohne).toContain("WP-19.13 (Befund B2)");
    expect(ohneTelefonFreigabe("src/App.jsx", "x")).toBe("x");
    expect(() => ohneTelefonFreigabe("src/ui/geraete.js", "ohne Marken")).toThrow();
  });
});

describe("Telefonfreigabe: Personaleinsatz und Personal", () => {
  const akt = new Proxy({}, { get: () => () => {} });
  const roh = demobestand();
  const m = roh.mandanten[0];
  const person = m.personen.find((p) => p.rolle === "planer" && p.status === "aktiv");
  const html = renderToStaticMarkup(h(Einsatzplan, { sitz: { rolle: "planer", mandant: m, person }, ym: "2026-09", setYm() {}, akt, oeffnePerson() {} }));
  it("die Tabelle trägt die Kartenklasse und den Wochentagsversatz des Monatsersten (1. September 2026 ist ein Dienstag = 1)", () => {
    expect(html).toContain('class="einsatz-stapel"');
    expect(html).toContain("--einsatz-versatz:1");
  });
  it("je Person eine Namenszelle, 30 Tageszellen mit Wochentag und Tag, eine Summenzelle", () => {
    const zeilen = html.split("<tr").length - 2;          // Kopfzeile abziehen
    expect(zeilen).toBeGreaterThan(0);
    expect(html.split('class="einsatz-name"').length - 1).toBe(zeilen);
    expect(html.split('class="einsatz-summe"').length - 1).toBe(zeilen);
    expect(html.split('class="einsatz-tag"').length - 1).toBe(zeilen * 30);
    expect(html).toContain('data-tag="Di\n1"');
    expect(html).toContain('data-tag="Mi\n30"');
  });
  it("die Personenliste beginnt auf dem Telefon mit den Karten, am Rechner mit der Tabelle", () => {
    const q = lies("src/ansichten/personal.jsx");
    expect(q).toMatch(/useState\(\(\) => \(typeof window !== "undefined" && typeof window\.matchMedia === "function" && window\.matchMedia\("\(max-width: 820px\)"\)\.matches \? "karten" : "liste"\)\)/);
  });
});

describe("Telefonfreigabe: Belege in der Gerätematrix", () => {
  const doc = lies("docs/acc45/WP-21-GERAETEMATRIX.md");
  const teil = doc.slice(doc.indexOf("## 12 "));
  const frei = TELEFON_ANSICHTEN.filter((v) => !["meine", "plan", "antraege", "lage", "hilfe", "rechtliches", "boerse", "pruef"].includes(v));
  it("jede seit Teil 6 freigegebene Ansicht steht mit Kennung, Messung und Namen in Abschnitt 12 und ist in der Navigation bekannt", () => {
    expect(teil.length).toBeGreaterThan(1500);
    const bekannt = new Set(BEREICHE.flatMap((b) => b.views.map(([id]) => id)));
    for (const v of frei) { expect(bekannt.has(v), v).toBe(true); expect(teil, v).toContain("`" + v + "`"); }
    expect(frei.length).toBeGreaterThan(20);
  });
  it("Abschnitt 12 nennt die Messung an allen acht Viewports und die nicht freigegebenen Ansichten mit Grund", () => {
    expect(teil).toMatch(/acht Viewports/);
    expect(teil).toMatch(/Nicht freigegeben/);
  });
});

describe("Telefonfreigabe Teil 8: Betreiberkonsole, übrige acht Ansichten", () => {
  const tel = block.match(new RegExp(`@media \\(max-width: ${UMBRUCH.telefon}px\\)\\{([\\s\\S]*?)\\n\\}`))[1];
  const schmal = block.split(`@media (max-width: ${UMBRUCH.schmal}px){`).slice(1).map((t) => t.split("\n}")[0]).join("\n");
  it("alle fünfzehn Ansichten der Betreiberkonsole sind freigegeben und in der Navigation bekannt", () => {
    const nav = NAV_BETREIBER.map(([id]) => id);
    expect(nav.length).toBe(15);
    expect([...TELEFON_ANSICHTEN_BETREIBER].sort()).toEqual([...nav].sort());
  });
  it("Einzelschritte der Regler (Rechner) 44 px, E-Mail-Verweis der Selbststarts und Zusammenfassungen mindestens 44 px hoch (bis 560 px)", () => {
    expect(tel).toContain('main button[aria-label$=" erhöhen"], main button[aria-label$=" verringern"]{width:44px !important; height:44px !important;}');
    expect(tel).toContain('main a[href^="mailto:"][style*="display: inline-block"]{display:inline-flex; align-items:center; min-height:44px;');
    expect(tel).toMatch(/main summary\{min-height:44px;/);
    const ring = lies("src/ringregler.jsx");                                /* die Selektoren passen auf die Quelle */
    expect(ring).toContain("aria-label={title}");
    expect(ring).toContain("title={`${beschr} erhöhen`}");
    expect(ring).toContain("title={`${beschr} verringern`}");
    const s = lies("src/ansichten/selbststarts.jsx");
    expect(s).toContain('href={`mailto:${s.email}`}');
    expect(s).toContain('display: "inline-block"');
  });
  it("Adressänderungen: die rechte Spalte umbricht bis 820 px an jeder Stelle (Adresse ohne Trennstelle)", () => {
    expect(schmal).toContain('main div[style*="text-align: right"][style*="min-width: 0"]{overflow-wrap:anywhere;}');
    expect(lies("src/ansichten/adressaenderungen.jsx")).toContain('textAlign: "right", minWidth: 0');
  });
  it("die Messaufgaben der acht Ansichten stehen im Messskript und im Beleg", () => {
    const m = lies("pruefungen/browser/geraete-wp21-ablaeufe.mjs");
    for (const id of ["selbststarts", "demozugaenge", "adressaenderungen", "tarife", "rechner", "pakete", "meldungen", "rueckmeldungen"]) expect(m, id).toContain(`"tel-b2-${id}"`);
    const doc = lies("docs/acc45/WP-21-GERAETEMATRIX.md");
    const teil = doc.slice(doc.indexOf("### 12.8"));
    for (const v of ["selbststarts", "demos", "adressen", "tarife", "rechner", "pakete", "meldungen", "rueckmeldungen"]) expect(teil, v).toContain("`" + v + "`");
    expect(teil).toMatch(/88 von 88/);
  });
});
