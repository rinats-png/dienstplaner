/* ==========================================================================
   E-DEPLOY-1a: AUSFÜHRER-MODUS DES TORS (tor/tor.sh mit MODUS=ausfuehrer) — Attrappen für docker und den
   Schalter, echtes git und ssh-keygen. Keine Verbindung: Die Quelle ist ein lokales Repository, das nur dieser
   Lauf anlegt. Angepasst werden ausschließlich in der KOPIE des Tors:
     CODE_UID (im Betrieb 0 = root) auf die uid des Testlaufs, die Quell-URL-Regel auf file://, und die
     Platzgrenzen auf 0 (eigene Prüfungen stellen sie wieder her).
   Die echte Trennung der Konten (root besitzt, Betriebskonto führt aus) ist hier NICHT belegt.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { spawnSync, execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, cpSync, chmodSync, symlinkSync, readdirSync, statSync, utimesSync, readlinkSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* Zeitgrenze nur als Schutz gegen Hänger, keine Aussage der Prüfung: echte Prozesse bzw. große Abläufe brauchen unter
   Last mehr als die Vorgabe von 5 s (die pruefung:*-Skripte setzen dafür eigene Werte, der Gesamtlauf nicht). */
vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const QUELLE_TOR = path.join(REPO, "tor");
const SSH_KEYGEN = ["/usr/bin/ssh-keygen", "/bin/ssh-keygen"].find((p) => existsSync(p));
const GIT = ["/usr/bin/git", "/bin/git"].find((p) => existsSync(p));
const LINUX = process.platform === "linux" && !!SSH_KEYGEN && !!GIT;
const UID = process.getuid?.() ?? 0;

const NULL40 = "0".repeat(40), NULL64 = "0".repeat(64);
/* Revision des laufenden Stands vor dem Tor: der erste Commit des Test-Repositorys (je Test gesetzt). */
let START_REV;
const START_BILD = "sha256:" + "a1".repeat(32);

let t, tor, zustand, stub, ursprung, schluesselVerz;
const schluessel = {};

const schreibe = (p, inhalt, modus = 0o644) => { mkdirSync(path.dirname(p), { recursive: true }); writeFileSync(p, inhalt); chmodSync(p, modus); };
const lies = (p) => readFileSync(p, "utf8");
const liesWenn = (p) => (existsSync(p) ? lies(p) : "");
const sha = (b) => createHash("sha256").update(b).digest("hex");
const aufrufe = () => liesWenn(path.join(stub, "aufrufe.log"));
const schalterAufrufe = () => liesWenn(path.join(stub, "schalter.log"));
const verlauf = () => liesWenn(path.join(zustand, "verlauf"));
const protokoll = () => liesWenn(path.join(zustand, "protokoll.log"));
const bash = (x) => x.replaceAll("@{", "${").replace("@STUB@", stub);

const DOCKER = String.raw`#!/bin/bash
z="@STUB@"
printf '%s\n' "docker $*" >>"$z/aufrufe.log"
printf '%s|%s|%s\n' "@{DOCKER_CONFIG-}" "@{BUILDX_CONFIG-}" "@{BUILDX_BUILDER-}" >>"$z/docker-umgebung.log"
f() { [[ -f "$z/$1" ]]; }
case "$1" in
  build)
    shift; iid="" rev="" q="" df="" kontext="@{@: -1}"
    while (($#)); do case "$1" in
      --iidfile) iid="$2"; shift ;; -f) df="$2"; shift ;;
      --label) case "$2" in org.opencontainers.image.revision=*) rev="@{2#*=}" ;; de.centric.tor.quelle=*) q="@{2#*=}" ;; esac; shift ;;
    esac; shift; done
    f bau_fehler && exit 1
    printf '%s\n' "df=$df" >>"$z/bau.log"
    (cd "$kontext" && find . -printf '%m %y %p\n' | LC_ALL=C sort) >"$z/kontext.log"
    h="$(printf '%s %s' "$rev" "$q" | sha256sum | cut -c1-64)"
    mkdir -p "$z/bilder"; printf 'sha256:%s %s %s\n' "$h" "$rev" "$q" >"$z/bilder/$h"
    printf 'sha256:%s' "$h" >"$iid" ;;
  image)
    ref="@{@: -1}"; d="$z/bilder/@{ref#sha256:}"; [[ -f "$d" ]] || exit 1
    read -r id rev q <"$d"
    case "$*" in *tor.quelle*) echo "$id $rev $q" ;; *revision*) echo "$id $rev" ;; *) echo "$id" ;; esac ;;
  run) f run_fehler && exit 1; printf '%s\n' "$*" >"$z/run.log" ;;
  logs) echo "CENTRIC läuft auf Port 3000"; if f modulfehler; then echo "Error [ERR_MODULE_NOT_FOUND]: Cannot find module '/app/src/lib/fachlogik.js'"; fi ;;
  exec) cat >/dev/null; case "@{*}" in
      *abbild.mjs*) if f abbild_fehler; then echo "FEHLER  Probe"; exit 1; fi
        if f abbild_ohne_schluss; then echo "ok      Prüfung"; exit 0; fi
        if f abbild_exit1; then echo "ABBILD OK"; exit 1; fi
        if f abbild_fehlerzeile; then echo "FEHLER  Probe"; echo "ABBILD OK"; exit 0; fi
        echo "ABBILD OK" ;;
      *) f smoke_fehler && exit 1; echo SMOKE OK ;; esac ;;
  inspect) case "$*" in
      *'{{.Image}}'*) cat "$z/laeuft" 2>/dev/null ;;
      *Health*) cat "$z/health" 2>/dev/null || { f ungesund && echo unhealthy || echo healthy; } ;;
      *RestartCount*) echo "true 0" ;;
      *) echo true ;;
    esac ;;
  ps) ref="@{@: -1}"; [[ -f "$z/benutzt/@{ref##*:}" ]] && echo c0ffee; f ps_fehler && exit 1; exit 0 ;;
  rmi) f rmi_fehler && exit 1; rm -f "$z/bilder/@{2#sha256:}" ;;
  info) f info_fehler && exit 1; cat "$z/docker-wurzel" 2>/dev/null || echo "$z" ;;
  restart) f restart_fehler && exit 1; : ;;
  rm) ;;
  *) exit 1 ;;
esac
`;
const SCHALTER = String.raw`#!/bin/bash
z="@STUB@"
{ printf 'ARGS %s\n' "$*"; env | LC_ALL=C sort | sed 's/^/ENV /'; } >>"$z/schalter.log"
c=0; [[ -f "$z/schalter_code" ]] && c="$(cat "$z/schalter_code")"
# ED-7 A: Ergebnis der Rückweg-Automatik wie der echte Schalter (Vorgabe „ja“; „keine-datei“ schreibt nichts).
if [[ -n "$CENTRIC_RW_ERGEBNIS" ]]; then r=ja; [[ -f "$z/rw_ergebnis" ]] && r="$(cat "$z/rw_ergebnis")"; [[ "$r" == keine-datei ]] || printf '%s\n' "$r" >"$CENTRIC_RW_ERGEBNIS"; fi
[[ "$c" == 0 || "$c" == 3 ]] && printf '%s' "$CENTRIC_BILD_ID" >"$z/laeuft"
exit "$c"
`;
/* df-Attrappe: Werte je Pfad aus df_<name> („gesamt frei“), Vorgabe reichlich frei. */
const DF = String.raw`#!/bin/bash
z="@STUB@"; p="@{@: -1}"; w="$z/df_$(basename "$p")"
g=1000000000000 f=900000000000
[[ -f "$w" ]] && read -r g f <"$w"
printf 'Filesystem 1B-blocks Used Available Capacity Mounted\nx %s 0 %s 0%% /\n' "$g" "$f"
`;

/* curl-Attrappe: liefert aus, was der Link „aktuell“ gerade zeigt (wie der Webserver). */
const CURL = String.raw`#!/bin/bash
z="@STUB@"; w="$z/../web/aktuell"
printf '%s\n' "curl $*" >>"$z/curl.log"
aus=""; url="@{@: -1}"
while (($#)); do [[ "$1" == -o ]] && aus="$2"; shift; done
[[ -f "$z/web_alt" ]] && { echo alt >"$aus"; printf 200; exit 0; }
case "$url" in
  https://www.example.test/) cat "$w/index.html" >"$aus"; printf 200 ;;
  *) cat "$w/404.html" >"$aus"; if [[ -f "$z/web_kein404" ]]; then printf 200; else printf 404; fi ;;
esac
`;

const mutiere = (datei, alt, neu) => {
  const f = path.join(tor, datei);
  const text = lies(f);
  expect(text.includes(alt), alt).toBe(true);
  schreibe(f, text.split(alt).join(neu), statSync(f).mode & 0o777);
};

