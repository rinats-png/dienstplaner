/* W4 nach der Designabnahme 24–46 (Auftrag Koordinator, 2026-12-03): Kopfknopf und Verwaltungsansichten nach der
   Designreferenz (design/referenz/ansichten/hell/NN_*.png). Nur Darstellung — dieselben Aufrufe, dieselben Rechte.

     Kopfknopf  H1 (src/ui/bausteine.jsx, unverändert; Regel in app-stil.js über :has): Primärknopf im Seitenkopf als dunkle Pille (Tinte auf Fläche, im
                Dunkelthema damit hell), „+“ nur bei Anlegen-Knöpfen (Klasse mit-plus). Knöpfe in Karten bleiben Akzent.
     36         Zuschlagsregeln kompakt mit Prozent-Pille; Bearbeiten über einen Knopf, dann die bisherigen Felder.
     38         Platzhalterkarte „Neue Dienstart“ und Stift statt „Bearbeiten“; Löschen bleibt.
     41         Knopf „Frist ändern“ öffnet das bisherige Feld (gleicher Aufruf setzeAufbewahrung).
     42         Rechtstexte als Karten mit Symbol und Pfeil (nur in der Anwendung, das Rechtsfenster bleibt). */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { V4_FARBEN } from "../src/v4/tokens.js";
import { kontrastVon } from "../src/gestalt/lesbar.js";

const HEUTE = "2026-11-04";
let F, B;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  F = await import("../src/lib/fachlogik.js");
  B = await import("../src/ui/bausteine.jsx");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const lies = (d) => readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
const text = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const lindenhof = () => F.demobestand().mandanten.find((m) => m.id === "m-lindenhof");
const sitzVon = (m, rolle) => ({ rolle: "kunde", mandant: m,
  person: m.personen.find((p) => p.rolle === rolle) || { ...m.personen[0], rolle, bereich: "ALLE" } });
const akt = new Proxy({}, { get: () => () => undefined });
const stil = () => lies("src/v4/app-stil.js");

