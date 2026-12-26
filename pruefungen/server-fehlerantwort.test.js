/* ==========================================================================
   SERVER — Fehlerantwort bei Anfragen mit Rumpf

   Wirft eine Funktion bei einer Anfrage mit Rumpf, muss der Server 500 bzw. 503 senden und den Fall protokollieren.
   `req.destroyed` ist nach gelesenem Rumpf immer wahr; maßgeblich ist, ob die Antwortseite noch beschreibbar ist.
   Legt der Aufrufer vor der Antwort auf, bleiben Antwort und Fehlereintrag weiterhin aus.

   Der Server ist eine Byte-Kopie der echten server.mjs in einem Wegwerfverzeichnis, mit eigenen Probe-Funktionen
   statt server/funktionen (server/lib und node_modules sind verknüpft). Nur Loopback, freier Port, Prozessende
   garantiert.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { serverStarten } from "./hilfen/port.mjs";
import { copyFile, mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const PROBE = `
import { BESTAND_UNLESBAR } from "../lib/bestand.mjs";
export const config = { path: ["/probe/*", "/kalender/feed/*"] };
export default async (req) => {
  const pfad = new URL(req.url).pathname;
  const rumpf = req.method === "GET" ? "" : await req.text();
  if (pfad === "/probe/ok") return new Response("ok " + rumpf.length);
  if (pfad === "/probe/wirft") throw new Error("probe-ausnahme-500");
  if (pfad === "/probe/voruebergehend")
    throw Object.assign(new Error("probe-ausnahme-503"), { code: BESTAND_UNLESBAR });
  if (pfad === "/probe/os-fehler")
    throw Object.assign(new Error("probe-os-fehler"), { code: "ENOENT" });
  if (pfad === "/probe/spaet") { await new Promise((w) => setTimeout(w, 500)); throw new Error("probe-ausnahme-spaet"); }
  if (pfad.startsWith("/kalender/feed/")) throw new Error("probe-ausnahme-feed");
  return new Response("?", { status: 404 });
};
`;

let kind, B, PORT, ausgabe = () => "", ordner, daten, statik;

const ZEIT = 8000;
const senden = (pfad, rumpf = '{"a":1}', methode = "POST") =>
  fetch(`${B}${pfad}`, { method: methode, headers: { "content-type": "application/json" },
    ...(rumpf === null ? {} : { body: rumpf }), signal: AbortSignal.timeout(ZEIT) });

beforeAll(async () => {
  ordner = await mkdtemp(path.join(tmpdir(), "centric-fehlerantwort-"));
  daten = await mkdtemp(path.join(tmpdir(), "centric-fehlerantwort-daten-"));
  statik = await mkdtemp(path.join(tmpdir(), "centric-fehlerantwort-statik-"));
  await writeFile(path.join(statik, "index.html"), "<!doctype html><title>Probe</title>");
  await copyFile(path.join(WURZEL, "server.mjs"), path.join(ordner, "server.mjs"));
  await writeFile(path.join(ordner, "package.json"), '{"type":"module"}');
  await mkdir(path.join(ordner, "server", "funktionen"), { recursive: true });
  await symlink(path.join(WURZEL, "server", "lib"), path.join(ordner, "server", "lib"));
  await symlink(path.join(WURZEL, "node_modules"), path.join(ordner, "node_modules"));
  await writeFile(path.join(ordner, "server", "funktionen", "probe.mjs"), PROBE);
  const s = await serverStarten({ cwd: ordner,
    env: { CENTRIC_STATIK: statik, CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien", CENTRIC_ADMIN: "probe-geheim",
      /* ABN-C1: In der Auslieferung (NODE_ENV=production) verweigert der Server den Start ohne Pfeffer. */
      CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0000000000", NODE_ENV: "production" } });
  ({ kind, port: PORT, basis: B } = s);
  ausgabe = s.log;
}, 60000);

afterAll(async () => {
  if (kind && kind.exitCode === null) {
    const ende = new Promise((r) => kind.once("exit", r));
    kind.kill("SIGKILL");
    await ende;
  }
  for (const o of [ordner, daten, statik]) if (o) await rm(o, { recursive: true, force: true });
});

describe("Ausnahme einer Funktion bei Anfrage mit Rumpf", () => {
  it("die Probe-Funktion antwortet bei Erfolg (Grundlinie)", async () => {
    const a = await senden("/probe/ok");
    expect([a.status, await a.text()]).toEqual([200, "ok 7"]);
  });

  it("POST mit Rumpf: 500 statt Hänger, mit Protokolleintrag", async () => {
    const vorher = ausgabe().length;
    const a = await senden("/probe/wirft");
    expect(a.status).toBe(500);
    expect((await a.json()).fehler).toBe("Interner Fehler.");
    const neu = ausgabe().slice(vorher);
    expect(neu).toMatch(/POST \/probe\/wirft:/);
    expect(neu).toContain("probe-ausnahme-500");
  });

  it("POST mit Rumpf und vorübergehendem Fehler: 503 mit Code", async () => {
    const vorher = ausgabe().length;
    const a = await senden("/probe/voruebergehend");
    expect(a.status).toBe(503);
    expect((await a.json()).code).toBe("BESTAND_UNLESBAR");
    expect(ausgabe().slice(vorher)).toContain("probe-ausnahme-503");
  });

  it("POST mit Rumpf und OS-Fehlercode (ENOENT): 500 ohne Weitergabe des rohen Fehlercodes", async () => {
    const vorher = ausgabe().length;
    const a = await senden("/probe/os-fehler");
    expect(a.status).toBe(500);
    const rumpf = await a.json();
    expect(rumpf.fehler).toBe("Interner Fehler.");
    expect(rumpf.code).toBeUndefined();
    expect(JSON.stringify(rumpf)).not.toContain("ENOENT");
    expect(ausgabe().slice(vorher)).toContain("probe-os-fehler");
  });

  it("ohne Rumpf (GET) wie bisher 500", async () => {
    const a = await senden("/probe/wirft", null, "GET");
    expect(a.status).toBe(500);
  });

  it("die Adresse im Protokoll bleibt geschwärzt", async () => {
    const vorher = ausgabe().length;
    const a = await senden("/kalender/feed/GEHEIMER-TEIL-1234?x=1");
    expect(a.status).toBe(500);
    const neu = ausgabe().slice(vorher);
    expect(neu).toContain("[geschwärzt]");
    expect(neu).not.toContain("GEHEIMER-TEIL-1234");
  });

  it("der Server lebt weiter", async () => {
    expect((await fetch(`${B}/gesund`)).status).toBe(200);
  });
});

describe("Abbruch durch den Aufrufer", () => {
  it("Verbindung vor der Antwort geschlossen: kein Fehlereintrag, Server lebt", async () => {
    const vorher = ausgabe().length;
    await new Promise((erfuellt) => {
      const s = connect(PORT, "127.0.0.1", () => {
        s.write("POST /probe/spaet HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 7\r\n\r\n{\"a\":1}");
        setTimeout(() => { s.destroy(); erfuellt(); }, 100);
      });
    });
    await new Promise((w) => setTimeout(w, 900));   // die Funktion wirft erst nach 500 ms
    expect((await fetch(`${B}/gesund`)).status).toBe(200);
    expect(ausgabe().slice(vorher)).not.toContain("probe-ausnahme-spaet");
  });
});
