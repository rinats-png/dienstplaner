/* ==========================================================================
   P31-W13 — Deterministische Jahreswechsel-Simulation 2026-12-31 → 2027-01-01
   (und Kalenderumstellung 2027-02-01) nach § 10.

   Ausschließlich synthetische Daten und künstliche Zeit (vi.setSystemTime /
   mitTagesdatum / explizite heute-/jetzt-Argumente). Keine Änderung der
   Systemuhr, kein Netz, keine Produktionsdaten.
   ========================================================================== */
import { readFileSync } from "node:fs";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  stundenkonto,
  kontoPrognose,
  kontoJahresAnfang,
  istStunden,
  sollStunden,
  personTag,
  besetzung,
} from "../server/lib/engine/plan.mjs";
import { heute, mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { wirkungHinweis } from "../src/ansichten/schichtmodelle.jsx";
import { erzeugeSchichtAblauf } from "../src/lib/import-schicht-ablauf.js";
import {
  istEinfrieren,
  datevAusFreeze,
  datevHinweise,
  tagesanteile,
  zuschlagTagAddieren,
  feiertagFuer,
  FREEZE_SCHEMA,
  IST_EINGEFROREN,
  betriebsSchluessel,
} from "../server/lib/isteinfrieren.mjs";
import { abschliessen, wiederoeffnen } from "../server/lib/monatsabschluss.mjs";
import { darf, zusammenfuehren, kontobeginnZusammen } from "../server/lib/rechte.mjs";
import {
  regelFuer,
  regelAnwenden,
  uebertragRegeln,
  ERSTES_UEBERTRAG_JAHR,
} from "../server/lib/stundenkonto-uebertrag.mjs";
import { kontobeginnVerwerfen } from "../server/lib/stundenkonto-beginn.mjs";
import { LOHNARTEN_STD, RECHEN_STAND } from "../server/lib/lohnrechnung.mjs";
import {
  lohnartenSetzen,
  lohnartenWirksam,
  mehrarbeitFormDunkel,
  gueltigkeitHinweise,
  MEHRARBEIT_ANNAHMEN_HINWEIS,
} from "../server/lib/lohnarten.mjs";
import { urlaubsfristenRechnen, verfallPruefen } from "../server/lib/urlaubsfristen.mjs";
import { urlaubskontoAktion, VERFALL_FESTSTELLUNG_AN } from "../server/lib/urlaubskonto.mjs";
import { urlaubsBerechnung } from "../server/lib/urlaubsanspruch.mjs";
import { urlaubshinweiseSchuetzen } from "../server/lib/resturlaub-hinweise.mjs";
import {
  betriebstag,
  wanduhr,
  zeitpunktAusWanduhr,
  kalendertagEcht,
} from "../server/lib/betriebszeit.mjs";
import { einsatzAuswerten, ruheNachEinsatz, EINSATZ_BEFUND } from "../server/lib/einsatz.mjs";
import { ruhezeitStunden, ruhezeitVerletzt } from "../server/lib/regelwerk.mjs";
import { feiertag, feiertage, ostern } from "../server/lib/feiertage.mjs";
import {
  imDienst,
  dienstAm,
  planDienst,
  einheitAm,
  nachweisStand,
  qualGueltig,
  einteilungsBefunde,
  ruhezeitStufe,
  schichtmodellWirkungAm,
  schichtmodellWirkungAktiv,
  wirkungsbeginnBetrieb,
} from "../server/lib/fachpruefung.mjs";
import { geltendePerson } from "../server/lib/personengueltig.mjs";
import { austrittWertFehler } from "../server/lib/austritt.mjs";
import {
  imWirkungsRaum,
  wirkungsbeginnServer,
  wirkungsbeginnFestschreiben,
  wirkungsbeginnHeuteSetzen,
  WIRKUNG_AB_FELD,
} from "../server/lib/schichtmodell-sperre.mjs";
import { schichtmodellWirkungVerbinden } from "../server/lib/schichtmodell-wirkung.mjs";
import {
  SCHICHTMODELL_WIRKUNG_FRUEHESTENS,
  KALENDER_UMSTELLUNG_FRUEHESTENS,
  schichtmodellWirkungAb,
  schichtmodellWirkungWirksam,
  schichtmodellWirkungBetriebe,
  kalenderUmstellungAn,
  kalenderUmstellungBetriebe,
  kalenderUmstellungStichtag,
} from "../server/lib/schalter.mjs";
import {
  ALTLINK_BEREINIGEN_TAGE,
  altlinkBereinigenAb,
  altlinksBereinigen,
} from "../server/lib/kalender-altlinks.mjs";
import { feedTermine } from "../server/lib/kalenderfeed.mjs";
import { planerModusWirksam } from "../server/lib/engine/planer.mjs";
import { migrationTrockenlauf } from "../server/lib/preismigration-2027.mjs";
import {
  ALTE_PREISVERSION,
  PREISVERSION_1203,
  PREISVERSION_1211,
  PREISVERSION_1219,
  PREISVERSION_2027,
  PREISVERSION_BE02,
  AKTUELLE_PREISVERSION,
  PREISVERSIONEN,
  preisversion,
  preisversionImMonat,
  preisRechnen,
  preisfelderAusGespeichert,
  versionWechseln,
  istHistorischePreisversion,
} from "../server/lib/preise.mjs";
import { rechnungenPruefen, RECHNUNG_CODE } from "../server/lib/rechnungsausgang.mjs";
import { tarifEmpfehlen } from "../server/lib/tarifempfehlung.mjs";
import { kontoStandText } from "../src/lib/kontostand.js";
import {
  datevSaetze,
  mehrarbeitForm,
  KONTOSTAND_TEXT,
  ohneZeilenImMonat,
  urlaubsfristen,
  halbtagLage,
  baueRechnung,
} from "../src/lib/fachlogik.js";
import {
  person,
  betrieb,
  plan,
  werktage,
  monate,
  leitungsPerson,
} from "./hilfen/e-konto-bestand.mjs";

const r1 = (x) => Math.round(x * 10) / 10;
const WER = { rolle: "leitung", person: "l1", name: "L" };
const ALLE_BUNDESLAENDER = [
  "BW", "BY", "BE", "BB", "HB", "HH", "HE", "MV",
  "NI", "NW", "RP", "SL", "SN", "ST", "SH", "TH",
];
const SCHALTER_ENV = [
  "CENTRIC_SCHICHTMODELL_WIRKUNG",
  "CENTRIC_SCHICHTMODELL_WIRKUNG_AB",
  "CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE",
  "CENTRIC_KALENDER_UMSTELLUNG",
  "CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE",
  "CENTRIC_LOHN_MEHRARBEIT_WAHL",
];

let envBackup = {};
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-31T22:59:59.000Z"));
  envBackup = {};
  for (const k of SCHALTER_ENV) {
    envBackup[k] = process.env[k];
    delete process.env[k];
  }
  schichtmodellWirkungVerbinden();
});

afterEach(() => {
  vi.useRealTimers();
  for (const k of SCHALTER_ENV) {
    if (envBackup[k] === undefined) delete process.env[k];
    else process.env[k] = envBackup[k];
  }
  schichtmodellWirkungVerbinden();
});

const abschliessenOk = (m, monat, heute) => {
  const r = abschliessen(m, { monat }, WER, new Date(`${heute}T10:00:00Z`), `jw-${monat}-${heute}`, heute);
  expect(r.status, `${monat}: ${JSON.stringify(r.grund)}`).toBeUndefined();
  return r.mandant;
};

const basisBetrieb2627 = (einst = {}, extraPersonen = [], extra = {}) => {
  const mon = monate("2026-10", "2027-02");
  const ps = [
    person("plus", { wochenstunden: 30, stundenuebertrag: 5, urlaubsanspruch: 30, urlaubsuebertrag: 0 }),
    person("minus", { wochenstunden: 40, stundenuebertrag: -4, urlaubsanspruch: 30, urlaubsuebertrag: 0 }),
    ...extraPersonen,
  ];
  const abw = Object.assign({}, ...ps.map((p) => plan(mon.flatMap((ym) => werktage(ym)), p.id)));
  return betrieb({ kontobeginn: "2026-10-01", ...einst }, abw, ps, extra);
};

/* ==========================================================================
   1. Jahresüberträge (WP-16 / A-4 Variante B: je Jahr getrennt geführt)
   ========================================================================== */
