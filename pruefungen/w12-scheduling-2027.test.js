import { describe, it, expect, afterEach, vi } from "vitest";
import {
  SCHICHTMODELL_WIRKUNG_FRUEHESTENS,
  schichtmodellWirkungAn,
  schichtmodellWirkungAb,
  schichtmodellWirkungWirksam,
  schichtmodellWirkungBetriebe,
  schichtmodellSchalterLesen,
  mitSchichtmodellSchalter,
  KALENDER_UMSTELLUNG_FRUEHESTENS,
  kalenderUmstellungAn,
  kalenderUmstellungBetriebe,
  kalenderUmstellungStichtag,
  LOHN_FREIGABE_STANDARD_FRUEHESTENS,
  lohnStichtagRoh,
  lohnStandardFuer,
  lohnStandardJetzt,
  zweiteFreigabeFuer,
  stornoFuer,
  folgemonateFuer,
} from "../server/lib/schalter.mjs";
import { wirkungsbeginnFestschreiben, WIRKUNG_AB_FELD } from "../server/lib/schichtmodell-sperre.mjs";
import { altlinkBereinigenAb } from "../server/lib/kalender-altlinks.mjs";
import { feedTermine } from "../server/lib/kalenderfeed.mjs";
import { baueICS, terminFehler } from "../server/funktionen/kalender.mjs";
import { urlaubsfristenRechnen, verfallPruefen } from "../server/lib/urlaubsfristen.mjs";
import { urlaubskontoAktion } from "../server/lib/urlaubskonto.mjs";
import { urlaubshinweiseSchuetzen } from "../server/lib/resturlaub-hinweise.mjs";
import { stempelZiel, nachtdienstOffen, heuteBerlin } from "../server/lib/zeiterfassung.mjs";
import { tagesanteile } from "../server/lib/isteinfrieren.mjs";
import { kontoImJahr, startsaldoVerbraucht } from "../server/lib/stundenkonto-uebertrag.mjs";
import { sollMonat } from "../server/lib/monatssoll.mjs";
import { feiertage, feiertag, ostern } from "../server/lib/feiertage.mjs";
import { fruehesterWirkungsmonat, standardEinfuehren } from "../server/lib/lohn-standard.mjs";
import { betriebstag } from "../server/lib/betriebszeit.mjs";

const ENV_KEYS = [
  "CENTRIC_SCHICHTMODELL_WIRKUNG",
  "CENTRIC_SCHICHTMODELL_WIRKUNG_AB",
  "CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE",
  "CENTRIC_KALENDER_UMSTELLUNG",
  "CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE",
  "CENTRIC_LOHN_FREIGABE_STANDARD_AB",
  "CENTRIC_LOHN_ZWEITE_FREIGABE",
  "CENTRIC_LOHN_STORNO",
  "CENTRIC_LOHN_FOLGEMONATE",
];
const ENV_BACKUP = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

afterEach(() => {
  vi.useRealTimers();
  for (const k of ENV_KEYS) {
    if (ENV_BACKUP[k] === undefined) delete process.env[k];
    else process.env[k] = ENV_BACKUP[k];
  }
});

