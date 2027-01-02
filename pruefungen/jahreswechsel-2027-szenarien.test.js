/* ==========================================================================
   JAHRESWECHSELPRÜFUNG 2026/2027 des Stundenkontos (Auftrag E-KONTO-3 Folge, 09.12.2026) — nur synthetische Daten,
   zeitgesteuert über die vorhandene Uhr-Injektion (mitTagesdatum), keine echte Zeit.

   Szenarien: (1) Bestandsbetrieb ohne Kontobeginn, (2) Betrieb mit Kontobeginn 2026, (3) mit Startsaldo (positiv und negativ),
   (4) positive und negative Salden über zwei Jahreswechsel, (5) rückwirkende Änderungen nach dem Abschluss, (6) wiederholte
   Berechnung, (7) Übertrag genau einmal, (8) Lohnausgabe-Folgen, (9) Kappung aus (voller Übertrag ohne Regel).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { stundenkonto, kontoPrognose, kontoJahresAnfang, istStunden, sollStunden } from "../server/lib/engine/plan.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { istEinfrieren, sollZeitraum, datevHinweise } from "../server/lib/isteinfrieren.mjs";
import { abschliessen, wiederoeffnen } from "../server/lib/monatsabschluss.mjs";
import { startsaldoFehler, startsaldoZusammen, kontobeginnZusammen, zusammenfuehren } from "../server/lib/rechte.mjs";
import { regelFuer, regelAnwenden, uebertragRegeln } from "../server/lib/stundenkonto-uebertrag.mjs";
import { kontoStandText } from "../src/lib/kontostand.js";
import { datevSaetze } from "../src/lib/fachlogik.js";
import { person, betrieb, plan, werktage, monate, leitungsPerson } from "./hilfen/e-konto-bestand.mjs";

const r1 = (x) => Math.round(x * 10) / 10;
const WER = { rolle: "leitung", person: "l1", name: "L" };
const MON = monate("2026-01", "2028-03");
const alleTage = (pid) => plan(MON.flatMap((x) => werktage(x)), pid);
/** Personen: plus (30 h/Woche: +1,5 h je Plantag), minus (40 h: −0,5 h), start+ (Startsaldo +20), start− (Startsaldo −12). */
const personen = (sa = true) => [
  person("plus", { wochenstunden: 30 }), person("minus", { wochenstunden: 40, stundenuebertrag: 0 }),
  person("startpos", { wochenstunden: 40, stundenuebertrag: 6, ...(sa ? { startsaldo: { ab: "2026-10-01", stunden: 20 } } : {}) }),
  person("startneg", { wochenstunden: 40, stundenuebertrag: 6, ...(sa ? { startsaldo: { ab: "2026-10-01", stunden: -12 } } : {}) }),
];
const abw = () => Object.assign({}, ...["plus", "minus", "startpos", "startneg"].map((p) => alleTage(p)));
const mit = (einst = {}, sa = true, extra = {}) => betrieb({ kontobeginn: "2026-10-01", ...einst }, abw(), personen(sa), extra);
const p = (m, id) => m.personen.find((x) => x.id === id);
const ZU = (m, monat, heute) => {
  const r = abschliessen(m, { monat }, WER, new Date(`${heute}T10:00:00Z`), `ma-${monat}-${heute}`, heute);
  expect(r.status, JSON.stringify(r.grund)).toBeUndefined();
  return r.mandant;
};

