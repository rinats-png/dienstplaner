/* ==========================================================================
   POST /api/preisversion — der eigene Weg für den Wechsel der Preisversion (W14 M-2, Betreiberentscheidung P-7)

   Über die echten Handler (synthetischer Raum): nur der Betreiber, nur mit Zustimmung (wer), Datum vom Server,
   Liste der Zustimmungen; PUT danach ändert die Felder nicht.
   Sonde (routen-inventar.test.js): jede andere Rolle 403 ohne Orakel — dieselbe Antwort für einen vorhandenen und einen
   erfundenen Betrieb, nichts gelesen, nichts geändert; ohne Sitzung 401.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
const RAUM = "preiswechselweg";
let wurzel, laden, daten, B, P, PS;
const TOKEN = {};
let beCode;
let nr = 0;

const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.62.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const gespeichert = async () => (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "ALLE",
  status: "aktiv", geburtstag: "1980-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const grundstand = () => ({ version: 9, mandanten: [{ id: "m1", name: "Testbetrieb (synthetisch)", status: "aktiv", tarif: "pro", pakete: [],
  einstellungen: { ruhezeit: 11 }, einheiten: [{ id: "e1", name: "WB 1" }], dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
  personen: [person("l1", "leitung"), person("p1", "planer"), person("s1", "subplaner"), person("a1", "mitarbeiter"), person("r1", "betriebsrat")],
  abweichungen: {}, einstempeln: {}, erfassung: {}, anfragen: [], nachrichten: [], abwesenheiten: [] }] });

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-preiswechsel-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  vi.useFakeTimers({ toFake: ["Date"] });
  let ms = Date.now();
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  const ZF = await import("../server/lib/zweifaktor.mjs");
  const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  B = await import("../server/lib/bestand.mjs");
  P = await import("../server/lib/preise.mjs");
  PS = await import("../server/lib/paketstand.mjs");
  await B.bestandSchreiben(laden(), RAUM, grundstand(), { durch: "Pruefung" });
  let i = 0;
  for (const [wer, rolle, pid] of [["LT", "leitung", "l1"], ["PL", "planer", "p1"], ["SP", "subplaner", "s1"], ["MA", "mitarbeiter", "a1"],
    ["BR", "betriebsrat", "r1"], ["KU", "kunde", "l1"], ["BE", "betreiber", null]]) {
    i += 1;
    const code = `PVW-${String(i).padStart(4, "0")}-0001`;
    const schl = ablageSchluessel(code);
    await kontoSchreiben(laden(), schl, { name: `${wer}`, bestand: RAUM, rolle, person: pid, betrieb: 0,
      mandantId: rolle === "betreiber" ? null : "m1", angelegt: "2026-01-01T00:00:00.000Z" });
    let anmeldeRumpf = { zugangscode: code };
    if (rolle === "betreiber") {
      const fid = BZ.betreiberZweifaktorId(schl);
      const ein = await ZF.zweifaktorBeginnen(laden(), fid, { name: wer });
      const geheim = ZF.base32Dekodieren(ein.geheimnis);
      await ZF.zweifaktorBestaetigen(laden(), fid, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
      beCode = () => { ms += 30_000; vi.setSystemTime(new Date(ms)); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
      anmeldeRumpf = { zugangscode: code, zweifaktor: beCode() };
    }
    const a = await anfrage("/api/anmelden", { rumpf: anmeldeRumpf });
    expect(a.token, `${wer}: ${a.roh}`).toBeTruthy();
    TOKEN[wer] = a.token;
  }
}, 120000);
afterAll(async () => { vi.useRealTimers(); if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

describe("POST /api/preisversion", () => {
  it("ohne Sitzung: 401", async () => {
    const r = await anfrage("/api/preisversion", { rumpf: { mandantId: "m1", von: "Leitung" } });
    expect(r.status, r.roh).toBe(401);
  });
  it("jede Rolle außer dem Betreiber: 403 ohne Orakel (vorhandener und erfundener Betrieb gleich), nichts geändert", async () => {
    for (const wer of ["LT", "PL", "SP", "MA", "BR", "KU"]) {
      const da = await anfrage("/api/preisversion", { token: TOKEN[wer], rumpf: { mandantId: "m1", von: "Leitung" } });
      const weg = await anfrage("/api/preisversion", { token: TOKEN[wer], rumpf: { mandantId: "gibtsnicht", von: "" } });
      expect(da.status, `${wer}: ${da.roh}`).toBe(403);
      expect(weg.status, wer).toBe(403);
      expect(weg.roh, `${wer}: gleiche Antwort`).toBe(da.roh);
      expect(da.roh, wer).not.toMatch(/preisversion"|2026-1[12]-|Haus|Testbetrieb/);
    }
    const m = await gespeichert();
    expect(m.preisversion).toBeUndefined();
    expect(P.preisversionFuer(m)).toBe(P.ALTE_PREISVERSION);
  });
  it("Betreiber ohne Zustimmung: 400; ohne frischen Code: 401; mit Zustimmung und frischem Code: 200, Datum vom Server, Liste", async () => {
    const ohne = await anfrage("/api/preisversion", { token: TOKEN.BE, rumpf: { mandantId: "m1", von: "  " } });
    expect(ohne.status, ohne.roh).toBe(400);
    const ohneCode = await anfrage("/api/preisversion", { token: TOKEN.BE, rumpf: { mandantId: "m1", von: "Leitung" } });
    expect(ohneCode.status, ohneCode.roh).toBe(401);
    const fremd = await anfrage("/api/preisversion", { token: TOKEN.BE, rumpf: { mandantId: "gibtsnicht", von: "Leitung", zweifaktor: beCode() } });
    expect(fremd.status).toBe(404);
    const r = await anfrage("/api/preisversion", { token: TOKEN.BE, rumpf: { mandantId: "m1", von: "Leitung Haus (synthetisch)", datum: "1999-01-01", zweifaktor: beCode() } });
    expect(r.status, r.roh).toBe(200);
    const m = await gespeichert();
    expect(m.preisversion).toBe(P.AKTUELLE_PREISVERSION);
    expect(m.preisversionZustimmungen).toEqual([{ von: "Leitung Haus (synthetisch)", datum: PS.paketTag(),
      von_version: P.ALTE_PREISVERSION, zu_version: P.AKTUELLE_PREISVERSION }]);
    /* noch einmal: schon aktuell */
    const nochmal = await anfrage("/api/preisversion", { token: TOKEN.BE, rumpf: { mandantId: "m1", von: "Leitung", zweifaktor: beCode() } });
    expect(nochmal.status).toBe(400);
  });
  it("PUT des Betreibers danach: Felder unverändert", async () => {
    const g = await anfrage("/api/bestand", { methode: "GET", token: TOKEN.BE });
    expect(g.status, g.roh).toBe(200);
    const b = JSON.parse(JSON.stringify(g.bestand));
    b.mandanten[0].preisversion = P.ALTE_PREISVERSION;
    b.mandanten[0].preisversionZustimmungen = [];
    const r = await anfrage("/api/bestand", { methode: "PUT", token: TOKEN.BE, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
    expect(r.status, r.roh).toBe(200);
    const m = await gespeichert();
    expect(m.preisversion).toBe(P.AKTUELLE_PREISVERSION);
    expect(m.preisversionZustimmungen).toHaveLength(1);
  });
});