describe("W12 1. Schichtmodell-Planwirkung (12.03) — Jahreswechsel 2026-12-31 → 2027-01-01", () => {
  it("Vorgabe an, _AB=2027-01-01: Beobachtung 2026-12-31 (Berlin) sperrt auf 2027-01-01, 2027-01-01 (Berlin) schiebt auf 2027-02-01", () => {
    delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG;
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "2027-01-01";
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = "raum1/m1=2027-01-01";

    expect(SCHICHTMODELL_WIRKUNG_FRUEHESTENS).toBe("2027-01-01");
    expect(schichtmodellWirkungAn()).toBe(true);
    expect(schichtmodellWirkungAb()).toBe("2027-01-01");
    expect(schichtmodellWirkungWirksam()).toBe(true);

    const basis = { mandanten: [{ id: "m1", name: "Pilot", monatsabschluss: { "2026-12": { abgeschlossen: true } } }] };
    const vorMitternacht = betriebstag(new Date("2026-12-31T22:59:59.999Z"));
    const abMitternacht = betriebstag(new Date("2026-12-31T23:00:00.000Z"));
    expect(vorMitternacht).toBe("2026-12-31");
    expect(abMitternacht).toBe("2027-01-01");

    const amSilvester = wirkungsbeginnFestschreiben(basis, basis, { heute: vorMitternacht, raum: "raum1", durch: "test" });
    expect(amSilvester.mandanten[0][WIRKUNG_AB_FELD]).toBe("2027-01-01");

    const amNeujahr = wirkungsbeginnFestschreiben(basis, basis, { heute: abMitternacht, raum: "raum1", durch: "test" });
    expect(amNeujahr.mandanten[0][WIRKUNG_AB_FELD]).toBe("2027-02-01");

    const mitJanZu = { mandanten: [{ id: "m1", name: "Pilot", monatsabschluss: { "2027-01": { abgeschlossen: true } } }] };
    expect(wirkungsbeginnFestschreiben(mitJanZu, mitJanZu, { heute: vorMitternacht, raum: "raum1", durch: "test" }).mandanten[0][WIRKUNG_AB_FELD]).toBe("2027-02-01");
  });

  it("Snapshot-Isolation und widersprüchliche Doppelnennung (2026-12-01 vs 2027-01-01) fail-closed", () => {
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "an";
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "2027-01-01";
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = "raum1/m1=2026-12-01,raum1/m1=2027-01-01";
    const parsed = schichtmodellWirkungBetriebe();
    expect(parsed.eintraege.has("raum1/m1")).toBe(false);
    expect(parsed.ungueltig).toBeGreaterThanOrEqual(2);

    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = "raum1/m1=2027-01-01";
    const snap = schichtmodellSchalterLesen();
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "aus";
    expect(schichtmodellWirkungWirksam()).toBe(false);
    expect(mitSchichtmodellSchalter(snap, () => schichtmodellWirkungWirksam())).toBe(true);
    expect(() => mitSchichtmodellSchalter({}, () => true)).toThrow(TypeError);
  });
});

