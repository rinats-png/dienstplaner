/* ==========================================================================
   E-KONTO-2 B: Startsaldo je Person `{ ab, stunden }` (Betreiberentscheidung 09.12.2026).
   Rechenregel: an das Jahr des Kontobeginns gebunden, ersetzt dort den Stundenübertrag (nie zusätzlich), zählt genau einmal
   (ab dem Folgejahr steckt er im Saldo zum 31.12.), rein abgeleitet. Abschluss: festgehalten in ue/sa.
   Schreibweg: nur org.edit, Kontobeginn nötig, nach einem Abschluss ab dem Kontobeginn gesperrt, Protokoll, Negativfälle je Rolle.
   Nur erfundene Daten; Uhr fest über mitTagesdatum.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { stundenkonto, kontoPrognose, kontoZeitraum, kontoJahresAnfang } from "../server/lib/engine/plan.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { istEinfrieren, sollZeitraum } from "../server/lib/isteinfrieren.mjs";
import { abschliessen } from "../server/lib/monatsabschluss.mjs";
import { zusammenfuehren, startsaldoZusammen, startsaldoEintragProtokollZeilen, kontobeginnZusammen } from "../server/lib/rechte.mjs";
import { kontobeginnVerwerfen } from "../server/lib/stundenkonto-beginn.mjs";
import { startsaldoEintrag, startsaldoFuerJahr, startsaldoSperre, jahresAnfang } from "../server/lib/stundenkonto-uebertrag.mjs";
import { kontoStandText } from "../src/lib/kontostand.js";
import { branchenbestand, schreibeAls } from "./hilfen/branchenbetrieb.mjs";
import { person, betrieb, plan, werktage } from "./hilfen/e-konto-bestand.mjs";

const r1 = (x) => Math.round(x * 10) / 10;
const WER = { rolle: "leitung", person: "l1", name: "L" };
const SA = (stunden, ab = "2026-11-01") => ({ startsaldo: { ab, stunden } });
/** Kontobeginn 01.11.2026, Plan Nov 2026 bis Jan 2027 (7,5 h gegen 8 h Soll je Werktag), Person mit Stundenübertrag `ue`. */
const mk = (sa, ue = 10, einst = {}) => betrieb({ kontobeginn: "2026-11-01", ...einst },
  plan([...werktage("2026-11"), ...werktage("2026-12"), ...werktage("2027-01")]),
  [person("a1", { stundenuebertrag: ue, ...(sa === undefined ? {} : SA(sa)) })]);
const dezMit = (m, anfang) => r1(anfang + 7.5 * (werktage("2026-11").length + werktage("2026-12").length)
  - sollZeitraum(m, m.personen[0], "2026-11-01", "2026-12-31"));