describe("§ 10.1 Jahresüberträge (WP-16/A-4 Variante B: je Jahr getrennt)", () => {
  it("trennt Startfall 2026 und Übertragsfall 2027 ohne Doppelanrechnung von stundenuebertrag", () => {
    expect(ERSTES_UEBERTRAG_JAHR).toBe(2027);
    const m = basisBetrieb2627();
    mitTagesdatum("2027-01-05", () => {
      for (const id of ["plus", "minus"]) {
        const p = m.personen.find((x) => x.id === id);
        const ja26 = kontoJahresAnfang(m, p, 2026);
        const dez26 = kontoPrognose(m, p, "2026-12");
        const ja27 = kontoJahresAnfang(m, p, 2027);
        expect(ja26.art).toBe("start");
        expect(ja26.anfang).toBe(p.stundenuebertrag);
        expect(ja27).toMatchObject({ art: "uebertrag", vorjahr: dez26, anfang: dez26, nichtUebertragen: 0 });
      }
    });
  });

  it("setzt ab 2027 den Jahresbezug (ja) im Freeze und erkennt Altabschlüsse ohne ja", () => {
    const m0 = basisBetrieb2627();
    const mDez = abschliessenOk(m0, "2026-12", "2027-01-04");
    const mJan = abschliessenOk(mDez, "2027-01", "2027-02-03");
    expect(mJan[IST_EINGEFROREN][betriebsSchluessel("2027-01")].v).toBe(FREEZE_SCHEMA);
    expect(mJan[IST_EINGEFROREN][betriebsSchluessel("2027-01")].ja).toBeDefined();

    const hJan = datevHinweise(mJan, "2027-01");
    expect(hJan.ohneJahresbezug).toBe(false);
    expect(hJan.uebertragJahreswechsel).toBe(false);
    expect(hJan.uebertragGeaendert).toEqual([]);
    expect(hJan.vormonateOffen).toEqual([]);

    /* Altabschluss ohne Jahresbezug (ja) nach Jahreswechsel -> ausdrücklich gemeldet. */
    const alt = structuredClone(mJan);
    delete alt[IST_EINGEFROREN][betriebsSchluessel("2027-01")].ja;
    expect(datevHinweise(alt, "2027-01").ohneJahresbezug).toBe(true);
    const altDez = structuredClone(mDez);
    delete altDez[IST_EINGEFROREN][betriebsSchluessel("2026-12")].ja;
    expect(datevHinweise(altDez, "2026-12").uebertragJahreswechsel).toBe(true);
  });

  it("führt Urlaubs-Anspruchsjahre 2026 und 2027 getrennt und macht jahreswechsel idempotent", () => {
    const m0 = {
      id: "m-url",
      name: "Haus",
      einheiten: [{ id: "e1" }],
      dienstarten: [],
      einstellungen: { urlaubsfristen: { ab: 2026, altbestandJahr: 2026 } },
      abwesenheiten: [],
      abweichungen: {},
      nachrichten: [],
      anfragen: [],
      personen: [
        person("l1", { rolle: "leitung" }),
        person("pl", { rolle: "planer" }),
        person("ma", { rolle: "mitarbeiter", urlaubsanspruch: 30, urlaubsuebertrag: 0 }),
      ],
    };
    const aktion = (m, rolle, pid, rumpf, tag) =>
      urlaubskontoAktion(
        m,
        rumpf,
        { personId: pid, name: pid, rolle },
        (r) => darf(rolle, r),
        { jetzt: new Date(`${tag}T09:00:00Z`), heute: tag, fristen: urlaubsfristen, arbeitstag: halbtagLage },
      );

    const auf26 = aktion(m0, "leitung", "l1", {
      aktion: "ereignis",
      personId: "ma",
      ereignis: { typ: "aufteilung", jahr: 2026, tage: { mindest: 20, tarif: 10 } },
    }, "2026-01-15");
    expect(auf26.status).toBeUndefined();

    const jw1 = aktion(auf26.mandant, "planer", "pl", { aktion: "jahreswechsel", jahr: 2026 }, "2027-01-02");
    expect(jw1.status).toBeUndefined();
    expect(jw1.ereignisse.some((e) => e.personId === "ma" && e.jahr === 2026 && e.rest === 30)).toBe(true);

    /* Zweiter Aufruf am Folgetag darf keinen zweiten Jahresstand 2026 anlegen. */
    const jw2 = aktion(jw1.mandant, "planer", "pl", { aktion: "jahreswechsel", jahr: 2026 }, "2027-01-03");
    expect(jw2.ereignisse).toEqual([]);
    /* Falsches Jahr (2027 statt Vorjahr 2026) wird abgewiesen. */
    expect(aktion(jw1.mandant, "planer", "pl", { aktion: "jahreswechsel", jahr: 2027 }, "2027-01-03").status).toBe(422);

    const stand27 = urlaubsfristenRechnen({
      einstellung: { ab: 2026, altbestandJahr: 2026, tilgung: "gesetzlichZuerst", hinweisVorlaufTage: 92, regeln: {} },
      stichtag: "2027-01-05",
      bisJahr: 2027,
      ansprueche: { "2026": 30, "2027": 30 },
      arbeitstage: { "2026": 5, "2027": 5 },
      verbrauch: [{ datum: "2027-01-04", tage: 1 }],
      ereignisse: jw1.mandant.urlaubskonten.ma.ereignisse,
    });
    const p26m = stand27.posten.find((x) => x.jahr === 2026 && x.art === "mindest");
    const p26t = stand27.posten.find((x) => x.jahr === 2026 && x.art === "tarif");
    const p27u = stand27.posten.find((x) => x.jahr === 2027);
    expect(p26m.rest).toBe(19); // ältestes Jahr + gesetzlich zuerst getilgt
    expect(p26t.rest).toBe(10);
    expect(p27u.rest).toBe(30); // Jahr 2027 bleibt getrennt unberührt
    expect(stand27.jahre[2026].rest).toBe(30);
    expect(stand27.jahre[2027].uebertrag).toBe(30);
  });
});

/* ==========================================================================
   2. Resturlaub (2026 → 2027 Fristen, Verfall nur explizit & stichtagtreu)
   ========================================================================== */
