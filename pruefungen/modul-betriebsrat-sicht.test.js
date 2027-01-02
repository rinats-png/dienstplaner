/* ==========================================================================
   W7-3 (2026-12-03): Lesesicht Branchenmodule für den Betriebsrat

   Der Server liefert dem Betriebsrat für § 87 Abs. 1 Nr. 6 BetrVG den Aktivierungsstand, die
   Mitbestimmungsbestätigung (Zeitpunkt, Person, Grundlage) und das Modulprotokoll nach Positivkatalog
   (moduleinstellungenSicht, server/lib/branchenmodule.mjs). Bisher zeigte ihm keine Ansicht diese Angaben.
   Die neue Komponente BetriebsratModule (src/module/betriebsrat-sicht.js) zeigt genau das, was der Server
   heute liefert. Sie hat keine Schalter und keine Eingaben. Geprüft wird an der echten Serversicht
   (bestandFuerRolle).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { bestandFuerRolle } from "../server/lib/rechte.mjs";
import { branchenbestand, SITZUNGEN } from "./hilfen/branchenbetrieb.mjs";
import { BetriebsratModule, betriebsratModuleSichtbar, protokollZeilen, PROTOKOLL_HOECHSTENS }
  from "../src/module/betriebsrat-sicht.js";

const AM = "2026-12-01T08:00:00.000Z";

function gesamt({ pakete = ["sicherheit"], protokoll } = {}) {
  const g = branchenbestand({ pakete });
  const m = g.mandanten[0];
  m.einstellungen.branchenmodule = {
    posten: { an: true, eingeschaltetAm: AM, geaendertAm: AM, geaendertVon: "l1" },
    wachbuch: { an: true, eingeschaltetAm: AM, geaendertAm: AM, geaendertVon: "l1",
      mitbestimmung: { grundlage: "BV Wachbuch 2026, Abschnitt 3", bestaetigtAm: AM, bestaetigtVon: "l1" } },
  };
  m.einstellungen.modulprotokoll = protokoll || [
    { art: "eingeschaltet", modul: "posten", am: "2026-11-30T07:00:00.000Z", von: "l1" },
    { art: "eingeschaltet", modul: "wachbuch", am: AM, von: "l1", grundlage: "BV Wachbuch 2026, Abschnitt 3" },
    { art: "moduldaten-loeschung", modul: "wachbuch", feld: "wachbuch", anzahl: 2, grund: "art17", aktenzeichen: "DS-2026-014",
      am: "2026-12-02T09:00:00.000Z", von: "l1" },
    { art: "bereich-zuordnung", modul: "bereichsplan", am: AM, von: "s1" },
    { art: "vorgabe-angelegt", modul: "vorgaben", am: AM, von: "l1" },
  ];
  return g;
}

/** Die Sitzung, wie App.jsx sie aus der Serversicht baut (rolle „kunde“, Rolle des Zugangs in zugangRolle). */
function sitzung(g, r) {
  const m = bestandFuerRolle(g, SITZUNGEN[r]).mandanten[0];
  const person = m.personen.find((p) => p.id === SITZUNGEN[r].person);
  return { rolle: "kunde", zugangRolle: SITZUNGEN[r].rolle, person, mandant: m };
}
const markup = (sitz) => renderToStaticMarkup(h(BetriebsratModule, { sitz }));

describe("Sichtbarkeit (Einhängebedingung für die Navigation)", () => {
  it("nur der Betriebsrat, und nur mit gebuchtem Paket oder gespeichertem Modulstand", () => {
    const g = gesamt();
    expect(betriebsratModuleSichtbar(sitzung(g, "BR"))).toBe(true);
    for (const r of ["LT", "PL", "SV", "MA", "KD"]) expect(betriebsratModuleSichtbar(sitzung(g, r))).toBe(false);
    const leer = branchenbestand({ pakete: [] });
    expect(betriebsratModuleSichtbar(sitzung(leer, "BR"))).toBe(false);
  });
  it("fail-closed: Betreiber, ohne Mandant, ohne Person, null", () => {
    const s = sitzung(gesamt(), "BR");
    expect(betriebsratModuleSichtbar(null)).toBe(false);
    expect(betriebsratModuleSichtbar({ ...s, rolle: "betreiber", zugangRolle: undefined })).toBe(false);
    expect(betriebsratModuleSichtbar({ ...s, mandant: null })).toBe(false);
    expect(betriebsratModuleSichtbar({ ...s, person: null })).toBe(false);
  });
});

