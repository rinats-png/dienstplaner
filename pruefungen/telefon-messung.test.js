// zeit-ok: feste Uhr der Prüfung (nur Date; Szenario September 2026, erfundene Demo-Daten), keine echte Zeit im Prüfwert.
/* ==========================================================================
   Telefonmessung 17.12.2026 (e2e/telefon-messung.spec.mjs, 390 x 844 px): Prüfung der beiden Fehlerklassen, die der Browserlauf
   gefunden hat, ohne Browser.

   1. Zielgröße (WCAG 2.5.8): zielGroesseBewerten (e2e/telefon-messung.mjs) – zu kleine Ziele sind nur mit Abstand (Kreis von 24 px
      trifft kein anderes Ziel) oder als Link im Fließtext erlaubt.
   2. Beschriftung im Namen (WCAG 2.5.3, axe label-content-name-mismatch): Die Tageskacheln der Monatsansicht „Mein Plan“ und
      des Wunschrasters am Telefon (mobil.jsx) haben einen zugänglichen Namen, der den sichtbaren Text (Tageszahl und Dienstkürzel)
      als zusammenhängende Wortfolge enthält. Der sichtbare Text wird wie in axe 4.14 aus den Spans ohne Trennzeichen
      zusammengesetzt; ein Leerzeichen dazwischen trennt die Wörter. Nachbildung der Wortzerlegung: wie pruefungen/wcag-wp40.test.js.
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { zielGroesseBewerten, ZIEL_MIN, TELEFON_BREITE } from "../e2e/telefon-messung.mjs";

vi.mock("react", async () => {
  const echt = await vi.importActual("react");
  const anfang = { woche: "monat" };
  const useState = (x) => echt.useState(typeof x === "string" && x in anfang ? anfang[x] : x);
  return { ...echt, default: { ...echt, useState }, useState };
});

describe("Zielgröße 2.5.8 (reine Bewertung)", () => {
  const z = (name, x, y, b, h, fliesstext = false) => ({ name, x, y, b, h, fliesstext });
  it("Maß und Gerät der Messung", () => {
    expect(ZIEL_MIN).toBe(24);
    expect(TELEFON_BREITE).toEqual({ w: 390, h: 844 });
  });
  it("24 × 24 genügt; 23 px Höhe nicht, wenn ein Nachbar im Kreis liegt", () => {
    expect(zielGroesseBewerten([z("a", 0, 0, 24, 24), z("b", 30, 0, 24, 24)])).toEqual([]);
    expect(zielGroesseBewerten([z("a", 0, 0, 100, 23), z("b", 0, 23, 100, 23)]).length).toBe(2);
  });
  it("ein kleines Ziel mit Abstand ist erlaubt (Ausnahme „Abstand“), zwei dicht beieinander nicht", () => {
    expect(zielGroesseBewerten([z("allein", 100, 100, 16, 16)])).toEqual([]);
    expect(zielGroesseBewerten([z("eins", 100, 100, 16, 16), z("zwei", 118, 100, 16, 16)]).map((x) => x.split(" (")[0])).toEqual(["eins", "zwei"]);
    expect(zielGroesseBewerten([z("klein", 100, 100, 16, 16), z("gross", 100, 118, 100, 44)]).map((x) => x.split(" (")[0])).toEqual(["klein"]);
  });
  it("ein Link im Fließtext ist ausgenommen", () => {
    expect(zielGroesseBewerten([z("Link", 10, 10, 40, 14, true), z("daneben", 10, 20, 100, 14)])).toEqual(["daneben (100×14 px)"]);
  });
});

/* Wortzerlegung nach axe 4.14 (label-content-name-mismatch), wie wcag-wp40.test.js: Klammerinhalt entfällt, alles außer
   Buchstaben und Ziffern trennt, Kleinschreibung; der sichtbare Text muss als zusammenhängende Wortfolge im Namen stehen. */