describe("W12 2. Kalender-/ICS-Export & Umstellung (PB-41) — Silvester → Neujahr 2027", () => {
  it("erzwingt KALENDER_UMSTELLUNG_FRUEHESTENS='2026-12-25', Vorgabe an und 90-Tage-Frist im Nicht-Schaltjahr 2027", () => {
    delete process.env.CENTRIC_KALENDER_UMSTELLUNG;
    process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE = "raum1/m0=2026-12-24,raum1/m1=2026-12-25,raum1/m2=2027-01-01";

    expect(KALENDER_UMSTELLUNG_FRUEHESTENS).toBe("2026-12-25");
    expect(kalenderUmstellungAn()).toBe(true);
    const l = kalenderUmstellungBetriebe();
    expect(l.zuFrueh).toBe(1);
    expect(l.eintraege.has("raum1/m0")).toBe(false);
    expect(kalenderUmstellungStichtag("raum1", "m1")).toBe("2026-12-25");
    expect(kalenderUmstellungStichtag("raum1", "m2")).toBe("2027-01-01");

    expect(altlinkBereinigenAb({ bestand: "raum1", mandantId: "m1" })).toEqual({ stichtag: "2026-12-25", ab: "2027-03-25" });
    expect(altlinkBereinigenAb({ bestand: "raum1", mandantId: "m2" })).toEqual({ stichtag: "2027-01-01", ab: "2027-04-01" });

    process.env.CENTRIC_KALENDER_UMSTELLUNG = "aus";
    expect(kalenderUmstellungAn()).toBe(false);
    expect(kalenderUmstellungStichtag("raum1", "m2")).toBeNull();
  });

  it("liefert geteilte Silvesternachtdienste und 24:00-Enden im ICS-Feed fehlerfrei über 2026-12-31 → 2027-01-01", () => {
    const m = {
      name: "Pilotbetrieb",
      bundesland: "BY",
      standorte: [{ id: "st1", name: "Haus A" }],
      einheiten: [{ id: "e1", standortId: "st1" }],
      dienstarten: [
        { id: "G1", name: "Geteilt Nacht", start: "08:00", ende: "12:00", pause: 0, zweiterAbschnitt: { start: "22:00", ende: "02:00" } },
        { id: "G2", name: "Geteilt NachMitternacht", start: "18:00", ende: "21:00", pause: 0, zweiterAbschnitt: { start: "00:30", ende: "02:30" } },
        { id: "S24", name: "Spaet bis 24", start: "16:00", ende: "24:00", pause: 30 },
      ],
      personen: [
        { id: "p1", rolle: "mitarbeiter", eintritt: "2026-01-01", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }] },
        { id: "p2", rolle: "mitarbeiter", eintritt: "2026-01-01", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }] },
        { id: "p3", rolle: "mitarbeiter", eintritt: "2026-01-01", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }] },
      ],
      abweichungen: { "p1|2026-12-31": "G1", "p2|2026-12-31": "G2", "p3|2026-12-31": "S24" },
      abwesenheiten: [],
      einstellungen: { planFreigabePflicht: false },
    };

    const t1 = feedTermine(m, "p1", "2027-01-01", 2);
    expect(t1.every((t) => terminFehler(t) === null)).toBe(true);
    expect(t1).toHaveLength(1);
    expect(t1[0]).toMatchObject({ id: "d-p1-2026-12-31-2", datum: "2026-12-31", von: "22:00", endDatum: "2027-01-01", bisZeit: "02:00" });

    const t2 = feedTermine(m, "p2", "2027-01-01", 2);
    expect(t2.every((t) => terminFehler(t) === null)).toBe(true);
    expect(t2).toHaveLength(1);
    expect(t2[0]).toMatchObject({ id: "d-p2-2026-12-31-2", datum: "2027-01-01", von: "00:30", endDatum: "2027-01-01", bisZeit: "02:30" });

    const t3Silvester = feedTermine(m, "p3", "2026-12-31", 1);
    expect(t3Silvester.every((t) => terminFehler(t) === null)).toBe(true);
    const ics3 = baueICS(m.name, t3Silvester, new Date("2026-12-31T23:30:00.000Z"));
    expect(ics3).toContain("DTSTAMP:20261231T233000Z");
    expect(ics3).toContain("DTSTART;TZID=Europe/Berlin:20261231T160000");
    expect(ics3).toContain("DTEND;TZID=Europe/Berlin:20270101T000000");
    expect(feedTermine(m, "p3", "2027-01-01", 1)).toHaveLength(0);
  });
});

