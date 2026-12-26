/* ==========================================================================
   E-KONTO-3 A: Stundenkonto über den Jahreswechsel (docs/acc45/E-KONTO-3-ENTWURF.md).
   Voller Übertrag als Vorgabe; je Jahr Grenze (+/−) oder Neustart; nichts still gekappt; Stundenübertrag nur einmal;
   rein abgeleitet (wiederholte Rechnung ohne Doppelübertrag); Abschluss, Wiederöffnen, Korrektur; Löschlauf und
   Rollenschutz fail-closed; Schreibweg nur org.edit. Uhr: mitTagesdatum (fest), keine echte Zeit.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { stundenkonto, kontoPrognose, kontoZeitraum, kontoJahresAnfang, sollStunden } from "../server/lib/engine/plan.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { istEinfrieren, sollZeitraum, datevHinweise } from "../server/lib/isteinfrieren.mjs";
import { uebertragZusammen, uebertragProtokollZeilen, zusammenfuehren, startsaldoFehler, startsaldoProtokollZeilen, startsaldoWertFehler } from "../server/lib/rechte.mjs";
import { abschliessen, wiederoeffnen, folgemonateKennzeichnen } from "../server/lib/monatsabschluss.mjs";
import { kontobeginnVerwerfen } from "../server/lib/stundenkonto-beginn.mjs";
import { regelFuer, regelAnwenden, regelFehler, geraeumtVor, jahresAnfang } from "../server/lib/stundenkonto-uebertrag.mjs";
import { kontoStandText } from "../src/lib/kontostand.js";
import { readFileSync } from "node:fs";

const person = (id, extra = {}) => ({ id, vorname: "V", nachname: `N-${id}`, rolle: "mitarbeiter", bereich: "e1", status: "aktiv",
  eintritt: "2020-01-01", austritt: null, wochenstunden: 40, stundenuebertrag: 0, qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const betrieb = (einst = {}, abweichungen = {}, personen = [person("a1")]) => ({ id: "m1", name: "Haus", branche: "pflege",
  bundesland: "BE", status: "aktiv", einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
  zyklus: ["-"], anker: "2026-01-05", zyklusLaenge: 1, gruppen: [], einstellungen: { ruhezeit: 11, maxFolge: 6, ...einst },
  personen, abweichungen, erfassung: {}, einstempeln: {}, wuensche: [], anfragen: [], nachrichten: [], abwesenheiten: [],
  freigaben: {}, bestaetigungen: [], protokoll: [] });
const r1 = (x) => Math.round(x * 10) / 10;
const plan = (tage, pid = "a1") => Object.fromEntries(tage.map((d) => [`${pid}|${d}`, "F"]));
/** Alle Werktage eines Monats als Frühdienst (7,5 h gegen 8 h Soll: −0,5 h je Tag). */
const werktage = (ym) => {
  const [j, mo] = ym.split("-").map(Number); const n = new Date(Date.UTC(j, mo, 0)).getUTCDate(); const aus = [];
  for (let i = 1; i <= n; i++) { const d = `${ym}-${String(i).padStart(2, "0")}`; const w = new Date(`${d}T12:00:00Z`).getUTCDay(); if (w > 0 && w < 6) aus.push(d); }
  return aus;
};
const kontoBis = (m, p, ab, bis) => r1(sollZeitraum(m, p, ab, bis));
const WER = { rolle: "leitung", person: "l1", name: "L" };