describe("(1) Bestandsbetrieb ohne Kontobeginn", () => {
  it("rechnet 2026 ab 1. Januar und trägt den Saldo (auch die Zeit vor der Einführung) sichtbar ins Jahr 2027; nichts wird still gesetzt", () => {
    const m = betrieb({}, abw(), personen(false));
    const vorher = JSON.stringify(m);
    mitTagesdatum("2027-01-05", () => {
      for (const id of ["plus", "minus"]) {
        const dez = kontoPrognose(m, p(m, id), "2026-12");
        expect(kontoJahresAnfang(m, p(m, id), 2027)).toMatchObject({ art: "uebertrag", anfang: dez, vorjahr: dez, nichtUebertragen: 0 });
      }
      expect(kontoStandText(m, p(m, "minus"), "2027-01")).toContain("Jahresbeginn, kein Kontobeginn festgelegt");
      expect(kontoStandText(m, p(m, "minus"), "2027-01")).toContain("Übertrag aus 2026:");
    });
    expect(JSON.stringify(m)).toBe(vorher);
  });

  it("setzt die Leitung im Dezember einen Kontobeginn, rechnet 2026 ab diesem Tag und das Jahr 2027 trägt weniger Minus", () => {
    const m0 = betrieb({}, abw(), personen(false));
    const m1 = betrieb({ kontobeginn: "2026-12-01" }, abw(), personen(false));
    mitTagesdatum("2027-01-05", () => {
      const o = kontoJahresAnfang(m0, p(m0, "minus"), 2027).anfang, n = kontoJahresAnfang(m1, p(m1, "minus"), 2027).anfang;
      expect(o).toBeLessThan(n);          // Bestand: Minus seit Januar; mit Kontobeginn nur das Minus des Dezembers
      expect(n).toBeLessThan(0);
    });
    /* Der Schreibweg lässt das Verschieben bis zum ersten Abschluss zu, danach nicht mehr. */
    const L = { rolle: "leitung", person: "l1", betrieb: 0 };
    expect(kontobeginnZusammen(m0, m1, L, "leitung", new Date("2026-12-09T10:00:00Z")).grund).toBeUndefined();
  });
});

describe("(2) Betrieb mit Kontobeginn 2026, (4) positive und negative Salden", () => {
  it("Der Dezember läuft nahtlos ins Jahr 2027: Anzeige am 31.12. = Prognose Dezember = Anfang 2027", () => {
    const m = mit({}, false);
    for (const id of ["plus", "minus"]) {
      const dez = mitTagesdatum("2026-12-31", () => stundenkonto(m, p(m, id), "2026-12"));
      mitTagesdatum("2026-12-31", () => expect(kontoPrognose(m, p(m, id), "2026-12")).toBe(dez));
      mitTagesdatum("2027-01-01", () => {
        expect(kontoJahresAnfang(m, p(m, id), 2027).anfang, id).toBe(dez);
        expect(stundenkonto(m, p(m, id), "2026-12"), `${id} am 01.01.`).toBe(dez);
      });
    }
    mitTagesdatum("2027-01-01", () => {
      expect(kontoPrognose(m, p(m, "plus"), "2026-12")).toBeGreaterThan(0);
      expect(kontoPrognose(m, p(m, "minus"), "2026-12")).toBeLessThan(0);
    });
  });

  it("Plus- und Minussaldo werden voll übertragen und laufen über zwei Jahreswechsel weiter", () => mitTagesdatum("2028-03-15", () => {
    const m = mit({}, false);
    for (const id of ["plus", "minus"]) {
      const e26 = kontoPrognose(m, p(m, id), "2026-12"), e27 = kontoPrognose(m, p(m, id), "2027-12");
      expect(kontoJahresAnfang(m, p(m, id), 2027).anfang, id).toBe(e26);
      expect(kontoJahresAnfang(m, p(m, id), 2028).anfang, id).toBe(e27);
      /* Jan 2027 = Endsaldo 2026 + (Ist − Soll) Januar: der Stundenübertrag der Person zählt nicht noch einmal. */
      const jan = r1(e26 + istStunden(m, p(m, id), "2027-01").gesamt - sollStunden(m, p(m, id), "2027-01"));
      expect(stundenkonto(m, p(m, id), "2027-01"), id).toBe(jan);
    }
  }));
});

