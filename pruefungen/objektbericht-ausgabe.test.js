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
import { objektberichtDaten, objektberichtCsv, OBJEKTBERICHT_GRENZEN, OBJEKTBERICHT_HINWEIS_KLEINE_ZAHL } from "../server/lib/modul-objektbericht.mjs";
import { MODUL_OBERFLAECHEN, oberflaechenFuer } from "../src/module/index.js";
import { modulKontext } from "../src/module/zugriff.js";
import { objektberichtPDF } from "../src/module/objektbericht-pdf.js";
import { objektberichtDatei, objektberichtAusgabeServer, ausgabeAusloesen, ObjektberichtAusgabe, AUSGABE_TEXTE as T }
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

const pdfRoh = (bytes) => Array.from(bytes, (b) => String.fromCharCode(b)).join("");

describe("PDF-Ausgabe (§ 17, O4 a+b): ausschließlich aus dem autorisierten CSV-Inhalt", () => {
  it("erzeugt gültige mehrseitige A4-PDF mit Kopf-/Fußzeilen, „Seite X / Y“, „ungeklärt“ und ohne Namen oder Freitext", () => {
    const m = betrieb({
      wachbuch: {
        [`w1|${TAG}`]: {
          id: "w1", datum: TAG, uhrzeit: "08:15", objektId: "o1", art: "kontrollgang",
          text: "GEHEIMER-WACHBUCHTEXT", vonId: "l1", einheitId: "e1", erfasst: `${TAG}T08:16:00.000Z`,
        },
      },
    });
    const csv = "\uFEFF" + objektberichtCsv(objektberichtDaten(m, { ...WAHL, zugriff: "voll", dienstzeit: () => null }));
    const bytes = objektberichtPDF(csv, TAG, TAG, "server");
    expect(bytes).toBeInstanceOf(Uint8Array);
    const roh = pdfRoh(bytes);
    expect(roh.startsWith("%PDF-1.4\n")).toBe(true);
    expect(roh.endsWith("%%EOF")).toBe(true);
    expect(roh).toContain("/MediaBox [0 0 595.28 841.89]");
    expect(roh).toContain("/Count 2");
    expect(roh).toContain("(CENTRIC   /   Objektbericht)");
    expect(roh).toContain("    Serverstand)");
    expect(roh).toContain("(Besetzung je Posten)");
    expect(roh).toContain("(Ereignisse)");
    expect(roh).toContain("(Seite 1 / 2)");
    expect(roh).toContain("(Seite 2 / 2)");
    expect(roh).toContain("(ungekl\xe4rt)");
    expect(roh).toContain("(08:15)");
    expect(roh).toContain("(kontrollgang)");
    expect((roh.match(/\(Kleine Zahlen:/g) || []).length).toBe(2);
    expect(roh).not.toMatch(/pers-anna|Lea|Leitung|GEHEIMER-WACHBUCHTEXT/);
  });

  it("kennzeichnet lokalen Stand und übernimmt WinAnsi-/Sonderzeichen ohne stille Ersetzung", () => {
    const csv = [
      'Objekt;"Objekt ""Nord"" (A; B) — € 50"',
      `Zeitraum;${TAG};${TAG}`,
      "",
      "Datum;Dienst;Posten;Soll;Ist;Fehlt;Status;Kleine Zahl",
      `${TAG};F;Pforte;3;3;0;ok;`,
      "",
      "Datum;Uhrzeit;Art",
    ].join("\r\n") + "\r\n";
    const roh = pdfRoh(objektberichtPDF(csv, TAG, TAG, "lokal"));
    expect(roh).toContain("Lokaler Stand \\(Offline oder Demo\\)");
    expect(roh).toContain("\\(A; B\\)");
    expect(roh).toContain("\x97");
    expect(roh).toContain("\x80");
    expect(roh).not.toContain("(Kleine Zahlen:");
    expect(roh).toContain("(Keine Eintr\xe4ge im Zeitraum.)");
  });

  it("wiederholt Tabellenkopf und Hinweis bei kleinen Zahlen über Seitenumbrüche", () => {
    const zeilen = Array.from({ length: 50 }, () => `${TAG};F;Pforte;2;1;1;ok;ja`);
    const csv = [
      "Objekt;Objekt Nord",
      `Zeitraum;${TAG};${TAG}`,
      `Hinweis;${OBJEKTBERICHT_HINWEIS_KLEINE_ZAHL}`,
      "",
      "Datum;Dienst;Posten;Soll;Ist;Fehlt;Status;Kleine Zahl",
      ...zeilen,
      "",
      "Datum;Uhrzeit;Art",
    ].join("\r\n") + "\r\n";
    const roh = pdfRoh(objektberichtPDF(csv, TAG, TAG, "server"));
    expect(roh).toContain("/Count 3");
    expect(roh).toContain("(Seite 1 / 3)");
    expect(roh).toContain("(Seite 2 / 3)");
    expect(roh).toContain("(Seite 3 / 3)");
    expect((roh.match(/\(Besetzung je Posten\)/g) || []).length).toBe(2);
    expect((roh.match(/\(Ereignisse\)/g) || []).length).toBe(1);
    expect((roh.match(/\(Kleine Zahlen:/g) || []).length).toBe(3);
  });

  it("weist unvollständige, ungültige, nicht druckbare oder übergroße Eingaben fail-closed ab", () => {
    const gueltig = (obj, extraSoll = `${TAG};F;Pforte;3;3;0;ok;`, art = `${TAG};08:00;hinweis`) => [
      `Objekt;${obj}`,
      `Zeitraum;${TAG};${TAG}`,
      "",
      "Datum;Dienst;Posten;Soll;Ist;Fehlt;Status;Kleine Zahl",
      extraSoll,
      "",
      "Datum;Uhrzeit;Art",
      art,
    ].join("\r\n") + "\r\n";
    expect(() => objektberichtPDF(gueltig("Objekt →"), TAG, TAG, "server")).toThrow();
    expect(() => objektberichtPDF(gueltig("Objekt \x07"), TAG, TAG, "server")).toThrow();
    expect(() => objektberichtPDF(gueltig("Nord", `${TAG};F;Pforte;2;1;1;ok;ja`), TAG, TAG, "server")).toThrow();
    expect(() => objektberichtPDF(gueltig("Nord", `${TAG};F;Pforte;3;0;3;ungeklärt;`), TAG, TAG, "server")).toThrow();
    expect(() => objektberichtPDF(gueltig("Nord", `${TAG};F;Pforte;3;3;0;ok;`, `${TAG};08:00;freitext`), TAG, TAG, "server")).toThrow();
    expect(() => objektberichtPDF(gueltig("Nord"), TAG, TAG, "cache")).toThrow();
    expect(() => objektberichtPDF(gueltig("Nord").slice(0, -2), TAG, TAG, "server")).toThrow();
    expect(() => objektberichtPDF(gueltig("Nord"), "2026-02-30", "2026-02-30", "server")).toThrow();
    expect(() => objektberichtPDF(gueltig("A".repeat(700)), TAG, TAG, "server")).toThrow();
    expect(() => objektberichtPDF("x".repeat(8 * 1024 * 1024 + 1), TAG, TAG, "server")).toThrow();
    const zuVieleSeiten = [
      "Objekt;Nord",
      `Zeitraum;${TAG};${TAG}`,
      "",
      "Datum;Dienst;Posten;Soll;Ist;Fehlt;Status;Kleine Zahl",
      ...Array.from({ length: 500 }, () => `${TAG};F;${"P".repeat(675)};3;3;0;ok;`),
      "",
      "Datum;Uhrzeit;Art",
    ].join("\r\n") + "\r\n";
    expect(() => objektberichtPDF(zuVieleSeiten, TAG, TAG, "server")).toThrow();
  });

  it("Oberfläche und Serverweg: PDF-Knopf nur mit Zugriff/Modul; abgelehnte Serveranfrage fällt nie lokal zurück", async () => {
    const e = MODUL_OBERFLAECHEN.find((x) => x.modul === "objektbericht");
    expect(renderToStaticMarkup(e.ansicht(kFuer("leitung")))).toContain("Als PDF herunterladen");
    expect(renderToStaticMarkup(e.ansicht(kFuer("planer")))).toContain("Als PDF herunterladen");
    for (const rolle of ["subplaner", "mitarbeiter", "betriebsrat"])
      expect(renderToStaticMarkup(e.ansicht(kFuer(rolle)))).not.toContain("Als PDF herunterladen");
    let geladen = false;
    const r = await objektberichtAusgabeServer(kFuer("leitung"), WAHL, {
      lesen: async () => { throw Object.assign(new Error("Gesperrt"), { status: 403 }); },
      laden: () => { geladen = true; return true; },
    });
    expect(r).toEqual({ fehler: "Gesperrt" });
    expect(geladen).toBe(false);
  });
});