describe("Rechenregel", () => {
  it("Regeln: voll als Vorgabe, Grenzen gelten bis zur nächsten Regel, Neustart nur im eigenen Jahr", () => {
    const m = betrieb({ stundenkontoUebertrag: { 2027: { art: "grenzen", plus: 40, minus: 20 }, 2028: { art: "neustart" }, 2030: { art: "voll" } } });
    expect(regelFuer(betrieb(), 2027)).toMatchObject({ art: "voll", quelle: null });
    expect(regelFuer(m, 2027)).toMatchObject({ art: "grenzen", plus: 40, minus: 20 });
    expect(regelFuer(m, 2028)).toMatchObject({ art: "neustart" });
    expect(regelFuer(m, 2029)).toMatchObject({ art: "grenzen", plus: 40, minus: 20, quelle: "2027" });
    expect(regelFuer(m, 2030)).toMatchObject({ art: "voll" });
    /* Zahlenbeispiele aus dem Entwurf. */
    const g = { art: "grenzen", plus: 40, minus: 20 };
    expect(regelAnwenden(52.5, { art: "voll" })).toEqual({ anfang: 52.5, nichtUebertragen: 0 });
    expect(regelAnwenden(52.5, g)).toEqual({ anfang: 40, nichtUebertragen: 12.5 });
    expect(regelAnwenden(-35, g)).toEqual({ anfang: -20, nichtUebertragen: -15 });
    expect(regelAnwenden(-35, { art: "grenzen", plus: 40, minus: null })).toEqual({ anfang: -35, nichtUebertragen: 0 });
    expect(regelAnwenden(52.5, { art: "neustart" })).toEqual({ anfang: 0, nichtUebertragen: 52.5 });
    /* Ungültige Einträge zählen nicht (voller Übertrag), Jahre vor 2027 auch nicht. */
    expect(regelFuer(betrieb({ stundenkontoUebertrag: { 2027: { art: "grenzen", plus: "40" }, 2026: { art: "neustart" } } }), 2027).art).toBe("voll");
    expect(regelFehler({ art: "grenzen" })).toMatch(/Plus- oder Minusstunden/);
    expect(regelFehler({ art: "grenzen", plus: -1 })).toMatch(/0 bis/);
    expect(regelFehler({ art: "kappen" })).toMatch(/voll/);
  });

  it("bis 2026 unverändert: jedes Jahr beginnt beim Stundenübertrag", () => mitTagesdatum("2026-12-08", () => {
    const m = betrieb({}, {}, [person("a1", { stundenuebertrag: 10 })]);
    const p = m.personen[0];
    expect(kontoJahresAnfang(m, p, 2026)).toEqual({ anfang: 10, art: "start" });
    expect(kontoJahresAnfang(m, p, 2025)).toEqual({ anfang: 10, art: "start" });
    expect(kontoZeitraum(m, p, "2026-12").uebertrag).toBe(10);
  }));

  it("voller Übertrag 2026 → 2027 (Kontobeginn 01.12.2026): Startsaldo genau einmal, Plus- und Minusstunden", () => {
    for (const ue of [10, -10, 0]) {
      const m = betrieb({ kontobeginn: "2026-12-01" }, plan([...werktage("2026-12"), ...werktage("2027-01")]), [person("a1", { stundenuebertrag: ue })]);
      const p = m.personen[0];
      const dez = r1(ue + 7.5 * werktage("2026-12").length - kontoBis(m, p, "2026-12-01", "2026-12-31"));
      mitTagesdatum("2027-01-31", () => {
        expect(kontoPrognose(m, p, "2026-12")).toBe(dez);
        expect(kontoJahresAnfang(m, p, 2027)).toMatchObject({ anfang: dez, art: "uebertrag", vorjahr: dez, nichtUebertragen: 0 });
        /* Januar = Endsaldo 2026 + (Ist − Soll) Januar — der Stundenübertrag nicht noch einmal. */
        const jan = r1(dez + 7.5 * werktage("2027-01").length - sollStunden(m, p, "2027-01"));
        expect(stundenkonto(m, p, "2027-01")).toBe(jan);
        expect(kontoStandText(m, p, "2027-01")).toContain(`Übertrag aus 2026: ${dez >= 0 ? "+" : "−"}`);
        expect(kontoStandText(m, p, "2027-01")).not.toContain("nicht übertragen");
        /* Wiederholte Rechnung (neue Kopie, neuer Zwischenspeicher): derselbe Wert, kein zweiter Übertrag. */
        const k = structuredClone(m);
        expect(stundenkonto(k, k.personen[0], "2027-01")).toBe(jan);
        expect(stundenkonto(k, k.personen[0], "2027-01")).toBe(jan);
      });
    }
  });

  it("Grenzen und Neustart: Gekapptes bleibt als „nicht übertragen“ ausgewiesen; Neustart nur ein Jahr; Kette über drei Jahre", () => {
    const tage = [...werktage("2026-12"), ...werktage("2027-12")];
    const ue = 50;
    const mit = (regeln) => betrieb({ kontobeginn: "2026-12-01", stundenkontoUebertrag: regeln }, plan(tage), [person("a1", { stundenuebertrag: ue })]);
    const voll = mit({});
    const p = voll.personen[0];
    mitTagesdatum("2028-03-01", () => {
      const e26 = kontoPrognose(voll, p, "2026-12");
      expect(e26).toBeGreaterThan(40);
      const m = mit({ 2027: { art: "grenzen", plus: 40, minus: 5 } });
      const a27 = kontoJahresAnfang(m, m.personen[0], 2027);
      expect(a27).toMatchObject({ anfang: 40, vorjahr: e26, nichtUebertragen: r1(e26 - 40) });
      expect(kontoStandText(m, m.personen[0], "2027-06")).toContain("nicht übertragen: +");
      expect(kontoStandText(m, m.personen[0], "2027-06")).toContain("höchstens +40 h");
      /* 2027 ohne Dienste bis November: das Konto fällt weit ins Minus — 2028 greift die Minusgrenze (die Regel von 2027 gilt weiter). */
      const e27 = kontoPrognose(m, m.personen[0], "2027-12");
      expect(e27).toBeLessThan(-5);
      expect(kontoJahresAnfang(m, m.personen[0], 2028)).toMatchObject({ anfang: -5, vorjahr: e27, nichtUebertragen: r1(e27 + 5) });
      /* Neustart 2028: Anfang 0, das ganze Minus ausgewiesen; 2027 bleibt mit seiner Grenze. */
      const n = mit({ 2027: { art: "grenzen", plus: 40, minus: 5 }, 2028: { art: "neustart" } });
      expect(kontoJahresAnfang(n, n.personen[0], 2028)).toMatchObject({ anfang: 0, nichtUebertragen: e27 });
      expect(kontoJahresAnfang(n, n.personen[0], 2027)).toEqual(a27);
      /* Ohne Regel: voller Übertrag über beide Jahreswechsel. */
      expect(kontoJahresAnfang(voll, p, 2028).anfang).toBe(kontoPrognose(voll, p, "2027-12"));
    });
  });

  it("kein Konto im Vorjahr (Kontobeginn oder Eintritt erst 2027): Startsaldo, keine Grenze darauf", () => mitTagesdatum("2027-03-01", () => {
    const regeln = { 2027: { art: "neustart" } };
    const kb = betrieb({ kontobeginn: "2027-02-01", stundenkontoUebertrag: regeln }, {}, [person("a1", { stundenuebertrag: 12 })]);
    expect(kontoJahresAnfang(kb, kb.personen[0], 2027)).toEqual({ anfang: 12, art: "start" });
    const ein = betrieb({ kontobeginn: "2026-06-01", stundenkontoUebertrag: regeln }, {},
      [person("a1", { stundenuebertrag: 12, eintritt: "2027-01-15", zugehoerigkeit: [{ ab: "2027-01-15", einheitId: "e1" }] })]);
    expect(kontoJahresAnfang(ein, ein.personen[0], 2027)).toEqual({ anfang: 12, art: "start" });
  }));

  it("Bestandsbetrieb ohne Kontobeginn: 2026 ab 1. Januar, voller Übertrag ins Jahr 2027 (sichtbar, nicht still)", () => mitTagesdatum("2027-01-05", () => {
    const m = betrieb();
    const p = m.personen[0];
    const e26 = kontoPrognose(m, p, "2026-12");
    expect(e26).toBeLessThan(-1000);
    expect(kontoJahresAnfang(m, p, 2027)).toMatchObject({ art: "uebertrag", anfang: e26 });
    expect(kontoStandText(m, p, "2027-01")).toContain("Übertrag aus 2026: −");
  }));

  it("Löschlauf: offenes Vorjahr vor dem geräumten Zeitraum wird nicht geschätzt (null); abgeschlossener Dezember trägt", () => {
    const m = betrieb({ kontobeginn: "2026-12-01" }, plan(werktage("2026-12")));
    const geraeumt = { ...m, aufbewahrung: { plandatenMonate: 24, zuletztGeraeumt: "2029-01-10" } };
    expect(geraeumtVor(geraeumt)).toBe("2027-01-10");
    mitTagesdatum("2029-01-10", () => {
      expect(kontoJahresAnfang(geraeumt, geraeumt.personen[0], 2028)).toBe(null);
      expect(stundenkonto(geraeumt, geraeumt.personen[0], "2029-01")).toBe(null);
    });
    /* Vor dem Lauf rechnet dasselbe Vorjahr. */
    mitTagesdatum("2029-01-10", () => expect(kontoJahresAnfang(m, m.personen[0], 2028)).not.toBe(null));
  });

  it("Rollenschutz: Wer das Ist des Vorjahres nicht sehen darf, bekommt kein Konto (statt eines Werts ohne Vorjahr)", () => mitTagesdatum("2027-02-01", () => {
    const m = { ...betrieb({ kontobeginn: "2026-12-01" }, plan(werktage("2026-12"))),
      sichtIstDaten: { umfang: "personen", personen: ["a1"], zeitraeume: { a1: [{ von: "2027-01-01", bis: "2027-12-31" }] } } };
    expect(stundenkonto(m, m.personen[0], "2027-01")).toBe(null);
    expect(kontoZeitraum(m, m.personen[0], "2027-01").uebertrag).toBe(null);
  }));

  it("jahresAnfang: nicht rechenbarer Vorjahressaldo ergibt null, nie 0", () => {
    const m = betrieb({ kontobeginn: "2026-12-01" });
    expect(jahresAnfang(m, m.personen[0], 2027, () => null)).toBe(null);
    expect(jahresAnfang(m, m.personen[0], 2027, () => Number.NaN)).toBe(null);
  });
});