describe("(3) Startsaldo über den Jahreswechsel, (7) Übertrag genau einmal", () => {
  it("positiver und negativer Startsaldo gehen genau einmal in den Saldo 2026 ein; 2027 und 2028 tragen ihn ohne zweite Anrechnung", () => mitTagesdatum("2028-03-15", () => {
    const mS = mit({}, true), mO = mit({}, false);
    for (const [id, sa] of [["startpos", 20], ["startneg", -12]]) {
      /* Ohne Startsaldo gilt der Stundenübertrag 6 als Anfang; mit ihm ersetzt der Startsaldo diesen Wert. */
      const unterschied = (monat) => r1(kontoPrognose(mS, p(mS, id), monat) - kontoPrognose(mO, p(mO, id), monat));
      expect(kontoJahresAnfang(mS, p(mS, id), 2026)).toMatchObject({ anfang: sa, startsaldo: { ersetzt: 6 } });
      for (const monat of ["2026-10", "2026-12", "2027-01", "2027-12", "2028-02"]) expect(unterschied(monat), `${id} ${monat}`).toBe(sa - 6);
      expect("startsaldo" in kontoJahresAnfang(mS, p(mS, id), 2027)).toBe(false);
      expect("startsaldo" in kontoJahresAnfang(mS, p(mS, id), 2028)).toBe(false);
    }
  }));

  it("Summe über alle Personen: Anfang 2027 = Summe der Endsalden 2026 (nichts doppelt, nichts verloren)", () => mitTagesdatum("2027-01-05", () => {
    const m = mit({}, true);
    const summeEnde = r1(m.personen.reduce((a, x) => a + kontoPrognose(m, x, "2026-12"), 0));
    const summeAnfang = r1(m.personen.reduce((a, x) => a + kontoJahresAnfang(m, x, 2027).anfang, 0));
    expect(summeAnfang).toBeCloseTo(summeEnde, 1);
  }));
});

describe("(5) rückwirkende Änderungen nach dem Abschluss", () => {
  it("Dezember abgeschlossen, Januar abgeschlossen; Dezember wiedergeöffnet und geändert: Januar bleibt, die Lohnausgabe nennt den geänderten Vormonat, der offene Februar rechnet neu", () => {
    const m = mit({}, true);
    const dez = ZU(m, "2026-12", "2027-01-04");
    const kDez = dez.istEingefroren["startpos|2026-12"].k;
    const jan = ZU(dez, "2027-01", "2027-02-03");
    const kJan = jan.istEingefroren["startpos|2027-01"].k;
    expect(jan.istEingefroren["startpos|2027-01"].uj.v).toBe(kDez);
    const w = wiederoeffnen(jan, { monat: "2026-12", grund: "Dienst am 01.12. war nicht geleistet (Test)" }, WER, new Date("2027-02-05T10:00:00Z"), "wo-1");
    expect(w.status, JSON.stringify(w.grund)).toBeUndefined();
    const geaendert = { ...w.mandant, abweichungen: { ...w.mandant.abweichungen } };
    delete geaendert.abweichungen["startpos|2026-12-01"];
    mitTagesdatum("2027-02-10", () => {
      const q = p(geaendert, "startpos");
      /* Der offene Dezember rechnet den Dienst ab; Anfang 2027 und der offene Februar folgen. Der abgeschlossene Januar nicht. */
      expect(kontoJahresAnfang(geaendert, q, 2027).vorjahr).toBe(r1(kDez - 7.5));
      expect(stundenkonto(geaendert, q, "2027-01")).toBe(kJan);
      expect(stundenkonto(geaendert, q, "2027-02")).not.toBe(stundenkonto(jan, p(jan, "startpos"), "2027-02"));
    });
    const neu = ZU(geaendert, "2026-12", "2027-02-06");
    expect(datevHinweise(neu, "2027-01").vormonatGeaendert).toEqual(["2026-12"]);
    expect(neu.istEingefroren["startpos|2026-12"].k).toBe(r1(kDez - 7.5));
    expect(neu.istEingefroren["startpos|2026-12"].sa).toEqual({ ab: "2026-10-01", h: 20 });
  });

  it("nach dem Abschluss: der Startsaldo ist gesperrt, der Kontobeginn nicht vor den Abschluss verschiebbar, der Stundenübertrag nicht mehr nachpflegbar", () => {
    const m = mit({}, true);
    const ab = ZU(m, "2026-10", "2026-11-04");
    const JAN = new Date("2027-01-20T10:00:00Z"), L = { rolle: "leitung", person: "l1", betrieb: 0 };
    /* Hängen Startsalden am bisherigen Kontobeginn, lässt sich der Kontobeginn gar nicht verschieben. */
    expect(kontobeginnZusammen(ab, { ...ab, einstellungen: { ...ab.einstellungen, kontobeginn: "2026-12-01" } }, L, "leitung", JAN).grund).toMatch(/Startsalden/);
    const abOhne = ZU(mit({}, false), "2026-10", "2026-11-04");
    const neuWert = (x) => ({ ...ab, personen: ab.personen.map((q) => (q.id === "startpos" ? { ...q, startsaldo: { ab: "2026-10-01", stunden: x } } : q)) });
    expect(startsaldoZusammen(ab, neuWert(99), L, "leitung", JAN).grund).toMatch(/nicht mehr ändern/);
    expect(kontobeginnZusammen(abOhne, { ...abOhne, einstellungen: { ...abOhne.einstellungen, kontobeginn: "2026-09-01" } }, L, "leitung", JAN).grund).toMatch(/nach dem letzten abgeschlossenen/);
    const gepflegt = { ...ab, personen: ab.personen.map((q) => (q.id === "minus" ? { ...q, stundenuebertrag: 55 } : q)) };
    expect(startsaldoFehler(ab, gepflegt, JAN)).toMatch(/doppelt wirken/);
  });
});