const woerter = (s) => s.normalize("NFKD").replace(/\([^()]*\)/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").toLowerCase().split(/\s+/).filter(Boolean);
const imNamen = (sichtbar, name) => {
  const a = woerter(sichtbar), b = woerter(name);
  for (let i = 0; i + a.length <= b.length; i++) if (a.every((w, j) => w === b[i + j])) return true;
  return a.length === 0;
};

/** Kacheln (role=button mit aria-label und Spans): [Name, sichtbarer Text wie axe, ohne Trennzeichen zwischen Elementen]. */
function kacheln(html) {
  const aus = [];
  for (const t of html.matchAll(/<div[^>]*role="button"[^>]*aria-label="([^"]*)"[^>]*>(.*?)<\/div>/g)) {
    const sichtbar = t[2].replace(/<span class="nurLeser">.*?<\/span>/g, "").replace(/<svg.*?<\/svg>/g, "").replace(/<[^>]+>/g, "");
    aus.push([t[1], sichtbar.trim()]);
  }
  return aus;
}

describe("Beschriftung im Namen 2.5.3: Tageskacheln am Telefon", () => {
  let F, MOB, h, render;
  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-01T07:00:00Z"));
    F = await import("../src/lib/fachlogik.js");
    MOB = await import("../src/ansichten/mobil.jsx");
    h = (await import("react")).createElement;
    render = (await import("react-dom/server")).renderToStaticMarkup;
  });
  afterAll(() => { vi.useRealTimers(); });

  const sitzung = () => {
    const m = F.demobestand().mandanten[0];
    const ma = m.personen.find((p) => p.rolle === "mitarbeiter" && p.status === "aktiv" && p.imSchichtdienst !== false);
    return { m, ma, sitz: { rolle: "kunde", mandant: m, person: ma } };
  };
  const akt = new Proxy({}, { get: () => () => {} });

  it("Meine Wörterzerlegung erkennt den alten Fehler („1F“ gegen „01.11.: Frühdienst“) und den neuen Namen", () => {
    expect(imNamen("1F", "01.11.: Frühdienst")).toBe(false);
    expect(imNamen("1 F", "01.11.: Frühdienst")).toBe(false);
    expect(imNamen("1 F", "1 F · 01.11.: Frühdienst")).toBe(true);
    expect(imNamen("17 F", "Di, 17. November 2026")).toBe(false);
    expect(imNamen("17 F", "17 F · Di, 17. November 2026")).toBe(true);
  });

  it("Mein Plan, Monat: Name enthält Tageszahl und Kürzel, die im Text durch ein Leerzeichen getrennt stehen", () => {
    const { sitz } = sitzung();
    const html = render(h(MOB.MPlan, { sitz, akt, oeffnen() {} }));
    const k = kacheln(html);
    expect(k.length, "Tage des Monats").toBeGreaterThanOrEqual(28);
    expect(k.filter(([, s]) => /\d \S/.test(s)).length, "Tage mit Dienstkürzel").toBeGreaterThan(5);
    for (const [name, sichtbar] of k) expect(imNamen(sichtbar, name), `„${sichtbar}“ im Namen „${name}“`).toBe(true);
    expect(k.every(([, s]) => !/\d[A-Za-zÄÖÜ]/.test(s)), "Zahl und Kürzel nicht ohne Trennung").toBe(true);
    /* Der Teil ab dem Datum ist unverändert: DD.MM.: Dienst. */
    expect(k.every(([n]) => /\d\d\.\d\d\.: /.test(n))).toBe(true);
  });

  it("Wunschraster am Telefon: Name enthält das sichtbare Kürzel (nur Tage ohne eigenen Wunsch zeigen eines)", () => {
    const { sitz } = sitzung();
    const html = render(h(MOB.MWuensche, { sitz, akt }));
    const k = kacheln(html);
    expect(k.length).toBeGreaterThanOrEqual(28);
    expect(k.filter(([, s]) => /\d \S/.test(s)).length, "Tage mit Dienstkürzel").toBeGreaterThan(5);
    for (const [name, sichtbar] of k) expect(imNamen(sichtbar, name), `„${sichtbar}“ im Namen „${name}“`).toBe(true);
  });
});