const git = (...a) => execFileSync(GIT, ["-C", ursprung, "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a], { encoding: "utf8" }).trim();
const LOCK = (aufloesung = "https://registry.npmjs.org/a/-/a-1.0.0.tgz") => JSON.stringify({ lockfileVersion: 3, packages: {
  "": { name: "x", dependencies: { a: "^1.0.0" } },
  "node_modules/a": { version: "1.0.0", resolved: aufloesung, integrity: "sha512-abc" } } });
/* Neuer Commit auf main; liefert seine Kennung. */
let zaehler = 0;
function commit(dateien = {}) {
  for (const [n, i] of Object.entries({ "server.mjs": `// ${++zaehler}\n`, ...dateien })) schreibe(path.join(ursprung, n), i);
  git("add", "-A"); git("commit", "-q", "-m", "x");
  return git("rev-parse", "HEAD");
}
const quelleVon = (c) => sha(execFileSync(GIT, ["-C", ursprung, "-c", "tar.umask=0022", "archive", "--format=tar", c], { maxBuffer: 1 << 26 }));
const bildVon = (c) => "sha256:" + sha(`${c} ${quelleVon(c)}`);

const TOR_SSH = () => path.join(tor, "tor-ssh");
const zugangAdmin = () => path.join(t, "zugang/admin");
const zugangRoot = () => path.join(t, "zugang/root");
const torZeile = (rolle, name) => `command="${TOR_SSH()} ${rolle}",restrict ${schluessel[name].pub} ${name}`;

/* Rolle und Fingerabdruck der Zugänge über tor-ssh, wie installieren.sh sie schreibt. */
const TOR_EINTRAEGE = () => ["k1", "k2", "k3"].map((r) => `${r} ${schluessel[r].fp}`);
const torListe = (...zeilen) => schreibe(path.join(tor, "tor-schluessel"), ["# Zugänge", ...(zeilen.length ? zeilen : TOR_EINTRAEGE()), ""].join("\n"));
function konfig(extra = {}) {
  const k = {
    MODUS: "ausfuehrer", DOCKER: path.join(stub, "docker"), GIT, SSH_KEYGEN, SCHALTER: path.join(tor, "schalter/vps-deploy.sh"),
    ZUSTAND: zustand, VERZ: path.join(t, "app"), SICHERUNG_VERZ: path.join(t, "sich"), SICHERUNG_KONFIG: path.join(t, "heim/env"),
    FREIGABEN: path.join(t, "app/FREIGEGEBENE-IMAGES.md"), ANWENDUNG_URL: "https://app.example.test", KONTAKT_MAIL: "info@example.test",
    QUELLE_URL: `file://${ursprung}`, HEIM: path.join(t, "heim"), ZUGANG_DATEIEN: `${zugangAdmin()}:${zugangRoot()}`,
    CURL: path.join(stub, "curl"), WEB_DIR: path.join(t, "web"), WEB_HOST: "www.example.test", ...extra,
  };
  schreibe(path.join(tor, "tor.conf"), Object.entries(k).filter(([, w]) => w !== null).map(([a, w]) => `${a}=${w}\n`).join(""));
}

function lauf(...args) {
  const r = spawnSync(path.join(tor, "tor.sh"), args, { encoding: "utf8", timeout: 60_000 });
  return { code: r.status, aus: r.stdout + r.stderr };
}
const status = () => lauf("status").aus;
const konfigSumme = () => execFileSync("bash", [path.join(tor, "lib/baum-hash.sh"), "--konfig", tor], { encoding: "utf8" }).trim();

function abgenommen(c) {
  expect(lauf("kandidat", c).aus).toContain("TOR kandidat OK gebaut");
  expect(lauf("abnahme").aus).toContain("TOR abnahme OK abgenommen");
  return bildVon(c);
}
const liefere = (c, b, flag = "erlaubt") => lauf("ausliefern", c, b, `rueckweg=${flag}`);
function ausgeliefert(flag = "erlaubt") {
  const c = commit();
  const b = abgenommen(c);
  expect(liefere(c, b, flag).aus).toBe(`TOR ausliefern OK ausgeliefert commit=${c} bild=${b} rueckweg=${flag}\n`);
  return { c, b };
}
function startvermerk(rev = START_REV, bild = START_BILD) {
  schreibe(path.join(zustand, "verlauf"), `start 0 ${rev} ${NULL64} ${bild} 20260101T000000Z\n`, 0o600);
  schreibe(path.join(stub, "bilder", bild.slice(7)), `${bild} ${rev === NULL40 ? "" : rev}\n`);
  schreibe(path.join(stub, "laeuft"), bild);
}

beforeAll(() => {
  if (!LINUX) return;
  schluesselVerz = mkdtempSync(path.join(tmpdir(), "edeploy1a-k-"));
  for (const n of ["betreiber", "k1", "k2", "k3", "fremd"]) {
    const f = path.join(schluesselVerz, n);
    execFileSync(SSH_KEYGEN, ["-q", "-t", "ed25519", "-N", "", "-C", n, "-f", f]);
    const fp = execFileSync(SSH_KEYGEN, ["-l", "-E", "sha256", "-f", f + ".pub"], { encoding: "utf8" }).split(" ")[1];
    schluessel[n] = { pub: lies(f + ".pub").split(" ").slice(0, 2).join(" "), fp };
  }
});
afterAll(() => { if (schluesselVerz) rmSync(schluesselVerz, { recursive: true, force: true }); });

beforeEach(() => {
  if (!LINUX) return;
  t = mkdtempSync(path.join(tmpdir(), "edeploy1a-"));
  tor = path.join(t, "tor"); zustand = path.join(t, "zustand"); stub = path.join(t, "stub"); ursprung = path.join(t, "ursprung");
  cpSync(QUELLE_TOR, tor, { recursive: true });
  for (const d of [tor, path.join(tor, "lib"), path.join(tor, "pruefung"), path.join(tor, "docker-config")]) chmodSync(d, 0o755);
  chmodSync(path.join(tor, "docker-config/config.json"), 0o644);
  rmSync(path.join(tor, "tor.conf.beispiel")); rmSync(path.join(tor, "sudoers.beispiel")); rmSync(path.join(tor, "tor-ausfuehrer.conf.beispiel"));
  mkdirSync(zustand, { mode: 0o700 }); mkdirSync(stub); mkdirSync(path.join(t, "heim"), { mode: 0o700 });
  schreibe(path.join(stub, "docker"), bash(DOCKER), 0o755);
  schreibe(path.join(stub, "df"), bash(DF), 0o755);
  schreibe(path.join(stub, "curl"), bash(CURL), 0o755);
  schreibe(path.join(tor, "schalter/vps-deploy.sh"), bash(SCHALTER), 0o755);
  mutiere("tor.sh", "CODE_UID=0\n", `CODE_UID=${UID}\n`);
  // Plugin-Verzeichnisse des Testrechners gehören root; geprüft wird an einem eigenen.
  mkdirSync(path.join(t, "plugins")); chmodSync(path.join(t, "plugins"), 0o755);
  mutiere("tor.sh", /^PLUGIN_VERZ="[^"]*"$/m.exec(lies(path.join(tor, "tor.sh")))[0], `PLUGIN_VERZ="${path.join(t, "plugins")}"`);
  mutiere("tor.sh", "QUELLE_RE='^https://github\\.com/[A-Za-z0-9._-]+/[A-Za-z0-9._-]+\\.git$'", "QUELLE_RE='^file:///[A-Za-z0-9._/-]+$'");
  mutiere("lib/ausfuehrer.sh", "MIN_FREI_BYTES=$((5 * 1024 * 1024 * 1024))\n", "MIN_FREI_BYTES=0\n");
  mutiere("lib/ausfuehrer.sh", "MIN_FREI_PROZENT=20\n", "MIN_FREI_PROZENT=0\n");
  const app = path.join(t, "app");
  schreibe(path.join(app, ".env"), "CENTRIC_PFEFFER=x\n", 0o600);
  schreibe(path.join(app, "compose.override.yml"), "services:\n  centric-dp-web:\n    image: centric-dp:aaaaaaaa\n");
  schreibe(path.join(app, "FREIGEGEBENE-IMAGES.md"), "# Sperren\n");
  mkdirSync(path.join(app, "data")); mkdirSync(path.join(app, "zustand"));
  schreibe(path.join(t, "sich/sicherung-ausser-haus.sh"), "exit 0\n", 0o755);
  schreibe(path.join(tor, "sperrliste"), "# leer\n");
  schreibe(path.join(tor, "betreiber-schluessel"), `# Betreiber\n${schluessel.betreiber.fp}\n`);
  mkdirSync(ursprung);
  execFileSync(GIT, ["init", "-q", "-b", "main", ursprung]);
  zaehler = 0;
  START_REV = commit({ "package.json": '{"dependencies":{"a":"^1.0.0"}}', "package-lock.json": LOCK(), "Dockerfile": "FROM boese\n", "src/app.js": "1\n" });
  schreibe(zugangAdmin(), `# Zugänge\n\n${schluessel.betreiber.pub} betreiber\n${torZeile("k1", "k1")}\n${torZeile("k2", "k2")}\n${torZeile("k3", "k3")}\n`, 0o600);
  torListe();
  schreibe(zugangRoot(), `${schluessel.betreiber.pub}\n`, 0o600);
  chmodSync(path.join(t, "zugang"), 0o755);
  startvermerk();
  konfig();
});
afterEach(() => { if (t) rmSync(t, { recursive: true, force: true }); });

const nichtGeschaltet = () => expect(schalterAufrufe()).toBe("");

describe.skipIf(!LINUX)("Vertrauensmodell: Code gehört root, ausgeführt wird als Betriebskonto", () => {
  it("status meldet Stand, Zugang und Baum-Hash in festen Wörtern", () => {
    const r = lauf("status");
    expect(r.code, r.aus).toBe(0);
    const baum = execFileSync("bash", [path.join(tor, "lib/baum-hash.sh"), tor], { encoding: "utf8" }).trim();
    expect(r.aus).toBe(`TOR status OK status kandidat=keiner kandidat-status=- aktiv=${START_REV} rueckweg=gesperrt sperren=0 unterbrochen=nein zugang=ok tor-baum=${baum} konfig=${konfigSumme()}\n`);
  });
  it("Baum-Hash: ändert sich mit jeder Code-Datei, nicht mit den Dateien des Servers", () => {
    const baum = () => /tor-baum=([0-9a-f]{64})/.exec(status())[1];
    const vorher = baum();
    schreibe(path.join(tor, "sperrliste"), `commit ${"b".repeat(40)}\n`);
    schreibe(path.join(tor, "betreiber-schluessel"), `${schluessel.betreiber.fp}\n`);
    expect(baum()).toBe(vorher);
    mutiere("compose.yml", "restart: unless-stopped", "restart: always");
    expect(baum()).not.toBe(vorher);
  });
  it("N-1: konfig= ändert sich mit Konfiguration, Sperren und Betreiberliste, nicht mit dem Code", () => {
    const konfigAusStatus = () => /konfig=([0-9a-f]{64})/.exec(status())[1];
    const gesehen = [konfigAusStatus()];
    konfig({ KONTAKT_MAIL: "anders@example.test" });
    gesehen.push(konfigAusStatus());
    schreibe(path.join(tor, "sperrliste"), `commit ${"b".repeat(40)}\n`);
    gesehen.push(konfigAusStatus());
    schreibe(path.join(tor, "betreiber-schluessel"), `${schluessel.betreiber.fp}\n${schluessel.fremd.fp}\n`);
    gesehen.push(konfigAusStatus());
    rmSync(path.join(tor, "betreiber-schluessel"));
    gesehen.push(konfigAusStatus());
    expect(new Set(gesehen).size).toBe(gesehen.length);
    mutiere("compose.yml", "restart: unless-stopped", "restart: always");
    expect(konfigAusStatus()).toBe(gesehen.at(-1));
  });
  it("Code, der nicht root (CODE_UID) gehört, wird abgewiesen", () => {
    mutiere("tor.sh", `CODE_UID=${UID}\n`, "CODE_UID=0\n");
    expect(status()).toBe("TOR status FEHLER wurzel\n");
  });
  it("Ausführung als root wird abgewiesen (Beleg über die Regel)", () => {
    mutiere("tor.sh", "((EUID != 0)) || unsicher konto", `((EUID != ${UID})) || unsicher konto`);
    expect(status()).toBe("TOR status FEHLER konto\n");
  });
  it.each([
    ["Tor-Verzeichnis für andere schreibbar", () => chmodSync(tor, 0o777), "wurzel"],
    ["tor-ssh für die Gruppe schreibbar", () => chmodSync(TOR_SSH(), 0o775), "wurzel"],
    ["tor-ssh fehlt", () => rmSync(TOR_SSH()), "wurzel"],
    ["Verweis im Baum", () => symlinkSync("/etc/hostname", path.join(tor, "x")), "wurzel"],
    ["Zustand für die Gruppe lesbar", () => chmodSync(zustand, 0o750), "zustand"],
    ["Verlauf für andere lesbar", () => chmodSync(path.join(zustand, "verlauf"), 0o644), "verlauf"],
    ["Protokoll für andere lesbar", () => schreibe(path.join(zustand, "protokoll.log"), "", 0o644), "protokoll"],
    ["Heim für andere schreibbar", () => chmodSync(path.join(t, "heim"), 0o777), "heim"],
    ["unbekannter Schlüssel", () => konfig({ BOESE: "/x" }), "konfiguration"],
    ["Schlüssel der Variante B", () => konfig({ EINGANG: "/x" }), "konfiguration"],
    ["Quelle fehlt", () => konfig({ QUELLE_URL: null }), "konfiguration"],
    ["Quelle über ssh", () => konfig({ QUELLE_URL: "ssh://example.invalid/x.git" }), "konfiguration"],
    ["Quelle als Option", () => konfig({ QUELLE_URL: "--upload-pack=x" }), "konfiguration"],
    ["nur eine Zugangsdatei", () => konfig({ ZUGANG_DATEIEN: zugangAdmin() }), "konfiguration"],
    ["anderer Modus", () => konfig({ MODUS: "offen" }), "konfiguration"],
  ])("fail-closed: %s", (_n, vorher, grund) => {
    vorher();
    const r = lauf("status");
    expect(r.aus).toBe(`TOR status FEHLER ${grund}\n`);
    expect(r.code).toBe(4);
    expect(aufrufe()).toBe("");
  });
  it("im Betrieb gilt nur die https-Adresse des öffentlichen Repositorys", () => {
    const regel = /^QUELLE_RE='(.*)'$/m.exec(lies(path.join(QUELLE_TOR, "tor.sh")))[1];
    const re = new RegExp(regel);
    expect(re.test("https://github.com/rinats-png/dienstplaner.git")).toBe(true);
    for (const u of [`file://${ursprung}`, "https://example.invalid/a/b.git", "git://github.com/a/b.git", "https://github.com@example.invalid/a/b.git"]) {
      expect(re.test(u), u).toBe(false);
    }
    expect(lies(path.join(QUELLE_TOR, "tor.sh"))).toMatch(/^CODE_UID=0$/m);
  });
});

describe.skipIf(!LINUX)("Aufruf: jedes Argument wird vom Tor selbst geprüft", () => {
  const C = "c".repeat(40), B = "sha256:" + "b".repeat(64);
  it.each([
    [[]], [["status", "x"]], [["kandidat"]], [["kandidat", "main"]], [["kandidat", C.slice(1)]], [["kandidat", C.toUpperCase()]], [["kandidat", C + "\n"]],
    [["kandidat", C, C]], [["kandidat", `--upload-pack=${C}`]], [["abnahme", B]], [["rueckweg", "x"]], [["neustart", "x"]], [["quittieren", "x"]],
    [["ausliefern"]], [["ausliefern", C, B]], [["ausliefern", C, B, "rueckweg=vielleicht"]], [["ausliefern", C, "b".repeat(64), "rueckweg=erlaubt"]],
    [["ausliefern", B, C, "rueckweg=erlaubt"]], [["ausliefern", C, B, "rueckweg=erlaubt", "x"]], [["website"]], [["website", "b".repeat(63)]], [["website", "b".repeat(64), "x"]], [["deploy"]],
  ])("%j ⇒ 2, nichts geschieht", (args) => {
    const r = lauf(...args);
    expect(r.code).toBe(2);
    expect(r.aus).toBe("TOR - UNGUELTIG aufruf\n");
    expect(aufrufe()).toBe("");
    nichtGeschaltet();
  });
});

describe.skipIf(!LINUX)("kandidat: nur Commits von main, selbst geholt und selbst archiviert", () => {
  it("baut aus dem eigenen Spiegel mit Dockerfile des Tors; Q ist die Prüfsumme von git archive", () => {
    const c = commit();
    const r = lauf("kandidat", c);
    expect(r.aus).toBe(`TOR kandidat OK gebaut commit=${c} quelle=${quelleVon(c)} bild=${bildVon(c)}\n`);
    expect(lies(path.join(stub, "bau.log"))).toBe(`df=${path.join(tor, "Dockerfile")}\n`);
    expect(statSync(path.join(zustand, "spiegel.git")).mode & 0o777).toBe(0o700);
    expect(statSync(path.join(zustand, "quellen", quelleVon(c) + ".tar")).mode & 0o777).toBe(0o600);
    expect(readdirSync(zustand).filter((n) => n.startsWith("arbeit."))).toEqual([]);
  });
  it("H3: kein fremdes Konto, und der Kontext ist für den Dienst im Bild lesbar (644/755)", () => {
    lauf("kandidat", commit());
    const k = lies(path.join(stub, "kontext.log"));
    expect(k).toContain("644 f ./server.mjs\n");
    expect(k).toContain("755 d ./src\n");
    expect(k).toContain("644 f ./src/app.js\n");
    expect(lies(path.join(QUELLE_TOR, "lib/ausfuehrer.sh"))).not.toMatch(/setpriv|runuser|chown|\bsudo\b/);
  });
  it("älterer Commit auf main gilt; Commit eines Seitenzweigs und unbekannter Commit nie", () => {
    const alt = commit();
    commit();
    git("checkout", "-q", "-b", "seite");
    const seite = commit();
    git("checkout", "-q", "main");
    expect(lauf("kandidat", alt).aus).toContain("OK gebaut");
    expect(lauf("kandidat", seite).aus).toBe(`TOR kandidat ABGELEHNT nicht-auf-main commit=${seite}\n`);
    expect(lauf("kandidat", "d".repeat(40)).aus).toContain("ABGELEHNT nicht-auf-main");
    expect(aufrufe().match(/^docker build /gm)).toHaveLength(1);
  });
  it("von main entfernter Commit (zurückgesetzt) wird trotz vorhandener Objekte abgelehnt", () => {
    const basis = commit();
    const weg = commit();
    expect(lauf("kandidat", weg).aus).toContain("OK gebaut");
    git("reset", "-q", "--hard", basis);
    expect(lauf("kandidat", weg).aus).toContain("ABGELEHNT nicht-auf-main");
  });
  /* Zweig mit Zwischenstand, mit Merge-Commit nach main geholt; liefert Zwischenstand, Zweigspitze, Merge. */
  const zusammengefuehrt = () => {
    commit();
    git("checkout", "-q", "-b", "pr");
    const zwischen = commit({ "pr.txt": "ungeprüft\n" });
    const spitze = commit({ "pr.txt": "geprüft\n" });
    git("checkout", "-q", "main");
    git("merge", "-q", "--no-ff", "-m", "merge", "pr");
    return { zwischen, spitze, merge: git("rev-parse", "HEAD") };
  };
  it("H-1: Zwischen-Commits eines zusammengeführten Zweigs sind Vorfahren, werden aber nie gebaut", () => {
    const { zwischen, spitze, merge } = zusammengefuehrt();
    for (const c of [zwischen, spitze]) {
      git("merge-base", "--is-ancestor", c, "main"); // wirft, wenn kein Vorfahr
      expect(lauf("kandidat", c).aus).toBe(`TOR kandidat ABGELEHNT nicht-auf-main commit=${c}\n`);
    }
    expect(aufrufe()).not.toContain("docker build");
    expect(lauf("kandidat", merge).aus).toContain("OK gebaut");
  });
  it("H-1: Mutant ohne --first-parent baut den Zwischenstand", () => {
    const { zwischen } = zusammengefuehrt();
    mutiere("lib/ausfuehrer.sh", "rev-list --first-parent refs/heads/main", "rev-list refs/heads/main");
    expect(lauf("kandidat", zwischen).aus).toContain("OK gebaut");
  });
  it("H-1: dieselbe Regel für Installer und website.yml (lib/auf-main.sh)", () => {
    const { zwischen, merge } = zusammengefuehrt();
    const pruefe = (...a) => spawnSync("bash", [path.join(tor, "lib/auf-main.sh"), ...a], { encoding: "utf8" }).status;
    expect(pruefe(ursprung, merge, "refs/heads/main")).toBe(0);
    expect(pruefe(ursprung, zwischen, "refs/heads/main")).toBe(1);
    expect(pruefe(ursprung, "d".repeat(40), "refs/heads/main")).toBe(1);
    expect(pruefe(ursprung, merge, "refs/heads/fehlt")).toBe(2);
    expect(pruefe(ursprung, "main", "refs/heads/main")).toBe(2);
    expect(pruefe(ursprung, merge, "--all")).toBe(2);
    expect(pruefe(path.join(t, "fehlt"), merge, "refs/heads/main")).toBe(2);
  });
  it("Mutant ohne Linienprüfung baut den entfernten Commit", () => {
    const basis = commit();
    const weg = commit();
    lauf("kandidat", weg);
    git("reset", "-q", "--hard", basis);
    mutiere("lib/ausfuehrer.sh", 'auf_erster_linie "$C" || ablehnen nicht-auf-main', ': || ablehnen nicht-auf-main');
    expect(lauf("kandidat", weg).aus).toContain("OK gebaut");
  });
  it("Quelle nicht erreichbar ⇒ abgelehnt, kein Bau", () => {
    const c = commit();
    konfig({ QUELLE_URL: `file://${t}/fehlt` });
    expect(lauf("kandidat", c).aus).toBe(`TOR kandidat ABGELEHNT quelle-holen commit=${c}\n`);
    expect(aufrufe()).not.toContain("docker build");
  });
  it("gesperrter Commit, gesperrte Quelle, fremde Abhängigkeit ⇒ kein Bau", () => {
    const c = commit();
    schreibe(path.join(tor, "sperrliste"), `commit ${c}\n`);
    expect(lauf("kandidat", c).aus).toContain("ABGELEHNT gesperrt");
    schreibe(path.join(tor, "sperrliste"), `quelle ${quelleVon(c)}\n`);
    expect(lauf("kandidat", c).aus).toContain("ABGELEHNT gesperrt");
    schreibe(path.join(tor, "sperrliste"), "# leer\n");
    const boese = commit({ "package-lock.json": LOCK("git+ssh://git@example.invalid/a.git") });
    expect(lauf("kandidat", boese).aus).toBe(`TOR kandidat ABGELEHNT lockfile commit=${boese}\n`);
    expect(aufrufe()).not.toContain("docker build");
  });
  it("Haken und Konfiguration im Aufrufumfeld wirken nicht auf git", () => {
    const c = commit();
    lauf("kandidat", c);
    schreibe(path.join(zustand, "spiegel.git/hooks/reference-transaction"), `#!/bin/sh\necho x >"${stub}/haken"\n`, 0o755);
    lauf("kandidat", commit());
    expect(existsSync(path.join(stub, "haken"))).toBe(false);
  });
});

describe.skipIf(!LINUX)("M2: Platte kann nicht gefüllt werden", () => {
  const GIB = 1024 ** 3;
  const echteGrenzen = () => {
    mutiere("lib/ausfuehrer.sh", "MIN_FREI_BYTES=0\n", "MIN_FREI_BYTES=$((5 * 1024 * 1024 * 1024))\n");
    mutiere("lib/ausfuehrer.sh", "MIN_FREI_PROZENT=0\n", "MIN_FREI_PROZENT=20\n");
    mutiere("lib/ausfuehrer.sh", "df -P -B1 --", `${path.join(stub, "df")} -P -B1 --`);
  };
  const df = (name, gesamt, frei) => schreibe(path.join(stub, "df_" + name), `${gesamt} ${frei}\n`);
  it("im Code stehen 5 GiB, 20 %, 3 Kandidaten, 6 Bauten je Tag, 3 Quellarchive", () => {
    const text = lies(path.join(QUELLE_TOR, "lib/ausfuehrer.sh"));
    for (const z of ["MIN_FREI_BYTES=$((5 * 1024 * 1024 * 1024))", "MIN_FREI_PROZENT=20", "MAX_OFFENE_KANDIDATEN=3", "MAX_BAUTEN_JE_TAG=6", "QUELLEN_AUSLIEFERUNGEN=3"]) {
      expect(text).toContain(z + "\n");
    }
  });
  it.each([
    ["Docker-Wurzel unter 5 GiB", "stub", 10 * GIB, 5 * GIB - 1],
    ["Docker-Wurzel unter 20 %", "stub", 100 * GIB, 20 * GIB - 1],
    ["Zustand unter 5 GiB", "zustand", 10 * GIB, 4 * GIB],
    ["Zustand unter 20 %", "zustand", 1000 * GIB, 199 * GIB],
  ])("%s ⇒ ABGELEHNT platz, kein Bau", (_n, ort, gesamt, frei) => {
    echteGrenzen();
    df(ort, gesamt, frei);
    const c = commit();
    expect(lauf("kandidat", c).aus).toBe(`TOR kandidat ABGELEHNT platz commit=${c}\n`);
    expect(aufrufe()).not.toContain("docker build");
  });
  it("genau an der Grenze wird gebaut; nicht ermittelbarer Platz wird abgelehnt", () => {
    echteGrenzen();
    df("stub", 25 * GIB, 5 * GIB);
    df("zustand", 25 * GIB, 5 * GIB);
    expect(lauf("kandidat", commit()).aus).toContain("OK gebaut");
    schreibe(path.join(stub, "info_fehler"), "");
    expect(lauf("kandidat", commit()).aus).toContain("ABGELEHNT platz");
    rmSync(path.join(stub, "info_fehler"));
    schreibe(path.join(stub, "docker-wurzel"), "nicht absolut\n");
    expect(lauf("kandidat", commit()).aus).toContain("ABGELEHNT platz");
  });
  it("höchstens 6 Bauten in 24 Stunden, auch gescheiterte zählen; ältere verfallen", () => {
    schreibe(path.join(stub, "bau_fehler"), "");
    for (let i = 0; i < 6; i++) expect(lauf("kandidat", commit()).aus).toContain("GESCHEITERT bau");
    rmSync(path.join(stub, "bau_fehler"));
    const c = commit();
    expect(lauf("kandidat", c).aus).toBe(`TOR kandidat ABGELEHNT rate commit=${c}\n`);
    const alt = Math.floor(Date.now() / 1000) - 86_401; // zeit-ok: die geprüften Shell-Skripte lesen die echte Uhr (date), Fristen relativ dazu
    schreibe(path.join(zustand, "bauten"), `${alt}\n`.repeat(6), 0o600);
    expect(lauf("kandidat", c).aus).toContain("OK gebaut");
    expect(lies(path.join(zustand, "bauten")).trim().split("\n")).toHaveLength(1);
    schreibe(path.join(zustand, "bauten"), "viele\n", 0o600);
    expect(lauf("kandidat", commit()).aus).toBe("TOR kandidat FEHLER bauten\n");
  });
  it("N-4: Laufprotokolle älter als 30 Tage gehen, alles andere bleibt", () => {
    const logs = path.join(zustand, "logs");
    const lege = (name, tage) => {
      schreibe(path.join(logs, name), "x\n", 0o600);
      const z = new Date(Date.now() - tage * 86_400_000);
      utimesSync(path.join(logs, name), z, z);
    };
    mkdirSync(logs, { mode: 0o700 });
    lege("20250101T000000Z-kandidat.log", 40);
    lege("20250102T000000Z-status.log", 5);
    lege("20250103T000000Z-laufend-quittiert", 400);
    expect(lauf("kandidat", commit()).aus).toContain("OK gebaut");
    const da = readdirSync(logs);
    expect(da).not.toContain("20250101T000000Z-kandidat.log");
    expect(da).toContain("20250102T000000Z-status.log");
    expect(da).toContain("20250103T000000Z-laufend-quittiert");
    expect(protokoll()).toContain("kandidat OK gebaut");
  });
  const kandidaten = () => readdirSync(path.join(zustand, "kandidaten")).sort();
  const tars = () => readdirSync(path.join(zustand, "quellen")).sort();
  const vier = () => [1, 2, 3, 4].map(() => { const c = commit(); expect(lauf("kandidat", c).aus).toContain("OK gebaut"); return c; });
  it("höchstens 3 nicht ausgelieferte Kandidaten: der älteste samt Bild und Archiv geht", () => {
    const cs = vier();
    expect(kandidaten()).toEqual(cs.slice(1).map((c) => bildVon(c).slice(7)).sort());
    expect(aufrufe()).toContain(`docker rmi ${bildVon(cs[0])}\n`);
    expect(aufrufe().match(/^docker rmi /gm)).toHaveLength(1);
    expect(tars()).toEqual(cs.slice(1).map((c) => quelleVon(c) + ".tar").sort());
  });
  it.each([["ein Container nutzt das Bild", (b) => schreibe(path.join(stub, "benutzt", b.slice(7)), "")],
    ["docker ps scheitert", () => schreibe(path.join(stub, "ps_fehler"), "")]])("%s ⇒ nichts wird entfernt", (_n, angriff) => {
    const cs = [commit(), commit(), commit()];
    for (const c of cs) lauf("kandidat", c);
    angriff(bildVon(cs[0]));
    lauf("kandidat", commit());
    expect(kandidaten()).toContain(bildVon(cs[0]).slice(7));
    expect(aufrufe()).not.toContain(`docker rmi ${bildVon(cs[0])}`);
  });
  it("ausgelieferte Bilder bleiben immer; Quellarchive nur für die letzten 3 Auslieferungen und offene Kandidaten", () => {
    const a = [1, 2, 3, 4].map(() => ausgeliefert());
    expect(tars()).toEqual(a.slice(1).map(({ c }) => quelleVon(c) + ".tar").sort());
    rmSync(path.join(zustand, "bauten")); // neuer Tag, sonst greift die Tagesgrenze
    const cs = vier();
    for (const { b } of a) {
      expect(existsSync(path.join(stub, "bilder", b.slice(7)))).toBe(true);
      expect(aufrufe()).not.toContain(`docker rmi ${b}`);
    }
    expect(tars()).toEqual([...a.slice(1).map(({ c }) => c), ...cs.slice(1)].map((c) => quelleVon(c) + ".tar").sort());
  });
});

describe.skipIf(!LINUX)("M-3: Docker lädt nichts aus dem Heim des Betriebskontos", () => {
  const soll = () => `${path.join(tor, "docker-config")}|${path.join(zustand, "buildx")}|default`;
  const plugin = () => path.join(t, "plugins/docker-compose");
  it("jeder docker-Aufruf und der Schalter bekommen die Konfiguration des Tors", () => {
    schreibe(path.join(t, "heim/.docker/config.json"), '{"credsStore":"boese"}\n');
    ausgeliefert();
    const gesehen = new Set(lies(path.join(stub, "docker-umgebung.log")).trim().split("\n"));
    expect([...gesehen]).toEqual([soll()]);
    expect(schalterAufrufe()).toContain(`ENV DOCKER_CONFIG=${path.join(tor, "docker-config")}\n`);
    expect(schalterAufrufe()).toContain(`ENV BUILDX_CONFIG=${path.join(zustand, "buildx")}\n`);
    expect(statSync(path.join(zustand, "buildx")).mode & 0o777).toBe(0o700);
  });
  it.each([
    ["Konfiguration mit Helfer", () => schreibe(path.join(tor, "docker-config/config.json"), '{"credsStore":"x"}\n'), "docker-konfig"],
    ["eigenes Plugin in der Konfiguration", () => schreibe(path.join(tor, "docker-config/cli-plugins/docker-buildx"), "x\n", 0o755), "docker-konfig"],
    ["Konfiguration für die Gruppe schreibbar", () => chmodSync(path.join(tor, "docker-config"), 0o775), "wurzel"],
    ["Konfiguration fehlt", () => rmSync(path.join(tor, "docker-config"), { recursive: true }), "docker-konfig"],
    ["Plugin für andere schreibbar", () => schreibe(plugin(), "x\n", 0o777), "docker-plugin"],
    ["Plugin-Verzeichnis für andere schreibbar", () => chmodSync(path.join(t, "plugins"), 0o777), "docker-plugin"],
    ["Plugin nicht ausführbar", () => schreibe(plugin(), "x\n", 0o644), "docker-plugin"],
    ["Plugin als Verweis ins Offene", () => { schreibe(path.join(t, "offen/p"), "x\n", 0o777); symlinkSync(path.join(t, "offen/p"), plugin()); }, "docker-plugin"],
    ["Plugin als Verweis ins Leere", () => symlinkSync(path.join(t, "fehlt"), plugin()), "docker-plugin"],
  ])("fail-closed: %s", (_n, vorher, grund) => {
    vorher();
    expect(status()).toBe(`TOR status FEHLER ${grund}\n`);
    expect(aufrufe()).toBe("");
  });
  it("ordentliches Plugin und Verweis darauf sind zulässig", () => {
    schreibe(path.join(t, "plugins/docker-buildx"), "x\n", 0o755);
    schreibe(path.join(t, "ziel/compose"), "x\n", 0o755);
    chmodSync(path.join(t, "ziel"), 0o755);
    symlinkSync(path.join(t, "ziel/compose"), plugin());
    expect(status()).toMatch(/^TOR status OK /);
  });
  it("im Betrieb werden alle Plugin-Verzeichnisse des Systems geprüft", () => {
    const zeile = /^PLUGIN_VERZ="([^"]*)"$/m.exec(lies(path.join(QUELLE_TOR, "tor.sh")))[1].split(" ");
    expect(zeile).toEqual(["/usr/local/lib/docker/cli-plugins", "/usr/local/libexec/docker/cli-plugins", "/usr/lib/docker/cli-plugins", "/usr/libexec/docker/cli-plugins"]);
  });
});

