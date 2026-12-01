/* ==========================================================================
   Modell C, P-C2: deploy/vorab/ — Phasen-Schloss, Forced Command, Website-Weg, Einrichtung (eine Instanz)

   Wie pruefungen/deploy-automatik.test.js: falsches `docker`, `sudo`, `curl`, `visudo` im PATH (protokollieren und
   antworten aus einem Zustandsverzeichnis). Kein Server, kein Container, kein Netz. Die Skripte laufen in Wegwerf-
   Verzeichnissen; in einer Kopie werden NUR die Konstantenzeilen (Pfade, Eigentümer) auf Wegwerfwerte umgestellt —
   der Test belegt, dass jede genau einmal vorkommt. deploy.sh im App-Verzeichnis ist eine Attrappe (zeichnet
   Argumente und Umgebung auf) oder im Integrationsfall die UNVERÄNDERTE Kopie aus deploy/ (Trockenlauf).

   Negativfälle: Phase ≠ vorveroeffentlichung (fehlt, kunde, Verknüpfung, falscher Eigentümer), Skript am falschen
   Ort / falscher Eigentümer, unbekannter Befehl, gesperrter Digest/Commit (fest eingebaut, Handliste, Vorab-Liste),
   Digest ohne Label, Verknüpfung als Schreibweg, falsche Website-Prüfsumme, Archiv mit „..“/Verknüpfung,
   Prüfsummenabweichung beim Einrichten. Mutationsbelege: geschwächte Kopien lassen genau den Negativfall durch.

   Unter Windows nur mit Git Bash (CENTRIC_BASH oder Standardpfad).
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, chmodSync, copyFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VD = path.join(WURZEL, "deploy", "vorab");
function bashFinden() {
  if (process.env.CENTRIC_BASH) return process.env.CENTRIC_BASH;
  if (process.platform !== "win32") return "bash";
  const git = "C:/Program Files/Git/bin/bash.exe";
  return existsSync(git) ? git : null;
}
const BASH = /** @type {string} */ (bashFinden());
const FLOCK = BASH ? spawnSync(BASH, ["-c", "command -v flock"], { encoding: "utf8" }).status === 0 : false;
const ICH = BASH ? spawnSync(BASH, ["-c", "id -un"], { encoding: "utf8" }).stdout.trim() : "";
const p = (/** @type {string} */ x) => x.replace(/\\/g, "/");
const bashPfad = (/** @type {string} */ d) => spawnSync(BASH, ["-c", `cd "${p(d)}" && pwd -P`], { encoding: "utf8" }).stdout.trim();
const sha = (/** @type {string|Buffer} */ x) => createHash("sha256").update(x).digest("hex");

const K = {
  lib: 'LIB_VERZ="/usr/local/lib/centric/vorab"', phase: 'PHASE_DATEI="/etc/centric/phase"', prod: 'PROD_VERZ="/opt/apps/centric-dienstplanung"',
  eig: 'EIGENTUEMER="root"', sudoers: 'SUDOERS_DATEI="/etc/sudoers.d/centric-vorab"', benutzer: 'BETRIEB_BENUTZER="admin"',
  zugang: 'ZUGANG_DATEI="/etc/centric/app-zugang"',
};
const KANDIDAT_717 = "cd8a8fe25a3a62758d0124c27d54fccc5d942794";
const ZUGANG = "7".repeat(64); // synthetischer Zugangswert, nur im Test
const P00 = "sha256:f03a8514db6f07db5617e6818edd6505f0607d52ffcf5f985c862cfefc9c5a79";
const COMMIT_P00 = "64d08a4957c5374e1f04c17be2b75162c07573d2";
const AKTIV_HAND = "sha256:0b1929273a79d6c010c9a0303b0d624a8e61e3555df77c08773bd573dd3e452f";
const A = "sha256:" + "a".repeat(64), B = "sha256:" + "b".repeat(64), C = "sha256:" + "c".repeat(64), G = "sha256:" + "9".repeat(64);
const CA = "1".repeat(40), CB = "2".repeat(40), CC = "3".repeat(40), CG = "4".repeat(40);

const STUB = `#!/usr/bin/env bash
z="$STUB_DIR"
printf 'docker %s\\n' "$*" >>"$z/aufrufe.log"
case "$1" in
  info) echo stub-info ;;
  image)
    fmt="$4"; ref="$5"; hex="\${ref##*@sha256:}"; d="$z/bilder/$hex"
    [[ -d "$d" ]] || { echo "Error: No such image: $ref" >&2; exit 1; }
    case "$fmt" in
      *revision*) if [[ -f "$d/label" ]]; then cat "$d/label"; else echo "<no value>"; fi ;;
      *.Id*) cat "$d/id" ;;
      *) exit 9 ;;
    esac ;;
  pull)
    hex="\${2##*@sha256:}"
    if [[ -d "$z/ziehbar/$hex" ]]; then mkdir -p "$z/bilder"; cp -r "$z/ziehbar/$hex" "$z/bilder/$hex"; echo pulled; else exit 1; fi
    # Phasenwechsel MITTEN im Lauf (während des Pulls), wenn der Test es verlangt
    if [[ -f "$z/phase_bei_pull" ]]; then cat "$z/phase_bei_pull" >"$(cat "$z/phase_pfad")"; fi ;;
  run) exit 0 ;;
  *) echo "stub: docker $1" >&2; exit 9 ;;
esac
`;
const SUDO = `#!/usr/bin/env bash
printf 'sudo %s\\n' "$*" >>"$STUB_DIR/aufrufe.log"
[[ "$1" == "-n" ]] || exit 97
shift
exec "$@"
`;
const CURL = `#!/usr/bin/env bash
printf 'curl %s\\n' "$*" >>"$STUB_DIR/aufrufe.log"
aus=""; url=""
while (($#)); do case "$1" in -o) aus="$2"; shift 2 ;; --proto|--max-filesize|--max-time) shift 2 ;; -*) shift ;; *) url="$1"; shift ;; esac; done
[[ -f "$STUB_DIR/archiv.tgz" ]] || exit 22
cp "$STUB_DIR/archiv.tgz" "$aus"
`;
const VISUDO = `#!/usr/bin/env bash
printf 'visudo %s\\n' "$*" >>"$STUB_DIR/aufrufe.log"
[[ -f "$STUB_DIR/visudo_fehler" ]] && exit 1
grep -q 'NOPASSWD: ' "$2"
`;
const ATTRAPPE = `#!/usr/bin/env bash
d="$(cd "$(dirname "\${BASH_SOURCE[0]}")/.." && pwd -P)"
printf '%s\\n' "$@" >"$d/attrappe.args"
env | LC_ALL=C sort >"$d/attrappe.env"
[[ -n "\${CENTRIC_FREIGABEN:-}" && -f "$CENTRIC_FREIGABEN" ]] && cp "$CENTRIC_FREIGABEN" "$d/attrappe.liste"
# Phasenwechsel MITTEN in deploy.sh, wenn der Test es verlangt
if [[ -f "$d/attrappe.phase" ]]; then cat "$d/attrappe.phase" >"$(cat "$d/attrappe.phasepfad")"; fi
exit "$(cat "$d/attrappe.rc" 2>/dev/null || echo 0)"
`;
/** Attrappe für abschalten.sh (R0) im App-Verzeichnis. */
const ABSCHALTEN = `#!/usr/bin/env bash
d="$(cd "$(dirname "\${BASH_SOURCE[0]}")/.." && pwd -P)"
printf 'abschalten %s\\n' "\${CENTRIC_DIENST:-}" >>"$d/attrappe.r0"
`;
/** Attrappe für website-zurueck.sh. */
const WEB_ZURUECK = `#!/usr/bin/env bash
s="$(cd "$(dirname "\${BASH_SOURCE[0]}")/../../.." && pwd)/stub"
printf 'website-zurueck %s\\n' "$*" >>"$s/aufrufe.log"
`;

/** @type {string} */ let tmp; /** @type {string} */ let LIB; /** @type {string} */ let PROD; /** @type {string} */ let ETC; /** @type {string} */ let bin; /** @type {string} */ let stub;
const B_ = { lib: "", prod: "", phase: "" };