describe("W12 3. Urlaubs-/Resturlaubs-Jahreswechsel (2026 → 2027)", () => {
  function baueFristen(m, p, stichtag) {
    return urlaubsfristenRechnen({
      einstellung: m.einstellungen.urlaubsfristen,
      stichtag,
      bisJahr: Number(stichtag.slice(0, 4)),
      ansprueche: { 2026: 30, 2027: 30 },
      verbrauch: Array.from({ length: 20 }, (_, i) => ({ datum: `2026-07-${String(i + 1).padStart(2, "0")}`, tage: 1 })),
      arbeitstage: { 2026: 5, 2027: 5 },
      eintritt: p.eintritt,
      unterbrechungen: p.unterbrechungen || [],
      ereignisse: (m.urlaubskonten && m.urlaubskonten[p.id] && m.urlaubskonten[p.id].ereignisse) || [],
    });
  }

  it("Regression: jahreswechsel (2026-12-31) speichert posten vom Stichtag 31.12.2026 statt Endstand nach 2027-Ereignissen", () => {
    const szenarien = [
      {
        name: "Korrektur +3 am 2027-01-05 für 2026",
        heute: "2027-01-05",
        jetzt: new Date("2027-01-05T10:00:00.000Z"),
        unterbrechungen: [],
        ereignisse: [
          { id: "k1", typ: "korrektur", jahr: 2026, art: "unbestimmt", tage: 3, grund: "Nachtrag", am: "2027-01-05T08:00:00.000Z", von: { personId: "l1", name: "L", rolle: "leitung" } },
        ],
        erwartetRest2026: 10,
      },
      {
        name: "Verfall zum 2027-03-31 nach Übertragungsgrund",
        heute: "2027-04-02",
        jetzt: new Date("2027-04-02T10:00:00.000Z"),
        unterbrechungen: [],
        ereignisse: [
          { id: "u1", typ: "uebertragungsgrund", jahr: 2026, grund: "betrieblich", text: "Personalmangel", am: "2026-12-10T08:00:00.000Z", von: { personId: "l1", name: "L", rolle: "leitung" } },
          { id: "v1", typ: "verfall", jahr: 2026, art: "unbestimmt", fristEnde: "2027-03-31", tage: 10, begruendung: "Nach Hinweis", am: "2027-04-01T08:00:00.000Z", von: { personId: "l1", name: "L", rolle: "leitung" } },
        ],
        erwartetRest2026: 10,
      },
      {
        name: "Wiedereintritt-Lücke ab 2027-02-01",
        heute: "2027-02-05",
        jetzt: new Date("2027-02-05T10:00:00.000Z"),
        unterbrechungen: [{ von: "2027-01-15", ab: "2027-02-01" }],
        ereignisse: [],
        erwartetRest2026: 10,
      },
      {
        name: "Korrektur +2 für 2027 schon im Dezember 2026 erfasst",
        heute: "2027-01-02",
        jetzt: new Date("2027-01-02T10:00:00.000Z"),
        unterbrechungen: [],
        ereignisse: [
          { id: "k2", typ: "korrektur", jahr: 2027, art: "unbestimmt", tage: 2, grund: "Vorab", am: "2026-12-20T08:00:00.000Z", von: { personId: "l1", name: "L", rolle: "leitung" } },
        ],
        erwartetRest2026: 12,
      },
    ];

    for (const sz of szenarien) {
      const m = {
        id: "m1",
        einstellungen: { urlaubsfristen: { ab: 2026 } },
        personen: [{ id: "p1", name: "Test", rolle: "mitarbeiter", eintritt: "2020-01-01", urlaubsanspruch: 30, unterbrechungen: sz.unterbrechungen }],
        urlaubskonten: { p1: { ereignisse: sz.ereignisse } },
      };
      const res = urlaubskontoAktion(
        m,
        { aktion: "jahreswechsel" },
        { personId: "l1", name: "L", rolle: "leitung" },
        () => true,
        { jetzt: sz.jetzt, heute: sz.heute, fristen: baueFristen },
      );
      expect(res.ereignisse, sz.name).toHaveLength(1);
      const ev = res.ereignisse[0];
      expect(ev.rest, sz.name).toBe(sz.erwartetRest2026);
      const postenSumme = ev.posten.reduce((s, x) => s + x.rest, 0);
      expect(postenSumme, sz.name).toBe(ev.rest);
      const neu = baueFristen(res.mandant, res.mandant.personen[0], sz.heute);
      expect(neu.pruefen.filter((x) => x.includes("weicht vom festgehaltenen ab")), sz.name).toEqual([]);
    }
  });

  it("trennt Verfallsmöglichkeit und Hinweisjahr exakt an Europe/Berlin-Mitternacht 2026-12-31 → 2027-01-01", () => {
    const erg = urlaubsfristenRechnen({
      einstellung: { ab: 2026, tilgung: "gesetzlichZuerst", hinweisVorlaufTage: 92, regeln: {} },
      stichtag: "2027-01-01",
      bisJahr: 2026,
      ansprueche: { 2026: 20 },
      verbrauch: [],
      arbeitstage: { 2026: 5 },
      eintritt: "2020-01-01",
      ereignisse: [
        { id: "a1", typ: "aufteilung", jahr: 2026, tage: { mindest: 20 }, am: "2026-01-02T08:00:00.000Z" },
        { id: "h1", typ: "hinweis", am: "2026-09-01T08:00:00.000Z", posten: [{ jahr: 2026, art: "mindest", tage: 20, fristEnde: "2026-12-31" }], aufforderung: true, belehrung: true, kanal: "app" },
        { id: "k1", typ: "kenntnisnahme", am: "2026-09-02T08:00:00.000Z", hinweisId: "h1", weg: "app", datum: "2026-09-02" },
      ],
    });
    expect(verfallPruefen(erg, { jahr: 2026, art: "mindest", fristEnde: "2026-12-31", tage: 20 }, "2026-12-31")).toMatch(/noch nicht abgelaufen/);
    expect(verfallPruefen(erg, { jahr: 2026, art: "mindest", fristEnde: "2026-12-31", tage: 20 }, "2027-01-01")).toBeNull();

    const altM = { einstellungen: { resturlaubHinweise: "automatisch" }, personen: [{ id: "p1" }], nachrichten: [] };
    const neuM = {
      ...altM,
      nachrichten: [{ id: "n1", personId: "p1", art: "urlaubVerfaellt", erstellt: "2026-12-31T23:30:00.000Z" }],
    };
    const geschuetzt = urlaubshinweiseSchuetzen(altM, neuM, "2027-01-01", { voll: true, jetzt: new Date("2026-12-31T23:30:00.000Z") });
    expect(geschuetzt.nachrichten[0].hinweisJahr).toBe("2027");
    expect(geschuetzt.personen[0].urlaubshinweis).toBe("2027-01-01");
  });
});

