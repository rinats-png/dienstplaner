/* ==========================================================================
   EXPORTWEGE ENDE ZU ENDE (W5, 2026-12-03)

   Jeder Ausgabeweg der Oberfläche und die Auskunft des Servers:
     A. Kalenderdatei — „Kalender abonnieren“ am Telefon (exportICS) und „Meine
        Schichten → Kalender“ (kalenderAbo): RFC 5545 (maskierte TEXT-Werte,
        DTSTAMP in jedem VEVENT, gefaltete Zeilen ≤ 75 Oktette, kein
        „undefined“, 24:00 als Mitternacht des Folgetags). W9-B1: DTSTART/DTEND
        exakt (Berlin → UTC, Zeitumstellung, Nacht, Jahreswechsel) für Datei
        und Serverfeed aus einer Tabelle, Gegenprobe Datei gegen Feed.
     B. CSV — Monatsplan, Zuschläge, Lohnausgabe (DATEV), Datenmitnahme: BOM
        (Excel liest UTF-8), Umlaute unverändert, Formelschutz für Freitext,
        nur Personen des eigenen Betriebs; Dateinamen behalten Umlaute.
     C. Datenmitnahme robust gegen fehlende optionale Listen.
     D. Auskunft nach Art. 15 in der Oberfläche kommt vom Server (GET
        /api/auskunft, vollständig, protokolliert) — nicht aus dem Bestand im
        Browser (der Stempel, Konto, Protokoll und Empfänger nicht kennt).
     E. Server: Auskunft und Vollausgabe je Rolle, Grenze Betrieb (fremder
        Betrieb → nichts), UTF-8.
     F. Aushang: nur maskierte Werte, keine Personen.
   ========================================================================== */
// zeit-ok: Kalenderdateien umfassen Tage ab heute bzw. den laufenden Monat; dort geprüft werden Form und Textfelder. Die exakten Zeiten (W9-B1) prüfen feste Tage 2026/2027 bzw. eine gestellte Uhr. Der Serverteil stempelt Auskünfte mit der Wanduhr.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

/** Jeder Download landet hier (statt im Browser). */
const DOWNLOADS = [];
vi.mock("../src/lib/download.js", async (original) => ({ ...(await original()),
  lade: (name, inhalt, typ) => { DOWNLOADS.push({ name, inhalt: String(inhalt), typ }); return true; } }));
const SP_AUSKUNFT = vi.fn();
vi.mock("../src/speicher.js", async (original) => ({ ...(await original()),
  angemeldet: () => true, auskunft: (...a) => SP_AUSKUNFT(...a) }));

const LIMIT = 120000;
let A, B, S, E, FL, KD, aushangHtml;
beforeAll(async () => {
  ({ aktionenAusgaben: A } = await import("../src/app/aktionen/ausgaben.js"));
  ({ aktionenBegleitung: B } = await import("../src/app/aktionen/begleitung.js"));
  ({ aktionenStammdaten: S } = await import("../src/app/aktionen/stammdaten.js"));
  ({ aktionenEinstellungen: E } = await import("../src/app/aktionen/einstellungen.js"));
  FL = await import("../src/lib/fachlogik.js");
  KD = await import("../src/lib/kalenderdatei.js");
  ({ aushangHtml } = await import("../src/lib/aushang.js"));
}, LIMIT);