describe("§ 10.2 Resturlaub (Fristen 2026→2027, kein stiller Verfall)", () => {
  const basisEinst = { ab: 2026, altbestandJahr: 2026, tilgung: "gesetzlichZuerst", hinweisVorlaufTage: 92, regeln: {} };

  it("überträgt 2026er Resturlaub ohne erfüllte Mitwirkung stillschweigend ins Jahr 2027 (kein Verfall)", () => {
    const r = urlaubsfristenRechnen({
      einstellung: basisEinst,
      stichtag: "2027-01-01",
      bisJahr: 2027,
      ansprueche: { "2026": 20, "2027": 20 },
      arbeitstage: { "2026": 5, "2027": 5 },
      verbrauch: [],
      ereignisse: [{ id: "a1", typ: "aufteilung", am: "2026-01-05T09:00:00Z", von: WER, jahr: 2026, tage: { mindest: 20 } }],
    });
    const p26 = r.posten.find((x) => x.jahr === 2026 && x.art === "mindest");
    expect(p26.rest).toBe(20);
    expect(p26.verfallen).toBe(0);
    expect(p26.verfallReif).toEqual([]);
    expect(p26.kette[0]).toMatchObject({ frist: "2026-12-31", ergebnis: "uebertragen" });
  });

  it("verschiebt Frist mit Übertragungsgrund auf 2027-03-31 und erlaubt Verfall erst nach Ablauf + Mitwirkung", () => {
    expect(VERFALL_FESTSTELLUNG_AN).toBe(true);
    const mitGrund = urlaubsfristenRechnen({
      einstellung: basisEinst,
      stichtag: "2027-01-15",
      bisJahr: 2027,
      ansprueche: { "2026": 20, "2027": 20 },
      arbeitstage: { "2026": 5, "2027": 5 },
      verbrauch: [],
      ereignisse: [
        { id: "a1", typ: "aufteilung", am: "2026-01-05T09:00:00Z", von: WER, jahr: 2026, tage: { mindest: 20 } },
        { id: "g1", typ: "uebertragungsgrund", am: "2026-12-20T09:00:00Z", von: WER, jahr: 2026, grund: "betrieblich", text: "Jahresenddienst" },
      ],
    });
    expect(mitGrund.posten.find((x) => x.jahr === 2026).naechsteFrist.am).toBe("2027-03-31");

    const ereignisseMitMitwirkung = [
      { id: "a1", typ: "aufteilung", am: "2026-01-05T09:00:00Z", von: WER, jahr: 2026, tage: { mindest: 5 } },
      {
        id: "h1", typ: "hinweis", am: "2026-10-01T09:00:00Z", von: WER,
        posten: [{ jahr: 2026, art: "mindest", tage: 5, fristEnde: "2026-12-31" }],
        aufforderung: true, belehrung: true, kanal: "mitteilung",
      },
      { id: "k1", typ: "kenntnisnahme", am: "2026-10-02T09:00:00Z", von: WER, hinweisId: "h1", weg: "app", datum: "2026-10-02" },
    ];
    const antrag = { jahr: 2026, art: "mindest", fristEnde: "2026-12-31", tage: 5 };

    /* Am 2026-12-31 ist die Frist noch nicht abgelaufen -> Verfall gesperrt. */
    const am31 = urlaubsfristenRechnen({
      einstellung: basisEinst, stichtag: "2026-12-31", bisJahr: 2026,
      ansprueche: { "2026": 5 }, arbeitstage: { "2026": 5 }, ereignisse: ereignisseMitMitwirkung,
    });
    expect(verfallPruefen(am31, antrag, "2026-12-31")).toMatch(/noch nicht abgelaufen/);

    /* Am 2027-01-01 mit vollständiger Mitwirkung -> expliziter Verfall zulässig. */
    const am01 = urlaubsfristenRechnen({
      einstellung: basisEinst, stichtag: "2027-01-01", bisJahr: 2027,
      ansprueche: { "2026": 5, "2027": 20 }, arbeitstage: { "2026": 5, "2027": 5 }, ereignisse: ereignisseMitMitwirkung,
    });
    expect(verfallPruefen(am01, antrag, "2027-01-01")).toBeNull();

    /* Ohne Kenntnisnahme bleibt auch am 2027-01-01 jeder Verfall gesperrt. */
    const ohneKn = urlaubsfristenRechnen({
      einstellung: basisEinst, stichtag: "2027-01-01", bisJahr: 2027,
      ansprueche: { "2026": 5, "2027": 20 }, arbeitstage: { "2026": 5, "2027": 5 },
      ereignisse: ereignisseMitMitwirkung.slice(0, 2),
    });
    expect(verfallPruefen(ohneKn, antrag, "2027-01-01")).toMatch(/nicht nachgewiesen/);
  });

  it("wendet bei langandauernder AU 2026 die 15-Monats-Frist 2028-03-31 (durchgehend) bzw. das Genesungsjahr 2027-12-31 an", () => {
    const durchgehend = urlaubsfristenRechnen({
      einstellung: basisEinst,
      stichtag: "2027-01-10",
      bisJahr: 2027,
      ansprueche: { "2026": 20, "2027": 20 },
      arbeitstage: { "2026": 5, "2027": 5 },
      ereignisse: [
        { id: "a1", typ: "aufteilung", am: "2026-01-05T09:00:00Z", von: WER, jahr: 2026, tage: { mindest: 20 } },
        { id: "au1", typ: "arbeitsunfaehigkeit", am: "2026-12-01T09:00:00Z", von: WER, vonTag: "2026-01-01", bisTag: "2028-04-30", nachweis: true, langandauernd: true },
      ],
    });
    const p26d = durchgehend.posten.find((x) => x.jahr === 2026);
    expect(p26d.naechsteFrist.am).toBe("2028-03-31");
    expect(p26d.verfallen).toBe(0);
    expect(p26d.pruefen.join(" ")).toMatch(/Arbeitsunfähigkeit/);

    /* Ende der AU am 2027-04-30 -> Genesungsjahr 2027 (Frist 2027-12-31 mit Hinweis). */
    const genesen = urlaubsfristenRechnen({
      einstellung: basisEinst,
      stichtag: "2027-01-10",
      bisJahr: 2027,
      ansprueche: { "2026": 20, "2027": 20 },
      arbeitstage: { "2026": 5, "2027": 5 },
      ereignisse: [
        { id: "a1", typ: "aufteilung", am: "2026-01-05T09:00:00Z", von: WER, jahr: 2026, tage: { mindest: 20 } },
        { id: "au1", typ: "arbeitsunfaehigkeit", am: "2026-12-01T09:00:00Z", von: WER, vonTag: "2026-01-01", bisTag: "2027-04-30", nachweis: true, langandauernd: true },
      ],
    });
    const p26g = genesen.posten.find((x) => x.jahr === 2026);
    expect(p26g.naechsteFrist.am).toBe("2027-12-31");
    expect(p26g.verfallen).toBe(0);
  });

  it("grenzt Resturlaub-Hinweise genau an Europe/Berlin-Mitternacht zwischen 2026 und 2027 ab", () => {
    const altM = {
      id: "m1",
      einstellungen: { resturlaubHinweise: "automatisch" },
      personen: [person("ma", { urlaubshinweis: "2026-10-15" })],
      nachrichten: [{ id: "n-26", personId: "ma", art: "urlaubVerfaellt", erstellt: "2026-10-15T10:00:00.000Z", hinweisJahr: "2026" }],
    };
    const neuM = {
      ...altM,
      nachrichten: [
        ...altM.nachrichten,
        { id: "n-27", personId: "ma", art: "urlaubVerfaellt", erstellt: "2026-12-31T23:00:01.000Z" },
      ],
    };
    /* 2026-12-31T22:59:59Z = Berlin 2026-12-31 -> zweiter Hinweis 2026 wird verworfen. */
    const sperre26 = urlaubshinweiseSchuetzen(altM, neuM, "2026-12-31", {
      voll: true,
      jetzt: new Date("2026-12-31T22:59:59.000Z"),
    });
    expect(sperre26.nachrichten.map((n) => n.id)).toEqual(["n-26"]);

    /* 2026-12-31T23:00:01Z = Berlin 2027-01-01 -> erster Hinweis 2027 wird angenommen. */
    const frei27 = urlaubshinweiseSchuetzen(altM, neuM, "2027-01-01", {
      voll: true,
      jetzt: new Date("2026-12-31T23:00:01.000Z"),
    });
    expect(frei27.nachrichten.map((n) => n.id)).toEqual(["n-26", "n-27"]);
    expect(frei27.nachrichten[1].hinweisJahr).toBe("2027");
  });
});

/* ==========================================================================
   3. Zeitkonten (Saldo-Übertrag, Lohnart 1200 Kontostand, kein stilles Auszahlen)
   ========================================================================== */
describe("§ 10.3 Zeitkonten (2026-12 → 2027-01, Lohnart 1200, kein stilles Auszahlen)", () => {
  it("überträgt Plus- und Minussalden voll ohne Kappung und kennzeichnet Lohnart 1200 als Kontostand", () => {
    expect(LOHNARTEN_STD.mehrarbeit.nr).toBe("1200");
    expect(MEHRARBEIT_ANNAHMEN_HINWEIS).toContain("1200");
    expect(KONTOSTAND_TEXT).toContain("nicht über mehrere Monate addieren");

    const m0 = basisBetrieb2627();
    expect(uebertragRegeln(m0)).toEqual({});
    expect(regelFuer(m0, 2027)).toMatchObject({ art: "voll", quelle: null });
    expect(regelAnwenden(250, regelFuer(m0, 2027))).toEqual({ anfang: 250, nichtUebertragen: 0 });
    expect(regelAnwenden(-120, regelFuer(m0, 2027))).toEqual({ anfang: -120, nichtUebertragen: 0 });

    const mDez = abschliessenOk(m0, "2026-12", "2027-01-04");
    const mJan = abschliessenOk(mDez, "2027-01", "2027-02-03");
    expect(mehrarbeitForm(mJan, "2027-01")).toBe("kontostand");

    const zeilen = datevSaetze(mJan, "2027-01");
    const plusFrz = mJan[IST_EINGEFROREN]["plus|2027-01"];
    const minusFrz = mJan[IST_EINGEFROREN]["minus|2027-01"];
    expect(plusFrz.k).toBe(r1(plusFrz.ue + plusFrz.ig - plusFrz.s));
    expect(plusFrz.ue).toBe(mDez[IST_EINGEFROREN]["plus|2026-12"].k);
    expect(zeilen.find((z) => z.personalnummer === "plus" && z.lohnart === "1200")?.stunden).toBe(Math.round(plusFrz.k * 100) / 100);
    /* Negatives Konto wird weder gekappt noch still ausgezahlt. */
    expect(minusFrz.k).toBeLessThan(0);
    expect(zeilen.find((z) => z.personalnummer === "minus" && z.lohnart === "1200")).toBeUndefined();

    mitTagesdatum("2027-01-05", () => {
      const text = kontoStandText(mDez, mDez.personen.find((p) => p.id === "plus"), "2027-01");
      expect(text).toContain("Übertrag aus 2026:");
      expect(text).not.toContain("nicht übertragen");
    });
  });

  it("sperrt Mehrarbeit-Zuwachs ohne Schalter und meldet Gültigkeitsgrenzen von Lohnarten ohne stille Umstellung", () => {
    const mitZuwachs = { lohnarten: { mehrarbeit: { nr: "1200", text: "Mehrarbeit", form: "zuwachs" } } };
    expect(mehrarbeitFormDunkel(mitZuwachs).lohnarten.mehrarbeit.form).toBeUndefined();

    const vollLohn = Object.fromEntries(
      Object.entries(LOHNARTEN_STD).map(([k, v]) => [k, { ...v, quelle: "Lohnbuero-Schluessel 2027" }]),
    );
    vollLohn.mehrarbeit.form = "zuwachs";
    expect(lohnartenSetzen(basisBetrieb2627(), { lohnarten: vollLohn }, WER, new Date("2027-01-05T10:00:00Z"), { mehrarbeitWahl: false }).status).toBe(422);

    const mitFrist = lohnartenWirksam({
      lohnarten: {
        ...Object.fromEntries(Object.entries(LOHNARTEN_STD).map(([k, v]) => [k, { ...v, quelle: "Test" }])),
        nacht: { nr: "1400", text: "Nachtzuschlag", quelle: "Test", gueltigBis: "2026-12-31" },
        feiertag: { nr: "1420", text: "Feiertagszuschlag", quelle: "Test", gueltigAb: "2027-01-01" },
      },
    });
    expect(gueltigkeitHinweise(mitFrist, "2026-12").join(" ")).toContain("gilt erst ab 01.01.2027");
    expect(gueltigkeitHinweise(mitFrist, "2027-01").join(" ")).toContain("gilt nur bis 31.12.2026");
  });
});

