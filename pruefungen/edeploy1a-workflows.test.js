/* ==========================================================================
   E-DEPLOY-1a AP5: Baum des Tors (baum-bauen.sh, gemeinsam für Installation und Gegenprobe), CI-Status (N-3)
   und die vier Workflows des Tors (freigabe, ausliefern, website, tor-pruefsumme). Keine Verbindung nach außen:
   gh ist eine Attrappe, die Workflows werden nur gelesen. Ob GitHub Umgebungen und Freigaben durchsetzt, ist hier
   NICHT belegt (AP7/H7).
   ========================================================================== */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, chmodSync, mkdirSync, symlinkSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { KONFIG_STANDARD } from "../werkzeug/release-pruefung.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LINUX = process.platform === "linux";
const lies = (p) => readFileSync(p, "utf8");
const lauf = (befehl, args, opt = {}) => {
  const r = spawnSync(befehl, args, { encoding: "utf8", timeout: 60_000, ...opt });
  return { code: r.status, aus: r.stdout, err: r.stderr };
};

let t;
beforeEach(() => { t = mkdtempSync(path.join(tmpdir(), "torwf-")); });
afterEach(() => rmSync(t, { recursive: true, force: true }));

describe.skipIf(!LINUX)("baum-bauen.sh: derselbe Baum für Installation und Gegenprobe", () => {
  const bauen = (q, z) => lauf("bash", [path.join(REPO, "tor/lib/baum-bauen.sh"), q, z]);
  const hash = (...a) => lauf("bash", [path.join(REPO, "tor/lib/baum-hash.sh"), ...a]);
  const dateien = (d) => lauf("find", [d, "-type", "f", "-printf", "%P\n"]).aus.trim().split("\n").sort();

  it("enthält alles, was tor.sh im Ausführer-Modus verlangt, und keinen Teil der geparkten Variante B", () => {
    const z = path.join(t, "b");
    expect(bauen(REPO, z).code).toBe(0);
    const d = dateien(z);
    for (const f of ["tor.sh", "tor-ssh", "Dockerfile", "Dockerfile.dockerignore", "compose.yml", "pruefung/smoke.mjs",
      "docker-config/config.json", "lib/ausfuehrer.sh", "lib/baum-hash.sh", "lib/website.sh", "lib/website-tar.py",
      "lib/lockfile.py", "lib/inventur.sh", "schalter/autonom/vps-deploy.sh", "schalter/autonom/bestand-lesen.mjs",
      "schalter/freigabe-lib.sh", "schalter/haertung-pruefen.sh", "schalter/haertung-pruefen.py", "schalter/haertung-soll.json",
      "schalter/abschalten.sh", "schalter/rueckweg-sichern.sh", "schalter/deploy-smoke.mjs",
      "schalter/sicherung/rueckweg-loeschvorschau.sh", "schalter/sicherung/kopien-verschluesseln.sh",
      "sicherung/sicherung-ausser-haus.sh", "sicherung/wiederherstellung-probe.sh", "sicherung/gemeinsam.sh"]) {
      expect(d, f).toContain(f);
    }
    for (const f of d) expect(f).not.toMatch(/pruefer-ssh|einlesen\.py|sudoers|freigabe-signieren|installieren|tor\.conf|sperrliste|betreiber-schluessel/);
    expect(statSync(path.join(z, "tor.sh")).mode & 0o777).toBe(0o755);
    expect(statSync(path.join(z, "schalter/autonom/vps-deploy.sh")).mode & 0o777).toBe(0o755);
    expect(statSync(path.join(z, "lib/ausfuehrer.sh")).mode & 0o777).toBe(0o644);
    expect(statSync(path.join(z, "docker-config")).mode & 0o777).toBe(0o755);
  });

  it("baum-hash ist unabhängig von Zeitpunkt, Rechten und den Dateien je Server; --liste zeigt die Grundlage", () => {
    const a = path.join(t, "a"), b = path.join(t, "b");
    expect(bauen(REPO, a).code).toBe(0);
    expect(bauen(REPO, b).code).toBe(0);
    chmodSync(path.join(b, "compose.yml"), 0o600);
    writeFileSync(path.join(b, "tor.conf"), "MODUS=ausfuehrer\n");
    writeFileSync(path.join(b, "sperrliste"), "# x\n");
    const ha = hash(a).aus.trim();
    expect(ha).toMatch(/^[0-9a-f]{64}$/);
    expect(hash(b).aus.trim()).toBe(ha);
    const liste = hash("--liste", a).aus;
    expect(liste).toMatch(/^[0-9a-f]{64} {2}\.\/Dockerfile$/m);
    expect(lauf("sha256sum", [], { input: liste }).aus.split(" ")[0]).toBe(ha);
    writeFileSync(path.join(b, "lib/website.sh"), lies(path.join(b, "lib/website.sh")) + "#\n");
    expect(hash(b).aus.trim()).not.toBe(ha);
  });

  it("Ziel vorhanden, Verweis oder fehlende Datei in der Quelle ⇒ Abbruch", () => {
    const z = path.join(t, "z");
    mkdirSync(z);
    expect(bauen(REPO, z).code).toBe(2);
    const q = path.join(t, "q");
    mkdirSync(q);
    expect(lauf("cp", ["-r", path.join(REPO, "tor"), path.join(REPO, "deploy"), q]).code).toBe(0);
    symlinkSync("/etc/passwd", path.join(q, "deploy/sicherung/boese"));
    const r = bauen(q, path.join(t, "z2"));
    expect(r.code).toBe(3);
    expect(r.err).toContain("Verweis in der Quelle");
    rmSync(path.join(q, "deploy/sicherung/boese"));
    rmSync(path.join(q, "tor/lib/website.sh"));
    expect(bauen(q, path.join(t, "z3")).code).toBe(3);
  });
});