const kopieMit = (/** @type {string} */ quelle, /** @type {string} */ ziel, /** @type {[string,string][]} */ ersatz) => {
  let t = readFileSync(quelle, "utf8");
  for (const [alt, neu] of ersatz) {
    expect(t.split(alt).length - 1, `${alt} genau einmal in ${path.basename(quelle)}`).toBe(1);
    t = t.replace(alt, neu);
  }
  writeFileSync(ziel, t); chmodSync(ziel, 0o755);
};
const standardErsatz = (/** @type {string} */ eig = ICH) => /** @type {[string,string][]} */ ([[K.lib, `LIB_VERZ="${B_.lib}"`], [K.phase, `PHASE_DATEI="${B_.phase}"`], [K.eig, `EIGENTUEMER="${eig}"`]]);
const wrapper = (/** @type {[string,string][]} */ mehr = [], /** @type {string} */ ort = LIB, /** @type {string} */ eig = ICH) => {
  const z = path.join(ort, "vorab-ausliefern.sh");
  kopieMit(path.join(VD, "vorab-ausliefern.sh"), z, [...standardErsatz(eig), [K.prod, `PROD_VERZ="${B_.prod}"`], ...mehr]);
  return z;
};
const website = (/** @type {[string,string][]} */ mehr = []) => kopieMit(path.join(VD, "vorab-website.sh"), path.join(LIB, "vorab-website.sh"),
  [...standardErsatz(), [K.zugang, `ZUGANG_DATEI="${bashPfad(ETC)}/app-zugang"`], ...mehr]);
/** Website-Archiv bauen (relativer Pfad: GNU tar unter Windows deutet „C:“ sonst als entfernten Rechner). */
const archivBauen = (/** @type {string} */ dist, /** @type {string} */ befehl = "tar -czf ../archiv.tgz .") => {
  const r = spawnSync(BASH, ["-c", befehl], { cwd: dist, encoding: "utf8" });
  expect(r.status, r.stderr).toBe(0);
  return readFileSync(path.join(dist, "..", "archiv.tgz"));
};
const phase = (/** @type {string} */ wert) => writeFileSync(path.join(ETC, "phase"), `${wert}\n`);
const bild = (/** @type {string} */ ort, /** @type {string} */ digest, /** @type {string|undefined} */ label) => {
  const d = path.join(stub, ort, digest.slice(7)); mkdirSync(d, { recursive: true });
  writeFileSync(path.join(d, "id"), `sha256:${digest.slice(7, 15)}${"0".repeat(56)}\n`);
  if (label !== undefined) writeFileSync(path.join(d, "label"), label + "\n");
};
/** @param {string[]} args @param {Record<string,string>} [env] @param {string} [skript] @param {Buffer|string} [eingabe] */
function lauf(args, env = {}, skript = path.join(LIB, "vorab-ausliefern.sh"), eingabe = "") {
  const umgebung = { ...process.env, PATH: bin + path.delimiter + process.env.PATH, STUB_DIR: p(stub), ...(FLOCK ? {} : { CENTRIC_OHNE_FLOCK: "1" }), ...env };
  for (const n of ["IMAGE_DIGEST", "SSH_ORIGINAL_COMMAND"]) if (!(n in env)) delete umgebung[n];
  const r = spawnSync(BASH, [p(skript), ...args], { encoding: "utf8", env: umgebung, input: eingabe });
  return { code: r.status, alles: r.stdout + r.stderr };
}
/** Wie über ssh: Forced Command mit SSH_ORIGINAL_COMMAND. Ohne flock (Windows) derselbe Befehl als Argumente, weil das
    Forced Command CENTRIC_OHNE_FLOCK bewusst ignoriert (Linux-CI prüft den --ssh-Weg vollständig). */
const ssh = (/** @type {string} */ befehl, /** @type {Record<string,string>} */ env = {}, /** @type {Buffer|string} */ eingabe = "") =>
  FLOCK || /^(phase|)$/.test(befehl) || !/^(app|website) /.test(befehl)
    ? lauf(["--ssh"], { SSH_ORIGINAL_COMMAND: befehl, ...env }, undefined, eingabe)
    : lauf(befehl.split(" "), env, undefined, eingabe);
const vorab = () => readFileSync(path.join(PROD, "VORAB-FREIGABEN.md"), "utf8");
const zeilen = () => vorab().split("\n").filter((z) => z.startsWith("| `sha256"));
const aufgerufen = () => existsSync(path.join(tmp, "apps", "attrappe.args"));
const aufrufe = () => (existsSync(path.join(stub, "aufrufe.log")) ? readFileSync(path.join(stub, "aufrufe.log"), "utf8") : "");
const verknuepfen = (/** @type {string} */ ziel, /** @type {string} */ ort, /** @type {"dir"|"file"} */ art) => {
  try { symlinkSync(ziel, ort, process.platform === "win32" && art === "dir" ? "junction" : art); } catch { return false; }
  return spawnSync(BASH, ["-c", `[[ -L "${p(ort)}" ]]`]).status === 0;
};
const HAND = readFileSync(path.join(WURZEL, "deploy", "FREIGEGEBENE-IMAGES.md"), "utf8");
/** Attrappe für website-ausliefern.sh; läuft in leerer Umgebung (env -i), daher Pfad relativ zum eigenen Ort. */
const WEB_ATTRAPPE = `#!/usr/bin/env bash
s="$(cd "$(dirname "\${BASH_SOURCE[0]}")/../../.." && pwd)/stub"
printf 'website-ausliefern %s\\n' "$*" >>"$s/aufrufe.log"
ls "$1" >"$s/ausgeliefert.txt"
printf 'zugang=%s\\n' "\${CENTRIC_APP_ZUGANG:-fehlt}" >>"$s/aufrufe.log"
if [[ -f "$s/web_phase" ]]; then cat "$s/web_phase" >"$(cat "$s/phase_pfad")"; fi
echo "Rueckweg (stellt den Zustand vor diesem Lauf wieder her):"
echo "  sudo -E /usr/local/lib/centric/vorab/website/website-zurueck.sh 20261201T000000000000000Z-1"
`;

beforeEach(() => {
  tmp = mkdtempSync(path.join(tmpdir(), "centric-mc-"));
  LIB = path.join(tmp, "lib", "vorab"); PROD = path.join(tmp, "apps", "centric-dienstplanung"); ETC = path.join(tmp, "etc", "centric");
  bin = path.join(tmp, "bin"); stub = path.join(tmp, "stub");
  for (const d of [LIB, path.join(LIB, "website"), PROD, ETC, bin, stub, path.join(PROD, "data"), path.join(PROD, "zustand"), path.join(PROD, "deploy-sicherungen")]) mkdirSync(d, { recursive: true });
  for (const [n, t] of [["docker", STUB], ["sudo", SUDO], ["curl", CURL], ["visudo", VISUDO]]) { writeFileSync(path.join(bin, n), t); chmodSync(path.join(bin, n), 0o755); }
  B_.lib = bashPfad(LIB); B_.prod = bashPfad(PROD); B_.phase = `${bashPfad(ETC)}/phase`;
  for (const f of ["freigabe-lib.sh", "compose.yml", "deploy.sh", "digest-pruefen.sh", "abschalten.sh", "ruecksprung.sh", "deploy-smoke.mjs", "deploy-abgleich.mjs"]) copyFileSync(path.join(WURZEL, "deploy", f), path.join(PROD, f));
  writeFileSync(path.join(PROD, "FREIGEGEBENE-IMAGES.md"), HAND);
  copyFileSync(path.join(VD, "VORAB-FREIGABEN.vorlage.md"), path.join(PROD, "VORAB-FREIGABEN.md"));
  writeFileSync(path.join(PROD, ".env"), `CENTRIC_PFEFFER=nur-probe\nIMAGE_DIGEST=${AKTIV_HAND}\nCENTRIC_VERTRAUTE_PROXYS=172.18.0.2\n`);
  for (const f of ["website-ausliefern.sh", "website-lib.sh"]) writeFileSync(path.join(LIB, "website", f), WEB_ATTRAPPE);
  writeFileSync(path.join(LIB, "website", "website-zurueck.sh"), WEB_ZURUECK);
  bild("bilder", A, CA); bild("bilder", B, CB); bild("bilder", C, CC);
  phase("vorveroeffentlichung");
  writeFileSync(path.join(ETC, "app-zugang"), `${ZUGANG}\n`);
});
afterEach(() => {
  expect(readFileSync(path.join(PROD, "FREIGEGEBENE-IMAGES.md"), "utf8")).toBe(HAND); // Handliste wird nie geschrieben
  rmSync(tmp, { recursive: true, force: true });
});
const bereit = () => { wrapper(); writeFileSync(path.join(PROD, "deploy.sh"), ATTRAPPE); };

