/* ==========================================================================
   W63 — WIDERRUFBUCH-SICHERUNG technisch vollständig (Betreiberentscheidung 04.12. 09:00 Nr. 3)
   „Eigenes restic-Repository mit eigenem Passwort, sichere Speicherung, geprüfte Wiederherstellbarkeit, Schutz gegen
   fehlende oder widersprüchliche Sicherungsnachweise.“ Ergänzt BE-3 (Job, Probe) und W51 (Z10-Nachweis):
     G  geheimnis-anlegen.sh: K/W nur verdeckt (read -rs, stdin muss ein Terminal sein), genau 40 Buchstaben/Ziffern,
        Modus 600, nie überschreiben, keine Zwischendatei, W ≠ K ≠ Passwort der Ablage, Gegenprobe, Prüfung ohne Wert.
        Läuft unter script(1) mit echtem Pseudo-Terminal; die Eingabe kommt verzögert (Echo ist dann aus).
     I  widerrufbuch-init.sh gegen eine restic-Attrappe (restic ist hier nicht installiert): legt das eigene Repository
        einmal an, nie ein zweites Mal, nie bei gleichem Repository/Passwort wie die Ablage oder ohne vergleichbare
        Ablage-Konfiguration; Passwort nie als Argument.
     T  Job und Probe: dieselbe Trennungsprüfung vor jedem restic-Aufruf; Statusdateien tragen „getrennt“, die Probe
        zusätzlich „check“ und alle drei Bücher (S-4: Löschbuch).
     N  Z10-Nachweis fail-closed: ohne „getrennt: repo+passwort“ in Job UND Probe oder ohne „check: read-data“ der Probe
        kein Nachweis (feste Uhr).
     S  shellcheck der neuen und geänderten Skripte (lokal, falls vorhanden; in CI: Betrieb: Deploy-Skripte).
   Aufruf: npx vitest run pruefungen/w63-widerrufbuch-sicherung.test.js
   ========================================================================== */
// zeit-ok: Skripte laufen als Kindprozesse auf der echten Uhr; die Bewertung des Nachweises (N) nutzt eine feste Uhr.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { appendOnlyFehlend, nachweisLage, ZUSATZ_BUECHER } from "../server/lib/widerrufbuchsicherung.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SICH = path.join(WURZEL, "deploy", "sicherung");
const GEHEIMNIS = path.join(SICH, "geheimnis-anlegen.sh");
const INIT = path.join(SICH, "widerrufbuch-init.sh");
const JOB = path.join(SICH, "widerrufbuch-sicherung.sh");
const PROBE = path.join(SICH, "widerrufbuch-probe.sh");
const lies = (p) => readFileSync(p, "utf8");
const LINUX = process.platform === "linux";
const SCRIPT_DA = LINUX && spawnSync("script", ["-qec", "true", "/dev/null"]).status === 0;
const SHELLCHECK = process.env.CENTRIC_SHELLCHECK || "shellcheck";
const SC_DA = spawnSync(SHELLCHECK, ["--version"]).status === 0;

/* Synthetische Geheimnisse (nur Prüfung). */
const W40 = "Wq7".repeat(13) + "w";
const K40 = "Kz4".repeat(13) + "k";
const ABLAGE_PW = "ablage-restic-passwort-nur-zum-pruefen-7d2c";

let T;
beforeAll(() => { T = mkdtempSync(path.join(tmpdir(), "w63-wb-")); });
afterAll(() => { if (T) rmSync(T, { recursive: true, force: true }); });
let nr = 0;

/** Frisches HOME mit ~/.config/centric-sicherung (700). */
function heim({ ablage = true } = {}) {
  const h = path.join(T, `h${nr++}`);
  const k = path.join(h, ".config", "centric-sicherung");
  mkdirSync(k, { recursive: true });
  chmodSync(k, 0o700);
  if (ablage) {
    writeFileSync(path.join(k, "ablage-pw"), `${ABLAGE_PW}\n`, { mode: 0o600 });
    writeFileSync(path.join(k, "env"), `RESTIC_REPOSITORY=${path.join(h, "ablage-repo")}\nRESTIC_PASSWORD_FILE=~/.config/centric-sicherung/ablage-pw\n`, { mode: 0o600 });
  }
  return { h, k };
}

