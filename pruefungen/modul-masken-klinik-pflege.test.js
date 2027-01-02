/* ==========================================================================
   M-UI-4 (R2) — Eingabemasken geteilter Dienst, Funktionsdienst, Bereitschaftsdienst, Pflegequalifikation, Rotation

   Befund: Für diese Module gab es in der App keine Maske für ihre Daten (zweiterAbschnitt ohne Feld im Dienstarten-Editor;
   funktionsbereiche/funktionsPlan, bereitschaftStufen/bereitschaft, pflegeNiveaus, rotationen ohne Maske). Neu (nicht gepinnte
   Dateien): src/module/{geteilterdienst,funktionsdienst,bereitschaft,pflegequal,rotation}-pflege.js, eingehängt in src/module/index.js.
   Server: Waisenschutz für Funktionsbereiche (funktionsZusammen, Option waisen; aus nur auf dem Ausnahmeweg des Moduls).

   Je Modul: Maske je Rolle (Pflegestufe, wirkendes Modul), reine Funktionen der Maske prüfen wie der Server, Serverweg mit allen
   Rollen (Leitung/Planung/Schichtverantwortung/Beschäftigte/Betriebsrat) im Prüfmodus (Registry-Kopie „vorlaeufig“ nur im Test),
   Negativfälle. Stand seit 2026-12-02: Registry „vorlaeufig“ mit abnahme (Live-Aktivierung), Wirkung je Betrieb; der inerte Fall „geplant“
   läuft über eine Registry-Kopie (GEPLANT) bzw. Betriebsschalter (Paket nicht gebucht).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BRANCHENMODULE, pruefeModulStatus } from "../server/lib/branchenmodule.mjs";
import { funktionsZusammen } from "../server/lib/modul-funktionsdienst.mjs";
import { MODULWEGE_WP19 } from "../server/lib/modul-wege.mjs";
import { branchenbestand, schreibeAls, vorlaeufigListe, schalterAn } from "./hilfen/branchenbetrieb.mjs";
import { modulKontext } from "../src/module/zugriff.js";
import { ZweiterAbschnittPflege, zweiterAbschnittSetzen, geteilterdienstSchreibeVon } from "../src/module/geteilterdienst-pflege.js";
import { FunktionsEinteilung, FunktionsbereichePflege, funktionsEinteilungSetzen, funktionsPlanSchreibeVon, funktionsBereicheSchreibeVon } from "../src/module/funktionsdienst-pflege.js";
import { BereitschaftEintragen, BereitschaftStufenPflege, bereitschaftEintragen, bereitschaftEntfernen, bereitschaftSchreibeVon, bereitschaftStufenSchreibeVon } from "../src/module/bereitschaft-pflege.js";
import { PflegeNiveausPflege, pflegeNiveausSchreibeVon } from "../src/module/pflegequal-pflege.js";
import { RotationPflege, rotationEintragen, rotationSchreibeVon } from "../src/module/rotation-pflege.js";

const IDS = ["geteilterdienst", "funktionsdienst", "bereitschaftsdienst", "pflegequal", "rotation"];
const LISTE = vorlaeufigListe(...IDS);
/** Inerter Fall: Registry-Kopie, alle Module „geplant“ (die echte Registry ist seit 2026-12-02 „vorlaeufig“). */
const GEPLANT = BRANCHENMODULE.map((x) => ({ ...x, status: "geplant" }));
const MODULE_AN = { pakete: ["klinik", "pflege"], einstellungen: { branchenmodule: schalterAn(...IDS) } };
const ROLLEN = ["LT", "PL", "SV", "MA", "BR"];
const gesamt = (extra = {}) => {
  const g = branchenbestand({ pakete: ["klinik", "pflege"], branchenmodule: schalterAn(...IDS) });
  Object.assign(g.mandanten[0], extra);
  return g;
};
const ergebnisM = (r) => (r && !r.verweigert && r.mandanten ? r.mandanten[0] : null);
const akt = { setzeFeld: () => {} };
const kontext = (rolle, m) => ({ m, akt, ...modulKontext({ sitz: { zugangRolle: rolle, rolle: "kunde", person: { id: "x" }, mandant: m } }) });
/** Wer schreibt mit Erfolg? (Ergebnis enthält die Änderung.) */
function wirkt(g, aendern, pruefe) {
  return Object.fromEntries(ROLLEN.map((r) => {
    const x = schreibeAls(g(), r, aendern, { liste: LISTE });
    const m = ergebnisM(x);
    return [r, !!m && pruefe(m)];
  }));
}
// zeit-ok: der Server prüft Tage gegen die echte Uhr (±2 Jahre); eine Woche ab heute liegt immer im Fenster.
const TAG = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