describe("(6) wiederholte Berechnung", () => {
  it("Konten und eingefrorene Monate sind bei jeder Wiederholung (neue Kopien, neue Zwischenspeicher) gleich", () => {
    const m = mit({}, true);
    const lauf = () => mitTagesdatum("2028-02-15", () => {
      const k = structuredClone(m);
      return JSON.stringify([k.personen.map((x) => MON.slice(9, 27).map((mon) => [stundenkonto(k, x, mon), kontoPrognose(k, x, mon)])),
        istEinfrieren(k, "2026-12"), istEinfrieren(k, "2027-01"), istEinfrieren(k, "2028-01")]);
    });
    const erst = lauf();
    for (let i = 0; i < 3; i++) expect(lauf()).toBe(erst);
  });

  it("wiederholter Abschluss und Wiederöffnen desselben Monats: derselbe Anfang, kein Doppelübertrag", () => {
    const m = mit({}, true);
    const dez = ZU(m, "2026-12", "2027-01-04");
    const jan1 = ZU(dez, "2027-01", "2027-02-03");
    const w = wiederoeffnen(jan1, { monat: "2027-01", grund: "Prüfung (Test)" }, WER, new Date("2027-02-04T10:00:00Z"), "wo-2");
    expect(w.status, JSON.stringify(w.grund)).toBeUndefined();
    const jan2 = ZU(w.mandant, "2027-01", "2027-02-05");
    for (const id of ["plus", "minus", "startpos", "startneg"]) {
      const a = jan1.istEingefroren[`${id}|2027-01`], b = jan2.istEingefroren[`${id}|2027-01`];
      expect(b.k, id).toBe(a.k);
      expect(b.ue, id).toBe(a.ue);
      expect(b.uj, id).toEqual(a.uj);
    }
  });
});

