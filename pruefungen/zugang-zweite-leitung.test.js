/* ==========================================================================
   NEUER ZUGANG NACH EINGERICHTETEM ZWEITEM FAKTOR — ZWEITE LEITUNG
   (I.10, Schalter CENTRIC_ZUGANG_ZWEITE_LEITUNG, Vorgabe aus)

   Echte Handler (einladung.mjs, daten.mjs), Wegwerfablage, erfundene Daten.

     - ohne Schalter: Sperren und neu Einladen wie bisher
     - mit Schalter: Gab es für die Person schon einen Zugang mit zweitem
       Faktor und gibt es eine weitere Leitung, braucht die Einladung deren
       Zugangscode und frischen Code aus der App
     - legitime Wege bleiben: Personen ohne früheren Faktor, Betrieb ohne
       weitere Leitung

   Aufruf: npx vitest run pruefungen/zugang-zweite-leitung.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";

vi.setConfig({ testTimeout: 60000, hookTimeout: 120000 });

const WIRT = "127.0.0.1:3000";
const RAUM = "zweite-leitung-probe";
let wurzel, laden, daten, einladung, K, CODES, SCHUTZ;
let nr = 0;
let jetzt = Date.UTC(2026, 10, 10, 9, 0, 15);
const weiter = (s = 30) => { jetzt += s * 1000; vi.setSystemTime(jetzt); };
const totp = (b32) => hotp(base32Dekodieren(b32), schrittZu(jetzt));

const anfrage = async (handler, pfad, rumpf, token) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
    "x-forwarded-for": `10.65.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: "POST", headers: kopf,
    body: JSON.stringify(rumpf || {}) }), {});
  const roh = await a.text();
  let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, ...d };
};

const ROLLE = { p: "planer", y: "planer", m: "mitarbeiter" };
const person = (id) => ({ id, vorname: "V", nachname: `N${id}`, rolle: ROLLE[id] || "leitung",
  bereich: "e1", status: "aktiv", personalnummer: `PN-${id}`, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = (id, personen) => ({ id, name: `Haus ${id}`, status: "aktiv", einheiten: [{ id: "e1" }],
  standorte: [], dienstarten: [{ id: "F", name: "F" }], personen: personen.map(person),
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] });

/* m1: drei Leitungen, Planung, Beschäftigte; m2: eine Leitung und eine Planung (keine weitere Leitung). */
const Z = {
  a: { person: "a", betrieb: 0, mandantId: "m1" }, b: { person: "b", betrieb: 0, mandantId: "m1" },
  c: { person: "c", betrieb: 0, mandantId: "m1" }, p: { person: "p", betrieb: 0, mandantId: "m1" },
  m: { person: "m", betrieb: 0, mandantId: "m1" },
  x: { person: "x", betrieb: 1, mandantId: "m2" }, y: { person: "y", betrieb: 1, mandantId: "m2" },
};
const F = {};

async function einrichten(name) {
  const code = Z[name].code;
  const b = await anfrage(daten, "/api/anmelden", { zugangscode: code, zweifaktorAktion: "beginnen" });
  expect(b.status, b.roh).toBe(200);
  const f = await anfrage(daten, "/api/anmelden",
    { zugangscode: code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(b.geheimnis) });
  expect(f.status, f.roh).toBe(200);
  F[name] = b.geheimnis;
}
async function angemeldet(name) {
  weiter();
  const a = await anfrage(daten, "/api/anmelden", { zugangscode: Z[name].code, zweifaktor: totp(F[name]) });
  expect(a.token, a.roh).toBeTruthy();
  return a.token;
}
async function sperren(token, name) {
  const r = await anfrage(daten, "/api/zugang-sperren",
    { kennung: CODES.ablageSchluessel(Z[name].code).slice(-8) }, token);
  expect(r.status, r.roh).toBe(200);
  expect(r.gesperrt, r.roh).toBe(1);
}
async function einladen(token, ausstellerin, personId, zweite) {
  weiter();
  return anfrage(einladung, "/api/einladung", { personId, bestaetigung: { zweifaktor: totp(F[ausstellerin]) },
    ...(zweite ? { zweiteLeitung: zweite } : {}) }, token);
}
const zweiteVon = (name) => { weiter(); return { zugangscode: Z[name].code, zweifaktor: totp(F[name]) }; };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(jetzt);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-zl-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-zweite-leitung-0123456789abcdef";
  delete process.env.CENTRIC_ZUGANG_ZWEITE_LEITUNG;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  SCHUTZ = await import("../server/lib/schutz.mjs");
  /* Die Bremsen sind hier nicht Gegenstand. */
  for (const art of Object.keys(SCHUTZ.GRENZEN)) SCHUTZ.GRENZEN[art] = { ...SCHUTZ.GRENZEN[art], versuche: 100000 };
  SCHUTZ.WEITERE.anmelden = { ziel: { versuche: 100000, fenster: 300 }, gesamt: { versuche: 100000, fenster: 300 } };
  SCHUTZ.NOTGRENZEN.anmelden = { versuche: 100000, fenster: 300, gesamt: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  einladung = (await import("../server/funktionen/einladung.mjs")).default;
  K = await import("../server/lib/konten.mjs");
  CODES = await import("../server/lib/codes.mjs");
  const B = await import("../server/lib/bestand.mjs");
  await B.bestandSchreiben(laden(), RAUM, { version: 9, stand: 1, session: null,
    mandanten: [betrieb("m1", ["a", "b", "c", "p", "m"]), betrieb("m2", ["x", "y"])] }, { durch: "Pruefung" });
  let i = 0;
  for (const [name, z] of Object.entries(Z)) {
    i += 1;
    z.code = `ZL${i}0-PRUE-000${i}`;
    await K.kontoSchreiben(laden(), CODES.ablageSchluessel(z.code), { name: "Test", bestand: RAUM,
      rolle: ROLLE[name] || "leitung", person: z.person, betrieb: z.betrieb, mandantId: z.mandantId, demo: false,
      angelegt: "2026-01-01T00:00:00.000Z" });
  }
  for (const name of ["a", "b", "c", "p", "x", "y"]) await einrichten(name);
});
afterEach(() => { delete process.env.CENTRIC_ZUGANG_ZWEITE_LEITUNG; });
afterAll(async () => { vi.useRealTimers(); await rm(wurzel, { recursive: true, force: true }); });