/* ==========================================================================
   4. Dienstpläne über Mitternacht (2026-12-31 22:00 → 2027-01-01 06:00)
   ========================================================================== */
describe("§ 10.4 Dienstpläne über Mitternacht (Silvester → Neujahr, Europe/Berlin)", () => {
  const nachtDienst = { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 };

  it("rechnet UTC-Zeitpunkte und Betriebstag an der Jahreswende exakt in Europe/Berlin (MEZ, UTC+1)", () => {
    const startUtc = zeitpunktAusWanduhr("2026-12-31", 22 * 60);
    const kurzVor = zeitpunktAusWanduhr("2026-12-31", 23 * 60 + 59);
    const mitternacht = zeitpunktAusWanduhr("2027-01-01", 0);
    const endeUtc = zeitpunktAusWanduhr("2027-01-01", 6 * 60);

    expect(new Date(startUtc).toISOString()).toBe("2026-12-31T21:00:00.000Z");
    expect(new Date(kurzVor).toISOString()).toBe("2026-12-31T22:59:00.000Z");
    expect(new Date(mitternacht).toISOString()).toBe("2026-12-31T23:00:00.000Z");
    expect(new Date(endeUtc).toISOString()).toBe("2027-01-01T05:00:00.000Z");
    expect((endeUtc - startUtc) / 60000).toBe(480);

    expect(betriebstag(new Date("2026-12-31T22:59:59Z"))).toBe("2026-12-31");
    expect(wanduhr(new Date("2026-12-31T22:59:59Z"))).toBe("23:59");
    expect(betriebstag(new Date("2026-12-31T23:00:00Z"))).toBe("2027-01-01");
    expect(wanduhr(new Date("2026-12-31T23:00:00Z"))).toBe("00:00");
  });

  it("zerlegt die Silvesternacht in 2026-12 (Werktag) und 2027-01 (Neujahr Feiertag) mit exakter Nacht- und Zuschlagsrechnung", () => {
    const erg = einsatzAuswerten(
      {
        startAm: "2026-12-31T21:00:00Z",
        endeAm: "2027-01-01T05:00:00Z",
        pausen: [{ von: "2027-01-01T01:00:00Z", bis: "2027-01-01T01:30:00Z", bezahlt: false }],
      },
      { feiertag: (d) => feiertag(d, "BE") },
    );
    expect(erg.ok).toBe(true);
    expect(erg.anwesenheitMin).toBe(480);
    expect(erg.pauseMin).toBe(30);
    expect(erg.arbeitMin).toBe(450);
    expect(erg.monate).toEqual(["2026-12", "2027-01"]);
    expect(erg.abschnitte).toHaveLength(2);
    expect(erg.abschnitte[0]).toMatchObject({ tag: "2026-12-31", anwesenheitMin: 120, klasse: "werktag", feiertag: null, nachtAnwesenheitMin: 60 });
    expect(erg.abschnitte[1]).toMatchObject({ tag: "2027-01-01", anwesenheitMin: 360, klasse: "feiertag", feiertag: "Neujahr", nachtAnwesenheitMin: 360, pauseMin: 30, arbeitMin: 330 });
    expect(erg.befunde.some((b) => b.code === EINSATZ_BEFUND.MONATSWECHSEL)).toBe(true);

    const teile = tagesanteile("2026-12-31", nachtDienst, RECHEN_STAND);
    expect(teile).toEqual([
      { datum: "2026-12-31", minuten: 120 },
      { datum: "2027-01-01", minuten: 360 },
    ]);
    const m = betrieb({}, {}, [person("a1")], { bundesland: "BE", dienstarten: [nachtDienst] });
    const zs = { nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 };
    zuschlagTagAddieren(m, m.personen[0], "2026-12-31", nachtDienst, zs, RECHEN_STAND);
    expect(zs).toEqual({ nacht: 7, sonntag: 0, feiertag: 6, samstag: 0 });
  });

  it("prüft Ruhezeit über den Jahreswechsel exakt gegen 11 h und behält den Nachtdienst im Kalenderfeed", () => {
    const folge14 = { start: "14:00", ende: "22:00", pause: 30 };
    const folge1659 = { start: "16:59", ende: "23:00", pause: 30 };
    const folge17 = { start: "17:00", ende: "23:00", pause: 30 };
    const einst = { ruhezeit: 11 };

    expect(ruhezeitStunden("2026-12-31", nachtDienst, folge14, 1)).toBe(8);
    expect(ruhezeitVerletzt(einst, "2026-12-31", nachtDienst, folge14, 1)).toBe(true);
    expect(ruhezeitStufe(8, 11)).toBe("recht");
    expect(ruhezeitVerletzt(einst, "2026-12-31", nachtDienst, folge1659, 1)).toBe(true);
    expect(ruhezeitStunden("2026-12-31", nachtDienst, folge17, 1)).toBe(11);
    expect(ruhezeitVerletzt(einst, "2026-12-31", nachtDienst, folge17, 1)).toBe(false);
    expect(ruhezeitStufe(11, 11)).toBeNull();
    expect(ruheNachEinsatz("2027-01-01T05:00:00Z", "2027-01-01T16:00:00Z", { einstellung: 11 })).toMatchObject({
      bewertbar: true, stunden: 11, unterschritten: false,
    });

    const m = betrieb({}, { "a1|2026-12-31": "N" }, [person("a1")], { dienstarten: [nachtDienst] });
    const termine = feedTermine(m, "a1", "2027-01-01", 2);
    expect(termine.some((t) => t.datum === "2026-12-31" && t.endDatum === "2027-01-01" && t.von === "22:00" && t.bisZeit === "06:00")).toBe(true);
  });
});

/* ==========================================================================
   5. Schichtmodellwirkung (Stichtag 2027-01-01, keine Rückwirkung auf 2026-12)
   ========================================================================== */