describe("Abschluss, Wiederöffnen, Korrektur", () => {
  const JETZT = new Date("2027-02-03T10:00:00Z");
  let nr = 0;
  const zu = (m, monat, heute = "2027-02-03", jetzt = JETZT) => {
    const r = abschliessen(m, { monat }, WER, jetzt, `ma-${monat}-${++nr}`, heute);
    expect(r.status, JSON.stringify(r.grund)).toBeUndefined();
    return r.mandant;
  };
  const basis = () => betrieb({ kontobeginn: "2026-12-01", stundenkontoUebertrag: { 2027: { art: "grenzen", plus: 5, minus: null } } },
    plan([...werktage("2026-12"), ...werktage("2027-01")]), [person("a1", { stundenuebertrag: 30 })]);

  it("Januar 2027 abgeschlossen bei offenem Dezember: ue = Anfang, uj mit Vorjahr und nicht Übertragenem, vo nennt den Dezember", () => {
    const m = basis();
    const p = m.personen[0];
    const x = zu(m, "2027-01");
    const e = x.istEingefroren["a1|2027-01"], b = x.istEingefroren["*|2027-01"];
    const ja = mitTagesdatum("2027-02-03", () => kontoJahresAnfang(m, p, 2027));
    expect(ja.anfang).toBe(5);
    expect(e.ue).toBe(5);
    expect(e.uj).toEqual({ v: ja.vorjahr, n: r1(ja.vorjahr - 5), r: "grenzen +5/-∞" });
    expect(b.ja).toBe("grenzen +5/-∞");
    expect(b.vo).toContain("2026-12");
    /* Freeze und Oberfläche rechnen dasselbe Konto. */
    expect(e.k).toBe(mitTagesdatum("2027-02-03", () => kontoPrognose(m, p, "2027-01")));
    expect(datevHinweise(x, "2027-01").vormonateOffen).toContain("2026-12");
    expect(datevHinweise(x, "2027-01").uebertragJahreswechsel).toBe(false);
  });

  it("Dezember abgeschlossen: Januar überträgt sein eingefrorenes Konto; Wiederöffnen und Korrektur ändern offene Monate, nicht den abgeschlossenen Januar", () => {
    const m = basis();
    const dez = zu(m, "2026-12", "2027-01-04", new Date("2027-01-04T10:00:00Z"));
    const kDez = dez.istEingefroren["a1|2026-12"].k;
    expect(dez.istEingefroren["a1|2026-12"].uj).toBeUndefined();   // 2026: kein Übertrag aus 2025
    expect(dez.istEingefroren["*|2026-12"].ja).toBeUndefined();
    const jan = zu(dez, "2027-01");
    expect(jan.istEingefroren["a1|2027-01"].uj.v).toBe(kDez);
    expect(jan.istEingefroren["*|2027-01"].vs).toHaveProperty("2026-12");
    const kJan = jan.istEingefroren["a1|2027-01"].k;
    /* Dezember wiederöffnen und einen Dienst streichen. */
    const w = wiederoeffnen(jan, { monat: "2026-12", grund: "Dienst am 01.12. war nicht geleistet" }, WER, JETZT, "wo-1");
    expect(w.status, JSON.stringify(w.grund)).toBeUndefined();
    const geaendert = { ...w.mandant, abweichungen: { ...w.mandant.abweichungen } };
    delete geaendert.abweichungen["a1|2026-12-01"];
    /* Grenze +5 h: der Vorjahressaldo sinkt um 7,5 h — bleibt er über +5, bleibt auch der Anfang 5. Ohne Grenze sinkt der Anfang mit. */
    const ohneGrenze = { ...geaendert, einstellungen: { ...geaendert.einstellungen, stundenkontoUebertrag: {} } };
    mitTagesdatum("2027-02-03", () => {
      const p = geaendert.personen[0];
      expect(kontoJahresAnfang(geaendert, p, 2027).vorjahr).toBe(r1(kDez - 7.5));
      expect(kontoJahresAnfang(ohneGrenze, p, 2027).anfang).toBe(r1(kDez - 7.5));
      /* Der abgeschlossene Januar bleibt, wie er war. */
      expect(stundenkonto(ohneGrenze, p, "2027-01")).toBe(kJan);
      /* Februar (offen) rechnet mit dem neuen Vorjahr. */
      expect(stundenkonto(ohneGrenze, p, "2027-02")).toBe(r1(kontoJahresAnfang(ohneGrenze, p, 2027).anfang
        + 7.5 * werktage("2027-01").length - sollStunden(ohneGrenze, p, "2027-01") - sollZeitraum(ohneGrenze, p, "2027-02-01", "2027-02-03")));
    });
    /* Dezember neu abgeschlossen: Die Lohnausgabe des Januars meldet den geänderten Vormonat. */
    const neu = zu({ ...ohneGrenze, einstellungen: geaendert.einstellungen }, "2026-12");
    expect(datevHinweise(neu, "2027-01").vormonatGeaendert).toEqual(["2026-12"]);
  });

  it("wiederholte Abschlüsse desselben Monats: derselbe Übertrag (kein Doppelübertrag)", () => {
    const m = basis();
    const a = istEinfrieren(m, "2027-01")["a1|2027-01"];
    const b = istEinfrieren(structuredClone(m), "2027-01")["a1|2027-01"];
    expect(b).toEqual(a);
  });

  it("2026 bleibt byte-gleich: Abschluss eines Monats 2026 ohne ja/uj", () => {
    const m = betrieb({}, plan(["2026-10-01"]), [person("a1", { stundenuebertrag: 3 })]);
    const f = istEinfrieren(m, "2026-10");
    expect(f["a1|2026-10"].ue).toBe(3);
    expect("uj" in f["a1|2026-10"]).toBe(false);
    expect("ja" in f["*|2026-10"]).toBe(false);
  });

  it("N1: ein wiedergeöffneter Monat vor dem heutigen Kontobeginn rechnet mit seiner Grundlage (kontobasis), nicht „beginnt am“", () => {
    const m = betrieb({}, plan(["2026-10-01"]));
    const r = abschliessen(m, { monat: "2026-10" }, WER, new Date("2026-11-05T10:00:00Z"), "ma-1", "2026-11-05");
    const k = r.mandant.istEingefroren["a1|2026-10"].k;
    const w = wiederoeffnen(r.mandant, { monat: "2026-10", grund: "Nachtrag eines vergessenen Stempels" }, WER, new Date("2026-11-06T10:00:00Z"), "wo-1");
    const spaeter = { ...w.mandant, einstellungen: { ...w.mandant.einstellungen, kontobeginn: "2026-12-01" } };
    mitTagesdatum("2026-12-08", () => {
      expect(stundenkonto(spaeter, spaeter.personen[0], "2026-10")).toBe(k);
      expect(kontoZeitraum(spaeter, spaeter.personen[0], "2026-10")).toMatchObject({ ab: "2026-01-01", begonnen: true });
    });
  });
});

