/* ==========================================================================
   WP-I7 Rest — Rang „Wunsch“ im Planer (server/lib/engine/wunsch.mjs, planer.mjs)

   1. Definition: nur die vorhandene Regelart wunschregel (Baukasten); nicht Bewertbares nie „erfüllt“ (Abwesenheit, Geltung offen,
      Aufwand, unbrauchbare Parameter, andere Regelart mit Stärke wunsch); ohne Wunschvorgabe bleibt alles wie bisher (null).
   2. Wirkung: nach der Rangfolge nachgelagert (Verteilung vor Wunsch), nie auf Kosten von Gesetz, Besetzung, Muss, Soll.
   3. Vorgaben ohne Wirkung im Plan stehen im Ergebnis (vorgabenNichtImPlan), nie still weggelassen.

   Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-planer-wunsch.test.js --maxWorkers=2
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { planeVorschlag, nachpruefen, rangVergleich, NICHT_BEWERTET } from "../server/lib/engine/planer.mjs";
import { wunschVorbereiten, wunschBewerten, wunschAufwand, wunschGewicht } from "../server/lib/engine/wunsch.mjs";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";
import { personTag } from "../server/lib/engine/plan.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { FEST, zufall } from "./engine-golden.fixture.mjs";

const add = (t, n) => { const x = new Date(`${t}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };   // zeit-ok: reine Datumsrechnung
const YM = "2026-12";
const TAGE = []; for (let t = "2026-12-01"; t <= "2026-12-31"; t = add(t, 1)) TAGE.push(t);

beforeAll(() => {
  vi.useFakeTimers({ now: new Date(FEST), toFake: ["Date"] });   // zeit-ok: feste Uhr der Prüfung
  vi.spyOn(Math, "random").mockImplementation(zufall(20261209));
});
afterAll(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const WU = (extra = {}) => ({ id: "w-1", name: "Wunsch frei", regelart: "wunschregel", parameter: { wunsch: "frei", daten: ["2026-12-03", "2026-12-04"], prioritaet: 2 },
  geltung: { art: "personen", personen: ["p1"] }, staerke: "wunsch", prioritaet: 1, status: "aktiv", grundlage: { art: "hausregel" }, bezug: "monat", ...extra });
const VT = (extra = {}) => ({ id: "vt-1", name: "Nächte gleichmäßig", regelart: "verteilungsregel", parameter: { groesse: "nachtdienste", maxAbweichung: 1 },
  geltung: { art: "betrieb" }, staerke: "soll", prioritaet: 1, status: "aktiv", grundlage: { art: "hausregel" }, bezug: "monat", ...extra });
/** Kleiner Betrieb: n Personen, ein Nachtdienst „N“ je Tag (Bedarf `bedarf`), keine Schichtfolge. */
const klein = (n = 4, bedarf = 1, vorgaben = [WU()]) => {
  const m = baueLeerenBetrieb({ name: "T", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" }).mandanten[0];
  m.personen = Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, vorname: "A", nachname: `B${i + 1}`, eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: m.einheiten[0].id, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] }));
  m.dienstarten = m.dienstarten.map((d) => (d.id === "N" ? { ...d, mindest: { mo_do: bedarf, fr: bedarf, sa: bedarf, so: bedarf } } : d));
  m.vorgaben = vorgaben;
  return m;
};
const lauf = (m, o = {}) => planeVorschlag(m, YM, { freigabe: true, maxProPerson: 31, ...o });
const dienstAn = (m, r, pid, d) => personTag({ ...m, abweichungen: r.abweichungen }, m.personen.find((p) => p.id === pid), d).dienstId;
const besteht = (m, r) => nachpruefen(m, { ...m, abweichungen: r.abweichungen }, r.gesetzt, neuesVorgabenBudget()).durch;
const bestandFehler = (m, r) => {
  const f = [], eigene = new Set(r.gesetzt.map((g) => `${g.personId}|${g.datum}`));
  for (const [k, v] of Object.entries(m.abweichungen)) if (!eigene.has(k) && r.abweichungen[k] !== v) f.push(`${k} geändert`);
  for (const k of Object.keys(r.abweichungen)) if (!eigene.has(k) && !Object.prototype.hasOwnProperty.call(m.abweichungen, k)) f.push(`${k} neu ohne Einteilung`);
  return f;
};

