/* ==========================================================================
   OBJEKTBERICHT: VORSCHAU FÜR DEN GEWÄHLTEN ZEITRAUM (Maske unter der Tagesvorschau, src/module/objektbericht-ausgabe.js)

   Die Vorschau im Modul zeigt nur den heutigen Tag; die Datei (CSV) enthält den gewählten Zeitraum. Vor dem Herunterladen lässt
   sich der Zeitraum jetzt ansehen. Gleiche Prüfung und gleiche Rechnung wie die Datei (objektberichtDaten, objektberichtVerdichtung):
   nur Planung und Leitung, nur bei wirkendem Modul, nur Zahlen — keine Namen von Personen, keine Kennungen, kein Freitext.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { objektberichtDaten, objektberichtVerdichtung, OBJEKTBERICHT_GRENZEN, OBJEKTBERICHT_MINDESTZAHL } from "../server/lib/modul-objektbericht.mjs";
import { modulKontext } from "../src/module/zugriff.js";
import { objektberichtVorschauFuer, ObjektberichtZeitraumVorschau, ObjektberichtAusgabe, AUSGABE_TEXTE as T } from "../src/module/objektbericht-ausgabe.js";

const T1 = "2026-11-02", T2 = "2026-11-03", T3 = "2026-11-04";
const BESTAETIGT = { grundlage: "Betriebsvereinbarung 4/2026", bestaetigtAm: "2026-11-01T10:00:00.000Z" };
const betrieb = (extra = {}) => ({
  id: "m1", name: "Betrieb", pakete: ["sicherheit"],
  einstellungen: { branchenmodule: { posten: { an: true }, objektbericht: { an: true, mitbestimmung: BESTAETIGT } } },
  personen: [{ id: "l1", vorname: "Lea", nachname: "Leitung", rolle: "leitung" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
  objekte: [{ id: "o1", name: "Objekt Nord", posten: [{ id: "po1", name: "Pforte", soll: { F: 3 }, qualifikationen: [] }, { id: "po2", name: "Rundgang", soll: { F: 1 }, qualifikationen: [] }] },
    { id: "o2", name: "Objekt Süd", posten: [] }],
  postenPlan: { [`pers-anna-7x|${T1}`]: "po1", [`pers-bert-9y|${T1}`]: "po1", [`pers-anna-7x|${T2}`]: "po1", [`pers-cora-3z|${T2}`]: "po2" },
  wachbuch: {
    "w1|2026-11-02": { id: "w1", datum: T1, uhrzeit: "07:15", objektId: "o1", art: "kontrollgang", text: "GEHEIMER-FREITEXT", vonId: "l1", einheitId: "e1", erfasst: "2026-11-02T07:20:00.000Z" },
    "w2|2026-11-03": { id: "w2", datum: T2, uhrzeit: "08:00", objektId: "o1", art: "kontrollgang", text: "x", vonId: "l1", einheitId: "e1", erfasst: "2026-11-03T08:05:00.000Z" },
    "w3|2026-11-03": { id: "w3", datum: T2, uhrzeit: "09:00", objektId: "o1", art: "vorkommnis", text: "y", vonId: "l1", einheitId: "e1", erfasst: "2026-11-03T09:05:00.000Z" },
    "w4|2026-11-03": { id: "w4", datum: T2, uhrzeit: "09:30", objektId: "o2", art: "hinweis", text: "z", vonId: "l1", einheitId: "e1", erfasst: "2026-11-03T09:35:00.000Z" },
  },
  ...extra,
});
/* Im Dienst sind an jedem Tag die zwei Personen des ersten Tages; am dritten Tag ist die Dienstzeit unbekannt (null). */
const dienstzeit = (datum) => (datum === T3 ? null : ["pers-anna-7x", "pers-bert-9y"]);
const kFuer = (rolle, m = betrieb()) => ({ m, heute: T1,
  ...modulKontext({ sitz: { rolle, mandant: m, person: null }, kontext: { dienstzeit } }) });
