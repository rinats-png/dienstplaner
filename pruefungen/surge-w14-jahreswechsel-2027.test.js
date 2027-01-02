/* ==========================================================================
   SURGE-W14 — Vollständige Jahreswechsel-Suite 2026 → 2027

   Übt ausschließlich reale Domänenmodule (keine Mocks, kein Netz, keine
   echte Systemuhr) über sechs Achsen:
     1. Gesetzliche Feiertage 2026 & 2027 in allen 16 deutschen Bundesländern
        inkl. Standort-/Einheitsauflösung, Monatssoll und Urlaubsabzug
     2. Osterabhängige Feiertage 2027 (Ostern am DST-Sonntag 2027-03-28!)
     3. Zeitumstellungen 2027: Frühjahr 2027-03-28 (23 h) & Herbst 2027-10-31
        (25 h, Kollision mit Reformationstag) inkl. Ruhezeit, Zuschlägen,
        Einsatz-Auswertung und reproduzierten Kern-Befunden (it.fails)
     4. Mitternachtsüberschreitende Dienste über Silvester → Neujahr
        (2026-12-31 → 2027-01-01) in Europe/Berlin, Freeze, ICS & Sperren
     5. 24.04-Überträge (Urlaubskonto, Fristen, Tilgung, AU-15-Monatsfrist,
        § 9 BUrlG, Mitwirkung/Verfall/Storno) sowie Stunden-/Überstundenkonten
        (voll, grenzen, neustart, manuelle Kontobuchungen, DATEV Lohnart 1200)
     6. KW-53- und Kalenderwochen-Grenzen (2026-W53: 2026-12-28..2027-01-03,
        2027-W01: ab 2027-01-04, 2027-W52: 2027-12-27..2028-01-02) inkl.
        reproduzierter Kern-Befunde (it.fails)
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { ostern, feiertage, feiertag } from "../server/lib/feiertage.mjs";
import {
  betriebstag,
  wanduhr,
  montagDerWoche,
  kalendertagEcht,
  zeitpunktAusWanduhr,
  BETRIEBSZONE,
} from "../server/lib/betriebszeit.mjs";
import {
  addDays,
  dow,
  montag,
  dauer,
  dauerAm,
  bruttoAm,
  letzterSonntag,
  uhrsprung,
  pausePflicht,
  pauseGenuegt,
  stundengrenzeHinweis,
  ruhezeitStunden,
  ruhezeitVerletzt,
} from "../server/lib/regelwerk.mjs";
import {
  einsatzAuswerten,
  einsatzAbschlussSperre,
  einsatzAusErfassung,
  einsatzVorschlaege,
  ruheNachEinsatz,
  EINSATZ_BEFUND,
} from "../server/lib/einsatz.mjs";
import {
  tagesanteile,
  zuschlagTagAddieren,
  feiertagFuer,
  sollMonat,
  istEinfrieren,
  datevHinweise,
  IST_EINGEFROREN,
  FREEZE_SCHEMA,
  betriebsSchluessel,
} from "../server/lib/isteinfrieren.mjs";
import { RECHEN_STAND, LOHNARTEN_STD } from "../server/lib/lohnrechnung.mjs";
import { abschliessen, wiederoeffnen } from "../server/lib/monatsabschluss.mjs";
import {
  ERSTES_UEBERTRAG_JAHR,
  regelFehler,
  uebertragRegeln,
  regelFuer,
  regelAnwenden,
} from "../server/lib/stundenkonto-uebertrag.mjs";
import {
  buchungen,
  buchungenSumme,
  buchungFehler,
} from "../server/lib/stundenkonto-buchungen.mjs";
import {
  stundenkonto,
  kontoPrognose,
  kontoJahresAnfang,
  istStunden,
  sollStunden,
} from "../server/lib/engine/plan.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { wochenStundenGeplant } from "../server/lib/engine/einsatz.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import {
  urlaubsfristenRechnen,
  verfallPruefen,
  monatsende,
  TILGUNG_STANDARD,
  STORNIERBAR,
} from "../server/lib/urlaubsfristen.mjs";
import {
  urlaubskontoAktion,
  VERFALL_FESTSTELLUNG_AN,
} from "../server/lib/urlaubskonto.mjs";
import { urlaubsBerechnung } from "../server/lib/urlaubsanspruch.mjs";
import { urlaubshinweiseSchuetzen } from "../server/lib/resturlaub-hinweise.mjs";
import { darf } from "../server/lib/rechte.mjs";
import { feedTermine } from "../server/lib/kalenderfeed.mjs";
import { baueICS } from "../server/funktionen/kalender.mjs";
import {
  wochenSchluessel,
  bereitschaftTagesMinuten,
} from "../server/lib/modul-bereitschaftsdienst.mjs";
import { berlinZeitpunkt, offenSeitMinuten } from "../server/lib/zeiterfassung.mjs";
import {
  urlaubskonto,
  urlaubsfristen,
  halbtagLage,
  datevSaetze,
  belastbarkeit,
} from "../src/lib/fachlogik.js";
import { folgenPruefen } from "../src/lib/planhilfen.js";
import {
  isoKw,
  wocheAb,
  planWoche,
  besetzungRaster,
  untergrenzenWoche,
  reserveJeWoche,
  reserveBand,
} from "../src/komponenten/uebersichten-daten.js";
import { pruefeWoche, wochentage as fahrWochentage } from "../src/fahrzeit.js";
import {
  person,
  betrieb,
  plan,
  werktage,
  monate,
} from "./hilfen/e-konto-bestand.mjs";

const r1 = (x) => Math.round(x * 10) / 10;
const WER = { rolle: "leitung", person: "l1", personId: "l1", name: "Leitung" };

const ALLE_LAENDER = [
  "BW", "BY", "BE", "BB", "HB", "HH", "HE", "MV",
  "NI", "NW", "RP", "SL", "SN", "ST", "SH", "TH",
];

const BUNDESWEIT_NAMEN = [
  "Neujahr",
  "Karfreitag",
  "Ostermontag",
  "Tag der Arbeit",
  "Christi Himmelfahrt",
  "Pfingstmontag",
  "Tag der Deutschen Einheit",
  "1. Weihnachtstag",
  "2. Weihnachtstag",
];

const LANDES_FEIERTAGE = {
  BW: ["Heilige Drei Könige", "Fronleichnam", "Allerheiligen"],
  BY: ["Heilige Drei Könige", "Fronleichnam", "Allerheiligen"],
  BE: ["Internationaler Frauentag"],
  BB: ["Ostersonntag", "Pfingstsonntag", "Reformationstag"],
  HB: ["Reformationstag"],
  HH: ["Reformationstag"],
  HE: ["Fronleichnam"],
  MV: ["Internationaler Frauentag", "Reformationstag"],
  NI: ["Reformationstag"],
  NW: ["Fronleichnam", "Allerheiligen"],
  RP: ["Fronleichnam", "Allerheiligen"],
  SL: ["Fronleichnam", "Mariä Himmelfahrt", "Allerheiligen"],
  SN: ["Reformationstag", "Buß- und Bettag"],
  ST: ["Heilige Drei Könige", "Reformationstag"],
  SH: ["Reformationstag"],
  TH: ["Weltkindertag", "Reformationstag"],
};

const ERWARTETE_ANZAHL = {
  BW: 12, BY: 12, BE: 10, BB: 12, HB: 10, HH: 10, HE: 10, MV: 11,
  NI: 10, NW: 11, RP: 11, SL: 12, SN: 11, ST: 11, SH: 10, TH: 11,
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-31T22:59:59.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

const abschliessenOk = (m, monat, heute) => {
  const r = abschliessen(
    m,
    { monat, trotzPrueffaellen: true },
    WER,
    new Date(`${heute}T10:00:00Z`),
    `w14-${monat}-${heute}`,
    heute,
  );
  expect(r.status, `${monat}: ${JSON.stringify(r.grund)}`).toBeUndefined();
  return r.mandant;
};

/* ==========================================================================
   1. Alle 16 Bundesländer — Feiertage 2026 & 2027
   ========================================================================== */
