/* ==========================================================================
   WP-I9 PR-A — VERBESSERN-MODUS: ÄNDERUNGSLISTE MIT GRUND (server/lib/engine/planer-verbessern.mjs)

   Akzeptanz (INTELLIGENCE-ENTWICKLUNGSPLAN.md, Block K, I9): Plan begutachten → Änderungsliste mit Grund;
   nichts geschrieben, nichts überschrieben (reine Rechnung, keine Route, keine Oberfläche).

   Geprüft (nur synthetische Daten; PLANER_AN / PLANER_AGGREGATE_AN seit 30.11.2026 AN):
   V1  Grün/Rot je Grund: Ruhezeit, Abwesenheit, Qualifikation (am Dienst), Nachtfolge; ohne Konflikt keine Änderung.
   V2  Strikter Rangvorteil nötig; „nicht bewertbar“ ist nie besser (Rangvergleich).
   V3  Unberührt: angeheftete Einträge (auch als Ersatz), Vergangenheit, abgeschlossener Monat, Schichtfolge.
   V4  Kein neuer Befund: Ersatz mit Folgebefund (Ruhezeit, Nachtfolge) verworfen; Qualifikation bleibt erfüllt.
   V5  Wechselwirkung zweier Änderungen (gemeinsam geprüft, spätere verworfen); gleicher Tag, gleicher Dienst.
   V6  Fail closed: Abgleich gegen den Bestand (ergebnis_passt_nicht), ungültige Eingaben, Aufwandsgrenze.
   V7  Datenschutz: Positivliste, Kennungsmuster, Personenkennungen nur in vonPersonId/nachPersonId, keine Namen/Prozent.
   V8  Rein: Determinismus, Eingabe eingefroren, Kalender (Monats-/Jahreswechsel, Schaltjahr, Zeitumstellung).

   Aufruf: npx vitest run pruefungen/intelligence-planer-verbessern.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { planVerbessern, verbesserungAbgleich, verbesserungNachrechnen, verbessernNeueBefunde, entfernenVorgaben, WARNUNG_GRENZE, verbessernRangVergleich, VERBESSERN_GRENZE, VERBESSERN_GRUENDE, VERBESSERN_RANGFOLGE, VERBESSERN_SCHLUESSEL,
  VERBESSERN_TYPEN } from "../server/lib/engine/planer-verbessern.mjs";
import { PLANER_AN, PLANER_GRENZE } from "../server/lib/engine/planer.mjs";
import { PLANBEFUND_GRENZE } from "../server/lib/engine/einsatz.mjs";
import { PLANER_AGGREGATE_AN, AGGREGAT_GRENZE } from "../server/lib/engine/planeraggregate.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { addDays } from "../server/lib/regelwerk.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";

vi.setConfig({ testTimeout: 180000 });
const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const deepFreeze = (o) => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const k of Object.getOwnPropertyNames(o)) deepFreeze(o[k]); } return o; };
const kopie = (x) => structuredClone(x);

beforeAll(() => { vi.useFakeTimers({ now: new Date("2026-11-20T10:00:00Z"), toFake: ["Date"] }); });
afterAll(() => { vi.useRealTimers(); });

const NACHNAMEN = ["Zylinderkopf", "Wasserwaage", "Leuchtturmgasse", "Kieselsteinweg", "Ahornblattweg", "Birkenrindeweg", "Fichtenzapfen", "Lindenblüte"];
const T0 = "2026-11-20T10:00:00.000Z";
/** Synthetischer Betrieb: n Personen (Kennung `tp-…`), Dienste F (06–14), S (14–22), N (22–06) ohne Bedarf; Testqualifikation „qt“. */
function betrieb(n = 5, { qual = () => false } = {}) {
  const m = baueLeerenBetrieb({ name: "Testbetrieb Verbessern", branche: "pflege", email: "test@example.org", land: "HE", raum: "r-test" }).mandanten[0];
  const e = m.einheiten[0].id;
  m.qualifikationen.push({ id: "qt", name: "Testqualifikation", kurz: "TQ", ebene: "betrieb", bezug: "person", gueltigMonate: null, nachweisPflicht: false, fachkraft: false });
  m.personen = Array.from({ length: n }, (_, i) => ({ id: `tp-${1000 + i}`, vorname: "Testvorname", nachname: NACHNAMEN[i % NACHNAMEN.length], geburtstag: "1980-05-05",
    eintritt: "2020-01-01", zugehoerigkeit: [{ einheitId: e, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: qual(i) ? ["qt"] : [] }));
  return m;
}
const setze = (m, i, d, da) => { m.abweichungen[`tp-${1000 + i}|${d}`] = da; };
/** Ruhezeitkonflikt: Person i hat S am Vortag und F am Tag d (8 h Ruhe, schwere „warn“; an der Zeitumstellung im März 7 h, „danger“). */
const ruhezeit = (m, i, d) => { setze(m, i, addDays(d, -1), "S"); setze(m, i, d, "F"); };
const urlaub = (m, i, von, bis = von) => { m.abwesenheiten = [...m.abwesenheiten, { id: `a-${i}-${von}`, personId: `tp-${1000 + i}`, art: "urlaub", von, bis }]; };
const anheften = (m, i, d) => { m.angeheftet = { ...(m.angeheftet || {}), [`tp-${1000 + i}|${d}`]: { am: T0, vonRolle: "leitung" } }; };
const lauf = (m, ym, heute, extra = {}) => planVerbessern(m, ym, { heute, ...extra });
const befundeAm = (m, d, heute) => mitTagesdatum(heute, () => pruefen(m, d, d).filter((b) => b.schwere !== "info").map((b) => `${b.art}|${b.ref}`));

/** Alle Schlüssel eines Werts (rekursiv). */
const schluessel = (x, s = new Set()) => { if (Array.isArray(x)) x.forEach((y) => schluessel(y, s)); else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) { s.add(k); schluessel(v, s); } return s; };
const ERLAUBT = new Set([...VERBESSERN_SCHLUESSEL.ergebnis, ...VERBESSERN_SCHLUESSEL.aenderung, ...VERBESSERN_SCHLUESSEL.wirkung, ...Object.values(VERBESSERN_SCHLUESSEL.zusatz).flat(), ...VERBESSERN_SCHLUESSEL.aufwand,
  ...VERBESSERN_SCHLUESSEL.planbefund, ...VERBESSERN_RANGFOLGE]);
const KENNUNG = /^[A-Za-z0-9_.-]{1,64}$/;
/** Datenschutz-Prüfung eines Ergebnisses: Positivliste, Werte nur Zahl/Wahrheitswert/Kennung/null, Personenkennungen nur in den zwei Feldern. */
function datenschutz(r, m) {
  expect([...schluessel(r)].filter((k) => !ERLAUBT.has(k)), "Schlüssel außerhalb der Positivliste").toEqual([]);
  const t = JSON.stringify(r);
  for (const p of m.personen) expect(t.includes(p.nachname), p.nachname).toBe(false);
  expect(t.includes("Testvorname")).toBe(false);
  expect(/\|\d{4}-\d{2}-\d{2}/.test(t), "kein Schlüssel Person|Tag").toBe(false);
  expect(/%|prozent|score|punkte|gesamtnote/i.test(t), "keine Prozent-/Punktwerte").toBe(false);
  const ids = new Set(m.personen.map((p) => p.id));
  const blatt = (x, pfad) => {
    if (Array.isArray(x)) { x.forEach((y, i) => blatt(y, `${pfad}[${i}]`)); return; }
    if (x && typeof x === "object") { for (const [k, v] of Object.entries(x)) blatt(v, `${pfad}.${k}`); return; }
    expect(x === null || typeof x === "number" || typeof x === "boolean" || (typeof x === "string" && KENNUNG.test(x)), `${pfad}: ${x}`).toBe(true);
    if (typeof x === "number") expect(Number.isFinite(x), pfad).toBe(true);
    if (typeof x === "string" && ids.has(x)) expect(/\.(vonPersonId|nachPersonId)$/.test(pfad), `Personenkennung nur in von/nach: ${pfad}`).toBe(true);
  };
  blatt(r, "ergebnis");
}

/* ------------------------------------------------------------------------ */
describe("Schalter und Grenzen unverändert", () => {
  it("PLANER_AN und PLANER_AGGREGATE_AN sind AN (Betreiberauftrag 30.11.2026); Grenzen = Planer (40 Mio, 1 Mio, 372 Tage); Ersetzen, Tauschen, Verschieben", () => {
    expect(PLANER_AN).toBe(true);
    expect(PLANER_AGGREGATE_AN).toBe(true);
    expect(PLANBEFUND_GRENZE).toBe(40000000);
    expect(VERBESSERN_GRENZE.planbefund).toBe(PLANBEFUND_GRENZE);
    expect(VERBESSERN_GRENZE.aufwand).toBe(PLANER_GRENZE.aufwand);
    expect(AGGREGAT_GRENZE.fensterTage).toBe(372);
    expect([...VERBESSERN_TYPEN]).toEqual(["ersetzen", "tauschen", "verschieben"]);
    expect([...VERBESSERN_RANGFOLGE]).toEqual(["gesetz", "qualifikation", "besetzung", "muss", "soll", "verteilung"]);
  });
});

describe("V1: Grün/Rot je Grund", () => {
  it("Ruhezeit: die Einteilung geht an eine andere Person; Grund ruhezeit; Wirkung strikt besser; Befund danach weg", () => {
    const m = betrieb();
    ruhezeit(m, 0, "2026-12-10");
    expect(befundeAm(m, "2026-12-10", "2026-12-01")).toContain("ruhezeit|tp-1000");
    const r = lauf(m, "2026-12", "2026-12-01");
    expect(r.ok).toBe(true);
    expect(r.aenderungen).toHaveLength(1);
    const a = r.aenderungen[0];
    expect(a).toMatchObject({ typ: "ersetzen", datum: "2026-12-10", dienstId: "F", vonPersonId: "tp-1000", grund: "ruhezeit" });
    expect(a.nachPersonId).not.toBe("tp-1000");
    expect(a.nachPersonId).toMatch(/^tp-100[1-4]$/);
    expect(verbessernRangVergleich(a.wirkung.nachher, a.wirkung.vorher)).toBeLessThan(0);
    expect(a.wirkung.vorher.gesetz).toBe(1);             // 8 h Ruhe: unter 11 h = Gesetz (A2), nicht aus der Schwere „warn“
    expect(a.wirkung.nachher.gesetz).toBe(0);
    expect(r).toMatchObject({ konflikte: 1, unveraendert: 0, mitgeloest: 0, ungeprueft: 0, angeheftet: 0 });
    expect(verbesserungAbgleich(m, "2026-12", r, { heute: "2026-12-01" })).toEqual({ ok: true });
    /* Angewandt (nur hier im Test, als Kopie): Befund weg, kein neuer. */
    const n = kopie(m);
    n.abweichungen[`${a.vonPersonId}|${a.datum}`] = "-"; n.abweichungen[`${a.nachPersonId}|${a.datum}`] = a.dienstId;
    expect(befundeAm(n, "2026-12-10", "2026-12-01").filter((x) => !x.startsWith("regelsatz"))).toEqual([]);
  });
  it("Rot: ohne Konflikt keine Änderung (leerer Plan, regelkonformer Plan)", () => {
    const m = betrieb();
    expect(lauf(m, "2026-12", "2026-12-01")).toMatchObject({ ok: true, aenderungen: [], konflikte: 0, unveraendert: 0 });
    setze(m, 0, "2026-12-09", "F"); setze(m, 0, "2026-12-10", "S");
    expect(lauf(m, "2026-12", "2026-12-01")).toMatchObject({ ok: true, aenderungen: [], konflikte: 0 });
  });
  it("Abwesenheit: Dienst trotz Urlaub geht an eine andere Person; Besetzung zählt danach mit", () => {
    const m = betrieb();
    m.dienstarten[0].mindest = { mo_do: 1, fr: 1, sa: 1, so: 1 };
    setze(m, 0, "2026-12-15", "F");
    urlaub(m, 0, "2026-12-15");
    for (let t = 1; t <= 31; t++) { const d = `2026-12-${String(t).padStart(2, "0")}`; if (d !== "2026-12-15") setze(m, 1, d, "F"); }
    const r = lauf(m, "2026-12", "2026-12-01");
    expect(r.ok).toBe(true);
    const a = r.aenderungen.find((x) => x.datum === "2026-12-15");
    expect(a).toMatchObject({ grund: "abwesend", vonPersonId: "tp-1000", dienstId: "F" });
    expect(a.wirkung.vorher.besetzung).toBeGreaterThan(a.wirkung.nachher.besetzung);
  });
  it("Qualifikation am Dienst: unqualifizierte Einteilung geht an eine qualifizierte Person", () => {
    const m = betrieb(5, { qual: (i) => i >= 3 });
    m.dienstarten[0].mindestQual = { qt: 1 };
    setze(m, 0, "2026-12-10", "F");
    const r = lauf(m, "2026-12", "2026-12-01");
    expect(r.ok).toBe(true);
    const a = r.aenderungen.find((x) => x.datum === "2026-12-10");
    expect(a).toMatchObject({ grund: "qualifikation", vonPersonId: "tp-1000" });
    expect(["tp-1003", "tp-1004"]).toContain(a.nachPersonId);
    /* Umgebung: an den übrigen Tagen fehlt die Qualifikation ebenso (niemand im Dienst); an diesem Tag ist sie danach da. */
    expect(a.wirkung.vorher.qualifikation - a.wirkung.nachher.qualifikation).toBe(1);
    expect(befundeAm(m, "2026-12-10", "2026-12-01")).toContain("qualifikation|F|qt");
  });
});

describe("V2: strikter Rangvorteil; nicht bewertbar ist nie besser", () => {
  it("kein Rangvorteil ⇒ keine Änderung: niemand bringt die fehlende Qualifikation", () => {
    const m = betrieb(5);
    m.dienstarten[0].mindestQual = { qt: 1 };
    setze(m, 0, "2026-12-10", "F");
    const r = lauf(m, "2026-12", "2026-12-01");
    expect(r).toMatchObject({ ok: true, aenderungen: [], konflikte: 1, unveraendert: 1 });
  });
  it("Rangvergleich: streng in der Rangfolge; null entscheidet nie und beendet den Vergleich", () => {
    const r = (x = {}) => ({ gesetz: 0, qualifikation: 0, besetzung: 0, muss: 0, soll: 0, verteilung: 0, ...x });
    expect(verbessernRangVergleich(r({ gesetz: 0, muss: 5 }), r({ gesetz: 1 }))).toBeLessThan(0);
    expect(verbessernRangVergleich(r({ qualifikation: 0, besetzung: 9 }), r({ qualifikation: 1 }))).toBeLessThan(0);
    expect(verbessernRangVergleich(r({ besetzung: 1 }), r({ besetzung: 1, muss: 2 }))).toBeLessThan(0);
    expect(verbessernRangVergleich(r(), r())).toBe(0);
    /* Verteilung besser, aber Soll nicht bewertet: kein Vorteil (was hinter null läge, zählt nicht). */
    expect(verbessernRangVergleich(r({ soll: null, verteilung: 0 }), r({ soll: 0, verteilung: 3 }))).toBe(0);
    expect(verbessernRangVergleich(r({ verteilung: null }), r({ verteilung: 2 }))).toBe(0);
    expect(verbessernRangVergleich(r({ soll: 1 }), r({ soll: 0 }))).toBeGreaterThan(0);
    /* Ein Vorteil vor der nicht bewerteten Stufe entscheidet. */
    expect(verbessernRangVergleich(r({ muss: 0, soll: null }), r({ muss: 1, soll: 0 }))).toBeLessThan(0);
  });
});

describe("V3: unberührt", () => {
  it("angeheftete Einteilung bleibt; angeheftete Ersatzperson wird nicht vorgeschlagen", () => {
    const m = betrieb();
    ruhezeit(m, 0, "2026-12-10");
    anheften(m, 0, "2026-12-10");
    expect(lauf(m, "2026-12", "2026-12-01")).toMatchObject({ ok: true, aenderungen: [], konflikte: 1, angeheftet: 1, unveraendert: 1 });
    const n = betrieb();
    ruhezeit(n, 0, "2026-12-10");
    for (const i of [1, 2, 3]) { setze(n, i, "2026-12-10", "-"); anheften(n, i, "2026-12-10"); }
    const r = lauf(n, "2026-12", "2026-12-01");
    expect(r.aenderungen.map((a) => a.nachPersonId)).toEqual(["tp-1004"]);
  });
  it("unlesbare Anheftungen: nichts (fail closed)", () => {
    const m = betrieb();
    ruhezeit(m, 0, "2026-12-10");
    m.angeheftet = { kaputt: true };
    expect(lauf(m, "2026-12", "2026-12-01")).toEqual({ ok: false, grund: "anheftungen_unlesbar" });
  });
  it("Vergangenheit: Tage vor heute nie; heute nie (begonnen/gestempelt möglich); morgen ja", () => {
    const m = betrieb();
    ruhezeit(m, 0, "2026-12-10");
    expect(lauf(m, "2026-12", "2026-12-11")).toMatchObject({ ok: true, aenderungen: [], konflikte: 0 });
    expect(lauf(m, "2026-12", "2026-12-10")).toMatchObject({ ok: true, aenderungen: [], konflikte: 0 });
    expect(lauf(m, "2026-12", "2026-12-09").aenderungen).toHaveLength(1);
    expect(lauf(m, "2026-12", "2027-01-05")).toMatchObject({ ok: true, aenderungen: [], konflikte: 0 });
  });
  it("abgeschlossener Monat: nichts; offener Abschluss-Eintrag: rechnet", () => {
    const m = betrieb();
    ruhezeit(m, 0, "2026-12-10");
    expect(lauf({ ...m, monatsabschluss: { "2026-12": { abgeschlossen: true, am: T0 } } }, "2026-12", "2026-12-01")).toEqual({ ok: false, grund: "monat_abgeschlossen" });
    expect(lauf({ ...m, monatsabschluss: { "2026-12": { abgeschlossen: false } } }, "2026-12", "2026-12-01").aenderungen).toHaveLength(1);
  });
  it("nur Einträge in abweichungen: andere Abweichungen, Abwesenheiten und Personen bleiben wörtlich", () => {
    const m = betrieb();
    ruhezeit(m, 0, "2026-12-10");
    setze(m, 2, "2026-12-03", "N");
    urlaub(m, 3, "2026-12-20", "2026-12-22");
    const vor = JSON.stringify(m);
    const r = lauf(m, "2026-12", "2026-12-01");
    expect(JSON.stringify(m)).toBe(vor);
    expect(r.aenderungen.every((a) => a.datum === "2026-12-10" && a.vonPersonId === "tp-1000")).toBe(true);
  });
});

describe("V4: kein neuer Befund, Qualifikation bleibt erfüllt", () => {
  it("Ersatz mit Folgebefund Ruhezeit (Spätdienst am Vortag) wird verworfen; die einzige saubere Person wird gewählt", () => {
    const m = betrieb(5);
    ruhezeit(m, 0, "2026-12-10");
    for (const i of [1, 2, 3]) setze(m, i, "2026-12-09", "S");
    const r = lauf(m, "2026-12", "2026-12-01");
    /* tp-1001 … 1003 haben selbst einen Ruhezeitkonflikt? Nein: S am 9., am 10. frei. Ersatz für F am 10. hätte 8 h Ruhe ⇒ verworfen. */
    expect(r.aenderungen.map((a) => [a.datum, a.nachPersonId])).toEqual([["2026-12-10", "tp-1004"]]);
    setze(m, 4, "2026-12-09", "S");
    expect(lauf(m, "2026-12", "2026-12-01")).toMatchObject({ ok: true, aenderungen: [], konflikte: 1, unveraendert: 1 });
  });
  it("Ersatz mit Folgebefund Nachtfolge (fünfte Nacht in Folge, Grenze 4) wird verworfen", () => {
    const m = betrieb(4);
    setze(m, 0, "2026-12-14", "N");
    urlaub(m, 0, "2026-12-14");
    for (const i of [1, 2]) for (const d of ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]) setze(m, i, d, "N");
    setze(m, 3, "2026-12-14", "F");      // tp-1003 hat am 14. schon Dienst
    const r = lauf(m, "2026-12", "2026-12-01");
    expect(r).toMatchObject({ ok: true, aenderungen: [], konflikte: 1, unveraendert: 1 });
    /* Eine Nacht weniger bei tp-1002: der Ersatz ist zulässig. */
    delete m.abweichungen["tp-1002|2026-12-10"];
    const r2 = lauf(m, "2026-12", "2026-12-01");
    expect(r2.aenderungen.map((a) => [a.grund, a.nachPersonId])).toEqual([["abwesend", "tp-1002"]]);
  });
  it("Qualifikation bleibt erfüllt: Ruhezeitkonflikt in einem Dienst mit Mindestqualifikation geht nur an eine qualifizierte Person", () => {
    const m = betrieb(5, { qual: (i) => i === 0 || i === 4 });
    m.dienstarten[0].mindestQual = { qt: 1 };
    ruhezeit(m, 0, "2026-12-10");
    const r = lauf(m, "2026-12", "2026-12-01");
    expect(r.aenderungen.map((a) => [a.grund, a.nachPersonId])).toEqual([["ruhezeit", "tp-1004"]]);
    expect(r.aenderungen[0].wirkung.nachher.qualifikation).toBe(r.aenderungen[0].wirkung.vorher.qualifikation);
    /* Abgleich: dieselbe Änderung an eine Person ohne Qualifikation (Nachprüfung der Person besteht) ⇒ neuer Befund am Dienst. */
    const ohneQual = { ...r, aenderungen: [{ ...r.aenderungen[0], nachPersonId: "tp-1002" }] };
    expect(verbesserungAbgleich(m, "2026-12", ohneQual, { heute: "2026-12-01" })).toMatchObject({ ok: false, pruefung: "neuer_befund" });
    m.personen[4].qualifikationen = [];
    expect(lauf(m, "2026-12", "2026-12-01")).toMatchObject({ aenderungen: [], unveraendert: 1 });
  });
  it("Alleindienst eines Dritten: Ersatz, der den Partner entfernt, wird nicht als besser gezählt", () => {
    const m = betrieb(4);
    m.personen[1].einschraenkungen = { keinAlleindienst: true };
    ruhezeit(m, 0, "2026-12-10");
    setze(m, 1, "2026-12-10", "F");
    /* Alle möglichen Ersatzpersonen dürfen auch nicht allein: tp-1001 bliebe ohne Partner, wenn der Ersatz keinAlleindienst hat. */
    m.personen[2].einschraenkungen = { keinAlleindienst: true };
    m.personen[3].einschraenkungen = { keinAlleindienst: true };
    const r = lauf(m, "2026-12", "2026-12-01");
    expect(r.aenderungen.filter((a) => a.vonPersonId === "tp-1000")).toEqual([]);
  });
});

