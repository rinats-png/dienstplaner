// WEBSITE-W6 (Auslieferungsvorbereitung, ohne Auslieferung): website/archiv-bauen.sh baut das Archiv nur aus einem Stand,
// der Datei fuer Datei website/DIST-SHA256 entspricht, und zwar reproduzierbar (gleiche Quelle = gleiche ARCHIV_SHA256).
// Schnittstelle fuer den Vorab-Weg (Modell C): KEY=VALUE-Zeilen, insbesondere ARCHIV_SHA256 (64 hex).
// Gebaut wird nur in Temp-Ordner; die Proben arbeiten auf einer Kopie von website/ ausserhalb von Git
// (QUELL_COMMIT=keiner), damit sie unabhaengig vom Zustand des Arbeitsbaums sind. Ohne Python, bash oder GNU tar
// laufen die Bauproben lokal als skip; in der CI (Linux) ist beides ein Fehler, kein stilles Ueberspringen: Die
// verbindliche ARCHIV_SHA256 ist die im Linux-CI/Workflow gebaute; eine lokal (Windows/Git Bash) gebaute Summe ist
// nicht massgeblich. Der Test verlangt deshalb in der CI zwei byte-gleiche Archive aus derselben Quelle.
import { describe, it, expect } from "vitest";
import { pythonFinden, bauModus, istCi, PYTHON_FEHLT_TEXT } from "../e2e/website.mjs";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const WURZEL = resolve(import.meta.dirname, "..");
const WEB = join(WURZEL, "website");
const SKRIPT = join(WEB, "archiv-bauen.sh");
const PY = pythonFinden();
const MODUS = bauModus(PY);
const werkzeug = (cmd, args) => spawnSync(cmd, args, { encoding: "utf8" }).status === 0;
const GNU_TAR = werkzeug("bash", ["-c", "tar --version | head -n 1 | grep -q 'GNU tar' && command -v gzip && command -v sha256sum"]);
const TAR_FEHLT_TEXT = "bash, GNU tar, gzip oder sha256sum fehlen: Das Archiv kann nicht gebaut werden. In der CI ist das ein Fehler.";
const bauprobe = MODUS === "lauf" && GNU_TAR ? it
  : MODUS === "fehler" ? (name) => it(name, () => { throw new Error(PYTHON_FEHLT_TEXT); })
    : MODUS === "lauf" && istCi() ? (name) => it(name, () => { throw new Error(TAR_FEHLT_TEXT); })
      : it.skip;

function kopie() {
  const d = mkdtempSync(join(tmpdir(), "web-archiv-q-"));
  cpSync(WEB, d, { recursive: true });
  return d;
}
function lauf(quelle, ziel) {
  const env = { ...process.env, WEBSITE_PYTHON: PY || "" };
  delete env.CENTRIC_APP;
  delete env.CENTRIC_WEBSITE;
  const r = spawnSync("bash", [join(quelle, "archiv-bauen.sh"), ziel], { env, cwd: tmpdir(), encoding: "utf8" });
  const werte = Object.fromEntries(r.stdout.split("\n").filter((z) => /^[A-Z][A-Z0-9_]*=/.test(z)).map((z) => [z.split("=")[0], z.slice(z.indexOf("=") + 1)]));
  return { status: r.status, werte, stderr: r.stderr };
}

describe("website-archiv: Skript", () => {
  it("archiv-bauen.sh ist da, prueft gegen DIST-SHA256, nennt ARCHIV_SHA256 und liefert nichts aus", () => {
    expect(existsSync(SKRIPT)).toBe(true);
    const s = readFileSync(SKRIPT, "utf8");
    expect(s.includes("\r")).toBe(false);
    expect(s).toContain('LISTE="$HIER/DIST-SHA256"');
    expect(s).toContain("sha256sum --strict --quiet -c");
    expect(s).toContain('echo "ARCHIV_SHA256=');
    expect(s).toContain("--sort=name");
    expect(s, "kein Netz, kein Server, keine Auslieferung").not.toMatch(/\b(curl|wget|ssh|scp|website-ausliefern|website-konsole|git push)\b/);
  });
});

describe("website-archiv: Bau", () => {
  bauprobe("zwei Laeufe ergeben dieselbe ARCHIV_SHA256; 26 Dateien; Liste gebunden an DIST-SHA256", () => {
    const q = kopie();
    const a = mkdtempSync(join(tmpdir(), "web-archiv-a-"));
    const b = mkdtempSync(join(tmpdir(), "web-archiv-b-"));
    try {
      const r1 = lauf(q, a);
      const r2 = lauf(q, b);
      expect(r1.status, r1.stderr).toBe(0);
      expect(r2.status, r2.stderr).toBe(0);
      expect(r1.werte.ARCHIV_SHA256).toMatch(/^[0-9a-f]{64}$/);
      expect(r2.werte.ARCHIV_SHA256).toBe(r1.werte.ARCHIV_SHA256);
      expect(r1.werte.DATEIEN).toBe("26");
      expect(r1.werte.QUELL_COMMIT).toBe("keiner");
      expect(existsSync(join(a, "centric-website-dist.tgz"))).toBe(true);
    } finally {
      for (const d of [q, a, b]) rmSync(d, { recursive: true, force: true });
    }
  });

  bauprobe("Mutation: geaenderte Quelle oder zusaetzliche Datei bricht ab, ohne Archiv", () => {
    for (const aendern of [
      (q) => writeFileSync(join(q, "build.py"), readFileSync(join(q, "build.py"), "utf8").replace("Dienstplanung für rotierende Schichtbetriebe", "Dienstplanung für rotierende Schichtbetriebe!")),
      (q) => writeFileSync(join(q, "assets", "marke", "zusatz.svg"), "<svg/>"),
    ]) {
      const q = kopie();
      const z = mkdtempSync(join(tmpdir(), "web-archiv-m-"));
      try {
        aendern(q);
        const r = lauf(q, z);
        expect(r.status).not.toBe(0);
        expect(r.stderr).toMatch(/FEHLER: (Pruefsumme|Dateiliste)/);
        expect(existsSync(join(z, "centric-website-dist.tgz"))).toBe(false);
      } finally {
        rmSync(q, { recursive: true, force: true });
        rmSync(z, { recursive: true, force: true });
      }
    }
  });
});