/** geheimnis-anlegen.sh in einem echten Pseudo-Terminal; die Eingabe kommt nach 0,4 s (Echo ist dann aus). */
function geheimnis(h, args, eingabe = "") {
  const r = spawnSync("bash", ["-c", '(sleep 0.4; printf "%s" "$EINGABE") | script -qec "$BEFEHL" /dev/null'], {
    encoding: "utf8", timeout: 20000,
    env: { PATH: process.env.PATH, HOME: h, TERM: "dumb", EINGABE: eingabe, BEFEHL: `bash ${GEHEIMNIS} ${args}` } });
  return { code: r.status, aus: `${r.stdout}${r.stderr}` };
}

describe.skipIf(!SCRIPT_DA)("G: geheimnis-anlegen.sh (verdeckt, 600, nie überschreiben)", () => {
  it("anlegen W: 40 Zeichen, Modus 600, Kontrollzeile; der Wert erscheint nirgends", () => {
    const { h, k } = heim();
    const r = geheimnis(h, "anlegen W", `${W40}\n`);
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toMatch(/>>> JETZT W einfügen/);
    expect(r.aus).toMatch(/KONTROLLE W: GESCHRIEBEN 600 40 widerrufbuch-restic-passwort/);
    expect(r.aus).not.toContain(W40);
    const d = path.join(k, "widerrufbuch-restic-passwort");
    expect(readFileSync(d, "utf8")).toBe(W40);
    expect(statSync(d).mode & 0o777).toBe(0o600);
    /* keine Zwischendatei im Ordner */
    expect(readdirSync(k).sort()).toEqual(["ablage-pw", "env", "widerrufbuch-restic-passwort"]);
  });

  it("falsches Format → ABBRUCH, keine Datei", () => {
    for (const falsch of [W40.slice(1), `${W40}y`, `${W40.slice(1)}-`, `${W40.slice(1)} `, ""]) {
      const { h, k } = heim();
      const r = geheimnis(h, "anlegen W", `${falsch}\n`);
      expect(r.code, JSON.stringify(falsch)).toBe(1);
      expect(r.aus).toMatch(/ABBRUCH: nicht 40 Buchstaben\/Ziffern/);
      expect(existsSync(path.join(k, "widerrufbuch-restic-passwort"))).toBe(false);
    }
  });

  it("vorhandene Datei wird nie überschrieben (Code 3, kein Prompt)", () => {
    const { h, k } = heim();
    expect(geheimnis(h, "anlegen K", `${K40}\n`).code).toBe(0);
    const r = geheimnis(h, "anlegen K", `${"Neu5".repeat(10)}\n`);
    expect(r.code, r.aus).toBe(3);
    expect(r.aus).toMatch(/besteht schon/);
    expect(r.aus).not.toMatch(/>>> JETZT/);
    expect(readFileSync(path.join(k, "kopien.schluessel"), "utf8")).toBe(K40);
  });

  it("eigenes Passwort: W gleich K oder gleich dem Passwort der Ablage → ABBRUCH, nichts geschrieben", () => {
    const { h, k } = heim();
    expect(geheimnis(h, "anlegen K", `${K40}\n`).code).toBe(0);
    const r = geheimnis(h, "anlegen W", `${K40}\n`);
    expect(r.code, r.aus).toBe(1);
    expect(r.aus).toMatch(/W gleicht K/);
    expect(existsSync(path.join(k, "widerrufbuch-restic-passwort"))).toBe(false);
    /* Passwort der Ablage (40 Zeichen, sonst scheiterte schon die Formatprüfung) */
    const ab = heim();
    writeFileSync(path.join(ab.k, "ablage-pw"), `${W40}\n`);
    const r2 = geheimnis(ab.h, "anlegen W", `${W40}\n`);
    expect(r2.code, r2.aus).toBe(1);
    expect(r2.aus).toMatch(/gleicht dem Passwort der Sicherung der Ablage/);
    expect(existsSync(path.join(ab.k, "widerrufbuch-restic-passwort"))).toBe(false);
  });

  it("ohne Terminal (Pipe/Umleitung), als Argument, ohne Ordner 700: nichts geschrieben", () => {
    const { h, k } = heim();
    const pipe = spawnSync("bash", [GEHEIMNIS, "anlegen", "W"], { input: `${W40}\n`, encoding: "utf8", env: { PATH: process.env.PATH, HOME: h } });
    expect(pipe.status).toBe(1);
    expect(pipe.stdout).toMatch(/nur direkt im Terminal/);
    expect(existsSync(path.join(k, "widerrufbuch-restic-passwort"))).toBe(false);
    const arg = spawnSync("bash", [GEHEIMNIS, "anlegen", "W", W40], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: h } });
    expect(arg.status).toBe(2);
    expect(`${arg.stdout}${arg.stderr}`).not.toContain(W40);
    chmodSync(k, 0o755);
    const r = geheimnis(h, "anlegen W", `${W40}\n`);
    expect(r.code).toBe(1);
    expect(r.aus).toMatch(/nicht Modus 700/);
    expect(existsSync(path.join(k, "widerrufbuch-restic-passwort"))).toBe(false);
  });

  it("Gegenprobe GLEICH/VERSCHIEDEN; pruefen zeigt Modus, Länge, Trennung — nie den Wert", () => {
    const { h } = heim();
    expect(geheimnis(h, "anlegen K", `${K40}\n`).code).toBe(0);
    expect(geheimnis(h, "anlegen W", `${W40}\n`).code).toBe(0);
    const g = geheimnis(h, "gegenprobe W", `${W40}\n`);
    expect(g.code, g.aus).toBe(0);
    expect(g.aus).toMatch(/KONTROLLE W: GLEICH/);
    const v = geheimnis(h, "gegenprobe W", `${K40}\n`);
    expect(v.code).toBe(1);
    expect(v.aus).toMatch(/KONTROLLE W: VERSCHIEDEN/);
    const p = spawnSync("bash", [GEHEIMNIS, "pruefen"], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: h } });
    expect(p.status, p.stdout).toBe(0);
    expect(p.stdout).toMatch(/KONTROLLE K: 600 40 kopien\.schluessel/);
    expect(p.stdout).toMatch(/KONTROLLE W: 600 40 widerrufbuch-restic-passwort/);
    expect(p.stdout).toMatch(/KONTROLLE K-W: VERSCHIEDEN/);
    expect(p.stdout).toMatch(/KONTROLLE W-ABLAGE: VERSCHIEDEN/);
    for (const x of [g.aus, v.aus, p.stdout]) { expect(x).not.toContain(W40); expect(x).not.toContain(K40); }
  });

  it("Quelltext: read -rs, kein xtrace, kein Echo des Werts, keine Zwischendatei (mktemp, /tmp)", () => {
    const q = lies(GEHEIMNIS);
    expect(q).toMatch(/read -rs/);
    expect(q).toMatch(/umask 077/);
    expect(q).toMatch(/set -o noclobber/);
    expect(q).not.toMatch(/set -x\b/);
    expect(q).not.toMatch(/mktemp/);
    expect(q).not.toMatch(/\/tmp\//);
    expect(q).not.toMatch(/echo "\$S"/);
  });
});