describe("W12 4. Zeitkonten & Silvester-/Neujahrsnachtschicht (2026-12 → 2027-01)", () => {
  it("ordnet vergessenes Einstempeln und zweiten Abschnitt nach Mitternacht dem Schichttag 2026-12-31 zu", () => {
    const m = {
      bundesland: "BY",
      standorte: [{ id: "st1", name: "H1" }],
      einheiten: [{ id: "e1", standortId: "st1" }],
      dienstarten: [
        { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 0 },
        { id: "G2", name: "Geteilt", start: "18:00", ende: "21:00", pause: 0, zweiterAbschnitt: { start: "00:30", ende: "02:30" } },
      ],
      personen: [
        { id: "p1", eintritt: "2026-01-01", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }] },
        { id: "p2", eintritt: "2026-01-01", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }] },
      ],
      abweichungen: { "p1|2026-12-31": "N", "p2|2026-12-31": "G2" },
      einstempeln: { "p2|2026-12-31": { start: "18:00", ende: "21:00", startAm: "2026-12-31T17:00:00.000Z" } },
    };

    const endeNacht = new Date("2027-01-01T05:00:00.000Z"); // 06:00 CET
    expect(heuteBerlin(endeNacht)).toBe("2027-01-01");
    expect(nachtdienstOffen(m, m.personen[0], "2027-01-01", endeNacht)).toBe(true);
    expect(stempelZiel(m, m.personen[0], "ende", endeNacht).datum).toBe("2026-12-31");

    const startAbschnitt2 = new Date("2026-12-31T23:30:00.000Z"); // 2027-01-01 00:30 CET
    expect(heuteBerlin(startAbschnitt2)).toBe("2027-01-01");
    expect(stempelZiel(m, m.personen[1], "start", startAbschnitt2, null, { zweiterAbschnittOffen: true })).toMatchObject({
      datum: "2026-12-31",
      paar2: true,
    });

    expect(tagesanteile("2026-12-31", { start: "22:00", ende: "06:00" })).toEqual([
      { datum: "2026-12-31", minuten: 120 },
      { datum: "2027-01-01", minuten: 360 },
    ]);
    expect(tagesanteile("2026-12-31", { start: "16:00", ende: "24:00" })).toEqual([
      { datum: "2026-12-31", minuten: 480 },
    ]);
  });

  it("trennt kontoImJahr/startsaldoVerbraucht am Stichtag 2026-12-31 vs 2027-01-01 und berechnet Neujahr 2027 im Monatssoll", () => {
    const p = { id: "p1", eintritt: "2026-01-01", wochenstunden: 40, zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }] };
    const mDez = { einstellungen: { kontobeginn: "2026-12-31" }, personen: [p] };
    const mJan = { einstellungen: { kontobeginn: "2027-01-01" }, personen: [p] };
    expect(kontoImJahr(mDez, p, 2026)).toBe(true);
    expect(startsaldoVerbraucht(mDez, p, 2027)).toBe(true);
    expect(kontoImJahr(mJan, p, 2026)).toBe(false);
    expect(startsaldoVerbraucht(mJan, p, 2027)).toBe(false);

    const basisM = (feiertagsregel) => ({
      bundesland: "BY",
      standorte: [{ id: "st1", bundesland: "BY" }],
      einheiten: [{ id: "e1", standortId: "st1" }],
      anker: "2027-01-01",
      zyklus: { tage: ["T", "T", "T", "T", "T", "-", "-"] }, // Fr 2027-01-01 ist Diensttag
      einstellungen: feiertagsregel ? { feiertagsregel } : {},
    });
    // Zyklus ab Fr 2027-01-01: Fr–Di Diensttag, Mi–Do frei ⇒ Neujahr (Fr 01.01.) ist Diensttag, HL3K (Mi 06.01. in BY) ist freier Werktag.
    const sollEntfaellt = sollMonat(basisM({ diensttag: "soll-entfaellt", freierTag: "keine" }), p, "2027-01");
    const sollBleibt = sollMonat(basisM({ diensttag: "soll-bleibt", freierTag: "keine" }), p, "2027-01");
    const sollMinderung = sollMonat(basisM({ diensttag: "soll-entfaellt", freierTag: "minderung" }), p, "2027-01");
    expect(sollBleibt - sollEntfaellt).toBe(8); // Neujahr (Fr 01.01.) × 8 h
    expect(sollEntfaellt - sollMinderung).toBe(8); // HL3K (Mi 06.01.) am freien Werktag × 8 h
  });
});

