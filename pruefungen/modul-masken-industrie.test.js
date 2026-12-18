/* ==========================================================================
   M-UI-4 (R2, Betreiberpriorität Funktionsaktivierung) — Eingabemasken Anlagen und Maschinenqualifikationen

   Befund: Die Betriebsmittelansicht kennt keine Art „anlage“ (MITTEL_ARTEN, gepinnt), Mindestbesetzung und Laufzeit hatten keine
   Maske; die Matrix der Maschinenqualifikationen blieb deshalb leer. Neu (nicht gepinnte Dateien): src/module/anlagen-pflege.js,
   src/module/maschinenqual-pflege.js, gemeinsamer Schreibweg src/module/modul-pflege.js, Pflegestufe in src/module/zugriff.js;
   Server: Waisenschutz anlagenWaisenschutz (server/lib/modul-anlagen.mjs, in rechte.mjs nach den Modulschreibwegen).

   Geprüft:
   A Pflegestufe je Zugangsrolle (fail-closed) und der gemeinsame Schreibweg (Stufe, wirkendes Modul, nur eigene Felder)
   B Anlagen-Maske: Darstellung je Rolle, Übernehmen ersetzt nur Anlagen, Fehlerprüfung wie der Server
   C Server: Anlagen schreiben Leitung und Planung; Schichtverantwortung, Beschäftigte, Betriebsrat nicht; Modul aus → abgewiesen;
     Waisenschutz (Anlage mit Kompetenz nicht entfernbar), Grund ohne Personenbezug
   D Maschinenqualifikationen: Vorlage anlegen (Bedienung, befähigte Person, keine Doppelten), Server nimmt sie an, Matrix füllt sich
   Stand seit 2026-12-02: Die Registry steht auf „vorlaeufig“ mit abnahme (Live-Aktivierung); Wirkung bleibt je Betrieb (Paket, Schalter).
   Den inerten Fall „geplant“ prüft eine Registry-Kopie (GEPLANT) im Test, dazu die Betriebsschalter mit der echten Registry.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BRANCHENMODULE, pruefeModulStatus } from "../server/lib/branchenmodule.mjs";
import { anlagenWaisenschutz, anlageVerweise } from "../server/lib/modul-anlagen.mjs";
import { qualifikationsMatrix } from "../server/lib/modul-maschinenqual.mjs";
import { kompetenzStand } from "../server/lib/regelwerk.mjs";
import { branchenbestand, schreibeAls, vorlaeufigListe, schalterAn } from "./hilfen/branchenbetrieb.mjs";
import { modulKontext, modulPflegeFuer } from "../src/module/zugriff.js";
import { modulSchreibeVon } from "../src/module/modul-pflege.js";
import { AnlagenPflege, AnlagenErgaenzung, anlagenSchreibeVon, betriebsmittelMitAnlagen, anlagenFehler } from "../src/module/anlagen-pflege.js";
import { MaschinenQualPflege, maschinenKompetenzAnlegen, maschinenqualSchreibeVon, kompetenzenDerAnlage } from "../src/module/maschinenqual-pflege.js";
import { MODUL_OBERFLAECHEN } from "../src/module/index.js";

const LISTE = vorlaeufigListe("anlagen", "maschinenqual");
/** Inerter Fall: Registry-Kopie, in der alle Module „geplant“ stehen (die echte Registry ist seit 2026-12-02 „vorlaeufig“). */
const GEPLANT = BRANCHENMODULE.map((x) => ({ ...x, status: "geplant" }));
const MODULE_AN = { pakete: ["industrie"], einstellungen: { branchenmodule: schalterAn("anlagen", "maschinenqual") } };
const ANLAGE = { id: "a1", art: "anlage", name: "Presse 1", mindestBesetzung: { F: 2 }, laufzeit: { wochentage: [true, true, true, true, true, false, false] } };
const gesamt = (extra = {}) => {
  const g = branchenbestand({ pakete: ["industrie"], branchenmodule: schalterAn("anlagen", "maschinenqual") });
  Object.assign(g.mandanten[0], extra);
  return g;
};
const ergebnisM = (r) => (r && !r.verweigert && r.mandanten ? r.mandanten[0] : null);
const kontext = (rolle, m, akt) => ({ m, akt, ...modulKontext({ sitz: { zugangRolle: rolle, rolle: "kunde", person: { id: "x" }, mandant: m } }) });

