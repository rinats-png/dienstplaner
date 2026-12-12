/* ==========================================================================
   RUMPFAUSWERTUNG — ein leerer JSON-Wert (null) ist ein Fehler der Anfrage (400), keine Ausnahme des Servers (5xx) (Stand 12.12.: wie ein leerer Rumpf, siehe haertung-1112.test.js)

   Gegen den echten Server (server.mjs, Wegwerf-Ablage, nur Loopback, freier Port). Die Reihenfolge der Prüfungen bleibt:
   Ein Rumpf ohne Schlüssel bekommt weiter 401. (Die Bremse des Wegs zählt jede Anfrage: wenige Aufrufe je Server.)
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { serverStarten } from "./hilfen/port.mjs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCHLUESSEL = "probe-schluessel-leerer-wert";
let kind, B, daten, statik;

const post = (pfad, rumpf, kopf = {}) =>
  fetch(`${B}${pfad}`, { method: "POST", headers: { "content-type": "application/json", ...kopf }, body: rumpf,
    signal: AbortSignal.timeout(8000) });

beforeAll(async () => {
  statik = await mkdtemp(path.join(tmpdir(), "centric-leerwert-statik-"));
  daten = await mkdtemp(path.join(tmpdir(), "centric-leerwert-daten-"));
  await writeFile(path.join(statik, "index.html"), "<!doctype html><title>Probe</title>");
  const s = await serverStarten({
    cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."),
    env: { CENTRIC_STATIK: statik, CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien", CENTRIC_ADMIN: SCHLUESSEL,
      /* ABN-C1: In der Auslieferung (NODE_ENV=production) verweigert der Server den Start ohne Pfeffer. */
      CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0000000000", NODE_ENV: "production" } });
  ({ kind, basis: B } = s);
}, 60000);

afterAll(async () => {
  if (kind && kind.exitCode === null) {
    const ende = new Promise((r) => kind.once("exit", r));
    kind.kill("SIGKILL");
    await ende;
  }
  for (const o of [statik, daten]) if (o) await rm(o, { recursive: true, force: true });
});

describe("leerer JSON-Wert im Rumpf", () => {
  for (const pfad of ["/einrichten"]) {
    it(`${pfad}: null zählt wie ein leerer Rumpf (401 ohne Schlüssel), nicht 5xx`, async () => {
      const a = await post(pfad, "null");
      expect(a.status).toBe(401);
      expect((await a.json()).fehler).toBeTruthy();
    });
  }

  it("Rumpf kein Objekt (Liste, Zahl): wie leer, 401 ohne Schlüssel", async () => {
    for (const r of ["[]", "42"]) expect((await post("/einrichten/verwalter", r)).status).toBe(401);
  });

  it("null mit Schlüssel im Kopf: wie leerer Rumpf; in der Auslieferung verlangt die Übersicht den zweiten Faktor (403), keine Ausnahme", async () => {
    const a = await post("/einrichten/uebersicht", "null", { authorization: `Bearer ${SCHLUESSEL}` });
    expect(a.status).toBe(403);
  });

  it("Reihenfolge unverändert: leeres Objekt ohne Schlüssel weiter 401", async () => {
    expect((await post("/einrichten/uebersicht", "{}")).status).toBe(401);
  });
});