describe.skipIf(!BASH)("Phasen-Schloss", () => {
  beforeEach(bereit);
  it("Phase vorveroeffentlichung ⇒ App-Auslieferung über deploy.sh mit genau <digest> --bei-fehler=r0", () => {
    const r = ssh(`app ${A} ${CA}`);
    expect(r.code, r.alles).toBe(0);
    expect(readFileSync(path.join(tmp, "apps", "attrappe.args"), "utf8")).toBe(`${A}\n--bei-fehler=r0\n`);
  });
  it.each([["kunde", "kunde"], ["leer", ""], ["anderer Wert", "vorveroeffentlichung-x"], ["Großschreibung", "Vorveroeffentlichung"]])("Phase %s ⇒ Exit 9, nichts aufgerufen, nichts verändert", (_n, w) => {
    phase(w);
    const vorher = vorab();
    for (const befehl of [`app ${A} ${CA}`, `website ${"e".repeat(64)}`]) {
      const r = ssh(befehl);
      expect(r.code, r.alles).toBe(9);
      expect(r.alles).toMatch(/entzogen/);
    }
    expect(aufrufe()).toBe("");
    expect(vorab()).toBe(vorher);
    expect(existsSync(path.join(tmp, "apps", "attrappe.args"))).toBe(false);
  });
  it("Phasendatei fehlt ⇒ Exit 9", () => {
    rmSync(path.join(ETC, "phase"));
    expect(ssh(`app ${A} ${CA}`).code).toBe(9);
  });
  it("Phasendatei als Verknüpfung ⇒ Exit 9", () => {
    rmSync(path.join(ETC, "phase"));
    const echt = path.join(tmp, "phase-echt"); writeFileSync(echt, "vorveroeffentlichung\n");
    if (!verknuepfen(echt, path.join(ETC, "phase"), "file")) return; // ohne Recht für Verknüpfungen: Linux-CI prüft
    const r = ssh(`app ${A} ${CA}`);
    expect(r.code, r.alles).toBe(9);
  });
  it("phase (nur lesen) meldet den Zustand ohne etwas zu ändern", () => {
    expect(ssh("phase").alles).toMatch(/Phase: vorveroeffentlichung\nAutonome Auslieferung: erlaubt/);
    phase("kunde");
    const r = ssh("phase");
    expect(r.code).toBe(0);
    expect(r.alles).toMatch(/Autonome Auslieferung: ENTZOGEN/);
    expect(aufrufe()).toBe("");
  });
  it("Mutationsbeleg: ohne Phasenvergleich liefe die App in Phase kunde aus", () => {
    // Erste Prüfung UND die erneuten Prüfungen während des Laufs entfernt — nur dann läuft es durch.
    wrapper([['if [[ "$phase" != "$PHASE_AUTONOM" ]]; then', "if false; then"], ['[[ "$p" == "$PHASE_AUTONOM" ]] && return 0', "return 0"]]);
    phase("kunde");
    expect(ssh(`app ${A} ${CA}`).code).not.toBe(9);
  });
});

describe.skipIf(!BASH)("Forced Command und Selbstschutz", () => {
  beforeEach(bereit);
  it.each([
    ["leer", ""], ["Shell", "bash"], ["alte Form deploy", `deploy ${A}`], ["Digest kurz", "app sha256:abc"], ["Tag", "app latest"],
    ["Einschleusung", `app ${A} ${CA}; id`], ["Rücksprung", `app ${A} ${CA} --bei-fehler=ruecksprung`], ["ohne-label", `app ${A} ${CA} --ohne-label`],
    ["doppelt trocken", `app ${A} ${CA} --trocken --trocken`], ["Zeilenumbruch", `app ${A} ${CA}\nid`], ["Website mit Präfix", `website sha256:${"e".repeat(64)}`],
    ["Website kurz", "website abc"], ["Phase setzen", "phase kunde"], ["Großbuchstaben", `app sha256:${"A".repeat(64)}`],
  ])("unbekannter/unerlaubter Befehl (%s) ⇒ Exit 2, nichts aufgerufen", (_n, befehl) => {
    const r = ssh(befehl);
    expect(r.code, r.alles).toBe(2);
    expect(aufrufe()).toBe("");
  });
  it("--ssh mit weiteren Argumenten ⇒ Exit 2", () => expect(lauf(["--ssh", "app", A, CA], { SSH_ORIGINAL_COMMAND: `app ${A} ${CA}` }).code).toBe(2));
  it("Skript außerhalb des festen Verzeichnisses (z. B. im App-Verzeichnis, für admin beschreibbar) ⇒ Exit 6", () => {
    const s = wrapper([], PROD);
    const r = lauf(["app", A, CA], {}, s);
    rmSync(s);
    expect(r.code, r.alles).toBe(6);
    expect(aufgerufen()).toBe(false);
  });
  it("Skript gehört nicht dem festen Eigentümer ⇒ Exit 6", () => {
    wrapper([], LIB, "root-anders");
    expect(ssh(`app ${A} ${CA}`).code).toBe(6);
  });
  it("Skript für andere beschreibbar ⇒ Exit 6 (nur wo chmod wirkt)", () => {
    chmodSync(path.join(LIB, "vorab-ausliefern.sh"), 0o777);
    if (spawnSync(BASH, ["-c", `stat -c %a "${p(path.join(LIB, "vorab-ausliefern.sh"))}"`], { encoding: "utf8" }).stdout.trim() !== "777") return;
    expect(ssh(`app ${A} ${CA}`).code).toBe(6);
  });
  it("Umgebung des Aufrufers wirkt nicht: deploy.sh bekommt nur feste Werte (env -i)", () => {
    const r = lauf(["app", A, CA], { CENTRIC_VERZ: "/anders", CENTRIC_DIENST: "fremd", CENTRIC_FREIGABEN: "/anders/liste", CENTRIC_DATEN_PFAD: "/x", IMAGE_DIGEST: B, FREMD: "x" });
    expect(r.code, r.alles).toBe(0);
    const env = Object.fromEntries(readFileSync(path.join(tmp, "apps", "attrappe.env"), "utf8").trim().split("\n").map((z) => [z.slice(0, z.indexOf("=")), z.slice(z.indexOf("=") + 1)]));
    expect(Object.fromEntries(Object.entries(env).filter(([k]) => k.startsWith("CENTRIC_")))).toEqual({
      CENTRIC_VERZ: B_.prod, CENTRIC_DIENST: "centric-dp-web", CENTRIC_FREIGABEN: `${B_.prod}/VORAB-FREIGABEN.md`,
      CENTRIC_BILD_REPO: "ghcr.io/rinats-png/dienstplaner", ...(FLOCK ? {} : { CENTRIC_OHNE_FLOCK: "1" }),
    });
    expect(env.IMAGE_DIGEST).toBeUndefined();
    expect(env.FREMD).toBeUndefined();
  });
  it("Vorab-Liste als Verknüpfung (Schreibweg nach außen) ⇒ Exit 6, außen unverändert", () => {
    const aussen = path.join(tmp, "aussen.md"); writeFileSync(aussen, "aussen\n");
    rmSync(path.join(PROD, "VORAB-FREIGABEN.md"));
    if (!verknuepfen(aussen, path.join(PROD, "VORAB-FREIGABEN.md"), "file")) return; // Linux-CI prüft
    const r = ssh(`app ${A} ${CA}`);
    expect(r.code, r.alles).toBe(6);
    expect(readFileSync(aussen, "utf8")).toBe("aussen\n");
  });
  it("Mutationsbeleg: ohne Ortsprüfung liefe ein Skript im App-Verzeichnis", () => {
    const s = path.join(PROD, "vorab-ausliefern.sh");
    kopieMit(path.join(VD, "vorab-ausliefern.sh"), s, [[K.lib, `LIB_VERZ="${B_.prod}"`], [K.phase, `PHASE_DATEI="${B_.phase}"`], [K.eig, `EIGENTUEMER="${ICH}"`], [K.prod, `PROD_VERZ="${B_.prod}"`]]);
    const r = lauf(["app", A, CA], {}, s);
    rmSync(s);
    expect(r.code).not.toBe(6); // das feste Verzeichnis ist die einzige Sperre gegen diesen Fall — daher root-eigen außerhalb
  });
});

