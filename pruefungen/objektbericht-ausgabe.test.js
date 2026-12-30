/* ==========================================================================
   OBJEKTBERICHT: CSV-AUSGABE IN DER OBERFLÄCHE (WP-19.3, O4 b)

   objektberichtCsv (server/lib/modul-objektbericht.mjs) war gebaut, aber nicht
   eingehängt (Kopf von src/module/objektbericht.jsx). Jetzt hängt
   src/module/objektbericht-ausgabe.js unter der Vorschau (src/module/index.js):
   Objekt und Zeitraum wählen, Datei herunterladen.

   Unverändert: Zugriff nur Planung und Leitung (berichtZugriff „voll“), nur bei
   wirkendem Modul (modulAktiv: Paket, Schalter, Mitbestimmung, Posten), nur der
   eigene Betrieb (k.m, Dienstzeit aus modulKontext), Inhalt genau
   objektberichtCsv(objektberichtDaten(...)) — ohne Namen und Personenkennungen.

   Rot vor der Änderung: src/module/objektbericht-ausgabe.js fehlte, die
   Registry zeigte nur die Vorschau.

   Aufruf: npx vitest run pruefungen/objektbericht-ausgabe.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { objektberichtDaten, objektberichtCsv, OBJEKTBERICHT_GRENZEN } from "../server/lib/modul-objektbericht.mjs";
import { MODUL_OBERFLAECHEN, oberflaechenFuer } from "../src/module/index.js";
import { modulKontext } from "../src/module/zugriff.js";
import { objektberichtDatei, ausgabeAusloesen, ObjektberichtAusgabe, AUSGABE_TEXTE as T }
  from "../src/module/objektbericht-ausgabe.js";

const TAG = "2026-11-02";
const BESTAETIGT = { grundlage: "Betriebsvereinbarung 4/2026", bestaetigtAm: "2026-11-01T10:00:00.000Z" };
const betrieb = (extra = {}) => ({
  id: "m1", name: "Betrieb", pakete: ["sicherheit"],
  einstellungen: { branchenmodule: { posten: { an: true }, objektbericht: { an: true, mitbestimmung: BESTAETIGT } } },
  personen: [{ id: "l1", vorname: "Lea", nachname: "Leitung", rolle: "leitung" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
  objekte: [{ id: "o1", name: "Objekt Nord", posten: [{ id: "po1", name: "Pforte", soll: { F: 2 }, qualifikationen: [] }] },
    { id: "o2", name: "Objekt Süd", posten: [] }],
  postenPlan: { [`pers-anna-7x|${TAG}`]: "po1" },
  wachbuch: {},
  ...extra,
});
const dienstzeit = () => ["pers-anna-7x"];
const kFuer = (rolle, m = betrieb()) => ({ m, heute: TAG,
  ...modulKontext({ sitz: { rolle, mandant: m, person: null }, kontext: { dienstzeit } }) });
const WAHL = { objektId: "o1", von: TAG, bis: TAG };
const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("Datei: Inhalt genau objektberichtCsv, nur Planung und Leitung", () => {
  for (const rolle of ["leitung", "planer"]) {
    it(`${rolle}: CSV des Berichts, Dateiname mit Objekt und Zeitraum`, () => {
      const k = kFuer(rolle);
      const d = objektberichtDatei(k, WAHL);
      const erwartet = objektberichtCsv(objektberichtDaten(k.m, { ...WAHL, zugriff: "voll", dienstzeit }));
      expect(erwartet).toContain("Pforte");
      expect(d).toEqual({ name: `objektbericht_o1_${TAG}_${TAG}.csv`, inhalt: "\uFEFF" + erwartet, typ: "text/csv;charset=utf-8" });
      /* O1 a: keine Personenkennung, kein Name im Bericht */
      expect(d.inhalt).not.toMatch(/pers-anna|Lea|Leitung/);
    });
  }
  for (const rolle of ["subplaner", "mitarbeiter", "betriebsrat", "betreiber", "kunde", undefined]) {
    it(`${String(rolle)}: keine Datei`, () => {
      const d = objektberichtDatei(kFuer(rolle), WAHL);
      expect(d.inhalt).toBeUndefined();
      expect(d.grund).toBe(T.keinZugriff);
    });
  }
});