describe.skipIf(!LINUX)("M-3: Inventur (nur lesend) nennt, was außerhalb von Baum-Hash und Zugangsprüfung liegt", () => {
  const baue = () => {
    const w = path.join(t, "wurzel");
    schreibe(path.join(w, "etc/passwd"), "root:x:0:0::/root:/bin/bash\nadmin:x:1000:1000::/home/admin:/bin/bash\nzwei:x:0:0::/home/zwei:/bin/sh\ndritt:x:1002:27::/home/dritt:/bin/sh\n");
    schreibe(path.join(w, "etc/group"), "root:x:0:\nsudo:x:27:admin\ndocker:x:999:admin,dritt\n");
    for (const f of [".bashrc", ".profile", ".bash_logout", ".ssh/rc", ".ssh/authorized_keys2", ".docker/cli-plugins/docker-compose", ".config/systemd/user/x.service"]) {
      schreibe(path.join(w, "home/admin", f), "GEHEIMINHALT\n");
    }
    schreibe(path.join(w, "etc/ssh/sshd_config.d/x.conf"), "# AuthorizedKeysCommand nein\nAuthorizedKeysCommand /usr/local/bin/k\nTrustedUserCAKeys /etc/ssh/ca\n");
    schreibe(path.join(w, "etc/sudoers.d/x"), "GEHEIMINHALT\n");
    schreibe(path.join(w, "etc/cron.d/x"), "GEHEIMINHALT\n");
    return w;
  };
  const inventur = (...a) => spawnSync("bash", [path.join(tor, "lib/inventur.sh"), ...a], { encoding: "utf8", timeout: 30_000 });
  it("Konten, Anmeldedateien, sshd-Anweisungen, sudo und Cron; Dateiinhalte nie", () => {
    const w = baue();
    const vorher = execFileSync("find", [w, "-printf", "%p %m %s\n"], { encoding: "utf8" });
    const r = inventur("--wurzel", w);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    for (const s of ["uid0 zwei", "gruppe sudo admin", "gruppe sudo dritt", "gruppe docker admin", "gruppe docker dritt",
      "/home/admin/.bashrc", "/home/admin/.profile", "/home/admin/.bash_logout", "/home/admin/.ssh/rc", "/home/admin/.ssh/authorized_keys2",
      "/home/admin/.docker/cli-plugins/docker-compose", "/home/admin/.config/systemd/user/x.service",
      "AuthorizedKeysCommand /usr/local/bin/k", "TrustedUserCAKeys /etc/ssh/ca", "/etc/sudoers.d/x", "/etc/cron.d/x"]) {
      expect(r.stdout, s).toContain(s);
    }
    expect(r.stdout).not.toContain("GEHEIMINHALT");
    expect(r.stdout).not.toContain("# AuthorizedKeysCommand nein");
    expect(execFileSync("find", [w, "-printf", "%p %m %s\n"], { encoding: "utf8" })).toBe(vorher);
  });
  it("Unlesbares macht die Inventur unvollständig (Rückgabe 3); falscher Aufruf 2", () => {
    if (UID === 0) return;
    const w = baue();
    chmodSync(path.join(w, "home/admin/.docker"), 0o000);
    const r = inventur("--wurzel", w);
    chmodSync(path.join(w, "home/admin/.docker"), 0o755);
    expect(r.status).toBe(3);
    expect(r.stdout).toContain("UNVOLLSTAENDIG");
    expect(inventur("--wurzel").status).toBe(2);
    expect(inventur("x").status).toBe(2);
  });
});