describe.skipIf(!BASH)("App: Sperren, Label, Vorab-Liste", () => {
  beforeEach(bereit);
  it.each([["P0-0 (fest eingebaut und Handliste)", P00, CA], ["0861adee (Präfix)", "sha256:0861adee" + "0".repeat(56), CA]])("gesperrter Digest %s ⇒ Exit 3, kein Pull", (_n, d, label) => {
    bild("ziehbar", d, label);
    const r = ssh(`app ${d} ${CA}`);
    expect(r.code, r.alles).toBe(3);
    expect(aufrufe()).not.toMatch(/docker pull/);
    expect(aufgerufen()).toBe(false);
  });
  it("gesperrt in der Handliste des Betreibers (neue Sperre) ⇒ Exit 3; Handliste nur gelesen", () => {
    const neu = HAND.replace("|---|---|---|---|---|---|\n", `|---|---|---|---|---|---|\n| \`${G}\` | \`${CG}\` | 2026-12-01 | docs/x.md | gesperrt | Befund |\n`);
    writeFileSync(path.join(PROD, "FREIGEGEBENE-IMAGES.md"), neu);
    bild("bilder", G, CG);
    const r = ssh(`app ${G} ${CG}`);
    writeFileSync(path.join(PROD, "FREIGEGEBENE-IMAGES.md"), HAND);
    expect(r.code, r.alles).toBe(3);
    expect(r.alles).toMatch(/Handliste GESPERRT/);
  });
  it("Handliste ungültig ⇒ Exit 4 (Sperren nicht prüfbar, fail-closed)", () => {
    writeFileSync(path.join(PROD, "FREIGEGEBENE-IMAGES.md"), `${HAND}| \`${A}\` | kaputt |\n`);
    const r = ssh(`app ${A} ${CA}`);
    writeFileSync(path.join(PROD, "FREIGEGEBENE-IMAGES.md"), HAND);
    expect(r.code, r.alles).toBe(4);
  });
  it("Commit gesperrt (Label = P0-0-Commit) ⇒ Exit 3", () => {
    bild("bilder", G, COMMIT_P00);
    expect(ssh(`app ${G} ${COMMIT_P00}`).code).toBe(3);
  });
  it.each([["ohne Label", undefined], ["Label kurz", "abc1234"]])("Digest %s ⇒ Exit 4, Liste unverändert", (_n, label) => {
    bild("bilder", G, label);
    const vorher = vorab();
    expect(ssh(`app ${G} ${CG}`).code).toBe(4);
    expect(vorab()).toBe(vorher);
    expect(aufgerufen()).toBe(false);
  });
  it("nicht beschaffbar ⇒ 5; ziehbar ⇒ Pull genau dieses Digests; Docker weg ⇒ 7", () => {
    expect(ssh(`app ${G} ${CG}`).code).toBe(5);
    bild("ziehbar", G, CG);
    expect(ssh(`app ${G} ${CG}`).code).toBe(0);
    expect(aufrufe()).toContain(`docker pull ghcr.io/rinats-png/dienstplaner@${G}`);
    writeFileSync(path.join(bin, "docker"), "#!/usr/bin/env bash\nexit 1\n");
    expect(ssh(`app ${A} ${CA}`).code).toBe(7);
  });
  it("Fortschreibung: aktiv → vorherig → gesperrt „überholt“; überholt bleibt gesperrt", () => {
    for (const [d, c] of [[A, CA], [B, CB], [C, CC]]) expect(ssh(`app ${d} ${c}`).code).toBe(0);
    const z = zeilen();
    // Gesperrt wird nur der Digest; der Commit steht im Grund, nicht in der Commit-Spalte (C-2).
    expect(z.find((x) => x.includes(A))).toMatch(/^\| `sha256:a{64}` \| {2}\| .* \| gesperrt \| überholt \(Vorveröffentlichung\), Commit 1{40} \|$/);
    expect(z.find((x) => x.includes(B))).toMatch(/\| vorherig \|/);
    expect(z.find((x) => x.includes(C))).toMatch(/\| `3{40}` \| \d{4}-\d{2}-\d{2} \| vorveroeffentlichung \| aktiv \|/);
    expect(ssh(`app ${A} ${CA}`).code).toBe(3);
    // Neubau desselben Commits (neuer Digest) bleibt möglich.
    const A2 = "sha256:" + "e".repeat(64); bild("bilder", A2, CA);
    expect(ssh(`app ${A2} ${CA}`).code).toBe(0);
    expect(readFileSync(path.join(PROD, "betrieb-protokoll.log"), "utf8")).toMatch(/vorab liste digest=sha256:c.* phase=vorveroeffentlichung/);
  });
  it("phase meldet den aktiven Commit der Vorab-Liste (für die Rückschritt-Prüfung im Workflow)", () => {
    expect(ssh("phase").alles).toMatch(/^Aktiv-Commit: keiner$/m);
    expect(ssh(`app ${B} ${CB}`).code).toBe(0);
    expect(ssh("phase").alles).toMatch(new RegExp(`^Aktiv-Commit: ${CB}$`, "m"));
  });
  it("Trockenlauf: Liste und Protokoll unverändert, deploy.sh mit --trocken und temporärer Liste", () => {
    const vorher = vorab();
    expect(ssh(`app ${A} ${CA} --trocken`).code).toBe(0);
    expect(readFileSync(path.join(tmp, "apps", "attrappe.args"), "utf8")).toBe(`${A}\n--trocken\n--bei-fehler=r0\n`);
    expect(vorab()).toBe(vorher);
    expect(existsSync(path.join(PROD, "betrieb-protokoll.log"))).toBe(false);
    expect(readdirSync(PROD).filter((f) => f.startsWith(".VORAB"))).toEqual([]);
  });
  it("deploy.sh scheitert ⇒ dessen Rückgabewert, vorige Vorab-Liste wiederhergestellt", () => {
    expect(ssh(`app ${A} ${CA}`).code).toBe(0);
    const vorher = vorab();
    writeFileSync(path.join(tmp, "apps", "attrappe.rc"), "1\n");
    expect(ssh(`app ${B} ${CB}`).code).toBe(1);
    expect(vorab()).toBe(vorher);
  });
  it("Mutationsbeleg: ohne Sperrprüfung liefe P0-0 bis zum Label", () => {
    wrapper([['if grund="$(gesperrt_grund "$ziel")"; then fehler "Digest ist GESPERRT: $grund"; exit 3; fi', ":"],
      ['if grund="$(hand gesperrt_grund "$ziel")"; then fehler "Digest ist in der Handliste GESPERRT: $grund"; exit 3; fi', ":"]]);
    bild("bilder", P00, CA);
    expect(ssh(`app ${P00} ${CA}`).code).not.toBe(3);
  });
  it("Mutationsbeleg: ohne Bindungsprüfung liefe ein Bild eines anderen Commits (Label ≠ angefordert)", () => {
    wrapper([['[[ "$label" == "$commit_soll" ]] ||', "true ||"]]);
    expect(ssh(`app ${A} ${CB}`).code).not.toBe(4);
  });
  it("Bild ohne Label bleibt auch ohne Formatprüfung abgewiesen (zweite Grenze: Vorab-Liste verlangt 40 hex)", () => {
    wrapper([['[[ "$label" =~ ^[0-9a-f]{40}$ ]] ||', "true ||"], ['[[ "$label" == "$commit_soll" ]] ||', "true ||"]]);
    bild("bilder", G, undefined);
    expect(ssh(`app ${G} ${CG}`).code).toBe(4);
    expect(aufgerufen()).toBe(false);
  });
});