describe("V5: Wechselwirkungen", () => {
  it("zwei Änderungen, eine Ersatzperson: die spätere würde mit der früheren eine Ruhezeit verletzen ⇒ verworfen", () => {
    const m = betrieb(3);
    setze(m, 0, "2026-12-10", "S"); urlaub(m, 0, "2026-12-10", "2026-12-11");
    setze(m, 1, "2026-12-11", "F"); urlaub(m, 1, "2026-12-10", "2026-12-11");
    /* tp-1002 ist die einzige freie Person an beiden Tagen. Einzeln wäre jede Änderung gut; zusammen: S am 10., F am 11. = 8 h. */
    const r = lauf(m, "2026-12", "2026-12-01");
    expect(r.aenderungen.map((a) => [a.datum, a.dienstId, a.nachPersonId])).toEqual([["2026-12-10", "S", "tp-1002"]]);
    expect(r).toMatchObject({ konflikte: 2, unveraendert: 1 });
    /* Beide zusammen sind keine gültige Liste (gemeinsame Prüfung im Abgleich). */
    const beide = { ...r, aenderungen: [...r.aenderungen, { ...r.aenderungen[0], datum: "2026-12-11", dienstId: "F", vonPersonId: "tp-1001", grund: "abwesend" }] };
    expect(verbesserungAbgleich(m, "2026-12", beide, { heute: "2026-12-01" })).toMatchObject({ ok: false, grund: "ergebnis_passt_nicht" });
  });
  it("gleicher Tag, gleicher Dienst, zwei Konflikte: verschiedene Ersatzpersonen, feste Reihenfolge", () => {
    const m = betrieb(6);
    ruhezeit(m, 0, "2026-12-10");
    ruhezeit(m, 1, "2026-12-10");
    const r = lauf(m, "2026-12", "2026-12-01");
    expect(r.aenderungen.map((a) => a.vonPersonId)).toEqual(["tp-1000", "tp-1001"]);
    const nach = r.aenderungen.map((a) => a.nachPersonId);
    expect(new Set(nach).size).toBe(2);
    for (const q of nach) expect(["tp-1002", "tp-1003", "tp-1004", "tp-1005"]).toContain(q);
    expect(verbesserungAbgleich(m, "2026-12", r, { heute: "2026-12-01" })).toEqual({ ok: true });
  });
  it("ein Konflikt löst einen anderen mit (Folge an zwei Tagen derselben Person): mitgelöst, keine zweite Änderung", () => {
    const m = betrieb(5);
    m.einstellungen.maxFolge = 2;
    for (const d of ["2026-12-08", "2026-12-09", "2026-12-10"]) setze(m, 0, d, "F");
    urlaub(m, 0, "2026-12-10");
    const r = lauf(m, "2026-12", "2026-12-01");
    expect(r.aenderungen.map((a) => [a.datum, a.grund])).toEqual([["2026-12-10", "abwesend"]]);
  });
});

