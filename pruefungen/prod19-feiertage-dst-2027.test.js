/* ==========================================================================
   PROD-19 — 16-Bundesländer-Feiertage 2026/2027, DST 2027, Zuschlags-Stacking,
   exakte Rundung (Float-Drift-Freiheit) & BP 1–8 Quoten / § 34a-Jahreswechsel

   Deckt sämtliche 16 deutschen Bundesländer (BW..TH) für 2026 & 2027, beide
   Zeitumstellungen 2027 (2027-03-28 23 h, 2027-10-31 25 h inkl. Ostersonntag-
   und Reformationstag-Kollision), Zuschlags-Stacking, Rundungsgenauigkeit ohne
   IEEE-754-Drift, BP-1–8-Quoten (inkl. exakter Fachkraftquote-Grenze) sowie
   § 34a-Ablaufgrenzen über 2026-12-31 → 2027-01-01 ab.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { ostern, feiertage, feiertag } from "../server/lib/feiertage.mjs";
import { zeitpunktAusWanduhr, betriebstag, BETRIEBSZONE } from "../server/lib/betriebszeit.mjs";
import {
  addDays,
  dow,
  letzterSonntag,
  uhrsprung,
  bruttoAm,
  dauerAm,
  pauseGenuegt,
  pausenAnwesenheitAm,
  ruhezeitStunden,
  ruhezeitVerletzt,
} from "../server/lib/regelwerk.mjs";
import { pauseZuLang } from "../server/lib/zeitregeln.mjs";
import {
  tagesanteile,
  nachtAnteilAm,
  zuschlagTagAddieren,
  zuschlagTagNachGrundlage,
  zuschlagHerkunftLeer,
  istEinfrieren,
  datevAusFreeze,
  IST_EINGEFROREN,
} from "../server/lib/isteinfrieren.mjs";
import { RECHEN_STAND, gewertet } from "../server/lib/lohnrechnung.mjs";
import { arbeitszeitAnteil } from "../server/lib/zuschlagsbasis.mjs";
import { einsatzAuswerten, einsatzAusErfassung } from "../server/lib/einsatz.mjs";
import { zuCent, prozentKaskadeCent } from "../server/lib/preise.mjs";
import { fachkraftLage, fachkraftQuoteLuecke, fachkraftQuoteDienste } from "../server/lib/engine/befunde.mjs";
import { besetzung } from "../server/lib/engine/plan.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { quoteAusProzent } from "../server/lib/fachkraftquote.mjs";
import { nachweisStand, qualGueltig, einteilungsBefunde } from "../server/lib/fachpruefung.mjs";
import { s34aFehlt, S34A_REGEL } from "../server/lib/s34a.mjs";
import { BRANCHEN } from "../server/lib/branchen.mjs";
import { geteilterdienstBefunde } from "../server/lib/modul-geteilterdienst.mjs";
import { bewertePebemEinheit } from "../server/lib/modul-pebem.mjs";
import { pflegeVerteilung } from "../server/lib/modul-pflegequal.mjs";
import { revierkontrolleBefunde } from "../server/lib/modul-revierkontrolle.mjs";
import { bereitschaftTagesMinuten } from "../server/lib/modul-bereitschaftsdienst.mjs";
import { pruefeRegel } from "../server/lib/regelbaukasten.mjs";
import { zuschlagStunden, zuschlagWert } from "../src/lib/fachlogik.js";

const ALLE_16 = [
  "BW", "BY", "BE", "BB", "HB", "HH", "HE", "MV",
  "NI", "NW", "RP", "SL", "SN", "ST", "SH", "TH",
];

const LANDES_ERWARTET = {
  BW: { anzahl: 12, extra: ["Heilige Drei Könige", "Fronleichnam", "Allerheiligen"] },
  BY: { anzahl: 12, extra: ["Heilige Drei Könige", "Fronleichnam", "Allerheiligen"] },
  BE: { anzahl: 10, extra: ["Internationaler Frauentag"] },
  BB: { anzahl: 12, extra: ["Ostersonntag", "Pfingstsonntag", "Reformationstag"] },
  HB: { anzahl: 10, extra: ["Reformationstag"] },
  HH: { anzahl: 10, extra: ["Reformationstag"] },
  HE: { anzahl: 10, extra: ["Fronleichnam"] },
  MV: { anzahl: 11, extra: ["Internationaler Frauentag", "Reformationstag"] },
  NI: { anzahl: 10, extra: ["Reformationstag"] },
  NW: { anzahl: 11, extra: ["Fronleichnam", "Allerheiligen"] },
  RP: { anzahl: 11, extra: ["Fronleichnam", "Allerheiligen"] },
  SL: { anzahl: 12, extra: ["Fronleichnam", "Mariä Himmelfahrt", "Allerheiligen"] },
  SN: { anzahl: 11, extra: ["Reformationstag", "Buß- und Bettag"] },
  ST: { anzahl: 11, extra: ["Heilige Drei Könige", "Reformationstag"] },
  SH: { anzahl: 10, extra: ["Reformationstag"] },
  TH: { anzahl: 11, extra: ["Weltkindertag", "Reformationstag"] },
};

const BUNDESWEIT = [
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

describe("PROD-19 / 1. Alle 16 Bundesländer — Feiertage 2026 & 2027", () => {
  it("berechnet Ostern und alle beweglichen Feiertage für 2026 & 2027 exakt", () => {
    expect(ostern(2026)).toBe("2026-04-05");
    expect(ostern(2027)).toBe("2027-03-28");

    const bewegliche = [
      { y: 2026, karfreitag: "2026-04-03", ostermontag: "2026-04-06", himmelfahrt: "2026-05-14", pfingstmontag: "2026-05-25", fronleichnam: "2026-06-04", bubettag: "2026-11-18" },
      { y: 2027, karfreitag: "2027-03-26", ostermontag: "2027-03-29", himmelfahrt: "2027-05-06", pfingstmontag: "2027-05-17", fronleichnam: "2027-05-27", bubettag: "2027-11-17" },
    ];
    for (const r of bewegliche) {
      expect(dow(r.karfreitag)).toBe(4);
      expect(dow(r.ostermontag)).toBe(0);
      expect(dow(r.himmelfahrt)).toBe(3);
      expect(dow(r.pfingstmontag)).toBe(0);
      expect(dow(r.fronleichnam)).toBe(3);
      expect(dow(r.bubettag)).toBe(2);

      for (const land of ALLE_16) {
        expect(feiertag(r.karfreitag, land), `${r.y} Karfreitag ${land}`).toBe("Karfreitag");
        expect(feiertag(r.ostermontag, land), `${r.y} Ostermontag ${land}`).toBe("Ostermontag");
        expect(feiertag(r.himmelfahrt, land), `${r.y} Himmelfahrt ${land}`).toBe("Christi Himmelfahrt");
        expect(feiertag(r.pfingstmontag, land), `${r.y} Pfingstmontag ${land}`).toBe("Pfingstmontag");
        expect(feiertag(r.fronleichnam, land), `${r.y} Fronleichnam ${land}`).toBe(
          ["BW", "BY", "HE", "NW", "RP", "SL"].includes(land) ? "Fronleichnam" : null,
        );
        expect(feiertag(r.bubettag, land), `${r.y} Buß- und Bettag ${land}`).toBe(
          land === "SN" ? "Buß- und Bettag" : null,
        );
      }
    }
  });

  it("liefert für alle 16 Bundesländer in 2026 und 2027 exakt die gesetzlichen Landesfeiertage ohne Vermischung", () => {
    for (const y of [2026, 2027]) {
      for (const land of ALLE_16) {
        const map = feiertage(y, land);
        const namen = Object.values(map).sort();
        const soll = [...BUNDESWEIT, ...LANDES_ERWARTET[land].extra].sort();
        expect(Object.keys(map).length, `${y} ${land} Anzahl`).toBe(LANDES_ERWARTET[land].anzahl);
        expect(namen, `${y} ${land} Namen`).toEqual(soll);
      }
      // Scharfe Trennung der festen Landesfeiertage
      for (const [md, name, laender] of [
        ["01-06", "Heilige Drei Könige", ["BW", "BY", "ST"]],
        ["03-08", "Internationaler Frauentag", ["BE", "MV"]],
        ["08-15", "Mariä Himmelfahrt", ["SL"]],
        ["09-20", "Weltkindertag", ["TH"]],
        ["10-31", "Reformationstag", ["BB", "HB", "HH", "MV", "NI", "SN", "ST", "SH", "TH"]],
        ["11-01", "Allerheiligen", ["BW", "BY", "NW", "RP", "SL"]],
      ]) {
        for (const land of ALLE_16) {
          expect(feiertag(`${y}-${md}`, land), `${y}-${md} ${land}`).toBe(laender.includes(land) ? name : null);
        }
      }
      // Nicht-Schaltjahre 2026/2027 und ungültige Eingaben
      expect(feiertag(`${y}-02-29`, "BY")).toBeNull();
      expect(feiertag(`${y}-12-24`, "BY")).toBeNull();
      expect(feiertag(`${y}-12-31`, "BY")).toBeNull();
    }
  });
});

describe("PROD-19 / 2. DST 2027 (2027-03-28 23 h & 2027-10-31 25 h)", () => {
  it("rechnet Tageslänge, Nachtschichtdauer, Pausenabzug und Zeitabschnitte ohne Doppelzählung oder Verlust", () => {
    expect(BETRIEBSZONE).toBe("Europe/Berlin");
    expect(letzterSonntag(2027, 3)).toBe("2027-03-28");
    expect(letzterSonntag(2027, 10)).toBe("2027-10-31");
    expect(uhrsprung("2027-03-28")).toBe(-60);
    expect(uhrsprung("2027-10-31")).toBe(60);

    const tagMin = (t) => (zeitpunktAusWanduhr(addDays(t, 1), 0) - zeitpunktAusWanduhr(t, 0)) / 60000;
    expect(tagMin("2027-03-28")).toBe(23 * 60);
    expect(tagMin("2027-10-31")).toBe(25 * 60);

    const nacht = { start: "22:00", ende: "06:00", pause: 30 };
    // Frühjahr: 22:00→06:00 = 7 h brutto / 6,5 h netto (2 h Sa + 5 h So)
    expect(bruttoAm("2027-03-27", nacht)).toBe(7);
    expect(dauerAm("2027-03-27", nacht)).toBe(6.5);
    expect(tagesanteile("2027-03-27", nacht, RECHEN_STAND)).toEqual([
      { datum: "2027-03-27", minuten: 120 },
      { datum: "2027-03-28", minuten: 300 },
    ]);
    expect(nachtAnteilAm("2027-03-27", nacht, { nachtVon: "23:00", nachtBis: "06:00" })).toBe(6);

    // Herbst: 22:00→06:00 = 9 h brutto / 8,5 h netto (2 h Sa + 7 h So/Feiertag)
    expect(bruttoAm("2027-10-30", nacht)).toBe(9);
    expect(dauerAm("2027-10-30", nacht)).toBe(8.5);
    expect(tagesanteile("2027-10-30", nacht, RECHEN_STAND)).toEqual([
      { datum: "2027-10-30", minuten: 120 },
      { datum: "2027-10-31", minuten: 420 },
    ]);
    expect(nachtAnteilAm("2027-10-30", nacht, { nachtVon: "23:00", nachtBis: "06:00" })).toBe(8);

    // § 4 ArbZG Pausengrenzen (6 h & 9 h) exakt an beiden DST-Nächten 2027
    expect(pauseGenuegt({ start: "22:00", ende: "05:00", pause: 0 }, false, "2027-03-27")).toBe(true);   // real 6,0 h
    expect(pauseGenuegt({ start: "22:00", ende: "05:01", pause: 0 }, false, "2027-03-27")).toBe(false);  // real 6,02 h -> 30 min nötig
    expect(pauseGenuegt({ start: "22:00", ende: "03:00", pause: 0 }, false, "2027-10-30")).toBe(true);   // real 6,0 h
    expect(pauseGenuegt({ start: "22:00", ende: "03:01", pause: 0 }, false, "2027-10-30")).toBe(false);  // real 6,02 h -> 30 min nötig
    expect(pauseGenuegt({ start: "21:00", ende: "06:00", pause: 30 }, false, "2027-10-30")).toBe(false); // real 9,5 h Arbeit -> 45 min nötig
    expect(pauseGenuegt({ start: "21:00", ende: "06:00", pause: 45 }, false, "2027-10-30")).toBe(true);  // real 9,25 h Arbeit, 45 min ok
    expect(pausenAnwesenheitAm("2027-10-30", { start: "21:00", ende: "06:00", pause: 45 })).toBe(10);
    expect(pauseZuLang("01:00", "04:00", 120, "2027-03-28")).toBe(true);  // real 2 h = 120 min -> Pause >= Anwesenheit
    expect(pauseZuLang("01:00", "03:00", 120, "2027-10-31")).toBe(false); // real 3 h = 180 min -> Pause < Anwesenheit

    // einsatzAuswerten & einsatzAusErfassung über Fall-DST 2027 (SN: Reformationstag + 25 h)
    const erfHerbst = einsatzAusErfassung({ start: "22:00", ende: "06:00", pause: 30, bestaetigt: true }, "2027-10-30");
    expect(erfHerbst).toEqual({
      startAm: "2027-10-30T20:00:00.000Z",
      endeAm: "2027-10-31T05:00:00.000Z",
      pauseMin: 30,
    });
    const ausw = einsatzAuswerten(
      {
        startAm: "2027-10-30T20:00:00Z",
        endeAm: "2027-10-31T05:00:00Z",
        pausen: [{ von: "2027-10-31T00:30:00Z", bis: "2027-10-31T01:00:00Z", bezahlt: false }], // 30 min in erster 02:30–03:00 MESZ
      },
      { feiertag: (d) => feiertag(d, "SN") },
    );
    expect(ausw.ok).toBe(true);
    expect(ausw.anwesenheitMin).toBe(540);
    expect(ausw.pauseMin).toBe(30);
    expect(ausw.arbeitMin).toBe(510);
    expect(ausw.summen.zuschlag.anwesenheit).toEqual({ nacht: 480, sonntag: 0, feiertag: 420, samstag: 120 });
    expect(ausw.summen.zuschlag.arbeitszeit).toEqual({ nacht: 450, sonntag: 0, feiertag: 390, samstag: 120 });

    // Bereitschaftsdienst-Split in DST 2027
    const stufe = { id: "s1", name: "B1", art: "bereitschaft", faktor: 0.5 };
    expect(Object.fromEntries(bereitschaftTagesMinuten("2027-03-27", { beginn: "22:00", ende: "06:00", inanspruchnahmen: [] }, stufe, "arbeitszeit")))
      .toEqual({ "2027-03-27": 120, "2027-03-28": 300 });
    expect(Object.fromEntries(bereitschaftTagesMinuten("2027-10-30", { beginn: "22:00", ende: "06:00", inanspruchnahmen: [] }, stufe, "arbeitszeit")))
      .toEqual({ "2027-10-30": 120, "2027-10-31": 420 });
  });

  it("Regression: geteilterdienstBefunde berücksichtigt uhrversatz für § 5 ArbZG Ruhezeit an beiden DST-Nächten 2027", () => {
    const geteilt = { id: "G", name: "Geteilt", start: "08:00", ende: "12:00", pause: 0, zweiterAbschnitt: { start: "16:00", ende: "20:00" } };
    const frueh07 = { id: "F7", name: "Früh 07", start: "07:00", ende: "15:00", pause: 30 };
    const frueh06 = { id: "F6", name: "Früh 06", start: "06:00", ende: "14:00", pause: 30 };
    const m = {
      pakete: ["klinik"],
      einstellungen: { ruhezeit: 11, branchenmodule: { geteilterdienst: { an: true } } },
      dienstarten: [geteilt, frueh07, frueh06],
    };
    const p = { id: "p1" };

    // Frühjahr 2027-03-27 (Ende 20:00) → 2027-03-28 (Beginn 07:00): Wanduhr 11 h, REAL nur 10 h -> Verstoß!
    expect(ruhezeitStunden("2027-03-27", geteilt, frueh07, 1)).toBe(10);
    expect(ruhezeitVerletzt(m.einstellungen, "2027-03-27", geteilt, frueh07, 1)).toBe(true);
    const befFrueh = geteilterdienstBefunde(m, geteilt, "2027-03-27", {
      person: p,
      dienstAm: (_p, d) => (d === "2027-03-28" ? "F7" : null),
      auswerten: pruefeRegel,
    });
    expect(befFrueh.some((b) => b.regelId === "GETEILT-RUHE-01" && b.text.includes("10,0 h"))).toBe(true);

    // Gegenprobe umgekehrt (geprüft am Sonntag 2027-03-28 mit geteiltem Vortag): ebenfalls 10,0 h Verstoß
    const befFruehFolge = geteilterdienstBefunde(m, frueh07, "2027-03-28", {
      person: p,
      dienstAm: (_p, d) => (d === "2027-03-27" ? "G" : null),
      auswerten: pruefeRegel,
    });
    expect(befFruehFolge.some((b) => b.regelId === "GETEILT-RUHE-01" && b.text.includes("10,0 h"))).toBe(true);

    // Herbst 2027-10-30 (Ende 20:00) → 2027-10-31 (Beginn 06:00): Wanduhr 10 h, REAL 11 h -> KEIN Verstoß!
    expect(ruhezeitStunden("2027-10-30", geteilt, frueh06, 1)).toBe(11);
    expect(ruhezeitVerletzt(m.einstellungen, "2027-10-30", geteilt, frueh06, 1)).toBe(false);
    const befHerbst = geteilterdienstBefunde(m, geteilt, "2027-10-30", {
      person: p,
      dienstAm: (_p, d) => (d === "2027-10-31" ? "F6" : null),
      auswerten: pruefeRegel,
    });
    expect(befHerbst.filter((b) => b.regelId === "GETEILT-RUHE-01")).toEqual([]);
  });
});

describe("PROD-19 / 3. Zuschlags-Stacking & exakte Rundung (kein Float-Drift, kein NaN/Infinity)", () => {
  it("stackt Nacht + Sonntag / Feiertag korrekt und schließt Sonntag+Feiertag sowie Samstag+Feiertag doppelfrei aus", () => {
    const nacht = { start: "22:00", ende: "06:00", pause: 0 };
    const rechne = (bundesland, tag, da = nacht, zb = null, zuschlaege = []) => {
      const m = { bundesland, einheiten: [], einstellungen: { nachtVon: "23:00", nachtBis: "06:00" }, zuschlaege };
      const r = { nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 };
      zuschlagTagAddieren(m, null, tag, da, r, RECHEN_STAND, zb);
      return r;
    };

    // 2027-10-30 → 2027-10-31 (Fall DST 25 h + Reformationstag SN): 8 h Nacht + 7 h Feiertag (0 h Sonntag!) + 2 h Samstag
    expect(rechne("SN", "2027-10-30")).toEqual({ nacht: 8, sonntag: 0, feiertag: 7, samstag: 2 });
    // 2027-10-30 → 2027-10-31 (BY: nur Sonntag): 8 h Nacht + 7 h Sonntag + 0 h Feiertag + 2 h Samstag
    expect(rechne("BY", "2027-10-30")).toEqual({ nacht: 8, sonntag: 7, feiertag: 0, samstag: 2 });
    // 2027-10-31 → 2027-11-01 (BY: Sonntag → Allerheiligen): 7 h Nacht + 2 h Sonntag + 6 h Feiertag
    expect(rechne("BY", "2027-10-31")).toEqual({ nacht: 7, sonntag: 2, feiertag: 6, samstag: 0 });
    // 2027-03-27 → 2027-03-28 (Spring DST 23 h + Ostersonntag): 6 h Nacht + 5 h Sonntag + 2 h Samstag
    expect(rechne("NW", "2027-03-27")).toEqual({ nacht: 6, sonntag: 5, feiertag: 0, samstag: 2 });
    // 2026-12-26 (Samstag + 2. Weihnachtstag): Feiertag schlägt Samstag (0 h Samstag!)
    expect(rechne("HE", "2026-12-26", { start: "12:00", ende: "22:00", pause: 0 })).toEqual({
      nacht: 0, sonntag: 0, feiertag: 10, samstag: 0,
    });
    // 2026-12-31 → 2027-01-01 (Silvester → Neujahr): 7 h Nacht + 6 h Feiertag
    expect(rechne("BE", "2026-12-31")).toEqual({ nacht: 7, sonntag: 0, feiertag: 6, samstag: 0 });

    // TVöD Samstagsfenster 13:00–21:00 + Zuschlagsbasis Arbeitszeit (Pausenabzug) auf Fall DST 2027
    const tvoedSa = [{ id: "z4", art: "samstag", name: "Samstag 13-21", prozent: 20, aktiv: true, von: "13:00", bis: "21:00" }];
    const zb = { nacht: { basis: "arbeitszeit" }, feiertag: { basis: "arbeitszeit" }, samstag: { basis: "arbeitszeit" } };
    const rArb = rechne("SN", "2027-10-30", { start: "20:00", ende: "06:00", pause: 60 }, zb, tvoedSa);
    // Brutto real = 11 h (660 min), Pause 60 min → Faktor 600/660 = 10/11
    expect(rArb.samstag).toBeCloseTo(1 * (600 / 660), 12);
    expect(rArb.feiertag).toBeCloseTo(7 * (600 / 660), 12);
    expect(rArb.nacht).toBeCloseTo(8 * (600 / 660), 12);
  });

  it("Regression: zuschlagWert & gewertet runden exakt half-up ohne IEEE-754-Drift (inkl. 8,5 h × 15 % = 1,28)", () => {
    // 8,5 h Nacht (Fall DST 2027, 22:30–06:00) × 15 % (BDSW BE/BB & BW) = 1,275 -> exakt 1,28 (vorher 1,27!)
    const m = {
      id: "m-rund",
      bundesland: "BE",
      einheiten: [{ id: "e1" }],
      dienstarten: [{ id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
      personen: [{
        id: "p1", personalnummer: "1001", vorname: "A", nachname: "B",
        eintritt: "2020-01-01", wochenstunden: 40,
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
      }],
      abweichungen: { "p1|2027-10-30": "N" },
      abwesenheiten: [],
      erfassung: {},
      einstellungen: { nachtVon: "22:30", nachtBis: "06:00" },
      zuschlaege: [
        { id: "z1", art: "nacht", name: "Nacht 15%", prozent: 15, aktiv: true },
        { id: "z2", art: "sonntag", name: "Sonntag 50%", prozent: 50, aktiv: true },
      ],
    };
    const p = m.personen[0];
    const std = zuschlagStunden(m, p, "2027-10");
    expect(std.nacht).toBe(8.5);
    expect(std.sonntag).toBe(7);
    const zw = zuschlagWert(m, p, "2027-10");
    expect(zw.zeilen.find((z) => z.regel.art === "nacht").wert).toBe(1.28);
    expect(zw.zeilen.find((z) => z.regel.art === "sonntag").wert).toBe(3.5);
    expect(zw.summe).toBe(4.78);

    // Weitere typische IEEE-754-Driftpunkte in zuschlagWert (0,29×50%, 0,57×150%, 0,58×25%)
    for (const [minuten, pct, sollWert] of [
      [17, 50, 0.14],  // 0,28 h × 50% = 0,14
      [35, 25, 0.15],  // 0,58 h × 25% = 0,145 -> 0,15 (vorher 0,14!)
      [34, 150, 0.86], // 0,57 h × 150% = 0,855 -> 0,86 (vorher 0,85!)
    ]) {
      const ende = `00:${String(minuten).padStart(2, "0")}`;
      const mCase = {
        ...m,
        dienstarten: [{ id: "K", name: "Kurz", start: "00:00", ende, pause: 0, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
        abweichungen: { "p1|2027-06-06": "K" }, // Sonntag ohne DST
        einstellungen: { nachtVon: "23:00", nachtBis: "06:00" },
        zuschlaege: [{ id: "zs", art: "sonntag", name: `So ${pct}%`, prozent: pct, aktiv: true }],
      };
      const w = zuschlagWert(mCase, mCase.personen[0], "2027-06");
      expect(w.zeilen[0].wert, `${minuten}m * ${pct}%`).toBe(sollWert);
    }

    // gewertet(): null Float-Drift bei 0,29×0,5 / 0,30×0,75 / 0,57×0,5 / 0,58×0,25 sowie NaN/Infinity fail-closed
    expect(gewertet({ form: "regel", faktor: 0.5 }, 0.29)).toBe(0.15);
    expect(gewertet({ form: "regel", faktor: 0.75 }, 0.3)).toBe(0.23);
    expect(gewertet({ form: "regel", faktor: 0.5 }, 0.57)).toBe(0.29);
    expect(gewertet({ form: "regel", faktor: 0.25 }, 0.58)).toBe(0.15);
    expect(gewertet({ form: "regel", faktor: 1 }, NaN)).toBe(0);
    expect(gewertet({ form: "regel", faktor: 1 }, Infinity)).toBe(0);
    expect(gewertet({ form: "regel", faktor: 1 }, -Infinity)).toBe(0);

    // Cent-Rundung & Rabattkaskade: exakt half-up, kein Float-Drift, kein NaN/Infinity
    expect(zuCent(1.005)).toBe(101);
    expect(zuCent(0.145)).toBe(15);
    expect(zuCent(35.855)).toBe(3586);
    expect(zuCent(NaN)).toBe(0);
    expect(zuCent(Infinity)).toBe(0);
    expect(prozentKaskadeCent(10000, [20, 10]).restCent).toBe(7200);

    // arbeitszeitAnteil & Freeze/DATEV-Konsistenz (kein NaN/Infinity)
    expect(arbeitszeitAnteil(0, 30)).toBe(1);
    expect(arbeitszeitAnteil(420, 420)).toBe(0);
    expect(arbeitszeitAnteil(420, 500)).toBe(0);
    expect(arbeitszeitAnteil(420, NaN)).toBe(1);

    const freeze = istEinfrieren(m, "2027-10");
    const mAbg = {
      ...m,
      monatsabschluss: { "2027-10": { abgeschlossen: true, schema: 3, am: "2027-11-02T09:00:00.000Z", stand: "p19-1" } },
      [IST_EINGEFROREN]: freeze,
    };
    const datev = datevAusFreeze(mAbg, "2027-10");
    expect(datev.find((x) => x.lohnart === "1400").stunden).toBe(8.5);
    expect(datev.find((x) => x.lohnart === "1410").stunden).toBe(7);
    for (const z of datev) expect(Number.isFinite(z.stunden)).toBe(true);

    // 5B-Grundlage mit bestätigter Ist-Zeit am Fall DST 2027
    const m5b = {
      ...m,
      bundesland: "SN",
      erfassung: { "p1|2027-10-30": { start: "22:00", ende: "06:00", pause: 30, bestaetigt: true } },
    };
    const r5b = { nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 };
    const h5b = zuschlagHerkunftLeer();
    zuschlagTagNachGrundlage(m5b, p, "2027-10-30", m5b.dienstarten[0], r5b, RECHEN_STAND, null, h5b);
    expect(r5b).toEqual({ nacht: 8.5, sonntag: 0, feiertag: 7, samstag: 2 });
  });
});

describe("PROD-19 / 4. BP 1–8 Quoten & § 34a-Ablauf über 2026-12-31 → 2027-01-01", () => {
  it("Regression: Pflegefachkraftquote (fachkraftLage & fachkraftQuoteLuecke) ohne IEEE-754-Drift an exakten Grenzen", () => {
    const bauePflegeBetrieb = (gesamt, fkAnzahl, quote) => {
      const personen = Array.from({ length: gesamt }, (_, i) => ({
        id: `p${i}`,
        vorname: `V${i}`,
        nachname: `N${i}`,
        eintritt: "2020-01-01",
        wochenstunden: 40,
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
        qualifikationen: i < fkAnzahl ? ["pfk"] : [],
        qualNachweise: [],
      }));
      return {
        id: "m-pfk",
        branche: "pflege",
        tarif: "pro",
        pakete: ["pflege"],
        bundesland: "NW",
        einheiten: [{ id: "e1", name: "WB1" }],
        qualifikationen: [{ id: "pfk", name: "Pflegefachkraft", fachkraft: true }],
        dienstarten: [{
          id: "F",
          name: "Frühdienst",
          start: "06:00",
          ende: "14:00",
          pause: 30,
          mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 },
          fachkraftQuote: quote,
        }],
        personen,
        abweichungen: Object.fromEntries(personen.map((p) => [`${p.id}|2027-01-15`, "F"])),
        abwesenheiten: [],
        einstellungen: { ruhezeit: 11 },
      };
    };

    // Alle bekannten IEEE-754-Driftpunkte (n * (pct/100) > exakt ganzzahlig): exakt erfüllt -> noetig = fk, fehlt = 0!
    for (const [gesamt, fk, pct] of [
      [25, 7, 28],
      [25, 14, 56],
      [50, 7, 14],
      [50, 28, 56],
      [100, 7, 7],
      [100, 55, 55],
    ]) {
      const q = quoteAusProzent(String(pct)).wert;
      const mExakt = bauePflegeBetrieb(gesamt, fk, q);
      mitTagesdatum("2027-01-15", () => {
        const fl = fachkraftLage(mExakt, "2027-01-15", "F");
        expect(fl, `${fk}/${gesamt} @ ${pct}%`).toMatchObject({
          fk, gesamt, ist: pct, soll: pct, noetig: fk, fehlt: 0, erfuellt: true,
        });
        const info = fachkraftQuoteDienste(mExakt).get("F");
        expect(fachkraftQuoteLuecke(mExakt, besetzung(mExakt, "2027-01-15").F, info), `Luecke ${fk}/${gesamt}`).toBe(0);
      });

      // Genau 1 Fachkraft unter der Grenze -> fehlt: 1, erfuellt: false
      const mUnter = bauePflegeBetrieb(gesamt, fk - 1, q);
      mitTagesdatum("2027-01-15", () => {
        const flU = fachkraftLage(mUnter, "2027-01-15", "F");
        expect(flU, `${fk - 1}/${gesamt} @ ${pct}%`).toMatchObject({
          fk: fk - 1, gesamt, noetig: fk, fehlt: 1, erfuellt: false,
        });
        const infoU = fachkraftQuoteDienste(mUnter).get("F");
        expect(fachkraftQuoteLuecke(mUnter, besetzung(mUnter, "2027-01-15").F, infoU)).toBe(1);
      });
    }

    // Leere Besetzung (0 Personen): noetig = 0, kein -0
    const mLeer = bauePflegeBetrieb(0, 0, 0.5);
    mitTagesdatum("2027-01-15", () => {
      const fl0 = fachkraftLage(mLeer, "2027-01-15", "F");
      expect(Object.is(fl0.noetig, 0)).toBe(true);
      expect(fl0.erfuellt).toBe(true);
    });
  });

  it("prüft BP 1/3/5 PeBeM (§ 113c SGB XI) & § 43b-Ausschluss über 2026-12-31 → 2027-01-01", () => {
    const fassung = {
      version: "113c-2026-test",
      gueltigVon: "2026-01-01",
      gueltigBis: "2026-12-31",
      bundesland: "NW",
      quelle: "SGB XI",
      fundstelle: "§ 113c Abs. 1 SGB XI",
      quellenUrl: "https://www.gesetze-im-internet.de/sgb_11/__113c.html",
      stand: "2026-11-01",
      pruefstatus: "geprueft",
      geprueftAm: "2026-11-15",
      mappingNiveaus: {},
      anhaltswerte: { pg1: 0.1 },
      fachkraftAnteilZiel: 0.56,
    };
    const einheit = {
      versorgungsform: "vollstationaer",
      fachkraefte: 14,
      pflegekraefte: 25,
      bewohnerNachPflegegrad: { pg1: 5, pg2: 5, pg3: 5, pg4: 5, pg5: 5 },
    };
    // Am 2026-12-31 noch gültig & 14/25 = 56 % exakt erreicht
    const am31 = bewertePebemEinheit(einheit, { fassung, heute: "2026-12-31" });
    expect(am31.zustand).toBe("bewertet");
    expect(am31.kennzahlen.zielErreicht).toBe(true);
    expect(am31.sperrt).toBe(false);
    // Am 2027-01-01 ist die Fassung abgelaufen (fail-closed: zielErreicht null, zustand "abgelaufen")
    const am01 = bewertePebemEinheit(einheit, { fassung, heute: "2027-01-01" });
    expect(am01.zustand).toBe("abgelaufen");
    expect(am01.kennzahlen.zielErreicht).toBeNull();

    // Ambulante Pflege (BP 5): strikte Trennung von § 113c SGB XI
    const amb = bewertePebemEinheit({ ...einheit, versorgungsform: "ambulant" }, { fassung, heute: "2026-12-31" });
    expect(amb.zustand).toBe("nicht_anwendbar");

    // § 43b SGB XI Betreuungskraft zählt nie als Pflege- oder Fachkraft
    const mPq = {
      qualifikationen: [
        { id: "q1", name: "Pflegefachkraft", fachkraft: true },
        { id: "q2", name: "Betreuungskraft § 43b", fachkraft: false, grundlage: "§ 43b SGB XI" },
      ],
      pflegeNiveaus: [
        { id: "n1", name: "Fachkraft", gruppe: "fachkraft", qualifikationen: ["q1"] },
        { id: "n2", name: "Betreuung", gruppe: "betreuung", qualifikationen: ["q2"] },
      ],
    };
    const pv = pflegeVerteilung(mPq, [
      { id: "p1", qualifikationen: ["q1"] },
      { id: "p2", qualifikationen: ["q2"] },
    ], { qualGueltig: () => true, heute: "2027-01-01" });
    expect(pv).toMatchObject({ fachkraefte: 1, pflegekraefte: 1, betreuung: 1 });
  });

  it("Regression: § 34a-Ablauf über 2026-12-31 → 2027-01-01 (inkl. Zuverlässigkeit-Status mit ablauf & ungültiger Daten fail-closed)", () => {
    const sich = BRANCHEN.find((b) => b.id === "sicherheit");
    const m = {
      id: "m-s34a",
      branche: "sicherheit",
      pakete: ["sicherheit", "werk_objektschutz"],
      bundesland: "NW",
      einheiten: [{ id: "e1", name: "Objekt 1" }],
      qualifikationen: sich.qualifikationen.map((q) => ({ ...q })),
      dienstarten: [{ id: "W", name: "Wachdienst", start: "06:00", ende: "14:00", pause: 30, s34a: "bewachung" }],
      einstellungen: {
        ruhezeit: 11,
        s34a: { aktiv: true, seit: "2026-01-01" },
        branchenmodule: { revierkontrolle: { an: true, mitbestimmung: { grundlage: "BV 1", bestaetigtAm: "2026-01-01T00:00:00Z" } } },
      },
      reviere: [{
        id: "r1",
        bezeichnung: "Nord",
        sollbesetzung: 1,
        qualifikationen: [sich.qualifikationen.find((q) => q.s34a === "zuverlaessigkeit").id],
        kontrollintervallMinuten: 60,
        kontrollpunkte: [],
      }],
      revierPlan: { "p1|2026-12-31": "r1", "p1|2027-01-01": "r1" },
    };
    const qZuv = m.qualifikationen.find((q) => q.s34a === "zuverlaessigkeit");
    const qUnt = m.qualifikationen.find((q) => q.s34a === "unterrichtung");

    // 1. Zuverlässigkeit (nurStatus: true, gueltigMonate: 60) MIT explizitem Ablauf 2026-12-31
    const pBefristet = {
      id: "p1", vorname: "A", nachname: "Wach", eintritt: "2020-01-01",
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
      qualifikationen: [qZuv.id, qUnt.id],
      qualNachweise: [
        { qualId: qZuv.id, vorhanden: true, ablauf: "2026-12-31" },
        { qualId: qUnt.id, vorhanden: true, ablauf: null },
      ],
    };
    expect(nachweisStand(m, pBefristet, qZuv.id, "2026-12-31")).toMatchObject({ stand: "laeuft_ab", tage: 0, nurStatus: true });
    expect(qualGueltig(m, pBefristet, qZuv.id, "2026-12-31")).toBe(true);
    expect(s34aFehlt(m, pBefristet, m.dienstarten[0], (qid) => qualGueltig(m, pBefristet, qid, "2026-12-31"))).toBeNull();

    // Genau am Jahreswechsel 2027-01-01 abgelaufen -> sperrt Einteilung & meldet BP-7-Revierkontrolle!
    expect(nachweisStand(m, pBefristet, qZuv.id, "2027-01-01")).toMatchObject({ stand: "abgelaufen", tage: -1, nurStatus: true });
    expect(qualGueltig(m, pBefristet, qZuv.id, "2027-01-01")).toBe(false);
    expect(s34aFehlt(m, pBefristet, m.dienstarten[0], (qid) => qualGueltig(m, pBefristet, qid, "2027-01-01"))).not.toBeNull();

    const bef31 = einteilungsBefunde(m, pBefristet, m.dienstarten[0], "2026-12-31", {
      dienstAm: () => null, alleinOhnePartner: () => false, heute: "2026-12-31",
    });
    const bef01 = einteilungsBefunde(m, pBefristet, m.dienstarten[0], "2027-01-01", {
      dienstAm: () => null, alleinOhnePartner: () => false, heute: "2027-01-01",
    });
    expect(bef31.some((b) => b.regel === S34A_REGEL)).toBe(false);
    expect(bef01.some((b) => b.regel === S34A_REGEL && b.stufe === "recht")).toBe(true);

    // BP 7 Revierkontrolle (ohne übergebenes qualGueltig -> lokaler Fallback) über 2026-12-31 → 2027-01-01
    const mRev = { ...m, personen: [pBefristet] };
    expect(revierkontrolleBefunde(mRev, "2026-12-31").filter((b) => b.regelId === "REVIER-QUAL-01")).toEqual([]);
    expect(revierkontrolleBefunde(mRev, "2027-01-01").filter((b) => b.regelId === "REVIER-QUAL-01")).toHaveLength(1);

    // 2. Rückwärtskompatibilität: nurStatus: true OHNE ablauf (ablauf: null) bleibt gültig
    const pOhneAblauf = {
      ...pBefristet,
      qualNachweise: [
        { qualId: qZuv.id, vorhanden: true, ablauf: null },
        { qualId: qUnt.id, vorhanden: true, ablauf: null },
      ],
    };
    expect(nachweisStand(m, pOhneAblauf, qZuv.id, "2027-01-01")).toMatchObject({ stand: "gueltig", ablauf: null, unbefristet: true, nurStatus: true });
    expect(qualGueltig(m, pOhneAblauf, qZuv.id, "2027-01-01")).toBe(true);

    // 3. Fail-closed bei ungültigen / nicht existierenden Ablaufdaten (kein NaN, kein stilles Rollen 2026-12-32 -> 2027-01-01)
    const mFrist = {
      qualifikationen: [{ id: "qf", name: "Befristete § 34a-Schulung", s34a: "unterrichtung", gueltigMonate: 12 }],
    };
    for (const schlecht of ["invalid", "2027-02-29", "2026-12-32", "2026-13-01", "2026-1-1"]) {
      const pBad = { id: "pb", qualifikationen: ["qf"], qualNachweise: [{ qualId: "qf", ablauf: schlecht }] };
      const st = nachweisStand(mFrist, pBad, "qf", "2027-01-01");
      expect(st.stand, schlecht).toBe("fehlt");
      expect(qualGueltig(mFrist, pBad, "qf", "2027-01-01"), schlecht).toBe(false);
    }

    // 4. Berliner Mitternacht 2026-12-31T22:59:59Z -> 2026-12-31 vs. 2026-12-31T23:00:00Z -> 2027-01-01
    expect(betriebstag("2026-12-31T22:59:59.999Z")).toBe("2026-12-31");
    expect(betriebstag("2026-12-31T23:00:00.000Z")).toBe("2027-01-01");
    expect(qualGueltig(m, pBefristet, qZuv.id, betriebstag("2026-12-31T22:59:59.999Z"))).toBe(true);
    expect(qualGueltig(m, pBefristet, qZuv.id, betriebstag("2026-12-31T23:00:00.000Z"))).toBe(false);
  });
});