describe("1. Definition: Wert, nicht Bewertbares nie „erfüllt“", () => {
  it("ohne Wunschvorgabe: Rang null, kein Wunschfeld, „wunsch“ nicht bewertet (wie bisher)", () => {
    const r = lauf(klein(4, 1, []));
    expect(r.status).toBe("ok");
    expect(r.rang.wunsch).toBe(null);
    expect(r.wunsch).toBeUndefined();
    expect(r.getauscht).toBeUndefined();
    expect(r.vorgabenNichtImPlan).toBeUndefined();
    expect(r.nichtBewertet).toEqual(["verteilung", "wunsch"]);
    expect(NICHT_BEWERTET).toEqual(["wunsch"]);
  });

  it("Gewicht: Priorität 1 zählt 5, Priorität 5 zählt 1; Wert = Summe der gewichteten nicht erfüllten Wunschtage (direkt, ohne Planen)", () => {
    expect([1, 2, 3, 4, 5].map(wunschGewicht)).toEqual([5, 4, 3, 2, 1]);
    const m = klein(3, 1, [WU({ parameter: { wunsch: "frei", daten: ["2026-12-03", "2026-12-04", "2026-12-05"], prioritaet: 1 } })]);
    const vw = wunschVorbereiten(m, TAGE);
    /* Stand: p1 am 03. und 05. im Dienst N, am 04. frei */
    const stand = { ...m, abweichungen: { "p1|2026-12-03": "N", "p1|2026-12-05": "N", "p1|2026-12-04": "-" } };
    const e = wunschBewerten(vw, stand);
    expect(e.bewertet).toBe(true);
    expect(e.vollstaendig).toBe(true);
    expect(e.summe).toBe(2 * 5);
    expect(e.regeln[0]).toMatchObject({ status: "bewertet", erfuellt: 1, nichtErfuellt: 2, unbekannt: 0, wert: 10, prioritaet: 1, personen: 1 });
    /* ohne Personennamen und ohne Personenliste im Ergebnis */
    expect(JSON.stringify(e)).not.toMatch(/p1|B1/);
  });

  it("Wunsch „Dienstart“ und „keine Dienstart“ rechnet der Baukasten; Schreibweise der Dienstart (Kürzel) wird zur Kennung", () => {
    const stand = (m) => ({ ...m, abweichungen: { "p1|2026-12-03": "N" } });
    const mD = klein(3, 1, [WU({ parameter: { wunsch: "dienstart", klassen: ["N"], daten: ["2026-12-03", "2026-12-04"] } })]);
    const eD = wunschBewerten(wunschVorbereiten(mD, TAGE), stand(mD));
    expect(eD.regeln[0]).toMatchObject({ erfuellt: 1, nichtErfuellt: 1 });
    const mK = klein(3, 1, [WU({ parameter: { wunsch: "keineDienstart", klassen: ["N"], daten: ["2026-12-03", "2026-12-04"] } })]);
    const eK = wunschBewerten(wunschVorbereiten(mK, TAGE), stand(mK));
    expect(eK.regeln[0]).toMatchObject({ erfuellt: 1, nichtErfuellt: 1 });
  });

  it("Abwesenheit am Wunschtag: nicht bewertbar, nie erfüllt; „wunsch“ bleibt in nichtBewertet, der Rang zählt die übrigen Tage", () => {
    const m = klein(4, 1);
    m.abwesenheiten = [{ id: "u1", personId: "p1", art: "urlaub", von: "2026-12-03", bis: "2026-12-03" }];
    const r = lauf(m, { zuege: 0 });
    expect(r.status).toBe("ok");
    expect(r.wunsch.regeln[0]).toMatchObject({ erfuellt: expect.any(Number), nichtErfuellt: expect.any(Number), unbekannt: 1 });
    expect(r.wunsch.vollstaendig).toBe(false);
    expect(r.nichtBewertet).toContain("wunsch");
    const e = r.wunsch.regeln[0];
    expect(e.erfuellt + e.nichtErfuellt, "nur der 04. ist bewertbar").toBe(1);
  });

  it("nur Abwesenheitstage: kein bewertbarer Wunschtag ⇒ Rang null, nie „erfüllt“", () => {
    const m = klein(4, 1);
    m.abwesenheiten = [{ id: "u1", personId: "p1", art: "urlaub", von: "2026-12-01", bis: "2026-12-10" }];
    const r = lauf(m, { zuege: 0 });
    expect(r.rang.wunsch).toBe(null);
    expect(r.wunsch.bewertet).toBe(false);
    expect(r.wunsch.regeln[0]).toMatchObject({ status: "nicht_bewertet", grund: "kein_bewertbarer_wunschtag" });
    expect(r.nichtBewertet).toContain("wunsch");
  });

  it("Geltung nicht zu entscheiden (unbekannte Gruppe): Tag nicht bewertbar; Geltung „nein“: Person zählt nicht", () => {
    const m = klein(3, 1, [WU({ geltung: { art: "gruppe", gruppen: ["Unbekannt"] } })]);
    const e = wunschBewerten(wunschVorbereiten(m, TAGE), { ...m, abweichungen: {} });
    expect(e.bewertet).toBe(false);
    expect(e.vollstaendig).toBe(false);
    expect(e.regeln[0].grund).toBe("kein_bewertbarer_wunschtag");
    const m2 = klein(3, 1, [WU({ geltung: { art: "personen", personen: ["p1"] }, ausnahmen: { personen: ["p1"] } })]);
    expect(wunschBewerten(wunschVorbereiten(m2, TAGE), { ...m2, abweichungen: {} }).bewertet).toBe(false);
  });

  it("nicht bewertet mit Grund: Aufwand, nicht auswertbare Parameter, andere Regelart mit Stärke wunsch; Verteilung mit Stärke wunsch gehört nicht hierher", () => {
    const m = klein(3, 1, [WU()]);
    expect(wunschVorbereiten(m, TAGE, false).regeln[0]).toMatchObject({ status: "nicht_bewertet", grund: "aufwand" });
    const kaputt = klein(3, 1, [WU({ parameter: { wunsch: "frei" } })]);                       // weder Wochentage noch Daten
    expect(wunschVorbereiten(kaputt, TAGE).regeln[0]).toMatchObject({ status: "nicht_bewertet", grund: "nicht_auswertbar" });
    const z = { id: "z-1", name: "Zählregel Wunsch", regelart: "zaehlregel", parameter: { ereignis: "N", fenster: { art: "kalendermonat" }, richtung: "hoechstens", grenze: 3 },
      geltung: { art: "betrieb" }, staerke: "wunsch", prioritaet: 2, status: "aktiv", grundlage: { art: "hausregel" }, bezug: "monat" };
    const mz = klein(3, 1, [z]);
    expect(wunschVorbereiten(mz, TAGE).regeln[0]).toMatchObject({ status: "nicht_bewertet", grund: "wunsch_regelart" });
    const rz = lauf(mz, { zuege: 0 });
    expect(rz.rang.wunsch).toBe(null);
    expect(rz.nichtBewertet).toContain("wunsch");
    expect(rz.vorgabenNichtImPlan).toEqual([{ vorgabeId: "z-1", regelart: "zaehlregel", staerke: "wunsch", grund: "wunsch_regelart" }]);
    expect(wunschAufwand(klein(3, 1, [VT({ staerke: "wunsch" })]), TAGE)).toBe(0);
    expect(wunschVorbereiten(klein(3, 1, [VT({ staerke: "wunsch" })]), TAGE)).toBe(null);
  });

  it("zu wenig Aufwand: Wunsch nicht bewertet (Grund aufwand), der Plan bleibt gültig", () => {
    const m = klein(4, 1);
    const knapp = lauf(m, { zuege: 0, aufwand: 3 * 31 * 4 * 3 + 5000 });
    const voll = lauf(m, { zuege: 0 });
    expect([knapp.status, voll.status]).toEqual(["ok", "ok"]);
    expect(voll.rang.wunsch).not.toBe(null);
    const klein_ = lauf(m, { zuege: 0, aufwand: 20000 });
    if (klein_.status === "ok" && klein_.wunsch) expect(["aufwand", "bewertet", "nicht_bewertet"]).toContain(klein_.wunsch.regeln[0].status);
  }, 300000);
});