describe("Pflegestufe je Modul: Leitung alles; Planung nur Plan-/Einrichtungsfelder; alle anderen nichts", () => {
  const m = { ...MODULE_AN };
  const wege = { geteilterdienstSchreibeVon, funktionsPlanSchreibeVon, funktionsBereicheSchreibeVon, bereitschaftSchreibeVon,
    bereitschaftStufenSchreibeVon, pflegeNiveausSchreibeVon, rotationSchreibeVon };
  const PLANUNG_DARF = new Set(["geteilterdienstSchreibeVon", "funktionsPlanSchreibeVon", "bereitschaftSchreibeVon"]);
  it.each(Object.keys(wege))("%s", (name) => {
    expect(wege[name](kontext("leitung", m), LISTE), "Leitung").not.toBeNull();
    expect(wege[name](kontext("planer", m), LISTE) !== null, "Planung").toBe(PLANUNG_DARF.has(name));
    for (const r of ["subplaner", "mitarbeiter", "betriebsrat", "kunde"]) expect(wege[name](kontext(r, m), LISTE), r).toBeNull();
    expect(wege[name](kontext("leitung", m), GEPLANT), "Registry-Kopie „geplant“").toBeNull();
    expect(wege[name](kontext("leitung", m)), "echte Registry: wirkt").not.toBeNull();
    expect(wege[name](kontext("leitung", { ...m, pakete: [] })), "echte Registry, Paket nicht gebucht").toBeNull();
  });
  it("Registry live: alle fünf „vorlaeufig“ mit abnahme 2026-12-02, pruefeModulStatus ohne Meldung", () => {
    for (const id of IDS) { const mod = BRANCHENMODULE.find((x) => x.id === id); expect(mod.status, id).toBe("vorlaeufig"); expect(mod.abnahme?.datum, id).toBe("2026-12-02"); expect(pruefeModulStatus([mod]), id).toEqual([]); }
  });
});

describe("Geteilter Dienst: zweiter Abschnitt", () => {
  const DA = [{ id: "F", name: "Früh", start: "06:00", ende: "10:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" }];
  it("setzen prüft wie der Server (Lücke, Uhrzeit, Spanne), entfernen setzt null, andere Dienstarten bleiben", () => {
    const r = zweiterAbschnittSetzen(DA, "F", { start: "16:00", ende: "20:00" });
    expect(r.dienstarten[0].zweiterAbschnitt).toEqual({ start: "16:00", ende: "20:00" });
    expect(r.dienstarten[1]).toBe(DA[1]);
    expect(zweiterAbschnittSetzen(DA, "F", { start: "09:00", ende: "12:00" }).grund).toMatch(/nach einer Lücke/);
    expect(zweiterAbschnittSetzen(DA, "F", { start: "16:00", ende: "x" }).grund).toMatch(/Uhrzeit/);
    expect(zweiterAbschnittSetzen(DA, "F", { start: "16:00", ende: "07:00" }).grund).toMatch(/über 24 Stunden/);
    expect(zweiterAbschnittSetzen(DA, "F", null).dienstarten[0].zweiterAbschnitt).toBeNull();
    expect(zweiterAbschnittSetzen(DA, "Z", null).grund).toMatch(/unbekannt/);
  });
  it("Maske: mit Schreibweg Anlegen-Knopf; ohne nur Hinweis", () => {
    expect(renderToStaticMarkup(h(ZweiterAbschnittPflege, { m: { dienstarten: DA }, da: DA[0], schreibe: () => {} }))).toContain("Zweiten Abschnitt für Früh anlegen");
    const ohne = renderToStaticMarkup(h(ZweiterAbschnittPflege, { m: { dienstarten: DA }, da: DA[0], schreibe: null }));
    expect(ohne).not.toMatch(/<button|<input/);
    const geteilt = { ...DA[0], zweiterAbschnitt: { start: "16:00", ende: "20:00" } };
    const html = renderToStaticMarkup(h(ZweiterAbschnittPflege, { m: { dienstarten: [geteilt] }, da: geteilt, schreibe: () => {} }));
    expect(html).toContain("Zweiten Abschnitt von Früh bearbeiten");
    expect(html).toContain("Zweiten Abschnitt von Früh entfernen");
  });
  it("Server: Leitung und Planung speichern; Schichtverantwortung, Beschäftigte, Betriebsrat nicht; falsche Form abgewiesen", () => {
    const setze = (mm) => { mm.dienstarten = mm.dienstarten.map((d) => ({ ...d, start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "16:00", ende: "20:00" } })); };
    expect(wirkt(gesamt, setze, (m) => !!m.dienstarten[0].zweiterAbschnitt)).toEqual({ LT: true, PL: true, SV: false, MA: false, BR: false });
    expect(schreibeAls(gesamt(), "LT", (mm) => { mm.dienstarten = mm.dienstarten.map((d) => ({ ...d, zweiterAbschnitt: { start: "07:00", ende: "08:00" } })); }, { liste: LISTE }).verweigert).toMatch(/Lücke/);
    expect(schreibeAls(gesamt(), "LT", setze, { liste: GEPLANT }).verweigert, "Registry „geplant“ (Kopie)").toBeTruthy();
    expect(ergebnisM(schreibeAls(gesamt(), "LT", setze)), "echte Registry wirkt").not.toBeNull();
  });
});

