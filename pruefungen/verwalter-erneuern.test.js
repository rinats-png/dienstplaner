/* ==========================================================================
   W6d R5: deploy/betreiber/verwalter-erneuern.py schickt den Verwalterschlüssel
   (Betreibercode) als Bearer an CENTRIC_APP.

   - CENTRIC_APP war frei wählbar, auch http:// — der Schlüssel ginge im Klartext
     übers Netz. Erwartet: nur https:// (lokal 127.0.0.1/localhost für Prüfungen
     ausdrücklich nicht), Abbruch VOR der Abfrage des Schlüssels.
   - urllib folgt Weiterleitungen und nimmt den Authorization-Kopf mit, auch zu
     einem anderen Host. Erwartet: keine Weiterleitung wird verfolgt.
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { execFile, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "deploy", "betreiber", "verwalter-erneuern.py");
const python = spawnSync("python3", ["--version"]).status === 0;
const ci = !!process.env.CI && !["", "0", "false"].includes(String(process.env.CI).toLowerCase());

const lauf = (args, { env = {}, eingabe = "" } = {}) => new Promise((fertig) => {
  const k = execFile("python3", args, { env: { ...process.env, ...env }, timeout: 20000 },
    (fehler, stdout, stderr) => fertig({ code: fehler ? fehler.code : 0, stdout, stderr }));
  k.stdin.end(eingabe);
});

describe.skipIf(!python && !ci)("verwalter-erneuern.py", () => {
  it("Python ist vorhanden (in der CI Pflicht)", () => { expect(python).toBe(true); });

  it("http:// als CENTRIC_APP: Abbruch, bevor ein Schlüssel abgefragt wird", async () => {
    for (const app of ["http://app.centric-dienstplanung.de", "ftp://x", "app.centric-dienstplanung.de"]) {
      const r = await lauf([SKRIPT], { env: { CENTRIC_APP: app }, eingabe: "geheim-schluessel\n" });
      expect(r.code, app).toBe(1);
      expect(r.stdout + r.stderr, app).toMatch(/https/);
      expect(r.stdout + r.stderr, app).not.toMatch(/Bisheriger Verwalterschl/);
      expect(r.stdout + r.stderr).not.toContain("geheim-schluessel");
    }
  }, 60000);

  it("eine Weiterleitung wird nicht verfolgt — der Schlüssel erreicht kein zweites Ziel", async () => {
    const gesehen = [];
    const ziel = createServer((req, res) => { gesehen.push(req.headers.authorization || ""); res.end("{}"); });
    await new Promise((r) => ziel.listen(0, "127.0.0.1", r));
    const zp = /** @type {any} */ (ziel.address()).port;
    const quelle = createServer((req, res) => {
      res.writeHead(302, { location: `http://127.0.0.1:${zp}/fremd` }); res.end();
    });
    await new Promise((r) => quelle.listen(0, "127.0.0.1", r));
    const qp = /** @type {any} */ (quelle.address()).port;
    try {
      const code = [
        "import importlib.util, sys, json",
        `spec = importlib.util.spec_from_file_location("ve", ${JSON.stringify(SKRIPT)})`,
        "m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)",
        `m.URL = "http://127.0.0.1:${qp}/einrichten/verwalter"`,
        "st, d = m.aufruf('GET', 'geheim-schluessel', '')",
        "print(json.dumps({'status': st}))",
      ].join("\n");
      const r = await lauf(["-c", code], { env: { CENTRIC_APP: "https://app.centric-dienstplanung.de" } });
      expect(r.code, r.stderr).toBe(0);
      expect(JSON.parse(r.stdout.trim().split("\n").pop()).status).toBe(302);
      expect(gesehen).toEqual([]);
    } finally {
      ziel.close(); quelle.close();
    }
  }, 60000);
});