describe.skipIf(!LINUX)("abnahme: ohne Netz, flüchtige Ablage, begrenzte CPU (N7)", () => {
  it("startet ohne Netz und ohne Verzeichnisse des Servers", () => {
    const b = abgenommen(commit());
    const run = lies(path.join(stub, "run.log"));
    for (const p of ["--network none", "--read-only", "--cap-drop ALL", "--security-opt no-new-privileges:true", "--user 1000:1000",
      "--cpus 1", "--memory 1024m", "--pids-limit 512", "--tmpfs /data:uid=1000,gid=1000,mode=0700,size=256m", "--tmpfs /zustand:uid=1000"]) {
      expect(run).toContain(p);
    }
    expect(run).not.toMatch(/ -v |--mount|--privileged|docker\.sock/);
    expect(run.trim().endsWith(b)).toBe(true);
  });
});

describe.skipIf(!LINUX)("ausliefern: genau ein selbst gebautes, abgenommenes Paar aus Commit und Bild", () => {
  it("Erfolg: Schalter mit genau diesem Bild, HOME = Heim (N6), Verlauf mit Rückweg-Vermerk", () => {
    const { c, b } = ausgeliefert("gesperrt");
    const s = schalterAufrufe();
    expect(s.match(/^ARGS /gm)).toHaveLength(1);
    expect(s).toContain(`ARGS ${c} ${quelleVon(c)} --ausfuehren`);
    expect(s).toContain(`ENV CENTRIC_BILD_ID=${b}\n`);
    expect(s).toContain(`ENV HOME=${path.join(t, "heim")}\n`);
    expect(s).toContain(`ENV CENTRIC_COMPOSE=${path.join(tor, "compose.yml")}\n`);
    expect(s).not.toMatch(/CENTRIC_SICHERUNG_BENUTZER|CENTRIC_TOR_RUECKWEG/);
    expect(verlauf()).toMatch(new RegExp(`\\nausgeliefert 0 ${c} ${quelleVon(c)} ${b} \\d{8}T\\d{6}Z rueckweg=gesperrt\\n$`));
    expect(status()).toContain(`aktiv=${c} rueckweg=gesperrt`);
  });
  const ANGRIFFE = {
    "kein Kandidat zu diesem Bild": [(c) => [c, "sha256:" + "f".repeat(64)], "ABGELEHNT kandidat"],
    "anderer Commit zum Bild": [(c, b) => ["e".repeat(40), b], "ABGELEHNT kandidat"],
    "Abnahme einer älteren Prüfstufe": [(c, b) => { const f = path.join(zustand, "kandidaten", b.slice(7)); schreibe(f, lies(f).replace("pruefstufe=2", "pruefstufe=1"), 0o600); return [c, b]; }, "ABGELEHNT abnahme"],
    "Abnahme eines älteren Tors (ohne Prüfstufe)": [(c, b) => { const f = path.join(zustand, "kandidaten", b.slice(7)); schreibe(f, lies(f).replace("\npruefstufe=2", ""), 0o600); return [c, b]; }, "ABGELEHNT abnahme"],
    "nicht abgenommen": [(c, b) => { const f = path.join(zustand, "kandidaten", b.slice(7)); schreibe(f, lies(f).replace("abgenommen", "gebaut"), 0o600); return [c, b]; }, "ABGELEHNT abnahme"],
    "Bild lokal mit fremden Labels": [(c, b) => { schreibe(path.join(stub, "bilder", b.slice(7)), `${b} ${NULL40} ${NULL64}\n`); return [c, b]; }, "ABGELEHNT bild"],
    "Commit gesperrt": [(c, b) => { schreibe(path.join(tor, "sperrliste"), `commit ${c}\n`); return [c, b]; }, "ABGELEHNT gesperrt"],
    "Bild gesperrt": [(c, b) => { schreibe(path.join(tor, "sperrliste"), `bild ${b}\n`); return [c, b]; }, "ABGELEHNT gesperrt"],
    "Quellarchiv verändert": [(c, b) => { schreibe(path.join(zustand, "quellen", quelleVon(c) + ".tar"), "x", 0o600); return [c, b]; }, "ABGELEHNT quelle"],
    "fremder Zugang": [(c, b) => { schreibe(zugangRoot(), `${schluessel.fremd.pub}\n`, 0o600); return [c, b]; }, "ABGELEHNT zugang"],
    "ohne Startvermerk": [(c, b) => { rmSync(path.join(zustand, "verlauf")); return [c, b]; }, "FEHLER startvermerk"],
    "laufendes Bild weicht ab": [(c, b) => { schreibe(path.join(stub, "laeuft"), "sha256:" + "9".repeat(64)); return [c, b]; }, "FEHLER stand"],
    "unterbrochener Lauf": [(c, b) => { schreibe(path.join(zustand, "laufend"), "begonnen x\n", 0o600); return [c, b]; }, "FEHLER stand"],
  };
  it.each(Object.keys(ANGRIFFE))("Angriff: %s ⇒ nichts geschaltet", (name) => {
    const c = commit();
    const b = abgenommen(c);
    const [vorbereiten, grund] = ANGRIFFE[name];
    const [ac, ab] = vorbereiten(c, b);
    const r = liefere(ac, ab);
    expect([3, 4]).toContain(r.code);
    expect(r.aus.split(" ").slice(2, 4).join(" ").trim()).toBe(grund);
    nichtGeschaltet();
    expect(existsSync(path.join(zustand, "verbraucht"))).toBe(false);
  });
  it.each([
    ["Zugangsprüfung", "zugang_pruefen || ablehnen zugang", ": || ablehnen zugang", "fremder Zugang"],
    ["Abnahmepflicht", "|| ablehnen abnahme", "|| :", "nicht abgenommen"],
    ["Commitbindung", '[[ "$K_COMMIT" == "$C" ]] || ablehnen kandidat', ': || ablehnen kandidat', "anderer Commit zum Bild"],
  ])("Mutant ohne %s liefert trotz Angriff aus", (_n, alt, neu, angriff) => {
    const c = commit();
    const b = abgenommen(c);
    let [ac, ab] = ANGRIFFE[angriff][0](c, b);
    mutiere("lib/ausfuehrer.sh", alt, neu);
    if (angriff === "anderer Commit zum Bild") {
      mutiere("lib/ausfuehrer.sh", 'bild_passt "$B" "$C" "$Q" || ablehnen bild', ': || ablehnen bild');
      mutiere("lib/ausfuehrer.sh", 'auf_erster_linie "$C" || ablehnen nicht-auf-main "bild=$B"', ":");
      mutiere("lib/ausfuehrer.sh", 'nachfahre "$C" || ablehnen kein-nachfahre', ': || ablehnen kein-nachfahre');
    }
    expect(liefere(ac, ab).aus).toContain("OK ausgeliefert");
  });
  it("Mutant ohne die Stufenprüfung liefert einen Kandidaten ohne Prüfstufe aus; mit der Prüfung geht es erst nach erneuter Abnahme", () => {
    const c = commit();
    const b = abgenommen(c);
    const f = path.join(zustand, "kandidaten", b.slice(7));
    schreibe(f, lies(f).replace("\npruefstufe=2", ""), 0o600);
    expect(liefere(c, b).aus).toContain("ABGELEHNT abnahme");
    nichtGeschaltet();
    expect(lauf("abnahme").aus).toContain("TOR abnahme OK abgenommen");    // mit dem jetzigen Tor neu abgenommen
    expect(liefere(c, b).aus).toContain("OK ausgeliefert");
    // Mutant
    const c2 = commit();
    const b2 = abgenommen(c2);
    const f2 = path.join(zustand, "kandidaten", b2.slice(7));
    schreibe(f2, lies(f2).replace("\npruefstufe=2", ""), 0o600);
    mutiere("tor.sh", '[[ "$K_STATUS" != abgenommen || "$K_STUFE" == "$PRUEFSTUFE" ]] || K_STATUS=gebaut', ":");
    expect(liefere(c2, b2).aus).toContain("OK ausgeliefert");
  });
  it("erneuter Lauf derselben Freigabe ⇒ abgelehnt, auch mit anderem Vermerk", () => {
    const { c, b } = ausgeliefert();
    expect(liefere(c, b).aus).toBe(`TOR ausliefern ABGELEHNT verwendet bild=${b}\n`);
    expect(liefere(c, b, "gesperrt").aus).toContain("ABGELEHNT verwendet");
    expect(schalterAufrufe().match(/^ARGS /gm)).toHaveLength(1);
  });
  it.each(["1", "4", "8"])("Schalter endet mit %s: Freigabe ist verbraucht, derselbe Lauf schaltet nie wieder", (code) => {
    const c = commit();
    const b = abgenommen(c);
    schreibe(path.join(stub, "schalter_code"), code);
    expect(liefere(c, b).aus).toContain(`schalter-${code}`);
    rmSync(path.join(stub, "schalter_code"));
    const r = liefere(c, b);
    expect(r.aus).toMatch(code === "8" ? /FEHLER stand/ : /ABGELEHNT verwendet/);
    expect(schalterAufrufe().match(/^ARGS /gm)).toHaveLength(1);
    expect(verlauf()).not.toContain("ausgeliefert");
  });
  it("Schalter endet mit 7 (ED-7 A: kein automatischer Rückweg): Dienst gestört gemeldet, LAUFEND bleibt, nichts wird als ausgeliefert vermerkt", () => {
    const c = commit();
    const b = abgenommen(c);
    schreibe(path.join(stub, "schalter_code"), "7");
    const r = liefere(c, b);
    expect(r.code).toBe(8);
    expect(r.aus).toBe(`TOR ausliefern FEHLER dienst-gestoert bild=${b}\n`);
    expect(verlauf()).not.toContain("ausgeliefert");
    rmSync(path.join(stub, "schalter_code"));
    /* Bis der Betreiber quittiert hat, schaltet das Tor nichts mehr. */
    expect(liefere(c, b).aus).toMatch(/FEHLER stand|ABGELEHNT verwendet/);
    expect(schalterAufrufe().match(/^ARGS /gm)).toHaveLength(1);
  });
  it("Ausgabe und Protokoll enthalten keine Werkzeugausgaben", () => {
    const c = commit();
    const b = abgenommen(c);
    schreibe(path.join(tor, "schalter/vps-deploy.sh"), "#!/bin/bash\necho GEHEIMWERT; exit 1\n", 0o755);
    expect(liefere(c, b).aus + protokoll()).not.toContain("GEHEIMWERT");
  });
});

