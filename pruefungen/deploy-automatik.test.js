/* ==========================================================================
   DEPLOY-AUTOMATIK (WP-31) — deploy/deploy.sh gegen einen Docker-Stub

   Wie pruefungen/deploy-skripte.test.js: ein falsches `docker` im PATH, das
   jeden Aufruf protokolliert und Antworten aus einem Zustandsverzeichnis
   liefert. Kein echter Container, kein Pull eines echten Bilds, keine reale
   .env. Dazu deploy-smoke.mjs gegen den echten server.mjs und
   deploy-abgleich.mjs gegen eine echte Sicherung (werkzeug/ablage-sicherung).

   Unter Windows nur mit Git Bash (CENTRIC_BASH oder Standardpfad).
   ========================================================================== */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, chmodSync, cpSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { serverStarten } from "./hilfen/port.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEPLOY = path.join(WURZEL, "deploy");
const REPO = "ghcr.io/rinats-png/dienstplaner";

function bashFinden() {
  if (process.env.CENTRIC_BASH) return process.env.CENTRIC_BASH;
  if (process.platform !== "win32") return "bash";
  const git = "C:/Program Files/Git/bin/bash.exe";
  return existsSync(git) ? git : null;
}
const BASH = bashFinden();
/* Git Bash unter Windows stellt /usr/bin vor den PATH — Ersatz für mv, cp,
   touch, df aus dem Stub-Verzeichnis greift dort nicht. Diese Prüfungen
   laufen in der CI (Linux). */
const FAKES_FEHLEN = process.platform === "win32" && !process.env.CENTRIC_BASH_OHNE_PFAD;
const FLOCK = BASH ? spawnSync(BASH, ["-c", "command -v flock"], { encoding: "utf8" }).status === 0 : false;
const p = (x) => x.replace(/\\/g, "/");

const P00 = "sha256:f03a8514db6f07db5617e6818edd6505f0607d52ffcf5f985c862cfefc9c5a79";
const A = "sha256:" + "a".repeat(64);
const B = "sha256:" + "b".repeat(64);
const COMMIT_A = "1".repeat(40);
const COMMIT_B = "2".repeat(40);
const ID_A = "sha256:" + "1a".repeat(32);
const ID_B = "sha256:" + "1b".repeat(32);

const STUB = `#!/usr/bin/env bash
# Docker-Stub für deploy.sh. Zustand liegt in $STUB_DIR.
z="$STUB_DIR"
printf '%s\\n' "$*" >>"$z/aufrufe.log"
case "$1" in
  info) echo "stub-info" ;;
  ps)
    c="$z/container"
    if [[ -f "$c/status" ]]; then
      case "$(cat "$c/status")" in
        running) echo "Up 5 minutes (healthy)" ;;
        *) echo "Exited (0) 1 second ago" ;;
      esac
    fi ;;
  image)
    fmt="$4"; ref="$5"; hex="\${ref##*@sha256:}"; d="$z/bilder/$hex"
    if [[ ! -d "$d" ]]; then echo "Error: No such image: $ref" >&2; exit 1; fi
    case "$fmt" in
      *revision*) if [[ -f "$d/label" ]]; then cat "$d/label"; else echo "<no value>"; fi ;;
      *.Id*) cat "$d/id" ;;
      *) echo "stub: unbekanntes Format $fmt" >&2; exit 9 ;;
    esac ;;
  inspect)
    if [[ "$2" != --format ]]; then  # W88 F14e: docker inspect <dienst> als JSON
      if [[ -f "$z/haertung_container_abweichung" ]]; then ro=false; else ro=true; fi
      printf '[{"Name":"/centric-dp-web","State":{"Running":true},"Config":{"User":"1000:1000","Env":["NODE_ENV=production"]},''"HostConfig":{"ReadonlyRootfs":%s,"CapDrop":["ALL"],"CapAdd":null,"Privileged":false,"SecurityOpt":["no-new-privileges:true"],''"Tmpfs":{"/tmp":""},"PortBindings":{}},"Mounts":[{"Type":"bind","Source":"%s/data","Destination":"/data","RW":true},''{"Type":"bind","Source":"%s/zustand","Destination":"/zustand","RW":true}]}]' "$ro" "$CENTRIC_VERZ" "$CENTRIC_VERZ"
      exit 0
    fi
    fmt="$3"; c="$z/container"
    if [[ ! -f "$c/status" ]]; then echo "Error: No such object: $4" >&2; exit 1; fi
    case "$fmt" in
      *Health*) cat "$c/health" ;;
      *State.Status*) echo "$(cat "$c/status") $(cat "$c/restarts") $(cat "$c/image")" ;;
      *.Image*) cat "$c/image" ;;
      *) echo "stub: unbekanntes Format $fmt" >&2; exit 9 ;;
    esac ;;
  compose)
    shift; proj=""
    while [[ $# -gt 0 ]]; do
      case "$1" in
        --project-directory) proj="$2"; shift 2 ;;
        -f) shift 2 ;;
        *) break ;;
      esac
    done
    c="$z/container"; mkdir -p "$c"
    case "$1" in
      up)
        if [[ -n "\${IMAGE_DIGEST:-}" ]]; then dg="$IMAGE_DIGEST"; else dg="$(grep '^IMAGE_DIGEST=' "$proj/.env" | tail -n1 | cut -d= -f2)"; fi
        hex="\${dg#sha256:}"
        cat "$z/bilder/$hex/id" >"$c/image"
        echo running >"$c/status"; [[ -f "$c/restarts" ]] || echo 0 >"$c/restarts"
        if [[ -f "$z/health_nach_up" && "$dg" == "$(cat "$z/neues_digest" 2>/dev/null)" ]]; then cp "$z/health_nach_up" "$c/health"; else echo healthy >"$c/health"; fi
        if [[ -f "$z/schreibt_nach_up" ]]; then mkdir -p "$proj/data/centric"; echo neu >"$proj/data/centric/neu.json"; fi
        # S3: das neue Bild hinterlässt nur im Zustandsverzeichnis eine Spur des P0-Schutzes (data/ bleibt unberührt)
        if [[ -f "$z/schreibt_zustand_nach_up" && "$dg" == "$(cat "$z/neues_digest" 2>/dev/null)" ]]; then mkdir -p "$proj/zustand"; echo '{}' >"$proj/zustand/widerrufstand-hoechststand.json"; fi
        if [[ -f "$z/schreibt_zustand_datei_nach_up" && "$dg" == "$(cat "$z/neues_digest" 2>/dev/null)" ]]; then
          ziel_rel="$(cat "$z/schreibt_zustand_datei_nach_up")"
          mkdir -p "$(dirname "$proj/zustand/$ziel_rel")"
          echo '{}' >"$proj/zustand/$ziel_rel"
        fi
        if [[ -f "$z/entfernt_zustand_nach_up" && "$dg" == "$(cat "$z/neues_digest" 2>/dev/null)" ]]; then rm -rf "$proj/zustand"; fi ;;
      stop) echo exited >"$c/status" ;;
      config)
        if [[ -f "$z/haertung_abweichung" ]]; then ro=false; else ro=true; fi
        printf '{"services":{"centric-dp-web":{"user":"1000:1000","read_only":%s,"tmpfs":["/tmp"],"cap_drop":["ALL"],''"security_opt":["no-new-privileges:true"],"environment":{"NODE_ENV":"production"},"volumes":[''{"type":"bind","source":"%s/data","target":"/data"},{"type":"bind","source":"%s/zustand","target":"/zustand"}]}}}' "$ro" "$CENTRIC_VERZ" "$CENTRIC_VERZ" ;;
      *) echo "stub: compose $1 nicht nachgebildet" >&2; exit 9 ;;
    esac ;;
  stop) echo exited >"$z/container/status" ;;
  # K3-R: Rückfall der Schutzprobe ohne Ausführung im Abbild (create, cp der beiden Module, rm)
  create)
    [[ -f "$z/create_fehler" ]] && { echo "stub: create scheitert" >&2; exit 1; }
    for a in "$@"; do ref="$a"; done; hex="\${ref##*@sha256:}"; echo "$hex" >"$z/probe_behaelter"; echo probe0123456789 ;;
  cp)
    hex="$(cat "$z/probe_behaelter" 2>/dev/null)"
    f="\${2##*/}"
    if [[ -f "$z/ziel_geschuetzt" || -f "$z/geschuetzt_$hex" ]] || { [[ "$f" == widerrufstand.mjs && -f "$z/nur_basis_$hex" ]]; } || { [[ "$f" == widerrufstand-tor.mjs && -f "$z/nur_tor_$hex" ]]; }; then :; else echo "stub: Could not find the file" >&2; exit 1; fi ;;
  rm) : ;;
  pull)
    [[ -f "$z/pull_verboten" ]] && { echo "stub: pull verboten" >&2; exit 99; }
    hex="\${2##*@sha256:}"
    if [[ -d "$z/ziehbar/$hex" ]]; then mkdir -p "$z/bilder"; cp -r "$z/ziehbar/$hex" "$z/bilder/$hex"; echo "pulled"; else echo "stub: unbekannt" >&2; exit 1; fi ;;
  exec)
    cat >/dev/null
    if [[ -f "$z/smoke_fehler" ]]; then echo "FEHLER  GET /gesund: 500"; echo "SMOKE FEHLGESCHLAGEN (1)"; exit 1; fi
    echo "SMOKE OK" ;;
  logs) if [[ -f "$z/logs" ]]; then exec cat "$z/logs"; fi ;;
  run)
    shift; ep=""; sich=""; alles="$*"
    while [[ $# -gt 0 ]]; do
      case "$1" in
        --entrypoint) ep="$2"; shift 2; shift; break ;;
        -v) v="$2"; [[ "$v" == *:/sicherungen ]] && sich="\${v%:/sicherungen}"; shift 2 ;;
        *) shift ;;
      esac
    done
    case "$ep" in
      grep) [[ -f "$z/kennt_xff" ]] ;;
      test) # S3: Probelauf der Rücksprungsperre (trägt das Abbild den P0-Schutz?); K3: auch je Abbild (geschuetzt_<hex>)
        r="\${alles##*@sha256:}"; hex="\${r%% *}"
        printf '%s\\n' "$alles" >>"$z/probe.log"
        [[ -f "$z/test_technisch" ]] && { echo "stub: test nicht ausfuehrbar" >&2; exit 126; }
        # wie \`test -f A -a -f B\`: nur die genannten Dateien zählen (Auflage A1); nur_basis_<hex> / nur_tor_<hex> = ein Modul
        ok=1; n=0
        for a in "$@"; do
          case "$a" in
            /app/server/lib/*)
              n=$((n + 1)); f="\${a##*/}"
              if [[ -f "$z/ziel_geschuetzt" || -f "$z/geschuetzt_$hex" ]] || { [[ "$f" == widerrufstand.mjs && -f "$z/nur_basis_$hex" ]]; } || { [[ "$f" == widerrufstand-tor.mjs && -f "$z/nur_tor_$hex" ]]; }; then :; else ok=0; fi ;;
          esac
        done
        ((n > 0 && ok)) ;;
      node)
        case "$alles" in
          *" sichern "*)
            [[ -f "$z/sichern_fehler" ]] && { echo "stub: sichern scheitert" >&2; exit 1; }
            nr=$(cat "$z/sich_nr" 2>/dev/null || echo 0); echo $((nr + 1)) >"$z/sich_nr"
            n="centric-sicherung-20261103T$(printf '%06d' "$nr")Z"; mkdir -p "$sich/$n"; touch "$sich/$n/FERTIG"
            echo "Sicherung vollständig: /sicherungen/$n"; echo "  3 Dateien, 300 Bytes" ;;
          *" pruefen "*) [[ -f "$z/pruefen_fehler" ]] && exit 1; echo "In Ordnung: 3 Dateien" ;;
          *deploy-abgleich*)
            if [[ -f "$z/abgleich_fehler" ]]; then echo '{"ok":false,"abweichend":1}'; exit 1; fi
            if [[ -f "$z/abgleich_nachstart" ]]; then echo '{"ok":true,"gleich":3,"nachStart":2}'; else echo '{"ok":true,"gleich":3,"nachStart":0}'; fi ;;
          *) echo "stub: run node unbekannt: $alles" >&2; exit 9 ;;
        esac ;;
      *) echo "stub: run $ep unbekannt" >&2; exit 9 ;;
    esac ;;
  *) echo "stub: docker $1 nicht nachgebildet" >&2; exit 9 ;;
esac
`;

function liste(zeilen) {
  return ["# Probeliste", "", "| Digest | Commit | Datum | Abnahmebericht | Status | Grund |", "|---|---|---|---|---|---|",
    ...zeilen.map(([d, c, s, g = ""]) => `| \`${d}\` | \`${c}\` | 2026-11-01 | docs/probe.md | ${s} | ${g} |`), ""].join("\n");
}

let tmp, stubDir, verz, bin;
const datei = (n) => path.join(stubDir, n);
const setze = (n, inhalt = "") => writeFileSync(datei(n), inhalt);

function bild(ort, digest, id, label) {
  const d = path.join(stubDir, ort, digest.slice(7));
  mkdirSync(d, { recursive: true });
  writeFileSync(path.join(d, "id"), id + "\n");
  if (label !== undefined) writeFileSync(path.join(d, "label"), label + "\n");
}