/* --------------------------------------------------------------------------
   I: widerrufbuch-init.sh gegen eine restic-Attrappe
   -------------------------------------------------------------------------- */
const ATTRAPPE = `#!/usr/bin/env bash
# NUR PRÜFUNG: restic-Attrappe — Repository als Ordner, Passwort als Prüfsumme in config.
printf 'restic' >> "$ATTRAPPE_LOG"; printf ' %q' "$@" >> "$ATTRAPPE_LOG"; printf '\\n' >> "$ATTRAPPE_LOG"
if [[ "\${1:-}" == version ]]; then echo "restic 0.17.3 compiled with go1.22.5 on linux/amd64"; exit 0; fi
repo="\${RESTIC_REPOSITORY:?}"
[[ -s "\${RESTIC_PASSWORD_FILE:?}" ]] || { echo "Fatal: kein Passwort" >&2; exit 1; }
pw="$(sha256sum < <(printf '%s' "$(<"$RESTIC_PASSWORD_FILE")") | cut -c1-64)"
case "$1" in
  init) [[ -e "$repo/config" ]] && { echo "Fatal: create repository failed: config file already exists" >&2; exit 1; }
        mkdir -p "$repo"; printf '%s' "$pw" > "$repo/config"; echo "created restic repository" ;;
  cat) [[ -f "$repo/config" ]] || { echo "Fatal: repository does not exist" >&2; exit 10; }
       [[ "$(<"$repo/config")" == "$pw" ]] || { echo "Fatal: wrong password or no key found" >&2; exit 12; }
       echo '{"version":2}' ;;
  check) [[ -f "$repo/config" ]] || exit 10; echo "no errors were found" ;;
  *) echo "Attrappe: unbekannt $1" >&2; exit 1 ;;
esac
`;