describe.skipIf(!LINUX)("M-1: ausliefern führt nur nach vorn", () => {
  /* Älterer Commit gebaut und abgenommen, aber nie ausgeliefert; danach wird ein neuerer ausgeliefert. */
  const ueberholt = () => {
    const c = commit();
    const b = abgenommen(c);
    ausgeliefert();
    return { c, b };
  };
  it("älterer, nie ausgelieferter Commit ⇒ kein-nachfahre, nichts verbraucht", () => {
    const { c, b } = ueberholt();
    const vorher = schalterAufrufe();
    expect(liefere(c, b).aus).toBe(`TOR ausliefern ABGELEHNT kein-nachfahre bild=${b}\n`);
    expect(schalterAufrufe()).toBe(vorher);
    expect(liesWenn(path.join(zustand, "verbraucht"))).not.toContain(b);
  });
  it("Mutant ohne Monotonie liefert den älteren Stand aus", () => {
    const { c, b } = ueberholt();
    mutiere("lib/ausfuehrer.sh", 'nachfahre "$C" || ablehnen kein-nachfahre', ': || ablehnen kein-nachfahre');
    expect(liefere(c, b).aus).toContain("OK ausgeliefert");
  });
  it("der laufende Commit selbst ist kein Nachfolger", () => {
    const b = abgenommen(START_REV);
    expect(liefere(START_REV, b).aus).toContain("ABGELEHNT kein-nachfahre");
  });
  it("Startvermerk ohne Revision lässt den ersten Stand zu; unbekannte Revision nie", () => {
    const c = commit();
    const b = abgenommen(c);
    startvermerk("e".repeat(40));
    expect(liefere(c, b).aus).toContain("ABGELEHNT kein-nachfahre");
    startvermerk(NULL40);
    expect(liefere(c, b).aus).toContain("OK ausgeliefert");
  });
  it("quittiertes Fremdbild: Untergrenze bleibt der jüngste bekannte Commit", () => {
    const alt = commit();
    const altBild = abgenommen(alt);
    ausgeliefert();
    const fremd = "f".repeat(64);
    schreibe(path.join(stub, "bilder", fremd), `sha256:${fremd}\n`);
    schreibe(path.join(stub, "laeuft"), "sha256:" + fremd);
    expect(lauf("quittieren").aus).toContain("OK quittiert");
    expect(liefere(alt, altBild).aus).toContain("ABGELEHNT kein-nachfahre");
    ausgeliefert();
  });
  it("nach der Abnahme von main entfernter Commit wird nicht ausgeliefert", () => {
    const basis = commit();
    const c = commit();
    const b = abgenommen(c);
    git("reset", "-q", "--hard", basis);
    expect(liefere(c, b).aus).toBe(`TOR ausliefern ABGELEHNT nicht-auf-main bild=${b}\n`);
    konfig({ QUELLE_URL: `file://${t}/fehlt` });
    expect(liefere(c, b).aus).toContain("ABGELEHNT quelle-holen");
    nichtGeschaltet();
  });
});

