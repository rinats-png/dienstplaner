/* ==========================================================================
   EXPORTWEGE ENDE ZU ENDE (W5, 2026-12-03)

   Jeder Ausgabeweg der Oberfläche und die Auskunft des Servers:
     A. Kalenderdatei — „Kalender abonnieren“ am Telefon (exportICS) und „Meine
        Schichten → Kalender“ (kalenderAbo): RFC 5545 (maskierte TEXT-Werte,
        DTSTAMP in jedem VEVENT, gefaltete Zeilen ≤ 75 Oktette, kein
        „undefined“, 24:00 als Mitternacht des Folgetags).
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
// zeit-ok: Kalenderdateien umfassen Tage ab heute bzw. den laufenden Monat; geprüft werden Form und Textfelder, keine Daten. Der Serverteil stempelt Auskünfte mit der Wanduhr.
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
    expect(FL.lohnausgabeDateiname(m, ym, "csv")).toBe(`lohnausgabe_Haus_Süd_Station_3_EG_${ym}.csv`);
    expect(FL.lohnausgabeDateiname({ ...m, name: "Nachtrag3" }, ym, "csv")).toBe(`lohnausgabe_Nachtrag3_${ym}.csv`);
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
  let wurzel, daten, nr = 0;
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
    const laden = () => getStore({ name: "centric", consistency: "strong" });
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
    const r = await anfrage("/api/vollausgabe", { token: T.L1 });
    expect(r.status, r.text).toBe(200);
    expect(r.d.bestand.mandanten.map((x) => x.id)).toEqual(["m1"]);
    expect(r.text).not.toContain("Ganzfremd");
    expect((await anfrage("/api/vollausgabe", { token: T.A1 })).status).toBe(403);
  }, LIMIT);
});
