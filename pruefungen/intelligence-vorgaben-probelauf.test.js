/* ==========================================================================
   WP-I4 — PLAN-PROBELAUF einer internen Vorgabe (Betreiberentscheidung 25.11., 1.5 C)

   „Was würde diese Vorgabe im Plan dieses Monats melden?“ — auch für Entwürfe, ohne zu aktivieren und ohne zu schreiben.
   Nur Zählwerte und Tage, keine Personen. Hinter CENTRIC_VORGABEN_PROBELAUF (Vorgabe AUS), nur org.edit, nie Demo.
   Aufruf: npx vitest run pruefungen/intelligence-vorgaben-probelauf.test.js
   ========================================================================== */
// zeit-ok: feste Monate und Tage, keine Uhr gelesen
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { umgebung, stab } from "./hilfen/auswertung-raum.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { vorgabeProbelauf, PROBELAUF_GRENZE } from "../server/lib/vorgaben-probelauf.mjs";
import { vorgabenProbelaufAn } from "../server/lib/schalter.mjs";

const YM = "2026-12";
const V = (extra = {}) => ({ id: "keine-nf", name: "Kein Früh nach Nacht", regelart: "musterregel", parameter: { art: "verbotenFolge", von: ["N"], dann: ["F"] },
  geltung: { art: "betrieb" }, staerke: "muss", prioritaet: 1, status: "entwurf", grundlage: { art: "hausregel" }, bezug: "monat", ...extra });
function betrieb(vorgaben, n = 6) {
  const m = baueLeerenBetrieb({ name: "T", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" }).mandanten[0];
  m.personen = Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, vorname: "A", nachname: `Zuname${i + 1}`, eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: m.einheiten[0].id, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] }));
  m.vorgaben = vorgaben;
  m.abweichungen = { "p1|2026-12-01": "N", "p1|2026-12-02": "F", "p2|2026-12-07": "N", "p2|2026-12-08": "F", "p3|2026-12-09": "F" };
  return m;
}

describe("Probelauf: Zählwerte auf dem Plan, wie er ist", () => {
  it("Entwurf: zählt die betroffenen Einteilungen und Tage, ohne Personen; der Bestand bleibt unberührt", () => {
    const m = betrieb([V()]);
    const vorher = JSON.stringify(m);
    const r = vorgabeProbelauf(m, "keine-nf", YM);
    expect(r).toMatchObject({ ok: true, ym: YM, vorgabeId: "keine-nf", wirktImPlan: true, geprueft: 5, offen: 0, vollstaendig: true });
    expect(r.mitBefund).toBeGreaterThanOrEqual(2);
    expect(r.tage).toEqual(expect.arrayContaining(["2026-12-02", "2026-12-08"]));
    expect(JSON.stringify(r)).not.toMatch(/p[1-6]\b|Zuname/);
    expect(JSON.stringify(m)).toBe(vorher);
  });
  it("andere aktive Vorgaben zählen nicht mit: nur die gewählte", () => {
    const andere = V({ id: "andere", status: "aktiv", parameter: { art: "verbotenFolge", von: ["F"], dann: ["F"] } });
    const leer = V({ id: "nie", parameter: { art: "verbotenFolge", von: ["S"], dann: ["N"] } });
    const r = vorgabeProbelauf(betrieb([andere, leer]), "nie", YM);
    expect(r).toMatchObject({ ok: true, mitBefund: 0, tage: [] });
  });
  it("Regelart ohne Wirkung im Plan und Stärke Wunsch: ehrlich „wirkt nicht“, keine Zahlen", () => {
    const paar = V({ id: "paar", regelart: "paarregel", parameter: { wenn: "a", dann: "b" } });
    const wunsch = V({ id: "w", staerke: "wunsch" });
    for (const id of ["paar", "w"]) {
      const r = vorgabeProbelauf(betrieb([paar, wunsch]), id, YM);
      expect(r).toMatchObject({ ok: true, wirktImPlan: false, geprueft: 0 });
      expect(r.mitBefund).toBeUndefined();
    }
  });
  it("unbekannt, ungültig, falscher Monat, zu groß: Kennung statt Ergebnis", () => {
    expect(vorgabeProbelauf(betrieb([V()]), "fehlt", YM)).toEqual({ ok: false, grund: "vorgabe-unbekannt" });
    expect(vorgabeProbelauf(betrieb([V({ parameter: {} })]), "keine-nf", YM)).toEqual({ ok: false, grund: "vorgabe-ungueltig" });
    expect(vorgabeProbelauf(betrieb([V()]), "keine-nf", "2026-13")).toEqual({ ok: false, grund: "monat-ungueltig" });
    const gross = betrieb([V()], Math.floor(PROBELAUF_GRENZE.personenTage / 31) + 1);
    expect(vorgabeProbelauf(gross, "keine-nf", YM)).toEqual({ ok: false, grund: "aufwand" });
  });
});