describe("V6: fail closed", () => {
  const basis = () => { const m = betrieb(); ruhezeit(m, 0, "2026-12-10"); return m; };
  let M, R;
  beforeAll(() => { M = basis(); R = lauf(M, "2026-12", "2026-12-01"); });
  const mit = (f) => { const e = kopie(R); f(e); return verbesserungAbgleich(M, "2026-12", e, { heute: "2026-12-01" }); };
  it("Abgleich: eigenes Ergebnis passt; jede Verfälschung ⇒ ergebnis_passt_nicht bzw. Kennung", () => {
    expect(R.aenderungen).toHaveLength(1);
    expect(verbesserungAbgleich(M, "2026-12", R, { heute: "2026-12-01" })).toEqual({ ok: true });
    const fall = {
      vorwert: (e) => { e.aenderungen[0].dienstId = "S"; },
      vonUnbekannt: (e) => { e.aenderungen[0].vonPersonId = "tp-9999"; },
      nachBelegt: (e) => { e.aenderungen[0].nachPersonId = "tp-1000"; },
      dublette: (e) => { e.aenderungen.push(kopie(e.aenderungen[0])); },
      fremderSchluessel: (e) => { e.aenderungen[0].name = "x"; },
      fremdesFeld: (e) => { e.personen = 1; },
      grund: (e) => { e.aenderungen[0].grund = "gefuehl"; },
      typ: (e) => { e.aenderungen[0].typ = "tauschen"; },
      kennung: (e) => { e.aenderungen[0].nachPersonId = "Zylinderkopf Testvorname"; },
      wirkungOhneVorteil: (e) => { e.aenderungen[0].wirkung.nachher = { ...e.aenderungen[0].wirkung.vorher }; },
      wirkungForm: (e) => { e.aenderungen[0].wirkung.vorher.punkte = 3; },
      vergangen: (e) => { e.aenderungen[0].datum = "2026-11-30"; },
      andererMonat: (e) => { e.aenderungen[0].datum = "2027-01-10"; },
      ausloeser: (e) => { e.aenderungen[0].grund = "folge"; },
      nichtBewertet: (e) => { e.nichtBewertet = ["gesetz"]; },
      falscherMonat: (e) => { e.ym = "2026-11"; },
      startwertNegativ: (e) => { e.startwert = -1; },
      startwertBruch: (e) => { e.startwert = 1.5; },
      startwertFehlt: (e) => { delete e.startwert; },
      aufwandFremd: (e) => { e.aufwand.extra = 1; },
      aufwandTyp: (e) => { e.aufwand.verbraucht = "viel"; },
      planbefundFremd: (e) => { e.aufwand.planbefund.name = "x"; },
      nichtBewertetDoppelt: (e) => { e.nichtBewertet = ["wunsch", "wunsch", "ausgleichszeitraum"]; },
      ausgleichFehlt: (e) => { e.nichtBewertet = ["wunsch"]; },
      zaehlerTyp: (e) => { e.unveraendert = "0"; },
      heute: (e) => { e.aenderungen[0].datum = "2026-12-01"; },
      wirkungSchlechter: (e) => { e.aenderungen[0].wirkung.nachher = { ...e.aenderungen[0].wirkung.vorher, gesetz: 0, besetzung: e.aenderungen[0].wirkung.vorher.besetzung + 1 }; },
    };
    for (const [n, f] of Object.entries(fall)) expect(mit(f).ok, n).toBe(false);
    expect(mit(fall.vorwert)).toMatchObject({ grund: "ergebnis_passt_nicht", pruefung: "vorwert" });
    expect(mit(fall.ausloeser)).toMatchObject({ grund: "ergebnis_passt_nicht", pruefung: "ausloeser" });
    expect(mit(fall.dublette)).toMatchObject({ grund: "ergebnis_passt_nicht", pruefung: "dublette" });
    expect(mit(fall.vonUnbekannt)).toMatchObject({ pruefung: "bestand" });
    expect(mit(fall.kennung)).toMatchObject({ pruefung: "kennung" });
    expect(mit(fall.grund)).toMatchObject({ pruefung: "kennung" });
    for (const n of ["wirkungOhneVorteil", "wirkungSchlechter"]) expect(mit(fall[n]), n).toMatchObject({ pruefung: "wirkung" });
    for (const n of ["startwertNegativ", "startwertBruch", "startwertFehlt", "aufwandFremd", "aufwandTyp", "planbefundFremd", "nichtBewertetDoppelt", "ausgleichFehlt", "zaehlerTyp"])
      expect(mit(fall[n]), n).toMatchObject({ pruefung: "form" });
    expect(mit(fall.heute)).toMatchObject({ pruefung: "tag" });
    /* Nachperson inzwischen belegt bzw. angeheftet. */
    const belegt = kopie(M); belegt.abweichungen[`${R.aenderungen[0].nachPersonId}|2026-12-10`] = "S";
    expect(verbesserungAbgleich(belegt, "2026-12", R, { heute: "2026-12-01" })).toMatchObject({ ok: false, pruefung: "nachwert" });
    const geheftet = kopie(M); geheftet.angeheftet = { [`${R.aenderungen[0].nachPersonId}|2026-12-10`]: { am: T0, vonRolle: "leitung" } };
    expect(verbesserungAbgleich(geheftet, "2026-12", R, { heute: "2026-12-01" })).toMatchObject({ ok: false, pruefung: "angeheftet" });
    /* Später gerechnet (heute nach dem Tag der Änderung): Tag vor heute ⇒ nie. */
    expect(verbesserungAbgleich(M, "2026-12", R, { heute: "2026-12-11" })).toMatchObject({ ok: false, pruefung: "tag" });
    /* Ersatz mit eigenem Folgebefund (S am Vortag): nachpruefen bzw. neuer Befund. */
    const folge = kopie(M); folge.abweichungen[`${R.aenderungen[0].nachPersonId}|2026-12-09`] = "S";
    expect(verbesserungAbgleich(folge, "2026-12", R, { heute: "2026-12-01" })).toMatchObject({ ok: false, pruefung: "nachpruefung" });
  });
  it("ungültige Eingaben ⇒ ok:false, nie ein Wurf", () => {
    const m = basis();
    const H = { heute: "2026-12-01" };
    for (const [n, x] of [["null", null], ["string", "betrieb"], ["leer", {}], ["personen", { ...m, personen: "x" }], ["abweichungen", { ...m, abweichungen: [] }],
      ["sicht", { ...m, sichtEntwuerfe: { heute: "2026-12-01" } }], ["sichtIst", { ...m, sichtIstDaten: true }], ["person", { ...m, personen: [null] }]])
      expect(planVerbessern(/** @type {any} */ (x), "2026-12", H), n).toEqual({ ok: false, grund: "betrieb_ungueltig" });
    for (const ym of [null, "2026-13", "2026-1", "1999-12", 202612]) expect(planVerbessern(m, /** @type {any} */ (ym), H).grund, String(ym)).toBe("monat_ungueltig");
    for (const heute of [undefined, null, "2026-02-30", "2027-02-29", "heute", 20261201]) expect(planVerbessern(m, "2026-12", /** @type {any} */ ({ heute })).grund, String(heute)).toBe("heute_ungueltig");
    expect(planVerbessern(m, "2026-12", /** @type {any} */ (null)).grund).toBe("heute_ungueltig");
    for (const o of [{ startwert: -1 }, { startwert: 1.5 }, { aufwand: Infinity }, { aufwand: NaN }, { aufwand: PLANER_GRENZE.aufwand + 1 }, { planbefundAufwand: PLANBEFUND_GRENZE + 1 }, { vorgabenAufwand: -3 }])
      expect(planVerbessern(m, "2026-12", { ...H, ...o }).ok, JSON.stringify(o)).toBe(false);
    for (const e of [null, "x", [], { ok: false }, { ok: true, ym: "2026-12" }, { ok: true, ym: "2026-12", aenderungen: {}, nichtBewertet: [] }])
      expect(verbesserungAbgleich(m, "2026-12", e, H).ok, JSON.stringify(e)).toBe(false);
    /* Fehler in einer Prüfung (Getter wirft): ok:false statt Wurf. */
    const boes = { ...m, get einstellungen() { throw new Error("kaputt"); } };
    expect(planVerbessern(boes, "2026-12", H).ok).toBe(false);
    expect(verbesserungAbgleich(boes, "2026-12", R, H).ok).toBe(false);
  });
  it("Aufwandsgrenze: riesige Eingabe ⇒ aufwand; knappes Budget ⇒ übrige Konflikte ungeprüft, ausgeschöpft", () => {
    const gross = betrieb(1);
    gross.personen = Array.from({ length: Math.ceil(VERBESSERN_GRENZE.personenTage / 31) + 1 }, (_, i) => ({ ...gross.personen[0], id: `tp-${100000 + i}` }));
    expect(lauf(gross, "2026-12", "2026-12-01")).toEqual({ ok: false, grund: "aufwand" });
    const m = basis();
    expect(lauf(m, "2026-12", "2026-12-01", { aufwand: 100 })).toMatchObject({ ok: false, grund: "aufwand" });
    ruhezeit(m, 1, "2026-12-20");
    const voll = lauf(m, "2026-12", "2026-12-01");
    expect(voll.aenderungen).toHaveLength(2);
    /* Budget so, dass genau der erste Konflikt geprüft wird. */
    let knapp = null;
    for (let g = 1000; g <= voll.aufwand.verbraucht; g += 500) { const r = lauf(m, "2026-12", "2026-12-01", { aufwand: g }); if (r.ok && r.aenderungen.length === 1) { knapp = r; break; } }
    expect(knapp).not.toBeNull();
    expect(knapp.aufwand.ausgeschoepft).toBe(true);
    expect(knapp.ungeprueft).toBe(1);
    expect(knapp.aufwand.verbraucht).toBeLessThanOrEqual(knapp.aufwand.grenze);
    expect(verbesserungAbgleich(m, "2026-12", knapp, { heute: "2026-12-01" })).toEqual({ ok: true });
    /* Budget der Planbefunde zu klein: keine Änderung, ausgeschöpft. */
    const pb = lauf(m, "2026-12", "2026-12-01", { planbefundAufwand: 10 });
    expect(pb).toMatchObject({ ok: true, aenderungen: [] });
    expect(pb.aufwand.planbefund.ausgeschoepft).toBe(true);
  });
});

describe("V7: Datenschutz", () => {
  it("Positivliste, Kennungsmuster; Personenkennungen nur in vonPersonId/nachPersonId; keine Namen, keine Prozent", () => {
    const m = betrieb(6, { qual: (i) => i >= 4 });
    m.dienstarten[0].mindestQual = { qt: 1 };
    setze(m, 0, "2026-12-03", "F");
    ruhezeit(m, 1, "2026-12-10");
    setze(m, 2, "2026-12-15", "N"); urlaub(m, 2, "2026-12-15");
    const r = lauf(m, "2026-12", "2026-12-01");
    expect(r.aenderungen.length).toBeGreaterThanOrEqual(2);
    datenschutz(r, m);
    for (const a of r.aenderungen) { expect(VERBESSERN_GRUENDE).toContain(a.grund); expect(Object.keys(a).sort()).toEqual([...VERBESSERN_SCHLUESSEL.aenderung].sort()); }
    datenschutz(lauf(betrieb(), "2026-12", "2026-12-01"), m);
  });
  it("Personen mit Kennungen außerhalb des Musters werden nie vorgeschlagen (kein Freitext im Ergebnis)", () => {
    const m = betrieb(3);
    m.personen[0].id = "Zylinderkopf, Testvorname";
    m.abweichungen["Zylinderkopf, Testvorname|2026-12-09"] = "S"; m.abweichungen["Zylinderkopf, Testvorname|2026-12-10"] = "F";
    const r = lauf(m, "2026-12", "2026-12-01");
    expect(r).toMatchObject({ ok: true, aenderungen: [], unveraendert: 1 });
    datenschutz(r, m);
  });
});

