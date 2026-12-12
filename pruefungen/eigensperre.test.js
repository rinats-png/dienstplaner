/* ==========================================================================
   SPERRUNG DES EIGENEN LEITUNGSZUGANGS (Betreiberentscheidung 12.12.2026)

   Über die echten Handler (/api/zugang-sperren, /api/anmelden, /api/einladung)
   mit Wegwerfablage — nur erfundene Testdaten.

   Aufruf: npx vitest run pruefungen/eigensperre.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.setConfig({ testTimeout: 30000, hookTimeout: 60000 });

const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, einladung, K, ablageSchluessel, B, A, ES;
let nr = 0, lauf = 0;

const anfrage = async (handler, pfad, { rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.19.${Math.floor(nr / 250)}.${nr % 250}`,
    "content-type": "application/json" };
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: "POST", headers: kopf,
    body: JSON.stringify(rumpf || {}) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};

const person = (id, rolle, extra = {}) => ({ id, vorname: `Test${id}`, nachname: `Person${id}`, rolle, bereich: "e1",
  status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const betrieb = (id, personen) => ({ id, name: `Testbetrieb ${id}`, status: "aktiv", tarif: "pro", einheiten: [{ id: "e1" }],
  standorte: [], dienstarten: [{ id: "F", name: "F" }], personen,
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] });
const bestand = () => ({ version: 9, stand: 1, session: null, mandanten: [
  betrieb("m-a", [person("al", "leitung"), person("al2", "leitung"), person("am", "mitarbeiter")]),
  betrieb("m-b", [person("bl", "leitung"), person("bl2", "leitung")]),
] });

/* Jeder Fall bekommt einen eigenen Raum: Sperrungen wirken dauerhaft. */
let RAUM;
const codes = () => {
  const n = String(lauf).padStart(4, "0");
  return { al: `EIG1-LEIT-${n}`, al2: `EIG2-LEIT-${n}`, am: `EIG3-MITA-${n}`, bl: `EIG4-LEIT-${n}`, bl2: `EIG5-LEIT-${n}` };
};
let C;

const anlegen = (code, rolle, personId, extra = {}) => K.kontoSchreiben(laden(), ablageSchluessel(code), {
  name: "Test", bestand: RAUM, rolle, person: personId, betrieb: 0, mandantId: "m-a", demo: false,
  angelegt: "2026-01-01T00:00:00.000Z", ...extra });
const anmelden = async (code) => {
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code } });
  expect(a.token, a.roh).toBeTruthy();
  return a.token;
};
const sperren = (token, rumpf) => anfrage(daten, "/api/zugang-sperren", { token, rumpf });
const konto = (code) => K.kontoLesenStreng(laden(), ablageSchluessel(code));
const gesperrt = async (code) => !!(await konto(code)).gesperrt;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-eigensperre-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  einladung = (await import("../server/funktionen/einladung.mjs")).default;
  K = await import("../server/lib/konten.mjs");
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  A = await import("../server/lib/accounts.mjs");
  ES = await import("../server/lib/eigensperre.mjs");
});
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

beforeEach(async () => {
  lauf += 1;
  RAUM = `eigensperre-${lauf}`;
  C = codes();
  await B.bestandSchreiben(laden(), RAUM, bestand(), { durch: "Pruefung" });
  await anlegen(C.al, "leitung", "al");
  await anlegen(C.al2, "leitung", "al2");
  await anlegen(C.am, "mitarbeiter", "am");
  await anlegen(C.bl, "leitung", "bl", { betrieb: 1, mandantId: "m-b" });
  await anlegen(C.bl2, "leitung", "bl2", { betrieb: 1, mandantId: "m-b" });
});

describe("Nachweis der Nutzbarkeit", () => {
  it("die Anmeldung einer Leitung wird am Code vermerkt, die anderer Rollen nicht", async () => {
    await anmelden(C.al);
    await anmelden(C.am);
    expect((await konto(C.al)).angemeldetAm).toMatch(/^\d{4}-/);
    expect((await konto(C.am)).angemeldetAm).toBeUndefined();
  });
});