describe("Funktionsdienst: Bereiche und Einteilung", () => {
  const BER = [{ id: "fb1", name: "OP", soll: { F: 1 } }];
  it("Einteilung setzen und aufheben (rein)", () => {
    expect(funktionsEinteilungSetzen({}, "a1", TAG, "fb1")).toEqual({ [`a1|${TAG}`]: "fb1" });
    expect(funktionsEinteilungSetzen({ [`a1|${TAG}`]: "fb1", x: "y" }, "a1", TAG, "")).toEqual({ x: "y" });
  });
  it("Masken: Einteilung je Person im Dienst, Pflege der Bereiche; ohne Schreibweg kein Feld", () => {
    const m = { ...MODULE_AN, funktionsbereiche: BER, dienstarten: [{ id: "F", name: "Früh" }], qualifikationen: [{ id: "q1", name: "OTA" }] };
    const ein = renderToStaticMarkup(h(FunktionsEinteilung, { m, datum: TAG, personenImDienst: [{ id: "a1", vorname: "Ada", nachname: "Muster" }], schreibe: () => {} }));
    expect(ein).toContain(`aria-label="Funktionsbereich für Ada Muster am ${TAG}"`);
    expect(ein).toContain(">OP</option>");
    const pf = renderToStaticMarkup(h(FunktionsbereichePflege, { m, schreibe: () => {} }));
    for (const t of ["Name des Funktionsbereichs", "Soll von OP im Dienst Früh", "Verlangte Qualifikationen für OP", "Funktionsbereich OP entfernen", "Funktionsbereich hinzufügen", "Funktionsbereiche übernehmen"]) expect(pf, t).toContain(t);
    expect(renderToStaticMarkup(h(FunktionsbereichePflege, { m, schreibe: null }))).not.toMatch(/<button|<input/);
    expect(renderToStaticMarkup(h(FunktionsEinteilung, { m, datum: TAG, personenImDienst: [{ id: "a1" }], schreibe: null }))).not.toMatch(/<select/);
  });
  it("Server: Bereiche nur Leitung; Einteilung Leitung und Planung; andere nicht", () => {
    expect(wirkt(gesamt, (mm) => { mm.funktionsbereiche = BER; }, (m) => (m.funktionsbereiche || []).length === 1)).toEqual({ LT: true, PL: false, SV: false, MA: false, BR: false });
    const mitB = () => gesamt({ funktionsbereiche: BER });
    expect(wirkt(mitB, (mm) => { mm.funktionsPlan = { [`a1|${TAG}`]: "fb1" }; }, (m) => !!m.funktionsPlan && m.funktionsPlan[`a1|${TAG}`] === "fb1"))
      .toEqual({ LT: true, PL: true, SV: false, MA: false, BR: false });
    expect(schreibeAls(mitB(), "PL", (mm) => { mm.funktionsPlan = { [`a1|${TAG}`]: "gibtsnicht" }; }, { liste: LISTE }).verweigert).toMatch(/unbekannt/);
  });
  it("Waisenschutz: ein Bereich mit Einteilungen lässt sich nicht entfernen; mit Einteilung zusammen schon; Grund ohne Person", () => {
    const belegt = () => gesamt({ funktionsbereiche: BER, funktionsPlan: { [`a1|${TAG}`]: "fb1" } });
    const r = schreibeAls(belegt(), "LT", (mm) => { mm.funktionsbereiche = []; }, { liste: LISTE });
    expect(r.verweigert).toMatch(/Funktionsbereich OP: Es sind noch Personen eingeteilt/);
    expect(r.verweigert).not.toMatch(/a1|NV/);
    expect(ergebnisM(schreibeAls(belegt(), "LT", (mm) => { mm.funktionsbereiche = []; mm.funktionsPlan = {}; }, { liste: LISTE }))).not.toBeNull();
    expect(ergebnisM(schreibeAls(gesamt({ funktionsbereiche: BER }), "LT", (mm) => { mm.funktionsbereiche = []; }, { liste: LISTE }))).not.toBeNull();
  });
  it("Waisenschutz rein und Ausnahme: Option waisen=false (nur Ausnahmeweg des Moduls) lässt die Löschung des Sachfelds wie bisher zu", () => {
    const alt = { funktionsbereiche: BER, funktionsPlan: { [`a1|${TAG}`]: "fb1" } };
    expect(funktionsZusammen({ funktionsbereiche: [], funktionsPlan: alt.funktionsPlan }, alt).grund).toMatch(/eingeteilt/);
    expect(funktionsZusammen({ funktionsbereiche: [] }, alt).grund, "Plan fehlt: gespeicherter zählt").toMatch(/eingeteilt/);
    expect(funktionsZusammen({ funktionsbereiche: [], funktionsPlan: alt.funktionsPlan }, alt, { waisen: false })).toEqual({});
    const weg = MODULWEGE_WP19.find((w) => w.modul === "funktionsdienst");
    const ktx = { umfang: "voll", darfOrgEdit: true, liste: LISTE };
    const altM = { ...MODULE_AN, ...alt };
    const neuM = { ...altM, funktionsbereiche: [] };
    expect(weg.zusammen(altM, neuM, ktx).grund).toMatch(/eingeteilt/);
    const ausnahme = { modul: "funktionsdienst", art: "loeschung", eintraege: { funktionsbereiche: ["fb1"] } };
    expect(weg.zusammen(altM, neuM, { ...ktx, ausnahme }).grund).toBeUndefined();
    expect(weg.zusammen(altM, neuM, { ...ktx, ausnahme: { ...ausnahme, modul: "rotation" } }).grund, "Ausnahme eines anderen Moduls zählt nicht").toMatch(/eingeteilt/);
    /* Review #723 C: nur die Löschung hebt den Waisenschutz auf — eine Berichtigung oder eine Angabe ohne Einträge nicht. */
    expect(weg.zusammen(altM, neuM, { ...ktx, ausnahme: { ...ausnahme, art: "berichtigung" } }).grund, "Berichtigung entfernt keinen Bereich").toMatch(/eingeteilt/);
    expect(weg.zusammen(altM, neuM, { ...ktx, ausnahme: { modul: "funktionsdienst", art: "loeschung" } }).grund, "Löschung ohne Einträge zählt nicht").toMatch(/eingeteilt/);
  });
});

