/* ==========================================================================
   AUTONOMES DEPLOY (W226) — deploy/autonom/ gegen Attrappen für docker, curl,
   ssh und die Sicherungsskripte. Kein echter Container, keine Verbindung,
   keine echten Daten. haertung-pruefen und abschalten.sh laufen echt.
   ========================================================================== */

import { describe, it, expect, beforeEach, afterEach, afterAll } from "vitest";
import { spawnSync, execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, readdirSync, statSync, cpSync, symlinkSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VPS = path.join(WURZEL, "deploy/autonom/vps-deploy.sh");
const KOORD = path.join(WURZEL, "deploy/autonom/koordinator.sh");
const LINUX = process.platform === "linux";

/* ED-7 A: Der Inhaltsvergleich läuft gegen ein echtes Repository (Spiegel des Tors), daher echte Revisionen. Die Vorlage
   wird einmal gebaut; jeder Test bekommt eine Kopie. Varianten (je ein Commit auf ALTREV) ändern genau einen Pfad. */
const GITPROG = "/usr/bin/git";
const REV = {};
const VORLAGE = mkdtempSync(path.join(tmpdir(), "w226-vorlage-"));
(() => {
  const w = path.join(VORLAGE, "arbeit");
  mkdirSync(w);
  const zeit = "2026-12-01T10:00:00Z";
  const env = { PATH: "/usr/bin:/bin", HOME: VORLAGE, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_DATE: zeit, GIT_COMMITTER_DATE: zeit,
    GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid" };
  const g = (...a) => execFileSync(GITPROG, ["-C", w, ...a], { encoding: "utf8", env }).trim();
  const datei = (n, text) => { mkdirSync(path.dirname(path.join(w, n)), { recursive: true }); writeFileSync(path.join(w, n), text); };
  g("init", "-q", "-b", "main");
  for (const [n, text] of [["server.mjs", "alt\n"], ["server/a.mjs", "alt\n"], ["src/a.js", "alt\n"], ["package.json", "{}\n"], ["package-lock.json", "{}\n"], ["docs/x.md", "alt\n"]]) datei(n, text);
  g("add", "-A"); g("commit", "-q", "-m", "alt");
  REV.alt = g("rev-parse", "HEAD");
  const variante = (name, aendere) => { g("checkout", "-q", "-b", name, REV.alt); aendere(); g("add", "-A"); g("commit", "-q", "-m", name); REV[name] = g("rev-parse", "HEAD"); };
  variante("neu", () => datei("docs/x.md", "neu\n")); // nur Doku
  variante("server", () => datei("server.mjs", "neu\n"));
  variante("serverdir", () => datei("server/b.mjs", "neu\n"));
  variante("src", () => datei("src/a.js", "neu\n"));
  variante("paket", () => datei("package.json", "{\"a\":1}\n"));
  variante("sperre", () => datei("package-lock.json", "{\"a\":1}\n"));
  variante("fremd", () => datei("docs/y.md", "fremd\n"));
  g("clone", "-q", "--bare", w, path.join(VORLAGE, "spiegel.git"));
})();
const COMMIT = REV.neu;
const ALT_TAG = REV.alt.slice(0, 8);
const NEU_TAG = COMMIT.slice(0, 8);
const ALT = `centric-dp:${ALT_TAG}`;
const NEU = `centric-dp:${NEU_TAG}`;
const ID_ALT = "sha256:" + "a1".repeat(32);
const ID_NEU = "sha256:" + "c1".repeat(32);

const DOCKER = `#!/usr/bin/env bash
z="$STUB_DIR"; c="$z/web"
printf '%s\\n' "docker $*" >>"$z/aufrufe.log"
neu() { [[ "$(cat "$c/image")" == "${ID_NEU}" ]]; }
f() { [[ -f "$z/$1" ]]; }
case "$1" in
  info) ;;
  ps) [[ "$(cat "$c/status")" == running ]] && echo "Up 5 minutes" || echo "Exited (0)" ;;
  image)
    ref="\${@: -1}"; d="$z/bilder/\${ref#*:}"; [[ -d "$d" ]] || { echo "No such image" >&2; exit 1; }
    if [[ "$*" == *revision* ]]; then cat "$d/label"; else cat "$d/id"; fi ;;
  build) echo 'der Schalter darf nie bauen' >&2; exit 1 ;;
  tag) f tag_fehler && exit 1; q="$z/bilder/\${2#*:}"; [[ -d "$q" ]] || exit 1; rm -rf "$z/bilder/\${3#*:}"; cp -r "$q" "$z/bilder/\${3#*:}" ;;
  run)
    if [[ "$*" == *"--entrypoint test"* ]]; then
      # Schutzprobe des Rücksprungschutzes (ruecksprung.sh): unge_<hex> = das Bild trägt die Module des Widerrufstands nicht
      pref=""; for a in "$@"; do case "$a" in *@sha256:*) pref="$a" ;; esac; done
      f "unge_\${pref##*@sha256:}" && exit 1
      f probe_technisch && exit 126
      exit 0
    fi
    n=""; while (($#)); do [[ "$1" == --name ]] && n="$2"; shift; done
    f "run_fehler_\${n##*-}" && exit 1; : ;;
  logs)
    if [[ "$2" == centric-dp-web ]]; then
      neu && f logs_kaputt_neu && exit 1
      echo "CENTRIC läuft auf Port 3000"
      neu && f logs_neu && cat "$z/logs_neu"
      exit 0
    fi
    echo "CENTRIC läuft auf Port 3000"; f "probe_log_\${2##*-}" && echo "Error: GEHEIMWERT-aus-dem-Log"; : ;;
  exec)
    n="$3"; skript="$(cat)"
    if [[ "$skript" == *LESBAR* ]]; then echo "Ablage: Dateien unter /data"; f "lesen_\${n##*-}" && echo "LESBAR 4 1" || echo "LESBAR 5 0"; exit 0; fi
    if [[ "$n" == centric-dp-web ]]; then neu && f smoke_neu && exit 1; else f "smoke_\${n##*-}" && exit 1; fi
    echo "SMOKE OK" ;;
  inspect)
    if [[ "$2" == -f || "$2" == --format ]]; then
      fmt="$3"; n="$4"
      if [[ "$n" != centric-dp-web ]]; then
        case "$fmt" in *Running*) echo true ;; *RestartCount*) echo 0 ;; *ExitCode*) f "exit_\${n##*-}" && echo 1 || echo 0 ;; esac; exit 0
      fi
      case "$fmt" in
        *State.Status*) echo "$(cat "$c/status") 0 $(cat "$c/image")" ;;
        *Health*) cat "$c/health" ;;
        *Running*) [[ "$(cat "$c/status")" == running ]] && echo true || echo false ;;
        *RestartCount*) neu && f restarts_neu && echo 2 || echo 0 ;;
        *Image*) neu && f id_falsch_neu && echo sha256:falsch || cat "$c/image" ;;
      esac
    else
      ro=true; neu && f haertung_container_neu && ro=false
      printf '[{"Name":"/centric-dp-web","State":{"Running":true},"Config":{"User":"1000:1000","Env":["NODE_ENV=production"]},"HostConfig":{"ReadonlyRootfs":%s,"CapDrop":["ALL"],"CapAdd":null,"Privileged":false,"SecurityOpt":["no-new-privileges:true"],"Tmpfs":{"/tmp":""},"PortBindings":{}},"Mounts":[{"Type":"bind","Source":"%s/data","Destination":"/data","RW":true},{"Type":"bind","Source":"%s/zustand","Destination":"/zustand","RW":true}]}]' "$ro" "$CENTRIC_VERZ" "$CENTRIC_VERZ"
    fi ;;
  stop|rm) ;;
  compose)
    shift
    while (($#)); do case "$1" in --project-directory|-f) shift 2 ;; *) break ;; esac; done
    tag="$(sed -n 's/.*image: *centric-dp://p' "$CENTRIC_VERZ/compose.override.yml")"
    case "$1" in
      config)
        ro=true; [[ "$tag" == ${NEU_TAG} ]] && f haertung_config_neu && ro=false
        [[ "$tag" == ${ALT_TAG} ]] && f haertung_config_alt && ro=false
        printf '{"services":{"centric-dp-web":{"user":"1000:1000","read_only":%s,"tmpfs":["/tmp"],"cap_drop":["ALL"],"security_opt":["no-new-privileges:true"],"environment":{"NODE_ENV":"production"},"volumes":[{"type":"bind","source":"%s/data","target":"/data"},{"type":"bind","source":"%s/zustand","target":"/zustand"}]}}}' "$ro" "$CENTRIC_VERZ" "$CENTRIC_VERZ" ;;
      stop) f stop_fehler && exit 1; f marke_bei_stop && echo "2026-12-09T12:00:00Z sha256:$(printf 'f%.0s' {1..64}) test" >>"$CENTRIC_VERZ/.neu-gestartet"; f stop_wirkungslos && exit 0; neu && f stop_wirkungslos_nach_neu && exit 0; echo exited >"$c/status"; f signal_stop && kill -TERM "$PPID" ;;
      start) f start_fehler && exit 1; echo running >"$c/status"; echo healthy >"$c/health"; f start_falsches_bild && echo sha256:fremd >"$c/image" ;;
      up)
        cat "$z/bilder/$tag/id" >"$c/image"; echo running >"$c/status"; echo healthy >"$c/health"
        if neu; then
          echo neu >"$CENTRIC_VERZ/zustand/vom-neuen-bild"; echo neu >"$CENTRIC_VERZ/data/vom-neuen-bild"
          f spur_neu && echo '{}' >"$CENTRIC_VERZ/zustand/widerrufstand-sperre.json"
          f up_fehler_neu && exit 1
          f unhealthy_neu && echo unhealthy >"$c/health"
          f signal_neu && kill -TERM "$PPID"
          f hup_neu && kill -HUP "$PPID"
        else
          f rueckweg_unhealthy && echo unhealthy >"$c/health"
          f signal_rueckweg && kill -TERM "$PPID"
        fi ;;
    esac ;;
esac
exit 0
`;

const CURL = `#!/usr/bin/env bash
z="$STUB_DIR"; url="\${@: -1}"
neu() { [[ "$(cat "$z/web/image")" == "${ID_NEU}" ]]; }
if [[ "$url" == */gesund ]]; then
  neu && [[ -f "$z/gesund_neu" ]] && { printf '{"status":"warnung"}'; exit 0; }
  [[ -f "$z/gesund_immer" ]] && exit 7
  printf '{"status":"ok"}'
else
  neu && [[ -f "$z/seite_neu" ]] && { printf 502; exit 0; }
  printf 200
fi
`;

let t, verz, stub, heim, env, archiv, summe, konfig;

const BLOCKDIGEST = "sha256:" + "ab".repeat(32);
const sperrliste = (...zeilen) => ["| Digest | Commit | Datum | Abnahmebericht | Status | Grund |", "|---|---|---|---|---|---|",
  `| \`${BLOCKDIGEST}\` | \`${"9".repeat(40)}\` | 2026-01-01 | x.md | gesperrt | Testeintrag |`, ...zeilen].join("\n") + "\n";
const gesperrt = (digest, commit) => `| \`${digest}\` | \`${commit}\` | 2026-01-01 | x.md | gesperrt | nachträglich gesperrt |`;

const DATENSTAND = "deploy/rueckweg-datenstand";
const ALTREV = REV.alt;
const RW_DATEN = path.join(WURZEL, "deploy/rueckweg-daten.py");
/* Die Erklärung so, wie sie ein Entwickler mit dem Hilfsprogramm erzeugt (nicht von Hand zusammengesetzt). */
const erklaerung = (o = {}) => execFileSync("python3", ["-I", "-S", RW_DATEN, "schreiben", "--gegen", o.gegen ?? ALTREV,
  "--datenumstellung", o.umstellung ?? "keine", "--vertraeglich", o.vertraeglich ?? "ja", "--nachweis", o.nachweis ?? "docs/nachweis.md"], { encoding: "utf8" });
/* Archiv neu bauen (nach Änderungen unter quelle/) und Prüfsumme nachziehen. */
function archivNeu() {
  const dateien = ["Dockerfile", "docs", ...(existsSync(path.join(t, "quelle/deploy")) ? ["deploy"] : [])];
  execFileSync("tar", ["-cf", archiv, "-C", path.join(t, "quelle"), ...dateien]);
  summe = createHash("sha256").update(readFileSync(archiv)).digest("hex");
}

const schreibe = (datei, inhalt, mode) => { mkdirSync(path.dirname(datei), { recursive: true }); writeFileSync(datei, inhalt, mode ? { mode } : undefined); };
const lies = (datei) => readFileSync(datei, "utf8");
const fehlerfall = (name, inhalt = "") => schreibe(path.join(stub, name), inhalt);
const aufrufe = () => (existsSync(path.join(stub, "aufrufe.log")) ? lies(path.join(stub, "aufrufe.log")) : "");
const override = () => lies(path.join(verz, "compose.override.yml"));
const laeuft = () => ({ bild: lies(path.join(stub, "web/image")).trim(), status: lies(path.join(stub, "web/status")).trim() });
const protokolldatei = () => readdirSync(verz).find((n) => n.startsWith("deploy-protokoll-"));

/* Alle Dateien unter einem Verzeichnis mit Inhaltssumme und Änderungszeit. */
function abbild(wurzel, aus = []) {
  const e = {};
  const gehe = (d) => {
    for (const n of readdirSync(d)) {
      const x = path.join(d, n);
      if (aus.includes(n)) continue;
      const s = statSync(x);
      if (s.isDirectory()) { e[x + "/"] = ""; gehe(x); }
      else e[x] = `${s.mtimeMs}:${createHash("sha256").update(readFileSync(x)).digest("hex")}`;
    }
  };
  gehe(wurzel);
  return e;
}

function lauf(modus = "--ausfuehren", extra = {}) {
  const r = spawnSync("bash", [VPS, COMMIT, summe, ...(modus ? [modus] : [])], { env: { ...env, ...extra }, encoding: "utf8", timeout: 60_000 });
  return { code: r.status, aus: r.stdout + r.stderr };
}

beforeEach(() => {
  t = mkdtempSync(path.join(tmpdir(), "w226-"));
  verz = path.join(t, "app"); stub = path.join(t, "stub"); heim = path.join(t, "heim");
  schreibe(path.join(verz, "compose.yml"), "services: {}\n");
  schreibe(path.join(verz, "compose.override.yml"), `services:\n  centric-dp-web:\n    image: ${ALT}\n`);
  schreibe(path.join(verz, ".env"), "CENTRIC_PFEFFER=GEHEIMWERT-nur-zum-pruefen\nCENTRIC_VERTRAUTE_PROXYS=10.0.0.2\n", 0o600);
  schreibe(path.join(verz, "FREIGEGEBENE-IMAGES.md"), sperrliste());
  schreibe(path.join(verz, "data/centric/a.json"), "{}");
  schreibe(path.join(verz, "zustand/epoche.json"), "1");
  schreibe(path.join(stub, "web/image"), ID_ALT);
  schreibe(path.join(stub, "web/status"), "running");
  schreibe(path.join(stub, "web/health"), "healthy");
  schreibe(path.join(stub, "bilder", ALT_TAG, "id"), ID_ALT);
  schreibe(path.join(stub, "bilder", ALT_TAG, "label"), ALTREV);
  /* H2: Der Schalter bekommt immer das vom Tor gebaute Bild; hier liegt es schon lokal. */
  schreibe(path.join(stub, "bilder", ID_NEU.slice(7), "id"), ID_NEU);
  schreibe(path.join(stub, "bilder", ID_NEU.slice(7), "label"), COMMIT);
  schreibe(path.join(t, "bin/docker"), DOCKER, 0o755);
  schreibe(path.join(t, "bin/curl"), CURL, 0o755);
  konfig = path.join(heim, ".config/centric-sicherung/env");
  schreibe(konfig, `CENTRIC_PROD_IMAGE=${ID_ALT}\n`, 0o600);
  schreibe(path.join(heim, "centric-sicherung/sicherung-ausser-haus.sh"),
    `echo "sicherung $(cat "$1")" >>"$STUB_DIR/aufrufe.log"\n[ -f "$STUB_DIR/sicherung_fehler" ] && exit 1\ngrep -q ${ID_NEU} "$1" && [ -f "$STUB_DIR/sicherung_danach_fehler" ] && exit 1\nexit 0\n`);
  schreibe(path.join(heim, "centric-sicherung/wiederherstellung-probe.sh"),
    `echo probe >>"$STUB_DIR/aufrufe.log"\n[ -f "$STUB_DIR/wiederherstellung_fehler" ] && exit 1\nexit 0\n`);
  schreibe(path.join(t, "quelle/Dockerfile"), "FROM node:22-alpine@sha256:abc AS bauen\n");
  schreibe(path.join(t, "quelle/docs/nachweis.md"), "Datenverträglichkeit: synthetischer Nachweis\n");
  /* ED-7 A: Standard ist eine gültige Erklärung gegenüber der laufenden Revision (Label des alten Bilds). */
  schreibe(path.join(t, "quelle", DATENSTAND), erklaerung());
  archiv = path.join(t, "quelle.tar");
  archivNeu();
  cpSync(path.join(VORLAGE, "spiegel.git"), path.join(t, "spiegel.git"), { recursive: true });
  env = {
    PATH: `${path.join(t, "bin")}:${process.env.PATH}`, HOME: heim, STUB_DIR: stub, CENTRIC_VERZ: verz, CENTRIC_QUELLARCHIV: archiv, CENTRIC_BILD_ID: ID_NEU, CENTRIC_SPIEGEL: path.join(t, "spiegel.git"),
    CENTRIC_PROBE_RUHE: "0", CENTRIC_TAKT: "0.05", CENTRIC_MINDEST_FREI: "1", CENTRIC_NACHBEOBACHTUNG: "0",
  };
});
afterEach(() => rmSync(t, { recursive: true, force: true }));
afterAll(() => rmSync(VORLAGE, { recursive: true, force: true }));

/* Produktion unverändert: alter Verweis, altes Bild läuft, nie ein `up`. */
function unveraendert() {
  expect(override()).toContain(`image: ${ALT}`);
  expect(laeuft()).toEqual({ bild: ID_ALT, status: "running" });
  expect(aufrufe()).not.toMatch(/compose .* up /);
}
function ohneReste() {
  expect(readdirSync(heim).filter((n) => n.startsWith("deploy-arbeit"))).toEqual([]);
}

describe.skipIf(!LINUX)("vps-deploy.sh: Trockenlauf", () => {
  it.each([["ohne Schalter", ""], ["--trocken", "--trocken"]])("ändert nichts (%s)", (_n, modus) => {
    const vorher = abbild(t, ["aufrufe.log"]);
    const r = lauf(modus);
    expect(r.aus).toContain("TROCKENLAUF");
    expect(r.code).toBe(0);
    expect(abbild(t, ["aufrufe.log"])).toEqual(vorher);
    expect(aufrufe()).not.toMatch(/docker (build|tag|stop|rm|exec)|docker run (?![^\n]*--entrypoint test )|compose .* (up|stop|start) |^sicherung/m);   // nur die lesende Schutzprobe (ZM-E2 B) läuft
  });
});

describe.skipIf(!LINUX)("vps-deploy.sh: Erfolg", () => {
  it("hält die Reihenfolge ein, stellt um und protokolliert ohne Werte", () => {
    const r = lauf();
    expect(r.aus).toContain("Ausgeliefert");
    expect(r.code).toBe(0);
    const a = aufrufe();
    expect(a).not.toMatch(/docker build /);
    const stellen = [/docker tag /, /run -d --name centric-probe-neu/, /run -d --name centric-probe-rueck/, /^sicherung /m,
      /compose .* stop /, /compose .* up -d --pull never --force-recreate/].map((m) => a.search(m));
    expect(stellen.every((s) => s >= 0)).toBe(true);
    expect([...stellen].sort((x, y) => x - y)).toEqual(stellen);
    expect(override()).toContain(`image: ${NEU}`);
    expect(laeuft().bild).toBe(ID_NEU);
    expect(lies(konfig)).toContain(`CENTRIC_PROD_IMAGE=${ID_NEU}`);
    const satz = readdirSync(verz).find((n) => n.startsWith(".vor-"));
    expect(statSync(path.join(verz, satz)).mode & 0o777).toBe(0o700);
    expect(lies(path.join(verz, satz, "compose.override.yml"))).toContain(ALT);
    const p = lies(path.join(verz, protokolldatei()));
    expect(p).toContain("Registry-Digest: keiner");
    expect(p + r.aus).not.toContain("GEHEIMWERT");
    ohneReste();
  });

  /* BR-Ha: nach erfolgreicher Lieferung gilt der Rückwegsatz als verbraucht (technisch: umbenannt), nicht erst im R0-Fall. */
  it("kennzeichnet den Rückwegsatz nach der Lieferung als verbraucht", () => {
    const r = lauf();
    expect(r.code, r.aus).toBe(0);
    const saetze = readdirSync(verz).filter((n) => n.startsWith(".vor-"));
    expect(saetze).toHaveLength(1);
    expect(saetze[0]).toMatch(/\.verbraucht$/);
    expect(statSync(path.join(verz, saetze[0])).isDirectory()).toBe(true);
    expect(lies(path.join(verz, saetze[0], "compose.override.yml"))).toContain(ALT);   // nichts gelöscht, Inhalt unverändert
    expect(r.aus).toMatch(/Rückwegsatz als verbraucht gekennzeichnet — nicht zurückspielen/);
    expect(lies(path.join(verz, "betrieb-protokoll.log"))).toContain("rueckwegsatz verbraucht");
  });

  it("scheitert das Umbenennen des Rückwegsatzes, gilt die Lieferung trotzdem als erfolgreich (Hinweis, Satz bleibt)", () => {
    schreibe(path.join(t, "bin/mv"), `#!/usr/bin/env bash\nfor a in "$@"; do [[ "$a" == *.verbraucht ]] && { echo "mv: Umbenennen verboten (Attrappe)" >&2; exit 1; }; done\nexec /bin/mv "$@"\n`, 0o755);
    const r = lauf();
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toContain("Ausgeliefert");
    expect(r.aus).toMatch(/Hinweis: Rückwegsatz nicht umbenennbar — nicht zurückspielen: \S*\.vor-/);
    const saetze = readdirSync(verz).filter((n) => n.startsWith(".vor-"));
    expect(saetze).toHaveLength(1);
    expect(saetze[0]).not.toMatch(/verbraucht/);
    expect(laeuft().bild).toBe(ID_NEU);
    expect(lies(path.join(verz, "betrieb-protokoll.log"))).toMatch(/erfolgreich commit=[\s\S]*rueckwegsatz nicht als verbraucht umbenennbar/);
  });
});

describe.skipIf(!LINUX)("vps-deploy.sh: Abbruch vor dem Wechsel", () => {
  const faelle = [
    ["falsche Archivsumme", () => { summe = "0".repeat(64); }],
    ["leerer Pfeffer", () => schreibe(path.join(verz, ".env"), "CENTRIC_VERTRAUTE_PROXYS=x\n")],
    ["zwei image-Zeilen", () => schreibe(path.join(verz, "compose.override.yml"), `    image: ${ALT}\n    image: ${ALT}\n`)],
    ["altes Bild fehlt", () => rmSync(path.join(stub, "bilder", ALT_TAG), { recursive: true })],
    ["Dienst nicht healthy", () => schreibe(path.join(stub, "web/health"), "unhealthy")],
    ["schon vorher nicht erreichbar", () => fehlerfall("gesund_immer")],
    ["Sicherungskonfig zeigt auf anderes Bild", () => schreibe(konfig, "CENTRIC_PROD_IMAGE=sha256:xx\n")],
    ["Sicherungsskript fehlt", () => rmSync(path.join(heim, "centric-sicherung/wiederherstellung-probe.sh"))],
    ["Bild des Tors fehlt lokal", () => rmSync(path.join(stub, "bilder", ID_NEU.slice(7)), { recursive: true })],
    ["Bild nicht benennbar", () => fehlerfall("tag_fehler")],
    ["Revision-Label falsch", () => schreibe(path.join(stub, "bilder", ID_NEU.slice(7), "label"), "falsch")],
    ["Tag mit fremder Revision vorhanden", () => { schreibe(path.join(stub, "bilder", NEU_TAG, "id"), "sha256:" + "d1".repeat(32)); schreibe(path.join(stub, "bilder", NEU_TAG, "label"), "x"); }],
    ["Probe neu: Start", () => fehlerfall("run_fehler_neu")],
    ["Probe neu: Smoke", () => fehlerfall("smoke_neu")],
    ["Probe neu: Bestand unlesbar", () => fehlerfall("lesen_neu")],
    ["Probe neu: Fehler im Log", () => fehlerfall("probe_log_neu")],
    ["Probe neu: Exitcode", () => fehlerfall("exit_neu")],
    ["Probe alt (Rückweg) unlesbar", () => fehlerfall("lesen_rueck")],
    ["Sicherung scheitert", () => fehlerfall("sicherung_fehler")],
    ["Wiederherstellungsprobe scheitert", () => fehlerfall("wiederherstellung_fehler")],
  ];
  it.each(faelle)("%s: Exit 4, Dienst unberührt", (name, stelle) => {
    stelle();
    const vorher = override();
    const r = lauf();
    expect(r.code, r.aus).toBe(4);
    expect(override()).toBe(vorher);
    expect(laeuft().bild).toBe(ID_ALT);
    expect(aufrufe()).not.toMatch(/compose .* (up|stop) /);
    expect(r.aus).not.toContain("GEHEIMWERT");
    ohneReste();
  });

  it("nur eine Auslieferung zugleich", () => {
    const r = spawnSync("flock", [path.join(verz, ".deploy.lock"), "bash", VPS, COMMIT, summe, "--ausfuehren"], { env, encoding: "utf8" });
    expect(r.status).toBe(4);
    expect(aufrufe()).toBe("");
  });

  it("Symlink als .deploy.lock wird in vps-deploy.sh abgelehnt (Exit 4)", () => {
    const ziel = path.join(t, "echt.lock");
    schreibe(ziel, "");
    symlinkSync(ziel, path.join(verz, ".deploy.lock"));
    const r = lauf();
    expect(r.code, r.aus).toBe(4);
    expect(r.aus).toContain("Verweis");
    expect(aufrufe()).toBe("");
  });

  it("r0_anhalten führt abschalten.sh unter der gehaltenen fd-9-Sperre von vps-deploy.sh wirklich aus", () => {
    fehlerfall("unhealthy_neu");
    const r = lauf();
    expect(r.code, r.aus).toBe(7);
    const logs = readdirSync(path.join(heim, "deploy-logs")).filter((f) => f.startsWith("deploy-"));
    expect(logs).toHaveLength(1);
    const logInhalt = lies(path.join(heim, "deploy-logs", logs[0]));
    expect(logInhalt).toContain("R0 erreicht: centric-dp-web ist angehalten und bleibt es.");
    expect(logInhalt).not.toMatch(/ohne aktive Sperre|läuft bereits/);
  });

  it.each([["compose stop scheitert", "stop_fehler"], ["Härtung der neuen Konfiguration", "haertung_config_neu"]])(
    "nach dem Anhalten (%s): alter Stand läuft wieder, kein up", (_n, fall) => {
      fehlerfall(fall);
      const r = lauf();
      expect(r.code, r.aus).toBe(4);
      unveraendert();
    });

  it("alter Stand startet nicht wieder: Exit 8", () => {
    fehlerfall("haertung_config_neu"); fehlerfall("start_fehler");
    expect(lauf().code).toBe(8);
  });
});

describe.skipIf(!LINUX)("vps-deploy.sh: nach dem Start des neuen Bildes nur R0, nie ein Rückweg", () => {
  const faelle = [
    ["compose up scheitert", "up_fehler_neu"],
    ["nicht healthy", "unhealthy_neu"],
    ["falsche Bild-ID", "id_falsch_neu"],
    ["Härtung im Container", "haertung_container_neu"],
    ["Smoke", "smoke_neu_web"],
    ["/gesund nicht ok", "gesund_neu"],
    ["Startseite 502", "seite_neu"],
    ["Fehler im Log", "logs_neu", "Error: GEHEIMWERT-aus-dem-Log\n"],
    ["X-Forwarded-For-Warnung", "logs_neu", "WARNUNG: Anfrage mit X-Forwarded-For ohne Liste\n"],
    ["Log nicht lesbar", "logs_kaputt_neu"],
    ["Neustarts", "restarts_neu"],
    ["Abbruchsignal während des Wechsels", "signal_neu"],
  ];
  it.each(faelle)("%s: R0 (Dienst aus), kein Rückweg, Bildzeile und Konfiguration auf dem neuen Stand, zustand/ und data/ bleiben", (name, fall, inhalt) => {
    if (fall === "smoke_neu_web") {
      /* Smoke nur im laufenden Dienst scheitern lassen, nicht schon in der Probe. */
      schreibe(path.join(t, "bin/docker"), DOCKER.replace("neu && f smoke_neu && exit 1", "neu && f smoke_neu_web && exit 1"), 0o755);
    }
    fehlerfall(fall, inhalt);
    const r = lauf();
    expect(r.code, r.aus).toBe(7);
    expect(r.aus).toContain("R0 erreicht");
    expect(r.aus).not.toContain("Rückweg erreicht");
    expect(override()).toContain(`image: ${NEU}`);
    expect(laeuft()).toEqual({ bild: ID_NEU, status: "exited" });
    expect(lies(path.join(verz, "zustand/vom-neuen-bild"))).toBe("neu\n");
    expect(lies(path.join(verz, "data/vom-neuen-bild"))).toBe("neu\n");
    expect(lies(konfig)).toContain(`CENTRIC_PROD_IMAGE=${ID_NEU}`);
    expect(lies(path.join(verz, protokolldatei()))).toContain("FEHLGESCHLAGEN");
    expect(lies(path.join(verz, protokolldatei())) + r.aus).not.toContain("GEHEIMWERT");
    /* genau ein Start (der des neuen Bildes), nie ein Start des alten danach */
    const a = aufrufe();
    expect(a.match(/compose .* up -d --pull never --force-recreate/g)).toHaveLength(1);
    expect(a.slice(a.indexOf("up -d --pull never --force-recreate"))).not.toMatch(/compose .* (start|up) /);
    /* Rückwegsatz als verbraucht gekennzeichnet, keiner mehr unter dem Namen .vor-<Stempel> */
    expect(readdirSync(verz).filter((n) => n.startsWith(".vor-")).every((n) => n.endsWith(".verbraucht"))).toBe(true);
    expect(readdirSync(verz).some((n) => n.endsWith(".verbraucht"))).toBe(true);
    expect(r.aus).toContain("NICHT zurückspielen");
    ohneReste();
  });

  it("R0 nicht sicher erreicht (Anhalten wirkungslos): Exit 8 mit Hinweis, kein Start des alten Bildes", () => {
    fehlerfall("unhealthy_neu"); fehlerfall("stop_wirkungslos_nach_neu");
    const r = lauf();
    expect(r.code, r.aus).toBe(8);
    expect(r.aus).toContain("R0 NICHT sicher erreicht");
    expect(laeuft().bild).toBe(ID_NEU);
    expect(override()).toContain(`image: ${NEU}`);
    expect(aufrufe().match(/compose .* up /g)).toHaveLength(1);
  });

  it("Sicherung nach dem Wechsel scheitert: Bild bleibt, Exit 3", () => {
    fehlerfall("sicherung_danach_fehler");
    const r = lauf();
    expect(r.code, r.aus).toBe(3);
    expect(laeuft().bild).toBe(ID_NEU);
  });

  it("kein Skript kopiert je nach zustand/ oder data/ zurück", () => {
    const quelle = lies(VPS);
    const schreibend = quelle.split("\n").filter((z) => /^\s*[^#]*\b(cp|mv|rsync|tar -x)/.test(z));
    expect(schreibend.length).toBeGreaterThan(0);
    for (const z of schreibend) expect(z).not.toMatch(/\$V\/(zustand|data)|(zustand|data)"?\s*($|\|\||&&)/);
  });
});

describe.skipIf(!LINUX)("vps-deploy.sh: Vorprüfung und Bau, je Sperre einzeln", () => {
  const liste = (...z) => schreibe(path.join(verz, "FREIGEGEBENE-IMAGES.md"), sperrliste(...z));
  /* [Name, Vorbereitung, Meldung, zusätzliche Umgebung] — jeweils Exit 4 VOR der Probe. */
  const faelle = [
    ["IMAGE_DIGEST gesetzt", () => {}, "IMAGE_DIGEST", { IMAGE_DIGEST: "x" }],
    ["neues Tag schon eingetragen", () => {
      schreibe(path.join(verz, "compose.override.yml"), `services:\n  centric-dp-web:\n    image: ${NEU}\n`);
      schreibe(path.join(stub, "bilder", NEU_TAG, "id"), ID_NEU); schreibe(path.join(stub, "bilder", NEU_TAG, "label"), COMMIT);
      schreibe(path.join(stub, "web/image"), ID_NEU); schreibe(konfig, `CENTRIC_PROD_IMAGE=${ID_NEU}\n`, 0o600);
    }, "bereits eingetragen"],
    ["laufendes Bild passt nicht zur Override-Datei", () => schreibe(path.join(stub, "web/image"), "sha256:" + "b1".repeat(32)), "passt nicht zu compose.override.yml"],
    ["Härtung der laufenden Konfiguration", () => fehlerfall("haertung_config_alt"), "Härtung der aktuellen Konfiguration"],
    ["zu wenig Platz", () => schreibe(path.join(t, "bin/df"), "#!/usr/bin/env bash\necho 'Filesystem 1-blocks Used Available Capacity Mounted'\necho 'x 1000 900 100 90% /'\n", 0o755), "zu wenig Platz", { CENTRIC_MINDEST_FREI: "999999999999" }],
    ["neues Bild gleicht dem alten", () => {
      schreibe(path.join(stub, "bilder", ID_ALT.slice(7), "id"), ID_ALT); schreibe(path.join(stub, "bilder", ID_ALT.slice(7), "label"), COMMIT);
    }, "gleicht dem alten", { CENTRIC_BILD_ID: ID_ALT }],
    ["Sperrliste fehlt", () => rmSync(path.join(verz, "FREIGEGEBENE-IMAGES.md")), "Sperrliste fehlt"],
    ["Sperrliste leer", () => schreibe(path.join(verz, "FREIGEGEBENE-IMAGES.md"), ""), "Sperrliste fehlt"],
    ["Sperrliste ungültig", () => liste("| sha256:kaputt |"), "ungültig"],
    ["Commit gesperrt", () => liste(gesperrt("sha256:" + "ee".repeat(32), COMMIT)), "Commit ist gesperrt"],
    ["neues Bild gesperrt", () => liste(gesperrt(ID_NEU, "8".repeat(40))), "neues Bild ist gesperrt"],
    ["Rückwegbild gesperrt", () => liste(gesperrt(ID_ALT, "8".repeat(40))), "Rückwegbild"],
    ["Commit des Rückwegbilds gesperrt", () => liste(gesperrt("sha256:" + "ee".repeat(32), ALTREV)), "Rückwegbild"],
    ["Commit schon einmal umgeschaltet", () => schreibe(path.join(verz, "deploy-verwendet.txt"), `${COMMIT} 20000101T000000Z\n`), "schon einmal"],
  ];
  it.each(faelle)("%s: Exit 4, keine Probe, kein Anhalten", (_n, stelle, meldung, extra) => {
    stelle();
    const r = lauf("--ausfuehren", extra);
    expect(r.code, r.aus).toBe(4);
    expect(r.aus).toContain(meldung);
    expect(aufrufe()).not.toMatch(/docker run (?![^\n]*--entrypoint test )|compose .* (up|stop) /);   // höchstens die lesende Schutzprobe
  });

  it("fest eingebaute Sperre gilt auch ohne Listeneintrag", () => {
    const r = spawnSync("bash", [VPS, "64d08a4957c5374e1f04c17be2b75162c07573d2", summe, "--ausfuehren"], { env, encoding: "utf8" });
    expect(r.status).toBe(4);
    expect(r.stdout).toContain("P0-0");
    expect(aufrufe()).not.toMatch(/docker (build|tag|run) /);
  });

  it("zweiter Lauf desselben Commits wird auch nach einem R0 abgelehnt", () => {
    fehlerfall("unhealthy_neu");
    expect(lauf().code).toBe(7);
    rmSync(path.join(stub, "unhealthy_neu"));
    const r = lauf();
    expect(r.code, r.aus).toBe(4);
    expect(r.aus).toContain("schon einmal");
  });

  it("Trockenlauf nennt den laufenden Commit", () => {
    expect(lauf("--trocken").aus).toMatch(new RegExp(`^LAUFEND ${ALTREV}$`, "m"));
  });
});

describe.skipIf(!LINUX)("vps-deploy.sh: Anhalten, Rückwegsatz, Signale", () => {
  it("Dienst läuft trotz stop: Abbruch, kein Wechsel", () => {
    fehlerfall("stop_wirkungslos");
    const r = lauf();
    expect(r.code, r.aus).toBe(4);
    expect(r.aus).toContain("läuft trotz stop");
    unveraendert();
  });

  it("Rückwegsatz weicht vom Original ab: Abbruch, kein Wechsel", () => {
    schreibe(path.join(t, "bin/cp"), `#!/usr/bin/env bash\n/bin/cp "$@" || exit $?\nz="\${@: -1}"\n[[ "$z" == */.vor-*/ ]] && echo kaputt >>"$z/data/centric/a.json"\nexit 0\n`, 0o755);
    const r = lauf();
    expect(r.code, r.aus).toBe(4);
    expect(r.aus).toContain("data weicht ab");
    unveraendert();
  });

  it("alter Stand startet mit anderem Bild: Exit 8", () => {
    fehlerfall("haertung_config_neu"); fehlerfall("start_falsches_bild");
    const r = lauf();
    expect(r.code, r.aus).toBe(8);
    expect(r.aus).toContain("ALTER STAND STARTET NICHT");
  });

  it("Signal nach dem Anhalten: alter Stand läuft wieder (Exit 4)", () => {
    fehlerfall("signal_stop");
    const r = lauf();
    expect(r.code, r.aus).toBe(4);
    expect(r.aus).toContain("alter Stand läuft wieder");
    unveraendert();
  });

  it("nach dem Fehlschlag wird das alte Bild nie gestartet (ein Signalhaken für den Rückweg wird nie erreicht)", () => {
    fehlerfall("unhealthy_neu"); fehlerfall("signal_rueckweg");
    const r = lauf();
    expect(r.code, r.aus).toBe(7);
    expect(r.aus).toContain("R0 erreicht");
    expect(aufrufe().match(/compose .* up /g)).toHaveLength(1);
  });

  it("SIGHUP (abgerissene Verbindung) wird ignoriert", () => {
    fehlerfall("hup_neu");
    const r = lauf();
    expect(r.code, r.aus).toBe(0);
    expect(laeuft().bild).toBe(ID_NEU);
  });

  it("in alt_starten und rueckweg steht der Trap vor dem Phasenwechsel", () => {
    for (const name of ["alt_starten", "rueckweg"]) {
      const rumpf = lies(VPS).split(`\n${name}() {`)[1].split("\n}")[0];
      expect(rumpf.indexOf("trap '' INT TERM")).toBeGreaterThan(-1);
      expect(rumpf.indexOf("trap '' INT TERM")).toBeLessThan(rumpf.indexOf('PHASE="fertig"'));
    }
  });
});

describe.skipIf(!LINUX)("vps-deploy.sh: Rückwegsatz (F14d)", () => {
  const satz = () => readdirSync(verz).find((n) => /^\.vor-/.test(n));
  const schluessel = (inhalt = "k".repeat(48)) => schreibe(path.join(heim, ".config/centric-sicherung/kopien.schluessel"), inhalt, 0o600);
  const kopien = () => readdirSync(verz).filter((n) => n.endsWith(".tar.gpg")).sort();

  it("Verzeichnisse 700, Dateien 600; ohne Schlüssel offen benannt, kein Schlüssel angelegt", () => {
    const r = lauf();
    expect(r.code, r.aus).toBe(0);
    for (const [pfad] of Object.entries(abbild(path.join(verz, satz())))) {
      expect(statSync(pfad).mode & 0o777, pfad).toBe(pfad.endsWith("/") ? 0o700 : 0o600);
    }
    expect(r.aus).toContain("Kopienschlüssel fehlt");
    expect(r.aus).toMatch(/Frist bis \d{4}-\d{2}-\d{2}/);
    expect(existsSync(path.join(heim, ".config/centric-sicherung/kopien.schluessel"))).toBe(false);
    expect(kopien()).toEqual([]);
  });

  it("mit Schlüssel: verschlüsselte Fassung geprüft; Klartext, data/, zustand/ und alte Sätze bleiben", () => {
    schluessel();
    schreibe(path.join(verz, ".vor-20000101T000000Z/data/x"), "alt");
    const r = lauf();
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toContain("verschlüsselt und gegen den Klartext geprüft");
    expect(kopien().map((n) => n.split(".vor-")[0])).toEqual([".env", "compose.override.yml", "data", "zustand"]);
    expect(r.aus).toContain("über der Frist: 1 ");
    for (const n of [".vor-20000101T000000Z/data/x", "data/centric/a.json", "zustand/epoche.json"]) expect(existsSync(path.join(verz, n)), n).toBe(true);
    expect(readdirSync(verz).filter((n) => n.startsWith(".vor-") && statSync(path.join(verz, n)).isDirectory())).toHaveLength(2);
  }, 60_000);

  it("Verschlüsselung scheitert: Bild bleibt, Exit 3", () => {
    schluessel("zu kurz");
    const r = lauf();
    expect(r.code, r.aus).toBe(3);
    expect(laeuft().bild).toBe(ID_NEU);
    expect(r.aus).toContain("nur im Klartext");
  });
});

describe.skipIf(!LINUX)("vps-deploy.sh: Mutationslücken (W234)", () => {
  it("deploy-verwendet.txt nicht lesbar: Abbruch vor Benennen und Probe", () => {
    mkdirSync(path.join(verz, "deploy-verwendet.txt")); // grep endet mit 2, nicht mit „nicht gefunden“
    const r = lauf();
    expect(r.code, r.aus).toBe(4);
    expect(r.aus).toContain("nicht lesbar");
    expect(aufrufe()).not.toMatch(/docker (build|tag|run) |compose .* (up|stop) /);
  });

  it("nach „sichern“ läuft „pruefen“ gegen den Klartext; scheitert der Vergleich: Exit 3", () => {
    schreibe(path.join(heim, ".config/centric-sicherung/kopien.schluessel"), "k".repeat(48), 0o600);
    const werkzeug = path.join(t, "kopien.sh");
    schreibe(werkzeug, `echo "kopien $1" >>"$STUB_DIR/aufrufe.log"\n[ "$1" = vergleichen ] && exit 1\nexec bash "${path.join(WURZEL, "deploy/sicherung/kopien-verschluesseln.sh")}" "$@"\n`);
    const r = lauf("--ausfuehren", { CENTRIC_KOPIEN_WERKZEUG: werkzeug });
    expect(r.code, r.aus).toBe(3);
    expect(r.aus).toContain("nur im Klartext");
    const a = aufrufe();
    expect(a).toContain("kopien vergleichen");
    expect(a.lastIndexOf("kopien verschluesseln")).toBeLessThan(a.indexOf("kopien vergleichen"));
  }, 60_000);

  it.each(["0", "1000", "01", "-1", "14d"])("CENTRIC_RUECKWEG_FRIST_TAGE=%s: Aufruffehler, nichts angefasst", (wert) => {
    const r = lauf("--ausfuehren", { CENTRIC_RUECKWEG_FRIST_TAGE: wert });
    expect(r.code, r.aus).toBe(2);
    expect(r.aus).toContain("1 bis 999");
    expect(aufrufe()).toBe("");
  });

  it.each(["1", "999"])("CENTRIC_RUECKWEG_FRIST_TAGE=%s: Randwert gilt", (wert) => {
    const r = lauf("--trocken", { CENTRIC_RUECKWEG_FRIST_TAGE: wert });
    expect(r.code, r.aus).toBe(0);
  });
});

describe.skipIf(!LINUX)("koordinator.sh: nur Vorschau, Ausführung stillgelegt (E-DEPLOY-1a, H2)", () => {
  let repo, sha, fern;
  const tag = (plus = 0) => new Date(Date.now() + plus * 86400_000).toISOString().slice(0, 10); // zeit-ok: die geprüften Shell-Skripte lesen die echte Uhr (date), Fristen relativ dazu
  const freiZeile = (c = sha, plus = 0) => `DEPLOY-FREIGABE: ${c} bis=${tag(plus)}`;
  const schiebe = (text) => { git("add", "-A"); git("commit", "-qm", text); git("push", "-q", "origin", "HEAD:zweig"); git("fetch", "-q", "origin"); };
  const git = (...a) => execFileSync("git", ["-C", repo, "-c", "user.name=T", "-c", "user.email=t@example.invalid", ...a], { encoding: "utf8" }).trim();
  const freigeben = (zeilen) => {
    schreibe(path.join(repo, "docs/acc45/ENTSCHEIDUNG-BETREIBER-2000-01-01.md"), zeilen.join("\n") + "\n");
    git("add", "-A"); git("commit", "-qm", "freigabe"); git("push", "-q", "origin", "HEAD:zweig"); git("fetch", "-q", "origin");
  };
  const k = (modus, commit = sha) => {
    const r = spawnSync("bash", [KOORD, commit, ...(modus ? [modus] : [])], {
      env: { ...env, HOME: fern, CENTRIC_REPO: repo, CENTRIC_ZWEIG: "origin/zweig", CENTRIC_DEPLOY_ZIEL: "attrappe" }, encoding: "utf8", timeout: 60_000 });
    return { code: r.status, aus: r.stdout + r.stderr };
  };

  beforeEach(() => {
    repo = path.join(t, "repo"); fern = path.join(t, "fern");
    mkdirSync(fern, { recursive: true });
    execFileSync("git", ["init", "-q", "--bare", path.join(t, "origin.git")]);
    execFileSync("git", ["init", "-q", repo]);
    git("remote", "add", "origin", path.join(t, "origin.git"));
    schreibe(path.join(repo, "deploy/FREIGEGEBENE-IMAGES.md"), sperrliste());
    schiebe("basis");
    schreibe(path.join(repo, "stand.txt"), "stand");
    git("add", "-A"); git("commit", "-qm", "stand"); git("push", "-q", "origin", "HEAD:zweig"); git("fetch", "-q", "origin");
    sha = git("rev-parse", "HEAD");
    schreibe(path.join(t, "bin/ssh"), `#!/usr/bin/env bash\necho "ssh" >>"$STUB_DIR/aufrufe.log"\n`, 0o755);
  });

  it("Trockenlauf ist Vorgabe: kein ssh, kein fetch, keine Datei", () => {
    const vorher = abbild(t);
    const r = k("");
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toContain("TROCKENLAUF");
    expect(abbild(t)).toEqual(vorher);
  });

  it.each(["--ausfuehren", "--pruefen"])("%s endet trotz gültiger Freigabe fest mit „stillgelegt“ (2): kein ssh, keine Datei", (modus) => {
    freigeben([freiZeile()]);
    const vorher = abbild(t);
    const r = k(modus);
    expect(r.code, r.aus).toBe(2);
    expect(r.aus).toContain("stillgelegt");
    expect(aufrufe()).toBe("");
    expect(abbild(t)).toEqual(vorher);
  });

  it("das Skript enthält keinen Weg zum VPS mehr (kein ssh, kein archive, kein fetch)", () => {
    const code = lies(KOORD).split("\n").filter((z) => !z.trimStart().startsWith("#")).join("\n");
    expect(code).not.toMatch(/\b(ssh|scp|rsync)\b|g (archive|fetch)|CENTRIC_DEPLOY_ZIEL/);
  });

  it.each([
    ["ohne Freigabe", () => []],
    ["abgelaufen", () => [`DEPLOY-FREIGABE: ${sha} bis=2000-01-01`]],
    ["widerrufen", () => [freiZeile(), `DEPLOY-FREIGABE-WIDERRUF: ${sha}`]],
    ["für anderen Commit", () => [freiZeile(COMMIT)]],
    ["Zeile mit Zusatz", () => [`${freiZeile()} vielleicht`]],
    ["Frist über 72 h", () => [freiZeile(sha, 3)]],
    ["Frist 2999", () => [`DEPLOY-FREIGABE: ${sha} bis=2999-01-01`]],
  ])("Anzeige %s: Freigabe nein", (_n, zeilen) => {
    if (zeilen().length) freigeben(zeilen());
    const r = k("--trocken");
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toContain("Freigabe: nein");
    expect(aufrufe()).toBe("");
  });

  it("Commit nicht auf dem Zweig oder Zweigname statt Commit: abgelehnt", () => {
    schreibe(path.join(repo, "neu.txt"), "x"); git("add", "-A"); git("commit", "-qm", "nur lokal");
    expect(k("--trocken", git("rev-parse", "HEAD")).code).toBe(4);
    expect(k("--trocken", "main").code).toBe(2);
    expect(aufrufe()).toBe("");
  });

  it("Frist übermorgen gilt noch", () => {
    freigeben([freiZeile(sha, 2)]);
    expect(k("--trocken").aus).toContain(`Freigabe: bis ${tag(2)}`);
  });

  it("Freigabe in einem Unterverzeichnis zählt nicht", () => {
    schreibe(path.join(repo, "docs/acc45/ENTSCHEIDUNG-BETREIBER-x/y.md"), freiZeile() + "\n");
    schiebe("unterverzeichnis");
    expect(k("--trocken").aus).toContain("Freigabe: nein");
  });

  it("freigegebener Commit außerhalb des Zweigs wird abgelehnt", () => {
    git("checkout", "-qb", "seite"); schreibe(path.join(repo, "seite.txt"), "x"); git("add", "-A"); git("commit", "-qm", "seite");
    const seite = git("rev-parse", "HEAD");
    git("checkout", "-q", "-");
    freigeben([freiZeile(seite)]);
    const r = k("--trocken", seite);
    expect(r.code, r.aus).toBe(4);
    expect(r.aus).toContain("liegt nicht auf");
    expect(aufrufe()).toBe("");
  });

  it.each([
    ["Commit gesperrt (Sperre erst nach dem Commit eingetragen)", () => sperrliste(gesperrt("sha256:" + "ee".repeat(32), sha)), "Commit ist gesperrt"],
    ["Sperrliste leer", () => "", "ungültig oder leer"],
    ["Sperrliste ungültig", () => sperrliste("| sha256:kaputt |"), "ungültig"],
    ["Sperrliste fehlt", () => null, "nicht lesbar"],
  ])("%s: abgelehnt trotz Freigabe, kein ssh", (_n, inhalt, meldung) => {
    const datei = path.join(repo, "deploy/FREIGEGEBENE-IMAGES.md");
    const neu = inhalt();
    if (neu === null) rmSync(datei); else schreibe(datei, neu);
    freigeben([freiZeile()]);
    for (const modus of ["", "--trocken"]) {
      const r = k(modus);
      expect(r.code, r.aus).toBe(4);
      expect(r.aus).toContain(meldung);
    }
    for (const modus of ["--pruefen", "--ausfuehren"]) expect(k(modus).code).toBe(2);
    expect(aufrufe()).toBe("");
  });
});

describe("deploy.yml liefert nicht aus (E-DEPLOY-1a, H2)", () => {
  const yaml = createRequire(import.meta.url)("js-yaml");
  const text = () => lies(path.join(WURZEL, ".github/workflows/deploy.yml"));
  const befunde = (quelle) => {
    const wf = yaml.load(quelle), f = [];
    for (const [name, job] of Object.entries(wf.jobs)) {
      if (job.environment) f.push(`${name}: Umgebung`);
      if (/\bssh\b|DEPLOY_SSH_KEY|DEPLOY_HOST/.test(JSON.stringify(job))) f.push(`${name}: ssh`);
    }
    if (!String(wf.jobs.bild?.if).includes("github.ref == 'refs/heads/main'")) f.push("bild: nicht auf main beschränkt");
    for (const e of Object.keys(wf.on.workflow_dispatch.inputs)) if (e !== "bauen") f.push(`Eingabe ${e}`);
    return f;
  };
  it("kein Auslieferungsjob, kein ssh, Bau nur von main", () => {
    expect(befunde(text())).toEqual([]);
  });
  it("die Regel fällt bei Rückkehr des Wegs auf", () => {
    expect(befunde(text().replace(" && github.ref == 'refs/heads/main'", ""))).toHaveLength(1);
    expect(befunde(text() + "  vps:\n    environment: produktion\n    steps:\n      - run: ssh x y\n")).toHaveLength(2);
  });

  it("REL-2: Concurrency, kein latest-Tag, provenance mode=max, SBOM, Digest-Zusammenfassung und persist-credentials: false", () => {
    const wf = yaml.load(text());
    expect(wf.concurrency).toEqual({
      group: "auslieferung-${{ github.ref }}",
      "cancel-in-progress": false,
    });
    expect(Object.keys(wf.on)).toEqual(["workflow_dispatch"]);
    const checkout = wf.jobs.bild.steps.find((s) => String(s.uses).startsWith("actions/checkout@"));
    expect(checkout.with?.["persist-credentials"]).toBe(false);
    const meta = wf.jobs.bild.steps.find((s) => String(s.uses).startsWith("docker/metadata-action@"));
    expect(meta.with.tags).toContain("type=sha,format=long,prefix=");
    expect(meta.with.tags).not.toContain("latest");
    const push = wf.jobs.bild.steps.find((s) => s.id === "push");
    expect(push.with.push).toBe(true);
    expect(push.with.provenance).toBe("mode=max");
    expect(push.with.sbom).toBe(true);
    const zusammen = wf.jobs.bild.steps.find((s) => s.name === "Bild-Digest in Zusammenfassung");
    expect(zusammen.env.DIGEST).toBe("${{ steps.push.outputs.digest }}");
    expect(zusammen.run).toContain("^sha256:[0-9a-f]{64}$");
    expect(zusammen.run).toContain("GITHUB_STEP_SUMMARY");
    expect(text()).toContain("OCI-Index-Digest");
  });
});

describe.skipIf(!LINUX)("bestand-lesen.mjs gegen die echte Ablage", () => {
  it("liefert genau eine Ergebniszeile mit Zahlen", () => {
    const daten = path.join(t, "ablage");
    const umgebung = { ...process.env, CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien" };
    execFileSync("node", ["--input-type=module", "-e",
      `const {getStore}=await import(process.cwd()+"/server/lib/ablage.mjs");await getStore({name:"centric"}).setJSON("raum:a",{x:1});`], { cwd: WURZEL, env: umgebung });
    const aus = execFileSync("node", ["--input-type=module", "-"], { cwd: WURZEL, env: umgebung, input: lies(path.join(WURZEL, "deploy/autonom/bestand-lesen.mjs")), encoding: "utf8" });
    expect(aus.split("\n").filter((z) => z.startsWith("LESBAR"))).toEqual(["LESBAR 1 0"]);
  });
});

/* E-DEPLOY-1: Tor-Modus — das Tor übergibt ein selbst gebautes, abgenommenes Bild; hier wird nicht gebaut. */
describe.skipIf(!LINUX)("vps-deploy.sh: Tor-Modus (CENTRIC_BILD_ID)", () => {
  const torBild = () => {
    schreibe(path.join(stub, "bilder", ID_NEU.slice(7), "id"), ID_NEU);
    schreibe(path.join(stub, "bilder", ID_NEU.slice(7), "label"), COMMIT);
  };
  it.each(["--ausfuehren", "--trocken", ""])("ohne CENTRIC_BILD_ID (%s): Exit 2, nichts angefasst — es gibt keinen Bauweg mehr", (modus) => {
    const vorher = abbild(t);
    for (const wert of [undefined, ""]) {
      const r = lauf(modus, { CENTRIC_BILD_ID: wert });
      expect(r.code, r.aus).toBe(2);
      expect(r.aus).toContain("CENTRIC_BILD_ID fehlt");
    }
    expect(aufrufe()).toBe("");
    expect(abbild(t)).toEqual(vorher);
    expect(lies(VPS)).not.toMatch(/docker (build|buildx)\b|compose [^\n]*build/);
  });
  it("baut nicht, benennt genau das Bild und nutzt die Compose-Datei des Tors", () => {
    torBild();
    const tc = path.join(t, "tor-compose.yml");
    schreibe(tc, "services: {}\n");
    const r = lauf("--ausfuehren", { CENTRIC_BILD_ID: ID_NEU, CENTRIC_COMPOSE: tc });
    expect(r.code).toBe(0);
    const a = aufrufe();
    expect(a).not.toMatch(/docker build /);
    expect(a).toContain(`docker tag ${ID_NEU} ${NEU}`);
    expect(a).toMatch(new RegExp(`compose --project-directory \\S+ -f ${tc} `));
    expect(a).not.toContain(`-f ${path.join(verz, "compose.yml")}`);
    expect(override()).toContain(`image: ${NEU}`);
  });
  it("Bild fehlt lokal: Abbruch vor jedem Eingriff", () => {
    rmSync(path.join(stub, "bilder", ID_NEU.slice(7)), { recursive: true });
    const r = lauf("--ausfuehren", { CENTRIC_BILD_ID: ID_NEU });
    expect(r.code).toBe(4);
    expect(aufrufe()).not.toMatch(/docker (build|tag) /);
    unveraendert();
  });
  it("Revision des Bilds passt nicht zum Commit: Abbruch", () => {
    torBild();
    schreibe(path.join(stub, "bilder", ID_NEU.slice(7), "label"), "d".repeat(40));
    const r = lauf("--ausfuehren", { CENTRIC_BILD_ID: ID_NEU });
    expect(r.code).toBe(4);
    unveraendert();
  });
  it.each([["kaputte Bild-ID", { CENTRIC_BILD_ID: "sha256:xyz" }], ["Rückweg ohne Bild", { CENTRIC_BILD_ID: "", CENTRIC_TOR_RUECKWEG: "1" }],
    ["Rückweg mit anderem Wert", { CENTRIC_BILD_ID: ID_NEU, CENTRIC_TOR_RUECKWEG: "ja" }]])("Aufruf: %s ⇒ Exit 2", (_n, x) => {
    torBild();
    expect(lauf("--ausfuehren", x).code).toBe(2);
    expect(aufrufe()).toBe("");
  });
  it("Quellarchiv: im Wechsel Pflicht, im Rückweg weder verlangt noch gelesen", () => {
    torBild();
    rmSync(archiv);
    expect(lauf("--ausfuehren").code).toBe(4);
    unveraendert();
    const r = lauf("--ausfuehren", { CENTRIC_TOR_RUECKWEG: "1" });
    expect(r.code, r.aus).toBe(0);
    expect(laeuft().bild).toBe(ID_NEU);
  });
  it("Stand vor dem Tor ohne Revision (Nullen): nur im Rückweg", () => {
    torBild();
    schreibe(path.join(stub, "bilder", ID_NEU.slice(7), "label"), "");
    const nullen = "0".repeat(40);
    const starte = (extra) => spawnSync("bash", [VPS, nullen, summe, "--ausfuehren"], { env: { ...env, ...extra }, encoding: "utf8", timeout: 60_000 });
    expect(starte({}).status).toBe(4);
    unveraendert();
    const r = starte({ CENTRIC_TOR_RUECKWEG: "1" });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(override()).toContain("image: centric-dp:00000000");
  });
  it("Einmal-Sperre gilt im Tor-Modus, im Rückweg-Modus nicht", () => {
    torBild();
    schreibe(path.join(verz, "deploy-verwendet.txt"), `${COMMIT} 20261201T000000Z\n`);
    expect(lauf("--ausfuehren", { CENTRIC_BILD_ID: ID_NEU }).code).toBe(4);
    unveraendert();
    expect(lauf("--ausfuehren", { CENTRIC_BILD_ID: ID_NEU, CENTRIC_TOR_RUECKWEG: "1" }).code).toBe(0);
  });
});


/* K3-T: Rücksprungschutz im Schalter. Jedes Bild, das gestartet werden soll, besteht vorher ruecksprung.sh --pruefen=…; sonst geschieht nichts. */
describe.skipIf(!LINUX)("vps-deploy.sh: Rücksprungschutz (K3-T)", () => {
  const hexAlt = ID_ALT.slice(7);
  const hexNeu = ID_NEU.slice(7);
  const GESPERRT_ID = "sha256:5ca21efd5cdc6d8de2dff1f9050823196c359590a53d06703818f67efbacdd1b";
  const spur = () => schreibe(path.join(verz, "zustand/widerrufstand-sperre.json"), "{}");
  const altOhneSchutz = () => fehlerfall("unge_" + hexAlt);
  const neuOhneSchutz = () => fehlerfall("unge_" + hexNeu);
  const geprueft = () => aufrufe().split("\n").filter((z) => /--entrypoint test/.test(z));

  it("Kontrolle: Ziel mit Schutz, Rückwegbild mit Schutz: Auslieferung läuft", () => {
    spur();
    const r = lauf();
    expect(r.code, r.aus).toBe(0);
    expect(geprueft().length).toBeGreaterThan(0);
    // Referenzform für lokal gebaute Bilder: <Name>@<Bild-ID>, nie eine Registry
    for (const z of geprueft()) expect(z).toMatch(/ centric-dp@sha256:[0-9a-f]{64} -f \/app\/server\/lib\/widerrufstand\.mjs -a -f \/app\/server\/lib\/widerrufstand-tor\.mjs/);
  });

  describe("Ziel (neues Bild, auch beim Rückweg des Tors)", () => {
    it("ohne Schutz bei Spuren des neueren Stands: Abbruch vor jedem Eingriff, Trockenlauf ebenso", () => {
      neuOhneSchutz(); spur();
      for (const modus of ["--trocken", "--ausfuehren"]) {
        const r = lauf(modus);
        expect(r.code, r.aus).toBe(4);
        expect(r.aus).toContain("Rücksprungschutz: das Zielbild");
      }
      unveraendert();
      expect(aufrufe()).not.toMatch(/docker (tag|stop)|^sicherung/m);
    });
    it("ohne Schutz auch bei sauberem, lesbarem Zustand: Abbruch (ZM-E2 B, kein Ziel ohne Schutz)", () => {
      neuOhneSchutz();
      const r = lauf("--trocken");
      expect(r.code, r.aus).toBe(4);
      expect(r.aus).toContain("Rücksprungschutz: das Zielbild");
    });
    it("Rückweg des Tors auf ein Bild ohne Schutz bei Spuren: Abbruch; mit Schutz läuft er", () => {
      neuOhneSchutz(); spur();
      const x = { CENTRIC_TOR_RUECKWEG: "1" };
      const r = lauf("--ausfuehren", x);
      expect(r.code, r.aus).toBe(4);
      unveraendert();
      rmSync(path.join(stub, "unge_" + hexNeu));
      expect(lauf("--ausfuehren", x).code).toBe(0);
    });
    it.each([["Bild-ID", GESPERRT_ID], ["Bild-ID des zweiten Eintrags", "sha256:1b51901acbd7b4194cdd889269d6c2f5668feb00482594d368ba352297b69e9a"]])(
      "eingebaut gesperrtes Ziel (%s): Abbruch auch ohne Spur und ohne Listeneintrag", (_n, id) => {
        const r = lauf("--trocken", { CENTRIC_BILD_ID: id, CENTRIC_TOR_RUECKWEG: "1" });
        expect(r.code, r.aus).toBe(4);
        expect(r.aus).toContain("Rücksprungschutz");
        expect(aufrufe()).not.toMatch(/docker (tag|stop)/);
      });
    it("ruecksprung.sh fehlt neben dem Skript: Abbruch (fail-closed)", () => {
      const kopie = path.join(t, "kopie");
      cpSync(path.join(WURZEL, "deploy"), kopie, { recursive: true });
      rmSync(path.join(kopie, "ruecksprung.sh"));
      const r = spawnSync("bash", [path.join(kopie, "autonom/vps-deploy.sh"), COMMIT, summe, "--ausfuehren"], { env, encoding: "utf8", timeout: 60_000 });
      expect(r.status, r.stdout + r.stderr).toBe(4);
      expect(r.stdout + r.stderr).toContain("ruecksprung.sh fehlt");
      unveraendert();
    });
    it.each([1, 2, 4, 7, 126, 127])("ruecksprung.sh endet mit Ausgang %i (nicht nur 3): Abbruch vor jedem Eingriff", (rc) => {
      const kopie = path.join(t, "kopie");
      cpSync(path.join(WURZEL, "deploy"), kopie, { recursive: true });
      schreibe(path.join(kopie, "ruecksprung.sh"), `#!/bin/bash\necho "Attrappe"\nexit ${rc}\n`);
      const r = spawnSync("bash", [path.join(kopie, "autonom/vps-deploy.sh"), COMMIT, summe, "--ausfuehren"], { env, encoding: "utf8", timeout: 60_000 });
      expect(r.status, r.stdout + r.stderr).toBe(4);
      expect(r.stdout + r.stderr).toContain("Rücksprungschutz");
      unveraendert();
      expect(aufrufe()).not.toMatch(/docker (tag|stop)|^sicherung/m);
    });
    it.each(["", "x", "sha256:abc", "sha256:" + "A".repeat(64), "sha256:" + "a".repeat(64) + "0", "sha256:" + "a".repeat(64) + "\n-f"])(
      "ruecksprung_gate: ungültige Bild-ID %j wird abgewiesen, auch wenn ruecksprung.sh Ausgang 0 liefert", (id) => {
        const kopie = path.join(t, "kopie");
        schreibe(path.join(kopie, "stub.sh"), "#!/bin/bash\nexit 0\n");
        const fn = /^ruecksprung_gate\(\) \{[\s\S]*?^\}$/m.exec(readFileSync(path.join(WURZEL, "deploy/autonom/vps-deploy.sh"), "utf8"))[0];
        const r = spawnSync("bash", ["-c", `RUECKSPRUNG="$1"; LAUFLOG=/dev/null; protokoll() { :; }\n${fn}\nruecksprung_gate ausliefern "$2" test; echo "rc=$?"`, "x", path.join(kopie, "stub.sh"), id], { encoding: "utf8", timeout: 30_000 });
        expect(r.stdout, r.stderr).toContain("rc=2");
      });
    it("Gegenprobe: ruecksprung.sh mit Ausgang 0 lässt die Auslieferung zu", () => {
      const kopie = path.join(t, "kopie");
      cpSync(path.join(WURZEL, "deploy"), kopie, { recursive: true });
      schreibe(path.join(kopie, "ruecksprung.sh"), "#!/bin/bash\nexit 0\n");
      const r = spawnSync("bash", [path.join(kopie, "autonom/vps-deploy.sh"), COMMIT, summe, "--trocken"], { env, encoding: "utf8", timeout: 60_000 });
      expect(r.status, r.stdout + r.stderr).toBe(0);
    });
    it("Probe technisch nicht möglich bei Spuren: Abbruch ('nicht feststellbar' gilt als ohne Schutz)", () => {
      fehlerfall("probe_technisch"); fehlerfall("create_nein"); spur();
      // create/cp sind in dieser Attrappe nicht nachgebildet (Ausgang 0 ohne Behälter-Kennung): kein Nachweis des Schutzes
      const r = lauf("--trocken");
      expect(r.code, r.aus).toBe(4);
    });
  });

  describe("automatischer Rückweg (Rückwegbild)", () => {
    it("Rückwegbild ohne Schutz und Spuren schon vor dem Wechsel: Automatik 'nein (ruecksprungschutz)'", () => {
      altOhneSchutz(); spur();
      expect(lauf("--trocken").aus).toContain("RUECKWEG-AUTOMATIK nein (ruecksprungschutz)");
    });
    it("Rückwegbild ohne Schutz, erst das neue Bild hinterlässt Spuren: Fehlschlag ⇒ R0 (Rückgabe 7), nichts gestartet", () => {
      altOhneSchutz();
      expect(lauf("--trocken").aus).toContain("RUECKWEG-AUTOMATIK nein (ruecksprungschutz)");   // ZM-E2 B: auch ohne Spur kein Rückweg auf ein Bild ohne Schutz
      fehlerfall("spur_neu"); fehlerfall("unhealthy_neu");
      const r = lauf();
      expect(r.code, r.aus).toBe(7);
      expect(r.aus).toContain("R0 erreicht");
      expect(override()).toContain(`image: ${NEU}`);
      expect(laeuft()).toEqual({ bild: ID_NEU, status: "exited" });
      expect(aufrufe().match(/compose .* up -d --pull never --force-recreate/g)).toHaveLength(1);
    });
    it("Rückwegbild ohne Schutz, ohne Spuren des neuen Bilds: ebenfalls R0, kein Rückweg", () => {
      altOhneSchutz();
      fehlerfall("unhealthy_neu");
      const r = lauf();
      expect(r.code, r.aus).toBe(7);
      expect(r.aus).toContain("R0 erreicht");
      expect(r.aus).not.toContain("Rückweg erreicht");
      expect(laeuft()).toEqual({ bild: ID_NEU, status: "exited" });
      expect(aufrufe().match(/compose .* up /g)).toHaveLength(1);
    });
    it("Rückwegbild mit Schutz und Spuren: ebenfalls R0, kein Rückweg", () => {
      fehlerfall("spur_neu"); fehlerfall("unhealthy_neu");
      const r = lauf();
      expect(r.code, r.aus).toBe(7);
      expect(r.aus).toContain("R0 erreicht");
      expect(laeuft()).toEqual({ bild: ID_NEU, status: "exited" });
      expect(aufrufe().match(/compose .* up /g)).toHaveLength(1);
    });
  });

  describe("Wiederanlauf des bisherigen Stands vor dem Wechsel", () => {
    it("bisheriges Bild ohne Schutz, Spuren vorhanden: bleibt aus (R0, Rückgabe 8), kein Start", () => {
      altOhneSchutz(); spur(); fehlerfall("stop_wirkungslos");
      const r = lauf();
      expect(r.code, r.aus).toBe(8);
      expect(r.aus).toContain("Dienst wird angehalten (R0)");
      expect(r.aus).toContain("R0 NICHT sicher erreicht");   // das Anhalten ist hier wirkungslos: der Dienst läuft noch, und das wird gemeldet
      expect(aufrufe()).not.toMatch(/compose .* start /);
    });
    it("Prüfung verweigert nach der Umstellung der Bildzeile (Härtung NEU scheitert): Bildzeile bleibt NEU, Dienst steht (R0), kein Start", () => {
      altOhneSchutz(); spur(); fehlerfall("haertung_config_neu");
      const r = lauf();
      expect(r.code, r.aus).toBe(8);
      expect(r.aus).toContain("R0 erreicht");
      expect(override()).toContain(`image: ${NEU}`);   // nicht auf das bisherige Bild zurückgesetzt
      expect(laeuft().status).toBe("exited");
      expect(aufrufe()).not.toMatch(/compose .* (start|up) /);
      expect(lies(konfig)).toContain(`CENTRIC_PROD_IMAGE=${ID_ALT}`);   // NEU hat nie gestartet: Konfiguration unverändert
    });
    it("Marke nennt ein anderes Bild als das bisherige: kein Wiederanlauf, Bildzeile bleibt, Dienst steht", () => {
      fehlerfall("haertung_config_neu");
      schreibe(path.join(verz, ".neu-gestartet"), `2026-12-09T12:00:00Z sha256:${"2".repeat(64)} test\n`);
      const r = lauf("--ausfuehren");
      expect(r.code, r.aus).toBe(4);   // schon die Vorprüfung verweigert (Zustand unklar)
      expect(r.aus).toContain("Marke");
      unveraendert();
    });
    it("Marke nicht schreibbar (vor dem Start des neuen Bildes): das neue Bild startet nicht, das bisherige läuft nach der Prüfung wieder", () => {
      schreibe(path.join(verz, ".neu-gestartet"), `2026-12-09T12:00:00Z ${ID_ALT} test\n`, 0o444);
      const r = lauf("--ausfuehren");
      expect(r.code, r.aus).toBe(4);
      expect(r.aus).toContain("nicht schreibbar");
      expect(aufrufe().match(/compose .* up /g) ?? []).toHaveLength(0);
      expect(laeuft()).toEqual({ bild: ID_ALT, status: "running" });
      expect(override()).toContain(`image: ${ALT}`);
    });
    it("Eine andere Auslieferung schreibt die Marke nach der Vorprüfung (neueres Bild): der Wiederanlauf unterbleibt, Bildzeile bleibt, Dienst steht", () => {
      fehlerfall("haertung_config_neu"); fehlerfall("marke_bei_stop");
      const r = lauf("--ausfuehren");
      expect(r.code, r.aus).toBe(8);
      expect(r.aus).toContain("Marke nennt ein anderes Bild");
      expect(r.aus).toContain("R0 erreicht");
      expect(override()).toContain(`image: ${NEU}`);
      expect(laeuft().status).toBe("exited");
      expect(aufrufe()).not.toMatch(/compose .* (start|up) /);
    });
    it("Marke unlesbar (kein reguläres Zeilenformat): Vorprüfung verweigert, nichts geändert", () => {
      schreibe(path.join(verz, ".neu-gestartet"), "kaputt\n");
      const r = lauf("--ausfuehren");
      expect(r.code, r.aus).toBe(4);
      expect(r.aus).toContain("Marke");
      unveraendert();
    });
    it("Marke wird vor dem Start geschrieben und nennt das neue Bild; nach Erfolg bleibt sie, mit Zeit, Bild-ID und Aufrufer", () => {
      const r = lauf("--ausfuehren");
      expect(r.code, r.aus).toBe(0);
      expect(lies(path.join(verz, ".neu-gestartet"))).toMatch(new RegExp(`^\\d{4}-\\d\\d-\\d\\dT[\\d:]+Z ${ID_NEU} vps-deploy\\n$`));
    });
    it("Rückwegbild trägt eine eingebaute Namenssperre, sonst alles in Ordnung: der Vermerk rueckweg ist nein (Name wird geprüft)", () => {
      schreibe(path.join(stub, "web/image"), GESPERRT_ID);
      schreibe(path.join(stub, "bilder", ALT_TAG, "id"), GESPERRT_ID);
      schreibe(konfig, `CENTRIC_PROD_IMAGE=${GESPERRT_ID}\n`, 0o600);
      expect(lauf("--trocken").aus).toContain("RUECKWEG-AUTOMATIK nein (ruecksprungschutz)");
    });
    it("bisheriges Bild ohne Schutz, saubere Lage: wird wieder gestartet (kein Rücksprung)", () => {
      altOhneSchutz(); fehlerfall("stop_wirkungslos");
      const r = lauf();
      expect(r.code, r.aus).toBe(4);
      expect(aufrufe()).toMatch(/compose .* start /);
      expect(laeuft().status).toBe("running");
    });
    it("bisheriges Bild trägt eine eingebaute Namenssperre, saubere Lage: der Neustart gilt nicht als Rücksprung und läuft", () => {
      const gesperrt = GESPERRT_ID;
      schreibe(path.join(stub, "web/image"), gesperrt);
      schreibe(path.join(stub, "bilder", ALT_TAG, "id"), gesperrt);
      schreibe(konfig, `CENTRIC_PROD_IMAGE=${gesperrt}\n`, 0o600);
      fehlerfall("stop_wirkungslos");
      const r = lauf();
      expect(r.code, r.aus).toBe(4);
      expect(aufrufe()).toMatch(/compose .* start /);
    });
    it("bisheriges Bild mit Schutz, Spuren: wird wieder gestartet", () => {
      spur(); fehlerfall("stop_wirkungslos");
      const r = lauf();
      expect(r.code, r.aus).toBe(4);
      expect(aufrufe()).toMatch(/compose .* start /);
    });
  });
});

/* E-DEPLOY-1 Scheibe 3: Sicherung, Probe und Sicherungskonfiguration laufen als Betriebskonto (runuser). */
describe.skipIf(!LINUX)("vps-deploy.sh: Sicherung als Betriebskonto (CENTRIC_SICHERUNG_BENUTZER)", () => {
  const RUNUSER = `#!/usr/bin/env bash
printf '%s\\n' "runuser $*" >>"$STUB_DIR/aufrufe.log"
ls /proc/$$/fd >"$STUB_DIR/fds.tmp"; fds="$(sort -n "$STUB_DIR/fds.tmp" | xargs)" aus="$(readlink /proc/$$/fd/1)" sid="$(cut -d' ' -f6 /proc/$$/stat)"
printf 'kind fds=%s aus=%s sitzung=%s\\n' "$fds" "\${aus%%:*}" "$([[ "$sid" == "$$" ]] && echo eigen || echo geerbt)" >>"$STUB_DIR/kind.log"
while (($#)) && [[ "$1" != -- ]]; do shift; done; shift
[[ "$1" == env && "$2" == -i ]] && shift 2
while [[ "$1" == *=* ]]; do shift; done
exec "$@"
`;
  const stubs = (uid = "4243") => {
    schreibe(path.join(t, "bin/runuser"), RUNUSER, 0o755);
    schreibe(path.join(t, "bin/getent"), `#!/usr/bin/env bash\n[[ "$1 $2" == "passwd admin" ]] && echo "admin:x:${uid}:${uid}::${heim}:/bin/bash"\n`, 0o755);
  };
  it("Sicherung, Probe, Prüfung und Umstellung der Konfiguration nur über runuser", () => {
    stubs();
    const r = lauf("--ausfuehren", { CENTRIC_SICHERUNG_BENUTZER: "admin" });
    expect(r.code).toBe(0);
    const a = aufrufe();
    expect(a).toMatch(/runuser -u admin -- env -i HOME=\S+ PATH=\S+ LC_ALL=C.UTF-8 bash \S+sicherung-ausser-haus.sh/);
    expect(a).toMatch(/runuser -u admin -- env -i .* bash \S+wiederherstellung-probe.sh/);
    expect(a).toMatch(/runuser -u admin -- env -i .* grep -qx CENTRIC_PROD_IMAGE=/);
    expect(a).toMatch(/runuser -u admin -- env -i .* bash -c /);
    expect(lies(konfig)).toContain(`CENTRIC_PROD_IMAGE=${ID_NEU}`);
  });
  it.each([["unbekannt", ""], ["root", "0"]])("Betriebskonto %s ⇒ Exit 2, nichts geschieht", (_n, uid) => {
    stubs(uid);
    if (uid === "") schreibe(path.join(t, "bin/getent"), "#!/usr/bin/env bash\nexit 2\n", 0o755);
    expect(lauf("--ausfuehren", { CENTRIC_SICHERUNG_BENUTZER: "admin" }).code).toBe(2);
    unveraendert();
  });
  const kind = () => lies(path.join(stub, "kind.log"));
  it("Kind erbt keine Deskriptoren (Sperre 9, Ausgabe 7/8), eigene Sitzung, Ausgabe über eine Pipe", () => {
    stubs();
    expect(lauf("--ausfuehren", { CENTRIC_SICHERUNG_BENUTZER: "admin" }).code).toBe(0);
    const z = kind().trim().split("\n");
    expect(z.length).toBeGreaterThanOrEqual(4);
    for (const l of z) expect(l).toMatch(/^kind fds=0 1 2( 255)? aus=pipe sitzung=eigen$/);
  });
  it("Kind erbt auch keine Deskriptoren, die der Aufrufer offen übergibt (hier 12 und 142)", () => {
    stubs();
    const r = spawnSync("bash", ["-c", 'exec 12</dev/null 142</dev/null; exec bash "$@"', "_", VPS, COMMIT, summe, "--ausfuehren"],
      { env: { ...env, CENTRIC_SICHERUNG_BENUTZER: "admin" }, encoding: "utf8", timeout: 60_000 });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const z = kind().trim().split("\n");
    expect(z.length).toBeGreaterThanOrEqual(4);
    for (const l of z) expect(l).toMatch(/^kind fds=0 1 2( 255)? aus=pipe sitzung=eigen$/);
  });
  it.each([
    ["Schließen der Deskriptoren", "&& exec {fd}>&-", "&& :", /fds=0 1 2( 255)? aus/],
    ["setsid", "setsid -w runuser", "runuser", /sitzung=eigen/],
  ])("Mutant ohne %s fällt auf", (_n, alt, neu, gut) => {
    stubs();
    const kopie = path.join(t, "vps-mutant.sh");
    const text = lies(VPS).replace(alt, neu);
    expect(text).not.toBe(lies(VPS));
    writeFileSync(kopie, text.replaceAll('"$HIER/../', `"${path.dirname(VPS)}/../`).replace('LESEN="$HIER/bestand-lesen.mjs"', `LESEN="${path.dirname(VPS)}/bestand-lesen.mjs"`));
    spawnSync("setsid", ["-w", "bash", kopie, COMMIT, summe, "--ausfuehren"], { env: { ...env, CENTRIC_SICHERUNG_BENUTZER: "admin" }, encoding: "utf8", timeout: 60_000 });
    expect(kind().trim().split("\n").some((l) => !gut.test(l))).toBe(true);
  });
  it("Mutant ohne Kontowechsel ruft die Sicherung direkt (als root) auf", () => {
    stubs();
    const kopie = path.join(t, "vps-mutant.sh");
    const text = lies(VPS).replace('if [[ -z "$SH_BENUTZER_GEPRUEFT" ]]; then "$@"; return; fi', '"$@"; return');
    expect(text).not.toBe(lies(VPS));
    writeFileSync(kopie, text.replaceAll('"$HIER/../', `"${path.dirname(VPS)}/../`).replace('LESEN="$HIER/bestand-lesen.mjs"', `LESEN="${path.dirname(VPS)}/bestand-lesen.mjs"`));
    const r = spawnSync("bash", [kopie, COMMIT, summe, "--ausfuehren"], { env: { ...env, CENTRIC_SICHERUNG_BENUTZER: "admin" }, encoding: "utf8", timeout: 60_000 });
    expect(r.status).toBe(0);
    expect(aufrufe()).not.toContain("runuser");
  });
});

/* ==========================================================================
   ED-7 A: Automatischer Rückweg nur mit ausgewiesener Datenverträglichkeit.
   Fehlt die Erklärung oder trifft sie nicht genau zu, bleibt der Dienst nach einem Fehlschlag, wie er ist (Rückgabe 7):
   nichts zurückgesetzt, nichts gestoppt, nichts gelöscht, data/ und zustand/ unberührt.
   ========================================================================== */
describe.skipIf(!LINUX)("vps-deploy.sh: Rückweg nur mit ausgewiesener Datenverträglichkeit (ED-7 A)", () => {
  const rohErklaerung = (text) => { schreibe(path.join(t, "quelle", DATENSTAND), text); archivNeu(); };
  const ohneErklaerung = () => { rmSync(path.join(t, "quelle/deploy"), { recursive: true }); archivNeu(); };
  const gueltig = erklaerung;
  const zeilen = () => gueltig().split("\n");
  const aendere = (n, neu) => { const z = zeilen(); z[n] = neu; return z.join("\n"); };

  /* [Name, Vorbereitung, erwarteter Grund in der Meldung] */
  const faelle = [
    ["Erklärung fehlt", () => ohneErklaerung(), "fehlt"],
    ["Erklärung ist ein Verweis", () => {
      rmSync(path.join(t, "quelle", DATENSTAND));
      symlinkSync("../docs/nachweis.md", path.join(t, "quelle", DATENSTAND));
      archivNeu();
    }, "fehlt"],
    ["Erklärung ist leer", () => rohErklaerung(""), "fehlt"],
    ["andere laufende Revision", () => rohErklaerung(gueltig({ gegen: "b".repeat(40) })), "andere-basis"],
    ["Rückweg nicht verträglich (Datenumstellung)", () => rohErklaerung(gueltig({ umstellung: "ja", vertraeglich: "nein" })), "nicht-vertraeglich"],
    ["keine Umstellung, aber unverträglich: Widerspruch", () => rohErklaerung(aendere(3, "rueckweg-datenvertraeglich=nein")), "widerspruch"],
    ["Nachweis liegt nicht im Baum", () => rohErklaerung(gueltig({ nachweis: "docs/gibt-es-nicht.md" })), "nachweis-fehlt"],
    ["Nachweis ist ein Verzeichnis", () => rohErklaerung(gueltig({ nachweis: "docs" })), "nachweis-fehlt"],
    ["zusätzliche Zeile", () => rohErklaerung(gueltig() + "weiteres=x\n"), "ungueltig"],
    ["Zeilenende CR LF", () => rohErklaerung(gueltig().replaceAll("\n", "\r\n")), "ungueltig"],
    ["Endzeilenumbruch fehlt", () => rohErklaerung(gueltig().slice(0, -1)), "ungueltig"],
    ["Großbuchstaben in der Revision", () => rohErklaerung(aendere(1, "gegenueber=" + "A".repeat(40))), "ungueltig"],
    ["Revision zu kurz", () => rohErklaerung(aendere(1, "gegenueber=" + ALTREV.slice(0, 39))), "ungueltig"],
    ["Wert falsch geschrieben", () => rohErklaerung(aendere(2, "datenumstellung=Keine")), "ungueltig"],
    ["Reihenfolge vertauscht", () => { const z = zeilen(); [z[2], z[3]] = [z[3], z[2]]; rohErklaerung(z.join("\n")); }, "ungueltig"],
    ["Pfad mit ..", () => rohErklaerung(aendere(4, "nachweis=docs/../Dockerfile")), "ungueltig"],
    ["absoluter Pfad", () => rohErklaerung(aendere(4, "nachweis=/etc/passwd")), "ungueltig"],
    ["größer als ein Kilobyte", () => rohErklaerung(gueltig() + "#".repeat(1100) + "\n"), "ungueltig"],
    ["NUL-Byte", () => rohErklaerung(gueltig().slice(0, 30) + "\u0000" + gueltig().slice(30)), "ungueltig"],
    ["fremder Kopf", () => rohErklaerung(aendere(0, "CENTRIC-RUECKWEG-DATEN 2")), "ungueltig"],
  ];

  it.each(faelle)("%s: Trockenlauf meldet nein, Fehlschlag ⇒ Rückgabe 7 (R0), nichts zurückgesetzt", (_n, stelle, grund) => {
    stelle();
    expect(lauf("--trocken").aus).toContain(`RUECKWEG-AUTOMATIK nein (${grund})`);
    fehlerfall("unhealthy_neu");
    const datenVorher = lies(path.join(verz, "data/centric/a.json"));
    const r = lauf();
    expect(r.code, r.aus).toBe(7);
    expect(r.aus).toContain("R0 erreicht");
    expect(r.aus).not.toContain("Rückweg erreicht");
    /* Nichts zurückgesetzt: Verweis und Bild bleiben beim neuen Stand, genau ein Start des neuen Bilds, danach nur das Anhalten. */
    expect(override()).toContain(`image: ${NEU}`);
    expect(laeuft()).toEqual({ bild: ID_NEU, status: "exited" });
    const a = aufrufe();
    expect(a.match(/compose .* up -d --pull never --force-recreate/g)).toHaveLength(1);
    expect(a.slice(a.indexOf("up -d --pull never --force-recreate"))).not.toMatch(/compose .* (start|up) /);
    /* Daten: weder zurückgespielt noch gelöscht; der Rückwegsatz bleibt vollständig, als verbraucht gekennzeichnet. */
    expect(lies(path.join(verz, "data/centric/a.json"))).toBe(datenVorher);
    expect(lies(path.join(verz, "data/vom-neuen-bild"))).toBe("neu\n");
    expect(lies(path.join(verz, "zustand/vom-neuen-bild"))).toBe("neu\n");
    const satz = readdirSync(verz).find((n) => n.startsWith(".vor-") && n.endsWith(".verbraucht"));
    expect(satz).toBeTruthy();
    expect(lies(path.join(verz, satz, "compose.override.yml"))).toContain(ALT);
    expect(lies(path.join(verz, satz, "data/centric/a.json"))).toBe(datenVorher);
    /* Sicherungskonfiguration auf dem neuen Stand; Protokoll ohne Werte. */
    expect(lies(konfig)).toContain(`CENTRIC_PROD_IMAGE=${ID_NEU}`);
    const p = lies(path.join(verz, protokolldatei()));
    expect(p).toContain("R0");
    expect(lies(path.join(verz, "betrieb-protokoll.log"))).toContain("R0 erreicht");
    expect(p + r.aus).not.toContain("GEHEIMWERT");
  });

  it.each([
    ["compose up scheitert", "up_fehler_neu"], ["falsche Bild-ID", "id_falsch_neu"], ["Härtung im Container", "haertung_container_neu"],
    ["/gesund nicht ok", "gesund_neu"], ["Startseite 502", "seite_neu"], ["Fehler im Log", "logs_neu", "Error: GEHEIMWERT-aus-dem-Log\n"],
    ["Neustarts", "restarts_neu"], ["Abbruchsignal während des Wechsels", "signal_neu"],
  ])("ohne Erklärung folgt jeder Fehlerpfad der Nachprüfung der Regel (%s)", (_n, fall, inhalt) => {
    ohneErklaerung();
    fehlerfall(fall, inhalt);
    const r = lauf();
    expect(r.code, r.aus).toBe(7);
    expect(override()).toContain(`image: ${NEU}`);
    expect(lies(path.join(verz, protokolldatei()))).toContain("R0");
  });

  it("ohne Erklärung gelingt die Auslieferung selbst weiter (nur der automatische Rückweg fehlt)", () => {
    ohneErklaerung();
    const r = lauf();
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toContain("RUECKWEG-AUTOMATIK nein (fehlt)");
    expect(laeuft().bild).toBe(ID_NEU);
  });

  it("gültige Erklärung mit Datenumstellung, die der Rückweg verträgt: der Vermerk gilt, ein Fehlschlag endet trotzdem in R0", () => {
    rohErklaerung(gueltig({ umstellung: "ja", vertraeglich: "ja" }));
    expect(lauf("--trocken").aus).toContain("RUECKWEG-AUTOMATIK ja (datenumstellung=ja)");
    fehlerfall("unhealthy_neu");
    const r = lauf();
    expect(r.code, r.aus).toBe(7);
    expect(r.aus).toContain("R0 erreicht");
    expect(r.aus).not.toContain("Rückweg erreicht");
    expect(override()).toContain(`image: ${NEU}`);
    expect(lies(path.join(verz, "data/vom-neuen-bild"))).toBe("neu\n");
  });

  it("gültige Erklärung ohne Datenumstellung: der Vermerk gilt, das Protokoll nennt den Grund", () => {
    expect(lauf("--trocken").aus).toContain("RUECKWEG-AUTOMATIK ja (datenumstellung=keine)");
    fehlerfall("unhealthy_neu");
    const r = lauf();
    expect(r.code, r.aus).toBe(7);
    expect(lies(path.join(verz, "betrieb-protokoll.log"))).toContain("rueckweg-automatik=ja (datenumstellung=keine)");
  });

  it("die Erklärung wird gegen die laufende Revision geprüft, auch wenn sie sonst gültig ist", () => {
    schreibe(path.join(stub, "bilder", ALT_TAG, "label"), REV.fremd);
    expect(lauf("--trocken").aus).toContain("RUECKWEG-AUTOMATIK nein (andere-basis)");
    schreibe(path.join(stub, "bilder", ALT_TAG, "label"), "");
    /* Label fehlt: Rückfall auf das Tag (8 Hex) — eine Teilkennung genügt, wenn sie der Anfang der erklärten Revision ist. */
    expect(lauf("--trocken").aus).toContain("RUECKWEG-AUTOMATIK ja (datenumstellung=keine)");
    schreibe(path.join(stub, "bilder", ALT_TAG, "label"), "unbekannt");
    expect(lauf("--trocken").aus).toContain("RUECKWEG-AUTOMATIK ja");
  });

  /* Befund 1: „datenumstellung=keine“ ist nur eine Behauptung; der Server belegt sie mechanisch im Spiegel des Tors. */
  describe("Inhaltsvergleich bei datenumstellung=keine", () => {
    const mitCommit = (commit) => {
      schreibe(path.join(stub, "bilder", ID_NEU.slice(7), "label"), commit);
      return (modus = "--trocken", extra = {}) => spawnSync("bash", [VPS, commit, summe, modus], { env: { ...env, ...extra }, encoding: "utf8", timeout: 60_000 });
    };
    it.each([["server.mjs", "server"], ["Verzeichnis server/", "serverdir"], ["Verzeichnis src/", "src"], ["package.json", "paket"], ["package-lock.json", "sperre"]])(
      "%s geändert, Erklärung sagt keine Datenumstellung ⇒ nein (inhalt-abweichend); Fehlschlag ⇒ Rückgabe 7, nichts zurückgesetzt", (_n, v) => {
        const l = mitCommit(REV[v]);
        const r = l();
        expect(r.stdout + r.stderr).toContain("RUECKWEG-AUTOMATIK nein (inhalt-abweichend)");
        fehlerfall("unhealthy_neu");
        const x = l("--ausfuehren");
        expect(x.status, x.stdout + x.stderr).toBe(7);
        expect(override()).toContain(`image: centric-dp:${REV[v].slice(0, 8)}`);
        expect(lies(path.join(verz, "betrieb-protokoll.log"))).toContain("rueckweg-automatik=nein (inhalt-abweichend)");
      });
    it("nur Dokumentation geändert ⇒ ja", () => {
      expect(lauf("--trocken").aus).toContain("RUECKWEG-AUTOMATIK ja (datenumstellung=keine)");
      const r = mitCommit(REV.fremd)();
      expect(r.stdout + r.stderr).toContain("RUECKWEG-AUTOMATIK ja (datenumstellung=keine)");
    });
    it("ausdrücklich erklärte Datenumstellung (ja, Rückweg verträglich) bei geändertem Server: Automatik gilt, wie erklärt", () => {
      rohErklaerung(gueltig({ umstellung: "ja", vertraeglich: "ja" }));
      const r = mitCommit(REV.server)();
      expect(r.stdout + r.stderr).toContain("RUECKWEG-AUTOMATIK ja (datenumstellung=ja)");
    });
    it.each([
      ["ohne Spiegel", { CENTRIC_SPIEGEL: "" }],
      ["Spiegel nicht vorhanden", { CENTRIC_SPIEGEL: "/nicht/vorhanden/spiegel.git" }],
    ])("%s ⇒ nein (inhalt-nicht-pruefbar)", (_n, extra) => {
      const r = lauf("--trocken", extra);
      expect(r.aus).toContain("RUECKWEG-AUTOMATIK nein (inhalt-nicht-pruefbar)");
    });
    it("Spiegel ist ein Verweis ⇒ nein (inhalt-nicht-pruefbar)", () => {
      symlinkSync(path.join(t, "spiegel.git"), path.join(t, "verweis.git"));
      expect(lauf("--trocken", { CENTRIC_SPIEGEL: path.join(t, "verweis.git") }).aus).toContain("RUECKWEG-AUTOMATIK nein (inhalt-nicht-pruefbar)");
    });
    it("Spiegel leer (Revision nicht auflösbar) ⇒ nein (inhalt-nicht-pruefbar)", () => {
      execFileSync(GITPROG, ["init", "-q", "--bare", path.join(t, "leer.git")], { env: { PATH: "/usr/bin:/bin" } });
      expect(lauf("--trocken", { CENTRIC_SPIEGEL: path.join(t, "leer.git") }).aus).toContain("RUECKWEG-AUTOMATIK nein (inhalt-nicht-pruefbar)");
    });
    it("laufende Revision ist unbekannt (nicht im Spiegel) ⇒ nein (andere-basis oder inhalt-nicht-pruefbar)", () => {
      rohErklaerung(gueltig({ gegen: "e".repeat(40) }));
      schreibe(path.join(stub, "bilder", ALT_TAG, "label"), "e".repeat(40));
      expect(lauf("--trocken").aus).toContain("RUECKWEG-AUTOMATIK nein (inhalt-nicht-pruefbar)");
    });
    it("ein Commit, den der Spiegel nicht kennt ⇒ nein (inhalt-nicht-pruefbar)", () => {
      const fremd = "d".repeat(40);
      schreibe(path.join(stub, "bilder", ID_NEU.slice(7), "label"), fremd);
      const r = spawnSync("bash", [VPS, fremd, summe, "--trocken"], { env, encoding: "utf8", timeout: 60_000 });
      expect(r.stdout + r.stderr).toContain("RUECKWEG-AUTOMATIK nein (inhalt-nicht-pruefbar)");
    });
    it.each([["relativ", "spiegel.git"], ["Leerzeichen", "/tmp/a b"], ["Zeilenumbruch", "/tmp/a\nb"]])("CENTRIC_SPIEGEL %s ⇒ Aufruf ungültig (Exit 2)", (_n, wert) => {
      expect(lauf("--trocken", { CENTRIC_SPIEGEL: wert }).code).toBe(2);
    });
    it("Ergebnisdatei: ja bzw. nein, nie ein anderer Inhalt; ein Verweis wird nicht beschrieben", () => {
      const datei = path.join(t, "ergebnis");
      expect(lauf("--trocken", { CENTRIC_RW_ERGEBNIS: datei }).code).toBe(0);
      expect(lies(datei)).toBe("ja\n");
      const l = mitCommit(REV.server);
      l("--trocken", { CENTRIC_RW_ERGEBNIS: datei });
      expect(lies(datei)).toBe("nein\n");
      const ziel = path.join(t, "ziel");
      schreibe(ziel, "unberuehrt");
      symlinkSync(ziel, path.join(t, "verweis"));
      l("--trocken", { CENTRIC_RW_ERGEBNIS: path.join(t, "verweis") });
      expect(lies(ziel)).toBe("unberuehrt");
      expect(lauf("--trocken", { CENTRIC_RW_ERGEBNIS: "relativ" }).code).toBe(2);
    });
    it("Mutant: ohne die Pfadliste wäre ein geänderter Server als „keine Datenumstellung“ durchgegangen (der Test erkennt das)", () => {
      const kopie = path.join(t, "kopie");
      cpSync(path.join(WURZEL, "deploy"), path.join(kopie, "deploy"), { recursive: true });
      const f = path.join(kopie, "deploy/autonom/vps-deploy.sh");
      const q = lies(f);
      expect(q).toContain("INHALT_PFADE=(server.mjs server src package.json package-lock.json)");
      schreibe(f, q.replace("INHALT_PFADE=(server.mjs server src package.json package-lock.json)", "INHALT_PFADE=(unbeteiligt.txt)"), 0o755);
      schreibe(path.join(stub, "bilder", ID_NEU.slice(7), "label"), REV.server);
      const r = spawnSync("bash", [f, REV.server, summe, "--trocken"], { env, encoding: "utf8", timeout: 60_000 });
      expect(r.stdout + r.stderr).toContain("RUECKWEG-AUTOMATIK ja (datenumstellung=keine)");
    });
    it("der Quelltext: Die Pfade stehen in einer Liste, der Vergleich nutzt den Spiegel, kein anderer Pfad setzt RW_AUTO", () => {
      const q = lies(VPS);
      expect(q).toContain("INHALT_PFADE=(server.mjs server src package.json package-lock.json)");
      expect(q).toMatch(/spiegel_git diff --quiet "\$voll" "\$COMMIT" -- "\$\{INHALT_PFADE\[@\]\}"/);
    });
  });

  it("Rückweg des Tors (Stufe A) kennt keine Erklärung: schlägt er fehl, bleibt der Dienst, wie er ist", () => {
    schreibe(path.join(stub, "bilder", ID_NEU.slice(7), "label"), COMMIT);
    fehlerfall("unhealthy_neu");
    const r = lauf("--ausfuehren", { CENTRIC_BILD_ID: ID_NEU, CENTRIC_TOR_RUECKWEG: "1" });
    expect(r.code, r.aus).toBe(7);
    expect(r.aus).toContain("rueckweg-ohne-erklaerung");
    expect(laeuft().bild).toBe(ID_NEU);
  });

  it("fehlt das Hilfsprogramm, bricht die Vorprüfung ab (kein Wechsel)", () => {
    const kopie = path.join(t, "kopie");
    cpSync(path.join(WURZEL, "deploy"), path.join(kopie, "deploy"), { recursive: true });
    rmSync(path.join(kopie, "deploy/rueckweg-daten.py"));
    const r = spawnSync("bash", [path.join(kopie, "deploy/autonom/vps-deploy.sh"), COMMIT, summe, "--ausfuehren"], { env, encoding: "utf8", timeout: 60_000 });
    expect(r.status).toBe(4);
    unveraendert();
  });

  it("der Quelltext: rueckweg() setzt nie zurück und startet nie ein Bild; RW_AUTO=ja nur in einem Zweig, die Erklärung nur aus dem geprüften Archiv", () => {
    const quelle = lies(VPS);
    const rumpf = quelle.split("\nrueckweg() {")[1].split("\n}")[0];
    expect(rumpf).not.toMatch(/override_zuruecksetzen|compose (up|start)|ruecksprung_gate/);
    expect(rumpf).toContain("r0_anhalten");
    expect(rumpf).toContain("ende 7");
    /* RW_AUTO wird nur in rueckweg_daten_bestimmen auf ja gesetzt, und dort in genau einem Zweig. */
    expect(quelle.match(/RW_AUTO=ja/g)).toHaveLength(1);
    expect(quelle).toMatch(/tar -xOf "\$ARCHIV" -- "\$DATENSTAND_PFAD"/);
    expect(quelle).not.toMatch(/CENTRIC_RUECKWEG_AUTO|RW_AUTO="\$\{/);
  });
});

describe.skipIf(!LINUX)("vps-deploy.sh: strikte Parameter- und Symlink-Prüfung (E-DEPLOY-1)", () => {
  it.each([
    ["CENTRIC_MINDEST_FREI mit Ausdruck", { CENTRIC_MINDEST_FREI: "a[$(true)]" }, "CENTRIC_MINDEST_FREI ungültig"],
    ["CENTRIC_MINDEST_FREI negativ", { CENTRIC_MINDEST_FREI: "-1" }, "CENTRIC_MINDEST_FREI ungültig"],
    ["CENTRIC_MINDEST_FREI zu lang (13 Stellen)", { CENTRIC_MINDEST_FREI: "1234567890123" }, "CENTRIC_MINDEST_FREI ungültig"],
    ["CENTRIC_MINDEST_FREI zu lang mit Nullen", { CENTRIC_MINDEST_FREI: "0000000000001" }, "CENTRIC_MINDEST_FREI ungültig"],
    ["CENTRIC_PROBE_RUHE nicht numerisch", { CENTRIC_PROBE_RUHE: "1;id" }, "CENTRIC_PROBE_RUHE ungültig"],
    ["CENTRIC_TAKT nicht numerisch", { CENTRIC_TAKT: "1s" }, "CENTRIC_TAKT ungültig"],
    ["CENTRIC_OEFFENTLICH mit Flag/Leerzeichen", { CENTRIC_OEFFENTLICH: "https://example.test -o /tmp/x" }, "CENTRIC_OEFFENTLICH ungültig"],
    ["CENTRIC_SPIEGEL mit ..", { CENTRIC_SPIEGEL: "/tmp/../etc" }, "CENTRIC_SPIEGEL ungültig"],
    ["CENTRIC_RW_ERGEBNIS mit ..", { CENTRIC_RW_ERGEBNIS: "/tmp/../etc/x" }, "CENTRIC_RW_ERGEBNIS ungültig"],
  ])("lehnt %s mit Exit 2 ab", (_name, extra, meldung) => {
    const r = lauf("--trocken", extra);
    expect(r.code, r.aus).toBe(2);
    expect(r.aus).toContain(meldung);
  });

  it("CENTRIC_MINDEST_FREI mit führenden Nullen (z. B. 08 / 12 Stellen) wird dezimal mit 10# gerechnet", () => {
    const r8 = lauf("--trocken", { CENTRIC_MINDEST_FREI: "08" });
    expect(r8.code, r8.aus).toBe(0);
    expect(r8.aus).not.toMatch(/base|octal|Oktal/i);
    const r12 = lauf("--trocken", { CENTRIC_MINDEST_FREI: "000000000008" });
    expect(r12.code, r12.aus).toBe(0);
    expect(lies(VPS)).toContain("10#${CENTRIC_MINDEST_FREI:-$n}");
  });

  it("lehnt ein verlinktes Quellarchiv ab (Exit 4)", () => {
    const link = path.join(t, "archiv-link.tar");
    symlinkSync(archiv, link);
    const r = lauf("--trocken", { CENTRIC_QUELLARCHIV: link });
    expect(r.code, r.aus).toBe(4);
    expect(r.aus).toContain("Verweis");
  });

  it("ruecksprung_gate weist unbekannte Prüfarten ab", () => {
    const fn = /^ruecksprung_gate\(\) \{[\s\S]*?^\}$/m.exec(lies(VPS))[0];
    const r = spawnSync("bash", ["-c", `LAUFLOG=/dev/null; RUECKSPRUNG=/bin/false; ${fn}\nruecksprung_gate "--help" "sha256:${"a".repeat(64)}" test`], { encoding: "utf8" });
    expect(r.status).toBe(2);
  });
});
