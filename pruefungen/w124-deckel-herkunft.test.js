/* ==========================================================================
   W124: Dienst-Deckel der Sperrversuche und eine einzelne Herkunft (Analyse, Ist-Stand)

   W123 hat belegt: Weist die Bremse über `gesamt` (oder die Notbremse) ab, ist `wartet` kurz (ab 1 s). Die gezählte Sperre
   einer Herkunft endet dann entsprechend früh, und `sperrStand` beginnt bei null. Diese Prüfung hält den IST-Stand am
   Anmeldeweg fest (feste Uhr), als Grundlage für docs/acc45/DECKEL-HERKUNFT.md:

   W1  Solange der Deckel hält, kommt ein gültiger Code einer anderen Herkunft auch bei voller Gesamtgrenze durch.
   W2  Eine Flotte hält nur die Gesamtgrenze (400 je 5 min) gleichmäßig voll; EINE weitere Herkunft reißt dann den
       Deckel allein. Danach wird der gültige Code einer unbeteiligten Herkunft abgewiesen (429), bis das Fenster des
       Deckels endet UND die Gesamtgrenze wieder Platz hat.
   W3  Deckel gerissen, Gesamtgrenze frei: Der gültige Code einer sauberen Herkunft kommt über die Bremse durch.
   W4  Ursache: Bei Abweisung über `gesamt` wird die Herkunft nicht vermerkt (keine eigene Sperre, keine Stufe).

   Ändert eine spätere Korrektur das Verhalten, wird W2 rot und ist bewusst nachzuziehen.
   Aufruf: npx vitest run pruefungen/w124-deckel-herkunft.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 300000 });

const WIRT = "127.0.0.1:3000";
let wurzel, S, daten, laden, kontoSchreiben, ablageSchluessel;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w124-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  delete process.env.REDIS_REST_URL;
  delete process.env.REDIS_REST_TOKEN;
  S = await import("../server/lib/schutz.mjs");
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  const B = await import("../server/lib/bestand.mjs");
  await B.bestandSchreiben(laden(), "w124-raum", { version: 9, mandanten: [
    { id: "m1", name: "Haus", einheiten: [{ id: "e1" }], personen: [{ id: "l", rolle: "leitung", bereich: "ALLE" }] }] },
  { durch: "Pruefung" });
}, 60000);
afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });
beforeEach(async () => {
  S.sperrversuchZuruecksetzen();
  const s = (await import("../server/lib/ablage.mjs")).getStore({ name: "centric-takt", consistency: "strong" });
  const { blobs } = await s.list({});
  for (const b of blobs) await s.delete(b.key).catch(() => {});
});
afterEach(() => { vi.useRealTimers(); });

let nr = 0;
const anfrage = (ip, zugangscode) => new Request(`http://${WIRT}/api/anmelden`, { method: "POST",
  headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": ip },
  body: JSON.stringify({ zugangscode }) });
async function anmelden(ip, zugangscode) {
  const a = await daten(anfrage(ip, zugangscode), {});
  return { status: a.status, retryAfter: Number(a.headers.get("retry-after")) || 0 };
}
async function gueltig() {
  const c = `WVZW-${String(++nr).padStart(4, "0")}-GUET`;
  await kontoSchreiben(laden(), ablageSchluessel(c), { name: `Code ${c}`, bestand: "w124-raum", rolle: "mitarbeiter",
    person: null, betrieb: 0, mandantId: "m1", angelegt: "2026-01-01T00:00:00.000Z" });
  return c;
}
const unbekannt = () => `WVUN-${String(++nr).padStart(4, "0")}-NIXX`;
const kennungVon = (ip) => S.kennung(anfrage(ip, "x"), null);

const FENSTER = 300 * 1000;
/* Ein Fensteranfang des Deckels plus 1 s; die Flotte füllt ab hier. */
const T0 = Math.floor(Date.parse("2026-12-04T10:00:00.000Z") / FENSTER) * FENSTER + 1000;