describe("§ 10.5 Schichtmodellwirkung (Stichtag 2027-01-01, keine Rückwirkung)", () => {
  it("erlaubt _AB frühestens 2027-01-01 und blockiert 2026-12 ohne Rückwirkung", () => {
    expect(SCHICHTMODELL_WIRKUNG_FRUEHESTENS).toBe("2027-01-01");
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "2026-12-01";
    expect(schichtmodellWirkungAb()).toBeNull();
    expect(schichtmodellWirkungWirksam()).toBe(false);
    expect(schichtmodellWirkungAktiv()).toBe(false);

    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "2027-01-01";
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = "raum-a/m1=2027-01-01";
    expect(schichtmodellWirkungWirksam()).toBe(true);

    const pModell = person("a1", {
      schichtmodellZuordnungen: [{ id: "z1", modellId: "mod-neu", gueltigAb: "2026-12-01", gueltigBis: null, versatz: 0 }],
    });
    const m = betrieb(
      {},
      {},
      [pModell],
      {
        id: "m1",
        dienstarten: [
          { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 },
          { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30 },
        ],
        zyklus: { tage: ["F"] },
        anker: "2026-01-01",
        schichtmodelle: [{ id: "mod-neu", name: "Neu 2027", tage: ["S"] }],
        [WIRKUNG_AB_FELD]: "2027-01-01",
      },
    );

    imWirkungsRaum("raum-a", () => {
      expect(schichtmodellWirkungAm("2026-12-31", m)).toBe(false);
      expect(schichtmodellWirkungAm("2027-01-01", m)).toBe(true);
      expect(planDienst(m, pModell, "2026-12-31")).toBe("F");
      expect(planDienst(m, pModell, "2027-01-01")).toBe("S");
    });

    /* Nicht freigegebener Raum / Bestandsbetrieb bleibt fail-closed auf altem Betriebsmodell. */
    imWirkungsRaum("raum-b", () => {
      expect(wirkungsbeginnServer(m)).toBe(false);
      expect(schichtmodellWirkungAm("2027-01-01", m)).toBe(false);
      expect(planDienst(m, pModell, "2027-01-01")).toBe("F");
    });
  });

  it("verschiebt den Wirkungsbeginn für Bestandsbetriebe mit freigegebenem 2027-01 oder späterer Beobachtung auf 2027-02-01", () => {
    const m26 = { id: "m-alt", monatsabschluss: { "2026-12": { abgeschlossen: true } } };
    const m27 = { id: "m-jan", freigaben: { "2027-01": { am: "2026-12-20T10:00:00Z" } } };
    expect(wirkungsbeginnBetrieb(m26, "2027-01-01", "2026-12-25")).toBe("2027-01-01");
    expect(wirkungsbeginnBetrieb(m26, "2027-01-01", "2027-01-05")).toBe("2027-02-01");
    expect(wirkungsbeginnBetrieb(m27, "2027-01-01", "2026-12-25")).toBe("2027-02-01");

    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "2027-01-01";
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = "raum-a/m-alt=2027-01-01";
    const geschrieben = wirkungsbeginnFestschreiben(
      { mandanten: [m26] },
      { mandanten: [m26] },
      { wirksam: true, stichtag: "2027-01-01", heute: "2026-12-25", raum: "raum-a", durch: "Test", jetzt: "2026-12-25T10:00:00Z" },
    );
    expect(geschrieben.mandanten[0][WIRKUNG_AB_FELD]).toBe("2027-01-01");
    expect(geschrieben.mandanten[0].schichtmodellWirkungNachweis.grundlage.wirkungsbeginn).toBe("2027-01-01");
  });

  it("wechselt 12.03/12.04 exakt um 2026-12-31T23:00:00Z (00:00 Europe/Berlin) und isoliert Pilotbetriebe und Demo-Räume", () => {
    const mPilot = { id: "m1", monatsabschluss: { "2026-12": { abgeschlossen: true } } };
    const mAnderer = { id: "m2", monatsabschluss: { "2026-12": { abgeschlossen: true } } };
    const mDemo = { id: "m1", monatsabschluss: { "2026-12": { abgeschlossen: true } } };
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "2027-01-01";
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = "raum-a/m1=2027-01-01";
    const dummySchnittstelle = { schichtVorschau: async () => ({ ok: true, daten: {} }) };

    vi.useFakeTimers({ toFake: ["Date"] });
    wirkungsbeginnHeuteSetzen(null);
    try {
      /* 1 s vor Neujahr in Europe/Berlin (23:59:59 MEZ, 22:59:59Z) */
      vi.setSystemTime(new Date("2026-12-31T22:59:59.000Z"));
      expect(betriebstag(new Date())).toBe("2026-12-31");
      expect(heute()).toBe("2026-12-31");
      const vorNeujahr = wirkungsbeginnFestschreiben(
        { mandanten: [mPilot, mAnderer] },
        { mandanten: [mPilot, mAnderer] },
        { wirksam: true, stichtag: "2027-01-01", raum: "raum-a", durch: "FakeClock-Vor" },
      );
      expect(vorNeujahr.mandanten[0][WIRKUNG_AB_FELD]).toBe("2027-01-01");
      expect(vorNeujahr.mandanten[1][WIRKUNG_AB_FELD]).toBeUndefined();
      imWirkungsRaum("raum-a", () => {
        expect(wirkungHinweis(vorNeujahr.mandanten[0], heute()).titel).toBe("Wirkt auf den Dienstplan ab 01.01.2027");
        expect(wirkungHinweis(vorNeujahr.mandanten[1], heute()).titel).toBe("Noch ohne Wirkung auf den Dienstplan");
      });
      imWirkungsRaum("raum-b", () => {
        expect(wirkungHinweis(vorNeujahr.mandanten[0], heute()).titel).toBe("Noch ohne Wirkung auf den Dienstplan");
      });
      imWirkungsRaum("demo-klinik", () => {
        expect(wirkungHinweis({ ...mDemo, [WIRKUNG_AB_FELD]: "2027-01-01" }, heute()).titel).toBe("Noch ohne Wirkung auf den Dienstplan");
      });
      expect(erzeugeSchichtAblauf(dummySchnittstelle).zustand().von).toBe("2027-01-01");

      /* Exakt Neujahr in Europe/Berlin (00:00:00 MEZ, 23:00:00Z am 31.12. UTC) */
      vi.setSystemTime(new Date("2026-12-31T23:00:00.000Z"));
      expect(betriebstag(new Date())).toBe("2027-01-01");
      expect(heute()).toBe("2027-01-01");
      imWirkungsRaum("raum-a", () => {
        expect(wirkungHinweis(vorNeujahr.mandanten[0], heute()).titel).toBe("Wirkt auf den Dienstplan seit 01.01.2027");
      });
      /* Erstbeobachtung erst ab 2027-01-01 00:00 MEZ → verschiebt fail-closed auf 2027-02-01 */
      const abNeujahr = wirkungsbeginnFestschreiben(
        { mandanten: [mPilot] },
        { mandanten: [mPilot] },
        { wirksam: true, stichtag: "2027-01-01", raum: "raum-a", durch: "FakeClock-Ab" },
      );
      expect(abNeujahr.mandanten[0][WIRKUNG_AB_FELD]).toBe("2027-02-01");
      expect(abNeujahr.mandanten[0].schichtmodellWirkungNachweis.grundlage.beobachtungstag).toBe("2027-01-01");
      /* 12.04: „frühestens morgen“ in Europe/Berlin (nicht UTC!) → 2027-01-02 */
      expect(erzeugeSchichtAblauf(dummySchnittstelle).zustand().von).toBe("2027-01-02");
      /* Demo-Raum bleibt auch bei Beobachtung ab Neujahr unberührt */
      const nachDemo = wirkungsbeginnFestschreiben(
        { mandanten: [mDemo] },
        { mandanten: [mDemo] },
        { wirksam: true, stichtag: "2027-01-01", raum: "demo-klinik", durch: "FakeClock-Demo" },
      );
      expect(nachDemo.mandanten[0][WIRKUNG_AB_FELD]).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }

    const datenSrc = readFileSync(new URL("../server/funktionen/daten.mjs", import.meta.url), "utf8");
    expect(datenSrc).toContain("if (schichtmodellWirkungWirksam() && s.rolle !== \"betreiber\" && !s.nurSicherung && s.demo !== true");
  });
});

/* ==========================================================================
   6. Feiertage (2027-01-01 Neujahr, 2027-01-06 Heilige Drei Könige)
   ========================================================================== */
describe("§ 10.6 Feiertage 2026/2027 (länderbezogen)", () => {
  it("prüft Silvester, Neujahr 2027 und Heilige Drei Könige exakt für alle 16 Bundesländer", () => {
    expect(ostern(2027)).toBe("2027-03-28");
    for (const land of ALLE_BUNDESLAENDER) {
      expect(feiertag("2026-12-25", land), `${land} 25.12.`).toBe("1. Weihnachtstag");
      expect(feiertag("2026-12-26", land), `${land} 26.12.`).toBe("2. Weihnachtstag");
      expect(feiertag("2026-12-31", land), `${land} Silvester`).toBeNull();
      expect(feiertag("2027-01-01", land), `${land} Neujahr`).toBe("Neujahr");
      const hdk = ["BW", "BY", "ST"].includes(land) ? "Heilige Drei Könige" : null;
      expect(feiertag("2027-01-06", land), `${land} 06.01.`).toBe(hdk);
    }
    expect(feiertage(2027, "BY")["2027-05-27"]).toBe("Fronleichnam");
    expect(feiertage(2027, "SN")["2027-11-17"]).toBe("Buß- und Bettag");
    expect(feiertag("2027-02-29", "BY")).toBeNull();
    expect(feiertag("2027-13-01", "BY")).toBeNull();
    expect(feiertag(null, "BY")).toBeNull();

    /* Standort-/einheitsbezogene Auflösung innerhalb eines länderübergreifenden Betriebs. */
    const m = betrieb({}, {}, [
      person("pBY", { zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "eBY" }] }),
      person("pBE", { zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "eBE" }] }),
    ], {
      bundesland: "BE",
      standorte: [
        { id: "sBY", name: "München", bundesland: "BY" },
        { id: "sBE", name: "Berlin", bundesland: "BE" },
      ],
      einheiten: [
        { id: "eBY", name: "Bayern", standortId: "sBY", versatzTage: 0 },
        { id: "eBE", name: "Berlin", standortId: "sBE", versatzTage: 0 },
      ],
    });
    expect(feiertagFuer(m, "2027-01-06", m.personen[0])).toBe("Heilige Drei Könige");
    expect(feiertagFuer(m, "2027-01-06", m.personen[1])).toBeNull();
  });
});

/* ==========================================================================
   7. Abrechnungszeiträume (2026-12 vs 2027-01, Austritt 2026-12-31 / A-5)
   ========================================================================== */
