// zeit-ok: Die Uhr dient nur zur Bildung relativer Zeitstempel (vor 5 Minuten, 2 Stunden) für Lageberichte und zum Abstandsvergleich; kein Test hängt von einem festen Zeitpunkt ab.
/* ==========================================================================
   Sicherungsalarm: die zwei Hüllskripte (werkzeug/sicherung-alarm/server-lauf.sh und lenovo-lauf.sh) mit Attrappen

   Weder Docker noch Server noch Netz: `docker`, `rsync`, `systemctl` und `powershell` sind Attrappen, die ihre Aufrufe
   aufzeichnen. Geprüft wird, was die Skripte tun und lassen:
   - Server: Bild der laufenden Anwendung, gehärteter Einwegbehälter (schreibgeschützt, ohne Rechte, ohne Netzwerkwechsel,
     ohne Docker-Socket), Statusverzeichnis nur lesend, Zugangsdaten nur als Name (nie als Wert in der Befehlszeile),
     Lagebericht erst nach Prüfung und atomar in das Repository, Fristüberschreitung, Konfigurationsfehler,
   - Lenovo: nur lesender Abruf genau einer Datei mit restriktivem SSH, Toter-Mann-Meldung, Notfall ohne Werkzeug.

   Aufruf: npx vitest run pruefungen/sicherung-alarm-skripte.test.js
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, mkdir, readFile, writeFile, rm, chmod, readdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import * as A from "../werkzeug/sicherung-alarm.mjs";

const SERVER = path.resolve("werkzeug/sicherung-alarm/server-lauf.sh");
const LENOVO = path.resolve("werkzeug/sicherung-alarm/lenovo-lauf.sh");
const WERKZEUG = path.resolve("werkzeug/sicherung-alarm.mjs");
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const MIN = 60000, H = 3600000;
const PW = "Pa$$wort-GEHEIM-4711";

/* Zeitgrenze: Jeder Test startet mehrere Hüllskripte (bash, jq, flock, node) nacheinander. Unter hoher paralleler Last
   (mehrere Prüfläufe, Browser, Lastmessung gleichzeitig) reicht die Standardgrenze von 5 s nicht; die Tests selbst
   sind zeitunabhängig (keine Wartezeiten, außer dem ausdrücklichen Fristtest). Ursache eines einmaligen Ausfalls unter Last,
   nicht nachgestellt (6 Läufe unter 42 fremden Rechenprozessen auf 14 Kernen: 0,1 bis 0,7 s je Test). */
vi.setConfig({ testTimeout: 60000 });

let dir, bin;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "alarm-skripte-"));
  bin = path.join(dir, "bin");
  await mkdir(bin);
});
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

const skript = async (name, inhalt) => { const p = path.join(bin, name); await writeFile(p, inhalt, { mode: 0o755 }); return p; };
const lesen = (...p) => readFile(path.join(dir, ...p), "utf8");
const gibt = async (...p) => { try { await stat(path.join(dir, ...p)); return true; } catch { return false; } };

/* ------------------------------------------------------------ Server */

const DOCKER = `#!/usr/bin/env bash
# Attrappe: zeichnet Aufrufe auf. inspect: Bild; run: legt den Lagebericht in das eingehängte Zustandsverzeichnis.
LOG="$ATTRAPPE_DIR/docker.log"
if [[ "$1" == inspect ]]; then
  [[ -n "\${ATTRAPPE_BILD:-}" ]] && { echo "$ATTRAPPE_BILD"; exit 0; }
  exit 1
fi
if [[ "$1" == rm ]]; then echo "rm $*" >>"$LOG"; exit 0; fi
# Prüfung, ob das Bild das Prüfmodul der Schlüssel enthält (docker run ... --entrypoint test <Bild> -f <Pfad>)
if [[ " $* " == *" --entrypoint test "* ]]; then printf '%s\\n' "$@" >"$ATTRAPPE_DIR/modulprobe.argv"; exit "\${ATTRAPPE_MODUL_RC:-0}"; fi
printf '%s\\n' "$@" >"$ATTRAPPE_DIR/run.argv"
echo "run" >>"$LOG"
# Umgebung des Prozesses: nur Namen und „Wert gleich erwartet“, nie der Wert
for n in CENTRIC_SMTP_PASSWORT CENTRIC_SMTP_HOST CENTRIC_MAIL_WEG CENTRIC_ABLAGE ALARM_AN; do
  if [[ -n "\${!n+x}" ]]; then echo "$n=gesetzt" >>"$ATTRAPPE_DIR/run.env"; fi
done
[[ "\${CENTRIC_SMTP_PASSWORT:-}" == "$ERWARTET_PW" ]] && echo "PW=gleich" >>"$ATTRAPPE_DIR/run.env"
# Zustandsverzeichnis finden (-v <host>:/zustand)
Z=""; prev=""
for a in "$@"; do [[ "$prev" == -v && "$a" == *:/zustand ]] && Z="\${a%%:/zustand}"; prev="$a"; done
[[ -n "$Z" && -n "\${ATTRAPPE_LAGEBERICHT:-}" ]] && printf '%s' "$ATTRAPPE_LAGEBERICHT" >"$Z/lagebericht.json"
[[ -n "\${ATTRAPPE_SCHLAF:-}" ]] && sleep "$ATTRAPPE_SCHLAF"
exit "\${ATTRAPPE_RC:-0}"
`;

async function serverAufbau(konfig = {}, { envDatei = true, werkzeug = true } = {}) {
  const a = path.join(dir, "alarm");
  await mkdir(path.join(a, "werkzeug"), { recursive: true });
  if (werkzeug) await writeFile(path.join(a, "werkzeug", "sicherung-alarm.mjs"), "// attrappe\n");
  await mkdir(path.join(dir, "sicherung"), { recursive: true });
  await mkdir(path.join(dir, "repo"), { recursive: true });
  await writeFile(path.join(dir, "repo", "config"), "x");
  if (envDatei) await writeFile(path.join(dir, "prod.env"), [
    "NODE_ENV=production", "CENTRIC_PFEFFER=pfeffer-darf-nie-weitergegeben-werden", "CENTRIC_MAIL_WEG=smtp", "CENTRIC_SMTP_HOST=smtp.beispiel.test",
    "CENTRIC_SMTP_PORT=465", "CENTRIC_SMTP_BENUTZER=dienst@beispiel.test", `CENTRIC_SMTP_PASSWORT=${PW}`, "CENTRIC_SMTP_ABSENDER=dienst@beispiel.test", "CENTRIC_ABLAGE=dateien", "RESEND_API_KEY=", ""].join("\n"), { mode: 0o600 });
  const docker = await skript("docker", DOCKER);
  const k = { ALARM_STATUS_VERZ: path.join(dir, "sicherung"), ALARM_PROD_ENV: path.join(dir, "prod.env"), ALARM_REPO: path.join(dir, "repo"), ...konfig };
  await writeFile(path.join(a, "sicherung-alarm.env"), Object.entries(k).map(([n, w]) => `${n}=${w}`).join("\n") + "\n", { mode: 0o600 });
  return { a, docker };
}
const sLauf = (docker, args = [], env = {}) => spawnSync("bash", [SERVER, ...args], { encoding: "utf8",
  env: { PATH: `${bin}:${process.env.PATH}`, HOME: dir, ALARM_VERZ: path.join(dir, "alarm"), ALARM_DOCKER: docker, ATTRAPPE_DIR: dir, ERWARTET_PW: PW, ...env } });
const argv = async () => (await lesen("run.argv")).split("\n").filter((x) => x !== "");