describe("Kopfknopf (H1)", () => {
  it("H1: Titelblock mit h1.titel, die Knopfgruppe als nächstes Geschwister (Anker der Regel div:has(> h1.titel) + div)", () => {
    const mit = renderToStaticMarkup(h(B.H1, { right: h(B.Btn, { kind: "primary" }, "Anlegen") }, "Titel"));
    expect(mit).toMatch(/<div[^>]*><h1 class="titel">Titel<\/h1><\/div><div[^>]*><button[^>]*class="btn btn-primary/);
  });
  it("Primärknopf im Kopf: Tinte auf Fläche, „+“ nur mit mit-plus und nicht im zugänglichen Namen; Karten bleiben Akzent", () => {
    const s = stil();
    /* Ausnahme kopf-akzent (Referenz 06): w4-akte-kapazitaet.test.js. */
    expect(s).toMatch(/div:has\(> h1\.titel\) \+ div \.btn-primary:not\(\.kopf-akzent\)\{background:var\(--v4-text\); border-color:var\(--v4-text\); color:var\(--v4-flaeche\);/);
    expect(s).toMatch(/div:has\(> h1\.titel\) \+ div \.btn-primary\.mit-plus::before\{content:"\+" \/ "";/);
    expect(s).toContain("html[data-v4-app] .btn-primary{background:var(--v4-accent); border-color:var(--v4-accent); color:var(--v4-auf-akzent);}");
    for (const t of ["hell", "dunkel"]) {
      expect(kontrastVon(V4_FARBEN[t].flaeche, V4_FARBEN[t].text), t).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("Anlegen-Knöpfe der W4-Ansichten tragen mit-plus", () => {
    for (const [d, knopf] of [["src/ansichten/dienstarten.jsx", "Dienstart anlegen"], ["src/ansichten/kompetenzen.jsx", "Kompetenz anlegen"],
      ["src/ansichten/einarbeitung.jsx", "Einarbeitung anlegen"], ["src/ansichten/betriebsmittel.jsx", "Betriebsmittel anlegen"],
      ["src/ansichten/schwarzesbrett.jsx", "Aushang verfassen"]]) {
      const q = lies(d);
      const i = q.indexOf(`>${knopf}</Btn>`);
      expect(i, d).toBeGreaterThan(0);
      expect(q.slice(q.lastIndexOf("<Btn", i), i), d).toContain('className="mit-plus"');
    }
  });
});

describe("36 Abrechnungsdaten: Zuschlagsregeln", () => {
  it("kompakt mit Prozent-Pille, ohne Eingabefelder; Bearbeiten nur mit org.edit", async () => {
    const { Abrechnungsdaten } = await import("../src/ansichten/abrechnungsdaten.jsx");
    const m = lindenhof();
    const html = renderToStaticMarkup(h(Abrechnungsdaten, { sitz: sitzVon(m, "leitung"), ym: "2026-11", akt }));
    expect(m.zuschlaege.length).toBeGreaterThan(0);
    expect((html.match(/class="zuschlag-pille"/g) || []).length).toBe(m.zuschlaege.length);
    for (const z of m.zuschlaege) expect(text(html)).toContain(`${z.prozent} %`);
    expect(html).not.toContain("in Prozent");
    expect(text(html)).toContain("Regeln bearbeiten");
    const ma = renderToStaticMarkup(h(Abrechnungsdaten, { sitz: sitzVon(m, "mitarbeiter"), ym: "2026-11", akt }));
    expect(text(ma)).not.toContain("Regeln bearbeiten");
    /* Die Felder bleiben dieselben Aufrufe (W-OP-44 / B-09 P1-1: leeres Prozentfeld schreibt null statt Number("") === 0). */
    const q = lies("src/ansichten/abrechnungsdaten.jsx");
    for (const f of ['"aktiv", e.target.checked', '"name", e.target.value', '"art", e.target.value']) {
      expect(q).toContain(`akt.setzeZuschlag(z.id, ${f})`);
    }
    expect(q).toContain('if (roh === "") akt.setzeZuschlag(z.id, "prozent", null); else if (Number.isFinite(Number(roh)) && Number(roh) >= 0) akt.setzeZuschlag(z.id, "prozent", Number(roh));');
  });
});

/* Design-Abgleich 36 (W4, 2026-12-03, Auftrag Koordinator): Titel ohne Monat (Monat führt die Unterzeile an), Export als
   Kopfknopf (dunkle Pille, Symbol; Name bleibt „Export“ für e2e), Kartenköpfe mit Symbolfeld und Unterzeile, Kennzahlen
   ohne Farbpunkt wie die Referenz. */
describe("36 Abrechnungsdaten: Kopf und Kartenköpfe wie Referenz", () => {
  it("Titel, Unterzeile mit Monat, Export primär, Kartenköpfe mit Unterzeile", async () => {
    const { Abrechnungsdaten } = await import("../src/ansichten/abrechnungsdaten.jsx");
    const m = lindenhof();
    const html = renderToStaticMarkup(h(Abrechnungsdaten, { sitz: sitzVon(m, "leitung"), ym: "2026-11", akt }));
    expect(html).toMatch(/<h1[^>]*>Abrechnungsdaten<\/h1>/);
    expect(text(html)).toContain("November 2026 · Was die Lohnstelle braucht");
    expect(html).toMatch(/class="btn btn-primary[^"]*"[^>]*><svg[^>]*aria-hidden="true"[\s\S]*?<\/svg>Export<\/button>/);
    expect((html.match(/class="kartenkopf"/g) || []).length).toBe(2);
    expect(text(html)).toMatch(/Zuschlagswert in Stunden · \d+ Person/);
    expect(text(html)).toMatch(/\d+ von \d+ berücksichtigt/);
    expect(html).not.toContain('class="punkt');
  });
});

describe("38 Dienstarten", () => {
  it("Stift je Karte, Platzhalterkarte „Neue Dienstart“ nur für Berechtigte, Löschen bleibt", async () => {
    const { Dienstarten } = await import("../src/ansichten/dienstarten.jsx");
    const m = lindenhof();
    const html = renderToStaticMarkup(h(Dienstarten, { sitz: sitzVon(m, "leitung"), akt }));
    expect((html.match(/aria-label="[^"]+ bearbeiten"/g) || []).length).toBe(m.dienstarten.length);
    expect(text(html)).toContain("Neue Dienstart");
    expect(html).toContain('class="dienstart-neu"');
    expect((text(html).match(/Löschen/g) || []).length).toBe(m.dienstarten.length);
    const ma = renderToStaticMarkup(h(Dienstarten, { sitz: sitzVon(m, "mitarbeiter"), akt }));
    expect(ma).not.toContain("dienstart-neu");
    expect(ma).not.toMatch(/aria-label="[^"]+ bearbeiten"/);
  });

  /* Design-Abgleich 38 (W4, 2026-12-03): drei Spalten bei 1440 px (Mindestbreite 380), Löschen als leiser Textknopf. */
  it("Raster mit Mindestbreite 380 px; Löschen leise (ohne Fläche), Name bleibt „… löschen“", async () => {
    const { Dienstarten } = await import("../src/ansichten/dienstarten.jsx");
    const m = lindenhof();
    const html = renderToStaticMarkup(h(Dienstarten, { sitz: sitzVon(m, "leitung"), akt }));
    expect(html).toContain("minmax(min(100%,380px),1fr)");
    const knoepfe = html.match(/<button[^>]*loeschen-leise[^>]*>/g) || [];
    expect(knoepfe).toHaveLength(m.dienstarten.length);
    for (const k of knoepfe) expect(k).toMatch(/aria-label="[^"]+ löschen"/);
    expect(lies("src/v4/app-stil.js")).toContain(".btn.loeschen-leise{background:transparent; border-color:transparent;}");
  });
});

describe("41 Datenschutz", () => {
  it("„Frist ändern“ als Knopf; das Feld (setzeAufbewahrung) erscheint erst nach dem Klick", async () => {
    const { Datenschutz } = await import("../src/ansichten/datenschutz.jsx");
    const html = renderToStaticMarkup(h(Datenschutz, { sitz: sitzVon(lindenhof(), "leitung"), akt }));
    expect((html.match(/<button[^>]*aria-expanded="false"[^>]*>Frist ändern<\/button>/g) || []).length).toBe(3);
    expect(html).not.toContain('type="number"');
    expect(lies("src/ansichten/datenschutz.jsx")).toContain("akt.setzeAufbewahrung(schluessel, Number(e.target.value))");
  });

  /* Design-Abgleich 41 (W4, 2026-12-03): Fristen über die volle Breite, darunter Löschlauf und Auskunft als zwei gleich
     breite Karten mit Symbolfeld; die Auswahl behält ihren Namen (e2e exportwege-w5, live/ablaeufe). */
  it("Aufbau wie Referenz: Fristen oben, darunter zwei Karten mit Kartenkopf; Auskunft mit Feld „Person“", async () => {
    const { Datenschutz } = await import("../src/ansichten/datenschutz.jsx");
    const html = renderToStaticMarkup(h(Datenschutz, { sitz: sitzVon(lindenhof(), "leitung"), akt }));
    expect(html.indexOf("uv-frist")).toBeLessThan(html.indexOf('class="ds-zwei"'));
    expect((html.match(/class="kartenkopf"/g) || []).length).toBe(2);
    expect(html).toContain('aria-label="Person für die Datenauskunft"');
    expect(text(html)).toContain("Artikel 17 DSGVO verlangt");
    expect(html).toMatch(/<svg[^>]*aria-hidden="true"[\s\S]*?<\/svg>Auskunft erzeugen<\/button>/);
    expect(html).not.toContain("seitenkarte");
  });
});

/* Design-Abgleich 42 (W4, 2026-12-03): nur Stil (rechtstexte.jsx bleibt byte-gleich, Pin v4-3b-einstieg unverändert):
   Kartenspalte bis 400 px wie die Referenz, Pfeil schräg nach oben. */
describe("42 Rechtliches: Abgleich nur im Stil", () => {
  it("Kartenspalte 280–400 px, Pfeil um −45° gedreht", () => {
    const stil = lies("src/v4/app-stil.js");
    expect(stil).toContain(".rechtsraster-karten{display:grid; grid-template-columns:minmax(280px, 400px) 1fr;");
    expect(stil).toContain(".rechtskarte-pfeil svg{transform:rotate(-45deg);}");
  });
});

describe("42 Rechtliches", () => {
  it("in der Anwendung Karten mit Symbol und Pfeil; im Rechtsfenster die bisherige Liste", async () => {
    /* D-01 Vorschlag A: so viele Karten, wie src/rechtstexte-anzeige.js freigibt (vorher fest 5). */
    const { Rechtliches, RECHTSTEXTE } = await import("../src/rechtstexte.jsx");
    const app = renderToStaticMarkup(h(Rechtliches, { flaeche: true }));
    expect((app.match(/class="rechtskarte( an)?"/g) || []).length).toBe(RECHTSTEXTE.length);
    expect(app).toContain('class="rechtskarte an"');
    expect((app.match(/class="symbolfeld klein"/g) || []).length).toBe(RECHTSTEXTE.length);
    const fenster = renderToStaticMarkup(h(Rechtliches, {}));
    expect(fenster).not.toContain("rechtskarte");
    /* Kein „Als PDF“ und kein „Bearbeiten“: Beides gibt es für die Rechtstexte nicht (Abweichung in design.json). */
    expect(text(app)).not.toMatch(/Als PDF|Bearbeiten/);
  });
});