function lauf(args = [], env = {}) {
  const umgebung = { ...process.env, PATH: bin + path.delimiter + process.env.PATH, STUB_DIR: p(stubDir),
    CENTRIC_VERZ: p(verz), CENTRIC_FREIGABEN: p(path.join(verz, "FREIGEGEBENE-IMAGES.md")),
    CENTRIC_WARTEZEIT: "90", CENTRIC_TAKT: "1", CENTRIC_NACHBEOBACHTUNG: "0",
    ...(FLOCK ? {} : { CENTRIC_OHNE_FLOCK: "1" }), ...env };
  for (const n of ["IMAGE_DIGEST", "IMAGE_TAG", "SSH_ORIGINAL_COMMAND"]) if (!(n in env)) delete umgebung[n];
  const r = spawnSync(BASH, [p(path.join(DEPLOY, "deploy.sh")), ...args], { encoding: "utf8", env: umgebung });
  return { code: r.status, alles: r.stdout + r.stderr };
}
const aufrufe = () => (existsSync(datei("aufrufe.log")) ? readFileSync(datei("aufrufe.log"), "utf8") : "");
const env = () => readFileSync(path.join(verz, ".env"), "utf8");
const protokoll = () => (existsSync(path.join(verz, "betrieb-protokoll.log")) ? readFileSync(path.join(verz, "betrieb-protokoll.log"), "utf8") : "");
const containerStatus = () => readFileSync(path.join(stubDir, "container", "status"), "utf8").trim();
const containerBild = () => readFileSync(path.join(stubDir, "container", "image"), "utf8").trim();
/** Ein Befehl im Stub-PATH, der scheitert, wenn sein letztes Argument passt; sonst der echte. */
function scheitert(befehl, muster) {
  writeFileSync(path.join(bin, befehl), `#!/usr/bin/env bash
for a in "$@"; do letzt="$a"; done
if [[ "$letzt" == ${muster} ]]; then echo "stub: ${befehl} scheitert" >&2; exit 1; fi
exec /usr/bin/${befehl} "$@"
`);
  chmodSync(path.join(bin, befehl), 0o755);
}
const kopien = () => readdirSync(verz).filter((f) => f.startsWith(".env.vor-deploy-"));
const ENV_START = `CENTRIC_PFEFFER=nur-probe\nIMAGE_DIGEST=${B}\nCENTRIC_VERTRAUTE_PROXYS=172.18.0.0/16\n`;

beforeEach(() => {
  tmp = mkdtempSync(path.join(tmpdir(), "centric-deploy-auto-"));
  stubDir = path.join(tmp, "stub");
  verz = path.join(tmp, "app");
  bin = path.join(tmp, "bin");
  for (const d of [stubDir, verz, bin, path.join(verz, "data"), path.join(stubDir, "container")]) mkdirSync(d, { recursive: true });
  writeFileSync(path.join(bin, "docker"), STUB);
  chmodSync(path.join(bin, "docker"), 0o755);
  writeFileSync(path.join(verz, "compose.yml"), "# Stub liest diese Datei nicht\n");
  /* K2-Nachbesserung A2: ein alter, betriebener Stand hat Ablagedateien (ein Datenverzeichnis ohne jeden Eintrag gilt für ruecksprung.sh als unklar). */
  mkdirSync(path.join(verz, "data", "centric"), { recursive: true });
  writeFileSync(path.join(verz, "data", "centric", "raum%3Aprobe%3A2026-08.json"), "{}");
  /* K3-R: ein betriebener Host hat auch ein Zustandsverzeichnis; die Prüfung vor der Auslieferung (ruecksprung.sh --pruefen) liest es. */
  mkdirSync(path.join(verz, "zustand"), { recursive: true });
  writeFileSync(path.join(verz, ".env"), ENV_START);
  writeFileSync(path.join(verz, "FREIGEGEBENE-IMAGES.md"), liste([[A, COMMIT_A, "aktiv"], [B, COMMIT_B, "vorherig"]]));
  writeFileSync(path.join(verz, "endpruefung.digest"), A + "\n");
  bild("bilder", A, ID_A, COMMIT_A);
  bild("bilder", B, ID_B, COMMIT_B);
  /* Der alte Stand läuft. */
  const c = path.join(stubDir, "container");
  writeFileSync(path.join(c, "status"), "running\n");
  writeFileSync(path.join(c, "health"), "healthy\n");
  writeFileSync(path.join(c, "image"), ID_B + "\n");
  writeFileSync(path.join(c, "restarts"), "0\n");
  setze("kennt_xff");
  setze("neues_digest", A);
  /* ZM-E2 B: die Auslieferung verlangt den P0-Schutz für jedes Ziel (auch ohne Spur); das Ziel A trägt ihn wie der Kandidat. */
  setze("geschuetzt_" + A.slice(7));
});
afterEach(() => { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });

describe.skipIf(!BASH)("deploy.sh gegen Docker-Stub", { timeout: 180000 }, () => {
  it("Erfolg: prüfen, anhalten, sichern, .env nur IMAGE_DIGEST, starten, healthy, Smoke, Log, Abgleich", () => {
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(0);
    expect(env()).toBe(ENV_START.replace(`IMAGE_DIGEST=${B}`, `IMAGE_DIGEST=${A}`));
    expect(kopien()).toHaveLength(1);
    expect(containerStatus()).toBe("running");
    expect(containerBild()).toBe(ID_A);
    const a = aufrufe();
    const reihe = ["compose --project-directory", " stop centric-dp-web", " sichern --quelle /data", " pruefen --sicherung",
      " up -d --pull never centric-dp-web", "exec -i centric-dp-web node", "logs --since", "/deploy-abgleich.mjs /sicherung /data"];
    let pos = -1;
    for (const t of reihe) { const i = a.indexOf(t, pos + 1); expect(i, t).toBeGreaterThan(pos); pos = i; }
    expect(a).not.toMatch(/^pull /m);                         // Bild lag lokal: kein Pull
    expect(a).toMatch(/run .*--network none .*-v [^ ]*data:\/data:ro/);
    expect(protokoll()).toMatch(/erfolgreich digest=sha256:a{64}/);
    expect(protokoll()).toMatch(/haertung config ok[\s\S]*haertung container ok/);
  });

  it("S-6: mit CENTRIC_KOPIEN_SCHLUESSEL liegt die vorige .env nur verschlüsselt (.tar.gpg, 600), entschlüsselbar; ohne wie bisher", () => {
    const cfg = path.join(tmp, "cfg");
    mkdirSync(cfg, { mode: 0o700 });
    const schl = path.join(cfg, "kopien.schluessel");
    const werkzeug = path.join(DEPLOY, "sicherung", "kopien-verschluesseln.sh");
    expect(spawnSync(BASH, [werkzeug, "schluessel-anlegen", schl]).status).toBe(0);
    const r = lauf([A], { CENTRIC_KOPIEN_SCHLUESSEL: p(schl) });
    expect(r.code, r.alles).toBe(0);
    const k = kopien();
    expect(k).toHaveLength(1);
    expect(k[0]).toMatch(/^\.env\.vor-deploy-\d{8}T\d{6}Z\.tar\.gpg$/);
    const kopie = path.join(verz, k[0]);
    expect(readFileSync(kopie).includes(Buffer.from("nur-probe"))).toBe(false);
    const zurueck = path.join(tmp, "env-zurueck");
    expect(spawnSync(BASH, [werkzeug, "entschluesseln", "--schluessel", schl, kopie, zurueck]).status).toBe(0);
    expect(readFileSync(path.join(zurueck, ".env"), "utf8")).toBe(ENV_START);
    expect(readdirSync(verz).filter((f) => f.startsWith(".unfertig"))).toEqual([]);
  });

  it("S-6 (W14 L-2): unbrauchbarer Kopienschlüssel (Modus 644) → Abbruch in der Vorprüfung, vor dem Stop", () => {
    const cfg = path.join(tmp, "cfg");
    mkdirSync(cfg, { mode: 0o700 });
    const schl = path.join(cfg, "kopien.schluessel");
    expect(spawnSync(BASH, [path.join(DEPLOY, "sicherung", "kopien-verschluesseln.sh"), "schluessel-anlegen", schl]).status).toBe(0);
    chmodSync(schl, 0o644);
    const r = lauf([A], { CENTRIC_KOPIEN_SCHLUESSEL: p(schl) });
    expect(r.code, r.alles).toBe(4);
    expect(aufrufe()).not.toMatch(/ stop /);
    expect(env()).toBe(ENV_START);
    expect(kopien()).toEqual([]);
    expect(containerStatus()).toBe("running");
  });

  it("fehlt das Bild lokal: genau EIN Pull, und zwar per Digest", () => {
    rmSync(path.join(stubDir, "bilder", A.slice(7)), { recursive: true });
    bild("ziehbar", A, ID_A, COMMIT_A);
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(0);
    const pulls = aufrufe().split("\n").filter((z) => z.startsWith("pull "));
    expect(pulls).toEqual([`pull ${REPO}@${A}`]);
  });

  it("nicht healthy → R0 (abschalten.sh), kein Rücksprung ohne Schalter", () => {
    setze("health_nach_up", "unhealthy\n");
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(1);
    expect(containerStatus()).toBe("exited");
    expect(protokoll()).toMatch(/fehlgeschlagen, R0 erreicht/);
    expect(aufrufe()).not.toContain("exec -i");
  });

  it("W88 F14e: aufgelöste Konfiguration weicht ab → Abbruch vor jedem Wechsel (kein Stop, .env unverändert)", () => {
    setze("haertung_abweichung");
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(4);
    expect(r.alles).toMatch(/keine Umschaltung/);
    expect(env()).toBe(ENV_START);
    expect(containerStatus()).toBe("running");
    expect(containerBild()).toBe(ID_B);
    expect(aufrufe()).toMatch(/ config --format json$/m);
    expect(aufrufe()).not.toMatch(/ stop centric-dp-web| up -d /);
    expect(protokoll()).toMatch(/haertung config ABWEICHUNG/);
  });

  it("W88 F14e: gestarteter Container weicht ab → R0", () => {
    setze("haertung_container_abweichung");
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(1);
    expect(containerStatus()).toBe("exited");
    expect(protokoll()).toMatch(/haertung container ABWEICHUNG/);
    expect(protokoll()).toMatch(/fehlgeschlagen, R0 erreicht/);
    expect(aufrufe()).not.toContain("exec -i");
  });

  it("Smoke-Fehler → R0", () => {
    setze("smoke_fehler");
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(1);
    expect(r.alles).toContain("SMOKE FEHLGESCHLAGEN");
    expect(containerStatus()).toBe("exited");
    expect(protokoll()).toMatch(/R0 erreicht/);
  });

  it("WARNUNG zu X-Forwarded-For im Log → R0", () => {
    setze("logs", "WARNUNG: Anfrage mit X-Forwarded-For, aber CENTRIC_VERTRAUTE_PROXYS ist leer.\n");
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(1);
    expect(containerStatus()).toBe("exited");
  });

  it("Manifestabgleich weicht ab → R0", () => {
    setze("abgleich_fehler");
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(1);
    expect(containerStatus()).toBe("exited");
  });

  it("--bei-fehler=ruecksprung: Smoke-Fehler → zurück auf vorherig (B), healthy", () => {
    setze("smoke_fehler");
    const r = lauf([A, "--bei-fehler=ruecksprung"]);
    expect(r.code, r.alles).toBe(1);
    expect(containerStatus()).toBe("running");
    expect(containerBild()).toBe(ID_B);
    expect(env()).toContain(`IMAGE_DIGEST=${B}`);
    expect(protokoll()).toMatch(/ruecksprung erfolgreich nach=sha256:b{64}/);
  });

  it("--bei-fehler=ruecksprung ohne vorherig → R0", () => {
    writeFileSync(path.join(verz, "FREIGEGEBENE-IMAGES.md"), liste([[A, COMMIT_A, "aktiv"]]));
    setze("smoke_fehler");
    const r = lauf([A, "--bei-fehler=ruecksprung"]);
    expect(r.code, r.alles).toBe(1);
    expect(r.alles).toMatch(/Kein zulässiges Rücksprungziel/);
    expect(containerStatus()).toBe("exited");
  });

  it("gesperrter Digest: abgelehnt, bevor Docker etwas tut", () => {
    const r = lauf([P00]);
    expect(r.code, r.alles).toBe(3);
    expect(r.alles).toMatch(/GESPERRT/);
    expect(aufrufe()).not.toMatch(/^(pull|compose|run|exec)/m);
    expect(env()).toBe(ENV_START);
    expect(containerStatus()).toBe("running");
  });

  /* K2-Nachbesserung B2 (Review 15.12.2026): deploy.sh liefert auch einen Digest mit Status „vorherig“ aus. Betriebsregel:
     jedes Abbild vor dem Rücksprungschutz steht in der Freigabeliste auf „gesperrt“ (docs/BETRIEBSHANDBUCH.md §4). */
  describe("B2: Auslieferung eines älteren Abbilds vor dem Rücksprungschutz (Betriebsregel Sperrliste)", () => {
    /* Lage nach der Auslieferung des Kandidaten: aktiv = A (neu, läuft), das Vorgängerabbild B ist alt; der neue Stand hat Spuren hinterlassen. */
    const nachKandidat = (statusB, grund = "") => {
      writeFileSync(path.join(verz, "FREIGEGEBENE-IMAGES.md"), liste([[A, COMMIT_A, "aktiv"], [B, COMMIT_B, statusB, grund]]));
      writeFileSync(path.join(verz, ".env"), ENV_START.replace(`IMAGE_DIGEST=${B}`, `IMAGE_DIGEST=${A}`));
      writeFileSync(path.join(stubDir, "container", "image"), ID_A + "\n");
      mkdirSync(path.join(verz, "zustand"), { recursive: true });
      writeFileSync(path.join(verz, "zustand", "widerrufstand-sperre.json"), "{}");
      writeFileSync(path.join(verz, "zustand", "widerrufstand-hoechststand.json"), "{}");
    };

    it("Sperrliste: Eintrag „gesperrt“ für das alte Abbild → deploy.sh Exit 3, auch im Trockenlauf, nichts verändert", () => {
      nachKandidat("gesperrt", "kein P0-Schutz des Widerrufstands");
      const vorher = env();
      for (const zusatz of [[], ["--trocken"], ["--bei-fehler=ruecksprung"]]) {
        const r = lauf([B, ...zusatz]);
        expect(r.code, r.alles).toBe(3);
        expect(r.alles).toMatch(/GESPERRT/);
        expect(aufrufe()).not.toMatch(/^(pull|compose|run|exec)/m);
        expect(env()).toBe(vorher);
        expect(containerBild()).toBe(ID_A);
      }
    });

    it("Sperrliste: ein Digest-Präfix (mindestens 8 Hex) sperrt jedes Abbild, dessen Digest damit beginnt", () => {
      writeFileSync(path.join(verz, "FREIGEGEBENE-IMAGES.md"), liste([[A, COMMIT_A, "aktiv"], [B.slice(0, 15), COMMIT_B, "gesperrt", "kein P0-Schutz"]]));
      const r = lauf([B]);
      expect(r.code, r.alles).toBe(3);
      expect(r.alles).toMatch(/GESPERRT/);
    });

    it("Rücksprungweg bleibt dicht: ruecksprung.sh findet bei gesperrtem Vorgänger kein Ziel (Exit 3)", () => {
      nachKandidat("gesperrt", "kein P0-Schutz des Widerrufstands");
      const r = spawnSync(BASH, [p(path.join(DEPLOY, "ruecksprung.sh"))], { encoding: "utf8",
        env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH, STUB_DIR: p(stubDir), CENTRIC_VERZ: p(verz),
          CENTRIC_FREIGABEN: p(path.join(verz, "FREIGEGEBENE-IMAGES.md")) } });
      expect(r.status, r.stdout + r.stderr).toBe(3);
      expect(env()).toContain(`IMAGE_DIGEST=${A}`);
    });

    it("K3-R (vorher: offene Lücke): ohne Sperrlisteneintrag verweigert deploy.sh das Vorgängerabbild bei Spuren selbst, auch im Trockenlauf", () => {
      /* Folge der Betreiberfreigabe vom 15.12.2026 (deploy/deploy.sh): Der frühere Test hielt fest, dass deploy.sh hier Exit 0 liefert.
         Jetzt prüft deploy.sh die Spuren selbst, die Liste ist nur noch die zweite Schicht. */
      nachKandidat("vorherig");
      writeFileSync(path.join(verz, "endpruefung.digest"), B + "\n");
      const vorher = env();
      for (const zusatz of [[], ["--trocken"], ["--bei-fehler=ruecksprung"]]) {
        const r = lauf([B, ...zusatz]);
        expect(r.code, r.alles).toBe(3);
        expect(r.alles).toMatch(/Auslieferung VERWEIGERT \(Rücksprungsperre\)/);
        expect(aufrufe()).not.toMatch(/^pull | stop | up -d| sichern /m);
        expect(env()).toBe(vorher);
        expect(containerBild()).toBe(ID_A);
      }
    });

    it("K3-R: dasselbe Vorgängerabbild MIT P0-Schutz (ein Abbild, das den Widerrufstand selbst prüft) wird nicht aufgehalten", () => {
      nachKandidat("vorherig");
      writeFileSync(path.join(verz, "endpruefung.digest"), B + "\n");
      setze("geschuetzt_" + B.slice(7));
      const r = lauf([B, "--trocken"]);
      expect(r.code, r.alles).toBe(0);
      expect(r.alles).toContain("TROCKENLAUF");
    });
  });

  it("nicht freigegebener Digest und Tag statt Digest: abgelehnt", () => {
    expect(lauf(["sha256:" + "c".repeat(64)]).code).toBe(4);
    expect(lauf(["latest"]).code).toBe(2);
    expect(env()).toBe(ENV_START);
  });

  it("Trockenlauf: keine Wirkung — kein Pull, kein Stop, keine .env, kein Protokoll", () => {
    const r = lauf([A, "--trocken"]);
    expect(r.code, r.alles).toBe(0);
    expect(r.alles).toContain("TROCKENLAUF");
    /* W96: der Trockenlauf führt die Config-Prüfung der Härtung aus — nur `compose … config --format json` (lesend). */
    expect(aufrufe()).not.toMatch(/^(pull|exec)/m);
    expect(aufrufe().split("\n").filter((z) => /^run/.test(z) && !/--entrypoint (test|grep) /.test(z))).toEqual([]);   // nur lesende Proben auf dem Ziel (Schutzprobe ZM-E2 B, Vertrauensliste)
    expect(aufrufe().split("\n").filter((z) => /^compose/.test(z) && !/ config --format json$/.test(z))).toEqual([]);
    expect(aufrufe()).toMatch(/ config --format json$/m);
    expect(r.alles).toMatch(/HAERTUNG OK/);
    expect(env()).toBe(ENV_START);
    expect(kopien()).toEqual([]);
    expect(protokoll()).toBe("");
    expect(containerStatus()).toBe("running");
  });

  it("W96 Trockenlauf: Härtung der aufgelösten Konfiguration weicht ab → Abbruch 4, nichts geändert, kein Protokoll", () => {
    setze("haertung_abweichung");
    const r = lauf([A, "--trocken"]);
    expect(r.code, r.alles).toBe(4);
    expect(r.alles).toMatch(/keine Umschaltung/);
    expect(env()).toBe(ENV_START);
    expect(protokoll()).toBe("");
    expect(aufrufe()).not.toMatch(/ stop centric-dp-web| up -d /);
  });

  it("fehlende Proxy-Liste bei einem Bild, das sie kennt: Abbruch vor jedem Wechsel", () => {
    const ohne = ENV_START.replace(/^CENTRIC_VERTRAUTE_PROXYS=.*\n/m, "");
    writeFileSync(path.join(verz, ".env"), ohne);
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(4);
    expect(r.alles).toMatch(/CENTRIC_VERTRAUTE_PROXYS/);
    expect(aufrufe()).not.toMatch(/ stop | up -d|sichern/);
    expect(env()).toBe(ohne);
    expect(containerStatus()).toBe("running");
  });

  it("B1: leere Proxy-Liste bricht immer ab — auch bei einem Bild ohne WP-32b, auch im Trockenlauf", () => {
    rmSync(datei("kennt_xff"));
    for (const z of ["", "CENTRIC_VERTRAUTE_PROXYS=\n", "CENTRIC_VERTRAUTE_PROXYS=\"\"\n"]) {
      writeFileSync(path.join(verz, ".env"), ENV_START.replace(/^CENTRIC_VERTRAUTE_PROXYS=.*\n/m, z));
      for (const extra of [[], ["--trocken"]]) {
        const r = lauf([A, ...extra]);
        expect(r.code, JSON.stringify(z) + extra).toBe(4);
        expect(r.alles).toMatch(/Caddys feste Adresse/);
      }
    }
    expect(aufrufe()).not.toMatch(/ stop | up -d|sichern|^pull /m);
  });

  it("Bild ohne Vertrauensliste (vor WP-32b) mit gesetzter Liste: läuft", () => {
    rmSync(datei("kennt_xff"));
    expect(lauf([A]).code).toBe(0);
  });

  it("Sicherung scheitert: alter Stand läuft wieder, nichts gewechselt", () => {
    setze("sichern_fehler");
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(1);
    expect(env()).toBe(ENV_START);
    expect(containerStatus()).toBe("running");
    expect(containerBild()).toBe(ID_B);
    expect(aufrufe()).not.toContain("exec -i");
  });

  it("Wartezeit unter 90 s wird abgelehnt (Übernahme der Prozesssperre)", () => {
    expect(lauf([A], { CENTRIC_WARTEZEIT: "30" }).code).toBe(2);
  });

  it("IMAGE_DIGEST in der Shell wird abgelehnt", () => {
    expect(lauf([A], { IMAGE_DIGEST: B }).code).toBe(4);
  });

  it("Forced Command: nur „deploy <digest> [--trocken] [--bei-fehler=…]“", () => {
    expect(lauf(["--ssh"], { SSH_ORIGINAL_COMMAND: `deploy ${A} --trocken` }).code).toBe(0);
    expect(lauf(["--ssh"], { SSH_ORIGINAL_COMMAND: `deploy ${A} --trocken --bei-fehler=ruecksprung` }).code).toBe(0);
    for (const b of [`deploy ${A}; rm -rf /`, "deploy latest", `deploy ${A} --ohne-label`, `bash -c id`, "", `deploy ${A} $(id)`]) {
      const r = lauf(["--ssh"], { SSH_ORIGINAL_COMMAND: b });
      expect(r.code, b).toBe(2);
    }
    expect(lauf(["--ssh", A]).code).toBe(2);
    /* W96: Trockenläufe rufen nur das lesende `compose … config --format json` (Härtungsprüfung). */
    expect(aufrufe()).not.toMatch(/^(pull|exec)| sichern /m);
    expect(aufrufe().split("\n").filter((z) => /^compose/.test(z) && !/ config --format json$/.test(z))).toEqual([]);
  });
});