describe("server-lauf.sh", () => {
  it("Trockenlauf: Einwegbehälter gehärtet, Status nur lesend, keine Zugangsdaten, kein Senden, kein Datenzugriff", async () => {
    const { docker } = await serverAufbau({ ALARM_SENDEN: "nein", ALARM_SCHLUESSEL: "nein" });
    const r = sLauf(docker, [], { ATTRAPPE_BILD: "sha256:" + "a".repeat(64) });
    expect(r.status, r.stderr).toBe(0);
    const v = await argv();
    for (const f of ["--rm", "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--pull", "never", "--memory", "--pids-limit"]) expect(v, f).toContain(f);
    for (const verboten of ["--privileged", "--network", "--net", "--cap-add", "--pid", "--ipc", "--device"]) expect(v).not.toContain(verboten);
    expect(v.join(" ")).not.toMatch(/docker\.sock|--network=|--privileged/);
    expect(v).toContain("sha256:" + "a".repeat(64));
    const mounts = v.filter((x, i) => v[i - 1] === "-v");
    expect(mounts).toContain(`${path.join(dir, "sicherung")}:/status:ro`);
    expect(mounts).toContain(`${path.join(dir, "alarm", "werkzeug")}:/alarm:ro`);
    expect(mounts.filter((m) => !m.endsWith(":ro"))).toEqual([`${path.join(dir, "alarm", "sicherung-zustand")}:/zustand`]);
    expect(v).not.toContain("--senden");
    expect(v.join("\n")).not.toMatch(/SMTP|ALARM_AN|CENTRIC_DATEN|\/daten/);
    expect(await gibt("run.env"), "keine Zugangsdaten in der Umgebung des Behälters").toBe(false);
    expect(v.slice(-8)).toEqual(["--entrypoint", "node", "sha256:" + "a".repeat(64), "/alarm/sicherung-alarm.mjs", "server", "--status-verz", "/status", "--zustand-verz"].slice(0, 0).concat(
      ["node", "sha256:" + "a".repeat(64), "/alarm/sicherung-alarm.mjs", "server", "--status-verz", "/status", "--zustand-verz", "/zustand"]));
  });

  it("Senden: Zugangsdaten nur als Name in der Befehlszeile, Wert nur in der Umgebung; Pfeffer und fremde Namen nie", async () => {
    const { docker } = await serverAufbau({ ALARM_SENDEN: "ja", ALARM_AN: "betreiber@beispiel.test", ALARM_SCHLUESSEL: "nein" });
    const r = sLauf(docker, [], { ATTRAPPE_BILD: "sha256:" + "b".repeat(64) });
    expect(r.status, r.stderr).toBe(0);
    const v = await argv();
    const alles = v.join("\n");
    expect(alles).not.toContain(PW);
    expect(alles).not.toContain("pfeffer-darf-nie");
    expect(alles).not.toMatch(/PFEFFER|NODE_ENV|RESEND/);
    for (const n of ["ALARM_AN", "CENTRIC_SMTP_PASSWORT", "CENTRIC_SMTP_HOST", "CENTRIC_MAIL_WEG"]) {
      const i = v.indexOf(n);
      expect(i, n).toBeGreaterThan(0);
      expect(v[i - 1], `${n} ohne Wert`).toBe("-e");
    }
    expect(v).toContain("ALARM_POST_MODUL=/app/server/lib/post-smtp.mjs");
    expect(v).toContain("--senden");
    const env = await lesen("run.env");
    expect(env).toContain("CENTRIC_SMTP_PASSWORT=gesetzt");
    expect(env).toContain("PW=gleich");
    expect(env).not.toContain(PW);
    expect(r.stdout + r.stderr).not.toContain(PW);
    expect(env).not.toMatch(/PFEFFER/);
  });

  it("OP-05/14: zwei kommagetrennte Empfänger werden nur über Umgebung übergeben, nie in Befehlszeile oder Protokoll", async () => {
    const { docker } = await serverAufbau({ ALARM_SENDEN: "ja", ALARM_AN: "prim@beispiel.test, sek@beispiel.test", ALARM_SCHLUESSEL: "nein" });
    const r = sLauf(docker, [], { ATTRAPPE_BILD: "sha256:" + "b".repeat(64) });
    expect(r.status, r.stderr).toBe(0);
    const v = await argv();
    expect(v.join("\n")).not.toContain("prim@beispiel.test");
    expect(v.join("\n")).not.toContain("sek@beispiel.test");
    expect(r.stdout + r.stderr).not.toContain("prim@beispiel.test");
    expect(r.stdout + r.stderr).not.toContain("sek@beispiel.test");
    expect(v[v.indexOf("ALARM_AN") - 1]).toBe("-e");
  });

  it("Probe: --probe und --senden; ohne Empfänger Rückgabe 2 und kein Behälter", async () => {
    const { docker } = await serverAufbau({ ALARM_SENDEN: "nein", ALARM_AN: "betreiber@beispiel.test" });
    expect(sLauf(docker, ["probe"], { ATTRAPPE_BILD: "sha256:" + "a".repeat(64) }).status).toBe(0);
    const v = await argv();
    expect(v).toContain("--probe");
    expect(v).toContain("--senden");
    const { docker: d2 } = await serverAufbau({ ALARM_SENDEN: "nein" });
    await rm(path.join(dir, "run.argv"));
    expect(sLauf(d2, ["probe"], { ATTRAPPE_BILD: "sha256:" + "a".repeat(64) }).status).toBe(2);
    expect(await gibt("run.argv")).toBe(false);
  });

  it("Schlüsselprüfung ist Standard und mit Pflicht: Daten und Zustand der Anwendung nur lesend eingehängt, wenn das Bild das Modul enthält", async () => {
    await mkdir(path.join(dir, "daten")); await mkdir(path.join(dir, "zst"));
    const { docker } = await serverAufbau({ ALARM_DATEN: path.join(dir, "daten"), ALARM_ZUSTAND_APP: path.join(dir, "zst") });
    expect(sLauf(docker, [], { ATTRAPPE_BILD: "sha256:" + "a".repeat(64) }).status).toBe(0);
    const v = await argv();
    const mounts = v.filter((x, i) => v[i - 1] === "-v");
    expect(mounts).toContain(`${path.join(dir, "daten")}:/daten:ro`);
    expect(mounts).toContain(`${path.join(dir, "zst")}:/zustand-app:ro`);
    expect(mounts.filter((m) => !m.endsWith(":ro")).length).toBe(1);
    expect(v).toContain("--schluessel-modul");
    expect(v).toContain("--schluessel-pflicht");
    expect(v).toContain("/app/server/lib/sicherungsschluessel-ablauf.mjs");
    expect(v).toContain("CENTRIC_DATEN=/daten");
    // die Vorprüfung des Bildes: ohne Netz, ohne Mounts, ohne Zugangsdaten
    const p = (await lesen("modulprobe.argv")).split("\n").filter(Boolean);
    expect(p).toEqual(expect.arrayContaining(["--network", "none", "--read-only", "--cap-drop", "ALL", "--entrypoint", "test", "-f", "/app/server/lib/sicherungsschluessel-ablauf.mjs"]));
    expect(p).not.toContain("-v"); // kollision-ok: p ist eine Argumentliste (Array), toContain vergleicht ganze Elemente, keine Teilzeichenfolge
    expect(p).not.toContain("-e"); // kollision-ok: p ist eine Argumentliste (Array), toContain vergleicht ganze Elemente, keine Teilzeichenfolge
  });

  it("Übergang: enthält das Bild das Prüfmodul (noch) nicht, bleibt die Pflicht (Meldung statt Schweigen), aber Daten und Zustand werden gar nicht eingehängt", async () => {
    await mkdir(path.join(dir, "daten")); await mkdir(path.join(dir, "zst"));
    const { docker } = await serverAufbau({ ALARM_DATEN: path.join(dir, "daten"), ALARM_ZUSTAND_APP: path.join(dir, "zst") });
    expect(sLauf(docker, [], { ATTRAPPE_BILD: "sha256:" + "a".repeat(64), ATTRAPPE_MODUL_RC: "1" }).status).toBe(0);
    const v = await argv();
    expect(v).toContain("--schluessel-pflicht");
    expect(v).toContain("--schluessel-modul");
    expect(v.join("\n")).not.toMatch(/\/daten|zustand-app|CENTRIC_DATEN/);
  });

  it("jeder Fall ohne Einhängung wird im Protokoll genannt (Übergang: Prüfmodul nicht im Bild; sonst: Verzeichnis fehlt)", async () => {
    await mkdir(path.join(dir, "daten")); await mkdir(path.join(dir, "zst"));
    const { docker } = await serverAufbau({ ALARM_DATEN: path.join(dir, "daten"), ALARM_ZUSTAND_APP: path.join(dir, "zst") });
    const ohneModul = sLauf(docker, [], { ATTRAPPE_BILD: "sha256:" + "a".repeat(64), ATTRAPPE_MODUL_RC: "1" });
    expect(ohneModul.stderr).toMatch(/Prüfmodul im Bild nicht gefunden/);
    const mitModul = sLauf(docker, [], { ATTRAPPE_BILD: "sha256:" + "a".repeat(64) });
    expect(mitModul.stderr).not.toMatch(/nicht gefunden|fehlt/);
    await rm(path.join(dir, "zst"), { recursive: true });
    const ohneVerz = sLauf(docker, [], { ATTRAPPE_BILD: "sha256:" + "a".repeat(64) });
    expect(ohneVerz.stderr).toMatch(/Daten- oder Zustandsverzeichnis der Anwendung fehlt/);
  });

  it("fehlende Verzeichnisse werden nie eingehängt (Docker würde sie als root anlegen); Pflicht bleibt", async () => {
    const { docker } = await serverAufbau({ ALARM_DATEN: path.join(dir, "gibt-es-nicht"), ALARM_ZUSTAND_APP: path.join(dir, "auch-nicht") });
    expect(sLauf(docker, [], { ATTRAPPE_BILD: "sha256:" + "a".repeat(64) }).status).toBe(0);
    const v = await argv();
    expect(v.join("\n")).not.toMatch(/gibt-es-nicht|auch-nicht/);
    expect(v).toContain("--schluessel-pflicht");
    expect(await gibt("gibt-es-nicht")).toBe(false);
  });

  it("ALARM_SCHLUESSEL=nein schaltet die Prüfung ausdrücklich ab: kein Modul, keine Pflicht, kein Datenzugriff", async () => {
    const { docker } = await serverAufbau({ ALARM_SCHLUESSEL: "nein" });
    expect(sLauf(docker, [], { ATTRAPPE_BILD: "sha256:" + "a".repeat(64) }).status).toBe(0);
    const v = await argv();
    expect(v).not.toContain("--schluessel-modul");
    expect(v).not.toContain("--schluessel-pflicht");
    expect(await gibt("modulprobe.argv")).toBe(false);
  });

  it("Bild: das der laufenden Anwendung; sonst ALARM_IMAGE; sonst Rückgabe 5, kein Behälter", async () => {
    const { docker } = await serverAufbau({ ALARM_IMAGE: "centric-dp:0123abcd" });
    expect(sLauf(docker, []).status).toBe(0);
    expect(await argv()).toContain("centric-dp:0123abcd");
    const { docker: d2 } = await serverAufbau({});
    await rm(path.join(dir, "run.argv"));
    const r = sLauf(d2, []);
    expect(r.status).toBe(5);
    expect(await gibt("run.argv")).toBe(false);
    expect(r.stderr).toContain("kein Anwendungsbild");
  });

  it("Konfigurationsfehler: Rechte, Verweis, unbekannte Werte, fehlendes Werkzeug: Rückgabe 2, nichts gestartet", async () => {
    const f = async (konfig, opt, vorher) => {
      const { docker, a } = await serverAufbau(konfig, opt);
      if (vorher) await vorher(a);
      const r = sLauf(docker, [], { ATTRAPPE_BILD: "sha256:" + "a".repeat(64) });
      expect(r.status, JSON.stringify(konfig) + r.stderr).toBe(2);
      expect(await gibt("run.argv")).toBe(false);
      await rm(path.join(dir, "alarm"), { recursive: true, force: true });
    };
    await f({ ALARM_SENDEN: "vielleicht" });
    await f({ ALARM_SENDEN: "ja", ALARM_AN: "kein-at" });
    await f({ ALARM_SENDEN: "ja", ALARM_AN: "betreiber@beispiel.test," });
    await f({ ALARM_SENDEN: "ja", ALARM_AN: ",betreiber@beispiel.test" });
    await f({ ALARM_SENDEN: "ja", ALARM_AN: "betreiber@beispiel.test,,info@beispiel.test" });
    await f({ ALARM_SENDEN: "ja", ALARM_AN: "betreiber@beispiel.test, ,info@beispiel.test" });
    await f({ ALARM_SENDEN: "ja", ALARM_AN: "betreiber@beispiel.test,kein-at" });
    await f({ ALARM_SENDEN: "ja", ALARM_AN: "a@b.test,b@b.test,c@b.test,d@b.test,e@b.test,f@b.test" });
    await f({ ALARM_SENDEN: "ja" });
    await f({ ALARM_IMAGE: "ubuntu:latest" });
    await f({ ALARM_STATUS_VERZ: "../relativ" });
    await f({ ALARM_STATUS_VERZ: "/tmp/mit leerzeichen" });
    await f({ ALARM_CONTAINER: "x;rm -rf" });
    await f({ ALARM_FRIST_S: "0" });
    await f({}, { werkzeug: false });
    await f({}, {}, async (a) => chmod(path.join(a, "sicherung-alarm.env"), 0o644));
  });

  it("Lagebericht: nur mit ALARM_LAGEBERICHT_VEROEFFENTLICHEN=ja, nur gültiges JSON, nur in ein vorhandenes Repository, atomar", async () => {
    const bericht = JSON.stringify({ version: 1, art: "sicherung-lagebericht", zeit: "2026-12-15T07:00:00Z" });
    let { docker } = await serverAufbau({ ALARM_LAGEBERICHT_VEROEFFENTLICHEN: "nein" });
    expect(sLauf(docker, [], { ATTRAPPE_BILD: "sha256:" + "a".repeat(64), ATTRAPPE_LAGEBERICHT: bericht }).status).toBe(0);
    expect(await gibt("repo", "lagebericht.json")).toBe(false);

    await rm(path.join(dir, "alarm"), { recursive: true, force: true });
    ({ docker } = await serverAufbau({ ALARM_LAGEBERICHT_VEROEFFENTLICHEN: "ja" }));
    expect(sLauf(docker, [], { ATTRAPPE_BILD: "sha256:" + "a".repeat(64), ATTRAPPE_LAGEBERICHT: bericht }).status).toBe(0);
    expect(await lesen("repo", "lagebericht.json")).toBe(bericht);
    expect((await readdir(path.join(dir, "repo"))).sort(), "keine Zwischendatei bleibt").toEqual(["config", "lagebericht.json"]);
    expect((await stat(path.join(dir, "repo", "lagebericht.json"))).mode & 0o777).toBe(0o600);

    // ungültig: nicht veröffentlicht, der bisherige bleibt
    expect(sLauf(docker, [], { ATTRAPPE_BILD: "sha256:" + "a".repeat(64), ATTRAPPE_LAGEBERICHT: "{kaputt" }).status).toBe(0);
    expect(await lesen("repo", "lagebericht.json")).toBe(bericht);
    // kein Repository (config fehlt): nichts geschrieben
    await rm(path.join(dir, "repo", "config"));
    await rm(path.join(dir, "repo", "lagebericht.json"));
    sLauf(docker, [], { ATTRAPPE_BILD: "sha256:" + "a".repeat(64), ATTRAPPE_LAGEBERICHT: bericht });
    expect(await gibt("repo", "lagebericht.json")).toBe(false);
  });

  it("Versandfehler (Rückgabe 3) wird weitergegeben, der Lagebericht trotzdem veröffentlicht; Rückgabe 4 nicht", async () => {
    const bericht = JSON.stringify({ version: 1 });
    const { docker } = await serverAufbau({ ALARM_LAGEBERICHT_VEROEFFENTLICHEN: "ja" });
    const r3 = sLauf(docker, [], { ATTRAPPE_BILD: "sha256:" + "a".repeat(64), ATTRAPPE_LAGEBERICHT: bericht, ATTRAPPE_RC: "3" });
    expect(r3.status).toBe(3);
    expect(await gibt("repo", "lagebericht.json")).toBe(true);
    await rm(path.join(dir, "repo", "lagebericht.json"));
    expect(sLauf(docker, [], { ATTRAPPE_BILD: "sha256:" + "a".repeat(64), ATTRAPPE_LAGEBERICHT: bericht, ATTRAPPE_RC: "4" }).status).toBe(4);
    expect(JSON.parse(await lesen("repo", "lagebericht.json")).offen.map((o) => o.id), "Rückgabe 4: der Bericht des Werkzeugs gilt nicht, es wird der Ausfall gemeldet").toEqual(["serverlauf:zustand"]);
  });

  it("Frist: ein hängender Behälter wird nach ALARM_FRIST_S beendet und entfernt", async () => {
    const { docker } = await serverAufbau({ ALARM_FRIST_S: "2" });
    const r = sLauf(docker, [], { ATTRAPPE_BILD: "sha256:" + "a".repeat(64), ATTRAPPE_SCHLAF: "30" });
    expect(r.status).toBe(124);
    expect(r.stderr).toContain("abgebrochen");
    expect(await lesen("docker.log")).toMatch(/rm -f centric-alarm-lauf-/);
  }, 20000);

  it("zweiter gleichzeitiger Lauf wird übersprungen, nicht gestapelt", async () => {
    const { docker } = await serverAufbau({});
    const erster = spawnSync("bash", ["-c", `exec 8>"${dir}/alarm/lauf.sperre"; flock -n 8; bash "${SERVER}"`], { encoding: "utf8",
      env: { PATH: `${bin}:${process.env.PATH}`, HOME: dir, ALARM_VERZ: path.join(dir, "alarm"), ALARM_DOCKER: docker, ATTRAPPE_DIR: dir, ATTRAPPE_BILD: "sha256:" + "a".repeat(64) } });
    expect(erster.status).toBe(0);
    expect(await gibt("run.argv"), "die Sperre ist von außen gehalten: kein Behälter").toBe(false);
  });

  it("Syntax und shellcheck-frei", () => {
    expect(spawnSync("bash", ["-n", SERVER]).status).toBe(0);
    expect(spawnSync("bash", ["-n", LENOVO]).status).toBe(0);
    const sc = spawnSync("shellcheck", ["-x", SERVER, LENOVO, path.resolve("werkzeug/sicherung-alarm/installieren-lenovo.sh")], { encoding: "utf8" });
    if (sc.error) return; // shellcheck nicht installiert: nur Syntax
    expect(sc.stdout).toBe("");
    expect(sc.status).toBe(0);
  });
});

