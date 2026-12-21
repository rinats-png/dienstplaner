/* ==========================================================================
   W192 = F8 (Betreiberentscheidung 2026-12-05 11:00, verbindliche Fassung): Grenze der internen Vorgaben ehrlich benennen und
   sichtbar melden — Option (a)+(c), keine Erhöhung auf 200.

   - Text: „Bis zu 50 gleichzeitig wirksame interne Vorgaben; erweiterter Umfang auf Anfrage.“ (Verwaltung, E-21, Doku).
   - Enterprise: Aktivierungsgrenze 50 (= Wirkgrenze im Plan); gespeicherte Vorgaben über 50 bleiben, nichts wird gelöscht.
   - Über der Grenze: Warnung, eindeutige Liste der nicht bewerteten Vorgaben (dieselbe Reihenfolge wie die Wirkung: Priorität,
     dann Kennung), keine Darstellung als vollständig geprüft, keine automatische Einteilung unter einer ungeprüften Muss-Vorgabe.
   - Unter 50: Ein Rechenbudget, das die Bewertung abbricht, bleibt sichtbar (Hinweis an der Einteilung; Text der Verwaltung).
   Nur synthetische Daten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { VORGABEN_GRENZE_TEXT, VORGABEN_STUFENGRENZE, VORGABEN_WIRKUNG_GRENZE, vorgabenGrenze, vorgabenZusammen, aktiveVorgaben } from "../server/lib/vorgaben.mjs";
import { vorgabenUeberGrenze, vorgabenBefunde } from "../server/lib/vorgabenwirkung.mjs";
import { InterneVorgaben } from "../src/ansichten/vorgaben.jsx";
import { FEST, zufall, betriebe } from "./engine-golden.fixture.mjs";
import { vorgabeWirksamFuerGrenze, vorgabenWirksamAnzahl } from "../server/lib/vorgabenwirkung.mjs";
import { vorgabenPruefstandMonat } from "../server/lib/engine/einsatz.mjs";
import { branchenbestand, schreibeAls } from "./hilfen/branchenbetrieb.mjs";

const lies = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const TEXT = "Bis zu 50 gleichzeitig wirksame interne Vorgaben; erweiterter Umfang auf Anfrage.";
const DA = [{ id: "F", name: "Frühdienst", kurz: "F", start: "06:00", ende: "14:00" }, { id: "N", name: "Nachtdienst", kurz: "N", start: "22:00", ende: "06:00" }];
const V = (id, extra = {}) => ({ id, name: `Vorgabe ${id}`, regelart: "musterregel", parameter: { art: "verbotenFolge", von: ["N"], dann: ["F"] },
  geltung: { art: "betrieb" }, bezug: "monat", staerke: "soll", prioritaet: 1, grundlage: { art: "hausregel" }, status: "aktiv", ...extra });
const viele = (n, extra = {}) => Array.from({ length: n }, (_, i) => V(`a${String(i).padStart(2, "0")}`, extra));

describe("W192 F8: Text und Grenze", () => {
  it("der verbindliche Text, einmal im Code, in E-21 und in der F8-Doku", () => {
    expect(VORGABEN_GRENZE_TEXT).toBe(TEXT);
    expect(lies("../docs/intelligence/CENTRIC-INTELLIGENCE.md")).toContain(TEXT);
    expect(lies("../docs/acc45/F8-VORGABENGRENZE.md")).toContain(TEXT);
  });
  it("Enterprise: 50 wie die Wirkgrenze (keine Erhöhung auf 200); Basis 5 und Business 25 unverändert", () => {
    expect(VORGABEN_WIRKUNG_GRENZE.aktive).toBe(50);
    expect(VORGABEN_STUFENGRENZE).toEqual({ basis: 5, pro: 25, enterprise: 50, corporate: 50, individual: 50 });
    expect(vorgabenGrenze("enterprise")).toBe(VORGABEN_WIRKUNG_GRENZE.aktive);
  });
  it("die 51. aktive Vorgabe wird in Enterprise abgewiesen; gespeicherte 55 bleiben (nichts gelöscht), Deaktivieren geht", () => {
    const k = { darfOrgEdit: true, person: "l1", tarif: "enterprise", jetzt: "2026-11-10T08:00:00.000Z" };
    expect(vorgabenZusammen({}, { vorgaben: viele(50) }, k).grund).toBeUndefined();
    expect(vorgabenZusammen({}, { vorgaben: viele(51) }, k).grund).toMatch(/höchstens 50/);
    const alt = { vorgaben: viele(55) };
    const r = vorgabenZusammen(alt, { vorgaben: JSON.parse(JSON.stringify(alt.vorgaben)) }, k);
    expect(r.grund).toBeUndefined();
    expect(aktiveVorgaben(r.mandant.vorgaben)).toHaveLength(55);
    expect(vorgabenZusammen(alt, { vorgaben: alt.vorgaben.map((v, i) => (i === 0 ? { ...v, status: "inaktiv" } : v)) }, k).grund).toBeUndefined();
  });
});

describe("W192 F8: Liste der nicht bewerteten Vorgaben", () => {
  it("über 50: genau die Vorgaben ab Platz 51 (Priorität, dann Kennung); Wünsche und Inaktive zählen nicht", () => {
    const l = [...viele(50), V("z1", { prioritaet: 9, staerke: "muss" }), V("b0", { prioritaet: 2 }), V("w", { staerke: "wunsch", prioritaet: 0 }),
      V("i", { status: "inaktiv", prioritaet: 0 })];
    const u = vorgabenUeberGrenze({ dienstarten: DA, vorgaben: l });
    expect(u.grenze).toBe(50);
    expect(u.wirkend).toBe(52);
    expect(u.nichtBewertet.map((x) => x.id)).toEqual(["b0", "z1"]);
    expect(u.nichtBewertet[1]).toMatchObject({ id: "z1", name: "Vorgabe z1", staerke: "muss", prioritaet: 9 });
  });
  it("bis 50: leer", () => {
    expect(vorgabenUeberGrenze({ dienstarten: DA, vorgaben: viele(50) }).nichtBewertet).toEqual([]);
    expect(vorgabenUeberGrenze({ dienstarten: DA, vorgaben: undefined }).nichtBewertet).toEqual([]);
  });
  it("dieselbe Auswahl wie die Wirkung: die ungeprüfte Muss-Vorgabe der Liste macht die Automatik zur Achtung, der Mensch sieht einen Hinweis", () => {
    const l = [...viele(50), V("z1", { prioritaet: 9, staerke: "muss" })];
    const P = { id: "p" };
    const auto = vorgabenBefunde({ dienstarten: DA, vorgaben: l }, P, "2026-11-17", DA[0], { dienstAm: () => null, automatisch: true });
    const mensch = vorgabenBefunde({ dienstarten: DA, vorgaben: l }, P, "2026-11-17", DA[0], { dienstAm: () => null });
    expect(auto.find((b) => b.regel === "vorgabeOffen")).toMatchObject({ stufe: "achtung" });
    expect(mensch.find((b) => b.regel === "vorgabeOffen")).toMatchObject({ stufe: "hinweis" });
    expect(mensch.find((b) => b.regel === "vorgabeOffen").text).toMatch(/mehr als 50 aktive Vorgaben/);
  });
});

describe("W192 F8: Verwaltung", () => {
  const sitz = (vorgaben, tarif = "enterprise") => ({ rolle: "kunde", person: { id: "x1", rolle: "leitung" },
    mandant: { tarif, vorgaben, dienstarten: DA, einheiten: [{ id: "e1", name: "Station 1" }], personen: [] } });
  const AKT = { vorgabeSpeichern() {}, vorgabeStatus() {}, vorgabeLoeschen() {} };
  const render = (s) => renderToStaticMarkup(h(InterneVorgaben, { sitz: s, akt: AKT }));
  it("nennt den Text und „N von 50 wirksam“ auch für Enterprise (Nachbesserung: Enterprise zählt wirksame)", () => {
    const t = render(sitz(viele(3)));
    expect(t).toContain(TEXT);
    expect(t).toContain("3 von 50 wirksam");
    expect(render(sitz([], "basis"))).toContain(TEXT);
  });
  it("über 50: Warnung mit der Liste der nicht bewerteten Vorgaben, kein „vollständig geprüft“", () => {
    const t = render(sitz([...viele(50), V("z1", { prioritaet: 9, staerke: "muss", name: "Zwei freie Wochenenden" })]));
    expect(t).toContain('data-befund="vorgaben-ueber-grenze"');
    expect(t).toMatch(/Nicht bewertet[^<]*1/);
    expect(t).toContain("Zwei freie Wochenenden");
    expect(t).toMatch(/teilt.*nicht automatisch ein/);
    expect(t).not.toMatch(/(?<!nicht )vollständig geprüft/);
  });
  it("bis 50: keine Warnung; der Hinweis auf das Rechenbudget steht trotzdem", () => {
    const t = render(sitz(viele(50)));
    expect(t).not.toContain('data-befund="vorgaben-ueber-grenze"');
    expect(t).toMatch(/Rechenbudget/);
  });
});

describe("W192 F8: Monatskennzahl „Prüfung“", () => {
  it("über der Grenze steht dort „interne Vorgaben nicht vollständig geprüft“, nie nur „keine Verstöße“", () => {
    const q = lies("../src/komponenten/monatskopf.jsx");
    expect(q).toContain("vorgabenPruefstandMonat");   // Nachbesserung: Prüfstand mit Grenze und Rechenbudget (Block unten)
    expect(q).toContain("interne Vorgaben nicht vollständig geprüft");
  });
});

/* Planungsassistent (serverseitig, engine/planer.mjs mit vorgabenAutomatisch): Eine Muss-Vorgabe über der Grenze, die für alle gilt,
   lässt keine automatische Einteilung zu; dieselbe Muss-Vorgabe allein (bewertet) lässt sie zu. */