const ym = new Date().toISOString().slice(0, 7);
const betrieb = () => ({
  id: "b1", name: "Haus Süd, Station 3; EG", bundesland: "HE", einheitLabel: "Wohnbereich",
  dienstarten: [
    { id: "F", name: "Früh, kurz", kurz: "F", start: "06:00", ende: "14:00", ort: "Gebäude A; 2. OG\nRaum 5\\B", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    { id: "S", name: "Spät bis Mitternacht", kurz: "S", start: "16:00", ende: "24:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }],
  qualifikationen: [{ id: "q1", name: "Pflegefachkraft" }], einspruenge: [], zyklus: { tage: ["F", "S"], wochen: 1 }, anker: "2026-01-05",
  einheiten: [{ id: "e1", name: "@Station Größe", versatzTage: 0, versatz: 0 }],
  personen: [
    { id: "a1", vorname: "Jürgen", nachname: "=HYPERLINK(\"http://x\")", personalnummer: "+4711", eintritt: "2020-01-01", wochenstunden: 40,
      status: "aktiv", rolle: "mitarbeiter", qualifikationen: ["q1"], qualNachweise: [], urlaubsanspruch: 30,
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "a2", vorname: "Zoë", nachname: "Müßig-Öztürk mit einem sehr langen Doppelnamen aus Übersee", eintritt: "2020-01-01", wochenstunden: 40,
      status: "aktiv", rolle: "mitarbeiter", qualifikationen: [], qualNachweise: [], urlaubsanspruch: 30,
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
  abweichungen: {}, abwesenheiten: [], anfragen: [], erfassung: {}, einstellungen: { ruhezeit: 11 }, freigaben: {}, planstaende: {},
  aenderungen: [], zuschlaege: [],
});
const kontext = (m, extra = {}) => {
  const meldungen = [];
  return { meldungen, k: { ref: { current: { mandanten: [m], session: { mandantId: m.id } } }, ym, mUpd: () => {},
    melde: (t) => meldungen.push(t), setAusgabe: () => {}, sitz: { mandant: m, person: m.personen[0] }, ...extra } };
};
const letzter = () => DOWNLOADS[DOWNLOADS.length - 1];
const entfaltet = (t) => t.replace(/\r\n[ \t]/g, "");
const ereignisse = (t) => entfaltet(t).split("BEGIN:VEVENT").slice(1).map((e) => e.split("END:VEVENT")[0]);

function icsForm(t) {
  const zeilen = t.split("\r\n").filter((z, i, a) => i < a.length - 1 || z !== "");
  for (const z of zeilen) expect(new TextEncoder().encode(z).length, z).toBeLessThanOrEqual(75);
  expect(entfaltet(t).replace(/\r\n/g, ""), "kein einzelnes CR oder LF in einem Wert").not.toMatch(/[\r\n]/);
  for (const z of entfaltet(t).split("\r\n").filter(Boolean)) expect(z, z).toMatch(/^[A-Z][A-Z-]*[;:]/);
  expect(t).not.toMatch(/undefined|null|NaN/);
  const ev = ereignisse(t);
  expect(ev.length).toBeGreaterThan(5);
  for (const e of ev) {
    expect(e).toMatch(/\r\nDTSTAMP:\d{8}T\d{6}Z\r\n/);
    const von = /DTSTART:(\d{8}T\d{6}Z)/.exec(e)[1], bis = /DTEND:(\d{8}T\d{6}Z)/.exec(e)[1];
    expect(bis > von, e).toBe(true);
  }
  return ev;
}

describe("A. Kalenderdatei", () => {
  it("„Kalender abonnieren“ (exportICS): RFC 5545 — maskiert, DTSTAMP, gefaltet, ohne „undefined“, 24:00 = Mitternacht", () => {
    const m = betrieb();
    A(kontext(m).k).exportICS("a1");
    const d = letzter();
    expect(d.typ).toBe("text/calendar;charset=utf-8");
    const ev = icsForm(d.inhalt);
    const t = entfaltet(d.inhalt);
    expect(t).toContain("SUMMARY:Früh\\, kurz\r\n");
    expect(t).toContain("LOCATION:Gebäude A\\; 2. OG\\nRaum 5\\\\B\r\n");
    /* Spätdienst 16–24 Uhr: acht Stunden, Ende um Mitternacht (nicht 23:59). */
    const spaet = ev.find((e) => e.includes("SUMMARY:Spät"));
    const von = /DTSTART:(\d{8}T\d{6}Z)/.exec(spaet)[1], bis = /DTEND:(\d{8}T\d{6}Z)/.exec(spaet)[1];
    const ms = (x) => Date.UTC(+x.slice(0, 4), +x.slice(4, 6) - 1, +x.slice(6, 8), +x.slice(9, 11), +x.slice(11, 13));
    expect((ms(bis) - ms(von)) / 3600000).toBe(8);
    expect(spaet).not.toContain("LOCATION");
  });

  it("„Meine Schichten → Kalender“ (kalenderAbo): lange Namen werden gefaltet, nicht abgeschnitten", () => {
    const m = betrieb();
    const { k } = kontext(m, { sitz: { mandant: m, person: m.personen[1] } });
    B(k).kalenderAbo("a2");
    const t = letzter().inhalt;
    icsForm(t);
    expect(entfaltet(t)).toContain(`X-WR-CALNAME:Dienstplan Zoë ${m.personen[1].nachname}\r\n`);
  });

  /* W9-B1 (2026-12-03): Die Kalenderdatei rechnete mit fenster(), also Minuten seit 2000-01-01, ab dem Tag selbst —
     ein Frühdienst am 02.12.2026 stand im Jahr 2053. Geprüft wird jetzt jede Zeit exakt, für alle Wege mit derselben
     Tabelle: Datei (kalenderDatei, „Kalender abonnieren“/exportICS, „Meine Schichten → Kalender“/kalenderAbo) in UTC,
     Abo (Serverfeed, server/funktionen/kalender.mjs) als Ortszeit mit TZID=Europe/Berlin. Fälle: Winter- und Sommerzeit,
     Dienste in den Umstellungsnächten (29.03. und 25.10.2026), Nacht über Mitternacht, „24:00“, über den Jahreswechsel,
     Januar des Folgejahres — unabhängig von der Zeitzone des Geräts. */
  const N = { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } };
  const U = { id: "U", name: "Umstellung", kurz: "U", start: "01:00", ende: "05:00", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } };
  /* [Tag, Dienst, DTSTART UTC, DTEND UTC, DTSTART Berlin, DTEND Berlin] */
  const FAELLE = [
    ["2026-03-28", "N", "20260328T210000Z", "20260329T040000Z", "20260328T220000", "20260329T060000"], // Umstellungsnacht: 22 MEZ – 6 MESZ (7 h)
    ["2026-03-29", "U", "20260329T000000Z", "20260329T030000Z", "20260329T010000", "20260329T050000"], // über 02:00 → 03:00 (3 h)
    ["2026-03-30", "F", "20260330T040000Z", "20260330T120000Z", "20260330T060000", "20260330T140000"], // erster voller Sommerzeittag
    ["2026-07-15", "N", "20260715T200000Z", "20260716T040000Z", "20260715T220000", "20260716T060000"], // Sommer, über Mitternacht
    ["2026-10-24", "N", "20261024T200000Z", "20261025T050000Z", "20261024T220000", "20261025T060000"], // Umstellungsnacht: 22 MESZ – 6 MEZ (9 h)
    ["2026-10-25", "U", "20261024T230000Z", "20261025T040000Z", "20261025T010000", "20261025T050000"], // über 03:00 → 02:00 (5 h)
    ["2026-10-26", "F", "20261026T050000Z", "20261026T130000Z", "20261026T060000", "20261026T140000"], // erster voller Winterzeittag
    ["2026-12-02", "F", "20261202T050000Z", "20261202T130000Z", "20261202T060000", "20261202T140000"], // live: stand im Jahr 2053
    ["2026-12-30", "S", "20261230T150000Z", "20261230T230000Z", "20261230T160000", "20261231T000000"], // 16–24 Uhr: Ende Mitternacht
    ["2026-12-31", "N", "20261231T210000Z", "20270101T050000Z", "20261231T220000", "20270101T060000"], // über den Jahreswechsel
    ["2027-01-15", "F", "20270115T050000Z", "20270115T130000Z", "20270115T060000", "20270115T140000"], // Januar des Folgejahres
  ];
  const ERWARTET_UTC = Object.fromEntries(FAELLE.map(([d, , a, b]) => [d, [a, b]]));
  const ERWARTET_ORT = Object.fromEntries(FAELLE.map(([d, , , , a, b]) => [d, [a, b]]));
  const tagPlus = (i) => new Date(Date.UTC(2026, 2, 1 + i)).toISOString().slice(0, 10);   // ab 01.03.2026
  const mitFaellen = () => { const m = betrieb(); m.dienstarten.push(N, U);
    /* Nur die Fälle der Tabelle sind Dienste, alle übrigen Tage frei. */
    m.abweichungen = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`a1|${tagPlus(i - 90)}`, "-"]));
    for (const [d, id] of FAELLE) m.abweichungen[`a1|${d}`] = id;
    return m; };
  const zeiten = (t) => Object.fromEntries(ereignisse(t).map((e) => [/UID:a1-(\d{4}-\d{2}-\d{2})@/.exec(e)[1],
    [/\r\nDTSTART:(\S+)\r\n/.exec(e)[1], /\r\nDTEND:(\S+)\r\n/.exec(e)[1]]]));
  const feedZeiten = (t) => Object.fromEntries(ereignisse(t).filter((e) => /UID:d-a1-/.test(e)).map((e) => [/UID:d-a1-(\d{4}-\d{2}-\d{2})@/.exec(e)[1],
    [/\r\nDTSTART;TZID=Europe\/Berlin:(\d{8}T\d{6})\r\n/.exec(e)[1], /\r\nDTEND;TZID=Europe\/Berlin:(\d{8}T\d{6})\r\n/.exec(e)[1]]]));
  const inZone = (tz, f) => { const vorher = process.env.TZ; process.env.TZ = tz;
    try { return f(); } finally { if (vorher === undefined) delete process.env.TZ; else process.env.TZ = vorher; } };
  /** Unabhängiges Orakel: Ortszeit Berlin → UTC über Intl (nicht über den Code der Kalenderdatei). */
  const versatzMin = (ms) => { const teil = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", timeZoneName: "shortOffset" })
    .formatToParts(new Date(ms)).find((x) => x.type === "timeZoneName").value;            // „GMT+1“ / „GMT+2“
    return Number(/GMT([+-]\d+)/.exec(teil)[1]) * 60; };
  const ortNachUTC = (s) => { const naiv = Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(9, 11), +s.slice(11, 13));
    let utc = naiv - versatzMin(naiv - 3600000) * 60000; utc = naiv - versatzMin(utc) * 60000;
    return new Date(utc).toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z"; };
  const feed = async (m) => { const { feedTermine } = await import("../server/lib/kalenderfeed.mjs");
    const { baueICS } = await import("../server/funktionen/kalender.mjs");
    return baueICS(m.name, feedTermine(m, "a1", "2026-03-01", 330), new Date(Date.UTC(2026, 11, 3))); };

  it("W9-B1: Tabelle — Tabellenwerte selbst: Berliner Ortszeit und UTC passen zueinander (Intl-Orakel)", () => {
    for (const [d, , a, b, oa, ob] of FAELLE) expect([ortNachUTC(oa), ortNachUTC(ob)], d).toEqual([a, b]);
  });

  it("W9-B1: Tabelle — Datei (kalenderDatei) exakt in UTC, in jeder Gerätezeitzone", () => {
    const m = mitFaellen();
    for (const tz of ["UTC", "Europe/Berlin", "America/New_York", "Asia/Tokyo", "Australia/Sydney"]) {
      const z = inZone(tz, () => zeiten(KD.kalenderDatei(m, m.personen[0], FAELLE.map((f) => f[0]), { stempel: new Date(Date.UTC(2026, 11, 3)) })));
      expect(z, tz).toEqual(ERWARTET_UTC);
    }
  });

  it("W9-B1: Tabelle — Datei über beide Einstiege: „Kalender abonnieren“ (exportICS je Monat) und „Meine Schichten → Kalender“ (kalenderAbo)", () => {
    const m = mitFaellen();
    const telefon = {};
    for (const monat of [...new Set(FAELLE.map((f) => f[0].slice(0, 7)))]) {
      A(kontext(m, { ym: monat }).k).exportICS("a1");
      Object.assign(telefon, zeiten(letzter().inhalt));
    }
    expect(telefon).toEqual(ERWARTET_UTC);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-03-15T12:00:00Z"));                 // Fenster −30 … +364 Tage umfasst alle Fälle
      B(kontext(m).k).kalenderAbo("a1");
    } finally { vi.useRealTimers(); }
    expect(zeiten(letzter().inhalt)).toEqual(ERWARTET_UTC);
  });

  it("W9-B1: Tabelle — Abo (Serverfeed) mit TZID=Europe/Berlin exakt, VTIMEZONE mit den EU-Regeln", async () => {
    const t = await feed(mitFaellen());
    expect(feedZeiten(t)).toEqual(ERWARTET_ORT);
    const e = entfaltet(t);
    expect(e).toContain("BEGIN:VTIMEZONE\r\nTZID:Europe/Berlin\r\n");
    expect(e).toContain("TZOFFSETFROM:+0100\r\nTZOFFSETTO:+0200\r\nTZNAME:CEST\r\nDTSTART:19700329T020000\r\nRRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU\r\n");
    expect(e).toContain("TZOFFSETFROM:+0200\r\nTZOFFSETTO:+0100\r\nTZNAME:CET\r\nDTSTART:19701025T030000\r\nRRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU\r\n");
  });

  it("W9-B1: Gegenprobe — Datei und Feed nennen für dieselben Dienste dieselben Zeitpunkte (ganzer Zeitraum, Schichtfolge plus Nächte)", async () => {
    const m = mitFaellen();
    /* Schichtfolge (Früh/Spät) an den übrigen Tagen, dazu jeden dritten Tag Nacht. */
    for (let i = 0; i < 331; i++) { const d = tagPlus(i);
      if (!FAELLE.some((f) => f[0] === d)) { if (i % 3 === 0) m.abweichungen[`a1|${d}`] = "N"; else delete m.abweichungen[`a1|${d}`]; } }
    const tage = Array.from({ length: 331 }, (_, i) => tagPlus(i));
    const datei = zeiten(KD.kalenderDatei(m, m.personen[0], tage));
    const ausFeed = Object.fromEntries(Object.entries(feedZeiten(await feed(m))).map(([d, [a, b]]) => [d, [ortNachUTC(a), ortNachUTC(b)]]));
    expect(Object.keys(ausFeed).length).toBeGreaterThan(250);
    expect(datei).toEqual(ausFeed);
    for (const [d] of FAELLE) expect(datei[d], d).toEqual(ERWARTET_UTC[d]);
  });

  it("Faltung trennt nie ein Zeichen (Umlaute, mehrbyte)", () => {
    const z = KD.icsZeile(`SUMMARY:${"Ä".repeat(100)}`);
    for (const teil of z.split("\r\n")) expect(new TextEncoder().encode(teil).length).toBeLessThanOrEqual(75);
    expect(z.replace(/\r\n /g, "")).toBe(`SUMMARY:${"Ä".repeat(100)}`);
  });
});