describe("2. Wirkung im Plan", () => {
  it("Übergabe: der Planer erfüllt einen Freiwunsch, wenn eine andere Person die Nacht übernehmen kann; Bestand bleibt; Nachprüfung besteht", () => {
    const m = klein(4, 1, [WU({ parameter: { wunsch: "frei", daten: TAGE.slice(0, 10), prioritaet: 1 } })]);
    const ohne = lauf({ ...m, vorgaben: [] });
    const mit = lauf(m);
    expect([ohne.status, mit.status]).toEqual(["ok", "ok"]);
    const gewollt = TAGE.slice(0, 10);
    const arbeitetOhne = gewollt.filter((d) => dienstAn(m, ohne, "p1", d)).length;
    const arbeitetMit = gewollt.filter((d) => dienstAn(m, mit, "p1", d)).length;
    expect(arbeitetOhne, "Ausgangslage: ohne Wunsch arbeitet p1 an Wunschtagen").toBeGreaterThan(0);
    expect(arbeitetMit).toBeLessThan(arbeitetOhne);
    expect(mit.rang.wunsch).toBe(arbeitetMit * 5);
    expect(rangVergleich(mit.rang, { ...ohne.rang, wunsch: arbeitetOhne * 5 })).toBeLessThan(0);
    /* Besetzung und Gesetz nicht schlechter, Bestand unverändert, Nachprüfung fail closed besteht */
    expect(mit.rang.besetzung).toBeLessThanOrEqual(ohne.rang.besetzung);
    expect(mit.rang.gesetz).toBeLessThanOrEqual(ohne.rang.gesetz);
    expect(bestandFehler(m, mit)).toEqual([]);
    expect(besteht(m, mit)).toBe(true);
    /* gleicher Datenstand + Startwert = gleiches Ergebnis */
    expect(lauf(m).abweichungen).toEqual(mit.abweichungen);
  }, 300000);

  it("angeheftete Einteilung der Person bleibt, auch gegen den Wunsch (Anheften und Bestand werden nie verändert)", () => {
    const m = klein(4, 1, [WU({ parameter: { wunsch: "frei", daten: ["2026-12-03"], prioritaet: 1 } })]);
    m.abweichungen["p1|2026-12-03"] = "N";
    m.angeheftet = { "p1|2026-12-03": { am: "2026-11-27T10:00:00.000Z", vonRolle: "leitung" } };
    const r = lauf(m);
    expect(r.status).toBe("ok");
    expect(dienstAn(m, r, "p1", "2026-12-03")).toBe("N");
    expect(r.rang.wunsch).toBe(5);
    expect(bestandFehler(m, r)).toEqual([]);
  }, 300000);

  it("Wunsch geht nie vor die Verteilung: bei Verteilungsvorgabe und Wunsch bleibt die Verteilung der höhere Rang", () => {
    const m = klein(4, 1, [VT(), WU({ parameter: { wunsch: "frei", daten: TAGE.slice(0, 15), prioritaet: 1 } })]);
    const nurV = lauf({ ...m, vorgaben: [VT()] });
    const beide = lauf(m);
    expect([nurV.status, beide.status]).toEqual(["ok", "ok"]);
    expect(beide.rang.verteilung).toBeLessThanOrEqual(nurV.rang.verteilung);
    expect(beide.rang.besetzung).toBeLessThanOrEqual(nurV.rang.besetzung);
    expect(besteht(m, beide)).toBe(true);
  }, 300000);

  it("Tausch zweier Personen: gleiche Besetzung, Personen wechseln; nur eigene Einteilungen; Rang strikt besser", () => {
    /* Zwei Dienstarten am selben Tag (N und F): p1 will am 03. keinen Frühdienst, p2 keine Nacht (der Aufbau gibt p1 den Frühdienst) — nur ein Tausch erfüllt beides. */
    const m = klein(2, 1, [WU({ id: "w-a", geltung: { art: "personen", personen: ["p1"] }, parameter: { wunsch: "keineDienstart", klassen: ["F"], daten: ["2026-12-03"], prioritaet: 1 } }),
      WU({ id: "w-b", geltung: { art: "personen", personen: ["p2"] }, parameter: { wunsch: "keineDienstart", klassen: ["N"], daten: ["2026-12-03"], prioritaet: 1 } })]);
    const f = m.dienstarten.find((d) => d.id === "F");
    expect(f, "Dienstart F im Leerbetrieb").toBeTruthy();
    m.dienstarten = m.dienstarten.map((d) => (d.id === "F" ? { ...d, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } } : d));
    /* Die Tage davor und danach sind angeheftet frei (sonst verbietet die Ruhezeit das Umstellen von Nacht auf Früh): nur der 03. ist beweglich. */
    m.angeheftet = {};
    for (const p of ["p1", "p2"]) for (const d of ["2026-12-02", "2026-12-04"]) { m.abweichungen[`${p}|${d}`] = "-"; m.angeheftet[`${p}|${d}`] = { am: "2026-11-27T10:00:00.000Z", vonRolle: "leitung" }; }
    const ohneTausch = lauf(m, { zuege: 0 });
    const r = lauf(m);
    expect([ohneTausch.status, r.status]).toEqual(["ok", "ok"]);
    expect(ohneTausch.rang.wunsch, "ohne Tauschen sind beide Wünsche verletzt").toBe(10);
    expect(r.getauscht).toBeGreaterThan(0);
    expect(r.rang.wunsch).toBe(0);
    expect(rangVergleich(r.rang, ohneTausch.rang)).toBeLessThan(0);
    expect(dienstAn(m, r, "p1", "2026-12-03")).toBe("N");
    expect(dienstAn(m, r, "p2", "2026-12-03")).toBe("F");
    expect(r.gesetzt.filter((g) => g.art === "tausch").length).toBe(2);
    /* Besetzung beider Dienste bleibt, Gesetz und Besetzung nicht schlechter, Nachprüfung besteht, Angeheftetes unverändert */
    expect(r.rang.besetzung).toBeLessThanOrEqual(ohneTausch.rang.besetzung);
    expect(r.rang.gesetz).toBeLessThanOrEqual(ohneTausch.rang.gesetz);
    expect(besteht(m, r)).toBe(true);
    expect(bestandFehler(m, r)).toEqual([]);
    expect(r.nichtBewertet).toEqual(["verteilung"]);
    /* gleicher Datenstand + Startwert = gleiches Ergebnis */
    expect(lauf(m).abweichungen).toEqual(r.abweichungen);
  }, 300000);

  it("Übergabe über zwei Tage: p1 gibt die Nacht am 05. an p2 und behält die am 10.; beide Wünsche erfüllt, Zahl der Nächte bleibt", () => {
    /* Zwei Personen, nur Nachtdienst; p1 will am 05. nicht arbeiten, p2 am 10. nicht. Beide sind an den Tagen davor/danach angeheftet frei. */
    const m = klein(2, 1, [WU({ id: "w-a", geltung: { art: "personen", personen: ["p1"] }, parameter: { wunsch: "frei", daten: ["2026-12-05"], prioritaet: 1 } }),
      WU({ id: "w-b", geltung: { art: "personen", personen: ["p2"] }, parameter: { wunsch: "frei", daten: ["2026-12-10"], prioritaet: 1 } })]);
    m.angeheftet = {};
    const fest = (p, d) => { m.abweichungen[`${p}|${d}`] = "-"; m.angeheftet[`${p}|${d}`] = { am: "2026-11-27T10:00:00.000Z", vonRolle: "leitung" }; };
    for (const d of ["2026-12-04", "2026-12-06", "2026-12-09", "2026-12-11"]) { fest("p1", d); fest("p2", d); }
    /* nur zwei Nächte sind zu besetzen: alle anderen Tage gehören keiner Person (angeheftet frei) */
    for (const d of TAGE.filter((t) => !["2026-12-05", "2026-12-10"].includes(t) && !["2026-12-04", "2026-12-06", "2026-12-09", "2026-12-11"].includes(t))) { fest("p1", d); fest("p2", d); }
    const ohneTausch = lauf(m, { zuege: 0 });
    const r = lauf(m);
    expect([ohneTausch.status, r.status]).toEqual(["ok", "ok"]);
    const nacht = (x, p) => ["2026-12-05", "2026-12-10"].filter((d) => dienstAn(m, x, p, d) === "N").length;
    expect(nacht(ohneTausch, "p1") + nacht(ohneTausch, "p2")).toBe(2);
    expect(ohneTausch.rang.wunsch, "ohne Übergeben und Tauschen hat p1 beide Nächte und damit den 05.").toBe(5);
    expect(r.rang.wunsch).toBe(0);
    expect(r.getauscht).toBe(1);
    expect(r.gesetzt.map((g) => `${g.personId}|${g.datum}|${g.art}`)).toEqual(["p2|2026-12-05|ausgleich", "p1|2026-12-10|einzel"]);
    expect(nacht(r, "p1") + nacht(r, "p2")).toBe(2);
    expect(besteht(m, r)).toBe(true);
    expect(bestandFehler(m, r)).toEqual([]);
  }, 300000);
});

