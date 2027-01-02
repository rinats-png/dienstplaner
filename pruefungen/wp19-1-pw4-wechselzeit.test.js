/* ==========================================================================
   WP-19.1 PW-4 — Der Server prüft den Wechselzeitpunkt eines Postenwechsels
   gegen den Dienst der Person an dem Tag (Betreiberentscheidung 2026-11-29).

   Regel: Für jeden NEUEN oder GEÄNDERTEN Wechsel (Liste im Postenplan) hat die
   Person an dem Tag einen Dienst mit bekannten Zeiten (höchstens 24 Stunden),
   und jeder Wechselzeitpunkt liegt echt innerhalb des Dienstes (nach Beginn,
   vor Ende; auch über Mitternacht), in Dienstreihenfolge. Es ist dieselbe
   Regel wie in der Oberfläche (`wechselSetzen`) und in W5 (`postenZeitraeume`),
   keine neue Zeitlogik. Randwerte: Beginn und Ende selbst sind kein Wechsel
   (ein Abschnitt der Länge null); Beginn + 1 min und Ende − 1 min gelten.
   Altdaten blockieren nie; Einzelkennungen werden nicht geprüft.
   Zeitumstellung: nominale Uhrzeiten wie die Dienstarten selbst (Nachweis C4).

   Teil A  postenZusammen mit dem echten Dienststand (dienstAm), feste Tage.
   Teil B  der echte Schreibweg (zusammenfuehren) mit Leitung und Planung.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { postenZusammen, postenWechselImDienst, dienstFenster } from "../server/lib/modul-posten.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { dienstAm } from "../server/lib/fachpruefung.mjs";
import { branchenbestand, schreibeAls as schreibeAlsEcht } from "./hilfen/branchenbetrieb.mjs";

// zeit-ok: feste Uhr (setSystemTime in beforeAll); die Testtage liegen fest im Prüffenster des Servers (±2 Jahre).
const JETZT = "2026-11-20T10:00:00.000Z";
beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(JETZT)); });
afterAll(() => { vi.useRealTimers(); });

const AKTIV = BRANCHENMODULE.map((x) => (x.id === "posten" ? { ...x, status: "vorlaeufig" } : x));
const schreibeAls = (g, r, aendern) => schreibeAlsEcht(g, r, aendern, { liste: AKTIV });
const kopie = (x) => JSON.parse(JSON.stringify(x));

const F = { id: "F", name: "Früh", start: "06:00", ende: "14:00" };
const N = { id: "N", name: "Nacht", start: "22:00", ende: "06:00" };
const LANG = { id: "L", name: "Lang", start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "20:00", ende: "08:00" } };   // geteilt: 06:00 bis 08:00 des Folgetags = 26 Stunden
const OHNE = { id: "O", name: "Ohne Zeiten" };
const DIENSTARTEN = [F, N, LANG, OHNE];
const OBJEKTE = [{ id: "o1", name: "Objekt Nord", posten: [
  { id: "pf", name: "Pforte", soll: { F: 1, N: 1 }, qualifikationen: [] },
  { id: "st", name: "Streife", soll: { F: 1, N: 1 }, qualifikationen: [] },
  { id: "tor", name: "Tor", soll: { F: 1 }, qualifikationen: [] }] }];
const W = (...xs) => xs.map((x, i) => (i === 0 ? { posten: x } : { ab: x[0], posten: x[1] }));
const WECHSEL = (ab) => W("pf", [ab, "st"]);

// Feste Tage (Dienstbeginn-Tag): Frühdienst, Nacht, die Umstellungsnächte und der Tag der Umstellung selbst.
const TAG_F = "2026-03-27", TAG_N = "2026-04-10";
const MAERZ_NACHT = "2026-03-28", MAERZ_TAG = "2026-03-29";
const OKT_NACHT = "2026-10-24", OKT_TAG = "2026-10-25";
const FREI = "2026-03-28";                       // Sonnabend: Betriebsfolge frei; hier eigener Schlüssel unten

const ABW = {
  "a1|2026-03-27": "F", "a1|2026-04-10": "N", "a1|2026-03-28": "N", "a1|2026-03-29": "F", "a1|2026-10-24": "N", "a1|2026-10-25": "F",
  "a2|2026-03-27": "-",                           // ausdrücklich frei
  "a4|2026-03-27": "O", "a5|2026-03-27": "L", "a6|2026-03-27": "X",   // Dienst ohne Zeiten, über 24 Stunden, unbekannte Kennung
  "a7|2026-03-27": "F",                           // Dienst, aber Abwesenheit (unten)
};
const EXTRA = ["a2", "a3", "a4", "a5", "a6", "a7"];
const UABW = [{ id: "u1", personId: "a7", von: "2026-03-26", bis: "2026-03-28", art: "U" }];
const person = (id) => ({ id, vorname: "V", nachname: id, rolle: "mitarbeiter", bereich: "e1", status: "aktiv",
  geburtstag: "1980-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });

const betrieb = (plan = {}, abw = ABW) => {
  const m = kopie(branchenbestand({ pakete: ["sicherheit"], branchenmodule: { posten: { an: true } } }).mandanten[0]);
  m.personen = [...m.personen, ...EXTRA.map(person)];
  m.dienstarten = kopie(DIENSTARTEN);
  m.objekte = kopie(OBJEKTE);
  m.abweichungen = kopie(abw);
  m.abwesenheiten = kopie(UABW);
  m.postenPlan = plan;
  return m;
};
/** postenZusammen mit dem echten Dienststand; Ergebnis: Grund oder undefined. */
const pruefe = (neu, alt = {}, opt = { dienstAm }) => postenZusammen(betrieb(neu), betrieb(alt), opt).grund;
const DIENST = /keinen Dienst|nicht innerhalb des Dienstes|nicht bekannt/;