let flottenNr = 0;
/** Die Flotte: je Herkunft ein Fehlversuch, bis die Gesamtgrenze der Bremse abweist. Gibt die Zahl der Herkünfte zurück. */
async function flotteFuellt() {
  let n = 0;
  for (;;) {
    const b = await S.bremse("anmelden", `a:w124-flotte-${++flottenNr}`, null);
    if (!b.frei) { expect(b.dimension).toBe("gesamt"); return n; }
    n++;
  }
}
/** Gleichmäßig über 300 s füllen (400 Fehlversuche im Abstand 0,75 s): Danach fällt laufend der älteste heraus. */
async function flotteGleichmaessig(ab) {
  for (let i = 0; i < 400; i++) {
    vi.setSystemTime(ab + i * 750);
    expect((await S.bremse("anmelden", `a:w124-flotte-${++flottenNr}`, null)).frei).toBe(true);
  }
  return ab + 400 * 750;
}

describe("W1/W3: gültige Codes anderer Herkünfte", () => {
  it("W1: Gesamtgrenze voll, Deckel hält → gültiger Code einer anderen Herkunft kommt durch", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    await flotteFuellt();
    expect((await anmelden("10.124.1.1", unbekannt())).status, "Fehlversuch: Gesamtgrenze").toBe(429);
    expect((await anmelden("10.124.1.2", await gueltig())).status).toBe(200);
  });

  it("W3: Deckel gerissen, Gesamtgrenze frei → gültiger Code einer sauberen Herkunft kommt über die Bremse durch", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    for (let q = 0; q < 140; q++) for (let i = 0; i < 9; i++) S.sperrversuchZaehlen(`a:w124-q-${q}`, 300);
    expect(S.gueltigeDurchlassen("a:w124-egal")).toBe(false);
    expect((await anmelden("10.124.3.1", await gueltig())).status).toBe(200);
  });
});

describe("W2: eine einzelne Herkunft reißt den Deckel, solange eine Flotte die Gesamtgrenze voll hält", () => {
  it("danach wird der gültige Code einer unbeteiligten Herkunft abgewiesen", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    let t = await flotteGleichmaessig(T0);
    const angreifer = "10.124.2.1", ka = kennungVon(angreifer);
    let runden = 0, nachfuellen = 0, kurz = 0;
    for (; runden < 400 && S.gueltigeDurchlassen("a:w124-unbeteiligt"); runden++) {
      vi.setSystemTime(t);
      nachfuellen += await flotteFuellt();          // die Flotte ersetzt, was herausgefallen ist
      let ra = 0;
      while (S.gueltigeDurchlassen(ka)) {
        const r = await anmelden(angreifer, unbekannt());
        expect(r.status, "jeder Versuch des Angreifers wird über die Gesamtgrenze abgewiesen").toBe(429);
        ra = r.retryAfter;
      }
      if (ra <= 2) kurz++;
      t += Math.max(1, ra) * 1000 + 1;
    }
    expect(S.gueltigeDurchlassen("a:w124-unbeteiligt"), "Deckel gerissen").toBe(false);
    expect(runden, "rund 1201 / 9 Runden einer Herkunft").toBeLessThanOrEqual(135);
    expect(kurz, "die Wartezeit über `gesamt` ist kurz (1–2 s)").toBe(runden);
    expect(t - T0, "alles im selben Fenster des Deckels").toBeLessThan(2 * FENSTER);
    /* Die Herkunft des Angreifers hat keine eigene Sperre (W4): Die Bremse vermerkt sie bei `gesamt` nicht. */
    const s = (await import("../server/lib/ablage.mjs")).getStore({ name: "centric-takt", consistency: "strong" });
    expect(await s.get(`sperre:anmelden:${ka}`, { type: "json" })).toBeFalsy();
    /* Wirkung: Ein gültiger Code einer unbeteiligten Herkunft wird abgewiesen. */
    vi.setSystemTime(t);
    await flotteFuellt();
    const legit = await anmelden("10.124.2.99", await gueltig());
    expect(legit.status, "Verfügbarkeitsschwäche: gültiger Code abgewiesen").toBe(429);
    /* Kennzahlen für die Analyse. */
    console.log(`W124: Runden ${runden}, Flotte nachgefüllt ${nachfuellen} (plus 400 zu Beginn), Zeit ${Math.round((t - T0) / 1000)} s`);
  });
});