/* ------------------------------------------------------------ Server: Ausfall des Laufs selbst */

describe("server-lauf.sh: fällt der Lauf selbst aus, sagt es der Lagebericht (Lenovo meldet, auch ohne Mailweg)", () => {
  const BILD = "sha256:" + "a".repeat(64);
  const lesenLb = async () => JSON.parse(await lesen("repo", "lagebericht.json"));
  const pruefen = (b) => { const p = A.lageberichtPruefen(b); expect(p.ok, JSON.stringify(p)).toBe(true); return p.bericht; };
  const lenovoSicht = (b) => A.lenovoBefunde({ abholung: { zustand: "ok", daten: abholung() }, lagebericht: { zustand: "ok", daten: b }, abruf: "ok", timer: "aktiv", erwartet: true }, Date.now());

  it("kein Bild (Container weg, kein ALARM_IMAGE): Rückgabe 5 und ein gültiger Lagebericht mit kritischer Meldung serverlauf:bild", async () => {
    const { docker } = await serverAufbau({ ALARM_LAGEBERICHT_VEROEFFENTLICHEN: "ja", ALARM_SCHLUESSEL: "nein" });
    const r = sLauf(docker, []);
    expect(r.status).toBe(5);
    const b = pruefen(await lesenLb());
    expect(b.offen).toMatchObject([{ id: "serverlauf:bild", stufe: "kritisch", meldbar: true, gemeldet: false }]);
    expect(b.ungemeldet).toEqual(["serverlauf:bild"]);
    expect(Date.now() - Date.parse(b.zeit)).toBeLessThan(60000);
    const f = lenovoSicht(b);
    expect(f.find((x) => x.id === "server/serverlauf:bild")).toMatchObject({ stufe: "kritisch" });
    expect(await gibt("run.argv")).toBe(false);
    expect((await readdir(path.join(dir, "repo"))).sort()).toEqual(["config", "lagebericht.json"]);
    expect((await stat(path.join(dir, "repo", "lagebericht.json"))).mode & 0o777).toBe(0o600);
    expect(r.stdout + r.stderr).not.toContain(PW);
  });

  it("Umgebungsdatei der Anwendung nicht lesbar (beim Senden): serverlauf:umgebung", async () => {
    const { docker } = await serverAufbau({ ALARM_LAGEBERICHT_VEROEFFENTLICHEN: "ja", ALARM_SENDEN: "ja", ALARM_AN: "betreiber@beispiel.test" }, { envDatei: false });
    expect(sLauf(docker, [], { ATTRAPPE_BILD: BILD }).status).toBe(5);
    expect((await lesenLb()).offen.map((o) => o.id)).toEqual(["serverlauf:umgebung"]);
  });

  it("Behälter hängt (Frist), Werkzeug scheitert, Zustand nicht schreibbar: je eigene Kennung", async () => {
    const { docker } = await serverAufbau({ ALARM_LAGEBERICHT_VEROEFFENTLICHEN: "ja", ALARM_FRIST_S: "2", ALARM_SCHLUESSEL: "nein" });
    expect(sLauf(docker, [], { ATTRAPPE_BILD: BILD, ATTRAPPE_SCHLAF: "30" }).status).toBe(124);
    expect((await lesenLb()).offen.map((o) => o.id)).toEqual(["serverlauf:frist"]);
    expect(sLauf(docker, [], { ATTRAPPE_BILD: BILD, ATTRAPPE_RC: "1" }).status).toBe(1);
    expect((await lesenLb()).offen.map((o) => o.id)).toEqual(["serverlauf:werkzeug"]);
    expect(sLauf(docker, [], { ATTRAPPE_BILD: BILD, ATTRAPPE_RC: "4" }).status).toBe(4);
    expect((await lesenLb()).offen.map((o) => o.id)).toEqual(["serverlauf:zustand"]);
  }, 30000);

  it("ungültiger Konfigurationswert bei eingeschalteter Veröffentlichung: serverlauf:konfiguration; ohne Veröffentlichung wird nichts geschrieben", async () => {
    const { docker } = await serverAufbau({ ALARM_LAGEBERICHT_VEROEFFENTLICHEN: "ja", ALARM_FRIST_S: "0" });
    expect(sLauf(docker, [], { ATTRAPPE_BILD: BILD }).status).toBe(2);
    expect((await lesenLb()).offen.map((o) => o.id)).toEqual(["serverlauf:konfiguration"]);
    await rm(path.join(dir, "alarm"), { recursive: true, force: true });
    await rm(path.join(dir, "repo", "lagebericht.json"));
    const { docker: d2 } = await serverAufbau({ ALARM_LAGEBERICHT_VEROEFFENTLICHEN: "nein", ALARM_FRIST_S: "0" });
    expect(sLauf(d2, [], { ATTRAPPE_BILD: BILD }).status).toBe(2);
    expect(await gibt("repo", "lagebericht.json")).toBe(false);
  });

  it("der Ausfallbericht übernimmt den Mailstand und die offenen Meldungen des letzten guten Berichts (der Lenovo soll den Mailweg nicht neu bewerten müssen)", async () => {
    const { docker } = await serverAufbau({ ALARM_LAGEBERICHT_VEROEFFENTLICHEN: "ja", ALARM_SCHLUESSEL: "nein" });
    const alt = lagebericht({ zeit: iso(Date.now() - 20 * MIN), offen: [{ id: "sicherung:warnung", stufe: "warnung", text: "x", seit: iso(Date.now() - H), meldbar: true, gemeldet: true }],
      kanaele: { mail: { letzterErfolg: iso(Date.now() - 2 * H), fehlerFolge: 0, begrenzt: false } } });
    await mkdir(path.join(dir, "alarm", "sicherung-zustand"), { recursive: true });
    await writeFile(path.join(dir, "alarm", "sicherung-zustand", "lagebericht.json"), JSON.stringify(alt));
    expect(sLauf(docker, []).status).toBe(5);
    const b = pruefen(await lesenLb());
    expect(b.offen.map((o) => o.id)).toEqual(["serverlauf:bild", "sicherung:warnung"]);
    expect(b.kanaele.mail.letzterErfolg).toBe(alt.kanaele.mail.letzterErfolg);
    expect(Date.parse(b.zeit)).toBeGreaterThan(Date.parse(alt.zeit));
    // ein später wieder gesunder Lauf ersetzt ihn vollständig
    const gut = JSON.stringify(lagebericht({ lauf: 9 }));
    expect(sLauf(docker, [], { ATTRAPPE_BILD: BILD, ATTRAPPE_LAGEBERICHT: gut }).status).toBe(0);
    expect(await lesen("repo", "lagebericht.json")).toBe(gut);
  });

  it("ohne Repository (config fehlt) wird nichts geschrieben", async () => {
    const { docker } = await serverAufbau({ ALARM_LAGEBERICHT_VEROEFFENTLICHEN: "ja" });
    await rm(path.join(dir, "repo", "config"));
    expect(sLauf(docker, []).status).toBe(5);
    expect(await gibt("repo", "lagebericht.json")).toBe(false);
  });
});