/** Umgebung für Init/Job/Probe: Attrappe statt restic, docker nur als Name (wird vor jedem Container-Lauf abgebrochen). */
function anlage({ ablage = true, wbPw = W40, repo = null, pwModus = 0o600 } = {}) {
  const { h, k } = heim({ ablage });
  const stub = path.join(h, "stub");
  mkdirSync(stub);
  writeFileSync(path.join(stub, "restic"), ATTRAPPE, { mode: 0o755 });
  writeFileSync(path.join(stub, "docker"), "#!/usr/bin/env bash\necho docker-attrappe >&2\nexit 99\n", { mode: 0o755 });
  for (const d of ["daten", "zustand"]) mkdirSync(path.join(h, d));
  writeFileSync(path.join(h, "dienst.env"), "CENTRIC_PFEFFER=nur-pruefung\n", { mode: 0o600 });
  writeFileSync(path.join(k, "widerrufbuch-restic-passwort"), wbPw, { mode: pwModus });
  chmodSync(path.join(k, "widerrufbuch-restic-passwort"), pwModus);
  const r = repo ?? path.join(h, "wb-repo");
  writeFileSync(path.join(k, "widerrufbuch.env"), [
    `CENTRIC_PROD_IMAGE=ghcr.io/beispiel/centric@sha256:${"0".repeat(64)}`,
    `CENTRIC_DATEN_PFAD=${path.join(h, "daten")}`, `CENTRIC_ZUSTAND_PFAD=${path.join(h, "zustand")}`,
    `CENTRIC_ENV_DATEI=${path.join(h, "dienst.env")}`, `RESTIC_REPOSITORY=${r}`,
    "RESTIC_PASSWORD_FILE=~/.config/centric-sicherung/widerrufbuch-restic-passwort", `STATUS_VERZEICHNIS=${path.join(h, "sicherung")}`,
    `RESTIC_BIN=${path.join(stub, "restic")}`, `DOCKER_BIN=${path.join(stub, "docker")}`, "ALARM_PING_URL=", ""].join("\n"), { mode: 0o600 });
  const log = path.join(h, "attrappe.log");
  const lauf = (skript, args = []) => {
    const x = spawnSync("bash", [skript, ...args, path.join(k, "widerrufbuch.env")], { encoding: "utf8", timeout: 60000,
      env: { PATH: `${stub}:${process.env.PATH}`, HOME: h, ATTRAPPE_LOG: log } });
    return { code: x.status, aus: `${x.stdout}${x.stderr}` };
  };
  const aufrufe = () => (existsSync(log) ? lies(log) : "");
  return { h, k, repo: r, lauf, aufrufe };
}
const kennung = (repo) => createHash("sha256").update(repo).digest("hex").slice(0, 16);

