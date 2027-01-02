/* ==========================================================================
   HL-05 EDGE-CASE-REGRESSIONSTESTSUITE
   Zeiterfassung, Monatsabschluss, Lohnabrechnung/Zuschläge und § 7 Abs. 8 ArbZG
   (Kalendermonate vs. 52/24 Wochen, Schaltjahre, Monats-/Jahreswechsel, DST).
   Rein fachliche Verhaltenstests — keine Quelltext-Regex-Tests.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  bereitschaftRuheBefunde,
  bereitschaftTagesMinuten,
  bereitschaftMonatsMinuten,
  bereitschaftWochenBefunde,
  wochenSchluessel,
} from "../server/lib/modul-bereitschaftsdienst.mjs";
import {
  regelHinweise,
  pauseZuLang,
} from "../server/lib/zeitregeln.mjs";
import {
  selbstauskunftPruefen,
  stempelZiel,
  offenSeitMinuten,
  startZuordenbar,
} from "../server/lib/zeiterfassung.mjs";
import {
  nachtAnteilAm,
  tagesanteile,
  zuschlagTagAddieren,
  istBeginnTag,
  istEinfrieren,
  datevAusFreeze,
} from "../server/lib/isteinfrieren.mjs";
import { abschliessen, wiederoeffnen, UNGUELTIGER_MONAT } from "../server/lib/monatsabschluss.mjs";
import { betriebstag, kalendertagEcht } from "../server/lib/betriebszeit.mjs";
import { zeitraumMonat } from "../server/lib/istdaten.mjs";
import { monatsende } from "../server/lib/stundenkonto-beginn.mjs";
import { geraeumtVor, jahresAnfang, regelAnwenden } from "../server/lib/stundenkonto-uebertrag.mjs";
import { anrechnungsfaktor, gewertet } from "../server/lib/lohnrechnung.mjs";
import { arbeitszeitAnteil } from "../server/lib/zuschlagsbasis.mjs";
import { planungsreife } from "../server/lib/engine/planungsreife.mjs";
import { nachtAnteil } from "../server/lib/schutzpruefung.mjs";

const GRUNDLAGE_48 = { art: "tarifvertrag", bezeichnung: "TV-Test § 7 Abs. 8", fundstelle: "§ 7 Abs. 8 S. 1 ArbZG", gueltigVon: "2020-01-01" };
const STUFE_B = { id: "st1", name: "Bereitschaft", art: "bereitschaft", faktor: 0.5, quelle: "TV-Test" };

function klinikBereitschaft({
  hoechst = 48,
  ausgleichsWochen = 1,
  ausgleichsKalendermonate = 0,
  ruhezeitNachEinsatzStunden = 0,
  bereitschaft = {},
} = {}) {
  return {
    pakete: ["klinik"],
    einstellungen: {
      branchenmodule: {
        bereitschaftsdienst: {
          an: true,
          parameter: {
            hoechstArbeitszeitStunden: hoechst,
            ausgleichsWochen,
            ausgleichsKalendermonate,
            ruhezeitNachEinsatzStunden,
          },
          grundlagen: {
            hoechstArbeitszeitStunden: { ...GRUNDLAGE_48 },
            ...(ausgleichsWochen > 1 ? { ausgleichsWochen: { ...GRUNDLAGE_48 } } : {}),
            ...(ausgleichsKalendermonate > 0 ? { ausgleichsKalendermonate: { ...GRUNDLAGE_48 } } : {}),
          },
        },
      },
    },
    bereitschaftStufen: [STUFE_B],
    bereitschaft,
  };
}

describe("HL-05 / 1. § 7 Abs. 8 ArbZG: Kalendermonate vs. 52/24 Wochen, Schaltjahre, Jahreswechsel", () => {
  it("12 Kalendermonate über Jahreswechsel (2026-02-01..2027-01-31 = 365 Tage vs. 52 Wochen = 364 Tage)", () => {
    const m = klinikBereitschaft({
      ausgleichsKalendermonate: 12,
      bereitschaft: { "a1|2027-01-15": { stufe: "st1", beginn: "00:00", ende: "01:00", inanspruchnahmen: [] } },
    });
    // 48 * 60 * 365 / 7 = 150171.428... min (52 Wochen = 149760 min)
    expect(bereitschaftWochenBefunde(m, {
      personId: "a1", von: "2027-01-01", bis: "2027-01-31",
      regulaerTagMinuten: (_pid, tag) => (tag === "2026-02-01" ? 150171 - 60 : 0),
    })).toEqual([]);

    const verletzt = bereitschaftWochenBefunde(m, {
      personId: "a1", von: "2027-01-01", bis: "2027-01-31",
      regulaerTagMinuten: (_pid, tag) => (tag === "2026-02-01" ? 150172 - 60 : 0),
    });
    expect(verletzt).toHaveLength(1);
    expect(verletzt[0]).toMatchObject({
      monat: "2027-01",
      vonTag: "2026-02-01",
      bisTag: "2027-01-31",
      tage: 365,
      ausgleichsKalendermonate: 12,
      zustand: "verletzt",
    });
  });

  it("12 Kalendermonate im Schaltjahr 2024 (2023-03-01..2024-02-29 und 2024-01-01..2024-12-31 = 366 Tage)", () => {
    for (const [ym, von, bis, vonTag] of [
      ["2024-02", "2024-02-01", "2024-02-29", "2023-03-01"],
      ["2024-12", "2024-12-01", "2024-12-31", "2024-01-01"],
    ]) {
      const m = klinikBereitschaft({
        ausgleichsKalendermonate: 12,
        bereitschaft: { [`a1|${bis}`]: { stufe: "st1", beginn: "00:00", ende: "01:00", inanspruchnahmen: [] } },
      });
      // 48 * 60 * 366 / 7 = 150582.857... min
      expect(bereitschaftWochenBefunde(m, {
        personId: "a1", von, bis,
        regulaerTagMinuten: (_pid, tag) => (tag === vonTag ? 150582 - 60 : 0),
      }), `${ym} ok`).toEqual([]);

      const v = bereitschaftWochenBefunde(m, {
        personId: "a1", von, bis,
        regulaerTagMinuten: (_pid, tag) => (tag === vonTag ? 150583 - 60 : 0),
      });
      expect(v, `${ym} verletzt`).toHaveLength(1);
      expect(v[0]).toMatchObject({ monat: ym, vonTag, bisTag: bis, tage: 366, zustand: "verletzt" });
    }
  });

  it("6 Kalendermonate (181/182/184 Tage) vs. 1 Kalendermonat (28/29/30/31 Tage)", () => {
    for (const [monate, ym, vonTag, tage] of [
      [6, "2026-06", "2026-01-01", 181],
      [6, "2028-06", "2028-01-01", 182],
      [6, "2026-12", "2026-07-01", 184],
      [1, "2026-02", "2026-02-01", 28],
      [1, "2028-02", "2028-02-01", 29],
      [1, "2026-04", "2026-04-01", 30],
      [1, "2026-03", "2026-03-01", 31],
    ]) {
      const { von, bis } = zeitraumMonat(ym);
      const limitMin = Math.floor((48 * 60 * tage) / 7);
      const m = klinikBereitschaft({
        ausgleichsKalendermonate: monate,
        bereitschaft: { [`a1|${bis}`]: { stufe: "st1", beginn: "00:00", ende: "01:00", inanspruchnahmen: [] } },
      });
      expect(bereitschaftWochenBefunde(m, {
        personId: "a1", von, bis,
        regulaerTagMinuten: (_pid, tag) => (tag === vonTag ? limitMin - 60 : 0),
      }), `${monate}M ${ym} ok`).toEqual([]);
      const v = bereitschaftWochenBefunde(m, {
        personId: "a1", von, bis,
        regulaerTagMinuten: (_pid, tag) => (tag === vonTag ? limitMin + 1 - 60 : 0),
      });
      expect(v, `${monate}M ${ym} verletzt`).toHaveLength(1);
      expect(v[0]).toMatchObject({ monat: ym, vonTag, bisTag: bis, tage, ausgleichsKalendermonate: monate });
    }
  });

  it("Doppelkonfiguration (Kalendermonate > 0 UND Wochen > 1) fällt fail-closed auf Einzelwoche zurück", () => {
    const m = klinikBereitschaft({
      ausgleichsKalendermonate: 12,
      ausgleichsWochen: 24,
      bereitschaft: { "a1|2026-12-31": { stufe: "st1", beginn: "00:00", ende: "10:00", inanspruchnahmen: [] } },
    });
    const bef = bereitschaftWochenBefunde(m, {
      personId: "a1", von: "2026-12-28", bis: "2027-01-03",
      regulaerMinuten: () => 40 * 60,
    });
    expect(bef.some((x) => x.ausgleichsOffen === true && x.zustand === "offen")).toBe(true);
    expect(bef.some((x) => x.zustand === "verletzt" && !x.ausgleichsKalendermonate && !x.ausgleichsWochen)).toBe(true);
  });

  it("Bereitschaft über Monats-/Jahreswechsel und Schalttag wird taggenau aufgeteilt; ISO-Wochenschlüssel bleibt stabil", () => {
    const m = klinikBereitschaft({
      bereitschaft: {
        "p1|2026-12-31": { stufe: "st1", beginn: "20:00", ende: "06:00", inanspruchnahmen: [] },
        "p1|2028-02-28": { stufe: "st1", beginn: "22:00", ende: "06:00", inanspruchnahmen: [] },
        "p1|2028-02-29": { stufe: "st1", beginn: "22:00", ende: "06:00", inanspruchnahmen: [] },
      },
    });
    expect(bereitschaftMonatsMinuten(m, "p1", "2026-12")).toEqual({ minuten: 240, ungeklaert: 0, dienste: 1 });
    expect(bereitschaftMonatsMinuten(m, "p1", "2027-01")).toEqual({ minuten: 360, ungeklaert: 0, dienste: 1 });
    expect(bereitschaftMonatsMinuten(m, "p1", "2028-02")).toEqual({ minuten: 600, ungeklaert: 0, dienste: 2 });
    expect(bereitschaftMonatsMinuten(m, "p1", "2028-03")).toEqual({ minuten: 360, ungeklaert: 0, dienste: 1 });

    expect(wochenSchluessel("2026-12-31")).toBe("2026-12-28");
    expect(wochenSchluessel("2027-01-01")).toBe("2026-12-28");
    expect(wochenSchluessel("2027-01-03")).toBe("2026-12-28");
    expect(wochenSchluessel("2027-01-04")).toBe("2027-01-04");
  });
});

describe("HL-05 / 2. Bereitschaftsdienst & Ruhezeit bei Sommer-/Winterzeit (DST)", () => {
  it("Regression: bereitschaftRuheBefunde rechnet Frühjahr-DST (2026-03-29) mit realen 10 h statt Wanduhr 11 h", () => {
    const m = klinikBereitschaft({
      ruhezeitNachEinsatzStunden: 11,
      bereitschaft: {
        "p1|2026-03-28": { stufe: "st1", beginn: "20:00", ende: "06:00", inanspruchnahmen: [{ von: "00:00", bis: "01:30" }] },
      },
    });
    const zuKurz = bereitschaftRuheBefunde(m, {
      personId: "p1", von: "2026-03-28", bis: "2026-03-30",
      dienstStart: (t) => (t === "2026-03-29" ? "12:30" : null),
    });
    expect(zuKurz).toHaveLength(1);
    expect(zuKurz[0].tag).toBe("2026-03-29");
    expect(zuKurz[0].text).toContain("Nur 10 Stunden");

    const genug = bereitschaftRuheBefunde(m, {
      personId: "p1", von: "2026-03-28", bis: "2026-03-30",
      dienstStart: (t) => (t === "2026-03-29" ? "13:30" : null),
    });
    expect(genug).toEqual([]);
  });

  it("Regression: bereitschaftRuheBefunde rechnet Herbst-DST (2026-10-25) mit realen 11 h statt Wanduhr 10 h", () => {
    const m = klinikBereitschaft({
      ruhezeitNachEinsatzStunden: 11,
      bereitschaft: {
        "p1|2026-10-24": { stufe: "st1", beginn: "20:00", ende: "06:00", inanspruchnahmen: [{ von: "00:00", bis: "01:30" }] },
      },
    });
    const genug = bereitschaftRuheBefunde(m, {
      personId: "p1", von: "2026-10-24", bis: "2026-10-26",
      dienstStart: (t) => (t === "2026-10-25" ? "11:30" : null),
    });
    expect(genug).toEqual([]);

    const zuKurz = bereitschaftRuheBefunde(m, {
      personId: "p1", von: "2026-10-24", bis: "2026-10-26",
      dienstStart: (t) => (t === "2026-10-25" ? "11:29" : null),
    });
    expect(zuKurz).toHaveLength(1);
    expect(zuKurz[0].tag).toBe("2026-10-25");

    const waehrend = bereitschaftRuheBefunde(m, {
      personId: "p1", von: "2026-10-24", bis: "2026-10-26",
      dienstStart: (t) => (t === "2026-10-25" ? "01:00" : null),
    });
    expect(waehrend).toHaveLength(1);
    expect(waehrend[0].text).toContain("während einer Inanspruchnahme");
  });

  it("bereitschaftTagesMinuten berücksichtigt DST in den Modi arbeitszeit und faktor", () => {
    const e = { beginn: "22:00", ende: "06:00", inanspruchnahmen: [] };
    expect(Object.fromEntries(bereitschaftTagesMinuten("2026-10-24", e, STUFE_B, "arbeitszeit")))
      .toEqual({ "2026-10-24": 120, "2026-10-25": 420 });
    expect(Object.fromEntries(bereitschaftTagesMinuten("2026-03-28", e, STUFE_B, "arbeitszeit")))
      .toEqual({ "2026-03-28": 120, "2026-03-29": 300 });

    const eFaktor = { beginn: "22:00", ende: "06:00", inanspruchnahmen: [{ von: "01:00", bis: "04:00" }] };
    // Herbst 25.10.: Inanspruchnahme 01:00-04:00 = 240 min * 1 + übrige 00:00-01:00 (60) + 04:00-06:00 (120) = 180 * 0.5 = 90 -> 330 min
    expect(Object.fromEntries(bereitschaftTagesMinuten("2026-10-24", eFaktor, STUFE_B, "faktor")))
      .toEqual({ "2026-10-24": 60, "2026-10-25": 330 });
  });
});

describe("HL-05 / 3. Zeiterfassung, Pausen & Regelhinweise bei DST, Schaltjahr & Jahreswechsel", () => {
  it("Regression: regelHinweise für geteilten Dienst rechnet Anwesenheit und PAUSE_LANG mit DST", () => {
    const m = { personen: [{ id: "p1" }], erfassung: {}, einstellungen: { ruhezeit: 11 } };
    // Frühjahr 2026-03-28: 22:00-04:00 (real 5 h) + 04:30-05:30 (1 h) = 6,0 h real (Wanduhr 7,0 h); pause 200 > 50% von 360 min
    const springLang = regelHinweise(m, "p1", "2026-03-28", {
      start: "22:00", ende: "04:00", pause: 200, zweiterAbschnitt: { start: "04:30", ende: "05:30" },
    });
    expect(springLang.map((x) => x.code)).toContain("PAUSE_LANG");

    // Frühjahr: Pause = volle reale Anwesenheit (360 min) -> Sperre pauseZuLang, kein PAUSE_LANG
    expect(pauseZuLang("22:00", "04:00", 360, "2026-03-28", { start: "04:30", ende: "05:30" })).toBe(true);
    const springVoll = regelHinweise(m, "p1", "2026-03-28", {
      start: "22:00", ende: "04:00", pause: 360, zweiterAbschnitt: { start: "04:30", ende: "05:30" },
    });
    expect(springVoll.map((x) => x.code)).not.toContain("PAUSE_LANG");

    // Herbst 2026-10-24: 22:00-04:00 (real 7 h) + 04:30-05:30 (1 h) = 8,0 h real (Wanduhr 7,0 h); pause 220 <= 50% von 480 min
    const autumnOk = regelHinweise(m, "p1", "2026-10-24", {
      start: "22:00", ende: "04:00", pause: 220, zweiterAbschnitt: { start: "04:30", ende: "05:30" },
    });
    expect(autumnOk.map((x) => x.code)).not.toContain("PAUSE_LANG");

    // Herbst: kurze Lücke (<15 min) zählt nicht als Pause -> PAUSE nennt reale 8,2 h Anwesenheit (nicht Wanduhr 7,2 h)
    const autumnKurzLuecke = regelHinweise(m, "p1", "2026-10-24", {
      start: "22:00", ende: "04:00", pause: 0, zweiterAbschnitt: { start: "04:10", ende: "05:10" },
    });
    const pHinweis = autumnKurzLuecke.find((x) => x.code === "PAUSE");
    expect(pHinweis).toBeDefined();
    expect(pHinweis.text).toContain("8,2 h Anwesenheit");
  });

  it("selbstauskunftPruefen: lehnt 2026-02-29 ab, erlaubt 2028-02-29 und prüft Pausenlänge mit DST", () => {
    const m = {
      anker: "2026-01-01",
      einheiten: [{ id: "e1", bundesland: "NW" }],
      zyklus: { tage: ["N"] },
      dienstarten: [{ id: "N", name: "Nacht", start: "01:00", ende: "04:00", pause: 0, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
      personen: [{ id: "p1", vorname: "A", nachname: "B", eintritt: "2020-01-01", wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
    };
    const p = m.personen[0];
    expect(selbstauskunftPruefen(m, p, "2026-02-29", { start: null, ende: null, bestaetigt: true }, "2026-03-01").grund).toBe("Kein gültiges Datum.");
    expect(selbstauskunftPruefen(m, p, "2028-02-29", { start: null, ende: null, bestaetigt: true }, "2028-03-01").eintrag).toBeDefined();
    expect(selbstauskunftPruefen(m, p, "2026-03-29", { start: "01:00", ende: "04:00", bestaetigt: true, pause: 120 }, "2026-03-30").grund)
      .toContain("kürzer sein");
    expect(selbstauskunftPruefen(m, p, "2026-10-25", { start: "01:00", ende: "03:00", bestaetigt: true, pause: 120 }, "2026-10-26").eintrag)
      .toMatchObject({ pause: 120 });
  });

  it("20h-Stempelzuordnungsgrenze und Jahreswechsel um Mitternacht Europe/Berlin", () => {
    const startSpring = "2026-03-28T05:00:00Z";
    expect(offenSeitMinuten("2026-03-28", "06:00", new Date("2026-03-29T01:00:00Z"), startSpring)).toBe(1200);
    expect(startZuordenbar("2026-03-28", "06:00", new Date("2026-03-29T01:00:00Z"), startSpring)).toBe(true);
    expect(startZuordenbar("2026-03-28", "06:00", new Date("2026-03-29T01:01:00Z"), startSpring)).toBe(false);

    const startAutumn = "2026-10-24T04:00:00Z";
    expect(offenSeitMinuten("2026-10-24", "06:00", new Date("2026-10-25T00:00:00Z"), startAutumn)).toBe(1200);
    expect(startZuordenbar("2026-10-24", "06:00", new Date("2026-10-25T00:00:00Z"), startAutumn)).toBe(true);
    // Zweite 02:00 CET = 21h vergangen -> nicht mehr zuordenbar
    expect(offenSeitMinuten("2026-10-24", "06:00", new Date("2026-10-25T01:00:00Z"), startAutumn)).toBe(1260);
    expect(startZuordenbar("2026-10-24", "06:00", new Date("2026-10-25T01:00:00Z"), startAutumn)).toBe(false);

    expect(betriebstag("2026-12-31T22:59:00Z")).toBe("2026-12-31");
    expect(betriebstag("2026-12-31T23:00:00Z")).toBe("2027-01-01");
    const mNY = {
      anker: "2026-01-01",
      einheiten: [{ id: "e1", bundesland: "NW" }],
      zyklus: { tage: ["N"] },
      dienstarten: [{ id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 0, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
      personen: [{ id: "p1", vorname: "A", nachname: "B", eintritt: "2020-01-01", wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
      einstempeln: { "p1|2026-12-31": { start: "22:00", startAm: "2026-12-31T21:00:00Z" } },
    };
    expect(stempelZiel(mNY, mNY.personen[0], "ende", new Date("2027-01-01T05:00:00Z"))).toEqual({
      datum: "2026-12-31", markierungen: [], konfliktAm: null,
    });
  });
});

describe("HL-05 / 4. Lohnabrechnung & Zuschläge (DST, Jahreswechsel, Grenzfälle)", () => {
  it("Regression: nachtAnteilAm wendet DST nur an, wenn 02:00 im Nachtfenster [nachtVon, nachtBis) liegt", () => {
    const d = { start: "20:00", ende: "06:00" };
    const aussen = { nachtVon: "20:00", nachtBis: "01:00" };
    expect(nachtAnteilAm("2026-10-24", d, aussen)).toBe(5);
    expect(nachtAnteilAm("2026-03-28", d, aussen)).toBe(5);

    const endeAufSprung = { nachtVon: "22:00", nachtBis: "02:00" };
    expect(nachtAnteilAm("2026-10-24", { start: "22:00", ende: "06:00" }, endeAufSprung)).toBe(4);
    expect(nachtAnteilAm("2026-03-28", { start: "22:00", ende: "06:00" }, endeAufSprung)).toBe(4);

    const abSprung = { nachtVon: "02:00", nachtBis: "06:00" };
    expect(nachtAnteilAm("2026-10-24", { start: "22:00", ende: "06:00" }, abSprung)).toBe(5);
    expect(nachtAnteilAm("2026-03-28", { start: "22:00", ende: "06:00" }, abSprung)).toBe(3);
    expect(nachtAnteilAm("2026-06-15", { start: "22:00", ende: "06:00" }, abSprung)).toBe(4);

    const nachSprung = { nachtVon: "03:00", nachtBis: "06:00" };
    expect(nachtAnteilAm("2026-10-24", { start: "22:00", ende: "06:00" }, nachSprung)).toBe(3);
    expect(nachtAnteilAm("2026-03-28", { start: "22:00", ende: "06:00" }, nachSprung)).toBe(3);

    // Geteilter Dienst mit zweitem Abschnitt über 02:00 bei Fenster ohne 02:00 (20:00–00:30 = 4,5 h; 01:30–04:00 = 0 h)
    const geteilt = { start: "20:00", ende: "00:30", zweiterAbschnitt: { start: "01:30", ende: "04:00" } };
    expect(nachtAnteilAm("2026-10-24", geteilt, aussen)).toBe(4.5);
    expect(nachtAnteilAm("2026-03-28", geteilt, aussen)).toBe(4.5);

    // Standardfenster 23:00-06:00 unverändert
    expect(nachtAnteilAm("2026-10-24", { start: "22:00", ende: "06:00" }, {})).toBe(8);
    expect(nachtAnteilAm("2026-03-28", { start: "22:00", ende: "06:00" }, {})).toBe(6);
  });

  it("Regression: exakte Minuten-Überschneidung der doppelten/ausfallenden Stunde [02:00, 03:00) + nachtVon === nachtBis", () => {
    const schicht = { start: "22:00", ende: "06:00" };
    // Herbst-DST (2026-10-24/25): exakt anteilige Wiederholung ohne Doppelrundung
    expect(nachtAnteilAm("2026-10-24", schicht, { nachtVon: "02:00", nachtBis: "02:30" })).toBe(1);
    expect(nachtAnteilAm("2026-10-24", schicht, { nachtVon: "02:00", nachtBis: "02:01" })).toBe(0.03);
    expect(nachtAnteilAm("2026-10-24", schicht, { nachtVon: "01:00", nachtBis: "02:30" })).toBe(2);
    expect(nachtAnteilAm("2026-10-24", schicht, { nachtVon: "22:00", nachtBis: "06:00" })).toBe(9);
    // Frühjahr-DST (2026-03-28/29): exakt anteiliger Wegfall
    expect(nachtAnteilAm("2026-03-28", schicht, { nachtVon: "02:00", nachtBis: "02:30" })).toBe(0);
    expect(nachtAnteilAm("2026-03-28", schicht, { nachtVon: "02:00", nachtBis: "02:01" })).toBe(0);
    expect(nachtAnteilAm("2026-03-28", schicht, { nachtVon: "01:00", nachtBis: "02:30" })).toBe(1);
    expect(nachtAnteilAm("2026-03-28", schicht, { nachtVon: "22:00", nachtBis: "06:00" })).toBe(7);

    // Schichtende innerhalb von (02:00, 03:00)
    expect(nachtAnteilAm("2026-10-24", { start: "22:00", ende: "02:15" }, { nachtVon: "02:30", nachtBis: "06:00" })).toBe(0.5);
    expect(nachtAnteilAm("2026-10-24", { start: "22:00", ende: "02:30" }, { nachtVon: "02:00", nachtBis: "02:30" })).toBe(1);
    expect(nachtAnteilAm("2026-03-28", { start: "22:00", ende: "02:30" }, { nachtVon: "01:00", nachtBis: "03:00" })).toBe(1);

    // nachtVon === nachtBis: konsistent 0 h in der Rechnung und kritische Lücke in planungsreife
    expect(nachtAnteil(schicht, { nachtVon: "22:00", nachtBis: "22:00" })).toBe(0);
    expect(nachtAnteilAm("2026-10-24", schicht, { nachtVon: "22:00", nachtBis: "22:00" })).toBe(0);
    expect(nachtAnteilAm("2026-03-28", schicht, { nachtVon: "22:00", nachtBis: "22:00" })).toBe(0);

    const basisPlan = {
      personen: [{ id: "p1", vorname: "A", nachname: "B", eintritt: "2020-01-01", wochenstunden: 40, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
      einheiten: [{ id: "e1", bundesland: "NW" }],
      dienstarten: [{ id: "T", name: "Tag", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
      abwesenheiten: [],
      einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4, nachtVon: "22:00", nachtBis: "22:00" },
    };
    const reifeGleich = planungsreife(basisPlan, { von: "2026-12-01", bis: "2026-12-31" });
    expect(reifeGleich.luecken.some((l) => l.text.includes("Nachtfenster") && l.text.includes("gleich"))).toBe(true);

    const reifeDefaultKollision = planungsreife(
      { ...basisPlan, einstellungen: { ...basisPlan.einstellungen, nachtVon: "06:00", nachtBis: undefined } },
      { von: "2026-12-01", bis: "2026-12-31" },
    );
    expect(reifeDefaultKollision.luecken.some((l) => l.text.includes("Nachtfenster") && l.text.includes("gleich"))).toBe(true);
  });

  it("tagesanteile (24h-Dienste über DST, Silvester), zuschlagTagAddieren (geteilt über Herbst-DST) und istBeginnTag", () => {
    expect(tagesanteile("2026-10-24", { start: "06:00", ende: "06:00" }, 5))
      .toEqual([{ datum: "2026-10-24", minuten: 1080 }, { datum: "2026-10-25", minuten: 420 }]);
    expect(tagesanteile("2026-03-28", { start: "06:00", ende: "06:00" }, 5))
      .toEqual([{ datum: "2026-03-28", minuten: 1080 }, { datum: "2026-03-29", minuten: 300 }]);
    expect(tagesanteile("2026-12-31", { start: "22:00", ende: "06:00" }, 5))
      .toEqual([{ datum: "2026-12-31", minuten: 120 }, { datum: "2027-01-01", minuten: 360 }]);

    const m = { bundesland: "NW", einheiten: [{ id: "e1", bundesland: "NW" }], einstellungen: {} };
    const p = { id: "p1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] };
    const z = { nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 };
    zuschlagTagAddieren(m, p, "2026-10-24", {
      start: "22:00", ende: "01:00", pause: 0, zweiterAbschnitt: { start: "01:30", ende: "05:00" },
    }, z, 5);
    expect(z).toEqual({ nacht: 6.5, sonntag: 5.5, feiertag: 0, samstag: 2 });

    expect(istBeginnTag("2026-12-31", { start: "23:45" }, { start: "00:15" })).toBe("2027-01-01");
    expect(istBeginnTag("2027-01-01", { start: "00:15" }, { start: "23:45" })).toBe("2026-12-31");

    expect(anrechnungsfaktor({ form: "bereitschaft", faktor: 0, einsatzAnteil: 0.5 })).toBe(0);
    expect(gewertet({ form: "ruf", faktor: 0.125 }, 8)).toBe(1);
    expect(arbeitszeitAnteil(0, 30)).toBe(1);
    expect(arbeitszeitAnteil(60, 90)).toBe(0);
  });
});

describe("HL-05 / 5. Monatsabschluss, Kalender & Jahresübertrag 2026 -> 2027", () => {
  it("Schaltjahre, Jahrhundertregeln und geraeumtVor auf dem Schalttag", () => {
    expect(kalendertagEcht("2000-02-29")).toBe(true);
    expect(kalendertagEcht("2024-02-29")).toBe(true);
    expect(kalendertagEcht("2026-02-29")).toBe(false);
    expect(kalendertagEcht("2028-02-29")).toBe(true);
    expect(kalendertagEcht("2100-02-29")).toBe(false);
    expect(kalendertagEcht("2400-02-29")).toBe(true);

    expect(zeitraumMonat("2028-02").bis).toBe("2028-02-29");
    expect(monatsende("2028-02")).toBe("2028-02-29");
    expect(monatsende("2100-02")).toBe("2100-02-28");

    expect(geraeumtVor({ aufbewahrung: { zuletztGeraeumt: "2028-02-29", plandatenMonate: 24 } })).toBe("2026-02-28");
    expect(geraeumtVor({ aufbewahrung: { zuletztGeraeumt: "2028-02-29", plandatenMonate: 48 } })).toBe("2024-02-29");
    expect(geraeumtVor({ aufbewahrung: { zuletztGeraeumt: "2026-03-31", plandatenMonate: 25 } })).toBe("2024-02-29");
  });

  it("Monatsabschluss lehnt ungültige Monate/Jahre ab und sperrt Wiederöffnen außerhalb 2000–2999", () => {
    const wer = { personId: "l1", name: "Leitung", rolle: "leitung" };
    const jetzt = new Date("2027-01-10T09:00:00Z");
    expect(abschliessen({}, { monat: "2026-13" }, wer, jetzt, "k1").status).toBe(422);
    expect(abschliessen({}, { monat: "1999-12" }, wer, jetzt, "k2")).toMatchObject({ status: 422, code: UNGUELTIGER_MONAT });
    expect(abschliessen({}, { monat: "3000-01" }, wer, jetzt, "k3")).toMatchObject({ status: 422, code: UNGUELTIGER_MONAT });
    expect(wiederoeffnen(
      { monatsabschluss: { "1999-12": { abgeschlossen: true } } },
      { monat: "1999-12", grund: "Prüfung Altmonat außerhalb Bereich" },
      wer, jetzt, "k4",
    )).toMatchObject({ status: 409, code: UNGUELTIGER_MONAT });
  });

  it("Jahresübertrag 2026 -> 2027 (voll, grenzen, neustart) und eingefrorener Jahreswechsel im Abschluss", () => {
    const mBasis = {
      anker: "2026-01-01",
      bundesland: "NW",
      einheiten: [{ id: "e1", bundesland: "NW" }],
      zyklus: { tage: ["T"] },
      dienstarten: [{ id: "T", name: "Tag", start: "08:00", ende: "16:30", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
      personen: [{
        id: "p1", personalnummer: "1001", vorname: "Eva", nachname: "Test",
        eintritt: "2026-01-01", wochenstunden: 40, stundenuebertrag: 10,
        zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }],
      }],
      einstellungen: {
        kontobeginn: "2026-12-01",
        stundenkontoUebertrag: { 2027: { art: "grenzen", plus: 20, minus: 10 } },
      },
    };
    const wer = { personId: "l1", name: "Leitung", rolle: "leitung" };
    const rDez = abschliessen(mBasis, { monat: "2026-12", trotzPrueffaellen: true }, wer, new Date("2027-01-05T09:00:00Z"), "hl05-dez", "2027-01-05");
    expect("status" in rDez).toBe(false);
    const mNachDez = rDez.mandant;

    const rJan = abschliessen(mNachDez, { monat: "2027-01", trotzPrueffaellen: true }, wer, new Date("2027-02-05T09:00:00Z"), "hl05-jan", "2027-02-05");
    expect("status" in rJan).toBe(false);
    const mNachJan = rJan.mandant;

    const janMonat = mNachJan.istEingefroren["p1|2027-01"];
    expect(janMonat.uj).toBeDefined();
    expect(janMonat.uj.r).toBe("grenzen +20/-10");
    expect(janMonat.ue).toBeLessThanOrEqual(20);
    expect(janMonat.ue).toBeGreaterThanOrEqual(-10);
    expect(mNachJan.istEingefroren["*|2027-01"].vs).toHaveProperty("2026-12");

    // Rückwirkende Änderung des Stundenübertrags ändert eingefrorene DATEV-Zeilen nicht
    const mMutiert = {
      ...mNachJan,
      personen: [{ ...mNachJan.personen[0], stundenuebertrag: 999 }],
    };
    expect(datevAusFreeze(mMutiert, "2027-01")).toEqual(datevAusFreeze(mNachJan, "2027-01"));

    // regelAnwenden & jahresAnfang direkt
    expect(regelAnwenden(35.4, { art: "grenzen", plus: 20, minus: 10 })).toEqual({ anfang: 20, nichtUebertragen: 15.4 });
    expect(regelAnwenden(-18.2, { art: "grenzen", plus: 20, minus: 10 })).toEqual({ anfang: -10, nichtUebertragen: -8.2 });
    expect(regelAnwenden(12.5, { art: "neustart", plus: null, minus: null })).toEqual({ anfang: 0, nichtUebertragen: 12.5 });
    expect(jahresAnfang(mBasis, mBasis.personen[0], 2027, () => 25)).toMatchObject({
      art: "uebertrag", anfang: 20, vorjahr: 25, nichtUebertragen: 5,
    });
    expect(jahresAnfang(mBasis, mBasis.personen[0], 2027, () => null)).toBeNull();
    // Freeze des Dezembers enthält auch alle Tage inklusive 31.12.
    expect(istEinfrieren(mBasis, "2026-12")["p1|2026-12-31"]).toBeDefined();
  });
});