describe("Rechenregel", () => {
  it("ohne Eintrag: wie bisher (Stundenübertrag als Anfang, kein neues Feld im Ergebnis)", () => mitTagesdatum("2026-12-09", () => {
    const m = mk(undefined, 10);
    expect(kontoJahresAnfang(m, m.personen[0], 2026)).toEqual({ anfang: 10, art: "start" });
    expect(kontoPrognose(m, m.personen[0], "2026-12")).toBe(dezMit(m, 10));
  }));

  it("Startsaldo ersetzt den Stundenübertrag im Jahr des Kontobeginns (nie zusätzlich), Plus und Minus", () => mitTagesdatum("2026-12-09", () => {
    for (const sa of [20, -15, 0]) {
      const m = mk(sa, 10);
      const p = m.personen[0];
      expect(kontoJahresAnfang(m, p, 2026)).toEqual({ anfang: sa, art: "start", startsaldo: { ab: "2026-11-01", stunden: sa, ersetzt: 10 } });
      expect(kontoPrognose(m, p, "2026-12")).toBe(dezMit(m, sa));
      expect(kontoZeitraum(m, p, "2026-12").uebertrag).toBe(sa);
      if (sa !== 0) expect(kontoStandText(m, p, "2026-12")).toContain(`mit Startsaldo ${sa > 0 ? "+" : "−"}${Math.abs(sa)},0 h`);
      /* Gegenprobe: der Stundenübertrag 10 zählt nicht noch einmal. */
      expect(kontoPrognose(m, p, "2026-12")).not.toBe(dezMit(m, sa + 10));
    }
  }));

  it("Jahreswechsel: der Startsaldo geht genau einmal in den Saldo zum 31.12. ein und läuft mit ihm weiter", () => {
    const ohne = mk(undefined, 10), mit = mk(20, 10);
    mitTagesdatum("2027-01-31", () => {
      const d0 = kontoPrognose(ohne, ohne.personen[0], "2026-12"), d1 = kontoPrognose(mit, mit.personen[0], "2026-12");
      expect(r1(d1 - d0)).toBe(10);                                         // 20 statt 10
      expect(kontoJahresAnfang(mit, mit.personen[0], 2027)).toMatchObject({ art: "uebertrag", anfang: d1, vorjahr: d1, nichtUebertragen: 0 });
      expect("startsaldo" in kontoJahresAnfang(mit, mit.personen[0], 2027)).toBe(false);
      const j0 = stundenkonto(ohne, ohne.personen[0], "2027-01"), j1 = stundenkonto(mit, mit.personen[0], "2027-01");
      expect(r1(j1 - j0)).toBe(10);                                         // Unterschied bleibt 10, nicht 20 oder 30
      /* Wiederholte Rechnung auf Kopien (neuer Zwischenspeicher): derselbe Wert, kein zweiter Übertrag. */
      for (let i = 0; i < 3; i++) { const k = structuredClone(mit); expect(stundenkonto(k, k.personen[0], "2027-01")).toBe(j1); }
    });
    /* Auch zwei Jahreswechsel später (offene Jahre ohne Plan): der Abstand zur Rechnung ohne Startsaldo bleibt 10. */
    mitTagesdatum("2028-06-15", () => {
      expect(r1(stundenkonto(mit, mit.personen[0], "2028-05") - stundenkonto(ohne, ohne.personen[0], "2028-05"))).toBe(10);
    });
  });

  it("an das Jahr des Kontobeginns gebunden: anderes Jahr, anderer Kontobeginn, kein Kontobeginn, ungültige Form — kein Effekt", () => mitTagesdatum("2027-03-01", () => {
    const basis = kontoJahresAnfang(mk(undefined, 10), mk(undefined, 10).personen[0], 2026).anfang;
    /* ab in einem anderen Jahr als der Kontobeginn */
    const a = mk(undefined, 10); a.personen[0].startsaldo = { ab: "2027-02-01", stunden: 99 };
    expect(kontoJahresAnfang(a, a.personen[0], 2026)).toEqual({ anfang: basis, art: "start" });
    /* Kontobeginn später in 2027, Startsaldo gehört zu 2026 */
    const b = mk(undefined, 10, { kontobeginn: "2027-02-01" }); b.personen[0].startsaldo = { ab: "2026-11-01", stunden: 55 };
    expect(kontoJahresAnfang(b, b.personen[0], 2027)).toEqual({ anfang: 10, art: "start" });
    /* ohne Kontobeginn */
    const c = betrieb({}, {}, [person("a1", { stundenuebertrag: 10, ...SA(77) })]);
    expect(kontoJahresAnfang(c, c.personen[0], 2026)).toEqual({ anfang: 10, art: "start" });
    /* ungültige Form: Text, NaN, fehlender Tag */
    for (const x of [{ ab: "2026-11-01", stunden: "20" }, { ab: "2026-11-01", stunden: Number.NaN }, { stunden: 20 }, { ab: "2026-13-01", stunden: 20 }, null, 5, []]) {
      const d = mk(undefined, 10); d.personen[0].startsaldo = x;
      expect(startsaldoEintrag(d.personen[0]), JSON.stringify(x)).toBe(null);
      expect(kontoJahresAnfang(d, d.personen[0], 2026).anfang).toBe(10);
    }
  }));

  it("erstes Kontojahr 2027 (Kontobeginn 01.02.2027): Startsaldo ist der Anfang 2027, kein Konto im Vorjahr", () => mitTagesdatum("2027-03-01", () => {
    const m = betrieb({ kontobeginn: "2027-02-01" }, plan(werktage("2027-02")), [person("a1", { stundenuebertrag: 4, ...SA(12, "2027-02-01") })]);
    const ja = kontoJahresAnfang(m, m.personen[0], 2027);
    expect(ja).toMatchObject({ anfang: 12, art: "start", startsaldo: { ab: "2027-02-01", stunden: 12, ersetzt: 4 } });
    expect(startsaldoFuerJahr(m, m.personen[0], 2027)).toMatchObject({ stunden: 12 });
    expect(startsaldoFuerJahr(m, m.personen[0], 2026)).toBe(null);
  }));

  it("jahresAnfang: im Übertragsfall (Konto im Vorjahr) wirkt der Startsaldo nie", () => {
    const m = mk(20, 10);
    expect(jahresAnfang(m, m.personen[0], 2027, () => 33)).toMatchObject({ art: "uebertrag", anfang: 33 });
  });

  it("negativer Saldo über den Jahreswechsel: Minusstunden werden einmal übertragen (voller Übertrag)", () => mitTagesdatum("2027-01-31", () => {
    const m = mk(-40, 0);
    const dez = kontoPrognose(m, m.personen[0], "2026-12");
    expect(dez).toBeLessThan(-40);
    expect(kontoJahresAnfang(m, m.personen[0], 2027).anfang).toBe(dez);
  }));
});