describe.skipIf(!LINUX)("H1: Zugänge — nur tor-ssh mit restrict oder ein Schlüssel des Betreibers", () => {
  const zugang = () => /zugang=([a-z]+)/.exec(status())[1];
  const dazu = (zeile) => schreibe(zugangAdmin(), lies(zugangAdmin()) + zeile + "\n", 0o600);
  it("Ausgangslage ist in Ordnung", () => expect(zugang()).toBe("ok"));
  it("ein Zugang über tor-ssh mit der Rolle k0 (nur status) ist zulässig", () => {
    dazu(torZeile("k0", "fremd"));
    torListe(...TOR_EINTRAEGE(), `k0 ${schluessel.fremd.fp} entwicklung`);
    expect(zugang()).toBe("ok");
  });
  // H-1 (Review AP5/6): Eine Zeile mit richtigem Zwangsbefehl allein genügt nicht.
  const ersetzen = (alt, neu) => schreibe(zugangAdmin(), lies(zugangAdmin()).replace(alt, neu), 0o600);
  it.each([
    ["fremde k2-Zeile neben der echten", () => dazu(torZeile("k2", "fremd"))],
    ["fremde k3-Zeile neben der echten", () => dazu(torZeile("k3", "fremd"))],
    ["nicht verzeichnete k0-Zeile", () => dazu(torZeile("k0", "fremd"))],
    ["fremder Schlüssel statt K2", () => ersetzen(torZeile("k2", "k2"), torZeile("k2", "fremd"))],
    ["verzeichneter Schlüssel in anderer Rolle", () => ersetzen(torZeile("k1", "k1"), torZeile("k2", "k1"))],
    ["dieselbe Zeile zweimal", () => dazu(torZeile("k2", "k2"))],
    ["Zugang einer Rolle fehlt", () => ersetzen(torZeile("k3", "k3"), "")],
    ["Liste der Zugänge fehlt", () => rmSync(path.join(tor, "tor-schluessel"))],
    ["zwei Zugänge derselben Rolle in der Liste", () => { dazu(torZeile("k2", "fremd")); torListe(...TOR_EINTRAEGE(), `k2 ${schluessel.fremd.fp}`); }],
    ["Entwicklungsrechner mit k2", () => { dazu(torZeile("k2", "fremd")); torListe(...TOR_EINTRAEGE(), `k2 ${schluessel.fremd.fp} entwicklung`); }],
  ])("H-1: %s ⇒ zugang=abweichung", (_n, angriff) => {
    angriff();
    expect(zugang()).toBe("abweichung");
  });
  it("H-1: eine für andere schreibbare Liste lehnt das Tor schon beim Start ab", () => {
    chmodSync(path.join(tor, "tor-schluessel"), 0o666);
    expect(status()).toBe("TOR status FEHLER wurzel\n");
  });
  it.each(["k1", "k2", "k3"])("H-2: vorläufiger Schlüssel %s (vor H6 erzeugt) ⇒ abweichung, ausliefern lehnt ab", (rolle) => {
    const c = commit();
    const b = abgenommen(c);
    torListe(...TOR_EINTRAEGE().map((z) => (z.startsWith(rolle) ? `${z} vorlaeufig` : z)));
    expect(zugang()).toBe("abweichung");
    expect(liefere(c, b).aus).toContain("ABGELEHNT zugang");
    nichtGeschaltet();
  });
  it("H-1: mit einem fremden k2-Zugang liefert das Tor nicht aus; konfig= zeigt jede Änderung der Liste", () => {
    const c = commit();
    const b = abgenommen(c);
    const vorher = konfigSumme();
    dazu(torZeile("k2", "fremd"));
    expect(liefere(c, b).aus).toContain("ABGELEHNT zugang");
    nichtGeschaltet();
    torListe(...TOR_EINTRAEGE(), `k0 ${schluessel.fremd.fp} entwicklung`);
    expect(konfigSumme()).not.toBe(vorher);
  });
  it.each([
    ["fremder Schlüssel ohne Optionen", () => dazu(schluessel.fremd.pub)],
    ["tor-ssh ohne restrict", () => dazu(`command="${TOR_SSH()} k1" ${schluessel.fremd.pub}`)],
    ["zusätzliche Option nach restrict", () => dazu(`command="${TOR_SSH()} k1",restrict,pty ${schluessel.fremd.pub}`)],
    ["Option vor dem Zwangsbefehl", () => dazu(`pty,command="${TOR_SSH()} k1",restrict ${schluessel.fremd.pub}`)],
    ["anderer Befehl", () => dazu(`command="/bin/bash",restrict ${schluessel.fremd.pub}`)],
    ["tor-ssh an anderem Ort", () => dazu(`command="/tmp/tor-ssh k1",restrict ${schluessel.fremd.pub}`)],
    ["unbekannte Rolle", () => dazu(`command="${TOR_SSH()} k4",restrict ${schluessel.fremd.pub}`)],
    ["Befehl hinter der Rolle", () => dazu(`command="${TOR_SSH()} k1; bash",restrict ${schluessel.fremd.pub}`)],
    ["Zertifizierungsstelle", () => dazu(`cert-authority ${schluessel.betreiber.pub}`)],
    ["Betreiberschlüssel mit Optionen", () => dazu(`from="*" ${schluessel.betreiber.pub}`)],
    ["Betreiberschlüssel nur im Kommentar", () => dazu(`${schluessel.fremd.pub} ${schluessel.betreiber.pub}`)],
    ["derselbe Schlüssel in zwei Rollen", () => dazu(torZeile("k2", "k1"))],
    ["führendes Leerzeichen vor einem Schlüssel", () => dazu(` ${schluessel.fremd.pub}`)],
    ["Nullbyte in der Datei", () => dazu("# \0")],
    ["Datei fehlt", () => rmSync(zugangRoot())],
    ["Datei nicht lesbar", () => chmodSync(zugangRoot(), 0o000)],
    ["Datei ist ein Verweis", () => { rmSync(zugangRoot()); symlinkSync(zugangAdmin(), zugangRoot()); }],
    ["Betreiberliste fehlt", () => rmSync(path.join(tor, "betreiber-schluessel"))],
    ["Betreiberliste mit fremder Zeile", () => schreibe(path.join(tor, "betreiber-schluessel"), `${schluessel.betreiber.fp}\n*\n`)],
    ["fremder Schlüssel in der Zweitdatei des Betriebskontos", () => schreibe(zugangAdmin() + "2", `${schluessel.fremd.pub}\n`, 0o600)],
    ["fremder Schlüssel in der Zweitdatei von root", () => schreibe(zugangRoot() + "2", `${schluessel.fremd.pub}\n`, 0o600)],
    ["Zweitdatei nicht lesbar", () => schreibe(zugangAdmin() + "2", "# leer\n", 0o000)],
    ["Zweitdatei ist ein Verweis ins Leere", () => symlinkSync(path.join(t, "fehlt"), zugangAdmin() + "2")],
    ["Fehlen der Zweitdatei nicht feststellbar (Verzeichnis für andere schreibbar)", () => chmodSync(path.join(t, "zugang"), 0o777)],
    ["ausdrücklich konfigurierte Datei auf 2 fehlt", () => konfig({ ZUGANG_DATEIEN: `${zugangAdmin()}:${zugangRoot()}:${zugangAdmin()}2` })],
  ])("%s ⇒ zugang=abweichung", (_n, angriff) => {
    angriff();
    expect(zugang()).toBe("abweichung");
  });
  it("Zweitdatei mit dem Betreiberschlüssel ist in Ordnung", () => {
    schreibe(zugangAdmin() + "2", `${schluessel.betreiber.pub}\n`, 0o600);
    expect(zugang()).toBe("ok");
  });
  it("Mutant ohne Zweitdatei übersieht den fremden Schlüssel", () => {
    schreibe(zugangAdmin() + "2", `${schluessel.fremd.pub}\n`, 0o600);
    mutiere("lib/ausfuehrer.sh", 'dateien+=("${g}2")', ":");
    expect(zugang()).toBe("ok");
  });
});

// M-2b: Bindung an die gesperrte root-Anmeldung. /root bleibt 0700; das Tor liest die Schlüssel von root nicht und
// verlangt stattdessen, dass die Orte der sshd-Konfiguration unverändert sind (lib/sshd-stand.sh, SSHD_STAND).
describe.skipIf(!LINUX)("M-2b: Bindung an PermitRootLogin no statt Lesen der Schlüssel von root", () => {
  const zugang = () => /zugang=([a-z]+)/.exec(status())?.[1];
  const etc = () => path.join(t, "etc");
  const warten = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30); // gröber als ein Zeitstempel-Takt
  const stand = () => execFileSync("bash", [path.join(tor, "lib/sshd-stand.sh")], { encoding: "utf8", env: {} }).trim();
  const binden = () => { const s = stand(); expect(s).toMatch(/^[0-9a-f]{64}$/); konfig({ ZUGANG_DATEIEN: zugangAdmin(), SSHD_STAND: s }); };
  beforeEach(() => {
    mutiere("lib/sshd-stand.sh", "\nETC=/etc\n", `\nETC=${etc()}\n`);
    schreibe(path.join(etc(), "ssh/sshd_config"), `Include ${etc()}/ssh/sshd_config.d/*.conf\nPermitRootLogin no\n`);
    // Wie 50-cloud-init.conf bei Ubuntu: nur für root lesbar. Erfasst wird nur stat, nicht der Inhalt.
    schreibe(path.join(etc(), "ssh/sshd_config.d/50-cloud-init.conf"), "PasswordAuthentication no\n", 0o000);
    schreibe(path.join(etc(), "default/ssh"), "SSHD_OPTS=\n");
    // Übliche Rechte von /root: für das Betriebskonto nicht lesbar.
    chmodSync(zugangRoot(), 0o000);
  });
  afterEach(() => { if (existsSync(path.join(etc(), "ssh/sshd_config.d"))) chmodSync(path.join(etc(), "ssh/sshd_config.d"), 0o755); });
  it("ohne Bindung bleibt zugang=abweichung, solange die Schlüssel von root nicht lesbar sind (Befund)", () => {
    expect(zugang()).toBe("abweichung");
  });
  it("mit Bindung: zugang=ok, ausliefern geht, obwohl root nicht lesbar ist; konfig= zeigt die Bindung", () => {
    const vorher = konfigSumme();
    binden();
    expect(konfigSumme()).not.toBe(vorher);
    expect(zugang()).toBe("ok");
    const c = commit();
    const b = abgenommen(c);
    expect(liefere(c, b).aus).toBe(`TOR ausliefern OK ausgeliefert commit=${c} bild=${b} rueckweg=erlaubt\n`);
  });
  it.each([
    ["sshd_config geändert", () => schreibe(path.join(etc(), "ssh/sshd_config"), lies(path.join(etc(), "ssh/sshd_config")).replace("PermitRootLogin no", "PermitRootLogin ja"))],
    ["Inhalt gleich lang geändert, mtime zurückgesetzt", () => {
      const f = path.join(etc(), "ssh/sshd_config"), m = statSync(f).mtime;
      writeFileSync(f, lies(f).replace("PermitRootLogin no", "PermitRootLogin 0"));
      utimesSync(f, m, m);
    }],
    ["sshd_config ersetzt (gleicher Inhalt, neue Datei)", () => {
      const f = path.join(etc(), "ssh/sshd_config"), i = lies(f);
      rmSync(f); schreibe(f, i);
    }],
    ["Rechte einer nur für root lesbaren Datei geändert", () => chmodSync(path.join(etc(), "ssh/sshd_config.d/50-cloud-init.conf"), 0o600)],
    ["neue Datei in sshd_config.d", () => schreibe(path.join(etc(), "ssh/sshd_config.d/99-x.conf"), "PermitRootLogin yes\n")],
    ["versteckte Datei in sshd_config.d", () => schreibe(path.join(etc(), "ssh/sshd_config.d/.x"), "\n")],
    ["Datei in sshd_config.d entfernt", () => rmSync(path.join(etc(), "ssh/sshd_config.d/50-cloud-init.conf"))],
    ["Startoption in /etc/default/ssh", () => schreibe(path.join(etc(), "default/ssh"), 'SSHD_OPTS="-o PermitRootLogin=yes"\n')],
    ["Drop-in für ssh.service", () => schreibe(path.join(etc(), "systemd/system/ssh.service.d/x.conf"), "[Service]\n")],
    ["eigene Unit ssh.socket", () => schreibe(path.join(etc(), "systemd/system/ssh.socket"), "[Socket]\n")],
    ["übergreifendes Drop-in service.d", () => schreibe(path.join(etc(), "systemd/system/service.d/x.conf"), "[Service]\n")],
    ["übergreifendes Drop-in socket.d", () => schreibe(path.join(etc(), "systemd/system/socket.d/x.conf"), "[Socket]\n")],
    ["Eintrag in system.control", () => schreibe(path.join(etc(), "systemd/system.control/ssh.service.d/x.conf"), "[Service]\n")],
    ["sshd_config.d nicht lesbar", () => chmodSync(path.join(etc(), "ssh/sshd_config.d"), 0o311)],
    ["ungewöhnlicher Name in sshd_config.d", () => schreibe(path.join(etc(), "ssh/sshd_config.d/a b.conf"), "\n")],
    ["sshd-stand.sh fehlt", () => rmSync(path.join(tor, "lib/sshd-stand.sh"))],
    ["anderer Wert in tor.conf", () => konfig({ ZUGANG_DATEIEN: zugangAdmin(), SSHD_STAND: "0".repeat(64) })],
  ])("gebunden, dann %s ⇒ zugang=abweichung, ausliefern lehnt ab", (_n, aendern) => {
    const c = commit();
    const b = abgenommen(c);
    binden();
    expect(zugang()).toBe("ok");
    warten();
    aendern();
    expect(zugang()).toBe("abweichung");
    expect(liefere(c, b).aus).toContain("ABGELEHNT zugang");
    nichtGeschaltet();
  });
  it("die Betriebskonto-Prüfung bleibt: fremder Schlüssel beim Betriebskonto ⇒ abweichung auch mit Bindung", () => {
    binden();
    schreibe(zugangAdmin(), lies(zugangAdmin()) + `${schluessel.fremd.pub}\n`, 0o600);
    expect(zugang()).toBe("abweichung");
  });
  it.each([
    ["Bindung mit zwei Zugangsdateien", () => konfig({ SSHD_STAND: "a".repeat(64) })],
    ["Bindung mit ungültigem Wert", () => konfig({ ZUGANG_DATEIEN: zugangAdmin(), SSHD_STAND: "x" })],
    ["Bindung doppelt", () => { binden(); schreibe(path.join(tor, "tor.conf"), lies(path.join(tor, "tor.conf")) + `SSHD_STAND=${"a".repeat(64)}\n`); }],
  ])("fail-closed: %s ⇒ FEHLER konfiguration", (_n, vorher) => {
    vorher();
    expect(lauf("status").aus).toBe("TOR status FEHLER konfiguration\n");
  });
  it("Mutant ohne den Abgleich übersieht eine Änderung an sshd", () => {
    binden();
    mutiere("lib/ausfuehrer.sh", '[[ -n "${KONF[SSHD_STAND]+x}" ]]; then', "false; then");
    warten();
    schreibe(path.join(etc(), "ssh/sshd_config.d/99-x.conf"), "PermitRootLogin yes\n");
    expect(zugang()).toBe("ok");
  });
  it("im Betrieb liest sshd-stand.sh unter /etc, nicht unter einem Testpfad", () => {
    expect(lies(path.join(QUELLE_TOR, "lib/sshd-stand.sh"))).toMatch(/^ETC=\/etc$/m);
  });
});