describe.skipIf(!LINUX)("I: widerrufbuch-init.sh (eigenes Repository, einmal, getrennt)", () => {
  it("erster Lauf legt an und prüft; Kontrollzeilen; das Passwort steht in keinem Argument und keiner Ausgabe", () => {
    const a = anlage();
    const r = a.lauf(INIT);
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toMatch(new RegExp(`KONTROLLE REPO ${kennung(a.repo)}`));
    expect(r.aus).toMatch(/KONTROLLE GETRENNT repo\+passwort/);
    expect(r.aus).toMatch(/KONTROLLE INIT ANGELEGT/);
    expect(r.aus).toMatch(/KONTROLLE CHECK OK/);
    expect(existsSync(path.join(a.repo, "config"))).toBe(true);
    const log = a.aufrufe();
    expect(log.match(/^restic init/gm)).toHaveLength(1);
    expect(log).toMatch(/^restic check/m);
    expect(log).not.toMatch(/^restic (backup|forget|restore)/m);
    for (const x of [log, r.aus]) { expect(x).not.toContain(W40); expect(x).not.toContain(ABLAGE_PW); }
    expect(r.aus, "Repository-Angabe nur als Prüfsumme").not.toContain(a.repo);
  });

  it("zweiter Lauf: BESTEHT, kein zweites init", () => {
    const a = anlage();
    expect(a.lauf(INIT).code).toBe(0);
    const r = a.lauf(INIT);
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toMatch(/KONTROLLE INIT BESTEHT/);
    expect(a.aufrufe().match(/^restic init/gm)).toHaveLength(1);
  });

  it("Repository besteht, Passwort passt nicht: Code 4, nie neu angelegt", () => {
    const a = anlage();
    expect(a.lauf(INIT).code).toBe(0);
    const vorher = lies(path.join(a.repo, "config"));
    writeFileSync(path.join(a.k, "widerrufbuch-restic-passwort"), "Xy9".repeat(13) + "x");
    const r = a.lauf(INIT);
    expect(r.code, r.aus).toBe(4);
    expect(r.aus).toMatch(/NIE neu anlegen/);
    expect(a.aufrufe().match(/^restic init/gm)).toHaveLength(1);
    expect(lies(path.join(a.repo, "config"))).toBe(vorher);
  });

  it("fail-closed (Code 78, kein restic-Aufruf): gleiches Repository, gleiches Passwort, gleich K, Modus 644, Platzhalter, zu kurz, keine Ablage", () => {
    const faelle = [
      ["gleiches Repository", (a) => writeFileSync(path.join(a.k, "env"), `RESTIC_REPOSITORY=local:${a.repo}/\nRESTIC_PASSWORD_FILE=~/.config/centric-sicherung/ablage-pw\n`), /dasselbe Repository/],
      ["gleiches Passwort", (a) => writeFileSync(path.join(a.k, "ablage-pw"), `${W40}\n`), /gleicht dem der Sicherung der Ablage/],
      ["gleiche Passwortdatei", (a) => writeFileSync(path.join(a.k, "env"), `RESTIC_REPOSITORY=/anderes\nRESTIC_PASSWORD_FILE=${path.join(a.k, "widerrufbuch-restic-passwort")}\n`), /dieselbe Datei/],
      ["gleich K", (a) => writeFileSync(path.join(a.k, "kopien.schluessel"), W40, { mode: 0o600 }), /gleicht dem Kopienschlüssel K/],
    ];
    for (const [name, aendern, meldung] of faelle) {
      const a = anlage();
      aendern(a);
      const r = a.lauf(INIT);
      expect(r.code, `${name}\n${r.aus}`).toBe(78);
      expect(r.aus, name).toMatch(meldung);
      expect(a.aufrufe(), name).toBe("");
      expect(r.aus, name).not.toContain(W40);
    }
    const sonst = [
      [anlage({ pwModus: 0o644 }), /Modus 644/],
      [anlage({ repo: "<ZIEL_NACH_FREIGABE>" }), /Platzhalter/],
      [anlage({ wbPw: "kurz-aber-nicht-leer" }), /zu kurz/],
      [anlage({ ablage: false }), /nicht prüfbar \(ungeprueft\)/],
    ];
    for (const [a, meldung] of sonst) {
      const r = a.lauf(INIT);
      expect(r.code, r.aus).toBe(78);
      expect(r.aus).toMatch(meldung);
      expect(a.aufrufe()).toBe("");
    }
  });
});

/* --------------------------------------------------------------------------
   T: Job und Probe — Trennung vor jedem restic-Aufruf, Felder der Statusdateien
   -------------------------------------------------------------------------- */