describe("Abschluss: festgehalten", () => {
  const abschluss = (m, monat, heute) => {
    const r = abschliessen(m, { monat }, WER, new Date(`${heute}T10:00:00Z`), `ma-${monat}`, heute);
    expect(r.status, JSON.stringify(r.grund)).toBeUndefined();
    return r.mandant;
  };
  it("Monat mit Startsaldo: ue = Startsaldo, sa = { ab, h }, k gerechnet mit ihm; Person ohne Eintrag unverändert", () => {
    const m = mk(20, 10);
    m.personen.push(person("a2", { stundenuebertrag: 7 }));
    Object.assign(m.abweichungen, plan(werktage("2026-11"), "a2"));
    const f = istEinfrieren(m, "2026-11");
    expect(f["a1|2026-11"]).toMatchObject({ ue: 20, sa: { ab: "2026-11-01", h: 20 } });
    expect(f["a2|2026-11"].ue).toBe(7);
    expect("sa" in f["a2|2026-11"]).toBe(false);
    const x = abschluss(m, "2026-11", "2026-12-04");
    expect(x.istEingefroren["a1|2026-11"].k).toBe(mitTagesdatum("2026-12-04", () => kontoPrognose(m, m.personen[0], "2026-11")));
    /* Wiederholter Abschluss derselben Daten: dieselben Bytes (kein Doppelübertrag, nichts summiert sich). */
    expect(JSON.stringify(istEinfrieren(structuredClone(m), "2026-11"))).toBe(JSON.stringify(f));
  });

  it("Monat vor dem Kontobeginn: kein Konto, kein sa", () => {
    const m = mk(20, 10);
    Object.assign(m.abweichungen, plan(werktage("2026-10")));
    const f = istEinfrieren(m, "2026-10");
    expect(f["a1|2026-10"].k).toBe(null);
    expect("sa" in f["a1|2026-10"]).toBe(false);
  });

  it("Dezember und Januar abgeschlossen: Januar überträgt das eingefrorene Dezemberkonto, ohne sa und ohne den Startsaldo noch einmal", () => {
    const m = mk(20, 10);
    const dez = abschluss(m, "2026-12", "2027-01-04");
    const kDez = dez.istEingefroren["a1|2026-12"].k;
    expect(dez.istEingefroren["a1|2026-12"]).toMatchObject({ ue: 20, sa: { ab: "2026-11-01", h: 20 } });
    const jan = abschluss(dez, "2027-01", "2027-02-03");
    const e = jan.istEingefroren["a1|2027-01"];
    expect(e.uj.v).toBe(kDez);
    expect(e.ue).toBe(kDez);
    expect("sa" in e).toBe(false);
    /* Nach dem Abschluss rechnet der offene Februar mit demselben Anfang — der Startsaldo ist nicht noch einmal drin. */
    mitTagesdatum("2027-02-10", () => {
      expect(kontoJahresAnfang(jan, jan.personen[0], 2027).anfang).toBe(kDez);
      expect(stundenkonto(jan, jan.personen[0], "2027-01")).toBe(e.k);
    });
  });
});