describe("§ 10.7 Abrechnungszeiträume & Austritt 2026-12-31 / A-5", () => {
  it("trennt Austritt am 2026-12-31 (Dezember aktiv, Januar raus) und Austritt am 2026-12-20 (A-5: am 28. nicht im Dienst)", () => {
    expect(austrittWertFehler("2026-12-31", "2026-01-01")).toBeNull();
    expect(austrittWertFehler("2027-02-29", "2026-01-01")).toMatch(/kein gültiges Datum/);

    const m0 = basisBetrieb2627({}, [
      person("aus31", { austritt: "2026-12-31", wochenstunden: 40, urlaubsanspruch: 30 }),
      person("aus20", { austritt: "2026-12-20", wochenstunden: 40, urlaubsanspruch: 30 }),
    ]);
    const p31 = m0.personen.find((p) => p.id === "aus31");
    expect(geltendePerson(m0, "aus31", "2026-12-31")).not.toBeNull();
    expect(geltendePerson(m0, "aus31", "2027-01-01")).toBeNull();
    expect(imDienst(p31, "2026-12-31")).toBe(true);
    expect(imDienst(p31, "2027-01-01")).toBe(false);

    const mDez = abschliessenOk(m0, "2026-12", "2027-01-04");
    expect(mDez[IST_EINGEFROREN]["aus31|2026-12"].i).toBe(1);
    // P05 / A-5 Variante A: Austritt am 20.12.2026 wird im neuen Freeze berücksichtigt (i: 1); nach Austritt (Januar 2027) keine Zeilen.
    expect(mDez[IST_EINGEFROREN]["aus20|2026-12"].i).toBe(1);
    expect(mDez[IST_EINGEFROREN]["aus20|2026-12"].k).toBeDefined();
    expect(datevAusFreeze(mDez, "2026-12").some((z) => z.personalnummer === "aus20")).toBe(
      Number(mDez[IST_EINGEFROREN]["aus20|2026-12"].k) > 0
      || (mDez[IST_EINGEFROREN]["aus20|2026-12"].z || []).some((v) => v >= 0.01)
      || (mDez[IST_EINGEFROREN]["aus20|2026-12"].br || []).some((v) => v >= 0.01),
    );
    expect(datevHinweise(mDez, "2026-12").ausgetreten).toEqual([]);
    expect(ohneZeilenImMonat(mDez, "2026-12")).toEqual([]);
    // P07: Ein historischer Alt-Freeze mit i: 0 bleibt ohne Zeilen und meldet weiterhin „ausgetreten“.
    const mDezAlt = { ...mDez, [IST_EINGEFROREN]: { ...mDez[IST_EINGEFROREN], "aus20|2026-12": { ...mDez[IST_EINGEFROREN]["aus20|2026-12"], i: 0 } } };
    expect(datevAusFreeze(mDezAlt, "2026-12").filter((z) => z.personalnummer === "aus20")).toEqual([]);
    expect(datevHinweise(mDezAlt, "2026-12").ausgetreten).toEqual(
      expect.arrayContaining([expect.objectContaining({ personId: "aus20", austritt: "2026-12-20" })]),
    );
    expect(ohneZeilenImMonat(mDezAlt, "2026-12").map((x) => x.personId)).toContain("aus20");

    const mJan = abschliessenOk(mDez, "2027-01", "2027-02-03");
    expect(datevAusFreeze(mJan, "2027-01").filter((z) => z.personalnummer === "aus31")).toEqual([]);
    expect(datevAusFreeze(mJan, "2027-01").filter((z) => z.personalnummer === "aus20")).toEqual([]);

    /* Urlaub: Austritt 2026-12-31 -> voller Anspruch 2026, kein Anspruch 2027, Rest = Abgeltung (kein Verfall). */
    const u26 = urlaubsBerechnung({ jahr: 2026, eintritt: "2020-01-01", austritt: "2026-12-31", arbeitstage: 5, referenz: 30 });
    const u27 = urlaubsBerechnung({ jahr: 2027, eintritt: "2020-01-01", austritt: "2026-12-31", arbeitstage: 5, referenz: 30 });
    expect(u26.mindest).toBe(20);
    expect(u27.mindest).toBe(0);

    const fr = urlaubsfristenRechnen({
      einstellung: { ab: 2026, altbestandJahr: 2026, tilgung: "gesetzlichZuerst", hinweisVorlaufTage: 92, regeln: {} },
      stichtag: "2027-01-05",
      bisJahr: 2027,
      ansprueche: { "2026": 20 },
      arbeitstage: { "2026": 5 },
      austritt: "2026-12-31",
      ereignisse: [{ id: "a1", typ: "aufteilung", am: "2026-01-05T09:00:00Z", von: WER, jahr: 2026, tage: { mindest: 20 } }],
    });
    expect(fr.posten.find((x) => x.jahr === 2026).status).toBe("abgeltung");
    expect(fr.posten.find((x) => x.jahr === 2026).verfallen).toBe(0);
  });

  it("lässt abgeschlossenen Januar 2027 unverändert, wenn Dezember 2026 wiedergeöffnet und geändert wird", () => {
    const mDez = abschliessenOk(basisBetrieb2627(), "2026-12", "2027-01-04");
    const mJan = abschliessenOk(mDez, "2027-01", "2027-02-03");
    const kJan = mJan[IST_EINGEFROREN]["plus|2027-01"].k;
    const w = wiederoeffnen(mJan, { monat: "2026-12", grund: "Korrekturprobe Jahreswechsel" }, WER, new Date("2027-02-05T10:00:00Z"), "wo-jw");
    expect(w.status).toBeUndefined();
    const geaendert = { ...w.mandant, abweichungen: { ...w.mandant.abweichungen } };
    delete geaendert.abweichungen["plus|2026-12-01"];
    const dezNeu = abschliessenOk(geaendert, "2026-12", "2027-02-06");
    expect(datevHinweise(dezNeu, "2027-01").vormonatGeaendert).toEqual(["2026-12"]);
    mitTagesdatum("2027-02-10", () => {
      expect(stundenkonto(dezNeu, dezNeu.personen.find((p) => p.id === "plus"), "2027-01")).toBe(kJan);
    });
  });
});

/* ==========================================================================
   8. Bestehende vs. neue Betriebe (Opt-in / Bestandsschutz)
   ========================================================================== */
describe("§ 10.8 Bestehende vs. neue Betriebe (Opt-in & Bestandsschutz)", () => {
  it("schützt Bestandsbetriebe vor stillen Änderungen und weist ungeprüfte Neuanlage-Serverfelder ab", () => {
    /* Stundenkonto: Bestandsbetrieb ohne kontobeginn rechnet ab 01.01.2026. */
    const bestand = basisBetrieb2627({ kontobeginn: undefined });
    mitTagesdatum("2027-01-05", () => {
      const txt = kontoStandText(bestand, bestand.personen[0], "2027-01");
      expect(txt).toContain("kein Kontobeginn festgelegt");
    });

    /* Neuanlage verwirft mitgebrachte Kontobeginn-, Startsaldo- und Übertragsfelder. */
    const neuRoh = {
      id: "neu1",
      einstellungen: { kontobeginn: "2027-01-01", stundenkontoUebertrag: { 2027: { art: "neustart" } } },
      personen: [{ id: "p1", startsaldo: { ab: "2027-01-01", stunden: 99 } }],
    };
    const bereinigt = kontobeginnVerwerfen(neuRoh);
    expect(bereinigt.einstellungen.kontobeginn).toBeUndefined();
    expect(bereinigt.einstellungen.stundenkontoUebertrag).toBeUndefined();
    expect(bereinigt.personen[0].startsaldo).toBeUndefined();

    /* Planer-Automatik, Urlaubsfristen, Schichtmodellwirkung und Kalenderumstellung sind Opt-in (fail-closed). */
    expect(planerModusWirksam({})).toBe("aus");
    expect(urlaubskontoAktion(
      { id: "alt", personen: [person("ma")], einstellungen: {} },
      { aktion: "ereignis", personId: "ma", ereignis: { typ: "pruefvermerk", text: "Test" } },
      { personId: "l1", name: "L", rolle: "leitung" },
      (r) => darf("leitung", r),
      { jetzt: new Date("2027-01-05T10:00:00Z"), heute: "2027-01-05" },
    ).status).toBe(409);
    expect(schichtmodellWirkungBetriebe().eintraege.size).toBe(0);
    expect(kalenderUmstellungStichtag("raum-alt", "b-alt")).toBeNull();

    /* Preismigration 2027 Trockenlauf: Alt-Basis mit 100 MA verliert keine Rechte, Bestand bleibt unverändert. */
    const altBestand = {
      mandanten: [
        { id: "alt-basis", tarif: "basis", preisversion: PREISVERSION_1219, aktiveMitarbeiter: 100 },
        { id: "uralt", tarif: "pro" },
      ],
      rechnungen: [{ nummer: "R-2026-12-001", monat: "2026-12" }],
    };
    const vorher = JSON.stringify(altBestand);
    const tl = migrationTrockenlauf(altBestand, { zielVersion: PREISVERSION_BE02, heute: "2027-01-01" });
    expect(JSON.stringify(altBestand)).toBe(vorher);
    expect(tl.aenderungen).toEqual([]);
    expect(tl.rechnungenUnveraendert).toBe(1);
    expect(tl.fehlendeVersionMarkiert).toEqual([
      { mandantId: "uralt", zugeordnetAls: ALTE_PREISVERSION, automatischUeberschrieben: false },
    ]);
    expect(tl.rechtsverlustRisiken).toEqual([
      expect.objectContaining({
        mandantId: "alt-basis",
        alteGrenze: 100,
        neueGrenze: 50,
        rechteVerloren: false,
        bestandsschutzErforderlich: true,
        empfohlenerOverride: { maxMitarbeiter: 100 },
      }),
    ]);
  });

  it("lässt Kontobeginn-Setzen über kontobeginnZusammen zu, solange noch kein Abschluss vorliegt", () => {
    const m0 = basisBetrieb2627();
    delete m0.einstellungen.kontobeginn;
    const m1 = basisBetrieb2627({ kontobeginn: "2026-12-01" });
    expect(kontobeginnZusammen(m0, m1, { rolle: "leitung", person: "l1", betrieb: 0 }, "leitung", new Date("2026-12-20T10:00:00Z")).grund).toBeUndefined();
    const g = { version: 9, stand: 1, mandanten: [{ ...m0, personen: [leitungsPerson, ...m0.personen] }] };
    const aus = zusammenfuehren(g, structuredClone(g), { rolle: "leitung", person: "l1", betrieb: 0 });
    expect(aus.verweigert).toBeFalsy();
    expect(aus.mandanten[0].einstellungen.kontobeginn).toBeUndefined();
  });
});