/* ------------------------------------------------------------ Lenovo */

const RSYNC = `#!/usr/bin/env bash
printf '%s\\n' "$@" >"$ATTRAPPE_DIR/rsync.argv"
echo x >>"$ATTRAPPE_DIR/rsync.log"
rc="\${ATTRAPPE_RSYNC_RC:-0}"
if [[ "$rc" == 0 ]]; then
  for a in "$@"; do ziel="$a"; done
  cp "$ATTRAPPE_LAGEBERICHT_DATEI" "$ziel"
fi
exit "$rc"
`;
const POWERSHELL = `#!/usr/bin/env bash
# Ohne Text: die stille Prüfung der Schnittstelle (zeigt nichts an); mit Text: eine Meldung.
if [[ -z "\${CENTRIC_ALARM_TEXT:-}" ]]; then echo "pruefung" >>"$ATTRAPPE_DIR/pruef.log"; [[ -n "\${ATTRAPPE_PS_RC:-}" ]] && exit "$ATTRAPPE_PS_RC"; exit 0; fi
echo "text=\${CENTRIC_ALARM_TEXT:-}" >>"$ATTRAPPE_DIR/toast.log"
echo "titel=\${CENTRIC_ALARM_TITEL:-}" >>"$ATTRAPPE_DIR/toast.log"
echo "args=$*" >>"$ATTRAPPE_DIR/toast.args"
exit "\${ATTRAPPE_PS_RC:-0}"
`;
const SYSTEMCTL = `#!/usr/bin/env bash
echo "\${ATTRAPPE_TIMER:-active}"
[[ "\${ATTRAPPE_TIMER:-active}" == active ]]
`;
const lagebericht = (m = {}) => ({ version: 1, art: "sicherung-lagebericht", zeit: iso(Date.now() - 5 * MIN), lauf: 3, modus: "scharf", offen: [],
  kanaele: { mail: { letzterErfolg: iso(Date.now() - 3 * H), fehlerFolge: 0, begrenzt: false } }, ungemeldet: [], aeltesteUngemeldet: null, ...m });
