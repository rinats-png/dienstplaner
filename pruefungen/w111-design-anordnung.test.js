/* ==========================================================================
   W111 Design-Anordnung (Koordinator 04.12.2026), zwei Ansichten nach der Referenz (design/referenz/ansichten/hell):
   - 28 Betriebsmittel: jede Kategoriekachel trägt oben rechts einen runden Pfeilknopf (Referenz: Kachel mit ↗). Der
     Knopf springt zur Liste „Alle Betriebsmittel“ und setzt den Fokus dorthin — ohne Filter (W117, Opus: keine
     Funktionserweiterung; Artwahl, „Alle zeigen“, Zähler „x von y“ und eigener Leerzustand zurückgebaut). Die Liste, das
     Pflegen und die Ausgabe per Ziehen bleiben unverändert.
   - 12 Selbstplanung: Rundenkarte (dunkel) und „Eingetragen“ reichen über die volle Höhe der Zeile, die Mitte bleibt
     oben (Referenz: beide Seitenkarten bis zum unteren Rand).
   Nur vorhandene Bausteine (.ikn, Icon pfeil-rechts gedreht wie Trend, Card, CardHead, Btn, Leer) und Tokens.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

const HEUTE = "2026-11-04";
let F;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  F = await import("../src/lib/fachlogik.js");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const lindenhof = () => F.demobestand().mandanten.find((m) => m.id === "m-lindenhof");
const sitzVon = (m, rolle) => ({ rolle: "kunde", mandant: m,
  person: m.personen.find((p) => p.rolle === rolle) || { ...m.personen[0], rolle, bereich: "ALLE" } });
const akt = new Proxy({}, { get: () => () => undefined });
const mitMitteln = () => {
  const m = lindenhof();
  const p = m.personen.filter((x) => x.rolle === "mitarbeiter");
  m.betriebsmittel = [
    { id: "bm-1", art: "schluessel", name: "Generalschlüssel WB 2", personId: p[0].id, seit: "2026-11-02" },
    { id: "bm-2", art: "fahrzeug", name: "Dienstwagen", kennung: "B-CL 204" },
    { id: "bm-3", art: "geraet", name: "Pager Rufbereitschaft", personId: p[1].id, seit: "2026-10-12" },
  ];
  return m;
};

describe("W111 28 Betriebsmittel: Kategoriekacheln mit Pfeil", () => {
  it("je Kachel ein Pfeilknopf mit Namen, Bezug zur Liste und Zustand; Symbolfeld und Knopf in der Kachelkopfzeile", async () => {
    const { Betriebsmittel } = await import("../src/ansichten/betriebsmittel.jsx");
    const html = renderToStaticMarkup(h(Betriebsmittel, { sitz: sitzVon(mitMitteln(), "leitung"), akt }));
    for (const art of ["Schlüssel", "Fahrzeug", "Gerät", "Dienstkleidung"]) {
      const re = new RegExp(`<button type="button" class="ikn kachel-pfeil" aria-label="${art}: zur Liste aller Betriebsmittel" aria-controls="mittel-liste"(?! aria-pressed)`);
      expect(html, art).toMatch(re);
    }
    expect((html.match(/class="kachel-karte-kopf"/g) || []).length).toBe(4);
    expect((html.match(/kachel-pfeil/g) || []).length).toBe(4);
    /* Pfeil nach rechts oben: das vorhandene Symbol pfeil-rechts, gedreht wie in Trend (bausteine). */
    expect(html).toMatch(/kachel-pfeil[^>]*><svg[^>]*style="display:block;flex-shrink:0;transform:rotate\(-45deg\)"/);
  });

  it("keine Funktion entfällt: Liste mit allen Einträgen, Pflege, Ausgabe per Ziehen, Anlegen", async () => {
    const { Betriebsmittel } = await import("../src/ansichten/betriebsmittel.jsx");
    const html = renderToStaticMarkup(h(Betriebsmittel, { sitz: sitzVon(mitMitteln(), "leitung"), akt }));
    expect(html).toMatch(/id="mittel-liste" role="region" aria-label="Alle Betriebsmittel" tabindex="-1"/);
    for (const name of ["Generalschlüssel WB 2", "Dienstwagen", "Pager Rufbereitschaft"]) expect(html, name).toContain(name);
    expect((html.match(/aria-label="Entfernen"/g) || []).length).toBe(3);
    /* axe select-name (W111-Probe, vorher ohne Namen): die Ausgabewahl je Zeile trägt den Namen des Betriebsmittels. */
    for (const name of ["Generalschlüssel WB 2", "Dienstwagen", "Pager Rufbereitschaft"]) expect(html, name).toContain(`aria-label="${name}: ausgegeben an"`);
    expect(html).toContain("Ausgabe per Ziehen");
    expect(html).toContain("Betriebsmittel anlegen");
    expect(html).toContain("3 erfasst");
    expect(html).not.toContain("Alle zeigen");
  });

  /* W117: Verhalten statt Quelltext. Der Baum der Ansicht wird in einer Hülle erzeugt (Hooks gehören der Hülle), der Klick
     auf einen Pfeil läuft gegen ein nachgebildetes Dokument: Sprung und Fokus zur Liste, kein Zustand, kein Filter. */
  it("Pfeil: springt zur Liste und setzt den Fokus, ohne Filter; die Liste bleibt vollständig", async () => {
    const { Betriebsmittel } = await import("../src/ansichten/betriebsmittel.jsx");
    const sitz = sitzVon(mitMitteln(), "leitung");
    let baum = null;
    const Huelle = () => { baum = Betriebsmittel({ sitz, akt }); return null; };
    renderToStaticMarkup(h(Huelle));
    const knoepfe = [];
    const suche = (x) => {
      if (Array.isArray(x)) return x.forEach(suche);
      if (!x || typeof x !== "object" || !x.props) return;
      if (typeof x.props.className === "string" && x.props.className.includes("kachel-pfeil")) knoepfe.push(x);
      suche(x.props.children); suche(x.props.right);
    };
    suche(baum);
    expect(knoepfe).toHaveLength(4);
    const spur = [];
    const ziel = { scrollIntoView: (o) => spur.push(["scroll", o]), focus: (o) => spur.push(["fokus", o]) };
    const alt = { document: globalThis.document, raf: globalThis.requestAnimationFrame };
    globalThis.document = { getElementById: (id) => (id === "mittel-liste" ? ziel : null) };
    globalThis.requestAnimationFrame = (f) => { f(); return 1; };
    try {
      for (const k of knoepfe) { expect(k.props["aria-pressed"]).toBeUndefined(); k.props.onClick(); }
    } finally {
      if (alt.document === undefined) delete globalThis.document; else globalThis.document = alt.document;
      if (alt.raf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = alt.raf;
    }
    expect(spur).toEqual(Array.from({ length: 4 }, () => [["scroll", { block: "start" }], ["fokus", { preventScroll: true }]]).flat());
    /* kein Filter: nach den Klicks dieselbe vollständige Liste, kein „x von y“, kein „Alle zeigen“ */
    const html = renderToStaticMarkup(h(Betriebsmittel, { sitz, akt }));
    for (const name of ["Generalschlüssel WB 2", "Dienstwagen", "Pager Rufbereitschaft"]) expect(html, name).toContain(name);
    expect(html).toContain("3 erfasst");
    expect(html).not.toMatch(/\d+ von \d+ erfasst|Alle zeigen|Davon nichts erfasst/);
  });

  it("Mitarbeitende ohne Pflegerecht sehen die Kacheln mit Pfeil und die Liste ohne Bedienelemente", async () => {
    const { Betriebsmittel } = await import("../src/ansichten/betriebsmittel.jsx");
    const html = renderToStaticMarkup(h(Betriebsmittel, { sitz: sitzVon(mitMitteln(), "mitarbeiter"), akt }));
    expect((html.match(/kachel-pfeil/g) || []).length).toBe(4);
    expect(html).not.toContain('aria-label="Entfernen"');
  });
});

describe("W111 12 Selbstplanung: Seitenkarten über die volle Höhe", () => {
  it("Raster der Runde streckt die Karten, die mittlere Spalte bleibt oben", () => {
    const css = lies("src/komponenten/uebersichten-stil.js");
    expect(css).toContain(".uv-sp{grid-template-columns:minmax(0, 1fr) minmax(0, 2fr) minmax(0, 1fr); align-items:stretch;}");
    expect(css).toContain(".uv-sp > div{align-self:start;}");
  });
});