/* ==========================================================================
   9. Historische Daten & Preisversion 2026-12-21 vs. BE-02 2026-12-24
   ========================================================================== */
describe("§ 10.9 Historische Preisversionen (2026-12-21 eingefroren vs. BE-02 2026-12-24)", () => {
  it("hält 2026-12-21 und ältere Versionen tief eingefroren und aktiv ohne Rückwirkung auf Bestandsverträge", () => {
    expect(PREISVERSION_2027).toBe("2026-12-21");
    expect(PREISVERSION_BE02).toBe("2026-12-24");
    expect(AKTUELLE_PREISVERSION).toBe("2026-12-24");
    for (const v of [ALTE_PREISVERSION, PREISVERSION_1203, PREISVERSION_1211, PREISVERSION_1219, PREISVERSION_2027, PREISVERSION_BE02]) {
      expect(Object.isFrozen(PREISVERSIONEN[v]), v).toBe(true);
    }
    expect(istHistorischePreisversion(PREISVERSION_1219)).toBe(true);
    expect(istHistorischePreisversion(PREISVERSION_2027)).toBe(false); // behält D-07 und 2027-Rabattregeln

    const v21 = preisversion(PREISVERSION_2027);
    const v24 = preisversion(PREISVERSION_BE02);
    expect(v21.intelligence.find((t) => t.id === "smart")?.preis).toBe(49);
    expect(v24.intelligence.find((t) => t.id === "plus")?.preis).toBe(39);

    const vertrag21 = {
      id: "m-v21",
      name: "Bestand 21",
      tarif: "basis",
      preisversion: PREISVERSION_2027,
      personen: [person("p1")],
      standorte: [{ id: "s1", name: "Hauptsitz" }],
    };
    expect(preisversionImMonat(vertrag21, "2026-12")).toBe("2026-12-21");
    expect(preisversionImMonat(vertrag21, "2027-01")).toBe("2026-12-21");
    expect(preisRechnen(PREISVERSION_2027, { tarif: "basis", planer: 1, intelligence: "smart" }).gesamt).toBe(89 + 49);
    expect(tarifEmpfehlen({ mitarbeiter: 20, kiStufe: "smart" }, { versionId: PREISVERSION_2027 }).empfehlung.monatNetto).toBe(89 + 49);
    expect(tarifEmpfehlen({ mitarbeiter: 20, kiStufe: "plus" }).empfehlung.monatNetto).toBe(89 + 39);

    /* Frontend-Rechnung nutzt dieselbe eingefrorene Preisversion 2026-12-21 in 2026-12 und 2027-01. */
    const r26 = baueRechnung({ mandanten: [vertrag21] }, vertrag21, "2026-12");
    const r27 = baueRechnung({ mandanten: [vertrag21] }, vertrag21, "2027-01");
    expect(r26.netto).toBe(89);
    expect(r27.netto).toBe(89);

    /* Expliziter Wechsel am 2026-12-28 gilt nicht für 2026-12, sondern erst ab 2027-01. */
    const w = versionWechseln(vertrag21, "Leitung Test", "2026-12-28");
    expect(w.ok).toBe(true);
    const nachWechsel = { ...vertrag21, ...w.felder };
    expect(preisversionImMonat(nachWechsel, "2026-12")).toBe("2026-12-21");
    expect(preisversionImMonat(nachWechsel, "2027-01")).toBe("2026-12-24");

    /* Client-PUT darf preisversion / preisversionZustimmungen nicht überschreiben. */
    const geschuetzt = preisfelderAusGespeichert(vertrag21, { ...vertrag21, preisversion: PREISVERSION_BE02 });
    expect(geschuetzt.preisversion).toBe(PREISVERSION_2027);
  });

  it("hält gespeicherte 2026-12-Rechnungen unveränderlich und lässt Altverträge 2026-12-19 unberührt", () => {
    const v19 = { id: "m-v19", tarif: "pro", preisversion: PREISVERSION_1219 };
    expect(preisversionImMonat(v19, "2027-01")).toBe("2026-12-19");
    expect(preisRechnen(PREISVERSION_1219, { tarif: "pro", planer: 3 }).gesamt).toBe(199);

    const gespeichert = [{
      lfd: 1,
      erstellt: "2026-12-30T10:00:00.000Z",
      nummer: "R-2026-12-01",
      art: "rechnung",
      datum: "2026-12-30",
      faellig: "2027-01-13",
      zeitraum: "2026-12",
      monat: "2026-12",
      mandantId: "m-v21",
      mandant: "Bestand 21",
      anschrift: "Musterstraße 1",
      betreiber: { firma: "Test" },
      positionen: [{ text: "Grundtarif Basis", menge: "1", einzel: "89,00", betrag: "89,00" }],
      netto: 89,
      steuersatz: 19,
      steuer: 16.91,
      brutto: 105.91,
      standorte: 1,
      personen: 10,
      tarif: "basis",
    }];
    const manipuliert = [{ ...gespeichert[0], netto: 99, brutto: 117.81 }];
    const res = rechnungenPruefen(manipuliert, gespeichert, {
      mandanten: [{ id: "m-v21", tarif: "basis", preisversion: PREISVERSION_2027 }],
      heute: "2027-01-02",
      jetzt: "2027-01-02T10:00:00.000Z",
    });
    expect(res.fehler?.code).toBe(RECHNUNG_CODE.UNVERAENDERLICH);
  });
});

/* ==========================================================================
   10. Geplante Dienste im Januar 2027 (Zuordnung, Qualifikationen, Besetzung)
   ========================================================================== */
