/* ==========================================================================
   4B (Betreiber 13.12.) — Betriebsrat speichert die EIGENE Darstellung über PUT /api/bestand

   Die gelesene Sicht wird mit einer Änderung zurückgeschickt, wie es die Oberfläche tut:
   - je erlaubtem Feld: 200, genau dieses Feld der eigenen Person geändert
   - je verbotenem Feld (eigene Person, fremde Person, Betrieb, Plan): 403, Stand unverändert
   - gemischt: nur das Erlaubte kommt an
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { BETRIEBSRAT_EIGENE_FELDER } from "../server/lib/rechte.mjs";
import { PERSOENLICHE_EINSTELLUNGEN } from "../src/app/teilkonflikt.js";

const WIRT = "127.0.0.1:3000";
const RAUM = "br4braum";
let wurzel, laden, daten, B, nr = 0;
const T = {};

const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.44.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, ...d };
};
const gespeichert = async () => (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv", qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const ROLLEN = [["l1", "leitung"], ["r1", "betriebsrat"], ["a1", "mitarbeiter"]];

async function schreibe(aendere) {
  const r = await anfrage("/api/bestand", { methode: "GET", token: T.r1 });
  expect(r.status).toBe(200);
  const b = JSON.parse(JSON.stringify(r.bestand));
  aendere(b.mandanten[0]);
  return anfrage("/api/bestand", { methode: "PUT", token: T.r1, rumpf: { bestand: b, etag: r.etag, durch: "Test" } });
}
const eigene = (m) => m.personen.find((p) => p.id === "r1");

const ERLAUBT = { kontrastmodus: true, feldmodus: true, thema: "dunkel", glasIntensitaet: "intensiv", dichte: "kompakt", tour: { nichtMehr: true },
  einfuehrung: { gesehen: true }, handbuch: { seite: "plan" }, startansicht: "plan", wenigerBewegung: true };
const VERBOTEN_EIGEN = { vorname: "X", nachname: "X", rolle: "leitung", bereich: "ALLE", status: "inaktiv", telefon: "0",
  mobil: "0", email: "x@example.org", anschrift: "X", notfallkontakt: "X", zustellung: { mail: true }, pushSchluessel: ["x"],
  kalenderVerweis: "x", kalenderGeheim: "x", verfuegbarkeit: { Mo: false }, wunschfrei: ["2026-12-24"],
  weckzeit: 45, benachrichtigung: { plan: false }, eintritt: "2019-01-01", zugehoerigkeit: [] };
const VERBOTEN_BETRIEB = {
  "fremde Darstellung": (m) => { m.personen.find((p) => p.id === "a1").thema = "dunkel"; },
  "fremder Name": (m) => { m.personen.find((p) => p.id === "a1").nachname = "X"; },
  "Plan": (m) => { m.abweichungen = { ...(m.abweichungen || {}), "r1|2026-12-21": "F" }; },
  "Dienstarten": (m) => { m.dienstarten = []; },
  "Einstellungen": (m) => { m.einstellungen = { ...(m.einstellungen || {}), mindestgruppe: 1 }; },
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-13T12:00:00Z"));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-br4b-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  B = await import("../server/lib/bestand.mjs");
  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [{
    id: "m-a", name: "A", status: "aktiv", einstellungen: {},
    einheiten: [{ id: "e1" }], dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
    personen: ROLLEN.map(([id, rolle]) => person(id, rolle)),
    abweichungen: {}, einstempeln: {}, erfassung: {}, anfragen: [], notrufe: [], nachrichten: [], abwesenheiten: [],
  }] }, { durch: "Pruefung" });
  let c = 0;
  for (const [id, rolle] of ROLLEN) {
    c += 1;
    const code = `BRD${c}-AAAA-${String(c).padStart(4, "0")}`;
    await kontoSchreiben(laden(), ablageSchluessel(code), { name: id, bestand: RAUM, rolle, person: id, betrieb: 0, mandantId: "m-a",
      angelegt: "2026-01-01T00:00:00.000Z" });
    T[id] = (await anfrage("/api/anmelden", { rumpf: { zugangscode: code } })).token;
    expect(T[id], id).toBeTruthy();
  }
}, 120000);
afterAll(async () => { vi.useRealTimers(); await rm(wurzel, { recursive: true, force: true }); });

describe("Betriebsrat: eigene Darstellung speichern", () => {
  it("Positivliste = die persönlichen Anzeigeeinstellungen der Oberfläche", () => {
    expect([...BETRIEBSRAT_EIGENE_FELDER].sort()).toEqual([...PERSOENLICHE_EINSTELLUNGEN].sort());
    expect(Object.keys(ERLAUBT).sort()).toEqual([...BETRIEBSRAT_EIGENE_FELDER].sort());
  });

  it.each(Object.entries(ERLAUBT))("erlaubt: %s → 200, nur dieses Feld", async (feld, wert) => {
    const vorher = await gespeichert();
    const r = await schreibe((m) => { eigene(m)[feld] = wert; });
    expect(r.status, r.text).toBe(200);
    const nachher = await gespeichert();
    expect(eigene(nachher)).toEqual({ ...eigene(vorher), [feld]: wert });
    expect(nachher.personen.filter((p) => p.id !== "r1")).toEqual(vorher.personen.filter((p) => p.id !== "r1"));
  });

  it.each(Object.entries(VERBOTEN_EIGEN))("verboten an der eigenen Person: %s → 403", async (feld, wert) => {
    const vorher = await gespeichert();
    const r = await schreibe((m) => { eigene(m)[feld] = wert; });
    expect(r.status).toBe(403);
    expect(await gespeichert()).toEqual(vorher);
  });

  it.each(Object.entries(VERBOTEN_BETRIEB))("verboten: %s → 403", async (_name, aendere) => {
    const vorher = await gespeichert();
    const r = await schreibe(aendere);
    expect(r.status).toBe(403);
    expect(await gespeichert()).toEqual(vorher);
  });

  it("gemischt: nur die Darstellung kommt an", async () => {
    const vorher = await gespeichert();
    const r = await schreibe((m) => {
      eigene(m).thema = "hell"; eigene(m).telefon = "123";
      for (const aendere of Object.values(VERBOTEN_BETRIEB)) aendere(m);
    });
    expect(r.status, r.text).toBe(200);
    const nachher = await gespeichert();
    expect(eigene(nachher)).toEqual({ ...eigene(vorher), thema: "hell" });
    expect({ ...nachher, personen: 0 }).toEqual({ ...vorher, personen: 0 });
    expect(nachher.personen.filter((p) => p.id !== "r1")).toEqual(vorher.personen.filter((p) => p.id !== "r1"));
  });

  it("neben einer wirksamen Pause (CENTRIC_KI_BR_PAUSE=true) bleibt die Darstellung speicherbar", async () => {
    process.env.CENTRIC_KI_BR_PAUSE = "true";
    try {
      expect((await schreibe((m) => { m.einstellungen = { ...(m.einstellungen || {}), kiSteuerung: { pause: { aktiv: true } } }; })).status).toBe(200);
      const pause = (await gespeichert()).einstellungen.kiSteuerung;
      const r = await schreibe((m) => { eigene(m).dichte = "komfortabel"; });
      expect(r.status, r.text).toBe(200);
      expect(eigene(await gespeichert()).dichte).toBe("komfortabel");
      expect((await gespeichert()).einstellungen.kiSteuerung).toEqual(pause);
    } finally { delete process.env.CENTRIC_KI_BR_PAUSE; }
  });
});
