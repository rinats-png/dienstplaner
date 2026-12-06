/* ==========================================================================
   W212 Teil 1c (N-05 a): GET /api/klaerungsbericht?monat=JJJJ-MM, dunkel hinter CENTRIC_KLAERUNGSBERICHT (Vorgabe aus).
   Nur lesend; nur Personen, die den Lohnexport freigeben dürfen (freigabeBerechtigte, keine neuen Rechte); nur der eigene Betrieb;
   dem Exportstand zugeordnet (optional `abdruck` muss passen). Echte Handler, Wegwerfablage, synthetische Daten.
   ========================================================================== */
// zeit-ok: Uhr fest (fake timers, nur Date).
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { VERSION } from "../src/migration.js";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-06T09:00:00Z";
const PFEFFER = "pfeffer-w212-nur-zum-pruefen-0123456789";
const ABDRUCK = "ab".repeat(16);
let wurzel, zustand, laden, daten, B, sitzungAnlegen, A;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w212-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w212-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  A = await import("../src/App.jsx");
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});
afterEach(() => { delete process.env.CENTRIC_KLAERUNGSBERICHT; });

let nr = 0;
const anfrage = async (pfad, token, methode = "GET") => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.212.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (token) kopf.authorization = `Bearer ${token}`;
  if (methode !== "GET") kopf["content-type"] = "application/json";
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: "{}" }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const lesen = (pfad, token) => anfrage(pfad, token);
const sitzung = async (raum, rolle, person, betrieb = 0, extra = {}) => {
  nr += 1;
  return (await sitzungAnlegen({ bestand: raum, name: "Pruefperson", rolle, person, betrieb, mandantId: betrieb === 0 ? "m1" : "m2", einheit: null,
    konto: `pruef-w212-${rolle}-${nr}`, zweifaktor: true, ...extra }, 3600000)).token;
};
/* Zwei Betriebe: m1 mit zwei ungeklärten Fällen im November 2026 (abgeschlossen), m2 mit einem eigenen. Erfundene Daten. */
const raum = async (name) => {
  const m1 = A.leererMandant("W212 Haus Eins (erfunden)", "pflege");
  m1.id = "m1";
  m1.personen = [{ id: "l1", name: "Lena Leitung", rolle: "leitung", personalnummer: "L-1" }, { id: "b1", name: "Bert Beschaeftigt", rolle: "mitarbeiter", personalnummer: "B-1" },
    { id: "pl", name: "Paula Planung", rolle: "planung", personalnummer: "P-1" }];
  m1.einstempeln = { "b1|2026-11-10": { antraege: [{ id: "a1", status: "offen", selbstKlaerung: true, grund: "geheimer Grund" }] } };
  m1.erfassung = { "b1|2026-11-12": { selbstauskunft: { status: "offen", selbstKlaerung: true, text: "geheimer Freitext" } } };
  m1.monatsabschluss = { "2026-11": { abgeschlossen: true, am: "2026-12-01T08:00:00.000Z", abdruck: ABDRUCK, stand: "ev-1", revision: 1, verlauf: [{ art: "abschluss" }] } };
  const m2 = A.leererMandant("W212 Haus Zwei (erfunden)", "pflege");
  m2.id = "m2";
  m2.personen = [{ id: "x1", name: "Xaver Zwei", rolle: "leitung", personalnummer: "X-1" }];
  m2.einstempeln = { "x1|2026-11-03": { antraege: [{ id: "z1", status: "offen", selbstKlaerung: true }] } };
  await B.bestandSchreiben(laden(), name, { version: VERSION, mandanten: [m1, m2] }, { durch: "Pruefung" });
};
const an = () => { process.env.CENTRIC_KLAERUNGSBERICHT = "true"; };