describe("B. CSV: Zeichensatz, Formelschutz, eigener Betrieb, Dateinamen", () => {
  it("Monatsplan-CSV: BOM, Umlaute, Formelschutz für Namen und Einheit, nur Personen des Betriebs", () => {
    const m = betrieb();
    A(kontext(m).k).exportCSV();
    const d = letzter();
    expect(d.name).toBe(`dienstplan_${ym}.csv`);
    expect(d.inhalt.startsWith("﻿")).toBe(true);
    expect(d.inhalt).toContain("Jürgen");
    expect(d.inhalt).toContain("'@Station Größe");
    expect(d.inhalt).toContain("\"'=HYPERLINK(\"\"http://x\"\")\"");
    expect(d.inhalt).not.toMatch(/(^|;)[=+@-]/m);
    expect(d.inhalt.split("\n")).toHaveLength(3);
  });

  it("Lohnausgabe (DATEV) und Zuschläge: BOM, Formelschutz der Personalnummer", () => {
    const m = betrieb();
    const csv = FL.datevCSV(m, ym);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).not.toMatch(/(^|;)[=+@-]/m);
    A(kontext(m).k).exportZuschlaege(ym);
    const z = letzter();
    expect(z.inhalt.startsWith("﻿")).toBe(true);
    expect(z.inhalt).not.toMatch(/(^|;)[=+@]/m);
  });

  it("Dateinamen behalten Umlaute (Datenmitnahme, Lohnausgabe) — vorher wurde „Süd“ zu „S_d“", () => {
    const m = betrieb();
    expect(FL.lohnausgabeDateiname(m, "2020-01", "csv")).toBe("lohnausgabe_Haus_Süd_Station_3_EG_2020-01.csv");
    expect(FL.lohnausgabeDateiname({ ...m, name: "Nachtrag3" }, "2020-01", "csv")).toBe("lohnausgabe_Nachtrag3_2020-01.csv");
    S(kontext(m).k).exportTabelle("personen", [{ name: "Jürgen" }]);
    expect(letzter().name).toBe("Haus_Süd_Station_3_EG_personen.csv");
    expect(letzter().typ).toBe("text/csv;charset=utf-8");
  });
});

