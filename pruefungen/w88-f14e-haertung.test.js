/* W88 F14e (Entscheidung 04.12.2026 19:00): Compose-Override in allen Deploy-/Rückweg-Skripten laden; die aufgelöste
   Compose-Konfiguration vor der Umschaltung und den gestarteten Container danach gegen eine Sollliste prüfen.
   Nur synthetisches JSON und ein Docker-Stub — kein Docker, kein Server, keine Produktion. */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, chmodSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const WURZEL = path.resolve(import.meta.dirname, "..");
const DEPLOY = path.join(WURZEL, "deploy");
const PRUEFER = path.join(DEPLOY, "haertung-pruefen.py");
const SOLL = path.join(DEPLOY, "haertung-soll.json");
const VERZ = "/opt/apps/centric-dienstplanung";
/* Synthetische Geheimwerte: dürfen nie in einer Ausgabe stehen. */
const GEHEIM = "w88-synthetisch-geheim-7f3a9c";
const PFEFFER = "w88-pfeffer-synthetisch-41b2";

function configJson(aendern = (s) => s) {
  const dienst = {
    image: "centric-dp:abc1234",
    container_name: "centric-dp-web",
    user: "1000:1000",
    read_only: true,
    tmpfs: ["/tmp"],
    cap_drop: ["ALL"],
    security_opt: ["no-new-privileges:true"],
    environment: { NODE_ENV: "production", PORT: "3000", CENTRIC_DATEN: "/data", CENTRIC_ABLAGE: "dateien",
      CENTRIC_ZUSTAND: "/zustand", CENTRIC_PFEFFER: PFEFFER, IMAGE_DIGEST: "sha256:" + "a".repeat(64), CENTRIC_DEMO: "false" },
    volumes: [
      { type: "bind", source: `${VERZ}/data`, target: "/data", bind: { create_host_path: true } },
      { type: "bind", source: `${VERZ}/zustand`, target: "/zustand", bind: { create_host_path: true } },
    ],
    networks: { proxy: null },
  };
  return JSON.stringify({ name: "centric-dienstplanung", services: { "centric-dp-web": aendern(dienst) } });
}

function inspectJson(aendern = (c) => c) {
  const c = {
    Name: "/centric-dp-web",
    Image: "sha256:" + "1a".repeat(32),
    State: { Running: true, Status: "running" },
    Config: { User: "1000:1000", Env: ["PATH=/usr/local/sbin:/usr/local/bin", "NODE_VERSION=22.0.0", "YARN_VERSION=1.22.22",
      "NODE_ENV=production", `CENTRIC_PFEFFER=${PFEFFER}`, "CENTRIC_ZUSTAND=/zustand"] },
    HostConfig: { ReadonlyRootfs: true, CapDrop: ["ALL"], CapAdd: null, Privileged: false,
      SecurityOpt: ["no-new-privileges:true"], Tmpfs: { "/tmp": "" }, PortBindings: {} },
    Mounts: [
      { Type: "bind", Source: `${VERZ}/data`, Destination: "/data", Mode: "", RW: true },
      { Type: "bind", Source: `${VERZ}/zustand`, Destination: "/zustand", Mode: "", RW: true },
    ],
  };
  return JSON.stringify([aendern(c)]);
}

function pruefe(modus, eingabe) {
  const r = spawnSync("python3", ["-I", PRUEFER, modus, "--soll", SOLL, "--verz", VERZ, "--dienst", "centric-dp-web"],
    { input: eingabe, encoding: "utf8" });
  return { code: r.status, aus: `${r.stdout}${r.stderr}` };
}

const keinWert = (aus) => {
  expect(aus).not.toContain(GEHEIM);
  expect(aus).not.toContain(PFEFFER);
};