describe("PW-4 Teil A — Wechselzeitpunkt gegen den Dienst der Person", () => {
  it("innerhalb des Frühdienstes 06:00–14:00 (Beginn + 1 min, Mitte, Ende − 1 min): angenommen", () => {
    for (const ab of ["06:01", "10:00", "13:59"]) expect(pruefe({ [`a1|${TAG_F}`]: WECHSEL(ab) }), ab).toBeUndefined();
  });
  it("Randwerte: genau Beginn und genau Ende sind kein Wechsel; eine Minute davor/danach ebenso nicht", () => {
    for (const ab of ["06:00", "14:00", "05:59", "14:01", "00:00", "22:00"])
      expect(pruefe({ [`a1|${TAG_F}`]: WECHSEL(ab) }), ab).toMatch(/nicht innerhalb des Dienstes \(06:00–14:00 Uhr\)/);
  });
  it("mehrere Wechsel: alle im Dienst und in Reihenfolge ok; ein einziger außerhalb oder die Reihenfolge im Dienst falsch → abgewiesen", () => {
    expect(pruefe({ [`a1|${TAG_F}`]: W("pf", ["08:00", "st"], ["10:00", "tor"], ["12:00", "pf"]) })).toBeUndefined();
    expect(pruefe({ [`a1|${TAG_F}`]: W("pf", ["08:00", "st"], ["10:00", "tor"], ["14:00", "pf"]) })).toMatch(DIENST);
    expect(pruefe({ [`a1|${TAG_F}`]: W("pf", ["08:00", "st"], ["05:00", "tor"]) })).toMatch(DIENST);
  });
  it("Nachtdienst 22:00–06:00 über Mitternacht (Schlüssel = Tag des Dienstbeginns)", () => {
    expect(dienstFenster(N)).toEqual({ start: 1320, dauer: 480 });
    for (const ab of ["22:01", "23:00", "23:59", "00:00", "00:01", "03:00", "05:59"]) expect(pruefe({ [`a1|${TAG_N}`]: WECHSEL(ab) }), ab).toBeUndefined();
    for (const ab of ["22:00", "06:00", "06:01", "12:00", "21:59"]) expect(pruefe({ [`a1|${TAG_N}`]: WECHSEL(ab) }), ab).toMatch(DIENST);
    expect(pruefe({ [`a1|${TAG_N}`]: W("pf", ["23:00", "st"], ["01:00", "pf"], ["03:00", "tor"]) })).toBeUndefined();
    // Reihenfolge im Dienst: 01:00 liegt im Dienst vor 23:00
    expect(pruefe({ [`a1|${TAG_N}`]: W("pf", ["01:00", "st"], ["23:00", "pf"]) })).toMatch(DIENST);
  });
  it("Zeitumstellung 29.03.2026 (Nacht 28.→29.03. und Tag der Umstellung): nominale Uhrzeiten wie die Dienstart, Rand unverändert", () => {
    expect(dienstFenster(N).dauer).toBe(480);
    for (const ab of ["23:00", "01:59", "02:30", "03:00", "05:59"]) expect(pruefe({ [`a1|${MAERZ_NACHT}`]: WECHSEL(ab) }), `Nacht ${ab}`).toBeUndefined();
    for (const ab of ["22:00", "06:00"]) expect(pruefe({ [`a1|${MAERZ_NACHT}`]: WECHSEL(ab) }), `Nacht ${ab}`).toMatch(DIENST);
    expect(pruefe({ [`a1|${MAERZ_TAG}`]: WECHSEL("13:59") })).toBeUndefined();
    expect(pruefe({ [`a1|${MAERZ_TAG}`]: WECHSEL("14:00") })).toMatch(DIENST);
    expect(pruefe({ [`a1|${MAERZ_TAG}`]: WECHSEL("06:00") })).toMatch(DIENST);
  });
  it("Zeitumstellung 25.10.2026 (Nacht 24.→25.10. mit doppelter Stunde und Tag der Umstellung): wie oben", () => {
    for (const ab of ["23:00", "01:59", "02:30", "03:00", "05:59"]) expect(pruefe({ [`a1|${OKT_NACHT}`]: WECHSEL(ab) }), `Nacht ${ab}`).toBeUndefined();
    for (const ab of ["22:00", "06:00"]) expect(pruefe({ [`a1|${OKT_NACHT}`]: WECHSEL(ab) }), `Nacht ${ab}`).toMatch(DIENST);
    expect(pruefe({ [`a1|${OKT_TAG}`]: WECHSEL("06:01") })).toBeUndefined();
    expect(pruefe({ [`a1|${OKT_TAG}`]: WECHSEL("13:59") })).toBeUndefined();
    expect(pruefe({ [`a1|${OKT_TAG}`]: WECHSEL("14:00") })).toMatch(DIENST);
  });
  it("Person ohne Dienst an dem Tag: frei (ausdrücklich), Betriebsfolge frei, Abwesenheit, unbekannte Person → abgewiesen", () => {
    expect(pruefe({ [`a2|${TAG_F}`]: WECHSEL("10:00") }), "ausdrücklich frei").toMatch(/keinen Dienst/);
    expect(pruefe({ [`a3|${FREI}`]: WECHSEL("10:00") }), "Betriebsfolge frei (Sonnabend)").toMatch(/keinen Dienst/);
    expect(pruefe({ [`a7|${TAG_F}`]: WECHSEL("10:00") }), "Abwesenheit").toMatch(/keinen Dienst/);
    expect(pruefe({ [`nobody|${TAG_F}`]: WECHSEL("10:00") }), "Person gibt es nicht").toMatch(/keinen Dienst/);
    expect(pruefe({ [`a1|${TAG_F}`]: WECHSEL("10:00") }), "Gegenprobe: a1 hat Dienst").toBeUndefined();
    expect(pruefe({ [`a1|${TAG_N}`]: WECHSEL("10:00") }), "Gegenprobe: falscher Tag (Nacht), Zeit außerhalb").toMatch(DIENST);
  });
  it("Dienst ohne Zeiten, länger als 24 Stunden, unbekannte Dienstkennung → abgewiesen (fail-closed)", () => {
    for (const p of ["a4", "a5", "a6"]) expect(pruefe({ [`${p}|${TAG_F}`]: WECHSEL("10:00") }), p).toMatch(/Beginn und Ende des Dienstes sind nicht bekannt/);
  });
  it("Altdaten blockieren nie: unveränderte Wechsel (auch ungültige, auch ohne Dienst) bleiben; nur Neues und Geändertes wird geprüft", () => {
    const ungueltig = { [`a1|${TAG_F}`]: WECHSEL("20:00"), [`a2|${TAG_F}`]: WECHSEL("10:00") };
    expect(pruefe(kopie(ungueltig), kopie(ungueltig))).toBeUndefined();
    // daneben ein neuer gültiger Eintrag: weiter angenommen
    expect(pruefe({ ...kopie(ungueltig), [`a1|${TAG_N}`]: WECHSEL("23:00") }, kopie(ungueltig))).toBeUndefined();
    // daneben ein neuer ungültiger Eintrag: abgewiesen
    expect(pruefe({ ...kopie(ungueltig), [`a1|${TAG_N}`]: WECHSEL("12:00") }, kopie(ungueltig))).toMatch(DIENST);
    // geändert (anderer Zeitpunkt, immer noch außerhalb) → streng geprüft
    expect(pruefe({ [`a1|${TAG_F}`]: WECHSEL("21:00") }, kopie(ungueltig))).toMatch(DIENST);
    // geändert auf einen gültigen Zeitpunkt → angenommen
    expect(pruefe({ [`a1|${TAG_F}`]: WECHSEL("11:00") }, kopie(ungueltig))).toBeUndefined();
  });
  it("Einzelkennungen (ein Posten für den ganzen Dienst) und Löschen werden nicht gegen den Dienst geprüft", () => {
    expect(pruefe({ [`a2|${TAG_F}`]: "pf" })).toBeUndefined();
    expect(pruefe({}, { [`a2|${TAG_F}`]: WECHSEL("10:00") })).toBeUndefined();
  });
  it("ohne Dienststand (Aufrufer ohne dienstAm) und auf dem Ausnahmeweg (bekannt: false) unverändert: keine Dienstprüfung", () => {
    expect(pruefe({ [`a2|${TAG_F}`]: WECHSEL("20:00") }, {}, {})).toBeUndefined();
    expect(postenWechselImDienst(betrieb({ [`a2|${TAG_F}`]: WECHSEL("20:00") }), betrieb({}), undefined)).toBeNull();
    expect(pruefe({ [`a2|${TAG_F}`]: WECHSEL("20:00") }, {}, { bekannt: false, dienstAm })).toBeUndefined();
  });
  it("Fehlertext: Tag und Dienstzeiten, kein Name; ein werfender Dienststand zählt als kein Dienst", () => {
    const g = pruefe({ [`a1|${TAG_F}`]: WECHSEL("20:00") });
    expect(g).toBe(`Postenwechsel am ${TAG_F}: die Zeitpunkte liegen nicht innerhalb des Dienstes (06:00–14:00 Uhr).`);
    const wirft = () => { throw new Error("kaputt"); };
    expect(postenZusammen(betrieb({ [`a1|${TAG_F}`]: WECHSEL("10:00") }), betrieb({}), { dienstAm: wirft }).grund).toMatch(/keinen Dienst/);
  });
});