const abholung = (m = {}) => ({ zeit: iso(Date.now() - 20 * MIN), ergebnis: "ok", meldung: "neueste Sicherung 10 Minuten alt", letzte_erfolgreiche: iso(Date.now() - 20 * MIN), sicherungen: 13, ...m });

async function lenovoAufbau(konfig = {}, { abh = abholung(), lb = lagebericht(), abholenSh = true, node = true } = {}) {
  const a = path.join(dir, "alarm-l");
  const abhDir = path.join(dir, "abholung");
  await mkdir(a, { recursive: true });
  await mkdir(abhDir, { recursive: true });
  await writeFile(path.join(a, "sicherung-alarm.mjs"), await readFile(WERKZEUG));
  if (abh) await writeFile(path.join(abhDir, "status.json"), JSON.stringify(abh));
  await writeFile(path.join(abhDir, "schluessel"), "attrappe", { mode: 0o600 });
  if (abholenSh) await writeFile(path.join(abhDir, "abholen.sh"), '#!/usr/bin/env bash\nFERN="admin@server.beispiel.test:./"\n', { mode: 0o700 });
  await writeFile(path.join(dir, "bericht-server.json"), JSON.stringify(lb));
  await writeFile(path.join(dir, "known_hosts"), "x");
  await skript("rsync", RSYNC);
  await skript("systemctl", SYSTEMCTL);
  const ps = await skript("powershell-attrappe", POWERSHELL);
  const k = { ALARM_NODE: node ? process.execPath : "", ALARM_ERWARTET: "ja", ALARM_POWERSHELL: ps, ALARM_KNOWN_HOSTS: path.join(dir, "known_hosts"), ...konfig };
  await writeFile(path.join(a, "alarm.env"), Object.entries(k).map(([n, w]) => `${n}=${w}`).join("\n") + "\n", { mode: 0o600 });
  return { a, abhDir };
}
const lLauf = (env = {}) => spawnSync("bash", [LENOVO], { encoding: "utf8", env: { PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: dir, ALARM_LENOVO_VERZ: path.join(dir, "alarm-l"),
  ALARM_ABHOLUNG_VERZ: path.join(dir, "abholung"), ATTRAPPE_DIR: dir, ATTRAPPE_LAGEBERICHT_DATEI: path.join(dir, "bericht-server.json"), ...env } });