describe("V8: rein und deterministisch, Kalender", () => {
  it("zwei Läufe identisch; Startwert wirkt nur auf Gleichstände (gültig in jedem Fall)", () => {
    const m = betrieb(6);
    ruhezeit(m, 0, "2026-12-10"); ruhezeit(m, 1, "2026-12-17");
    const a = lauf(m, "2026-12", "2026-12-01"), b = lauf(kopie(m), "2026-12", "2026-12-01");
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const nach = new Set();
    for (const s of [1, 2, 3, 7, 99]) {
      const r = lauf(m, "2026-12", "2026-12-01", { startwert: s });
      expect(r.startwert).toBe(s);
      expect(r.aenderungen).toHaveLength(2);
      expect(verbesserungAbgleich(m, "2026-12", r, { heute: "2026-12-01" })).toEqual({ ok: true });
      for (const x of r.aenderungen) nach.add(x.nachPersonId);
      expect(JSON.stringify(lauf(m, "2026-12", "2026-12-01", { startwert: s }))).toBe(JSON.stringify(r));
    }
    expect(nach.size).toBeGreaterThan(1);
  });
  it("Eingabe tief eingefroren: gleiches Ergebnis, nichts verändert", () => {
    const m = betrieb(5);
    ruhezeit(m, 0, "2026-12-10");
    setze(m, 2, "2026-12-15", "N"); urlaub(m, 2, "2026-12-15");
    const offen = lauf(kopie(m), "2026-12", "2026-12-01");
    const vor = JSON.stringify(m);
    const fest = deepFreeze(kopie(m));
    const r = lauf(fest, "2026-12", "2026-12-01", deepFreeze({ heute: "2026-12-01" }));
    expect(JSON.stringify(r)).toBe(JSON.stringify(offen));
    expect(JSON.stringify(fest)).toBe(vor);
    expect(verbesserungAbgleich(fest, "2026-12", deepFreeze(kopie(r)), { heute: "2026-12-01" })).toEqual({ ok: true });
  });
  it("Monats- und Jahreswechsel: Konflikt am 1. durch Spätdienst am Monatsletzten des Vormonats", () => {
    for (const [d, ym] of [["2027-01-01", "2027-01"], ["2026-12-01", "2026-12"]]) {
      const m = betrieb();
      ruhezeit(m, 0, d);
      const r = lauf(m, ym, addDays(d, -1));
      expect(r.aenderungen.map((a) => [a.datum, a.grund, a.vonPersonId]), d).toEqual([[d, "ruhezeit", "tp-1000"]]);
      /* Der Vortag im Vormonat bleibt unberührt (nur Tage des Monats ab heute). */
      expect(lauf(m, addDays(d, -1).slice(0, 7), addDays(d, -1)).aenderungen.filter((a) => a.datum === addDays(d, -1))).toEqual([]);
    }
  });
  it("Schaltjahr: Konflikt am 29.02.2028", () => {
    const m = betrieb();
    ruhezeit(m, 0, "2028-02-29");
    const r = lauf(m, "2028-02", "2028-02-01");
    expect(r.aenderungen.map((a) => a.datum)).toEqual(["2028-02-29"]);
    expect(verbesserungAbgleich(m, "2028-02", r, { heute: "2028-02-01" })).toEqual({ ok: true });
  });
  it("Zeitumstellung: Ende März 7 h Ruhe (Gesetz), Ende Oktober 9 h (ebenfalls Gesetz: unter 11 h) — beide ersetzt, Stufe im Rangvektor", () => {
    const mz = betrieb();
    ruhezeit(mz, 0, "2026-03-29");
    const rm = lauf(mz, "2026-03", "2026-03-01");
    expect(rm.aenderungen.map((a) => a.datum)).toEqual(["2026-03-29"]);
    expect(rm.aenderungen[0].wirkung.vorher.gesetz).toBe(1);
    const mo = betrieb();
    ruhezeit(mo, 0, "2026-10-25");
    const ro = lauf(mo, "2026-10", "2026-10-01");
    expect(ro.aenderungen.map((a) => a.datum)).toEqual(["2026-10-25"]);
    expect(ro.aenderungen[0].wirkung.vorher).toMatchObject({ gesetz: 1, muss: 0 });
  });
  it("Quelltext: keine Uhr, kein Zufall, nur relative Importe, kein node:/src/; planer.mjs bleibt die Quelle der Nachprüfung", () => {
    const c = lies("server/lib/engine/planer-verbessern.mjs").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    expect(c).not.toMatch(/Date\.now\(|new Date\(|Math\.random\(|performance\.now\(/);
    expect(c).not.toMatch(/from\s+["']node:/);
    expect(c).not.toMatch(/from\s+["'][^"']*src\//);
    for (const x of c.matchAll(/from\s+["']([^"']+)["']/g)) expect(x[1]).toMatch(/^\.\.?\/[^.]/);
    expect(c).toMatch(/import \{[^}]*\bnachpruefen\b[^}]*\} from "\.\/planer\.mjs"/);
    expect(c).toMatch(/import \{[^}]*\bersatzVorschlaege\b[^}]*\} from "\.\/einsatz\.mjs"/);
    expect(c).not.toMatch(/abweichungen\[[^\]]+\]\s*=(?!=)/);              // kein Schreiben in fremde Objekte
  });
});

/* ------------------------------------------------------------------------
   Nachbesserung Review #621 (A1–A3, B3–B7)
   ------------------------------------------------------------------------ */
/** Zählregel (Vorgabe des Betriebs, synthetisch). */
const Z = (id, ereignis, staerke, richtung, grenze, fenster = { art: "rollierend", laenge: 7, einheit: "tage" }) => ({ id, name: "Testregel", regelart: "zaehlregel",
  parameter: { ereignis, fenster, richtung, grenze }, geltung: { art: "betrieb" }, bezug: "monat", staerke, prioritaet: 1, grundlage: { art: "hausregel" }, status: "aktiv" });
const tageVon = (von, bis) => { const l = []; for (let d = von; d <= bis; d = addDays(d, 1)) l.push(d); return l; };
const wochentag = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();   // zeit-ok: fester Kalendertag, keine Uhr (0 = Sonntag)

describe("A1: Vorgaben der entfernten Person", () => {
  it("wirkende Muss-Vorgabe „mindestens“ ⇒ keine Änderung (fail closed); Soll ⇒ Soll nicht bewertet; Abgleich lehnt ab", () => {
    const m = betrieb();
    ruhezeit(m, 0, "2026-12-10");
    const r0 = lauf(m, "2026-12", "2026-12-01");
    expect(r0.aenderungen).toHaveLength(1);
    const muss = { ...m, vorgaben: [Z("v-min", "F", "muss", "mindestens", 0)] };
    expect(lauf(muss, "2026-12", "2026-12-01")).toMatchObject({ ok: true, aenderungen: [], konflikte: 1, unveraendert: 1 });
    expect(verbesserungAbgleich(muss, "2026-12", r0, { heute: "2026-12-01" })).toMatchObject({ ok: false, pruefung: "vorgabe" });
    /* Geltung nur für eine andere Person: wirkt nicht auf tp-1000. */
    const andere = { ...m, vorgaben: [{ ...Z("v-min", "F", "muss", "mindestens", 0), geltung: { art: "personen", personen: ["tp-1003"] } }] };
    expect(lauf(andere, "2026-12", "2026-12-01").aenderungen).toHaveLength(1);
    const soll = { ...m, vorgaben: [Z("v-min", "F", "soll", "mindestens", 0)] };
    const rs = lauf(soll, "2026-12", "2026-12-01");
    expect(rs.aenderungen).toHaveLength(1);
    expect(rs.aenderungen[0].wirkung.nachher.soll).toBeNull();
    expect(rs.nichtBewertet).toContain("soll");
    /* Blockregel (Muss): ungültige/fehlende wochentage bleiben fail closed. */
    const block = { ...m, vorgaben: [{ ...Z("v-blk", "F", "muss", "mindestens", 0), regelart: "blockregel", parameter: {} }] };
    expect(lauf(block, "2026-12", "2026-12-01").aenderungen).toEqual([]);
  });

  it("WP-I9 Blockregel: Tage außerhalb gültiger wochentage frei, Blocktage und ungültige Parameter fail closed", () => {
    const blkV = (wochentage, geltung = { art: "betrieb" }) => ({
      ...Z("v-we", "F", "muss", "mindestens", 0),
      regelart: "blockregel",
      parameter: { wochentage },
      geltung,
    });
    /* 2026-12-10 ist Donnerstag (dow=3) — außerhalb [5, 6] (Sa/So). */
    const mDo = betrieb();
    ruhezeit(mDo, 0, "2026-12-10");
    const weDo = { ...mDo, vorgaben: [blkV([5, 6])] };
    const rDo = lauf(weDo, "2026-12", "2026-12-01");
    expect(rDo.aenderungen).toHaveLength(1);
    expect(verbesserungAbgleich(weDo, "2026-12", rDo, { heute: "2026-12-01" })).toEqual({ ok: true });
    expect(entfernenVorgaben(weDo, weDo.personen[0], "2026-12-10")).toEqual({ muss: false, soll: false });
    expect(entfernenVorgaben(weDo, weDo.personen[0], "2026-12-12")).toEqual({ muss: true, soll: false });
    expect(entfernenVorgaben(weDo, weDo.personen[0], "2026-12-13")).toEqual({ muss: true, soll: false });
    expect(entfernenVorgaben(weDo, weDo.personen[0], "2026-13-45")).toEqual({ muss: true, soll: false });

    /* 2026-12-12 ist Samstag (dow=5) — innerhalb [5, 6] ⇒ fail closed. */
    const mSa = betrieb();
    ruhezeit(mSa, 0, "2026-12-12");
    const weSa = { ...mSa, vorgaben: [blkV([5, 6])] };
    expect(lauf(weSa, "2026-12", "2026-12-01")).toMatchObject({ ok: true, aenderungen: [], blockiert: 1, unveraendert: 1 });

    /* Ungültige wochentage bleiben immer fail closed (auch an Donnerstag). */
    for (const schlecht of [[], [5], [5, 5], [5, 7], ["5", "6"], null]) {
      const mBad = { ...mDo, vorgaben: [blkV(schlecht)] };
      expect(lauf(mBad, "2026-12", "2026-12-01").aenderungen, JSON.stringify(schlecht)).toEqual([]);
    }

    /* Rücknahme-Warnung: Freiwerden am Donnerstag unter Sa/So-Blockregel nicht pauschal nichtBewertbar; am Samstag schon. */
    const nur3 = { art: "personen", personen: ["tp-1003"] };
    const wDo = betrieb(); setze(wDo, 3, "2026-12-10", "F"); setze(wDo, 0, "2026-12-10", "-");
    const wDoVor = kopie(wDo); wDoVor.abweichungen["tp-1003|2026-12-10"] = "-"; wDoVor.abweichungen["tp-1000|2026-12-10"] = "F";
    const wDoRes = verbessernNeueBefunde({ ...wDo, vorgaben: [blkV([5, 6], nur3)] }, { ...wDoVor, vorgaben: [blkV([5, 6], nur3)] },
      [{ datum: "2026-12-10", dienstId: "F", wiederPersonId: "tp-1000", freiPersonId: "tp-1003" }], { heute: "2026-11-27" });
    expect(wDoRes.nichtBewertbar).toBe(0);

    const wSa = betrieb(); setze(wSa, 3, "2026-12-12", "F"); setze(wSa, 0, "2026-12-12", "-");
    const wSaVor = kopie(wSa); wSaVor.abweichungen["tp-1003|2026-12-12"] = "-"; wSaVor.abweichungen["tp-1000|2026-12-12"] = "F";
    const wSaRes = verbessernNeueBefunde({ ...wSa, vorgaben: [blkV([5, 6], nur3)] }, { ...wSaVor, vorgaben: [blkV([5, 6], nur3)] },
      [{ datum: "2026-12-12", dienstId: "F", wiederPersonId: "tp-1000", freiPersonId: "tp-1003" }], { heute: "2026-11-27" });
    expect(wSaRes.nichtBewertbar).toBeGreaterThanOrEqual(1);
  });
});

describe("A1 (Delta #621): Zählregeln je Richtung und Ereignis beim Entfernen", () => {
  it("Muss „höchstens 8 freie Tage im Kalendermonat“ ⇒ keine Änderung, Abgleich `vorgabe`; höchstens×Dienst und mindestens×frei wirken nicht; mindestens×Dienst wirkt", () => {
    const m = betrieb();
    ruhezeit(m, 0, "2026-12-10");
    const r0 = lauf(m, "2026-12", "2026-12-01");
    expect(r0.aenderungen).toHaveLength(1);
    const mit = (v) => ({ ...m, vorgaben: [v] });
    const MONAT = { art: "kalendermonat" };
    const freiHoechstens = mit(Z("v-frei", "frei", "muss", "hoechstens", 8, MONAT));
    expect(lauf(freiHoechstens, "2026-12", "2026-12-01")).toMatchObject({ ok: true, aenderungen: [], unveraendert: 1 });
    expect(verbesserungAbgleich(freiHoechstens, "2026-12", r0, { heute: "2026-12-01" })).toMatchObject({ ok: false, pruefung: "vorgabe" });
    /* Schreibweise des Ereignisses egal (Groß/Klein, Leerzeichen); unbekanntes Ereignis: fail closed. */
    expect(lauf(mit(Z("v-frei", " Frei ", "muss", "hoechstens", 8, MONAT)), "2026-12", "2026-12-01").aenderungen).toEqual([]);
    expect(lauf(mit(Z("v-dienst", "F", "muss", "mindestens", 0)), "2026-12", "2026-12-01").aenderungen).toEqual([]);
    expect(lauf(mit(Z("v-unbekannt", "wochenende", "muss", "hoechstens", 5)), "2026-12", "2026-12-01").aenderungen).toEqual([]);
    expect(lauf(mit(Z("v-dienst", "F", "muss", "hoechstens", 5)), "2026-12", "2026-12-01").aenderungen).toHaveLength(1);
    expect(lauf(mit(Z("v-dienst", "Frühdienst", "muss", "hoechstens", 5)), "2026-12", "2026-12-01").aenderungen).toHaveLength(1);
    expect(lauf(mit(Z("v-frei", "frei", "muss", "mindestens", 0, MONAT)), "2026-12", "2026-12-01").aenderungen).toHaveLength(1);
  });
});

describe("A2: Rechtsstufe statt Schwere; Ruhezeit mindestens 11 h", () => {
  const mitM = (m, start, ende) => { m.dienstarten.push({ ...m.dienstarten[1], id: "M", kurz: "M", name: "Mitteldienst", start, ende, pause: 45 }); };
  it("Betrieb stellt 10 h ein: Ersatz mit 10,5 h Ruhe wird nie vorgeschlagen; die Planprüfung meldet sie seit 2026-11-29 ebenfalls", () => {
    const m = betrieb(3);
    m.einstellungen.ruhezeit = 10;
    mitM(m, "09:30", "19:30");
    setze(m, 0, "2026-12-10", "F"); urlaub(m, 0, "2026-12-10");
    setze(m, 1, "2026-12-09", "M");                      // tp-1001: 10,5 h bis F am 10.
    setze(m, 2, "2026-12-10", "N");                      // tp-1002 belegt
    const probe = kopie(m); probe.abweichungen["tp-1001|2026-12-10"] = "F";
    /* Bis 2026-11-29 schwieg die Planprüfung hier (toBe(false)); jetzt gilt überall max(11, Einstellung) (ruhezeitWirksam). */
    expect(befundeAm(probe, "2026-12-10", "2026-12-01").some((x) => x.startsWith("ruhezeit"))).toBe(true);
    expect(lauf(m, "2026-12", "2026-12-01")).toMatchObject({ ok: true, aenderungen: [], unveraendert: 1 });
    delete m.abweichungen["tp-1001|2026-12-09"];
    expect(lauf(m, "2026-12", "2026-12-01").aenderungen.map((a) => a.nachPersonId)).toEqual(["tp-1001"]);
  });
  it("Einstellung 10 h: der Modus sieht eine Ruhe von 10,5 h als Konflikt (Gesetz), wie seit 2026-11-29 auch die Planprüfung", () => {
    const m = betrieb(3);
    m.einstellungen.ruhezeit = 10;
    mitM(m, "09:30", "19:30");
    setze(m, 0, "2026-12-09", "M"); setze(m, 0, "2026-12-10", "F");
    const r = lauf(m, "2026-12", "2026-12-01");
    expect(r.aenderungen.map((a) => [a.grund, a.vonPersonId])).toEqual([["ruhezeit", "tp-1000"]]);
    expect(r.aenderungen[0].wirkung.vorher.gesetz).toBe(1);
  });
  it("Einstellung 12 h: 11,5 h Ruhe ist betrieblich (muss), 8 h Gesetz", () => {
    const m = betrieb();
    m.einstellungen.ruhezeit = 12;
    mitM(m, "08:30", "18:30");
    setze(m, 0, "2026-12-09", "M"); setze(m, 0, "2026-12-10", "F");   // 11,5 h
    ruhezeit(m, 1, "2026-12-17");                                    // 8 h
    const r = lauf(m, "2026-12", "2026-12-01");
    /* Differenz vorher − nachher je Stufe (der Rang zählt Umgebung und Prüfzeitraum, also auch den anderen Konflikt). */
    const a = Object.fromEntries(r.aenderungen.map((x) => [x.vonPersonId, { gesetz: x.wirkung.vorher.gesetz - x.wirkung.nachher.gesetz, muss: x.wirkung.vorher.muss - x.wirkung.nachher.muss }]));
    expect(a["tp-1000"]).toEqual({ gesetz: 0, muss: 1 });
    expect(a["tp-1001"]).toEqual({ gesetz: 1, muss: 0 });
  });
  it("Ersatzruhe (§ 11 Abs. 3) zählt als Gesetz", () => {
    const m = betrieb();
    m.einstellungen.maxFolge = 40;
    for (const d of tageVon("2026-11-30", "2026-12-26")) setze(m, 0, d, "F");
    const r = lauf(m, "2026-12", "2026-12-01");
    const er = r.aenderungen.filter((a) => a.grund === "ersatzruhe");
    expect(er.length).toBeGreaterThan(0);
    for (const a of er) { expect(wochentag(a.datum)).toBe(0); expect(a.wirkung.vorher.gesetz).toBeGreaterThan(a.wirkung.nachher.gesetz); }
  });
});

describe("A3: nicht bewertbar wird ausgewiesen, nie ein Vorteil", () => {
  it("Ausgleichszeitraum (§ 3 ArbZG) steht immer in nichtBewertet; Dienst über 10 h für die Ersatzperson ⇒ keine Änderung", () => {
    const m = betrieb(3);
    m.dienstarten.push({ ...m.dienstarten[0], id: "L", kurz: "L", name: "Langdienst", start: "06:00", ende: "18:30", pause: 45 });
    setze(m, 0, "2026-12-10", "L"); urlaub(m, 0, "2026-12-10");
    setze(m, 2, "2026-12-10", "N");
    const r = lauf(m, "2026-12", "2026-12-01");
    expect(r).toMatchObject({ ok: true, aenderungen: [], unveraendert: 1 });
    expect(r.nichtBewertet).toEqual(expect.arrayContaining(["ausgleichszeitraum", "wunsch"]));
    expect(lauf(betrieb(), "2026-12", "2026-12-01").nichtBewertet).toEqual(expect.arrayContaining(["ausgleichszeitraum", "wunsch"]));
    /* Derselbe Fall mit einem Dienst bis 10 h: Ersatz zulässig. */
    setze(m, 0, "2026-12-10", "F");
    expect(lauf(m, "2026-12", "2026-12-01").aenderungen.map((a) => a.nachPersonId)).toEqual(["tp-1001"]);
  });
});

describe("B3: Auslöser im selben Prüfzeitraum", () => {
  it("Sonntagsfrei am letzten Sonntag des Jahres (Umgebung reicht ins neue Jahr): Änderung mit Grund sonntagsfrei, nicht „mitgelöst“", () => {
    const m = betrieb();
    const sonntage = tageVon("2026-01-04", "2026-12-27").filter((d) => wochentag(d) === 0);
    expect(sonntage).toHaveLength(52);
    for (const d of sonntage.slice(-38)) setze(m, 0, d, "F");              // 38 gearbeitet ⇒ 14 frei < 15
    const r = lauf(m, "2026-12", "2026-12-01");
    expect(r.aenderungen.map((a) => [a.datum, a.grund, a.vonPersonId])).toEqual([["2026-12-27", "sonntagsfrei", "tp-1000"]]);
    expect(r.mitgeloest).toBe(0);
    expect(r.aenderungen[0].wirkung.vorher.gesetz).toBeGreaterThan(r.aenderungen[0].wirkung.nachher.gesetz);
    expect(verbesserungAbgleich(m, "2026-12", r, { heute: "2026-12-01" })).toEqual({ ok: true });
  });
});

describe("B5: jede Schutzschicht mit eigenem Fall", () => {
  it("(a) Posten, den der Pool auffüllt: Ersetzen geht, wenn sich außer von und nach niemand ändert", () => {
    const m = betrieb(6);
    m.einstellungen.maxFolge = 40;
    m.einheiten.push({ ...m.einheiten[0], id: "e2", name: "Wohnbereich 2" });
    m.zyklus = { wochen: 3, tage: Array(21).fill("F"), vorlage: null };
    m.dienstarten.push({ ...m.dienstarten[0], id: "P", kurz: "P", name: "Posten", start: "07:00", ende: "15:00", posten: true, quelle: "F", mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } });
    for (const i of [4, 5]) { m.personen[i].zugehoerigkeit = [{ einheitId: "e2", ab: "2020-01-01" }]; for (const d of tageVon("2026-12-01", "2026-12-31")) setze(m, i, d, "-"); }
    setze(m, 0, "2026-12-09", "S"); setze(m, 0, "2026-12-10", "P");
    const r = lauf(m, "2026-12", "2026-12-01");
    expect(r.aenderungen.map((x) => [x.typ, x.dienstId, x.vonPersonId, x.nachPersonId])).toEqual([["ersetzen", "P", "tp-1000", "tp-1005"]]);
    expect(verbesserungAbgleich(m, "2026-12", r, { heute: "2026-12-01" })).toEqual({ ok: true });
  });
  it("(b) nur die Umgebungsprüfung greift: Ersatz bringt die eine Qualifikation und nimmt die andere", () => {
    const m = betrieb(3);
    const qt = m.qualifikationen.find((q) => q.id === "qt");
    m.qualifikationen.push({ ...qt, id: "qa", name: "Testqualifikation A", kurz: "TA" }, { ...qt, id: "qb", name: "Testqualifikation B", kurz: "TB" });
    m.dienstarten[0].mindestQual = { qa: 1, qb: 1 };
    m.personen[0].qualifikationen = ["qb"]; m.personen[1].qualifikationen = ["qa"];
    ruhezeit(m, 0, "2026-12-10");
    setze(m, 2, "2026-12-10", "N");
    expect(lauf(m, "2026-12", "2026-12-01")).toMatchObject({ ok: true, aenderungen: [], unveraendert: 1 });
    m.personen[1].qualifikationen = ["qa", "qb"];
    expect(lauf(m, "2026-12", "2026-12-01").aenderungen.map((a) => a.nachPersonId)).toEqual(["tp-1001"]);
  });
  it("(c) nur „Auslöser weg“ greift: Qualifikation fehlt weiter, nur Soll würde besser ⇒ keine Änderung", () => {
    const m = betrieb(3);
    m.dienstarten[0].mindestQual = { qt: 1 };
    m.vorgaben = [Z("v-soll", "F", "soll", "hoechstens", 1)];
    setze(m, 0, "2026-12-08", "F"); setze(m, 0, "2026-12-10", "F");
    setze(m, 2, "2026-12-08", "N"); setze(m, 2, "2026-12-10", "N");
    expect(lauf(m, "2026-12", "2026-12-01")).toMatchObject({ ok: true, aenderungen: [] });
  });
  it("(d) nur die Nachprüfung greift: Ersatzperson braucht den Tag als einzigen Ersatzruhetag für den Feiertag 03.10. (außerhalb der Umgebung)", () => {
    const m = betrieb(3);
    const d = "2026-11-25";
    for (const t of tageVon("2026-08-03", "2026-11-28")) if (wochentag(t) !== 0 && t !== d) setze(m, 1, t, "F");
    ruhezeit(m, 0, d);
    setze(m, 2, d, "N");
    const r = lauf(m, "2026-11", "2026-11-01");
    /* Ersetzen bleibt abgelehnt; der Tausch am selben Tag ändert keinen freien Tag und ist zulässig. */
    expect(r.aenderungen.map((a) => [a.typ, a.nachPersonId])).toEqual([["tauschen", "tp-1002"]]);
    /* Mit einem anderen freien Werktag für den Feiertag: Ersatz zulässig. */
    delete m.abweichungen["tp-1001|2026-10-14"];
    expect(lauf(m, "2026-11", "2026-11-01").aenderungen.map((a) => a.nachPersonId)).toEqual(["tp-1001"]);
  });
});

describe("B7: neutrale Reihenfolge der Ersatzpersonen", () => {
  it("Ergebnis unabhängig von Einsprüngen, Springerpool und Teilzeitkennzeichen", () => {
    const m = betrieb(6);
    ruhezeit(m, 0, "2026-12-10"); ruhezeit(m, 1, "2026-12-17");
    const a = lauf(m, "2026-12", "2026-12-01");
    const n = kopie(m);
    n.einspruenge = Array.from({ length: 12 }, (_, i) => ({ id: `es-${i}`, personId: i % 2 ? "tp-1002" : "tp-1005", datum: "2026-11-02" }));
    n.personen[3].springer = true;
    n.personen[4].teilzeit = { aktiv: false };
    expect(JSON.stringify(lauf(n, "2026-12", "2026-12-01"))).toBe(JSON.stringify(a));
  });
});

/* ------------------------------------------------------------------------
   WP-I9 PR-B: Review #621 C1 (Dienstart „Frei“) und Nachrechnung am Server (verbesserungNachrechnen)
   ------------------------------------------------------------------------ */
describe("PR-B: Dienstart namens „Frei“ (Review #621 C1)", () => {
  it("Ereignis „frei“ trifft auch eine Dienstart ⇒ mehrdeutig ⇒ verletzbar (fail closed): „mindestens“ × frei sperrt dann die Änderung", () => {
    const m = betrieb();
    ruhezeit(m, 0, "2026-12-10");
    const MONAT = { art: "kalendermonat" };
    const ohneFrei = { ...m, vorgaben: [Z("v-frei", "frei", "muss", "mindestens", 0, MONAT)] };
    expect(lauf(ohneFrei, "2026-12", "2026-12-01").aenderungen).toHaveLength(1);
    const mitFrei = { ...ohneFrei, dienstarten: [...m.dienstarten, { id: "FR", kurz: "FR", name: "Frei", start: "08:00", ende: "12:00", pause: 0, farbe: "#999999", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} }] };
    expect(lauf(mitFrei, "2026-12", "2026-12-01")).toMatchObject({ ok: true, aenderungen: [], unveraendert: 1 });
    /* Auch über das Kürzel: Dienstart mit Kürzel „frei“. */
    const kurz = { ...ohneFrei, dienstarten: [...m.dienstarten, { id: "X9", kurz: "frei", name: "Sonderdienst", start: "08:00", ende: "12:00", pause: 0, farbe: "#999999", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} }] };
    expect(lauf(kurz, "2026-12", "2026-12-01").aenderungen).toEqual([]);
  });
});