describe.skipIf(!BASH)("App mit der UNVERÄNDERTEN deploy.sh (Trockenlauf gegen den Docker-Stub)", () => {
  beforeEach(() => wrapper());
  it("deploy.sh zeigt den Plan für centric-dp-web mit der Vorab-Liste; nichts verändert", () => {
    const vorher = vorab();
    const r = ssh(`app ${A} ${CA} --trocken`);
    expect(r.code, r.alles).toBe(0);
    expect(r.alles).toMatch(/TROCKENLAUF/);
    expect(r.alles).toContain("compose stop centric-dp-web");
    expect(r.alles).toMatch(/Status aktiv, Commit 1{40}/);
    expect(vorab()).toBe(vorher);
    expect(aufrufe()).not.toMatch(/docker (pull|compose|stop)/);
  });
});

describe.skipIf(!BASH)("Website über vorab-website.sh (sudo, root; Archiv über die Standardeingabe)", () => {
  /** @type {Buffer} */ let archiv; /** @type {string} */ let archivSha;
  const direkt = (/** @type {string[]} */ a, /** @type {Buffer|string} */ eingabe = "") =>
    spawnSync(BASH, [p(path.join(LIB, "vorab-website.sh")), ...a], { encoding: "utf8", input: eingabe, env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH, STUB_DIR: p(stub) } });
  beforeEach(() => {
    bereit(); website();
    const dist = path.join(tmp, "dist"); mkdirSync(path.join(dist, "assets"), { recursive: true });
    for (const f of ["index.html", "404.html", "assets/a.css"]) writeFileSync(path.join(dist, f), `${f}\n`);
    archiv = archivBauen(dist);
    archivSha = sha(archiv);
  });
  it("passende Prüfsumme ⇒ sudo -n vorab-website.sh, website-ausliefern.sh mit entpacktem Ordner und Zugangswert", () => {
    const r = ssh(`website ${archivSha}`, {}, archiv);
    expect(r.code, r.alles).toBe(0);
    expect(aufrufe()).toMatch(new RegExp(`^sudo -n ${B_.lib}/vorab-website\.sh ${archivSha}$`, "m"));
    expect(aufrufe()).toMatch(/^website-ausliefern /m);
    expect(aufrufe()).toContain(`zugang=${ZUGANG}`);
    expect(r.alles).not.toContain(ZUGANG);
    expect(readFileSync(path.join(stub, "ausgeliefert.txt"), "utf8").split("\n").filter(Boolean).sort()).toEqual(["404.html", "assets", "index.html"]);
  });
  it("Trockenlauf: geprüft, nicht ausgeliefert", () => {
    expect(ssh(`website ${archivSha} --trocken`, {}, archiv).code).toBe(0);
    expect(aufrufe()).not.toMatch(/^website-ausliefern/m);
  });
  it.each([["falsche Prüfsumme", "0".repeat(64), "archiv"], ["kein Archiv", "", "leer"]])("%s ⇒ Exit 4, nicht ausgeliefert", (_n, s, art) => {
    const r = ssh(`website ${s || archivSha}`, {}, art === "leer" ? "" : archiv);
    expect(r.code, r.alles).toBe(4);
    expect(aufrufe()).not.toMatch(/^website-ausliefern/m);
  });
  it.each([
    ["Pfad mit ..", "mkdir -p x && echo a > x/b && tar -czPf ../archiv.tgz index.html 404.html assets x/../x/b"],
    ["ohne 404.html", "rm 404.html && tar -czf ../archiv.tgz index.html assets"],
  ])("Archiv %s ⇒ Exit 4", (_n, befehl) => {
    const a = archivBauen(path.join(tmp, "dist"), befehl);
    const r = ssh(`website ${sha(a)}`, {}, a);
    expect(r.code, r.alles).toBe(4);
    expect(aufrufe()).not.toMatch(/^website-ausliefern/m);
  });
  it("Zugangswert fehlt oder ungültig ⇒ Exit 6, nichts ausgeliefert", () => {
    writeFileSync(path.join(ETC, "app-zugang"), "kurz\n");
    expect(ssh(`website ${archivSha}`, {}, archiv).code).toBe(6);
    rmSync(path.join(ETC, "app-zugang"));
    expect(ssh(`website ${archivSha}`, {}, archiv).code).toBe(6);
    expect(aufrufe()).not.toMatch(/^website-ausliefern/m);
  });
  it("vorab-website.sh prüft die Phase selbst (auch bei direktem sudo-Aufruf)", () => {
    phase("kunde");
    expect(direkt([archivSha], archiv).status).toBe(9);
    expect(aufrufe()).not.toMatch(/^website-ausliefern/m);
  });
  it.each([["kein Argument", []], ["Präfix", [`sha256:${"e".repeat(64)}`]], ["zusätzliches Argument", ["e".repeat(64), "--x"]]])("vorab-website.sh: %s ⇒ Exit 2", (_n, a) => {
    expect(direkt(a).status).toBe(2);
  });
  it("Mutationsbeleg: ohne Prüfsummenvergleich ginge ein fremdes Archiv durch", () => {
    website([['[[ "$ist" == "$soll" ]] ||', "true ||"]]);
    expect(ssh(`website ${"0".repeat(64)}`, {}, archiv).code).not.toBe(4);
  });
  // Unter Windows greift die frisch geschriebene curl-Attrappe nicht zuverlässig (echtes curl ⇒ 000); Linux-CI prüft.
  it.skipIf(process.platform === "win32")("website-lib.sh (UNVERÄNDERT) schickt den Zugangswert nur an die App: ohne ihn 403 (curl-Attrappe)", () => {
    const c = `#!/usr/bin/env bash
k=0; for a in "$@"; do [[ "$a" == "X-Centric-Zugang: ${ZUGANG}" ]] && k=1; done
if ((k)); then printf 200; else printf 403; fi
`;
    writeFileSync(path.join(bin, "curl"), c); chmodSync(path.join(bin, "curl"), 0o755);
    const probe = (/** @type {Record<string,string>} */ env) => spawnSync(BASH, ["-c", `source "${p(path.join(WURZEL, "deploy", "website", "website-lib.sh"))}" && http_code "$APP_HOST" /`],
      { encoding: "utf8", env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH, ...env } }).stdout.trim();
    probe({ CENTRIC_APP_ZUGANG: "" }); // Vorlauf: eine eben geschriebene Attrappe ist unter Windows erst danach sicher ausführbar
    expect(probe({ CENTRIC_APP_ZUGANG: ZUGANG })).toBe("200");
    expect(probe({ CENTRIC_APP_ZUGANG: "" })).toBe("403");
  });
});

