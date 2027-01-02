/* ==========================================================================
   W7-4 (2026-12-03): Erklärtexte zu den Branchenmodulen gegen das Verhalten

   Texte außerhalb des Codes, die Verhalten der Module behaupten, werden hier an
   den Konstanten des Codes festgemacht. Ändert sich das Verhalten, schlägt die
   Prüfung an, statt dass der Text still veraltet.

   Löschkonzept (rechtliches/loeschkonzept.md, Ist-Stand): Der Text sagte für das
   Wachbuch „das Modul löscht nichts“. Tatsächlich
     - hält der Löschlauf Wachbuchdaten zurück, solange kein berechenbarer
       BewachV-Fristtyp hinterlegt ist (aufbewahrung.mjs, T-08), und
     - löscht die Leitung einzelne Einträge auf Antrag nach Art. 17 DSGVO über
       den Ausnahmeweg (ausnahmeUi, modulschreibwege.mjs), protokolliert ohne
       Personenbezug.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BRANCHENMODULE, modulVon, BEWACHV_FRISTTYPEN_BERECHENBAR, AKTENZEICHEN_MUSTER } from "../server/lib/branchenmodule.mjs";
import { WACHBUCH_FELDER } from "../server/lib/modul-wachbuch.mjs";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { branchenbestand, SITZUNGEN } from "./hilfen/branchenbetrieb.mjs";
import { ModulArbeitsplatz } from "../src/module/arbeitsplatz.js";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("Löschkonzept, Ist-Stand Wachbuch", () => {
  const text = lies("rechtliches/loeschkonzept.md");
  const zeile = text.split("\n").find((z) => z.startsWith("- Branchenmodul Wachbuch:")) || "";
  const zelle = text.split("\n").find((z) => z.startsWith("| Wachbuch-Einträge |")) || "";
  const wb = modulVon("wachbuch", BRANCHENMODULE);

  it("es gibt die Zeile und die Tabellenzelle", () => {
    expect(zeile).not.toBe("");
    expect(zelle).not.toBe("");
  });
  it("Ausnahmeweg Art. 17 genannt, solange das Wachbuch ihn hat", () => {
    expect(wb.ausnahmeUi).toBe(true);
    expect(zeile).toMatch(/Art\. 17 DSGVO/);
    expect(zeile).toMatch(/Ausnahmeweg/);
    expect(zelle).toMatch(/Art\. 17/);
    expect(zeile).not.toMatch(/löscht nichts/);
    expect(zelle).not.toMatch(/keine Löschung/);
  });
  it("Löschlauf hält zurück, solange kein BewachV-Fristtyp berechenbar ist", () => {
    expect(wb.bewachvFrist).toBe(true);
    expect(BEWACHV_FRISTTYPEN_BERECHENBAR).toEqual([]);
    expect(zeile).toMatch(/Löschlauf[^.]*zurück/);
    expect(zeile).toMatch(/BewachV-Fristtyp/);
  });
  it("bleibt Entwurf", () => {
    expect(text).toMatch(/ENTWURF/);
  });
});

/* Erklärtexte in Registry und Oberfläche (Review W7-4, Befunde 4–8, 10, 11). */
const beschreibung = (id) => modulVon(id, BRANCHENMODULE).beschreibung;

describe("Registry-Beschreibungen", () => {
  it("Wachbuch: kein „je Dienst“ (ein Eintrag hat kein Dienstfeld), kein Nachtrag als Oberflächenweg", () => {
    expect(WACHBUCH_FELDER.some((f) => /dienst/i.test(f))).toBe(false);
    expect(beschreibung("wachbuch")).not.toMatch(/Dienst/);
    expect(beschreibung("wachbuch")).not.toMatch(/Nachtr/);
    expect(beschreibung("wachbuch")).toMatch(/unverändert/);
  });
  it("Objektbericht: Wachbuchereignisse sind immer enthalten, ohne Text", () => {
    expect(beschreibung("objektbericht")).not.toMatch(/optional/);
    expect(beschreibung("objektbericht")).toMatch(/ohne Text/);
  });
  it("Geteilte Dienste: keine Besetzung je Abschnitt", () => {
    expect(beschreibung("geteilterdienst")).not.toMatch(/Besetzung/);
    expect(beschreibung("geteilterdienst")).toMatch(/Ruhezeit ab Ende des zweiten Abschnitts/);
  });
  /* E-3 (Betreiberentscheidung 2026-12-03): Die Grenzen sind einstellbar — als betriebliche Grenze mit Grundlage, nie als gesetzlich.
     Die Maske hängt an der Grundlagenpflicht im Schema (kern.jsx, GrenzeEinstellung), nicht an Parameternamen. */
  it("Bereitschaft und geteilte Dienste: Grenzwerte als betriebliche Grenze mit Grundlage einstellbar — die Texte sagen das", () => {
    const kern = lies("src/module/kern.jsx");
    expect(kern).toMatch(/GrenzeEinstellung/);
    expect(kern).toMatch(/s && s\.grundlage/);
    for (const id of ["bereitschaftsdienst", "geteilterdienst"]) {
      expect(beschreibung(id)).not.toMatch(/noch nicht einstellbar/);
      expect(beschreibung(id)).toMatch(/betriebliche Grenze mit Grundlage \(Tarifvertrag oder Betriebsvereinbarung\)/);
      expect(beschreibung(id)).not.toMatch(/gesetzlich/i);
    }
    /* W20/W24: Die Wochenhöchstzeit ist an die Planprüfung angeschlossen (Hinweis); die Anrechnung im Stundenkonto ist je Betrieb mit Grundlage konfigurierbar (Standard: aus). */
    expect(beschreibung("bereitschaftsdienst")).toMatch(/in der Planprüfung als Hinweis geprüft/);
    expect(beschreibung("bereitschaftsdienst")).toMatch(/eine Anrechnung im Stundenkonto ist je Betrieb mit Grundlage konfigurierbar \(Standard: aus\)/);
    expect(beschreibung("bereitschaftsdienst")).not.toMatch(/fließt aber noch nicht in das Stundenkonto/);
    expect(beschreibung("bereitschaftsdienst")).not.toMatch(/noch nicht geprüft/);
  });
});