describe("W212 Klärungsbericht-Endpunkt", () => {
  it("E1 Schalter aus: 404 für alle, auch für die Leitung", async () => {
    await raum("w212-e1");
    const t = await sitzung("w212-e1", "leitung", "l1");
    expect((await lesen("/api/klaerungsbericht?monat=2026-11", t)).status).toBe(404);
    process.env.CENTRIC_KLAERUNGSBERICHT = "1";
    expect((await lesen("/api/klaerungsbericht?monat=2026-11", t)).status).toBe(404);
  });
  it("E2 Leitung: Bericht des eigenen Betriebs mit Exportbezug und Hash; keine Namen, Texte, Werte, kein fremder Betrieb", async () => {
    an(); await raum("w212-e2");
    const t = await sitzung("w212-e2", "leitung", "l1");
    const r = await lesen("/api/klaerungsbericht?monat=2026-11", t);
    expect(r.status).toBe(200);
    expect(r.bericht.summe).toEqual({ offen: 2, abgelaufen: 0 });
    expect(r.bericht.exportBezug).toEqual({ monat: "2026-11", abgeschlossen: true, revision: 1, abdruck: ABDRUCK, stand: "ev-1" });
    expect(r.bericht.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(r.bericht.faelle.map((f) => f.person.personalnummer)).toEqual(["B-1", "B-1"]);
    for (const n of ["Lena", "Bert", "Paula", "Xaver", "Haus", "geheimer", "X-1", "z1"]) expect(r.roh).not.toContain(n);
  });
  it("E3 Bezug auf den Exportstand: passender Abdruck 200, abweichender 409 ohne Bericht", async () => {
    an(); await raum("w212-e3");
    const t = await sitzung("w212-e3", "leitung", "l1");
    expect((await lesen(`/api/klaerungsbericht?monat=2026-11&abdruck=${ABDRUCK}`, t)).status).toBe(200);
    const f = await lesen(`/api/klaerungsbericht?monat=2026-11&abdruck=${"cd".repeat(16)}`, t);
    expect(f.status).toBe(409);
    expect(f.bericht).toBeUndefined();
  });
  it("E4 Mandantentrennung: Leitung des zweiten Betriebs sieht nur dessen Fall", async () => {
    an(); await raum("w212-e4");
    const t = await sitzung("w212-e4", "leitung", "x1", 1);
    const r = await lesen("/api/klaerungsbericht?monat=2026-11", t);
    expect(r.status).toBe(200);
    expect(r.bericht.faelle.map((f) => f.person.personalnummer)).toEqual(["X-1"]);
    expect(r.roh).not.toContain("B-1");
  });
  it("E5 Negativtests je Rolle: Planung, Beschäftigte, Betreiber, ohne Anmeldung, Person fehlt im Betrieb — nie 200", async () => {
    an(); await raum("w212-e5");
    const rollen = [["planung", "pl"], ["mitarbeiter", "b1"], ["betreiber", null], ["leitung", "fremd"]];
    for (const [rolle, person] of rollen) {
      const t = await sitzung("w212-e5", rolle, person);
      const r = await lesen("/api/klaerungsbericht?monat=2026-11", t);
      expect([401, 403], `${rolle}/${person}`).toContain(r.status);
      expect(r.roh).not.toContain("B-1");
    }
    expect((await lesen("/api/klaerungsbericht?monat=2026-11")).status).toBe(401);
  });
  it("E6 Eingaben: Monat fehlt oder ohne Form 400; nur GET", async () => {
    an(); await raum("w212-e6");
    const t = await sitzung("w212-e6", "leitung", "l1");
    for (const q of ["", "?monat=morgen", "?monat=2026-13"]) expect((await lesen(`/api/klaerungsbericht${q}`, t)).status).toBe(400);
    expect([404, 405]).toContain((await anfrage("/api/klaerungsbericht?monat=2026-11", t, "POST")).status);
  });
  it("E7 schreibt nichts: der Bestand ist nach dem Lesen unverändert", async () => {
    an(); await raum("w212-e7");
    const vorher = JSON.stringify((await B.bestandLesenStreng(laden(), "w212-e7")).bestand);
    const t = await sitzung("w212-e7", "leitung", "l1");
    await lesen("/api/klaerungsbericht?monat=2026-11", t);
    expect(JSON.stringify((await B.bestandLesenStreng(laden(), "w212-e7")).bestand)).toBe(vorher);
  });
});