describe("Korrektur eines Dezembers: exportierte Folgemonate über den Jahreswechsel", () => {
  it("Monate ab 2027 mit Übertrag (ja) werden als veraltet gekennzeichnet, ab einem Neustart nicht mehr; 2026 → 2026 wie bisher", () => {
    const ex = { abgeschlossen: true, lohnexport: { am: "x" } };
    const m = { monatsabschluss: { "2026-12": { abgeschlossen: true }, "2027-01": ex, "2027-02": ex, "2028-01": ex, "2026-11": ex },
      istEingefroren: { "*|2027-01": { ja: "voll" }, "*|2027-02": { ja: "voll" }, "*|2028-01": { ja: "neustart" } } };
    const aus = folgemonateKennzeichnen(m, "2026-12", 2, { id: "e1", am: "t", wer: WER }).monatsabschluss;
    expect(Object.keys(aus).filter((k) => aus[k].kontoVeraltet)).toEqual(["2027-01", "2027-02"]);
    /* Ohne Jahresbezug (Abschluss ohne ja) kein Vermerk im Folgejahr. */
    const alt = { ...m, istEingefroren: {} };
    expect(Object.keys(folgemonateKennzeichnen(alt, "2026-12", 2, { id: "e1", am: "t", wer: WER }).monatsabschluss)
      .filter((k) => alt.monatsabschluss[k] && folgemonateKennzeichnen(alt, "2026-12", 2, { id: "e1", am: "t", wer: WER }).monatsabschluss[k].kontoVeraltet)).toEqual([]);
  });
});