describe.skipIf(!BASH)("einrichten.sh", () => {
  const ersatz = (/** @type {Record<string,string>} */ x = {}) => /** @type {[string,string][]} */ ([[K.lib, `LIB_VERZ="${x.lib ?? `${B_.lib}-neu`}"`], [K.phase, `PHASE_DATEI="${x.phase ?? `${bashPfad(ETC)}/phase-neu`}"`],
    [K.sudoers, `SUDOERS_DATEI="${bashPfad(ETC)}/sudoers-centric-vorab"`], [K.prod, `PROD_VERZ="${x.prod ?? B_.prod}"`], [K.eig, `EIGENTUEMER="${x.eig ?? ICH}"`], [K.benutzer, `BETRIEB_BENUTZER="${ICH}"`]]);
  const einrichten = (/** @type {string[]} */ args = [], /** @type {[string,string][]} */ e = ersatz(), /** @type {string} */ quelle = WURZEL) => {
    const s = path.join(tmp, "einrichten.sh");
    kopieMit(path.join(VD, "einrichten.sh"), s, e);
    const r = spawnSync(BASH, [p(s), "--quelle", p(quelle), ...args], { encoding: "utf8", env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH, STUB_DIR: p(stub) } });
    return { code: r.status, alles: r.stdout + r.stderr };
  };
  it("Trockenlauf legt nichts an und nennt, was unberührt bleibt", () => {
    const r = einrichten(["--trocken"]);
    expect(r.code, r.alles).toBe(0);
    expect(r.alles).toMatch(/anlegen mit „kunde“/);
    expect(r.alles).toMatch(/NICHT berührt: authorized_keys, deploy\.sh/);
    expect(existsSync(`${LIB}-neu`)).toBe(false);
    expect(existsSync(path.join(ETC, "phase-neu"))).toBe(false);
  });
  it("Einrichten: Skripte unverändert kopiert, Phase = kunde (keine Autonomie), sudoers geprüft, Vorab-Liste nur wenn fehlend; idempotent", () => {
    rmSync(path.join(PROD, "VORAB-FREIGABEN.md"));
    const r = einrichten();
    expect(r.code, r.alles).toBe(0);
    for (const [q, z] of [["deploy/vorab/vorab-ausliefern.sh", "vorab-ausliefern.sh"], ["deploy/vorab/vorab-website.sh", "vorab-website.sh"], ["deploy/website/website-ausliefern.sh", "website/website-ausliefern.sh"]]) {
      expect(sha(readFileSync(path.join(`${LIB}-neu`, z))), z).toBe(sha(readFileSync(path.join(WURZEL, q))));
    }
    expect(readFileSync(path.join(ETC, "phase-neu"), "utf8")).toBe("kunde\n");
    const sudoers = readFileSync(path.join(ETC, "sudoers-centric-vorab"), "utf8");
    expect(sudoers).toMatch(new RegExp(`^${ICH} ALL=\\(root\\) NOPASSWD: ${B_.lib}-neu/vorab-website\\.sh$`, "m"));
    expect(sudoers.split("\n").filter((z) => /NOPASSWD/.test(z))).toHaveLength(1);
    expect(aufrufe()).toMatch(/^visudo -cf /m);
    expect(readFileSync(path.join(PROD, "VORAB-FREIGABEN.md"), "utf8")).toBe(readFileSync(path.join(VD, "VORAB-FREIGABEN.vorlage.md"), "utf8"));
    phase("x"); writeFileSync(path.join(ETC, "phase-neu"), "vorveroeffentlichung\n");
    writeFileSync(path.join(PROD, "VORAB-FREIGABEN.md"), `${vorab()}| \`${A}\` | \`${CA}\` | 2026-12-01 | x | aktiv | x |\n`);
    const stand = vorab();
    const r2 = einrichten();
    expect(r2.code, r2.alles).toBe(0);
    expect(r2.alles).toMatch(/unverändert vorab-ausliefern\.sh/);
    expect(readFileSync(path.join(ETC, "phase-neu"), "utf8")).toBe("vorveroeffentlichung\n"); // nie umgestellt
    expect(vorab()).toBe(stand);
    for (const f of ["deploy.sh", "compose.yml", ".env"]) expect(readFileSync(path.join(PROD, f), "utf8"), f).toBe(f === ".env" ? `CENTRIC_PFEFFER=nur-probe\nIMAGE_DIGEST=${AKTIV_HAND}\nCENTRIC_VERTRAUTE_PROXYS=172.18.0.2\n` : readFileSync(path.join(WURZEL, "deploy", f), "utf8"));
  });
  it("ungültige sudoers-Regel ⇒ Exit 4, nicht eingespielt", () => {
    writeFileSync(path.join(stub, "visudo_fehler"), "");
    const r = einrichten();
    expect(r.code, r.alles).toBe(4);
    expect(existsSync(path.join(ETC, "sudoers-centric-vorab"))).toBe(false);
  });
  it("Prüfsumme weicht ab ⇒ Exit 4, nichts angelegt", () => {
    const q = path.join(tmp, "quelle");
    for (const rel of readFileSync(path.join(VD, "MANIFEST.sha256"), "utf8").trim().split("\n").map((z) => z.split(/\s+/)[1])) {
      mkdirSync(path.dirname(path.join(q, rel)), { recursive: true }); copyFileSync(path.join(WURZEL, rel), path.join(q, rel));
    }
    copyFileSync(path.join(VD, "MANIFEST.sha256"), path.join(q, "deploy", "vorab", "MANIFEST.sha256"));
    writeFileSync(path.join(q, "deploy", "vorab", "vorab-ausliefern.sh"), "#!/usr/bin/env bash\nexit 0\n");
    const r = einrichten([], ersatz(), q);
    expect(r.code, r.alles).toBe(4);
    expect(existsSync(`${LIB}-neu`)).toBe(false);
  });
  it("Skriptverzeichnis im App-Verzeichnis ⇒ Exit 6; unbekanntes Argument ⇒ 2; nicht als Eigentümer ⇒ 2", () => {
    expect(einrichten([], ersatz({ lib: `${B_.prod}/vorab` })).code).toBe(6);
    expect(einrichten(["--phase", "vorveroeffentlichung"]).code).toBe(2);
    expect(einrichten([], ersatz({ eig: "root-anders" })).code).toBe(2);
  });
});