describe("PR-B: verbesserungNachrechnen (Teilmenge, Rang am Server)", () => {
  const ohneW = (a) => { const { wirkung: _w, ...x } = a; return x; };
  const zwei = () => {
    const m = betrieb();
    m.einstellungen = { ...m.einstellungen, maxFolge: 1 };
    ruhezeit(m, 0, "2026-12-10");
    ruhezeit(m, 1, "2026-12-11");
    return m;
  };
  it("Rang neu gerechnet (gleich der Wirkung des Laufs je Einzeländerung), nichtBewertet ausgewiesen; Änderungen mit `wirkung` abgelehnt (form)", () => {
    const m = zwei();
    const r = lauf(m, "2026-12", "2026-11-27");
    expect(r.aenderungen).toHaveLength(2);
    for (const a of r.aenderungen) {
      const n = verbesserungNachrechnen(m, "2026-12", [ohneW(a)], { heute: "2026-11-27" });
      expect(n.ok, JSON.stringify(n)).toBe(true);
      expect(verbessernRangVergleich(n.wirkung.nachher, n.wirkung.vorher)).toBeLessThan(0);
      expect(n.wirkung.nachher.gesetz).toBe(n.wirkung.vorher.gesetz - 1);
      expect(n.nichtBewertet).toEqual(expect.arrayContaining(["ausgleichszeitraum", "wunsch"]));
    }
    expect(verbesserungNachrechnen(m, "2026-12", [r.aenderungen[0]], { heute: "2026-11-27" })).toMatchObject({ ok: false, pruefung: "form" });
    expect(verbesserungNachrechnen(m, "2026-12", [], { heute: "2026-11-27" })).toMatchObject({ ok: false, pruefung: "form" });
    const beide = verbesserungNachrechnen(m, "2026-12", r.aenderungen.map(ohneW), { heute: "2026-11-27" });
    expect(beide.ok).toBe(true);
    expect(beide.wirkung.nachher.gesetz).toBe(beide.wirkung.vorher.gesetz - 2);
  });
  it("Wechselwirkung: zwei je für sich gültige Änderungen mit derselben Ersatzperson an Folgetagen ⇒ gemeinsam abgelehnt; ohne Auslöser ⇒ abgelehnt", () => {
    const m = zwei();
    const r = lauf(m, "2026-12", "2026-11-27");
    const a = ohneW(r.aenderungen[0]);
    const b = { ...ohneW(r.aenderungen[1]), nachPersonId: a.nachPersonId };
    expect(verbesserungNachrechnen(m, "2026-12", [b], { heute: "2026-11-27" }).ok).toBe(true);
    expect(verbesserungNachrechnen(m, "2026-12", [a, b], { heute: "2026-11-27" })).toMatchObject({ ok: false, grund: "ergebnis_passt_nicht" });
    const ohneAusloeser = { typ: "ersetzen", datum: "2026-12-09", dienstId: "S", vonPersonId: "tp-1000", nachPersonId: "tp-1004", grund: "ruhezeit" };
    expect(verbesserungNachrechnen(m, "2026-12", [ohneAusloeser], { heute: "2026-11-27" })).toMatchObject({ ok: false, pruefung: "ausloeser" });
    /* Tag heute oder früher: nie. */
    expect(verbesserungNachrechnen(m, "2026-12", [a], { heute: "2026-12-10" })).toMatchObject({ ok: false, pruefung: "tag" });
  });
});