describe("Schreibweg (serverseitig)", () => {
  const LEITUNG = { rolle: "leitung", person: "l1", betrieb: 0 };
  const PLANUNG = { rolle: "planer", person: "p1", betrieb: 0 };
  const JETZT = new Date("2026-12-09T10:00:00Z");
  const mit = (regeln, extra = {}) => ({ ...betrieb(regeln === undefined ? {} : { stundenkontoUebertrag: regeln }), ...extra });

  it("Leitung setzt eine Regel; Wann/Wer vom Server, mitgeschickte zählen nicht; Protokoll alt → neu", () => {
    const r = uebertragZusammen(mit(), mit({ 2027: { art: "grenzen", plus: 40, minus: null, am: "1999", von: "x" } }), LEITUNG, "leitung", JETZT);
    expect(r.grund).toBeUndefined();
    expect(r.mandant.einstellungen.stundenkontoUebertrag).toEqual({ 2027: { art: "grenzen", plus: 40, minus: null, am: "2026-12-09T10:00:00.000Z", von: "l1" } });
    expect(uebertragProtokollZeilen({ mandanten: [mit()] }, { mandanten: [r.mandant] }))
      .toEqual(["Stundenkonto-Jahreswechsel 2027: keine eigene Regel (voller Übertrag) → Übertrag begrenzt (höchstens +40 h, Minus unbegrenzt) (Betrieb m1)"]);
    /* Unverändert mitgeschickt (auch mit anderem am/von): bleibt, wie gespeichert. */
    const g = r.mandant;
    const r2 = uebertragZusammen(g, mit({ 2027: { art: "grenzen", plus: 40, minus: null, am: "x", von: "y" } }), LEITUNG, "leitung", JETZT);
    expect(r2.mandant.einstellungen.stundenkontoUebertrag).toEqual(g.einstellungen.stundenkontoUebertrag);
    /* Entfernen: wieder voller Übertrag. */
    const r3 = uebertragZusammen(g, mit({}), LEITUNG, "leitung", JETZT);
    expect("stundenkontoUebertrag" in r3.mandant.einstellungen).toBe(false);
    expect(uebertragProtokollZeilen({ mandanten: [g] }, { mandanten: [r3.mandant] })[0]).toMatch(/→ keine eigene Regel \(voller Übertrag\)/);
  });

  it("Planung (ohne org.edit) und fehlendes Feld: gespeicherter Stand bleibt", () => {
    const g = mit({ 2027: { art: "neustart", am: "a", von: "l1" } });
    expect(uebertragZusammen(g, mit({}), PLANUNG, "planer", JETZT).mandant.einstellungen.stundenkontoUebertrag).toEqual(g.einstellungen.stundenkontoUebertrag);
    expect("stundenkontoUebertrag" in uebertragZusammen(mit(), mit({ 2027: { art: "neustart" } }), PLANUNG, "planer", JETZT).mandant.einstellungen).toBe(false);
    expect(uebertragZusammen(g, mit(), LEITUNG, "leitung", JETZT).mandant.einstellungen.stundenkontoUebertrag).toEqual(g.einstellungen.stundenkontoUebertrag);
  });

  it("abgewiesen: ungültige Regel, Jahr außerhalb, Jahr mit Abschlussgeschichte", () => {
    expect(uebertragZusammen(mit(), mit({ 2027: { art: "grenzen" } }), LEITUNG, "leitung", JETZT).grund).toMatch(/Plus- oder Minusstunden/);
    expect(uebertragZusammen(mit(), mit({ 2027: { art: "grenzen", plus: 20000 } }), LEITUNG, "leitung", JETZT).grund).toMatch(/0 bis 10000/);
    expect(uebertragZusammen(mit(), mit({ 2026: { art: "neustart" } }), LEITUNG, "leitung", JETZT).grund).toMatch(/nur für 2027/);
    expect(uebertragZusammen(mit(), mit({ 2028: { art: "neustart" } }), LEITUNG, "leitung", JETZT).grund).toMatch(/2028/);
    expect(uebertragZusammen(mit(), mit([1]), LEITUNG, "leitung", JETZT).grund).toMatch(/ungültig/);
    const abg = { monatsabschluss: { "2027-01": { abgeschlossen: false, verlauf: [{ art: "abschluss" }, { art: "wiederoeffnung" }] } } };
    const j = new Date("2027-02-01T10:00:00Z");
    expect(uebertragZusammen(mit(undefined, abg), mit({ 2027: { art: "neustart" } }, abg), LEITUNG, "leitung", j).grund).toMatch(/2027-01/);
    /* Das Folgejahr bleibt einstellbar; ein vergangenes Jahr nicht mehr. */
    expect(uebertragZusammen(mit(undefined, abg), mit({ 2028: { art: "neustart" } }, abg), LEITUNG, "leitung", j).grund).toBeUndefined();
    expect(uebertragZusammen(mit(), mit({ 2027: { art: "neustart" } }), LEITUNG, "leitung", new Date("2028-02-01T10:00:00Z")).grund).toMatch(/2028 bis 2029/);
  });

  it("über den ganzen Speicherweg: Leitung ja, Planung und Beschäftigte nein", () => {
    const leitung = { id: "l1", vorname: "L", nachname: "L", rolle: "leitung", bereich: "ALLE", status: "aktiv", eintritt: "2020-01-01",
      qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] };
    const planung = { ...leitung, id: "p1", rolle: "planer" };
    const g = { version: 9, stand: 1, mandanten: [betrieb({}, {}, [leitung, planung, person("a1")])] };
    const neu = (b) => { const x = structuredClone(b); x.mandanten[0].einstellungen.stundenkontoUebertrag = { 2027: { art: "neustart" } }; return x; };
    const e1 = zusammenfuehren(g, neu(g), PLANUNG);
    expect(e1.verweigert ? null : e1.mandanten[0].einstellungen.stundenkontoUebertrag).toBeFalsy();
    const e3 = zusammenfuehren(g, neu(g), { rolle: "mitarbeiter", person: "a1", betrieb: 0 });
    expect(e3.verweigert ? null : (e3.mandanten || [])[0]?.einstellungen?.stundenkontoUebertrag).toBeFalsy();
    const e2 = zusammenfuehren(g, neu(g), LEITUNG);
    expect(e2.verweigert, JSON.stringify(e2.verweigert)).toBeFalsy();
    expect(e2.mandanten[0].einstellungen.stundenkontoUebertrag[2027]).toMatchObject({ art: "neustart", von: "l1" });
  });

  it("Neuanlage übernimmt keine mitgeschickten Regeln; Protokoll auch bei Wiederherstellung verdrahtet", () => {
    const m = betrieb({ stundenkontoUebertrag: { 2027: { art: "neustart" } } });
    expect("stundenkontoUebertrag" in kontobeginnVerwerfen(m).einstellungen).toBe(false);
    const daten = readFileSync(new URL("../server/funktionen/daten.mjs", import.meta.url), "utf8");
    expect(daten).toContain('uebertragProtokollZeilen(jetzt ? jetzt.bestand : null, zuSchreiben)) await protokoll("schreiben", ks, "konto-jahreswechsel"');
    expect(daten).toContain("uebertragProtokollZeilen(jetztGelesen.bestand, w.bestand)");
  });

  it("Oberfläche: Hinweis zur Zulässigkeit, Vorgabe voller Übertrag, keine Rechtsgrundlage behauptet", () => {
    const karte = readFileSync(new URL("../src/ansichten/offline-schalter.jsx", import.meta.url), "utf8");
    expect(karte).toContain("Ob eine Begrenzung oder ein Neustart zulässig ist, muss der Betrieb prüfen; CENTRIC prüft das nicht.");
    expect(karte).toContain("Vorgabe ist der volle Übertrag");
    expect(karte).not.toMatch(/§|BGB|ArbZG|TVöD/);
    expect(karte).not.toContain("Ein Übertrag aus der Zeit davor ist darin nicht enthalten");
  });
});