describe("Sperre nach dem Abschluss", () => {
  it("startsaldoSperre: letzter Monat ab dem Kontobeginn mit Abschlussgeschichte; frühere Monate zählen nicht", () => {
    const geschichte = { monatsabschluss: { "2026-10": { abgeschlossen: true }, "2026-12": { abgeschlossen: false, verlauf: [{ art: "abschluss" }] } } };
    expect(startsaldoSperre(geschichte, "2026-11-01")).toBe("2026-12");
    expect(startsaldoSperre(geschichte, "2027-01-01")).toBe(null);
    expect(startsaldoSperre({ monatsabschluss: { "2026-10": { abgeschlossen: true } } }, "2026-11-01")).toBe(null);
    expect(startsaldoSperre({}, "2026-11-01")).toBe(null);
    expect(startsaldoSperre(geschichte, "kein-tag")).toBe(null);
  });
});

describe("Schreibweg (serverseitig)", () => {
  const JETZT = new Date("2026-12-09T10:00:00Z");
  const LEITUNG = { rolle: "leitung", person: "l1", betrieb: 0 };
  const fassung = (sa) => mk(undefined, 10, {}).personen.map((p) => (sa === undefined ? p : { ...p, startsaldo: sa }));
  const raum = (sa, extra = {}) => ({ ...mk(undefined, 10), personen: fassung(sa), ...extra });
  const a1 = (m) => m.personen.find((p) => p.id === "a1");

  it("Leitung setzt einen Startsaldo: Wann/Wer setzt der Server, mitgeschickte am/von zählen nicht; Protokoll alt → neu mit ersetztem Übertrag", () => {
    const r = startsaldoZusammen(raum(), raum({ ab: "2026-11-01", stunden: 12.5, am: "1999", von: "x" }), LEITUNG, "leitung", JETZT);
    expect(r.grund).toBeUndefined();
    expect(a1(r.mandant).startsaldo).toEqual({ ab: "2026-11-01", stunden: 12.5, am: "2026-12-09T10:00:00.000Z", von: "l1" });
    expect(startsaldoEintragProtokollZeilen({ mandanten: [raum()] }, { mandanten: [r.mandant] }))
      .toEqual(["Startsaldo Stundenkonto a1: kein Startsaldo → 12,5 h zum 2026-11-01 (ersetzt den Stundenübertrag 10 h) (Betrieb m1)"]);
    /* fehlt ab: gilt der Kontobeginn; Stunden werden auf 0,01 h gerundet. */
    const r2 = startsaldoZusammen(raum(), raum({ stunden: 3.456 }), LEITUNG, "leitung", JETZT);
    expect(a1(r2.mandant).startsaldo).toMatchObject({ ab: "2026-11-01", stunden: 3.46 });
    /* Unverändert (auch mit anderem am/von) bleibt der gespeicherte Stand mit seinem Wann/Wer. */
    const gespeichert = r.mandant;
    const r3 = startsaldoZusammen(gespeichert, raum({ ab: "2026-11-01", stunden: 12.5, am: "x", von: "y" }), LEITUNG, "leitung", new Date("2026-12-20T10:00:00Z"));
    expect(a1(r3.mandant).startsaldo).toEqual(a1(gespeichert).startsaldo);
    /* Ändern: neues Wann/Wer, Protokollzeile alt → neu. */
    const r4 = startsaldoZusammen(gespeichert, raum({ ab: "2026-11-01", stunden: -4 }), LEITUNG, "leitung", new Date("2026-12-20T10:00:00Z"));
    expect(a1(r4.mandant).startsaldo).toMatchObject({ stunden: -4, am: "2026-12-20T10:00:00.000Z" });
    expect(startsaldoEintragProtokollZeilen({ mandanten: [gespeichert] }, { mandanten: [r4.mandant] })[0]).toContain("12,5 h zum 2026-11-01 → -4 h zum 2026-11-01");
    /* Entfernen (null): wieder der Stundenübertrag. */
    const r5 = startsaldoZusammen(gespeichert, raum(null), LEITUNG, "leitung", JETZT);
    expect("startsaldo" in a1(r5.mandant)).toBe(false);
    expect(startsaldoEintragProtokollZeilen({ mandanten: [gespeichert] }, { mandanten: [r5.mandant] })[0]).toMatch(/→ kein Startsaldo/);
    /* Fehlt das Feld im Vollschreiben, bleibt der gespeicherte Stand. */
    const r6 = startsaldoZusammen(gespeichert, raum(), LEITUNG, "leitung", JETZT);
    expect(a1(r6.mandant).startsaldo).toEqual(a1(gespeichert).startsaldo);
  });

  it("abgewiesen: kein Kontobeginn, falscher Tag, keine Zahl, zu groß, anonymisiert", () => {
    const ohneKb = { ...raum(), einstellungen: { ruhezeit: 11, maxFolge: 6 } };
    const mitSa = (m, sa) => ({ ...m, personen: m.personen.map((p) => ({ ...p, startsaldo: sa })) });
    expect(startsaldoZusammen(ohneKb, mitSa(ohneKb, { ab: "2026-11-01", stunden: 5 }), LEITUNG, "leitung", JETZT).grund).toMatch(/zuerst der Beginn der Stundenkonten/);
    expect(startsaldoZusammen(raum(), mitSa(raum(), { ab: "2026-12-01", stunden: 5 }), LEITUNG, "leitung", JETZT).grund).toMatch(/gilt zum Kontobeginn \(2026-11-01\)/);
    for (const stunden of ["5", Number.NaN, null, undefined, {}, Infinity]) {
      expect(startsaldoZusammen(raum(), mitSa(raum(), { ab: "2026-11-01", stunden }), LEITUNG, "leitung", JETZT).grund, String(stunden)).toMatch(/Zahl in Stunden/);
    }
    expect(startsaldoZusammen(raum(), mitSa(raum(), { ab: "2026-11-01", stunden: 10001 }), LEITUNG, "leitung", JETZT).grund).toMatch(/höchstens 10000/);
    expect(startsaldoZusammen(raum(), mitSa(raum(), "abc"), LEITUNG, "leitung", JETZT).grund).toMatch(/Zahl in Stunden/);
    const anon = { ...raum(), personen: [{ ...person("a1"), anonym: true }] };
    expect(startsaldoZusammen(anon, mitSa(anon, { ab: "2026-11-01", stunden: 5 }), LEITUNG, "leitung", JETZT).grund).toMatch(/anonymisiert/);
  });

  it("gesperrt nach einem Abschluss ab dem Kontobeginn: Ändern, Setzen und Entfernen", () => {
    const sa = { ab: "2026-11-01", stunden: 8, am: "a", von: "l1" };
    for (const geschichte of [{ "2026-11": { abgeschlossen: true } }, { "2027-01": { abgeschlossen: false, verlauf: [{ art: "abschluss" }] } }]) {
      const gesperrt = raum(sa, { monatsabschluss: geschichte });
      expect(startsaldoZusammen(gesperrt, { ...gesperrt, personen: fassung({ ab: "2026-11-01", stunden: 9 }) }, LEITUNG, "leitung", JETZT).grund).toMatch(/nicht mehr ändern.*Monat 20/);
      expect(startsaldoZusammen(gesperrt, { ...gesperrt, personen: fassung(null) }, LEITUNG, "leitung", JETZT).grund).toMatch(/nicht mehr ändern/);
      const ohne = raum(undefined, { monatsabschluss: geschichte });
      expect(startsaldoZusammen(ohne, { ...ohne, personen: fassung({ ab: "2026-11-01", stunden: 9 }) }, LEITUNG, "leitung", JETZT).grund).toMatch(/nicht mehr ändern/);
      /* unverändert mitgeschickt: kein Fehler */
      expect(startsaldoZusammen(gesperrt, { ...gesperrt, personen: fassung(sa) }, LEITUNG, "leitung", JETZT).grund).toBeUndefined();
    }
    /* Ein Abschluss VOR dem Kontobeginn sperrt nicht. */
    const frueh = raum(undefined, { monatsabschluss: { "2026-10": { abgeschlossen: true } } });
    expect(startsaldoZusammen(frueh, { ...frueh, personen: fassung({ ab: "2026-11-01", stunden: 9 }) }, LEITUNG, "leitung", JETZT).grund).toBeUndefined();
  });

  it("Rollen ohne org.edit: gespeicherter Stand bleibt (Planung, Schichtverantwortung, Beschäftigte, Betriebsrat)", () => {
    const gespeichert = raum({ ab: "2026-11-01", stunden: 8, am: "a", von: "l1" });
    for (const rolle of ["planer", "subplaner", "mitarbeiter", "betriebsrat"]) {
      const r = startsaldoZusammen(gespeichert, { ...gespeichert, personen: fassung({ ab: "2026-11-01", stunden: 999 }) }, { rolle, person: "x", betrieb: 0 }, rolle, JETZT);
      expect(a1(r.mandant).startsaldo, rolle).toEqual({ ab: "2026-11-01", stunden: 8, am: "a", von: "l1" });
      const r2 = startsaldoZusammen(raum(), { ...raum(), personen: fassung({ ab: "2026-11-01", stunden: 999 }) }, { rolle, person: "x", betrieb: 0 }, rolle, JETZT);
      expect("startsaldo" in a1(r2.mandant), rolle).toBe(false);
      const r3 = startsaldoZusammen(gespeichert, { ...gespeichert, personen: fassung(null) }, { rolle, person: "x", betrieb: 0 }, rolle, JETZT);
      expect(a1(r3.mandant).startsaldo, `${rolle} entfernen`).toEqual({ ab: "2026-11-01", stunden: 8, am: "a", von: "l1" });
    }
  });

  it("Kontobeginn verschieben, solange ein Startsaldo am bisherigen Tag hängt: abgewiesen; ohne Startsaldo wie bisher", () => {
    const altM = raum({ ab: "2026-11-01", stunden: 8, am: "a", von: "l1" });
    const neuM = { ...altM, einstellungen: { ...altM.einstellungen, kontobeginn: "2026-12-01" } };
    expect(kontobeginnZusammen(altM, neuM, LEITUNG, "leitung", JETZT).grund).toMatch(/Startsalden/);
    const ohne = raum();
    expect(kontobeginnZusammen(ohne, { ...ohne, einstellungen: { ...ohne.einstellungen, kontobeginn: "2026-12-01" } }, LEITUNG, "leitung", JETZT).grund).toBeUndefined();
    /* Entfernt die Leitung zuerst den Startsaldo (eigene Speicherung), geht das Verschieben. */
    const frei = startsaldoZusammen(altM, { ...altM, personen: fassung(null) }, LEITUNG, "leitung", JETZT).mandant;
    expect(kontobeginnZusammen(frei, { ...frei, einstellungen: { ...frei.einstellungen, kontobeginn: "2026-12-01" } }, LEITUNG, "leitung", JETZT).grund).toBeUndefined();
  });

  it("neuer Betrieb (Betreiber-Neuanlage, bestand-anlegen) bringt keinen Startsaldo mit", () => {
    const m = raum({ ab: "2026-11-01", stunden: 8 });
    const aus = kontobeginnVerwerfen(m);
    expect("startsaldo" in aus.personen[0]).toBe(false);
    expect("kontobeginn" in aus.einstellungen).toBe(false);
    /* ohne Startsaldo und ohne Kontobeginn: dasselbe Objekt (byte-gleich) */
    const leer = betrieb({}, {}, [person("a1")]);
    expect(kontobeginnVerwerfen(leer)).toBe(leer);
  });
});

