/* ==========================================================================
   W87 F15 [S] — Restore schützt auch die Betriebsfolge (Betreiberentscheidung 04.12.2026 19:00, F15, bestätigt)

   Zyklus, Anker, Einheiten (Versatz, Pool) und Wirkungsbeginn: Historische Pläne, bestätigte Zeiträume und Abschlüsse
   ändert eine normale Rücksicherung nicht still — für Personen mit UND ohne eigenes Modell. Prinzip wie Variante B
   (P6 (5)): bis zur Grenze der jetzige Stand, danach der der Sicherung; nicht sicher zusammensetzbar: 409, nichts
   zurückgespielt. Der Ausnahmeweg Datenrettung bleibt unverändert (W78 D1–D5).

   F1–F6  reine Rechnung (wiederherstellungBetriebsfolge)
   H1–H3  echter Handler /api/wiederherstellen (ohne Planwirkung — der Schutz gilt immer)
   Nur synthetische Daten, Wegwerfablage, feste Uhr 2026-12-04.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const EIGEN = `http://${WIRT}`;
const RAUM = "w87raum";
const T0 = Date.UTC(2026, 11, 4, 9, 0, 15);
const H = "2026-12-04";
let wurzel, laden, daten, B, SZ, F;
let nr = 0, markeNr = 0, token = "";

const anfrage = async (pfad, { methode = "POST", rumpf, tok } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: EIGEN, "x-forwarded-for": `10.87.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (tok) kopf.authorization = `Bearer ${tok}`;
  const a = await daten(new Request(`${EIGEN}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const person = (id, rolle, extra = {}) => ({ id, vorname: `V${id}`, nachname: `Name${id}`, rolle, bereich: "e1", status: "aktiv",
  geburtstag: "1980-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [], ...extra });
const betrieb = ({ anker = "2026-01-05", tage = ["F", "F", "S", "S", "-", "-", "-"], einheiten = [{ id: "e1" }, { id: "e2", versatzTage: 2 }],
  a1 = {}, extra = {} } = {}) => ({
  id: "m-a", name: "A", status: "aktiv", einstellungen: { ruhezeit: 11, maxFolge: 6 }, einheiten,
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30 }],
  zyklus: { tage }, anker, qualifikationen: [], schichtmodelle: [],
  personen: [person("l1", "leitung", { bereich: "ALLE" }), person("a1", "mitarbeiter", a1), person("a2", "mitarbeiter")],
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], abwesenheiten: [], bestaetigungen: [], protokoll: [], ...extra,
});
const p = (m, id) => m.personen.find((x) => x.id === id);
const tag = (d, n) => SZ.plusTage(d, n);
/** Dienst der Betriebsfolge je Tag für a1 (Einheit am Tag). */
const reihe = (m, von, bis) => { const r = []; for (let d = von; d <= bis; d = tag(d, 1)) r.push(F.einheitDienst(m, F.einheitAm(p(m, "a1"), d), d)); return r; };

async function sicherungAblegen(m) {
  markeNr += 1;
  const marke = `2026-11-${String(markeNr).padStart(2, "0")}-08-00-00`;
  await laden().setJSON(`sicherung:${RAUM}:${marke}`, { centric: "sicherung", fassung: 2, umfang: "betrieb", mandantId: "m-a",
    erzeugt: "2026-11-01T08:00:00.000Z", mandant: m }, { metadata: { zeit: "2026-11-01T08:00:00.000Z", durch: "Test" } });
  return marke;
}
async function wiederherstellen(marke) {
  const r = await anfrage("/api/bestand", { methode: "GET", tok: token });
  return anfrage("/api/wiederherstellen", { tok: token, rumpf: { marke, etag: r.etag } });
}
const gespeichert = async () => (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w87-f15-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-w87-0123456789" });
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  B = await import("../server/lib/bestand.mjs");
  SZ = await import("../server/lib/schichtzuordnung.mjs");
  F = await import("../server/lib/fachpruefung.mjs");
  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [betrieb()] }, { durch: "Pruefung" });
  await kontoSchreiben(laden(), ablageSchluessel("W87R-AAAA-0001"), { name: "l1", bestand: RAUM, rolle: "leitung", person: "l1", betrieb: 0,
    mandantId: "m-a", angelegt: "2026-01-01T00:00:00.000Z" });
  token = (await anfrage("/api/anmelden", { rumpf: { zugangscode: "W87R-AAAA-0001" } })).token;
  expect(token).toBeTruthy();
}, 120000);
afterAll(async () => { vi.useRealTimers(); await rm(wurzel, { recursive: true, force: true }); });