describe("Review-Nachtrag B1, B2, B4, B5", () => {
  const LEITUNG = { rolle: "leitung", person: "l1", betrieb: 0 };
  it("B1 Reproduktion: Nachpflegen des Stundenübertrags im Januar 2027 wirkte doppelt — jetzt serverseitig abgewiesen", () => {
    const m = betrieb({ kontobeginn: "2026-11-01" }, plan(werktage("2026-11").slice(0, 10)), [person("a1", { stundenuebertrag: 10 })]);
    const p = m.personen[0];
    const JAN = new Date("2027-01-20T10:00:00Z");
    const vorher = mitTagesdatum("2027-01-20", () => kontoJahresAnfang(m, p, 2027).anfang);
    /* Was das Nachpflegen bewirkt hätte: der Saldo 2026 verschiebt sich, und 2027 trägt ihn doppelt. */
    const gepflegt = { ...m, personen: [{ ...p, stundenuebertrag: vorher }] };
    expect(mitTagesdatum("2027-01-20", () => kontoJahresAnfang(gepflegt, gepflegt.personen[0], 2027).anfang)).toBe(r1(vorher + vorher - 10));
    expect(startsaldoFehler(m, gepflegt, JAN)).toMatch(/doppelt wirken/);
    /* Über den ganzen Speicherweg (Leitung): verweigert. */
    const leitung = { id: "l1", vorname: "L", nachname: "L", rolle: "leitung", bereich: "ALLE", status: "aktiv", eintritt: "2020-01-01",
      qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] };
    const g = { version: 9, stand: 1, mandanten: [{ ...m, personen: [leitung, p] }] };
    const neu = structuredClone(g); neu.mandanten[0].personen[1].stundenuebertrag = vorher;
    vi.useFakeTimers({ now: JAN, toFake: ["Date"] });
    try {
      const e = mitTagesdatum("2027-01-20", () => zusammenfuehren(g, neu, LEITUNG));
      expect(e.verweigert).toMatch(/doppelt/);
      /* Unverändert mitgeschickt: kein Fehler. */
      expect(mitTagesdatum("2027-01-20", () => zusammenfuehren(g, structuredClone(g), LEITUNG)).verweigert).toBeFalsy();
    } finally { vi.useRealTimers(); }
    /* Im ersten Kontojahr (2026) und für Personen mit Eintritt im laufenden Jahr: erlaubt, protokolliert. */
    expect(startsaldoFehler(m, gepflegt, new Date("2026-12-09T10:00:00Z"))).toBe(null);
    const neuP = betrieb({ kontobeginn: "2026-11-01" }, {}, [person("a2", { eintritt: "2027-01-10", zugehoerigkeit: [{ ab: "2027-01-10", einheitId: "e1" }] })]);
    expect(startsaldoFehler(neuP, { ...neuP, personen: [{ ...neuP.personen[0], stundenuebertrag: 12 }] }, JAN)).toBe(null);
    expect(startsaldoProtokollZeilen({ mandanten: [m] }, { mandanten: [gepflegt] }, JAN)).toEqual([`Stundenübertrag (Startsaldo) a1: 10 → ${vorher} h (Betrieb m1)`]);
  });

  it("B2: Neustart ohne rechenbaren Vorjahressaldo (nach Löschlauf) — Anfang 0, nicht Übertragenes unbekannt", () => {
    const m = betrieb({ kontobeginn: "2026-06-01", stundenkontoUebertrag: { 2029: { art: "neustart" } } }, {});
    const geraeumt = { ...m, aufbewahrung: { plandatenMonate: 24, zuletztGeraeumt: "2029-01-10" } };
    mitTagesdatum("2029-02-10", () => {
      expect(kontoJahresAnfang(geraeumt, geraeumt.personen[0], 2029)).toMatchObject({ anfang: 0, vorjahr: null, nichtUebertragen: null });
      expect(stundenkonto(geraeumt, geraeumt.personen[0], "2029-02")).not.toBe(null);
      expect(kontoStandText(geraeumt, geraeumt.personen[0], "2029-02")).toContain("nicht übertragen: unbekannt");
    });
  });

  it("B4: Wiedereintritt — ein schon angerechneter Startsaldo wirkt nicht erneut (sichtbar)", () => {
    const m = betrieb({ kontobeginn: "2026-12-01" }, plan(["2026-12-01"]), [person("a1", { stundenuebertrag: 20 })]);
    const r = abschliessen(m, { monat: "2026-12" }, WER, new Date("2027-01-04T10:00:00Z"), "ma-b4", "2027-01-04");
    const wieder = { ...r.mandant, personen: [{ ...r.mandant.personen[0], eintritt: "2028-03-01", zugehoerigkeit: [{ ab: "2028-03-01", einheitId: "e1" }] }] };
    mitTagesdatum("2028-04-01", () => {
      expect(kontoJahresAnfang(wieder, wieder.personen[0], 2028)).toEqual({ anfang: 0, art: "start", startsaldoAngerechnet: 20 });
      expect(kontoStandText(wieder, wieder.personen[0], "2028-04")).toContain("schon früher angerechnet");
    });
  });

  it("B5: Monat ab 2027 ohne Jahresbezug abgeschlossen (Altcode) — die Lohnausgabe meldet es", () => {
    const m = betrieb({ kontobeginn: "2026-12-01" }, plan(["2027-01-04"]));
    const f = istEinfrieren(m, "2027-01");
    delete f["*|2027-01"].ja;
    const x = { ...m, monatsabschluss: { "2027-01": { abgeschlossen: true } }, istEingefroren: f };
    expect(datevHinweise(x, "2027-01").ohneJahresbezug).toBe(true);
    const mitJa = { ...x, istEingefroren: istEinfrieren(m, "2027-01") };
    expect(datevHinweise(mitJa, "2027-01").ohneJahresbezug).toBe(false);
  });
});