describe("Schalter CENTRIC_VORGABEN_PROBELAUF", () => {
  afterEach(() => { delete process.env.CENTRIC_VORGABEN_PROBELAUF; });
  it("nur genau true", () => {
    for (const [w, an] of [[undefined, false], ["", false], ["1", false], ["TRUE", false], ["true", true]]) {
      if (w === undefined) delete process.env.CENTRIC_VORGABEN_PROBELAUF; else process.env.CENTRIC_VORGABEN_PROBELAUF = w;
      expect(vorgabenProbelaufAn(), String(w)).toBe(an);
    }
  });
});

describe("Weg POST /api/vorgaben-probelauf (echter Handler)", () => {
  let U, r;
  beforeAll(async () => {
    U = await umgebung();
    const g = baueLeerenBetrieb({ name: "T", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" });
    const m = betrieb([V()]);
    g.mandanten[0] = { ...m, id: "m1", status: "aktiv", personen: [...m.personen, ...stab(m.einheiten[0].id)] };
    r = await U.raum("wpi4-probe", g);
  }, 180000);
  afterAll(async () => { delete process.env.CENTRIC_VORGABEN_PROBELAUF; await U?.aufraeumen(); });
  const rufe = (wer, rumpf = { id: "keine-nf", ym: YM }) => U.post("vorgaben-probelauf", rumpf, r.t[wer]);

  it("Schalter aus: den Weg gibt es nicht", async () => {
    delete process.env.CENTRIC_VORGABEN_PROBELAUF;
    const a = await rufe("LT");
    expect(a.status).toBe(404);
    expect(a.geprueft).toBeUndefined();
  });
  it("Leitung bekommt Zählwerte; es wird nichts geschrieben", async () => {
    process.env.CENTRIC_VORGABEN_PROBELAUF = "true";
    const vorher = await U.abdruck(r.name);
    const a = await rufe("LT");
    expect(a).toMatchObject({ status: 200, ok: true, wirktImPlan: true, geprueft: 5 });
    expect(await U.abdruck(r.name)).toBe(vorher);
  });
  it("nur Leitung: Planung, Schichtverantwortung, Beschäftigte, Betriebsrat und Demo werden abgewiesen; ohne Sitzung 401", async () => {
    process.env.CENTRIC_VORGABEN_PROBELAUF = "true";
    for (const wer of ["PL", "SV", "MA", "BR", "DLT"]) {
      const a = await rufe(wer);
      expect(a.status, wer).toBe(403);
      expect(a.geprueft, wer).toBeUndefined();
    }
    expect((await U.post("vorgaben-probelauf", { id: "keine-nf", ym: YM })).status).toBe(401);
  });
  it("fremdes Feld im Rumpf (etwa ein anderer Betrieb) und unbekannte Vorgabe: Absage mit Kennung", async () => {
    process.env.CENTRIC_VORGABEN_PROBELAUF = "true";
    expect(await rufe("LT", { id: "keine-nf", ym: YM, betrieb: 1 })).toMatchObject({ status: 422, code: "anfrage-ungueltig" });
    expect(await rufe("LT", { id: "fehlt", ym: YM })).toMatchObject({ status: 404, code: "vorgabe-unbekannt" });
  });
});