describe("Bereitschaftsdienst: Stufen und Dienste", () => {
  const STUFEN = [{ id: "st1", name: "Stufe A", art: "bereitschaft", faktor: 0.5, quelle: "Tarif X 2026" }];
  const F = { person: "a1", stufe: "st1", beginn: "20:00", ende: "06:00", inanspruchnahmen: [{ von: "23:00", bis: "23:30" }] };
  it("Eintrag aus dem Formular prüft wie der Server; entfernen löscht genau den Schlüssel", () => {
    const m = { bereitschaftStufen: STUFEN, bereitschaft: {} };
    expect(bereitschaftEintragen(m, F, TAG).bereitschaft[`a1|${TAG}`]).toEqual({ stufe: "st1", beginn: "20:00", ende: "06:00", inanspruchnahmen: [{ von: "23:00", bis: "23:30" }] });
    expect(bereitschaftEintragen(m, { ...F, person: "" }, TAG).grund).toMatch(/Person/);
    expect(bereitschaftEintragen(m, { ...F, stufe: "x" }, TAG).grund).toMatch(/Stufe unbekannt/);
    expect(bereitschaftEintragen(m, { ...F, inanspruchnahmen: [{ von: "10:00", bis: "11:00" }] }, TAG).grund).toMatch(/außerhalb/);
    expect(bereitschaftEintragen(m, { ...F, inanspruchnahmen: [] }, TAG).bereitschaft[`a1|${TAG}`].inanspruchnahmen).toBeUndefined();
    expect(bereitschaftEntfernen({ bereitschaft: { a: 1, b: 2 } }, "a")).toEqual({ b: 2 });
  });
  it("Masken: Eintragen braucht Stufen; Stufenpflege zeigt Art, Faktor, Quelle; gebundene Stufe gesperrt", () => {
    const m = { ...MODULE_AN, bereitschaftStufen: STUFEN, personen: [{ id: "a1", vorname: "Ada", nachname: "Muster" }] };
    expect(renderToStaticMarkup(h(BereitschaftEintragen, { m: { ...m, bereitschaftStufen: [] }, datum: TAG, schreibe: () => {} }))).toContain("Zuerst Bereitschaftsstufen anlegen");
    const ein = renderToStaticMarkup(h(BereitschaftEintragen, { m, datum: TAG, schreibe: () => {} }));
    for (const t of ["Person", "Stufe A (Bereitschaftsdienst)", "Beginn", "Ende", "Inanspruchnahme hinzufügen", "Bereitschaft eintragen"]) expect(ein, t).toContain(t);
    const st = renderToStaticMarkup(h(BereitschaftStufenPflege, { m, heute: "2026-11-30", schreibe: () => {} }));
    for (const t of ["Name der Stufe", "Art von Stufe A", "Faktor von Stufe A (0 bis 1, leer = ungeklärt)", "Quelle von Stufe A", "Stufe hinzufügen"]) expect(st, t).toContain(t);
    expect(st).not.toContain("sind gesperrt");
    const gebunden = renderToStaticMarkup(h(BereitschaftStufenPflege, { m: { ...m, bereitschaft: { "a1|2026-11-01": { stufe: "st1", beginn: "20:00", ende: "06:00" } } }, heute: "2026-11-30", schreibe: () => {} }));
    expect(gebunden).toContain("sind gesperrt");
    expect((gebunden.match(/disabled=""/g) || []).length).toBeGreaterThanOrEqual(2);
    for (const C of [BereitschaftEintragen, BereitschaftStufenPflege]) expect(renderToStaticMarkup(h(C, { m, datum: TAG, heute: TAG, schreibe: null }))).not.toMatch(/<button|<input/);
  });
  it("Server: Stufen nur Leitung; Dienste Leitung und Planung; andere nicht; Stufe mit Diensten nicht entfernbar", () => {
    expect(wirkt(gesamt, (mm) => { mm.bereitschaftStufen = STUFEN; }, (m) => (m.bereitschaftStufen || []).length === 1)).toEqual({ LT: true, PL: false, SV: false, MA: false, BR: false });
    const mitS = () => gesamt({ bereitschaftStufen: STUFEN });
    const eintrag = bereitschaftEintragen({ bereitschaftStufen: STUFEN }, F, TAG).bereitschaft;
    expect(wirkt(mitS, (mm) => { mm.bereitschaft = eintrag; }, (m) => !!m.bereitschaft && !!m.bereitschaft[`a1|${TAG}`])).toEqual({ LT: true, PL: true, SV: false, MA: false, BR: false });
    expect(schreibeAls(gesamt({ bereitschaftStufen: STUFEN, bereitschaft: eintrag }), "LT", (mm) => { mm.bereitschaftStufen = []; }, { liste: LISTE }).verweigert).toMatch(/Stufe unbekannt/);
  });
});