describe("F reine Rechnung: wiederherstellungBetriebsfolge", () => {
  it("F1 gleiche Betriebsfolge und Einheiten: die Sicherung unverändert (dasselbe Objekt)", () => {
    const s = betrieb({ extra: { name: "anders" } });
    const r = SZ.wiederherstellungBetriebsfolge(betrieb(), s, H);
    expect(r).toMatchObject({ grenze: "2026-12-05", personenZusammengesetzt: 0 });
    expect(r.mandant).toBe(s);
  });
  it("F2 anderer Anker, anderer Zyklus oder anderer Versatz einer benutzten Einheit: Fehler (nicht zusammensetzbar)", () => {
    for (const s of [betrieb({ anker: "2026-01-06" }), betrieb({ tage: ["F", "S", "-"] }), betrieb({ einheiten: [{ id: "e1", versatzTage: 1 }, { id: "e2", versatzTage: 2 }] }),
      betrieb({ einheiten: [{ id: "e1", pool: true }, { id: "e2", versatzTage: 2 }] }), betrieb({ einheiten: [{ id: "e2", versatzTage: 2 }] })]) {
      const r = SZ.wiederherstellungBetriebsfolge(betrieb(), s, H);
      expect(r.fehler && r.fehler.code).toBe(SZ.BETRIEBSFOLGE_CODE);
    }
  });
  it("F3 Unterschied nur an einer Einheit, der vor der Grenze niemand angehört: zulässig", () => {
    const s = betrieb({ einheiten: [{ id: "e1" }, { id: "e2", versatzTage: 5 }] });
    expect(SZ.wiederherstellungBetriebsfolge(betrieb(), s, H).fehler).toBeUndefined();
  });
  it("F4 rückwirkender Einheitenwechsel in der Sicherung: vor der Grenze die jetzige Einheit, ab ihr die der Sicherung", () => {
    const jetztM = betrieb();
    const s = betrieb({ a1: { zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }, { ab: tag(H, -20), einheitId: "e2" }] } });
    const r = SZ.wiederherstellungBetriebsfolge(jetztM, s, H);
    expect(r).toMatchObject({ personenZusammengesetzt: 1 });
    expect(p(r.mandant, "a1").zugehoerigkeit).toEqual([{ ab: "2020-01-01", einheitId: "e1" }, { ab: "2026-12-05", einheitId: "e2" }]);
    expect(reihe(r.mandant, tag(H, -40), H)).toEqual(reihe(jetztM, tag(H, -40), H));
    expect(reihe(r.mandant, "2026-12-05", "2027-01-31")).toEqual(reihe(s, "2026-12-05", "2027-01-31"));
    expect(reihe(s, tag(H, -20), H)).not.toEqual(reihe(jetztM, tag(H, -20), H));        // ohne Schutz änderte sich die Vergangenheit
    expect(p(r.mandant, "a2")).toBe(p(s, "a2"));
  });
  it("F5 Wechsel nur ab der Grenze: Liste der Sicherung unverändert", () => {
    const s = betrieb({ a1: { zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }, { ab: "2027-01-01", einheitId: "e2" }] } });
    const r = SZ.wiederherstellungBetriebsfolge(betrieb(), s, H);
    expect(r).toMatchObject({ personenZusammengesetzt: 0 });
    expect(r.mandant).toBe(s);
  });
  it("F6 Sicherung ohne Einheit an der Grenze (jetzt mit): nicht fortsetzbar — Fehler; abgeschlossener Monat verschiebt die Grenze", () => {
    const s = betrieb({ a1: { zugehoerigkeit: [] } });
    expect(SZ.wiederherstellungBetriebsfolge(betrieb(), s, H).fehler.code).toBe(SZ.BETRIEBSFOLGE_CODE);
    const zu = { monatsabschluss: { "2026-12": { abgeschlossen: true } } };
    const s2 = betrieb({ extra: zu, a1: { zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }, { ab: "2026-12-20", einheitId: "e2" }] } });
    const r = SZ.wiederherstellungBetriebsfolge(betrieb({ extra: zu }), s2, H);
    expect(r.grenze).toBe("2027-01-01");
    expect(p(r.mandant, "a1").zugehoerigkeit).toEqual([{ ab: "2020-01-01", einheitId: "e1" }, { ab: "2027-01-01", einheitId: "e2" }]);
  });
});

describe("H echter Handler: normale Rücksicherung", { timeout: 120000 }, () => {
  it("H1 Sicherung mit anderem Anker: 409 WIEDERHERSTELLEN_BETRIEBSFOLGE, nichts zurückgespielt", async () => {
    const vorher = JSON.stringify(await gespeichert());
    const marke = await sicherungAblegen(betrieb({ anker: "2026-01-07", extra: { name: "Aus der Sicherung" } }));
    const w = await wiederherstellen(marke);
    expect(w.status, w.roh.slice(0, 300)).toBe(409);
    expect(w.code).toBe("WIEDERHERSTELLEN_BETRIEBSFOLGE");
    expect(JSON.stringify(await gespeichert())).toBe(vorher);
  });
  it("H2 rückwirkender Einheitenwechsel: zurückgespielt, die Vergangenheit bleibt (Person ohne eigenes Modell)", async () => {
    const jetztM = await gespeichert();
    const marke = await sicherungAblegen(betrieb({ extra: { name: "Aus der Sicherung H2" },
      a1: { zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }, { ab: tag(H, -20), einheitId: "e2" }] } }));
    const w = await wiederherstellen(marke);
    expect(w.status, w.roh.slice(0, 300)).toBe(200);
    const m = await gespeichert();
    expect(m.name).toBe("Aus der Sicherung H2");
    expect(p(m, "a1").zugehoerigkeit).toEqual([{ ab: "2020-01-01", einheitId: "e1" }, { ab: "2026-12-05", einheitId: "e2" }]);
    expect(reihe(m, tag(H, -40), H)).toEqual(reihe(jetztM, tag(H, -40), H));
  });
  it("H3 Wirkungsbeginn der Schichtmodelle bleibt der jetzige (Sicherung mit anderem)", async () => {
    /* Der festgeschriebene Fall mit Planwirkung: W78 R2. Hier ohne Planwirkung — der jetzige Wert (auch „keiner“) bleibt. */
    const vorher = (await gespeichert()).schichtmodellWirkungAb;
    const marke = await sicherungAblegen(betrieb({ extra: { schichtmodellWirkungAb: "2027-06-01", name: "H3" },
      a1: { zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }, { ab: tag(H, -20), einheitId: "e2" }] } }));
    const w = await wiederherstellen(marke);
    expect(w.status, w.roh.slice(0, 300)).toBe(200);
    const m = await gespeichert();
    expect(m.name).toBe("H3");
    expect(m.schichtmodellWirkungAb).toBe(vorher);
    expect(m.schichtmodellWirkungAb).not.toBe("2027-06-01");
  });
});