/* ==========================================================================
   K3-R (Betreiberfreigabe 15.12.2026 abends, deploy/deploy.sh und deploy/ruecksprung.sh): Prüfung vor der Auslieferung.
   deploy.sh fragt vor jeder Handlung ruecksprung.sh --pruefen=vorab|ausliefern|neustart|schutz. Ein Ziel mit P0-Schutz
   (widerrufstand*.mjs im Abbild) wird nie aufgehalten; ein Ziel vor dem Rücksprungschutz nur bei sauberem, eindeutig lesbarem Zustand
   ausgeliefert; die eingebauten Sperren gelten zusätzlich nach Bild-ID, Commit und Label. Alles gegen Attrappen.
   ========================================================================== */
const ID_SPERRE_1 = "sha256:5ca21efd5cdc6d8de2dff1f9050823196c359590a53d06703818f67efbacdd1b";
const COMMIT_SPERRE_1 = "006029bdf15e0d3a8973c8fc7c6c1c7fce4d3825";
const ID_SPERRE_2 = "sha256:1b51901acbd7b4194cdd889269d6c2f5668feb00482594d368ba352297b69e9a";
const COMMIT_SPERRE_2 = "ad83292074b69056bc1ae2661433106a249c5b4a";

describe.skipIf(!BASH)("K3-R: Prüfung vor der Auslieferung in deploy.sh", { timeout: 180000 }, () => {
  const schutz = (d) => setze("geschuetzt_" + d.slice(7));
  /* Die Fälle dieses Blocks gehen von einem Ziel ohne Schutz aus, solange sie nicht schutz(A) setzen. */
  beforeEach(() => { rmSync(datei("geschuetzt_" + A.slice(7)), { force: true }); });
  const zu = (...t) => path.join(verz, "zustand", ...t);
  const da = (...t) => path.join(verz, "data", ...t);
  const schreibe = (f, inhalt = "{}") => { mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, inhalt); };
  const spurZustand = () => schreibe(zu("widerrufstand-sperre.json"));
  const sicherungen = () => path.join(verz, "deploy-sicherungen");
  /** Alle Dateien samt Inhalt unterhalb von verz (ohne das Betriebsprotokoll). */
  function baum() {
    const m = new Map();
    const geh = (d) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        const f = path.join(d, e.name);
        const rel = path.relative(verz, f);
        if (e.isDirectory()) { m.set(rel + "/", ""); geh(f); } else if (rel !== "betrieb-protokoll.log" && rel !== ".deploy.lock") m.set(rel, readFileSync(f, "utf8"));   // die Sperrdatei legt deploy.sh stets an
      }
    };
    geh(verz);
    return m;
  }
  const nichtsGeaendert = (vorher) => {
    expect(baum()).toEqual(vorher);
    expect(aufrufe()).not.toMatch(/^pull | stop | up -d| sichern |^exec /m);
    expect(containerStatus()).toBe("running");
    expect(containerBild()).toBe(ID_B);
    expect(existsSync(sicherungen())).toBe(false);
  };

  it("Ziel ohne Schutz, Spur im Zustand: Exit 3 vor jeder Handlung (scharf, Trockenlauf, mit Rücksprungschalter)", () => {
    spurZustand();
    const vorher = baum();
    for (const zusatz of [[], ["--trocken"], ["--bei-fehler=ruecksprung"]]) {
      const r = lauf([A, ...zusatz]);
      expect(r.code, r.alles).toBe(3);
      expect(r.alles).toMatch(/Auslieferung VERWEIGERT \(Rücksprungsperre\)/);
      expect(r.alles).toMatch(/Sperrdatei/);
      nichtsGeaendert(vorher);
    }
    expect(protokoll()).toMatch(/abgebrochen digest=sha256:a{64}: Rücksprungschutz/);
    expect(protokoll().split("\n").filter(Boolean)).toHaveLength(2);   // der Trockenlauf schreibt nichts
  });

  it("dieselbe Lage mit Ziel MIT Schutz (Normalfall nach dem Kandidaten): ausgeliefert, auch im Trockenlauf", () => {
    spurZustand(); schutz(A);
    expect(lauf([A, "--trocken"]).code).toBe(0);
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(0);
    expect(containerBild()).toBe(ID_A);
    expect(aufrufe()).toMatch(/--entrypoint test .*widerrufstand\.mjs/);
  });

  it("jede Art von Spur in data/ verweigert ein Ziel ohne Schutz und lässt eines mit Schutz durch", () => {
    const arten = [
      () => schreibe(da("centric", "widerrufbuch%3Ahoechststand.json")),
      () => schreibe(da("centric", "widerrufstand%3Asperre.json")),
      () => schreibe(da("centric", "person.json"), JSON.stringify({ personen: [{ id: 1, zugangRuht: true }] })),
      () => schreibe(zu("konto-widerrufe.json"), JSON.stringify({ fassung: 1, eintraege: [{ art: "personsperre" }] })),
    ];
    for (const spur of arten) {
      spur();
      expect(lauf([A, "--trocken"]).code).toBe(3);
      schutz(A);
      expect(lauf([A, "--trocken"]).code).toBe(0);
      rmSync(path.join(stubDir, "geschuetzt_" + A.slice(7)));
      rmSync(path.join(verz, "data"), { recursive: true }); rmSync(path.join(verz, "zustand"), { recursive: true });
      mkdirSync(da("centric"), { recursive: true }); writeFileSync(da("centric", "raum%3Aprobe%3A2026-08.json"), "{}"); mkdirSync(zu());
    }
  });

  it("Auflage A1: ein Abbild mit nur EINEM der beiden Module gilt als nicht geschützt (Probelauf und Rückfall create/cp)", () => {
    schreibe(da("centric", "widerrufbuch%3Ahoechststand.json"));
    for (const marke of ["nur_basis_", "nur_tor_"]) {
      for (const technisch of [false, true]) {
        setze(marke + A.slice(7));
        if (technisch) setze("test_technisch");
        const r = lauf([A, "--trocken"]);
        expect(r.code, `${marke} technisch=${technisch}: ${r.alles}`).toBe(3);
        rmSync(path.join(stubDir, marke + A.slice(7)));
        if (technisch) rmSync(path.join(stubDir, "test_technisch"));
      }
    }
    setze("geschuetzt_" + A.slice(7));                               // Kontrolle: beide Module
    expect(lauf([A, "--trocken"]).code).toBe(0);
  });

  it("unklarer Zustand (zustand/ fehlt, data/ leer): Ziel ohne Schutz verweigert, Ziel mit Schutz ausgeliefert", () => {
    rmSync(path.join(verz, "zustand"), { recursive: true });
    const r = lauf([A, "--trocken"]);
    expect(r.code, r.alles).toBe(3);
    expect(r.alles).toMatch(/nicht eindeutig lesbar/);
    expect(existsSync(zu())).toBe(false);                            // nichts angelegt
    rmSync(path.join(verz, "data"), { recursive: true }); mkdirSync(da());
    expect(lauf([A, "--trocken"]).code).toBe(3);                    // leeres data/ ebenso
    schutz(A);
    const g = lauf([A]);
    expect(g.code, g.alles).toBe(0);
    expect(existsSync(zu())).toBe(true);                             // der reguläre Lauf legt es an
  });

  it("sauberer, eindeutiger Zustand: ein Ziel ohne Schutz wird verweigert (ZM-E2 B), eines mit Schutz ausgeliefert", () => {
    const vorher = baum();
    let r = lauf([A]);
    expect(r.code, r.alles).toBe(3);
    expect(r.alles).toMatch(/Auslieferung VERWEIGERT \(Rücksprungsperre\): Auslieferung verlangt den P0-Schutz für jedes Ziel/);
    expect(aufrufe()).toMatch(new RegExp("--entrypoint test [^\\n]*" + "a".repeat(64)));   // das Ziel wurde geprüft
    nichtsGeaendert(vorher);
    schutz(A);
    r = lauf([A]);
    expect(r.code, r.alles).toBe(0);
    expect(r.alles).toMatch(/keine Spur des neueren Stands.*trägt den P0-Schutz/);
  });

  it("Erstinstallation (leeres data/, kein zustand/, kein bisheriger Stand, kein Dienst) mit einem Ziel MIT Schutz: nicht blockiert", () => {
    rmSync(path.join(verz, "data"), { recursive: true }); mkdirSync(da());
    rmSync(path.join(verz, "zustand"), { recursive: true });
    writeFileSync(path.join(verz, ".env"), ENV_START.replace(`IMAGE_DIGEST=${B}\n`, ""));
    rmSync(path.join(stubDir, "container"), { recursive: true }); mkdirSync(path.join(stubDir, "container"));
    schutz(A);
    expect(lauf([A, "--trocken"]).code).toBe(0);
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(0);
    expect(containerBild()).toBe(ID_A);
    expect(env()).toContain(`IMAGE_DIGEST=${A}`);
    expect(r.alles).toMatch(/kein bisheriger Stand/);
    // dieselbe Lage mit einem Ziel ohne Schutz: leeres data/ ist unklar, nichts wird ausgeliefert
    rmSync(path.join(stubDir, "geschuetzt_" + A.slice(7)));
    rmSync(path.join(verz, "data"), { recursive: true }); mkdirSync(da());
    rmSync(path.join(verz, "zustand"), { recursive: true });
    writeFileSync(path.join(verz, ".env"), ENV_START.replace(`IMAGE_DIGEST=${B}\n`, ""));
    expect(lauf([A, "--trocken"]).code).toBe(3);
  });

  it("Wiederherstellung auf einem neuen Host (wiederhergestelltes data/ mit Höchststand und Sperrvermerk, leeres zustand/): Ziel mit Schutz nicht blockiert, Ziel ohne Schutz verweigert", () => {
    schreibe(da("centric", "widerrufbuch%3Ahoechststand.json"));
    schreibe(da("centric", "widerrufstand%3Asperre.json"));
    writeFileSync(path.join(verz, ".env"), ENV_START.replace(`IMAGE_DIGEST=${B}\n`, ""));
    rmSync(path.join(stubDir, "container"), { recursive: true }); mkdirSync(path.join(stubDir, "container"));
    expect(lauf([A, "--trocken"]).code).toBe(3);
    schutz(A);
    expect(lauf([A, "--trocken"]).code).toBe(0);
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(0);
    expect(containerBild()).toBe(ID_A);
  });

  it("nach widerrufstand-freigeben (Sperrdatei, Spiegel und Protokoll in zustand/): das Ziel mit Schutz wird nicht blockiert", () => {
    for (const n of ["widerrufstand-sperre.json", "widerrufstand-hoechststand.json", "widerrufstand-protokoll.jsonl"]) schreibe(zu(n));
    schutz(A);
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(0);
  });

  it("Trockenlauf bei lokal fehlendem Abbild: ohne und mit Spur Exit 3 und die Aufforderung, das Abbild bewusst zu holen", () => {
    rmSync(path.join(stubDir, "bilder", A.slice(7)), { recursive: true });
    bild("ziehbar", A, ID_A, COMMIT_A);
    let r = lauf([A, "--trocken"]);
    expect(r.code, r.alles).toBe(3);   // ZM-E2 B: ohne lokales Abbild ist der Schutz nicht prüfbar, auch ohne Spur
    expect(r.alles).toMatch(/liegt lokal nicht vor/);
    spurZustand();
    r = lauf([A, "--trocken"]);
    expect(r.code, r.alles).toBe(3);
    expect(r.alles).toMatch(/liegt lokal nicht vor/);
    expect(aufrufe()).not.toMatch(/^pull /m);
  });

  for (const [nr, id, commit] of [[1, ID_SPERRE_1, COMMIT_SPERRE_1], [2, ID_SPERRE_2, COMMIT_SPERRE_2]]) {
    it(`eingebaute Sperre ${nr}: Bild-ID, Commit der Liste und Label sperren unabhängig von Zustand, Liste und Schutz (auch Trockenlauf)`, () => {
      // (a) Bild-ID: sauberer Zustand, Ziel trägt sogar den Schutz
      bild("bilder", A, id, COMMIT_A); schutz(A);
      let r = lauf([A, "--trocken"]);
      expect(r.code, r.alles).toBe(3);
      expect(r.alles).toMatch(/Rücksprungziel gesperrt \(Rücksprungschutz\)/);
      expect(lauf([A]).code).toBe(3);
      expect(containerBild()).toBe(ID_B);
      // (b) Commit der Listenzeile: schon vor jedem Docker-Aufruf
      bild("bilder", A, ID_A, commit);
      writeFileSync(path.join(verz, "FREIGEGEBENE-IMAGES.md"), liste([[A, commit, "aktiv"], [B, COMMIT_B, "vorherig"]]));
      rmSync(datei("aufrufe.log"), { force: true });
      r = lauf([A, "--trocken"]);
      expect(r.code, r.alles).toBe(3);
      expect(aufrufe()).toBe("");
      // (c) Label des Abbilds (Listenzeile selbst unverdächtig): bei der Prüfung am lokalen Abbild
      writeFileSync(path.join(verz, "FREIGEGEBENE-IMAGES.md"), liste([[A, COMMIT_A, "aktiv"], [B, COMMIT_B, "vorherig"]]));
      writeFileSync(path.join(stubDir, "bilder", A.slice(7), "label"), commit + "\n");
      writeFileSync(path.join(stubDir, "bilder", A.slice(7), "id"), ID_A + "\n");
      r = lauf([A, "--trocken"]);
      expect(r.code, r.alles).toBe(3);   // digest-pruefen.sh lehnt das abweichende Label ohnehin ab, die eingebaute Sperre steht davor oder daneben
      expect(env()).toContain(`IMAGE_DIGEST=${B}`);
    });
  }

  describe("Neustart des bisherigen Stands vor dem Wechsel (kein Rücksprung): nur Spuren und Zustand zählen", () => {
    it("ohne Spur: das bisherige Abbild läuft nach einem Fehler vor dem Wechsel wieder, auch vor dem Rücksprungschutz", () => {
      schutz(A);   // ZM-E2 B: das Ziel trägt den Schutz wie der Kandidat
      setze("sichern_fehler");
      const r = lauf([A]);
      expect(r.code, r.alles).toBe(1);
      expect(containerStatus()).toBe("running");
      expect(containerBild()).toBe(ID_B);
      expect(r.alles).toMatch(/läuft wieder/);
    });
    it("ohne Spur: auch ein eingebaut gesperrtes bisheriges Abbild läuft weiter (die Namenssperre betrifft Ziele, nicht den laufenden Betrieb)", () => {
      schutz(A);   // ZM-E2 B: das Ziel trägt den Schutz wie der Kandidat
      bild("bilder", B, ID_SPERRE_1, COMMIT_B);
      setze("sichern_fehler");
      const r = lauf([A]);
      expect(r.code, r.alles).toBe(1);
      expect(containerStatus()).toBe("running");
    });
    it("ohne Spur: auch ein bisheriges Abbild, dessen Listenzeile einen eingebauten Commit trägt, läuft weiter", () => {
      schutz(A);   // ZM-E2 B: das Ziel trägt den Schutz wie der Kandidat
      writeFileSync(path.join(verz, "FREIGEGEBENE-IMAGES.md"), liste([[A, COMMIT_A, "aktiv"], [B, COMMIT_SPERRE_1, "vorherig"]]));
      bild("bilder", B, ID_B, COMMIT_SPERRE_1);
      setze("sichern_fehler");
      const r = lauf([A]);
      expect(r.code, r.alles).toBe(1);
      expect(containerStatus()).toBe("running");
    });
    it("mit Spur und bisherigem Abbild vor dem Rücksprungschutz: R0 statt Neustart", () => {
      spurZustand(); schutz(A);   // das Ziel trägt den Schutz und passiert die Prüfung; das bisherige nicht
      setze("sichern_fehler");
      const r = lauf([A]);
      expect(r.code, r.alles).toBe(1);
      expect(containerStatus()).toBe("exited");
      expect(aufrufe()).not.toMatch(/ up -d/);
      expect(protokoll()).toMatch(/bisher nicht startbar, R0 erreicht/);
    });
    it("mit Spur und bisherigem Abbild MIT Schutz: Neustart", () => {
      spurZustand(); schutz(A); schutz(B);
      setze("sichern_fehler");
      const r = lauf([A]);
      expect(r.code, r.alles).toBe(1);
      expect(containerStatus()).toBe("running");
      expect(containerBild()).toBe(ID_B);
    });
  });

  it("--bei-fehler=ruecksprung auf ein eingebaut gesperrtes Ziel: ruecksprung.sh verweigert auch ohne jede Spur, es gilt R0", () => {
    schutz(A);   // ZM-E2 B: das Ziel trägt den Schutz wie der Kandidat
    bild("bilder", B, ID_SPERRE_2, COMMIT_B);
    setze("smoke_fehler");
    const r = lauf([A, "--bei-fehler=ruecksprung"]);
    expect(r.code, r.alles).toBe(1);
    expect(containerStatus()).toBe("exited");
    expect(r.alles).toMatch(/Rücksprung VERWEIGERT: Ziel sha256:b{64} ist gesperrt/);
    expect(protokoll()).not.toMatch(/ruecksprung erfolgreich/);
  });

  describe("Hinweiszeile am Ende der Auslieferung: ein Abbild vor dem Rücksprungschutz wird nie als vorherig empfohlen", () => {
    it("bisheriges Abbild vor dem Rücksprungschutz: Hinweis auf gesperrt, kein „→ vorherig“", () => {
      schutz(A);   // ZM-E2 B: das Ziel trägt den Schutz wie der Kandidat
      const r = lauf([A]);
      expect(r.code, r.alles).toBe(0);
      expect(r.alles).toMatch(/auf gesperrt setzen \(mit Grund\), nie vorherig/);
      expect(r.alles).not.toMatch(/→ vorherig/);
    });
    it("bisheriges Abbild mit Schutz: „→ vorherig“", () => {
      schutz(A);   // ZM-E2 B: das Ziel trägt den Schutz wie der Kandidat
      schutz(B);
      const r = lauf([A]);
      expect(r.code, r.alles).toBe(0);
      expect(r.alles).toMatch(new RegExp(`bisher ${B} → vorherig`));
    });
    it("bisheriges Abbild mit Schutz, aber eingebaut gesperrt: kein „→ vorherig“", () => {
      schutz(A);   // ZM-E2 B: das Ziel trägt den Schutz wie der Kandidat
      bild("bilder", B, ID_SPERRE_1, COMMIT_B); schutz(B);
      const r = lauf([A]);
      expect(r.code, r.alles).toBe(0);
      expect(r.alles).not.toMatch(/→ vorherig/);
    });
    it("kein bisheriger Stand: der Hinweis nennt keinen", () => {
      schutz(A);   // ZM-E2 B: das Ziel trägt den Schutz wie der Kandidat
      writeFileSync(path.join(verz, ".env"), ENV_START.replace(`IMAGE_DIGEST=${B}\n`, ""));
      const r = lauf([A]);
      expect(r.code, r.alles).toBe(0);
      expect(r.alles).toMatch(/kein bisheriger Stand/);
    });
  });

  describe("die Prüfung steckt in ruecksprung.sh neben deploy.sh: fehlt sie oder endet sie nicht mit 0, wird nicht ausgeliefert", () => {
    function mitSkript(inhalt) {
      const d = path.join(tmp, "deploy-kopie");
      cpSync(DEPLOY, d, { recursive: true });
      if (inhalt === null) rmSync(path.join(d, "ruecksprung.sh"));
      else { writeFileSync(path.join(d, "ruecksprung.sh"), inhalt); chmodSync(path.join(d, "ruecksprung.sh"), 0o755); }
      const umgebung = { ...process.env, PATH: bin + path.delimiter + process.env.PATH, STUB_DIR: p(stubDir), CENTRIC_VERZ: p(verz),
        CENTRIC_FREIGABEN: p(path.join(verz, "FREIGEGEBENE-IMAGES.md")), CENTRIC_WARTEZEIT: "90", CENTRIC_TAKT: "1", CENTRIC_NACHBEOBACHTUNG: "0",
        ...(FLOCK ? {} : { CENTRIC_OHNE_FLOCK: "1" }) };
      for (const n of ["IMAGE_DIGEST", "IMAGE_TAG", "SSH_ORIGINAL_COMMAND"]) delete umgebung[n];
      const r = spawnSync(BASH, [p(path.join(d, "deploy.sh")), A], { encoding: "utf8", env: umgebung });
      return { code: r.status, alles: r.stdout + r.stderr };
    }
    it("ruecksprung.sh fehlt: Exit 4, nichts verändert", () => {
      const vorher = baum();
      const r = mitSkript(null);
      expect(r.code, r.alles).toBe(4);
      expect(r.alles).toMatch(/ruecksprung\.sh fehlt/);
      nichtsGeaendert(vorher);
    });
    for (const [name, rumpf, erwartet] of [["Exit 1", "exit 1", 3], ["Exit 127", "exit 127", 3], ["Exit 2", "exit 2", 3], ["Abbruch durch Signal", "kill -KILL $$", 3]]) {
      it(`ruecksprung.sh endet mit ${name}: Exit ${erwartet}, nichts verändert`, () => {
        const vorher = baum();
        const r = mitSkript(`#!/usr/bin/env bash\n${rumpf}\n`);
        expect(r.code, r.alles).toBe(erwartet);
        nichtsGeaendert(vorher);
      });
    }
    it("Gegenprobe: endet es mit 0, läuft die Auslieferung (die Auswertung allein entscheidet)", () => {
      const r = mitSkript("#!/usr/bin/env bash\nexit 0\n");
      expect(r.code, r.alles).toBe(0);
    });
  });
});