describe.skipIf(!LINUX)("T: Job und Probe prüfen die Trennung; Statusfelder", () => {
  it("gleiches Passwort wie die Ablage: Job und Probe enden mit 78, ohne restic-Aufruf und ohne Wert im Log", () => {
    for (const skript of [JOB, PROBE]) {
      const a = anlage();
      writeFileSync(path.join(a.k, "ablage-pw"), `${W40}\n`);
      const r = a.lauf(skript);
      expect(r.code, `${skript}\n${r.aus}`).toBe(78);
      expect(r.aus).toMatch(/eigenes Passwort ist Pflicht/);
      expect(a.aufrufe()).not.toMatch(/^restic (cat|snapshots|backup|check|restore)/m);
      expect(r.aus).not.toContain(W40);
    }
  });

  it("Statusformate: Job trägt „getrennt“; Probe trägt „getrennt“, „check“ und sichert alle drei Bücher + Zusatzbücher (JSONL)", () => {
    expect(lies(JOB)).toMatch(/"repo":"%s","getrennt":"%s"\}/);
    const p = lies(PROBE);
    const j = lies(JOB);
    expect(p).toMatch(/"getrennt":"%s"/);
    expect(p).toMatch(/"check":"%s"/);
    expect(p).toMatch(/^readonly BUECHER=\(zugang-widerrufe\.json konto-widerrufe\.json loeschungen\.json\)/m);
    expect(j).toMatch(/^readonly ZUSATZ_BUECHER=\(betreiber-wiederherstellungen\.jsonl verlust-eingeloest\.jsonl\)/m);
    expect(p).toMatch(/^readonly ZUSATZ_BUECHER=\(betreiber-wiederherstellungen\.jsonl verlust-eingeloest\.jsonl\)/m);
    expect(ZUSATZ_BUECHER).toEqual({
      wr4: "betreiber-wiederherstellungen.jsonl",
      verlust: "verlust-eingeloest.jsonl",
    });
    expect(p).toMatch(/eigenes_repository_pruefen "\$KONFIG"/);
    expect(j).toMatch(/eigenes_repository_pruefen "\$KONFIG"/);
  });

  it("appendOnlyFehlend erkennt fehlende, gekürzte oder manipulierte Append-Only-Zeilen und toleriert Fortschreibung", () => {
    const alt = '{"v":1,"nr":1}\n{"v":1,"nr":2}\n';
    expect(appendOnlyFehlend(null, null)).toBe(0);
    expect(appendOnlyFehlend("", "")).toBe(0);
    expect(appendOnlyFehlend(alt, alt)).toBe(0);
    expect(appendOnlyFehlend(`${alt}{"v":1,"nr":3}\n`, alt)).toBe(0);
    expect(appendOnlyFehlend(null, alt)).toBe(2);
    expect(appendOnlyFehlend('{"v":1,"nr":1}\n', alt)).toBe(1);
    expect(appendOnlyFehlend('{"v":1,"nr":9}\n{"v":1,"nr":2}\n', alt)).toBe(2);
  });
});

/* --------------------------------------------------------------------------
   N: Z10-Nachweis fail-closed (feste Uhr)
   -------------------------------------------------------------------------- */
describe("N: Z10-Nachweis verlangt Trennung und vollständige Prüfung", () => {
  const JETZT = Date.parse("2026-12-04T12:00:00Z");
  const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
  const st = (x = {}) => ({ art: "widerrufbuch", zeit: iso(JETZT - 3600000), ergebnis: "ok", schritt: "fertig", code: 0, host: "centric",
    letzte_erfolgreiche: iso(JETZT - 3600000), snapshot_id: "a".repeat(64), snapshots: 5, buecher: 3, eintraege_codes: 1,
    eintraege_konten: 1, fehlend: 0, nachweis: "check+liste+rueckholung+siegel", dauer_s: 2, bild: "sha256:x",
    repo: "0123456789abcdef", getrennt: "repo+passwort", ...x });
  const pr = (x = {}) => ({ art: "widerrufbuch-probe", zeit: iso(JETZT - 86400000), ergebnis: "ok", schritt: "fertig", code: 0,
    snapshots: 5, neuester: "b".repeat(64), vergleich: "c".repeat(64), live_fehlend: 0, gegenprobe: "erkannt", gegenprobe_fehlend: 1,
    pruefsummen: "", dauer_s: 3, bild: "sha256:x", repo: "0123456789abcdef", getrennt: "repo+passwort", check: "read-data", ...x });

  it("vollständig: ok", () => {
    expect(nachweisLage(st(), pr(), { jetzt: JETZT })).toEqual({ ok: true });
  });
  it.each([
    ["Job ohne Feld getrennt", st({ getrennt: undefined }), pr(), "status-widerspruch"],
    ["Job: Trennung ungeprüft", st({ getrennt: "ungeprueft" }), pr(), "status-widerspruch"],
    ["Probe ohne Feld getrennt", st(), pr({ getrennt: undefined }), "probe-widerspruch"],
    ["Probe: Trennung ungeprüft", st(), pr({ getrennt: "ungeprueft" }), "probe-widerspruch"],
    ["Probe ohne check", st(), pr({ check: undefined }), "probe-widerspruch"],
    ["Probe: check nur Anteil", st(), pr({ check: "subset" }), "probe-widerspruch"],
  ])("%s → %s", (_n, s, p, grund) => {
    expect(nachweisLage(s, p, { jetzt: JETZT })).toEqual({ ok: false, grund });
  });
});

/* --------------------------------------------------------------------------
   B: Betreiberablauf (ein Blatt, Termius): nummerierte Schritte, Kontrollzeilen, Abbruchregeln, sudo gekennzeichnet
   -------------------------------------------------------------------------- */