describe("lenovo-lauf.sh", () => {
  it("Ruhe: Lagebericht wird gelesen geholt, nichts gemeldet, OFFEN.md ohne Störung", async () => {
    await lenovoAufbau();
    const r = lLauf();
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(await gibt("toast.log") ? await lesen("toast.log") : "").toBe("");
    expect(await lesen("alarm-l", "zustand", "OFFEN.md")).toContain("Keine offenen Störungen");
    expect(JSON.parse(await lesen("alarm-l", "lagebericht.json")).lauf).toBe(3);
  });

  it("Abruf: genau eine Datei, nur lesend, restriktives SSH; nie löschend, nie Richtung Server", async () => {
    await lenovoAufbau();
    lLauf();
    const v = (await lesen("rsync.argv")).split("\n").filter(Boolean);
    const alles = v.join(" ");
    expect(alles).not.toMatch(/--delete|--remove|--files-from|\s-a\s|-rt|--recursive/);
    expect(v, "ein manipulierter Server kann keine große Datei unterschieben").toContain("--max-size=256K");
    expect(v.at(-2)).toBe("admin@server.beispiel.test:./lagebericht.json");
    expect(v.at(-1)).toBe(path.join(dir, "alarm-l", "lagebericht.neu"));
    const ssh = v[v.indexOf("-e") + 1];
    for (const o of ["IdentitiesOnly=yes", "IdentityAgent=none", "BatchMode=yes", "StrictHostKeyChecking=yes", "-F /dev/null", `-i ${path.join(dir, "abholung", "schluessel")}`]) expect(ssh, o).toContain(o);
    expect(ssh).not.toMatch(/StrictHostKeyChecking=(no|accept)|-A\b|ForwardAgent/);
  });

  it("Der Server meldet nicht mehr (Lagebericht 2 h alt): nach zwei Läufen Windows-Meldung und Meldungsdatei, Mailweg unbeteiligt", async () => {
    await lenovoAufbau({}, { lb: lagebericht({ zeit: iso(Date.now() - 2 * H) }) });
    // Der Server veröffentlicht nichts Neues (rsync 23: Datei dort nicht mehr da); die alte Kopie liegt lokal
    await writeFile(path.join(dir, "alarm-l", "lagebericht.json"), JSON.stringify(lagebericht({ zeit: iso(Date.now() - 2 * H) })));
    expect(lLauf({ ATTRAPPE_RSYNC_RC: "23" }).status).toBe(0);
    expect(await gibt("toast.log"), "erste Beobachtung: noch still").toBe(false);
    expect(lLauf({ ATTRAPPE_RSYNC_RC: "23" }).status).toBe(0);
    const t = await lesen("toast.log");
    expect(t).toMatch(/text=.*Lagebericht des Servers/);
    expect(await lesen("alarm-l", "zustand", "meldungen.log")).toContain("lagebericht:ausgeblieben");
    expect(await lesen("toast.args")).toMatch(/NonInteractive/);
    expect(await lesen("toast.args"), "Meldungstext nie in der Befehlszeile").not.toMatch(/Lagebericht des Servers/);
  });

  it("Abruf scheitert zweimal (Server oder Abholweg gestört): kritische Meldung; Verbindungsfehler ist nicht „Datei fehlt“", async () => {
    await lenovoAufbau();
    lLauf({ ATTRAPPE_RSYNC_RC: "255" });
    expect(await gibt("toast.log")).toBe(false);
    lLauf({ ATTRAPPE_RSYNC_RC: "255" });
    expect(await lesen("toast.log")).toMatch(/nicht abgeholt werden/);
  });

  it("Lagebericht fehlt auf dem Server (rsync 23) und lokal: kritisch nach zwei Läufen, wenn erwartet; nur Hinweis, wenn nicht", async () => {
    await lenovoAufbau({}, { lb: lagebericht() });
    await rm(path.join(dir, "bericht-server.json"));
    lLauf({ ATTRAPPE_RSYNC_RC: "23" });
    lLauf({ ATTRAPPE_RSYNC_RC: "23" });
    expect(await lesen("toast.log")).toMatch(/Lagebericht des Servers fehlt/);
    await rm(path.join(dir, "alarm-l"), { recursive: true });
    await rm(path.join(dir, "toast.log"));
    await lenovoAufbau({ ALARM_ERWARTET: "nein" });
    await rm(path.join(dir, "bericht-server.json"));
    lLauf({ ATTRAPPE_RSYNC_RC: "23" });
    lLauf({ ATTRAPPE_RSYNC_RC: "23" });
    expect(await gibt("toast.log"), "ein Hinweis erscheint nur in OFFEN.md").toBe(false);
    expect(await lesen("alarm-l", "zustand", "OFFEN.md")).toContain("noch nicht eingerichtet");
  });

  it("eigene Abholung mit Integritätsfehler: sofort gemeldet; Zeitgeber aus: gemeldet nach zwei Läufen", async () => {
    await lenovoAufbau({}, { abh: abholung({ ergebnis: "fehler", meldung: "3 Dateien mit falscher Prüfsumme" }) });
    lLauf();
    expect(await lesen("toast.log")).toMatch(/Integritätsfehler bei der Abholung/);
    await rm(path.join(dir, "toast.log"));
    await lenovoAufbau({}, { abh: abholung() });
    await rm(path.join(dir, "alarm-l", "zustand"), { recursive: true });
    lLauf({ ATTRAPPE_TIMER: "inactive" });
    lLauf({ ATTRAPPE_TIMER: "inactive" });
    expect(await lesen("toast.log")).toMatch(/Zeitgeber der Abholung ist nicht aktiv/);
  });

  it("Windows-Meldung ausgefallen: Meldungsdatei trägt, der Ausfall wird nach drei Läufen selbst gemeldet", async () => {
    await lenovoAufbau({}, { abh: abholung({ ergebnis: "fehler", meldung: "3 Dateien mit falscher Prüfsumme" }) });
    for (let i = 0; i < 5; i++) lLauf({ ATTRAPPE_PS_RC: "1" });
    expect(await lesen("alarm-l", "zustand", "meldungen.log")).toContain("abholung:integritaet");
    expect(await lesen("alarm-l", "zustand", "meldungen.log")).toContain("alarmweg:fenster-gestoert");
  });

  it("ohne Node.js oder ohne Werkzeug: Notfallmeldung mit festem Text, höchstens alle 6 Stunden, Rückgabe 2", async () => {
    await lenovoAufbau({ ALARM_NODE: "/nicht/vorhanden/node" });
    const r1 = lLauf({ PATH: `${bin}:/usr/bin:/bin` });
    expect(r1.status).toBe(2);
    expect(await lesen("alarm-l", "OFFEN.md")).toMatch(/Node\.js nicht gefunden/);
    expect(await lesen("toast.log")).toContain("Der Alarmlauf auf dem Lenovo ist gestoert: Node.js nicht gefunden");
    const n = (await lesen("toast.log")).split("\n").filter((l) => l.startsWith("text=")).length;
    lLauf({ PATH: `${bin}:/usr/bin:/bin` });
    expect((await lesen("toast.log")).split("\n").filter((l) => l.startsWith("text=")).length, "nicht noch einmal binnen 6 h").toBe(n);
    await rm(path.join(dir, "alarm-l", "sicherung-alarm.mjs"));
    await writeFile(path.join(dir, "alarm-l", "alarm.env"), `ALARM_NODE=${process.execPath}\nALARM_POWERSHELL=${path.join(bin, "powershell-attrappe")}\n`, { mode: 0o600 });
    expect(lLauf().status).toBe(2);
    expect(await lesen("alarm-l", "OFFEN.md")).toMatch(/Werkzeug fehlt/);
  });

  it("Konfiguration mit falschen Rechten oder ungültigem Wert: Rückgabe 2, nichts geholt", async () => {
    const { a } = await lenovoAufbau({ ALARM_FENSTER: "vielleicht" });
    expect(lLauf().status).toBe(2);
    expect(await gibt("rsync.argv")).toBe(false);
    await writeFile(path.join(a, "alarm.env"), "ALARM_ERWARTET=ja\n");
    await chmod(path.join(a, "alarm.env"), 0o644);
    const r = lLauf();
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("Konfiguration verworfen");
  });

  it("Meldungstext aus dem Lagebericht gelangt nur über Umgebungsvariable und bereinigt in die Windows-Meldung", async () => {
    const boese = "Störung $(touch /tmp/boese) `x` \"q\"; & | <script>";
    await lenovoAufbau({}, { lb: lagebericht({ offen: [{ id: "sicherung:fehlgeschlagen", stufe: "kritisch", text: boese, seit: iso(Date.now() - H), meldbar: true, gemeldet: true }] }) });
    lLauf();
    const t = await lesen("toast.log");
    expect(t).toMatch(/text=.*Störung/);
    expect(t).not.toMatch(/[$`"&|<>]/);
    expect(await lesen("toast.args")).not.toMatch(/Störung|touch/);
  });
});

/* ------------------------------------------------------------ Einrichtung auf dem Lenovo */

const INSTALLER = path.resolve("werkzeug/sicherung-alarm/installieren-lenovo.sh");
/* So sieht die Abholung aus (Stand 15.12.2026): zwei rsync-Aufrufe, beide mit --exclude='/locks/**'. */
const ABHOLEN = `#!/usr/bin/env bash
set -uo pipefail
umask 077
A="$HOME/.local/share/centric-abholung"
ZIEL="\${ABHOLUNG_ZIEL:-$HOME/centric-sicherung-extern/widerrufbuch}"
FERN="admin@server.beispiel.test:./"
SSH="ssh -F /dev/null -i $A/schluessel -o IdentitiesOnly=yes -o BatchMode=yes"
exec 9>"$A/sperre"; flock -n 9 || exit 0
ende() { exit 1; }
mkdir -p "$ZIEL"; chmod 700 "$ZIEL"
rsync -rtp --ignore-existing --exclude='/locks/**' --timeout=60 -e "$SSH" "$FERN" "$ZIEL/" 2>>"$A/abholung.log" \\
  || ende fehler "Abruf fehlgeschlagen"
abw=$(rsync -rn --checksum --existing --itemize-changes --exclude='/locks/**' --timeout=60 -e "$SSH" "$FERN" "$ZIEL/" 2>>"$A/abholung.log" | grep -c '^>f') || true
neueste=$(find "$ZIEL/snapshots" -type f -printf '%T@\\n' 2>/dev/null | sort -n | tail -1 | cut -d. -f1)
[ -n "$neueste" ] || ende fehler "keine Sicherung vorhanden"
`;
const PAKET = ["sicherung-alarm.mjs", "lenovo-lauf.sh", "centric-alarm.service", "centric-alarm.timer", "alarm-lenovo.env.beispiel"];

async function installAufbau({ abholen = ABHOLEN, sums = true } = {}) {
  const paket = path.join(dir, "paket");
  await mkdir(paket, { recursive: true });
  for (const f of PAKET) await writeFile(path.join(paket, f), await readFile(path.resolve(f.endsWith(".mjs") ? "werkzeug" : "werkzeug/sicherung-alarm", f)));
  await writeFile(path.join(paket, "installieren-lenovo.sh"), await readFile(INSTALLER), { mode: 0o700 });
  if (sums) spawnSync("bash", ["-c", `cd "${paket}" && sha256sum ${PAKET.join(" ")} > SHA256SUMS`]);
  await mkdir(path.join(dir, "abholung"), { recursive: true });
  if (abholen) await writeFile(path.join(dir, "abholung", "abholen.sh"), abholen, { mode: 0o700 });
  await writeFile(path.join(dir, "abholung", "schluessel"), "attrappe", { mode: 0o600 });
  await skript("systemctl", `#!/usr/bin/env bash\necho "$*" >>"$ATTRAPPE_DIR/systemctl.log"\nexit 0\n`);
  return paket;
}
const iLauf = (paket, arg) => spawnSync("bash", [path.join(paket, "installieren-lenovo.sh"), arg], { encoding: "utf8", env: { PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: dir,
  ALARM_LENOVO_VERZ: path.join(dir, "alarm-l"), ALARM_ABHOLUNG_VERZ: path.join(dir, "abholung"), ALARM_EINHEITEN_VERZ: path.join(dir, "units"), ALARM_POWERSHELL: path.join(dir, "ps"), ATTRAPPE_DIR: dir } });

describe("installieren-lenovo.sh", () => {
  it("--pruefen ändert nichts und nennt Mängel (Paket unvollständig, Prüfsumme falsch, Abholung fehlt)", async () => {
    const paket = await installAufbau();
    const r = iLauf(paket, "--pruefen");
    expect(r.stdout).toContain("ok       SHA256SUMS stimmen");
    expect(r.stdout).toMatch(/offen    abholen\.sh muss lagebericht\.json ausnehmen/);
    expect(await gibt("alarm-l")).toBe(false);
    expect(await gibt("units")).toBe(false);
    await writeFile(path.join(paket, "lenovo-lauf.sh"), "# verändert\n");
    expect(iLauf(paket, "--pruefen").stdout).toContain("MANGEL   SHA256SUMS stimmen nicht");
    expect(iLauf(paket, "--pruefen").status).toBe(1);
    await rm(path.join(dir, "abholung", "abholen.sh"));
    expect(iLauf(paket, "--pruefen").stdout).toContain("MANGEL   Abholung nicht gefunden");
  });

  it("--installieren: Dateien mit Rechten, neue Konfiguration (ALARM_ERWARTET=nein), bestehende bleibt, nichts aktiviert", async () => {
    const paket = await installAufbau();
    const r = iLauf(paket, "--installieren");
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const m = async (...p) => (await stat(path.join(dir, ...p))).mode & 0o777;
    expect(await m("alarm-l", "lenovo-lauf.sh")).toBe(0o700);
    expect(await m("alarm-l", "sicherung-alarm.mjs")).toBe(0o600);
    expect(await m("alarm-l", "alarm.env")).toBe(0o600);
    expect(await m("alarm-l")).toBe(0o700);
    const env = await lesen("alarm-l", "alarm.env");
    expect(env).toContain(`ALARM_NODE=${process.execPath}`);
    expect(env).toContain("ALARM_ERWARTET=nein");
    expect(await gibt("units", "centric-alarm.timer")).toBe(true);
    expect(await lesen("systemctl.log")).toBe("--user daemon-reload\n");
    await writeFile(path.join(dir, "alarm-l", "alarm.env"), "ALARM_ERWARTET=ja\n", { mode: 0o600 });
    iLauf(paket, "--installieren");
    expect(await lesen("alarm-l", "alarm.env")).toBe("ALARM_ERWARTET=ja\n");
    expect(await lesen("systemctl.log")).not.toMatch(/enable|start/);
  });

  it("--aktivieren schaltet nur den Zeitgeber ein, und nur wenn installiert", async () => {
    const paket = await installAufbau();
    expect(iLauf(paket, "--aktivieren").status).toBe(1);
    iLauf(paket, "--installieren");
    expect(iLauf(paket, "--aktivieren").status).toBe(0);
    expect(await lesen("systemctl.log")).toContain("--user enable --now centric-alarm.timer");
  });

  it("--abholung-anpassen: beide rsync-Aufrufe nehmen lagebericht.json aus, Sicherung der alten Datei, idempotent, Rechte bleiben", async () => {
    const paket = await installAufbau();
    const r = iLauf(paket, "--abholung-anpassen");
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const neu = await lesen("abholung", "abholen.sh");
    expect(neu.match(/--exclude='\/lagebericht\.json\*'/g)).toHaveLength(2);
    expect(neu.match(/--exclude='\/locks\/\*\*' --exclude='\/lagebericht\.json\*'/g)).toHaveLength(2);
    expect((await stat(path.join(dir, "abholung", "abholen.sh"))).mode & 0o777).toBe(0o700);
    const sicherungen = (await readdir(path.join(dir, "abholung"))).filter((n) => n.startsWith("abholen.sh.vor-"));
    expect(sicherungen).toHaveLength(1);
    expect(await lesen("abholung", sicherungen[0])).toBe(ABHOLEN);
    expect(spawnSync("bash", ["-n", path.join(dir, "abholung", "abholen.sh")]).status).toBe(0);
    expect(iLauf(paket, "--abholung-anpassen").stdout).toContain("schon angepasst");
    expect((await readdir(path.join(dir, "abholung"))).filter((n) => n.startsWith("abholen.sh.vor-"))).toHaveLength(1);
  });

  it("die angepasste Abholung ruft rsync tatsächlich mit dem Ausschluss auf (Aufrufe aufgezeichnet)", async () => {
    const paket = await installAufbau();
    iLauf(paket, "--abholung-anpassen");
    await mkdir(path.join(dir, ".local", "share", "centric-abholung"), { recursive: true });
    await skript("rsync", `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >>"$ATTRAPPE_DIR/rsync-abholung.log"\nexit 0\n`);
    spawnSync("bash", [path.join(dir, "abholung", "abholen.sh")], { env: { PATH: `${bin}:/usr/bin:/bin`, HOME: dir, ATTRAPPE_DIR: dir, ABHOLUNG_ZIEL: path.join(dir, "ziel") }, encoding: "utf8" });
    const aufrufe = (await lesen("rsync-abholung.log")).trim().split("\n");
    expect(aufrufe).toHaveLength(2);
    for (const a of aufrufe) expect(a).toContain("--exclude=/lagebericht.json*");
  });

  it("--abholung-anpassen weicht aus, wenn die Datei anders aussieht (ändert nichts)", async () => {
    const paket = await installAufbau({ abholen: ABHOLEN.replace("--exclude='/locks/**' --timeout=60 -e \"$SSH\" \"$FERN\" \"$ZIEL/\" 2>>\"$A/abholung.log\" \\\n", "--timeout=60 -e \"$SSH\" \"$FERN\" \"$ZIEL/\" 2>>\"$A/abholung.log\" \\\n") });
    const vorher = await lesen("abholung", "abholen.sh");
    const r = iLauf(paket, "--abholung-anpassen");
    expect(r.status).toBe(1);
    expect(await lesen("abholung", "abholen.sh")).toBe(vorher);
    expect((await readdir(path.join(dir, "abholung"))).filter((n) => n.startsWith("abholen.sh.vor-"))).toHaveLength(0);
  });

  it("ohne Aufruf oder mit unbekanntem Aufruf: Hilfe, Rückgabe 2, nichts getan", async () => {
    const paket = await installAufbau();
    expect(iLauf(paket, "").status).toBe(2);
    expect(iLauf(paket, "--alles").status).toBe(2);
    expect(await gibt("alarm-l")).toBe(false);
  });
});

/* ------------------------------------------------------------ Hülle und Werkzeug zusammen */

/* Attrappe, die den Behälter nachbildet: hängt die -v-Einhängungen in Pfade um, übernimmt -e-Umgebung und startet das echte Werkzeug
   mit node (statt im Bild). So zeigt sich, ob die Hülle dem Werkzeug genau das übergibt, was es versteht. */
const DOCKER_ECHT = (appWurzel) => `#!/usr/bin/env bash
if [[ "$1" == inspect ]]; then echo "sha256:${"c".repeat(64)}"; exit 0; fi
[[ "$1" == run ]] || exit 0
shift
declare -A karte; env_args=(); prev=""; image=""; rest=(); ep=node
while (($#)); do
  a="$1"; shift
  case "$a" in
    -v) m="$1"; shift; h="\${m%%:*}"; r="\${m#*:}"; c="\${r%%:*}"; karte["$c"]="$h" ;;
    -e) env_args+=("$1"); shift ;;
    --entrypoint) ep="$1"; shift ;;
    --name|--user|--security-opt|--cap-drop|--memory|--pids-limit|--cpus|--tmpfs|--pull) shift ;;
    --rm|--read-only) ;;
    sha256:*) image="$a"; rest=("$@"); break ;;
  esac
done
umb() { local s="$1" c; for c in "\${!karte[@]}"; do [[ "$s" == "$c" || "$s" == "$c"/* ]] && s="\${karte[$c]}\${s#"$c"}"; done; s="\${s/#\\/app/${appWurzel}}"; printf '%s' "$s"; }
if [[ "$ep" == test ]]; then [[ -n "\${ATTRAPPE_MODUL_FALSCH:-}" ]] && exit 1; [[ -f "$(umb "\${rest[1]}")" ]]; exit $?; fi
args=(); for a in "\${rest[@]}"; do args+=("$(umb "$a")"); done
for e in "\${env_args[@]}"; do
  if [[ "$e" == *=* ]]; then export "\${e%%=*}=$(umb "\${e#*=}")"; fi
done
[[ "\${args[0]}" == node ]] && args=("\${args[@]:1}")
exec node "\${args[@]}"
`;

describe("server-lauf.sh mit dem echten Werkzeug (Behälter nachgebildet)", () => {
  async function aufbau(konfig) {
    const a = path.join(dir, "alarm");
    await mkdir(path.join(a, "werkzeug"), { recursive: true });
    await writeFile(path.join(a, "werkzeug", "sicherung-alarm.mjs"), await readFile(WERKZEUG));
    await mkdir(path.join(dir, "sicherung"), { recursive: true });
    await mkdir(path.join(dir, "repo"), { recursive: true });
    await writeFile(path.join(dir, "repo", "config"), "x");
    await writeFile(path.join(dir, "prod.env"), ["CENTRIC_MAIL_WEG=smtp", "CENTRIC_SMTP_HOST=smtp.nicht-vorhanden.invalid", "CENTRIC_SMTP_BENUTZER=dienst@beispiel.test", `CENTRIC_SMTP_PASSWORT=${PW}`,
      "CENTRIC_SMTP_ABSENDER=dienst@beispiel.test", ""].join("\n"), { mode: 0o600 });
    const bei = (ms) => iso(Date.now() - ms);
    await writeFile(path.join(dir, "sicherung", "status.json"), JSON.stringify({ zeit: bei(10 * MIN), ergebnis: "fehler", schritt: "restic-backup" }));
    await writeFile(path.join(dir, "sicherung", "letzte-erfolgreiche.json"), JSON.stringify({ zeit: bei(3 * H) }));
    await writeFile(path.join(dir, "sicherung", "widerrufbuch-status.json"), JSON.stringify({ zeit: bei(10 * MIN), ergebnis: "ok", letzte_erfolgreiche: bei(10 * MIN), snapshot_id: "7".repeat(64), buecher: 2, fehlend: 0, nachweis: "check+liste+rueckholung+siegel" }));
    await writeFile(path.join(dir, "sicherung", "probe-status.json"), JSON.stringify({ zeit: bei(H), ergebnis: "ok", manifest: 5, gleich: 5, abweichend: 0, fehlend: 0, ueberzaehlig: 0, bestaende_erwartet: 6, bestaende_lesbar: 6, healthy: "ja" }));
    await writeFile(path.join(dir, "sicherung", "widerrufbuch-probe-status.json"), JSON.stringify({ zeit: bei(H), ergebnis: "ok", neuester: "9".repeat(64), vergleich: "9".repeat(64), live_fehlend: 0, gegenprobe: "nicht-moeglich", gegenprobe_fehlend: 0 }));
    const docker = await skript("docker", DOCKER_ECHT(path.resolve(".")));
    const k = { ALARM_STATUS_VERZ: path.join(dir, "sicherung"), ALARM_PROD_ENV: path.join(dir, "prod.env"), ALARM_REPO: path.join(dir, "repo"), ALARM_LAGEBERICHT_VEROEFFENTLICHEN: "ja", ALARM_SCHLUESSEL: "nein", ...konfig };
    await writeFile(path.join(a, "sicherung-alarm.env"), Object.entries(k).map(([n, w]) => `${n}=${w}`).join("\n") + "\n", { mode: 0o600 });
    return docker;
  }

  it("Trockenlauf: Zustand und Lagebericht entstehen, der Lagebericht wird in das Repository gelegt, nichts gesendet", async () => {
    const docker = await aufbau({ ALARM_SENDEN: "nein" });
    const r = sLauf(docker, [], {});
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout).toMatch(/1 fällig, Trockenlauf/);
    const lb = JSON.parse(await lesen("repo", "lagebericht.json"));
    expect(lb).toMatchObject({ art: "sicherung-lagebericht", modus: "trocken" });
    expect(lb.offen.map((o) => o.id)).toContain("sicherung:fehlgeschlagen");
    expect(await gibt("alarm", "sicherung-zustand", "zustand.json")).toBe(true);
    expect(await lesen("repo", "lagebericht.json")).toBe(await lesen("alarm", "sicherung-zustand", "lagebericht.json"));
  });

  it("Senden mit unerreichbarem Mailserver: Zugangsdaten kommen im Werkzeug an, Rückgabe 3, Meldung ungemeldet, Lagebericht trotzdem veröffentlicht, Passwort nirgends", async () => {
    const docker = await aufbau({ ALARM_SENDEN: "ja", ALARM_AN: "betreiber@beispiel.test" });
    const r = sLauf(docker, [], {});
    expect(r.status, r.stderr + r.stdout).toBe(3);
    expect(r.stdout).toMatch(/NICHT zugestellt/);
    const lb = JSON.parse(await lesen("repo", "lagebericht.json"));
    expect(lb.modus).toBe("scharf");
    expect(lb.ungemeldet).toContain("sicherung:fehlgeschlagen");
    expect(lb.kanaele.mail.fehlerFolge).toBe(1);
    let alles = r.stdout + r.stderr + (await lesen("repo", "lagebericht.json"));
    for (const n of await readdir(path.join(dir, "alarm", "sicherung-zustand"))) alles += await lesen("alarm", "sicherung-zustand", n);
    expect(alles).not.toContain(PW);
    expect(alles).not.toContain("betreiber@beispiel.test");
  });

  it("Übergang durchgängig: Standard mit Pflicht, Bild ohne Prüfmodul: der Lagebericht trägt die bekannte Einschränkung, nichts wird eingehängt", async () => {
    const docker = await aufbau({ ALARM_SENDEN: "nein", ALARM_SCHLUESSEL: "ja", ALARM_SCHLUESSEL_MODUL: "/app/server/lib/gibt-es-nicht.mjs" });
    const r = sLauf(docker, [], {});
    expect(r.status, r.stderr + r.stdout).toBe(0);
    const lb = JSON.parse(await lesen("repo", "lagebericht.json"));
    const sk = lb.offen.find((o) => o.id === "sk:pruefung-nicht-verfuegbar");
    expect(sk).toMatchObject({ stufe: "warnung" });
    expect(sk.text).toMatch(/Bekannte Einschränkung/);
    expect(JSON.parse(await lesen("alarm", "sicherung-zustand", "zustand.json")).schluesselModulGesehen).toBe(false);
  });

  it("R1: Vorprüfung liefert fälschlich „nein“, das Modul ist aber da: Das Werkzeug läuft ohne Daten, meldet die nicht lesbare Epoche, das Skript protokolliert es", async () => {
    const docker = await aufbau({ ALARM_SENDEN: "nein", ALARM_SCHLUESSEL: "ja" });
    const r = sLauf(docker, [], { ATTRAPPE_MODUL_FALSCH: "1" });
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stderr).toMatch(/Prüfmodul im Bild nicht gefunden/);
    const lb = JSON.parse(await lesen("repo", "lagebericht.json"));
    expect(lb.offen.find((o) => o.id === "sk:epoche-nicht-lesbar")).toMatchObject({ stufe: "warnung" });
    expect(lb.offen.find((o) => o.id === "sk:pruefung-nicht-verfuegbar")).toBeUndefined();
  });

  it("R1: Modul im Bild, aber Daten- oder Zustandsverzeichnis fehlen: nicht eingehängt, im Protokoll genannt, Epoche-Befund im Lagebericht", async () => {
    const docker = await aufbau({ ALARM_SENDEN: "nein", ALARM_SCHLUESSEL: "ja", ALARM_DATEN: path.join(dir, "gibt-es-nicht"), ALARM_ZUSTAND_APP: path.join(dir, "auch-nicht") });
    const r = sLauf(docker, [], {});
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stderr).toMatch(/Daten- oder Zustandsverzeichnis der Anwendung fehlt/);
    expect(await gibt("gibt-es-nicht")).toBe(false);
    const lb = JSON.parse(await lesen("repo", "lagebericht.json"));
    expect(lb.offen.map((o) => o.id)).toContain("sk:epoche-nicht-lesbar");
  });

  it("Probe-Aufruf wird vom Werkzeug verstanden (ohne erreichbaren Server: Rückgabe 3, keine Störung verbucht)", async () => {
    const docker = await aufbau({ ALARM_SENDEN: "nein", ALARM_AN: "betreiber@beispiel.test" });
    const r = sLauf(docker, ["probe"], {});
    expect(r.status, r.stderr + r.stdout).toBe(3);
    expect(JSON.parse(await lesen("alarm", "sicherung-zustand", "zustand.json")).befunde["sicherung:fehlgeschlagen"].gemeldetAm).toBe(0);
  });

  it("OP-05: ignoriert eine fremde alarm.env von deploy/alarm/alarm.sh vollständig", async () => {
    const docker = await aufbau({ ALARM_SENDEN: "nein" });
    await writeFile(path.join(dir, "alarm", "alarm.env"), "ALARM_SENDEN=ja\nALARM_AN=fremd@beispiel.test\nALARM_SICHERUNG_VERZ=/tmp\n", { mode: 0o600 });
    const r = sLauf(docker, [], {});
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(r.stdout).toMatch(/Trockenlauf/);
    expect(r.stderr).not.toContain("unbekannter Name");
  });

  it("OP-05/14: akzeptiert zwei kommagetrennte Empfänger und gibt keine Adressen oder Passwörter aus", async () => {
    const docker = await aufbau({ ALARM_SENDEN: "ja", ALARM_AN: "prim@beispiel.test, sek@beispiel.test" });
    const r = sLauf(docker, [], {});
    expect(r.status, r.stderr + r.stdout).toBe(3);
    expect(r.stdout).toMatch(/NICHT zugestellt/);
    let alles = r.stdout + r.stderr + (await lesen("repo", "lagebericht.json"));
    for (const n of await readdir(path.join(dir, "alarm", "sicherung-zustand"))) alles += await lesen("alarm", "sicherung-zustand", n);
    expect(alles).not.toContain(PW);
    expect(alles).not.toContain("prim@beispiel.test");
    expect(alles).not.toContain("sek@beispiel.test");
  });
});