describe("F14e Sollliste", () => {
  const soll = JSON.parse(readFileSync(SOLL, "utf8"));

  it("enthält die Härtung aus compose.yml", () => {
    expect(soll.user).toBe("1000:1000");
    expect(soll.read_only).toBe(true);
    expect(soll.cap_drop).toEqual(["ALL"]);
    expect(soll.security_opt).toEqual(["no-new-privileges:true"]);
    expect(soll.tmpfs).toEqual(["/tmp"]);
    expect(soll.mounts).toEqual([{ quelle: "data", ziel: "/data", schreibbar: true }, { quelle: "zustand", ziel: "/zustand", schreibbar: true }]);
  });

  it("Umgebungsnamen = .env.example ∪ RELEASE-SCHALTER ∪ environment aus compose.yml ∪ Basisbild (keine stille Drift)", () => {
    const beispiel = readFileSync(path.join(WURZEL, ".env.example"), "utf8");
    const namen = new Set([...beispiel.matchAll(/^\s*#?\s*([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]));
    const relVars = JSON.parse(readFileSync(path.join(WURZEL, "docs/acc45/RELEASE-SCHALTER.json"), "utf8")).variablen;
    const nurOffline = [];
    for (const [n, v] of Object.entries(relVars)) {
      if (v?.nurOfflineCli === true) nurOffline.push(n);
      else namen.add(n);
    }
    expect(nurOffline.sort()).toEqual(["CENTRIC_PFEFFER_ALT", "CENTRIC_PFEFFER_NEU"]);
    for (const n of nurOffline) expect(soll.umgebung).not.toContain(n);
    const compose = readFileSync(path.join(DEPLOY, "compose.yml"), "utf8");
    const block = compose.split(/^ {4}environment:\n/m)[1].split(/^\n/m)[0];
    for (const m of block.matchAll(/^ {6}([A-Z][A-Z0-9_]+):/gm)) namen.add(m[1]);
    for (const n of ["PATH", "NODE_VERSION", "YARN_VERSION"]) namen.add(n);
    expect(soll.umgebung).toEqual([...namen].sort());
  });
});

describe("W96 Unterlagen (Opus-Befunde, niedrig)", () => {
  it("Ablaufblatt beschreibt, wie die Sollliste der Umgebungsnamen kontrolliert nachgezogen wird", () => {
    const blatt = readFileSync(path.join(WURZEL, "docs/acc45/ABLAUF-E8-DEPLOY.md"), "utf8");
    const i = blatt.indexOf("Sollliste der Umgebungsnamen kontrolliert nachziehen");
    expect(i).toBeGreaterThan(0);
    const abschnitt = blatt.slice(i, i + 1600);
    for (const t of [".env.example", "RELEASE-SCHALTER.json", "haertung-soll.json", "w88-f14e-haertung.test.js", "Nie"]) expect(abschnitt).toContain(t);
  });
  it("compose.yml: Meldung ohne IMAGE_DIGEST nach F14a (kein „verifiziert“ für lokal gebaute Bilder)", () => {
    const compose = readFileSync(path.join(DEPLOY, "compose.yml"), "utf8");
    const z = compose.match(/\$\{IMAGE_DIGEST:\?([^}]+)\}/)[1];
    expect(z).not.toMatch(/verifizierte Digests/);
    expect(z).toMatch(/FREIGEGEBENE-IMAGES\.md/);
    expect(z).toMatch(/F14a/);
  });
});

describe("F14e Prüfer: aufgelöste Compose-Konfiguration (vor der Umschaltung)", () => {
  it("Sollstand → Exit 0, je Merkmal OK, Umgebung nur als Anzahl", () => {
    const r = pruefe("config", configJson());
    expect(r.code, r.aus).toBe(0);
    for (const m of ["read_only", "cap_drop", "user", "security_opt", "network_mode", "pid", "ipc", "userns_mode", "devices", "Mounts", "Umgebung"])
      expect(r.aus).toMatch(new RegExp(`OK\\s+${m}`));
    expect(r.aus).toMatch(/HAERTUNG OK/);
    keinWert(r.aus);
  });

  const abweichungen = [
    ["read_only fehlt", (s) => { delete s.read_only; return s; }, /read_only/],
    ["read_only false", (s) => ({ ...s, read_only: false }), /read_only/],
    ["cap_drop leer", (s) => ({ ...s, cap_drop: [] }), /cap_drop/],
    ["cap_add gesetzt", (s) => ({ ...s, cap_add: ["NET_ADMIN"] }), /cap_add/],
    ["privileged", (s) => ({ ...s, privileged: true }), /privileged/],
    ["Benutzer root", (s) => ({ ...s, user: "0:0" }), /user/],
    ["Benutzer fehlt", (s) => { delete s.user; return s; }, /user/],
    ["no-new-privileges fehlt", (s) => ({ ...s, security_opt: [] }), /no-new-privileges/],
    /* W96 (Opus-Befund, Mittel): security_opt exakt gleich der Sollliste, keine Teilmenge; Namensräume und Geräte. */
    ["security_opt mit seccomp:unconfined", (s) => ({ ...s, security_opt: [...s.security_opt, "seccomp:unconfined"] }), /security_opt.*seccomp:unconfined/],
    ["security_opt mit apparmor:unconfined", (s) => ({ ...s, security_opt: ["apparmor:unconfined", ...s.security_opt] }), /security_opt/],
    ["network_mode host", (s) => ({ ...s, network_mode: "host" }), /network_mode/],
    ["network_mode auf anderen Container", (s) => ({ ...s, network_mode: "container:fremd" }), /network_mode/],
    ["network_mode auf anderen Dienst", (s) => ({ ...s, network_mode: "service:caddy" }), /network_mode/],
    ["pid host", (s) => ({ ...s, pid: "host" }), /pid/],
    ["pid auf anderen Container", (s) => ({ ...s, pid: "container:fremd" }), /pid/],
    ["ipc host", (s) => ({ ...s, ipc: "host" }), /ipc/],
    ["ipc auf anderen Dienst", (s) => ({ ...s, ipc: "service:caddy" }), /ipc/],
    ["userns_mode host", (s) => ({ ...s, userns_mode: "host" }), /userns_mode/],
    ["devices gesetzt", (s) => ({ ...s, devices: [{ source: "/dev/fuse", target: "/dev/fuse", permissions: "rwm" }] }), /devices/],
    /* W104 (Opus, niedrig): cgroup-Namensraum, Gerätefreigaben über cgroup-Regeln und Geräteanforderungen (GPU). */
    ["cgroup host", (s) => ({ ...s, cgroup: "host" }), /ABWEICHUNG\s+cgroup/],
    ["device_cgroup_rules gesetzt", (s) => ({ ...s, device_cgroup_rules: ["c 1:3 mr"] }), /device_cgroup_rules/],
    ["Geräteanforderung (deploy.resources.reservations.devices)", (s) => ({ ...s, deploy: { resources: { reservations: { devices: [{ capabilities: ["gpu"] }] } } } }), /Geraeteanforderungen|Geräteanforderungen/],
    ["gpus gesetzt", (s) => ({ ...s, gpus: "all" }), /Geraeteanforderungen|Geräteanforderungen/],
    ["privileged als Text", (s) => ({ ...s, privileged: "true" }), /privileged/],
    ["tmpfs fehlt", (s) => { delete s.tmpfs; return s; }, /tmpfs/],
    ["zusätzlicher Mount", (s) => ({ ...s, volumes: [...s.volumes, { type: "bind", source: "/var/run/docker.sock", target: "/var/run/docker.sock" }] }), /Mounts/],
    ["data nur lesbar", (s) => ({ ...s, volumes: [{ ...s.volumes[0], read_only: true }, s.volumes[1]] }), /Mounts/],
    ["zustand fehlt", (s) => ({ ...s, volumes: [s.volumes[0]] }), /Mounts/],
    ["data aus fremdem Verzeichnis", (s) => ({ ...s, volumes: [{ ...s.volumes[0], source: "/tmp/data" }, s.volumes[1]] }), /Mounts/],
    ["benanntes Volume statt Bind", (s) => ({ ...s, volumes: [{ type: "volume", source: "daten", target: "/data" }, s.volumes[1]] }), /Mounts/],
    ["Port veröffentlicht", (s) => ({ ...s, ports: [{ target: 3000, published: "3000" }] }), /ports/],
    ["unerwartete Umgebungsvariable", (s) => ({ ...s, environment: { ...s.environment, CENTRIC_TIPPFEHLER_SCHALTER: GEHEIM } }), /CENTRIC_TIPPFEHLER_SCHALTER/],
  ];
  for (const [name, aendern, meldung] of abweichungen) {
    it(`Abweichung: ${name} → Exit 1, keine Umschaltung, keine Werte`, () => {
      const r = pruefe("config", configJson(aendern));
      expect(r.code, r.aus).toBe(1);
      expect(r.aus).toMatch(meldung);
      expect(r.aus).toMatch(/ABWEICHUNG/);
      expect(r.aus).toMatch(/keine Umschaltung/);
      keinWert(r.aus);
    });
  }

  it("W96 synthetisches Beispiel: network_mode host, pid host, devices, seccomp:unconfined → rot, jedes Merkmal einzeln", () => {
    const r = pruefe("config", configJson((s) => ({ ...s, network_mode: "host", pid: "host", devices: ["/dev/sda:/dev/sda"],
      security_opt: [...s.security_opt, "seccomp:unconfined"] })));
    expect(r.code, r.aus).toBe(1);
    for (const m of ["network_mode", "pid", "devices", "security_opt"]) expect(r.aus).toMatch(new RegExp(`ABWEICHUNG\\s+${m}`));
    expect(r.aus).toMatch(/4 Abweichung/);
  });

  it("W104 synthetisches Beispiel: cgroup host, device_cgroup_rules, GPU-Anforderung → rot, jedes Merkmal einzeln; cgroup private bleibt grün", () => {
    const r = pruefe("config", configJson((s) => ({ ...s, cgroup: "host", device_cgroup_rules: ["a *:* rwm"],
      deploy: { resources: { reservations: { devices: [{ driver: "nvidia", count: "all", capabilities: ["gpu"] }] } } } })));
    expect(r.code, r.aus).toBe(1);
    for (const m of ["cgroup", "device_cgroup_rules", "Geräteanforderungen"]) expect(r.aus).toMatch(new RegExp(`ABWEICHUNG\\s+${m}`));
    expect(r.aus).toMatch(/3 Abweichung/);
    expect(pruefe("config", configJson((s) => ({ ...s, cgroup: "private", device_cgroup_rules: [] }))).code).toBe(0);
  });

  it("Umgebung als Liste (NAME=WERT) wird ebenso nur mit Namen geprüft", () => {
    const r = pruefe("config", configJson((s) => ({ ...s, environment: [`CENTRIC_PFEFFER=${PFEFFER}`, `UNBEKANNT_XY=${GEHEIM}`] })));
    expect(r.code).toBe(1);
    expect(r.aus).toMatch(/UNBEKANNT_XY/);
    keinWert(r.aus);
  });

  it("fehlender Dienst, kaputtes JSON, leere Eingabe → Abbruch (fail-closed)", () => {
    expect(pruefe("config", JSON.stringify({ services: {} })).code).toBe(1);
    for (const e of ["{kein json", "", "[]"]) {
      const r = pruefe("config", e);
      expect(r.code, e).not.toBe(0);
      expect(r.aus).toMatch(/keine Umschaltung/);
    }
  });
});

describe("F14e Prüfer: gestarteter Container (docker inspect)", () => {
  it("Sollstand → Exit 0", () => {
    const r = pruefe("container", inspectJson());
    expect(r.code, r.aus).toBe(0);
    for (const m of ["ReadonlyRootfs", "CapDrop", "User", "SecurityOpt", "NetworkMode", "PidMode", "IpcMode", "UsernsMode", "CgroupnsMode", "Devices",
      "DeviceCgroupRules", "DeviceRequests", "Mounts", "Umgebung"])
      expect(r.aus).toMatch(new RegExp(`OK\\s+${m}`));
    keinWert(r.aus);
  });

  const abweichungen = [
    ["ReadonlyRootfs false", (c) => ({ ...c, HostConfig: { ...c.HostConfig, ReadonlyRootfs: false } }), /ReadonlyRootfs/],
    ["CapDrop leer", (c) => ({ ...c, HostConfig: { ...c.HostConfig, CapDrop: null } }), /CapDrop/],
    ["CapAdd gesetzt", (c) => ({ ...c, HostConfig: { ...c.HostConfig, CapAdd: ["SYS_ADMIN"] } }), /CapAdd/],
    ["Privileged", (c) => ({ ...c, HostConfig: { ...c.HostConfig, Privileged: true } }), /Privileged/],
    ["User leer (root)", (c) => ({ ...c, Config: { ...c.Config, User: "" } }), /User/],
    ["SecurityOpt leer", (c) => ({ ...c, HostConfig: { ...c.HostConfig, SecurityOpt: null } }), /SecurityOpt/],
    /* W96: exakt, Namensräume, Geräte, Privileged */
    ["SecurityOpt mit seccomp=unconfined", (c) => ({ ...c, HostConfig: { ...c.HostConfig, SecurityOpt: ["no-new-privileges:true", "seccomp=unconfined"] } }), /SecurityOpt/],
    ["NetworkMode host", (c) => ({ ...c, HostConfig: { ...c.HostConfig, NetworkMode: "host" } }), /NetworkMode/],
    ["NetworkMode anderer Container", (c) => ({ ...c, HostConfig: { ...c.HostConfig, NetworkMode: "container:0123abcd" } }), /NetworkMode/],
    ["PidMode host", (c) => ({ ...c, HostConfig: { ...c.HostConfig, PidMode: "host" } }), /PidMode/],
    ["IpcMode anderer Container", (c) => ({ ...c, HostConfig: { ...c.HostConfig, IpcMode: "container:0123abcd" } }), /IpcMode/],
    ["UsernsMode host", (c) => ({ ...c, HostConfig: { ...c.HostConfig, UsernsMode: "host" } }), /UsernsMode/],
    ["Devices gesetzt", (c) => ({ ...c, HostConfig: { ...c.HostConfig, Devices: [{ PathOnHost: "/dev/fuse", PathInContainer: "/dev/fuse", CgroupPermissions: "rwm" }] } }), /Devices/],
    /* W104 */
    ["CgroupnsMode host", (c) => ({ ...c, HostConfig: { ...c.HostConfig, CgroupnsMode: "host" } }), /CgroupnsMode/],
    ["DeviceCgroupRules gesetzt", (c) => ({ ...c, HostConfig: { ...c.HostConfig, DeviceCgroupRules: ["c 1:3 mr"] } }), /DeviceCgroupRules/],
    ["DeviceRequests gesetzt", (c) => ({ ...c, HostConfig: { ...c.HostConfig, DeviceRequests: [{ Driver: "nvidia", Count: -1, Capabilities: [["gpu"]] }] } }), /DeviceRequests/],
    ["Privileged fehlt", (c) => { const { Privileged, ...hc } = c.HostConfig; return { ...c, HostConfig: hc }; }, /Privileged/],
    ["Tmpfs fehlt", (c) => ({ ...c, HostConfig: { ...c.HostConfig, Tmpfs: null } }), /Tmpfs/],
    ["Port veröffentlicht", (c) => ({ ...c, HostConfig: { ...c.HostConfig, PortBindings: { "3000/tcp": [{ HostPort: "3000" }] } } }), /PortBindings/],
    ["zusätzlicher Mount", (c) => ({ ...c, Mounts: [...c.Mounts, { Type: "bind", Source: "/home/admin/sicherung", Destination: "/sicherung-status", RW: false }] }), /Mounts/],
    ["zustand schreibgeschützt", (c) => ({ ...c, Mounts: [c.Mounts[0], { ...c.Mounts[1], RW: false }] }), /Mounts/],
    ["anonymes Volume auf /data", (c) => ({ ...c, Mounts: [{ Type: "volume", Name: "abc", Source: "/var/lib/docker/volumes/abc/_data", Destination: "/data", RW: true }, c.Mounts[1]] }), /Mounts/],
    ["unerwartete Umgebungsvariable", (c) => ({ ...c, Config: { ...c.Config, Env: [...c.Config.Env, `GEHEIM_ALT=${GEHEIM}`] } }), /GEHEIM_ALT/],
    ["läuft nicht", (c) => ({ ...c, State: { Running: false, Status: "exited" } }), /laeuft|läuft/],
  ];
  for (const [name, aendern, meldung] of abweichungen) {
    it(`Abweichung: ${name} → Exit 1, keine Werte`, () => {
      const r = pruefe("container", inspectJson(aendern));
      expect(r.code, r.aus).toBe(1);
      expect(r.aus).toMatch(meldung);
      keinWert(r.aus);
    });
  }

  it("W96 übliche Werte eines gehärteten Containers bleiben grün (Projektnetz, private IPC, leere Modi)", () => {
    const r = pruefe("container", inspectJson((c) => ({ ...c, HostConfig: { ...c.HostConfig, NetworkMode: "proxy", PidMode: "", IpcMode: "private",
      UsernsMode: "", Devices: [] } })));
    expect(r.code, r.aus).toBe(0);
  });

  it("W96 synthetisches Beispiel im Container: NetworkMode host, PidMode host, Devices, seccomp=unconfined → rot", () => {
    const r = pruefe("container", inspectJson((c) => ({ ...c, HostConfig: { ...c.HostConfig, NetworkMode: "host", PidMode: "host",
      Devices: [{ PathOnHost: "/dev/sda", PathInContainer: "/dev/sda", CgroupPermissions: "rwm" }],
      SecurityOpt: ["no-new-privileges:true", "seccomp=unconfined"] } })));
    expect(r.code, r.aus).toBe(1);
    for (const m of ["NetworkMode", "PidMode", "Devices", "SecurityOpt"]) expect(r.aus).toMatch(new RegExp(`ABWEICHUNG\\s+${m}`));
  });

  it("W104 synthetisches Beispiel im Container: CgroupnsMode host, DeviceCgroupRules, DeviceRequests → rot; private/leer grün", () => {
    const r = pruefe("container", inspectJson((c) => ({ ...c, HostConfig: { ...c.HostConfig, CgroupnsMode: "host", DeviceCgroupRules: ["a *:* rwm"],
      DeviceRequests: [{ Driver: "nvidia", Count: -1, Capabilities: [["gpu"]] }] } })));
    expect(r.code, r.aus).toBe(1);
    for (const m of ["CgroupnsMode", "DeviceCgroupRules", "DeviceRequests"]) expect(r.aus).toMatch(new RegExp(`ABWEICHUNG\\s+${m}`));
    expect(pruefe("container", inspectJson((c) => ({ ...c, HostConfig: { ...c.HostConfig, CgroupnsMode: "private", DeviceCgroupRules: null,
      DeviceRequests: null } }))).code).toBe(0);
  });

  it("Inspect mit mehreren oder keinem Container → Abbruch", () => {
    expect(pruefe("container", "[]").code).not.toBe(0);
    const zwei = JSON.stringify([...JSON.parse(inspectJson()), ...JSON.parse(inspectJson())]);
    expect(pruefe("container", zwei).code).not.toBe(0);
  });

  it("unbekannter Modus → Exit 2", () => {
    expect(pruefe("irgendwas", "{}").code).toBe(2);
  });
});

/* ------------------------- Skripte gegen einen Docker-Stub ------------------------- */

const STUB = `#!/usr/bin/env bash
printf '%s\\n' "$*" >>"$STUB_DIR/aufrufe.log"
case "$1" in
  compose)
    for a in "$@"; do [[ "$a" == config ]] && { cat "$STUB_DIR/config.json"; exit 0; }; done
    echo "stub: compose nicht nachgebildet" >&2; exit 9 ;;
  inspect) cat "$STUB_DIR/inspect.json" ;;
  *) echo "stub: docker $1" >&2; exit 9 ;;
esac
`;

describe("F14e Skripte: dieselbe Dateiliste und Prüfschritt", () => {
  let tmp, stub, verz, bin;
  beforeEach(() => {
    tmp = mkdtempSync(path.join(tmpdir(), "centric-w88-"));
    stub = path.join(tmp, "stub"); verz = path.join(tmp, "app"); bin = path.join(tmp, "bin");
    for (const d of [stub, verz, bin]) mkdirSync(d, { recursive: true });
    writeFileSync(path.join(bin, "docker"), STUB); chmodSync(path.join(bin, "docker"), 0o755);
    writeFileSync(path.join(verz, "compose.yml"), "# Stub\n");
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  const lauf = (skript, args, env = {}) => spawnSync("bash", [path.join(DEPLOY, skript), ...args], { encoding: "utf8",
    env: { PATH: `${bin}:${process.env.PATH}`, HOME: tmp, STUB_DIR: stub, CENTRIC_VERZ: verz, CENTRIC_PROTOKOLL: path.join(tmp, "protokoll.log"), ...env } });
  const compose = (override) => {
    if (override) writeFileSync(path.join(verz, "compose.override.yml"), "# Stub\n");
    return spawnSync("bash", ["-c", `source "${DEPLOY}/freigabe-lib.sh"; compose config`], { encoding: "utf8",
      env: { PATH: `${bin}:${process.env.PATH}`, STUB_DIR: stub, CENTRIC_VERZ: verz } });
  };
  const aufrufe = () => readFileSync(path.join(stub, "aufrufe.log"), "utf8");

  it("compose() lädt compose.override.yml, wenn sie im App-Verzeichnis liegt", () => {
    writeFileSync(path.join(stub, "config.json"), "{}");
    compose(true);
    expect(aufrufe()).toMatch(new RegExp(`^compose --project-directory ${verz} -f ${verz}/compose\\.yml -f ${verz}/compose\\.override\\.yml config$`, "m"));
  });

  it("ohne Override-Datei nur compose.yml (wie Compose selbst)", () => {
    writeFileSync(path.join(stub, "config.json"), "{}");
    compose(false);
    expect(aufrufe()).toMatch(new RegExp(`^compose --project-directory ${verz} -f ${verz}/compose\\.yml config$`, "m"));
  });

  it("kein Deploy-/Rückweg-Skript ruft docker compose an compose() vorbei auf", () => {
    for (const s of ["deploy.sh", "ruecksprung.sh", "abschalten.sh", "haertung-pruefen.sh"]) {
      const code = readFileSync(path.join(DEPLOY, s), "utf8").split("\n").filter((z) => !/^\s*#/.test(z) && !/hinweis|fehler|warnung|fehlschlag/.test(z));
      expect(code.filter((z) => /docker compose/.test(z)), s).toEqual([]);
    }
  });

  it("haertung-pruefen.sh config: Sollstand → 0, Abweichung → 1 mit Protokoll; Werte nie in Ausgabe oder Protokoll", () => {
    writeFileSync(path.join(verz, "compose.override.yml"), "# Stub\n");
    const gut = configJson((s) => ({ ...s, volumes: s.volumes.map((v) => ({ ...v, source: v.source.replace(VERZ, verz) })) }));
    writeFileSync(path.join(stub, "config.json"), gut);
    const ok = lauf("haertung-pruefen.sh", ["config"]);
    expect(ok.status, ok.stdout + ok.stderr).toBe(0);
    expect(aufrufe()).toMatch(/-f \S+\/compose\.override\.yml config --format json/);
    writeFileSync(path.join(stub, "config.json"), gut.replace('"read_only":true', '"read_only":false').replace('"CENTRIC_DEMO":"false"', `"CENTRIC_X":"${GEHEIM}"`));
    const schlecht = lauf("haertung-pruefen.sh", ["config"]);
    expect(schlecht.status).toBe(1);
    expect(schlecht.stderr + schlecht.stdout).toMatch(/keine Umschaltung/);
    const protokoll = readFileSync(path.join(tmp, "protokoll.log"), "utf8");
    expect(protokoll).toMatch(/haertung config ok/);
    expect(protokoll).toMatch(/haertung config ABWEICHUNG/);
    for (const t of [schlecht.stdout, schlecht.stderr, protokoll]) { expect(t).not.toContain(GEHEIM); expect(t).not.toContain(PFEFFER); }
  });

  it("haertung-pruefen.sh container: inspect des Dienstes gegen dieselbe Sollliste", () => {
    const gut = inspectJson((c) => ({ ...c, Mounts: c.Mounts.map((m) => ({ ...m, Source: m.Source.replace(VERZ, verz) })) }));
    writeFileSync(path.join(stub, "inspect.json"), gut);
    const ok = lauf("haertung-pruefen.sh", ["container"]);
    expect(ok.status, ok.stdout + ok.stderr).toBe(0);
    expect(aufrufe()).toMatch(/^inspect centric-dp-web$/m);
    writeFileSync(path.join(stub, "inspect.json"), gut.replace('"ReadonlyRootfs":true', '"ReadonlyRootfs":false'));
    expect(lauf("haertung-pruefen.sh", ["container"]).status).toBe(1);
  });

  it("haertung-pruefen.sh: Docker-Fehler → Abbruch, nie stillschweigend OK", () => {
    const r = lauf("haertung-pruefen.sh", ["container"]);
    expect(r.status).not.toBe(0);
    expect(lauf("haertung-pruefen.sh", []).status).toBe(2);
  });
});