describe("1. Gesetzliche Feiertage 2026 & 2027 in allen 16 Bundesländern", () => {
  it("liefert für jedes der 16 Bundesländer in 2026 und 2027 exakt Anzahl und Namen aller Feiertage", () => {
    for (const jahr of [2026, 2027]) {
      for (const land of ALLE_LAENDER) {
        const karte = feiertage(jahr, land);
        const eintraege = Object.entries(karte);
        expect(eintraege.length, `Anzahl ${jahr} ${land}`).toBe(ERWARTETE_ANZAHL[land]);
        const namen = eintraege.map(([, name]) => name).sort();
        const soll = [...BUNDESWEIT_NAMEN, ...LANDES_FEIERTAGE[land]].sort();
        expect(namen, `Namen ${jahr} ${land}`).toEqual(soll);
        for (const [datum, name] of eintraege) {
          expect(datum.slice(0, 4)).toBe(String(jahr));
          expect(kalendertagEcht(datum), `gültiger Kalendertag ${datum}`).toBe(true);
          expect(feiertag(datum, land)).toBe(name);
        }
      }
    }
  });

  it("trennt landesspezifische Stichtage 2026 & 2027 scharf zwischen allen 16 Bundesländern", () => {
    const matrix = [
      { md: "01-06", name: "Heilige Drei Könige", laender: ["BW", "BY", "ST"] },
      { md: "03-08", name: "Internationaler Frauentag", laender: ["BE", "MV"] },
      { md: "08-15", name: "Mariä Himmelfahrt", laender: ["SL"] },
      { md: "09-20", name: "Weltkindertag", laender: ["TH"] },
      { md: "10-31", name: "Reformationstag", laender: ["BB", "HB", "HH", "MV", "NI", "SN", "ST", "SH", "TH"] },
      { md: "11-01", name: "Allerheiligen", laender: ["BW", "BY", "NW", "RP", "SL"] },
    ];
    for (const jahr of [2026, 2027]) {
      for (const { md, name, laender } of matrix) {
        const datum = `${jahr}-${md}`;
        for (const land of ALLE_LAENDER) {
          expect(feiertag(datum, land), `${datum} in ${land}`).toBe(
            laender.includes(land) ? name : null,
          );
        }
      }
      /* Buß- und Bettag: Mittwoch zwischen 16.11. und 22.11., ausschließlich in Sachsen (SN) */
      const bbt = jahr === 2026 ? "2026-11-18" : "2027-11-17";
      expect(dow(bbt)).toBe(2); // 0=Mo, 1=Di, 2=Mi
      for (const land of ALLE_LAENDER) {
        expect(feiertag(bbt, land), `Buß- und Bettag ${bbt} in ${land}`).toBe(
          land === "SN" ? "Buß- und Bettag" : null,
        );
      }
      /* Heiligabend und Silvester sind in keinem Bundesland gesetzliche Feiertage */
      for (const land of ALLE_LAENDER) {
        expect(feiertag(`${jahr}-12-24`, land)).toBeNull();
        expect(feiertag(`${jahr}-12-31`, land)).toBeNull();
      }
    }
  });

  it("weist Nicht-Schaltjahre 2026-02-29 / 2027-02-29 und fehlerhafte Eingaben sicher mit null ab", () => {
    for (const falsch of [
      "2026-02-29", "2027-02-29", "2027-00-01", "2027-13-01", "2027-04-31",
      "", "2027-1-1", null, undefined, 20270101, "__proto__", "constructor",
    ]) {
      expect(feiertag(falsch, "BY"), String(falsch)).toBeNull();
    }
    expect(kalendertagEcht("2026-02-29")).toBe(false);
    expect(kalendertagEcht("2027-02-29")).toBe(false);
    expect(kalendertagEcht("2028-02-29")).toBe(true);
  });

  it("berücksichtigt Standortwechsel zum 2027-01-01 (Berlin → Bayern) in feiertagFuer, Monatssoll und Urlaubskonto", () => {
    const pWechsel = person("wechsel", {
      wochenstunden: 40,
      urlaubsanspruch: 30,
      zugehoerigkeit: [
        { ab: "2026-01-01", bis: "2026-12-31", einheitId: "eBE" },
        { ab: "2027-01-01", einheitId: "eBY" },
      ],
    });
    const pBerlin = person("berlin", {
      wochenstunden: 40,
      urlaubsanspruch: 30,
      zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "eBE" }],
    });
    const m = betrieb(
      {},
      {},
      [pWechsel, pBerlin],
      {
        bundesland: "BE",
        anker: "2026-01-05",
        zyklus: { wochen: 1, tage: ["F", "F", "F", "F", "F", "-", "-"] },
        standorte: [
          { id: "sBE", name: "Berlin", bundesland: "BE" },
          { id: "sBY", name: "München", bundesland: "BY" },
        ],
        einheiten: [
          { id: "eBE", name: "Nord", standortId: "sBE", versatzTage: 0 },
          { id: "eBY", name: "Süd", standortId: "sBY", versatzTage: 0 },
        ],
        abwesenheiten: [
          { id: "u-w", personId: "wechsel", art: "urlaub", von: "2027-01-04", bis: "2027-01-08" },
          { id: "u-b", personId: "berlin", art: "urlaub", von: "2027-01-04", bis: "2027-01-08" },
        ],
      },
    );

    /* 2026-03-08 (Frauentag): pWechsel war noch in Berlin -> Feiertag; 2027-03-08 in Bayern -> kein Feiertag */
    expect(feiertagFuer(m, "2026-03-08", pWechsel)).toBe("Internationaler Frauentag");
    expect(feiertagFuer(m, "2027-03-08", pWechsel)).toBeNull();

    /* 2027-01-06 (Mi, Heilige Drei Könige): in Bayern Feiertag, in Berlin normaler Werktag */
    expect(feiertagFuer(m, "2027-01-06", pWechsel)).toBe("Heilige Drei Könige");
    expect(feiertagFuer(m, "2027-01-06", pBerlin)).toBeNull();

    /* Januar 2027 hat 21 Mo-Fr-Tage:
       - Berlin: 2027-01-01 (Fr, Neujahr) = 20 Arbeitstage * 8 h = 160 h Soll; Woche 04.-08.01. kostet 5 Urlaubstage
       - Bayern: 2027-01-01 (Fr) + 2027-01-06 (Mi) = 19 Arbeitstage * 8 h = 152 h Soll; Woche 04.-08.01. kostet 4 Urlaubstage */
    expect(sollMonat(m, pBerlin, "2027-01")).toBe(160);
    expect(sollMonat(m, pWechsel, "2027-01")).toBe(152);
    expect(urlaubskonto(m, pBerlin, 2027).genommen).toBe(5);
    expect(urlaubskonto(m, pWechsel, 2027).genommen).toBe(4);
  });
});

/* ==========================================================================
   2. Osterabhängige Feiertage 2027 (Ostern = 2027-03-28 = DST-Sonntag)
   ========================================================================== */
describe("2. Osterabhängige Feiertage 2027 & Zusammenspiel mit Sommerzeitbeginn", () => {
  it("berechnet Gauß-/Spencer-Osterdatum 2026 & 2027 und alle beweglichen Abstände 2027 exakt", () => {
    expect(ostern(2026)).toBe("2026-04-05");
    const ostersonntag27 = ostern(2027);
    expect(ostersonntag27).toBe("2027-03-28");
    expect(dow(ostersonntag27)).toBe(6); // Sonntag

    const erwartet27 = [
      { offset: -2, datum: "2027-03-26", wochentag: 4, name: "Karfreitag", laender: ALLE_LAENDER },
      { offset: 1, datum: "2027-03-29", wochentag: 0, name: "Ostermontag", laender: ALLE_LAENDER },
      { offset: 39, datum: "2027-05-06", wochentag: 3, name: "Christi Himmelfahrt", laender: ALLE_LAENDER },
      { offset: 50, datum: "2027-05-17", wochentag: 0, name: "Pfingstmontag", laender: ALLE_LAENDER },
      { offset: 60, datum: "2027-05-27", wochentag: 3, name: "Fronleichnam", laender: ["BW", "BY", "HE", "NW", "RP", "SL"] },
    ];

    for (const f of erwartet27) {
      expect(addDays(ostersonntag27, f.offset)).toBe(f.datum);
      expect(dow(f.datum)).toBe(f.wochentag);
      for (const land of ALLE_LAENDER) {
        expect(feiertag(f.datum, land), `${f.name} (${f.datum}) in ${land}`).toBe(
          f.laender.includes(land) ? f.name : null,
        );
      }
    }
    /* Ostersonntag (2027-03-28) und Pfingstsonntag (2027-05-16) sind nur in Brandenburg (§ 2 Abs. 1 FTG Brandenburg) gesetzliche Feiertage */
    for (const land of ALLE_LAENDER) {
      expect(feiertag("2027-03-28", land), `Ostersonntag 2027 in ${land}`).toBe(land === "BB" ? "Ostersonntag" : null);
      expect(feiertag("2027-05-16", land), `Pfingstsonntag 2027 in ${land}`).toBe(land === "BB" ? "Pfingstsonntag" : null);
    }
  });

  it("trennt Zuschläge über das Osterwochenende 2027 (Karfreitag → Karsamstag → Ostersonntag/DST → Ostermontag)", () => {
    const nacht = { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 0 };
    const m = { bundesland: "NW", einheiten: [], einstellungen: { nachtVon: "23:00", nachtBis: "06:00" } };
    const zuschlag = (tag) => {
      const r = { nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 };
      zuschlagTagAddieren(m, null, tag, nacht, r, RECHEN_STAND);
      return r;
    };

    /* Fr 2027-03-26 (Karfreitag) 22:00 -> Sa 2027-03-27 06:00: 2 h Feiertag + 6 h Samstag, 7 h Nacht */
    expect(zuschlag("2027-03-26")).toEqual({ nacht: 7, sonntag: 0, feiertag: 2, samstag: 6 });

    /* Sa 2027-03-27 22:00 -> So 2027-03-28 (Ostersonntag + Frühjahrsumstellung 02:00->03:00!) 06:00:
       2 h Samstag + nur 5 h reale Sonntagszeit (statt 6 h Wanduhr), 6 h Nacht (23:00-06:00 minus 1 h Lücke) */
    expect(zuschlag("2027-03-27")).toEqual({ nacht: 6, sonntag: 5, feiertag: 0, samstag: 2 });

    /* So 2027-03-28 22:00 -> Mo 2027-03-29 (Ostermontag) 06:00: 2 h Sonntag + 6 h Feiertag, 7 h Nacht */
    expect(zuschlag("2027-03-28")).toEqual({ nacht: 7, sonntag: 2, feiertag: 6, samstag: 0 });
  });
});