describe.skipIf(!BASH)("Review-Auflagen WP-31", { timeout: 180000 }, () => {
  it("H1: Sicherung scheitert und der bisherige Stand ist gesperrt → R0 statt Neustart", () => {
    writeFileSync(path.join(verz, ".env"), ENV_START.replace(`IMAGE_DIGEST=${B}`, `IMAGE_DIGEST=${P00}`));
    setze("sichern_fehler");
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(1);
    expect(r.alles).toMatch(/nicht startbar/);
    expect(containerStatus()).toBe("exited");
    expect(aufrufe()).not.toMatch(/ up -d/);
    expect(protokoll()).toMatch(/bisher nicht startbar, R0 erreicht/);
  });

  it("H1: … und der bisherige Stand ist nicht freigegeben → R0", () => {
    const X = "sha256:" + "d".repeat(64);
    writeFileSync(path.join(verz, ".env"), ENV_START.replace(`IMAGE_DIGEST=${B}`, `IMAGE_DIGEST=${X}`));
    setze("sichern_fehler");
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(1);
    expect(containerStatus()).toBe("exited");
  });

  it.skipIf(FAKES_FEHLEN)("M1: .env ersetzen scheitert (Schritt 5) → .env unverändert, alter Stand läuft, protokolliert", () => {
    scheitert("mv", "*/.env");
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(1);
    expect(env()).toBe(ENV_START);
    expect(containerStatus()).toBe("running");
    expect(containerBild()).toBe(ID_B);
    expect(protokoll()).toMatch(/abgebrochen vor wechsel .*\.env ersetzen/);
  });

  it.skipIf(FAKES_FEHLEN)("M1: .env-Kopie scheitert (Schritt 5) → alter Stand läuft", () => {
    scheitert("cp", "*.env.vor-deploy-*");
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(1);
    expect(env()).toBe(ENV_START);
    expect(containerStatus()).toBe("running");
  });

  it.skipIf(FAKES_FEHLEN)("M1: unerwarteter Fehler nach dem Wechsel (ERR-Trap) → R0 mit Protokoll", () => {
    scheitert("touch", "*/.start-marke");
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(1);
    expect(r.alles).toMatch(/unerwarteter Fehler in Zeile/);
    expect(containerStatus()).toBe("exited");
    expect(protokoll()).toMatch(/fehlgeschlagen, R0 erreicht/);
  });

  it("M2: Änderungen nach dem Start sind eine Warnung, kein R0", () => {
    setze("abgleich_nachstart");
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(0);
    expect(r.alles).toMatch(/2 Dateien wurden nach dem Start geändert/);
    expect(protokoll()).toMatch(/abgleich warnung: 2/);
    expect(aufrufe()).toMatch(/deploy-abgleich\.mjs \/sicherung \/data --start \d{13}/);
  });

  it("M2: hat das neue Bild geschrieben, wird der Rücksprung verweigert → R0", () => {
    setze("schreibt_nach_up");
    setze("smoke_fehler");
    const r = lauf([A, "--bei-fehler=ruecksprung"]);
    expect(r.code, r.alles).toBe(1);
    expect(r.alles).toMatch(/bereits Daten geschrieben/);
    expect(containerStatus()).toBe("exited");
    expect(protokoll()).toMatch(/ruecksprung verweigert/);
  });

  it("S3 (e): schrieb das neue Bild nur in zustand/ (data/ unberührt), verweigert ruecksprung.sh selbst → R0, wie ein Aufruf von Hand", () => {
    setze("schreibt_zustand_nach_up");
    setze("smoke_fehler");
    const r = lauf([A, "--bei-fehler=ruecksprung"]);
    expect(r.code, r.alles).toBe(1);
    expect(r.alles).not.toMatch(/bereits Daten geschrieben/);       // deploy.sh selbst sah in data/ nichts
    expect(r.alles).toMatch(/Rücksprung VERWEIGERT \(Rücksprungsperre\)/);
    expect(r.alles).toMatch(/Rücksprung gescheitert — R0/);
    expect(containerStatus()).toBe("exited");
    expect(protokoll()).toMatch(/ruecksprung\.sh verweigert: rücksprungsperre: spuren: Höchststand-Spiegel/);
    expect(protokoll()).not.toMatch(/ruecksprung erfolgreich/);
    expect(protokoll()).toMatch(/fehlgeschlagen, R0 erreicht/);
  });

  it("S3 (e): dieselbe Spur, aber das Ziel trägt den P0-Schutz → Rücksprung wie bisher", () => {
    setze("schreibt_zustand_nach_up");
    setze("smoke_fehler");
    setze("ziel_geschuetzt");
    const r = lauf([A, "--bei-fehler=ruecksprung"]);
    expect(r.code, r.alles).toBe(1);
    expect(containerStatus()).toBe("running");
    expect(containerBild()).toBe(ID_B);
    expect(env()).toContain(`IMAGE_DIGEST=${B}`);
    expect(protokoll()).toMatch(/ruecksprung erfolgreich nach=sha256:b{64}/);
  });

  it("S3 (e): hat das neue Bild in data/ geschrieben, bleibt es bei der Verweigerung durch deploy.sh; ruecksprung.sh wird gar nicht erst aufgerufen", () => {
    setze("schreibt_nach_up");
    setze("smoke_fehler");
    const r = lauf([A, "--bei-fehler=ruecksprung"]);
    expect(r.code, r.alles).toBe(1);
    expect(r.alles).toMatch(/bereits Daten geschrieben/);
    expect(r.alles).not.toMatch(/Rücksprungsperre/);
    expect(aufrufe()).not.toMatch(new RegExp("--entrypoint test [^\\n]*" + "b".repeat(64)));   // das Rücksprungziel wird nicht geprüft (nur das neue Ziel vor der Auslieferung)
    expect(containerStatus()).toBe("exited");
  });

  it("S3 (e): ohne Spur springt --bei-fehler=ruecksprung unverändert, ohne Probelauf des Rücksprungziels", () => {
    setze("smoke_fehler");
    const r = lauf([A, "--bei-fehler=ruecksprung"]);
    expect(r.code, r.alles).toBe(1);
    expect(containerBild()).toBe(ID_B);
    expect(aufrufe()).not.toMatch(new RegExp("--entrypoint test [^\\n]*" + "b".repeat(64)));   // das Rücksprungziel wird ohne Spur nicht geprüft
    expect(r.alles).toMatch(/Rücksprungsperre: keine Spur/);
  });

  it("M22-SPLIT-D23-DEPLOYSH: schrieb das neue Bild eine Datei in zustand/ (z. B. loeschungen.json oder regelregister-anker.json), wird der Rücksprung auch bei P0-Ziel verweigert → R0", () => {
    setze("schreibt_zustand_datei_nach_up", "loeschungen.json");
    setze("smoke_fehler");
    setze("ziel_geschuetzt");
    const r = lauf([A, "--bei-fehler=ruecksprung"]);
    expect(r.code, r.alles).toBe(1);
    expect(r.alles).toMatch(/bereits Daten geschrieben \(data\/ oder zustand\/\)/);
    expect(aufrufe()).not.toMatch(new RegExp("--entrypoint test [^\\n]*" + "b".repeat(64)));
    expect(containerStatus()).toBe("exited");
    expect(protokoll()).toMatch(/ruecksprung verweigert/);
    expect(protokoll()).toMatch(/fehlgeschlagen, R0 erreicht/);
  });

  it("M22-SPLIT-D23-DEPLOYSH: schrieb das neue Bild einen Anker oder eine Sperrdatei in zustand/ (widerrufstand-sperre.json), wird der Rücksprung ebenfalls verweigert → R0", () => {
    setze("schreibt_zustand_datei_nach_up", "widerrufstand-sperre.json");
    setze("smoke_fehler");
    setze("ziel_geschuetzt");
    const r = lauf([A, "--bei-fehler=ruecksprung"]);
    expect(r.code, r.alles).toBe(1);
    expect(r.alles).toMatch(/bereits Daten geschrieben \(data\/ oder zustand\/\)/);
    expect(containerStatus()).toBe("exited");
    expect(protokoll()).toMatch(/ruecksprung verweigert/);
  });

  it("M22-SPLIT-D23-DEPLOYSH: neue Host-Projektion unter zustand/sicherung-status/ blockiert den Rücksprung nicht", () => {
    setze("schreibt_zustand_datei_nach_up", "sicherung-status/widerrufbuch-status.json");
    setze("smoke_fehler");
    setze("ziel_geschuetzt");
    const r = lauf([A, "--bei-fehler=ruecksprung"]);
    expect(r.code, r.alles).toBe(1);
    expect(r.alles).not.toMatch(/bereits Daten geschrieben/);
    expect(containerStatus()).toBe("running");
    expect(containerBild()).toBe(ID_B);
    expect(protokoll()).toMatch(/ruecksprung erfolgreich/);
  });

  it("M22-SPLIT-D23-DEPLOYSH: fehlt zustand/ nach dem Start (fail-closed), wird der Rücksprung verweigert → R0", () => {
    setze("entfernt_zustand_nach_up");
    setze("smoke_fehler");
    setze("ziel_geschuetzt");
    const r = lauf([A, "--bei-fehler=ruecksprung"]);
    expect(r.code, r.alles).toBe(1);
    expect(r.alles).toMatch(/bereits Daten geschrieben \(data\/ oder zustand\/\)/);
    expect(containerStatus()).toBe("exited");
    expect(protokoll()).toMatch(/ruecksprung verweigert/);
  });

  it("M3: Treffer am Anfang eines großen Logs wird gefunden → R0", () => {
    setze("logs", "WARNUNG: Anfrage mit X-Forwarded-For, aber CENTRIC_VERTRAUTE_PROXYS ist leer.\n"
      + "x".repeat(200) .concat("\n").repeat(50000));
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(1);
    expect(r.alles).toMatch(/Log meldet X-Forwarded-For/);
    expect(containerStatus()).toBe("exited");
  });

  /* A1: Nachweis „rot vorher“ — dieselbe Lage gegen deploy.sh aus 06bdc53
     (vor M3): Der Treffer wird dort übersehen, die Auslieferung meldet
     Erfolg. Braucht Linux (SIGPIPE) und den Verlauf (fetch-depth: 0). */
  const ALT_DEPLOY = (() => {
    try {
      return execFileSync("git", ["show", "06bdc53:deploy/deploy.sh"], { cwd: WURZEL, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    } catch { return null; }
  })();
  it.skipIf(FAKES_FEHLEN || ALT_DEPLOY === null)("A1: derselbe große Log gegen deploy.sh von 06bdc53 — dort übersehen (Befund belegt)", () => {
    const altVerz = path.join(tmp, "deploy-alt");
    mkdirSync(altVerz);
    for (const f of readdirSync(DEPLOY)) if (/\.(sh|mjs)$/.test(f)) writeFileSync(path.join(altVerz, f), readFileSync(path.join(DEPLOY, f)));
    writeFileSync(path.join(altVerz, "deploy.sh"), ALT_DEPLOY);
    for (const f of readdirSync(altVerz)) chmodSync(path.join(altVerz, f), 0o755);
    setze("logs", "WARNUNG: Anfrage mit X-Forwarded-For, aber CENTRIC_VERTRAUTE_PROXYS ist leer.\n"
      + "x".repeat(200).concat("\n").repeat(50000));
    const umgebung = { ...process.env, PATH: bin + path.delimiter + process.env.PATH, STUB_DIR: p(stubDir),
      CENTRIC_VERZ: p(verz), CENTRIC_FREIGABEN: p(path.join(verz, "FREIGEGEBENE-IMAGES.md")),
      CENTRIC_WARTEZEIT: "90", CENTRIC_TAKT: "1", CENTRIC_NACHBEOBACHTUNG: "0" };
    delete umgebung.IMAGE_DIGEST;
    const r = spawnSync(BASH, [p(path.join(altVerz, "deploy.sh")), A], { encoding: "utf8", env: umgebung });
    expect(r.status, r.stdout + r.stderr).toBe(0);                 // alt: Erfolg trotz Warnung
    expect(r.stdout + r.stderr).not.toMatch(/Log meldet X-Forwarded-For/);
  });

  it.skipIf(FAKES_FEHLEN)("A2: find scheitert bei der Aufbewahrung — übersprungen, kein Wiederanlauf, nichts gelöscht", () => {
    const sich = path.join(verz, "deploy-sicherungen");
    for (let i = 1; i <= 6; i++) {
      mkdirSync(path.join(sich, `centric-sicherung-20261101T00000${i}Z`), { recursive: true });
      writeFileSync(path.join(sich, `centric-sicherung-20261101T00000${i}Z`, "FERTIG"), "");
    }
    writeFileSync(path.join(bin, "find"), `#!/usr/bin/env bash
case "$*" in *"centric-sicherung-*"*) echo "stub: find scheitert" >&2; exit 1 ;; esac
exec /usr/bin/find "$@"
`);
    chmodSync(path.join(bin, "find"), 0o755);
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(0);
    expect(r.alles).toMatch(/Aufbewahrung übersprungen/);
    expect(r.alles).not.toMatch(/Vor dem Wechsel gescheitert|unerwarteter Fehler/);
    expect(aufrufe().split("\n").filter((z) => z.includes(" up -d"))).toHaveLength(1);
    expect(readdirSync(sich).filter((n) => n.startsWith("centric-sicherung-20261101"))).toHaveLength(6);
    expect(containerBild()).toBe(ID_A);
  });

  const ALT_DEPLOY_A2 = (() => {
    try {
      return execFileSync("git", ["show", "8dde67b:deploy/deploy.sh"], { cwd: WURZEL, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    } catch { return null; }
  })();
  it.skipIf(FAKES_FEHLEN || ALT_DEPLOY_A2 === null)("A2: derselbe find-Fehler gegen deploy.sh von 8dde67b — dort Wiederanlauf aus der Subshell (Befund belegt)", () => {
    const altVerz = path.join(tmp, "deploy-alt-a2");
    mkdirSync(altVerz);
    for (const f of readdirSync(DEPLOY)) if (/\.(sh|mjs)$/.test(f)) writeFileSync(path.join(altVerz, f), readFileSync(path.join(DEPLOY, f)));
    writeFileSync(path.join(altVerz, "deploy.sh"), ALT_DEPLOY_A2);
    for (const f of readdirSync(altVerz)) chmodSync(path.join(altVerz, f), 0o755);
    writeFileSync(path.join(bin, "find"), `#!/usr/bin/env bash
case "$*" in *"centric-sicherung-*"*) echo "stub: find scheitert" >&2; exit 1 ;; esac
exec /usr/bin/find "$@"
`);
    chmodSync(path.join(bin, "find"), 0o755);
    const umgebung = { ...process.env, PATH: bin + path.delimiter + process.env.PATH, STUB_DIR: p(stubDir),
      CENTRIC_VERZ: p(verz), CENTRIC_FREIGABEN: p(path.join(verz, "FREIGEGEBENE-IMAGES.md")),
      CENTRIC_WARTEZEIT: "90", CENTRIC_TAKT: "1", CENTRIC_NACHBEOBACHTUNG: "0",
      ...(FLOCK ? {} : { CENTRIC_OHNE_FLOCK: "1" }) };
    delete umgebung.IMAGE_DIGEST;
    const r = spawnSync(BASH, [p(path.join(altVerz, "deploy.sh")), A], { encoding: "utf8", env: umgebung });
    const ups = aufrufe().split("\n").filter((z) => z.includes(" up -d")).length;
    expect(ups > 1 || /Vor dem Wechsel gescheitert|unerwarteter Fehler/.test(r.stdout + r.stderr),
      `alt: ${ups} up-Aufrufe\n${r.stdout}${r.stderr}`).toBe(true);
  });

  it.skipIf(FAKES_FEHLEN)("WP-05 N1: nach der Sicherung kritisch wenig Platz → nicht wechseln, alter Stand läuft", () => {
    /* Vor der Sicherung (Sicherungsverzeichnis) genug, danach unter den Daten kritisch wenig. */
    writeFileSync(path.join(bin, "df"), `#!/usr/bin/env bash
for a in "$@"; do letzt="$a"; done
if [[ "$letzt" == */data ]]; then
  echo 'Filesystem 1-blocks Used Available Capacity Mounted'
  echo 'x 100000000000 99000000000 1000000000 99% /'
  exit 0
fi
exec /usr/bin/df "$@"
`);
    chmodSync(path.join(bin, "df"), 0o755);
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(1);
    expect(r.alles).toMatch(/kritisch wenig Platz/);
    expect(env()).toBe(ENV_START);
    expect(containerStatus()).toBe("running");
    expect(containerBild()).toBe(ID_B);
    expect(aufrufe()).not.toContain("exec -i");
  });

  it("WP-05b R3: Platz-Schwellen dezimal wie /gesund; ungültige Angabe bricht vor jedem Wechsel ab", () => {
    writeFileSync(path.join(verz, ".env"), ENV_START + "CENTRIC_GESUND_PLATZ_KRITISCH_PROZENT=0.5\nCENTRIC_GESUND_PLATZ_KRITISCH_MB=0.25\n");
    expect(lauf([A]).code).toBe(0);
    writeFileSync(path.join(verz, ".env"), ENV_START + "CENTRIC_GESUND_PLATZ_KRITISCH_PROZENT=drei\n");
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(4);
    expect(r.alles).toMatch(/KRITISCH_PROZENT=drei .* keine Zahl/);
    expect(aufrufe().split("\n").filter((z) => z.includes(" stop "))).toHaveLength(1);   // nur vom ersten Lauf
  });

  it.skipIf(FAKES_FEHLEN)("WP-05b R3: erst alte Sicherungen aufräumen (die neue bleibt), dann Platz prüfen", () => {
    const sich = path.join(verz, "deploy-sicherungen");
    for (let i = 1; i <= 6; i++) {
      mkdirSync(path.join(sich, `centric-sicherung-20261101T00000${i}Z`), { recursive: true });
      writeFileSync(path.join(sich, `centric-sicherung-20261101T00000${i}Z`, "FERTIG"), "");
    }
    writeFileSync(path.join(bin, "df"), `#!/usr/bin/env bash
for a in "$@"; do letzt="$a"; done
if [[ "$letzt" == */data ]]; then
  echo 'Filesystem 1-blocks Used Available Capacity Mounted'
  echo 'x 100000000000 99000000000 1000000000 99% /'
  exit 0
fi
exec /usr/bin/df "$@"
`);
    chmodSync(path.join(bin, "df"), 0o755);
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(1);
    expect(r.alles).toMatch(/kritisch wenig Platz/);
    const rest = readdirSync(sich).filter((n) => n.startsWith("centric-sicherung-"));
    expect(rest).toContain("centric-sicherung-20261103T000000Z");
    expect(rest).toHaveLength(5);
    expect(protokoll().indexOf("sicherung entfernt")).toBeLessThan(protokoll().indexOf("kritisch wenig Platz"));
    expect(containerBild()).toBe(ID_B);
  });

  it("WP-31b: gescheiterte Versuche verdrängen die Sicherung der letzten erfolgreichen Auslieferung nicht", () => {
    const sich = path.join(verz, "deploy-sicherungen");
    for (let i = 1; i <= 5; i++) {
      mkdirSync(path.join(sich, `centric-sicherung-20261101T00000${i}Z`), { recursive: true });
      writeFileSync(path.join(sich, `centric-sicherung-20261101T00000${i}Z`, "FERTIG"), "");
    }
    const erfolg = lauf([A]);
    expect(erfolg.code, erfolg.alles).toBe(0);
    const geschuetzt = "centric-sicherung-20261103T000000Z";
    expect(readFileSync(path.join(sich, ".letzte-erfolgreiche"), "utf8").trim()).toBe(geschuetzt);
    setze("smoke_fehler");
    for (let v = 0; v < 6; v++) {
      const r = lauf([A]);
      expect(r.code, r.alles).toBe(1);
    }
    const rest = readdirSync(sich).filter((n) => n.startsWith("centric-sicherung-")).sort();
    expect(rest).toContain(geschuetzt);
    /* Review B-1: Es bleiben die geschützte und die jüngsten 5; ältere — auch
       ältere gescheiterte Versuche nach der geschützten — fallen. */
    expect(rest.filter((n) => n < geschuetzt)).toEqual([]);
    expect(rest.filter((n) => n > geschuetzt)).toEqual(
      [2, 3, 4, 5, 6].map((i) => `centric-sicherung-20261103T00000${i}Z`));
    expect(rest).toHaveLength(6);
    expect(protokoll()).toMatch(/sicherung entfernt centric-sicherung-20261103T000001Z/);
    expect(readFileSync(path.join(sich, ".letzte-erfolgreiche"), "utf8").trim()).toBe(geschuetzt);
  }, 600000);

  it("W13 D-2: CENTRIC_DEPLOY_HOECHSTALTER_TAGE — hartes Alter auch unter den BEHALTEN neuesten; Vorgabe aus", () => {
    setze("geschuetzt_" + B.slice(7));   // B ist in diesem Fall später das Ziel (ZM-E2 B)
    const sich = path.join(verz, "deploy-sicherungen");
    const alt = (n, tage) => {
      const d = path.join(sich, n);
      mkdirSync(d, { recursive: true });
      writeFileSync(path.join(d, "FERTIG"), "");
      spawnSync("touch", ["-d", new Date(Date.now() - tage * 86400000).toISOString(), d]);
    };
    alt("centric-sicherung-20261001T000001Z", 30);
    alt("centric-sicherung-20261020T000001Z", 20);
    alt("centric-sicherung-20261101T000001Z", 3);
    const r0 = lauf([A]);
    expect(r0.code, r0.alles).toBe(0);
    const n0 = readdirSync(sich).filter((n) => n.startsWith("centric-sicherung-"));
    expect(n0).toHaveLength(4);                                    // nur Anzahl (5): alle bleiben
    /* Die eben geschriebene Sicherung und die geschützte auch künstlich alt machen: die des Laufs bleibt immer. */
    const geschuetzt = readFileSync(path.join(sich, ".letzte-erfolgreiche"), "utf8").trim();
    spawnSync("touch", ["-d", new Date(Date.now() - 40 * 86400000).toISOString(), path.join(sich, geschuetzt)]);
    writeFileSync(path.join(verz, "endpruefung.digest"), B + "\n");
    const r1 = lauf([B], { CENTRIC_DEPLOY_HOECHSTALTER_TAGE: "14" });
    expect(r1.code, r1.alles).toBe(0);
    const n1 = readdirSync(sich).filter((n) => n.startsWith("centric-sicherung-")).sort();
    expect(n1).not.toContain("centric-sicherung-20261001T000001Z");
    expect(n1).not.toContain("centric-sicherung-20261020T000001Z");
    expect(n1).not.toContain(geschuetzt);                          // auch die geschützte fällt, wenn älter als das Höchstalter
    expect(n1).toContain("centric-sicherung-20261101T000001Z");
    expect(n1).toHaveLength(2);                                    // dazu die Sicherung dieses Laufs
    expect(protokoll()).toMatch(/sicherung entfernt centric-sicherung-20261001T000001Z \(älter als 14 Tage\)/);
    writeFileSync(path.join(verz, "endpruefung.digest"), A + "\n");
    for (const w of ["0", "x", "1000"]) {
      const r = lauf([A], { CENTRIC_DEPLOY_HOECHSTALTER_TAGE: w });
      expect(r.code, w).toBe(2);
    }
  }, 600000);

  it("W13 M-1: die geschützte Sicherung fällt nie in einem noch nicht erfolgreichen Lauf — auch nicht nach Uhrsprung", () => {
    setze("geschuetzt_" + B.slice(7));   // B ist in diesem Fall später das Ziel (ZM-E2 B)
    const sich = path.join(verz, "deploy-sicherungen");
    const ok = lauf([A]);
    expect(ok.code, ok.alles).toBe(0);
    const geschuetzt = readFileSync(path.join(sich, ".letzte-erfolgreiche"), "utf8").trim();
    /* Vorwärtssprung der Uhr um mehr als H: alle vorhandenen Sicherungen wirken 400 Tage alt. */
    for (const n of readdirSync(sich).filter((x) => x.startsWith("centric-sicherung-")))
      spawnSync("touch", ["-d", new Date(Date.now() - 400 * 86400000).toISOString(), path.join(sich, n)]);
    setze("smoke_fehler");
    writeFileSync(path.join(verz, "endpruefung.digest"), B + "\n");
    const r = lauf([B], { CENTRIC_DEPLOY_HOECHSTALTER_TAGE: "14" });
    expect(r.code, r.alles).toBe(1);
    expect(existsSync(path.join(sich, geschuetzt, "FERTIG"))).toBe(true);             // Rückweg für das laufende Image
    expect(readFileSync(path.join(sich, ".letzte-erfolgreiche"), "utf8").trim()).toBe(geschuetzt);
    expect(protokoll()).not.toMatch(new RegExp(`sicherung entfernt ${geschuetzt}`));
    /* Erst nach einem erfolgreichen Lauf (neue Marke geschrieben) fällt die alte geschützte nach Alter. */
    rmSync(datei("smoke_fehler"));
    const r2 = lauf([B], { CENTRIC_DEPLOY_HOECHSTALTER_TAGE: "14" });
    expect(r2.code, r2.alles).toBe(0);
    const neu = readFileSync(path.join(sich, ".letzte-erfolgreiche"), "utf8").trim();
    expect(neu).not.toBe(geschuetzt);
    expect(existsSync(path.join(sich, neu, "FERTIG"))).toBe(true);
    expect(existsSync(path.join(sich, geschuetzt))).toBe(false);
    expect(protokoll().indexOf(`geschuetzt sicherung=${neu}`)).toBeLessThan(protokoll().indexOf(`sicherung entfernt ${geschuetzt}`));
  }, 600000);

  it("WP-31b: unlesbare Marke — Aufbewahrung übersprungen, nichts entfernt", () => {
    const sich = path.join(verz, "deploy-sicherungen");
    for (let i = 1; i <= 7; i++) {
      mkdirSync(path.join(sich, `centric-sicherung-20261101T00000${i}Z`), { recursive: true });
      writeFileSync(path.join(sich, `centric-sicherung-20261101T00000${i}Z`, "FERTIG"), "");
    }
    writeFileSync(path.join(sich, ".letzte-erfolgreiche"), "kaputt\n");
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(0);
    expect(r.alles).toMatch(/Marke .letzte-erfolgreiche unlesbar/);
    expect(readdirSync(sich).filter((n) => n.startsWith("centric-sicherung-"))).toHaveLength(8);
  });

  it("WP-31b B-2: Marke zeigt auf unvollständige Sicherung — gewarnt, nichts entfernt", () => {
    const sich = path.join(verz, "deploy-sicherungen");
    for (let i = 1; i <= 7; i++) {
      mkdirSync(path.join(sich, `centric-sicherung-20261101T00000${i}Z`), { recursive: true });
      if (i !== 2) writeFileSync(path.join(sich, `centric-sicherung-20261101T00000${i}Z`, "FERTIG"), "");
    }
    writeFileSync(path.join(sich, ".letzte-erfolgreiche"), "centric-sicherung-20261101T000002Z\n");
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(0);
    expect(r.alles).toMatch(/zeigt auf keine vollständige Sicherung/);
    expect(protokoll()).not.toMatch(/sicherung entfernt/);
    expect(readdirSync(sich).filter((n) => n.startsWith("centric-sicherung-"))).toHaveLength(8);
  });

  it("WP-31b B-2: Marke in der Zukunft — gewarnt, nichts entfernt", () => {
    const sich = path.join(verz, "deploy-sicherungen");
    for (const n of [1, 2, 3, 4, 5, 6, 7].map((i) => `centric-sicherung-20261101T00000${i}Z`)
      .concat("centric-sicherung-20991231T000000Z")) {
      mkdirSync(path.join(sich, n), { recursive: true });
      writeFileSync(path.join(sich, n, "FERTIG"), "");
    }
    writeFileSync(path.join(sich, ".letzte-erfolgreiche"), "centric-sicherung-20991231T000000Z\n");
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(0);
    expect(r.alles).toMatch(/liegt in der Zukunft/);
    expect(protokoll()).not.toMatch(/sicherung entfernt/);
    expect(readdirSync(sich).filter((n) => n.startsWith("centric-sicherung-"))).toHaveLength(9);
  });

  it.skipIf(!FLOCK)("N1: eine zweite gleichzeitige Auslieferung bricht ab", async () => {
    const halter = spawn(BASH, ["-c", `exec 9>"${p(path.join(verz, ".deploy.lock"))}"; flock 9; echo bereit; sleep 30`]);
    await new Promise((fertig) => halter.stdout.once("data", fertig));
    try {
      const r = lauf([A]);
      expect(r.code, r.alles).toBe(4);
      expect(r.alles).toMatch(/läuft bereits/);
      expect(env()).toBe(ENV_START);
    } finally { halter.kill(); }
  });

  it("N4: Aufbewahrung — die jüngsten 5 vollständigen bleiben, die neue immer", () => {
    const sich = path.join(verz, "deploy-sicherungen");
    for (let i = 1; i <= 6; i++) {
      const d = path.join(sich, `centric-sicherung-2026110${i < 3 ? 1 : 2}T00000${i}Z`);
      mkdirSync(d, { recursive: true });
      writeFileSync(path.join(d, "FERTIG"), "");
    }
    mkdirSync(path.join(sich, "centric-sicherung-20261001T000000Z"));   // unvollständig: bleibt unangetastet
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(0);
    const rest = readdirSync(sich).sort();
    expect(rest).toContain("centric-sicherung-20261103T000000Z");
    expect(rest).toContain("centric-sicherung-20261001T000000Z");
    expect(rest.filter((n) => existsSync(path.join(sich, n, "FERTIG")))).toHaveLength(5);
    expect(rest).not.toContain("centric-sicherung-20261101T000001Z");
    expect(rest).not.toContain("centric-sicherung-20261101T000002Z");
  });

  it.skipIf(FAKES_FEHLEN)("N4: zu wenig Platz → Abbruch vor dem Anhalten", () => {
    writeFileSync(path.join(bin, "df"), "#!/usr/bin/env bash\necho 'Filesystem 1-blocks Used Available Capacity Mounted'\necho 'x 100 99 1 99% /'\n");
    chmodSync(path.join(bin, "df"), 0o755);
    writeFileSync(path.join(verz, "data", "probe.json"), "x".repeat(1000));
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(4);
    expect(r.alles).toMatch(/zu wenig Platz/);
    expect(aufrufe()).not.toMatch(/ stop /);
    expect(containerStatus()).toBe("running");
  });
});

/* ---------- Smoke und Abgleich gegen das Echte ---------- */

describe("deploy-smoke.mjs gegen server.mjs", () => {
  it("anmeldefrei grün gegen den echten Server, rot gegen einen toten Port", async () => {
    const statik = mkdtempSync(path.join(tmpdir(), "centric-smoke-statik-"));
    const daten = mkdtempSync(path.join(tmpdir(), "centric-smoke-daten-"));
    mkdirSync(path.join(statik, "assets"));
    writeFileSync(path.join(statik, "index.html"), '<!doctype html><script type="module" crossorigin src="/assets/index-probe.js"></script>');
    writeFileSync(path.join(statik, "assets", "index-probe.js"), "console.log(1);\n".repeat(200));
    /* Freier Port vom Betriebssystem, Bereitschaft am eigenen Prozess (hilfen/port.mjs). */
    const st = await serverStarten({ cwd: WURZEL,
      env: { CENTRIC_STATIK: statik, CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien",
        CENTRIC_PFEFFER: "smoke", NODE_ENV: "production", CENTRIC_AUFRAEUMEN: "aus" } });
    const { kind, port } = st;
    try {
      const smoke = (basis) => spawnSync(process.execPath, ["--input-type=module", "-"], {
        input: readFileSync(path.join(DEPLOY, "deploy-smoke.mjs")), encoding: "utf8",
        env: { ...process.env, CENTRIC_SMOKE_BASIS: basis } });
      const gut = await new Promise((fertig) => {
        const k = spawn(process.execPath, ["--input-type=module", "-"], { env: { ...process.env, CENTRIC_SMOKE_BASIS: `http://127.0.0.1:${port}` } });
        let t = ""; k.stdout.on("data", (d) => { t += d; });
        k.on("close", (code) => fertig({ code, t }));
        k.stdin.end(readFileSync(path.join(DEPLOY, "deploy-smoke.mjs")));
      });
      expect(gut.code, gut.t).toBe(0);
      expect(gut.t).toContain("SMOKE OK");
      expect(gut.t.match(/^ok /gm).length).toBe(11);
      const schlecht = smoke("http://127.0.0.1:1");
      expect(schlecht.status).toBe(1);
      expect(schlecht.stdout).toContain("SMOKE FEHLGESCHLAGEN");
    } finally {
      kind.kill();
      rmSync(statik, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      rmSync(daten, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  }, 30000);
});

/* ---------- RST-7: derselbe Smoke als Außenabruf mit Beobachtungsprotokoll ----------
   Nach T0 ruft der Betreiber deploy-smoke.mjs von außen über die Domain auf (CENTRIC_SMOKE_BASIS), wiederholt bis
   T0+24 h (Produktionsweg §3.6 Phase 3). Mit CENTRIC_SMOKE_PROTOKOLL hängt jeder Lauf eine JSON-Zeile an: Zeit,
   Ergebnis, Stufe von /gesund, Namen der fehlgeschlagenen Prüfungen — ohne Basis, Host, Port oder Fehlermeldung
   (öffentliches Repo, das Protokoll kann in die Ablage). Ohne die Variable bleibt der Lauf im Container wie bisher. */

function smokeAsync(basis, extra = {}) {
  return new Promise((fertig) => {
    const k = spawn(process.execPath, ["--input-type=module", "-"],
      { env: { ...process.env, CENTRIC_SMOKE_BASIS: basis, ...extra } });
    let t = ""; k.stdout.on("data", (d) => { t += d; }); k.stderr.on("data", (d) => { t += d; });
    k.on("close", (code) => fertig({ code, t }));
    k.stdin.end(readFileSync(path.join(DEPLOY, "deploy-smoke.mjs")));
  });
}

describe("RST-7: deploy-smoke.mjs als Außenabruf mit Beobachtungsprotokoll", () => {
  it("echter Server: Stufe von /gesund in der Ausgabe; Protokollzeilen ok/fehlgeschlagen ohne Host und Port", async () => {
    const statik = mkdtempSync(path.join(tmpdir(), "centric-rst7-statik-"));
    const daten = mkdtempSync(path.join(tmpdir(), "centric-rst7-daten-"));
    const ablage = mkdtempSync(path.join(tmpdir(), "centric-rst7-protokoll-"));
    const protokoll = path.join(ablage, "beobachtung.jsonl");
    mkdirSync(path.join(statik, "assets"));
    writeFileSync(path.join(statik, "index.html"), '<!doctype html><script type="module" crossorigin src="/assets/index-probe.js"></script>');
    writeFileSync(path.join(statik, "assets", "index-probe.js"), "console.log(1);\n".repeat(200));
    const st = await serverStarten({ cwd: WURZEL,
      env: { CENTRIC_STATIK: statik, CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien",
        CENTRIC_PFEFFER: "smoke", NODE_ENV: "production", CENTRIC_AUFRAEUMEN: "aus" } });
    const { kind, port } = st;
    try {
      const a = await smokeAsync(`http://127.0.0.1:${port}`, { CENTRIC_SMOKE_PROTOKOLL: protokoll });
      expect(a.code, a.t).toBe(0);
      expect(a.t).toMatch(/^ok {6}GET \/gesund: 200 \(Stufe (ok|warnung)\)$/m);
      expect(a.t.match(/^ok /gm).length).toBe(11);
      const b = await smokeAsync("http://127.0.0.1:1", { CENTRIC_SMOKE_PROTOKOLL: protokoll });
      expect(b.code).toBe(1);
      const roh = readFileSync(protokoll, "utf8");
      expect(roh).not.toContain("127.0.0.1");
      expect(roh).not.toContain(String(port));
      const zeilen = roh.trim().split("\n").map((z) => JSON.parse(z));
      expect(zeilen).toHaveLength(2);
      expect(Object.keys(zeilen[0]).sort()).toEqual(["ergebnis", "fehler", "gesund", "zeit"]);
      expect(zeilen[0].ergebnis).toBe("ok");
      expect(["ok", "warnung"]).toContain(zeilen[0].gesund);
      expect(zeilen[0].fehler).toEqual([]);
      expect(Number.isNaN(Date.parse(zeilen[0].zeit))).toBe(false);
      expect(zeilen[1].ergebnis).toBe("fehlgeschlagen");
      expect(zeilen[1].gesund).toBeNull();
      expect(zeilen[1].fehler).toContain("GET /gesund");
      expect(zeilen[1].fehler).toContain("GET /");
    } finally {
      kind.kill();
      for (const d of [statik, daten, ablage]) rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  }, 60000);

  it("fehlender Sicherheitskopf und Stufe warnung landen namentlich im Protokoll; Protokoll nicht schreibbar → Exit 1", async () => {
    const http = await import("node:http");
    const js = "console.log(1);\n".repeat(200);
    const koepfe = { "content-security-policy": "default-src 'self'", "x-content-type-options": "nosniff",
      "x-frame-options": "DENY", "referrer-policy": "no-referrer", "permissions-policy": "camera=()" };
    const srv = http.createServer((q, r) => {
      if (q.url === "/gesund") { r.writeHead(200, { "content-type": "application/json" }); return r.end('{"status":"warnung"}'); }
      if (q.url === "/") { r.writeHead(200, { "content-type": "text/html", ...koepfe });
        return r.end('<script type="module" src="/assets/a.js"></script>'); }
      if (q.url === "/assets/a.js") { r.writeHead(200, { "content-type": "text/javascript" }); return r.end(js); }
      r.writeHead(401); r.end();
    });
    await new Promise((f) => srv.listen(0, "127.0.0.1", f));
    const ablage = mkdtempSync(path.join(tmpdir(), "centric-rst7-protokoll-"));
    const protokoll = path.join(ablage, "beobachtung.jsonl");
    try {
      const basis = `http://127.0.0.1:${srv.address().port}`;
      const r = await smokeAsync(basis, { CENTRIC_SMOKE_PROTOKOLL: protokoll });
      expect(r.code, r.t).toBe(1);
      expect(r.t).toMatch(/^ok {6}GET \/gesund: 200 \(Stufe warnung\)$/m);
      const [z] = readFileSync(protokoll, "utf8").trim().split("\n").map((x) => JSON.parse(x));
      expect(z).toMatchObject({ ergebnis: "fehlgeschlagen", gesund: "warnung", fehler: ["Kopf strict-transport-security"] });
      /* Protokoll nicht schreibbar (Verzeichnis statt Datei): kein stilles OK. */
      const n = await smokeAsync(basis, { CENTRIC_SMOKE_PROTOKOLL: ablage });
      expect(n.code).toBe(1);
      expect(n.t).toMatch(/^FEHLER {2}Protokoll/m);
    } finally {
      srv.close();
      rmSync(ablage, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  }, 60000);
});

describe("deploy-abgleich.mjs gegen eine echte Sicherung", { timeout: 60000 }, () => {
  it("gleich → 0; verändert oder fehlend → 1; Spur, Takt und aufraeumen:* zählen nicht", async () => {
    const daten = mkdtempSync(path.join(tmpdir(), "centric-abgleich-daten-"));
    const ziel = mkdtempSync(path.join(tmpdir(), "centric-abgleich-ziel-"));
    try {
      const { getStore } = await import("../server/lib/ablage.mjs");
      process.env.CENTRIC_DATEN = daten;
      process.env.CENTRIC_ABLAGE = "dateien";
      const s = getStore({ name: "centric", consistency: "strong" });
      await s.setJSON("kern:probe", { a: 1 });
      await s.setJSON("konto:x", { b: 2 });
      await s.setJSON("aufraeumen:letzter", { n: 1 });
      await getStore({ name: "centric-spur" }).setJSON("2026-11-03/probe/1", { x: 1 });
      const sich = spawnSync(process.execPath, ["werkzeug/ablage-sicherung.mjs", "sichern", "--quelle", daten, "--ziel", ziel],
        { cwd: WURZEL, encoding: "utf8", env: { ...process.env, CENTRIC_PFEFFER: "abgleich" } });
      expect(sich.status, sich.stdout + sich.stderr).toBe(0);
      const name = sich.stdout.match(/Sicherung vollständig: (.*)$/m)[1].trim();
      const abgleich = () => spawnSync(process.execPath, [path.join(DEPLOY, "deploy-abgleich.mjs"), name, daten], { encoding: "utf8" });
      let r = abgleich();
      expect(r.status, r.stdout + r.stderr).toBe(0);
      expect(JSON.parse(r.stdout)).toMatchObject({ ok: true, abweichend: 0, fehlend: 0 });
      /* Was der Dienst selbst schreibt, darf sich ändern. */
      await s.setJSON("aufraeumen:letzter", { n: 2 });
      await getStore({ name: "centric-spur" }).setJSON("2026-11-03/probe/1", { x: 2 });
      await s.setJSON("neu:egal", { c: 3 });
      expect(abgleich().status).toBe(0);
      /* Was vorher da war, nicht. */
      await s.setJSON("konto:x", { b: 99 });
      r = abgleich();
      expect(r.status).toBe(1);
      expect(JSON.parse(r.stdout).abweichend).toBe(1);
      await s.setJSON("konto:x", { b: 2 });
      await s.delete("kern:probe");
      r = abgleich();
      expect(r.status).toBe(1);
      expect(JSON.parse(r.stdout).fehlend).toBe(1);
      /* M2: mit --start zählt, was nach dem Start geändert oder entfernt wurde, nur als Warnung. */
      await s.setJSON("kern:probe", { a: 1 });
      const vorStart = Date.now();
      await new Promise((w) => setTimeout(w, 30));
      await s.setJSON("konto:x", { b: 42 });
      const mitStart = spawnSync(process.execPath, [path.join(DEPLOY, "deploy-abgleich.mjs"), name, daten, "--start", String(vorStart)], { encoding: "utf8" });
      expect(mitStart.status, mitStart.stdout + mitStart.stderr).toBe(0);
      expect(JSON.parse(mitStart.stdout)).toMatchObject({ ok: true, nachStart: 1, abweichend: 0 });
      /* Ohne --start bleibt es ein Fehler. */
      expect(abgleich().status).toBe(1);
      /* Vor dem Start verändert (Start liegt in der Zukunft der Änderung): Fehler. */
      const spaeter = spawnSync(process.execPath, [path.join(DEPLOY, "deploy-abgleich.mjs"), name, daten, "--start", String(Date.now() + 60000)], { encoding: "utf8" });
      expect(spaeter.status).toBe(1);
    } finally {
      rmSync(daten, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      rmSync(ziel, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });
});

/* ---------- Live-QA: deploy-smoke.mjs hinter der Zugangsbeschränkung des Proxys (docs/CADDY-UND-XFF.md Abschnitt 8) ----------
   Mit CENTRIC_APP_ZUGANG trägt jede Anfrage den Kopf x-centric-zugang, und vorweg muss eine Anfrage OHNE ihn 403 bekommen. Ein https-Ziel
   gibt es hier nicht: ein vorgeladenes Modul ersetzt fetch durch einen Proxy-Nachbau (403 ohne Kopf, sonst Antworten wie der Server)
   und schreibt jede Anfrage in eine Datei. Falsche Form oder http-Basis: Exit 2, keine Anfrage. Der Wert steht nie in der Ausgabe. */
describe("deploy-smoke.mjs mit CENTRIC_APP_ZUGANG (Zugangsbeschränkung am Proxy)", () => {
  const ZUGANG = "5a".repeat(32);
  const BASIS = "https://app.beispiel.example";
  const NACHBAU = `
import { appendFileSync } from "node:fs";
const LOG = process.env.SMOKE_FAKE_LOG, WERT = process.env.SMOKE_FAKE_WERT, OHNE_SPERRE = process.env.SMOKE_FAKE_OHNE_SPERRE === "ja";
const KOEPFE = { "content-security-policy": "default-src 'self'", "strict-transport-security": "max-age=31536000",
  "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "no-referrer", "permissions-policy": "camera=()" };
globalThis.fetch = async (url, init = {}) => {
  const h = init.headers || {};
  const u = new URL(url);
  appendFileSync(LOG, JSON.stringify({ url: u.href, methode: init.method || "GET", zugang: h["x-centric-zugang"] ?? null, redirect: init.redirect }) + "\\n");
  if (!OHNE_SPERRE && h["x-centric-zugang"] !== WERT) return new Response("Zugang erforderlich", { status: 403 });
  if (u.pathname === "/gesund") return new Response('{"status":"ok"}', { status: 200, headers: { "content-type": "application/json" } });
  if (u.pathname.startsWith("/api/")) return new Response("{}", { status: 401 });
  if (u.pathname === "/") return new Response('<script type="module" src="/assets/a.js"></script>', { status: 200, headers: { "content-type": "text/html", ...KOEPFE } });
  if (u.pathname === "/assets/a.js") return new Response("console.log(1);\\n".repeat(200), { status: 200, headers: { "content-type": "text/javascript" } });
  return new Response("", { status: 404 });
};
`;
  let ordner;
  beforeEach(() => { ordner = mkdtempSync(path.join(tmpdir(), "centric-smoke-zugang-")); writeFileSync(path.join(ordner, "nachbau.mjs"), NACHBAU); });
  afterEach(() => rmSync(ordner, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const smoke = (env) => {
    const log = path.join(ordner, "anfragen.jsonl");
    const r = spawnSync(process.execPath, ["--import", pathToFileURL(path.join(ordner, "nachbau.mjs")).href, "--input-type=module", "-"],
      { input: readFileSync(path.join(DEPLOY, "deploy-smoke.mjs")), encoding: "utf8", timeout: 30000,
        env: { PATH: process.env.PATH, SMOKE_FAKE_LOG: log, SMOKE_FAKE_WERT: ZUGANG, ...env } });
    const anfragen = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((z) => JSON.parse(z)) : [];
    return { code: r.status, t: (r.stdout || "") + (r.stderr || ""), anfragen };
  };

  it("mit Zugang: zuerst ohne Kopf (403 erwartet), danach jede Anfrage mit Kopf; SMOKE OK; Wert nie in der Ausgabe", () => {
    const a = smoke({ CENTRIC_SMOKE_BASIS: BASIS, CENTRIC_APP_ZUGANG: ZUGANG });
    expect(a.code, a.t).toBe(0);
    expect(a.t).toMatch(/^ok {6}GET \/gesund ohne Proxy-Zugang: 403 \(Zugangsbeschränkung greift\)$/m);
    expect(a.t).toMatch(/^SMOKE OK$/m);
    expect(a.t).not.toContain(ZUGANG);
    expect(a.anfragen[0]).toMatchObject({ url: BASIS + "/gesund", zugang: null });
    expect(a.anfragen.length).toBeGreaterThan(5);
    expect(a.anfragen.slice(1).every((q) => q.zugang === ZUGANG && q.redirect === "manual" && q.url.startsWith(BASIS + "/"))).toBe(true);
  });
  it("Sperre greift nicht (Caddy-Block fehlt): die Vorprüfung „ohne Zugang 403“ ist rot, Exit 1", () => {
    const a = smoke({ CENTRIC_SMOKE_BASIS: BASIS, CENTRIC_APP_ZUGANG: ZUGANG, SMOKE_FAKE_OHNE_SPERRE: "ja" });
    expect(a.code).toBe(1);
    expect(a.t).toMatch(/^FEHLER  GET \/gesund ohne Proxy-Zugang: 200, erwartet 403$/m);
    expect(a.t).not.toContain(ZUGANG);
  });
  it("ohne Zugang gegen die Sperre: 403 statt 401 macht die Prüfungen rot (kein falsches Grün über den Proxy)", () => {
    const a = smoke({ CENTRIC_SMOKE_BASIS: BASIS });
    expect(a.code).toBe(1);
    expect(a.t).toMatch(/^FEHLER  GET \/api\/bestand ohne Sitzung: 403, erwartet 401$/m);
    expect(a.anfragen.every((q) => q.zugang === null)).toBe(true);
  });
  it("falsche Form oder http-Basis: Exit 2, keine einzige Anfrage, Wert nicht in der Ausgabe", () => {
    for (const [basis, wert] of [[BASIS, ZUGANG.slice(0, 63)], [BASIS, ZUGANG.toUpperCase()], ["http://127.0.0.1:3000", ZUGANG], [undefined, ZUGANG]]) {
      const a = smoke({ ...(basis ? { CENTRIC_SMOKE_BASIS: basis } : {}), CENTRIC_APP_ZUGANG: wert });
      expect(a.code, `${basis} ${wert.length}`).toBe(2);
      expect(a.anfragen).toHaveLength(0);
      expect(a.t).not.toContain(wert);
      expect(a.t).toMatch(/CENTRIC_APP_ZUGANG/);
    }
  });
});

describe.skipIf(!BASH)("GATE-DEPLOY-DIGEST: Digest-Bindung gegen endpruefung.digest", { timeout: 180000 }, () => {
  const ed = () => path.join(verz, "endpruefung.digest");
  const unveraendert = () => {
    expect(aufrufe()).not.toMatch(/^(pull|compose|run|exec)/m);
    expect(env()).toBe(ENV_START);
    expect(containerStatus()).toBe("running");
    expect(containerBild()).toBe(ID_B);
  };

  it("fehlendes endpruefung.digest: fail-closed (Exit 4), auch im Trockenlauf und über --ssh", () => {
    rmSync(ed());
    for (const [args, extra] of [[[A], {}], [[A, "--trocken"], {}], [["--ssh"], { SSH_ORIGINAL_COMMAND: `deploy ${A} --trocken` }]]) {
      const r = lauf(args, extra);
      expect(r.code, r.alles).toBe(4);
      expect(r.alles).toContain("Endprüfungs-Digest fehlt");
      unveraendert();
    }
  });

  it("bewusst leeres CENTRIC_ENDPRUEFUNG_DIGEST fällt nicht auf die Standarddatei zurück (Exit 4)", () => {
    const r = lauf([A], { CENTRIC_ENDPRUEFUNG_DIGEST: "" });
    expect(r.code, r.alles).toBe(4);
    expect(r.alles).toContain("Endprüfungs-Digest fehlt");
    unveraendert();
  });

  it("Symlink als endpruefung.digest wird fail-closed abgelehnt (Exit 4)", () => {
    const ziel = path.join(tmp, "echt-endpruefung.digest");
    writeFileSync(ziel, A + "\n");
    rmSync(ed());
    symlinkSync(ziel, ed());
    for (const extra of [[], ["--trocken"]]) {
      const r = lauf([A, ...extra]);
      expect(r.code, r.alles).toBe(4);
      expect(r.alles).toContain("Verweis");
      unveraendert();
    }
  });

  it.each([
    ["leer", ""],
    ["zu kurz", A.slice(0, 70) + "\n"],
    ["CRLF", A + "\r\n"],
    ["doppeltes LF", A + "\n\n"],
    ["nachgestelltes Leerzeichen", A + " "],
    ["nachgestelltes CR ohne LF", A + "\r"],
    ["Großbuchstaben", A.toUpperCase() + "\n"],
    ["zweite Zeile", A + "\n" + B + "\n"],
    ["Kommentar", "# " + A + "\n"],
    ["führendes Leerzeichen", " " + A],
  ])("ungültiger Inhalt (%s): fail-closed (Exit 4)", (_name, inhalt) => {
    writeFileSync(ed(), inhalt);
    const r = lauf([A, "--trocken"]);
    expect(r.code, r.alles).toBe(4);
    unveraendert();
  });

  it("Verzeichnis statt regulärer Datei wird abgelehnt (Exit 4)", () => {
    rmSync(ed());
    mkdirSync(ed());
    const r = lauf([A, "--trocken"]);
    expect(r.code, r.alles).toBe(4);
    unveraendert();
  });

  it("abweichender Digest in endpruefung.digest: fail-closed (Exit 3) vor Pull und Wechsel", () => {
    writeFileSync(ed(), B + "\n");
    for (const [args, extra] of [[[A], {}], [[A, "--trocken"], {}], [["--ssh"], { SSH_ORIGINAL_COMMAND: `deploy ${A}` }]]) {
      const r = lauf(args, extra);
      expect(r.code, r.alles).toBe(3);
      expect(r.alles).toContain("weicht vom Endprüfungs-Digest");
      unveraendert();
    }
  });

  it("exakter Digest ohne Zeilenende (71 Bytes) und mit genau einem LF (72 Bytes) werden akzeptiert", () => {
    writeFileSync(ed(), A);
    const r71 = lauf([A, "--trocken"]);
    expect(r71.code, r71.alles).toBe(0);
    const andere = path.join(tmp, "custom-endpruefung.digest");
    writeFileSync(andere, A + "\n");
    const r72 = lauf([A], { CENTRIC_ENDPRUEFUNG_DIGEST: andere });
    expect(r72.code, r72.alles).toBe(0);
    expect(containerBild()).toBe(ID_A);
  });

  it.skipIf(!FLOCK)("Symlink als .deploy.lock wird abgelehnt (Exit 4)", () => {
    const ziel = path.join(tmp, "echt.lock");
    writeFileSync(ziel, "");
    symlinkSync(ziel, path.join(verz, ".deploy.lock"));
    const r = lauf([A]);
    expect(r.code, r.alles).toBe(4);
    expect(r.alles).toContain("Verweis");
    unveraendert();
  });
});
