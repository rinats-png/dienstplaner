/* W227: Host-Alarmierung (deploy/alarm/alarm.sh) mit Stubs für curl, docker, df — kein Netz, kein Versand. */
// zeit-ok: alarm.sh läuft als eigener Prozess und liest die Systemuhr; Fake-Timer erreichen ihn nicht. Der Sicherungsstempel muss "jetzt" sein, die Dauerprüfung misst echte Zeit.
import { describe, it, expect, afterEach } from "vitest";
import { spawnSync, spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, chmodSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const SKRIPT = resolve("deploy/alarm/alarm.sh");
const SCHLUESSEL = "re_testschluessel_nicht_echt_123";
const PING = "https://ping.beispiel.invalid/geheimer-pfad";
const ordner = [];
afterEach(() => { for (const o of ordner.splice(0)) rmSync(o, { recursive: true, force: true }); });

function umgebung(konfig = {}, { rechte = 0o600 } = {}) {
  const w = mkdtempSync(join(tmpdir(), "w227-"));
  ordner.push(w);
  const bin = join(w, "bin");
  mkdirSync(bin);
  const stub = (name, inhalt) => { writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${inhalt}\n`); chmodSync(join(bin, name), 0o755); };
  const datei = (name, inhalt) => writeFileSync(join(w, name), inhalt);
  const lies = (name) => (existsSync(join(w, name)) ? readFileSync(join(w, name), "utf8") : "");
  stub("curl", `W=${w}
echo "$*" >>$W/argv
case "$*" in
  *api.resend.com*) cat >>$W/stdin
    for a in "$@"; do [[ $a == @* ]] && { cat "\${a#@}" >>$W/mails; echo >>$W/mails; }; done
    printf %s "$(cat $W/resend 2>/dev/null || echo 200)" ;;
  *--config*) cat >>$W/ping ;;
  *) printf %s "$(cat $W/http 2>/dev/null || echo 200)" ;;
esac`);
  stub("docker", `W=${w}