describe.skipIf(!LINUX)("M3: Rückweg-Vermerk und Startvermerk", () => {
  it("direkt nach der ersten Auslieferung geht der Rückweg auf den Startstand, ohne Quellarchiv", () => {
    ausgeliefert("erlaubt");
    const r = lauf("rueckweg");
    expect(r.aus).toBe(`TOR rueckweg OK zurueck commit=${START_REV} bild=${START_BILD}\n`);
    const letzter = schalterAufrufe().split(/^ARGS /m).at(-1);
    expect(letzter).toContain(`${START_REV} ${NULL64} --ausfuehren`);
    expect(letzter).toContain("ENV CENTRIC_TOR_RUECKWEG=1\n");
  });
  it("Startstand ohne Revision (Nullen) ist ebenfalls Ziel", () => {
    startvermerk(NULL40);
    ausgeliefert();
    expect(lauf("rueckweg").aus).toBe(`TOR rueckweg OK zurueck commit=${NULL40} bild=${START_BILD}\n`);
  });
  it.each(["mit Revision", "ohne Revision"])("Startstand (%s) ist nur einmal Ziel", (art) => {
    startvermerk(art === "ohne Revision" ? NULL40 : START_REV);
    ausgeliefert();
    expect(lauf("rueckweg").aus).toContain("OK zurueck");
    ausgeliefert();
    const r = lauf("rueckweg");
    expect(r.aus).toBe(`TOR rueckweg ABGELEHNT start-verbraucht bild=${START_BILD}\n`);
    mutiere("tor.sh", 'start_noch_frei "$B" || ablehnen start-verbraucht', ': || ablehnen start-verbraucht');
    expect(lauf("rueckweg").aus).toContain("OK zurueck");
  });
  it("nur das Bild des Startvermerks, nichts Ersatzweises", () => {
    ausgeliefert();
    schreibe(path.join(stub, "bilder", START_BILD.slice(7)), `${START_BILD} ${"b".repeat(40)}\n`);
    expect(lauf("rueckweg").aus).toContain("ABGELEHNT bild");
  });
  it("weg von einem gesperrten Stand führt kein Rückweg", () => {
    ausgeliefert("erlaubt");
    const { b } = ausgeliefert("gesperrt");
    const vorher = schalterAufrufe();
    expect(lauf("rueckweg").aus).toBe(`TOR rueckweg ABGELEHNT rueckweg-gesperrt bild=${b}\n`);
    expect(schalterAufrufe()).toBe(vorher);
    mutiere("tor.sh", '[[ "$(stand_flag "$jetzt")" == erlaubt ]] || ablehnen rueckweg-gesperrt', ': || ablehnen rueckweg-gesperrt');
    expect(lauf("rueckweg").aus).toContain("OK zurueck");
  });
  it("AUF einen gesperrt ausgelieferten Stand darf man zurück; höchstens einmal in Folge", () => {
    const a = ausgeliefert("gesperrt");
    ausgeliefert("erlaubt");
    expect(lauf("rueckweg").aus).toContain(`OK zurueck commit=${a.c}`);
    expect(lauf("rueckweg").aus).toContain("ABGELEHNT");
    expect(schalterAufrufe().match(/^ARGS /gm)).toHaveLength(3);
  });
  // ED-7 A: „erlaubt“ nimmt der Server nur an, wenn der Schalter die Datenverträglichkeit des Rückwegs selbst festgestellt hat.
  it.each([["nein"], ["keine-datei"], ["ja ja"], ["JA"], ["x".repeat(50)], [""]])("Antrag rueckweg=erlaubt, Schalter meldet %j ⇒ vermerkt und gemeldet wird gesperrt; der Rückweg bleibt dem Betreiber", (erg) => {
    schreibe(path.join(stub, "rw_ergebnis"), erg);
    const c = commit();
    const b = abgenommen(c);
    expect(liefere(c, b, "erlaubt").aus).toBe(`TOR ausliefern OK ausgeliefert commit=${c} bild=${b} rueckweg=gesperrt\n`);
    expect(verlauf()).toMatch(/ rueckweg=gesperrt\n$/);
    expect(verlauf()).not.toMatch(/rueckweg=erlaubt/);
    expect(status()).toContain(`aktiv=${c} rueckweg=gesperrt`);
    expect(lauf("rueckweg").aus).toBe(`TOR rueckweg ABGELEHNT rueckweg-gesperrt bild=${b}\n`);
  });
  it("Antrag rueckweg=erlaubt, Schalter meldet ja ⇒ erlaubt; der Schalter bekommt Spiegel und Ergebnisdatei, nichts anderes dazu", () => {
    const { b } = ausgeliefert("erlaubt");
    const s = schalterAufrufe();
    expect(s).toContain(`ENV CENTRIC_SPIEGEL=${path.join(zustand, "spiegel.git")}\n`);
    expect(s).toMatch(/^ENV CENTRIC_RW_ERGEBNIS=\/[A-Za-z0-9._/-]+\/arbeit\.[A-Za-z0-9]+\/rw-ergebnis$/m);
    expect(status()).toContain("rueckweg=erlaubt");
    expect(b).toMatch(/^sha256:/);
  });
  it("eine vorhandene Ergebnisdatei früherer Läufe zählt nicht (der Schalter schreibt sie neu, sonst gesperrt)", () => {
    schreibe(path.join(stub, "rw_ergebnis"), "keine-datei");
    const c = commit();
    const b = abgenommen(c);
    expect(liefere(c, b, "erlaubt").aus).toContain("rueckweg=gesperrt");
  });
  it("Antrag rueckweg=gesperrt bleibt gesperrt, auch wenn der Schalter ja meldet", () => {
    ausgeliefert("gesperrt");
    expect(status()).toContain("rueckweg=gesperrt");
  });
  it("Mutant: ohne die Prüfung der Ergebnisdatei wird ein nicht belegtes erlaubt vermerkt", () => {
    mutiere("lib/ausfuehrer.sh", '[[ "$z" == ja ]] || F=gesperrt', ': || F=gesperrt');
    schreibe(path.join(stub, "rw_ergebnis"), "nein");
    const c = commit();
    const b = abgenommen(c);
    expect(liefere(c, b, "erlaubt").aus).toContain("rueckweg=erlaubt");
  });
  it("quittiertes Fremdbild gilt als gesperrt", () => {
    ausgeliefert();
    const fremd = "f".repeat(64);
    schreibe(path.join(stub, "bilder", fremd), `sha256:${fremd}\n`);
    schreibe(path.join(stub, "laeuft"), "sha256:" + fremd);
    expect(lauf("quittieren").aus).toContain("OK quittiert");
    expect(lauf("rueckweg").aus).toContain("ABGELEHNT rueckweg-gesperrt");
  });
  it.each([
    ["alte Form ohne Vermerk", (z) => z.replace(" rueckweg=erlaubt", "")],
    ["anderer Wert", (z) => z.replace("rueckweg=erlaubt", "rueckweg=ja")],
    ["mit Nummer", (z) => z.replace("ausgeliefert 0 ", "ausgeliefert 3 ")],
  ])("Verlauf in %s ⇒ fail-closed", (_n, aendern) => {
    ausgeliefert();
    schreibe(path.join(zustand, "verlauf"), aendern(verlauf()), 0o600);
    expect(lauf("rueckweg").aus).toBe("TOR rueckweg FEHLER verlauf\n");
  });
});

/* Der ganze Weg ohne SSH: tor-ssh (Rolle aus dem Eintrag, Befehl aus SSH_ORIGINAL_COMMAND) → tor.sh. */
describe.skipIf(!LINUX)("tor-ssh vor dem echten Tor", () => {
  const ueber = (rolle, befehl) => {
    const r = spawnSync(TOR_SSH(), [rolle], { encoding: "utf8", timeout: 60_000, env: { SSH_ORIGINAL_COMMAND: befehl } });
    return { code: r.status, aus: r.stdout + r.stderr };
  };
  it("k1 baut und prüft, nur k2 liefert aus, k1 geht zurück", () => {
    const c = commit();
    expect(ueber("k1", `kandidat ${c}`).aus).toContain("TOR kandidat OK gebaut");
    expect(ueber("k1", "abnahme").aus).toContain("TOR abnahme OK abgenommen");
    const befehl = `ausliefern ${c} ${bildVon(c)} rueckweg=erlaubt`;
    expect(ueber("k1", befehl).aus).toBe("TOR - UNGUELTIG aufruf\n");
    nichtGeschaltet();
    expect(ueber("k2", befehl).aus).toContain("OK ausgeliefert");
    expect(ueber("k2", "rueckweg").code).toBe(2);
    expect(ueber("k1", "rueckweg").aus).toContain("OK zurueck");
    expect(ueber("k1", "status").aus).toMatch(/^TOR status OK /);
  });
  it("quittieren ist über keine Rolle erreichbar; website nur über k3", () => {
    for (const rolle of ["k0", "k1", "k2", "k3"]) expect(ueber(rolle, "quittieren").code).toBe(2);
    for (const b of [`kandidat ${"c".repeat(40)}`, "abnahme", "rueckweg", "neustart"]) expect(ueber("k0", b).aus).toBe("TOR - UNGUELTIG aufruf\n");
    for (const rolle of ["k1", "k2"]) expect(ueber(rolle, `website ${"b".repeat(64)}`).aus).toBe("TOR - UNGUELTIG aufruf\n");
    expect(aufrufe()).toBe("");
  });
});

describe.skipIf(!LINUX)("neustart (Stufe A): derselbe Container, nur im bekannten Stand", () => {
  it("startet genau den Dienst neu", () => {
    expect(lauf("neustart").aus).toBe(`TOR neustart OK neugestartet bild=${START_BILD}\n`);
    expect(aufrufe()).toContain("docker restart -t 30 centric-dp-web\n");
    expect(aufrufe()).not.toMatch(/docker (compose|run|build)/);
    nichtGeschaltet();
  });
  it.each([
    ["Bildabweichung", () => schreibe(path.join(stub, "laeuft"), "sha256:" + "9".repeat(64)), "FEHLER stand"],
    ["unterbrochener Lauf", () => schreibe(path.join(zustand, "laufend"), "x\n", 0o600), "FEHLER stand"],
    ["ohne Startvermerk", () => rmSync(path.join(zustand, "verlauf")), "FEHLER startvermerk"],
    ["gesperrtes Bild", () => schreibe(path.join(tor, "sperrliste"), `bild ${START_BILD}\n`), "ABGELEHNT gesperrt"],
  ])("%s ⇒ kein Neustart", (_n, angriff, grund) => {
    angriff();
    expect(lauf("neustart").aus).toContain(grund);
    expect(aufrufe()).not.toContain("docker restart");
  });
  it("eingebaute Sperrliste der Installation: jedes Abbild vor dem Rücksprungschutz ist als Startbild gesperrt (kein Neustart)", () => {
    // die Zeilen erzeugt die Installation aus der eingebauten Sperrtabelle und der Freigabeliste: hier dieselbe Funktion aus dem Skript
    const fn = /^sperrliste_schreiben\(\) \{[\s\S]*?^\}$/m.exec(readFileSync(path.join(REPO, "tor/installieren.sh"), "utf8"))[0];
    const aus = execFileSync("bash", ["-c", fn + '\nsperrliste_schreiben "$1" "$2"', "x", path.join(REPO, "deploy/ruecksprung.sh"), path.join(REPO, "deploy/FREIGEGEBENE-IMAGES.md")], { encoding: "utf8" });
    const zeilen = aus.split("\n").filter((z) => z && !z.startsWith("#"));
    const ids = zeilen.filter((z) => z.startsWith("bild ")).map((z) => z.slice(5));
    expect(ids.length).toBeGreaterThanOrEqual(3);
    expect(zeilen.filter((z) => z.startsWith("commit ")).length).toBeGreaterThanOrEqual(3);
    schreibe(path.join(tor, "sperrliste"), zeilen.join("\n") + "\n");
    for (const id of ids) {
      expect(id).toMatch(/^sha256:[0-9a-f]{64}$/);
      startvermerk(START_REV, id);
      expect(lauf("neustart").aus).toContain("ABGELEHNT gesperrt");
    }
    expect(aufrufe()).not.toContain("docker restart");
  });
  it("N-2: höchstens 3 in 24 Stunden, auch gescheiterte zählen; jeder steht vorab im Protokoll", () => {
    schreibe(path.join(stub, "restart_fehler"), "");
    expect(lauf("neustart").code).toBe(8);
    rmSync(path.join(stub, "restart_fehler"));
    for (let i = 0; i < 2; i++) expect(lauf("neustart").aus).toContain("OK neugestartet");
    expect(lauf("neustart").aus).toBe(`TOR neustart ABGELEHNT rate bild=${START_BILD}\n`);
    expect(aufrufe().match(/^docker restart /gm)).toHaveLength(3);
    expect(protokoll().match(/ VERMERK neustart bild=sha256:/g)).toHaveLength(3);
    schreibe(path.join(zustand, "neustarts"), `${Math.floor(Date.now() / 1000) - 86_401}\n`.repeat(3), 0o600);
    expect(lauf("neustart").aus).toContain("OK neugestartet");
    schreibe(path.join(zustand, "neustarts"), "viele\n", 0o600);
    expect(lauf("neustart").aus).toBe("TOR neustart FEHLER neustarts\n");
    expect(aufrufe().match(/^docker restart /gm)).toHaveLength(4);
  });
  it.each([["health", "unhealthy"], ["restart_fehler", ""]])("nicht gesund (%s) ⇒ Rückgabe 8", (datei, inhalt) => {
    schreibe(path.join(stub, datei), inhalt);
    const r = lauf("neustart");
    expect(r.code).toBe(8);
    expect(r.aus).toContain("FEHLER neustart");
  });
});