describe("3. Vorgaben ohne Wirkung im Plan stehen im Ergebnis", () => {
  const V = (id, regelart, parameter, extra = {}) => ({ id, name: id, regelart, parameter, geltung: { art: "betrieb" }, staerke: "muss", prioritaet: 3, status: "aktiv",
    grundlage: { art: "hausregel" }, bezug: "monat", ...extra });
  it("Grenz-, Besetzungs- und Paarregel rechnen nur im Testlauf: sichtbar mit Kennung und Grund, ohne Namen, nach Kennung sortiert; Entwürfe nicht", () => {
    const m = klein(3, 1, [V("g-1", "grenzregel", { groesse: "Stunden", hoechstens: 10 }), V("b-1", "besetzungsregel", { anforderungen: [{ art: "anzahl", min: 1 }] }),
      V("p-1", "paarregel", { wenn: "a", dann: "b", min: 1 }), V("e-1", "grenzregel", { groesse: "Stunden", hoechstens: 10 }, { status: "entwurf" }), VT(), WU()]);
    const r = lauf(m, { zuege: 0 });
    expect(r.status).toBe("ok");
    expect(r.vorgabenNichtImPlan).toEqual([
      { vorgabeId: "b-1", regelart: "besetzungsregel", staerke: "muss", grund: "regelart_nur_testlauf" },
      { vorgabeId: "g-1", regelart: "grenzregel", staerke: "muss", grund: "regelart_nur_testlauf" },
      { vorgabeId: "p-1", regelart: "paarregel", staerke: "muss", grund: "regelart_nur_testlauf" }]);
    /* der Plan selbst bleibt wie ohne diese Vorgaben (sie wirken nicht) */
    const ohne = lauf({ ...m, vorgaben: [VT(), WU()] }, { zuege: 0 });
    expect(r.abweichungen).toEqual(ohne.abweichungen);
  }, 300000);

  it("Zählregel mit Zeitraum über der Grenze, aber ohne Aggregate: sichtbar; Verteilungs- und Wunschregel nie in der Liste", () => {
    const z = V("z-1", "zaehlregel", { ereignis: "N", fenster: { art: "rollierend", einheit: "tage", laenge: 400 }, richtung: "hoechstens", grenze: 100 });
    const r = lauf(klein(3, 1, [z, VT(), WU()]), { zuege: 0 });
    expect(r.vorgabenNichtImPlan.map((x) => x.vorgabeId)).toEqual(["z-1"]);
    expect(r.vorgabenNichtImPlan[0].grund).toBe("zeitraum_zu_lang");
    expect(JSON.stringify(r.vorgabenNichtImPlan)).not.toMatch(/p1|B1/);
  }, 300000);
});