describe("W12 5. Feiertage 2027 — alle 16 Bundesländer inkl. Neujahr & DST-Umstellung", () => {
  const LAENDER = ["BW", "BY", "BE", "BB", "HB", "HH", "HE", "MV", "NI", "NW", "RP", "SL", "SN", "ST", "SH", "TH"];
  const ERWARTET_ANZAHL_2027 = {
    BW: 12, BY: 12, BE: 10, BB: 12, HB: 10, HH: 10, HE: 10, MV: 11,
    NI: 10, NW: 11, RP: 11, SL: 12, SN: 11, ST: 11, SH: 10, TH: 11,
  };

  it("liefert für alle 16 Bundesländer Neujahr 2027-01-01, Ostern 2027-03-28 (Sommerzeit) und exakte Anzahl", () => {
    expect(ostern(2027)).toBe("2027-03-28");
    for (const land of LAENDER) {
      expect(feiertag("2027-01-01", land), land).toBe("Neujahr");
      expect(Object.keys(feiertage(2027, land)), land).toHaveLength(ERWARTET_ANZAHL_2027[land]);
    }
    expect(feiertag("2027-03-28", "BB")).toBe("Ostersonntag");
    expect(feiertag("2027-03-28", "BY")).toBeNull();
    expect(feiertag("2027-10-31", "SN")).toBe("Reformationstag");
    expect(feiertag("2027-11-17", "SN")).toBe("Buß- und Bettag");
    expect(feiertag("2027-02-29", "BY")).toBeNull();
    expect(feiertag("", "BY")).toBeNull();
    expect(feiertag(null, "BY")).toBeNull();
  });
});