describe("PR-B: Warnung nach einer Rücknahme (verbessernNeueBefunde, Betreiberauftrag zu B1)", () => {
  /* Paar: am Tag d bekommt `wieder` (Person i) den Dienst zurück, `frei` (Person j) wird frei. vorher = jetziger Stand, nachher = mit Rücknahme. */
  const paar = (d, da, i, j) => ({ datum: d, dienstId: da, wiederPersonId: `tp-${1000 + i}`, freiPersonId: `tp-${1000 + j}` });
  const zurueck = (vorher, d, da, i, j) => { const n = kopie(vorher); n.abweichungen[`tp-${1000 + i}|${d}`] = da; n.abweichungen[`tp-${1000 + j}|${d}`] = "-"; return n; };
  const mitE = (vorher, d, da, i, j, heute = "2026-11-27") => verbessernNeueBefunde(vorher, zurueck(vorher, d, da, i, j), [paar(d, da, i, j)], { heute });
  it("Spätdienst am Tag d zurück, Frühdienst am Folgetag d+1 (Befund trägt d+1): genau ein neuer Gesetzesverstoß, ohne Folgetag keiner", () => {
    const m = betrieb();
    setze(m, 3, "2026-12-10", "S"); setze(m, 0, "2026-12-10", "-");
    const ohne = mitE(m, "2026-12-10", "S", 0, 3);
    setze(m, 0, "2026-12-11", "F");
    const mit = mitE(m, "2026-12-10", "S", 0, 3);
    expect(ohne.gesetz).toBe(0);
    expect(mit.gesetz, JSON.stringify(mit)).toBe(1);   // ruhezeit am 11.12., einmal gezählt
  });
  it("Monats- und Jahreswechsel (31.12. / 01.01.)", () => {
    const m = betrieb();
    setze(m, 3, "2026-12-31", "S"); setze(m, 0, "2026-12-31", "-"); setze(m, 0, "2027-01-01", "F");
    const mit = mitE(m, "2026-12-31", "S", 0, 3, "2026-12-20");
    expect(mit.gesetz, JSON.stringify(mit)).toBeGreaterThanOrEqual(1);
    const m2 = betrieb();
    setze(m2, 3, "2026-12-31", "S"); setze(m2, 0, "2026-12-31", "-");
    expect(mitE(m2, "2026-12-31", "S", 0, 3, "2026-12-20").gesetz).toBe(0);
  });
  it("neu entstehendes Ersatzruheproblem (Sonntag zurück, die zwei Wochen danach voll belegt) wird gezählt; mit freien Tagen nicht", () => {
    const voll = betrieb(), leer = betrieb();
    for (const m of [voll, leer]) { setze(m, 3, "2026-12-13", "F"); setze(m, 0, "2026-12-13", "-"); }
    for (const d of tageVon("2026-11-28", "2026-12-27")) if (d !== "2026-12-13") setze(voll, 0, d, "F");   // kein freier Tag um den Sonntag
    const a = mitE(voll, "2026-12-13", "F", 0, 3), b = mitE(leer, "2026-12-13", "F", 0, 3);
    expect([a.gesetz, b.gesetz], JSON.stringify({ a, b })).toEqual([1, 0]);   // genau einmal, obwohl Umgebung und Monatsrechnung ihn beide sehen
  });
  it("Muss-Vorgaben: Freiwerden der Ersatzperson unter „höchstens N freie Tage“ bzw. Blockregel ⇒ nicht bewertbar (nie unbedenklich)", () => {
    const m = betrieb();
    setze(m, 3, "2026-12-10", "F"); setze(m, 0, "2026-12-10", "-");
    expect(mitE(m, "2026-12-10", "F", 0, 3).nichtBewertbar).toBe(0);
    const nur3 = { art: "personen", personen: ["tp-1003"] };
    const frei = { ...m, vorgaben: [{ ...Z("v-frei", "frei", "muss", "hoechstens", 8, { art: "kalendermonat" }), geltung: nur3 }] };
    expect(mitE(frei, "2026-12-10", "F", 0, 3).nichtBewertbar).toBeGreaterThanOrEqual(1);
    const block = { ...m, vorgaben: [{ ...Z("v-blk", "F", "muss", "mindestens", 0), regelart: "blockregel", parameter: {}, geltung: nur3 }] };
    expect(mitE(block, "2026-12-10", "F", 0, 3).nichtBewertbar).toBeGreaterThanOrEqual(1);
  });
  it("Dienst über 10 h zurück ⇒ nicht bewertbar; Qualifikation am Dienst (Dritte) ⇒ qualifikation; unverändert ⇒ nichts; Sicht mit gekürzten Ist-Daten ⇒ null", () => {
    const m = betrieb(5, { qual: (i) => i >= 3 });
    m.dienstarten.push({ ...m.dienstarten[0], id: "L", kurz: "L", name: "Langdienst", start: "06:00", ende: "18:30", pause: 45 });
    setze(m, 3, "2026-12-10", "L"); setze(m, 0, "2026-12-10", "-");
    expect(mitE(m, "2026-12-10", "L", 0, 3).nichtBewertbar).toBeGreaterThanOrEqual(1);
    const q = betrieb(5, { qual: (i) => i >= 3 });
    q.dienstarten[0].mindestQual = { qt: 1 };
    setze(q, 4, "2026-12-10", "F"); setze(q, 2, "2026-12-10", "F"); setze(q, 0, "2026-12-10", "-");
    expect(mitE(q, "2026-12-10", "F", 0, 4).qualifikation).toBeGreaterThanOrEqual(1);
    const gleich = verbessernNeueBefunde(q, q, [paar("2026-12-10", "F", 0, 4)], { heute: "2026-11-27" });
    expect(gleich).toEqual({ gesetz: 0, qualifikation: 0, muss: 0, sonstige: 0, nichtBewertbar: 0 });
    expect(verbessernNeueBefunde({ ...q, sichtIstDaten: { umfang: "eigene", person: "tp-1000" } }, q, [paar("2026-12-10", "F", 0, 4)], { heute: "2026-11-27" })).toBeNull();
    expect(verbessernNeueBefunde(q, q, [], { heute: "2026-11-27" })).toBeNull();
  });
});