describe.skipIf(!LINUX)("ci-status.sh (N-3): Pflicht-Checks des Commits über die API", () => {
  const C = "0123456789abcdef0123456789abcdef01234567";
  const PFLICHT = KONFIG_STANDARD.pflichtChecks;
  let stub;
  const laeufe = (zeilen) => {
    stub = path.join(t, "stub");
    mkdirSync(stub, { recursive: true });
    writeFileSync(path.join(t, "antwort"), zeilen.map((z) => z.join("\t")).join("\n") + (zeilen.length ? "\n" : ""));
    writeFileSync(path.join(stub, "gh"), `#!/bin/bash\nprintf '%s\\n' "$*" >>"${t}/gh.log"\n[[ -f "${t}/gh_fehler" ]] && exit 1\ncat "${t}/antwort"\n`);
    chmodSync(path.join(stub, "gh"), 0o755);
  };
  const ci = (...a) => lauf("bash", [path.join(REPO, "tor/werkzeug/ci-status.sh"), ...a], { env: { PATH: `${stub}:/usr/bin:/bin` } });
  const gruen = () => PFLICHT.map((n) => [n, "15368", "completed", "success"]);

  it("die Liste im Skript ist genau KONFIG_STANDARD.pflichtChecks", () => {
    const text = lies(path.join(REPO, "tor/werkzeug/ci-status.sh"));
    const m = text.match(/^PFLICHT=\(([^)]*)\)/m);
    expect(m[1].split(/\s+/).filter(Boolean)).toEqual(PFLICHT);
  });
  it("alle grün ⇒ 0; die Abfrage nennt filter=all und den Commit", () => {
    laeufe(gruen());
    const r = ci("o/r", C);
    expect(r.code).toBe(0);
    expect(r.aus).toBe(`CI gruen checks=${PFLICHT.length}\n`);
    expect(lies(path.join(t, "gh.log"))).toContain(`repos/o/r/commits/${C}/check-runs?per_page=100&filter=all`);
  });
  it.each([
    ["ein Pflicht-Check fehlt", (z) => z.slice(1), /^CI fehlt pruefen-a$/],
    ["ein früherer Lauf ist rot", (z) => [...z, ["muster", "15368", "completed", "failure"]], /^CI nicht-gruen muster$/],
    ["ein Lauf ist noch nicht fertig", (z) => [...z, ["skripte", "15368", "in_progress", "-"]], /^CI nicht-gruen skripte$/],
    ["übersprungen zählt nicht als grün", (z) => z.map((x) => (x[0] === "compose" ? [x[0], x[1], "completed", "skipped"] : x)), /^CI nicht-gruen compose$/],
    ["grün nur von einer fremden App", (z) => z.map((x) => (x[0] === "bild-scan" ? [x[0], "999", x[2], x[3]] : x)), /^CI fehlt bild-scan$/],
  ])("%s ⇒ 1", (_n, aendern, muster) => {
    laeufe(aendern(gruen()));
    const r = ci("o/r", C);
    expect(r.code).toBe(1);
    expect(r.aus.trim()).toMatch(muster);
  });
  it("API nicht lesbar oder Aufruf ungültig ⇒ 2", () => {
    laeufe(gruen());
    writeFileSync(path.join(t, "gh_fehler"), "");
    expect(ci("o/r", C)).toMatchObject({ code: 2, aus: "CI fehler api\n" });
    expect(ci("o/r", C.slice(1)).code).toBe(2);
    expect(ci("o/r;x", C).code).toBe(2);
    expect(ci("o/r").code).toBe(2);
  });
});
