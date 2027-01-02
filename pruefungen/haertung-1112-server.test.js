/* ==========================================================================
   HÄRTUNG 11.12.2026 — Ausnahme eines Handlers nach gelesenem Rumpf

   server.mjs beantwortet eine Ausnahme mit 500 und einer Protokollzeile, außer der Aufrufer hat aufgelegt. Erkannt
   wird das an der Verbindung (server/lib/aufgelegt.mjs), nicht an req.destroyed: Das ist nach jedem vollständig
   gelesenen Rumpf wahr.

     1  aufruferAufgelegt mit einem echten node:http-Server: Ein Handler, der den Rumpf liest und dann wirft, bekommt
        eine 500-Antwort (binnen fünf Sekunden). Gegenprobe: Hat der Aufrufer aufgelegt, meldet die Funktion das.
     2  server.mjs nutzt diese Prüfung im Ausnahmeweg (Quelltext).
     3  Echter Server (node server.mjs als Kindprozess, Wegwerfablage, nur Loopback): POST an die /einrichten-Wege mit
        einem Rumpf, der kein Objekt ist, wird binnen fünf Sekunden beantwortet (401), und der Server lebt weiter.
   Keine Uhr: Fristen nur über AbortSignal.timeout.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createServer } from "node:http";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { aufruferAufgelegt } from "../server/lib/aufgelegt.mjs";
import { serverStarten } from "./hilfen/port.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LIMIT = 60_000;
const FRIST = 5_000;

/** Rumpf lesen wie server.mjs (rumpfEinlesen): bis zum Ende. */
const rumpfLesen = (req) => new Promise((ok, nein) => {
  const teile = [];
  req.on("data", (s) => teile.push(s));
  req.on("end", () => ok(Buffer.concat(teile)));
  req.on("error", nein);
});

/** Ein kleiner Server mit demselben Ausnahmeweg wie server.mjs. */
async function probeServer(handler) {
  const befunde = [];
  const s = createServer(async (req, res) => {
    try { await handler(req, res); }
    catch (e) {
      befunde.push({ aufgelegt: aufruferAufgelegt(req, res), fehler: String(e && e.message) });
      if (aufruferAufgelegt(req, res)) return;
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ fehler: "Interner Fehler." }));
    }
  });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const { port } = /** @type {import("node:net").AddressInfo} */ (s.address());
  return { basis: `http://127.0.0.1:${port}`, befunde, schliessen: () => new Promise((r) => { s.closeAllConnections(); s.close(r); }) };
}

describe("1 aufruferAufgelegt", () => {
  it("Ausnahme nach gelesenem Rumpf: Antwort 500 binnen fünf Sekunden", async () => {
    const p = await probeServer(async (req) => {
      await rumpfLesen(req);
      throw new Error("absichtlich-haertung-1112");
    });
    try {
      const a = await fetch(`${p.basis}/probe`, { method: "POST", headers: { "content-type": "application/json" },
        body: "null", signal: AbortSignal.timeout(FRIST) });
      expect(a.status).toBe(500);
      expect(p.befunde).toEqual([{ aufgelegt: false, fehler: "absichtlich-haertung-1112" }]);
    } finally { await p.schliessen(); }
  }, LIMIT);

  it("Ausnahme ohne Rumpf (GET): ebenso 500", async () => {
    const p = await probeServer(async () => { throw new Error("absichtlich-get-haertung-1112"); });
    try {
      const a = await fetch(`${p.basis}/probe`, { signal: AbortSignal.timeout(FRIST) });
      expect(a.status).toBe(500);
    } finally { await p.schliessen(); }
  }, LIMIT);

  it("Gegenprobe: Hat der Aufrufer aufgelegt, meldet die Funktion das", async () => {
    let gemeldet, rumpfDa;
    const fertig = new Promise((r) => { gemeldet = r; });
    const hatRumpf = new Promise((r) => { rumpfDa = r; });
    const p = await probeServer(async (req, res) => {
      await rumpfLesen(req);
      rumpfDa();
      await new Promise((r) => res.once("close", r));
      gemeldet(aufruferAufgelegt(req, res));
    });
    try {
      const ab = new AbortController();
      const anfrage = fetch(`${p.basis}/probe`, { method: "POST", body: "{}", signal: ab.signal }).catch(() => null);
      /* Erst abbrechen, wenn der Server den Rumpf sicher gelesen hat. */
      await hatRumpf;
      ab.abort();
      await anfrage;
      expect(await fertig).toBe(true);
    } finally { await p.schliessen(); }
  }, LIMIT);
});

describe("2 server.mjs: Ausnahmeweg", () => {
  it("prüft die Verbindung, nicht req.destroyed", async () => {
    const q = await readFile(path.join(WURZEL, "server.mjs"), "utf8");
    expect(q).toMatch(/if \(aufruferAufgelegt\(req, res\)\) return;/);
    expect(q).not.toMatch(/if \(req\.destroyed \|\|/);
  });
});

describe("3 echter Server: /einrichten mit Rumpf ohne Objekt", () => {
  const PFEFFER = "pfeffer-nur-zum-pruefen-haertung-1112-server-0123";
  const VERWALTUNG = "verwaltung-nur-zum-pruefen-haertung-1112-server-9c2e";
  let statik, daten, srv;

  beforeAll(async () => {
    statik = await mkdtemp(path.join(tmpdir(), "centric-haertung-1112-statik-"));
    await writeFile(path.join(statik, "index.html"), "<!doctype html><title>H</title>");
    daten = await mkdtemp(path.join(tmpdir(), "centric-haertung-1112-"));
    srv = await serverStarten({ cwd: WURZEL, wartenMs: 30_000, env: {
      CENTRIC_STATIK: statik, CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER,
      NODE_ENV: "production", CENTRIC_AUFRAEUMEN: "aus", CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_UEBERWACHUNG: "aus",
      CENTRIC_ZUSTAND: `${daten}-zustand`, CENTRIC_ADMIN: VERWALTUNG, CENTRIC_VERTRAUTE_PROXYS: undefined } });
  }, LIMIT);

  afterAll(async () => {
    if (srv && srv.kind.exitCode === null && srv.kind.signalCode === null) {
      const ende = new Promise((r) => srv.kind.once("exit", r));
      srv.kind.kill("SIGKILL");
      await ende;
    }
    for (const d of [statik, daten, daten && `${daten}-zustand`]) if (d) await rm(d, { recursive: true, force: true }).catch(() => {});
  });

  for (const weg of ["/einrichten", "/einrichten/verwalter", "/einrichten/uebersicht", "/einrichten/zweifaktor"]) {
    it(`${weg}: Rumpf null → 401 binnen fünf Sekunden`, async () => {
      const a = await fetch(`${srv.basis}${weg}`, { method: "POST", headers: { "content-type": "application/json" },
        body: "null", signal: AbortSignal.timeout(FRIST) });
      expect(a.status).toBe(401);
    }, LIMIT);
  }

  it("Server lebt weiter, kein Ausnahmeeintrag im Protokoll", async () => {
    const g = await fetch(`${srv.basis}/gesund`, { signal: AbortSignal.timeout(FRIST) });
    expect(g.status).toBeLessThan(500);
    expect(srv.log()).not.toMatch(/TypeError/);
  }, LIMIT);
});