if [[ $1 == inspect ]]; then cat $W/inspect 2>/dev/null || echo "running healthy 0 false abc T1"
elif [[ $1 == events ]]; then cat $W/events 2>/dev/null
else cat $W/detail 2>/dev/null || echo ende; fi`);
  stub("df", `printf 'kopf\\nx 100 1 1 %s%% /\\n' "$(cat ${w}/belegt 2>/dev/null || echo 10)"`);
  datei("meminfo", "MemTotal: 1000 kB\nMemAvailable: 500 kB\n");
  datei("letzte-erfolgreiche.json", `{"zeit":"${new Date().toISOString().slice(0, 19)}Z"}`);
  datei("resend.key", SCHLUESSEL + "\n");
  chmodSync(join(w, "resend.key"), rechte);
  const alle = {
    ALARM_VON: "alarm@beispiel.invalid", ALARM_AN: "betrieb@beispiel.invalid", ALARM_SCHLUESSEL_DATEI: join(w, "resend.key"),
    ALARM_ZUSTAND_VERZ: join(w, "zustand"), ALARM_SICHERUNG_VERZ: w, ALARM_MEMINFO: join(w, "meminfo"), ALARM_PFADE: "/",
    ALARM_ERSATZ_VERZ: join(w, "ersatz"), ...konfig,
  };
  datei("alarm.env", Object.entries(alle).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");
  chmodSync(join(w, "alarm.env"), 0o600);
  const optionen = { env: { PATH: `${bin}:${process.env.PATH}`, HOME: w, ALARM_KONFIG: join(w, "alarm.env") } };
  const lauf = (...args) => spawnSync("bash", [SKRIPT, ...args], {
    encoding: "utf8", timeout: 30000,
    ...optionen,
  });
  const betreffe = () => [...lies("mails").matchAll(/"subject":"\[CENTRIC\] ([^"]+)"/g)].map((m) => m[1]);
  return { w, lauf, datei, lies, betreffe, optionen };
}
const scharf = { ALARM_SENDEN: "ja", ALARM_LEBENSZEICHEN_URL: PING };

describe("Trockenlauf und Geheimnisse", () => {
  it("ist die Vorgabe: kein Versand, kein Lebenszeichen", () => {
    const u = umgebung({ ALARM_LEBENSZEICHEN_URL: PING });
    const r = u.lauf("ereignis", "deploy-fehlgeschlagen");
    expect(r.status).toBe(0);
    expect(r.stderr).toContain("TROCKENLAUF");
    expect(u.lauf("pruefen").status).toBe(0);
    expect(u.lies("mails")).toBe("");
    expect(u.lies("ping")).toBe("");
    expect(u.lies("argv")).not.toContain("api.resend.com");
  });

  it("Schlüssel und Ping-URL stehen nie in Argumenten oder Ausgaben", () => {
    const u = umgebung(scharf);
    const a = u.lauf("ereignis", "rueckweg");
    const b = u.lauf("pruefen");
    expect(u.betreffe()).toEqual(["KRITISCH: rueckweg"]);
    expect(u.lies("stdin")).toContain(`Authorization: Bearer ${SCHLUESSEL}`);
    expect(u.lies("ping")).toContain(PING);
    const sichtbar = u.lies("argv") + a.stdout + a.stderr + b.stdout + b.stderr + u.lies("mails");
    expect(sichtbar).not.toContain(SCHLUESSEL);
    expect(sichtbar).not.toContain("geheimer-pfad");
  });

  it("verweigert eine Schlüsseldatei mit offenen Rechten", () => {
    const u = umgebung(scharf, { rechte: 0o644 });
    expect(u.lauf("ereignis", "rueckweg").status).not.toBe(0);
    expect(u.lies("mails")).toBe("");
  });

  it("nimmt keine freien Kennungen und führt die Konfiguration nicht aus", () => {
    const u = umgebung({ ...scharf, ALARM_SCHWELLE: "$(touch /nie)" });
    const r = u.lauf("ereignis", "Fehler bei Frau Muster");
    expect(r.status).toBe(2);
    expect(r.stderr).not.toContain("Muster");
    expect(r.stderr).toContain("ALARM_SCHWELLE muss eine ganze Zahl");
    expect(u.lies("mails")).toBe("");
  });
});

describe("Prüfungen und Entprellung", () => {
  it("meldet einen Ausfall erst beim zweiten Lauf, nur einmal, danach Entwarnung", () => {
    const u = umgebung({ ...scharf, ALARM_MINDESTABSTAND_S: "1" });
    u.datei("http", "503");
    u.lauf("pruefen");
    expect(u.betreffe()).toEqual([]);
    u.lauf("pruefen");
    u.lauf("pruefen");
    expect(u.betreffe()).toEqual(["KRITISCH: produktion-ausfall"]);
    u.datei("http", "200");
    u.lauf("pruefen");
    u.lauf("pruefen");
    expect(u.betreffe()).toEqual(["KRITISCH: produktion-ausfall", "ENTWARNUNG: produktion-ausfall"]);
  });

  it("deckt Container, Detail, Platte, Speicher und Sicherung ab", () => {
    const u = umgebung({ ...scharf, ALARM_SCHWELLE: "1" });
    u.lauf("pruefen"); // Merker für die Neustartzahl
    expect(u.betreffe()).toEqual([]);
    u.datei("inspect", "running unhealthy 2 true abc");
    u.datei("detail", "pruefung ablage\npruefung widerrufbuch\npruefung fehler\nursache bremse-ausfall\npruefung neuerfund\nende\n");
    u.datei("belegt", "99");
    u.datei("meminfo", "MemTotal: 1000 kB\nMemAvailable: 10 kB\n");
    u.datei("letzte-erfolgreiche.json", '{"zeit":"2020-01-01T00:00:00Z"}');
    u.datei("status.json", '{"art":"sicherung","ergebnis":"fehler"}');
    expect(u.lauf("pruefen").status).toBe(0);
    expect(u.betreffe().map((b) => b.split(": ")[1]).sort()).toEqual([
      "container-neustart", "container-unhealthy", "gesund-ablage", "gesund-sonstige", "platte-kritisch",
      "sicherheit-bremse-ausfall", "sicherheit-widerrufbuch", "sicherung-letzter-lauf", "sicherung-veraltet",
      "speicher-knapp", "speicher-oom",
    ]);
    for (const zeile of u.lies("mails").trim().split("\n")) expect(() => JSON.parse(zeile)).not.toThrow();
  });

  it("wertet eine unlesbare Detailprüfung nicht als Entwarnung", () => {
    const u = umgebung({ ...scharf, ALARM_SCHWELLE: "1" });
    u.datei("detail", "pruefung ablage\nende\n");
    u.lauf("pruefen");
    u.datei("detail", "");
    u.lauf("pruefen");
    expect(u.betreffe()).toEqual(["KRITISCH: gesund-ablage", "KRITISCH: gesundheit-nicht-lesbar"]);
  });

  it("Versandfehler: kein Lebenszeichen, Ereignis wird nachgeholt", () => {
    const u = umgebung(scharf);
    u.datei("resend", "500");
    expect(u.lauf("ereignis", "sicherung-fehlgeschlagen").status).not.toBe(0);
    expect(u.lauf("pruefen").status).not.toBe(0);
    expect(u.lies("ping")).toBe("");
    u.datei("resend", "200");
    u.datei("mails", "");
    expect(u.lauf("pruefen").status).toBe(0);
    expect(u.betreffe()).toEqual(["KRITISCH: sicherung-fehlgeschlagen"]);
    expect(u.lies("ping")).toContain(PING);
    u.lauf("ereignis", "sicherung-fehlgeschlagen"); // Wiederholsperre
    expect(u.betreffe()).toHaveLength(1);
  });
});

describe("umschliessen", () => {
  const faelle = [
    ["deploy", 0, []], ["deploy", 1, ["deploy-fehlgeschlagen", "rueckweg"]],
    ["deploy", 8, ["deploy-fehlgeschlagen", "rueckweg-fehlgeschlagen"]], ["deploy", 2, []],
    ["sicherung", 1, ["sicherung-fehlgeschlagen"]], ["sicherung", 75, []],
  ];
  it.each(faelle)("%s mit Rückgabe %i", (art, code, erwartet) => {
    const u = umgebung(scharf);
    const r = u.lauf("umschliessen", art, "--", "bash", "-c", `echo ausgabe; exit ${code}`);
    expect(r.status).toBe(code);
    expect(r.stdout).toBe("ausgabe\n");
    expect(u.betreffe()).toEqual(erwartet.map((k) => `KRITISCH: ${k}`));
  });

  it.each([3, 4, 5, 7])("N1: Rückgabe %i ist ein Abbruch vor dem Wechsel", (code) => {
    const u = umgebung(scharf);
    expect(u.lauf("umschliessen", "deploy", "--", "bash", "-c", `exit ${code}`).status).toBe(code);
    expect(u.betreffe()).toEqual(["WARNUNG: deploy-abgebrochen"]);
  });

  it("meldet beim Trockenlauf der Auslieferung nichts", () => {
    const u = umgebung(scharf);
    expect(u.lauf("umschliessen", "deploy", "--", "bash", "-c", "exit 4", "x", "--trocken").status).toBe(4);
    expect(u.betreffe()).toEqual([]);
  });

  it("jede im Skript verwendete Detailkennung hat einen festen Text", () => {
    const s = readFileSync(SKRIPT, "utf8");
    const liste = s.match(/DETAIL_KENNUNGEN=\(([^)]*)\)/)[1].trim().split(/\s+/);
    const u = umgebung();
    for (const k of liste) expect(u.lauf("ereignis", k).status, k).toBe(0);
  });
});

it("die Detailabfrage im Container gibt nur Namen und Stufenursachen aus", () => {
  const js = readFileSync(SKRIPT, "utf8").match(/^DETAIL_JS='(.*)'$/m)[1];
  const detail = { pruefungen: {
    ablage: { stufe: "ok" }, platz: { stufe: "warnung", text: "GEHEIMTEXT" },
    fehler: { stufe: "warnung", ursachen: ["5xx"] }, zustellung: { stufe: "warnung", mail: { konfiguration: 1 } },
  } };
  const vor = `globalThis.fetch=async()=>({json:async()=>(${JSON.stringify(detail)})});`;
  const r = spawnSync("node", ["-e", vor + js], { encoding: "utf8", timeout: 20000 });
  expect(r.stdout).toBe("pruefung platz\npruefung fehler\nursache 5xx\npruefung zustellung\nursache zustellschluessel\nende\n");
});

describe("Nacharbeit nach Review", () => {
  it("M1: ohne Sperre bleibt das Ereignis vorgemerkt, die Rückgabe kommt zügig", () => {
    const u = umgebung({ ...scharf, ALARM_SPERRE_S: "1" });
    mkdirSync(join(u.w, "zustand"));
    const beginn = Date.now();
    const r = spawnSync("bash", ["-c", 'exec 9>"$1/zustand/.sperre"; flock 9; bash "$2" umschliessen deploy -- bash -c "exit 1" 9>&-', "x", u.w, SKRIPT],
      { encoding: "utf8", timeout: 30000, ...u.optionen });
    expect(r.status).toBe(1);
    expect(Date.now() - beginn).toBeLessThan(15000);
    expect(u.betreffe()).toEqual([]);
    u.lauf("pruefen");
    expect(u.betreffe().sort()).toEqual(["KRITISCH: deploy-fehlgeschlagen", "KRITISCH: rueckweg"]);
  });

  it("M2: der umschlossene Befehl behält umask, LC_ALL und Standardeingabe", () => {
    const u = umgebung();
    const befehl = 'umask 022; LC_ALL=de_DE.UTF-8 bash "$0" umschliessen sicherung -- bash -c \'umask; echo "${LC_ALL-leer}"; cat\' 2>/dev/null; '
      + 'unset LC_ALL; bash "$0" umschliessen sicherung -- bash -c \'echo "${LC_ALL-leer}"\' </dev/null';
    const r = spawnSync("bash", ["-c", befehl, SKRIPT], { encoding: "utf8", timeout: 30000, input: "eingabe\n", ...u.optionen });
    expect(r.stdout).toBe("0022\nde_DE.UTF-8\neingabe\nleer\n");
  });

  it.each([
    ["SIGTERM", 'trap "echo bekommen; exit 143" TERM', 143, "bekommen\n"],
    ["SIGINT", 'trap "echo bekommen; exit 130" INT', 130, "bekommen\n"],
    ["SIGHUP", 'trap "echo bekommen; exit 129" HUP', 129, "bekommen\n"],
    ["SIGTERM", ":", 143, ""],
  ])("M3: %s wird weitergereicht und gemeldet (%s)", async (signal, vorbereitung, code, danach) => {
    const u = umgebung(scharf);
    const skript = `${vorbereitung}; echo bereit; for i in $(seq 100); do sleep 0.1 >/dev/null 2>&1; done`;
    const kind = spawn("bash", [SKRIPT, "umschliessen", "sicherung", "--", "bash", "-c", skript], { ...u.optionen, timeout: 20000 });
    let aus = "";
    const ende = new Promise((fertig) => kind.on("close", fertig));
    kind.stdout.on("data", (d) => { if (!aus) setTimeout(() => kind.kill(signal), 100); aus += d; });
    expect(await ende).toBe(code);
    expect(aus).toBe(`bereit\n${danach}`);
    expect(u.betreffe()).toEqual(["KRITISCH: sicherung-fehlgeschlagen"]);
  }, 30000);

  it("N2: eine für andere lesbare Konfiguration wird verworfen", () => {
    const u = umgebung(scharf);
    chmodSync(join(u.w, "alarm.env"), 0o666);
    const r = u.lauf("ereignis", "rueckweg");
    expect(r.stderr).toContain("Datei verworfen");
    expect(r.stderr).toContain("TROCKENLAUF");
    expect(u.betreffe()).toEqual([]);
  });

  it("N2: ungültige URL und ungültiger Containername werden nicht verwendet", () => {
    const u = umgebung({ ...scharf, ALARM_GESUND_URL: "-o/tmp/x", ALARM_CONTAINER: "--help" });
    const r = u.lauf("pruefen");
    expect(r.status).not.toBe(0);
    expect(u.lies("argv")).toContain("https://app.centric-dienstplanung.de/gesund");
    expect(u.lies("argv")).not.toContain("/tmp/x");
    expect(r.stderr).toContain("ALARM_CONTAINER ungültig");
    expect(u.lies("ping")).toBe("");
  });

  it("N3: ein flatternder Ausfall wird gemeldet, ohne sofortige Entwarnung", () => {
    const u = umgebung({ ...scharf, ALARM_MINDESTABSTAND_S: "1" });
    for (const code of ["503", "200", "503", "200", "503", "200"]) { u.datei("http", code); u.lauf("pruefen"); }
    expect(u.betreffe()).toEqual(["KRITISCH: produktion-ausfall"]);
    u.lauf("pruefen");
    expect(u.betreffe()).toEqual(["KRITISCH: produktion-ausfall", "ENTWARNUNG: produktion-ausfall"]);
  });

  it("N3: status.json mit Warnung wird gemeldet", () => {
    const u = umgebung(scharf);
    u.datei("status.json", '{"art":"sicherung","ergebnis":"warnung"}');
    u.lauf("pruefen");
    expect(u.betreffe()).toEqual(["WARNUNG: sicherung-warnung"]);
  });
});

describe("Zahlenwerte der Konfiguration", () => {
  const bereiche = {
    ALARM_SCHWELLE: [1, 30], ALARM_FLATTER_FENSTER: [1, 30], ALARM_FLATTER_TREFFER: [1, 30],
    ALARM_WIEDERHOLUNG_S: [1, 604800], ALARM_MINDESTABSTAND_S: [1, 604800], ALARM_EREIGNIS_SPERRE_S: [1, 86400],
    ALARM_SICHERUNG_MAX_H: [1, 720], ALARM_PLATTE_WARNUNG: [1, 100], ALARM_PLATTE_KRITISCH: [1, 100],
    ALARM_SPEICHER_MIN_PROZENT: [1, 99], ALARM_SPERRE_S: [1, 60],
  };
  // Nachbarwerte, damit am Grenzwert keine Beziehungsregel verletzt ist
  const passend = (name, wert) => ({
    ...(name === "ALARM_FLATTER_FENSTER" ? { ALARM_SCHWELLE: 1, ALARM_FLATTER_TREFFER: 1 } : {}),
    ...(name === "ALARM_SCHWELLE" || name === "ALARM_FLATTER_TREFFER" ? { ALARM_FLATTER_FENSTER: 30 } : {}),
    ...(name === "ALARM_PLATTE_WARNUNG" ? { ALARM_PLATTE_KRITISCH: 100 } : {}),
    ...(name === "ALARM_PLATTE_KRITISCH" ? { ALARM_PLATTE_WARNUNG: 1 } : {}),
    [name]: wert,
  });
  const abgewiesen = (konfig, name) => {
    const u = umgebung({ ...scharf, ...konfig });
    const r = u.lauf("pruefen");
    expect(r.status, JSON.stringify(konfig)).toBe(1);
    expect(r.stderr).toMatch(new RegExp(`Konfiguration abgewiesen: .*${name}`));
    expect(u.lies("argv")).toBe("");
    expect(u.lies("ping")).toBe("");
  };

  it.each(Object.entries(bereiche))("%s: jede ungültige Form wird abgewiesen", (name, [min, max]) => {
    for (const wert of ["", "abc", "1.5", "2 ", "+2", "-1", String(min - 1), String(max + 1), "99999999999999999999"]) {
      abgewiesen({ [name]: wert }, name);
    }
  });

  it.each(Object.entries(bereiche))("%s: die Grenzwerte gelten", (name, [min, max]) => {
    // Warnung < Kritisch: der jeweils äußerste mögliche Wert
    const grenzen = [name === "ALARM_PLATTE_KRITISCH" ? 2 : min, name === "ALARM_PLATTE_WARNUNG" ? 99 : max];
    for (const wert of grenzen) {
      const u = umgebung({ ...scharf, ...passend(name, wert) });
      const r = u.lauf("pruefen");
      expect(r.stderr, `${name}=${wert}`).not.toContain("abgewiesen");
      expect(r.status).toBe(0);
      expect(u.lies("ping")).toContain(PING);
    }
  });

  it.each([
    [{ ALARM_SCHWELLE: 7 }, "ALARM_SCHWELLE darf ALARM_FLATTER_FENSTER"],
    [{ ALARM_SCHWELLE: 3, ALARM_FLATTER_FENSTER: 2, ALARM_FLATTER_TREFFER: 2 }, "ALARM_SCHWELLE darf ALARM_FLATTER_FENSTER"],
    [{ ALARM_FLATTER_FENSTER: 2 }, "ALARM_FLATTER_TREFFER darf ALARM_FLATTER_FENSTER"],
    [{ ALARM_PLATTE_WARNUNG: 95 }, "ALARM_PLATTE_WARNUNG muss kleiner"],
  ])("ungültige Kombination %o", (konfig, text) => abgewiesen(konfig, text));

  it("Schwelle gleich Fenster ist gültig", () => {
    const u = umgebung({ ...scharf, ALARM_SCHWELLE: 6 });
    expect(u.lauf("pruefen").status).toBe(0);
  });

  it.each(["export ALARM_SCHWELLE=2", "  ALARM_SCHWELLE=2", "ALARM_SCHWELLE =2", "ALARM_SCHWELLE"])("weist die Zeile %j ab", (zeile) => {
    const u = umgebung(scharf);
    u.datei("alarm.env", u.lies("alarm.env") + zeile + "\n");
    const r = u.lauf("pruefen");
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("ALARM_SCHWELLE steht nicht in der Form");
  });

  it("der umschlossene Befehl läuft trotzdem; die Meldung folgt nach der Korrektur", () => {
    const u = umgebung({ ...scharf, ALARM_SCHWELLE: "0" });
    expect(u.lauf("ereignis", "probe").status).toBe(1);
    const r = u.lauf("umschliessen", "deploy", "--", "bash", "-c", "echo ausgabe; exit 8");
    expect(r.status).toBe(8);
    expect(r.stdout).toBe("ausgabe\n");
    expect(u.lauf("umschliessen", "sicherung", "--", "true").status).toBe(0);
    expect(u.betreffe()).toEqual([]);
    u.datei("alarm.env", u.lies("alarm.env").replace("ALARM_SCHWELLE=0", "ALARM_SCHWELLE=2"));
    expect(u.lauf("pruefen").status).toBe(0);
    expect(u.betreffe()).toEqual(expect.arrayContaining(["KRITISCH: deploy-fehlgeschlagen", "KRITISCH: rueckweg-fehlgeschlagen"]));
  });
});

describe("W233: volle Platte, Neustart, falsche Entwarnungen", () => {
  const sofort = { ...scharf, ALARM_SCHWELLE: "1" };
  const laeufe = (u, n, dateien = {}) => {
    for (const [name, inhalt] of Object.entries(dateien)) u.datei(name, inhalt);
    let r;
    for (let i = 0; i < n; i++) r = u.lauf("pruefen");
    return r;
  };

  it("nicht schreibbarer Zustand: Alarm kommt einmal, kein Lebenszeichen, Entwarnung nach der Rückkehr", () => {
    const u = umgebung({ ...scharf, ALARM_MINDESTABSTAND_S: "1" });
    laeufe(u, 1);
    u.datei("ping", "");
    // /dev/null/x ist nie anlegbar: steht für ein Dateisystem ohne Platz oder Inodes
    const gut = u.lies("alarm.env");
    u.datei("alarm.env", gut.replace(/ALARM_ZUSTAND_VERZ=.*/, "ALARM_ZUSTAND_VERZ=/dev/null/x"));
    expect(laeufe(u, 3, { belegt: "99" }).status).toBe(1);
    expect(u.betreffe()).toEqual(["KRITISCH: platte-kritisch"]);
    expect(u.lies("ping")).toBe("");
    u.datei("alarm.env", gut);
    expect(laeufe(u, 2, { belegt: "10" }).status).toBe(0);
    expect(u.betreffe()).toEqual(["KRITISCH: platte-kritisch", "ENTWARNUNG: platte-kritisch"]);
  });

  // Verzeichnis ohne Schreibrecht: neue Dateien scheitern, vorhandene Lagen bleiben lesbar (wie bei voller Platte).
  it.skipIf(process.getuid?.() === 0)("volle Platte mit vorhandenem Zustand: Alarm kommt trotzdem", () => {
    const u = umgebung(scharf);
    laeufe(u, 1);
    chmodSync(join(u.w, "zustand", "echt"), 0o500);
    try {
      expect(laeufe(u, 3, { belegt: "99" }).status).toBe(1);
      expect(u.betreffe()).toEqual(["KRITISCH: platte-kritisch"]);
    } finally { chmodSync(join(u.w, "zustand", "echt"), 0o700); }
  });

  it("der Versand legt nichts im Zustandsverzeichnis ab", () => {
    const u = umgebung(scharf);
    expect(readFileSync(SKRIPT, "utf8")).not.toContain("mktemp");
    expect(u.lauf("ereignis", "probe").status).toBe(0);
    expect(() => JSON.parse(u.lies("mails"))).not.toThrow();
  });

  it.each([
    ["zurückgesetzter Zähler", "running healthy 3 false abc T1", "running healthy 2 false abc T2"],
    ["nur neue Startzeit", "running healthy 0 false abc T1", "running healthy 0 false abc T2"],
  ])("Neustart nach dem Hochfahren: %s", (_, vorher, nachher) => {
    const u = umgebung(scharf);
    laeufe(u, 1, { inspect: vorher });
    laeufe(u, 2, { inspect: nachher });
    expect(u.betreffe()).toEqual(["WARNUNG: container-neustart"]);
  });

  it("OOM mit automatischem Neustart zwischen zwei Läufen wird gemeldet", () => {
    const u = umgebung(scharf);
    laeufe(u, 1);
    laeufe(u, 1, { inspect: "running healthy 1 false abc T2", events: "oom\n" });
    expect(u.betreffe()).toEqual(["WARNUNG: container-neustart", "KRITISCH: speicher-oom"]);
  });

  it.each([
    ["Platte wird voller", "belegt", "90", "99", ["platte-warnung", "platte-kritisch"]],
    ["Platte unlesbar", "belegt", "99", "?", ["platte-kritisch", "platte-nicht-lesbar"]],
    ["Sicherungsstatus unlesbar", "status.json", '{"ergebnis":"fehler"}', "", ["sicherung-letzter-lauf"]],
    ["Warnung wird Fehler", "status.json", '{"ergebnis":"warnung"}', '{"ergebnis":"fehler"}', ["sicherung-warnung", "sicherung-letzter-lauf"]],
    ["Container startet noch", "inspect", "running unhealthy 0 false abc T1", "running starting 0 false abc T1", ["container-unhealthy"]],
  ])("keine Entwarnung: %s", (_, datei, vorher, nachher, kennungen) => {
    const u = umgebung(sofort);
    laeufe(u, 1, { [datei]: vorher });
    laeufe(u, 2, { [datei]: nachher });
    expect(u.betreffe().map((b) => b.split(": ")[1])).toEqual(kennungen);
    expect(u.lies("mails")).not.toContain("ENTWARNUNG");
  });
});