describe("Texte in der Oberfläche", () => {
  it("Wachbuch-Eintrag: Korrektur als Nachtrag mit Bezug (E-4, 2026-12-03 — die Maske kennt den Nachtragsbezug)", () => {
    const q = lies("src/module/wachbuch-eintrag.js");
    expect(q).toMatch(/nachtragZu/);
    expect(q).toMatch(/Korrektur oder Ergänzung trägst du als Nachtrag zum Eintrag ein \(Bezug\)/);
    expect(q).not.toMatch(/Korrektur trägst du als neuen Eintrag ein/);
  });
  it("Aktenzeichen-Hinweis passt zum Muster (Großbuchstaben davor sind wahlweise)", () => {
    expect(AKTENZEICHEN_MUSTER.test("2026-014")).toBe(true);
    expect(AKTENZEICHEN_MUSTER.test("DS-2026-014")).toBe(true);
    const kern = lies("src/module/kern.jsx");
    expect(kern).not.toMatch(/2 bis 5 Großbuchstaben, dann Ziffern/);
    expect(kern).toMatch(/wahlweise mit 2 bis 5 Großbuchstaben davor/);
  });
  it("Hinweis nach dem Ausschalten: Löschlauf nur mit geprüfter Regel, Wachbuch/Objektbericht vorerst nicht; Art. 18 genannt", () => {
    const kern = lies("src/module/kern.jsx");
    expect(kern).not.toMatch(/Der Löschlauf entfernt Zuordnungen ausgeschiedener Personen/);
    expect(kern).toMatch(/geprüften Aufbewahrungsregel/);
    expect(kern).toMatch(/Art\. 16, 17 oder 18 DSGVO/);
  });
  describe("Arbeitsplatz je Rolle", () => {
    const AM = "2026-12-01T08:00:00.000Z";
    const g = branchenbestand({ pakete: ["sicherheit", "pflege"] });
    g.mandanten[0].einstellungen.branchenmodule = {
      wachbuch: { an: true, eingeschaltetAm: AM, mitbestimmung: { grundlage: "BV", bestaetigtAm: AM, bestaetigtVon: "l1" } },
      bereichsplan: { an: true, eingeschaltetAm: AM } };
    const markup = (r) => {
      const m = bestandFuerRolle(g, SITZUNGEN[r]).mandanten[0];
      const person = m.personen.find((p) => p.id === SITZUNGEN[r].person);
      return renderToStaticMarkup(h(ModulArbeitsplatz, { sitz: { rolle: "kunde", zugangRolle: SITZUNGEN[r].rolle, person, mandant: m }, akt: {} }));
    };
    it("Schichtverantwortung: Wachbuch nur lesen, Bereiche pflegen Leitung und Planung; kein „Eintragen kannst du“", () => {
      const html = markup("SV");
      expect(html).toMatch(/Wachbuch-Einträge deiner Einheit \(nur lesen\)/);
      expect(html).toMatch(/Bereiche pflegen Leitung und Planung/);
      expect(html).not.toMatch(/Bereiche pflegt die Leitung\./);
      expect(html).not.toMatch(/Eintragen kannst du/);
    });
    it("Beschäftigte: eigene Einträge, Eintragen bei Posteneinteilung", () => {
      expect(markup("MA")).toMatch(/Deine Einträge im Wachbuch\. Eintragen kannst du/);
    });
  });
});