describe("Bewusste Sperrung des eigenen Zugangs", () => {
  it("gelingt mit einer zweiten, schon angemeldeten Leitung; die eigene Sitzung endet", async () => {
    const t = await anmelden(C.al);
    await anmelden(C.al2);
    const r = await sperren(t, { eigenenSperren: true });
    expect(r.status, r.roh).toBe(200);
    expect(r).toMatchObject({ gesperrt: 1, eigenerZugangGesperrt: true });
    expect(await gesperrt(C.al)).toBe(true);
    expect(await gesperrt(C.al2)).toBe(false);
    expect((await sperren(t, { eigenenSperren: true })).status).toBe(401);
  });

  it("ohne ausdrückliche Bestätigung sperrt kein Weg den eigenen Zugang", async () => {
    const t = await anmelden(C.al);
    await anmelden(C.al2);
    const h = ablageSchluessel(C.al);
    for (const rumpf of [{ code: C.al }, { pruefsumme: h }, { kennung: h.slice(-8) },
      { code: C.al, eigenenSperren: "true" }, { code: C.al, eigenenSperren: 1 }]) {
      const r = await sperren(t, rumpf);
      expect(r.status, r.roh).toBe(400);
      expect(r.bestaetigung).toBe("eigener-zugang");
    }
    expect(await gesperrt(C.al)).toBe(false);
  });

  const nichtNutzbar = [
    ["nie angemeldet (Code womöglich nie angekommen)", {}],
    ["gesperrt", { angemeldetAm: "2026-12-01T00:00:00.000Z", gesperrt: true }],
    ["abgelaufen", { angemeldetAm: "2026-12-01T00:00:00.000Z", laeuftAb: "2026-01-02T00:00:00.000Z" }],
    ["Demozugang", { angemeldetAm: "2026-12-01T00:00:00.000Z", demo: true }],
    ["dieselbe Person mit einem weiteren Code", { angemeldetAm: "2026-12-01T00:00:00.000Z", person: "al" }],
    ["ohne Person", { angemeldetAm: "2026-12-01T00:00:00.000Z", person: null }],
    ["Person ist keine Leitung", { angemeldetAm: "2026-12-01T00:00:00.000Z", person: "am" }],
    ["Person gibt es nicht mehr", { angemeldetAm: "2026-12-01T00:00:00.000Z", person: "weg" }],
    ["umgeschlüsselter Altschlüssel", { angemeldetAm: "2026-12-01T00:00:00.000Z", ersetztDurch: "p1:anderswo" }],
  ];
  it.each(nichtNutzbar)("die zweite Leitung zählt nicht: %s", async (_name, extra) => {
    await anlegen(C.al2, "leitung", "al2", extra);
    const t = await anmelden(C.al);
    const r = await sperren(t, { eigenenSperren: true });
    expect(r.status, r.roh).toBe(409);
    expect(r.grund).toBe("kein-anderer-zugang");
    expect(await gesperrt(C.al)).toBe(false);
  });

  it("Mandantentrennung: die Leitung eines anderen Betriebs oder Raums zählt nicht und bleibt unberührt", async () => {
    const t = await anmelden(C.al);
    await anmelden(C.bl);
    await anmelden(C.bl2);
    await anlegen("EIG9-FREM-0009", "leitung", "al2", { bestand: `${RAUM}-x`, angemeldetAm: "2026-12-01T00:00:00.000Z" });
    await anlegen(C.al2, "leitung", "al2", { gesperrt: true });
    const r = await sperren(t, { eigenenSperren: true });
    expect(r.status, r.roh).toBe(409);
    const fremd = await sperren(t, { code: C.bl });
    expect(fremd).toMatchObject({ status: 200, gesperrt: 0 });
    expect(await gesperrt(C.bl)).toBe(false);
  });

  it("Rechte: Beschäftigte sperren auch mit eigenenSperren nichts", async () => {
    const t = await anmelden(C.am);
    const r = await sperren(t, { eigenenSperren: true });
    expect(r.status).toBe(403);
    expect(await gesperrt(C.am)).toBe(false);
  });

  it("zwei Leitungen sperren sich gleichzeitig selbst: genau eine gelingt", async () => {
    const [t1, t2] = [await anmelden(C.al), await anmelden(C.al2)];
    const r = await Promise.all([sperren(t1, { eigenenSperren: true }), sperren(t2, { eigenenSperren: true })]);
    expect(r.map((x) => x.status).sort(), r.map((x) => x.roh).join()).toEqual([200, 409]);
    expect([await gesperrt(C.al), await gesperrt(C.al2)].filter(Boolean)).toHaveLength(1);
  });

  it("zwei Leitungen sperren gleichzeitig einander: genau eine gelingt", async () => {
    const [t1, t2] = [await anmelden(C.al), await anmelden(C.al2)];
    const r = await Promise.all([sperren(t1, { code: C.al2 }), sperren(t2, { code: C.al })]);
    expect(r.map((x) => x.status).sort(), r.map((x) => x.roh).join()).toEqual([200, 401]);
    expect([await gesperrt(C.al), await gesperrt(C.al2)].filter(Boolean)).toHaveLength(1);
  });

  it("eine sperrt die andere, während diese sich selbst sperrt: eine Leitung bleibt", async () => {
    const [t1, t2] = [await anmelden(C.al), await anmelden(C.al2)];
    await Promise.all([sperren(t1, { eigenenSperren: true }), sperren(t2, { code: C.al })]);
    expect(await gesperrt(C.al2)).toBe(false);
  });

  it("alle des Betriebs: der eigene bleibt samt seinem Vorgängerschlüssel", async () => {
    const t = await anmelden(C.al);
    await anlegen("EIG8-ALTX-0008", "leitung", "al", { ersetztDurch: ablageSchluessel(C.al) });
    const r = await sperren(t, { alleDesBetriebs: true });
    expect(r.status, r.roh).toBe(200);
    expect(await gesperrt(C.al)).toBe(false);
    expect(await gesperrt(C.al2)).toBe(true);
    expect(await gesperrt(C.bl)).toBe(false);
  });

  it("ein E-Mail-Konto mit Leitung zählt erst nach einer Anmeldung", async () => {
    await anlegen(C.al2, "leitung", "al2", { gesperrt: true });
    const s = laden();
    const a = await A.accountAnlegen(s, { email: `l${lauf}@example.invalid`, status: "aktiv", passwort: "s1$nur-pruefwert",
      emailVerifiziertAm: "2026-12-01T00:00:00.000Z" });
    expect(a.ok, JSON.stringify(a)).toBe(true);
    const id = a.account.id;
    const m = await A.mitgliedschaftAnlegen(s, { accountId: id, raum: RAUM, betrieb: 0, mandantId: "m-a",
      rolle: "leitung", person: "al2", status: "aktiv" });
    expect(m.ok, JSON.stringify(m)).toBe(true);
    const t = await anmelden(C.al);
    expect((await sperren(t, { eigenenSperren: true })).status).toBe(409);
    await A.anmeldungVermerken(s, id);
    const r = await sperren(t, { eigenenSperren: true });
    expect(r.status, r.roh).toBe(200);
  });

  it("unlesbare Konten: nichts wird als nutzbar angenommen", async () => {
    const kaputt = { get: async () => { throw new Error("Ablage"); }, list: async () => ({ blobs: [] }) };
    await expect(ES.anderesLeitungszugangBleibt(kaputt, { raum: RAUM, bestand: bestand(),
      ort: { betrieb: bestand().mandanten[0], index: 0 }, ohne: new Set() })).rejects.toThrow();
  });
});