describe("C. Datenmitnahme robust", () => {
  it("fehlende optionale Listen (Abwesenheiten, Anfragen, Qualifikationen, Erfassung): kein Absturz, alle Dateien", () => {
    const m = betrieb();
    delete m.abwesenheiten; delete m.anfragen; delete m.erfassung; delete m.qualifikationen;
    delete m.personen[1].qualifikationen;
    const t = FL.vollExport(m);
    expect(t.personen).toHaveLength(2);
    expect(t.abwesenheiten).toEqual([]);
    const { k, meldungen } = kontext(m);
    const vorher = DOWNLOADS.length;
    S(k).exportAlles();
    expect(DOWNLOADS.length - vorher).toBeGreaterThanOrEqual(2);
    for (const d of DOWNLOADS.slice(vorher)) {
      expect(d.inhalt.startsWith("﻿")).toBe(true);
      expect(d.inhalt).not.toMatch(/(^|;)[=+@-]/m);
    }
    expect(meldungen.join(" ")).toMatch(/Dateien ausgegeben/);
  });
});

describe("D. Auskunft nach Art. 15 in der Oberfläche: vom Server", () => {
  it("Leitung (Datenschutz → Auskunft erzeugen): GET /api/auskunft?person=…, Datei ist die Serverantwort", async () => {
    const m = betrieb();
    SP_AUSKUNFT.mockReset();
    SP_AUSKUNFT.mockResolvedValue({ format: "centric-auskunft", person: { id: "a1", vorname: "Jürgen" }, stempel: [] });
    const { k, meldungen } = kontext(m);
    await A(k).datenauskunft("a1");
    expect(SP_AUSKUNFT).toHaveBeenCalledWith("a1");
    const d = letzter();
    expect(d.typ).toBe("application/json;charset=utf-8");
    expect(d.name).toMatch(/^auskunft-a1-\d{4}-\d{2}-\d{2}\.json$/);
    expect(JSON.parse(d.inhalt)).toMatchObject({ format: "centric-auskunft", person: { vorname: "Jürgen" } });
    expect(meldungen.join(" ")).toMatch(/Auskunft/);
  });

  it("Server lehnt ab: Meldung mit dem Grund, keine (unvollständige) Datei aus dem Browser", async () => {
    const m = betrieb();
    SP_AUSKUNFT.mockReset();
    SP_AUSKUNFT.mockRejectedValue(new Error("Auskunft über andere Personen erstellt nur die Leitung."));
    const { k, meldungen } = kontext(m);
    const vorher = DOWNLOADS.length;
    await A(k).datenauskunft("a2");
    expect(DOWNLOADS.length).toBe(vorher);
    expect(meldungen.join(" ")).toMatch(/nur die Leitung/);
  });

  it("eigene Auskunft (Einstellungen → Deine Daten): ohne Personenangabe, also die eigene Person der Sitzung", async () => {
    const m = betrieb();
    SP_AUSKUNFT.mockReset();
    SP_AUSKUNFT.mockResolvedValue({ format: "centric-auskunft", person: { id: "a1" } });
    const { k, meldungen } = kontext(m);
    await E(k).auskunftErzeugen("a1");
    expect(SP_AUSKUNFT).toHaveBeenCalledWith(undefined);
    expect(letzter().name).toMatch(/^auskunft-a1-\d{4}-\d{2}-\d{2}\.json$/);
    expect(meldungen.join(" ")).toMatch(/Auskunft/);
  });
});