describe("PR-B: Warnung — Delta-Review #623 (Ersatzruhe außerhalb der Umgebung, Schwere, Kostengrenze)", () => {
  const paar = (d, da, i, j) => ({ datum: d, dienstId: da, wiederPersonId: `tp-${1000 + i}`, freiPersonId: `tp-${1000 + j}` });
  const zurueck = (vorher, d, da, i, j) => { const n = kopie(vorher); n.abweichungen[`tp-${1000 + i}|${d}`] = da; n.abweichungen[`tp-${1000 + j}|${d}`] = "-"; return n; };
  it("N10-Fall des Reviewers: Sonntag d zurück verschiebt die gierige Ersatzruhe-Zuordnung, der offene Anspruch steht auf d+14 (außerhalb der Umgebung) — genau einmal gezählt", () => {
    /* d = So 07.02.2027 (keine Feiertage 25.01.–06.03. in HE). Arbeit an jedem Tag d−13 … d+27 außer d−9 (29.01.), d+12 (19.02.), d+20 (27.02.),
       d+21 (So 28.02., nie Ersatztag); im jetzigen Stand ist auch d frei. Ansprüche entstehen durch Sonntagsarbeit: vorher d−7, d+7, d+14 (alle
       erfüllt: 29.01., 19.02., 27.02.); nachher zusätzlich d ⇒ d → 19.02., d+7 → 27.02., d+14 bleibt offen. */
    const d = "2027-02-07";
    const m = betrieb();
    for (const t of tageVon(addDays(d, -13), addDays(d, 27))) if (![addDays(d, -9), addDays(d, 12), addDays(d, 20), addDays(d, 21), d].includes(t)) setze(m, 0, t, "F");
    setze(m, 0, d, "-"); setze(m, 3, d, "F");
    const n = zurueck(m, d, "F", 0, 3);
    const umg = { a: addDays(d, -7), b: addDays(d, 7) };
    const offenNach = mitTagesdatum("2026-11-27", () => pruefen(n, "2027-02-01", "2027-02-28").filter((b) => b.art === "ersatzruhe" && b.personId === "tp-1000").map((b) => b.datum));
    const offenVor = mitTagesdatum("2026-11-27", () => pruefen(m, "2027-02-01", "2027-02-28").filter((b) => b.art === "ersatzruhe" && b.personId === "tp-1000").map((b) => b.datum));
    expect(offenVor).toEqual([]);
    expect(offenNach).toEqual([addDays(d, 14)]);
    expect(addDays(d, 14) > umg.b).toBe(true);
    const w = verbessernNeueBefunde(m, n, [paar(d, "F", 0, 3)], { heute: "2026-11-27" });
    expect(w.gesetz, JSON.stringify(w)).toBe(1);
  });
  it("D1: steigt nur die Schwere eines Konflikts ohne Rechtsstufe (Unterbesetzung warn → danger), zählt er als neu (sonstige)", () => {
    const m = betrieb();
    m.dienstarten[0].mindest = { mo_do: 2, fr: 2, sa: 2, so: 2 };
    setze(m, 3, "2026-12-10", "F"); setze(m, 0, "2026-12-10", "-");
    /* vorher 1 von 2 (warn), nachher 0 von 2 (danger): die Rücknahme gibt tp-1000 einen Spätdienst, tp-1003 wird frei. */
    const w = verbessernNeueBefunde(m, zurueck(m, "2026-12-10", "S", 0, 3), [paar("2026-12-10", "S", 0, 3)], { heute: "2026-11-27" });
    expect(w.sonstige, JSON.stringify(w)).toBeGreaterThanOrEqual(1);
  });
  it("C1: Kostengrenze — mehr Paare als WARNUNG_GRENZE.paare oder zu viele Personentage ⇒ null (nicht bewertbar, nie „keine Befunde“)", () => {
    const m = betrieb();
    setze(m, 3, "2026-12-10", "F"); setze(m, 0, "2026-12-10", "-");
    const n = zurueck(m, "2026-12-10", "F", 0, 3);
    expect(WARNUNG_GRENZE.paare).toBe(50);
    expect(verbessernNeueBefunde(m, n, Array.from({ length: WARNUNG_GRENZE.paare + 1 }, () => paar("2026-12-10", "F", 0, 3)), { heute: "2026-11-27" })).toBeNull();
    const gross = betrieb(1500);
    const g = verbessernNeueBefunde(gross, gross, [paar("2026-12-10", "F", 0, 3)], { heute: "2026-11-27" });
    expect(g).toBeNull();
    expect(verbessernNeueBefunde(m, n, [paar("2026-12-10", "F", 0, 3)], { heute: "2026-11-27" })).not.toBeNull();
  });
});

describe("A1: Eingrenzung je Musterart — Entfernen kann das Muster nur über „frei“ oder lange Freiphasen verletzen", () => {
  const muster = (parameter) => ({ ...Z("v-mus", "F", "muss", "hoechstens", 0), regelart: "musterregel", parameter });
  const mitMuster = (parameter, extra = (x) => x) => {
    const m = betrieb();
    ruhezeit(m, 0, "2026-12-10");
    return lauf(extra({ ...m, vorgaben: [muster(parameter)] }), "2026-12", "2026-12-01").aenderungen.length;
  };

  it("verbotene Folge, höchstens in Folge (höchstens 1 freier Tag danach) und Montag frei mit Diensten sperren nicht", () => {
    for (const p of [{ art: "verbotenFolge", von: ["N"], dann: ["F"] }, { art: "hoechstensFolge", klassen: ["N"], max: 3 },
      { art: "hoechstensFolge", klassen: ["N"], max: 3, danachFrei: 1 }, { art: "montagFrei", klassen: ["N"] }])
      expect(mitMuster(p), JSON.stringify(p)).toBe(1);
  });

  it("fail closed: „frei“ im Muster, mindestens 2 freie Tage danach, eigene Freiklasse, unbekannte Form, Dienstart „Frei“", () => {
    for (const p of [{ art: "verbotenFolge", von: ["frei"], dann: ["F"] }, { art: "verbotenFolge", von: ["N"], dann: ["Frei "] },
      { art: "hoechstensFolge", klassen: ["N"], max: 3, danachFrei: 2 }, { art: "hoechstensFolge", klassen: ["frei"], max: 3 },
      { art: "hoechstensFolge", klassen: ["N"], max: 3, frei: "X" }, { art: "montagFrei", klassen: ["N"], frei: "X" },
      { art: "verbotenFolge", von: ["N"] }, { art: "unbekannt", klassen: ["N"] }])
      expect(mitMuster(p), JSON.stringify(p)).toBe(0);
    expect(mitMuster({ art: "verbotenFolge", von: ["N"], dann: ["F"] },
      (x) => ({ ...x, dienstarten: [...x.dienstarten, { ...x.dienstarten[0], id: "da-frei", kurz: "X9", name: "Frei", mindest: undefined }] }))).toBe(0);
  });
});

describe("TV: Tauschen und Verschieben (nur wo kein Ersetzen geht)", () => {
  /** Zwei Personen, beide am Tag eingeteilt: kein Ersetzen möglich. */
  const tausch = () => { const m = betrieb(2); ruhezeit(m, 0, "2026-12-09"); setze(m, 1, "2026-12-09", "N"); return m; };
  /** F braucht werktags eine Person; am 09.12. sind zwei da, an den anderen Tagen der Woche niemand. */
  const schiebe = () => {
    const m = betrieb(2);
    m.dienstarten[0].mindest = { mo_do: 1, fr: 1, sa: 0, so: 0 };
    ruhezeit(m, 0, "2026-12-09"); setze(m, 1, "2026-12-09", "F");
    return m;
  };
  it("Tausch: beide Dienste wechseln, nichts geschrieben, Abgleich und Nachrechnung bestätigen; verfälscht wird abgelehnt", () => {
    const m = deepFreeze(tausch());
    const r = lauf(m, "2026-12", "2026-12-01");
    expect(r.aenderungen.map((a) => [a.typ, a.datum, a.dienstId, a.gegenDienstId, a.vonPersonId, a.nachPersonId]))
      .toEqual([["tauschen", "2026-12-09", "F", "N", "tp-1000", "tp-1001"]]);
    expect(r).toMatchObject({ konflikte: 1, unveraendert: 0 });
    datenschutz(r, m);
    expect(verbesserungAbgleich(m, "2026-12", r, { heute: "2026-12-01" })).toEqual({ ok: true });
    const { wirkung: _w, ...ohne } = r.aenderungen[0];
    expect(verbesserungNachrechnen(m, "2026-12", [ohne], { heute: "2026-12-01" })).toMatchObject({ ok: true });
    for (const [aend, pruefung] of [[{ gegenDienstId: "S" }, "vorwert"], [{ gegenDienstId: "F" }, "kennung"], [{ nachPersonId: "tp-1000" }, "kennung"], [{ typ: "ersetzen" }, "form"]])
      expect(verbesserungNachrechnen(m, "2026-12", [{ ...ohne, ...aend }], { heute: "2026-12-01" }), JSON.stringify(aend)).toMatchObject({ ok: false, pruefung });
  });
  it("Tausch: angeheftete Gegenseite sperrt", () => {
    const m = tausch();
    anheften(m, 1, "2026-12-09");
    expect(lauf(m, "2026-12", "2026-12-01").aenderungen).toEqual([]);
  });
  it("Verschieben: nur vom überbesetzten Tag auf eine offene Stelle derselben Woche; ohne Überbesetzung oder ohne Bedarf nie", () => {
    const m = schiebe();
    const r = lauf(m, "2026-12", "2026-12-01");
    expect(r.aenderungen.map((a) => [a.typ, a.datum, a.zielDatum, a.vonPersonId, a.nachPersonId])).toEqual([["verschieben", "2026-12-09", "2026-12-10", "tp-1000", "tp-1000"]]);
    datenschutz(r, m);
    expect(verbesserungAbgleich(m, "2026-12", r, { heute: "2026-12-01" })).toEqual({ ok: true });
    const { wirkung: _w, ...ohne } = r.aenderungen[0];
    expect(verbesserungNachrechnen(m, "2026-12", [{ ...ohne, zielDatum: "2026-12-16" }], { heute: "2026-12-01" })).toMatchObject({ ok: false, pruefung: "tag" });
    const knapp = schiebe();
    delete knapp.abweichungen["tp-1001|2026-12-09"];
    expect(lauf(knapp, "2026-12", "2026-12-01").aenderungen.filter((a) => a.typ === "verschieben")).toEqual([]);
    expect(verbesserungNachrechnen(knapp, "2026-12", [ohne], { heute: "2026-12-01" })).toMatchObject({ ok: false });
    const ohneBedarf = schiebe();
    ohneBedarf.dienstarten[0].mindest = { mo_do: 0, fr: 0, sa: 0, so: 0 };
    expect(lauf(ohneBedarf, "2026-12", "2026-12-01").aenderungen).toEqual([]);
  });
});

