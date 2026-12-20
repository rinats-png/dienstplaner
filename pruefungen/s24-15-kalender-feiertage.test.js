/* ==========================================================================
   S24-15: Kalender & Feiertage — Verhaltenstests

   Prüft:
   1. Alle 16 Bundesländer (gesetzliche Feiertage inkl. Landesfeiertage;
      BB ohne Oster-/Pfingstsonntag gemäß bestehendem Vertrag).
   2. Bewegliche Feiertage (Ostern, Karfreitag, Ostermontag, Christi
      Himmelfahrt, Pfingstmontag, Fronleichnam, Buß- und Bettag) für
      2024, 2025, 2026, 2027, 2028 und 2100 sowie ungültige Eingaben.
   3. Schaltjahre 2024/2028 und Nicht-Schaltjahr 2100 in feiertag(),
      terminFehler(), baueICS(), kalenderUmstellungBetriebe() und
      altlinkBereinigenAb().
   4. Kalenderumstellung >= 2027-02-01 (Schalter-Vorgabe, Grenze,
      Altfeed-Sperre ohne Löschung, Neufeed unberührt).
   5. schichtmodell-wirkung: nur Zukunft, keine Rückwirkung auf
      veröffentlichte, freigegebene oder abgeschlossene Pläne;
      ungültige Kalendertage in schichtmodellWirkungAm().
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

import { ostern, feiertage, feiertag } from "../server/lib/feiertage.mjs";
import { terminFehler, baueICS } from "../server/funktionen/kalender.mjs";
import {
  KALENDER_UMSTELLUNG_FRUEHESTENS,
  kalenderUmstellungBetriebe,
  kalenderUmstellungStichtag,
  SCHICHTMODELL_WIRKUNG_FRUEHESTENS,
} from "../server/lib/schalter.mjs";
import { altlinkBereinigenAb } from "../server/lib/kalender-altlinks.mjs";
import {
  schichtmodellWirkungSetzen,
  schichtmodellStichtagSetzen,
  schichtmodellWirkungAm,
  wirkungsbeginnBetrieb,
  planDienst,
  WIRKUNG_AB_FELD,
} from "../server/lib/fachpruefung.mjs";
import {
  wirkungsbeginnFestschreiben,
  wirkungsbeginnServer,
  imWirkungsRaum,
} from "../server/lib/schichtmodell-sperre.mjs";
import { wirkungsbeginn, WIRKUNG_FRUEHESTENS } from "../server/lib/schichtzuordnung.mjs";
import { schichtmodellWirkungVerbinden } from "../server/lib/schichtmodell-wirkung.mjs";

const LAENDER = ["BW", "BY", "BE", "BB", "HB", "HH", "HE", "MV", "NI", "NW", "RP", "SL", "SN", "ST", "SH", "TH"];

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

const LANDESSPEZIFISCH = {
  BW: ["Heilige Drei Könige", "Fronleichnam", "Allerheiligen"],
  BY: ["Heilige Drei Könige", "Fronleichnam", "Allerheiligen"],
  BE: ["Internationaler Frauentag"],
  BB: ["Reformationstag"], // Oster-/Pfingstsonntag gemäß bestehendem Vertrag nicht enthalten (rechnen-randfaelle.test.js)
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

const envMerken = (keys) => {
  const alt = {};
  for (const k of keys) alt[k] = process.env[k];
  return () => {
    for (const k of keys) {
      if (alt[k] === undefined) delete process.env[k];
      else process.env[k] = alt[k];
    }
  };
};

describe("S24-15 Feiertage: alle 16 Bundesländer & bewegliche Feiertage", () => {
  it("liefert für alle 16 Bundesländer 2026 und 2027 exakt die erwarteten Feiertagsnamen", () => {
    for (const jahr of [2026, 2027]) {
      for (const land of LAENDER) {
        const namen = Object.values(feiertage(jahr, land)).sort();
        const soll = [...BUNDESWEIT, ...LANDESSPEZIFISCH[land]].sort();
        expect(namen, `${jahr} ${land}`).toEqual(soll);
      }
    }
  });

  it("berechnet bewegliche Feiertage (Ostern, Pfingsten, Fronleichnam, Buß- & Bettag) für 2024–2028 und 2100", () => {
    const tabelle = [
      { y: 2024, ostern: "2024-03-31", karfreitag: "2024-03-29", ostermontag: "2024-04-01", himmelfahrt: "2024-05-09", pfingstmontag: "2024-05-20", fronleichnam: "2024-05-30", bubettag: "2024-11-20" },
      { y: 2025, ostern: "2025-04-20", karfreitag: "2025-04-18", ostermontag: "2025-04-21", himmelfahrt: "2025-05-29", pfingstmontag: "2025-06-09", fronleichnam: "2025-06-19", bubettag: "2025-11-19" },
      { y: 2026, ostern: "2026-04-05", karfreitag: "2026-04-03", ostermontag: "2026-04-06", himmelfahrt: "2026-05-14", pfingstmontag: "2026-05-25", fronleichnam: "2026-06-04", bubettag: "2026-11-18" },
      { y: 2027, ostern: "2027-03-28", karfreitag: "2027-03-26", ostermontag: "2027-03-29", himmelfahrt: "2027-05-06", pfingstmontag: "2027-05-17", fronleichnam: "2027-05-27", bubettag: "2027-11-17" },
      { y: 2028, ostern: "2028-04-16", karfreitag: "2028-04-14", ostermontag: "2028-04-17", himmelfahrt: "2028-05-25", pfingstmontag: "2028-06-05", fronleichnam: "2028-06-15", bubettag: "2028-11-22" },
      { y: 2100, ostern: "2100-03-28", karfreitag: "2100-03-26", ostermontag: "2100-03-29", himmelfahrt: "2100-05-06", pfingstmontag: "2100-05-17", fronleichnam: "2100-05-27", bubettag: "2100-11-17" },
    ];
    for (const r of tabelle) {
      expect(ostern(r.y), `ostern(${r.y})`).toBe(r.ostern);
      expect(feiertag(r.karfreitag, "NI")).toBe("Karfreitag");
      expect(feiertag(r.ostermontag, "NI")).toBe("Ostermontag");
      expect(feiertag(r.himmelfahrt, "NI")).toBe("Christi Himmelfahrt");
      expect(feiertag(r.pfingstmontag, "NI")).toBe("Pfingstmontag");
      // Fronleichnam nur in BW, BY, HE, NW, RP, SL
      for (const land of LAENDER) {
        expect(feiertag(r.fronleichnam, land), `Fronleichnam ${r.y} ${land}`).toBe(
          ["BW", "BY", "HE", "NW", "RP", "SL"].includes(land) ? "Fronleichnam" : null
        );
        expect(feiertag(r.bubettag, land), `Buß- und Bettag ${r.y} ${land}`).toBe(
          land === "SN" ? "Buß- und Bettag" : null
        );
      }
      // Buß- und Bettag fällt immer auf Mittwoch (UTC-Tag 3) zwischen 16. und 22.11.
      const bt = new Date(`${r.bubettag}T00:00:00Z`);
      expect(bt.getUTCDay(), `Wochentag Buß- und Bettag ${r.y}`).toBe(3);
      expect(bt.getUTCMonth()).toBe(10);
      expect(bt.getUTCDate()).toBeGreaterThanOrEqual(16);
      expect(bt.getUTCDate()).toBeLessThanOrEqual(22);
    }
  });

  it("liefert null ohne Absturz bei ungültigen oder fehlenden Datumseingaben", () => {
    for (const wert of [null, undefined, "", "abc", "toString", "constructor", "2026-1-1", "2100-02-29", "2026-02-29", 20260101]) {
      expect(feiertag(wert, "BY"), String(wert)).toBeNull();
    }
    expect(feiertag("2026-01-01", "XX")).toBe("Neujahr");
    expect(feiertag("2026-01-06", "XX")).toBeNull();
  });
});

describe("S24-15 Schaltjahre 2024/2028 und Nicht-Schaltjahr 2100 im Kalender", () => {
  const restore = () => {};
  let resetEnv = restore;
  afterEach(() => resetEnv());

  it("terminFehler akzeptiert 2024-02-29 & 2028-02-29 und weist 2100-02-29 ab", () => {
    // 2024 (Schaltjahr)
    expect(terminFehler({ id: "t1", datum: "2024-02-29", bis: "2024-03-01", ganztags: true, titel: "Urlaub" })).toBeNull();
    expect(terminFehler({ id: "t2", datum: "2024-02-28", endDatum: "2024-02-29", von: "22:00", bisZeit: "06:00", titel: "Nacht" })).toBeNull();
    expect(terminFehler({ id: "t3", datum: "2024-02-29", endDatum: "2024-03-01", von: "22:00", bisZeit: "06:00", titel: "Nacht" })).toBeNull();

    // 2028 (Schaltjahr)
    expect(terminFehler({ id: "t4", datum: "2028-02-29", bis: "2028-03-01", ganztags: true, titel: "Urlaub" })).toBeNull();
    expect(terminFehler({ id: "t5", datum: "2028-02-28", endDatum: "2028-02-29", von: "22:00", bisZeit: "06:00", titel: "Nacht" })).toBeNull();

    // 2100 (kein Schaltjahr)
    expect(terminFehler({ id: "t6", datum: "2100-02-29", bis: "2100-03-01", ganztags: true, titel: "Ungültig" })).toBe("datum");
    expect(terminFehler({ id: "t7", datum: "2100-02-28", bis: "2100-02-29", ganztags: true, titel: "Ungültig" })).toBe("bis");
    expect(terminFehler({ id: "t8", datum: "2100-02-28", endDatum: "2100-02-29", von: "22:00", bisZeit: "06:00", titel: "Nacht" })).toBe("endDatum");
    expect(terminFehler({ id: "t9", datum: "2100-02-28", endDatum: "2100-03-01", von: "22:00", bisZeit: "06:00", titel: "Nacht" })).toBeNull();
  });

  it("baueICS setzt DTEND bei bisZeit=24:00 korrekt über 2024-02-29, 2028-02-29 und 2100-03-01", () => {
    const ics = baueICS(
      "Testbetrieb",
      [
        { id: "s24", datum: "2024-02-28", endDatum: "2024-02-28", von: "16:00", bisZeit: "24:00", titel: "Spät 2024" },
        { id: "s28", datum: "2028-02-28", endDatum: "2028-02-28", von: "16:00", bisZeit: "24:00", titel: "Spät 2028" },
        { id: "s100", datum: "2100-02-28", endDatum: "2100-02-28", von: "16:00", bisZeit: "24:00", titel: "Spät 2100" },
      ],
      new Date("2026-01-01T00:00:00Z")
    );
    expect(ics).toContain("DTSTART;TZID=Europe/Berlin:20240228T160000");
    expect(ics).toContain("DTEND;TZID=Europe/Berlin:20240229T000000");
    expect(ics).toContain("DTSTART;TZID=Europe/Berlin:20280228T160000");
    expect(ics).toContain("DTEND;TZID=Europe/Berlin:20280229T000000");
    expect(ics).toContain("DTSTART;TZID=Europe/Berlin:21000228T160000");
    expect(ics).toContain("DTEND;TZID=Europe/Berlin:21000301T000000");
    expect(ics).toContain("BEGIN:VTIMEZONE");
    expect(ics).toContain("TZID:Europe/Berlin");
  });

  it("kalenderUmstellungBetriebe akzeptiert 2028-02-29 und verwirft 2100-02-29 sowie Daten < 2027-02-01", () => {
    resetEnv = envMerken(["CENTRIC_KALENDER_UMSTELLUNG", "CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE"]);
    delete process.env.CENTRIC_KALENDER_UMSTELLUNG;
    process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE = "raum1/b1=2027-01-31, raum1/b2=2027-02-01, raum1/b3=2028-02-29, raum1/b4=2100-02-29";
    expect(KALENDER_UMSTELLUNG_FRUEHESTENS).toBe("2027-02-01");
    const l = kalenderUmstellungBetriebe();
    expect([...l.eintraege.entries()]).toEqual([
      ["raum1/b2", "2027-02-01"],
      ["raum1/b3", "2028-02-29"],
    ]);
    expect(l.zuFrueh).toBe(1);
    expect(l.form).toBe(1);
    expect(kalenderUmstellungStichtag("raum1", "b1")).toBeNull();
    expect(kalenderUmstellungStichtag("raum1", "b2")).toBe("2027-02-01");
    expect(kalenderUmstellungStichtag("raum1", "b3")).toBe("2028-02-29");
    expect(kalenderUmstellungStichtag("raum1", "b4")).toBeNull();
  });

  it("altlinkBereinigenAb rechnet 90 Tage über Nicht-Schaltjahr 2027 und Schaltjahr 2028 exakt", () => {
    resetEnv = envMerken(["CENTRIC_KALENDER_UMSTELLUNG", "CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE"]);
    delete process.env.CENTRIC_KALENDER_UMSTELLUNG;
    process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE = "raum1/b27=2027-02-01, raum1/b28=2028-02-01";
    expect(altlinkBereinigenAb({ bestand: "raum1", mandantId: "b27" })).toEqual({ stichtag: "2027-02-01", ab: "2027-05-02" });
    expect(altlinkBereinigenAb({ bestand: "raum1", mandantId: "b28" })).toEqual({ stichtag: "2028-02-01", ab: "2028-05-01" });
    expect(altlinkBereinigenAb({ bestand: "raum1", mandantId: "b27", herkunft: { art: "code" } })).toBeNull();
  });
});

describe("S24-15 Kalenderumstellung >= 2027-02-01 im Feed-Handler", () => {
  const WIRT = "127.0.0.1:3000";
  const RAUM = "s2415raum";
  let wurzel, laden, daten, kalender, kontoSchreiben, ablageSchluessel, B, altGeheim, neuGeheim;
  let resetEnv;
  let nr = 0;
  const hash = (s) => createHash("sha256").update(String(s)).digest("hex");
  const anfrage = async (handler, pfad, { methode = "POST", rumpf, token } = {}) => {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.24.${Math.floor(nr / 250)}.${nr % 250}` };
    if (methode !== "GET") kopf["content-type"] = "application/json";
    if (token) kopf.authorization = `Bearer ${token}`;
    const res = await handler(new Request(`http://${WIRT}${pfad}`, {
      method: methode,
      headers: kopf,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
    }), {});
    const text = await res.text();
    let d = {}; try { d = JSON.parse(text); } catch { /* ICS */ }
    return { status: res.status, text, ...d };
  };

  beforeAll(async () => {
    resetEnv = envMerken([
      "CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER",
      "CENTRIC_KALENDER_UMSTELLUNG", "CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE",
    ]);
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-s24-15-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-fuer-test-s24-15-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    daten = (await import("../server/funktionen/daten.mjs")).default;
    kalender = (await import("../server/funktionen/kalender.mjs")).default;
    ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
    ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
    B = await import("../server/lib/bestand.mjs");
    const person = (id) => ({
      id, vorname: `V${id}`, nachname: `N${id}`, rolle: "mitarbeiter", bereich: "e1",
      status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    });
    await B.bestandSchreiben(laden(), RAUM, {
      version: 9,
      mandanten: [{
        id: "m1", name: "Betrieb 1", status: "aktiv", einheiten: [{ id: "e1" }], standorte: [],
        dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
        personen: [person("p1"), person("p2")], abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [],
      }],
    }, { durch: "Test" });
    await kontoSchreiben(laden(), ablageSchluessel("S241-0001-AAAA"), {
      name: "p1", bestand: RAUM, rolle: "mitarbeiter", person: "p1", betrieb: 0, mandantId: "m1", angelegt: "2026-01-01T00:00:00.000Z",
    });
    await kontoSchreiben(laden(), ablageSchluessel("S241-0002-BBBB"), {
      name: "p2", bestand: RAUM, rolle: "mitarbeiter", person: "p2", betrieb: 0, mandantId: "m1", angelegt: "2026-01-01T00:00:00.000Z",
    });

    const t1 = (await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: "S241-0001-AAAA" } })).token;
    altGeheim = (await anfrage(kalender, "/kalender/einrichten", { token: t1, rumpf: {} })).geheim;
    const altKey = `feed:${hash(altGeheim)}`;
    const altEintrag = await laden().get(altKey, { type: "json" });
    delete altEintrag.herkunft;
    await laden().setJSON(altKey, altEintrag);

    const t2 = (await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: "S241-0002-BBBB" } })).token;
    neuGeheim = (await anfrage(kalender, "/kalender/einrichten", { token: t2, rumpf: {} })).geheim;
  }, 60000);

  afterEach(() => {
    vi.useRealTimers();
    delete process.env.CENTRIC_KALENDER_UMSTELLUNG;
    delete process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE;
  });

  afterAll(async () => {
    if (resetEnv) resetEnv();
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
  });

  it("sperrt Altfeed ab 2027-02-01 ohne Löschung; vor Stichtag, bei 'aus' und für Neufeed weiter 200", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE = `${RAUM}/m1=2027-02-01`;

    // Vor Stichtag (2027-01-31): Altfeed liefert noch
    vi.setSystemTime(new Date("2027-01-31T12:00:00Z"));
    expect((await anfrage(kalender, `/kalender/feed/${altGeheim}.ics`, { methode: "GET" })).status).toBe(200);
    expect((await anfrage(kalender, `/kalender/feed/${neuGeheim}.ics`, { methode: "GET" })).status).toBe(200);

    // Am Stichtag (2027-02-01): Altfeed 404, Neufeed 200, Altfeed-Eintrag bleibt bestehen
    vi.setSystemTime(new Date("2027-02-01T12:00:00Z"));
    expect((await anfrage(kalender, `/kalender/feed/${altGeheim}.ics`, { methode: "GET" })).status).toBe(404);
    expect((await anfrage(kalender, `/kalender/feed/${neuGeheim}.ics`, { methode: "GET" })).status).toBe(200);
    expect(await laden().get(`feed:${hash(altGeheim)}`, { type: "json" })).toBeTruthy();

    // Schalter exakt "aus": Altfeed liefert wieder (nichts rückwirkend gelöscht)
    process.env.CENTRIC_KALENDER_UMSTELLUNG = "aus";
    expect((await anfrage(kalender, `/kalender/feed/${altGeheim}.ics`, { methode: "GET" })).status).toBe(200);
  });
});