describe("Pflegequalifikation: Niveaus", () => {
  const QUALS = [{ id: "q1", name: "Pflegefachkraft", fachkraft: true }, { id: "q2", name: "Betreuungskraft § 43b SGB XI", fachkraft: false }];
  it("Maske: Gruppe, Versorgung, Qualifikationen; ohne Schreibweg kein Feld", () => {
    const m = { ...MODULE_AN, qualifikationen: QUALS, pflegeNiveaus: [{ id: "n1", name: "Fach", gruppe: "fachkraft", versorgung: null, qualifikationen: ["q1"] }] };
    const html = renderToStaticMarkup(h(PflegeNiveausPflege, { m, schreibe: () => {} }));
    for (const t of ["Name des Niveaus", "Gruppe von Fach", "Versorgungsform von Fach", "Qualifikationen in Fach", "Pflegefachkraft (Fachkraft)", "Niveau hinzufügen", "Niveaus übernehmen"]) expect(html, t).toContain(t);
    expect(renderToStaticMarkup(h(PflegeNiveausPflege, { m, schreibe: null }))).not.toMatch(/<button|<input/);
  });
  it("Server: nur Leitung; Betreuungsqualifikation außerhalb der Gruppe Betreuung abgewiesen (Q2 a)", () => {
    const g = () => gesamt({ qualifikationen: QUALS });
    const ok = [{ id: "n1", name: "Fach", gruppe: "fachkraft", versorgung: null, qualifikationen: ["q1"] }, { id: "n2", name: "Betreuung", gruppe: "betreuung", versorgung: null, qualifikationen: ["q2"] }];
    expect(wirkt(g, (mm) => { mm.pflegeNiveaus = ok; }, (m) => (m.pflegeNiveaus || []).length === 2)).toEqual({ LT: true, PL: false, SV: false, MA: false, BR: false });
    expect(schreibeAls(g(), "LT", (mm) => { mm.pflegeNiveaus = [{ id: "n3", name: "Hilfe", gruppe: "sonstige", versorgung: null, qualifikationen: ["q2"] }]; }, { liste: LISTE }).verweigert).toMatch(/Betreuungsqualifikation/);
  });
});

