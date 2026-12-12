/* Ein Feld „toString“ im JSON-Rumpf darf nie als Serverfehler enden: 400 vor jeder Verwendung (lib/rumpftiefe.mjs). */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { zuTief } from "../server/lib/rumpftiefe.mjs";

const WIRT = "127.0.0.1:3000";
const VORHER = { ...process.env };
let wurzel, handler;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-eingaben-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ABLAGE: "dateien", CENTRIC_ADMIN: "probe-geheim",
    CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789" });
  handler = {
    daten: (await import("../server/funktionen/daten.mjs")).default,
    konto: (await import("../server/funktionen/anmeldung.mjs")).default,
    einrichten: (await import("../server/funktionen/einrichten.mjs")).default,
  };
}, 60000);

afterAll(async () => {
  for (const k of Object.keys(process.env)) if (!(k in VORHER)) delete process.env[k];
  Object.assign(process.env, VORHER);
  await rm(wurzel, { recursive: true, force: true });
});

let nr = 0;
const senden = (h, pfad, rumpf) => h(new Request(`http://${WIRT}${pfad}`, { method: "POST",
  headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": `10.7.0.${++nr}` },
  body: JSON.stringify(rumpf) }), {});

const BOESE = [{ toString: 1 }, [{ toString: null }]];

describe("Rumpf mit Feld toString", () => {
  it("wird in jeder Tiefe erkannt, gewöhnliche Rümpfe nicht", () => {
    expect(zuTief({ a: [{ b: { toString: 1 } }] })).toBe(true);
    expect(zuTief({ a: "toString", valueOf: 1, liste: ["toString"] })).toBe(false);
  });

  it.each([
    ["daten", "/api/anmelden", (w) => ({ zugangscode: w })],
    ["konto", "/api/account/anmelden", (w) => ({ email: w, passwort: w })],
    ["einrichten", "/einrichten", (w) => ({ verwaltung: w })],
  ])("%s %s: 400 statt Serverfehler", async (name, pfad, rumpf) => {
    for (const wert of BOESE) {
      const a = await senden(handler[name], pfad, rumpf(wert));
      expect(a.status).toBe(400);
    }
  });
});