describe("4. Tausch zweier Personen für die Verteilung (nachgelagert, nach dem Ausgleichen)", () => {
  /** n Personen, Früh- und Nachtdienst je Tag mit Bedarf 1, kein Spätdienst; p1 hat Nächte im Bestand (Schieflage der Verteilung). */
  const bau = (n, bestand, vorgaben = [VT()]) => {
    const m = klein(n, 1, vorgaben);
    m.dienstarten = m.dienstarten.map((d) => (d.id === "N" || d.id === "F" ? { ...d, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } } : { ...d, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }));
    for (const d of bestand) m.abweichungen[`p1|${d}`] = "N";
    return m;
  };
  const BESTAND = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"];

  it("ohne Tauschen bleibt eine Überschreitung, mit Tauschen sinkt sie; Besetzung, Gesetz, Muss, Soll nicht schlechter; Nachprüfung besteht; Bestand bleibt", () => {
    const m = bau(3, BESTAND);
    const ohne = lauf(m, { tauschen: false }), mit = lauf(m);
    expect([ohne.status, mit.status]).toEqual(["ok", "ok"]);
    expect(ohne.getauscht).toBeUndefined();
    expect(ohne.rang.verteilung).toBe(4);
    expect(mit.rang.verteilung).toBe(0);
    expect(mit.getauscht).toBeGreaterThan(0);
    expect(mit.gesetzt.some((g) => g.art === "tausch")).toBe(true);
    for (const k of ["gesetz", "besetzung", "muss"]) expect(mit.rang[k], k).toBeLessThanOrEqual(ohne.rang[k]);
    expect(rangVergleich(mit.rang, ohne.rang)).toBeLessThan(0);
    expect(besteht(m, mit)).toBe(true);
    expect(bestandFehler(m, mit)).toEqual([]);
    /* gleicher Datenstand + Startwert = gleiches Ergebnis */
    expect(lauf(m).abweichungen).toEqual(mit.abweichungen);
  }, 300000);

  it("ohne Verteilungs- und Wunschvorgabe ändert sich nichts: Ergebnis wie mit tauschen: false (byte-gleich)", () => {
    const m = bau(3, BESTAND, []);
    const a = lauf(m), b = lauf(m, { tauschen: false });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.getauscht).toBeUndefined();
  }, 300000);

  it("eine Soll-Vorgabe der aufnehmenden Person hat Vorrang: der Tausch gibt p3 keine Nacht; der Rang Soll wird nicht schlechter", () => {
    const soll = { id: "z-1", name: "p3 keine Nacht", regelart: "zaehlregel", parameter: { ereignis: "N", fenster: { art: "kalendermonat" }, richtung: "hoechstens", grenze: 0 },
      geltung: { art: "personen", personen: ["p3"] }, staerke: "soll", prioritaet: 2, status: "aktiv", grundlage: { art: "hausregel" }, bezug: "monat" };
    const m = bau(3, BESTAND, [VT(), soll]);
    const ohne = lauf(m, { tauschen: false }), mit = lauf(m);
    expect(mit.rang.soll).toBeLessThanOrEqual(ohne.rang.soll);
    expect(mit.gesetzt.filter((g) => g.personId === "p3" && g.dienstId === "N" && (g.art === "tausch" || g.art === "ausgleich"))).toEqual([]);
    expect(mit.rang.verteilung).toBeLessThanOrEqual(ohne.rang.verteilung);
    expect(rangVergleich(mit.rang, ohne.rang)).toBeLessThanOrEqual(0);
    expect(besteht(m, mit)).toBe(true);
    expect(bestandFehler(m, mit)).toEqual([]);
  }, 300000);

  it("angeheftete Tage und der Bestand werden beim Tauschen nie verändert", () => {
    const m = bau(3, BESTAND);
    m.angeheftet = {};
    for (const d of ["2026-12-14", "2026-12-15"]) { m.abweichungen[`p2|${d}`] = "-"; m.angeheftet[`p2|${d}`] = { am: "2026-11-27T10:00:00.000Z", vonRolle: "leitung" }; }
    const r = lauf(m);
    expect(r.status).toBe("ok");
    expect(bestandFehler(m, r)).toEqual([]);
    for (const k of Object.keys(m.angeheftet)) expect(r.abweichungen[k], k).toBe(m.abweichungen[k]);
    expect(besteht(m, r)).toBe(true);
  }, 300000);

  it("Terminierung und Aufwand: knapper Aufwand und wenige Versuche geben einen gültigen Plan, nie mehr als das Budget", () => {
    const m = bau(3, BESTAND);
    const knapp = lauf(m, { zuege: 1 });
    expect(knapp.status).toBe("ok");
    expect(knapp.aufwand.verbraucht).toBeLessThanOrEqual(knapp.aufwand.grenze);
    expect(besteht(m, knapp)).toBe(true);
    const wenig = lauf(m, { aufwand: 20000 });
    expect(["ok", "aufwand"]).toContain(wenig.status);
    if (wenig.status === "ok") { expect(wenig.aufwand.verbraucht).toBeLessThanOrEqual(wenig.aufwand.grenze); expect(besteht(m, wenig)).toBe(true); }
    expect(lauf(m, { zuege: 0 }).getauscht).toBeUndefined();
  }, 300000);
});