describe("S24-15 schichtmodell-wirkung: nur Zukunft, keine Rückwirkung", () => {
  const DA = [
    { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
  ];
  const makeBetrieb = (extra = {}) => ({
    id: "b1",
    name: "Testbetrieb",
    bundesland: "HE",
    dienstarten: DA,
    schichtmodelle: [{ id: "nacht", name: "Nacht", tage: ["N"] }],
    zyklus: { tage: ["F"], wochen: 1 },
    anker: "2026-01-05",
    einheiten: [{ id: "e1", name: "E1", versatzTage: 0 }],
    personen: [{
      id: "p1", vorname: "V", nachname: "N", eintritt: "2020-01-01", wochenstunden: 40, urlaubsanspruch: 30,
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
      schichtmodellZuordnungen: [{ id: "z1", modellId: "nacht", gueltigAb: "2026-10-01", gueltigBis: null, versatz: 0 }],
    }],
    abweichungen: {}, abwesenheiten: [], qualifikationen: [], einstellungen: { ruhezeit: 11, sollWochenstunden: 40 },
    ...extra,
  });

  let resetEnv;
  afterEach(() => {
    if (resetEnv) { resetEnv(); resetEnv = null; }
    schichtmodellWirkungSetzen(false);
    schichtmodellStichtagSetzen(null);
  });

  it("weist ungültige Kalendertage in schichtmodellWirkungAm ab (inkl. 2100-02-29 und 2027-02-30)", () => {
    schichtmodellWirkungSetzen(true);
    schichtmodellStichtagSetzen(null);
    expect(schichtmodellWirkungAm("2028-02-29")).toBe(true);
    expect(schichtmodellWirkungAm("2100-02-29")).toBe(false);
    expect(schichtmodellWirkungAm("2027-02-30")).toBe(false);
    expect(schichtmodellWirkungAm("ungueltig")).toBe(false);
    expect(schichtmodellWirkungAm(null)).toBe(false);
    expect(schichtmodellWirkungAm(undefined)).toBe(false);

    schichtmodellStichtagSetzen("2027-02-01");
    expect(schichtmodellWirkungAm("2027-01-31")).toBe(false);
    expect(schichtmodellWirkungAm("2027-02-01")).toBe(true);
    expect(schichtmodellWirkungAm("2027-02-30")).toBe(false);
    expect(schichtmodellWirkungAm("2100-02-29")).toBe(false);
  });

  it("Untergrenze ist 2027-01-01; abgeschlossene/freigegebene/veröffentlichte Pläne werden nie rückwirkend geändert", () => {
    expect(SCHICHTMODELL_WIRKUNG_FRUEHESTENS).toBe("2027-01-01");
    expect(WIRKUNG_FRUEHESTENS).toBe("2027-01-01");

    const m = makeBetrieb({
      monatsabschluss: { "2027-02": { abgeschlossen: true }, "2027-06": { abgeschlossen: false } },
      freigaben: { "2027-03": { stand: 1, zeit: "2027-01-10T00:00:00Z" } },
      veroeffentlichung: { "2027-04": { version: 1, inhalt: {} } },
    });
    // Heute = 2027-01-15 → Folgemonat 2027-02, aber bis 2027-04 geschützt → 2027-05-01 (wiedergeöffneter 2027-06 blockiert nicht)
    expect(wirkungsbeginn(m, "2027-01-15")).toBe("2027-05-01");
    expect(wirkungsbeginnBetrieb(m, "2027-01-01", "2027-01-15")).toBe("2027-05-01");
    // Laufender Monat 2027-06 → frühestens 2027-07-01
    expect(wirkungsbeginnBetrieb(m, "2027-01-01", "2027-06-01")).toBe("2027-07-01");

    resetEnv = envMerken(["CENTRIC_SCHICHTMODELL_WIRKUNG", "CENTRIC_SCHICHTMODELL_WIRKUNG_AB", "CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE"]);
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "2027-01-01";
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = "raum-zukunft/b1=2027-02-01";
    delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG; // Vorgabe an

    const fest = wirkungsbeginnFestschreiben(
      { mandanten: [m] },
      { mandanten: [m] },
      { raum: "raum-zukunft", heute: "2027-01-15", durch: "s24-15", jetzt: "2027-01-15T10:00:00.000Z" }
    ).mandanten[0];
    expect(fest[WIRKUNG_AB_FELD]).toBe("2027-05-01");

    schichtmodellWirkungVerbinden();
    imWirkungsRaum("raum-zukunft", () => {
      expect(wirkungsbeginnServer(fest)).toBe("2027-05-01");
      // Veröffentlichter April 2027 bleibt beim Betriebsmodell (F), ab Mai 2027 gilt das Modell (N)
      expect(planDienst(fest, fest.personen[0], "2027-04-30")).toBe("F");
      expect(planDienst(fest, fest.personen[0], "2027-05-01")).toBe("N");
    });

    // Fremder Raum bleibt gesperrt (fail-closed)
    imWirkungsRaum("raum-anderer", () => {
      expect(wirkungsbeginnServer(fest)).toBe(false);
      expect(planDienst(fest, fest.personen[0], "2027-05-01")).toBe("F");
    });
  });
});