describe("PW-4 Teil B — der echte Schreibweg (zusammenfuehren)", () => {
  const gesamt = (plan = {}) => {
    const g = branchenbestand({ pakete: ["sicherheit"], branchenmodule: { posten: { an: true } } });
    const m = g.mandanten[0];
    m.dienstarten = kopie(DIENSTARTEN);
    m.objekte = kopie(OBJEKTE);
    m.personen = [...m.personen, ...EXTRA.map(person)];
    m.abweichungen = kopie(ABW);
    m.abwesenheiten = kopie(UABW);
    m.postenPlan = plan;
    return g;
  };
  it("Leitung und Planung: ein Wechsel im Dienst wird gespeichert, einer außerhalb des Dienstes und einer ohne Dienst werden abgewiesen", () => {
    for (const r of ["LT", "PL"]) {
      const ok = schreibeAls(gesamt(), r, (m) => { m.postenPlan = { [`a1|${TAG_F}`]: WECHSEL("10:00") }; });
      expect(ok.verweigert, r).toBeUndefined();
      expect(ok.mandanten[0].postenPlan[`a1|${TAG_F}`], r).toEqual(WECHSEL("10:00"));
      const aus = schreibeAls(gesamt(), r, (m) => { m.postenPlan = { [`a1|${TAG_F}`]: WECHSEL("14:00") }; });
      expect(aus.verweigert, r).toMatch(/Postenwechsel am 2026-03-27: die Zeitpunkte liegen nicht innerhalb des Dienstes/);
      const frei = schreibeAls(gesamt(), r, (m) => { m.postenPlan = { [`a2|${TAG_F}`]: WECHSEL("10:00") }; });
      expect(frei.verweigert, r).toMatch(/keinen Dienst/);
    }
  });
  it("Nachtdienst über Mitternacht und Umstellungsnacht über den echten Weg", () => {
    expect(schreibeAls(gesamt(), "LT", (m) => { m.postenPlan = { [`a1|${MAERZ_NACHT}`]: WECHSEL("01:00") }; }).verweigert).toBeUndefined();
    expect(schreibeAls(gesamt(), "LT", (m) => { m.postenPlan = { [`a1|${OKT_NACHT}`]: WECHSEL("06:00") }; }).verweigert).toMatch(DIENST);
  });
  it("Altdaten: ein gespeicherter ungültiger Wechsel bleibt unverändert und blockiert weder Speichern noch andere Einträge", () => {
    const alt = { [`a2|${TAG_F}`]: WECHSEL("10:00") };                 // Person hat inzwischen keinen Dienst mehr
    const ok = schreibeAls(gesamt(alt), "LT", (m) => { m.postenPlan = { ...m.postenPlan, [`a1|${TAG_F}`]: "tor" }; });
    expect(ok.verweigert).toBeUndefined();
    expect(ok.mandanten[0].postenPlan[`a2|${TAG_F}`]).toEqual(WECHSEL("10:00"));
    const geaendert = schreibeAls(gesamt(alt), "LT", (m) => { m.postenPlan = { [`a2|${TAG_F}`]: WECHSEL("11:00") }; });
    expect(geaendert.verweigert).toMatch(/keinen Dienst/);
  });
  it("der Dienst, der im selben Schreibvorgang gesetzt wird, zählt (Abweichung und Wechsel zusammen)", () => {
    const ok = schreibeAls(gesamt(), "LT", (m) => { m.abweichungen["a2|2026-03-27"] = "F"; m.postenPlan = { [`a2|${TAG_F}`]: WECHSEL("10:00") }; });
    expect(ok.verweigert).toBeUndefined();
  });
  it("Modul „geplant“ (Fixture: Registry-Stand vor 2026-12-02): unverändert geschlossen, auch für einen gültigen Wechsel", () => {
    const GEPLANT = BRANCHENMODULE.map((x) => { const { abnahme, ...rest } = x; return { ...rest, status: "geplant" }; });
    const v = schreibeAlsEcht(gesamt(), "LT", (m) => { m.postenPlan = { [`a1|${TAG_F}`]: WECHSEL("10:00") }; }, { liste: GEPLANT });
    expect(v && v.verweigert).toMatch(/wirkt in diesem Betrieb nicht/);
  });
  it("Modul „vorläufig“ (echte Registry, Stand 2026-12-02: alle Module vorläufig aktiviert): ein gültiger Wechsel wird nicht wegen des Modulstands verweigert", () => {
    expect(BRANCHENMODULE.find((x) => x.id === "posten").status).toBe("vorlaeufig");
    const v = schreibeAlsEcht(gesamt(), "LT", (m) => { m.postenPlan = { [`a1|${TAG_F}`]: WECHSEL("10:00") }; });
    expect(v && v.verweigert).toBeUndefined();
  });
});