describe("A Pflegestufe und gemeinsamer Schreibweg", () => {
  it("Leitung „leitung“, Planung „planung“, alle anderen null — nach der Zugangsrolle, nie der Rolle „kunde“ der App", () => {
    expect(modulPflegeFuer("leitung")).toBe("leitung");
    expect(modulPflegeFuer("planer")).toBe("planung");
    for (const r of ["subplaner", "mitarbeiter", "betriebsrat", "kunde", "betreiber", "", null, undefined, "LEITUNG"]) expect(modulPflegeFuer(r), String(r)).toBeNull();
    expect(modulKontext({ sitz: { zugangRolle: "planer", rolle: "kunde" } }).modulPflege).toBe("planung");
    expect(modulKontext({ sitz: { rolle: "kunde" } }).modulPflege).toBeNull();
    expect(modulKontext({}).modulPflege).toBeNull();
  });
  it("Schreibweg nur mit Stufe, Aktionsobjekt, wirkendem Modul und nur für die genannten Felder", () => {
    const gesetzt = [];
    const akt = { setzeFeld: (f, w) => gesetzt.push([f, w]) };
    const m = { ...MODULE_AN };
    const w = modulSchreibeVon(kontext("planer", m, akt), ["betriebsmittel"], { modul: "anlagen", stufe: "planung", liste: LISTE });
    expect(typeof w).toBe("function");
    w("betriebsmittel", [1]); w("personen", []); w("kompetenzen", []);
    expect(gesetzt).toEqual([["betriebsmittel", [1]]]);
    /* Planung erreicht keine Leitungsstufe; ohne Rolle, ohne akt, Modul „geplant“ (Registry-Kopie) oder aus: null. */
    expect(modulSchreibeVon(kontext("planer", m, akt), ["x"], { modul: "anlagen", stufe: "leitung", liste: LISTE })).toBeNull();
    expect(modulSchreibeVon(kontext("leitung", m, akt), ["x"], { modul: "anlagen", stufe: "leitung", liste: LISTE })).not.toBeNull();
    for (const r of ["subplaner", "mitarbeiter", "betriebsrat", "kunde"])
      expect(modulSchreibeVon(kontext(r, m, akt), ["x"], { modul: "anlagen", stufe: "planung", liste: LISTE }), r).toBeNull();
    expect(modulSchreibeVon(kontext("leitung", m, null), ["x"], { modul: "anlagen", stufe: "planung", liste: LISTE })).toBeNull();
    expect(modulSchreibeVon(kontext("leitung", m, akt), ["x"], { modul: "anlagen", stufe: "planung", liste: GEPLANT }), "Registry „geplant“ (Kopie)").toBeNull();
    expect(modulSchreibeVon(kontext("leitung", m, akt), ["x"], { modul: "anlagen", stufe: "planung" }), "echte Registry, Modul an, Paket gebucht").not.toBeNull();
    expect(modulSchreibeVon(kontext("leitung", { ...m, pakete: [] }, akt), ["x"], { modul: "anlagen", stufe: "planung" }), "echte Registry, Paket nicht gebucht").toBeNull();
    const aus = { ...m, einstellungen: { branchenmodule: { anlagen: { an: false, eingeschaltetAm: "t" } } } };
    expect(modulSchreibeVon(kontext("leitung", aus, akt), ["x"], { modul: "anlagen", stufe: "planung", liste: LISTE }), "Modul aus: nur lesen").toBeNull();
    expect(modulSchreibeVon(kontext("leitung", m, akt), ["x"], { modul: "anlagen", stufe: "unbekannt", liste: LISTE })).toBeNull();
  });
  it("Registry live: beide Module „vorlaeufig“ mit abnahme 2026-12-02, pruefeModulStatus ohne Meldung", () => {
    for (const id of ["anlagen", "maschinenqual"]) {
      const mod = BRANCHENMODULE.find((x) => x.id === id);
      expect(mod.status, id).toBe("vorlaeufig");
      expect(mod.abnahme?.datum, id).toBe("2026-12-02");
      expect(pruefeModulStatus([mod]), id).toEqual([]);
    }
  });
});

