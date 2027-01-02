/* ==========================================================================
   ZUGANGSLISTE DER LEITUNG (Betreiberentscheidung 12.12.2026 19:00 Nr. 6)

   Echte Handler (einladung.mjs, daten.mjs), Wegwerfablage, erfundene Daten.

     1. Die Leitung sieht aktive, gesperrte und ausstehende Zugänge ihres Betriebs
        (Zugangscode, E-Mail-Konto, offene Einladung) mit Rolle und Person.
     2. Der Vermerk „ohne zweite Zustimmung" steht mit Grund an Einladung und Zugang.
     3. Keine Codes, Prüfwerte, Token, Adressen, Kontokennungen, keine fremden Betriebe.
     4. Je Rolle: nur die Leitung (roles.assign); Planung, Beschäftigte, Betriebsrat,
        Betreiber, Demo und ein nicht eindeutig gebundener Zugang bekommen nichts.
     5. Lesefehler: 503 statt stiller Lücke.

   Aufruf: npx vitest run pruefungen/zugangsliste.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { alleKlaeren } from "./identitaet-alle-klaeren.mjs";

vi.setConfig({ testTimeout: 60000, hookTimeout: 120000 });

const WIRT = "127.0.0.1:3000";
const RAUM = "zugangsliste-pruefung";
const PW = "Ein-langes-Passwort-2026!";
let wurzel, laden, daten, einladung, K, CODES, SCHUTZ, A, KF, L, PWM, B;
let nr = 0;
let jetzt = Date.UTC(2026, 10, 10, 9, 0, 15);
const weiter = (s = 30) => { jetzt += s * 1000; vi.setSystemTime(jetzt); };
const totp = (b32) => hotp(base32Dekodieren(b32), schrittZu(jetzt));

const anfrage = async (handler, pfad, rumpf, token) => {
  /* Variante A: Identitäten geklärt wie durch den Betreiber (Prüfhilfe); die Klärung prüft identitaetsklaerung.test.js. */
  if (pfad === "/api/einladung") await alleKlaeren(RAUM);
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
    "x-forwarded-for": `10.68.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: "POST", headers: kopf,
    body: JSON.stringify(rumpf || {}) }), {});
  const roh = await a.text();
  let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, ...d };
};

/* m1: a (Leitung), p (Planung), w (Beschäftigte), r (Betriebsrat), s (Beschäftigte, gesperrt), n (Beschäftigte,
   Einladung offen), b/e/h (Leitung mit Konto: aktiv, eingeladen, entzogen). m2: x (Leitung, allein), y (Planung). */
const ROLLE = { p: "planer", w: "mitarbeiter", r: "betriebsrat", s: "mitarbeiter", n: "mitarbeiter", y: "planer" };
const person = (id) => ({ id, vorname: "V", nachname: `Person-${id}`, rolle: ROLLE[id] || "leitung", bereich: "e1",
  status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = (id, personen) => ({ id, name: `Haus ${id}`, status: "aktiv", einheiten: [{ id: "e1" }],
  standorte: [], dienstarten: [{ id: "F", name: "F" }], personen: personen.map(person),
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] });

const Z = {
  a: { person: "a", betrieb: 0, mandantId: "m1" }, p: { person: "p", betrieb: 0, mandantId: "m1" },
  w: { person: "w", betrieb: 0, mandantId: "m1" }, r: { person: "r", betrieb: 0, mandantId: "m1" },
  s: { person: "s", betrieb: 0, mandantId: "m1" },
  x: { person: "x", betrieb: 1, mandantId: "m2" }, y: { person: "y", betrieb: 1, mandantId: "m2" },
};
const F = {};
const KO = {};

async function einrichten(name) {
  const b = await anfrage(daten, "/api/anmelden", { zugangscode: Z[name].code, zweifaktorAktion: "beginnen" });
  expect(b.status, b.roh).toBe(200);
  const f = await anfrage(daten, "/api/anmelden",
    { zugangscode: Z[name].code, zweifaktorAktion: "bestaetigen", zweifaktor: totp(b.geheimnis) });
  expect(f.status, f.roh).toBe(200);
  F[name] = b.geheimnis;
}
async function angemeldet(name) {
  weiter();
  const a = await anfrage(daten, "/api/anmelden",
    { zugangscode: Z[name].code, ...(F[name] ? { zweifaktor: totp(F[name]) } : {}) });
  expect(a.token, a.roh).toBeTruthy();
  return a.token;
}
async function konto(name, { person: pid, mandantId = "m1", betrieb: bi = 0, status = "aktiv" }) {
  const s = laden();
  const email = `${name}@example.invalid`;
  const a = await A.accountAnlegen(s, { email, status: "aktiv", passwort: await PWM.passwortAblegen(PW),
    emailVerifiziertAm: "2026-01-01T00:00:00.000Z" });
  expect(a.ok, JSON.stringify(a)).toBe(true);
  const m = await A.mitgliedschaftAnlegen(s, { accountId: a.account.id, raum: RAUM, betrieb: bi, mandantId,
    rolle: "leitung", person: pid, status });
  expect(m.ok, JSON.stringify(m)).toBe(true);
  KO[name] = { id: a.account.id, email };
}
const liste = (token) => anfrage(einladung, "/api/einladung/zugaenge", {}, token);
const zeile = (r, art, personId) => r.zugaenge.find((z) => z.art === art && z.person && z.person.id === personId);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(jetzt);
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-zgl-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-zugangsliste-pruefung-0123456789ab";
  delete process.env.CENTRIC_ZUGANG_ZWEITE_LEITUNG;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  SCHUTZ = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(SCHUTZ.GRENZEN)) SCHUTZ.GRENZEN[art] = { ...SCHUTZ.GRENZEN[art], versuche: 100000 };
  SCHUTZ.WEITERE.anmelden = { ziel: { versuche: 100000, fenster: 300 }, gesamt: { versuche: 100000, fenster: 300 } };
  SCHUTZ.NOTGRENZEN.anmelden = { versuche: 100000, fenster: 300, gesamt: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  einladung = (await import("../server/funktionen/einladung.mjs")).default;
  K = await import("../server/lib/konten.mjs");
  CODES = await import("../server/lib/codes.mjs");
  A = await import("../server/lib/accounts.mjs");
  KF = await import("../server/lib/kontofaktor.mjs");
  L = await import("../server/lib/einladungen.mjs");
  PWM = await import("../server/lib/passwoerter.mjs");
  B = await import("../server/lib/bestand.mjs");
  await B.bestandSchreiben(laden(), RAUM, { version: 9, stand: 1, session: null,
    mandanten: [betrieb("m1", ["a", "p", "w", "r", "s", "n", "b", "e", "h"]), betrieb("m2", ["x", "y"])] },
  { durch: "Pruefung" });
  let i = 0;
  for (const [name, z] of Object.entries(Z)) {
    i += 1;
    z.code = `ZL${i}0-PRUE-000${i}`;
    await K.kontoSchreiben(laden(), CODES.ablageSchluessel(z.code), { name: "Test", bestand: RAUM,
      rolle: ROLLE[name] || "leitung", person: z.person, betrieb: z.betrieb, mandantId: z.mandantId, demo: false,
      angelegt: "2026-01-01T00:00:00.000Z",
      ...(name === "s" ? { gesperrt: true, gesperrtAm: "2026-02-01T00:00:00.000Z" } : {}) });
  }
  /* Demo-Leitung in m1: kein Zugang des Betriebs, erscheint nie. */
  await K.kontoSchreiben(laden(), CODES.ablageSchluessel("ZLD0-DEMO-0001"), { name: "Demo", bestand: RAUM,
    rolle: "leitung", person: "a", betrieb: 0, mandantId: "m1", demo: true, angelegt: "2026-01-01T00:00:00.000Z" });
  for (const name of ["a", "p", "x", "y"]) await einrichten(name);
  await konto("b", { person: "b" });
  await konto("e", { person: "e", status: "eingeladen" });
  await konto("h", { person: "h" });
  await A.mitgliedschaftEntziehen(laden(), KO.h.id, RAUM);
  await konto("xk", { person: "x", mandantId: "m2", betrieb: 1 });

  /* m1: offene Einladung für n (mit Zustimmung nicht nötig: n hatte nie einen Faktor). */
  const ta = await angemeldet("a");
  weiter();
  const en = await anfrage(einladung, "/api/einladung", { personId: "n", bestaetigung: { zweifaktor: totp(F.a) } }, ta);
  expect(en.status, en.roh).toBe(200);
  /* m2: x ist die einzige Leitung. y hatte einen Faktor: Zugang sperren, neu einladen — ohne zweite Zustimmung. */
  const tx = await angemeldet("x");
  const sp = await anfrage(daten, "/api/zugang-sperren", { kennung: CODES.ablageSchluessel(Z.y.code).slice(-8) }, tx);
  expect(sp.status, sp.roh).toBe(200);
  weiter();
  const ey = await anfrage(einladung, "/api/einladung", { personId: "y", bestaetigung: { zweifaktor: totp(F.x) } }, tx);
  expect(ey.status, ey.roh).toBe(200);
  expect(ey.ohneZweiteLeitung).toBe(true);
});
afterAll(async () => { vi.useRealTimers(); await rm(wurzel, { recursive: true, force: true }); });

describe("1. Inhalt für die Leitung (m1)", () => {
  it("aktive, gesperrte und ausstehende Zugänge mit Rolle und Person", async () => {
    const r = await liste(await angemeldet("a"));
    expect(r.status, r.roh).toBe(200);
    expect(r.gekuerzt).toBe(false);
    expect(zeile(r, "code", "a")).toMatchObject({ stand: "aktiv", rolle: "leitung", person: { name: "V Person-a" } });
    expect(zeile(r, "code", "p")).toMatchObject({ stand: "aktiv", rolle: "planer" });
    expect(zeile(r, "code", "s")).toMatchObject({ stand: "gesperrt", rolle: "mitarbeiter", gesperrtAm: "2026-02-01T00:00:00.000Z" });
    expect(zeile(r, "konto", "b")).toMatchObject({ stand: "aktiv", rolle: "leitung" });
    expect(zeile(r, "konto", "e")).toMatchObject({ stand: "ausstehend", rolle: "leitung" });
    expect(zeile(r, "konto", "h")).toMatchObject({ stand: "gesperrt", entzogen: true });
    expect(zeile(r, "einladung", "n")).toMatchObject({ stand: "ausstehend", rolle: "mitarbeiter" });
    expect(typeof zeile(r, "einladung", "n").bis).toBe("number");
    /* Die Demo-Leitung ist kein Zugang des Betriebs. */
    expect(r.zugaenge.filter((z) => z.art === "code" && z.person && z.person.id === "a")).toHaveLength(1);
    /* Erlaubte Felder, sonst nichts. */
    const ERLAUBT = new Set(["art", "stand", "rolle", "person", "seit", "bis", "gesperrtAm", "selbstGesperrt",
      "entzogen", "ohneZweiteZustimmung", "identitaet"]);
    for (const z of r.zugaenge) for (const f of Object.keys(z)) expect(ERLAUBT.has(f), f).toBe(true);
  });

  it("keine Codes, Prüfwerte, Token, Adressen, Kontokennungen; keine fremden Betriebe", async () => {
    const r = await liste(await angemeldet("a"));
    expect(r.status).toBe(200);
    for (const z of Object.values(Z)) {
      expect(r.roh).not.toContain(z.code);
      expect(r.roh).not.toContain(CODES.ablageSchluessel(z.code));
      expect(r.roh).not.toContain(CODES.ablageSchluessel(z.code).slice(-8));
    }
    for (const k of Object.values(KO)) { expect(r.roh).not.toContain(k.email); expect(r.roh).not.toContain(k.id); }
    expect(r.roh).not.toMatch(/geheimnis|passwort|token|zweifaktor|tokenSchluessel/i);
    expect(r.zugaenge.some((z) => z.person && ["x", "y"].includes(z.person.id))).toBe(false);
    expect(r.roh).not.toContain("Person-x");
    expect(r.roh).not.toContain("Person-y");
  });
});

describe("2. Vermerk ohne zweite Zustimmung (m2, eine Leitung)", () => {
  it("die offene Einladung trägt den Vermerk mit Grund, die Leitung von m2 sieht nur m2", async () => {
    const r = await liste(await angemeldet("x"));
    expect(r.status, r.roh).toBe(200);
    expect(zeile(r, "einladung", "y")).toMatchObject({ stand: "ausstehend",
      ohneZweiteZustimmung: { grund: L.GRUND_KEINE_WEITERE } });
    expect(zeile(r, "code", "y")).toMatchObject({ stand: "gesperrt" });
    expect(zeile(r, "konto", "x")).toMatchObject({ stand: "aktiv" });
    expect(r.zugaenge.every((z) => !z.person || ["x", "y"].includes(z.person.id))).toBe(true);
  });

  it("nach dem Einlösen steht der Vermerk am Zugang", async () => {
    /* Die Einladung für y einlösen: über die Bibliothek, das Token liegt nur beim Ausstellen vor — also neu ausstellen. */
    const tx = await angemeldet("x");
    weiter();
    const ey = await anfrage(einladung, "/api/einladung", { personId: "y", bestaetigung: { zweifaktor: totp(F.x) } }, tx);
    expect(ey.status, ey.roh).toBe(200);
    const an = await anfrage(einladung, "/api/einladung/annehmen", { einladung: ey.einladung });
    expect(an.status, an.roh).toBe(200);
    const r = await liste(await angemeldet("x"));
    const neu = r.zugaenge.filter((z) => z.art === "code" && z.person && z.person.id === "y" && z.stand === "aktiv");
    expect(neu).toHaveLength(1);
    expect(neu[0].ohneZweiteZustimmung).toEqual({ grund: L.GRUND_KEINE_WEITERE });
    expect(r.roh).not.toContain(an.zugangscode);
    expect(r.roh).not.toContain(ey.einladung);
  });
});

describe("3. Je Rolle: der Server entscheidet", () => {
  for (const [name, rolle] of [["p", "Planung"], ["w", "Beschäftigte"], ["r", "Betriebsrat"]]) {
    it(`${rolle}: 403 ohne Inhalt`, async () => {
      const r = await liste(await angemeldet(name));
      expect(r.status, r.roh).toBe(403);
      expect(r.zugaenge).toBeUndefined();
    });
  }
  it("ohne Sitzung: 401", async () => {
    const r = await liste(null);
    expect(r.status).toBe(401);
    expect(r.zugaenge).toBeUndefined();
  });
  it("Betreiber, Demo, nicht eindeutig gebundener Zugang: abgewiesen (Bibliothek)", async () => {
    const bestand = (await B.bestandLesenStreng(laden(), RAUM)).bestand;
    const basis = { bestand: RAUM, mandantId: "m1", person: "a", rolle: "leitung", konto: "k" };
    for (const s of [{ ...basis, rolle: "betreiber" }, { ...basis, demo: true }, { ...basis, mandantId: null },
      { ...basis, mandantId: "m9" }, { ...basis, rolle: "mitarbeiter", person: "w" }]) {
      const r = await L.zugangsliste(laden(), { sitzung: s, bestand });
      expect(r.ok, JSON.stringify(s)).toBe(false);
      expect([401, 403]).toContain(/** @type {any} */ (r).status);
    }
    const ok = await L.zugangsliste(laden(), { sitzung: basis, bestand });
    expect(ok.ok).toBe(true);
  });
});

describe("4. Lesefehler", () => {
  it("Konten oder Mitgliedschaften nicht lesbar: 503, keine Teilliste", async () => {
    const bestand = (await B.bestandLesenStreng(laden(), RAUM)).bestand;
    const sitzung = { bestand: RAUM, mandantId: "m1", person: "a", rolle: "leitung", konto: "k" };
    const echt = laden();
    const kaputt = (praefix) => new Proxy(echt, { get(t, n) {
      if (n === "list") return async (o) => { if (String(o && o.prefix).startsWith(praefix)) throw new Error("weg"); return t.list(o); };
      const v = t[n]; return typeof v === "function" ? v.bind(t) : v;
    } });
    for (const praefix of ["konto", "raummitglied:", "einladung:"]) {
      const r = await L.zugangsliste(kaputt(praefix), { sitzung, bestand });
      expect(r.ok, praefix).toBe(false);
      expect(/** @type {any} */ (r).status).toBe(503);
    }
  });
});