describe("Verlorene Antwort beim Einlösen einer Einladung", () => {
  it("die Leitung sperrt den Zugang der Einladung und lädt neu ein; die alte Einladung bleibt verbraucht", async () => {
    const t = await anmelden(C.al);
    const ein = () => anfrage(einladung, "/api/einladung", { token: t,
      rumpf: { personId: "am", bestaetigung: { zugangscode: C.al } } });
    await K.kontoAendern(laden(), ablageSchluessel(C.am), (f) => ({ ...f, gesperrt: true }));
    const e1 = await ein();
    expect(e1.status, e1.roh).toBe(200);
    const annehmen = (tok) => anfrage(einladung, "/api/einladung/annehmen", { rumpf: { einladung: tok } });
    const verloren = await annehmen(e1.einladung);
    expect(verloren.status, verloren.roh).toBe(200);
    expect((await annehmen(e1.einladung)).status).toBe(410);
    expect((await ein()).status).toBe(409);
    const r = await sperren(t, { einladung: e1.id });
    expect(r.status, r.roh).toBe(200);
    expect(r.gesperrt).toBe(1);
    expect(await gesperrt(verloren.zugangscode)).toBe(true);
    const e2 = await ein();
    expect(e2.status, e2.roh).toBe(200);
    expect((await annehmen(e1.einladung)).status).toBe(410);
  });

  it("eine fremde Leitung trifft mit der Einladungskennung nichts", async () => {
    await anlegen("EIG7-EINL-0007", "mitarbeiter", "am", { einladung: { id: "abcdefghijklmnop", am: "2026-12-01", von: "al" } });
    const t = await anmelden(C.bl);
    const r = await sperren(t, { einladung: "abcdefghijklmnop" });
    expect(r).toMatchObject({ status: 200, gesperrt: 0 });
    expect(await gesperrt("EIG7-EINL-0007")).toBe(false);
  });

  it("die eigene Einladung ist kein Umweg um die Bestätigung", async () => {
    await anlegen(C.al, "leitung", "al", { einladung: { id: "ponmlkjihgfedcba", am: "2026-12-01", von: "al2" } });
    const t = await anmelden(C.al);
    const r = await sperren(t, { einladung: "ponmlkjihgfedcba" });
    expect(r.status, r.roh).toBe(400);
    expect(await gesperrt(C.al)).toBe(false);
  });
});