describe("B Anlagen-Maske", () => {
  const m = { ...MODULE_AN, dienstarten: [{ id: "F", name: "Frühdienst" }], betriebsmittel: [{ id: "s1", art: "schluessel", name: "Torschlüssel Hof" }, ANLAGE] };
  it("ohne Schreibweg nur ein Hinweis, keine Eingabe", () => {
    const html = renderToStaticMarkup(h(AnlagenPflege, { m, datum: "2026-11-14", schreibe: null }));
    expect(html).toContain("Pflegen können Leitung und Planung, solange das Modul wirkt.");
    expect(html).not.toMatch(/<input|<button/);
  });
  it("mit Schreibweg: Name, Mindestbesetzung je Dienst, Laufzeitkalender, Hinzufügen und Übernehmen (gesperrt ohne Änderung)", () => {
    const html = renderToStaticMarkup(h(AnlagenPflege, { m, datum: "2026-11-14", schreibe: () => {} }));
    for (const t of ["Name der Anlage", "Mindestbesetzung im Dienst Frühdienst", "Laufzeitkalender für Presse 1 hinterlegen", "läuft Montag", "läuft Sonntag",
      "Ausnahme für Presse 1 hinzufügen", "Anlage Presse 1 entfernen", "Anlage hinzufügen", "Anlagen übernehmen"]) expect(html, t).toContain(t);
    expect(html).toMatch(/<button type="button" disabled="">Anlagen übernehmen<\/button>/);
    expect(html, "Schlüssel ist keine Anlage").not.toContain("Torschlüssel Hof");
  });
  it("Übernehmen ersetzt nur Anlagen: andere Betriebsmittel bleiben an ihrem Platz, Entfernte weg, Neue am Ende", () => {
    const neu = { id: "a2", art: "anlage", name: "Säge" };
    expect(betriebsmittelMitAnlagen(m.betriebsmittel, [{ ...ANLAGE, name: "Presse 1b" }, neu]).map((x) => `${x.id}:${x.name}`)).toEqual(["s1:Torschlüssel Hof", "a1:Presse 1b", "a2:Säge"]);
    expect(betriebsmittelMitAnlagen(m.betriebsmittel, []).map((x) => x.id)).toEqual(["s1"]);
  });
  it("Fehlerprüfung der Maske wie am Server (Name, ganze Zahl 0..99, Laufzeitform)", () => {
    expect(anlagenFehler([ANLAGE])).toBe("");
    expect(anlagenFehler([{ ...ANLAGE, name: " " }])).toMatch(/Namen/);
    expect(anlagenFehler([{ ...ANLAGE, mindestBesetzung: { F: 1.5 } }])).toMatch(/ganze Zahl/);
    expect(anlagenFehler([{ ...ANLAGE, mindestBesetzung: { F: 100 } }])).toMatch(/ganze Zahl/);
    expect(anlagenFehler([{ ...ANLAGE, laufzeit: { wochentage: [true] } }])).toMatch(/Laufzeit/);
  });
  it("Einhängepunkt: Übersicht und Pflege an einem Ort, Pflege nur für Leitung und Planung", () => {
    const eintrag = MODUL_OBERFLAECHEN.find((x) => x.modul === "anlagen");
    expect(eintrag.ort).toBe("tag");
    const mitKontext = (rolle) => renderToStaticMarkup(h(AnlagenErgaenzung, { k: { ...kontext(rolle, m, { setzeFeld: () => {} }), datum: "2026-11-14" }, register: LISTE }));
    expect(mitKontext("planer")).toContain("Anlagen übernehmen");
    expect(mitKontext("leitung")).toContain("Anlagen übernehmen");
    for (const r of ["subplaner", "mitarbeiter", "betriebsrat", "kunde"]) {
      const html = mitKontext(r);
      expect(html, r).toContain("Presse 1");                  // Übersicht bleibt
      expect(html, r).not.toContain("Anlagen übernehmen");
    }
    expect(anlagenSchreibeVon(kontext("leitung", m, { setzeFeld: () => {} }), GEPLANT)).toBeNull();   // Registry-Kopie „geplant“
    expect(anlagenSchreibeVon(kontext("leitung", m, { setzeFeld: () => {} }))).not.toBeNull();       // echte Registry: wirkt (Paket gebucht, Modul an)
    expect(anlagenSchreibeVon(kontext("leitung", { ...m, pakete: [] }, { setzeFeld: () => {} })), "Paket nicht gebucht").toBeNull();
  });
});

