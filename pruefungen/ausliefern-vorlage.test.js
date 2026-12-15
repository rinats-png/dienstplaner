/* ==========================================================================
   AUSLIEFERUNGSVORLAGE (werkzeug/ausliefern/): Generator und Ablauf gegen Attrappen

   Läuft der Attrappentest werkzeug/ausliefern/ausliefern-test.sh: Generator (erzeugen.sh), Vorlage, ruecksprung.sh und abschalten.sh
   aus deploy/ laufen echt, docker, curl und die Sicherungsskripte sind Attrappen (docker prüft die Argumente). Kein Netz, kein
   Container, kein Server. Nach dem Start des neuen Abbilds gibt es nur R0 (Dienst aus), nie einen Start des bisherigen Abbilds.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VERZ = path.join(WURZEL, "werkzeug", "ausliefern");
const MINDESTFAELLE = 45;

describe("Auslieferungsvorlage", () => {
  it("Vorlage, Generator und Attrappentest liegen vor", () => {
    for (const f of ["ausliefern.sh.vorlage", "erzeugen.sh", "ausliefern-test.sh"]) expect(existsSync(path.join(VERZ, f))).toBe(true);
  });

  it("Vorlage und Generator sind syntaktisch gültig, die Vorlage kennt keinen Abbild-Rückweg", () => {
    for (const f of ["ausliefern.sh.vorlage", "erzeugen.sh", "ausliefern-test.sh"]) {
      const r = spawnSync("bash", ["-n", path.join(VERZ, f)], { encoding: "utf8" });
      expect(r.status, f + ": " + r.stderr).toBe(0);
    }
    const v = readFileSync(path.join(VERZ, "ausliefern.sh.vorlage"), "utf8");
    expect(v).not.toMatch(/rueckweg_r1|\.rueck-|REF_RUECK|D_RUECK/);
    expect(v).toMatch(/--pruefen=\$1/);
  });

  it("Attrappentest: alle Fälle bestanden", () => {
    const r = spawnSync("bash", [path.join(VERZ, "ausliefern-test.sh")], { encoding: "utf8", timeout: 600000, env: { ...process.env, LC_ALL: "C.UTF-8" }, maxBuffer: 1 << 26 });
    const ausgabe = (r.stdout || "") + (r.stderr || "");
    expect(ausgabe, ausgabe.split("\n").filter((z) => /FAIL|gescheitert/.test(z)).join("\n")).toMatch(/ALLE FAELLE BESTANDEN \(\d+\)/);
    const n = Number(/ALLE FAELLE BESTANDEN \((\d+)\)/.exec(ausgabe)?.[1] ?? 0);
    expect(n).toBeGreaterThanOrEqual(MINDESTFAELLE);
    expect(r.status).toBe(0);
  }, 600000);
});