/* ==========================================================================
   3. DST-Übergänge 2027 (2027-03-28 Frühjahr 23 h & 2027-10-31 Herbst 25 h)
   ========================================================================== */
describe("3. DST-Übergänge 2027 (2027-03-28 Spring-Forward & 2027-10-31 Fall-Back)", () => {
  const nachtMitPause = { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 };

  it("erkennt exakt die Umstellungssonntage 2027-03-28 (−60 min) und 2027-10-31 (+60 min) in Europe/Berlin", () => {
    expect(BETRIEBSZONE).toBe("Europe/Berlin");
    expect(letzterSonntag(2027, 3)).toBe("2027-03-28");
    expect(letzterSonntag(2027, 10)).toBe("2027-10-31");
    expect(uhrsprung("2027-03-27")).toBe(0);
    expect(uhrsprung("2027-03-28")).toBe(-60);
    expect(uhrsprung("2027-03-29")).toBe(0);
    expect(uhrsprung("2027-10-30")).toBe(0);
    expect(uhrsprung("2027-10-31")).toBe(60);
    expect(uhrsprung("2027-11-01")).toBe(0);

    /* Echte Tageslänge aus UTC-Mitternachten in Europe/Berlin */
    const tagMin = (t) => (zeitpunktAusWanduhr(addDays(t, 1), 0) - zeitpunktAusWanduhr(t, 0)) / 60000;
    expect(tagMin("2027-03-28")).toBe(23 * 60);
    expect(tagMin("2027-10-31")).toBe(25 * 60);
    expect(tagMin("2027-01-01")).toBe(24 * 60);
  });

  it("rechnet Schichtdauern, Tagesanteile, Stempeldauern und Einsatzabschnitte über beide Umstellungsnächte 2027 real", () => {
    /* Frühjahr 2027-03-27 22:00 MEZ (21:00Z) -> 2027-03-28 06:00 MESZ (04:00Z) = 7 h brutto / 6,5 h netto */
    expect(bruttoAm("2027-03-27", nachtMitPause)).toBe(7);
    expect(dauerAm("2027-03-27", nachtMitPause)).toBe(6.5);
    expect(tagesanteile("2027-03-27", nachtMitPause, RECHEN_STAND)).toEqual([
      { datum: "2027-03-27", minuten: 120 },
      { datum: "2027-03-28", minuten: 300 },
    ]);
    const sFrueh = berlinZeitpunkt("2027-03-27", "22:00");
    const eFrueh = berlinZeitpunkt("2027-03-28", "06:00");
    expect((eFrueh - sFrueh) / 60000).toBe(420);
    expect(offenSeitMinuten("2027-03-27", "22:00", new Date(eFrueh))).toBe(420);

    const auswFrueh = einsatzAuswerten(
      { startAm: "2027-03-27T21:00:00Z", endeAm: "2027-03-28T04:00:00Z", pauseMin: 30 },
      { feiertag: (d) => feiertag(d, "BY") },
    );
    expect(auswFrueh.ok).toBe(true);
    expect(auswFrueh.anwesenheitMin).toBe(420);
    expect(auswFrueh.arbeitMin).toBe(390);
    expect(auswFrueh.abschnitte.map((a) => [a.tag, a.anwesenheitMin, a.tagLaengeMin])).toEqual([
      ["2027-03-27", 120, 1440],
      ["2027-03-28", 300, 1380],
    ]);
    expect(auswFrueh.befunde.some((b) => b.code === EINSATZ_BEFUND.UMSTELLUNG)).toBe(true);

    /* Herbst 2027-10-30 22:00 MESZ (20:00Z) -> 2027-10-31 06:00 MEZ (05:00Z) = 9 h brutto / 8,5 h netto */
    expect(bruttoAm("2027-10-30", nachtMitPause)).toBe(9);
    expect(dauerAm("2027-10-30", nachtMitPause)).toBe(8.5);
    expect(tagesanteile("2027-10-30", nachtMitPause, RECHEN_STAND)).toEqual([
      { datum: "2027-10-30", minuten: 120 },
      { datum: "2027-10-31", minuten: 420 },
    ]);
    const sHerbst = berlinZeitpunkt("2027-10-30", "22:00");
    const eHerbst = berlinZeitpunkt("2027-10-31", "06:00");
    expect((eHerbst - sHerbst) / 60000).toBe(540);
    expect(offenSeitMinuten("2027-10-30", "22:00", new Date(eHerbst))).toBe(540);

    const auswHerbst = einsatzAuswerten(
      { startAm: "2027-10-30T20:00:00Z", endeAm: "2027-10-31T05:00:00Z", pauseMin: 30 },
      { feiertag: (d) => feiertag(d, "SN") },
    );
    expect(auswHerbst.ok).toBe(true);
    expect(auswHerbst.anwesenheitMin).toBe(540);
    expect(auswHerbst.arbeitMin).toBe(510);
    expect(auswHerbst.abschnitte.map((a) => [a.tag, a.anwesenheitMin, a.tagLaengeMin, a.klasse, a.feiertag])).toEqual([
      ["2027-10-30", 120, 1440, "samstag", null],
      ["2027-10-31", 420, 1500, "feiertag", "Reformationstag"],
    ]);
    expect(auswHerbst.befunde.some((b) => b.code === EINSATZ_BEFUND.UMSTELLUNG)).toBe(true);

    /* einsatzAusErfassung konvertiert bestätigte Wanduhrzeiten am Umstellungstag in exakte UTC-Spannen */
    expect(einsatzAusErfassung({ start: "22:00", ende: "06:00", pause: 30, bestaetigt: true }, "2027-03-27")).toEqual({
      startAm: "2027-03-27T21:00:00.000Z",
      endeAm: "2027-03-28T04:00:00.000Z",
      pauseMin: 30,
    });
    expect(einsatzAusErfassung({ start: "22:00", ende: "06:00", pause: 30, bestaetigt: true }, "2027-10-30")).toEqual({
      startAm: "2027-10-30T20:00:00.000Z",
      endeAm: "2027-10-31T05:00:00.000Z",
      pauseMin: 30,
    });
  });

  it("löst die Kollision 2027-10-31 (Herbst-Umstellung 25 h + Reformationstag vs. Sonntag + Allerheiligen am 01.11.) länderkorrekt auf", () => {
    const nacht = { start: "22:00", ende: "06:00", pause: 0 };
    const rechne = (bundesland, tag) => {
      const r = { nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 };
      zuschlagTagAddieren({ bundesland, einheiten: [], einstellungen: {} }, null, tag, nacht, r, RECHEN_STAND);
      return r;
    };

    /* Sachsen (SN): So 2027-10-31 ist Reformationstag -> 7 h Feiertagszuschlag (kein doppelter Sonntagszuschlag); Mo 01.11. Werktag */
    expect(rechne("SN", "2027-10-30")).toEqual({ nacht: 8, sonntag: 0, feiertag: 7, samstag: 2 });
    expect(rechne("SN", "2027-10-31")).toEqual({ nacht: 7, sonntag: 0, feiertag: 2, samstag: 0 });

    /* Bayern (BY): So 2027-10-31 ist nur Sonntag -> 7 h Sonntagszuschlag; Mo 2027-11-01 ist Allerheiligen -> 6 h Feiertagszuschlag */
    expect(rechne("BY", "2027-10-30")).toEqual({ nacht: 8, sonntag: 7, feiertag: 0, samstag: 2 });
    expect(rechne("BY", "2027-10-31")).toEqual({ nacht: 7, sonntag: 2, feiertag: 6, samstag: 0 });
  });

  it("bewertet § 5 ArbZG Ruhezeit (11 h) über 23-h-Frühjahrsnacht und 25-h-Herbstnacht nach real verstrichenen Stunden", () => {
    const spaetBis20 = { start: "12:00", ende: "20:00", pause: 30 };
    const fruehAb07 = { start: "07:00", ende: "15:00", pause: 30 };
    const fruehAb06 = { start: "06:00", ende: "14:00", pause: 30 };
    const einst = { ruhezeit: 11 };

    /* Frühjahr 2027-03-27 20:00 -> 2027-03-28 07:00: Wanduhr 11 h, real nur 10 h -> Ruhezeitverstoß! */
    expect(ruhezeitStunden("2027-03-27", spaetBis20, fruehAb07, 1)).toBe(10);
    expect(ruhezeitVerletzt(einst, "2027-03-27", spaetBis20, fruehAb07, 1)).toBe(true);

    /* Herbst 2027-10-30 20:00 -> 2027-10-31 06:00: Wanduhr 10 h, real 11 h -> gesetzliche Ruhezeit eingehalten! */
    expect(ruhezeitStunden("2027-10-30", spaetBis20, fruehAb06, 1)).toBe(11);
    expect(ruhezeitVerletzt(einst, "2027-10-30", spaetBis20, fruehAb06, 1)).toBe(false);
  });

  /* W14-2 behoben (W31): pruefen() prüft pauseGenuegt(ist, jungAm, d) mit DST-Anwesenheit pausenAnwesenheitAm(d, ist).
     - Herbst 2027-10-30 (21:00–06:00, 30 min Pause => 10 h brutto real, 9,5 h Arbeit > 9 h => 45 min Pflicht nach § 4 ArbZG):
       Befund wird ausgelöst.
     - Frühjahr 2027-03-27 (20:30–06:15, 30 min Pause => 8,75 h brutto real, 8,25 h Arbeit <= 9 h => 30 min genügen):
       kein falscher Widerspruchsbefund. */
  it("W14-2: pruefen() wendet § 4 ArbZG Ruhepausen (45 min ab >9 h realer Arbeitszeit) in den DST-Nächten 2027 korrekt an", () => {
    const langHerbst = { id: "NL", name: "NachtLang", start: "21:00", ende: "06:00", pause: 30 };
    const langFrueh = { id: "NF", name: "NachtFrueh", start: "20:30", ende: "06:15", pause: 30 };
    expect(dauerAm("2027-10-30", langHerbst)).toBe(9.5);
    expect(pausePflicht(9.5, false)).toBe(45);
    expect(pauseGenuegt(langHerbst, false, "2027-10-30")).toBe(false);
    expect(dauerAm("2027-03-27", langFrueh)).toBe(8.25);
    expect(pausePflicht(8.25, false)).toBe(30);
    expect(pauseGenuegt(langFrueh, false, "2027-03-27")).toBe(true);

    const mHerbst = betrieb(
      {},
      { "a1|2027-10-30": "NL" },
      [person("a1")],
      { dienstarten: [langHerbst], zyklus: { tage: [] } },
    );
    const befHerbst = pruefen(mHerbst, "2027-10-30", "2027-10-31").filter((b) => b.art === "pause");

    const mFrueh = betrieb(
      {},
      { "a1|2027-03-27": "NF" },
      [person("a1")],
      { dienstarten: [langFrueh], zyklus: { tage: [] } },
    );
    const befFrueh = pruefen(mFrueh, "2027-03-27", "2027-03-28").filter((b) => b.art === "pause");

    expect(befHerbst).toHaveLength(1);
    expect(befHerbst[0].text).toContain("nötig sind 45 min");
    expect(befFrueh).toHaveLength(0);
  });

  /* W14-3 behoben (W31): wochenStundenGeplant(), folgenPruefen() und stundengrenzeHinweis() rechnen mit dauerAm(tag, x).
     In der Herbst-Umstellungswoche KW 43 (2027-10-25..2027-10-31) ergeben 6 Nachtschichten 22:00–06:00 (ohne Pause)
     real 49,0 h (5 * 8 h + 9 h am 2027-10-30 -> über der 48-h-Höchstgrenze). */
  it("W14-3: wochenStundenGeplant(), folgenPruefen() und stundengrenzeHinweis() rechnen in der 25-h-Herbstwoche 2027-10-30 mit realen 49 h", () => {
    const nacht8 = { id: "N8", name: "Nacht8", start: "22:00", ende: "06:00", pause: 0 };
    const abw = {
      "a1|2027-10-25": "N8",
      "a1|2027-10-26": "N8",
      "a1|2027-10-27": "N8",
      "a1|2027-10-28": "N8",
      "a1|2027-10-29": "N8",
      "a1|2027-10-30": "N8",
    };
    const p1 = person("a1");
    const m = betrieb({ maxFolge: 10, ruhezeit: 11 }, abw, [p1], { dienstarten: [nacht8], zyklus: { tage: [] } });

    mitTagesdatum("2027-11-02", () => {
      expect(istStunden(m, p1, "2027-10").gesamt).toBe(49);
      expect(wochenStundenGeplant(m, p1, "2027-10-30")).toBe(49);
      const mOhneSa = { ...m, abweichungen: { ...abw } };
      delete mOhneSa.abweichungen["a1|2027-10-30"];
      const folgen = folgenPruefen(mOhneSa, p1, "2027-10-30", "N8");
      expect(folgen.hinweise.some((h) => h.art === "danger" && h.text.includes("über der Höchstgrenze von 48 h"))).toBe(true);
      const pGrenze = person("g1", {
        einschraenkungen: { wiedereingliederung: { von: "2027-10-01", bis: "2027-10-31", maxStundenWoche: 24 } },
      });
      expect(stundengrenzeHinweis(pGrenze, nacht8, "2027-10-30", 16)).not.toBeNull();
      expect(stundengrenzeHinweis(pGrenze, nacht8, "2027-10-29", 16)).toBeNull();
    });
  });
});