describe("C Server: Anlagen schreiben", () => {
  const setze = (mm) => { mm.betriebsmittel = [...(mm.betriebsmittel || []), ANLAGE]; };
  it("Leitung und Planung speichern eine Anlage mit Mindestbesetzung und Laufzeit", () => {
    for (const r of ["LT", "PL"]) {
      const m = ergebnisM(schreibeAls(gesamt(), r, setze, { liste: LISTE }));
      expect(m, r).not.toBeNull();
      expect(m.betriebsmittel.find((x) => x.id === "a1"), r).toEqual(ANLAGE);
    }
  });
  it("Schichtverantwortung abgewiesen; Beschäftigte und Betriebsrat ändern nichts", () => {
    expect(schreibeAls(gesamt(), "SV", setze, { liste: LISTE }).verweigert).toBeTruthy();
    for (const r of ["MA", "BR"]) {
      const m = ergebnisM(schreibeAls(gesamt(), r, setze, { liste: LISTE }));
      expect((m ? m.betriebsmittel || [] : []).some((x) => x.id === "a1"), r).toBe(false);
    }
  });
  it("Modul aus, „geplant“ (Registry-Kopie) oder Paket nicht gebucht: abgewiesen; echte Registry mit Paket und Schalter: wirkt", () => {
    const aus = gesamt();
    aus.mandanten[0].einstellungen.branchenmodule = { anlagen: { an: false } };
    expect(schreibeAls(aus, "LT", setze, { liste: LISTE }).verweigert).toBeTruthy();
    expect(schreibeAls(aus, "LT", setze).verweigert, "Modul aus, echte Registry").toBeTruthy();
    expect(schreibeAls(gesamt(), "LT", setze, { liste: GEPLANT }).verweigert, "Registry „geplant“").toBeTruthy();
    const ohnePaket = gesamt(); ohnePaket.mandanten[0].pakete = [];
    expect(schreibeAls(ohnePaket, "LT", setze).verweigert, "Paket nicht gebucht, echte Registry").toBeTruthy();
    expect(ergebnisM(schreibeAls(gesamt(), "LT", setze)), "echte Registry, Paket und Schalter").not.toBeNull();
  });
  it("falsche Form wird abgewiesen", () => {
    expect(schreibeAls(gesamt(), "LT", (mm) => { mm.betriebsmittel = [{ ...ANLAGE, mindestBesetzung: { F: -1 } }]; }, { liste: LISTE }).verweigert).toMatch(/Mindestbesetzung/);
  });
  it("Waisenschutz: eine Anlage mit Kompetenz lässt sich nicht entfernen (auch nicht durch Wechsel der Art); ohne Kompetenz schon", () => {
    const k = { id: "k1", name: "Bedienung Presse 1", art: "geraet", betriebsmittelId: "a1", befaehigtePerson: false };
    const mit = () => gesamt({ betriebsmittel: [ANLAGE], kompetenzen: [k] });
    const weg = schreibeAls(mit(), "LT", (mm) => { mm.betriebsmittel = []; }, { liste: LISTE });
    expect(weg.verweigert).toMatch(/Anlage Presse 1: Es verweisen noch Kompetenzen darauf \(Bedienung Presse 1\)/);
    expect(weg.verweigert, "kein Personenbezug").not.toMatch(/l1|p1|a1\||NV/);
    expect(schreibeAls(mit(), "LT", (mm) => { mm.betriebsmittel = [{ ...ANLAGE, art: "geraet" }]; }, { liste: LISTE }).verweigert).toMatch(/verweisen noch Kompetenzen/);
    /* Kompetenz und Anlage im selben Speichern entfernt: zulässig (kein Verweis bleibt). */
    expect(ergebnisM(schreibeAls(mit(), "LT", (mm) => { mm.betriebsmittel = []; mm.kompetenzen = []; }, { liste: LISTE }))).not.toBeNull();
    expect(ergebnisM(schreibeAls(gesamt({ betriebsmittel: [ANLAGE] }), "LT", (mm) => { mm.betriebsmittel = []; }, { liste: LISTE }))).not.toBeNull();
  });
  it("Waisenschutz rein: ohne Feld betriebsmittel nichts zu prüfen; Kompetenzen fehlen in der Übermittlung → gespeicherte zählen", () => {
    const alt = { betriebsmittel: [ANLAGE], kompetenzen: [{ id: "k1", name: "K", betriebsmittelId: "a1" }] };
    expect(anlagenWaisenschutz({}, alt)).toEqual({});
    expect(anlagenWaisenschutz({ betriebsmittel: [] }, alt).grund).toMatch(/verweisen/);
    expect(anlageVerweise(alt, "a1")).toEqual(["K"]);
    expect(anlageVerweise(alt, "a2")).toEqual([]);
    expect(anlageVerweise({ kompetenzen: [{ id: "k", betriebsmittelId: null }] }, "null")).toEqual([]);
  });
});

