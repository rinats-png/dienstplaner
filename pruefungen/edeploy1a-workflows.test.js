/* ==========================================================================
   E-DEPLOY-1a AP5: Baum des Tors (baum-bauen.sh, gemeinsam für Installation und Gegenprobe), CI-Status (N-3)
   und die vier Workflows des Tors (freigabe, ausliefern, website, tor-pruefsumme). Keine Verbindung nach außen:
   gh ist eine Attrappe, die Workflows werden nur gelesen. Ob GitHub Umgebungen und Freigaben durchsetzt, ist hier
   NICHT belegt (AP7/H7).
   ========================================================================== */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, chmodSync, mkdirSync, symlinkSync, statSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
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
    for (const f of ["tor.sh", "tor-ssh", "Dockerfile", "Dockerfile.dockerignore", "compose.yml", "pruefung/smoke.mjs", "pruefung/abbild.mjs",
      "docker-config/config.json", "lib/ausfuehrer.sh", "lib/baum-hash.sh", "lib/sshd-stand.sh", "lib/website.sh", "lib/website-tar.py",
      "lib/lockfile.py", "lib/inventur.sh", "schalter/autonom/vps-deploy.sh", "schalter/autonom/bestand-lesen.mjs",
      "schalter/freigabe-lib.sh", "schalter/haertung-pruefen.sh", "schalter/haertung-pruefen.py", "schalter/haertung-soll.json",
      "schalter/abschalten.sh", "schalter/rueckweg-sichern.sh", "schalter/rueckweg-daten.py", "schalter/deploy-smoke.mjs",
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

  it("M-1: die dokumentierte Gegenprobe aus Systemwerkzeugen rechnet dasselbe und zeigt Verweise", () => {
    const a = path.join(t, "a");
    expect(bauen(REPO, a).code).toBe(0);
    for (const f of ["tor.conf", "sperrliste", "betreiber-schluessel", "tor-schluessel"]) writeFileSync(path.join(a, f), "x\n");
    const doku = lies(path.join(REPO, "docs/acc45/E-DEPLOY-1a-STAND-2026-12-08.md"));
    const [verweise, summe] = doku.match(/<!-- gegenprobe -->\n```sh\n([\s\S]*?)```/)[1].trim().split("\n");
    expect(verweise).toContain("cd /opt/centric-tor && ");
    const sh = (z) => lauf("bash", ["-c", z], { cwd: a, env: { PATH: "/usr/bin:/bin", LANG: "de_DE.UTF-8" } }).aus.trim();
    const nurFind = verweise.replace("cd /opt/centric-tor && ", "");
    expect(sh(nurFind)).toBe("");
    expect(sh(summe).split(" ")[0]).toBe(hash(a).aus.trim());
    expect(summe).not.toContain("baum-hash");
    symlinkSync("/etc/passwd", path.join(a, "lib/x"));
    expect(sh(nurFind)).toBe("./lib/x");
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
  const laeufe = (zeilen, suites = ["77"]) => {
    stub = path.join(t, "stub");
    mkdirSync(stub, { recursive: true });
    writeFileSync(path.join(t, "antwort"), zeilen.map((z) => (z.length < 5 ? [...z, "77"] : z).join("\t")).join("\n") + (zeilen.length ? "\n" : ""));
    writeFileSync(path.join(t, "suites"), suites.map((x) => x + "\n").join(""));
    writeFileSync(path.join(stub, "gh"), `#!/bin/bash\nprintf '%s\\n' "$*" >>"${t}/gh.log"\n[[ -f "${t}/gh_fehler" ]] && exit 1\nif [[ "$*" == *actions/runs* ]]; then cat "${t}/suites"; else cat "${t}/antwort"; fi\n`);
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
  it("N-6: Läufe, die nicht aus dem push auf main stammen, liefern keinen fehlenden Check nach", () => {
    laeufe(gruen().map((z) => (z[0] === "bild-scan" ? [...z, "88"] : z)));
    expect(ci("o/r", C)).toMatchObject({ code: 1, aus: "CI fehlt bild-scan\n" });
    expect(lies(path.join(t, "gh.log"))).toContain(`repos/o/r/actions/runs?head_sha=${C}&event=push&branch=main`);
    laeufe(gruen(), []);
    expect(ci("o/r", C).code).toBe(1);
    // Ein roter Lauf aus einem anderen Ereignis verdeckt sich dadurch nicht.
    laeufe([...gruen(), ["muster", "15368", "completed", "failure", "88"]]);
    expect(ci("o/r", C)).toMatchObject({ code: 1, aus: "CI nicht-gruen muster\n" });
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

/* ------------------------------------------------------------------------------------------------------------------
   Die vier Workflows des Tors: Form (statisch) und die Skripte ihrer Schritte mit Attrappen für ssh und gh.
   ------------------------------------------------------------------------------------------------------------------ */
const yaml = createRequire(import.meta.url)("js-yaml");
const WF = (n) => path.join(REPO, ".github/workflows", n);
const TOR_WF = ["freigabe.yml", "ausliefern.yml", "website.yml", "tor-pruefsumme.yml"];
const laden = (n) => yaml.load(lies(WF(n)));
/* Rolle und Umgebung je Geheimnis; sonst kennt kein Workflow einen Schlüssel des Tors. */
const SCHLUESSEL = {
  TOR_K1: { datei: "freigabe.yml", job: "tor", umgebung: "kandidat" },
  TOR_K2: { datei: "ausliefern.yml", job: "ausliefern", umgebung: "produktion" },
  TOR_K3: { datei: "website.yml", job: "ausliefern", umgebung: "website" },
};
const schritt = (datei, job, name) => laden(datei).jobs[job].steps.find((s) => s.name === name);
const verbindung = (text) => text.slice(text.indexOf("# --- Verbindung"), text.indexOf("# --- Ablauf ---"));

describe("Workflows des Tors: Form", () => {
  it("N-6: die Jobs mit ci-status.sh dürfen die Läufe lesen", () => {
    for (const n of ["freigabe.yml", "ausliefern.yml"]) expect(laden(n).jobs.pruefen.permissions).toEqual({ contents: "read", checks: "read", actions: "read" });
  });

  it.each(TOR_WF)("%s: nur von Hand, nur main, keine Schreibrechte, Eingaben nie als Ausdruck in Skripten", (n) => {
    const w = laden(n);
    expect(Object.keys(w.on)).toEqual(["workflow_dispatch"]);
    expect(w.permissions === null || typeof w.permissions !== "object" || Object.values(w.permissions).every((x) => x === "read")).toBe(true);
    for (const [id, job] of Object.entries(w.jobs)) {
      expect(job.if, `${n}/${id}`).toBe("github.ref == 'refs/heads/main'");
      expect(job.permissions, `${n}/${id}: eigene Berechtigungen`).toBeDefined();
      expect(Object.values(job.permissions).every((x) => x === "read"), `${n}/${id}`).toBe(true);
      for (const s of job.steps) {
        if (typeof s.run === "string") expect(s.run, `${n}/${id}/${s.name}`).not.toContain("${{"); // kollision-ok: fester Ausdrucksbeginn von GitHub Actions, kein Zufallswert
        if (typeof s.uses === "string" && s.uses.startsWith("actions/checkout@")) expect(s.with["persist-credentials"]).toBe(false);
      }
    }
  });

  it("jeder Schlüssel des Tors steht in genau einem Job, in seiner Umgebung, ohne Checkout und ohne Fremd-Actions", () => {
    const funde = [];
    for (const f of readdirSync(path.join(REPO, ".github/workflows"))) {
      const text = lies(WF(f));
      for (const m of text.matchAll(/secrets\.(TOR_K\d)/g)) funde.push(`${f}:${m[1]}`);
      expect(text, f).not.toMatch(/secrets\.(DEPLOY_|VPS_)/);
    }
    expect(funde.sort()).toEqual(Object.entries(SCHLUESSEL).map(([k, v]) => `${v.datei}:${k}`).sort());
    for (const [k, v] of Object.entries(SCHLUESSEL)) {
      const w = laden(v.datei);
      for (const [id, job] of Object.entries(w.jobs)) {
        const hat = JSON.stringify(job).includes(`secrets.${k}`);
        expect(hat, `${v.datei}/${id}`).toBe(id === v.job);
        if (id !== v.job) { expect(job.environment, `${v.datei}/${id}: Prüfjob ohne Umgebung`).toBeUndefined(); continue; }
        expect(job.environment).toBe(v.umgebung);
        expect(job.needs).toBeDefined();
        expect(job.steps.filter((s) => s.uses)).toEqual([]);
        expect(job.permissions.contents).toBeUndefined();
      }
    }
  });

  it("Umgebungen mit Prüfer: die Genehmigung des Betreibers wird geprüft, bevor der Schlüssel geladen wird", () => {
    for (const [datei, umgebung] of [["ausliefern.yml", "produktion"], ["website.yml", "website"]]) {
      const job = laden(datei).jobs.ausliefern;
      expect(job.env.FREIGEBER).toMatch(/^[A-Za-z0-9-]+$/);
      expect(job.env.FREIGEBER_ID).toMatch(/^[1-9][0-9]*$/);
      expect(job.steps[0].env.GESTARTET_ID).toBe("${{ github.actor_id }}");
      expect(job.steps[0].name).toBe("Unabhängige Freigabe prüfen");
      expect(job.steps[0].run).toContain(`.name == "${umgebung}"`);
      expect(JSON.stringify(job.steps[0])).not.toContain("secrets.");
      expect(job.permissions).toEqual({ actions: "read" });
    }
    expect(laden("freigabe.yml").jobs.tor.permissions).toEqual({});
  });

  it("die Verbindung ist in allen drei Workflows gleich und streng", () => {
    const teile = ["freigabe.yml", "ausliefern.yml", "website.yml"].map((n) => verbindung(lies(WF(n))));
    expect(teile[0].length).toBeGreaterThan(500);
    expect(teile[1]).toBe(teile[0]);
    expect(teile[2]).toBe(teile[0]);
    for (const o of ["-F /dev/null", "IdentitiesOnly=yes", "IdentityAgent=none", "BatchMode=yes", "StrictHostKeyChecking=yes",
      "GlobalKnownHostsFile=/dev/null", "RequestTTY=no", "ForwardAgent=no", "ClearAllForwardings=yes", "UpdateHostKeys=no"]) {
      expect(teile[0]).toContain(o);
    }
  });

  it("an das Tor gehen nur Befehle der Grammatik der jeweiligen Rolle; rueckweg ist standardmäßig gesperrt", () => {
    const befehle = (n) => [...lies(WF(n)).matchAll(/\btor ("[^"]*"|\w+) </g)].map((m) => m[1]);
    expect(befehle("freigabe.yml")).toEqual(['"kandidat $COMMIT"', "abnahme"]);
    expect(befehle("ausliefern.yml")).toEqual(['"ausliefern $COMMIT $BILD rueckweg=$RUECKWEG"']);
    expect(befehle("website.yml")).toEqual(['"website $SUMME"']);
    const r = laden("ausliefern.yml").on.workflow_dispatch.inputs.rueckweg;
    expect(r).toMatchObject({ type: "choice", default: "gesperrt", options: ["gesperrt", "erlaubt"] });
  });

  it("tor-pruefsumme baut mit baum-bauen.sh aus dem angegebenen Commit und rechnet mit baum-hash.sh von main (M-1)", () => {
    const run = laden("tor-pruefsumme.yml").jobs.pruefsumme.steps[1].run;
    expect(run).toContain('bash "$RUNNER_TEMP/quelle/tor/lib/baum-bauen.sh" "$RUNNER_TEMP/quelle" "$RUNNER_TEMP/baum"');
    expect(run).toContain('bash steuerung/tor/lib/baum-hash.sh "$RUNNER_TEMP/baum"');
    expect(run).not.toContain("quelle/tor/lib/baum-hash.sh");
    expect(run).toContain("auf-main.sh steuerung \"$COMMIT\" refs/remotes/origin/main");
  });

  it("REL-2: ausliefern.yml hat Concurrency, Gate vor ausliefern und Außen-Smoke ohne automatischen Rückweg", () => {
    const w = laden("ausliefern.yml");
    expect(w.concurrency).toEqual({ group: "tor-ausliefern", "cancel-in-progress": false });
    expect(w.jobs.ausliefern.needs).toBe("pruefen");
    const smoke = w.jobs.smoke;
    expect(smoke).toBeDefined();
    expect(smoke.needs).toBe("ausliefern");
    expect(smoke.if).toBe("github.ref == 'refs/heads/main'");
    expect(smoke.permissions).toEqual({ contents: "read" });
    expect(smoke["timeout-minutes"]).toBeGreaterThan(0);
    const schrittSmoke = smoke.steps.find((s) => s.name?.includes("Außen-Smoke"));
    expect(schrittSmoke.env.CENTRIC_SMOKE_BASIS).toContain("VITE_ANWENDUNG_URL");
    expect(schrittSmoke.run).toContain("node deploy/deploy-smoke.mjs");
    expect(schrittSmoke.run).toContain("kein automatischer Rückweg");
    expect(schrittSmoke.run).toContain("GITHUB_STEP_SUMMARY");
    expect(schrittSmoke.run).toContain("::stop-commands::");
    expect(schrittSmoke.run).toContain("##\\[");
    expect(schrittSmoke.run).toContain("tr -d '\\r'");
    expect(schrittSmoke.run).toContain("head -c 65536");
    expect(schrittSmoke.run).toContain("sed 's/^/    /'");
    expect(schrittSmoke.run).not.toMatch(/ruecksprung|rollback|tor /i);
  });
});

describe("H3: die Anleitung nennt die Umgebungsregeln, auf die sich die Workflows verlassen", () => {
  it("Zweigregel main vom Typ branch, kein Admin-Bypass, prevent_self_review, Geheimnisse statt Variablen", () => {
    const d = lies(path.join(REPO, "docs/acc45/E-DEPLOY-1a-STAND-2026-12-08.md"));
    for (const w of ["Selected branches and tags", "vom Typ **branch**", "Nicht „Protected branches“", "bypass configured protection rules", "Prevent self-review an",
      "**Secrets** (keine Variablen)"]) expect(d, w).toContain(w);
  });
  it("grenzt die live installierte Betrieb-V2-Härtung (v2-20261218T211515Z) sauber vom serverseitigen Tor ab", () => {
    const d = lies(path.join(REPO, "docs/acc45/E-DEPLOY-1a-STAND-2026-12-08.md"));
    for (const w of ["v2-20261218T211515Z", "/usr/local/libexec/centric-betrieb/aktuell", "schließt U2 nicht", "MANIFEST.sha256"]) expect(d, w).toContain(w);
  });
});

describe("M-3: die Prüfungen des Tors laufen in CI", () => {
  const w = () => laden("betrieb-deploy.yml");
  const tor = () => w().jobs.skripte.steps.find((s) => s.name === "Tor gegen Attrappen (E-DEPLOY-1a)").run;
  it("Pflicht-Check „skripte“ nennt jede Prüfdatei des Tors, verweigert root; shellcheck deckt tor/ ab", () => {
    const dateien = readdirSync(path.join(REPO, "pruefungen")).filter((f) => /^edeploy1.*\.test\.js$/.test(f));
    expect(dateien.length).toBeGreaterThanOrEqual(5);
    for (const f of dateien) expect(tor()).toContain(`pruefungen/${f}`);
    expect(tor()).toContain('[[ "$(id -u)" != 0 ]]');
    const sc = w().jobs.shellcheck.steps.at(-1).run;
    for (const g of ["tor/*.sh", "tor/lib/*.sh", "tor/werkzeug/*.sh", "tor/ci/*.sh", "tor/tor-ssh"]) expect(sc).toContain(g);
  });
  it("übersprungene oder fehlende Tests machen den Schritt rot", () => {
    const programm = tor().match(/node -e '([^']*)'/)[1];
    const pruefe = (r) => {
      writeFileSync(path.join(t, "r.json"), JSON.stringify(r));
      return lauf(process.execPath, ["-e", programm, path.join(t, "r.json")]).code;
    };
    expect(pruefe({ numTotalTests: 5, numPendingTests: 0, numTodoTests: 0 })).toBe(0);
    for (const r of [{ numTotalTests: 5, numPendingTests: 1, numTodoTests: 0 }, { numTotalTests: 0, numPendingTests: 0, numTodoTests: 0 }, {}]) {
      expect(pruefe(r)).toBe(1);
    }
  });
});

describe.skipIf(!LINUX)("Workflows des Tors: Skripte mit Attrappen", () => {
  const C = "0123456789abcdef0123456789abcdef01234567";
  const B = "sha256:" + "ab".repeat(32);
  const S = "cd".repeat(32);
  let stub, summary;
  const HOSTS = "server.example.test ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOv\n";
  const vorbereiten = () => {
    stub = path.join(t, "stub");
    mkdirSync(stub, { recursive: true });
    summary = path.join(t, "summary.md");
    // ssh: hält Argumente, Schlüsselinhalt und stdin fest, antwortet aus „antwort“
    writeFileSync(path.join(stub, "ssh"), `#!/bin/bash
printf '%s\\n' "$@" >"${t}/ssh.args"
for ((i = 1; i <= $#; i++)); do [[ "\${!i}" == -i ]] && { j=$((i + 1)); cat "\${!j}" >"${t}/ssh.key"; stat -c %a "\${!j}" >"${t}/ssh.keymode"; }; done
cat >"${t}/ssh.stdin"
cat "${t}/antwort" 2>/dev/null
exit "$(cat "${t}/ssh.code" 2>/dev/null || echo 0)"
`);
    writeFileSync(path.join(stub, "gh"), `#!/bin/bash
printf '%s\\n' "$*" >>"${t}/gh.log"
[[ -f "${t}/gh_fehler" ]] && exit 1
if [[ "$*" == *event=push* ]]; then echo 77; exit 0; fi
cat "${t}/gh.antwort" 2>/dev/null
`);
    for (const f of ["ssh", "gh"]) chmodSync(path.join(stub, f), 0o755);
  };
  const ausfuehren = (skript, env) => {
    const r = spawnSync("bash", ["-c", skript], { encoding: "utf8", timeout: 30_000,
      env: { PATH: `${stub}:/usr/bin:/bin`, RUNNER_TEMP: t, GITHUB_STEP_SUMMARY: summary, ...env } });
    return { code: r.status, aus: r.stdout + r.stderr };
  };
  beforeEach(vorbereiten);
  const K2 = () => schritt("ausliefern.yml", "ausliefern", "Ausliefern (K2)").run;
  const ENV_K2 = (extra = {}) => ({ COMMIT: C, BILD: B, RUECKWEG: "gesperrt", TOR_SCHLUESSEL: Buffer.from("GEHEIMER-SCHLUESSEL\n").toString("base64"),
    TOR_ZIEL: "betrieb@server.example.test", TOR_KNOWN_HOSTS: HOSTS, ...extra });

  it("ausliefern: genau ein Befehl der Grammatik von k2, strenge ssh-Optionen, Schlüssel 0600 und danach gelöscht", () => {
    writeFileSync(path.join(t, "antwort"), `TOR ausliefern OK ausgeliefert commit=${C} bild=${B} rueckweg=gesperrt\n`);
    const r = ausfuehren(K2(), ENV_K2());
    expect(r.code, r.aus).toBe(0);
    const args = lies(path.join(t, "ssh.args")).trim().split("\n");
    expect(args.slice(-3)).toEqual(["--", "betrieb@server.example.test", `ausliefern ${C} ${B} rueckweg=gesperrt`]);
    expect(args).toContain("StrictHostKeyChecking=yes");
    expect(lies(path.join(t, "ssh.key"))).toBe("GEHEIMER-SCHLUESSEL\n");
    expect(lies(path.join(t, "ssh.keymode")).trim()).toBe("600");
    expect(lies(path.join(t, "ssh.stdin"))).toBe("");
    expect(r.aus).not.toContain("GEHEIMER");
    expect(lauf("find", [t, "-name", "schluessel"]).aus).toBe("");
    expect(lies(summary)).toContain(`bild=${B}`);
  });
  it.each([
    ["Ziel fehlt", { TOR_ZIEL: "" }, /TOR_ZIEL/],
    ["Ziel mit Option", { TOR_ZIEL: "-oProxyCommand=x@h" }, /TOR_ZIEL/],
    ["Ziel mit Leerzeichen", { TOR_ZIEL: "a@h x" }, /TOR_ZIEL/],
    ["known_hosts fehlt", { TOR_KNOWN_HOSTS: "" }, /TOR_KNOWN_HOSTS/],
    ["known_hosts mit @cert-authority", { TOR_KNOWN_HOSTS: "@cert-authority * ssh-ed25519 AAAA\n" }, /TOR_KNOWN_HOSTS/],
    ["known_hosts mit Zusatz", { TOR_KNOWN_HOSTS: "h ssh-ed25519 AAAA x\n" }, /TOR_KNOWN_HOSTS/],
    ["Schlüssel fehlt", { TOR_SCHLUESSEL: "" }, /Geheimnis/],
    ["Bild ungültig", { BILD: "sha256:" + "a".repeat(63) }, /Eingaben ungültig/],
    ["rueckweg ungültig", { RUECKWEG: "ja" }, /Eingaben ungültig/],
  ])("ausliefern: %s ⇒ Abbruch ohne Verbindung", (_n, extra, muster) => {
    const r = ausfuehren(K2(), ENV_K2(extra));
    expect(r.code).not.toBe(0);
    expect(r.aus).toMatch(muster);
    expect(lauf("ls", [t]).aus).not.toContain("ssh.args");
  });
  it.each([
    ["Ablehnung des Tors", "TOR ausliefern ABGELEHNT kein-nachfahre bild=" + B + "\n", "TOR ausliefern ABGELEHNT kein-nachfahre"],
    ["anderes Bild", `TOR ausliefern OK ausgeliefert commit=${C} bild=sha256:${"0".repeat(64)} rueckweg=gesperrt\n`, "TOR ausliefern OK"],
    ["fremde Ausgabe mit Workflow-Befehl", "::add-mask::x\n::error::boese\n", "keine gültige Antwort des Tors"],
  ])("ausliefern: %s ⇒ Fehlschlag; ins Protokoll kommen nur Zeilen in der Form des Tors", (_n, antwort, erwartet) => {
    writeFileSync(path.join(t, "antwort"), antwort);
    const r = ausfuehren(K2(), ENV_K2());
    expect(r.code).not.toBe(0);
    expect(r.aus).toContain(erwartet);
    expect(r.aus).not.toContain("boese");
  });

  it.each([
    ["freigabe.yml", "tor", "Kandidat bauen und abnehmen (K1)"],
    ["ausliefern.yml", "ausliefern", "Ausliefern (K2)"],
    ["website.yml", "ausliefern", "Website ausliefern (K3)"],
  ])("N-2: %s: Adresse nur als Geheimnis, maskiert; Meldungen von ssh kommen nicht ins Protokoll", (datei, job, name) => {
    const s = schritt(datei, job, name);
    expect(s.env.TOR_ZIEL).toBe("${{ secrets.TOR_ZIEL }}");
    expect(s.env.TOR_KNOWN_HOSTS).toBe("${{ secrets.TOR_KNOWN_HOSTS }}");
    expect(lies(WF(datei))).not.toContain("vars.TOR_");
    writeFileSync(path.join(stub, "ssh"), `#!/bin/bash\necho "ssh: connect to host server.example.test port 22 (203.0.113.7): refused" >&2\nexit 255\n`);
    mkdirSync(path.join(t, "archiv"), { recursive: true });
    writeFileSync(path.join(t, "archiv/centric-website-dist.tgz"), "x");
    const r = ausfuehren(s.run, ENV_K2({ SUMME: S }));
    expect(r.code).not.toBe(0);
    expect(r.aus).toContain("keine gültige Antwort des Tors");
    expect(r.aus).not.toContain("203.0.113.7");
    expect(r.aus.split("\n").filter((z) => z.includes("server.example.test"))).toEqual(["::add-mask::server.example.test"]);
  });

  it("freigabe: kandidat, dann abnahme desselben Bilds; ein anderer Kandidat in der Abnahme ⇒ Fehlschlag", () => {
    const run = schritt("freigabe.yml", "tor", "Kandidat bauen und abnehmen (K1)").run;
    const env = { COMMIT: C, TOR_SCHLUESSEL: Buffer.from("k").toString("base64"), TOR_ZIEL: "a@h", TOR_KNOWN_HOSTS: HOSTS };
    // Die Attrappe antwortet je nach Befehl.
    writeFileSync(path.join(stub, "ssh"), `#!/bin/bash
b="\${@: -1}"; printf '%s\\n' "$b" >>"${t}/befehle"
case "$b" in kandidat\\ *) echo "TOR kandidat OK gebaut commit=${C} quelle=${S} bild=${B}" ;; abnahme) cat "${t}/abnahme" ;; esac
`);
    writeFileSync(path.join(t, "abnahme"), `TOR abnahme OK abgenommen commit=${C} bild=${B}\n`);
    let r = ausfuehren(run, env);
    expect(r.code, r.aus).toBe(0);
    expect(lies(path.join(t, "befehle"))).toBe(`kandidat ${C}\nabnahme\n`);
    expect(lies(summary)).toContain(`bild=${B}`);
    writeFileSync(path.join(t, "abnahme"), `TOR abnahme OK abgenommen commit=${"1".repeat(40)} bild=${B}\n`);
    r = ausfuehren(run, env);
    expect(r.code).not.toBe(0);
    expect(r.aus).toContain("anderer Kandidat");
  });

  it("website: Archiv über stdin, Bestätigung genau mit dieser Prüfsumme", () => {
    const run = schritt("website.yml", "ausliefern", "Website ausliefern (K3)").run;
    mkdirSync(path.join(t, "archiv"));
    writeFileSync(path.join(t, "archiv/centric-website-dist.tgz"), "ARCHIV");
    writeFileSync(path.join(t, "antwort"), `TOR website OK website website=${S}\n`);
    const r = ausfuehren(run, { SUMME: S, COMMIT: C, TOR_SCHLUESSEL: Buffer.from("k").toString("base64"), TOR_ZIEL: "a@h", TOR_KNOWN_HOSTS: HOSTS });
    expect(r.code, r.aus).toBe(0);
    expect(lies(path.join(t, "ssh.stdin"))).toBe("ARCHIV");
    expect(lies(path.join(t, "ssh.args")).trim().split("\n").at(-1)).toBe(`website ${S}`);
  });

  describe("Unabhängige Freigabe", () => {
    const run = (datei = "ausliefern.yml") => schritt(datei, "ausliefern", "Unabhängige Freigabe prüfen").run;
    /* Je Genehmigung „<id> <login>“, wie der jq-Ausdruck des Schritts sie liefert. */
    const IDS = { betreiber: "1000", "centric-dev-bot": "2000" };
    const pruefe = (genehmigt, { ausloeser = "centric-dev-bot", gestartet = "centric-dev-bot", versuch = "1", datei, gestartetId = IDS[gestartet] } = {}) => {
      writeFileSync(path.join(t, "gh.antwort"), genehmigt.map((x) => (x.includes(" ") ? x : `${IDS[x]} ${x}`) + "\n").join(""));
      return ausfuehren(run(datei), { GITHUB_RUN_ATTEMPT: versuch, FREIGEBER: "betreiber", FREIGEBER_ID: "1000", REPO: "o/r", LAUF: "42",
        AUSLOESER: ausloeser, GESTARTET: gestartet, GESTARTET_ID: gestartetId, GH_TOKEN: "x" });
    };
    it.each(["ausliefern.yml", "website.yml"])("N-1: %s: entscheidend ist die Konto-ID, nicht der Login", (datei) => {
      // Umbenannter Login mit der ID des Betreibers gilt; ein neu vergebener Login „betreiber“ mit anderer ID nicht.
      expect(pruefe(["1000 neuer-name"], { datei }).code).toBe(0);
      expect(pruefe(["3000 betreiber"], { datei }).code).not.toBe(0);
      expect(pruefe(["betreiber"], { datei, gestartetId: "1000" }).code).not.toBe(0);
      expect(pruefe(["betreiber"], { datei, gestartetId: "" }).code).not.toBe(0);
      expect(schritt(datei, "ausliefern", "Unabhängige Freigabe prüfen").run).toContain('"\\(.user.id) \\(.user.login)"');
    });
    it("genehmigt vom Betreiber, gestartet von der Entwicklung ⇒ weiter; gefragt wird genau dieser Lauf", () => {
      expect(pruefe(["betreiber"]).code).toBe(0);
      expect(lies(path.join(t, "gh.log"))).toContain("api repos/o/r/actions/runs/42/approvals");
      expect(lies(path.join(t, "gh.log"))).toContain('.name == "produktion"');
    });
    it.each([
      ["keine Genehmigung (Umgebung ohne Prüfer)", [], {}],
      ["Genehmigung nur von jemand anderem", ["centric-dev-bot"], {}],
      ["Betreiber hat selbst gestartet", ["betreiber"], { ausloeser: "betreiber" }],
      ["Betreiber hat den Lauf erneut angestoßen", ["betreiber"], { gestartet: "betreiber" }],
      ["zusätzlich eine Selbstgenehmigung des Auslösers", ["betreiber", "centric-dev-bot"], {}],
    ])("%s ⇒ Abbruch", (_n, genehmigt, opt) => expect(pruefe(genehmigt, opt).code).not.toBe(0));
    it.each(["ausliefern.yml", "website.yml"])("M-2: %s: Wiederholungslauf zählt die alte Genehmigung nicht", (datei) => {
      expect(pruefe(["betreiber"], { datei }).code).toBe(0);
      for (const versuch of ["2", "11", ""]) {
        const r = pruefe(["betreiber"], { datei, versuch });
        expect(r.code, versuch).not.toBe(0);
        expect(r.aus).toContain("Wiederholungslauf");
      }
    });
    it("API nicht lesbar ⇒ Abbruch", () => {
      writeFileSync(path.join(t, "gh_fehler"), "");
      expect(pruefe(["betreiber"]).code).not.toBe(0);
    });
  });

  it("Prüfjob: nur Commits der ersten Elternlinie von main; CI muss grün sein", () => {
    const repo = path.join(t, "repo");
    const git = (...a) => spawnSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a], { encoding: "utf8" }).stdout.trim();
    mkdirSync(repo);
    git("init", "-q", "-b", "main");
    for (const d of ["tor/lib", "tor/werkzeug"]) mkdirSync(path.join(repo, d), { recursive: true });
    for (const f of ["tor/lib/auf-main.sh", "tor/werkzeug/ci-status.sh"]) writeFileSync(path.join(repo, f), lies(path.join(REPO, f)));
    git("add", "-A"); git("commit", "-q", "-m", "a");
    git("checkout", "-q", "-b", "zweig");
    writeFileSync(path.join(repo, "x"), "zwischen"); git("add", "-A"); git("commit", "-q", "-m", "zwischen");
    const zwischen = git("rev-parse", "HEAD");
    git("checkout", "-q", "main");
    git("merge", "-q", "--no-ff", "-m", "m", "zweig");
    const m = git("rev-parse", "HEAD");
    git("update-ref", "refs/remotes/origin/main", m);
    const run = schritt("ausliefern.yml", "pruefen", "Eingaben, Linie von main, CI-Status").run;
    writeFileSync(path.join(t, "gh.antwort"), KONFIG_STANDARD.pflichtChecks.map((n) => `${n}\t15368\tcompleted\tsuccess\t77\n`).join(""));
    const lauf2 = (commit) => {
      const r = spawnSync("bash", ["-c", run], { cwd: repo, encoding: "utf8", timeout: 30_000,
        env: { PATH: `${stub}:/usr/bin:/bin`, GITHUB_STEP_SUMMARY: summary, COMMIT: commit, BILD: B, RUECKWEG: "gesperrt", REPO: "o/r" } });
      return { code: r.status, aus: r.stdout + r.stderr };
    };
    expect(lauf2(m).code).toBe(0);
    expect(lauf2(zwischen).aus).toContain("nicht auf der ersten Elternlinie");
    writeFileSync(path.join(t, "gh.antwort"), "");
    expect(lauf2(m).aus).toContain("CI fehlt pruefen-a");
  });
});

/* ------------------------------------------------------------------------------------------------------------------
   Docker-Erprobung (tor-docker-erprobung.yml, tor/ci/erprobung.sh): nur Wegwerf-Runner, keine Secrets, keine Umgebung.
   Ob die Erprobung selbst besteht, zeigt nur der Lauf auf GitHub.
   ------------------------------------------------------------------------------------------------------------------ */
describe("Docker-Erprobung des Tors", () => {
  const w = () => laden("tor-docker-erprobung.yml");
  it("nur Leserechte, kein Secret, keine Umgebung, Auslöser nur von Hand oder auf dem Tor-Zweig, Actions per SHA", () => {
    const text = lies(WF("tor-docker-erprobung.yml"));
    expect(w().permissions).toEqual({ contents: "read" });
    expect(Object.keys(w().on).sort()).toEqual(["push", "workflow_dispatch"]);
    expect(w().on.push).toEqual({ branches: ["edeploy1a/tor-sauber", "edeploy1a/tor-pr-2"] });
    expect(text).not.toMatch(/secrets\.|environment:|pull_request|schedule|workflow_run/);
    for (const job of Object.values(w().jobs)) {
      expect(job.permissions).toBeUndefined();
      expect(job["runs-on"]).toBe("ubuntu-24.04");
      for (const s of job.steps.filter((x) => x.uses)) expect(s.uses).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
      expect(job.steps.find((s) => s.uses?.startsWith("actions/checkout@")).with["persist-credentials"]).toBe(false);
    }
    expect(w().jobs.erprobung.steps.map((s) => s.run).join("\n")).toContain("bash tor/ci/erprobung.sh");
  });
  it.skipIf(!LINUX)("erprobung.sh verweigert sich außerhalb eines Runners von GitHub und ändert nichts", () => {
    for (const env of [{}, { GITHUB_ACTIONS: "true", RUNNER_TEMP: t, GITHUB_WORKSPACE: REPO }, { GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "self-hosted", RUNNER_TEMP: t, GITHUB_WORKSPACE: REPO }]) {
      const r = lauf("bash", [path.join(REPO, "tor/ci/erprobung.sh")], { env: { PATH: process.env.PATH, ...env } });
      expect(r.code).toBe(2);
      expect(r.err).toContain("nur auf einem Wegwerf-Runner von GitHub");
      expect(readdirSync(t)).toEqual([]);
    }
  });
  it("die Erprobung erreicht weder das echte Repository noch die Produktion: Stellvertreter und Hosts vor jedem Zugriff", () => {
    const s = lies(path.join(REPO, "tor/ci/erprobung.sh"));
    const hosts = s.indexOf("sudo tee -a /etc/hosts");
    expect(hosts).toBeGreaterThan(0);
    expect(s.indexOf("vorbereitung \"$h zeigt nicht nur auf 127.0.0.1\"")).toBeGreaterThan(hosts);
    for (const z of ["git clone -q \"$1\"", "tor k1 kandidat", "tor k2 ausliefern", "oeffentlich()"]) expect(s.indexOf(z), z).toBeGreaterThan(hosts);
    expect(s).toMatch(/printf '127\.0\.0\.1 github\.com %s\\n' "\$APP"/);
    expect(s).toContain("APP=app.centric-dienstplanung.de");
  });
  it("Fall M3 vergleicht .vor-*.verbraucht und Protokollzeilen gegen den Stand vor dem Lauf (nicht vakuös -ge 1)", () => {
    const s = lies(path.join(REPO, "tor/ci/erprobung.sh"));
    const m3 = s.slice(s.indexOf("echo \"== Fall ed7-ohne-erklaerung"), s.indexOf("fall_ende ed7-ohne-erklaerung"));
    expect(m3).toContain("VERBRAUCHT_VORHER=");
    expect(m3).toContain("PROTOKOLL_VORHER=");
    expect(m3).toContain('-gt "$VERBRAUCHT_VORHER"');
    expect(m3).toContain('-gt "$PROTOKOLL_VORHER"');
    expect(m3).toContain("protokoll_neu_hat");
    expect(m3).not.toContain("-ge 1");
    expect(m3).not.toMatch(/\bprotokoll_hat\b/);
  });
});
