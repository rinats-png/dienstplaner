// zeit-ok: echter Kindprozess; gewartet wird mit Wanduhr auf die Prozesssperre und das Ende (Frist), keine Zeitlogik im Test
/* ==========================================================================
   Beenden vor dem Ende des Starts (CI-Befund 16.12.2026, werkzeuge-im-bild.sh)

   Die Prozesssperre der Ablage wird früh im Start gesetzt, die Signalbehandlung für SIGTERM/SIGINT stand erst am Ende
   der Datei. Im Container ist der Server Prozess 1 und ohne Handler wirkt SIGTERM dort nicht: `docker stop` wartete die
   ganze Frist ab, beendete dann hart, und die Sperre blieb 45 Sekunden bestehen. Jetzt beendet ein früher Handler sofort
   (Exit 0, die Sperre wird beim Beenden freigegeben).
   Echter Kindprozess auf einer Wegwerf-Ablage, nur synthetische Werte. Nur wo SIGTERM als Signal ankommt (Linux, CI).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { spawn } from "node:child_process";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { freierPort } from "./hilfen/port.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const gibtEs = (p) => stat(p).then(() => true, () => false);

describe.skipIf(process.platform === "win32")("Beenden vor dem Ende des Starts", () => {
  /* Mehrere Durchläufe: Das Fenster zwischen Anlegen der Sperrdatei und Freigabe beim Beenden ist kurz; auf einem trägen
     CI-Rechner blieb die Sperre einmal liegen. */
  for (let runde = 1; runde <= 4; runde++) it(`SIGTERM gleich nach dem Setzen der Prozesssperre (Runde ${runde}): Exit 0 innerhalb weniger Sekunden, Sperre weg`, async () => {
    const wurzel = await mkdtemp(path.join(tmpdir(), "centric-beenden-"));
    try {
      const daten = path.join(wurzel, "daten"), zustand = path.join(wurzel, "zustand");
      const port = await freierPort();
      const kind = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, stdio: "ignore", env: {
        ...process.env, CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: zustand, CENTRIC_ADMIN: "pruefung-geheim",
        CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-beenden-vor-start-0123", CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(port) } });
      const ende = new Promise((r) => kind.once("exit", (code, signal) => r({ code, signal })));
      const sperre = path.join(daten, ".prozess");
      const bis = Date.now() + 20_000;
      while (Date.now() < bis && !(await gibtEs(sperre))) await warte(5);
      expect(await gibtEs(sperre), "Prozesssperre wurde nicht gesetzt").toBe(true);
      kind.kill("SIGTERM");
      const ergebnis = await Promise.race([ende, warte(8_000).then(() => "hängt")]);
      if (ergebnis === "hängt") kind.kill("SIGKILL");
      expect(ergebnis, "Server reagierte nicht auf SIGTERM").not.toBe("hängt");
      expect(ergebnis).toEqual({ code: 0, signal: null });
      expect(await gibtEs(sperre), "Prozesssperre blieb liegen").toBe(false);
    } finally { await rm(wurzel, { recursive: true, force: true }); }
  }, 40_000);
});