/* ==========================================================================
   4. Mitternachtsüberschreitende Dienste 2026-12-31 → 2027-01-01
   ========================================================================== */
describe("4. Mitternachtsdienste über den Jahreswechsel 2026-12-31 → 2027-01-01", () => {
  const silvesterNacht = { id: "N", name: "Nachtdienst", start: "22:00", ende: "06:00", pause: 30 };

  it("schaltet betriebstag und wanduhr exakt an der Berliner Mitternacht 2026-12-31T23:00:00.000Z um", () => {
    expect(betriebstag("2026-12-31T22:59:59.999Z")).toBe("2026-12-31");
    expect(wanduhr("2026-12-31T22:59:59.999Z")).toBe("23:59");
    expect(betriebstag("2026-12-31T23:00:00.000Z")).toBe("2027-01-01");
    expect(wanduhr("2026-12-31T23:00:00.000Z")).toBe("00:00");

    const startMs = zeitpunktAusWanduhr("2026-12-31", 22 * 60);
    const endeMs = zeitpunktAusWanduhr("2027-01-01", 6 * 60);
    expect(new Date(startMs).toISOString()).toBe("2026-12-31T21:00:00.000Z");
    expect(new Date(endeMs).toISOString()).toBe("2027-01-01T05:00:00.000Z");
    expect((endeMs - startMs) / 60000).toBe(480);
  });

  it("splittet Silvesternacht in einsatzAuswerten, Zuschlägen, Bereitschaft, ICS-Feed und Monatsabschluss ohne Doppelzählung", () => {
    /* 1. einsatzAuswerten: 2 h Werktag 2026-12-31 + 6 h Feiertag Neujahr 2027-01-01 */
    const erg = einsatzAuswerten(
      {
        startAm: "2026-12-31T21:00:00Z",
        endeAm: "2027-01-01T05:00:00Z",
        pausen: [{ von: "2027-01-01T01:00:00Z", bis: "2027-01-01T01:30:00Z", bezahlt: false }],
      },
      { feiertag: (d) => feiertag(d, "HB") },
    );
    expect(erg.ok).toBe(true);
    expect(erg.monate).toEqual(["2026-12", "2027-01"]);
    expect(erg.anwesenheitMin).toBe(480);
    expect(erg.arbeitMin).toBe(450);
    expect(erg.abschnitte[0]).toMatchObject({
      tag: "2026-12-31",
      monat: "2026-12",
      anwesenheitMin: 120,
      arbeitMin: 120,
      nachtAnwesenheitMin: 60,
      klasse: "werktag",
      feiertag: null,
    });
    expect(erg.abschnitte[1]).toMatchObject({
      tag: "2027-01-01",
      monat: "2027-01",
      anwesenheitMin: 360,
      pauseMin: 30,
      arbeitMin: 330,
      nachtAnwesenheitMin: 360,
      klasse: "feiertag",
      feiertag: "Neujahr",
    });
    expect(erg.befunde.some((b) => b.code === EINSATZ_BEFUND.MONATSWECHSEL)).toBe(true);

    /* 2. Ist-Stunden, Zuschläge & Freeze: Schichttag 2026-12-31 bucht 7,5 h Ist + 6 h Neujahrs-Feiertagszuschlag + 7 h Nacht im Dezember, 0 h im Januar */
    const p1 = person("n1", { wochenstunden: 40, stundenuebertrag: 0 });
    const m0 = betrieb(
      { kontobeginn: "2026-12-01" },
      { "n1|2026-12-31": "N" },
      [p1],
      { bundesland: "HB", dienstarten: [silvesterNacht], zyklus: { tage: [] } },
    );
    mitTagesdatum("2027-01-10", () => {
      expect(istStunden(m0, p1, "2026-12").gesamt).toBe(7.5);
      expect(istStunden(m0, p1, "2027-01").gesamt).toBe(0);
    });
    const mDez = abschliessenOk(m0, "2026-12", "2027-01-04");
    const mJan = abschliessenOk(mDez, "2027-01", "2027-02-03");
    expect(mJan[IST_EINGEFROREN]["n1|2026-12"].ig).toBe(7.5);
    expect(mJan[IST_EINGEFROREN]["n1|2026-12"].z).toEqual([7, 0, 6, 0]); // [nacht, sonntag, feiertag, samstag]
    expect(mJan[IST_EINGEFROREN]["n1|2027-01"].ig).toBe(0);
    expect(mJan[IST_EINGEFROREN]["n1|2027-01"].z).toEqual([0, 0, 0, 0]);

    /* 3. einsatzAbschlussSperre & offener Stempel-Zusammenführungsvorschlag über den Jahreswechsel */
    expect(einsatzAbschlussSperre(mDez, "2026-12-31T21:00:00Z", "2027-01-01T05:00:00Z")).toMatchObject({
      status: 409,
    });
    const mitOffenemStempel = {
      ...m0,
      einstempeln: {
        "n1|2026-12-31": { start: "22:00", startAm: "2026-12-31T21:00:00Z" },
        "n1|2027-01-01": { ende: "06:00", endeAm: "2027-01-01T05:00:00Z" },
      },
    };
    expect(einsatzVorschlaege(mitOffenemStempel, "n1")).toEqual([
      {
        personId: "n1",
        beginnTag: "2026-12-31",
        endeTag: "2027-01-01",
        startAm: "2026-12-31T21:00:00Z",
        endeAm: "2027-01-01T05:00:00Z",
        dauerMin: 480,
      },
    ]);

    /* 4. Bereitschaftsdienst-Split, Ruhezeit & ICS-Kalenderexport über Silvester -> Neujahr */
    const bSplit = bereitschaftTagesMinuten(
      "2026-12-31",
      { stufe: "B", beginn: "22:00", ende: "06:00" },
      { id: "B", art: "bereitschaft", faktor: 0.25 },
      "arbeitszeit",
    );
    expect(bSplit.get("2026-12-31")).toBe(120);
    expect(bSplit.get("2027-01-01")).toBe(360);

    expect(ruheNachEinsatz("2027-01-01T05:00:00Z", "2027-01-01T15:00:00Z", { einstellung: 11 })).toMatchObject({
      bewertbar: true,
      stunden: 10,
      unterschritten: true,
    });

    const termine = feedTermine(m0, "n1", "2026-12-31", 3);
    const silvesterTermin = termine.find((t) => t.datum === "2026-12-31");
    expect(silvesterTermin).toMatchObject({
      datum: "2026-12-31",
      endDatum: "2027-01-01",
      von: "22:00",
      bisZeit: "06:00",
    });
    const ics = baueICS("Haus Nord", [silvesterTermin], new Date("2026-12-31T12:00:00Z"));
    expect(ics).toContain("DTSTART;TZID=Europe/Berlin:20261231T220000");
    expect(ics).toContain("DTEND;TZID=Europe/Berlin:20270101T060000");
  });
});