describe("Inhalt an der echten Serversicht des Betriebsrats", () => {
  const html = markup(sitzung(gesamt(), "BR"));
  it("Aktivierungsstand je gebuchtem Modul", () => {
    expect(html).toMatch(/aria-label="Branchenmodule"/);
    expect(html).toMatch(/Objektbezogene Posten[\s\S]*Stand: <strong>an<\/strong>/);
    expect(html).toMatch(/Wachbuch[\s\S]*Stand: <strong>an<\/strong>/);
    expect(html).toMatch(/Objektbericht[\s\S]*Stand: <strong>aus<\/strong>/);
    /* Module nicht gebuchter Pakete erscheinen nicht. */
    expect(html).not.toMatch(/Bereichs- und Wachabteilungsplanung|Bereitschaftsdienst|Kontischichtmodell/);
  });
  it("Mitbestimmungsbestätigung mit Zeitpunkt, Person und Grundlage", () => {
    expect(html).toMatch(/Mitbestimmung bestätigt am 01\.12\.2026 von V Nl1 · Grundlage: BV Wachbuch 2026, Abschnitt 3/);
  });
  it("Modulprotokoll lesbar, neueste zuerst, ohne Grund und Aktenzeichen des Ausnahmewegs", () => {
    expect(html).toMatch(/Modulprotokoll/);
    expect(html).toMatch(/02\.12\.2026[^<]*Wachbuch[^<]*Datenschutz-Ausnahmeweg: Löschung \(2 Datensätze\)/);
    expect(html.indexOf("02.12.2026")).toBeLessThan(html.indexOf("30.11.2026"));
    expect(html).toMatch(/30\.11\.2026[^<]*Objektbezogene Posten[^<]*eingeschaltet[^<]*von V Nl1/);
    expect(html).not.toMatch(/DS-2026-014|art17|moduldaten-/);
  });
  it("Bereichszuordnung erscheint nicht; Vorgabenprotokoll erscheint ohne Person (19.12.2026, § 6.4 br-rechte=JA)", () => {
    expect(html).not.toMatch(/bereich-zuordnung/);
    expect(html).toMatch(/Interne Vorgaben[\s\S]*Interne Vorgabe angelegt/);
    expect(html).not.toMatch(/Interne Vorgabe angelegt[^<]*von /);
  });
  it("nur lesen: keine Knöpfe, Eingaben oder Auswahlen", () => {
    expect(html).not.toMatch(/<button|<input|<textarea|<select/);
  });
  it("ohne Protokoll: ehrlicher Leertext", () => {
    expect(markup(sitzung(gesamt({ protokoll: [] }), "BR"))).toMatch(/Noch keine Einträge im Modulprotokoll/);
  });
  it("eine andere Rolle bekommt nichts gerendert (fail-closed)", () => {
    expect(markup(sitzung(gesamt(), "LT"))).toBe("");
    expect(markup(sitzung(gesamt(), "MA"))).toBe("");
  });
});

describe("protokollZeilen", () => {
  it("die Art der Ausnahmeweg-Einträge ist die des Servers (moduldaten-…, modulschreibwege.mjs)", () => {
    const q = readFileSync(new URL("../server/lib/modulschreibwege.mjs", import.meta.url), "utf8");
    expect(q).toContain("art: `moduldaten-${ausnahme.art}`");
  });
  const m = gesamt().mandanten[0];
  it("unbekannte Art und fehlende Felder: kein Absturz, Art bleibt sichtbar", () => {
    const z = protokollZeilen({ ...m, einstellungen: { modulprotokoll: [{ art: "neu-art" }, null, "x", { modul: "posten" }] } });
    expect(z).toHaveLength(2);
    expect(z.map((x) => x.text).join(" ")).toMatch(/neu-art/);
  });
  it("Regelwerte mit Bezeichnung, Stufe und Prüfstatus", () => {
    const z = protokollZeilen({ ...m, einstellungen: { modulprotokoll: [
      { art: "regelwert", regelId: "POSTEN-QUAL-01", stufe: "hinweis", pruefstatus: "vorlaeufig", am: AM, von: "l1" }] } });
    expect(z[0].text).toMatch(/Regelwert gesetzt/);
    expect(z[0].text).toMatch(/Qualifikation für einen Posten/);
    expect(z[0].text).toMatch(/Hinweis/);
    expect(z[0].text).toMatch(/ungeprüft/);
  });
  it(`höchstens ${PROTOKOLL_HOECHSTENS} Zeilen, die neuesten`, () => {
    const viele = Array.from({ length: PROTOKOLL_HOECHSTENS + 5 }, (_, i) =>
      ({ art: "parameter", modul: "posten", am: `2026-11-${String(1 + (i % 28)).padStart(2, "0")}T00:00:${String(i % 60).padStart(2, "0")}.000Z` }));
    const z = protokollZeilen({ ...m, einstellungen: { modulprotokoll: viele } });
    expect(z).toHaveLength(PROTOKOLL_HOECHSTENS);
    expect(z[0].am >= z[z.length - 1].am).toBe(true);
  });
});

describe("Gestalt", () => {
  const q = readFileSync(new URL("../src/module/betriebsrat-sicht.js", import.meta.url), "utf8");
  it("keine Farb- oder Formliterale; Rahmen über das Radius-Token (Stilschicht stil.js)", () => {
    expect(q).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    expect(q).toMatch(/var\(--v4-r-klein\)/);
  });
  it("Anrede „du“, kein „Sie“", () => {
    expect(q.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/\b(Sie|Ihnen|Ihre?[nmr]?)\b/);
  });
});