describe("W192 F8: keine automatische Einteilung unter einer ungeprüften Muss-Vorgabe", () => {
  let F, PL, B;
  beforeAll(async () => {
    vi.useFakeTimers({ now: new Date(FEST), toFake: ["Date"] });
    vi.spyOn(Math, "random").mockImplementation(zufall(20261205));
    F = await import("../src/lib/fachlogik.js");
    PL = await import("../server/lib/engine/planer.mjs");
    B = betriebe(F);
  }, 120000);
  afterAll(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
  const add = (t, n) => { const x = new Date(`${t}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const mitLuecken = (vorgaben) => {
    const m = structuredClone(B.find(([n]) => n.startsWith("demo3"))[1]);
    for (let t = "2026-12-01"; t <= "2026-12-31"; t = add(t, 1))
      for (const p of m.personen) if (F.personTag(m, p, t).dienstId === "N") m.abweichungen[`${p.id}|${t}`] = "-";
    m.vorgaben = vorgaben;
    return structuredClone(m);
  };
  const muss = (extra = {}) => V("zz", { staerke: "muss", parameter: { art: "verbotenFolge", von: ["N"], dann: ["F"] }, ...extra });
  it("Muss allein: der Planer teilt ein; Muss auf Platz 51: nichts gesetzt", () => {
    const allein = PL.planeVorschlag(mitLuecken([muss()]), "2026-12");
    expect(allein.status).toBe("ok");
    expect(allein.gesetzt.length).toBeGreaterThan(0);
    const l = [...viele(50, { prioritaet: 1 }), muss({ prioritaet: 9 })];
    expect(vorgabenUeberGrenze(mitLuecken(l)).nichtBewertet.map((x) => x.id)).toEqual(["zz"]);
    const ueber = PL.planeVorschlag(mitLuecken(l), "2026-12");
    expect(ueber.gesetzt).toEqual([]);
  }, 600000);
});

/* ==========================================================================
   Nachbesserung nach Opus-Freigabe (05.12.2026):
   1. Zählung: Die Annahmegrenze in Enterprise zählt dasselbe wie die Wirkgrenze — gleichzeitig wirksame Vorgaben (aktiv, kein Wunsch,
      Regelart rechnet im Plan). Wünsche und Vorgaben, die nur im Testlauf rechnen, zählen dort nicht. Basis 5 und Business 25 zählen
      weiter alle aktiven (E-21 „aktive Vorgaben“; unverändert, nicht gelockert). Ohne Zählfunktion zählt der Server alle aktiven (fail closed).
   2. Monatskachel: Sie warnt auch, wenn unter 50 das Rechenbudget die vollständige Bewertung der Vorgaben im Monat verhindert.
   ========================================================================== */
describe("W192 Nachbesserung 1: Annahmegrenze zählt wirksame Vorgaben", () => {
  const k = (tarif = "enterprise", mit = true) => ({ darfOrgEdit: true, person: "l1", tarif, jetzt: "2026-11-10T08:00:00.000Z", ...(mit ? { wirksam: vorgabeWirksamFuerGrenze } : {}) });
  const wunsch = (n) => Array.from({ length: n }, (_, i) => V(`w${i}`, { staerke: "wunsch" }));
  const nurTest = (n) => Array.from({ length: n }, (_, i) => V(`t${i}`, { regelart: "grenzregel", parameter: { groesse: "Überstunden", hoechstens: 10 } }));
  it("zählt wie die Wirkgrenze: aktiv, kein Wunsch, Planwirkung", () => {
    expect(vorgabeWirksamFuerGrenze(V("a"))).toBe(true);
    expect(vorgabeWirksamFuerGrenze(V("a", { staerke: "wunsch" }))).toBe(false);
    expect(vorgabeWirksamFuerGrenze(V("a", { status: "inaktiv" }))).toBe(false);
    expect(vorgabeWirksamFuerGrenze(nurTest(1)[0])).toBe(false);
    expect(vorgabenWirksamAnzahl([...viele(3), ...wunsch(2), ...nurTest(2)])).toBe(3);
    expect(vorgabenWirksamAnzahl(undefined)).toBe(0);
  });
  it("Enterprise: 50 wirksame plus Wünsche und Testlauf-Vorgaben werden angenommen; die 51. wirksame nicht", () => {
    expect(vorgabenZusammen({}, { vorgaben: [...viele(50), ...wunsch(3), ...nurTest(2)] }, k()).grund).toBeUndefined();
    expect(vorgabenZusammen({}, { vorgaben: [...viele(51), ...wunsch(1)] }, k()).grund).toMatch(/höchstens 50 gleichzeitig wirksame/);
  });
  it("ohne Zählfunktion zählt der Server alle aktiven (fail closed)", () => {
    expect(vorgabenZusammen({}, { vorgaben: [...viele(50), ...wunsch(1)] }, k("enterprise", false)).grund).toMatch(/höchstens 50/);
  });
  it("Basis und Business unverändert: ein aktiver Wunsch bzw. eine Testlauf-Vorgabe zählt weiter mit", () => {
    expect(vorgabenZusammen({}, { vorgaben: [...viele(5), ...wunsch(1)] }, k("basis")).grund).toMatch(/höchstens 5 aktive/);
    expect(vorgabenZusammen({}, { vorgaben: [...viele(25), ...nurTest(1)] }, k("pro")).grund).toMatch(/höchstens 25 aktive/);
  });
  it("Schreibweg (rechte.mjs) übergibt die Zählfunktion: in Enterprise geht ein Wunsch über 50 durch, eine weitere wirksame nicht", () => {
    const g = branchenbestand(); g.mandanten[0].tarif = "enterprise";
    g.mandanten[0].vorgaben = viele(50).map((v) => ({ ...v, version: 1, aktiviertAm: "2026-11-01T08:00:00.000Z", aktiviertVon: "l1" }));
    const mitWunsch = schreibeAls(g, "LT", (m) => { m.vorgaben = [...m.vorgaben, V("w0", { staerke: "wunsch" })]; });
    expect(mitWunsch.verweigert).toBeUndefined();
    expect(aktiveVorgaben(mitWunsch.mandanten[0].vorgaben)).toHaveLength(51);
    const mehr = schreibeAls(g, "LT", (m) => { m.vorgaben = [...m.vorgaben, V("zz")]; });
    expect(mehr.verweigert).toMatch(/höchstens 50 gleichzeitig wirksame/);
  });
  it("Verwaltung (Enterprise): zählt wirksame — „50 von 50 wirksam“ mit zwei Wünschen, ohne Warnung", () => {
    const sitzE = (vorgaben) => ({ rolle: "kunde", person: { id: "x1", rolle: "leitung" },
      mandant: { tarif: "enterprise", vorgaben, dienstarten: DA, einheiten: [{ id: "e1", name: "Station 1" }], personen: [] } });
    const t = renderToStaticMarkup(h(InterneVorgaben, { sitz: sitzE([...viele(50), ...wunsch(2)]), akt: { vorgabeSpeichern() {}, vorgabeStatus() {}, vorgabeLoeschen() {} } }));
    expect(t).toContain("50 von 50 wirksam");
    expect(t).not.toContain('data-befund="vorgaben-ueber-grenze"');
  });
});

describe("W192 Nachbesserung 2: Monatskachel warnt auch bei aufgebrauchtem Rechenbudget unter 50", () => {
  const P1 = { id: "p1", vorname: "A", nachname: "B", status: "aktiv" };
  const tage = ["2026-11-16", "2026-11-17", "2026-11-18"];
  const betrieb = (vorgaben) => ({ dienstarten: DA, vorgaben, personen: [P1], einheiten: [], abweichungen: {}, abwesenheiten: [] });
  const dienstAm = () => "F";
  it("ohne Vorgaben oder mit reichendem Budget: vollständig", () => {
    expect(vorgabenPruefstandMonat(betrieb([]), tage, { dienstAm })).toMatchObject({ vollstaendig: true, budgetAus: false, nichtBewertet: 0 });
    expect(vorgabenPruefstandMonat(betrieb(viele(3)), tage, { dienstAm })).toMatchObject({ vollstaendig: true, budgetAus: false });
  });
  it("unter 50, Budget zu klein: nicht vollständig, Grund Rechenbudget", () => {
    expect(vorgabenPruefstandMonat(betrieb(viele(3)), tage, { dienstAm, aufwand: 1 })).toMatchObject({ vollstaendig: false, budgetAus: true, nichtBewertet: 0 });
  });
  it("über 50: nicht vollständig, Zahl der nicht bewerteten", () => {
    expect(vorgabenPruefstandMonat(betrieb(viele(52)), tage, { dienstAm })).toMatchObject({ vollstaendig: false, nichtBewertet: 2 });
  });
  it("die Kachel nutzt den Prüfstand (Grenze und Budget) und nennt den Grund", () => {
    const q = lies("../src/komponenten/monatskopf.jsx");
    expect(q).toContain("vorgabenPruefstandMonat(");
    expect(q).toContain("Rechenbudget");
    expect(q).toContain("interne Vorgaben nicht vollständig geprüft");
  });
});
