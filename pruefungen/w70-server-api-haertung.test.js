/* ==========================================================================
   W70 — SERVER-API-HÄRTUNG (lage.mjs, einsatzauswertung.mjs, planhistorie.mjs)

   Prüft:
   - lage.mjs: CSRF-Abweisung (403 bei fremder Origin), JSON-Tiefe (400),
     Array-Rumpf (400), x-content-type-options: nosniff, 401 ohne Sitzung
   - einsatzauswertung.mjs: JSON-Tiefe (400), x-content-type-options: nosniff
   - planhistorie.mjs: JSON-Tiefe (400), Array-Rumpf (400), >8192 Bytes (413)
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const WIRT = "127.0.0.1:3000";
let wurzel, zustand, store, sitzungAnlegen, B;
let lageHandler, eaHandler, phHandler;
let betreiberToken, leitungToken;

const tiefObj = (n = 30) => {
  let o = { wert: 1 };
  for (let i = 0; i < n; i++) o = { a: o };
  return o;
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w70-api-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w70-api-z-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w70-api-haertung-0123456789abcdef";
  process.env.CENTRIC_EINSATZ_AUSWERTUNG = "true";

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));

  lageHandler = (await import("../server/funktionen/lage.mjs")).default;
  eaHandler = (await import("../server/funktionen/einsatzauswertung.mjs")).default;
  phHandler = (await import("../server/funktionen/planhistorie.mjs")).default;

  await B.bestandSchreiben(store, "w70-raum", {
    version: 9,
    mandanten: [{
      id: "m1",
      name: "W70 Betrieb",
      einheiten: [{ id: "e1", name: "Team" }],
      personen: [{ id: "l1", vorname: "Lina", nachname: "Leitung", rolle: "leitung", einheitId: "e1", status: "aktiv", eintritt: "2025-01-01", zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }] }],
    }],
  }, { durch: "W70-Setup" });

  betreiberToken = (await sitzungAnlegen({
    bestand: "w70-raum", name: "W70 Betreiber", rolle: "betreiber", person: null, betrieb: null, mandantId: null, zweifaktor: true,
  }, 3600_000)).token;
  leitungToken = (await sitzungAnlegen({
    bestand: "w70-raum", name: "Lina Leitung", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", zweifaktor: true,
  }, 3600_000)).token;
}, 60000);

afterAll(async () => {
  delete process.env.CENTRIC_EINSATZ_AUSWERTUNG;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

describe("W70 Server-API-Härtung", () => {
  it("lage.mjs blockt fremde Origin (CSRF 403), übertiefes JSON (400), Arrays (400) und setzt nosniff", async () => {
    const csrf = await lageHandler(new Request(`http://${WIRT}/lage`, {
      method: "POST",
      headers: { host: WIRT, origin: "https://angreifer.example", "content-type": "application/json", authorization: `Bearer ${betreiberToken}` },
      body: JSON.stringify({ aktion: "push-entfernen" }),
    }));
    expect(csrf.status).toBe(403);
    expect(csrf.headers.get("x-content-type-options")).toBe("nosniff");

    const ohneAuth = await lageHandler(new Request(`http://${WIRT}/lage`, { headers: { host: WIRT } }));
    expect(ohneAuth.status).toBe(401);
    expect(ohneAuth.headers.get("x-content-type-options")).toBe("nosniff");

    const arr = await lageHandler(new Request(`http://${WIRT}/lage`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${betreiberToken}` },
      body: "[]",
    }));
    expect(arr.status).toBe(400);

    const tief = await lageHandler(new Request(`http://${WIRT}/lage`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${betreiberToken}` },
      body: JSON.stringify(tiefObj(70)),
    }));
    expect(tief.status).toBe(400);
    expect((await tief.json()).fehler).toBe("Der Rumpf ist zu tief verschachtelt.");
  });

  it("einsatzauswertung.mjs weist übertiefes JSON (400) ab und setzt nosniff", async () => {
    const r = await eaHandler(new Request(`http://${WIRT}/api/einsatzauswertung`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${leitungToken}` },
      body: JSON.stringify(tiefObj(70)),
    }));
    expect(r.status).toBe(400);
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await r.json()).fehler).toBe("Der Rumpf ist zu tief verschachtelt.");
  });

  it("planhistorie.mjs weist Arrays (400), >8192 Bytes (413) und übertiefes JSON (400) ab", async () => {
    const arr = await phHandler(new Request(`http://${WIRT}/api/planhistorie`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${leitungToken}` },
      body: "[]",
    }));
    expect(arr.status).toBe(400);

    const gross = await phHandler(new Request(`http://${WIRT}/api/planhistorie`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${leitungToken}` },
      body: JSON.stringify({ aktion: "loeschen", id: "x".repeat(9000) }),
    }));
    expect(gross.status).toBe(413);

    const tief = await phHandler(new Request(`http://${WIRT}/api/planhistorie`, {
      method: "POST",
      headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", authorization: `Bearer ${leitungToken}` },
      body: JSON.stringify(tiefObj(70)),
    }));
    expect(tief.status).toBe(400);
    expect((await tief.json()).fehler).toBe("Der Rumpf ist zu tief verschachtelt.");
  });
});