describe("neuer Zugang und zweite Leitung", () => {
  it("mit Schalter: eine Leitung allein bekommt keine Einladung für eine Person mit früherem Faktor", async () => {
    process.env.CENTRIC_ZUGANG_ZWEITE_LEITUNG = "true";
    const t = await angemeldet("a");
    await sperren(t, "p");
    const r = await einladen(t, "a", "p");
    expect(r.status, r.roh).toBe(403);
    expect(r.zweiteLeitung).toBe("erforderlich");
    expect(r.einladung).toBeUndefined();
  });

  it("mit Schalter: eigene Person, Zielperson, gesperrter Zugang, falscher Code aus der App zählen nicht", async () => {
    process.env.CENTRIC_ZUGANG_ZWEITE_LEITUNG = "true";
    const t = await angemeldet("a");
    for (const zweite of [zweiteVon("a"), zweiteVon("p"), zweiteVon("x"),
      { zugangscode: Z.c.code, zweifaktor: "000000" }, { zugangscode: "NICHT-DA00-0000", zweifaktor: "000000" }]) {
      const r = await einladen(t, "a", "p", zweite);
      expect(r.status, r.roh).toBe(403);
      expect(r.einladung).toBeUndefined();
    }
  });

  it("mit Schalter: mit der zweiten Leitung entsteht die Einladung und lässt sich einlösen", async () => {
    process.env.CENTRIC_ZUGANG_ZWEITE_LEITUNG = "true";
    const t = await angemeldet("a");
    const r = await einladen(t, "a", "p", zweiteVon("c"));
    expect(r.status, r.roh).toBe(200);
    const z = await anfrage(einladung, "/api/einladung/annehmen", { einladung: r.einladung });
    expect(z.status, z.roh).toBe(200);
    Z.p.code = z.zugangscode;
    await einrichten("p");
  });

  it("mit Schalter: das Sperren der anderen Leitungen hebt die Bedingung nicht auf", async () => {
    process.env.CENTRIC_ZUGANG_ZWEITE_LEITUNG = "true";
    const t = await angemeldet("a");
    await sperren(t, "b");
    await sperren(t, "c");
    await sperren(t, "p");
    const r = await einladen(t, "a", "p");
    expect(r.status, r.roh).toBe(403);
    expect(r.zweiteLeitung).toBe("erforderlich");
  });

  it("mit Schalter: Person ohne früheren Faktor wie bisher", async () => {
    process.env.CENTRIC_ZUGANG_ZWEITE_LEITUNG = "true";
    const t = await angemeldet("a");
    await sperren(t, "m");
    const r = await einladen(t, "a", "m");
    expect(r.status, r.roh).toBe(200);
  });

  it("mit Schalter: gibt es keine weitere Leitung, bleibt der bisherige Weg", async () => {
    process.env.CENTRIC_ZUGANG_ZWEITE_LEITUNG = "true";
    const t = await angemeldet("x");
    await sperren(t, "y");
    const r = await einladen(t, "x", "y");
    expect(r.status, r.roh).toBe(200);
  });

  it("ohne Schalter: Sperren und neu Einladen wie bisher", async () => {
    const t = await angemeldet("a");
    const r = await einladen(t, "a", "p");
    expect(r.status, r.roh).toBe(200);
  });
});