describe("ID 20.01: partitionierter Abgleich & Nachrechnung bei 400 MA mit kosten <= 1 Mio.", () => {
  const TAEGLICH = (n) => ({ mo_do: n, fr: n, sa: n, so: n });
  function betrieb400Entkoppelt() {
    const m = baueLeerenBetrieb({ name: "Testbetrieb 400 Partition", branche: "pflege", email: "test@example.org", land: "HE", raum: "r-test" }).mandanten[0];
    m.einstellungen = { ...m.einstellungen, ruhezeit: 11, maxFolge: 5, maxNachtFolge: 3 };
    m.qualifikationen.push({ id: "qt", name: "Testqualifikation", kurz: "TQ", ebene: "betrieb", bezug: "person", gueltigMonate: null, nachweisPflicht: false, fachkraft: false });
    m.einheiten = [0, 1, 2, 3].map((u) => ({ id: `e-${u}`, name: `Station ${u}` }));
    m.dienstarten = [
      { ...m.dienstarten[0], id: "F", name: "Fruehdienst", kurz: "F", start: "06:00", ende: "14:00", dauer: 8, pause: 30, mindest: TAEGLICH(4), mindestQual: { qt: 4 } },
      { ...m.dienstarten[1], id: "S", name: "Spaetdienst", kurz: "S", start: "14:00", ende: "22:00", dauer: 8, pause: 30, mindest: TAEGLICH(0), mindestQual: {} },
    ];
    m.personen = [];
    for (let u = 0; u < 4; u++) {
      for (let i = 0; i < 100; i++) {
        m.personen.push({
          id: `u${u}-p${String(i).padStart(2, "0")}`,
          vorname: "Testvorname",
          nachname: NACHNAMEN[(u + i) % NACHNAMEN.length],
          geburtstag: "1985-05-05",
          eintritt: "2020-01-01",
          bereich: `e-${u}`,
          zugehoerigkeit: [{ einheitId: `e-${u}`, ab: "2020-01-01" }],
          wochenstunden: 40,
          status: "aktiv",
          imSchichtdienst: true,
          qualifikationen: i < 20 ? ["qt"] : [],
        });
      }
    }
    // Am 2026-12-31 (einziger offener Tag nach heute=2026-12-30):
    // Einheit 0 hat nur eine nicht qualifizierte Person auf F (partitioniert: qualifikation-Konflikt auf qt>=1).
    // Einheiten 1..3 haben zusammen 4 qt-qualifizierte Personen auf F (global: mindestQual.qt=4 bereits erfuellt!).
    m.abweichungen["u0-p50|2026-12-31"] = "F";
    m.abweichungen["u1-p00|2026-12-31"] = "F";
    m.abweichungen["u1-p01|2026-12-31"] = "F";
    m.abweichungen["u2-p00|2026-12-31"] = "F";
    m.abweichungen["u3-p00|2026-12-31"] = "F";
    return m;
  }

  it("akzeptiert partitionierte 400-MA-Ergebnisse (global mindest/mindestQual, kosten <= 1 Mio.) in planVerbessern, Abgleich und Nachrechnung; Faelschungen fail-closed", () => {
    const m = deepFreeze(betrieb400Entkoppelt());
    const r = /** @type {any} */ (planVerbessern(m, "2026-12", { heute: "2026-12-30" }));
    expect(r.ok).toBe(true);
    expect(r.partition).toEqual({ art: "einheiten", teile: 4, personen: 400 });
    expect(r.aenderungen.length).toBeGreaterThanOrEqual(1);
    expect(r.aenderungen.some((a) => a.grund === "qualifikation" && a.vonPersonId === "u0-p50" && a.nachPersonId.startsWith("u0-"))).toBe(true);
    expect(r.aufwand.verbraucht).toBeLessThanOrEqual(r.aufwand.grenze);
    // Gegenprobe: monolithische Schlussprüfungskosten (P=400, staende=1, maxFolge=5) bleiben unter VERBESSERN_GRENZE.aufwand (1 Mio.).
    expect(4 * 400 * (31 + 2 * (7 + 7) + 12 + 2 * (31 + 2 * 56)) + r.aenderungen.length * (4 * 400 + 1 + 2 * 5)).toBeLessThanOrEqual(VERBESSERN_GRENZE.aufwand);

    expect(verbesserungAbgleich(m, "2026-12", r, { heute: "2026-12-30" })).toEqual({ ok: true });

    const ohneWirkung = r.aenderungen.map(({ wirkung: _w, ...x }) => x);
    const nr = /** @type {any} */ (verbesserungNachrechnen(m, "2026-12", ohneWirkung, { heute: "2026-12-30" }));
    expect(nr.ok).toBe(true);
    expect(nr.wirkung.vorher.qualifikation).toBeGreaterThan(nr.wirkung.nachher.qualifikation);

    // Negativfaelle (fail closed):
    // (1a) Ohne partition-Feld mit Partitions-Aufwandsgrenze (4 Mio.) schlaegt die Formpruefung fail-closed fehl.
    const { partition: _p, ...ohnePart } = r;
    expect(verbesserungAbgleich(m, "2026-12", ohnePart, { heute: "2026-12-30" })).toEqual({
      ok: false,
      grund: "ergebnis_passt_nicht",
      pruefung: "form",
    });
    // (1b) Ohne partition-Feld mit gueltiger monolithischer Aufwandsform bleibt der Abgleich monolithisch und weist den Ausloeser ab.
    const ohnePartMono = {
      ...ohnePart,
      aufwand: {
        ...ohnePart.aufwand,
        grenze: VERBESSERN_GRENZE.aufwand,
        verbraucht: Math.min(ohnePart.aufwand.verbraucht, VERBESSERN_GRENZE.aufwand),
        planbefund: {
          ...ohnePart.aufwand.planbefund,
          grenze: VERBESSERN_GRENZE.planbefund,
          verbraucht: Math.min(ohnePart.aufwand.planbefund.verbraucht, VERBESSERN_GRENZE.planbefund),
        },
      },
    };
    expect(verbesserungAbgleich(m, "2026-12", ohnePartMono, { heute: "2026-12-30" })).toEqual({
      ok: false,
      grund: "ergebnis_passt_nicht",
      pruefung: "ausloeser",
    });
    // (2) Manipulierte partition-Teilezahl wird abgewiesen.
    expect(verbesserungAbgleich(m, "2026-12", { ...r, partition: { ...r.partition, teile: 2 } }, { heute: "2026-12-30" })).toEqual({
      ok: false,
      grund: "ergebnis_passt_nicht",
      pruefung: "bestand",
    });
    // (3) Einheitenuebergreifender Ersatz wird in der Nachrechnung abgewiesen.
    expect(verbesserungNachrechnen(m, "2026-12", [{ ...ohneWirkung[0], nachPersonId: "u1-p05" }], { heute: "2026-12-30" })).toEqual({
      ok: false,
      grund: "ergebnis_passt_nicht",
      pruefung: "bestand",
    });
    // (4) Unqualifizierter Ersatz innerhalb derselben Einheit behebt den Konflikt nicht (fail closed).
    expect(verbesserungNachrechnen(m, "2026-12", [{ ...ohneWirkung[0], nachPersonId: "u0-p60" }], { heute: "2026-12-30" })).toMatchObject({
      ok: false,
      grund: "ergebnis_passt_nicht",
    });
    // (5) Einheitenuebergreifender Ersatz mit gueltigem partition-Objekt wird in verbesserungAbgleich abgewiesen (bestand).
    expect(verbesserungAbgleich(m, "2026-12", { ...r, aenderungen: [{ ...r.aenderungen[0], nachPersonId: "u1-p05" }] }, { heute: "2026-12-30" })).toEqual({
      ok: false,
      grund: "ergebnis_passt_nicht",
      pruefung: "bestand",
    });
  });

  it("summiert wirkung ueber mehrere Einheiten in verbesserungNachrechnen und bricht bei einem Teilfehler atomar ab", () => {
    const m = betrieb400Entkoppelt();
    // Zusaetzlicher Ruhezeitkonflikt in Einheit 2 (S am 2026-12-30, F am 2026-12-31) bei u2-p40; Ersatz u2-p41 ist frei.
    m.abweichungen["u2-p40|2026-12-30"] = "S";
    m.abweichungen["u2-p40|2026-12-31"] = "F";
    const mf = deepFreeze(m);
    const r = /** @type {any} */ (planVerbessern(mf, "2026-12", { heute: "2026-12-30" }));
    expect(r.ok).toBe(true);
    expect(r.partition).toEqual({ art: "einheiten", teile: 4, personen: 400 });
    const c0 = r.aenderungen.find((a) => a.vonPersonId === "u0-p50");
    const c2 = r.aenderungen.find((a) => a.vonPersonId === "u2-p40");
    expect(c0).toMatchObject({ grund: "qualifikation" });
    expect(c2).toMatchObject({ grund: "ruhezeit" });
    const ohneW = [c0, c2].map(({ wirkung: _w, ...x }) => x);

    const nr = /** @type {any} */ (verbesserungNachrechnen(mf, "2026-12", ohneW, { heute: "2026-12-30" }));
    expect(nr.ok).toBe(true);
    for (const stufe of ["gesetz", "qualifikation", "besetzung", "muss"]) {
      expect(nr.wirkung.vorher[stufe], `vorher.${stufe}`).toBe(c0.wirkung.vorher[stufe] + c2.wirkung.vorher[stufe]);
      expect(nr.wirkung.nachher[stufe], `nachher.${stufe}`).toBe(c0.wirkung.nachher[stufe] + c2.wirkung.nachher[stufe]);
    }
    expect(nr.wirkung.vorher.gesetz - nr.wirkung.nachher.gesetz).toBe(1);
    expect(nr.wirkung.vorher.qualifikation - nr.wirkung.nachher.qualifikation).toBe(1);

    // Ein fehlerhafter Eintrag in Einheit 2 fuehrt zum atomaren Abbruch des gesamten Batches.
    const nrFail = verbesserungNachrechnen(mf, "2026-12", [ohneW[0], { ...ohneW[1], dienstId: "S" }], { heute: "2026-12-30" });
    expect(nrFail).toMatchObject({ ok: false, grund: "ergebnis_passt_nicht" });
  });

  it("begrenzt P*nTage, dienstarten*nTage und partition.personen fail-closed (aufwand / form)", () => {
    const baueGross = (einheiten, jeEinheit, extraDienste = 0) => {
      const m = baueLeerenBetrieb({ name: "Testbetrieb Grossgrenze", branche: "pflege", email: "test@example.org", land: "HE", raum: "r-test" }).mandanten[0];
      m.einstellungen = { ...m.einstellungen, ruhezeit: 11, maxFolge: 5, maxNachtFolge: 3 };
      m.einheiten = Array.from({ length: einheiten }, (_, u) => ({ id: `e-${u}`, name: `Station ${u}` }));
      const basisDienst = { ...m.dienstarten[0], id: "F", name: "Fruehdienst", kurz: "F", start: "06:00", ende: "14:00", dauer: 8, pause: 30, mindest: TAEGLICH(0), mindestQual: {} };
      m.dienstarten = [
        basisDienst,
        { ...m.dienstarten[1], id: "S", name: "Spaetdienst", kurz: "S", start: "14:00", ende: "22:00", dauer: 8, pause: 30, mindest: TAEGLICH(0), mindestQual: {} },
        ...Array.from({ length: extraDienste }, (_, k) => ({ ...basisDienst, id: `D${k}`, name: `D${k}`, kurz: `D${k}` })),
      ];
      m.personen = [];
      for (let u = 0; u < einheiten; u++) {
        for (let i = 0; i < jeEinheit; i++) {
          m.personen.push({
            id: `g${u}-p${String(i).padStart(2, "0")}`,
            vorname: "Testvorname",
            nachname: NACHNAMEN[(u + i) % NACHNAMEN.length],
            geburtstag: "1985-05-05",
            eintritt: "2020-01-01",
            bereich: `e-${u}`,
            zugehoerigkeit: [{ einheitId: `e-${u}`, ab: "2020-01-01" }],
            wochenstunden: 40,
            status: "aktiv",
            imSchichtdienst: true,
            qualifikationen: [],
          });
        }
      }
      return m;
    };
    const aenderung = (von, nach) => ({ typ: "ersetzen", datum: "2026-12-31", dienstId: "F", vonPersonId: von, nachPersonId: nach, grund: "ruhezeit" });
    const dummyErgebnis = (teile, personen) => ({
      ok: true, ym: "2026-12", startwert: 1, monatFreigegeben: false, aenderungen: [],
      konflikte: 0, konflikteAbgeschnitten: 0, unveraendert: 0, mitgeloest: 0, ungeprueft: 0, angeheftet: 0,
      blockiert: 0, ohneZulaessige: 0, nichtBewertbar: 0, datenOffen: false, tageOffen: true,
      nichtBewertet: ["ausgleichszeitraum", "wunsch"],
      aufwand: { grenze: 1000, verbraucht: 0, ausgeschoepft: false, planbefund: { grenze: 1000, verbraucht: 0, ausgeschoepft: false } },
      partition: { art: "einheiten", teile, personen },
    });

    // (1) P * nTage > 200000 (6500 * 31 = 201500) -> aufwand (fail closed)
    const mP = baueGross(65, 100);
    expect(mP.personen.length * 31).toBeGreaterThan(VERBESSERN_GRENZE.personenTage);
    expect(verbesserungNachrechnen(mP, "2026-12", [aenderung("g0-p00", "g0-p01")], { heute: "2026-12-30" })).toEqual({ ok: false, grund: "aufwand" });
    expect(verbesserungAbgleich(mP, "2026-12", dummyErgebnis(65, mP.personen.length), { heute: "2026-12-30" })).toEqual({ ok: false, grund: "aufwand" });

    // (2) dienstarten * nTage > 20000 (650 * 31 = 20150) -> aufwand (fail closed)
    const mD = baueGross(2, 60, 648);
    expect(mD.dienstarten.length * 31).toBeGreaterThan(VERBESSERN_GRENZE.stellen);
    expect(verbesserungNachrechnen(mD, "2026-12", [aenderung("g0-p00", "g0-p01")], { heute: "2026-12-30" })).toEqual({ ok: false, grund: "aufwand" });
    expect(verbesserungAbgleich(mD, "2026-12", dummyErgebnis(2, mD.personen.length), { heute: "2026-12-30" })).toEqual({ ok: false, grund: "aufwand" });

    // (3) e.partition.personen > Math.floor(VERBESSERN_GRENZE.personenTage / 28) -> form (fail closed)
    const maxP = Math.floor(VERBESSERN_GRENZE.personenTage / 28);
    expect(verbesserungAbgleich(betrieb400Entkoppelt(), "2026-12", dummyErgebnis(4, maxP + 1), { heute: "2026-12-30" })).toEqual({
      ok: false,
      grund: "ergebnis_passt_nicht",
      pruefung: "form",
    });
  });
});
