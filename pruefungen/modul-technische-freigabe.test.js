/* ==========================================================================
   CP-717-C2 (Betreiberentscheidung 2026-12-01): technische Freigabe ≠ fachliche Abnahme

   Registry-Eintrag: technischFreigabe { datum, nachweis, umfang: "synthetische Vorveröffentlichung" } reicht für
   „vorlaeufig“; „freigegeben“ und Paketzustand 3+ verlangen die fachliche abnahme { datum, nachweis }.
   „geplant“ bleibt fail-closed. Anzeige: „technisch freigegeben (…), fachlich nicht abgenommen“.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { BRANCHENMODULE, pruefeModulStatus, modulAktiv, modulFreigabeText, technischFreigegeben, fachlichAbgenommen,
  TECHNISCH_FREIGABE_UMFANG } from "../server/lib/branchenmodule.mjs";
import { paketZustand, paketBuchbar, paketAnzeige, merkmaleInVorbereitung } from "../server/lib/paketstand.mjs";

const TF = Object.freeze({ datum: "2026-12-01", nachweis: "docs/acc45/wp19-modul-aktivierung.md", umfang: TECHNISCH_FREIGABE_UMFANG });
const AB = Object.freeze({ datum: "2026-12-01", nachweis: "Abnahmeprotokoll Betreiber" });
/** Registry-Kopie: die genannten Module mit Status und Feldern (nur Prüfung; die Registry bleibt „geplant“). */
const kopie = (ids, felder) => BRANCHENMODULE.map((x) => (ids.includes(x.id) ? { ...x, ...felder } : x));
const INDUSTRIE = ["anlagen", "maschinenqual", "kontimodelle"];

describe("Statusvertrag", () => {
  it("vorlaeufig: technische Freigabe reicht; ohne Freigabe und ohne Abnahme ein Blocker", () => {
    expect(pruefeModulStatus(kopie(["anlagen"], { status: "vorlaeufig", technischFreigabe: TF }))).toEqual([]);
    expect(pruefeModulStatus(kopie(["anlagen"], { status: "vorlaeufig" }))).toEqual([expect.stringMatching(/^anlagen: .*technischer Freigabe/)]);
    expect(pruefeModulStatus(kopie(["anlagen"], { status: "vorlaeufig", abnahme: AB }))).toEqual([]);
  });
  it("technische Freigabe nur mit Tag, Nachweis und genau diesem Umfang", () => {
    for (const falsch of [{ ...TF, umfang: "Kundenbetrieb" }, { ...TF, umfang: undefined }, { ...TF, datum: "1.12.2026" },
      { ...TF, nachweis: "  " }, null, "ja"]) {
      expect(technischFreigegeben({ technischFreigabe: falsch }), JSON.stringify(falsch)).toBe(false);
      expect(pruefeModulStatus(kopie(["anlagen"], { status: "vorlaeufig", technischFreigabe: falsch })).length).toBe(1);
    }
    expect(technischFreigegeben({ technischFreigabe: TF })).toBe(true);
  });
  it("freigegeben: nur mit fachlicher Abnahme — die technische Freigabe reicht nicht", () => {
    expect(pruefeModulStatus(kopie(["anlagen"], { status: "freigegeben", technischFreigabe: TF })))
      .toEqual([expect.stringMatching(/fachlicher Abnahme/)]);
    expect(pruefeModulStatus(kopie(["anlagen"], { status: "freigegeben", technischFreigabe: TF, abnahme: AB }))).toEqual([]);
  });
  it("geplant bleibt fail-closed, auch mit technischer Freigabe und Abnahme", () => {
    const l = kopie(["anlagen"], { status: "geplant", technischFreigabe: TF, abnahme: AB });
    const m = { pakete: ["industrie"], einstellungen: { branchenmodule: { anlagen: { an: true } } } };
    expect(modulAktiv(m, "anlagen", l)).toBe(false);
    expect(modulFreigabeText(l.find((x) => x.id === "anlagen"))).toBeNull();
  });
});

describe("Pakete: technische Freigabe bleibt Zustand 2, nie buchbar", () => {
  it("alle Industriemodule technisch freigegeben → Zustand 2; mit fachlicher Abnahme → 3", () => {
    const tf = kopie(INDUSTRIE, { status: "vorlaeufig", technischFreigabe: TF });
    expect(paketZustand("industrie", tf)).toBe(2);
    expect(paketBuchbar("industrie", tf, { industrie: { stufe: "buchbar", datum: "2026-12-01", von: "Betreiber", nachweis: "x" } })).toBe(false);
    expect(merkmaleInVorbereitung("industrie", tf)).toEqual([]);
    expect(paketZustand("industrie", kopie(INDUSTRIE, { status: "vorlaeufig", technischFreigabe: TF, abnahme: AB }))).toBe(3);
  });
  it("Pilotanzeige kennzeichnet technisch freigegebene, fachlich nicht abgenommene Module", () => {
    const tf = kopie(["anlagen"], { status: "vorlaeufig", technischFreigabe: TF });
    expect(paketAnzeige("industrie", { pilot: true, liste: tf })).toMatch(/technisch freigegeben, fachlich nicht abgenommen: anlagen/);
    const ab = kopie(["anlagen"], { status: "vorlaeufig", technischFreigabe: TF, abnahme: AB });
    expect(paketAnzeige("industrie", { pilot: true, liste: ab })).not.toMatch(/fachlich nicht abgenommen/);
  });
});

describe("Anzeige", () => {
  it("Kennzeichnung je Stand", () => {
    expect(modulFreigabeText({ status: "vorlaeufig", technischFreigabe: TF }))
      .toBe("technisch freigegeben (synthetische Vorveröffentlichung), fachlich nicht abgenommen");
    expect(modulFreigabeText({ status: "vorlaeufig", technischFreigabe: TF, abnahme: AB })).toBe("fachlich abgenommen am 2026-12-01");
    expect(fachlichAbgenommen({ abnahme: { datum: "2026-12-01" } })).toBe(false);
  });
  it("kern.jsx zeigt die Kennzeichnung in der Modulzeile", () => {
    const q = readFileSync(new URL("../src/module/kern.jsx", import.meta.url), "utf8");
    expect(q).toMatch(/\{modulFreigabeText\(mod\) && `[^`]*\$\{modulFreigabeText\(mod\)\}`\}<\/p>/);
  });
  it("Registry: keine fachliche Abnahme gesetzt", () => {
    expect(BRANCHENMODULE.filter(fachlichAbgenommen).map((x) => x.id)).toEqual([]);
  });
});