describe("Review-Nachprüfung R1 bis R4", () => {
  const LEITUNG = { rolle: "leitung", person: "l1", betrieb: 0 };
  const JAN = new Date("2027-01-20T10:00:00Z");
  const leitung = { id: "l1", vorname: "L", nachname: "L", rolle: "leitung", bereich: "ALLE", status: "aktiv", eintritt: "2020-01-01",
    qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] };
  const raum = (personen, einst = { kontobeginn: "2026-06-01" }) => ({ version: 9, stand: 1, mandanten: [betrieb(einst, {}, [leitung, ...personen])] });
  const speichern = (g, neu) => {
    vi.useFakeTimers({ now: JAN, toFake: ["Date"] });
    try { return mitTagesdatum("2027-01-20", () => zusammenfuehren(g, neu, LEITUNG)); } finally { vi.useRealTimers(); }
  };
  const a1 = (e) => e.mandanten[0].personen.find((p) => p.id === "a1");

  it("R1: fehlt stundenuebertrag im Vollschreiben, bleibt der gespeicherte Wert", () => {
    const g = raum([person("a1", { stundenuebertrag: 10 })]);
    const neu = structuredClone(g); delete neu.mandanten[0].personen[1].stundenuebertrag;
    const e = speichern(g, neu);
    expect(e.verweigert).toBeFalsy();
    expect(a1(e).stundenuebertrag).toBe(10);
  });

  it("R2: wieder angelegte Kennung mit Spuren — kein neuer Startsaldo", () => {
    const wieder = (ue) => raum([person("a1", { stundenuebertrag: ue })]);
    const spuren = [{ istEingefroren: { "a1|2026-12": { k: 3 } } }, { abweichungen: { "a1|2026-11-02": "F" } },
      { erfassung: { "a1|2026-11-02": { von: "06:00", bis: "14:00" } } }];
    for (const spur of spuren) {
      const ohne = raum([]); Object.assign(ohne.mandanten[0], structuredClone(spur));
      expect(startsaldoFehler(ohne.mandanten[0], wieder(55).mandanten[0], JAN), JSON.stringify(spur)).toMatch(/nur mit Stundenübertrag 0/);
      expect(startsaldoFehler(ohne.mandanten[0], wieder(0).mandanten[0], JAN)).toBe(null);
    }
    const ohne = raum([]); ohne.mandanten[0].istEingefroren = { "a1|2026-12": { k: 3 } };
    expect(speichern(ohne, wieder(55)).verweigert).toMatch(/nur mit Stundenübertrag 0/);
  });

  it("R2: neue Kennung mit Eintritt 2020 ist frei", () => {
    const ohne = raum([]);
    ohne.mandanten[0].abweichungen = { "a10|2026-11-02": "F" };   // fremde Kennung mit gleichem Anfang
    const e = speichern(ohne, { ...structuredClone(ohne), mandanten: [{ ...structuredClone(ohne.mandanten[0]),
      personen: [leitung, person("a1", { stundenuebertrag: 12 })] }] });
    expect(e.verweigert).toBeFalsy();
    expect(a1(e).stundenuebertrag).toBe(12);
  });

  it("R3: Änderung im Dezember 2026 bei laufendem Konto trägt eine Warnung; Hinweis in Karte und Release-Text", () => {
    const g = raum([person("a1", { stundenuebertrag: 10 })]);
    const neu = raum([person("a1", { stundenuebertrag: 14 })]);
    expect(startsaldoProtokollZeilen(g, neu, new Date("2026-12-28T10:00:00Z"))[0]).toMatch(/10 → 14 h .*WARNUNG: Änderung im Dezember 2026/);
    expect(startsaldoProtokollZeilen(g, neu, new Date("2026-11-28T10:00:00Z"))[0]).not.toMatch(/WARNUNG/);
    for (const datei of ["../src/ansichten/offline-schalter.jsx", "../docs/acc45/ANW-T01-1-RELEASE-HINWEIS.md", "../docs/acc45/E-KONTO-3-ENTWURF.md"])
      expect(readFileSync(new URL(datei, import.meta.url), "utf8")).toMatch(/keinen erwarteten Saldo/);
  });

  it("R4: ungültiger Wert abgewiesen, Altwert blockiert nicht; Wiederherstellung protokolliert", () => {
    /* Eintritt 2027: Der Startsaldo ist noch frei — es greift allein die Wertform. */
    const g = raum([person("a1", { eintritt: "2027-01-10", zugehoerigkeit: [{ ab: "2027-01-10", einheitId: "e1" }] })]);
    for (const w of ["abc", true, {}, [5]]) {
      const neu = structuredClone(g); neu.mandanten[0].personen[1].stundenuebertrag = w;
      expect(speichern(g, neu), JSON.stringify(w)).toMatchObject({ code: "STARTSALDO_UNGUELTIG", status: 422 });
    }
    const alt = raum([person("a1", { stundenuebertrag: "abc" })]);
    const anders = structuredClone(alt); anders.mandanten[0].personen[1].nachname = "Neu";
    expect(speichern(alt, anders).verweigert).toBeFalsy();
    expect(startsaldoWertFehler(null, alt)).toMatch(/muss eine Zahl sein/);
    expect(startsaldoWertFehler(null, raum([person("a1", { stundenuebertrag: "10" })]))).toBe(null);
    const daten = readFileSync(new URL("../server/funktionen/daten.mjs", import.meta.url), "utf8");
    expect(daten).toContain("startsaldoProtokollZeilen(jetztGelesen.bestand, w.bestand)");
    expect(daten).toContain("startsaldoWertFehler(null, neuerBestand)");
  });
});