describe("D Maschinenqualifikationen anlegen", () => {
  const m = { ...MODULE_AN, betriebsmittel: [ANLAGE], kompetenzen: [], personen: [{ id: "p1", vorname: "V", nachname: "N", kompetenzNachweise: [] }] };
  it("Vorlage Bedienung und befähigte Person, je höchstens einmal", () => {
    const r1 = maschinenKompetenzAnlegen(m, ANLAGE, false);
    expect(r1.kompetenzen).toHaveLength(1);
    expect(r1.kompetenzen[0]).toMatchObject({ art: "geraet", betriebsmittelId: "a1", befaehigtePerson: false, wiederholungMonate: 12, name: "Bedienung Presse 1" });
    const m2 = { ...m, kompetenzen: r1.kompetenzen };
    expect(maschinenKompetenzAnlegen(m2, ANLAGE, false).grund).toMatch(/schon angelegt/);
    const r2 = maschinenKompetenzAnlegen(m2, ANLAGE, true);
    expect(r2.kompetenzen.map((k) => k.befaehigtePerson)).toEqual([false, true]);
    expect(new Set(r2.kompetenzen.map((k) => k.id)).size).toBe(2);
    expect(maschinenKompetenzAnlegen(m, { id: "s", art: "schluessel" }, false).grund).toBeTruthy();
    expect(kompetenzenDerAnlage(m2, "a1")).toHaveLength(1);
  });
  it("die Matrix füllt sich: ohne Kompetenz „nicht hinterlegt“ (null), mit Bedienungskompetenz „fehlt“ je Person ohne Nachweis", () => {
    expect(qualifikationsMatrix(m, "2026-11-14", kompetenzStand).zeilen[0].zellen.a1).toBeNull();
    const m2 = { ...m, kompetenzen: maschinenKompetenzAnlegen(m, ANLAGE, false).kompetenzen };
    expect(qualifikationsMatrix(m2, "2026-11-14", kompetenzStand).zeilen[0].zellen.a1).toMatchObject({ stand: "fehlt" });
  });
  it("Server: Leitung und Planung speichern die Vorlage; Schichtverantwortung nicht; Modul „geplant“ (Registry-Kopie) nicht; echte Registry wirkt", () => {
    const vorlage = maschinenKompetenzAnlegen(m, ANLAGE, true).kompetenzen;
    for (const r of ["LT", "PL"]) {
      const neu = ergebnisM(schreibeAls(gesamt({ betriebsmittel: [ANLAGE] }), r, (mm) => { mm.kompetenzen = vorlage; }, { liste: LISTE }));
      expect(neu && neu.kompetenzen, r).toEqual(vorlage);
    }
    expect(schreibeAls(gesamt({ betriebsmittel: [ANLAGE] }), "SV", (mm) => { mm.kompetenzen = vorlage; }, { liste: LISTE }).verweigert).toBeTruthy();
    expect(schreibeAls(gesamt({ betriebsmittel: [ANLAGE] }), "LT", (mm) => { mm.kompetenzen = vorlage; }, { liste: GEPLANT }).verweigert).toBeTruthy();
    expect(ergebnisM(schreibeAls(gesamt({ betriebsmittel: [ANLAGE] }), "LT", (mm) => { mm.kompetenzen = vorlage; }))?.kompetenzen, "echte Registry").toEqual(vorlage);
  });
  it("Maske: ohne Schreibweg Hinweis; mit Schreibweg die zwei Knöpfe je Anlage; ohne Anlage der Verweis auf die Anlagen", () => {
    expect(renderToStaticMarkup(h(MaschinenQualPflege, { m, schreibe: null }))).not.toMatch(/<button/);
    const html = renderToStaticMarkup(h(MaschinenQualPflege, { m, schreibe: () => {} }));
    expect(html).toContain("Bedienung für Presse 1 anlegen");
    expect(html).toContain("Befähigte Person für Presse 1 anlegen");
    expect(renderToStaticMarkup(h(MaschinenQualPflege, { m: { ...m, betriebsmittel: [] }, schreibe: () => {} }))).toContain("Zuerst Anlagen anlegen");
    expect(maschinenqualSchreibeVon(kontext("planer", m, { setzeFeld: () => {} }), LISTE)).not.toBeNull();
    expect(maschinenqualSchreibeVon(kontext("subplaner", m, { setzeFeld: () => {} }), LISTE)).toBeNull();
  });
});