/* ==========================================================================
   5. 24.04-Überträge (Urlaub, Fristen, Verfall & Stunden-/Überstundenkonten)
   ========================================================================== */
describe("5. 24.04-Überträge: Urlaubskonto/Fristen/Verfall & Überstunden-/Stundenkonten 2026 → 2027", () => {
  const fristenBasis = {
    ab: 2026,
    altbestandJahr: 2026,
    tilgung: "gesetzlichZuerst",
    hinweisVorlaufTage: 92,
    regeln: {},
  };

  it("24.04 Urlaubskonto: trennt 2026/2027, tilgt ältestes Jahr + gesetzlich zuerst, wahrt § 9 BUrlG & idempotenten Jahreswechsel", () => {
    expect(TILGUNG_STANDARD).toBe("gesetzlichZuerst");
    expect(VERFALL_FESTSTELLUNG_AN).toBe(true);
    expect(monatsende(2026, 0)).toBe("2026-12-31");
    expect(monatsende(2026, 3)).toBe("2027-03-31");
    expect(monatsende(2026, 15)).toBe("2028-03-31");

    const ma = person("ma", {
      rolle: "mitarbeiter",
      urlaubsanspruch: 30,
      urlaubsuebertrag: 2, // Altbestand vor/in 2026, darf 2027 nicht doppelt aufaddiert werden!
    });
    const mStart = betrieb(
      { urlaubsfristen: { ab: 2026, altbestandJahr: 2026 } },
      {},
      [person("l1", { rolle: "leitung" }), person("pl", { rolle: "planer" }), ma],
      {
        bundesland: "BE",
        anker: "2026-01-05",
        zyklus: { wochen: 1, tage: ["F", "F", "F", "F", "F", "-", "-"] },
        abwesenheiten: [
          /* 5 Tage Urlaub im Dez 2026, davon 2 Tage mit ärztlich nachgewiesener Krankheit (§ 9 BUrlG) -> nur 3 Tage Verbrauch! */
          { id: "u26", personId: "ma", art: "urlaub", von: "2026-12-14", bis: "2026-12-18" },
          { id: "k26", personId: "ma", art: "krank", von: "2026-12-17", bis: "2026-12-18", attest: true },
          /* 4 Tage Urlaub im Jan 2027 (Mo 11.01. - Do 14.01.2027) */
          { id: "u27", personId: "ma", art: "urlaub", von: "2027-01-11", bis: "2027-01-14" },
        ],
      },
    );

    const aktion = (m, rolle, pid, rumpf, tag) =>
      urlaubskontoAktion(
        m,
        rumpf,
        { personId: pid, name: pid, rolle },
        (r) => darf(rolle, r),
        { jetzt: new Date(`${tag}T09:00:00Z`), heute: tag, fristen: urlaubsfristen, arbeitstag: halbtagLage },
      );

    /* Aufteilung 2026: 20 Mindest + 5 Zusatz (§ 208 SGB IX) + 5 Tarif = 30 (+ 2 Altbestand unbestimmt = 32 gesamt 2026) */
    const rAuf = aktion(mStart, "leitung", "l1", {
      aktion: "ereignis",
      personId: "ma",
      ereignis: { typ: "aufteilung", jahr: 2026, tage: { mindest: 20, zusatz: 5, tarif: 5 } },
    }, "2026-01-10");
    expect(rAuf.status).toBeUndefined();

    /* Ohne erfasstes AU-Nachweisereignis im Urlaubskonto bleibt § 9 BUrlG fail-closed (27 Rest + Prüfhinweis) */
    const ohneAuNachweis = urlaubsfristen(rAuf.mandant, rAuf.mandant.personen.find((p) => p.id === "ma"), "2026-12-31", 2026);
    expect(ohneAuNachweis.jahre[2026].rest).toBe(27);
    expect(ohneAuNachweis.pruefen.join(" ")).toMatch(/§ 9 BUrlG/);

    /* Mit erfasstem ärztlichen Nachweis (arbeitsunfaehigkeit, nachweis: true) greift § 9 BUrlG -> +2 Tage Gutschrift = 29 Rest */
    const rAu = aktion(rAuf.mandant, "leitung", "l1", {
      aktion: "ereignis",
      personId: "ma",
      ereignis: { typ: "arbeitsunfaehigkeit", vonTag: "2026-12-17", bisTag: "2026-12-18", nachweis: true, langandauernd: false },
    }, "2026-12-20");
    expect(rAu.status).toBeUndefined();

    /* Jahreswechsel-Lauf am 2027-01-02: Rest aus 2026 = 32 - 5 + 2 (§ 9 BUrlG) = 29 Tage */
    const jw1 = aktion(rAu.mandant, "planer", "pl", { aktion: "jahreswechsel", jahr: 2026 }, "2027-01-02");
    expect(jw1.status).toBeUndefined();
    expect(jw1.ereignisse.find((e) => e.personId === "ma")).toMatchObject({ personId: "ma", jahr: 2026, rest: 29 });

    /* Idempotenz & Schutz gegen falsches Jahr */
    expect(aktion(jw1.mandant, "planer", "pl", { aktion: "jahreswechsel", jahr: 2026 }, "2027-01-03").ereignisse).toEqual([]);
    expect(aktion(jw1.mandant, "planer", "pl", { aktion: "jahreswechsel", jahr: 2027 }, "2027-01-03").status).toBe(422);

    /* Konto 2026 & 2027 in der Fachlogik (Invariante Anspruch − genommen = Rest; § 9 BUrlG erhöht verfügbaren Anspruch 2026 um +2 auf 34):
       2026: 30 + 2 Altbestand + 2 § 9 BUrlG = 34 verfügbar, 5 eingetragene Urlaubstage => 29 Rest;
       2027: Übertrag 29 + Neuanspruch 30 = 59 verfügbar, 4 genommen im Jan 2027 => 55 Rest */
    const k26 = urlaubskonto(jw1.mandant, jw1.mandant.personen.find((p) => p.id === "ma"), 2026);
    const k27 = urlaubskonto(jw1.mandant, jw1.mandant.personen.find((p) => p.id === "ma"), 2027);
    expect(k26).toMatchObject({ anspruch: 34, genommen: 5, rest: 29 });
    expect(k27).toMatchObject({ uebertrag: 29, anspruch: 59, genommen: 4, rest: 55 });

    /* Tilgungsreihenfolge am 2027-01-20: die 4 Urlaubstage im Jan 2027 tilgen zuerst 2026er gesetzlichen Bestand, 2027 bleibt auf 30! */
    const stand = urlaubsfristen(jw1.mandant, jw1.mandant.personen.find((p) => p.id === "ma"), "2027-01-20", 2027);
    const p26Tarif = stand.posten.find((x) => x.jahr === 2026 && x.art === "tarif");
    const p27 = stand.posten.find((x) => x.jahr === 2027);
    expect(p26Tarif.rest).toBe(5); // Tarif 2026 unberührt, solange gesetzlicher Urlaub 2026 vorhanden war
    expect(p27.rest).toBe(30); // Neuanspruch 2027 komplett unberührt
  });

  it("24.04 Verfall, Übertragungsgrund (31.03.2027), Storno, 15-Monats-AU (31.03.2028), Austritt & Berliner Hinweis-Mitternacht", () => {
    expect(STORNIERBAR).toContain("verfall");
    expect(STORNIERBAR).not.toContain("hinweis");
    expect(STORNIERBAR).not.toContain("kenntnisnahme");

    /* 1. Mit Übertragungsgrund -> Frist 2027-03-31; Verfall am 2027-03-31 gesperrt, am 2027-04-01 nur mit Kenntnisnahme zulässig, Storno stellt Anspruch wieder her */
    const basisEreignisse = [
      { id: "a1", typ: "aufteilung", am: "2026-01-05T09:00:00Z", von: WER, jahr: 2026, tage: { mindest: 6 } },
      { id: "g1", typ: "uebertragungsgrund", am: "2026-12-15T09:00:00Z", von: WER, jahr: 2026, grund: "betrieblich", text: "Jahresendabschluss" },
      {
        id: "h1", typ: "hinweis", am: "2027-01-05T09:00:00Z", von: WER,
        posten: [{ jahr: 2026, art: "mindest", tage: 6, fristEnde: "2027-03-31" }],
        aufforderung: true, belehrung: true, kanal: "mitteilung",
      },
      { id: "k1", typ: "kenntnisnahme", am: "2027-01-06T09:00:00Z", von: WER, hinweisId: "h1", weg: "app", datum: "2027-01-06" },
    ];
    const antrag = { jahr: 2026, art: "mindest", fristEnde: "2027-03-31", tage: 6 };

    const am3103 = urlaubsfristenRechnen({
      einstellung: fristenBasis, stichtag: "2027-03-31", bisJahr: 2027,
      ansprueche: { "2026": 6, "2027": 20 }, arbeitstage: { "2026": 5, "2027": 5 }, ereignisse: basisEreignisse,
    });
    expect(verfallPruefen(am3103, antrag, "2027-03-31")).toMatch(/noch nicht abgelaufen/);

    const am0104 = urlaubsfristenRechnen({
      einstellung: fristenBasis, stichtag: "2027-04-01", bisJahr: 2027,
      ansprueche: { "2026": 6, "2027": 20 }, arbeitstage: { "2026": 5, "2027": 5 }, ereignisse: basisEreignisse,
    });
    expect(verfallPruefen(am0104, antrag, "2027-04-01")).toBeNull();

    /* Festgestellter Verfall bucht 6 Tage aus; Storno stellt alle 6 Tage wieder her */
    const mitVerfall = urlaubsfristenRechnen({
      einstellung: fristenBasis, stichtag: "2027-04-02", bisJahr: 2027,
      ansprueche: { "2026": 6, "2027": 20 }, arbeitstage: { "2026": 5, "2027": 5 },
      ereignisse: [
        ...basisEreignisse,
        { id: "v1", typ: "verfall", am: "2027-04-01T10:00:00Z", von: WER, ...antrag, hinweisId: "h1" },
      ],
    });
    expect(mitVerfall.posten.find((x) => x.jahr === 2026).rest).toBe(0);
    expect(mitVerfall.posten.find((x) => x.jahr === 2026).verfallen).toBe(6);

    const nachStorno = urlaubsfristenRechnen({
      einstellung: fristenBasis, stichtag: "2027-04-03", bisJahr: 2027,
      ansprueche: { "2026": 6, "2027": 20 }, arbeitstage: { "2026": 5, "2027": 5 },
      ereignisse: [
        ...basisEreignisse,
        { id: "v1", typ: "verfall", am: "2027-04-01T10:00:00Z", von: WER, ...antrag, hinweisId: "h1", begruendung: "Frist 31.03.2027 abgelaufen" },
        { id: "s1", typ: "storno", am: "2027-04-02T10:00:00Z", von: WER, bezug: "v1", grund: "Krankheitsnachweis nachgereicht" },
      ],
    });
    expect(nachStorno.posten.find((x) => x.jahr === 2026).rest).toBe(6);
    expect(nachStorno.posten.find((x) => x.jahr === 2026).verfallen).toBe(0);

    /* 2. Durchgehende Langzeit-AU 2026 -> 15-Monats-Frist 2028-03-31, kein automatischer Verfall */
    const au = urlaubsfristenRechnen({
      einstellung: fristenBasis, stichtag: "2027-06-01", bisJahr: 2027,
      ansprueche: { "2026": 20, "2027": 20 }, arbeitstage: { "2026": 5, "2027": 5 },
      ereignisse: [
        { id: "a1", typ: "aufteilung", am: "2026-01-05T09:00:00Z", von: WER, jahr: 2026, tage: { mindest: 20 } },
        { id: "au1", typ: "arbeitsunfaehigkeit", am: "2026-12-20T09:00:00Z", von: WER, vonTag: "2026-01-01", bisTag: "2028-05-01", nachweis: true, langandauernd: true },
      ],
    });
    expect(au.posten.find((x) => x.jahr === 2026).naechsteFrist.am).toBe("2028-03-31");
    expect(au.posten.find((x) => x.jahr === 2026).verfallen).toBe(0);

    /* 3. Austritt am 2026-12-31: voller Anspruch 2026, 0 Anspruch 2027, Status Abgeltung (§ 7 Abs. 4 BUrlG) */
    expect(urlaubsBerechnung({ jahr: 2026, eintritt: "2022-01-01", austritt: "2026-12-31", arbeitstage: 5, referenz: 30 }).mindest).toBe(20);
    expect(urlaubsBerechnung({ jahr: 2027, eintritt: "2022-01-01", austritt: "2026-12-31", arbeitstage: 5, referenz: 30 }).mindest).toBe(0);

    /* 4. Resturlaub-Hinweissperre an der Berliner Mitternacht 2026-12-31 -> 2027-01-01 */
    const altH = {
      id: "m1",
      einstellungen: { resturlaubHinweise: "automatisch" },
      personen: [person("ma", { urlaubshinweis: "2026-10-01" })],
      nachrichten: [{ id: "h-2026", personId: "ma", art: "urlaubVerfaellt", erstellt: "2026-10-01T08:00:00Z", hinweisJahr: "2026" }],
    };
    const neuH = {
      ...altH,
      nachrichten: [...altH.nachrichten, { id: "h-neu", personId: "ma", art: "urlaubVerfaellt", erstellt: "2026-12-31T23:00:01Z" }],
    };
    expect(urlaubshinweiseSchuetzen(altH, neuH, "2026-12-31", { voll: true, jetzt: new Date("2026-12-31T22:59:59Z") }).nachrichten).toHaveLength(1);
    expect(urlaubshinweiseSchuetzen(altH, neuH, "2027-01-01", { voll: true, jetzt: new Date("2026-12-31T23:00:01Z") }).nachrichten).toHaveLength(2);
  });

  it("Überstunden- & Stundenkonten 2026 → 2027: prüft voll, grenzen (Kappung sichtbar), neustart, Kontobuchungen, Freeze & DATEV 1200", () => {
    expect(ERSTES_UEBERTRAG_JAHR).toBe(2027);
    expect(LOHNARTEN_STD.mehrarbeit.nr).toBe("1200");
    expect(regelFehler({ art: "grenzen", plus: null, minus: null })).toMatch(/Plus- oder Minusstunden/);
    expect(regelFehler({ art: "grenzen", plus: 20, minus: 10 })).toBeNull();

    const mon = monate("2026-11", "2028-01");
    const pPlus = person("plus", {
      wochenstunden: 30, // +1,5 h je 7,5-h-Arbeitstag
      stundenuebertrag: 10,
      kontobuchungen: [
        /* Überstundenauszahlung im Dez 2026 (-5 h): mindert Saldo 2026 und damit den Übertrag nach 2027, ohne Ist/Soll zu verfälschen */
        { id: "b-ausz-26", datum: "2026-12-15", art: "auszahlung", stunden: -5, grund: "Auszahlung Dez 2026" },
      ],
    });
    const pMinus = person("minus", {
      wochenstunden: 40, // -0,5 h je 7,5-h-Arbeitstag
      stundenuebertrag: 0,
      startsaldo: { ab: "2026-11-01", stunden: -8 },
    });
    const abw = Object.assign(
      {},
      plan(mon.flatMap((ym) => werktage(ym)), "plus"),
      plan(mon.flatMap((ym) => werktage(ym)), "minus"),
    );

    /* A) Voller Übertrag (Standard): keine Doppelanrechnung von stundenuebertrag/startsaldo, Buchung wirkt exakt einmal */
    const mVoll = betrieb({ kontobeginn: "2026-11-01" }, abw, [pPlus, pMinus]);
    expect(uebertragRegeln(mVoll)).toEqual({});
    expect(buchungen(pPlus)).toHaveLength(1);
    expect(buchungenSumme(pPlus, "2026-12-01", "2026-12-31")).toBe(-5);

    mitTagesdatum("2027-02-01", () => {
      const dezPlus = kontoPrognose(mVoll, pPlus, "2026-12");
      const dezMinus = kontoPrognose(mVoll, pMinus, "2026-12");
      expect(dezPlus).toBeGreaterThan(20);
      expect(dezMinus).toBeLessThan(-10);

      const ja27Plus = kontoJahresAnfang(mVoll, pPlus, 2027);
      const ja27Minus = kontoJahresAnfang(mVoll, pMinus, 2027);
      expect(ja27Plus).toMatchObject({ art: "uebertrag", vorjahr: dezPlus, anfang: dezPlus, nichtUebertragen: 0 });
      expect(ja27Minus).toMatchObject({ art: "uebertrag", vorjahr: dezMinus, anfang: dezMinus, nichtUebertragen: 0 });

      /* Jan 2027 = Anfang 2027 + Ist(Jan) - Soll(Jan) */
      expect(stundenkonto(mVoll, pPlus, "2027-01")).toBe(
        r1(dezPlus + istStunden(mVoll, pPlus, "2027-01").gesamt - sollStunden(mVoll, pPlus, "2027-01")),
      );

      /* B) Kappungsregel `grenzen` (+20 / -10): Gekappter Teil wird in `nichtUebertragen` ausgewiesen, nie still gelöscht; gilt fort in 2028 */
      const mGrenzen = betrieb(
        { kontobeginn: "2026-11-01", stundenkontoUebertrag: { 2027: { art: "grenzen", plus: 20, minus: 10 } } },
        abw,
        [pPlus, pMinus],
      );
      expect(regelFuer(mGrenzen, 2027)).toEqual({ art: "grenzen", plus: 20, minus: 10, quelle: "2027" });
      expect(regelFuer(mGrenzen, 2028)).toEqual({ art: "grenzen", plus: 20, minus: 10, quelle: "2027" });
      expect(kontoJahresAnfang(mGrenzen, pPlus, 2027)).toMatchObject({
        anfang: 20,
        vorjahr: dezPlus,
        nichtUebertragen: r1(dezPlus - 20),
      });
      expect(kontoJahresAnfang(mGrenzen, pMinus, 2027)).toMatchObject({
        anfang: -10,
        vorjahr: dezMinus,
        nichtUebertragen: r1(dezMinus - (-10)),
      });

      /* C) Regel `neustart` in 2027: setzt nur 2027 auf 0 (weist Vorjahr voll als nichtUebertragen aus); 2028 fällt auf `voll` zurück */
      const mNeustart = betrieb(
        { kontobeginn: "2026-11-01", stundenkontoUebertrag: { 2027: { art: "neustart" } } },
        abw,
        [pPlus, pMinus],
      );
      expect(regelFuer(mNeustart, 2027)).toEqual({ art: "neustart", plus: null, minus: null, quelle: "2027" });
      expect(regelFuer(mNeustart, 2028)).toEqual({ art: "voll", plus: null, minus: null, quelle: null });
      expect(kontoJahresAnfang(mNeustart, pPlus, 2027)).toMatchObject({
        anfang: 0,
        vorjahr: dezPlus,
        nichtUebertragen: dezPlus,
      });
      expect(regelAnwenden(42.3, { art: "neustart" })).toEqual({ anfang: 0, nichtUebertragen: 42.3 });
    });

    /* D) Monatsabschluss 2026-12 & 2027-01: Buchungssperre in abgeschlossene Monate, DATEV Lohnart 1200 & Revisionsschutz */
    const mDez = abschliessenOk(mVoll, "2026-12", "2027-01-04");
    expect(
      buchungFehler(mDez, pPlus, { id: "b-sp", datum: "2026-12-20", art: "korrektur", stunden: 2, grund: "Nachbuchung" }, "2027-01-05"),
    ).toMatch(/abgeschlossene/);
    expect(
      buchungFehler(mDez, pPlus, { id: "b-pos", datum: "2027-01-05", art: "auszahlung", stunden: 4, grund: "Falsch herum" }, "2027-01-05"),
    ).toMatch(/negative Stunden/);
    expect(
      buchungFehler(mDez, pPlus, { id: "b-ok", datum: "2027-01-05", art: "korrektur", stunden: 2.5, grund: "Nachtrag Jan 2027" }, "2027-01-05"),
    ).toBeNull();

    const mJan = abschliessenOk(mDez, "2027-01", "2027-02-03");
    expect(mJan[IST_EINGEFROREN][betriebsSchluessel("2027-01")].v).toBe(FREEZE_SCHEMA);
    expect(mJan[IST_EINGEFROREN]["plus|2027-01"].ue).toBe(mDez[IST_EINGEFROREN]["plus|2026-12"].k);

    const saetzeJan = datevSaetze(mJan, "2027-01");
    expect(saetzeJan.find((z) => z.personalnummer === "plus" && z.lohnart === "1200")?.stunden).toBe(
      Math.round(mJan[IST_EINGEFROREN]["plus|2027-01"].k * 100) / 100,
    );
    expect(saetzeJan.find((z) => z.personalnummer === "minus" && z.lohnart === "1200")).toBeUndefined();

    /* Wiederöffnen und Ändern von 2026-12 lässt eingefrorenen 2027-01 unverändert und markiert vormonatGeaendert */
    const kJanVorher = mJan[IST_EINGEFROREN]["plus|2027-01"].k;
    const offenDez = wiederoeffnen(mJan, { monat: "2026-12", grund: "Revision Test" }, WER, new Date("2027-02-04T10:00:00Z"), "w14-wo");
    expect(offenDez.status).toBeUndefined();
    const korrigiert = { ...offenDez.mandant, abweichungen: { ...offenDez.mandant.abweichungen } };
    delete korrigiert.abweichungen["plus|2026-12-01"];
    const neuDez = abschliessenOk(korrigiert, "2026-12", "2027-02-05");
    expect(datevHinweise(neuDez, "2027-01").vormonatGeaendert).toEqual(["2026-12"]);
    expect(istEinfrieren(mVoll, "2027-01")["*|2027-01"].ja).toBeDefined();
    mitTagesdatum("2027-02-10", () => {
      expect(stundenkonto(neuDez, neuDez.personen.find((x) => x.id === "plus"), "2027-01")).toBe(kJanVorher);
    });
  });
});