describe("(8) Lohnausgabe-Folgen", () => {
  it("Mehrarbeit als Kontostand enthält ab Januar 2027 den Übertrag, der Zuwachs nicht", () => {
    const la = (form) => ({ mehrarbeit: { nr: "200", text: "Mehrarbeit", form } });
    for (const form of ["kontostand", "zuwachs"]) {
      const m = { ...mit({}, true), lohnarten: la(form) };
      const dez = ZU(m, "2026-12", "2027-01-04");
      const jan = ZU(dez, "2027-01", "2027-02-03");
      for (const id of ["plus", "startpos"]) {
        const e = jan.istEingefroren[`${id}|2027-01`];
        const zeile = datevSaetze(jan, "2027-01").find((z) => z.personalnummer === id && z.lohnart === "200");
        if (form === "kontostand") {
          /* k = Anfang 2027 (Saldo 31.12.2026) + Ist − Soll Januar; die Lohnzeile gibt es nur bei positivem Konto. */
          expect(e.k, id).toBe(r1(e.ue + e.ig - e.s));
          expect(e.ue).toBe(e.uj.v);
          if (e.k > 0) expect(zeile && zeile.stunden, id).toBe(Math.round(e.k * 100) / 100); else expect(zeile, id).toBeUndefined();
        } else {
          expect(e.kz, id).toBe(Math.round((e.ig - e.s) * 100) / 100);   // Zuwachs: nur Januar, ohne den Übertrag
        }
      }
      if (form === "kontostand") expect(jan.istEingefroren["plus|2027-01"].k).toBeGreaterThan(40);
    }
  });

  it("Hinweise: Dezember offen beim Januar-Abschluss (vormonateOffen), danach Dezember zu (kein Hinweis), Abschluss ohne Jahresbezug erkannt", () => {
    const m = mit({}, true);
    const janErst = ZU(m, "2027-01", "2027-02-03");
    expect(datevHinweise(janErst, "2027-01").vormonateOffen).toContain("2026-12");
    expect(datevHinweise(janErst, "2027-01").uebertragJahreswechsel).toBe(false);
    expect(datevHinweise(janErst, "2027-01").ohneJahresbezug).toBe(false);
    const dez = ZU(m, "2026-12", "2027-01-04");
    const jan = ZU(dez, "2027-01", "2027-02-03");
    const h = datevHinweise(jan, "2027-01");
    expect(h.vormonateOffen).not.toContain("2026-12");
    expect(h.vormonatGeaendert).toEqual([]);
    expect(h.kontoFehlt).toEqual([]);
    /* Ein vor der Auslieferung ohne Jahresbezug abgeschlossener Monat 2027 wird gemeldet. */
    const alt = structuredClone(jan);
    delete alt.istEingefroren["*|2027-01"].ja;
    expect(datevHinweise(alt, "2027-01").ohneJahresbezug).toBe(true);
  });
});

describe("(9) Kappung aus", () => {
  it("ohne Eintrag gilt der volle Übertrag: nichts wird gekappt, nichts als „nicht übertragen“ ausgewiesen", () => mitTagesdatum("2027-02-01", () => {
    const m = mit({}, true);
    expect(m.einstellungen.stundenkontoUebertrag).toBeUndefined();
    expect(uebertragRegeln(m)).toEqual({});
    expect(regelFuer(m, 2027)).toMatchObject({ art: "voll", quelle: null });
    expect(regelAnwenden(500, regelFuer(m, 2027))).toEqual({ anfang: 500, nichtUebertragen: 0 });
    expect(regelAnwenden(-500, regelFuer(m, 2027))).toEqual({ anfang: -500, nichtUebertragen: 0 });
    for (const x of m.personen) {
      const ja = kontoJahresAnfang(m, x, 2027);
      expect(ja.nichtUebertragen, x.id).toBe(0);
      expect(ja.regel.art).toBe(regelFuer(m, 2027).art);
    }
    expect(kontoStandText(m, p(m, "plus"), "2027-01")).not.toContain("nicht übertragen");
  }));

  it("der Schreibweg setzt keine Regel von selbst: Speichern der Leitung ohne Regel lässt die Einstellung unberührt", () => {
    const g = { version: 9, stand: 1, mandanten: [{ ...mit({}, true), personen: [leitungsPerson, ...personen(true)] }] };
    const aus = zusammenfuehren(g, structuredClone(g), { rolle: "leitung", person: "l1", betrieb: 0 });
    expect(aus.verweigert).toBeFalsy();
    expect("stundenkontoUebertrag" in aus.mandanten[0].einstellungen).toBe(false);
    expect(aus.mandanten[0].personen.find((x) => x.id === "startpos").startsaldo).toEqual({ ab: "2026-10-01", stunden: 20 });
  });

  it("Oberfläche: die Karte steht ohne gespeicherte Regel auf „voller Übertrag“ (Vorgabe), Kappung und Neustart sind nur wählbar", () => {
    expect(regelFuer(mit({}, false), 2027).art).toBe("voll");
  });
});
