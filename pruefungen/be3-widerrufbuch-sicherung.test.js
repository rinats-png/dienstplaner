/* ==========================================================================
   BE-3 — SICHERUNG DER WIDERRUFBÜCHER: eigener Job, Nachweis, Vereinigen statt Ersetzen, Alterswarnung
   (verbindliche Betreiberentscheidung 2026-11-14, Option A; docs/acc45/ABNAHME-V4-BE3-WIDERRUFBUCH-SICHERUNG.md)

   Gegen ECHTE Serverprozesse (node server.mjs), das echte Werkzeug (node werkzeug/ablage-sicherung.mjs), echte
   Dateien und den echten Job deploy/sicherung/widerrufbuch-sicherung.sh. restic und docker sind STUBS (kein Netz,
   kein Docker): restic legt ein lokales Repository als Ordner an, docker führt das Werkzeug mit dem node dieses
   Repositorys aus und bildet die Volumes als Pfadersetzung nach. Unter Windows ersetzen Stubs zusätzlich flock und
   die Modusprüfung (NTFS kennt 0600 nicht); unter Linux laufen die echten.

     1. Job: erster Lauf sichert beide Bücher, Nachweis (check, Liste, Rückholung bytegleich, Siegel), Status ohne
        Geheimnisse. Widerruf danach → zweiter Lauf. Monatliche Probe (widerrufbuch-probe.sh): check --read-data,
        Rückholung, Prüfsummen, laufendes Buch vollständig, Rollback-Gegenprobe mit den gesicherten Ständen; bei
        zurückgerolltem Buch Code 3.
     2. Älterer, GÜLTIG gesiegelter Stand über Ablage UND Zustand zurückgelegt (Restrisiko R-1): der Server allein
        merkt nichts (rot: Code gilt wieder) — der Job erkennt es, sichert NICHT, Status „ruecksprung“, /gesund warnt,
        Anmeldungen bleiben offen. `widerrufbuch-vereinen` mit der letzten Sicherung → alle neueren Widerrufe zurück,
        neu gesiegelt, Eingaben aufgehoben, idempotent.
     3. restic scheitert → Status „fehler“, /gesund warnt (öffentlich 200), Anmeldungen NICHT gesperrt.
     4. Ablehnung: manipulierte, fremde (anderer Pfeffer), gekürzte Kopie, fremde Herkunft → nichts angefasst.
     5. Unklares Buch → 503 (Konto bzw. Code), Vereinigung verweigert.
     6. Hostverlust: `wiederherstellen --widerrufbuch-kopie` legt das Buch aus der Kopie an.
     7. SIGKILL während der Vereinigung (echter Kindprozess): jedes Buch bleibt gültig (atomar), Wiederholung vollendet.
     8. Reine Bausteine mit fester Uhr: Schwellen der Alterswarnung, Vereinigung entfernt nie etwas.

   Aufruf: npx vitest run pruefungen/be3-widerrufbuch-sicherung.test.js --testTimeout=300000
   ========================================================================== */
// zeit-ok: echte Serverprozesse und der Job laufen auf der echten Uhr (Status, Sitzungen); die Schwellen der Alterswarnung prüft Abschnitt 8 mit fester Uhr.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { chmod, copyFile, cp, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { createHash, randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LIMIT = 300000;
const PFEFFER = "be3-widerrufbuch-pfeffer-nur-zum-pruefen-4c8e1a7d";
const PFEFFER_FREMD = "be3-fremder-pfeffer-nur-zum-pruefen-9b2d6f30";
const PASSWORT = "be3-konto-passwort-nur-zum-pruefen-58e0c3b9";
const RESTIC_PW = "be3-restic-passwort-nur-zum-pruefen-1f7a9c42";
const RAUM = "be3-haus-cora";
const WIN = process.platform === "win32";
const BASH = spawnSync("bash", ["-c", "echo ok"], { encoding: "utf8" }).status === 0 ? "bash" : null;

let T, DATEN, ZUSTAND, STATIK, SICH, ALT, REPO, STATUSV, STUB;
let M;
const K = {};        // Konten: name → { id, email }
const C = {};        // Codes: name → { code, schluessel, konto }
let S0;              // Sicherung der Ablage vor den Widerrufen