describe("F. Aushang", () => {
  it("maskiert Freitext, nennt keine Personen", () => {
    const m = betrieb();
    m.name = "<script>alert(1)</script> Haus";
    const html = aushangHtml({ m, e: m.einheiten[0], ym2: ym, einheitId: "e1", fg: null });
    expect(html).not.toContain("<script>alert");
    expect(html).toContain("&lt;script&gt;");
    for (const p of m.personen) { expect(html).not.toContain(p.vorname); expect(html).not.toContain("Müßig"); }
    expect(html).toContain('<meta charset="utf-8">');
  });
});

/* ------------------------------------------------------------ Server */

describe("E. Server: Auskunft und Vollausgabe je Rolle, Grenze Betrieb", () => {
  const WIRT = "127.0.0.1:3000";
  let wurzel, daten, laden, nr = 0;
  const T = {};
  const anfrage = async (pfad, { methode = "GET", rumpf, token } = {}) => {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.57.${Math.floor(nr / 250)}.${nr % 250}` };
    if (methode !== "GET") kopf["content-type"] = "application/json";
    if (token) kopf.authorization = `Bearer ${token}`;
    const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
    const text = await a.text();
    let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
    return { status: a.status, text, typ: a.headers.get("content-type"), dispo: a.headers.get("content-disposition"), d };
  };
  const person = (id, rolle, vorname, nachname) => ({ id, vorname, nachname, rolle, bereich: "ALLE", status: "aktiv",
    eintritt: "2020-01-01", wochenstunden: 39, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [] });
  const mandant = (id, personen) => ({ id, name: `Haus ${id}`, status: "aktiv", einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }], qualifikationen: [], personen,
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [] });

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w5-export-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ZUSTAND = `${wurzel}-zustand`;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-w5-export-0123456789abcdef";
    for (const v of ["CENTRIC_ZWEIFAKTOR_PFLICHT", "CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT", "CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT"]) delete process.env[v];
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    daten = (await import("../server/funktionen/daten.mjs")).default;
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    const Bs = await import("../server/lib/bestand.mjs");
    await Bs.bestandSchreiben(laden(), "w5x", { version: 9, mandanten: [
      mandant("m1", [person("l1", "leitung", "Lea", "Leitung"), person("a1", "mitarbeiter", "Jürgen", "Müßig"), person("a2", "mitarbeiter", "Zoë", "Andere")]),
      mandant("m2", [person("f1", "mitarbeiter", "Fremd", "Ganzfremd"), person("fl", "leitung", "Fremde", "Leitung")])] }, { durch: "W5" });
    const zugaenge = { L1: ["W5EX-LEIT-0001", "leitung", "l1", "m1"], A1: ["W5EX-MITA-0002", "mitarbeiter", "a1", "m1"],
      FL: ["W5EX-FREM-0003", "leitung", "fl", "m2"], BE: ["W5EX-BETR-0004", "betreiber", null, null] };
    for (const [n, [code, rolle, pers, mid]] of Object.entries(zugaenge)) {
      await kontoSchreiben(laden(), ablageSchluessel(code), { name: n, bestand: "w5x", rolle, person: pers, betrieb: mid === "m2" ? 1 : 0,
        ...(mid ? { mandantId: mid } : {}), angelegt: "2026-01-01T00:00:00.000Z" });
      const a = await anfrage("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } });
      expect(a.d.token, `${n}: ${a.text}`).toBeTruthy();
      T[n] = a.d.token;
    }
  }, LIMIT);
  afterAll(async () => {
    await rm(wurzel, { recursive: true, force: true });
    await rm(`${wurzel}-zustand`, { recursive: true, force: true });
  });

  it("eigene Auskunft: JSON in UTF-8 mit Umlauten, als Datei, nur die eigene Person", async () => {
    const r = await anfrage("/api/auskunft", { token: T.A1 });
    expect(r.status, r.text).toBe(200);
    expect(r.typ).toMatch(/application\/json; ?charset=utf-8/i);
    expect(r.dispo).toMatch(/^attachment; filename="auskunft-a1-\d{4}-\d{2}-\d{2}\.json"$/);
    expect(r.text).toContain("Müßig");
    expect(r.text).not.toContain("Andere");
    expect(r.text).not.toContain("Ganzfremd");
  }, LIMIT);

  it("Leitung: Auskunft über eine Person des eigenen Betriebs ja, über eine Person eines fremden Betriebs nichts", async () => {
    expect((await anfrage("/api/auskunft?person=a1", { token: T.L1 })).status).toBe(200);
    const fremd = await anfrage("/api/auskunft?person=f1", { token: T.L1 });
    expect(fremd.status).toBe(404);
    expect(fremd.text).not.toContain("Ganzfremd");
    const umgekehrt = await anfrage("/api/auskunft?person=a1", { token: T.FL });
    expect(umgekehrt.status).toBe(404);
    expect(umgekehrt.text).not.toContain("Müßig");
  }, LIMIT);

  it("Beschäftigte über andere: 403; Betreiber: 403", async () => {
    const r = await anfrage("/api/auskunft?person=a2", { token: T.A1 });
    expect(r.status).toBe(403);
    expect(r.text).not.toContain("Andere");
    expect((await anfrage("/api/auskunft", { token: T.BE })).status).toBe(403);
  }, LIMIT);

  it("Vollausgabe: nur die Leitung, nur der eigene Betrieb", async () => {
    const { vollausgabeFreigabeEinrichten } = await import("./hilfen/vollausgabe-freigabe.mjs");
    expect((await anfrage("/api/vollausgabe", { token: T.L1 })).status).toBe(403);
    const va = await vollausgabeFreigabeEinrichten(laden(), { raum: "w5x", mandantId: "m1" });
    const r = await anfrage(`/api/vollausgabe?${va.qs}`, { token: T.L1 });
    expect(r.status, r.text).toBe(200);
    expect(r.d.bestand.mandanten.map((x) => x.id)).toEqual(["m1"]);
    expect(r.text).not.toContain("Ganzfremd");
    expect((await anfrage("/api/vollausgabe", { token: T.A1 })).status).toBe(403);
  }, LIMIT);
});