describe("Struktur der Shell-Skripte (shellcheck-ähnlich) und MANIFEST", () => {
  const skripte = ["vorab-ausliefern.sh", "vorab-website.sh", "einrichten.sh"];
  it.each(skripte)("%s: Shebang, set -euo pipefail, LF, bash -n, keine gefährlichen Konstrukte", (f) => {
    const t = readFileSync(path.join(VD, f), "utf8");
    expect(t.startsWith("#!/usr/bin/env bash\n")).toBe(true);
    expect(t).toMatch(/^set -euo pipefail$/m);
    expect(t).not.toMatch(/\r/);
    if (BASH) expect(spawnSync(BASH, ["-n", p(path.join(VD, f))], { encoding: "utf8" }).status).toBe(0);
    const code = t.split("\n").filter((z) => !/^\s*#/.test(z)).join("\n");
    expect(code).not.toMatch(/\beval\b|rm -rf \/|\bchmod [0-7]*7[0-7]?\b|docker (rm|rmi|system|volume|network)\b|>>?\s*\S*authorized_keys/);
    // Keine Schreibstelle der Phase; einrichten.sh legt sie nur über mv an und nennt den Betreiberbefehl in einer Ausgabezeile.
    const ohneAusgabe = code.split("\n").filter((z) => !/^\s*hinweis /.test(z)).join("\n");
    expect(ohneAusgabe).not.toMatch(/>\s*"?\$PHASE_DATEI|tee .*PHASE_DATEI/);
  });
  it("vorab-ausliefern.sh und vorab-website.sh schreiben die Phase nie; nur einrichten.sh legt sie an (kunde)", () => {
    for (const f of ["vorab-ausliefern.sh", "vorab-website.sh"]) {
      const code = readFileSync(path.join(VD, f), "utf8").split("\n").filter((z) => !/^\s*#/.test(z)).join("\n");
      for (const z of code.split("\n").filter((x) => x.includes("PHASE_DATEI") && !/^PHASE_DATEI=/.test(x))) expect(z, z).toMatch(/nur_eigentuemer "\$PHASE_DATEI"|head -c 64 "\$PHASE_DATEI"|\[\[ -[efL] "\$PHASE_DATEI" |"\$\(dirname "\$PHASE_DATEI"\)"/);
    }
    expect(readFileSync(path.join(VD, "einrichten.sh"), "utf8")).toMatch(/printf 'kunde\\n' >"\$tmp"/);
  });
  it("alle CENTRIC_* der Aufrufumgebung werden vor jeder Verwendung entfernt; deploy.sh nur über env -i, immer r0", () => {
    const t = readFileSync(path.join(VD, "vorab-ausliefern.sh"), "utf8");
    const vorher = t.slice(0, t.indexOf("compgen -v CENTRIC_")).split("\n").filter((z) => !/^\s*#/.test(z)).join("\n");
    expect(vorher.match(/\$\{?CENTRIC_\w+/g)).toEqual(["${CENTRIC_OHNE_FLOCK"]);
    expect(t).toMatch(/^lauf=\(env -i /m);
    expect(t).toContain("d_args+=(--bei-fehler=r0)");
    expect(t).not.toMatch(/--bei-fehler=ruecksprung|--ohne-label/);
    expect(t).not.toMatch(/>\s*"?\$HAND_LISTE|mv [^\n]*"\$HAND_LISTE"/);
  });
  it("Konstantenzeilen genau einmal", () => {
    const w = readFileSync(path.join(VD, "vorab-ausliefern.sh"), "utf8"), s = readFileSync(path.join(VD, "vorab-website.sh"), "utf8"), e = readFileSync(path.join(VD, "einrichten.sh"), "utf8");
    for (const [t, z] of [[w, K.lib], [w, K.phase], [w, K.prod], [w, K.eig], [s, K.lib], [s, K.phase], [s, K.eig], [e, K.lib], [e, K.phase], [e, K.prod], [e, K.eig], [e, K.sudoers], [e, K.benutzer]]) expect(t.split(z).length - 1, z).toBe(1);
  });
  it("keine Geheimnisse im Klartext unter deploy/vorab (nur bekannte Sperr-Digests)", () => {
    for (const f of readdirSync(VD)) {
      if (f === "MANIFEST.sha256") continue;
      const t = readFileSync(path.join(VD, f), "utf8");
      expect(t, f).not.toMatch(/-----BEGIN|ssh-ed25519 AAAA|ghp_|github_pat_|\b(?:\d{1,3}\.){3}\d{1,3}\b/);
      expect((t.match(/[0-9a-f]{32,}/g) || []).filter((h) => h !== KANDIDAT_717), f).toEqual([]);
    }
  });
  it("MANIFEST.sha256 nennt genau die eingerichteten Dateien mit den Prüfsummen des Arbeitsstands", () => {
    const e = readFileSync(path.join(VD, "MANIFEST.sha256"), "utf8").trim().split("\n").map((z) => z.split(/\s+/));
    expect(e.map(([, f]) => f)).toEqual(["deploy/vorab/vorab-ausliefern.sh", "deploy/vorab/vorab-website.sh", "deploy/website/website-ausliefern.sh",
      "deploy/website/website-lib.sh", "deploy/website/website-zurueck.sh", "deploy/website/centric-dienstplanung.de.caddy", "deploy/vorab/sudoers.vorlage", "deploy/vorab/VORAB-FREIGABEN.vorlage.md"]);
    for (const [h, f] of e) expect(h, f).toBe(sha(readFileSync(path.join(WURZEL, f))));
  });
  it("Vorlagen: leere Vorab-Liste im Format der Handliste; sudoers genau eine NOPASSWD-Regel ohne Platzhalter-Argumente", () => {
    const l = readFileSync(path.join(VD, "VORAB-FREIGABEN.vorlage.md"), "utf8");
    expect(l).toContain("| Digest | Commit | Datum | Abnahmebericht | Status | Grund |\n|---|---|---|---|---|---|\n");
    expect(l.split("\n").filter((z) => /^\s*\|/.test(z) && /sha256/.test(z))).toEqual([]);
    const s = readFileSync(path.join(VD, "sudoers.vorlage"), "utf8").split("\n").filter((z) => z && !z.startsWith("#"));
    expect(s).toEqual(["Defaults!@LIB_VERZ@/vorab-website.sh env_reset", "@BETRIEB_BENUTZER@ ALL=(root) NOPASSWD: @LIB_VERZ@/vorab-website.sh"]);
  });
});

describe.skipIf(!BASH)("betreiberpaket.sh (Trockenlauf mit gh-, ssh-, node-Attrappen)", () => {
  const GH = `#!/usr/bin/env bash
printf '%s\n' "$*" >>"$STUB_DIR/gh.log"
case "$1 $2" in
  "api user") echo "\${PAKET_LOGIN:-rinats-png}" ;;
  "auth status") echo "Token scopes: 'gist', 'repo'\${PAKET_SCOPE-, 'workflow'}" ;;
  "pr list") echo "999 $PAKET_PR_KOPF integration/release-v4" ;;
  "repo clone") git clone -q "$PAKET_QUELLE" "$4" ;;
  "api repos/rinats-png/dienstplaner/actions/permissions/workflow") echo "Workflow-Rechte: read" ;;
  api*) echo "gh: Not Found (HTTP 404)" >&2; exit 1 ;;
  *) exit 0 ;;
esac
`;
  const LOGGER = (/** @type {string} */ n) => `#!/usr/bin/env bash\nprintf '${n} %s\n' "$*" >>"$STUB_DIR/sonst.log"\nexit 1\n`;
  /** @type {string} */ let quelle; /** @type {string} */ let pkopf;
  beforeEach(() => {
    writeFileSync(path.join(bin, "gh"), GH); chmodSync(path.join(bin, "gh"), 0o755);
    for (const n of ["ssh", "node", "ssh-keyscan"]) { writeFileSync(path.join(bin, n), LOGGER(n)); chmodSync(path.join(bin, n), 0o755); }
    quelle = path.join(tmp, "quelle-repo");
    for (const rel of [".github/CODEOWNERS", "deploy/vorab/betreiberpaket.sh", "deploy/vorab/einrichten.sh", "deploy/vorab/MANIFEST.sha256",
      "docs/acc45/workflow-patches/modell-c/vorveroeffentlichung.patch", "docs/acc45/workflow-patches/modell-c/codeowners-zusatz.txt", "werkzeug/modell-c-soll.mjs"]) {
      mkdirSync(path.dirname(path.join(quelle, rel)), { recursive: true }); copyFileSync(path.join(WURZEL, rel), path.join(quelle, rel));
    }
    const g = (/** @type {string[]} */ a) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "core.autocrlf=false", ...a], { cwd: quelle, encoding: "utf8" });
    g(["init", "-q"]); g(["add", "."]); g(["commit", "-q", "-m", "x"]);
    pkopf = g(["rev-parse", "HEAD"]).stdout.trim();
  });
  const paket = (/** @type {string[]} */ args, /** @type {Record<string,string>} */ env = {}) => {
    const r = spawnSync(BASH, [p(path.join(VD, "betreiberpaket.sh")), ...args], { cwd: tmp, encoding: "utf8",
      env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH, STUB_DIR: p(stub), PAKET_QUELLE: p(quelle), PAKET_PR_KOPF: pkopf, ...env } });
    return { code: r.status, alles: r.stdout + r.stderr };
  };
  const log = (/** @type {string} */ n) => (existsSync(path.join(stub, n)) ? readFileSync(path.join(stub, n), "utf8") : "");
  it("Trockenlauf: Exit 0, nur lesende gh-Aufrufe, kein ssh, jeder schreibende Schritt angezeigt", () => {
    const r = paket(["--ziel", "admin@host.invalid", "--kopf", pkopf, "--trocken"]);
    expect(r.code, r.alles).toBe(0);
    expect(log("gh.log")).not.toMatch(/-X |secret set|variable set|pr review|pr merge|pr checks/);
    expect(log("sonst.log")).not.toMatch(/^(ssh|ssh-keyscan) /m);
    for (const w of ["WÜRDE:  git apply docs/acc45/workflow-patches/modell-c/vorveroeffentlichung.patch", "WÜRDE:  CODEOWNERS-Zusatz anhängen",
      "WÜRDE:  gh pr merge 999 --repo rinats-png/dienstplaner --merge --match-head-commit", "WÜRDE:  gh api -X PUT repos/rinats-png/dienstplaner/environments/vorveroeffentlichung",
      "WÜRDE:  ssh -t admin@host.invalid echo vorveroeffentlichung | sudo tee /etc/centric/phase", "WÜRDE:  gh api -X PUT repos/rinats-png/dienstplaner/actions/permissions/workflow"]) expect(r.alles).toContain(w);
    expect(r.alles).toMatch(/Kandidat cd8a8fe25a3a62758d0124c27d54fccc5d942794 \(PR #717, unveraendert\)/);
  });
  it.each([
    ["Bot statt Inhaber angemeldet", { PAKET_LOGIN: "centric-dev-bot" }, ["--ziel", "admin@h.invalid"], 2],
    ["ohne workflow-Scope", { PAKET_SCOPE: "" }, ["--ziel", "admin@h.invalid"], 2],
    ["ungültiges Ziel", {}, ["--ziel", "admin@h;id"], 2],
  ])("%s ⇒ Exit %i, nichts geschrieben", (_n, env, args, code) => {
    const r = paket([...args, "--kopf", pkopf, "--trocken"], env);
    expect(r.code, r.alles).toBe(code);
    expect(log("gh.log")).not.toMatch(/-X |secret set|pr merge/);
  });
  it("PR-Kopf ≠ geprüfter Kopf ⇒ Exit 4", () => {
    expect(paket(["--ziel", "admin@h.invalid", "--kopf", "f".repeat(40), "--trocken"]).code).toBe(4);
  });
  it("Struktur: Shebang, set -euo pipefail, bash -n, Inhaber und Kandidat fest, keine Schlüssel", () => {
    const t = readFileSync(path.join(VD, "betreiberpaket.sh"), "utf8");
    expect(t.startsWith("#!/usr/bin/env bash\n")).toBe(true);
    expect(t).toMatch(/^set -euo pipefail$/m);
    expect(spawnSync(BASH, ["-n", p(path.join(VD, "betreiberpaket.sh"))]).status).toBe(0);
    expect(t).toContain('BETREIBER="rinats-png"');
    expect(t).toContain(`KANDIDAT="${KANDIDAT_717}"`);
    expect(t).not.toMatch(/-----BEGIN|ghp_|github_pat_/);
  });
});

describe.skipIf(!BASH)("Entzug MITTEN im Lauf (Phase wird vor jedem irreversiblen Schritt und nach langen Schritten erneut geprüft)", () => {
  beforeEach(() => {
    bereit(); website();
    writeFileSync(path.join(stub, "phase_pfad"), B_.phase);
    writeFileSync(path.join(tmp, "apps", "attrappe.phasepfad"), B_.phase);
    writeFileSync(path.join(PROD, "abschalten.sh"), ABSCHALTEN);
  });
  it("Entzug während des Pulls ⇒ Exit 9, kein deploy.sh, Vorab-Liste unverändert", () => {
    bild("ziehbar", G, CG);
    writeFileSync(path.join(stub, "phase_bei_pull"), "kunde\n");
    const vorher = vorab();
    const r = ssh(`app ${G} ${CG}`);
    expect(r.code, r.alles).toBe(9);
    expect(r.alles).toMatch(/entzogen \(nach dem Pull/);
    expect(aufgerufen()).toBe(false);
    expect(vorab()).toBe(vorher);
  });
  it("Entzug während deploy.sh ⇒ danach R0 (abschalten.sh), vorige Vorab-Liste, Exit 9, Protokoll", () => {
    expect(ssh(`app ${A} ${CA}`).code).toBe(0);
    const vorher = vorab();
    writeFileSync(path.join(tmp, "apps", "attrappe.phase"), "kunde\n");
    const r = ssh(`app ${B} ${CB}`);
    expect(r.code, r.alles).toBe(9);
    expect(r.alles).toMatch(/entzogen \(während deploy\.sh/);
    expect(readFileSync(path.join(tmp, "apps", "attrappe.r0"), "utf8")).toBe("abschalten centric-dp-web\n");
    expect(vorab()).toBe(vorher);
    expect(readFileSync(path.join(PROD, "betrieb-protokoll.log"), "utf8")).toMatch(/vorab phase entzogen waehrend deploy\.sh digest=sha256:b.* r0=0/);
  });
  it("R0 scheitert nach Entzug ⇒ Exit 8", () => {
    writeFileSync(path.join(PROD, "abschalten.sh"), "#!/usr/bin/env bash\nexit 1\n");
    writeFileSync(path.join(tmp, "apps", "attrappe.phase"), "kunde\n");
    expect(ssh(`app ${A} ${CA}`).code).toBe(8);
  });
  it("Mutationsbeleg: ohne Prüfung nach deploy.sh bliebe der entzogene Lauf stehen (kein R0)", () => {
    wrapper([['if ((!trocken)) && ! phase_noch "während deploy.sh"; then', "if false; then"]]);
    writeFileSync(path.join(tmp, "apps", "attrappe.phase"), "kunde\n");
    expect(ssh(`app ${A} ${CA}`).code).toBe(0);
    expect(existsSync(path.join(tmp, "apps", "attrappe.r0"))).toBe(false);
  });
  it("Website: Entzug während des Umschaltens ⇒ website-zurueck.sh mit dem Stempel dieses Laufs, Exit 9", () => {
    const dist = path.join(tmp, "dist"); mkdirSync(path.join(dist, "assets"), { recursive: true });
    for (const f of ["index.html", "404.html", "assets/a.css"]) writeFileSync(path.join(dist, f), `${f}\n`);
    const a = archivBauen(dist);
    writeFileSync(path.join(stub, "web_phase"), "kunde\n");
    const r = ssh(`website ${sha(a)}`, {}, a);
    expect(r.code, r.alles).toBe(9);
    expect(aufrufe()).toMatch(/^website-zurueck 20261201T000000000000000Z-1$/m);
  });
  it("Bindung: Bild mit anderem Commit als angefordert ⇒ Exit 4, nichts verändert", () => {
    const vorher = vorab();
    const r = ssh(`app ${A} ${CB}`);
    expect(r.code, r.alles).toBe(4);
    expect(r.alles).toMatch(/gehört nicht zu diesem Lauf/);
    expect(vorab()).toBe(vorher);
    expect(aufgerufen()).toBe(false);
  });
  it("App ohne Commit (alte Form) ⇒ Exit 2", () => expect(ssh(`app ${A}`).code).toBe(2));
  it.skipIf(process.platform === "win32")("Client trennt während deploy.sh (SIGHUP) ⇒ Auslieferung läuft zu Ende, Liste fortgeschrieben", async () => {
    writeFileSync(path.join(PROD, "deploy.sh"), ATTRAPPE.replace("exit \"$(cat", "sleep 2\nexit \"$(cat"));
    const umgebung = { ...process.env, PATH: bin + path.delimiter + process.env.PATH, STUB_DIR: p(stub), SSH_ORIGINAL_COMMAND: `app ${A} ${CA}` };
    const kind = spawn(BASH, [p(path.join(LIB, "vorab-ausliefern.sh")), "--ssh"], { env: umgebung, stdio: ["ignore", "pipe", "pipe"] });
    const ende = new Promise((ok) => kind.on("exit", (code) => ok(code)));
    await new Promise((ok) => setTimeout(ok, 1000)); // zeit-ok: Wartezeit bis deploy.sh läuft, kein Uhrwert im Ergebnis
    kind.stdout.destroy(); kind.stderr.destroy(); kind.kill("SIGHUP");
    expect(await ende).toBe(0);
    expect(zeilen().find((x) => x.includes(A))).toMatch(/\| aktiv \|/);
    expect(readdirSync(PROD).some((f) => /^vorab-lauf-.*\.log$/.test(f))).toBe(true);
  });
  it.skipIf(FLOCK)("Forced Command ignoriert CENTRIC_OHNE_FLOCK: ohne flock keine Auslieferung über ssh (Exit 4)", () => {
    const r = lauf(["--ssh"], { SSH_ORIGINAL_COMMAND: `app ${A} ${CA}`, CENTRIC_OHNE_FLOCK: "1" });
    expect(r.code, r.alles).toBe(4);
    expect(r.alles).toMatch(/flock fehlt/);
  });
});
