// zeit-ok: Die Uhr wird nur für den TOTP-Schritt gelesen, den der Server mit derselben laufenden Uhr prüft; ein fester Zeitpunkt würde die Prüfung nicht stärker machen.
/* ==========================================================================
   AU-2 (Stabilisierung 15.12.2026): /api/import/* prüft den zweiten Faktor gegen die WIRKSAME Rolle

   Mit CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1 trägt eine Sitzung ohne bestandenen zweiten Faktor keine Rechte einer Rolle
   mit Faktor — auch nicht, wenn die Person erst nach der Anmeldung dazu wurde (daten.mjs, einladung.mjs, zustellung.mjs).
   Der Import ließ so eine Sitzung nach einer Hochstufung durch die Rechteprüfung (Antwort 404 statt 401). Jetzt wie
   an den anderen Wegen: Sitzung endet, 401 „neu-anmelden“.

   Über die echten Handler mit Wegwerfablage — nur erfundene Testdaten.
   Aufruf: npx vitest run pruefungen/au-import-zweitfaktor.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 30000, hookTimeout: 60000 });

const WIRT = "127.0.0.1:3000";
const RAUM = "au-import-faktor";
let wurzel, laden, daten, importWeg, K, ablageSchluessel, B, ZF;
let nr = 0;

const anfrage = async (handler, pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.32.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await handler(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const person = (id, rolle, extra = {}) => ({ id, vorname: `Test${id}`, nachname: `Person${id}`, rolle, bereich: "e1",
  status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const bestand = (rollen) => ({ version: 9, stand: 1, session: null, mandanten: [{
  id: "m-a", name: "Testbetrieb", status: "aktiv", tarif: "pro", einheiten: [{ id: "e1" }], standorte: [],
  dienstarten: [{ id: "F", name: "F" }], abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [],
  personen: [person("al", "leitung"), person("ap", "planer"), person("am", rollen.am), person("an", rollen.an)] }] });
const anlegen = (code, rolle, personId) => K.kontoSchreiben(laden(), ablageSchluessel(code), {
  name: "Test", bestand: RAUM, rolle, person: personId, betrieb: 0, mandantId: "m-a", demo: false,
  angelegt: "2026-01-01T00:00:00.000Z" });
const anmelden = async (code, extra = {}) => {
  const a = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code, ...extra } });
  expect(a.token, a.roh).toBeTruthy();
  return a.token;
};
/* Leitung/Planung mit bestandenem zweitem Faktor (Einrichten, dann Anmelden mit dem nächsten Zeitschritt). */
async function mitFaktor(code) {
  const b1 = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code, zweifaktorAktion: "beginnen" } });
  expect(b1.geheimnis, b1.roh).toBeTruthy();
  const geheim = ZF.base32Dekodieren(b1.geheimnis);
  const startSchritt = ZF.schrittZu(Date.now()); // zeit-ok: Live-TOTP gegen Serveruhr, einheitlicher Startschritt
  const b2 = await anfrage(daten, "/api/anmelden", { rumpf: { zugangscode: code, zweifaktorAktion: "bestaetigen", zweifaktor: ZF.hotp(geheim, startSchritt) } });
  expect(b2.status, b2.roh).toBe(200);
  const naechsterSchritt = Math.max(startSchritt + 1, ZF.schrittZu(Date.now())); // zeit-ok: strikt unbenutzt und innerhalb des ±1-Fensters
  return anmelden(code, { zweifaktor: ZF.hotp(geheim, naechsterSchritt) });
}
const aendern = async (personId, rolle) => {
  const g = await B.bestandLesen(laden(), RAUM);
  const b = JSON.parse(JSON.stringify(g.bestand));
  b.mandanten[0].personen.find((p) => p.id === personId).rolle = rolle;
  await B.bestandSchreiben(laden(), RAUM, b, { durch: "Pruefung" });
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-au-import-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "1";
  process.env.CENTRIC_IMPORT_AKTIV = "true";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  importWeg = (await import("../server/funktionen/import.mjs")).default;
  K = await import("../server/lib/konten.mjs");
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  await B.bestandSchreiben(laden(), RAUM, bestand({ am: "mitarbeiter", an: "mitarbeiter" }), { durch: "Pruefung" });
  await anlegen("AUI1-LEIT-0001", "leitung", "al");
  await anlegen("AUI2-MITA-0002", "mitarbeiter", "am");
  await anlegen("AUI3-MITA-0003", "mitarbeiter", "an");
  await anlegen("AUI4-PLAN-0004", "planer", "ap");
});
afterAll(async () => {
  delete process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
  delete process.env.CENTRIC_IMPORT_AKTIV;
  await rm(wurzel, { recursive: true, force: true });
});

const analyse = (t) => anfrage(importWeg, "/api/import/analyse", { token: t, rumpf: {} });

describe("AU-2: Import nach Hochstufung ohne zweiten Faktor", () => {
  it("Beschäftigte ohne Faktor: 403 vor und 401 mit Sitzungsende nach der Hochstufung zur Planung", async () => {
    const t = await anmelden("AUI2-MITA-0002");
    expect((await analyse(t)).status).toBe(403);
    await aendern("am", "planer");
    const r = await analyse(t);
    expect(r.status, r.roh).toBe(401);
    expect(r.zweifaktor).toBe("neu-anmelden");
    /* Die Sitzung ist beendet. Das bindet NICHT an die Korrektur (der zentrale Weg beendet die Sitzung ebenso und
       liefert 401); gebunden wird die Korrektur allein durch die 401 am Import oben. Nur als Folgeprüfung. */
    expect((await anfrage(daten, "/api/bestand", { methode: "GET", token: t })).status).toBe(401);
  });

  it("Gegenprobe: dieselbe Hochstufung, aber mit bestandenem zweitem Faktor von Anfang an — kein 401 durch die Faktorprüfung", async () => {
    const t = await mitFaktor("AUI4-PLAN-0004");
    const r = await analyse(t);
    expect(r.status, r.roh).not.toBe(401);
    expect(r.status, r.roh).not.toBe(403);
  });

  it("Gegenprobe: Beschäftigte, die Beschäftigte bleibt, bekommt weiter 403 und behält die Sitzung", async () => {
    const t = await anmelden("AUI3-MITA-0003");
    expect((await analyse(t)).status).toBe(403);
    expect((await anfrage(daten, "/api/bestand", { methode: "GET", token: t })).status).toBe(200);
  });

  it("Gegenprobe: der Weg bleibt ohne Sitzung 401 und mit ausgeschaltetem Schalter 404", async () => {
    expect((await analyse(null)).status).toBe(401);
    delete process.env.CENTRIC_IMPORT_AKTIV;
    try { expect((await analyse(null)).status).toBe(404); } finally { process.env.CENTRIC_IMPORT_AKTIV = "true"; }
  });
});