describe("PW-4 Teil C — Last: der Aufwand je Aufruf wächst nicht mit Einträgen × (Personen + Abwesenheiten) (C4)", () => {
  /* Vorher (Suche je Eintrag in Personen und Abwesenheiten): 20.000 Wechsel bei 400 Personen und 4.000 Abwesenheiten rund 10-mal so
     lang wie dieselbe Speicherung ohne Dienstprüfung; mit Maps je Aufruf rund 1,3-mal. Die Messung ist relativ (gleicher Lauf, gleiche
     Maschine) und nimmt je Seite den besseren von zwei Läufen; dazu eine weite absolute Grenze. */
  const PERSONEN = 400, ABWESENHEITEN = 4000, TAGE = 50;                       // 400 × 50 = 20.000 neue Wechsel
  const tagN = (n) => new Date(Date.UTC(2026, 2, 1 + n)).toISOString().slice(0, 10);
  const IDS = Array.from({ length: PERSONEN }, (_, i) => `x${i}`);
  const gross = () => {
    const m = betrieb({}, {});
    m.personen = [...m.personen, ...IDS.map(person)];
    // Abwesenheiten liegen zeitlich weit weg von den Wechseln: sie ändern das Ergebnis nicht, kosten aber bei jeder Suche je Eintrag
    m.abwesenheiten = Array.from({ length: ABWESENHEITEN }, (_, i) =>
      ({ id: `ab${i}`, personId: IDS[i % PERSONEN], von: "2025-01-01", bis: "2025-01-02", art: "U" }));
    return m;
  };
  const mitPlan = (m, plan) => {
    const neu = kopie(m); neu.postenPlan = plan;
    for (const k of Object.keys(plan)) neu.abweichungen[k] = "F";
    return neu;
  };
  const volltag = () => { const plan = {}; for (const id of IDS) for (let t = 0; t < TAGE; t++) plan[`${id}|${tagN(t)}`] = WECHSEL("10:00"); return plan; };
  const zeit = (f) => { const t0 = process.hrtime.bigint(); const r = f(); return { r, ms: Number(process.hrtime.bigint() - t0) / 1e6 }; };

  it("20.000 neue Wechsel bei 400 Personen und 4.000 Abwesenheiten: angenommen; Dienstprüfung höchstens ein Mehrfaches der Speicherung ohne sie", () => {
    const basis = gross();
    const alt = kopie(basis);
    const neu = mitPlan(basis, volltag());
    expect(Object.keys(neu.postenPlan)).toHaveLength(PERSONEN * TAGE);
    const lauf = (opt) => { const a = zeit(() => postenZusammen(neu, alt, opt)), b = zeit(() => postenZusammen(neu, alt, opt)); return { grund: a.r.grund ?? b.r.grund, ms: Math.min(a.ms, b.ms) }; };
    const ohne = lauf({});                                                    // Dienstprüfung aus: nur Form von Objekten und Postenplan
    const mit = lauf({ dienstAm });
    expect(ohne.grund).toBeUndefined();
    expect(mit.grund).toBeUndefined();
    expect(mit.ms, `mit ${mit.ms.toFixed(0)} ms, ohne ${ohne.ms.toFixed(0)} ms`).toBeLessThan(4 * Math.max(ohne.ms, 100));
    expect(mit.ms, "absolute Obergrenze").toBeLessThan(6000);
  }, 180000);

  it("im Großen weiter richtig: die Abwesenheit der richtigen Person zählt, ein Wechsel außerhalb des Dienstes wird abgewiesen, unbekannte Person und Gegenprobe", () => {
    const basis = gross();
    const tag = tagN(3);
    const plan = (id, ab = "10:00") => ({ [`${id}|${tag}`]: WECHSEL(ab) });
    const pruefeGross = (m, neuPlan) => postenZusammen(mitPlan(m, neuPlan), m, { dienstAm }).grund;
    expect(pruefeGross(basis, plan("x7")), "Gegenprobe: Dienst, keine Abwesenheit an dem Tag").toBeUndefined();
    const abw = (id) => ({ ...basis, abwesenheiten: [...basis.abwesenheiten, { id: "ab-x", personId: id, von: tagN(2), bis: tagN(4), art: "K" }] });
    expect(pruefeGross(abw("x7"), plan("x7")), "Abwesenheit von x7").toMatch(/keinen Dienst/);
    expect(pruefeGross(abw("x7"), plan("x8")), "Abwesenheit von x7 gilt nicht für x8").toBeUndefined();
    expect(pruefeGross(abw("x399"), plan("x399")), "letzte Person").toMatch(/keinen Dienst/);
    expect(pruefeGross(basis, plan("x399", "20:00")), "außerhalb des Dienstes").toMatch(/nicht innerhalb des Dienstes \(06:00–14:00 Uhr\)/);
    expect(pruefeGross(basis, plan("x400")), "Person gibt es nicht").toMatch(/keinen Dienst/);
    // Personenkennung doppelt: die erste zählt (wie die bisherige Suche)
    const doppelt = { ...basis, personen: [{ ...person("x7"), status: "gesperrt" }, ...basis.personen] };
    expect(pruefeGross(doppelt, plan("x7")), "erste gleiche Kennung ist gesperrt").toMatch(/keinen Dienst/);
  }, 120000);
});