/* ==========================================================================
   6. KW-53- und Kalenderwochen-Grenzen (2026-W53 → 2027-W01 → 2027-W52)
   ========================================================================== */
describe("6. KW-53- und Kalenderwochen-Grenzen (2026-W53 → 2027-W01 → 2027-W52)", () => {
  it("ordnet alle Tage der Jahreswechselwoche 2026-12-28..2027-01-03 der ISO-KW 53 (2026) und 2027-12-27..2028-01-02 der KW 52 (2027) zu", () => {
    /* 2026 beginnt am Donnerstag (2026-01-01) -> 2026 hat 53 ISO-Kalenderwochen! */
    expect(isoKw("2026-01-01")).toBe(1);
    expect(isoKw("2026-12-27")).toBe(52);
    for (const tag of [
      "2026-12-28", // Mo
      "2026-12-29", // Di
      "2026-12-30", // Mi
      "2026-12-31", // Do (bestimmt das ISO-Wochenjahr 2026!)
      "2027-01-01", // Fr (Neujahr 2027 liegt in KW 53 des ISO-Jahres 2026!)
      "2027-01-02", // Sa
      "2027-01-03", // So
    ]) {
      expect(isoKw(tag), `isoKw(${tag})`).toBe(53);
      expect(montag(tag), `montag(${tag})`).toBe("2026-12-28");
      expect(wochenSchluessel(tag), `wochenSchluessel(${tag})`).toBe("2026-12-28");
    }

    /* KW 1 des Jahres 2027 beginnt erst am Montag, 2027-01-04 */
    for (const tag of ["2027-01-04", "2027-01-05", "2027-01-10"]) {
      expect(isoKw(tag), `isoKw(${tag})`).toBe(1);
      expect(montag(tag), `montag(${tag})`).toBe("2027-01-04");
      expect(wochenSchluessel(tag), `wochenSchluessel(${tag})`).toBe("2027-01-04");
    }

    /* 2027 beginnt am Freitag und ist kein Schaltjahr -> 2027 endet mit KW 52 (KEINE KW 53 in 2027!) */
    for (const tag of ["2027-12-27", "2027-12-31", "2028-01-01", "2028-01-02"]) {
      expect(isoKw(tag), `isoKw(${tag})`).toBe(52);
      expect(montag(tag), `montag(${tag})`).toBe("2027-12-27");
    }
    expect(isoKw("2028-01-03")).toBe(1);

    /* montagDerWoche in Europe/Berlin über Silvester-Mitternacht & Sonntag->Montag 2027-01-03/04 */
    expect(montagDerWoche("2026-12-31T22:59:59Z")).toBe("2026-12-28");
    expect(montagDerWoche("2026-12-31T23:00:00Z")).toBe("2026-12-28");
    expect(montagDerWoche("2027-01-03T22:59:59Z")).toBe("2026-12-28");
    expect(montagDerWoche("2027-01-03T23:00:00Z")).toBe("2027-01-04");
  });

  it("führt Wochenblättern, Besetzungs-/Untergrenzenraster, maxDiensteWoche und Doppelwochen-Lenkzeit nahtlos über KW 53 → KW 1", () => {
    expect(wocheAb("2027-01-01", 0)).toBe("2026-12-28");
    expect(wocheAb("2027-01-01", 1)).toBe("2027-01-04");
    expect(wocheAb("2027-01-04", -1)).toBe("2026-12-28");

    const frueh = {
      id: "F",
      name: "Früh",
      kurz: "F",
      start: "06:00",
      ende: "14:00",
      pause: 30,
      mindest: { mo_do: 1, fr: 1, sa: 1, so: 1, feiertag: 1 },
    };
    const p1 = person("p1", { einschraenkungen: { maxDiensteWoche: 5 } });
    const m = betrieb(
      {},
      {
        "p1|2026-12-28": "F",
        "p1|2026-12-29": "F",
        "p1|2026-12-30": "F",
        "p1|2026-12-31": "F",
        "p1|2027-01-01": "F",
        "p1|2027-01-02": "F", // 6. Dienst in derselben KW 53 (über Jahresgrenze!)
      },
      [p1],
      { dienstarten: [frueh], zyklus: { tage: [] } },
    );

    const pw53 = planWoche(m, p1, wocheAb("2027-01-01", 0));
    expect(pw53.kw).toBe(53);
    expect(pw53.tage.map((t) => t.datum)).toEqual([
      "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03",
    ]);
    expect(pw53.tage.filter((t) => t.dienstId === "F")).toHaveLength(6);

    expect(besetzungRaster(m, "2027-01-01").kw).toBe(53);
    expect(besetzungRaster(m, "2027-01-04").kw).toBe(1);
    expect(untergrenzenWoche([], "2027-01-02").kw).toBe(53);
    expect(untergrenzenWoche([], "2027-01-04").kw).toBe(1);

    /* maxDiensteWoche erkennt 6 Dienste in KW 53 auch dann, wenn nur Januar 2027 (ab 2027-01-01) geprüft wird! */
    const befJan = pruefen(m, "2027-01-01", "2027-01-31");
    expect(befJan.some((b) => b.art === "einschraenkung" && b.titel.includes("6 Dienste in der Woche"))).toBe(true);

    /* EU-Lenkzeiten (VO 561/2006): Doppelwoche KW 53 (2026-12-28..2027-01-03) + KW 1 (2027-01-04..2027-01-10) > 90 h (5400 min) */
    const kw53Tage = fahrWochentage("2026-12-28");
    const kw01Tage = fahrWochentage("2027-01-04");
    expect(kw53Tage[3]).toBe("2026-12-31");
    expect(kw53Tage[4]).toBe("2027-01-01");
    const vorwocheMin = 5 * 540; // 45 h in KW 53 (einzeln <= 56 h zulässig)
    const kw01Lens = [540, 540, 540, 540, 540, 180, 0]; // 48 h in KW 1 (einzeln <= 56 h, jeder Tag <= 9 h) => 93 h Doppelwoche > 90 h!
    const kw01Eintraege = kw01Tage.map((d, i) => ({ datum: d, lenkzeit: kw01Lens[i], pause: 45, ruhezeit: 660 }));
    const lenkUrteil = pruefeWoche(kw01Eintraege, vorwocheMin);
    expect(lenkUrteil.urteil).toBe("rot");
    expect(lenkUrteil.summe).toBe(2880);
    expect(lenkUrteil.befunde).toEqual([
      expect.objectContaining({ schwere: "danger", regel: "Art. 6 Abs. 3 VO (EG) 561/2006" }),
    ]);

    /* reserveJeWoche bildet KW 53 -> KW 1 -> KW 2 -> KW 3 am Jahreswechsel korrekt über isoKw(w.von) ab */
    const mUnterbesetzt = betrieb({}, {}, [person("p1")], { dienstarten: [frueh], zyklus: { tage: [] } });
    const bl = belastbarkeit(mUnterbesetzt, 4);
    expect(reserveJeWoche(bl).map((w) => [w.von, w.kw])).toEqual([
      ["2026-12-28", 53],
      ["2027-01-04", 1],
      ["2027-01-11", 2],
      ["2027-01-18", 3],
    ]);
  });

  /* W14-1 behoben (W31): belastbarkeit() und reserveBand() nutzen konsistent isoKw(w.von) statt 0-basiertem Index. */
  it("W14-1: reserveBand(belastbarkeit(...)) nennt in der Jahreswechselwoche 2026-12-28..2027-01-03 „KW 53“ statt „KW 0“", () => {
    const frueh = {
      id: "F",
      name: "Frühschicht",
      kurz: "F",
      start: "06:00",
      ende: "14:00",
      pause: 30,
      mindest: { mo_do: 2, fr: 2, sa: 2, so: 2, feiertag: 2 },
    };
    const m = betrieb({}, { "p1|2026-12-28": "F" }, [person("p1")], { dienstarten: [frueh], zyklus: { tage: [] } });
    const bl = belastbarkeit(m, 4);
    expect(isoKw(bl[0].von)).toBe(53);
    expect(bl.map((w) => w.kw)).toEqual([53, 1, 2, 3]);
    expect(bl[0].stufe).toBe("ohne Reserve");
    const band = reserveBand(bl);
    expect(band).not.toBeNull();
    expect(band.titel).toBe("KW 53 hat keine Reserve.");
    expect(reserveBand([{ ...bl[0], kw: 0 }]).titel).toBe("KW 53 hat keine Reserve.");
  });

  /* W14-4 behoben (W31): wiedereingliederung / stundengrenzeWoche wird wochenweise wie maxDiensteWoche geprüft
     (inkl. KW 53, freier Montag, DST-Stunden über dauerAm, und ohne Leak vor w.von). */
  it("W14-4: pruefen() erkennt Überschreitungen der Wochenstundengrenze/Wiedereingliederung in KW 53 ab Fr 2027-01-01 und bei freiem Montag", () => {
    const tag8 = { id: "T8", name: "Tag8", start: "08:00", ende: "16:30", pause: 30 };
    expect(dauer(tag8)).toBe(8);
    const pWe = person("we1", {
      einschraenkungen: {
        wiedereingliederung: { von: "2027-01-01", bis: "2027-01-31", maxStundenWoche: 12 },
      },
    });
    const m = betrieb(
      {},
      {
        /* Fr 01.01., Sa 02.01., So 03.01.2027 = 24 h in KW 53 bei max. 12 h/Woche! */
        "we1|2027-01-01": "T8",
        "we1|2027-01-02": "T8",
        "we1|2027-01-03": "T8",
        /* KW 1: Mo 04.01. frei, Di 05.01. + Mi 06.01. = 16 h > 12 h */
        "we1|2027-01-05": "T8",
        "we1|2027-01-06": "T8",
      },
      [pWe],
      { dienstarten: [tag8], zyklus: { tage: [] } },
    );

    const befundeJan = pruefen(m, "2027-01-01", "2027-01-31").filter(
      (b) => b.art === "einschraenkung" && b.personId === "we1" && b.titel.includes("Wiedereingliederung überschritten"),
    );
    expect(befundeJan).toHaveLength(2);
    expect(befundeJan.map((b) => b.datum)).toEqual(["2027-01-01", "2027-01-04"]);

    /* Dezember 2026 (vor w.von = 2027-01-01) darf keinen Wiedereingliederungs-Befund melden */
    const befundeDez = pruefen(m, "2026-12-01", "2026-12-31").filter(
      (b) => b.art === "einschraenkung" && b.personId === "we1" && b.titel.includes("Wiedereingliederung überschritten"),
    );
    expect(befundeDez).toHaveLength(0);
  });
});