describe("Datei nur bei wirkendem Modul", () => {
  const ohne = {
    "Paket nicht gebucht": betrieb({ pakete: [] }),
    "Modul aus": betrieb({ einstellungen: { branchenmodule: { posten: { an: true }, objektbericht: { an: false, mitbestimmung: BESTAETIGT } } } }),
    "Mitbestimmung nicht bestätigt": betrieb({ einstellungen: { branchenmodule: { posten: { an: true }, objektbericht: { an: true } } } }),
    "Posten aus (Abhängigkeit)": betrieb({ einstellungen: { branchenmodule: { objektbericht: { an: true, mitbestimmung: BESTAETIGT } } } }),
  };
  for (const [fall, m] of Object.entries(ohne)) {
    it(`${fall}: keine Datei, kein Knopf`, () => {
      const k = kFuer("leitung", m);
      expect(objektberichtDatei(k, WAHL)).toEqual({ grund: T.modulAus });
      expect(renderToStaticMarkup(h(ObjektberichtAusgabe, { k }))).toBe("");
    });
  }
});

describe("Zeitraum und Objekt wie der Bericht", () => {
  it("ungültiger oder zu langer Zeitraum, unbekanntes Objekt: Grund aus objektberichtDaten", () => {
    const k = kFuer("leitung");
    expect(objektberichtDatei(k, { ...WAHL, von: "2026-11-05", bis: TAG }).grund).toMatch(/Zeitraum/);
    expect(objektberichtDatei(k, { ...WAHL, von: "2026-01-01", bis: "2026-12-31" }).grund)
      .toBe(`Zeitraum: höchstens ${OBJEKTBERICHT_GRENZEN.spanneTage} Tage.`);
    expect(objektberichtDatei(k, { ...WAHL, objektId: "fremd" }).grund).toBe("Objekt unbekannt.");
  });
  it("Dateiname ohne Sonderzeichen aus der Objektkennung", () => {
    const m = betrieb({ objekte: [{ id: "../a b;c", name: "X", posten: [] }] });
    expect(objektberichtDatei(kFuer("leitung", m), { ...WAHL, objektId: "../a b;c" }).name)
      .toBe(`objektbericht_a_b_c_${TAG}_${TAG}.csv`);
  });
});

describe("Auslösen: lädt genau die Datei, meldet das Ergebnis", () => {
  it("Erfolg → laden(name, inhalt, typ), Statusmeldung", () => {
    const k = kFuer("planer");
    const aufrufe = [];
    const r = ausgabeAusloesen(k, WAHL, (...a) => { aufrufe.push(a); return true; });
    const d = objektberichtDatei(k, WAHL);
    expect(aufrufe).toEqual([[d.name, d.inhalt, d.typ]]);
    expect(r).toEqual({ status: T.gespeichert });
  });
  it("Fehler beim Speichern → Meldung; ohne Zugriff wird nichts geladen", () => {
    expect(ausgabeAusloesen(kFuer("leitung"), WAHL, () => false)).toEqual({ fehler: T.fehlgeschlagen });
    let geladen = false;
    expect(ausgabeAusloesen(kFuer("mitarbeiter"), WAHL, () => { geladen = true; return true; })).toEqual({ fehler: T.keinZugriff });
    expect(geladen).toBe(false);
  });
});

describe("Oberfläche: unter der Vorschau eingehängt", () => {
  it("Leitung: Vorschau und Ausgabe mit Objekt, Zeitraum und Knopf", () => {
    const k = kFuer("leitung");
    const e = MODUL_OBERFLAECHEN.find((x) => x.modul === "objektbericht");
    expect(oberflaechenFuer(k.m, "betrieb").map((x) => x.eintrag.modul)).toContain("objektbericht");
    const html = renderToStaticMarkup(e.ansicht(k));
    expect(html).toContain("Objekt Nord");
    expect(html).toContain(T.knopf);
    expect(html).toMatch(/<select[^>]*aria-label="Objekt"|<label[^>]*>Objekt<select/);
    expect((html.match(/type="date"/g) || []).length).toBe(2);
    expect(text(e.ansicht(k))).toContain(`${OBJEKTBERICHT_GRENZEN.spanneTage} Tage`);
  });
  it("Rollen ohne Berichtszugriff: kein Knopf", () => {
    const e = MODUL_OBERFLAECHEN.find((x) => x.modul === "objektbericht");
    for (const rolle of ["subplaner", "mitarbeiter", "betriebsrat"])
      expect(renderToStaticMarkup(e.ansicht(kFuer(rolle)))).not.toContain(T.knopf);
  });
  it("Betrieb ohne Objekte: kein Knopf", () => {
    const k = kFuer("leitung", betrieb({ objekte: [] }));
    expect(renderToStaticMarkup(h(ObjektberichtAusgabe, { k }))).toBe("");
  });
});