describe("B: Betreiberblatt S6-WIDERRUFBUCH-BETREIBERSCHRITTE.md", () => {
  const BLATT = lies(path.join(WURZEL, "docs", "acc45", "S6-WIDERRUFBUCH-BETREIBERSCHRITTE.md"));
  const teilB = BLATT.slice(BLATT.indexOf("## B."), BLATT.indexOf("## C."));
  const teilC = BLATT.slice(BLATT.indexOf("## C."), BLATT.indexOf("## D."));
  it("ein Ablauf B1–B7, gebündelt mit S-6 (K und W), Termius, nur der Betreiber gibt das Passwort ein", () => {
    for (const n of [1, 2, 3, 4, 5, 6, 7]) expect(teilB).toMatch(new RegExp(`\\*\\*B${n} `));
    expect(teilB).toMatch(/Termius/);
    expect(teilB).toMatch(/Das Passwort gibt nur der Betreiber ein/);
    expect(BLATT).toMatch(/Kopienschlüssel \(S-6\)/);
    expect(teilB).toMatch(/geheimnis-anlegen\.sh anlegen K/);
    expect(teilB).toMatch(/geheimnis-anlegen\.sh anlegen W/);
  });
  it("Kontrollzeilen zum Zurückmelden — genau die, die das Skript ausgibt", () => {
    for (const z of ["KONTROLLE K: GESCHRIEBEN 600 40 kopien.schluessel", "KONTROLLE W: GESCHRIEBEN 600 40 widerrufbuch-restic-passwort",
      "KONTROLLE K-W: VERSCHIEDEN", "KONTROLLE W-ABLAGE: VERSCHIEDEN", "KONTROLLE K: GLEICH", "KONTROLLE W: GLEICH"]) expect(teilB).toContain(z);
    expect(teilB).toMatch(/\*\*Rückmeldung an den Koordinator\*\*/);
    const q = lies(GEHEIMNIS);
    for (const muster of ["KONTROLLE %s: GESCHRIEBEN %s %s %s", "KONTROLLE %s: GLEICH", "KONTROLLE K-W: VERSCHIEDEN", "KONTROLLE W-ABLAGE: VERSCHIEDEN"]) {
      expect(q).toContain(muster);
    }
    for (const z of ["KONTROLLE REPO", "KONTROLLE GETRENNT repo+passwort", "KONTROLLE INIT ANGELEGT", "KONTROLLE CHECK OK"]) expect(teilC).toContain(z);
  });
  it("Abbruchregeln R1–R6; sudo gekennzeichnet: kein Betreiberschritt mit sudo, Koordinatorschritte mit [sudo] markiert", () => {
    for (const n of [1, 2, 3, 4, 5, 6]) expect(teilB).toMatch(new RegExp(`\\*\\*R${n}\\*\\* `));
    expect(BLATT).toMatch(/Kein Schritt in B\s+braucht sudo/);
    const befehle = teilB.split("\n").filter((z) => z.startsWith("     "));
    expect(befehle.length).toBeGreaterThanOrEqual(6);
    for (const b of befehle) expect(b, b).not.toMatch(/\bsudo\b/);
    expect(BLATT).toMatch(/\*\*\[sudo\]\*\* Nur falls restic fehlt/);
  });
  it("Koordinator: init vor dem ersten Lauf, erster Lauf mit --erster-lauf, Statusfelder getrennt/check genannt", () => {
    expect(teilC.indexOf("widerrufbuch-init.sh")).toBeGreaterThan(0);
    expect(teilC.indexOf("widerrufbuch-init.sh")).toBeLessThan(teilC.indexOf("widerrufbuch-sicherung.sh --erster-lauf"));
    expect(teilC).toMatch(/"getrennt":"repo\+passwort"/);
    expect(teilC).toMatch(/"check":"read-data"/);
  });
});

describe.skipIf(!SC_DA)("S: shellcheck", () => {
  it.each([["geheimnis-anlegen.sh"], ["widerrufbuch-init.sh"], ["widerrufbuch-sicherung.sh"], ["widerrufbuch-probe.sh"], ["gemeinsam.sh"]])("%s sauber", (datei) => {
    const r = spawnSync(SHELLCHECK, ["-x", datei], { cwd: SICH, encoding: "utf8" });
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
  });
});