describe("Oberfläche", () => {
  it("verlangt das getippte Wort, bevor der Knopf wirkt", async () => {
    const { EigenenZugangSperren, SPERRWORT } = await import("../src/ansichten/eigenzugang.jsx");
    const zu = renderToStaticMarkup(createElement(EigenenZugangSperren, {}));
    expect(zu).toContain("Eigenen Zugang sperren");
    expect(zu).not.toContain("endgültig sperren");
    const offen = renderToStaticMarkup(createElement(EigenenZugangSperren, { vorgabeOffen: true }));
    expect(offen).toContain(SPERRWORT);
    expect(offen).toMatch(/<button[^>]*disabled=""[^>]*>Meinen Zugang endgültig sperren/);
  });

  it("die Einladungsliste bietet bei eingelösten Einladungen „Zugang sperren“ an, sonst nicht", async () => {
    const { EinladungsListe } = await import("../src/ansichten/einladungen.jsx");
    const zeile = (status) => ({ id: status, person: { name: "Test" }, rolle: "mitarbeiter", bis: 0, status });
    const html = (status) => renderToStaticMarkup(createElement(EinladungsListe, { liste: [zeile(status)], onSperren: () => {} }));
    expect(html("eingeloest")).toContain("Zugang sperren");
    expect(html("offen")).not.toContain("Zugang sperren");
    expect(html("widerrufen")).not.toContain("Zugang sperren");
  });
});
