/* W227: Host-Alarmierung (deploy/alarm/alarm.sh) mit Stubs für curl, docker, df — kein Netz, kein Versand. */
import { describe, it, expect, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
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
if [[ $1 == inspect ]]; then cat $W/inspect 2>/dev/null || echo "running healthy 0 false abc"
else cat $W/detail 2>/dev/null || echo ende; fi`);
  stub("df", `printf 'kopf\\nx 100 1 1 %s%% /\\n' "$(cat ${w}/belegt 2>/dev/null || echo 10)"`);
  datei("meminfo", "MemTotal: 1000 kB\nMemAvailable: 500 kB\n");
  datei("letzte-erfolgreiche.json", `{"zeit":"${new Date().toISOString().slice(0, 19)}Z"}`);
  datei("resend.key", SCHLUESSEL + "\n");
  chmodSync(join(w, "resend.key"), rechte);
  const alle = {
    ALARM_VON: "alarm@beispiel.invalid", ALARM_AN: "betrieb@beispiel.invalid", ALARM_SCHLUESSEL_DATEI: join(w, "resend.key"),
    ALARM_ZUSTAND_VERZ: join(w, "zustand"), ALARM_SICHERUNG_VERZ: w, ALARM_MEMINFO: join(w, "meminfo"), ALARM_PFADE: "/", ...konfig,
  };
  datei("alarm.env", Object.entries(alle).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");
  const lauf = (...args) => spawnSync("bash", [SKRIPT, ...args], {
    encoding: "utf8", timeout: 30000,
    env: { PATH: `${bin}:${process.env.PATH}`, HOME: w, ALARM_KONFIG: join(w, "alarm.env") },
  });
  const betreffe = () => [...lies("mails").matchAll(/"subject":"\[CENTRIC\] ([^"]+)"/g)].map((m) => m[1]);
  return { w, lauf, datei, lies, betreffe };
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
    expect(r.stderr).toContain("ist keine Zahl");
    expect(u.lies("mails")).toBe("");
  });
});

describe("Prüfungen und Entprellung", () => {
  it("meldet einen Ausfall erst beim zweiten Lauf, nur einmal, danach Entwarnung", () => {
    const u = umgebung({ ...scharf, ALARM_MINDESTABSTAND_S: "0" });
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
    ["deploy", 8, ["deploy-fehlgeschlagen", "rueckweg-fehlgeschlagen"]], ["deploy", 4, ["deploy-fehlgeschlagen"]],
    ["sicherung", 1, ["sicherung-fehlgeschlagen"]], ["sicherung", 75, []],
  ];
  it.each(faelle)("%s mit Rückgabe %i", (art, code, erwartet) => {
    const u = umgebung(scharf);
    const r = u.lauf("umschliessen", art, "--", "bash", "-c", `echo ausgabe; exit ${code}`);
    expect(r.status).toBe(code);
    expect(r.stdout).toBe("ausgabe\n");
    expect(u.betreffe()).toEqual(erwartet.map((k) => `KRITISCH: ${k}`));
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
