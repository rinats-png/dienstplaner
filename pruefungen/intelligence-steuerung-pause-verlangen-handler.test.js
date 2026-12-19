/* ==========================================================================
   R15 / A-6 — „Pausierung bei der Leitung verlangen“ über den ECHTEN Handler (PUT /api/bestand), Schalter UNGESETZT (wie in der
   Produktion). Review zu 282816f8 (High): Das Rollen-Gate in daten.mjs ließ den Betriebsrat nur mit CENTRIC_KI_BR_PAUSE durch, das
   Verlangen scheiterte also immer mit 403.
   - Verlangen: 200, gespeichert, Mitteilung an die Leitung
   - eigene Pause des Betriebsrats: weiter 403, nichts gespeichert; ohne Änderung: 403
   - andere Rollen: ihr Verlangen kommt nicht an
   - Review Low 1: bei laufender Pause kein neues Verlangen
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const RAUM = "a6raum";
const SCHALTER = "CENTRIC_KI_BR_PAUSE";
let wurzel, laden, daten, kontoSchreiben, ablageSchluessel, B, nr = 0, vorher;
const T = {};

const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.26.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const lies = (t) => anfrage("/api/bestand", { methode: "GET", token: t });
const gespeichert = async () => (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const ROLLEN = [["l1", "leitung"], ["p1", "planer"], ["s1", "subplaner"], ["a1", "mitarbeiter"], ["r1", "betriebsrat"]];
async function schreibe(id, aendere) {
  const r = await lies(T[id]);
  expect(r.status, `${id} lesen`).toBe(200);
  const b = JSON.parse(JSON.stringify(r.bestand));
  aendere(b.mandanten[0]);
  return anfrage("/api/bestand", { methode: "PUT", token: T[id], rumpf: { bestand: b, etag: r.etag, durch: "Test" } });
}
const ki = (m) => (m.einstellungen || {}).kiSteuerung || {};
const mit = (k) => (m) => { m.einstellungen = { ...(m.einstellungen || {}), kiSteuerung: { ...ki(m), ...k } }; };

beforeAll(async () => {
  vorher = process.env[SCHALTER];
  process.env[SCHALTER] = "aus";   // expliziter Opt-out: prüft den A-6-Verlangen-Weg bei abgeschaltetem Schalter
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-a6-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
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
    const code = `AVL${c}-AAAA-${String(c).padStart(4, "0")}`;
    await kontoSchreiben(laden(), ablageSchluessel(code), { name: id, bestand: RAUM, rolle, person: id, betrieb: 0, mandantId: "m-a",
      angelegt: "2026-01-01T00:00:00.000Z" });
    T[id] = (await anfrage("/api/anmelden", { rumpf: { zugangscode: code } })).token;
    expect(T[id], id).toBeTruthy();
  }
  const e = await schreibe("l1", mit({ betrieb: { an: true }, funktionen: { F3: { an: true } }, betriebsratFrage: { antwort: "nein" } }));
  expect(e.status, e.roh).toBe(200);
}, 120000);
afterAll(async () => {
  if (vorher === undefined) delete process.env[SCHALTER]; else process.env[SCHALTER] = vorher;
  await rm(wurzel, { recursive: true, force: true });
});

describe("PUT /api/bestand, CENTRIC_KI_BR_PAUSE ungesetzt", () => {
  it("Betriebsrat: eigene Pause setzen → 403, nichts gespeichert; ohne Änderung → 403", async () => {
    const e = await schreibe("r1", mit({ pause: { aktiv: true } }));
    expect(e.status, e.roh).toBe(403);
    expect(ki(await gespeichert()).pause).toBeUndefined();
    const o = await schreibe("r1", (m) => { m.name = "Gekapert"; });
    expect(o.status).toBe(403);
    expect((await gespeichert()).name).toBe("A");
  });
  it("Planung, Schichtverantwortung, Beschäftigte: ihr Verlangen kommt nicht an", async () => {
    for (const id of ["p1", "s1", "a1"]) {
      await schreibe(id, mit({ pauseVerlangen: { status: "offen", nr: 0 } }));
      expect(ki(await gespeichert()).pauseVerlangen, id).toBeUndefined();
    }
  });
  it("Betriebsrat verlangt → 200, gespeichert, Mitteilung an die Leitung; nichts pausiert, sonst nichts geändert", async () => {
    const vorherM = await gespeichert();
    const e = await schreibe("r1", (m) => { mit({ pauseVerlangen: { status: "offen", nr: 0 }, pause: { aktiv: true } })(m); m.name = "Gekapert"; });
    expect(e.status, e.roh).toBe(200);
    const m = await gespeichert();
    expect(ki(m).pauseVerlangen).toMatchObject({ status: "offen", nr: 1, vonRolle: "betriebsrat" });
    expect(ki(m).pause).toBeUndefined();
    expect(m.name).toBe("A");
    expect(m.nachrichten.filter((n) => n.art === "kiPauseVerlangt").map((n) => n.personId)).toEqual(["l1"]);
    expect({ ...m, einstellungen: null, nachrichten: null }).toEqual({ ...vorherM, einstellungen: null, nachrichten: null });
  });
  it("Review Low 1: bei laufender Pause nimmt der Server kein neues Verlangen an", async () => {
    const a = await schreibe("l1", (m) => mit({ pauseVerlangen: { status: "abgelehnt", nr: ki(m).pauseVerlangen.nr } })(m));
    expect(a.status, a.roh).toBe(200);
    const p = await schreibe("l1", mit({ leitungPause: { aktiv: true } }));
    expect(p.status, p.roh).toBe(200);
    const e = await schreibe("r1", (m) => mit({ pauseVerlangen: { status: "offen", nr: ki(m).pauseVerlangen.nr } })(m));
    expect(e.status).toBeGreaterThanOrEqual(400);
    expect(ki(await gespeichert()).pauseVerlangen.status).toBe("abgelehnt");
  });
});
