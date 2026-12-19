/* ==========================================================================
   W21-P — Pflegequalifikation: Besetzungsregel Q3 b (Mechanik, keine festen Personalschlüssel)

   Mindestwerte je Betrieb als Moduleinstellung; Vorgabe 0 = keine Prüfung. Hinweis, sperrt nie.
   Betreuungskräfte (§ 43b SGB XI) zählen nie mit. Ausfall und Vertretung: wer fehlt, steht nicht in
   der Besetzung; ein Ersatzkandidat zählt mit.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { pflegequalBefunde } from "../server/lib/modul-pflegequal.mjs";
import { BRANCHENMODULE, modulVon, modulParameter, pruefeModulRegistry, pruefeModulEinstellung } from "../server/lib/branchenmodule.mjs";
import { REGELN_BRANCHEN, pruefeBranchenkatalog } from "../server/lib/branchenkatalog.mjs";
import { branchenBefunde } from "../server/lib/branchenbefunde.mjs";
import { pruefeRegel } from "../server/lib/regelbaukasten.mjs";
import { pruefeRegister } from "../src/regelregister.js";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parameterFelder, parameterEntwurf, darfParameter, ModulParameterPflege } from "../src/module/parameter-pflege.js";
import { PflegeQualErgaenzung } from "../src/module/pflegequal-pflege.js";

const TAG = "2026-11-06";
const QUALS = [
  { id: "pfk", name: "Pflegefachkraft", fachkraft: true },
  { id: "pa", name: "Pflegeassistenz", fachkraft: false },
  { id: "bk", name: "Betreuungskraft § 43b", fachkraft: false },
];
const NIVEAUS = [
  { id: "n-fk", name: "Fachkraft", gruppe: "fachkraft", versorgung: null, qualifikationen: ["pfk"] },
  { id: "n-pa", name: "Assistenz", gruppe: "assistenz", versorgung: null, qualifikationen: ["pa"] },
  { id: "n-bk", name: "Betreuung", gruppe: "betreuung", versorgung: null, qualifikationen: ["bk"] },
];
const AKTIV = BRANCHENMODULE.map((x) => (x.id === "pflegequal" ? { ...x, status: "vorlaeufig" } : x));
const betrieb = (parameter, extra = {}) => ({
  id: "b1", pakete: ["pflege"], qualifikationen: QUALS, pflegeNiveaus: NIVEAUS,
  einstellungen: { branchenmodule: { pflegequal: { an: true, ...(parameter ? { parameter } : {}) } } }, ...extra,
});
const p = (id, q) => ({ id, qualifikationen: q });
const qualGueltig = (_m, x, qid) => (x.qualifikationen || []).includes(qid);
const o = { auswerten: pruefeRegel, qualGueltig, heute: TAG, module: AKTIV };
const DA = { id: "F", name: "Frühdienst" };
const rufe = (m, person, personen) => pflegequalBefunde(m, DA, TAG, person, personen, o);

describe("Registry: Registerregel und Parameter", () => {
  it("Regel im Katalog (vorläufig, höchstens Hinweis), Modul nennt sie, Register stimmig", () => {
    expect(REGELN_BRANCHEN.find((r) => r.id === "PFLEGEQUAL-BESETZUNG-01")).toMatchObject({ modul: "pflegequal", pruefstatus: "provisional", hoechsteStufe: "hinweis" });
    expect(modulVon("pflegequal").regelIds).toEqual(["PFLEGEQUAL-BESETZUNG-01"]);
    expect(pruefeModulRegistry()).toEqual([]);
    expect(pruefeBranchenkatalog()).toEqual([]);
    expect(pruefeRegister()).toEqual([]);
  });
  it("Vorgabe 0 (keine Prüfung); Werte prüft der Schreibweg; Maske kennt beide Felder", () => {
    expect(modulParameter(betrieb(), "pflegequal")).toEqual({ mindestFachkraefte: 0, mindestPflegekraefte: 0 });
    expect(modulParameter(betrieb({ mindestFachkraefte: 2 }), "pflegequal")).toEqual({ mindestFachkraefte: 2, mindestPflegekraefte: 0 });
    expect(pruefeModulEinstellung("pflegequal", { an: true, parameter: { mindestFachkraefte: -1 } })).toBeTruthy();
    expect(pruefeModulEinstellung("pflegequal", { an: true, parameter: { mindestFachkraefte: 1.5 } })).toBeTruthy();
    expect(pruefeModulEinstellung("pflegequal", { an: true, parameter: { mindestFachkraefte: 2 } })).toBeFalsy();
    expect(parameterFelder("pflegequal").map((f) => f.schluessel)).toEqual(["mindestFachkraefte", "mindestPflegekraefte"]);
    const e = parameterEntwurf(betrieb(), "pflegequal", { mindestFachkraefte: "2", mindestPflegekraefte: "3" });
    expect(e.branchenmodule.pflegequal.parameter).toEqual({ mindestFachkraefte: 2, mindestPflegekraefte: 3 });
  });
});

describe("Befunde: leer = keine Prüfung, sonst Hinweis", () => {
  it("ohne Mindestwerte (Vorgabe) keine Befunde, auch bei leerer Besetzung", () => {
    const a = p("a", []);
    expect(rufe(betrieb(), a, [a])).toEqual([]);
  });
  it("zu wenig Fachkräfte: Hinweis (art branche, sperrt nie), Fachkräfte zählen die Betreuung nicht", () => {
    const m = betrieb({ mindestFachkraefte: 2 });
    const a = p("a", ["pfk"]), b = p("b", ["bk"]), c = p("c", ["pa"]);
    const r = rufe(m, a, [a, b, c]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ regelId: "PFLEGEQUAL-BESETZUNG-01", stufe: "hinweis", art: "branche" });
    expect(r[0].text).toMatch(/1 von 2 Fachkräften/);
    expect(r[0].sperrt).not.toBe(true);
  });
  it("genau erfüllt: kein Befund; Pflegekräfte = Fachkraft + Assistenz, Betreuung nie", () => {
    const m = betrieb({ mindestFachkraefte: 1, mindestPflegekraefte: 2 });
    const a = p("a", ["pfk"]), c = p("c", ["pa"]), b = p("b", ["bk"]);
    expect(rufe(m, a, [a, c])).toEqual([]);
    const r = rufe(m, a, [a, b]);
    expect(r).toHaveLength(1);
    expect(r[0].text).toMatch(/1 von 2 Pflegekräften/);
  });
  it("Ausfall: Wer fehlt, zählt nicht; Vertretung: Ersatzkandidat zählt mit", () => {
    const m = betrieb({ mindestFachkraefte: 2 });
    const a = p("a", ["pfk"]), ersatz = p("e", ["pfk"]);
    expect(rufe(m, a, [a])).toHaveLength(1);       // zweite Fachkraft ist ausgefallen
    expect(rufe(m, ersatz, [a])).toEqual([]);       // Ersatz wird in den Dienst genommen
  });
  it("Qualifikation nicht mehr gültig: zählt nicht als Fachkraft", () => {
    const m = betrieb({ mindestFachkraefte: 1 });
    const a = p("a", ["pfk"]);
    const abgelaufen = pflegequalBefunde(m, DA, TAG, a, [a], { ...o, qualGueltig: () => false });
    expect(abgelaufen).toHaveLength(1);
  });
  it("keine Niveaus eingerichtet: nicht bewertbar (offen), kein Verstoß", () => {
    const m = betrieb({ mindestFachkraefte: 1 }, { pflegeNiveaus: [] });
    const a = p("a", ["pfk"]);
    expect(rufe(m, a, [a])).toEqual([expect.objectContaining({ offen: true, stufe: "hinweis" })]);
  });
  it("doppelte Personeneinträge werden nicht doppelt gezählt", () => {
    const m = betrieb({ mindestFachkraefte: 2, mindestPflegekraefte: 2 });
    const a = p("a", ["pfk"]);
    const r = rufe(m, a, [a, { ...a }]);
    expect(r).toHaveLength(2);
    expect(r[0].text).toMatch(/1 von 2 Fachkräften/);
    expect(r[1].text).toMatch(/1 von 2 Pflegekräften/);
  });
  it("Modul aus oder ohne Auswertung: keine Befunde bzw. Fehler", () => {
    const a = p("a", []);
    const aus = { ...betrieb({ mindestFachkraefte: 1 }), einstellungen: { branchenmodule: {} } };
    expect(rufe(aus, a, [a])).toEqual([]);
    expect(() => pflegequalBefunde(betrieb({ mindestFachkraefte: 1 }), DA, TAG, a, [a], { module: AKTIV })).toThrow(/Auswertung/);
    expect(rufe(betrieb({ mindestFachkraefte: 1 }), null, [a])).toEqual([]);
  });
});

describe("Eingehängt in die Branchenbefunde", () => {
  it("liefert dieselben Befunde, nur mit Qualifikationsprüfung", () => {
    const m = betrieb({ mindestFachkraefte: 2 });
    const a = p("a", ["pfk"]);
    const k = { personenImDienst: () => [a], person: a, heute: TAG, module: AKTIV };
    const aus = branchenBefunde(m, DA, TAG, { ...k, qualGueltig });
    expect(aus.some((b) => b.regelId === "PFLEGEQUAL-BESETZUNG-01" && b.stufe === "hinweis")).toBe(true);
    expect(branchenBefunde(m, DA, TAG, k).some((b) => b.regelId === "PFLEGEQUAL-BESETZUNG-01")).toBe(false);
  });
});

describe("Oberfläche: Live-Hinweis, Rollen und mobile Tastatur", () => {
  it("PflegeQualErgaenzung zeigt Hinweis nur bei gesetztem Mindestwert; Vorgabe 0 zeigt keinen", () => {
    const a = p("a", ["pfk"]);
    const kBase = { personenImDienst: [a], qualGueltig, heute: TAG, datum: TAG, dienstId: "F", darf: () => true, akt: { branchenmoduleSetzen: () => {}, setzeFeld: () => {} }, modulPflege: "leitung" };
    const mitMin = renderToStaticMarkup(h(PflegeQualErgaenzung, { k: { ...kBase, m: betrieb({ mindestFachkraefte: 2 }, { dienstarten: [DA] }) } }));
    const ohneMin = renderToStaticMarkup(h(PflegeQualErgaenzung, { k: { ...kBase, m: betrieb(null, { dienstarten: [DA] }) } }));
    expect(mitMin).toMatch(/Hinweis: Dienst Frühdienst: 1 von 2 Fachkräften besetzt/);
    expect(ohneMin).not.toMatch(/von \d+ Fachkräften besetzt/);
  });
  it("Ganzzahl-Felder nutzen inputMode=numeric; nur org.edit darf Parameter ändern", () => {
    const m = betrieb({ mindestFachkraefte: 1 });
    const leitung = { m, darf: (r) => r === "org.edit", akt: { branchenmoduleSetzen: () => {} } };
    const planung = { m, darf: (r) => r === "plan.edit", akt: { branchenmoduleSetzen: () => {} } };
    expect(darfParameter(leitung, "pflegequal")).toBe(true);
    expect(darfParameter(planung, "pflegequal")).toBe(false);
    const htmlEdit = renderToStaticMarkup(h(ModulParameterPflege, { k: leitung, modul: "pflegequal" }));
    const htmlLesen = renderToStaticMarkup(h(ModulParameterPflege, { k: planung, modul: "pflegequal" }));
    expect(htmlEdit).toMatch(/inputMode="numeric"|inputmode="numeric"/);
    expect(htmlLesen).toMatch(/nur lesen/);
    expect(htmlLesen).not.toMatch(/<input /);
  });
});