describe("Rotation: Einträge", () => {
  const m0 = { einheiten: [{ id: "e1", name: "Station 1" }], personen: [{ id: "a1", vorname: "Ada", nachname: "Muster" }], rotationen: {} };
  it("Eintrag aus dem Formular prüft wie der Server (Einsatz braucht Ende, Ziel ohne Ende mit Pflicht)", () => {
    const e = rotationEintragen(m0, { person: "a1", art: "einsatz", einheit: "e1", von: TAG, bis: TAG, pflicht: true });
    const [[k, v]] = Object.entries(e.rotationen);
    expect(k).toBe(`${v.id}|${TAG}`);
    expect(v).toMatchObject({ personId: "a1", art: "einsatz", einheitId: "e1", von: TAG, bis: TAG });
    expect(v.pflicht).toBeUndefined();
    expect(rotationEintragen(m0, { person: "a1", art: "einsatz", einheit: "e1", von: TAG, bis: "", pflicht: true }).grund).toMatch(/Ende/);
    expect(rotationEintragen(m0, { person: "a1", art: "einsatz", einheit: "x", von: TAG, bis: TAG, pflicht: true }).grund).toMatch(/Einheit unbekannt/);
    const z = Object.values(rotationEintragen(m0, { person: "a1", art: "ziel", einheit: "e1", von: TAG, bis: TAG, pflicht: false }).rotationen)[0];
    expect(z).toMatchObject({ art: "ziel", pflicht: false });
    expect(z.bis).toBeUndefined();
    expect(rotationEintragen(m0, { person: "", art: "ziel", einheit: "e1", von: TAG, bis: "", pflicht: true }).grund).toMatch(/Person/);
  });
  it("Maske: Formular und Liste mit Entfernen; ohne Schreibweg kein Feld", () => {
    const e = rotationEintragen(m0, { person: "a1", art: "zugehoerigkeit", einheit: "e1", von: TAG, bis: "", pflicht: true }).rotationen;
    const html = renderToStaticMarkup(h(RotationPflege, { m: { ...m0, rotationen: e }, heute: TAG, schreibe: () => {} }));
    for (const t of ["Person", "Art", "Einheit", "Rotation eintragen", `Rotation entfernen: Ada Muster: Wechsel der Zugehörigkeit Station 1 ab ${TAG}`]) expect(html, t).toContain(t);
    expect(renderToStaticMarkup(h(RotationPflege, { m: m0, heute: TAG, schreibe: null }))).not.toMatch(/<button|<input/);
  });
  it("Server: nur Leitung; unbekannte Person abgewiesen", () => {
    const rot = (pid) => (mm) => { mm.rotationen = { [`r1|${TAG}`]: { id: "r1", personId: pid, art: "zugehoerigkeit", einheitId: "e1", von: TAG } }; };
    expect(wirkt(gesamt, rot("a1"), (m) => Object.keys(m.rotationen || {}).length === 1)).toEqual({ LT: true, PL: false, SV: false, MA: false, BR: false });
    expect(schreibeAls(gesamt(), "LT", rot("zz"), { liste: LISTE }).verweigert).toMatch(/Person gehört nicht/);
    expect(schreibeAls(gesamt(), "LT", rot("a1"), { liste: GEPLANT }).verweigert, "Registry „geplant“ (Kopie)").toBeTruthy();
    expect(ergebnisM(schreibeAls(gesamt(), "LT", rot("a1")))?.rotationen, "echte Registry wirkt").toBeTruthy();
  });
});
