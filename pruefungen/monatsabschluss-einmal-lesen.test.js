// POST /api/monatsabschluss: Der Bestand wird je Anfrage nur einmal ganz gelesen und nicht zusätzlich als Kopie im Lesecache
// gehalten (die Sitzungsprüfung braucht nur den Kern). Ergebnis, Rechte und die Absage bei knappem Speicher bleiben.
// Feste Uhr (nur Date), synthetische Daten, eigene temporäre Ablage.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { VERSION } from "../src/migration.js";

const zaehler = vi.hoisted(() => ({ an: false, scherben: /** @type {string[]} */ ([]), kopien: 0 }));
vi.mock("../server/lib/ablage.mjs", async (original) => {
  const m = await original();
  const huelle = (store) => new Proxy(store, { get(ziel, name) {
    const w = ziel[name];
    if (typeof w !== "function") return w;
    return (...a) => {
      if (zaehler.an && (name === "get" || name === "getWithMetadata") && String(a[0]).startsWith("scherbe:")) zaehler.scherben.push(String(a[0]));
      return w.apply(ziel, a);
    };
  } });
  return { ...m, getStore: (...a) => huelle(m.getStore(...a)) };
});
vi.mock("../server/lib/nachgeben.mjs", async (original) => {
  const m = await original();
  return { ...m, tiefKopieSchritte: (...a) => { if (zaehler.an) zaehler.kopien += 1; return m.tiefKopieSchritte(...a); } };
});

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-11-05T09:00:00Z";
const OKT = "2026-10";
let wurzel, laden, daten, B, A, sitzungAnlegen;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-einmal-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  A = await import("../src/App.jsx");
}, 120000);
afterAll(async () => { vi.useRealTimers(); if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

const ROLLEN = { l1: "leitung", a1: "mitarbeiter" };
function betrieb() {
  const m = A.leererMandant("Einmal", "pflege");
  const e1 = m.einheiten[0].id;
  m.id = "m1";
  m.personen = Object.keys(ROLLEN).map((id, i) => ({ ...A.zugangsPerson(ROLLEN[id], e1, i + 1), id, vorname: "V", nachname: id.toUpperCase(),
    personalnummer: `P${i + 1}`, rolle: ROLLEN[id], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }] }));
  m.abweichungen = {}; m.erfassung = {};
  for (const t of ["2026-08-05", "2026-09-07", "2026-10-06", "2026-11-02"]) {
    m.abweichungen[`a1|${t}`] = m.dienstarten[0].id;
    m.erfassung[`a1|${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
  }
  m.einstempeln = {}; m.abwesenheiten = []; m.anfragen = []; m.nachrichten = [];
  m.monatsabschluss = { [OKT]: { revision: 2, korrektur: { offen: true, anlass: "fehler", grund: "Synthetische Korrektur" } } };
  return m;
}
async function aufbau(raum) {
  await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [betrieb()] }, { durch: "Pruefung" });
  return (await sitzungAnlegen({ bestand: raum, name: "L1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", einheit: null }, 3600000)).token;
}
async function verwerfen(token) {
  const a = await daten(new Request(`http://${WIRT}/api/monatsabschluss`, { method: "POST",
    headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${token}`, "x-forwarded-for": "10.12.0.1" },
    body: JSON.stringify({ aktion: "korrektur-verwerfen", monat: OKT, grund: "Synthetisch verworfen" }) }), {});
  return { ...(await a.json()), status: a.status, wartezeit: a.headers.get("retry-after") };
}
const stand = (raum) => B.bestandLesen(laden(), raum);

describe("Monatsabschluss: der Bestand liegt nur einmal im Speicher", { timeout: 240000 }, () => {
  it("jede Monatsscherbe wird einmal gelesen, keine Kopie für den Lesecache; das Ergebnis bleibt", async () => {
    const token = await aufbau("einmal");
    const scherben = (await laden().list({ prefix: "scherbe:einmal:" })).blobs.map((b) => b.key).sort();
    expect(scherben.length).toBeGreaterThanOrEqual(4);
    zaehler.scherben = []; zaehler.kopien = 0; zaehler.an = true;
    let r;
    try { r = await verwerfen(token); } finally { zaehler.an = false; }
    expect(r.status, JSON.stringify(r)).toBe(200);
    expect(r.eintrag.korrektur).toMatchObject({ offen: false, verworfen: true, freigabe: null });
    expect([...zaehler.scherben].sort()).toEqual(scherben);
    expect(zaehler.kopien).toBe(0);
    expect((await stand("einmal")).bestand.mandanten[0].monatsabschluss[OKT].korrektur).toMatchObject({ offen: false, verworfen: true });
  });

  it("reicht der Speicher nicht, wird mit 503 abgesagt und nichts geschrieben; mit Platz geht es durch", async () => {
    const { LESEGRENZE } = await import("../server/lib/lesegrenze.mjs");
    const token = await aufbau("knapp");
    const vorher = await stand("knapp");
    LESEGRENZE.heap = () => ({ heap_size_limit: 1000, used_heap_size: 999 });
    let r;
    try { r = await verwerfen(token); } finally { LESEGRENZE.heap = null; }
    expect([r.status, r.code]).toEqual([503, B.KORREKTUR_SPEICHER]);
    const nachher = await stand("knapp");
    expect([nachher.stand, nachher.bestand]).toEqual([vorher.stand, vorher.bestand]);
    expect((await verwerfen(token)).status).toBe(200);
  });
  it("ist der Bestand zum ganzen Lesen zu groß, wird vor dem Lesen abgesagt", async () => {
    const { LESEGRENZE, raumGroesse } = await import("../server/lib/lesegrenze.mjs");
    const token = await aufbau("zu-gross");
    const vorher = await stand("zu-gross");
    const bytes = await raumGroesse(laden(), "zu-gross");
    /* Leerer Heap, aber die Grenze liegt bei der Bestandsgröße selbst: ganz lesen ginge nicht. */
    LESEGRENZE.heap = () => ({ heap_size_limit: bytes, used_heap_size: 0 });
    zaehler.scherben = []; zaehler.an = true;
    let r;
    try { r = await verwerfen(token); } finally { LESEGRENZE.heap = null; zaehler.an = false; }
    expect([r.status, r.code]).toEqual([503, B.KORREKTUR_SPEICHER]);
    /* Der Text nennt das Verwerfen und verspricht nichts von einem neuen Versuch. */
    expect(r.fehler).toMatch(/zu groß, um die Korrektur zu verwerfen/);
    expect(r.text).toMatch(/Es wurde nichts gespeichert\..*Betreiber/);
    expect(r.text).not.toMatch(/später noch einmal/);
    expect(r.wartezeit).toBeNull();
    expect(zaehler.scherben).toEqual([]);
    const nachher = await stand("zu-gross");
    expect([nachher.stand, nachher.bestand]).toEqual([vorher.stand, vorher.bestand]);
  });
});
