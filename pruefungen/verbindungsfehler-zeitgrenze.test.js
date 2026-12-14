/* Zeitüberschreitung bei belegter Ereignisschleife: Die Anfrage darf nach der Fehlerantwort nicht mehr ausgeführt
   werden, sonst wird gespeichert und zugleich abgelehnt. */
import { describe, it, expect } from "vitest";
import http from "node:http";
import net from "node:net";
import { readFileSync } from "node:fs";
import { verbindungsfehlerBeantworten } from "../server/lib/verbindungsfehler.mjs";

async function anfrageBeiBelegterSchleife(behandler) {
  let ausgefuehrt = 0;
  const codes = [];
  const server = http.createServer({ connectionsCheckingInterval: 50 }, (req, res) => { ausgefuehrt++; res.end("ok"); });
  server.headersTimeout = 300;
  server.requestTimeout = 600;
  server.on("clientError", (fehler, socket) => { codes.push(/** @type {any} */ (fehler).code); behandler(fehler, socket); });
  await new Promise((fertig) => server.listen(0, "127.0.0.1", () => fertig(undefined)));
  const { port } = /** @type {any} */ (server.address());
  const angenommen = new Promise((fertig) => server.once("connection", fertig));
  const klient = net.connect(port, "127.0.0.1");
  let antwort = "";
  klient.on("data", (d) => { antwort += d; });
  klient.on("error", () => {});
  const geschlossen = new Promise((fertig) => klient.on("close", fertig));
  await angenommen;
  await new Promise((fertig) => klient.write("POST /x HTTP/1.1\r\nHost: a\r\nContent-Length: 2\r\n\r\n{}", () => fertig(undefined)));
  // zeit-ok: echte Zeit nötig, um die Ereignisschleife über die Serverfrist hinaus zu belegen
  const bis = Date.now() + 1200;
  while (Date.now() < bis) { /* Ereignisschleife absichtlich belegt */ }
  await geschlossen;
  await new Promise((fertig) => setTimeout(fertig, 100));
  server.close();
  return { ausgefuehrt, codes, antwort };
}

describe("Verbindungsfehler: Zeitüberschreitung", () => {
  it("führt eine abgewiesene Anfrage nicht aus und meldet nie 400", async () => {
    const r = await anfrageBeiBelegterSchleife(verbindungsfehlerBeantworten);
    expect(r.codes).toContain("ERR_HTTP_REQUEST_TIMEOUT");
    expect(r.ausgefuehrt).toBe(0);
    expect(r.antwort).not.toMatch(/ 400 /);
    if (r.antwort) expect(r.antwort).toMatch(/^HTTP\/1\.1 408 /);
  });

  it("der Server benutzt diesen Behandler", () => {
    const quelle = readFileSync(new URL("../server.mjs", import.meta.url), "utf8");
    expect(quelle).toContain('server.on("clientError", verbindungsfehlerBeantworten);');
  });
});
