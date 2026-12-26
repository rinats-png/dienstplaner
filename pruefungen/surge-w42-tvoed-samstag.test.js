/* ==========================================================================
   SURGE-W42 (W09-Bugfix) — TVöD-P / TVöD-K Samstagszuschlag 13–21 Uhr

   § 8 Abs. 1 Satz 2 Buchst. f TVöD (sowie TVöD-K): Der Samstagszuschlag (20 %)
   fällt ausschließlich für Samstagsarbeit im Zeitfenster 13:00 bis 21:00 Uhr
   an — nicht von 00:00 bis 24:00 Uhr.
   Rückwärtskompatibilität: Zuschlagsregeln ohne explizites Zeitfenster
   (von/bis) sowie Bestände ohne zuschlaege-Liste werten weiterhin den ganzen
   Samstag (00:00–24:00 Uhr). Am gesetzlichen Feiertag auf einem Samstag
   (z. B. 26.12.2026) hat der Feiertagszuschlag Vorrang (0 h Samstag).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { TARIFWERKE, tarifwerk, anwenden } from "../src/tarifwerke.js";
import {
  zuschlagTagAddieren,
  zuschlagTagNachGrundlage,
  zuschlagHerkunftLeer,
  istEinfrieren,
  datevAusFreeze,
  IST_EINGEFROREN,
} from "../server/lib/isteinfrieren.mjs";
import { RECHEN_STAND } from "../server/lib/lohnrechnung.mjs";
import { zuschlagStunden, zuschlagWert } from "../src/lib/fachlogik.js";

const HEUTE = "2026-12-01";
const SA = "2026-12-05"; // regulärer Samstag im Dezember 2026
const FR = "2026-12-04"; // Freitag vor SA
const SA_FEIERTAG = "2026-12-26"; // 2. Weihnachtsfeiertag 2026 (bundesweit Feiertag + Samstag)

const leer = () => ({ nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 });
const dienst = (start, ende, pause = 0, zweiterAbschnitt = undefined) => ({
  id: `D-${start}-${ende}`,
  name: `Dienst ${start}–${ende}`,
  kurz: "D",
  start,
  ende,
  pause,
  faktor: 1,
  form: "regel",
  ...(zweiterAbschnitt ? { zweiterAbschnitt } : {}),
});

function tvoedMandant(vorlageId = "tvoed-p", extra = {}) {
  const basis = {
    id: "m-w42",
    name: "Klinikum Musterstadt (erfunden)",
    branche: vorlageId === "tvoed-k" ? "klinik" : "pflege",
    bundesland: "HE",
    standorte: [{ id: "st1", name: "Haus 1", bundesland: "HE" }],
    einheiten: [{ id: "e1", name: "Station 1", standortId: "st1" }],
    anker: "2026-01-05",
    zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
    dienstarten: [],
    personen: [
      {
        id: "p1",
        personalnummer: "P-101",
        vorname: "Mara",
        nachname: "Muster",
        rolle: "mitarbeiter",
        eintritt: "2024-01-01",
        bereich: "e1",
        zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }],
        imSchichtdienst: false,
        wochenstunden: 38.5,
        stundenuebertrag: 0,
      },
    ],
    abweichungen: {},
    abwesenheiten: [],
    erfassung: {},
    einstempeln: {},
    monatsabschluss: {},
    einstellungen: {
      wochenstunden: 40,
      urlaubsanspruch: 24,
      ruhezeit: 11,
      maxTagesstunden: 10,
      ausgleichWochen: 24,
      pausen: { ab6h: 30, ab9h: 45 },
      nachtVon: "23:00",
      nachtBis: "06:00",
    },
    zuschlaege: [],
  };
  return { ...anwenden(basis, vorlageId, HEUTE).mandant, ...extra };
}

function rechneTag(m, datum, da, stand = RECHEN_STAND, zb = null) {
  const r = leer();
  zuschlagTagAddieren(m, m.personen ? m.personen[0] : null, datum, da, r, stand, zb);
  return r;
}

describe("SURGE-W42: Tarifvorlagen TVöD-P und TVöD-K tragen Samstagsfenster 13:00–21:00", () => {
  it("hinterlegt von: '13:00', bis: '21:00' bei TVöD-P und TVöD-K; übrige Vorlagen bleiben ohne Samstagsregel", () => {
    for (const id of ["tvoed-p", "tvoed-k"]) {
      const vorlage = tarifwerk(id);
      const sa = vorlage.zuschlaege.find((z) => z.art === "samstag");
      expect(sa, id).toEqual({
        name: "Samstagsarbeit 13–21 Uhr",
        art: "samstag",
        prozent: 20,
        aktiv: true,
        von: "13:00",
        bis: "21:00",
      });
    }
    for (const t of TARIFWERKE.filter((x) => x.id !== "tvoed-p" && x.id !== "tvoed-k")) {
      expect(t.zuschlaege.find((z) => z.art === "samstag"), t.id).toBeUndefined();
    }
  });

  it("anwenden() übernimmt von/bis in den Betrieb und erkennt fehlendes Fenster bei Bestandsmandanten als Änderung", () => {
    const mNeu = tvoedMandant("tvoed-p");
    const sa = mNeu.zuschlaege.find((z) => z.art === "samstag");
    expect(sa).toMatchObject({ id: "z4", art: "samstag", prozent: 20, aktiv: true, von: "13:00", bis: "21:00" });

    // Idempotenz bei bereits aktuellem Stand
    expect(anwenden(mNeu, "tvoed-p", HEUTE).geaendert).toEqual([]);

    // Bestandsmandant vor SURGE-W42 (gleiche Anzahl aktiver Regeln, aber ohne von/bis) kann Vorlage erneut anwenden
    const altMandant = {
      ...mNeu,
      zuschlaege: mNeu.zuschlaege.map(({ von: _v, bis: _b, ...rest }) => rest),
    };
    const nachAnwenden = anwenden(altMandant, "tvoed-p", HEUTE);
    expect(nachAnwenden.geaendert.map((g) => g.feld)).toContain("zuschlaege");
    expect(nachAnwenden.mandant.zuschlaege.find((z) => z.art === "samstag")).toMatchObject({
      von: "13:00",
      bis: "21:00",
    });
  });
});

describe("SURGE-W42: Samstagsfenster 13–21 Uhr in zuschlagTagAddieren (TVöD-P & TVöD-K)", () => {
  it.each(["tvoed-p", "tvoed-k"])("%s: Frühdienst Sa 06:00–14:00 ⇒ genau 1 h Samstag (13:00–14:00)", (id) => {
    const m = tvoedMandant(id);
    expect(rechneTag(m, SA, dienst("06:00", "14:00"))).toEqual({
      nacht: 0,
      sonntag: 0,
      feiertag: 0,
      samstag: 1,
    });
  });

  it.each(["tvoed-p", "tvoed-k"])("%s: Dienst Sa 12:00–22:00 ⇒ 8 h Samstag (13:00–21:00) + 1 h Nacht (21:00–22:00)", (id) => {
    const m = tvoedMandant(id);
    expect(rechneTag(m, SA, dienst("12:00", "22:00"))).toEqual({
      nacht: 1,
      sonntag: 0,
      feiertag: 0,
      samstag: 8,
    });
  });

  it("Dienst Sa 06:00–12:00 (vor 13:00 Uhr) ⇒ 0 h Samstag", () => {
    const m = tvoedMandant("tvoed-p");
    expect(rechneTag(m, SA, dienst("06:00", "12:00"))).toEqual({
      nacht: 0,
      sonntag: 0,
      feiertag: 0,
      samstag: 0,
    });
    // Exakte Grenze 13:00 Uhr
    expect(rechneTag(m, SA, dienst("06:00", "13:00")).samstag).toBe(0);
    expect(rechneTag(m, SA, dienst("13:00", "21:00"))).toEqual({
      nacht: 0,
      sonntag: 0,
      feiertag: 0,
      samstag: 8,
    });
  });

  it("Abenddienst Sa 21:00–23:00 (ab 21:00 Uhr) ⇒ 0 h Samstag, 2 h Nacht", () => {
    const m = tvoedMandant("tvoed-p");
    expect(rechneTag(m, SA, dienst("21:00", "23:00"))).toEqual({
      nacht: 2,
      sonntag: 0,
      feiertag: 0,
      samstag: 0,
    });
  });

  it("Nachtschicht Fr 22:00 – Sa 06:00 ⇒ 0 h Samstag (Überlauf 00:00–06:00 liegt vor 13:00 Uhr)", () => {
    const m = tvoedMandant("tvoed-p");
    expect(rechneTag(m, FR, dienst("22:00", "06:00"))).toEqual({
      nacht: 8,
      sonntag: 0,
      feiertag: 0,
      samstag: 0,
    });
  });

  it("Überlauf Fr → Sa ins Fenster & Nachtschicht Sa → So", () => {
    const m = tvoedMandant("tvoed-k");
    // Langer Dienst Fr 18:00 bis Sa 15:00 ragt 2 h (13:00–15:00) in das Samstagsfenster hinein
    expect(rechneTag(m, FR, dienst("18:00", "15:00")).samstag).toBe(2);

    // Nachtdienst Sa 20:00 bis So 06:00: 1 h Samstag (20:00–21:00), 6 h Sonntag (00:00–06:00), 9 h Nacht (21:00–06:00)
    expect(rechneTag(m, SA, dienst("20:00", "06:00"))).toEqual({
      nacht: 9,
      sonntag: 6,
      feiertag: 0,
      samstag: 1,
    });

    // Nachtdienst Sa 22:00 bis So 06:00: 0 h Samstag, 6 h Sonntag, 8 h Nacht
    expect(rechneTag(m, SA, dienst("22:00", "06:00"))).toEqual({
      nacht: 8,
      sonntag: 6,
      feiertag: 0,
      samstag: 0,
    });
  });
});

describe("SURGE-W42: Rückwärtskompatibilität, Feiertagsvorrang, DST & Arbeitszeitbasis", () => {
  it("Regel ohne explizites Zeitfenster (sowie Betrieb ohne zuschlaege) wertet weiterhin 00:00–24:00 Uhr", () => {
    const mOhneFenster = tvoedMandant("tvoed-p", {
      zuschlaege: [
        { id: "z1", name: "Nachtarbeit 21–6 Uhr", art: "nacht", prozent: 20, aktiv: true },
        { id: "z4", name: "Samstagsarbeit ganztags", art: "samstag", prozent: 20, aktiv: true },
      ],
    });
    expect(rechneTag(mOhneFenster, SA, dienst("06:00", "14:00")).samstag).toBe(8);
    expect(rechneTag(mOhneFenster, SA, dienst("21:00", "23:00")).samstag).toBe(2);
    expect(rechneTag(mOhneFenster, FR, dienst("22:00", "06:00")).samstag).toBe(6);

    const mLeer = { bundesland: "HE", einheiten: [], einstellungen: { nachtVon: "23:00", nachtBis: "06:00" } };
    expect(rechneTag(mLeer, SA, dienst("06:00", "14:00")).samstag).toBe(8);
    expect(rechneTag(mLeer, FR, dienst("22:00", "06:00")).samstag).toBe(6);

    // Inaktive Platzhalterregel ohne Fenster überstimmt aktive TVöD-Fensterregel nicht
    const mMitInaktivemPlatzhalter = tvoedMandant("tvoed-p", {
      zuschlaege: [
        { id: "z0", name: "Samstagsarbeit", art: "samstag", prozent: 0, aktiv: false },
        { id: "z4", name: "Samstagsarbeit 13–21 Uhr", art: "samstag", prozent: 20, aktiv: true, von: "13:00", bis: "21:00" },
      ],
    });
    expect(rechneTag(mMitInaktivemPlatzhalter, SA, dienst("06:00", "14:00")).samstag).toBe(1);
  });

  it("Feiertag + Samstag (26.12.2026, 2. Weihnachtstag): Feiertagszuschlag hat Vorrang, 0 h Samstag", () => {
    const m = tvoedMandant("tvoed-p");
    expect(rechneTag(m, SA_FEIERTAG, dienst("12:00", "22:00"))).toEqual({
      nacht: 1,
      sonntag: 0,
      feiertag: 10,
      samstag: 0,
    });
    expect(rechneTag(m, SA_FEIERTAG, dienst("06:00", "14:00"))).toEqual({
      nacht: 0,
      sonntag: 0,
      feiertag: 8,
      samstag: 0,
    });
    // Übergang Sa 26.12.2026 20:00 → So 27.12.2026 06:00: 4 h Feiertag, 6 h Sonntag, 0 h Samstag
    expect(rechneTag(m, SA_FEIERTAG, dienst("20:00", "06:00"))).toEqual({
      nacht: 9,
      sonntag: 6,
      feiertag: 4,
      samstag: 0,
    });
  });

  it("DST-Sicherheit an Frühjahrs- und Herbstumstellungswochenenden 2026", () => {
    const m = tvoedMandant("tvoed-p");
    // Frühjahr: Sa 28.03.2026 20:00 → So 29.03.2026 06:00 (23-h-Sonntag): 1 h Sa (20–21), 5 h So, 8 h Nacht
    expect(rechneTag(m, "2026-03-28", dienst("20:00", "06:00"))).toEqual({
      nacht: 8,
      sonntag: 5,
      feiertag: 0,
      samstag: 1,
    });
    // Herbst: Sa 24.10.2026 20:00 → So 25.10.2026 06:00 (25-h-Sonntag): 1 h Sa (20–21), 7 h So, 10 h Nacht
    expect(rechneTag(m, "2026-10-24", dienst("20:00", "06:00"))).toEqual({
      nacht: 10,
      sonntag: 7,
      feiertag: 0,
      samstag: 1,
    });
  });

  it("Zuschlagsbasis Arbeitszeit (Pausenabzug) und geteilter Dienst am Samstag", () => {
    const m = tvoedMandant("tvoed-p");
    const zb = { samstag: { basis: "arbeitszeit" } };
    // Sa 06:00–14:00 (480 min) mit 30 min Pause: 1 h im Fenster × (450 / 480) = 0,9375 h
    const r = rechneTag(m, SA, dienst("06:00", "14:00", 30), RECHEN_STAND, zb);
    expect(r.samstag).toBeCloseTo(1 * (450 / 480), 10);

    // Geteilter Dienst Sa 08:00–12:00 + 16:00–21:30 (570 min, 30 min Pause): 0 h + 5 h (16–21) = 5 h Anwesenheit
    const geteilt = dienst("08:00", "12:00", 30, { start: "16:00", ende: "21:30" });
    expect(rechneTag(m, SA, geteilt)).toEqual({
      nacht: 0.5,
      sonntag: 0,
      feiertag: 0,
      samstag: 5,
    });
    expect(rechneTag(m, SA, geteilt, RECHEN_STAND, zb).samstag).toBeCloseTo(5 * (540 / 570), 10);
  });

  it("Monatsrechnung, Freeze (istEinfrieren) und DATEV-Zeilen (datevAusFreeze) stimmen exakt überein", () => {
    const F = dienst("06:00", "14:00", 30);
    const S = dienst("12:00", "22:00", 45);
    const N = dienst("22:00", "06:00", 30);
    const m = tvoedMandant("tvoed-p", {
      dienstarten: [
        { ...F, id: "F" },
        { ...S, id: "S" },
        { ...N, id: "N" },
      ],
      abweichungen: {
        "p1|2026-12-04": "N", // Fr 22–06 → 0 h Sa
        "p1|2026-12-05": "F", // Sa 06–14 → 1 h Sa
        "p1|2026-12-12": "S", // Sa 12–22 → 8 h Sa
        "p1|2026-12-26": "S", // Sa + 2. Weihnachtstag → 10 h Feiertag, 0 h Sa
      },
      erfassung: {
        "p1|2026-12-04": { start: null, ende: null, bestaetigt: true, grund: "" },
        "p1|2026-12-05": { start: "05:30", ende: "15:00", pause: 30, bestaetigt: true, grund: "" }, // Samstag bleibt auf Planlage (1 h)
        "p1|2026-12-12": { start: null, ende: null, bestaetigt: true, grund: "" },
        "p1|2026-12-26": { start: null, ende: null, bestaetigt: true, grund: "" },
      },
    });
    const p = m.personen[0];

    // 5B-Einzeltag: Samstag nach Planlage (1 h) trotz längerer bestätigter Ist-Zeit
    const rEinzel = leer();
    const hEinzel = zuschlagHerkunftLeer();
    zuschlagTagNachGrundlage(m, p, "2026-12-05", m.dienstarten[0], rEinzel, RECHEN_STAND, null, hEinzel);
    expect(rEinzel.samstag).toBe(1);
    expect(hEinzel.plan.samstag).toBe(1);

    // Offener Monat
    const offenStd = zuschlagStunden(m, p, "2026-12");
    expect(offenStd.samstag).toBe(9); // 0 + 1 + 8 + 0
    expect(offenStd.feiertag).toBe(10);
    const offenWert = zuschlagWert(m, p, "2026-12");
    const saZeile = offenWert.zeilen.find((z) => z.regel.art === "samstag");
    expect(saZeile).toMatchObject({ stunden: 9, wert: 1.8 }); // 9 h × 20 % = 1,8 h

    // Freeze & DATEV
    const freeze = istEinfrieren(m, "2026-12");
    expect(freeze["p1|2026-12"].z[3]).toBe(9);
    expect(freeze["*|2026-12"].zs.find((z) => z.art === "samstag")).toMatchObject({ von: "13:00", bis: "21:00" });

    const abgeschlossen = {
      ...m,
      monatsabschluss: { "2026-12": { abgeschlossen: true, schema: 3, am: "2027-01-02T10:00:00.000Z", stand: "s1" } },
      [IST_EINGEFROREN]: freeze,
    };
    expect(zuschlagStunden(abgeschlossen, p, "2026-12").samstag).toBe(9);
    const datev = datevAusFreeze(abgeschlossen, "2026-12");
    expect(datev.find((z) => z.lohnart === "1430")).toMatchObject({ stunden: 9, monat: "2026-12" });

    // Abgeschlossener Monat nutzt seine eingefrorenen Regeln (zs), auch wenn aktuelle Betriebsregeln später geändert werden
    const spaeterGeaendert = {
      ...abgeschlossen,
      zuschlaege: [{ id: "z4", name: "Samstag ganztags", art: "samstag", prozent: 20, aktiv: true }],
    };
    expect(zuschlagStunden(spaeterGeaendert, p, "2026-12").samstag).toBe(9);
    expect(rechneTag(spaeterGeaendert, SA, dienst("06:00", "14:00")).samstag).toBe(1);
  });

  it("unterstützt beliebige explizite Samstagsfenster (z. B. 12:00–24:00 und mehrere Fenster ohne Doppelzählung)", () => {
    const mBis24 = tvoedMandant("tvoed-p", {
      zuschlaege: [{ id: "z4", name: "Samstag ab 12 Uhr", art: "samstag", prozent: 15, aktiv: true, von: "12:00", bis: "24:00" }],
    });
    expect(rechneTag(mBis24, SA, dienst("10:00", "15:00")).samstag).toBe(3);
    expect(rechneTag(mBis24, SA, dienst("20:00", "06:00")).samstag).toBe(4);

    const mMehrere = tvoedMandant("tvoed-p", {
      zuschlaege: [
        { id: "z4a", name: "Samstag Fenster A", art: "samstag", prozent: 15, aktiv: true, von: "12:00", bis: "16:00" },
        { id: "z4b", name: "Samstag Fenster B", art: "samstag", prozent: 20, aktiv: true, von: "14:00", bis: "21:00" },
      ],
    });
    // Vereinigung [12:00, 21:00]: Schicht 10:00–22:00 darf Überlappung 14–16 nicht doppelt zählen (genau 9 h)
    expect(rechneTag(mMehrere, SA, dienst("10:00", "22:00")).samstag).toBe(9);
  });
});