describe("§ 10.10 Geplante Dienste im Januar 2027 (kein Abschneiden, Zuordnung, Qualifikationen)", () => {
  const tageJan27 = Array.from({ length: 31 }, (_, i) => `2027-01-${String(i + 1).padStart(2, "0")}`);

  it("plant und besetzt alle 31 Januartage 2027 inkl. Einheitenwechsel ab 2027-01-01 und Kalenderfeed ohne Abschneiden", () => {
    const daF = { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: 1, mindestQual: { q1: 1 } };
    const p1 = person("p1", {
      qualifikationen: ["q1"],
      qualNachweise: [{ qualId: "q1", ablauf: "2027-01-10" }],
      zugehoerigkeit: [
        { ab: "2020-01-01", einheitId: "e1" },
        { ab: "2027-01-01", einheitId: "e2" },
      ],
    });
    const abw = Object.fromEntries([...["2026-12-30", "2026-12-31"], ...tageJan27, "2027-02-01"].map((d) => [`p1|${d}`, "F"]));
    const m = betrieb({}, abw, [p1], {
      einheiten: [
        { id: "e1", name: "E1", versatzTage: 0 },
        { id: "e2", name: "E2", versatzTage: 0 },
      ],
      dienstarten: [daF],
      qualifikationen: [{ id: "q1", name: "Pflichtschulung", gueltigMonate: 12, harteSperre: true, verbindlichkeit: "gesetzlich" }],
    });

    expect(einheitAm(p1, "2026-12-31")).toBe("e1");
    expect(einheitAm(p1, "2027-01-01")).toBe("e2");
    mitTagesdatum("2026-12-31", () => {
      for (const d of tageJan27) {
        expect(personTag(m, p1, d).dienstId, d).toBe("F");
        expect(dienstAm(m, p1, d), d).toBe("F");
        expect(besetzung(m, d).F.anzahl, d).toBe(1);
      }
    });

    const termine = feedTermine(m, "p1", "2026-12-31", 32);
    for (const d of tageJan27) {
      expect(termine.some((t) => t.datum === d), `Feed fehlt am ${d}`).toBe(true);
    }
    expect(termine.some((t) => t.datum === "2027-02-01")).toBe(true);
  });

  it("prüft Qualifikationsablauf 2027-01-10 zum Schichtdatum (Betreiberentscheidung 01.01.2027): besetzung/harteSperre rechnen gegen den Einsatztag d, nicht gegen heute()", () => {
    const daF = { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: 1, mindestQual: { q1: 1 } };
    const p1 = person("p1", {
      qualifikationen: ["q1"],
      qualNachweise: [{ qualId: "q1", ablauf: "2027-01-10" }],
    });
    const m = betrieb({}, { "p1|2027-01-15": "F" }, [p1], {
      dienstarten: [daF],
      qualifikationen: [{ id: "q1", name: "Pflichtschulung", gueltigMonate: 12, harteSperre: true, verbindlichkeit: "gesetzlich" }],
    });

    expect(nachweisStand(m, p1, "q1", "2026-12-31").stand).toBe("laeuft_ab");
    expect(nachweisStand(m, p1, "q1", "2027-01-10").stand).toBe("laeuft_ab");
    expect(nachweisStand(m, p1, "q1", "2027-01-11").stand).toBe("abgelaufen");
    expect(qualGueltig(m, p1, "q1", "2027-01-10")).toBe(true);
    expect(qualGueltig(m, p1, "q1", "2027-01-11")).toBe(false);

    /* Gegenprobe am 2027-01-11 (frische Kopie wegen WeakMap-Cache): danach als Fehlstelle gemeldet. */
    mitTagesdatum("2027-01-11", () => {
      const m11 = structuredClone(m);
      expect(besetzung(m11, "2027-01-15").F.qualFehlt).toBe(true);
      const bef11 = einteilungsBefunde(m11, m11.personen[0], daF, "2027-01-15", {
        dienstAm: () => null,
        alleinOhnePartner: () => false,
        heute: "2027-01-11",
      });
      expect(bef11.some((b) => b.regel === "qualifikationGesetzlich" || b.regel === "qualifikationBetrieblich")).toBe(true);
    });

    /* Betreiberentscheidung 01.01.2027 (P0-Zusatzauftrag § 5): Für die Bewertung einer konkreten geplanten Schicht gilt die
       Qualifikation zum Zeitpunkt dieser Schicht. Heute 2026-12-31, Nachweis gültig bis 2027-01-10, Schicht 2027-01-15:
       die Person zählt für die Mindestqualifikation dieser Schicht NICHT (besetzung() und harteSperre rechnen gegen d, nicht gegen heute()).
       Vorher (Ist-Befund JAHRESWECHSEL-2026-2027-BEFUND.md) rechneten beide gegen k.heute bzw. heute() und ließen die Schicht fälschlich als qualifiziert gelten. */
    mitTagesdatum("2026-12-31", () => {
      const m31 = structuredClone(m);
      expect(besetzung(m31, "2027-01-15").F.qualFehlt).toBe(true);
      const bef31 = einteilungsBefunde(m31, m31.personen[0], daF, "2027-01-15", {
        dienstAm: () => null,
        alleinOhnePartner: () => false,
        heute: "2026-12-31",
      });
      expect(bef31.some((b) => b.regel === "qualifikationGesetzlich" || b.regel === "qualifikationBetrieblich")).toBe(true);
    });

    /* Gegenstück: Schicht innerhalb der Gültigkeit (2027-01-10 ist der letzte gültige Tag) bleibt qualifiziert — auch bei abweichendem heute(). */
    const mInnerhalb = betrieb({}, { "p1|2027-01-10": "F" }, [person("p1", { qualifikationen: ["q1"], qualNachweise: [{ qualId: "q1", ablauf: "2027-01-10" }] })], {
      dienstarten: [daF],
      qualifikationen: [{ id: "q1", name: "Pflichtschulung", gueltigMonate: 12, harteSperre: true, verbindlichkeit: "gesetzlich" }],
    });
    mitTagesdatum("2027-01-11", () => {
      const mi = structuredClone(mInnerhalb);
      expect(besetzung(mi, "2027-01-10").F.qualFehlt).toBe(false);
      expect(besetzung(mi, "2027-01-11").F.qualFehlt).toBe(true);
    });

    /* Tageswechsel auf derselben Objektinstanz: das Ergebnis hängt am Schichtdatum, nicht am Tag der Abfrage (cache(m).bes ist nach d und heute() geschlüsselt). */
    const mCache = structuredClone(m);
    expect(mitTagesdatum("2027-01-10", () => besetzung(mCache, "2027-01-15").F.qualFehlt)).toBe(true);
    expect(mitTagesdatum("2027-01-11", () => besetzung(mCache, "2027-01-15").F.qualFehlt)).toBe(true);
  });
});

/* ==========================================================================
   11. Fachliche Stichtage und Aktivierungen (2027-01-01 & 2027-02-01)
   ========================================================================== */
describe("§ 10.11 Fachliche Stichtage (2027-01-01 Schichtmodell, 2027-02-01 Kalenderumstellung)", () => {
  it("trennt Schichtmodell-Stichtag 2027-01-01 und Kalenderumstellung 2027-02-01 inkl. 90-Tage-Bereinigung", async () => {
    expect(KALENDER_UMSTELLUNG_FRUEHESTENS).toBe("2026-12-25");
    expect(ALTLINK_BEREINIGEN_TAGE).toBe(90);

    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "2027-01-01";
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = "raum-a/b1=2027-01-01, raum-a/b2=2027-02-01";
    process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE = "raum-a/b1=2027-02-01, raum-a/b-frueh=2026-12-24";

    const kalListe = kalenderUmstellungBetriebe();
    expect(kalListe.eintraege.get("raum-a/b1")).toBe("2027-02-01");
    expect(kalListe.eintraege.has("raum-a/b-frueh")).toBe(false);
    expect(kalListe.zuFrueh).toBe(1);

    const b1 = { id: "b1", [WIRKUNG_AB_FELD]: "2027-01-01" };
    const b2 = { id: "b2", [WIRKUNG_AB_FELD]: "2027-02-01" };
    imWirkungsRaum("raum-a", () => {
      expect(schichtmodellWirkungAm("2026-12-31", b1)).toBe(false);
      expect(schichtmodellWirkungAm("2027-01-01", b1)).toBe(true);
      expect(schichtmodellWirkungAm("2027-01-31", b2)).toBe(false);
      expect(schichtmodellWirkungAm("2027-02-01", b2)).toBe(true);
    });

    /* Altfeed ab 2027-02-01 -> 90 Tage später (kein Schaltjahr 2027) = 2027-05-02. */
    const altfeed = { bestand: "raum-a", mandantId: "b1" };
    expect(altlinkBereinigenAb(altfeed)).toEqual({ stichtag: "2027-02-01", ab: "2027-05-02" });
    expect(altlinkBereinigenAb({ ...altfeed, herkunft: { art: "code" } })).toBeNull();

    const store = {
      list: async () => ({ blobs: [{ key: "feed:h1" }] }),
      get: async () => altfeed,
      delete: async () => {},
    };
    const vVor = { kalenderAltlinksFaellig: 0, kalenderAltlinksZurueckgehalten: 0, kalenderAltlinksBereinigt: 0, fehler: [] };
    await altlinksBereinigen(store, { heute: "2027-05-01", loeschen: false, vermerk: vVor });
    expect(vVor.kalenderAltlinksFaellig).toBe(0);

    const vAb = { kalenderAltlinksFaellig: 0, kalenderAltlinksZurueckgehalten: 0, kalenderAltlinksBereinigt: 0, fehler: [] };
    await altlinksBereinigen(store, { heute: "2027-05-02", loeschen: false, vermerk: vAb });
    expect(vAb.kalenderAltlinksFaellig).toBe(1);

    /* 'aus' deaktiviert die Kalenderumstellung sofort. */
    process.env.CENTRIC_KALENDER_UMSTELLUNG = "aus";
    expect(kalenderUmstellungAn()).toBe(false);
    expect(altlinkBereinigenAb(altfeed)).toBeNull();

    /* Kein Schaltjahr 2027: 2027-02-29 wird überall fail-closed abgewiesen. */
    expect(kalendertagEcht("2027-02-29")).toBe(false);
    expect(kalendertagEcht("2028-02-29")).toBe(true);
    expect(() => zeitpunktAusWanduhr("2027-02-29", 0)).toThrow(/UNGUELTIGER_KALENDERTAG/);
    expect(schichtmodellWirkungAm("2027-02-29", b1)).toBe(false);
  });
});