const freierPort = () => new Promise((ok, nein) => {
  const s = createServer(); s.once("error", nein);
  s.listen(0, "127.0.0.1", () => { const { port } = /** @type {any} */ (s.address()); s.close(() => ok(port)); });
});
const ip = () => `10.${(randomBytes(1)[0] % 200) + 1}.${randomBytes(1)[0]}.${randomBytes(1)[0]}`;
/** Windows-Pfad → Pfad für bash (C:\x → /c/x); unter Linux unverändert. */
const posix = (p) => (WIN ? p.replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`).replace(/\\/g, "/") : p);

async function starten({ env = {} } = {}) {
  const port = await freierPort();
  const basis = `http://127.0.0.1:${port}`;
  let log = "";
  const p = spawn(process.execPath, ["server.mjs"], {
    cwd: WURZEL,
    env: { ...process.env, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(port), CENTRIC_DATEN: DATEN, CENTRIC_ZUSTAND: ZUSTAND, CENTRIC_STATIK: STATIK,
      CENTRIC_ABLAGE: "dateien", CENTRIC_ADMIN: "be3-verwalter-nur-zum-pruefen-2a6e", CENTRIC_PFEFFER: PFEFFER,
      CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1", NODE_ENV: "production", NODE_OPTIONS: "",
      CENTRIC_AUFRAEUMEN: "aus", CENTRIC_UEBERWACHUNG: "aus", CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_GESUND_CACHE_MS: "0",
      CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: "", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  p.stdout.on("data", (d) => { log += d; });
  p.stderr.on("data", (d) => { log += d; });
  for (let i = 0; i < 600; i++) {
    if (await fetch(`${basis}/gesund`).then(() => true, () => false)) break;
    if (p.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  if (p.exitCode !== null) throw new Error(`Server beendet:\n${log}`);
  const stoppen = () => new Promise((ok) => {
    if (p.exitCode !== null) return ok(undefined);
    const not = setTimeout(() => p.kill("SIGKILL"), 5000);
    p.once("exit", () => { clearTimeout(not); ok(undefined); });
    p.kill("SIGTERM");
  });
  return { basis, stoppen, log: () => log };
}

async function kontoAnmelden(s, name) {
  const r = await fetch(`${s.basis}/api/account/anmelden`, { method: "POST",
    headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", "x-forwarded-for": ip() },
    body: JSON.stringify({ email: K[name].email, passwort: PASSWORT }) });
  return r.status;
}
async function codeAnmelden(s, name) {
  const r = await fetch(`${s.basis}/api/anmelden`, { method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": ip() }, body: JSON.stringify({ zugangscode: C[name].code }) });
  return r.status;
}
const gesundDetail = async (s) => (await fetch(`${s.basis}/gesund?detail=1`)).json();

function werkzeug(args, { env = {} } = {}) {
  const r = spawnSync(process.execPath, [path.join(WURZEL, "werkzeug", "ablage-sicherung.mjs"), ...args], {
    cwd: WURZEL, encoding: "utf8",
    env: { ...process.env, CENTRIC_PFEFFER: PFEFFER, CENTRIC_DATEN: DATEN, CENTRIC_ZUSTAND: "", NODE_OPTIONS: "", ...env } });
  return { code: r.status, signal: r.signal, aus: `${r.stdout}\n${r.stderr}` };
}
const vereinen = (kopien, extra = {}) =>
  werkzeug(["widerrufbuch-vereinen", "--zustand", ZUSTAND, ...kopien.flatMap((k) => ["--kopie", k]), "--daten", DATEN,
    "--ohne-serverpruefung"], extra);
/** Vereinigen mit hartem Abbruch (SIGKILL) direkt nach dem Umbenennen einer passenden Datei. */
const vereinenMitAbbruch = (kopien, muster) => vereinen(kopien, { env: {
  NODE_OPTIONS: `--import ${pathToFileURL(path.join(WURZEL, "pruefungen", "hilfen", "em6-abbruch.mjs")).href}`,
  EM6_ABBRUCH_MUSTER: muster } });

const buchDatei = (art) => path.join(ZUSTAND, art === "codes" ? "zugang-widerrufe.json" : "konto-widerrufe.json");
const roh = (art) => readFile(buchDatei(art));
const centric = () => M.ablage.getStore({ name: "centric", consistency: "strong" });
const vergessen = () => { M.wb.widerrufbuchVergessen(); M.kb.kontowiderrufbuchVergessen(); };
/** Beide Bücher mit Siegelprüfung lesen (wirft bei beschädigt/falschem Siegel). */
const buecherLesen = async (verz = ZUSTAND) => ({ codes: await M.wb.buchLesen(verz), konten: await M.kb.kontobuchLesen(verz) });
const sicherungsOrdner = async () => (existsSync(path.join(ZUSTAND, "vereinen-sicherung"))
  ? (await readdir(path.join(ZUSTAND, "vereinen-sicherung"))).sort() : []);
async function buecherNach(ziel, quelle = ZUSTAND) {
  await mkdir(ziel, { recursive: true });
  for (const n of ["zugang-widerrufe.json", "konto-widerrufe.json"]) await copyFile(path.join(quelle, n), path.join(ziel, n));
}

/* ---------------------------------------------------------------------------
   Stubs für den Job: restic (lokales Repository als Ordner) und docker (Werkzeug mit dem node dieses Repositorys)
   --------------------------------------------------------------------------- */
const STUB_RESTIC = `#!/usr/bin/env bash
# NUR PRÜFUNG: restic-Stub — lokales Repository als Ordner, kein Netz.
set -euo pipefail
echo "restic $*" >> "$STUB_LOG"
if [[ "\${1:-}" == version ]]; then echo "restic \${STUB_RESTIC_VERSION:-0.17.3} compiled with go1.22.5 on linux/amd64"; exit 0; fi
repo="\${RESTIC_REPOSITORY:?}"
[[ -s "\${RESTIC_PASSWORD_FILE:?}" ]] || { echo "stub-restic: kein Passwort" >&2; exit 1; }
cmd="$1"; shift
if [[ -n "\${STUB_RESTIC_FEHLER:-}" && "$cmd" == "$STUB_RESTIC_FEHLER" ]]; then echo "stub-restic: $cmd scheitert absichtlich" >&2; exit "\${STUB_RESTIC_FEHLERCODE:-1}"; fi
[[ -f "$repo/config" ]] || { echo "Fatal: unable to open config file" >&2; exit 1; }
# Host-Kennung je Snapshot (wie restic); ohne Eintrag: centric.
hostvon() { cat "$repo/hosts/$1" 2>/dev/null || echo centric; }
liste() { for d in $(ls "$repo/snapshots" | sort); do [[ -z "$1" || "$(hostvon "$d")" == "$1" ]] && echo "$d"; done; return 0; }
case "$cmd" in
  cat) echo '{"version":2}' ;;
  snapshots)
    h=""
    while [[ $# -gt 0 ]]; do case "$1" in --host) h="$2"; shift 2 ;; --tag|--retry-lock) shift 2 ;; *) shift ;; esac; done
    printf '['; t=""
    # Wie restic: "time" vor "id" je Objekt. STUB_RESTIC_ORDNUNG=umgekehrt kehrt die Ausgabereihenfolge um.
    ids="$(liste "$h")"; [[ "\${STUB_RESTIC_ORDNUNG:-}" == umgekehrt ]] && ids="$(printf '%s\\n' $ids | sort -r)"
    for d in $ids; do printf '%s{"time":"%s","id":"%s","short_id":"%s"}' "$t" "$(cat "$repo/times/$d" 2>/dev/null || echo 2020-01-01T00:00:00Z)" "$d" "\${d:0:8}"; t=","; done
    printf ']\\n' ;;
  backup)
    pfade=(); h=centric
    while [[ $# -gt 0 ]]; do case "$1" in --json) shift ;; --host) h="$2"; shift 2 ;; --tag|--retry-lock) shift 2 ;; *) pfade+=("$1"); shift ;; esac; done
    n=$(( $(ls "$repo/snapshots" | wc -l) + 1 ))
    id="$(printf '%08x%056x' "$n" "$n")"
    for p in "\${pfade[@]}"; do mkdir -p "$repo/snapshots/$id$(dirname "$p")"; cp -r "$p" "$repo/snapshots/$id$p"; done
    mkdir -p "$repo/hosts" "$repo/times"; printf '%s' "$h" > "$repo/hosts/$id"; date -u +%Y-%m-%dT%H:%M:%S.%NZ > "$repo/times/$id"
    echo '{"message_type":"status","percent_done":1}'
    echo "{\\"message_type\\":\\"summary\\",\\"snapshot_id\\":\\"$id\\",\\"data_added\\":42}" ;;
  restore)
    was=""; ziel=""; h=""
    while [[ $# -gt 0 ]]; do case "$1" in --target) ziel="$2"; shift 2 ;; --host) h="$2"; shift 2 ;; --tag|--retry-lock) shift 2 ;; -*) shift ;; *) [[ -z "$was" ]] && was="$1"; shift ;; esac; done
    [[ "$was" == latest ]] && was="$(liste "$h" | tail -n1)"
    [[ -n "$was" && -d "$repo/snapshots/$was" ]] || { echo "stub-restic: kein Snapshot $was" >&2; exit 1; }
    mkdir -p "$ziel"; cp -r "$repo/snapshots/$was/." "$ziel/" ;;
  forget|check) echo "stub-restic: $cmd ok" ;;
  *) echo "stub-restic: unbekannt $cmd" >&2; exit 1 ;;
esac
`;
const STUB_DOCKER = `#!/usr/bin/env bash
# NUR PRÜFUNG: docker-Stub — \`docker run … --entrypoint node <Bild> <Argumente>\` mit dem node dieses Repositorys,
# Volumes als Pfadersetzung (Container-Pfad → Host-Pfad); aus --env-file nur CENTRIC_PFEFFER.
set -euo pipefail
echo "docker $*" >> "$STUB_LOG"
[[ "\${1:-}" == run ]] || exit 0
# NUR PRÜFUNG: der Container endet mit diesem Code, ohne das Werkzeug zu starten.
[[ -z "\${STUB_DOCKER_CODE:-}" ]] || exit "$STUB_DOCKER_CODE"
shift
von=(); nach=(); envdatei=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    -v) spec="\${2%:ro}"; von+=("\${spec##*:}"); nach+=("\${spec%:*}"); shift 2 ;;
    --env-file) envdatei="$2"; shift 2 ;;
    --name|--network|--tmpfs|--cap-drop|--security-opt|--memory|--user|--entrypoint) shift 2 ;;
    --rm|--read-only) shift ;;
    *) break ;;
  esac
done
shift   # Bild
args=()
for a in "$@"; do
  for i in "\${!von[@]}"; do
    c="\${von[$i]}"
    if [[ "$a" == "$c" || "$a" == "$c/"* ]]; then a="\${nach[$i]}\${a#"$c"}"; break; fi
  done
  args+=("$a")
done
pf="$(sed -n 's/^CENTRIC_PFEFFER=//p' "$envdatei")"
cd "$STUB_WURZEL"
CENTRIC_PFEFFER="$pf" NODE_OPTIONS="" exec node "\${args[@]}"
`;
/* Nur Windows (Git Bash): flock fehlt, und NTFS meldet für 0600 immer 644. */
const STUB_FLOCK = "#!/usr/bin/env bash\nexit 0\n";
const STUB_STAT = "#!/usr/bin/env bash\nif [[ \"$1\" == -c && \"$2\" == '%a' ]]; then echo 600; exit 0; fi\nexec /usr/bin/stat \"$@\"\n";

const STATUS = () => path.join(STATUSV, "widerrufbuch-status.json");
/** Die gesiegelte Projektion des Jobs im Zustandsverzeichnis — die einzige Statusdatei, die der Dienst in der Auslieferung liest. */
const PUBLIZIERT = () => path.join(ZUSTAND, "sicherung-status", "widerrufbuch-status.json");
const statusLesen = async () => JSON.parse(await readFile(STATUS(), "utf8"));
const snapshots = async () => (await readdir(path.join(REPO, "snapshots"))).sort();
const stubLog = async () => (existsSync(path.join(STUB, "stub.log")) ? readFile(path.join(STUB, "stub.log"), "utf8") : "");

/** Den echten Job laufen lassen (`erster`: mit --erster-lauf). */
function job(env = {}, { erster = false } = {}) {
  const skript = path.join(WURZEL, "deploy", "sicherung", "widerrufbuch-sicherung.sh").replace(/\\/g, "/");
  const r = spawnSync(BASH, ["-c", 'p="$STUBVERZ"; command -v cygpath >/dev/null 2>&1 && p="$(cygpath -u "$STUBVERZ")"; '
    + 'PATH="$p:$PATH" exec bash "$SKRIPT" ${JOBARG:+"$JOBARG"} "$KONFIG"'], { encoding: "utf8", timeout: 240000,
    env: { ...process.env, NODE_OPTIONS: "", STUBVERZ: posix(STUB), SKRIPT: skript, KONFIG: posix(path.join(T, "widerrufbuch.env")),
      STUB_LOG: posix(path.join(STUB, "stub.log")), STUB_WURZEL: posix(WURZEL), JOBARG: erster ? "--erster-lauf" : "", ...env } });
  return { code: r.status, aus: `${r.stdout}\n${r.stderr}` };
}
/** Die monatliche Probe der Widerrufbücher (deploy/sicherung/widerrufbuch-probe.sh) mit denselben Stubs. */
const PROBE_STATUS = () => path.join(STATUSV, "widerrufbuch-probe-status.json");
function probe(args = [], env = {}) {
  const skript = path.join(WURZEL, "deploy", "sicherung", "widerrufbuch-probe.sh").replace(/\\/g, "/");
  const r = spawnSync(BASH, ["-c", 'p="$STUBVERZ"; command -v cygpath >/dev/null 2>&1 && p="$(cygpath -u "$STUBVERZ")"; '
    + 'PATH="$p:$PATH" exec bash "$SKRIPT" "$@" "$KONFIG"', "probe", ...args], { encoding: "utf8", timeout: 240000,
    env: { ...process.env, NODE_OPTIONS: "", STUBVERZ: posix(STUB), SKRIPT: skript, KONFIG: posix(path.join(T, "widerrufbuch.env")),
      STUB_LOG: posix(path.join(STUB, "stub.log")), STUB_WURZEL: posix(WURZEL), ...env } });
  return { code: r.status, aus: `${r.stdout}\n${r.stderr}` };
}
/** W63: Konfiguration der Ablage neben widerrufbuch.env — eigenes Repository und eigenes Passwort (nur Platzhalter). */
async function ablageKonfig() {
  await writeFile(path.join(T, "ablage-pw"), "be3-ablage-passwort-nur-zum-pruefen-3e9d71\n", { mode: 0o600 });
  await writeFile(path.join(T, "env"), `RESTIC_REPOSITORY=${posix(path.join(T, "ablage-repo"))}\nRESTIC_PASSWORD_FILE=${posix(path.join(T, "ablage-pw"))}\n`,
    { mode: 0o600 });
}
/** Eine weitere Konfiguration (Modus 600) aus der des Tests ableiten: Zeilen ersetzen bzw. anhängen. */
async function konfigAbleiten(name, aenderungen) {
  let text = await readFile(path.join(T, "widerrufbuch.env"), "utf8");
  for (const [k, v] of Object.entries(aenderungen)) {
    const zeile = `${k}=${v}`;
    text = new RegExp(`^${k}=`, "m").test(text) ? text.replace(new RegExp(`^${k}=.*$`, "m"), zeile) : `${text}${zeile}\n`;
  }
  const ziel = path.join(T, name);
  await writeFile(ziel, text, { mode: 0o600 });
  await chmod(ziel, 0o600);
  return posix(ziel);
}

/** Code widerrufen wie die Anwendung (echte Bibliothek): zuerst die Ablage, dann das Buch. */
async function codeWiderrufen(name) {
  vergessen();
  const store = centric();
  await M.konten.kontoSchreiben(store, C[name].schluessel, { ...C[name].konto, gesperrt: true,
    gesperrtAm: new Date().toISOString(), gesperrtDurch: "be3-pruefung" });
  await M.wb.widerrufen(store, [C[name].schluessel], "zurueckgezogen");
  vergessen();
}

beforeAll(async () => {
  T = await mkdtemp(path.join(tmpdir(), "centric-be3-"));
  DATEN = path.join(T, "daten"); ZUSTAND = path.join(T, "zustand"); STATIK = path.join(T, "statik"); SICH = path.join(T, "sich");
  ALT = path.join(T, "alt-zustand"); REPO = path.join(T, "repo"); STATUSV = path.join(T, "status"); STUB = path.join(T, "stub");
  for (const d of [DATEN, STATIK, SICH, STATUSV, STUB, path.join(REPO, "snapshots")]) await mkdir(d, { recursive: true });
  await writeFile(path.join(REPO, "config"), '{"version":2,"stub":true}');
  await writeFile(path.join(STATIK, "index.html"), "<!doctype html><title>BE-3</title>");
  process.env.CENTRIC_DATEN = DATEN; process.env.CENTRIC_ZUSTAND = ZUSTAND; process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  M = {
    ablage: await import("../server/lib/ablage.mjs"),
    bestand: await import("../server/lib/bestand.mjs"),
    accounts: await import("../server/lib/accounts.mjs"),
    passwoerter: await import("../server/lib/passwoerter.mjs"),
    konten: await import("../server/lib/konten.mjs"),
    codes: await import("../server/lib/codes.mjs"),
    wb: await import("../server/lib/widerrufbuch.mjs"),
    kb: await import("../server/lib/kontowiderrufbuch.mjs"),
    ws: await import("../server/lib/widerrufbuchsicherung.mjs"),
  };
  const store = centric();
  const person = (id) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle: "mitarbeiter", bereich: "e1", status: "aktiv",
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
  const e = await M.bestand.bestandSchreiben(store, RAUM, { version: 5, mandanten: [{ id: "mc", name: "Haus Cora",
    einheiten: [{ id: "e1", name: "WB 1" }], personen: ["pa", "pb", "pc", "pd"].map(person) }] }, { durch: "Pruefung" });
  expect(e.ok, JSON.stringify(e)).toBe(true);
  const pw = await M.passwoerter.passwortAblegen(PASSWORT);
  for (const [name, pid] of [["A1", "pa"], ["A2", "pb"]]) {
    const email = `be3-${name.toLowerCase()}-${randomBytes(4).toString("hex")}@example.org`;
    const a = await M.accounts.accountAnlegen(store, { email });
    expect(a.ok, JSON.stringify(a)).toBe(true);
    await M.accounts.emailBestaetigen(store, a.account.id);
    expect((await M.accounts.passwortSetzen(store, a.account.id, pw)).ok).toBe(true);
    const m = await M.accounts.mitgliedschaftAnlegen(store, { accountId: a.account.id, raum: RAUM, betrieb: 0, mandantId: "mc",
      person: pid, rolle: "mitarbeiter", status: "aktiv" });
    expect(m.ok, JSON.stringify(m)).toBe(true);
    K[name] = { id: a.account.id, email };
  }
  const ALPHABET = "ACDEFGHJKLMNPQRTUVWXY34679";
  for (const [name, pid] of [["C1", "pc"], ["C2", "pd"]]) {
    const code = [0, 1, 2].map(() => Array.from(randomBytes(4)).map((b) => ALPHABET[b % ALPHABET.length]).join("")).join("-");
    const konto = { name: "Haus Cora", bestand: RAUM, rolle: "mitarbeiter", person: pid, betrieb: 0, mandantId: "mc", demo: false,
      gruppe: null, hinweis: null, angelegt: new Date().toISOString() };
    const schluessel = M.codes.ablageSchluessel(code);
    await M.konten.kontoSchreiben(store, schluessel, konto);
    C[name] = { code, schluessel, konto };
  }
  /* Erster Start: beide Bücher entstehen (leer), Anker in der Ablage. */
  const s = await starten();
  try {
    expect(await codeAnmelden(s, "C1")).toBe(200);
    expect(await kontoAnmelden(s, "A1")).toBe(200);
  } finally { await s.stoppen(); }
  await buecherNach(ALT);
  const r = werkzeug(["sichern", "--quelle", DATEN, "--ziel", SICH, "--ruhe", "0"]);
  expect(r.code, r.aus).toBe(0);
  S0 = /Sicherung vollständig: (.+)/.exec(r.aus)[1].trim();
  /* Konfiguration des Jobs: nur Platzhalterwerte, alles im Temp-Verzeichnis. */
  const envDatei = path.join(T, "dienst.env");
  await writeFile(envDatei, `CENTRIC_PFEFFER="${PFEFFER}"\n`, { mode: 0o600 });
  const pwDatei = path.join(T, "restic-pw");
  await writeFile(pwDatei, `${RESTIC_PW}\n`, { mode: 0o600 });
  await writeFile(path.join(T, "widerrufbuch.env"), [
    `CENTRIC_PROD_IMAGE=ghcr.io/beispiel/centric@sha256:${"0".repeat(64)}`,
    `CENTRIC_DATEN_PFAD=${posix(DATEN)}`, `CENTRIC_ZUSTAND_PFAD=${posix(ZUSTAND)}`, `CENTRIC_ENV_DATEI=${posix(envDatei)}`,
    `RESTIC_REPOSITORY=${posix(REPO)}`, `RESTIC_PASSWORD_FILE=${posix(pwDatei)}`, `STATUS_VERZEICHNIS=${posix(STATUSV)}`,
    "ALARM_PING_URL=", "ZEITGRENZE_RESTIC=120", "ZEITGRENZE_CONTAINER=120", ""].join("\n"), { mode: 0o600 });
  for (const d of [envDatei, pwDatei, path.join(T, "widerrufbuch.env")]) await chmod(d, 0o600);
  /* W63: Konfiguration der Ablage daneben (anderes Repository, anderes Passwort) — Job und Probe prüfen die Trennung und
     tragen „getrennt: repo+passwort“ in den Status (Z10-Nachweis, Entscheidung 04.12. 09:00 Nr. 3). */
  await ablageKonfig();
  await writeFile(path.join(STUB, "restic"), STUB_RESTIC, { mode: 0o755 });
  await writeFile(path.join(STUB, "docker"), STUB_DOCKER, { mode: 0o755 });
  if (WIN || spawnSync("bash", ["-c", "command -v flock"]).status !== 0) await writeFile(path.join(STUB, "flock"), STUB_FLOCK, { mode: 0o755 });
  if (WIN) await writeFile(path.join(STUB, "stat"), STUB_STAT, { mode: 0o755 });
}, LIMIT);

afterAll(async () => {
  if (T) await rm(T, { recursive: true, force: true });
});

describe.skipIf(!BASH)("BE-3: eigener Sicherungsjob (Stub-restic, lokales Repository)", () => {
  it("erster Lauf: beide Bücher gesichert, Nachweis (check, Liste, Rückholung, Siegel), Status ohne Geheimnisse", async () => {
    const r = job();
    expect(r.code, r.aus).toBe(0);
    const st = await statusLesen();
    expect(st).toMatchObject({ art: "widerrufbuch", ergebnis: "ok", schritt: "fertig", code: 0, host: "centric", snapshots: 1,
      buecher: 2, fehlend: 0, nachweis: "check+liste+rueckholung+siegel" });
    expect(st.letzte_erfolgreiche).toBe(st.zeit);
    expect(await snapshots()).toHaveLength(1);
    const log = await stubLog();
    for (const befehl of ["restic cat --retry-lock 5m config", "restic backup", "--tag widerrufbuch", "restic forget", "--keep-last 200",
      "--keep-daily 90", "restic check", "restic restore"]) expect(log, befehl).toContain(befehl);
    expect(log).toMatch(/docker run .*--network none .*--read-only/);
    /* Die beiden Kernbücher (plus optional vorhandene widerrufstand-hoechststand.json) — nie die Schlüsselepoche. */
    const im = spawnSync(process.execPath, ["-e", `const f=require("fs"),p=require("path");const a=[];(function w(d){for(const e of f.readdirSync(d,{withFileTypes:true}))e.isDirectory()?w(p.join(d,e.name)):a.push(e.name)})(process.argv[1]);console.log(a.sort().join(","))`,
      path.join(REPO, "snapshots")], { encoding: "utf8" }).stdout.trim();
    const dateienImSnapshot = im.split(",").filter(Boolean);
    expect(dateienImSnapshot.filter((n) => n !== "widerrufstand-hoechststand.json").join(",")).toBe("konto-widerrufe.json,zugang-widerrufe.json");
    expect(dateienImSnapshot).not.toContain("schluessel-epoche.json");
    const logs = await Promise.all((await readdir(path.join(STATUSV, "log"))).map((n) => readFile(path.join(STATUSV, "log", n), "utf8")));
    expect(logs.join("\n")).toMatch(/Nachweis: restic check bestanden/);
    const alles = `${JSON.stringify(st)}\n${r.aus}\n${logs.join("\n")}`;
    for (const geheim of [PFEFFER, RESTIC_PW]) expect(alles).not.toContain(geheim);
  }, LIMIT);

  it("Widerruf (Code und Konto) nach der Sicherung: zweiter Lauf sichert den neuen Stand", async () => {
    await codeWiderrufen("C1");
    vergessen();
    const sp = await M.accounts.accountSperren(centric(), K.A1.id);
    expect(sp.ok && sp.kontobuch.geschrieben, JSON.stringify(sp)).toBe(true);
    vergessen();
    const r = job();
    expect(r.code, r.aus).toBe(0);
    const st = await statusLesen();
    expect(st).toMatchObject({ ergebnis: "ok", snapshots: 2, fehlend: 0 });
    expect(st.eintraege_codes).toBeGreaterThanOrEqual(1);
    expect(st.eintraege_konten).toBeGreaterThanOrEqual(1);
  }, LIMIT);

  it("Probe (monatlich): check --read-data, Rückholung beider Stände, Prüfsummen, laufendes Buch vollständig, Rollback-Gegenprobe erkannt", async () => {
    const vorher = await snapshots();
    const imRepo = (await stubLog()).split("\n").filter((z) => /^restic (backup|forget) /.test(z)).length;
    const r = probe();
    expect(r.code, r.aus).toBe(0);
    const st = JSON.parse(await readFile(PROBE_STATUS(), "utf8"));
    expect(st).toMatchObject({ art: "widerrufbuch-probe", ergebnis: "ok", schritt: "fertig", code: 0, snapshots: 2,
      neuester: vorher.at(-1), vergleich: vorher[0], live_fehlend: 0, gegenprobe: "erkannt" });
    expect(st.gegenprobe_fehlend, "Gegenprobe: neuere Widerrufe fehlen im älteren Stand").toBeGreaterThanOrEqual(2);
    /* Prüfsummen des neuesten Stands = sha256 der Stufe des letzten Jobs (bytegleich). */
    for (const b of ["zugang-widerrufe.json", "konto-widerrufe.json"]) {
      const soll = createHash("sha256").update(await readFile(path.join(STATUSV, "widerrufbuch", "stufe", b))).digest("hex");
      expect(st.pruefsummen, b).toContain(`${b}=${soll}`);
    }
    expect(r.aus).toMatch(/bytegleich mit der Stufe des letzten erfolgreichen Jobs/);
    const log = await stubLog();
    expect(log).toContain("restic check --retry-lock 5m --read-data\n");
    /* Nur lesend: kein backup, kein forget, kein neuer Snapshot; Arbeitsordner aufgeräumt; keine Geheimnisse. */
    expect(log.split("\n").filter((z) => /^restic (backup|forget) /.test(z)).length).toBe(imRepo);
    expect(await snapshots()).toEqual(vorher);
    expect((await readdir(STATUSV)).filter((n) => n.startsWith("widerrufbuch-probe-") && !n.endsWith(".json"))).toEqual([]);
    for (const geheim of [PFEFFER, RESTIC_PW]) expect(`${JSON.stringify(st)}\n${r.aus}`).not.toContain(geheim);
    /* Vergleich mit sich selbst: Gegenprobe nicht möglich, aber kein Fehler; unbekannte ID → Fehler. */
    const selbst = probe(["--alt", vorher.at(-1).slice(0, 8)]);
    expect(selbst.code, selbst.aus).toBe(0);
    expect(JSON.parse(await readFile(PROBE_STATUS(), "utf8")).gegenprobe).toBe("nicht-moeglich");
    expect(probe(["--alt", "deadbeef"]).code).toBe(1);
    expect(probe(["--alt", "kein-hex"]).code).toBe(78);
    /* Wie der Job: restic < 0.16.0 → 78 (kein --retry-lock); restic scheitert → 4. */
    expect(probe([], { STUB_RESTIC_VERSION: "0.15.2" }).code).toBe(78);
    const rf = probe([], { STUB_RESTIC_FEHLER: "check", STUB_RESTIC_FEHLERCODE: "3" });
    expect(rf.code, rf.aus).toBe(4);
    expect(JSON.parse(await readFile(PROBE_STATUS(), "utf8"))).toMatchObject({ ergebnis: "fehler", schritt: "restic-check", code: 4 });
    /* Fehlende oder geleerte Job-Stufe darf nie still als „bytegleich“ durchgehen (fail-closed). */
    const stufeVerz = path.join(STATUSV, "widerrufbuch", "stufe");
    const stufeBak = path.join(STATUSV, "widerrufbuch", "stufe.bak");
    await rename(stufeVerz, stufeBak);
    try {
      await mkdir(stufeVerz, { recursive: true, mode: 0o700 });
      const rLeer = probe();
      expect(rLeer.code, rLeer.aus).toBe(1);
      expect(rLeer.aus).toMatch(/zugang-widerrufe\.json liegt im neuesten Snapshot, fehlt aber in der Stufe des letzten Jobs/);
      expect(rLeer.aus).not.toMatch(/bytegleich mit der Stufe/);
      /* Nur ein Buch in der Stufe, obwohl der Snapshot mehrere trägt → ebenfalls Exit 1. */
      await copyFile(path.join(stufeBak, "zugang-widerrufe.json"), path.join(stufeVerz, "zugang-widerrufe.json"));
      const rTeil = probe();
      expect(rTeil.code, rTeil.aus).toBe(1);
      expect(rTeil.aus).toMatch(/konto-widerrufe\.json liegt im neuesten Snapshot, fehlt aber in der Stufe des letzten Jobs/);
      expect(rTeil.aus).not.toMatch(/bytegleich mit der Stufe/);
    } finally {
      await rm(stufeVerz, { recursive: true, force: true });
      await rename(stufeBak, stufeVerz);
    }
  }, LIMIT);

  it("W51 (Z10-Nachweis): Job und Probe tragen dasselbe Repository (Prüfsumme, nicht der Wert); zusammen stimmig", async () => {
    /* Nur lesend: kein neuer Job-Lauf (die folgenden Prüfungen zählen Snapshots); Status des letzten Jobs ist ok. */
    const p = probe();
    expect(p.code, p.aus).toBe(0);
    const st = await statusLesen();
    const pr = JSON.parse(await readFile(PROBE_STATUS(), "utf8"));
    const repo = (await readFile(path.join(T, "widerrufbuch.env"), "utf8")).match(/^RESTIC_REPOSITORY=(.*)$/m)?.[1];
    expect(repo).toBeTruthy();
    const soll = createHash("sha256").update(String(repo)).digest("hex").slice(0, 16);
    expect(st.repo).toBe(soll);
    expect(pr.repo).toBe(soll);
    expect(`${JSON.stringify(st)}${JSON.stringify(pr)}`).not.toContain(String(repo));
    const { nachweisLage } = await import(pathToFileURL(path.join(WURZEL, "server", "lib", "widerrufbuchsicherung.mjs")).href);
    expect(st.ergebnis, JSON.stringify(st)).toBe("ok");
    /* W63: Trennung von der Ablage in beiden Status, ganzes Repository gelesen in der Probe. */
    expect([st.getrennt, pr.getrennt, pr.check]).toEqual(["repo+passwort", "repo+passwort", "read-data"]);
    expect(nachweisLage(st, pr, { jetzt: Date.now() }), JSON.stringify({ st, pr })).toEqual({ ok: true });
  }, LIMIT);

  it("Probe wählt neuesten/ältesten nach Feld „time“, nie nach Ausgabereihenfolge (3 Snapshots, Zeitzonen); Unklares → Code 1", async () => {
    const [s1, s2] = await snapshots();
    const R3 = path.join(T, "repo-zeit"); const ST3 = path.join(T, "status-zeit");
    await mkdir(path.join(R3, "snapshots"), { recursive: true }); await mkdir(path.join(R3, "hosts")); await mkdir(path.join(R3, "times"));
    await mkdir(ST3, { recursive: true });
    await copyFile(path.join(REPO, "config"), path.join(R3, "config"));
    /* Namen absichtlich gegen die Zeit sortiert (ls: neu, mitte, alt); Zeiten mit wechselnden Zeitzonen
       (Umstellungsnacht): lexikalisch wäre „mitte“ der neueste, tatsächlich ist es „neu“. */
    const S = { neu: "1".repeat(64), mitte: "7".repeat(64), alt: "c".repeat(64) };
    const ZEIT = { alt: "2026-03-29T00:30:00+01:00", mitte: "2026-03-29T03:10:00+02:00", neu: "2026-03-29T02:20:00Z" };
    for (const [k, quelle] of [["neu", s2], ["mitte", s2], ["alt", s1]]) {
      await cp(path.join(REPO, "snapshots", quelle), path.join(R3, "snapshots", S[k]), { recursive: true });
      await writeFile(path.join(R3, "hosts", S[k]), "centric");
      await writeFile(path.join(R3, "times", S[k]), ZEIT[k]);
    }
    const konf = await konfigAbleiten("wb-zeit.env", { RESTIC_REPOSITORY: posix(R3), STATUS_VERZEICHNIS: posix(ST3) });
    const lesen = async () => JSON.parse(await readFile(path.join(ST3, "widerrufbuch-probe-status.json"), "utf8"));
    for (const ordnung of ["", "umgekehrt"]) {
      const r = probe([], { KONFIG: konf, STUB_RESTIC_ORDNUNG: ordnung });
      expect(r.code, `${ordnung}\n${r.aus}`).toBe(0);
      expect(await lesen(), ordnung).toMatchObject({ ergebnis: "ok", snapshots: 3, neuester: S.neu, vergleich: S.alt, gegenprobe: "erkannt" });
    }
    /* --alt auf einen Stand mit gleichem Inhalt wie der neueste: kein Fehler, nur nicht aussagekräftig. */
    const m = probe(["--alt", S.mitte.slice(0, 8)], { KONFIG: konf });
    expect(m.code, m.aus).toBe(0);
    expect(await lesen()).toMatchObject({ neuester: S.neu, vergleich: S.mitte, gegenprobe: "nicht-aussagekraeftig" });
    /* Gleiche Zeit für zwei Stände an der Spitze: neuester nicht eindeutig → 1. */
    await writeFile(path.join(R3, "times", S.mitte), "2026-03-29T04:20:00+02:00");
    const g = probe([], { KONFIG: konf });
    expect(g.code, g.aus).toBe(1);
    expect(g.aus).toMatch(/Neuester Snapshot nicht eindeutig/);
    await writeFile(path.join(R3, "times", S.mitte), ZEIT.mitte);
    /* Unlesbare Zeit → 1. */
    await writeFile(path.join(R3, "times", S.alt), "kein-datum");
    expect(probe([], { KONFIG: konf }).code).toBe(1);
    await writeFile(path.join(R3, "times", S.alt), ZEIT.alt);
    /* Letzter Job meldet ok, aber mit einem anderen Snapshot als dem neuesten → 1 (nicht still übergangen). */
    await copyFile(STATUS(), path.join(ST3, "widerrufbuch-status.json"));
    expect((await statusLesen()).ergebnis).toBe("ok");
    const j = probe([], { KONFIG: konf });
    expect(j.code, j.aus).toBe(1);
    expect(j.aus).toMatch(/Letzter Job meldet ok mit Snapshot/);
  }, LIMIT);

  it("Probe: Codes von Werkzeug/Container (4, 75, 78, 124, 125, 126) werden auf 1 abgebildet", async () => {
    for (const c of ["4", "75", "78", "124", "125", "126"]) {
      const r = probe([], { STUB_DOCKER_CODE: c });
      expect(r.code, `${c}\n${r.aus}`).toBe(1);
      /* Die ausdrückliche Abbildung greift (nicht ein früherer Abbruch). */
      expect(r.aus, c).toContain(`Prüfung laufendes Buch gegen neuesten Snapshot gescheitert (Code ${c})`);
      expect(JSON.parse(await readFile(PROBE_STATUS(), "utf8")), c).toMatchObject({ ergebnis: "fehler", schritt: "live-vergleich", code: 1 });
    }
  }, LIMIT);

  it("älterer, gültig gesiegelter Stand über Ablage UND Zustand: Server merkt nichts (rot), der Job erkennt es und sichert NICHT", async () => {
    const r = werkzeug(["wiederherstellen", "--sicherung", S0, "--ziel", DATEN, "--ersetzen", "--ohne-serverpruefung"]);
    expect(r.code, r.aus).toBe(0);
    await buecherNach(ZUSTAND, ALT);
    /* Rot (Restrisiko R-1 ohne BE-3): Siegel und Kennung passen — der widerrufene Code und das gesperrte Konto gelten. */
    let s = await starten();
    try {
      expect(await codeAnmelden(s, "C1"), "C1 lebt wieder auf (ohne BE-3 unbemerkt)").toBe(200);
      expect(await kontoAnmelden(s, "A1"), "A1 lebt wieder auf").toBe(200);
    } finally { await s.stoppen(); }
    const vorher = (await stubLog()).split("restic backup").length;
    const j = job();
    expect(j.code, j.aus).toBe(3);
    expect(j.aus).toMatch(/RÜCKSPRUNG ERKANNT/);
    const st = await statusLesen();
    expect(st.ergebnis).toBe("ruecksprung");
    expect(st.schritt).toBe("pruefen");
    expect(st.fehlend).toBeGreaterThanOrEqual(2);
    expect(st.letzte_erfolgreiche, "letzte erfolgreiche Sicherung bleibt stehen").toMatch(/^\d{4}-/);
    expect(await snapshots(), "kein neuer Snapshot").toHaveLength(2);
    expect((await stubLog()).split("restic backup").length).toBe(vorher);
    /* /gesund warnt; P0 (Betreiberentscheidung 3, 15.12.2026): Codes und Konten bleiben NICHT offen (503, auch nach
       Neustart), bis vereinigt und mit `widerrufstand-freigeben` freigegeben ist (nächster Fall). Nichts wird widerrufen. */
    s = await starten({ env: { CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: PUBLIZIERT() } });
    try {
      const g = await gesundDetail(s);
      expect(g.pruefungen.widerrufbuchsicherung.stufe).toBe("warnung");
      expect(g.pruefungen.widerrufbuchsicherung.text).toMatch(/widerrufbuch-vereinen/);
      expect(await codeAnmelden(s, "C2"), "Anmeldungen gesperrt (vorübergehend)").toBe(503);
      expect(await kontoAnmelden(s, "A2")).toBe(503);
      expect(s.log()).toMatch(/ALARM Widerrufstand: .*Quelle letzte-kopie/);
    } finally { await s.stoppen(); }
  }, LIMIT);

  it("Probe bei zurückgerolltem laufendem Buch: Code 3, Status „ruecksprung“, Zustandsverzeichnis unberührt", async () => {
    const vorher = await Promise.all(["zugang-widerrufe.json", "konto-widerrufe.json"].map((n) => readFile(path.join(ZUSTAND, n))));
    const r = probe();
    expect(r.code, r.aus).toBe(3);
    expect(r.aus).toMatch(/RÜCKSPRUNG ERKANNT/);
    const st = JSON.parse(await readFile(PROBE_STATUS(), "utf8"));
    expect(st).toMatchObject({ ergebnis: "ruecksprung", schritt: "live-vergleich", code: 3 });
    expect(st.live_fehlend).toBeGreaterThanOrEqual(2);
    const nachher = await Promise.all(["zugang-widerrufe.json", "konto-widerrufe.json"].map((n) => readFile(path.join(ZUSTAND, n))));
    expect(nachher.map(String)).toEqual(vorher.map(String));
  }, LIMIT);

  it("widerrufbuch-vereinen mit der letzten Sicherung: alle neueren Widerrufe zurück, neu gesiegelt, Eingaben aufgehoben, idempotent", async () => {
    const kopie = path.join(REPO, "snapshots", (await snapshots()).at(-1));
    const vorherSicherungen = await sicherungsOrdner();
    const r = vereinen([kopie]);
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toMatch(/zugang-widerrufe\.json: 1 Kopie\(n\), [1-9]\d* neu/);
    expect(r.aus).toMatch(/konto-widerrufe\.json: 1 Kopie\(n\), [1-9]\d* neu/);
    vergessen();
    const b = await buecherLesen();
    expect(Object.keys(b.codes.eintraege)).toContain(C.C1.schluessel);
    expect(Object.keys(b.konten.konten)).toContain(M.kb.kontoKennung(K.A1.id));
    const alt = await buecherLesen(ALT);
    for (const art of ["codes", "konten"]) expect(M.ws.fehlendeEintraege(b[art], alt[art], art), `${art}: nichts verloren`).toBe(0);
    const neu = (await sicherungsOrdner()).filter((d) => !vorherSicherungen.includes(d));
    expect(neu).toHaveLength(1);
    expect((await readdir(path.join(ZUSTAND, "vereinen-sicherung", neu[0]))).sort())
      .toEqual(["aktuell-konto-widerrufe.json", "aktuell-zugang-widerrufe.json", "kopie-1-konto-widerrufe.json", "kopie-1-zugang-widerrufe.json"]);
    /* Idempotent: zweiter Lauf schreibt nichts. */
    const vorher = { codes: await roh("codes"), konten: await roh("konten") };
    const z = vereinen([kopie]);
    expect(z.code, z.aus).toBe(0);
    expect(z.aus).toMatch(/Nichts geschrieben/);
    expect((await roh("codes")).equals(vorher.codes)).toBe(true);
    expect((await roh("konten")).equals(vorher.konten)).toBe(true);
    expect(await sicherungsOrdner()).toHaveLength(vorherSicherungen.length + 1);
    /* P0: Die Sperre nach dem erkannten Rücksprung hebt nur die Freigabe auf — sie prüft, dass die Kopie ganz enthalten ist. */
    const f = werkzeug(["widerrufstand-freigeben", "--zustand", ZUSTAND, "--daten", DATEN, "--aktenzeichen", "PRUEF-BE3-P0R",
      "--kopie", kopie, "--ohne-serverpruefung"]);
    expect(f.code, f.aus).toBe(0);
    /* Der Server zieht die Ablage nach: C1 und A1 bleiben widerrufen, die übrigen unberührt. */
    const s = await starten();
    try {
      expect(await codeAnmelden(s, "C1"), "C1 nach Vereinigung").not.toBe(200);
      expect(await kontoAnmelden(s, "A1"), "A1 nach Vereinigung").toBe(401);
      expect(await codeAnmelden(s, "C2")).toBe(200);
      expect(await kontoAnmelden(s, "A2")).toBe(200);
    } finally { await s.stoppen(); }
    /* Der Job sichert wieder. */
    const j = job();
    expect(j.code, j.aus).toBe(0);
    expect((await statusLesen()).snapshots).toBe(3);
  }, LIMIT);

  it("restic scheitert: Status „fehler“, /gesund warnt (öffentlich 200), Anmeldungen NICHT gesperrt", async () => {
    const zuvor = await statusLesen();
    const j = job({ STUB_RESTIC_FEHLER: "backup" });
    expect(j.code, j.aus).not.toBe(0);
    const st = await statusLesen();
    expect(st).toMatchObject({ ergebnis: "fehler", schritt: "restic-backup" });
    expect(st.letzte_erfolgreiche, "letzte erfolgreiche bleibt").toBe(zuvor.letzte_erfolgreiche);
    const s = await starten({ env: { CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: PUBLIZIERT() } });
    try {
      const g = await gesundDetail(s);
      expect(g.pruefungen.widerrufbuchsicherung).toMatchObject({ stufe: "warnung", ergebnis: "fehler" });
      expect(g.pruefungen.widerrufbuchsicherung.text).toMatch(/Schritt restic-backup/);
      expect(g.pruefungen.widerrufbuch.stufe).toBe("ok");
      expect(g.pruefungen.kontowiderrufbuch.stufe).toBe("ok");
      const oeff = await fetch(`${s.basis}/gesund`, { headers: { "x-forwarded-for": ip() } });
      expect(oeff.status).toBe(200);
      expect(await oeff.json()).toEqual({ status: "warnung" });
      expect(await codeAnmelden(s, "C2")).toBe(200);
      expect(await kontoAnmelden(s, "A2")).toBe(200);
      expect(await codeAnmelden(s, "C1")).not.toBe(200);
    } finally { await s.stoppen(); }
    /* Wieder in Ordnung: der nächste Lauf gelingt. */
    expect(job().code).toBe(0);
  }, LIMIT);

  it("--retry-lock 5m an jedem sperrenden restic-Aufruf; restic < 0.16.0 oder unklare Version → Code 78, nichts gesichert", async () => {
    const zeilen = (await stubLog()).split("\n").filter((z) => /^restic (snapshots|restore|backup|forget|check|cat) /.test(z));
    for (const befehl of ["snapshots", "restore", "backup", "forget", "check", "cat"])
      expect(zeilen.some((z) => z.startsWith(`restic ${befehl} `)), befehl).toBe(true);
    for (const z of zeilen) expect(z, z).toContain("--retry-lock 5m");
    expect(await stubLog()).toContain("restic version");
    for (const version of ["0.15.2", "0.9.6", "kaputt"]) {
      const vorher = await snapshots();
      const j = job({ STUB_RESTIC_VERSION: version });
      expect(j.code, j.aus).toBe(78);
      expect(j.aus).toMatch(/verlangt ist restic >= 0\.16\.0/);
      expect(await statusLesen()).toMatchObject({ ergebnis: "fehler", schritt: "restic-version", code: 78 });
      expect(await snapshots(), "nichts gesichert").toEqual(vorher);
    }
    for (const version of ["0.16.0", "1.0.0"]) expect(job({ STUB_RESTIC_VERSION: version }).code, version).toBe(0);
  }, LIMIT);

  it("restic endet selbst mit 3 („Snapshot unvollständig“): Job endet mit 4 (restic), nicht mit 3 (Rücksprung)", async () => {
    for (const befehl of ["backup", "forget", "check"]) {
      const j = job({ STUB_RESTIC_FEHLER: befehl, STUB_RESTIC_FEHLERCODE: "3" });
      expect(j.code, j.aus).toBe(4);
      expect(j.aus).toMatch(new RegExp(`restic ${befehl} gescheitert \\(restic-Code 3\\)`));
      expect(j.aus).not.toMatch(/RÜCKSPRUNG ERKANNT/);
      const st = await statusLesen();
      expect(st).toMatchObject({ ergebnis: "fehler", schritt: `restic-${befehl}`, code: 4 });
      expect(M.ws.sicherungLage(st, { jetzt: Date.now() }).text).toMatch(/Code 4 \(restic gescheitert\)/);
    }
    expect(job().code).toBe(0);
  }, LIMIT);

  it("Pflicht eigenes Repository: dasselbe wie in der Konfiguration der Ablage (env daneben) → Code 78, nichts gesichert", async () => {
    const ablage = path.join(T, "env");
    try {
      for (const form of [posix(REPO), `"${posix(REPO)}/"`, `local:${posix(REPO)}`]) {
        await writeFile(ablage, `# Platzhalter-Konfiguration der Ablage (nur Prüfung)\nRESTIC_REPOSITORY=${form}\n`);
        const vorher = await snapshots();
        const aufrufe = (await stubLog()).split("\nrestic ").length;
        const j = job();
        expect(j.code, `${form}\n${j.aus}`).toBe(78);
        expect(j.aus).toMatch(/dasselbe Repository wie die Sicherung der Ablage/);
        expect(j.aus, "Repository-Angabe nicht im Log").not.toContain(posix(REPO));
        expect(await statusLesen()).toMatchObject({ ergebnis: "fehler", schritt: "konfiguration", code: 78 });
        expect(await snapshots()).toEqual(vorher);
        expect((await stubLog()).split("\nrestic ").length, "kein restic-Aufruf").toBe(aufrufe);
      }
      await writeFile(ablage, `RESTIC_REPOSITORY=${posix(path.join(T, "anderes-repo"))}\n`);
      const j = job();
      expect(j.code, j.aus).toBe(0);
      expect(j.aus).toMatch(/Eigenes Repository: verschieden/);
    } finally { await ablageKonfig(); }
  }, LIMIT);

  it("RESTIC_HOST geändert: kein stiller erster Lauf — Code 5 „vergleich-fehlt“, nichts gesichert; nur mit --erster-lauf", async () => {
    const neu = await konfigAbleiten("wb-neuhost.env", { RESTIC_HOST: "centric-neu" });
    const vorher = await snapshots();
    let j = job({ KONFIG: neu });
    expect(j.code, j.aus).toBe(5);
    expect(j.aus).toMatch(/kein Snapshot für Host-Kennung 'centric-neu'/);
    expect(j.aus).toMatch(/--erster-lauf/);
    let st = await statusLesen();
    expect(st).toMatchObject({ ergebnis: "vergleich-fehlt", schritt: "vergleichsstand", code: 5 });
    expect(st.letzte_erfolgreiche, "früherer Erfolg bleibt vermerkt").toMatch(/^\d{4}-/);
    expect(M.ws.sicherungLage(st, { jetzt: Date.now() })).toMatchObject({ stufe: "warnung" });
    expect(M.ws.sicherungLage(st, { jetzt: Date.now() }).text).toMatch(/kein Vergleichsstand für diese Host-Kennung/);
    expect(await snapshots()).toEqual(vorher);
    /* Auch ohne Statusdatei: Snapshots unter anderer Host-Kennung (Suche ohne Host-Filter) verhindern den stillen Erstlauf. */
    await rm(STATUS(), { force: true });
    j = job({ KONFIG: neu });
    expect(j.code, j.aus).toBe(5);
    expect(await snapshots()).toEqual(vorher);
    /* Bewusst bestätigt: sichert ohne Vergleichsstand unter der neuen Kennung. */
    j = job({ KONFIG: neu }, { erster: true });
    expect(j.code, j.aus).toBe(0);
    expect(j.aus).toMatch(/--erster-lauf: vom Betreiber bestätigt/);
    st = await statusLesen();
    expect(st).toMatchObject({ ergebnis: "ok", host: "centric-neu", snapshots: 1 });
    expect(await snapshots()).toHaveLength(vorher.length + 1);
    /* Danach vergleicht die neue Kennung normal; die bisherige ebenso. */
    expect(job({ KONFIG: neu }).code).toBe(0);
    expect(job().code).toBe(0);
    expect(await statusLesen()).toMatchObject({ ergebnis: "ok", host: "centric" });
  }, LIMIT);

  it("Auflage 1: nur die Generation einer Konto-Mitgliedschaft zurückgesetzt (Eintrag da, Generation kleiner): Job erkennt Rücksprung, sichert NICHT", async () => {
    let sich;
    try {
      const kennung = M.kb.mitgliedKennung(K.A1.id, RAUM, PFEFFER);
      let b = await M.kb.kontobuchLesen(ZUSTAND, { pfeffer: PFEFFER });
      expect(M.kb.mitgliederEintragen(b, [{ kennung, generation: 3 }], "t")).toBe(1);
      await M.kb.kontobuchSchreiben(ZUSTAND, b, { pfeffer: PFEFFER });
      let j = job();
      expect(j.code, j.aus).toBe(0);
      sich = await roh("konten"); /* der gesicherte Stand (Generation 3) — Rückweg, damit spätere Läufe stimmig bleiben */
      const vorher = await snapshots();
      /* Gültig gesiegelt, gleiche Herkunft, gleiche Einträge — nur die Mindestgeneration ist kleiner. */
      b = await M.kb.kontobuchLesen(ZUSTAND, { pfeffer: PFEFFER });
      b.mitglieder[kennung].generation = 2;
      await M.kb.kontobuchSchreiben(ZUSTAND, b, { pfeffer: PFEFFER });
      j = job();
      expect(j.code, j.aus).toBe(3);
      expect(j.aus).toMatch(/RÜCKSPRUNG ERKANNT/);
      expect(await statusLesen()).toMatchObject({ ergebnis: "ruecksprung", fehlend: 1 });
      expect(await snapshots(), "kein neuer Snapshot").toEqual(vorher);
    } finally {
      if (sich) await writeFile(buchDatei("konten"), sich);
      vergessen();
    }
    expect(job().code).toBe(0);
  }, LIMIT);

  it("Auflage 2: beschädigtes Buch im Zustand — Werkzeug-Code 2 wird vom Job NICHT hingenommen (Exit 2, nichts gesichert)", async () => {
    const sich = await roh("konten");
    try {
      await writeFile(buchDatei("konten"), sich.toString("utf8").slice(0, Math.floor(sich.length / 2)));
      const vorher = await snapshots();
      const backups = (await stubLog()).split("restic backup").length;
      const j = job();
      expect(j.code, j.aus).toBe(2);
      expect(j.aus).toMatch(/Prüfung der Widerrufbücher gescheitert \(Code 2\)/);
      expect(await statusLesen()).toMatchObject({ ergebnis: "fehler", schritt: "pruefen", code: 2 });
      expect(await snapshots(), "kein neuer Snapshot").toEqual(vorher);
      expect((await stubLog()).split("restic backup").length, "kein restic backup").toBe(backups);
    } finally {
      await writeFile(buchDatei("konten"), sich);
      vergessen();
    }
    expect(job().code).toBe(0);
  }, LIMIT);

  /* ------------------------------------------------------------------------------------------------
     Statusbereitstellung (18.12.2026): der Container hängt nur data und zustand ein (Härtung). Der Job legt deshalb eine
     minimale, gesiegelte Projektion seines Status samt beglaubigter Kopien der Bücher in <Zustand>/sicherung-status/ ab.
     ------------------------------------------------------------------------------------------------ */
  const VERZ = () => path.join(ZUSTAND, "sicherung-status");
  const BUCHNAMEN = ["zugang-widerrufe.json", "konto-widerrufe.json"];
  const pruefenWerkzeug = (pfeffer = PFEFFER) => werkzeug(["sicherungsstatus-pruefen", "--ziel", VERZ()], { env: { CENTRIC_PFEFFER: pfeffer } });
  const projektion = async (n = "widerrufbuch-status.json") => JSON.parse(await readFile(path.join(VERZ(), n), "utf8"));

  it("Statusbereitstellung: gesiegelte Projektion im Zustandsverzeichnis, nur Mindestfelder, Kopien bytegleich und beglaubigt", async () => {
    const j = job();
    expect(j.code, j.aus).toBe(0);
    expect(j.aus).toMatch(/SICHERUNGSSTATUS veroeffentlicht=widerrufbuch-status\.json kopien=\d lesbar=ja kopienstand=ok/);
    const p = await projektion();
    expect(p).toMatchObject({ projektion: 1, art: "widerrufbuch", ergebnis: "ok", schritt: "fertig", code: 0, fehlend: 0,
      nachweis: "check+liste+rueckholung+siegel", getrennt: "repo+passwort" });
    expect(p.siegel).toMatch(/^[0-9a-f]{64}$/);
    for (const feld of ["host", "bild", "dauer_s", "eintraege_codes", "eintraege_konten"]) expect(p, feld).not.toHaveProperty(feld);
    const roh = await readFile(path.join(VERZ(), "widerrufbuch-status.json"), "utf8");
    expect(roh, "keine Pfade, kein Pfeffer").not.toContain(T);
    expect(roh).not.toContain(PFEFFER);
    for (const b of BUCHNAMEN)
      expect((await readFile(path.join(VERZ(), "widerrufbuch-letzte", b))).equals(await readFile(path.join(STATUSV, "widerrufbuch", "stufe", b))), b).toBe(true);
    const k = await projektion("widerrufbuch-letzte/kopien.json");
    expect(Object.keys(k.kopien)).toEqual(expect.arrayContaining(BUCHNAMEN));
    const r = pruefenWerkzeug();
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toMatch(/SICHERUNGSSTATUS-PRUEFUNG job=ok .* kopien=ok bereit=ja/);
    expect(r.aus).not.toContain(PFEFFER);
    /* Der Dienst in der Auslieferung (NODE_ENV=production) nimmt genau diese Datei an. */
    const s = await starten({ env: { CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: PUBLIZIERT() } });
    try {
      const g = await gesundDetail(s);
      expect(g.pruefungen.widerrufbuchsicherung.stufe, JSON.stringify(g.pruefungen.widerrufbuchsicherung)).toBe("ok");
    } finally { await s.stoppen(); }
  }, LIMIT);

  it("Statusbereitstellung: verändertes, ungesiegeltes oder mit fremdem Pfeffer gesiegeltes Statusfile wird nicht angenommen (Dienst und Werkzeug)", async () => {
    expect(job().code).toBe(0);
    const datei = path.join(VERZ(), "widerrufbuch-status.json");
    const gut = await readFile(datei, "utf8");
    try {
      for (const [fall, inhalt] of [
        ["Zähler verändert", gut.replace(/"snapshots":\d+/, '"snapshots":99')],
        ["Siegel entfernt", JSON.stringify({ ...JSON.parse(gut), siegel: undefined })],
        ["Siegel geraten", JSON.stringify({ ...JSON.parse(gut), siegel: "0".repeat(64) })],
        ["Status der Probe an Stelle des Jobs", JSON.stringify({ ...JSON.parse(gut), art: "widerrufbuch-probe" })],
      ]) {
        await writeFile(datei, inhalt);
        const r = pruefenWerkzeug();
        expect(r.code, `${fall}\n${r.aus}`).toBe(1);
        expect(r.aus, fall).toMatch(/job=nicht-beglaubigt/);
        const s = await starten({ env: { CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: PUBLIZIERT() } });
        try {
          const g = (await gesundDetail(s)).pruefungen.widerrufbuchsicherung;
          expect(g.stufe, fall).toBe("warnung");
          expect(g.text, fall).toMatch(/nicht beglaubigt/);
        } finally { await s.stoppen(); }
      }
      /* Unverändert, aber der Dienst kennt einen anderen Pfeffer (andere Umgebung): ebenfalls nicht beglaubigt. */
      await writeFile(datei, gut);
      expect(pruefenWerkzeug().code).toBe(0);
      const fremd = pruefenWerkzeug(PFEFFER_FREMD);
      expect(fremd.code, fremd.aus).toBe(1);
    } finally { await writeFile(datei, gut); }
    expect(job().code).toBe(0);
  }, LIMIT);

  it("Statusbereitstellung: eine ältere, gültig gesiegelte Kopie an Stelle der neuen verdeckt keinen Rücksprung (Beglaubigung der Kopie)", async () => {
    expect(job().code).toBe(0);
    const ziel = path.join(VERZ(), "widerrufbuch-letzte", "konto-widerrufe.json");
    const gut = await readFile(ziel);
    const alt = await readFile(path.join(ALT, "konto-widerrufe.json"));   // älterer Stand derselben Umgebung, gültiges Siegel
    expect(alt.equals(gut), "der ältere Stand unterscheidet sich").toBe(false);
    try {
      await writeFile(ziel, alt);
      const r = pruefenWerkzeug();
      expect(r.code, r.aus).toBe(1);
      expect(r.aus).toMatch(/kopien=nicht-beglaubigt/);
      const s = await starten({ env: { CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: PUBLIZIERT() } });
      try {
        const g = (await gesundDetail(s)).pruefungen.widerrufbuchsicherung;
        expect(g.stufe).toBe("warnung");
        expect(g.text).toMatch(/Kopie konto-widerrufe\.json weicht von der Beglaubigung ab/);
      } finally { await s.stoppen(); }
      /* Beglaubigung entfernt: ebenfalls nicht beglaubigt (nicht „keine Kopie“). */
      await writeFile(ziel, gut);
      await rm(path.join(VERZ(), "widerrufbuch-letzte", "kopien.json"));
      const ohne = pruefenWerkzeug();
      expect(ohne.code, ohne.aus).toBe(1);
      expect(ohne.aus).toMatch(/kopien=nicht-beglaubigt/);
    } finally { await writeFile(ziel, gut); }
    expect(job().code, "der nächste Lauf stellt alles wieder her").toBe(0);
    expect(pruefenWerkzeug().code).toBe(0);
  }, LIMIT);

  it("Statusbereitstellung: ein gescheiterter Lauf veröffentlicht den Fehlerstatus, die beglaubigten Kopien bleiben", async () => {
    expect(job().code).toBe(0);
    const zuvor = await projektion();
    const j = job({ STUB_RESTIC_FEHLER: "backup" });
    expect(j.code, j.aus).not.toBe(0);
    const p = await projektion();
    expect(p).toMatchObject({ art: "widerrufbuch", ergebnis: "fehler", schritt: "restic-backup" });
    expect(p.letzte_erfolgreiche, "letzte erfolgreiche bleibt").toBe(zuvor.letzte_erfolgreiche);
    expect(pruefenWerkzeug().aus).toMatch(/kopien=ok/);
    /* Nicht „ok“ → der Sicherungsnachweis für den Verlustweg schließt, die Warnung nennt den Schritt. */
    const nachweis = M.ws.nachweisLage(p, await projektion("widerrufbuch-probe-status.json").catch(() => null), { jetzt: Date.now() });
    expect(nachweis).toEqual({ ok: false, grund: "status-nicht-ok" });
    expect(job().code).toBe(0);
  }, LIMIT);

  it("Statusbereitstellung: scheitert die Bereitstellung, scheitert der Lauf (Schritt „veroeffentlichen“) — kein stiller Erfolg", async () => {
    expect(job().code).toBe(0);
    const weg = `${VERZ()}.beiseite`;
    await rm(weg, { recursive: true, force: true });
    await cp(VERZ(), weg, { recursive: true });
    await rm(VERZ(), { recursive: true, force: true });
    await writeFile(VERZ(), "im Weg");
    try {
      const j = job();
      expect(j.code, j.aus).not.toBe(0);
      expect(await statusLesen()).toMatchObject({ ergebnis: "fehler", schritt: "veroeffentlichen" });
    } finally {
      await rm(VERZ(), { recursive: true, force: true });
      await cp(weg, VERZ(), { recursive: true });
      await rm(weg, { recursive: true, force: true });
    }
    expect(job().code).toBe(0);
  }, LIMIT);

  it("Statusbereitstellung: die Probe veröffentlicht ihre Projektion; in der Auslieferung zählt der Nachweis nur mit Siegel", async () => {
    expect(job().code).toBe(0);
    const r = probe();
    expect(r.code, r.aus).toBe(0);
    const p = await projektion("widerrufbuch-probe-status.json");
    expect(p).toMatchObject({ projektion: 1, art: "widerrufbuch-probe", ergebnis: "ok", gegenprobe: expect.any(String), check: "read-data", getrennt: "repo+passwort" });
    for (const feld of ["pruefsummen", "bild", "dauer_s", "vergleich"]) expect(p, feld).not.toHaveProperty(feld);
    expect(pruefenWerkzeug().aus).toMatch(/job=ok probe=ok kopien=ok bereit=ja/);
    const vorher = { NODE_ENV: process.env.NODE_ENV, S: process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS };
    process.env.NODE_ENV = "production";
    try {
      process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS = PUBLIZIERT();
      expect(await M.ws.z10Sicherungsnachweis(), "veröffentlichte Projektion: Nachweis erfüllt").toEqual({ ok: true });
      /* Die Statusdatei des Hosts (ohne Siegel, außerhalb des Zustands) genügt in der Auslieferung nicht mehr. */
      process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS = STATUS();
      expect(await M.ws.z10Sicherungsnachweis()).toEqual({ ok: false, grund: "status-siegel" });
      /* Probe verändert: probe-siegel. */
      process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS = PUBLIZIERT();
      const pd = path.join(VERZ(), "widerrufbuch-probe-status.json");
      const gut = await readFile(pd, "utf8");
      try {
        await writeFile(pd, gut.replace(/"snapshots":\d+/, '"snapshots":7'));
        expect(await M.ws.z10Sicherungsnachweis()).toEqual({ ok: false, grund: "probe-siegel" });
      } finally { await writeFile(pd, gut); }
    } finally {
      process.env.NODE_ENV = vorher.NODE_ENV;
      if (vorher.S === undefined) delete process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS; else process.env.CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS = vorher.S;
    }
  }, LIMIT);

  it("BUG-5: Append-Only-Zusatzbücher (WR-4 & Verlustbuch) werden gesichert und bei Kürzung/Änderung/Löschung als Rücksprung (Code 3) erkannt", async () => {
    const { createHmac } = await import("node:crypto");
    const wr4Key = createHash("sha256").update(`centric-wr4-wiederherstellung-v1:${PFEFFER}`).digest();
    const wr4Sign = (rest) => ({ ...rest, hmac: createHmac("sha256", wr4Key).update(JSON.stringify(rest)).digest("hex") });
    const e1 = wr4Sign({ v: 1, nr: 1, ereignis: "vp-hinterlegt", vor: "" });
    const e2 = wr4Sign({ v: 1, nr: 2, ereignis: "fall-eroeffnet", vor: e1.hmac });
    const wr4Pfad = path.join(ZUSTAND, "betreiber-wiederherstellungen.jsonl");
    const verlustPfad = path.join(ZUSTAND, "verlust-eingeloest.jsonl");
    const wr4Z1 = `${JSON.stringify(e1)}\n`;
    const wr4Z2 = `${JSON.stringify(e2)}\n`;
    const verlustZ1 = '{"v":1,"fall":"F-1","traeger":"t1","ersetzt":"h1"}\n';
    try {
      await writeFile(wr4Pfad, wr4Z1);
      await writeFile(verlustPfad, verlustZ1);
      let j = job();
      expect(j.code, j.aus).toBe(0);
      expect(await readFile(path.join(STATUSV, "widerrufbuch", "stufe", "betreiber-wiederherstellungen.jsonl"), "utf8")).toBe(wr4Z1);
      expect(await readFile(path.join(STATUSV, "widerrufbuch", "stufe", "verlust-eingeloest.jsonl"), "utf8")).toBe(verlustZ1);

      /* Append-only Fortschreibung bleibt erlaubt */
      await writeFile(wr4Pfad, `${wr4Z1}${wr4Z2}`);
      j = job();
      expect(j.code, j.aus).toBe(0);
      expect(probe().code).toBe(0);

      /* Manipulierte/unsignierte angehängte WR-4-Zeile wird vom Container-Prüfschritt blockiert (Code 2) */
      const vorher = await snapshots();
      await writeFile(wr4Pfad, `${wr4Z1}${wr4Z2}{"v":1,"nr":3,"ereignis":"manipuliert"}\n`);
      j = job();
      expect(j.code, j.aus).toBe(2);
      expect(await snapshots()).toEqual(vorher);

      /* Kürzung -> Job UND Probe melden Code 3 (ruecksprung), kein neuer Snapshot */
      await writeFile(wr4Pfad, wr4Z1);
      j = job();
      expect(j.code, j.aus).toBe(3);
      expect(await statusLesen()).toMatchObject({ ergebnis: "ruecksprung" });
      expect(await snapshots()).toEqual(vorher);
      expect(probe().code).toBe(3);

      /* Präfix-Veränderung bei gleicher Länge (gültig neu signiert, aber anderer Präfix) -> Code 2 bzw. Code 3 */
      const e1Neu = wr4Sign({ v: 1, nr: 1, ereignis: "vp-widerrufen", vor: "" });
      const e2Neu = wr4Sign({ v: 1, nr: 2, ereignis: "fall-eroeffnet", vor: e1Neu.hmac });
      await writeFile(wr4Pfad, `${JSON.stringify(e1Neu)}\n${JSON.stringify(e2Neu)}\n`);
      j = job();
      expect(j.code, j.aus).toBe(3);
      expect(await snapshots()).toEqual(vorher);
      expect(probe().code).toBe(3);

      /* Löschung -> Job UND Probe melden Code 3 */
      await writeFile(wr4Pfad, `${wr4Z1}${wr4Z2}`);
      await rm(verlustPfad);
      j = job();
      expect(j.code, j.aus).toBe(3);
      expect(await snapshots()).toEqual(vorher);
      expect(probe().code).toBe(3);
    } finally {
      await rm(wr4Pfad, { force: true });
      await rm(verlustPfad, { force: true });
      vergessen();
    }
  }, LIMIT);

  it("W23-01: JSON-Mengenbuch (lohnfreigabe-widerruf.json) — Fresh-Install, v1→v2, Umsortierung, Rücksprung und Defekt fail-closed", async () => {
    const JS_ZUSTAND = path.join(T, "js-zustand");
    const JS_REPO = path.join(T, "js-repo");
    const JS_STATUS = path.join(T, "js-status");
    const JS_DATEN = path.join(T, "js-daten");
    await mkdir(path.join(JS_REPO, "snapshots"), { recursive: true });
    await mkdir(JS_STATUS, { recursive: true });
    await mkdir(JS_DATEN, { recursive: true });
    await copyFile(path.join(REPO, "config"), path.join(JS_REPO, "config"));
    await buecherNach(JS_ZUSTAND, ALT);
    const konf = await konfigAbleiten("wb-json-set.env", {
      CENTRIC_DATEN_PFAD: posix(JS_DATEN),
      CENTRIC_ZUSTAND_PFAD: posix(JS_ZUSTAND),
      RESTIC_REPOSITORY: posix(JS_REPO),
      STATUS_VERZEICHNIS: posix(JS_STATUS),
    });
    const lfPfad = path.join(JS_ZUSTAND, "lohnfreigabe-widerruf.json");
    const stufeLf = path.join(JS_STATUS, "widerrufbuch", "stufe", "lohnfreigabe-widerruf.json");
    const letzteLf = path.join(JS_STATUS, "widerrufbuch-letzte", "lohnfreigabe-widerruf.json");
    const jsSnaps = async () => (await readdir(path.join(JS_REPO, "snapshots"))).sort();
    const jsStatus = async () => JSON.parse(await readFile(path.join(JS_STATUS, "widerrufbuch-status.json"), "utf8"));
    const gen1 = "g-0123456789abcdef";
    const gen2 = "g-fedcba9876543210";
    const e1 = "a".repeat(64);
    const e2 = "b".repeat(64);
    const e3 = "c".repeat(64);
    const lfImSnap = async (snapId) => {
      const files = [];
      const walk = async (d) => {
        for (const ent of await readdir(d, { withFileTypes: true })) {
          const p = path.join(d, ent.name);
          if (ent.isDirectory()) await walk(p);
          else if (ent.name === "lohnfreigabe-widerruf.json") files.push(p);
        }
      };
      await walk(path.join(JS_REPO, "snapshots", snapId));
      return files;
    };

    /* 1. Frische Installation ohne lohnfreigabe-widerruf.json -> OK */
    let j = job({ KONFIG: konf });
    expect(j.code, j.aus).toBe(0);
    expect(j.aus).toMatch(/Hinweis: JSON-Mengenbuch lohnfreigabe-widerruf\.json fehlt noch/);
    expect(existsSync(stufeLf)).toBe(false);
    expect(existsSync(letzteLf)).toBe(false);
    expect(await jsSnaps()).toHaveLength(1);

    /* 2. Defektes JSON vor dem ersten Backup der Datei -> Exit 2, nichts gesichert */
    const snapsVorDefektErst = await jsSnaps();
    await writeFile(lfPfad, "{defekt");
    j = job({ KONFIG: konf });
    expect(j.code, j.aus).toBe(2);
    expect(await jsStatus()).toMatchObject({ ergebnis: "fehler", schritt: "pruefen", code: 2 });
    expect(await jsSnaps()).toEqual(snapsVorDefektErst);

    /* 3. Erstes Backup mit v1 (ohne generation, mit Eintrag) -> OK, bytegleich in Stufe und widerrufbuch-letzte */
    const v1 = JSON.stringify({ fassung: 1, eintraege: [e1] });
    await writeFile(lfPfad, v1);
    j = job({ KONFIG: konf });
    expect(j.code, j.aus).toBe(0);
    expect(await readFile(stufeLf, "utf8")).toBe(v1);
    expect(await readFile(letzteLf, "utf8")).toBe(v1);
    const snapV1 = (await jsSnaps()).at(-1);
    const lfSnapV1 = await lfImSnap(snapV1);
    expect(lfSnapV1).toHaveLength(1);
    expect(await readFile(lfSnapV1[0], "utf8")).toBe(v1);

    /* 4. v1 -> v2 Upgrade (generation neu, eintraege Superset, umsortierte Schlüssel/Array) -> OK */
    const v2 = JSON.stringify({ eintraege: [e2, e1], generation: gen1, angelegt: "2026-12-31T07:00:00.000Z", fassung: 2 });
    await writeFile(lfPfad, v2);
    j = job({ KONFIG: konf });
    expect(j.code, j.aus).toBe(0);
    expect(await readFile(stufeLf, "utf8")).toBe(v2);
    expect(await readFile(letzteLf, "utf8")).toBe(v2);

    /* 5. v2 Wachstum (gleiche generation, Superset, umsortierte Schlüssel und Array) -> OK, bytegleich */
    const v2Neu = JSON.stringify({ angelegt: "2026-12-31T07:00:00.000Z", fassung: 2, eintraege: [e3, e1, e2], generation: gen1 });
    await writeFile(lfPfad, v2Neu);
    j = job({ KONFIG: konf });
    expect(j.code, j.aus).toBe(0);
    expect(await readFile(stufeLf, "utf8")).toBe(v2Neu);
    expect(await readFile(letzteLf, "utf8")).toBe(v2Neu);
    const snapGut = (await jsSnaps()).at(-1);
    const lfSnapGut = await lfImSnap(snapGut);
    expect(lfSnapGut).toHaveLength(1);
    expect(await readFile(lfSnapGut[0], "utf8")).toBe(v2Neu);
    const snapsFest = await jsSnaps();

    /* 6. Fehlende Datei nach vorheriger Sicherung -> CODE_RUECKSPRUNG (3), nichts gesichert */
    await rm(lfPfad);
    j = job({ KONFIG: konf });
    expect(j.code, j.aus).toBe(3);
    expect(j.aus).toMatch(/RÜCKSPRUNG \(JSON-Mengenbuch\): lohnfreigabe-widerruf\.json fehlt aktuell/);
    expect(await jsStatus()).toMatchObject({ ergebnis: "ruecksprung", code: 3 });
    expect((await jsStatus()).fehlend).toBeGreaterThanOrEqual(1);
    expect(await jsSnaps()).toEqual(snapsFest);

    /* 7. Verlorener Eintrag aus eintraege -> CODE_RUECKSPRUNG (3), nichts gesichert */
    await writeFile(lfPfad, JSON.stringify({ fassung: 2, generation: gen1, angelegt: "2026-12-31T07:00:00.000Z", eintraege: [e3, e1] }));
    j = job({ KONFIG: konf });
    expect(j.code, j.aus).toBe(3);
    expect(j.aus).toMatch(/verliert 1 Eintrag/);
    expect(await jsStatus()).toMatchObject({ ergebnis: "ruecksprung", code: 3 });
    expect(await jsSnaps()).toEqual(snapsFest);

    /* 8. Geänderte generation (und Rückfall auf v1 ohne generation) -> CODE_RUECKSPRUNG (3), nichts gesichert */
    await writeFile(lfPfad, JSON.stringify({ fassung: 2, generation: gen2, angelegt: "2026-12-31T07:00:00.000Z", eintraege: [e1, e2, e3] }));
    j = job({ KONFIG: konf });
    expect(j.code, j.aus).toBe(3);
    expect(j.aus).toMatch(/hat die Generation gewechselt/);
    expect(await jsStatus()).toMatchObject({ ergebnis: "ruecksprung", code: 3 });
    expect(await jsSnaps()).toEqual(snapsFest);

    await writeFile(lfPfad, JSON.stringify({ fassung: 1, eintraege: [e1, e2, e3] }));
    j = job({ KONFIG: konf });
    expect(j.code, j.aus).toBe(3);
    expect(j.aus).toMatch(/hat die Generation gewechselt/);
    expect(await jsSnaps()).toEqual(snapsFest);

    /* 9. Korruptes / schemawidriges JSON nach gültigem Snapshot -> Exit 2 (fail-closed), nie gesichert */
    for (const defekt of [
      "",
      "{kaputt",
      "[]",
      JSON.stringify({ fassung: 2, generation: gen1, eintraege: [123] }),
      JSON.stringify({ fassung: 3, generation: gen1, eintraege: [e1, e2, e3] }),
      JSON.stringify({ fassung: true, eintraege: [e1, e2, e3] }),
      JSON.stringify({ fassung: 2, eintraege: [e1, e2, e3] }),
      JSON.stringify({ fassung: 1, generation: "nicht-gueltig", eintraege: [e1, e2, e3] }),
      '{"fassung":2,"generation":"' + gen1 + '","eintraege":[],"extra":NaN}',
    ]) {
      await writeFile(lfPfad, defekt);
      j = job({ KONFIG: konf });
      expect(j.code, `defekt=${JSON.stringify(defekt)}\n${j.aus}`).toBe(2);
      expect(await jsStatus(), `defekt=${JSON.stringify(defekt)}`).toMatchObject({ ergebnis: "fehler", schritt: "pruefen", code: 2 });
      expect(await jsSnaps(), `defekt=${JSON.stringify(defekt)}`).toEqual(snapsFest);
    }

    /* 10. Gültiges v2 wiederhergestellt -> Job läuft wieder sauber durch */
    await writeFile(lfPfad, v2Neu);
    j = job({ KONFIG: konf });
    expect(j.code, j.aus).toBe(0);
    expect(await readFile(letzteLf, "utf8")).toBe(v2Neu);
  }, LIMIT);
});

describe("BE-3: Vereinigung verweigert, was nicht sicher ist — nichts angefasst", () => {
  /** Eine Kopie in einen eigenen Ordner legen; `aendern` bekommt das geparste Buch bzw. den Text. */
  async function kopie(art, name, aendern) {
    const ordner = path.join(T, "kopien", name);
    await mkdir(ordner, { recursive: true });
    const datei = path.join(ordner, path.basename(buchDatei(art)));
    await writeFile(datei, await aendern((await roh(art)).toString("utf8")));
    return ordner;
  }
  async function verweigert(ordner, muster) {
    const vorher = { codes: await roh("codes"), konten: await roh("konten"), sich: await sicherungsOrdner() };
    const r = vereinen([ordner]);
    expect(r.code, r.aus).toBe(2);
    expect(r.aus).toMatch(muster);
    expect(r.aus).toMatch(/Nichts wurde angefasst/);
    expect((await roh("codes")).equals(vorher.codes), "Buch der Codes unverändert").toBe(true);
    expect((await roh("konten")).equals(vorher.konten), "Konto-Buch unverändert").toBe(true);
    expect(await sicherungsOrdner(), "keine Eingaben abgelegt").toEqual(vorher.sich);
  }

  it("manipulierte Kopie (Eintrag entfernt, Siegel alt) — beider Bücher", async () => {
    await verweigert(await kopie("codes", "manipuliert-codes", (t) => {
      const b = JSON.parse(t); delete b.eintraege[C.C1.schluessel]; return JSON.stringify(b);
    }), /falsches Siegel/);
    await verweigert(await kopie("konten", "manipuliert-konten", (t) => {
      const b = JSON.parse(t); b.konten = {}; return JSON.stringify(b);
    }), /falsches Siegel/);
  });

  it("fremde Kopie (anderer Pfeffer, gleiche Kennung)", async () => {
    await verweigert(await kopie("codes", "fremd-pfeffer", async (t) => {
      const b = JSON.parse(t);
      b.siegel = M.wb.siegelBilden({ ...b, verwalter: b.verwalter || {}, regime: b.regime || {} }, PFEFFER_FREMD);
      return JSON.stringify(b);
    }), /falsches Siegel/);
  });

  it("gekürzte Kopie und Ordner ohne Buch", async () => {
    await verweigert(await kopie("konten", "gekuerzt", (t) => t.slice(0, Math.floor(t.length / 2))), /beschädigt/);
    const leer = path.join(T, "kopien", "leer");
    await mkdir(leer, { recursive: true });
    await writeFile(path.join(leer, "etwas-anderes.json"), "{}");
    await verweigert(leer, /kein Widerrufbuch/);
  });

  it("gültig gesiegelt, aber andere Herkunft (keine gemeinsame Kennung)", async () => {
    const ordner = path.join(T, "kopien", "andere-herkunft");
    const b = M.wb.buchNeu();
    M.wb.eintragen(b, ["be3fremd-0000-kein-echter-schluessel"], "t", "2026-11-14T08:00:00.000Z");
    await M.wb.buchSchreiben(ordner, b, { pfeffer: PFEFFER });
    await verweigert(ordner, /anderen Umgebung/);
  });

  it("widerrufbuch-pruefen: Teilmenge ok (0), älterer Stand erkannt (3), manipulierte Vergleichskopie (2)", async () => {
    const ok = werkzeug(["widerrufbuch-pruefen", "--zustand", ZUSTAND, "--vorher", ALT]);
    expect(ok.code, ok.aus).toBe(0);
    expect(ok.aus).toMatch(/WIDERRUFBUCH-PRUEFUNG ergebnis=ok buecher=2 codes=\d+ konten=\d+ fehlend=0/);
    const rs = werkzeug(["widerrufbuch-pruefen", "--zustand", ALT, "--vorher", ZUSTAND]);
    expect(rs.code, rs.aus).toBe(3);
    expect(rs.aus).toMatch(/ergebnis=ruecksprung .*fehlend=[1-9]/);
    const kaputt = path.join(T, "kopien", "manipuliert-codes");
    const k = werkzeug(["widerrufbuch-pruefen", "--zustand", ZUSTAND, "--vorher", kaputt]);
    expect(k.code, k.aus).toBe(2);
  });

  it("Auflage 2: widerrufbuch-pruefen verweigert eine gültig gesiegelte Vergleichskopie anderer Herkunft (Code 2)", () => {
    const fremd = path.join(T, "kopien", "andere-herkunft");
    const r = werkzeug(["widerrufbuch-pruefen", "--zustand", ZUSTAND, "--vorher", fremd]);
    expect(r.code, r.aus).toBe(2);
    expect(r.aus).toMatch(/anderen Umgebung/);
    expect(r.aus).not.toMatch(/WIDERRUFBUCH-PRUEFUNG /);
  });
});

describe("BE-3: unklares Buch → 503 (wie BE-1/E-M6), Vereinigung verweigert", () => {
  it("Konto-Buch beim Start manipuliert: Konto- und Code-Anmeldung 503; Buch der Codes manipuliert: nur Code-Anmeldung 503", async () => {
    const original = { codes: await roh("codes"), konten: await roh("konten") };
    const kopieOrdner = path.join(T, "kopien", "gueltig");
    await buecherNach(kopieOrdner);
    try {
      const b = JSON.parse(original.konten.toString("utf8"));
      b.konten = {};
      await writeFile(buchDatei("konten"), JSON.stringify(b));
      let s = await starten();
      try {
        expect(await kontoAnmelden(s, "A2"), "Konto fail-closed").toBe(503);
        /* S1 (widerrufstand-tor.mjs): Ruhe und Austritte aus diesem Buch sind nicht angewandt. */
        expect(await codeAnmelden(s, "C2"), "Code fail-closed").toBe(503);
      } finally { await s.stoppen(); }
      const r = vereinen([kopieOrdner]);
      expect(r.code, r.aus).toBe(2);
      expect(r.aus).toMatch(/aktuelle konto-widerrufe\.json ist nicht in Ordnung/);
      await writeFile(buchDatei("konten"), original.konten);
      const c = JSON.parse(original.codes.toString("utf8"));
      c.eintraege = {};
      await writeFile(buchDatei("codes"), JSON.stringify(c));
      s = await starten();
      try {
        expect(await codeAnmelden(s, "C2"), "Code fail-closed").toBe(503);
        expect(await kontoAnmelden(s, "A2"), "Konto unberührt").toBe(200);
      } finally { await s.stoppen(); }
      expect(vereinen([kopieOrdner]).code).toBe(2);
    } finally {
      await writeFile(buchDatei("codes"), original.codes);
      await writeFile(buchDatei("konten"), original.konten);
    }
  }, LIMIT);
});

describe("BE-3: Hostverlust — Wiederherstellung mit --widerrufbuch-kopie", () => {
  it("ohne Buch und ohne Kopie: Abbruch; mit Kopie: Buch entsteht aus der Kopie, Widerrufe bleiben", async () => {
    const kopieOrdner = path.join(T, "kopien", "hostverlust");
    await buecherNach(kopieOrdner);
    await rm(buchDatei("codes")); await rm(buchDatei("konten"));
    const ohne = werkzeug(["wiederherstellen", "--sicherung", S0, "--ziel", DATEN, "--ersetzen", "--ohne-serverpruefung", "--zustand", ZUSTAND]);
    expect(ohne.code, ohne.aus).toBe(2);
    expect(ohne.aus).toMatch(/fehlt in .*die Sicherung kennt aber eines/);
    const mit = werkzeug(["wiederherstellen", "--sicherung", S0, "--ziel", DATEN, "--ersetzen", "--ohne-serverpruefung",
      "--zustand", ZUSTAND, "--widerrufbuch-kopie", kopieOrdner]);
    expect(mit.code, mit.aus).toBe(0);
    expect(mit.aus).toMatch(/zugang-widerrufe\.json: 1 Kopie\(n\), \d+ neu, \d+ Einträge \(neu aus den Kopien\)/);
    expect(mit.aus).toMatch(/konto-widerrufe\.json: 1 Kopie\(n\), \d+ neu, \d+ Einträge \(neu aus den Kopien\)/);
    /* N-9 (a): Vollständigkeit — die wiederhergestellten Bücher (mit Siegelprüfung gelesen) enthalten genau die Einträge der Kopie. */
    vergessen();
    const wieder = await buecherLesen(ZUSTAND);
    const kopie = await buecherLesen(kopieOrdner);
    const schl = (o) => Object.keys(o).sort();
    expect(schl(kopie.codes.eintraege), "Kopie der Codes enthält C1").toContain(C.C1.schluessel);
    expect(schl(kopie.konten.konten), "Kopie der Konten enthält A1").toContain(M.kb.kontoKennung(K.A1.id));
    expect(schl(wieder.codes.eintraege), "Codes: Einträge wie in der Kopie").toEqual(schl(kopie.codes.eintraege));
    expect(schl(wieder.konten.konten), "Konten: Einträge wie in der Kopie").toEqual(schl(kopie.konten.konten));
    const s = await starten();
    try {
      /* N-9 (b): Healthcheck nach dem simulierten Hostverlust — beide Widerrufbuch-Prüfungen ok. */
      const g = await gesundDetail(s);
      expect(g.pruefungen.widerrufbuch.stufe, "Healthcheck Codebuch nach Hostverlust").toBe("ok");
      expect(g.pruefungen.kontowiderrufbuch.stufe, "Healthcheck Kontobuch nach Hostverlust").toBe("ok");
      expect(await codeAnmelden(s, "C1"), "C1 nach Hostverlust").not.toBe(200);
      expect(await kontoAnmelden(s, "A1"), "A1 nach Hostverlust").toBe(401);
      expect(await codeAnmelden(s, "C2")).toBe(200);
      expect(await kontoAnmelden(s, "A2")).toBe(200);
    } finally { await s.stoppen(); }
    /* Ohne --zustand ist die Kopie unzulässig. */
    const falsch = werkzeug(["wiederherstellen", "--sicherung", S0, "--ziel", DATEN, "--ersetzen", "--ohne-serverpruefung",
      "--widerrufbuch-kopie", kopieOrdner]);
    expect(falsch.code).toBe(2);
    expect(falsch.aus).toMatch(/braucht --zustand/);
  }, LIMIT);
});

describe("BE-3: harter Abbruch (SIGKILL) während der Vereinigung — jedes Buch bleibt gültig", () => {
  it("Abbruch nach dem neuen Buch der Codes: es ist vollständig und gesiegelt, das Konto-Buch unverändert; Wiederholung vollendet", async () => {
    const neu = path.join(T, "kopien", "abbruch-neu");
    await buecherNach(neu);
    await buecherNach(ZUSTAND, ALT);
    const altRoh = { codes: await roh("codes"), konten: await roh("konten") };
    const r = vereinenMitAbbruch([neu], "/zustand/zugang-widerrufe\\.json$");
    expect(r.code, r.aus).not.toBe(0);
    expect(r.aus).toContain("[em6-abbruch] harter Abbruch");
    vergessen();
    const b = await buecherLesen();                 // wirft, wenn ein Buch halb oder falsch gesiegelt wäre
    expect(Object.keys(b.codes.eintraege)).toContain(C.C1.schluessel);
    expect((await roh("konten")).equals(altRoh.konten), "Konto-Buch noch der alte, gültige Stand").toBe(true);
    const w = vereinen([neu]);
    expect(w.code, w.aus).toBe(0);
    vergessen();
    const nach = await buecherLesen();
    expect(Object.keys(nach.konten.konten)).toContain(M.kb.kontoKennung(K.A1.id));
    const z = vereinen([neu]);
    expect(z.aus).toMatch(/Nichts geschrieben/);
  }, LIMIT);

  it("Abbruch beim Aufheben der Eingaben: beide Bücher unverändert und gültig", async () => {
    const neu = path.join(T, "kopien", "abbruch-neu");
    await buecherNach(ZUSTAND, ALT);
    const altRoh = { codes: await roh("codes"), konten: await roh("konten") };
    const r = vereinenMitAbbruch([neu], "vereinen-sicherung/.*/kopie-1-konto-widerrufe\\.json$");
    expect(r.code, r.aus).not.toBe(0);
    expect(r.aus).toContain("[em6-abbruch] harter Abbruch");
    expect((await roh("codes")).equals(altRoh.codes)).toBe(true);
    expect((await roh("konten")).equals(altRoh.konten)).toBe(true);
    vergessen();
    await buecherLesen();
    expect(vereinen([neu]).code).toBe(0);
  }, LIMIT);
});

describe("BE-3: reine Bausteine (feste Uhr)", () => {
  const STUNDE = 3600000;
  const JETZT = Date.parse("2026-11-14T12:00:00.000Z");
  const iso = (ms) => new Date(ms).toISOString();

  it("Alterswarnung: Schwellen als feste Konstanten; Fehler und Rücksprung warnen, sperren nie", () => {
    const L = M.ws.sicherungLage;
    expect(M.ws.SICHERUNG_WARNUNG_STUNDEN).toBe(3);
    expect(M.ws.NACHLAUF_MINUTEN).toBe(90);
    const ok = (h) => ({ ergebnis: "ok", zeit: iso(JETZT - h * STUNDE), letzte_erfolgreiche: iso(JETZT - h * STUNDE) });
    expect(L(ok(2.9), { jetzt: JETZT }).stufe).toBe("ok");
    expect(L(ok(3.0), { jetzt: JETZT }).stufe).toBe("ok");
    expect(L(ok(3.1), { jetzt: JETZT })).toMatchObject({ stufe: "warnung", alterStunden: 3.1 });
    expect(L({ ergebnis: "fehler", schritt: "restic-backup", letzte_erfolgreiche: iso(JETZT - STUNDE) }, { jetzt: JETZT }).text)
      .toMatch(/gescheitert \(Schritt restic-backup\)/);
    /* Eindeutige Exit-Codes: 3 nur Rücksprung, 4 restic, 5 Vergleichsstand fehlt, 78 Konfiguration. */
    expect(M.ws.EXIT_BEDEUTUNG).toMatchObject({ 2: "(Buch beschädigt oder fremd)", 3: "(Rücksprung)", 4: "(restic gescheitert)", 5: "(Vergleichsstand fehlt)", 78: "(Konfiguration)" });
    expect(L({ ergebnis: "fehler", schritt: "restic-check", code: 4 }, { jetzt: JETZT }).text)
      .toMatch(/gescheitert \(Schritt restic-check, Code 4 \(restic gescheitert\)\)/);
    expect(L({ ergebnis: "fehler", schritt: "konfiguration", code: "78; x" }, { jetzt: JETZT }).text).toMatch(/\(Schritt konfiguration\)/);
    expect(L({ ergebnis: "vergleich-fehlt", letzte_erfolgreiche: iso(JETZT) }, { jetzt: JETZT }))
      .toMatchObject({ stufe: "warnung", ergebnis: "vergleich-fehlt" });
    expect(L({ ergebnis: "ruecksprung", letzte_erfolgreiche: iso(JETZT) }, { jetzt: JETZT }).stufe).toBe("warnung");
    expect(L({ ergebnis: "ok" }, { jetzt: JETZT }).text).toMatch(/keine erfolgreiche Sicherung/);
    expect(L(null, { jetzt: JETZT }).text).toMatch(/nicht lesbar/);
    expect(L({ ergebnis: "<script>", schritt: "x y" }, { jetzt: JETZT })).toMatchObject({ stufe: "warnung", ergebnis: "unbekannt" });
    /* Buch geändert nach der letzten Sicherung: erst nach NACHLAUF_MINUTEN eine Warnung. */
    const st = ok(2);
    expect(L(st, { jetzt: JETZT, buchGeaendertMs: JETZT - 89 * 60000 }).stufe).toBe("ok");
    expect(L(st, { jetzt: JETZT, buchGeaendertMs: JETZT - 91 * 60000 }).text).toMatch(/noch nicht gesichert/);
    expect(L(st, { jetzt: JETZT, buchGeaendertMs: JETZT - 3 * STUNDE }).stufe, "Änderung VOR der Sicherung").toBe("ok");
  });

  it("Vereinigung entfernt nie etwas, nimmt das Maximum der Generation, ist idempotent (Eigenschaft, fester Zufall)", () => {
    let saat = 20261114;
    const zufall = () => { saat = (saat * 1103515245 + 12345) % 2147483648; return saat / 2147483648; };
    const h = (n) => n.toString(16).padStart(64, "0");
    for (let lauf = 0; lauf < 40; lauf++) {
      const a = M.wb.buchNeu(); const b = structuredClone(a);
      const ka = M.kb.kontobuchNeu(); const kb = structuredClone(ka);
      for (let i = 0; i < 12; i++) {
        const ziel = zufall() < 0.5 ? a : b;
        ziel.eintraege[`be3baustein-${Math.floor(zufall() * 20)}-schluessel`] = { am: "2026-11-14T08:00:00.000Z", grund: "t" };
        const kz = zufall() < 0.5 ? ka : kb;
        kz.mitglieder[h(Math.floor(zufall() * 6) + 1)] = { am: "2026-11-14T08:00:00.000Z", grund: "t", generation: 2 + Math.floor(zufall() * 4) };
        if (zufall() < 0.3) (kz.faktorpflicht ||= {})[h(100 + Math.floor(zufall() * 5))] = { am: "2026-11-14T08:00:00.000Z", grund: "t" };
      }
      const e = structuredClone(a); M.ws.codesbuchVereinen(e, b);
      expect(M.ws.fehlendeEintraege(e, a, "codes") + M.ws.fehlendeEintraege(e, b, "codes")).toBe(0);
      expect(M.ws.codesbuchVereinen(e, b), "idempotent").toBe(0);
      const ke = structuredClone(ka); M.ws.kontobuchVereinigen(ke, kb);
      expect(M.ws.fehlendeEintraege(ke, ka, "konten") + M.ws.fehlendeEintraege(ke, kb, "konten")).toBe(0);
      for (const [k, v] of Object.entries(kb.mitglieder)) expect(ke.mitglieder[k].generation).toBeGreaterThanOrEqual(v.generation);
      expect(M.ws.kontobuchVereinigen(ke, kb), "idempotent").toBe(0);
    }
    /* Fremde Herkunft wird erkannt. */
    expect(M.ws.gemeinsameHerkunft(M.wb.buchNeu(), M.wb.buchNeu())).toBe(false);
    /* Ein verschwundenes Buch ist immer ein Befund. */
    expect(M.ws.fehlendeEintraege(null, M.kb.kontobuchNeu(), "konten")).toBe(1);
  });

  it("Auflage 1: fehlendeEintraege zählt eine kleinere Mindestgeneration (Eintrag vorhanden) als fehlend — nur bei Konten", () => {
    const h = (n) => n.toString(16).padStart(64, "0");
    const buch = (g) => { const b = M.kb.kontobuchNeu(); b.mitglieder[h(1)] = { am: "2026-11-14T08:00:00.000Z", grund: "t", generation: g }; return b; };
    expect(M.ws.fehlendeEintraege(buch(2), buch(3), "konten")).toBe(1);
    expect(M.ws.fehlendeEintraege(buch(3), buch(3), "konten")).toBe(0);
    expect(M.ws.fehlendeEintraege(buch(4), buch(3), "konten")).toBe(0);
  });

  it("snapshots_zaehlen weist defektes/unerwartetes JSON fail-closed mit CODE_RESTIC (4) ab", async () => {
    const sh = path.join(WURZEL, "deploy", "sicherung", "widerrufbuch-sicherung.sh");
    const text = await readFile(sh, "utf8");
    const m = text.match(/snapshots_zaehlen\(\) \{[\s\S]*?\n\}/);
    expect(m, "snapshots_zaehlen vorhanden").toBeTruthy();
    const run = (jsonAusgabe) => spawnSync("bash", ["-c", `
      set -euo pipefail
      CODE_RESTIC=4
      WB_TAG=widerrufbuch
      log() { echo "$*" >&2; }
      restic_wb() { printf '%s' "$STUB_JSON"; }
      ${m[0]}
      snapshots_zaehlen
    `], { env: { ...process.env, STUB_JSON: jsonAusgabe }, encoding: "utf8" });

    expect(run('[{"id":"a","short_id":"a"},{"id":"b","short_id":"b"}]').stdout.trim()).toBe("2");
    expect(run("[]").stdout.trim()).toBe("0");
    expect(run("null").stdout.trim()).toBe("0");
    for (const bad of ["", "{", '{"short_id":"fake"}', "[123]", '{"snapshots":[]}']) {
      const r = run(bad);
      expect(r.status, `bad=${JSON.stringify(bad)}`).toBe(4);
    }
  });
});

describe("W26-02 / W23-01: lohnfreigabe-widerruf.json in ablage-sicherung.mjs (pruefen, vereinen, wiederherstellen)", () => {
  const LF = "lohnfreigabe-widerruf.json";
  const GEN1 = "g-0123456789abcdef";
  const GEN2 = "g-fedcba9876543210";
  const E1 = "a".repeat(64);
  const E2 = "b".repeat(64);
  const E3 = "c".repeat(64);
  const lfPfad = (verz) => path.join(verz, LF);
  const lfLesen = async (verz) => JSON.parse(await readFile(lfPfad(verz), "utf8"));
  const frisch = async (name) => {
    const d = path.join(T, `w26-02-${name}-${randomBytes(4).toString("hex")}`);
    await mkdir(d, { recursive: true });
    return d;
  };

  it("widerrufbuch-pruefen: Altbestand ohne Datei ok; strenge Validierung auch ohne --vorher (Exit 2); Generation/Teilmenge/Fehlen (Exit 3)", async () => {
    const z = await frisch("pruefen-z");
    const v = await frisch("pruefen-v");
    const vNested = path.join(v, "var", "lib", "centric", "zustand");
    await mkdir(vNested, { recursive: true });

    /* Legacy workspace ohne lohnfreigabe-widerruf.json -> Exit 0 */
    const leer = werkzeug(["widerrufbuch-pruefen", "--zustand", z]);
    expect(leer.code, leer.aus).toBe(0);
    expect(leer.aus).toMatch(/^WIDERRUFBUCH-PRUEFUNG ergebnis=ok buecher=0 codes=0 konten=0 fehlend=0 loeschungen=0$/m);

    /* Leeres v1 (ohne generation, ohne eintraege) in --vorher bei fehlender Live-Datei -> Exit 0 */
    await writeFile(lfPfad(vNested), JSON.stringify({ fassung: 1, eintraege: [] }));
    expect(werkzeug(["widerrufbuch-pruefen", "--zustand", z, "--vorher", v]).code).toBe(0);

    /* Gültiges v1 (auch ohne Feld fassung) und v2 ohne --vorher -> Exit 0 */
    for (const okText of [
      JSON.stringify({ eintraege: [E1] }),
      JSON.stringify({ fassung: 1, eintraege: [E1] }),
      JSON.stringify({ fassung: 1, generation: GEN1, eintraege: [E1] }),
      JSON.stringify({ fassung: 2, generation: GEN1, angelegt: "2026-12-31T08:00:00.000Z", eintraege: [E2, E1] }),
    ]) {
      await writeFile(lfPfad(z), okText);
      const r = werkzeug(["widerrufbuch-pruefen", "--zustand", z]);
      expect(r.code, `ok=${okText}\n${r.aus}`).toBe(0);
    }

    /* Strenge Schema-, Typ-, JSON- und UTF-8-Prüfung ohne --vorher -> Exit 2 (fail-closed) */
    for (const defekt of [
      "",
      "   ",
      "{kaputt",
      "null",
      "[]",
      "true",
      JSON.stringify({}),
      JSON.stringify({ fassung: 2, generation: GEN1, eintraege: "nicht-array" }),
      JSON.stringify({ fassung: 2, generation: GEN1, eintraege: [123] }),
      JSON.stringify({ fassung: 2, generation: GEN1, eintraege: [null] }),
      JSON.stringify({ fassung: 3, generation: GEN1, eintraege: [E1] }),
      JSON.stringify({ fassung: 0, eintraege: [E1] }),
      JSON.stringify({ fassung: 1.5, eintraege: [E1] }),
      JSON.stringify({ fassung: true, eintraege: [E1] }),
      JSON.stringify({ fassung: "2", generation: GEN1, eintraege: [E1] }),
      JSON.stringify({ fassung: null, eintraege: [E1] }),
      JSON.stringify({ fassung: 2, eintraege: [E1] }),
      JSON.stringify({ fassung: 2, generation: "g-kurz", eintraege: [E1] }),
      JSON.stringify({ fassung: 2, generation: "g-0123456789ABCDEF", eintraege: [E1] }),
      JSON.stringify({ fassung: 2, generation: null, eintraege: [E1] }),
      JSON.stringify({ fassung: 1, generation: "ungueltig", eintraege: [E1] }),
      JSON.stringify({ fassung: 1, generation: null, eintraege: [E1] }),
      `{"fassung":2,"generation":"${GEN1}","eintraege":[],"extra":NaN}`,
      `{"fassung":2,"generation":"${GEN1}","eintraege":[],"extra":Infinity}`,
      `{"fassung":2,"generation":"${GEN1}","eintraege":[],"extra":-Infinity}`,
      Buffer.from([0xff, 0xfe, 0x7b, 0x7d]),
    ]) {
      await writeFile(lfPfad(z), defekt);
      const r = werkzeug(["widerrufbuch-pruefen", "--zustand", z]);
      expect(r.code, `defekt=${String(defekt)}\n${r.aus}`).toBe(2);
    }

    /* Symlink im Zustand -> Exit 2 (fail-closed) */
    if (!WIN) {
      const echt = path.join(await frisch("pruefen-ziel"), LF);
      await writeFile(echt, JSON.stringify({ fassung: 2, generation: GEN1, eintraege: [E1] }));
      await rm(lfPfad(z));
      await symlink(echt, lfPfad(z));
      expect(werkzeug(["widerrufbuch-pruefen", "--zustand", z]).code).toBe(2);
      await rm(lfPfad(z));
    }

    /* v1 -> v2 Upgrade und Umsortierung (auch mit verschachtelter --vorher Kopie und direktem Dateipfad) -> Exit 0 */
    await writeFile(lfPfad(vNested), JSON.stringify({ fassung: 1, eintraege: [E1] }));
    await writeFile(lfPfad(z), JSON.stringify({ eintraege: [E2, E1], generation: GEN1, fassung: 2, angelegt: "2026-12-31T08:00:00.000Z" }));
    expect(werkzeug(["widerrufbuch-pruefen", "--zustand", z, "--vorher", v]).code).toBe(0);
    expect(werkzeug(["widerrufbuch-pruefen", "--zustand", z, "--vorher", lfPfad(vNested)]).code).toBe(0);

    /* Gegen v2 in --vorher: fehlende Datei -> Exit 3, Teilmenge -> Exit 3, andere Generation -> Exit 3, Rückfall auf v1 -> Exit 3 */
    await writeFile(lfPfad(vNested), JSON.stringify({ fassung: 2, generation: GEN1, eintraege: [E1, E2] }));
    await rm(lfPfad(z));
    let rs = werkzeug(["widerrufbuch-pruefen", "--zustand", z, "--vorher", v]);
    expect(rs.code, rs.aus).toBe(3);
    expect(rs.aus).toMatch(/RÜCKSPRUNG \(JSON-Mengenbuch\): lohnfreigabe-widerruf\.json fehlt aktuell/);
    expect(rs.aus).toMatch(/fehlend=2/);

    /* Auch leeres v2 mit Generation fehlt -> Exit 3 */
    await writeFile(lfPfad(vNested), JSON.stringify({ fassung: 2, generation: GEN1, eintraege: [] }));
    rs = werkzeug(["widerrufbuch-pruefen", "--zustand", z, "--vorher", v]);
    expect(rs.code, rs.aus).toBe(3);
    expect(rs.aus).toMatch(/fehlend=1/);

    await writeFile(lfPfad(vNested), JSON.stringify({ fassung: 2, generation: GEN1, eintraege: [E1, E2] }));
    await writeFile(lfPfad(z), JSON.stringify({ fassung: 2, generation: GEN1, eintraege: [E1] }));
    rs = werkzeug(["widerrufbuch-pruefen", "--zustand", z, "--vorher", v]);
    expect(rs.code, rs.aus).toBe(3);
    expect(rs.aus).toMatch(/verliert 1 Eintrag/);

    await writeFile(lfPfad(z), JSON.stringify({ fassung: 2, generation: GEN2, eintraege: [E1, E2] }));
    rs = werkzeug(["widerrufbuch-pruefen", "--zustand", z, "--vorher", v]);
    expect(rs.code, rs.aus).toBe(3);
    expect(rs.aus).toMatch(/hat die Generation gewechselt/);

    await writeFile(lfPfad(z), JSON.stringify({ fassung: 1, eintraege: [E1, E2] }));
    rs = werkzeug(["widerrufbuch-pruefen", "--zustand", z, "--vorher", v]);
    expect(rs.code, rs.aus).toBe(3);
    expect(rs.aus).toMatch(/hat die Generation gewechselt/);

    /* Korrupte --vorher Kopie -> Exit 2 (fail-closed) */
    await writeFile(lfPfad(z), JSON.stringify({ fassung: 2, generation: GEN1, eintraege: [E1, E2] }));
    await writeFile(lfPfad(vNested), "{defekt");
    expect(werkzeug(["widerrufbuch-pruefen", "--zustand", z, "--vorher", v]).code).toBe(2);
  });

  it("widerrufbuch-vereinen: Mengenvereinigung, v1→v2-Erhalt, Idempotenz, Hostverlust, Ablehnung bei Generationswechsel/Defekt", async () => {
    const z = await frisch("vereinen-z");
    const k1 = await frisch("vereinen-k1");
    const k2 = await frisch("vereinen-k2");
    const vRun = (kopien) => werkzeug(["widerrufbuch-vereinen", "--zustand", z, ...kopien.flatMap((k) => ["--kopie", k]),
      "--daten", DATEN, "--ohne-serverpruefung"]);

    /* 1. Hostverlust: fehlt in z, entsteht aus den Kopien (v1 ohne gen + v2 mit gen1) */
    await writeFile(lfPfad(k1), JSON.stringify({ fassung: 1, eintraege: [E1] }));
    await writeFile(lfPfad(k2), JSON.stringify({ fassung: 2, generation: GEN1, angelegt: "2026-12-31T08:00:00.000Z", eintraege: [E2] }));
    let r = vRun([k1, k2]);
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toMatch(/lohnfreigabe-widerruf\.json: 2 Kopie\(n\), 2 neu, 2 Einträge \(neu aus den Kopien\)/);
    expect(await lfLesen(z)).toMatchObject({ fassung: 2, generation: GEN1, angelegt: "2026-12-31T08:00:00.000Z", eintraege: [E1, E2] });

    /* 2. Idempotent: umsortierte Kopie mit Duplikaten schreibt nichts */
    await writeFile(lfPfad(k1), JSON.stringify({ fassung: 2, generation: GEN1, eintraege: [E2, E1, E2] }));
    const vorRoh = await readFile(lfPfad(z));
    const sichVor = (await readdir(path.join(z, "vereinen-sicherung"))).sort();
    r = vRun([lfPfad(k1)]);
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toMatch(/Nichts geschrieben/);
    expect((await readFile(lfPfad(z))).equals(vorRoh)).toBe(true);
    expect((await readdir(path.join(z, "vereinen-sicherung"))).sort()).toEqual(sichVor);

    /* 3. Vereinigung mit neuerem Eintrag aus v1-Kopie behält fassung 2 + generation gen1 */
    await writeFile(lfPfad(k1), JSON.stringify({ fassung: 1, eintraege: [E3] }));
    r = vRun([k1]);
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toMatch(/lohnfreigabe-widerruf\.json: 1 Kopie\(n\), 1 neu, 3 Einträge/);
    expect(await lfLesen(z)).toMatchObject({ fassung: 2, generation: GEN1, eintraege: [E1, E2, E3] });

    /* 4. v1 aktuell + v2 Kopie (Teilmenge) -> hebt auf v2 + gen1 an, verliert keinen Eintrag */
    await writeFile(lfPfad(z), JSON.stringify({ fassung: 1, eintraege: [E1, E3] }));
    await writeFile(lfPfad(k1), JSON.stringify({ fassung: 2, generation: GEN1, angelegt: "2026-12-31T09:00:00.000Z", eintraege: [E1] }));
    r = vRun([k1]);
    expect(r.code, r.aus).toBe(0);
    expect(await lfLesen(z)).toMatchObject({ fassung: 2, generation: GEN1, angelegt: "2026-12-31T09:00:00.000Z", eintraege: [E1, E3] });

    /* 5. Generationswechsel wird verweigert (Exit 2), nichts angefasst */
    const festRoh = await readFile(lfPfad(z));
    const sichFest = (await readdir(path.join(z, "vereinen-sicherung"))).sort();
    await writeFile(lfPfad(k2), JSON.stringify({ fassung: 2, generation: GEN2, eintraege: [E1, E2, E3] }));
    r = vRun([k2]);
    expect(r.code, r.aus).toBe(2);
    expect(r.aus).toMatch(/unterschiedliche Generationen/);
    expect(r.aus).toMatch(/Nichts wurde angefasst/);
    expect((await readFile(lfPfad(z))).equals(festRoh)).toBe(true);
    expect((await readdir(path.join(z, "vereinen-sicherung"))).sort()).toEqual(sichFest);

    /* 6. Defekte Kopie wird verweigert (Exit 2), nichts angefasst (auch neben gültigen Büchern) */
    await buecherNach(k2, ALT);
    await writeFile(lfPfad(k2), `{"fassung":2,"generation":"${GEN1}","eintraege":[],"extra":NaN}`);
    r = vRun([k2]);
    expect(r.code, r.aus).toBe(2);
    expect(r.aus).toMatch(/Nichts wurde angefasst/);
    expect((await readFile(lfPfad(z))).equals(festRoh)).toBe(true);
    expect(existsSync(path.join(z, "zugang-widerrufe.json"))).toBe(false);

    /* 7. Defektes aktuelles Buch wird verweigert (Exit 2), nichts angefasst */
    await writeFile(lfPfad(z), "{kaputt");
    r = vRun([k1]);
    expect(r.code, r.aus).toBe(2);
    expect(r.aus).toMatch(/aktuelle lohnfreigabe-widerruf\.json ist nicht in Ordnung/);
    expect(await readFile(lfPfad(z), "utf8")).toBe("{kaputt");
  });

  it("wiederherstellen --widerrufbuch-kopie: übernimmt/vereinigt lohnfreigabe-widerruf.json ohne Rücksprung; verweigert Generation-Mismatch und Defekt", async () => {
    const z = await frisch("restore-z");
    const ziel = await frisch("restore-daten");
    const k = await frisch("restore-kopie");
    await cp(path.join(S0, "daten"), ziel, { recursive: true });
    await buecherNach(z, ALT);
    await buecherNach(k, ALT);
    const restore = (args = []) => werkzeug(["wiederherstellen", "--sicherung", S0, "--ziel", ziel, "--ersetzen",
      "--ohne-serverpruefung", "--zustand", z, "--widerrufbuch-kopie", k, ...args]);

    /* 1. Hostverlust: fehlt in z, Kopie bringt lohnfreigabe-widerruf.json ein */
    await writeFile(lfPfad(k), JSON.stringify({ fassung: 2, generation: GEN1, angelegt: "2026-12-31T08:00:00.000Z", eintraege: [E1] }));
    let r = restore();
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toMatch(/lohnfreigabe-widerruf\.json: 1 Kopie\(n\), 1 neu, 1 Einträge \(neu aus den Kopien\)/);
    expect(await lfLesen(z)).toMatchObject({ fassung: 2, generation: GEN1, eintraege: [E1] });

    /* 2. Vereinigung ohne Rücksprung: z hat [E1, E2], Kopie hat [E1, E3] -> [E1, E2, E3] */
    await writeFile(lfPfad(z), JSON.stringify({ fassung: 2, generation: GEN1, angelegt: "2026-12-31T08:00:00.000Z", eintraege: [E1, E2] }));
    await writeFile(lfPfad(k), JSON.stringify({ fassung: 2, generation: GEN1, angelegt: "2026-12-31T08:00:00.000Z", eintraege: [E1, E3] }));
    r = restore();
    expect(r.code, r.aus).toBe(0);
    expect(await lfLesen(z)).toMatchObject({ fassung: 2, generation: GEN1, eintraege: [E1, E2, E3] });

    /* 3. Ältere Kopie [E1] rollt z ([E1, E2, E3]) NIE zurück */
    await writeFile(lfPfad(k), JSON.stringify({ fassung: 2, generation: GEN1, eintraege: [E1] }));
    const vorRoh = await readFile(lfPfad(z));
    r = restore();
    expect(r.code, r.aus).toBe(0);
    expect((await readFile(lfPfad(z))).equals(vorRoh)).toBe(true);

    /* 4. Generationswechsel in der Kopie bricht ab (Exit 2), Daten und Zustand bleiben unberührt */
    const ziel2 = await frisch("restore-daten-gen");
    await cp(path.join(S0, "daten"), ziel2, { recursive: true });
    await writeFile(lfPfad(k), JSON.stringify({ fassung: 2, generation: GEN2, eintraege: [E1, E2, E3] }));
    r = werkzeug(["wiederherstellen", "--sicherung", S0, "--ziel", ziel2, "--ersetzen", "--ohne-serverpruefung",
      "--zustand", z, "--widerrufbuch-kopie", k]);
    expect(r.code, r.aus).toBe(2);
    expect(r.aus).toMatch(/unterschiedliche Generationen/);
    expect((await readFile(lfPfad(z))).equals(vorRoh)).toBe(true);
    expect(existsSync(path.join(ziel2, ".wiederhergestellt.json"))).toBe(false);

    /* 5. Korrupte Kopie bricht ab (Exit 2), nichts angefasst */
    await writeFile(lfPfad(k), JSON.stringify({ fassung: 2, generation: GEN1, eintraege: [42] }));
    r = werkzeug(["wiederherstellen", "--sicherung", S0, "--ziel", ziel2, "--ersetzen", "--ohne-serverpruefung",
      "--zustand", z, "--widerrufbuch-kopie", k]);
    expect(r.code, r.aus).toBe(2);
    expect((await readFile(lfPfad(z))).equals(vorRoh)).toBe(true);
    expect(existsSync(path.join(ziel2, ".wiederhergestellt.json"))).toBe(false);
  });
});
