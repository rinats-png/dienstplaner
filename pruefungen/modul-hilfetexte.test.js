/* ==========================================================================
   W7-7 (2026-12-03): Branchenmodule im Hilfe-Assistenten und im In-App-Handbuch

   Weder der geschlossene Korpus des Hilfe-Assistenten (server/lib/intelligence/hilfe/korpus.mjs)
   noch das Handbuch der Anwendung (src/handbuch-inhalt.js) erklärten die Branchenmodule. Neu sind
   nur Aussagen, die auch in docs/handbuch stehen und dort gegen Code geprüft wurden (W7-4). Hier
   werden sie zusätzlich an die Konstanten des Codes gebunden.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { HILFE_KORPUS, korpusFuerRolle } from "../server/lib/intelligence/hilfe/korpus.mjs";
import { suchen, frageGesundheit } from "../server/lib/intelligence/hilfe/suche.mjs";
import { HANDBUCH } from "../src/handbuch-inhalt.js";
import { handbuchKapitel } from "../src/lib/handbuch.js";
import { BRANCHENMODULE, modulVon } from "../server/lib/branchenmodule.mjs";
import { WACHBUCH_RUECKTAGE, WACHBUCH_EINTRAG_ROLLEN } from "../server/lib/modul-wachbuchweg.mjs";
import { bereichSchreibenFuer, modulPflegeFuer } from "../src/module/zugriff.js";

const text = (id) => {
  const t = HILFE_KORPUS.find((x) => x.id === id);
  return t ? `${t.titel} ${t.text}` : "";
};
const MODUL_IDS = ["h-module-schalten", "h-module-planung", "h-wachbuch", "h-bereiche-zuordnen", "h-module-betriebsrat"];
const SIE = /\b(Sie|Ihnen|Ihre?[nmrs]?)\b/;

describe("Hilfe-Korpus: Branchenmodule", () => {
  it("fünf Texte mit Rechten aus der Rechtetabelle", () => {
    const recht = Object.fromEntries(HILFE_KORPUS.filter((x) => MODUL_IDS.includes(x.id)).map((x) => [x.id, x.recht]));
    expect(recht).toEqual({ "h-module-schalten": "org.edit", "h-module-planung": "plan.edit.all", "h-wachbuch": "req.create",
      "h-bereiche-zuordnen": "plan.edit.unit", "h-module-betriebsrat": "audit.view" });
  });
  it("Rollen: Schalten nur Leitung, Planungstext Leitung und Planung, Wachbuch nicht für den Betriebsrat", () => {
    const hat = (rolle, id) => korpusFuerRolle(rolle).some((x) => x.id === id);
    expect(hat("leitung", "h-module-schalten")).toBe(true);
    for (const r of ["planer", "subplaner", "mitarbeiter", "betriebsrat"]) expect(hat(r, "h-module-schalten"), r).toBe(false);
    expect(hat("planer", "h-module-planung")).toBe(true);
    for (const r of ["subplaner", "mitarbeiter", "betriebsrat"]) expect(hat(r, "h-module-planung"), r).toBe(false);
    expect(hat("mitarbeiter", "h-wachbuch")).toBe(true);
    expect(hat("betriebsrat", "h-wachbuch")).toBe(false);
    expect(hat("subplaner", "h-bereiche-zuordnen")).toBe(true);
    for (const r of ["mitarbeiter", "betriebsrat"]) expect(hat(r, "h-bereiche-zuordnen"), r).toBe(false);
  });
  it("Betriebsrat (nach der Einhängung durch W3): Lesesicht unter „Prüfung“, nur lesen, ohne Grund und Aktenzeichen", () => {
    expect(korpusFuerRolle("betriebsrat").some((x) => x.id === "h-module-betriebsrat")).toBe(true);
    for (const r of ["mitarbeiter", "subplaner"]) expect(korpusFuerRolle(r).some((x) => x.id === "h-module-betriebsrat"), r).toBe(false);
    const t = text("h-module-betriebsrat");
    expect(t).toMatch(/„Prüfung“, „Branchenmodule“/);
    expect(t).toMatch(/Modulprotokoll/);
    expect(t).toMatch(/nur lesen/i);
    expect(t).toMatch(/Grund und Aktenzeichen/);
    expect((suchen("Welche Branchenmodule sind eingeschaltet und wer hat die Mitbestimmung bestätigt?", korpusFuerRolle("betriebsrat"))[0] || {}).id)
      .toBe("h-module-betriebsrat");
  });
  it("findbar über typische Fragen", () => {
    const erster = (rolle, frage) => (suchen(frage, korpusFuerRolle(rolle))[0] || {}).id;
    expect(erster("leitung", "Wie schalte ich ein Branchenmodul ein?")).toBe("h-module-schalten");
    expect(erster("mitarbeiter", "Wie trage ich etwas ins Wachbuch ein?")).toBe("h-wachbuch");
    expect(erster("subplaner", "Personen Bereichen zuordnen")).toBe("h-bereiche-zuordnen");
    expect(erster("planer", "Was kann die Planung in den Branchenmodulen?")).toBe("h-module-planung");
  });
  it("Schalten: Mitbestimmung, Bestätigung ersetzt keine Betriebsvereinbarung, Löschlauf, Ausnahmeweg Art. 16–18", () => {
    const t = text("h-module-schalten");
    expect(modulVon("wachbuch").mitbestimmung && modulVon("objektbericht").mitbestimmung && modulVon("revierkontrolle").mitbestimmung).toBe(true);
    expect(BRANCHENMODULE.filter((x) => x.mitbestimmung).map((x) => x.id)).toEqual(["wachbuch", "objektbericht", "revierkontrolle"]);
    expect(t).toMatch(/Wachbuch und Objektbericht/);
    expect(t).toMatch(/§ 87 Abs\. 1 Nr\. 6 BetrVG/);
    expect(t).toMatch(/ersetzt keine Mitbestimmung/);
    expect(t).toMatch(/geprüften Aufbewahrungsregel/);
    expect(t).toMatch(/Art\. 16, 17 oder 18 DSGVO/);
  });
  it("Planung: was nur die Leitung pflegt, steht dabei (zugriff.js modulPflegeFuer)", () => {
    expect(modulPflegeFuer("planer")).toBe("planung");
    const t = text("h-module-planung");
    expect(t).toMatch(/Bereitschaftsstufen, Funktionsbereiche, Pflegeniveaus und Rotationen/);
    expect(t).toMatch(/nur die Leitung/i);
  });
  it("Wachbuch: heute oder gestern, nur mit Posteneinteilung, Korrektur als Nachtrag mit Bezug (E-4), Schichtverantwortung liest", () => {
    expect(WACHBUCH_RUECKTAGE).toBe(1);
    expect(WACHBUCH_EINTRAG_ROLLEN).not.toContain("subplaner");
    const t = text("h-wachbuch");
    expect(t).toMatch(/heute oder gestern/);
    expect(t).toMatch(/auf einem Posten eingeteilt/);
    expect(t).toMatch(/als Nachtrag zu diesem Eintrag/);
    expect(t).not.toMatch(/als neuen Eintrag/);
    expect(t).toMatch(/Schichtverantwortung liest/);
  });
  it("Bereiche: Schichtverantwortung nur eigene Einheit, Bereiche pflegen Leitung und Planung (bereichSchreibenFuer)", () => {
    expect(bereichSchreibenFuer("subplaner")).toBe("einheit");
    expect(bereichSchreibenFuer("planer")).toBe("voll");
    const t = text("h-bereiche-zuordnen");
    expect(t).toMatch(/eigenen Einheit/);
    expect(t).toMatch(/Bereiche selbst pflegen Leitung und Planung/);
  });
  it("du-Form, keine Gesundheitswörter (sonst ginge der Text nie an ein Modell), modell: true", () => {
    for (const id of MODUL_IDS) {
      const t = HILFE_KORPUS.find((x) => x.id === id);
      expect(t, id).toBeTruthy();
      expect(`${t.titel} ${t.text}`, id).not.toMatch(SIE);
      expect(frageGesundheit(t.text), id).toBe(false);
      expect(t.modell, id).toBe(true);
    }
  });
});

describe("In-App-Handbuch: Kapitel Branchenmodule", () => {
  const k = HANDBUCH.find((x) => x.id === "branchenmodule");
  const alles = k ? [k.einleitung, ...k.abschnitte.flatMap((a) => [a.titel, a.text, ...(a.schritte || []), a.merke || ""])].join(" ") : "";
  it("vorhanden, mit allen sechzehn Modulen als Merkmal (erscheint, sobald ein Paket mit Modulen gebucht ist)", () => {
    expect(k).toBeTruthy();
    expect([...k.merkmale].sort()).toEqual(BRANCHENMODULE.map((x) => x.id).sort());
    expect(k.titel && k.dauer && k.einleitung && k.abschnitte.length).toBeTruthy();
    expect(k.abschnitte.every((a) => a.titel && a.text)).toBe(true);
  });
  it("ohne gebuchtes Paket nicht im Handbuch des Betriebs", () => {
    expect(handbuchKapitel(HANDBUCH, { pakete: [] }).some((x) => x.id === "branchenmodule")).toBe(false);
  });
  it("dieselben geprüften Aussagen wie im Korpus", () => {
    for (const muster of [/§ 87 Abs\. 1 Nr\. 6 BetrVG/, /ersetzt keine Mitbestimmung/, /geprüften Aufbewahrungsregel/, /Art\. 16, 17 oder 18 DSGVO/,
      /heute oder gestern/, /als Nachtrag zu diesem Eintrag/, /Bereiche selbst pflegen Leitung und Planung/, /„Prüfung“ → „Branchenmodule“/,
      /Grund und Aktenzeichen eines Datenschutz-Ausnahmewegs stehen dort nicht/])
      expect(alles).toMatch(muster);
    expect(alles).not.toMatch(/als neuen Eintrag/);
    expect(alles).not.toMatch(SIE);
  });
});
