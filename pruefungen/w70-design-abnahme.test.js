/* W70 Designabnahme 41 Datenschutz und 42 Rechtliches (Auftrag Koordinator, 2026-12-04): nur Darstellung und Aufbau mit
   vorhandenen Bausteinen und Tokens, kein neues Designsystem, keine neue Komponente. Rechtstexte (rechtliches/*.md) und
   src/rechtstexte.jsx unverändert (Pin v4-3b-einstieg). Messung vorher/nachher in docs/kennzahlen/design.json.

     41  Untertitel einzeilig wie die Referenz; Fristkacheln mit einer kurzen Zeile; die längeren Erklärungen stehen als leise
         Zeilen unten — kein Inhalt entfällt. Kartenköpfe ohne Trennlinie; Pille im Löschlauf nur, wenn etwas fällig ist
         (der Ring zeigt „0 fällig“ ohnehin).
     42  Untertitel einzeilig; Text der Rechtstexte in der Anwendung über die volle Kartenbreite (Rechtsfenster unverändert),
         Entwurfshinweis ohne Seitenstrich, Dokumenttitel größer, §-Zeichen in Nacht auf Akzent 4. */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { V4_FARBEN } from "../src/v4/tokens.js";
import { kontrastVon } from "../src/gestalt/lesbar.js";

const HEUTE = "2026-11-04";
let F;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  F = await import("../src/lib/fachlogik.js");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const lindenhof = () => F.demobestand().mandanten.find((m) => m.id === "m-lindenhof");
const sitzVon = (m, rolle) => ({ rolle: "kunde", mandant: m,
  person: m.personen.find((p) => p.rolle === rolle) || { ...m.personen[0], rolle, bereich: "ALLE" } });
const akt = new Proxy({}, { get: () => () => undefined });
const stil = () => lies("src/v4/app-stil.js");
const design = () => JSON.parse(lies("docs/kennzahlen/design.json")).ansichten;

describe("W70 Seitenkopf 41/42", () => {
  it("Untertitel wie die Referenz, je genau einmal in App.jsx", () => {
    const app = lies("src/App.jsx");
    for (const sub of ['<H1 sub="Aufbewahrungsfristen, Löschlauf und Auskunft nach Artikel 15.">',
      '<H1 sub="Impressum, Datenschutzerklärung, Geschäftsbedingungen und Auftragsverarbeitung an einem Ort.">'])
      expect(app.split(sub).length, sub).toBe(2);
  });
});

describe("W70 41 Datenschutz", () => {
  it("Fristkacheln mit kurzer Zeile; die Erklärungen stehen unten, nach den Lohnunterlagen — kein Inhalt entfällt", async () => {
    const { Datenschutz } = await import("../src/ansichten/datenschutz.jsx");
    const t = text(renderToStaticMarkup(h(Datenschutz, { sitz: sitzVon(lindenhof(), "leitung"), akt })));
    for (const s of ["§ 16 Abs. 2 ArbZG verlangt mindestens 24 Monate.", "Danach anonymisiert, nicht gelöscht.",
      "Gesundheitsangaben nach Artikel 9 DSGVO."]) expect(t).toContain(s);
    /* Was vorher in Untertitel und Kacheln stand, ist weiter zu lesen. */
    for (const s of ["Plandaten sind Schichten, Zeiten und Stempelungen.", "sonst zerfallen alte Pläne",
      "werden am kürzesten aufbewahrt", "Artikel 17 DSGVO verlangt",
      "Was hier steht, ist nachgerechnet — die Vorschau benutzt denselben Code wie die Ausführung."]) expect(t).toContain(s);
    expect(t.indexOf("Lohnunterlagen")).toBeGreaterThan(t.indexOf("Auskunft erzeugen"));
    expect(t.indexOf("Artikel 17 DSGVO verlangt")).toBeGreaterThan(t.indexOf("Die Anwendung gibt keine Frist vor."));
  });

  it("Pille im Kopf des Löschlaufs nur, wenn etwas fällig ist", () => {
    const q = lies("src/ansichten/datenschutz.jsx");
    expect(q).toContain('<CardHead right={v.gesamt ? <Pill size="sm" tone="warn">{`${v.gesamt} fällig`}</Pill> : null}>');
    expect(q).not.toContain('"nichts fällig"');
  });

  it("Kartenköpfe ohne Trennlinie, nur in .ds-zwei", () => {
    expect(stil()).toContain(":root[data-v4-app] .ds-zwei > .karte > div:first-child{border-bottom-color:transparent !important; padding-bottom:4px !important;}");
  });
});

describe("W70 42 Rechtliches", () => {
  it("nur Stil: Textspalte voll breit in der Anwendung, Hinweis ohne Seitenstrich, Titel 28 px, § in Nacht", () => {
    const s = stil();
    expect(s).toContain(":root[data-v4-app] .rechtsinhalt > div{max-width:none !important;}");
    expect(s).toContain(':root[data-v4-app] .rechtsinhalt [role="note"]{border:0 !important; border-radius:var(--v4-r-mittel) !important;');
    expect(s).toContain(":root[data-v4-app] .rechtsinhalt h2:first-of-type{font-size:28px !important;");
    expect(s).toContain(":root[data-v4-app] .rechtskarte .symbolfeld{color:var(--v4-nacht);}");
    /* Das Rechtsfenster der Anmeldung (ohne .rechtsinhalt) behält die Lesebreite aus rechtstexte.jsx. */
    expect(lies("src/rechtstexte.jsx")).toContain("<div style={{ maxWidth: 760 }}>");
  });

  it("§-Zeichen Nacht auf Akzent 4 lesbar (>= 4,5:1) in hell und dunkel", () => {
    for (const t of ["hell", "dunkel"])
      expect(kontrastVon(V4_FARBEN[t].akzent4, V4_FARBEN[t].nacht), t).toBeGreaterThanOrEqual(4.5);
  });
});

describe("W70 design.json", () => {
  it("41 und 42 mit Messbeleg W70 auf „geringe Abweichung“", () => {
    for (const nr of ["41", "42"]) {
      const a = design().find((x) => x.nr === nr);
      expect(a.abnahme, nr).toBe("geringe Abweichung");
      expect(a.abnahmeBeleg, nr).toMatch(/W70/);
    }
    expect(design().find((x) => x.nr === "41").messung).toMatchObject({ abweichungProzent: 6.7, rasterKorrelation: 0.683 });
    expect(design().find((x) => x.nr === "42").messung).toMatchObject({ abweichungProzent: 7, rasterKorrelation: 0.555 });
  });
});