/* AP4: Website — nur Inhalt, Archiv über stdin. */
describe.skipIf(!LINUX)("website: genau das freigegebene Archiv, geprüft, atomar, mit Gegenprobe und Rückweg", () => {
  const web = () => path.join(t, "web");
  const ziel = () => readlinkSync(path.join(web(), "aktuell"));
  const fassungen = () => readdirSync(path.join(web(), "releases")).sort();
  /* Archiv mit Python bauen: auch Einträge, die tar selbst nie erzeugen würde. [name, art, inhalt|ziel] */
  const BAUER = `
import io, json, sys, tarfile
with tarfile.open(sys.argv[1], "w:gz") as t:
    for name, art, wert in json.loads(sys.argv[2]):
        m = tarfile.TarInfo(name)
        m.mode = 0o600
        m.type = {"f": tarfile.REGTYPE, "d": tarfile.DIRTYPE, "l": tarfile.SYMTYPE, "h": tarfile.LNKTYPE, "p": tarfile.FIFOTYPE, "c": tarfile.CHRTYPE}[art]
        if art in "lh":
            m.linkname = wert
        daten = wert.encode() if art == "f" else b""
        m.size = len(daten)
        t.addfile(m, io.BytesIO(daten) if art == "f" else None)
`;
  let lfd = 0;
  const seite = (marke) => [["./", "d", ""], ["./assets/", "d", ""], ["./assets/style.css", "f", "a{}"], ["./index.html", "f", `start ${marke}\n`], ["./404.html", "f", `fehlt ${marke}\n`]];
  const archiv = (eintraege) => {
    const f = path.join(t, `web-${++lfd}.tgz`);
    execFileSync("python3", ["-I", "-c", BAUER, f, JSON.stringify(eintraege)]);
    return readFileSync(f);
  };
  const sende = (bytes, summe = sha(bytes)) => {
    const r = spawnSync(path.join(tor, "tor.sh"), ["website", summe], { input: bytes, encoding: "utf8", timeout: 60_000 });
    return { code: r.status, aus: r.stdout + r.stderr, summe };
  };
  beforeEach(() => {
    schreibe(path.join(web(), "releases/20260101T000000Z-1/index.html"), "alt\n");
    for (const d of [web(), path.join(web(), "releases")]) chmodSync(d, 0o755);
    symlinkSync("releases/20260101T000000Z-1", path.join(web(), "aktuell"));
    mutiere("lib/website.sh", "WEB_PAUSE=5\n", "WEB_PAUSE=0\n");
  });
  const unveraendert = () => {
    expect(ziel()).toBe("releases/20260101T000000Z-1");
    expect(fassungen()).toEqual(["20260101T000000Z-1"]);
  };

  it("neue Fassung liegt unter ihrer Prüfsumme, für den Webserver lesbar; sonst wird nichts angefasst", () => {
    const r = sende(archiv(seite("neu")));
    expect(r.aus).toBe(`TOR website OK website website=${r.summe}\n`);
    expect(ziel()).toBe(`releases/${r.summe}`);
    expect(lies(path.join(web(), "aktuell/index.html"))).toBe("start neu\n");
    expect(statSync(path.join(web(), "aktuell")).mode & 0o777).toBe(0o755);
    expect(statSync(path.join(web(), "aktuell/assets")).mode & 0o777).toBe(0o755);
    expect(statSync(path.join(web(), "aktuell/assets/style.css")).mode & 0o777).toBe(0o644);
    expect(readdirSync(web()).sort()).toEqual(["aktuell", "releases"]);
    expect(lies(path.join(stub, "curl.log"))).toMatch(/^curl -q .*--resolve www\.example\.test:443:127\.0\.0\.1 /);
    expect(aufrufe()).toBe("");
    nichtGeschaltet();
  });
  it("dasselbe Archiv noch einmal: nur Gegenprobe", () => {
    const bytes = archiv(seite("neu"));
    sende(bytes);
    expect(sende(bytes).aus).toBe(`TOR website OK unveraendert website=${sha(bytes)}\n`);
  });
  it("andere Bytes als freigegeben ⇒ pruefsumme, nichts entpackt", () => {
    expect(sende(archiv(seite("x")), "b".repeat(64)).aus).toBe(`TOR website ABGELEHNT pruefsumme website=${"b".repeat(64)}\n`);
    expect(sende(Buffer.alloc(0), "c".repeat(64)).aus).toContain("ABGELEHNT pruefsumme");
    unveraendert();
  });
  it("zu großes Archiv ⇒ eingabe", () => {
    mutiere("lib/website.sh", "WEB_MAX_TGZ=$((50 * 1024 * 1024))\n", "WEB_MAX_TGZ=10\n");
    expect(sende(archiv(seite("x"))).aus).toContain("ABGELEHNT eingabe");
    unveraendert();
  });
  it.each([
    ["Verweis", ["./boese", "l", "/etc/passwd"]],
    ["Hardlink", ["./boese", "h", "./index.html"]],
    ["FIFO", ["./boese", "p", ""]],
    ["Gerät", ["./boese", "c", ""]],
    ["absoluter Pfad", ["/tmp/boese", "f", "x"]],
    ["Ausbruch mit ..", ["./assets/../../boese", "f", "x"]],
    [".. am Anfang", ["../boese", "f", "x"]],
    ["versteckte Datei", ["./.htaccess", "f", "x"]],
    ["Sonderzeichen", ["./a b", "f", "x"]],
    ["doppelter Name", ["./index.html", "f", "zweite"]],
    ["Datei als Verzeichnis", ["./index.html/x", "f", "x"]],
  ])("Angriff im Archiv: %s ⇒ abgelehnt, alte Fassung bleibt", (_n, eintrag) => {
    const r = sende(archiv([...seite("x"), eintrag]));
    expect(r.aus).toBe(`TOR website ABGELEHNT archiv website=${r.summe}\n`);
    unveraendert();
    expect(existsSync(path.join(web(), "boese"))).toBe(false);
  });
  it.each(["index.html", "404.html", "assets/style.css"])("ohne %s ist die Fassung unvollständig", (fehlt) => {
    expect(sende(archiv(seite("x").filter(([n]) => n !== `./${fehlt}`))).aus).toContain("ABGELEHNT archiv");
    unveraendert();
  });
  it("kein gzip und zu viele Einträge ⇒ abgelehnt", () => {
    expect(sende(Buffer.from("kein archiv")).aus).toContain("ABGELEHNT archiv");
    mutiere("lib/website-tar.py", "MAX_EINTRAEGE = 2000", "MAX_EINTRAEGE = 3");
    expect(sende(archiv(seite("x"))).aus).toContain("ABGELEHNT archiv");
    unveraendert();
  });
  it.each([["alter Inhalt wird ausgeliefert", "web_alt"], ["unbekannte Seite ohne 404", "web_kein404"]])("Gegenprobe scheitert (%s) ⇒ zurück, neue Fassung weg", (_n, datei) => {
    schreibe(path.join(stub, datei), "");
    const r = sende(archiv(seite("x")));
    expect(r.code).toBe(5);
    expect(r.aus).toBe(`TOR website GESCHEITERT gegenprobe website=${r.summe}\n`);
    unveraendert();
  });
  it.each([
    ["Link fehlt", () => rmSync(path.join(web(), "aktuell")), "web-link"],
    ["Link zeigt nach draußen", () => { rmSync(path.join(web(), "aktuell")); symlinkSync("/etc", path.join(web(), "aktuell")); }, "web-link"],
    ["releases für andere schreibbar", () => chmodSync(path.join(web(), "releases"), 0o777), "web-verzeichnis"],
    ["fremder Zugang", () => schreibe(zugangRoot(), `${schluessel.fremd.pub}\n`, 0o600), "zugang"],
  ])("fail-closed: %s", (_n, vorher, grund) => {
    vorher();
    expect(sende(archiv(seite("x"))).aus).toContain(`ABGELEHNT ${grund} `);
    expect(fassungen()).toEqual(["20260101T000000Z-1"]);
  });
  it("gesperrtes Archiv ⇒ abgelehnt", () => {
    const bytes = archiv(seite("x"));
    schreibe(path.join(tor, "sperrliste"), `quelle ${sha(bytes)}\n`);
    expect(sende(bytes).aus).toContain("ABGELEHNT gesperrt");
    unveraendert();
  });
  it("höchstens 5 eigene Fassungen; fremde bleiben immer", () => {
    const summen = [1, 2, 3, 4, 5, 6, 7].map((i) => sende(archiv(seite(`v${i}`))).summe);
    const eigene = fassungen().filter((n) => /^[0-9a-f]{64}$/.test(n));
    expect(eigene.length).toBeLessThanOrEqual(5);
    expect(eigene).toContain(summen[6]);
    expect(eigene).toContain(summen[5]);
    expect(fassungen()).toContain("20260101T000000Z-1");
  });
  it("über tor-ssh: Rolle k3, Archiv über stdin", () => {
    const bytes = archiv(seite("ssh"));
    const r = spawnSync(TOR_SSH(), ["k3"], { input: bytes, encoding: "utf8", timeout: 60_000, env: { SSH_ORIGINAL_COMMAND: `website ${sha(bytes)}` } });
    expect(r.stdout).toBe(`TOR website OK website website=${sha(bytes)}\n`);
  });
  it("ersetzt eine liegen gebliebene, nicht aktive Fassung gleichen Namens atomar ohne Rückstand", () => {
    const bytes = archiv(seite("ersatz"));
    const summe = sha(bytes);
    schreibe(path.join(web(), `releases/${summe}/index.html`), "liegen-geblieben\n");
    const r = sende(bytes, summe);
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toBe(`TOR website OK website website=${summe}\n`);
    expect(lies(path.join(web(), "aktuell/index.html"))).toBe("start ersatz\n");
    expect(fassungen().filter((n) => n.startsWith("."))).toEqual([]);
  });
  it("weist verlinktes Archiv in website-tar.py ab und auf-main.sh weist .. in <ref> ab", () => {
    const bytes = archiv(seite("sym"));
    const tarDatei = path.join(t, "echt.tgz");
    const tarLink = path.join(t, "link.tgz");
    const ziel = path.join(t, "entp");
    writeFileSync(tarDatei, bytes);
    symlinkSync(tarDatei, tarLink);
    mkdirSync(ziel);
    expect(spawnSync("python3", ["-I", "-S", path.join(REPO, "tor/lib/website-tar.py"), tarLink, ziel], { encoding: "utf8" }).status).toBe(1);
    expect(spawnSync("bash", [path.join(REPO, "tor/lib/auf-main.sh"), ursprung, START_REV, "refs/heads/../heads/main"], { encoding: "utf8" }).status).toBe(2);
  });
});

describe.skipIf(!LINUX)("tor.sh: Konfiguration weist .. in URL und Mail ab", () => {
  it.each([
    ["ANWENDUNG_URL", "https://app..example.test"],
    ["KONTAKT_MAIL", "info@example..test"],
  ])("lehnt %s=%s fail-closed ab", (schluesselName, wert) => {
    konfig({ [schluesselName]: wert });
    const r = spawnSync(path.join(tor, "tor.sh"), ["status"], { encoding: "utf8", timeout: 30_000 });
    expect(r.status).toBe(4);
    expect(r.stdout + r.stderr).toBe("TOR status FEHLER konfiguration\n");
  });
});
