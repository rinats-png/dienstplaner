/* ==========================================================================
   W189 (F31 b, Variante 2, dunkel hinter CENTRIC_PLAN_NACHTRAG): vergangene Abweichungen (vor gestern) nur mit
   Plan-Nachtrag (Grund je Zelle, Nachtragsprotokoll), im abgeschlossenen Monat nur über die Korrekturrevision.
   Schreibwege: Voll-PUT, Teilweg, Stapel (mehrere Zellen in einem Speichervorgang). Import und Schichtmodell-Übernahme
   schreiben keine Abweichungen (lib/import/uebernahme.mjs BETRIEB_GEAENDERT_ERLAUBT; schichtuebernahme.mjs
   historischeSperre) und sind deshalb nicht betroffen. Schalter aus: unverändert (bytegleich).
   Harness wie pruefungen/w167-dienstart-loeschen.test.js (Temp-Ordner, nur synthetische Daten).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { plusTage } from "../server/lib/schichtmodell-kern.mjs";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";
import { imWirkungsRaum } from "../server/lib/wirkungsraum.mjs";
import { planNachtragAn } from "../server/lib/schalter.mjs";
import { planNachtragPruefen, nachtragFormFehler, nachtragsfeldSetzen, ABWEICHUNG_VERGANGEN, NACHTRAG_FELD } from "../server/lib/plan-nachtrag.mjs";

const N = "CENTRIC_PLAN_NACHTRAG";
const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (...t) => readFile(path.join(WURZEL, ...t), "utf8");
const HEUTE = heuteBerlin();
const GESTERN = plusTage(HEUTE, -1), VORGESTERN = plusTage(HEUTE, -2), MORGEN = plusTage(HEUTE, 1);
const ZU = "2026-01-07";                                                      // im abgeschlossenen Monat 2026-01
const kopie = (x) => JSON.parse(JSON.stringify(x));

describe("W189: Schalter CENTRIC_PLAN_NACHTRAG", () => {
  afterEach(() => { delete process.env[N]; });
  it("aus ohne Angabe und bei jedem Wert außer genau „true“", () => {
    expect(planNachtragAn()).toBe(false);
    for (const w of ["", "1", "TRUE", " true", "true ", "ja", "an", "false"]) { process.env[N] = w; expect(planNachtragAn(), w).toBe(false); }
    process.env[N] = "true";
    expect(planNachtragAn()).toBe(true);
  });
  it("registriert: Register (schalter-aus), Betriebshandbuch (aus), .env.example (auskommentiert), Härtungs-Soll, Inventur-Konsole", async () => {
    const reg = JSON.parse(await lies("docs", "acc45", "RELEASE-SCHALTER.json")).variablen;
    expect(reg[N] && reg[N].klasse).toBe("schalter-aus");
    const zeile = (await lies("docs", "BETRIEBSHANDBUCH.md")).split("\n").find((z) => z.startsWith(`| \`${N}\` |`));
    expect(zeile).toMatch(/\| aus \| ja \(auskommentiert\) \|$/);
    const env = (await lies(".env.example")).split("\n");
    expect(env).toContain(`# ${N}=true`);
    expect(env.some((z) => z.startsWith(`${N}=`))).toBe(false);
    expect(await lies("deploy", "haertung-soll.json")).toContain(`"${N}"`);
    expect((await lies("deploy", "inventur-konsole.sh")).split("\n")).toContain(N);
  });
});

describe("W189: planNachtragPruefen (Bibliothek)", () => {
  const alt = (extra = {}) => ({ id: "m1", abweichungen: { [`m0|${VORGESTERN}`]: "F", [`m0|${GESTERN}`]: "F", [`m0|${ZU}`]: "F" }, ...extra });
  const o = (x = {}) => ({ heute: HEUTE, am: "2026-12-05T10:00:00.000Z", von: "l1", ...x });
  it("heute, gestern und künftig: frei, kein Eintrag", () => {
    const n = alt(); n.abweichungen = { ...n.abweichungen, [`m0|${GESTERN}`]: "N", [`m0|${HEUTE}`]: "F", [`m0|${MORGEN}`]: "-" };
    expect(planNachtragPruefen(alt(), n, o())).toEqual({ eintraege: [] });
  });
  it("vor gestern ohne Grund (ändern oder löschen): Absage ABWEICHUNG_VERGANGEN", () => {
    for (const aendern of [(m) => { m.abweichungen[`m0|${VORGESTERN}`] = "N"; }, (m) => { delete m.abweichungen[`m0|${VORGESTERN}`]; },
      (m) => { m.abweichungen[`m1|${VORGESTERN}`] = "F"; }]) {
      const n = kopie(alt()); aendern(n);
      const r = planNachtragPruefen(alt(), n, o());
      expect(r.absage && r.absage.code).toBe(ABWEICHUNG_VERGANGEN);
      expect(r.absage.status).toBe(409);
      expect(r.absage.tag).toBe(VORGESTERN);
    }
    const n = kopie(alt()); n.abweichungen[`m0|${VORGESTERN}`] = "N";
    expect(planNachtragPruefen(alt(), n, o({ nachtrag: { [`m0|${VORGESTERN}`]: "   " } })).absage.code).toBe(ABWEICHUNG_VERGANGEN);
    expect(planNachtragPruefen(alt(), n, o({ nachtrag: { [`m1|${VORGESTERN}`]: "anderer" } })).absage.code).toBe(ABWEICHUNG_VERGANGEN);
  });
  it("mit Grund: Eintrag mit wann, wer, Zelle, alt → neu (nur Code), Grund auf 200 Zeichen", () => {
    const n = kopie(alt()); n.abweichungen[`m0|${VORGESTERN}`] = { art: "frei", notiz: "Freitext eines Dritten" };
    const r = planNachtragPruefen(alt(), n, o({ nachtrag: { [`m0|${VORGESTERN}`]: `  ${"x".repeat(300)}  ` } }));
    expect(r.eintraege).toEqual([{ am: "2026-12-05T10:00:00.000Z", von: "l1", k: `m0|${VORGESTERN}`, alt: "F", neu: "(Eintrag)", grund: "x".repeat(200) }]);
    const d = kopie(alt()); delete d.abweichungen[`m0|${VORGESTERN}`];
    expect(planNachtragPruefen(alt(), d, o({ nachtrag: { [`m0|${VORGESTERN}`]: "Tausch vergessen" } })).eintraege[0]).toMatchObject({ alt: "F", neu: null });
  });
  it("abgeschlossener Monat: auch mit Grund nur über die Korrekturrevision; läuft sie, frei", () => {
    const zu = { monatsabschluss: { "2026-01": { abgeschlossen: true } } };
    const n = kopie(alt(zu)); n.abweichungen[`m0|${ZU}`] = "-";
    const r = planNachtragPruefen(alt(zu), n, o({ nachtrag: { [`m0|${ZU}`]: "Grund" } }));
    expect(r.absage).toMatchObject({ code: ABWEICHUNG_VERGANGEN, monat: "2026-01", tag: ZU });
    expect(r.absage.grund).toMatch(/Korrekturrevision/);
    const kor = { monatsabschluss: { "2026-01": { abgeschlossen: true, korrektur: { offen: true } } } };
    expect(planNachtragPruefen(alt(kor), { ...kopie(alt(kor)), abweichungen: n.abweichungen }, o())).toEqual({ eintraege: [] });
  });
  it("Löschlauf nach Fristablauf (volle Rolle): Löschen ohne Nachtrag; Ändern nicht", () => {
    const sehrAlt = { id: "m1", abweichungen: { "m0|2020-01-07": "F" } };
    expect(planNachtragPruefen(sehrAlt, { id: "m1", abweichungen: {} }, o({ loeschlauf: true }))).toEqual({ eintraege: [] });
    expect(planNachtragPruefen(sehrAlt, { id: "m1", abweichungen: {} }, o()).absage.code).toBe(ABWEICHUNG_VERGANGEN);
    expect(planNachtragPruefen(sehrAlt, { id: "m1", abweichungen: { "m0|2020-01-07": "N" } }, o({ loeschlauf: true })).absage.code).toBe(ABWEICHUNG_VERGANGEN);
  });
  it("ohne mitgeschickte Abweichungen: nichts zu prüfen", () => {
    expect(planNachtragPruefen(alt(), { id: "m1", personen: [] }, o())).toEqual({ eintraege: [] });
  });
  it("Form des Nachtrags; Serverfeld nur aus dem gespeicherten Stand", () => {
    expect(nachtragFormFehler(undefined)).toBeNull();
    expect(nachtragFormFehler({ [`m0|${VORGESTERN}`]: "ok" })).toBeNull();
    for (const f of [[], "x", { "m0|kein-tag": "g" }, { [`m0|${VORGESTERN}`]: 3 }, { [`m0|${VORGESTERN}`]: "" }]) expect(nachtragFormFehler(f), JSON.stringify(f)).toBeTruthy();
    expect(nachtragsfeldSetzen({ id: "m1" }, { id: "m1", [NACHTRAG_FELD]: [{ gefaelscht: true }] })).toEqual({ id: "m1" });
    expect(nachtragsfeldSetzen({ id: "m1", [NACHTRAG_FELD]: [1] }, { id: "m1", [NACHTRAG_FELD]: [] }, [2])).toEqual({ id: "m1", [NACHTRAG_FELD]: [1, 2] });
  });
});

/* ------------------------------ über HTTP ------------------------------ */
const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, B, G, sitzungAnlegen;
let nr = 0;
async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.79.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await imWirkungsRaum(null, () => daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {}));
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
const person = (id, rolle, einheit) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit, status: "aktiv", geburtstag: "1980-01-01",
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], telefon: "0", email: `${id}@example.org`, personalnummer: `PN-${id}` });
function bestand() {
  const betrieb = (id) => ({
    id, name: "Haus", branche: "pflege", bundesland: "BE", einheitLabel: "Wohnbereich", status: "aktiv", stichtag: null, laeuftAb: null, pakete: [], matrix: null,
    einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
    dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 }],
    zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"], vorlage: null }, anker: "2026-01-05",
    zuschlaege: [], einstellungen: { ruhezeit: 11, maxFolge: 6 }, rollennamen: {}, briefing: [], aufgaben: [], qualifikationen: [],
    genehmigungsstufen: [], tarifwerk: null, version: 9, stand: 1,
    personen: [person("m0", "mitarbeiter", "e1"), person("p1", "planer", "ALLE"), person("l1", "leitung", "ALLE")],
    abweichungen: { [`m0|${VORGESTERN}`]: "F", [`m0|${GESTERN}`]: "F", [`m0|${ZU}`]: "F", "m0|2026-02-03": "F" },
    planstaende: {}, freigaben: {}, unterschreitungen: [], belegung: {}, therapie: {}, aushang: [],
    monatsabschluss: { "2026-01": { abgeschlossen: true, am: "2026-02-01T00:00:00.000Z", wer: "l1", verlauf: [] } },
    istEingefroren: {}, standorte: [], abwesenheiten: [], krankmeldungen: [], anfragen: [], wuensche: [], einspruenge: [], ausschreibungen: [],
    selbstplanung: [], nachrichten: [], notrufe: [], erfassung: {}, einstempeln: {}, fahrzeiten: {}, checks: {}, ansichten: {},
    kompetenzen: [], einarbeitung: [], aenderungen: [], bestaetigungen: [], dienstbuch: [], uebergaben: [], protokoll: [],
    notizen: {}, tagesnotizen: {}, tarif: "pro", seit: "2026-01-01", preisgestaltung: {}, kontakt: "k@example.org",
  });
  return { version: 9, stand: 1, mandanten: [betrieb("m1")] };
}
let raumNr = 0;
async function neuerRaum() {
  const raum = `w189-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(bestand())), { durch: "Pruefung" });
  const token = {};
  for (const [k, rolle, p] of [["LT", "leitung", "l1"], ["PL", "planer", "p1"], ["MA", "mitarbeiter", "m0"]])
    token[k] = (await sitzungAnlegen({ bestand: raum, name: `V N${p}`, rolle, person: p, betrieb: 0, mandantId: "m1", einheit: null }, 2 * 3600 * 1000)).token;
  return { raum, token };
}
const gespeichert = async (raum) => (await B.bestandLesenStreng(laden(), raum)).bestand;
async function put(token, aendern, extra = {}) {
  const g = await anfrage("/api/bestand", { token });
  expect(g.status).toBe(200);
  const rumpf = { bestand: kopie(g.bestand), etag: g.etag, durch: "Pruefung", ...extra };
  aendern(rumpf.bestand.mandanten[0]);
  return anfrage("/api/bestand", { methode: "PUT", token, rumpf });
}
async function teile(token, zellen, extra = {}) {
  const g = await anfrage("/api/bestand", { token });
  return anfrage("/api/bestand/teile", { methode: "POST", token, rumpf: { format: 1, epoche: g.teile.epoche, durch: "Pruefung", zellen, ...extra } });
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w189-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
});
afterAll(async () => {
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  delete process.env[N];
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("W189: Schreibwege mit Schalter an", () => {
  beforeAll(() => { process.env[N] = "true"; });
  afterAll(() => { delete process.env[N]; });

  it("Voll-PUT: vergangene Zelle löschen ohne Nachtrag → 409 ABWEICHUNG_VERGANGEN, nichts gespeichert", async () => {
    const { raum, token } = await neuerRaum();
    const vorher = await gespeichert(raum);
    for (const k of ["LT", "PL"]) {
      const a = await put(token[k], (m) => { delete m.abweichungen[`m0|${VORGESTERN}`]; });
      expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(409);
      expect(a.code).toBe(ABWEICHUNG_VERGANGEN);
      expect(a.tag).toBe(VORGESTERN);
    }
    expect(await gespeichert(raum)).toEqual(vorher);
  });
  it("Voll-PUT mit Nachtrag: gespeichert, Eintrag im Nachtragsprotokoll; nur Leitung/Planung sehen das Protokoll", async () => {
    const { raum, token } = await neuerRaum();
    const a = await put(token.LT, (m) => { m.abweichungen[`m0|${VORGESTERN}`] = "-"; }, { nachtrag: { [`m0|${VORGESTERN}`]: "Tausch nachgetragen" } });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
    const m = (await gespeichert(raum)).mandanten[0];
    expect(m.abweichungen[`m0|${VORGESTERN}`]).toBe("-");
    expect(m[NACHTRAG_FELD]).toHaveLength(1);
    expect(m[NACHTRAG_FELD][0]).toMatchObject({ von: "l1", k: `m0|${VORGESTERN}`, alt: "F", neu: "-", grund: "Tausch nachgetragen" });
    expect(Date.parse(m[NACHTRAG_FELD][0].am)).toBeGreaterThan(0);
    const pl = await anfrage("/api/bestand", { token: token.PL });
    expect(pl.bestand.mandanten[0][NACHTRAG_FELD]).toHaveLength(1);
    const ma = await anfrage("/api/bestand", { token: token.MA });
    expect(ma.status).toBe(200);
    expect(ma.bestand.mandanten[0][NACHTRAG_FELD]).toBeUndefined();
  });
  /* Opus-Korrektur (Umgehung in zwei Schritten): erst die vergangene Abweichung umschreiben, dann die Dienstart löschen. Mit
     Schalter steht der alte Wert im Nachtragsprotokoll (nur vom Server geschrieben) — er zählt als vergangener Bezug. */
  it("Umgehung in zwei Schritten: Bezug im Nachtragsprotokoll sperrt das Löschen der Dienstart (archivierbar)", async () => {
    const { raum, token } = await neuerRaum();
    const VOR5 = plusTage(HEUTE, -5);                                          // ohne Nachbarn (Ruhezeit), vor gestern
    expect((await put(token.LT, (m) => { m.abweichungen[`m0|${VOR5}`] = "N"; }, { nachtrag: { [`m0|${VOR5}`]: "Nacht nachgetragen" } })).status).toBe(200);
    expect((await put(token.LT, (m) => { m.abweichungen[`m0|${VOR5}`] = "-"; }, { nachtrag: { [`m0|${VOR5}`]: "doch frei" } })).status).toBe(200);
    expect(Object.values((await gespeichert(raum)).mandanten[0].abweichungen)).not.toContain("N"); // kollision-ok: fester Dienstartcode als Zellwert, keine Zufallskennung
    expect((await gespeichert(raum)).mandanten[0][NACHTRAG_FELD]).toHaveLength(2);
    const vorher = await gespeichert(raum);
    const a = await put(token.LT, (m) => { m.dienstarten = m.dienstarten.filter((d) => d.id !== "N"); });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(403);
    expect(a.code).toBe("DIENSTART_VERWENDET");
    expect(a.archivierbar).toBe(true);
    expect(a.bezuege).toContainEqual({ art: "einteilung", personId: "m0", tag: VOR5 });
    expect(await gespeichert(raum)).toEqual(vorher);
    expect((await put(token.LT, (m) => { m.dienstarten.find((d) => d.id === "N").archiviert = true; })).status).toBe(200);
  });
  it("das Nachtragsprotokoll kann kein Client schreiben, ändern oder leeren", async () => {
    const { raum, token } = await neuerRaum();
    await put(token.LT, (m) => { m.abweichungen[`m0|${VORGESTERN}`] = "-"; }, { nachtrag: { [`m0|${VORGESTERN}`]: "echt" } });
    const echt = (await gespeichert(raum)).mandanten[0][NACHTRAG_FELD];
    for (const f of [[], [{ grund: "gefälscht" }]]) {
      const a = await put(token.LT, (m) => { m[NACHTRAG_FELD] = f; m.abweichungen[`m0|${MORGEN}`] = "F"; delete m.abweichungen[`m0|${MORGEN}`]; });
      expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
      expect((await gespeichert(raum)).mandanten[0][NACHTRAG_FELD]).toEqual(echt);
    }
  });
  it("gestern und heute bleiben ohne Nachtrag änderbar (Nachtdienste)", async () => {
    const { raum, token } = await neuerRaum();
    const a = await put(token.PL, (m) => { m.abweichungen[`m0|${GESTERN}`] = "N"; m.abweichungen[`m0|${HEUTE}`] = "-"; });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
    const m = (await gespeichert(raum)).mandanten[0];
    expect(m.abweichungen[`m0|${GESTERN}`]).toBe("N");
    expect(m[NACHTRAG_FELD]).toBeUndefined();
  });
  it("Stapel: mehrere vergangene Zellen, eine ohne Grund → 409 für alle; mit allen Gründen → je Zelle ein Eintrag", async () => {
    const { raum, token } = await neuerRaum();
    const vorher = await gespeichert(raum);
    const aendern = (m) => { m.abweichungen[`m0|${VORGESTERN}`] = "-"; m.abweichungen["m0|2026-02-03"] = "-"; };
    const a = await put(token.LT, aendern, { nachtrag: { [`m0|${VORGESTERN}`]: "eins" } });
    expect(a.status).toBe(409);
    expect(a.tag).toBe("2026-02-03");
    expect(await gespeichert(raum)).toEqual(vorher);
    const b = await put(token.LT, aendern, { nachtrag: { [`m0|${VORGESTERN}`]: "eins", "m0|2026-02-03": "zwei" } });
    expect(b.status, JSON.stringify(b).slice(0, 300)).toBe(200);
    expect((await gespeichert(raum)).mandanten[0][NACHTRAG_FELD].map((e) => e.grund).sort()).toEqual(["eins", "zwei"]);
  });
  it("Grenze am Monatsabschluss: im abgeschlossenen Monat auch mit Nachtrag 409 (Korrekturrevision)", async () => {
    const { raum, token } = await neuerRaum();
    const vorher = await gespeichert(raum);
    const a = await put(token.LT, (m) => { delete m.abweichungen[`m0|${ZU}`]; }, { nachtrag: { [`m0|${ZU}`]: "bitte" } });
    expect(a.status).toBe(409);
    expect(a).toMatchObject({ code: ABWEICHUNG_VERGANGEN, monat: "2026-01" });
    expect(a.text).toMatch(/Korrekturrevision/);
    expect(await gespeichert(raum)).toEqual(vorher);
  });
  it("Teilweg: Zelle ohne Nachtrag 409, mit Nachtrag gespeichert; Form wird geprüft", async () => {
    const { raum, token } = await neuerRaum();
    const z = [{ feld: "abweichungen", k: `m0|${VORGESTERN}`, alt: "F", neu: "-" }];
    const a = await teile(token.LT, z);
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(409);
    expect(a.code).toBe(ABWEICHUNG_VERGANGEN);
    const f = await teile(token.LT, z, { nachtrag: { [`m0|${VORGESTERN}`]: 7 } });
    expect(f.status).toBe(422);
    expect(f.code).toBe("NACHTRAG_UNGUELTIG");
    const b = await teile(token.LT, z, { nachtrag: { [`m0|${VORGESTERN}`]: "Teilweg" } });
    expect(b.status, JSON.stringify(b).slice(0, 300)).toBe(200);
    const m = (await gespeichert(raum)).mandanten[0];
    expect(m.abweichungen[`m0|${VORGESTERN}`]).toBe("-");
    expect(m[NACHTRAG_FELD][0]).toMatchObject({ k: `m0|${VORGESTERN}`, alt: "F", neu: "-", grund: "Teilweg" });
  });
});

describe("W189: Schalter aus — unverändert", () => {
  it("vergangene Zelle löschen geht wie bisher, ohne Feld; Teilweg kennt `nachtrag` nicht", async () => {
    delete process.env[N];
    const { raum, token } = await neuerRaum();
    const vorher = await gespeichert(raum);
    const a = await put(token.LT, (m) => { delete m.abweichungen[`m0|${VORGESTERN}`]; });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
    const nachher = await gespeichert(raum);
    const erwartet = kopie(vorher.mandanten[0]); delete erwartet.abweichungen[`m0|${VORGESTERN}`];
    const m = kopie(nachher.mandanten[0]);
    expect(Object.keys(m)).toEqual(Object.keys(erwartet).filter((k) => k in m));
    expect(m[NACHTRAG_FELD]).toBeUndefined();
    expect(m.abweichungen).toEqual(erwartet.abweichungen);
    const t = await teile(token.LT, [{ feld: "abweichungen", k: `m0|${GESTERN}`, alt: "F", neu: "N" }], { nachtrag: { [`m0|${GESTERN}`]: "x" } });
    expect(t.status).toBe(422);
    expect(String(t.text || t.fehler)).toMatch(/Unbekanntes Feld nachtrag/);
  });
});

/* ------------------- W189 (F31 a): Archivierung, ohne Schalter ------------------- */
describe("W189 (a): Dienstart archivieren und reaktivieren", () => {
  const da = (m, id) => m.dienstarten.find((d) => d.id === id);
  it("Leitung archiviert eine nur vergangen verwendete Dienstart: Verlauf vom Server, Historie unverändert, Planung sieht das Feld", async () => {
    const { raum, token } = await neuerRaum();
    const vorher = (await gespeichert(raum)).mandanten[0];
    const a = await put(token.LT, (m) => { da(m, "F").archiviert = true; da(m, "F").archivVerlauf = [{ aktion: "gefälscht" }]; });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
    const m = (await gespeichert(raum)).mandanten[0];
    expect(da(m, "F")).toMatchObject({ id: "F", name: "Früh", start: "06:00", archiviert: true });
    expect(da(m, "F").archivVerlauf).toHaveLength(1);
    expect(da(m, "F").archivVerlauf[0]).toMatchObject({ aktion: "archiviert", von: "l1" });
    expect(m.abweichungen).toEqual(vorher.abweichungen);
    const pl = await anfrage("/api/bestand", { token: token.PL });
    expect(da(pl.bestand.mandanten[0], "F").archiviert).toBe(true);
  });
  it("archiviert: keine neue Einteilung (Voll-PUT, Teilweg), keine Schichtfolge; bestehende bleiben", async () => {
    const { raum, token } = await neuerRaum();
    await put(token.LT, (m) => { da(m, "F").archiviert = true; });
    const vorher = await gespeichert(raum);
    const a = await put(token.PL, (m) => { m.abweichungen[`m0|${MORGEN}`] = "F"; });
    expect(a.status).toBe(409);
    expect(a.code).toBe("DIENSTART_ARCHIVIERT");
    const t = await teile(token.PL, [{ feld: "abweichungen", k: `m0|${MORGEN}`, alt: null, neu: "F" }]);
    expect([403, 409]).toContain(t.status);
    expect(t.code).toBe("DIENSTART_ARCHIVIERT");
    const z = await put(token.LT, (m) => { m.zyklus.tage = ["F", "-", "-", "-", "-", "-", "-"]; });
    expect(z.status).toBe(409);
    expect(z.code).toBe("DIENSTART_ARCHIVIERT");
    expect(await gespeichert(raum)).toEqual(vorher);
    const n = await put(token.PL, (m) => { m.abweichungen[`m0|${MORGEN}`] = "N"; });
    expect(n.status, JSON.stringify(n).slice(0, 300)).toBe(200);
  });
  it("Archivieren gesperrt bei Einteilung ab heute oder in der Schichtfolge", async () => {
    const { raum, token } = await neuerRaum();
    expect((await put(token.PL, (m) => { m.abweichungen[`m0|${MORGEN}`] = "N"; })).status).toBe(200);
    const vorher = await gespeichert(raum);
    const a = await put(token.LT, (m) => { da(m, "N").archiviert = true; });
    expect(a.status).toBe(409);
    expect(a.text).toMatch(/Erst umplanen, dann archivieren/);
    const b = await put(token.LT, (m) => { m.zyklus.tage = ["F", "-", "-", "-", "-", "-", "-"]; da(m, "F").archiviert = true; });
    expect(b.status).toBe(409);
    expect(b.text).toMatch(/Schichtfolge/);
    expect(await gespeichert(raum)).toEqual(vorher);
  });
  it("Reaktivieren mit zweitem Verlaufseintrag; ohne org.edit/pattern.edit kein Archivieren", async () => {
    const { raum, token } = await neuerRaum();
    await put(token.LT, (m) => { da(m, "F").archiviert = true; });
    const r = await put(token.PL, (m) => { delete da(m, "F").archiviert; });
    expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(200);
    const f = da((await gespeichert(raum)).mandanten[0], "F");
    expect(f.archiviert).toBeUndefined();
    expect(f.archivVerlauf.map((e) => [e.aktion, e.von])).toEqual([["archiviert", "l1"], ["reaktiviert", "p1"]]);
    const vorher = await gespeichert(raum);
    const ma = await put(token.MA, (m) => { if (Array.isArray(m.dienstarten) && da(m, "F")) da(m, "F").archiviert = true; else m.dienstarten = [{ id: "F", archiviert: true }]; });
    /* Beschäftigte schreiben Dienstarten nicht: die Zusammenführung verwirft die Änderung (200 ohne Wirkung) oder weist ab. */
    expect([200, 403]).toContain(ma.status);
    expect(da((await gespeichert(raum)).mandanten[0], "F")).toEqual(da(vorher.mandanten[0], "F"));
  });
  /* Opus-Korrektur: archivVerlauf trägt Personenkennungen (`von`) — nur Rollen mit org.edit/pattern.edit lesen ihn; die übrigen
     sehen weiter `archiviert` (Anzeige „archiviert“), aber nicht wer wann. Gespeichert bleibt der Verlauf unverändert. */
  it("archivVerlauf nur für org.edit/pattern.edit: Leitung und Planung ja; Beschäftigte, Betriebsrat, Schichtverantwortung nein", async () => {
    const { raum, token } = await neuerRaum();
    await put(token.LT, (m) => { da(m, "F").archiviert = true; });
    const br = (await sitzungAnlegen({ bestand: raum, name: "BR", rolle: "betriebsrat", person: null, betrieb: 0, mandantId: "m1", einheit: "ALLE" },
      2 * 3600 * 1000)).token;
    for (const [k, t] of [["LT", token.LT], ["PL", token.PL]]) {
      const g = await anfrage("/api/bestand", { token: t });
      expect(da(g.bestand.mandanten[0], "F").archivVerlauf, k).toHaveLength(1);
    }
    for (const [k, t] of [["MA", token.MA], ["BR", br]]) {
      const g = await anfrage("/api/bestand", { token: t });
      expect(g.status, k).toBe(200);
      const f = da(g.bestand.mandanten[0], "F");
      expect(f.archiviert, k).toBe(true);
      expect(f, k).not.toHaveProperty("archivVerlauf");
      expect(JSON.stringify(g.bestand.mandanten[0].dienstarten), k).not.toContain("archivVerlauf");
    }
    const { bestandFuerAntwort } = await import("../server/lib/rechte.mjs");
    const roh = await gespeichert(raum);
    roh.mandanten[0].personen.push(person("s1", "subplaner", "e1"));
    const sv = bestandFuerAntwort(kopie(roh), { rolle: "subplaner", person: "s1", betrieb: 0, mandantId: "m1", einheit: "e1" });
    expect(JSON.stringify(sv.mandanten[0].dienstarten)).not.toContain("archivVerlauf");
    expect(da(roh.mandanten[0], "F").archivVerlauf).toHaveLength(1);              // gespeichert unverändert
    /* Planung speichert ohne Verlauf in der Antwort nichts kaputt: der Server nimmt ihn aus dem gespeicherten Stand. */
    expect((await put(token.PL, (m) => { delete da(m, "F").archivVerlauf; m.abweichungen[`m0|${MORGEN}`] = "N"; })).status).toBe(200);
    expect(da((await gespeichert(raum)).mandanten[0], "F").archivVerlauf).toHaveLength(1);
  });
  it("Löschen mit nur vergangenen Bezügen: DIENSTART_VERWENDET verweist auf die Archivierung", async () => {
    const { token } = await neuerRaum();
    const a = await put(token.LT, (m) => { m.dienstarten = m.dienstarten.filter((d) => d.id !== "F"); });
    expect(a.status).toBe(403);
    expect(a.code).toBe("DIENSTART_VERWENDET");
    expect(a.archivierbar).toBe(true);
    expect(a.text).toMatch(/archivieren/);
  });
});

describe("W189 (a): Oberfläche — Auswahl und Anzeige", () => {
  it("archivierte Dienstarten werden für neue Einteilungen nicht angeboten; Anzeige mit Zusatz", async () => {
    const A = await import("../src/lib/dienstart-archiv.js");
    const liste = [{ id: "F", name: "Früh" }, { id: "X", name: "Alt", archiviert: true }];
    expect(A.waehlbareDienstarten(liste).map((d) => d.id)).toEqual(["F"]);
    expect(A.dienstartAnzeige(liste[1])).toBe("Alt (archiviert)");
    expect(A.dienstartAnzeige(liste[0])).toBe("Früh");
    const m = { zyklus: { tage: ["F"] }, abweichungen: { [`a|${VORGESTERN}`]: "X", [`a|${MORGEN}`]: "F" } };
    expect(A.nurVergangenVerwendet(m, "X", HEUTE)).toBe(true);
    expect(A.nurVergangenVerwendet(m, "F", HEUTE)).toBe(false);
    expect(A.nurVergangenVerwendet({ abweichungen: { [`a|${MORGEN}`]: "X" } }, "X", HEUTE)).toBe(false);
  });
  it("Selbstplanung: archivierte Dienstart nicht eintragbar", async () => {
    const { darfSelbstEintragen } = await import("../src/lib/selbstplanung.js");
    const m = { personen: [{ id: "a" }], dienstarten: [{ id: "X", archiviert: true }] };
    expect(darfSelbstEintragen(m, { status: "offen", monat: MORGEN.slice(0, 7) }, "a", MORGEN, "X")).toEqual({ darf: false, grund: "die Dienstart ist archiviert" });
  });
});

describe("W189 (a): Archivieren gesperrt, solange ein Schichtmodell die Dienstart nennt", () => {
  it("Bibliothek: Modell und Fassung werden mit Namen genannt; ohne Bezug frei", async () => {
    const { archivFehler: roh } = await import("../server/lib/dienstart-archiv.mjs");
    const { modelleMitDienstartBetrieb } = await import("../server/lib/schichtzuordnung.mjs");
    const archivFehler = (b, v, h) => roh(b, v, h, { modelleMit: modelleMitDienstartBetrieb });
    const alt = { id: "m1", dienstarten: [{ id: "F", name: "Früh" }, { id: "N", name: "Nacht" }], zyklus: { tage: ["-"] }, abweichungen: {},
      schichtmodelle: [{ id: "tag", name: "Tagmodell", tage: ["F", "-"] }, { id: "nacht", name: "Nachtmodell", tage: ["N", "N", "-"] }],
      schichtmodellFassungen: { tag: [{ ab: "2026-01-01", tage: ["N", "-"] }] } };
    const mit = (id) => ({ ...kopie(alt), dienstarten: alt.dienstarten.map((d) => (d.id === id ? { ...d, archiviert: true } : d)) });
    const f = archivFehler({ mandanten: [mit("F")] }, { mandanten: [alt] }, HEUTE);
    expect(f).toMatchObject({ code: "DIENSTART_ARCHIVIERT" });
    expect(f.grund).toMatch(/Schichtmodell.*„Tagmodell“/);
    expect(f.modelle).toEqual([{ id: "tag", name: "Tagmodell" }]);
    const n = archivFehler({ mandanten: [mit("N")] }, { mandanten: [alt] }, HEUTE);
    expect(n.modelle.map((x) => x.id).sort()).toEqual(["nacht", "tag"]);
    const ohne = { ...kopie(alt), schichtmodelle: [], schichtmodellFassungen: {} };
    expect(archivFehler({ mandanten: [{ ...ohne, dienstarten: mit("F").dienstarten }] }, { mandanten: [ohne] }, HEUTE)).toBeNull();
    /* Ein neues Modell mit einer schon archivierten Dienstart ist ebenso abgewiesen. */
    const a2 = { ...ohne, dienstarten: mit("F").dienstarten };
    expect(archivFehler({ mandanten: [{ ...kopie(a2), schichtmodelle: [{ id: "x", name: "Neu", tage: ["F"] }] }] }, { mandanten: [a2] }, HEUTE))
      .toMatchObject({ code: "DIENSTART_ARCHIVIERT" });
  });
});

describe("W189 (a): nur Modelle bzw. Fassungen mit Wirkung heute oder künftig sperren das Archivieren", () => {
  it("abgelöste Grundfassung und abgelöste Fassung sperren nicht; geltende und künftige Fassung sperren", async () => {
    const { archivFehler: roh } = await import("../server/lib/dienstart-archiv.mjs");
    const { modelleMitDienstartBetrieb } = await import("../server/lib/schichtzuordnung.mjs");
    const archivFehler = (b, v) => roh(b, v, HEUTE, { modelleMit: (x, id) => modelleMitDienstartBetrieb(x, id, HEUTE) });
    const ersterDiesMonat = `${HEUTE.slice(0, 7)}-01`;
    const naechster = (() => { const d = new Date(`${ersterDiesMonat}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 10); })();
    const basis = (fassungen) => ({ id: "m1", dienstarten: [{ id: "F", name: "Früh" }, { id: "A", name: "Alt" }, { id: "N", name: "Nacht" }],
      zyklus: { tage: ["-"] }, abweichungen: {},
      schichtmodelle: [{ id: "tag", name: "Tagmodell", tage: ["A", "-"], version: 1 }], schichtmodellFassungen: { tag: fassungen } });
    const arch = (m, id) => ({ ...kopie(m), dienstarten: m.dienstarten.map((d) => (d.id === id ? { ...d, archiviert: true } : d)) });
    /* Grundfassung „A“ abgelöst durch eine Fassung ab 2026-01-01 mit „F“; die ist abgelöst durch eine ab diesem Monat mit „N“. */
    const m = basis([{ gueltigAb: "2026-01-01", tage: ["F", "-"] }, { gueltigAb: ersterDiesMonat, tage: ["N", "-"] }]);
    expect(archivFehler({ mandanten: [arch(m, "A")] }, { mandanten: [m] }), "abgelöste Grundfassung").toBeNull();
    expect(archivFehler({ mandanten: [arch(m, "F")] }, { mandanten: [m] }), "abgelöste Fassung").toBeNull();
    expect(archivFehler({ mandanten: [arch(m, "N")] }, { mandanten: [m] }), "geltende Fassung").toMatchObject({ code: "DIENSTART_ARCHIVIERT" });
    const k = basis([{ gueltigAb: naechster, tage: ["F", "-"] }]);
    expect(archivFehler({ mandanten: [arch(k, "F")] }, { mandanten: [k] }), "künftige Fassung").toMatchObject({ code: "DIENSTART_ARCHIVIERT" });
    expect(archivFehler({ mandanten: [arch(k, "A")] }, { mandanten: [k] }), "Grundfassung gilt heute noch").toMatchObject({ code: "DIENSTART_ARCHIVIERT" });
  });
});