describe("Schreibweg über zusammenfuehren je Rolle (Negativtests)", () => {
  const gesamt = (sa) => {
    const g = branchenbestand();
    g.mandanten[0].einstellungen.kontobeginn = "2026-11-01";
    if (sa) g.mandanten[0].personen.find((p) => p.id === "a1").startsaldo = sa;
    return g;
  };
  const setzen = (g, rolle, wert) => schreibeAls(g, rolle, (m) => {
    const p = m.personen.find((x) => x.id === "a1");
    if (p) p.startsaldo = wert;
  });
  const gespeichert = (aus, id = "a1") => (!aus || aus.verweigert ? "verweigert" : aus.mandanten[0].personen.find((p) => p.id === id)?.startsaldo);
  const WERT = { ab: "2026-11-01", stunden: 25 };

  it("Leitung speichert, wann/wer vom Server", () => {
    const aus = setzen(gesamt(), "LT", WERT);
    expect(aus.verweigert, aus.verweigert).toBeFalsy();
    expect(gespeichert(aus)).toMatchObject({ ab: "2026-11-01", stunden: 25, von: "l1" });
    expect(typeof gespeichert(aus).am).toBe("string");
  });

  it("Planung, Schichtverantwortung, Beschäftigte und Betriebsrat: nichts gespeichert, nichts verändert (still behalten oder abgewiesen)", () => {
    const unveraendert = (aus, erwartet) => {
      const g = gespeichert(aus);
      return g === "verweigert" || JSON.stringify(g) === JSON.stringify(erwartet);
    };
    for (const r of ["PL", "SV", "MA", "BR"]) {
      expect(unveraendert(setzen(gesamt(), r, WERT), undefined), `${r} setzen`).toBe(true);
      const alt = { ab: "2026-11-01", stunden: 3, am: "a", von: "l1" };
      expect(unveraendert(setzen(gesamt(alt), r, { ab: "2026-11-01", stunden: 99 }), alt), `${r} ändern`).toBe(true);
      expect(unveraendert(setzen(gesamt(alt), r, null), alt), `${r} entfernen`).toBe(true);
    }
    /* Die Planung (Voll-Schreibweg) behält still; die Leitung speichert dieselbe Änderung. */
    expect(gespeichert(setzen(gesamt(), "PL", WERT))).toBeUndefined();
    expect(gespeichert(setzen(gesamt(), "LT", WERT))).toMatchObject({ stunden: 25 });
  });

  it("Beschäftigte ändern ihren eigenen Startsaldo nicht (auch nicht über die eigene Person)", () => {
    const alt = { ab: "2026-11-01", stunden: 3, am: "a", von: "l1" };
    const g = gespeichert(setzen(gesamt(alt), "MA", { ab: "2026-11-01", stunden: -500 }));
    expect(g === "verweigert" || JSON.stringify(g) === JSON.stringify(alt)).toBe(true);
  });

  it("Kundenrolle (Altrolle mit org.edit wie die Leitung) und Demo-Planung: Kunde darf wie beim Kontobeginn, Planung mit demo-Merkmal nicht", () => {
    const kd = setzen(gesamt(), "KD", WERT);
    expect(kd.verweigert).toBeFalsy();
    expect(gespeichert(kd)).toMatchObject({ stunden: 25 });
    const g = gesamt();
    const s = { rolle: "planer", person: "p1", betrieb: 0, demo: true };
    const klon = JSON.parse(JSON.stringify(g)); klon.mandanten[0].personen.find((p) => p.id === "a1").startsaldo = WERT;
    const aus = zusammenfuehren(g, klon, s);
    expect(gespeichert(aus)).toBeUndefined();
  });

  it("anderer Betrieb im selben Raum: die Leitung des ersten Betriebs ändert dort nichts", () => {
    const g = gesamt();
    const zweiter = JSON.parse(JSON.stringify(g.mandanten[0])); zweiter.id = "m2"; zweiter.name = "Zweiter";
    g.mandanten.push(zweiter);
    const klon = JSON.parse(JSON.stringify(g));
    klon.mandanten[1].personen.find((p) => p.id === "a1").startsaldo = WERT;
    const aus = zusammenfuehren(g, klon, { rolle: "leitung", person: "l1", betrieb: 0 });
    const m2 = aus.verweigert ? null : aus.mandanten[1];
    expect(m2 ? m2.personen.find((p) => p.id === "a1").startsaldo : undefined).toBeUndefined();
  });

  it("kein Kontobeginn: auch die Leitung kann keinen Startsaldo setzen", () => {
    const g = gesamt(); delete g.mandanten[0].einstellungen.kontobeginn;
    expect(setzen(g, "LT", WERT).verweigert).toMatch(/Beginn der Stundenkonten/);
  });

  it("gesperrt nach Abschluss ab dem Kontobeginn über den ganzen Speicherweg", () => {
    const g = gesamt({ ab: "2026-11-01", stunden: 3, am: "a", von: "l1" });
    g.mandanten[0].monatsabschluss = { "2026-11": { abgeschlossen: true } };
    expect(setzen(g, "LT", { ab: "2026-11-01", stunden: 4 }).verweigert).toMatch(/nicht mehr ändern/);
    expect(setzen(g, "LT", null).verweigert).toMatch(/nicht mehr ändern/);
  });
});