describe("W12 6. Lohnfreigabe-Standard (08.04) — LOHN_FREIGABE_STANDARD_FRUEHESTENS='2027-01'", () => {
  it("prüft Schwellenwert, Berlin-Mitternacht, Vorankündigung und Rücknahme ohne Rückwirkung", () => {
    expect(LOHN_FREIGABE_STANDARD_FRUEHESTENS).toBe("2027-01");
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2026-12";
    expect(lohnStichtagRoh()).toBeNull();
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-01 ";
    expect(lohnStichtagRoh()).toBeNull();
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-01";
    expect(lohnStichtagRoh()).toBe("2027-01");

    expect(fruehesterWirkungsmonat("2026-12-01")).toBe("2027-01");
    expect(fruehesterWirkungsmonat("2026-12-02")).toBe("2027-02");
    expect(fruehesterWirkungsmonat("2026-12-31")).toBe("2027-02");
    expect(fruehesterWirkungsmonat("2027-01-01")).toBe("2027-02");
    expect(fruehesterWirkungsmonat("2027-01-02")).toBe("2027-03");

    const betrieb = {
      id: "m1",
      personen: [
        { id: "l1", rolle: "leitung", status: "aktiv" },
        { id: "l2", rolle: "leitung", status: "aktiv", austritt: "2026-11-30" },
        { id: "p1", rolle: "mitarbeiter", status: "aktiv" },
      ],
      nachrichten: [],
      einstellungen: {},
    };
    const zuSpaet = standardEinfuehren(betrieb, { ab: "2027-01" }, new Date("2026-12-31T10:00:00.000Z"), "2026-12-31");
    expect(zuSpaet).toMatchObject({ status: 409, code: "STANDARD_VORANKUENDIGUNG" });

    const ok = standardEinfuehren(betrieb, { ab: "2027-01" }, new Date("2026-12-01T10:00:00.000Z"), "2026-12-01");
    expect(ok.mitteilungen).toBe(1);
    const mStd = ok.mandant;

    expect(lohnStandardFuer(mStd, "2026-12")).toBe(false);
    expect(lohnStandardFuer(mStd, "2027-01")).toBe(true);
    expect(zweiteFreigabeFuer(mStd, "2027-01")).toBe(true);
    expect(stornoFuer(mStd, "2027-01")).toBe(true);
    expect(folgemonateFuer(mStd, "2027-01")).toBe(true);

    // Ein später verschobener Env-Stichtag verschiebt einen schon eingeführten Betrieb nicht rückwirkend.
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-02";
    expect(lohnStandardFuer(mStd, "2027-01")).toBe(true);
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-01";

    // Exakte Berliner Mitternacht für lohnStandardJetzt:
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-31T22:59:59.999Z"));
    expect(lohnStandardJetzt(mStd)).toBe(false);
    vi.setSystemTime(new Date("2026-12-31T23:00:00.000Z"));
    expect(lohnStandardJetzt(mStd)).toBe(true);

    // Rücknahme: am 31.12.2026 zulässig, ab 01.01.2027 gesperrt.
    const rueckOk = standardEinfuehren(mStd, { zuruecknehmen: true }, new Date("2026-12-31T22:59:00.000Z"), "2026-12-31");
    expect(rueckOk.ereignis.aktion).toBe("zurueckgenommen");
    expect(lohnStandardFuer(rueckOk.mandant, "2027-01")).toBe(false);
    const rueckNein = standardEinfuehren(mStd, { zuruecknehmen: true }, new Date("2026-12-31T23:00:00.000Z"), "2027-01-01");
    expect(rueckNein).toMatchObject({ status: 409, code: "STANDARD_WIRKT_SCHON" });
  });
});