const WAHL = { objektId: "o1", von: T1, bis: T3 };
const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("Zahlen der Vorschau = Rechnung der Datei", () => {
  for (const rolle of ["leitung", "planer"]) {
    it(`${rolle}: je Posten Soll, Ist, Fehlbestand und ungeklärte Zeilen wie objektberichtVerdichtung`, () => {
      const k = kFuer(rolle);
      const v = objektberichtVorschauFuer(k, WAHL);
      const b = objektberichtDaten(k.m, { ...WAHL, zugriff: "voll", dienstzeit });
      const soll = objektberichtVerdichtung(b);
      expect(v).toMatchObject({ objekt: "Objekt Nord", von: T1, bis: T3, zeilen: soll.zeilen, ungeklaert: soll.ungeklaert });
      expect(v.posten).toEqual(soll.posten);
      /* Pforte: Soll 3, am 1. und 2. Tag je zwei Personen im Dienst und eingeteilt (Ist 2 und 1); am 3. Tag Dienstzeit unbekannt */
      const pforte = v.posten.find((p) => p.posten === "po1");
      expect(pforte).toMatchObject({ sollBewertet: 6, ist: 3, fehlt: 3, ungeklaert: 1 });
    });
  }
  it("ungeklärte Zeilen zählen weder als Ist noch als Fehlbestand (nie „0“)", () => {
    const v = objektberichtVorschauFuer(kFuer("leitung"), { objektId: "o1", von: T3, bis: T3 });
    expect(v.posten.every((p) => p.ist === 0 && p.fehlt === 0 && p.sollBewertet === 0 && p.ungeklaert === 1)).toBe(true);
    expect(text(h(ObjektberichtZeitraumVorschau, { v }))).toMatch(/ungeklärter Dienstzeit \(nicht gezählt\)/);
  });
  it("Ereignisse nach Art, nur dieses Objekt und nur im Zeitraum, ohne Text", () => {
    const v = objektberichtVorschauFuer(kFuer("leitung"), WAHL);
    expect(v.ereignisse).toEqual([{ art: "vorkommnis", anzahl: 1 }, { art: "kontrollgang", anzahl: 2 }]);   // Reihenfolge der Arten wie WACHBUCH_ARTEN
    const eng = objektberichtVorschauFuer(kFuer("leitung"), { objektId: "o1", von: T1, bis: T1 });
    expect(eng.ereignisse).toEqual([{ art: "kontrollgang", anzahl: 1 }]);
    expect(text(h(ObjektberichtZeitraumVorschau, { v }))).toContain("Ereignisse im Zeitraum: 1 Vorkommnis, 2 Kontrollgang.");
  });
  it("Hinweis zu kleinen Zahlen, wenn ein Soll unter der Mindestzahl liegt (Rundgang: Soll 1)", () => {
    const v = objektberichtVorschauFuer(kFuer("leitung"), WAHL);
    expect(OBJEKTBERICHT_MINDESTZAHL).toBeGreaterThan(1);
    expect(v.hinweise).toHaveLength(1);
    expect(text(h(ObjektberichtZeitraumVorschau, { v }))).toContain("Kleine Zahlen");
  });
  it("Objekt ohne Soll: ehrlicher Leertext statt leerer Liste", () => {
    const v = objektberichtVorschauFuer(kFuer("leitung"), { objektId: "o2", von: T1, bis: T3 });
    expect(v.posten).toEqual([]);
    expect(text(h(ObjektberichtZeitraumVorschau, { v }))).toContain(T.vorschauLeer);
  });
});

describe("Datenschutz: nur Zahlen", () => {
  it("weder Namen noch Kennungen von Personen noch Freitext in der Vorschau", () => {
    const html = renderToStaticMarkup(h(ObjektberichtZeitraumVorschau, { v: objektberichtVorschauFuer(kFuer("leitung"), WAHL) }));
    expect(html).not.toMatch(/pers-anna|pers-bert|pers-cora|Lea|Leitung|GEHEIMER-FREITEXT/);
    expect(html).not.toMatch(/\bl1\b|\bw1\b/);
  });
});

describe("Zugriff und Modulstand wie die Datei", () => {
  for (const rolle of ["subplaner", "mitarbeiter", "betriebsrat", "betreiber", "kunde", undefined]) {
    it(`${String(rolle)}: keine Vorschau`, () => {
      expect(objektberichtVorschauFuer(kFuer(rolle), WAHL)).toEqual({ grund: T.keinZugriff });
    });
  }
  it("Modul aus, Paket nicht gebucht, Mitbestimmung unbestätigt oder Posten aus: keine Vorschau, kein Knopf", () => {
    const ohne = [
      betrieb({ pakete: [] }),
      betrieb({ einstellungen: { branchenmodule: { posten: { an: true }, objektbericht: { an: false, mitbestimmung: BESTAETIGT } } } }),
      betrieb({ einstellungen: { branchenmodule: { posten: { an: true }, objektbericht: { an: true } } } }),
      betrieb({ einstellungen: { branchenmodule: { objektbericht: { an: true, mitbestimmung: BESTAETIGT } } } }),
    ];
    for (const m of ohne) {
      const k = kFuer("leitung", m);
      expect(objektberichtVorschauFuer(k, WAHL)).toEqual({ grund: T.modulAus });
      expect(renderToStaticMarkup(h(ObjektberichtAusgabe, { k }))).toBe("");
    }
  });
  it("ungültiger oder zu langer Zeitraum, unbekanntes Objekt: derselbe Grund wie bei der Datei", () => {
    const k = kFuer("leitung");
    expect(objektberichtVorschauFuer(k, { ...WAHL, von: T3, bis: T1 }).grund).toMatch(/Zeitraum/);
    expect(objektberichtVorschauFuer(k, { ...WAHL, von: "2026-01-01", bis: "2026-12-31" }).grund).toBe(`Zeitraum: höchstens ${OBJEKTBERICHT_GRENZEN.spanneTage} Tage.`);
    expect(objektberichtVorschauFuer(k, { ...WAHL, objektId: "fremd" }).grund).toBe("Objekt unbekannt.");
    expect(text(h(ObjektberichtZeitraumVorschau, { v: { grund: "Objekt unbekannt." } }))).toBe("Objekt unbekannt.");
  });
});

describe("Oberfläche", () => {
  it("Leitung: Knopf „Vorschau für diesen Zeitraum“ neben dem Herunterladen; vor dem Klick keine Vorschau", () => {
    const html = renderToStaticMarkup(h(ObjektberichtAusgabe, { k: kFuer("leitung") }));
    expect(html).toContain(T.vorschauKnopf);
    expect(html).toContain(T.knopf);
    expect(html).not.toContain("kein Fehlbestand");
    expect(h(ObjektberichtZeitraumVorschau, { v: null }).props).toEqual({ v: null });
    expect(renderToStaticMarkup(h(ObjektberichtZeitraumVorschau, { v: null }))).toBe("");
  });
  it("Ansicht für 390 px: nur Umbruch statt fester Breiten", () => {
    const html = renderToStaticMarkup(h(ObjektberichtZeitraumVorschau, { v: objektberichtVorschauFuer(kFuer("leitung"), WAHL) }));
    expect(html).toContain("overflow-wrap:anywhere");
    expect(html).not.toMatch(/width:\s*\d{3,}px/);
  });
});