describe("Verdrahtung", () => {
  const lies = (d) => readFileSync(new URL(d, import.meta.url), "utf8");
  it("Protokoll beim Speichern und bei der Wiederherstellung; Startsaldo in den Sichtlisten; Karte und Aktion", () => {
    const daten = lies("../server/funktionen/daten.mjs");
    expect(daten).toContain('startsaldoEintragProtokollZeilen(jetzt ? jetzt.bestand : null, zuSchreiben)) await protokoll("schreiben", ks, "startsaldo-konto"');
    expect(daten).toContain("startsaldoEintragProtokollZeilen(jetztGelesen.bestand, w.bestand)");
    const sicht = lies("../server/lib/sicht.mjs");
    expect((sicht.match(/"stundenuebertrag", "startsaldo"/g) || []).length).toBe(2);
    expect(lies("../server/lib/engine/planer-uebernahme.mjs")).toContain('"stundenuebertrag", "startsaldo"');
    const karte = lies("../src/ansichten/offline-schalter.jsx");
    expect(karte).toContain("Startsalden der Stundenkonten");
    expect(karte).toContain("Er zählt genau einmal, im Jahr des Kontobeginns, und ersetzt dort den bisherigen Stundenübertrag");
    expect(karte).toContain("akt.setzeStartsaldo(");
    expect(lies("../src/app/aktionen/stammdaten.js")).toContain("setzeStartsaldo:");
    expect(lies("../server/lib/auskunft.mjs")).toContain("sa: \"Startsaldo aus der Zeit vor CENTRIC");
  });
});
