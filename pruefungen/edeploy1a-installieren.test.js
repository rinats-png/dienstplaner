/* ==========================================================================
   E-DEPLOY-1a AP6: tor/installieren.sh (Ausführer-Modus) — trocken, ausführen, Rückbau, Schlüssel erzeugen,
   rotieren und entsorgen, alte Zugänge entziehen. Ohne root und ohne Server: Der Test legt einen eigenen Klon an
   und ersetzt darin NUR den Block der festen Orte (Pfade unter einem Wegwerfverzeichnis, ROOT_UID/ROOT_GID = dieser
   Lauf, Gruppe docker = eigene Gruppe) und PATH (Attrappen für docker, getent, runuser; tor.sh status als Attrappe).
   Echt sind git, ssh-keygen, baum-bauen.sh, baum-hash.sh und auf-main.sh. Die echte Trennung root/Betriebskonto,
   sshd und docker sind hier NICHT belegt (AP7).
   ========================================================================== */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawnSync, execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, cpSync, chmodSync, symlinkSync, readdirSync, statSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LINUX = process.platform === "linux" && existsSync("/usr/bin/ssh-keygen") && existsSync("/usr/bin/git");
const UID = process.getuid?.() ?? 0;
const GID = process.getgid?.() ?? 0;
const ICH = userInfo().username;
const GRUPPE = LINUX ? execFileSync("id", ["-gn"], { encoding: "utf8" }).trim() : "";
const QUELLE_URL = "https://github.com/rinats-png/dienstplaner.git";
const STARTBILD = "sha256:" + "a1".repeat(32);
const REV = "b2".repeat(20);

const SSHD_VORGABE = ["port 22", "authorizedkeysfile .ssh/authorized_keys .ssh/authorized_keys2", "authorizedkeyscommand none", "trustedusercakeys none",
  "authorizedprincipalsfile none", "authorizedprincipalscommand none", "passwordauthentication no", "kbdinteractiveauthentication no",
  "acceptenv LANG", "acceptenv LC_*", "permittunnel no", "permituserenvironment no", ""].join("\n");

const schreibe = (p, inhalt, modus = 0o644) => { mkdirSync(path.dirname(p), { recursive: true }); writeFileSync(p, inhalt); chmodSync(p, modus); };
const lies = (p) => readFileSync(p, "utf8");

let t, klon, stub, commit;
const P = {};
const git = (...a) => execFileSync("git", ["-C", klon, "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a], { encoding: "utf8" }).trim();
const pub = (name) => lies(path.join(t, "schluessel", `${name}.pub`)).trim();
const blob = (name) => pub(name).split(" ").slice(0, 2).join(" ");
const fp = (name) => execFileSync("ssh-keygen", ["-l", "-E", "sha256", "-f", path.join(t, "schluessel", `${name}.pub`)], { encoding: "utf8" }).split(" ")[1];

function klonAnlegen({ inventurCode = 0 } = {}) {
  klon = path.join(t, "klon");
  mkdirSync(klon);
  cpSync(path.join(REPO, "tor"), path.join(klon, "tor"), { recursive: true });
  cpSync(path.join(REPO, "deploy"), path.join(klon, "deploy"), { recursive: true });
  // Nur der Block der festen Orte und PATH werden ersetzt; alles andere ist der Stand des Repositorys.
  let s = lies(path.join(klon, "tor/installieren.sh"));
  const ersetzen = (alt, neu) => { expect(s.includes(alt), alt).toBe(true); s = s.replace(alt, neu); };
  for (const [k, v] of Object.entries({ TOR: P.tor, ZUSTAND: P.zustand, JOURNAL: P.journal, ABLAGE: P.ablage, VERZ: P.verz,
    WEB_DIR: P.web, ROOT_UID: String(UID), ROOT_GID: String(GID), DOCKER_GRUPPE: GRUPPE, ROOT_SCHLUESSEL: P.rootak, SSHD_ETC: P.sshd, ETC: P.etc })) {
    const m = s.match(new RegExp(`^${k}=.*$`, "m"));
    ersetzen(m[0], `${k}=${v}`);
  }
  ersetzen(s.match(/^PLUGIN_VERZ=.*$/m)[0], `PLUGIN_VERZ="${t}/plugins"`);
  ersetzen("export LC_ALL=C PATH=/usr/sbin:/usr/bin:/sbin:/bin", `export LC_ALL=C PATH=${stub}:/usr/sbin:/usr/bin:/sbin:/bin`);
  schreibe(path.join(klon, "tor/installieren.sh"), s, 0o755);
  // M-2b: Orte der sshd-Konfiguration für das Tor (lib/sshd-stand.sh) unter dem Wegwerfverzeichnis.
  const stand = path.join(klon, "tor/lib/sshd-stand.sh");
  const st = lies(stand);
  expect(st).toMatch(/^ETC=\/etc$/m);
  schreibe(stand, st.replace(/^ETC=\/etc$/m, `ETC=${P.etc}`), 0o755);
  schreibe(path.join(klon, "tor/lib/inventur.sh"), `#!/bin/bash\necho "INVENTUR attrappe"\nexit ${inventurCode}\n`, 0o755);
  execFileSync("git", ["-C", klon, "init", "-q", "-b", "main"]);
  git("add", "-A");
  git("commit", "-q", "-m", "stand");
  git("remote", "add", "origin", QUELLE_URL);
  commit = git("rev-parse", "HEAD");
  git("update-ref", "refs/remotes/origin/main", commit);
}

beforeEach(() => {
  if (!LINUX) return;
  t = mkdtempSync(path.join(tmpdir(), "torinst-"));
  Object.assign(P, {
    tor: path.join(t, "opt/centric-tor"), zustand: path.join(t, "var/centric-tor"), journal: path.join(t, "var/centric-tor-rueckbau"),
    ablage: path.join(t, "root/ablage"), verz: path.join(t, "app"), web: path.join(t, "web"), heim: path.join(t, "heim"),
    rootak: path.join(t, "root/.ssh/authorized_keys"), sshd: path.join(t, "etc/ssh"), etc: path.join(t, "etc"),
  });
  for (const d of ["opt", "var", "root"]) mkdirSync(path.join(t, d), { mode: 0o755 });
  stub = path.join(t, "stub");
  mkdirSync(stub);
  // Attrappen
  schreibe(path.join(stub, "getent"), `#!/bin/bash\n[[ "$1 $2" == "passwd ${ICH}" ]] && { echo "${ICH}:x:${UID}:${GID}::${P.heim}:/bin/bash"; exit 0; }\nexec /usr/bin/getent "$@"\n`, 0o755);
  schreibe(path.join(stub, "runuser"), String.raw`#!/bin/bash
while [[ "$1" != -- ]]; do shift; done; shift
n=$#; letzt="@{!n}"; v=$((n - 1)); davor="@{!v}"
if [[ "$letzt" == status && "$davor" == */tor.sh ]]; then
  [[ -f "@T@/status_fehler" ]] && { echo "TOR status FEHLER wurzel"; exit 4; }
  w="$(dirname "$davor")"
  echo "TOR status OK status kandidat=keiner kandidat-status=- aktiv=x rueckweg=gesperrt sperren=0 unterbrochen=nein zugang=abweichung tor-baum=$(bash "$w/lib/baum-hash.sh" "$w") konfig=$(bash "$w/lib/baum-hash.sh" --konfig "$w")"
  exit 0
fi
exec "$@"
`.replaceAll("@T@", t).replaceAll("@{", "${"), 0o755);
  schreibe(path.join(stub, "docker"), String.raw`#!/bin/bash
case "$*" in
  "inspect -f {{.Image}} centric-dp-web") cat "@T@/laufend" ;;
  image\ inspect*) echo "@REV@" ;;
  *) exit 1 ;;
esac
`.replaceAll("@T@", t).replace("@REV@", REV), 0o755);
  writeFileSync(path.join(t, "laufend"), STARTBILD + "\n");
  // sshd -T: wirksame Konfiguration aus der Datei „sshd“ (Vorgabewerte).
  schreibe(path.join(stub, "sshd"), `#!/bin/bash\n[[ "$1 $2" == "-T -C" ]] || exit 1\ncat "${t}/sshd.wirksam"\n`, 0o755);
  writeFileSync(path.join(t, "sshd.wirksam"), SSHD_VORGABE);
  // sshd-Dateien wie bei Debian/Ubuntu: Include des Verzeichnisses, Match nur als Kommentar.
  schreibe(path.join(P.sshd, "sshd_config"), `# Vorgabe\nInclude ${P.sshd}/sshd_config.d/*.conf\nUsePAM yes\n#Match User x\n`);
  schreibe(path.join(P.sshd, "sshd_config.d/50-anbieter.conf"), "PasswordAuthentication no\n");
  // Schlüssel (nur öffentliche Teile werden dem Installer gegeben)
  mkdirSync(path.join(t, "schluessel"));
  for (const n of ["betreiber", "betreiber2", "alt", "entwicklung"]) {
    execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", n, "-f", path.join(t, "schluessel", n)]);
  }
  // Server: Heim, Betriebsverzeichnis, Website
  schreibe(path.join(P.heim, ".ssh/authorized_keys"), `${pub("betreiber")}\ncommand="/home/x/deploy.sh",no-pty ${blob("alt")} alter-deploy\n`, 0o600);
  chmodSync(P.heim, 0o700); chmodSync(path.join(P.heim, ".ssh"), 0o700);
  schreibe(path.join(P.heim, ".config/centric-sicherung/env"), "X=1\n", 0o600);
  for (const d of ["data", "zustand"]) mkdirSync(path.join(P.verz, d), { recursive: true });
  schreibe(path.join(P.verz, ".env"), "CENTRIC_PFEFFER=x\n", 0o600);
  for (const f of ["compose.yml", "compose.override.yml", "FREIGEGEBENE-IMAGES.md"]) schreibe(path.join(P.verz, f), "x\n");
  schreibe(path.join(P.web, "releases/r1/index.html"), "alt\n");
  symlinkSync("releases/r1", path.join(P.web, "aktuell"));
  schreibe(P.rootak, `${pub("betreiber")}\n`, 0o600);
  klonAnlegen();
});
afterEach(() => { if (t) rmSync(t, { recursive: true, force: true }); });

const inst = (...a) => {
  const r = spawnSync("bash", [path.join(klon, "tor/installieren.sh"), ...a], { encoding: "utf8", timeout: 120_000, env: { PATH: "/usr/bin:/bin" } });
  return { code: r.status, aus: r.stdout + r.stderr };
};
const STANDARD = () => ["--commit", commit, "--konto", ICH, "--startbild", STARTBILD, "--betreiber-schluessel", path.join(t, "schluessel/betreiber.pub")];
const zustandBild = () => execFileSync("find", [t, "-path", stub, "-prune", "-o", "-printf", "%p %m %s %u\n"], { encoding: "utf8" });
const ak = () => lies(path.join(P.heim, ".ssh/authorized_keys"));
const AK_VORHER = () => `${pub("betreiber")}\ncommand="/home/x/deploy.sh",no-pty ${blob("alt")} alter-deploy\n`;

describe.skipIf(!LINUX)("installieren.sh: Aufruf", () => {
  it.each([
    [[]], [["neu"]], [["trocken", "--commit"]], [["trocken", "--commit", "abc"]], [["trocken", "--unbekannt", "x"]],
    [["trocken", "--konto", "a", "--konto", "b"]], [["trocken", "--konto", "root"]], [["rueckbau", "--commit", "0".repeat(40)]],
    [["schluessel-rotieren"]], [["schluessel-rotieren", "--rolle", "k0"]], [["alte-zugaenge-entziehen", "--ausfuehren"]],
    [["root-anmeldung-binden", "--ausfuehren"]], [["root-anmeldung-binden", "--root-abgewiesen", "--notzugang-geprueft"]], [["root-anmeldung-binden", "--zweite-sitzung-offen", "--notzugang-geprueft"]],
    [["trocken", "--commit", "0".repeat(40), "--konto", "a", "--startbild", STARTBILD]],
  ])("%j ⇒ 2", (a) => expect(inst(...a).code).toBe(2));
  it("ohne root: ausführen, Rückbau, Entsorgen und Entzug werden verweigert (Original, ROOT_UID 0)", () => {
    if (UID === 0) return;
    const orig = (...a) => spawnSync("bash", [path.join(REPO, "tor/installieren.sh"), ...a], { encoding: "utf8" });
    for (const a of [["ausfuehren", ...STANDARD()], ["rueckbau"], ["schluessel-entsorgen"], ["schluessel-rotieren", "--rolle", "k2", "--ausfuehren"],
      ["alte-zugaenge-entziehen", "--ausfuehren", "--zweite-sitzung-offen", "--notzugang-geprueft"], ["root-anmeldung-binden", "--ausfuehren", "--root-abgewiesen", "--notzugang-geprueft"]]) {
      const r = orig(...a);
      expect(r.status, a.join(" ")).toBe(2);
      expect(r.stderr).toContain("nur als root");
    }
  });
});

describe.skipIf(!LINUX)("installieren.sh trocken", () => {
  it("vollständiger Plan, Prüfsummen und Inventur; nichts verändert, kein privater Schlüssel", () => {
    const vorher = zustandBild();
    const r = inst("trocken", ...STANDARD());
    expect(r.code, r.aus).toBe(0);
    for (const w of ["PLAN: Code des Tors", "PLAN: Prüfsummen", "PLAN: Zustand", "PLAN: " + P.web, "PLAN: K1, K2, K3", "PLAN: authorized_keys", "PLAN: Selbstprüfung",
      "INVENTUR attrappe", "TROCKENLAUF — nichts verändert.", `Betreiberschlüssel: ${fp("betreiber")}`]) expect(r.aus).toContain(w);
    expect(r.aus).toMatch(/^tor-baum=[0-9a-f]{64}$/m);
    expect(r.aus).toMatch(/^[0-9a-f]{64} {2}\.\/tor\.sh$/m);
    expect(zustandBild()).toBe(vorher);
  });
  it.each([
    ["anderer Commit", (a) => a.map((x) => (x === commit ? "f".repeat(40) : x)), "HEAD des Klons ist nicht"],
    ["Startbild ist nicht das laufende", (a) => a.map((x) => (x === STARTBILD ? "sha256:" + "c".repeat(64) : x)), "ist nicht das laufende Bild"],
  ])("%s ⇒ Mangel, Rückgabe 3, nichts verändert", (_n, aendern, text) => {
    const vorher = zustandBild();
    const r = inst("trocken", ...aendern(STANDARD()));
    expect(r.code).toBe(3);
    expect(r.aus).toContain(text);
    expect(r.aus).not.toContain("PLAN:");
    expect(zustandBild()).toBe(vorher);
  });
  it.each([
    ["unversionierte Datei im Klon", () => writeFileSync(path.join(klon, "neu.txt"), "x"), "Klon nicht sauber"],
    ["geänderte Datei im Klon", () => writeFileSync(path.join(klon, "tor/tor.sh"), "x"), "Klon nicht sauber"],
    ["Zwischen-Commit statt erster Elternlinie", () => {
      git("checkout", "-q", "-b", "z"); writeFileSync(path.join(klon, "z"), "z"); git("add", "-A"); git("commit", "-q", "-m", "z");
      const z = git("rev-parse", "HEAD"); git("checkout", "-q", "main"); git("merge", "-q", "--no-ff", "-m", "m", "z");
      git("update-ref", "refs/remotes/origin/main", git("rev-parse", "HEAD")); git("checkout", "-q", z); commit = z;
    }, "nicht auf der ersten Elternlinie"],
    ["falscher origin", () => git("remote", "set-url", "origin", "https://github.com/fremd/dienstplaner.git"), "origin des Klons"],
    ["für andere schreibbare Datei im Klon", () => chmodSync(path.join(klon, "deploy/deploy.sh"), 0o777), "für andere schreibbar"],
    ["Tor schon installiert", () => mkdirSync(P.tor), "besteht schon"],
    ["Betriebsverzeichnis mit fremd schreibbarer Datei", () => chmodSync(path.join(P.verz, "compose.yml"), 0o666), "im Betriebsverzeichnis"],
    [".env für andere lesbar", () => chmodSync(path.join(P.verz, ".env"), 0o644), ".env: Rechte"],
    ["Verweis im Betriebsverzeichnis", () => symlinkSync("/etc/passwd", path.join(P.verz, "x")), "im Betriebsverzeichnis"],
    ["Sicherungskonfiguration fehlt", () => rmSync(path.join(P.heim, ".config/centric-sicherung/env")), "Sicherungskonfiguration"],
    ["Website-Link zeigt nach draußen", () => { rmSync(path.join(P.web, "aktuell")); symlinkSync("/etc", path.join(P.web, "aktuell")); }, "aktuell zeigt nicht"],
    ["Zugang des Tors steht schon", () => writeFileSync(path.join(P.heim, ".ssh/authorized_keys"), `${AK_VORHER()}command="${P.tor}/tor-ssh k1",restrict ${blob("alt")}\n`), "schon Zugänge des Tors"],
  ])("%s ⇒ Mangel", (_n, angriff, text) => {
    angriff();
    const r = inst("trocken", ...STANDARD());
    expect(r.code).toBe(3);
    expect(r.aus).toContain(text);
  });
  it("Inventur unvollständig ⇒ Mangel", () => {
    rmSync(klon, { recursive: true, force: true });
    klonAnlegen({ inventurCode: 3 });
    const r = inst("trocken", ...STANDARD());
    expect(r.code).toBe(3);
    expect(r.aus).toContain("Inventur unvollständig");
  });
  it("Entwicklungsschlüssel: Vorgabe k0; gleich einem Betreiberschlüssel oder schon ohne Zwangsbefehl eingetragen ⇒ Mangel", () => {
    expect(inst("trocken", ...STANDARD(), "--entwicklung", path.join(t, "schluessel/entwicklung.pub")).aus).toContain(`Entwicklungsschlüssel (k0): ${fp("entwicklung")}`);
    expect(inst("trocken", ...STANDARD(), "--entwicklung", path.join(t, "schluessel/betreiber.pub")).aus).toContain("zugleich Betreiberschlüssel");
    expect(inst("trocken", ...STANDARD(), "--entwicklung", path.join(t, "schluessel/alt.pub")).aus).toContain("steht schon ohne Zwangsbefehl");
    expect(inst("trocken", ...STANDARD(), "--entwicklung", path.join(t, "schluessel/entwicklung"), "--entwicklung-rolle", "k1").aus)
      .toContain("kein einzelner öffentlicher Schlüssel");
  });
});

describe.skipIf(!LINUX)("installieren.sh ausfuehren und rueckbau", () => {
  const installieren = (...extra) => {
    const r = inst("ausfuehren", ...STANDARD(), ...extra);
    expect(r.code, r.aus).toBe(0);
    return r;
  };
  it("legt Tor, Konfiguration, Zustand mit Startvermerk, Schlüssel und Zugänge an; private Schlüssel nie auf der Ausgabe", () => {
    const r = installieren("--entwicklung", path.join(t, "schluessel/entwicklung.pub"));
    // Code und Konfiguration
    expect(existsSync(path.join(P.tor, "tor.sh"))).toBe(true);
    expect(existsSync(path.join(P.tor, "installieren.sh"))).toBe(false);
    const konf = lies(path.join(P.tor, "tor.conf"));
    expect(konf).toMatch(/^MODUS=ausfuehrer$/m);
    expect(konf).toContain(`ZUGANG_DATEIEN=${P.heim}/.ssh/authorized_keys:${P.rootak}\n`);
    expect(konf).toContain(`SCHALTER=${P.tor}/schalter/autonom/vps-deploy.sh\n`);
    expect(konf.split("\n").filter(Boolean).map((z) => z.split("=")[0]).sort()).toEqual(["ANWENDUNG_URL", "CURL", "DOCKER", "FREIGABEN", "GIT", "HEIM",
      "KONTAKT_MAIL", "MODUS", "QUELLE_URL", "SCHALTER", "SICHERUNG_KONFIG", "SICHERUNG_VERZ", "SSH_KEYGEN", "VERZ", "WEB_DIR", "WEB_HOST", "ZUGANG_DATEIEN", "ZUSTAND"]);
    expect(lies(path.join(P.tor, "betreiber-schluessel"))).toContain(`${fp("betreiber")}\n`);
    for (const f of ["tor.conf", "sperrliste", "betreiber-schluessel"]) expect(statSync(path.join(P.tor, f)).mode & 0o777).toBe(0o644);
    // K3-T: Die Sperrliste trägt von Anfang an die eingebaute Sperrtabelle von ruecksprung.sh und die gesperrten Zeilen der Freigabeliste (Format des Tors)
    const sperrzeilen = lies(path.join(P.tor, "sperrliste")).split("\n").filter((z) => z && !z.startsWith("#"));
    expect(sperrzeilen.every((z) => /^(commit [0-9a-f]{40}|quelle [0-9a-f]{64}|bild sha256:[0-9a-f]{64})$/.test(z))).toBe(true);
    const tabelle = [...readFileSync(path.join(REPO, "deploy/ruecksprung.sh"), "utf8").matchAll(/^\s*\$'(sha256:[0-9a-f]{64})\\t([0-9a-f]{40})\\t/gm)];
    expect(tabelle.length).toBeGreaterThanOrEqual(2);
    for (const [, id, commit] of tabelle) { expect(sperrzeilen).toContain(`bild ${id}`); expect(sperrzeilen).toContain(`commit ${commit}`); }
    const liste = readFileSync(path.join(REPO, "deploy/FREIGEGEBENE-IMAGES.md"), "utf8").split("\n").filter((z) => /^\|.*\|\s*gesperrt\s*\|/.test(z));
    for (const z of liste) {
      const id = /`(sha256:[0-9a-f]{64})`/.exec(z); if (id) expect(sperrzeilen).toContain(`bild ${id[1]}`);
      const c = /`([0-9a-f]{40})`/.exec(z); if (c) expect(sperrzeilen).toContain(`commit ${c[1]}`);
    }
    expect(liste.length).toBeGreaterThan(0);
    expect(sperrzeilen.length).toBe(new Set(sperrzeilen).size);
    const baum = execFileSync("bash", [path.join(REPO, "tor/lib/baum-hash.sh"), P.tor], { encoding: "utf8" }).trim();
    expect(r.aus).toContain(`tor-baum=${baum}`);
    expect(r.aus).toMatch(/^konfig=[0-9a-f]{64}$/m);
    expect(r.aus).toContain(`TOR status OK status`);
    // Zustand
    expect(statSync(P.zustand).mode & 0o777).toBe(0o700);
    expect(lies(path.join(P.zustand, "verlauf"))).toMatch(new RegExp(`^start 0 ${REV} ${"0".repeat(64)} ${STARTBILD} \\d{8}T\\d{6}Z\\n$`));
    expect(statSync(path.join(P.zustand, "verlauf")).mode & 0o777).toBe(0o600);
    // Schlüssel: nur als Datei, base64 in einer Zeile, 0600; nichts davon auf der Ausgabe
    expect(statSync(P.ablage).mode & 0o777).toBe(0o700);
    for (const k of ["k1", "k2", "k3"]) {
      const f = path.join(P.ablage, `${k}.b64`);
      expect(statSync(f).mode & 0o777).toBe(0o600);
      const b64 = lies(f);
      expect(b64).toMatch(/^[A-Za-z0-9+/=]+$/);
      const privat = Buffer.from(b64, "base64").toString("utf8");
      expect(privat).toContain("OPENSSH PRIVATE KEY");
      expect(r.aus).not.toContain(b64.slice(0, 40));
      expect(r.aus).not.toContain(privat.split("\n")[1]);
      expect(existsSync(path.join(P.ablage, k))).toBe(false);
    }
    expect(r.aus).not.toContain("PRIVATE KEY");
    // Zugänge: alte Zeilen unverändert vorn, je Rolle genau eine Zeile mit Zwangsbefehl und restrict
    const z = ak();
    expect(z.startsWith(AK_VORHER())).toBe(true);
    for (const k of ["k1", "k2", "k3"]) {
      const zeilen = z.split("\n").filter((x) => x.startsWith(`command="${P.tor}/tor-ssh ${k}",restrict ssh-ed25519 `));
      expect(zeilen, k).toHaveLength(1);
      expect(zeilen[0]).toContain(lies(path.join(P.ablage, `${k}.pub`)).split(" ")[1]);
    }
    expect(z).toContain(`command="${P.tor}/tor-ssh k0",restrict ${blob("entwicklung")} centric-entwicklung\n`);
    expect(spawnSync("ssh-keygen", ["-l", "-f", path.join(P.heim, ".ssh/authorized_keys")]).status).toBe(0);
    expect(existsSync(path.join(P.journal, "authorized_keys.vorher"))).toBe(true);
  });

  it("das echte tor.sh nimmt die Installation an: zugang=abweichung bis H6, danach zugang=ok", () => {
    installieren();
    // Nur CODE_UID (im Betrieb root) und die Plugin-Orte des Rechners im installierten Tor; alles andere ist echt.
    const f = path.join(P.tor, "tor.sh");
    writeFileSync(f, lies(f).replace(/^CODE_UID=0$/m, `CODE_UID=${UID}`).replace(/^PLUGIN_VERZ=.*$/m, `PLUGIN_VERZ="${t}/plugins"`));
    const status = () => spawnSync(f, ["status"], { encoding: "utf8", timeout: 60_000, env: {} }).stdout;
    // die Zahl der Sperren ist die der Zeilen der eingebauten Sperrliste (K3-T), nicht null
    const sperren = lies(path.join(P.tor, "sperrliste")).split("\n").filter((l) => l && !l.startsWith("#")).length;
    expect(sperren).toBeGreaterThan(0);
    const muster = (z) => new RegExp(`^TOR status OK status kandidat=keiner kandidat-status=- aktiv=${REV} rueckweg=gesperrt sperren=${sperren} unterbrochen=nein zugang=${z} tor-baum=[0-9a-f]{64} konfig=[0-9a-f]{64}\n$`);
    expect(status()).toMatch(muster("abweichung"));
    schreibe(path.join(P.zustand, "protokoll.log"), lies(path.join(P.zustand, "protokoll.log")) +
      `2026-12-08T10:00:00Z abnahme OK abgenommen commit=${"1".repeat(40)} bild=${STARTBILD}\n`, 0o600);
    const h6 = inst("alte-zugaenge-entziehen", "--ausfuehren", "--zweite-sitzung-offen", "--notzugang-geprueft");
    expect(h6.code, h6.aus).toBe(0);
    // H-2: Die Schlüssel aus H4 bleiben auch nach H6 abweichend, bis alle drei neu erzeugt sind.
    expect(status()).toMatch(muster("abweichung"));
    for (const [rolle, danach] of [["k1", "abweichung"], ["k2", "abweichung"], ["k3", "ok"]]) {
      const r = inst("schluessel-rotieren", "--rolle", rolle, "--ausfuehren");
      expect(r.code, r.aus).toBe(0);
      expect(status()).toMatch(muster(danach));
    }
  });

  it("H-2: vor H6 rotierte Schlüssel bleiben vorläufig; ohne H6 wird eine bestehende Schlüsseldatei nicht ersetzt", () => {
    const r = installieren();
    expect(r.aus).toContain("NUR K1");
    const liste = () => lies(path.join(P.tor, "tor-schluessel"));
    expect(liste().match(/ vorlaeufig$/gm)).toHaveLength(3);
    expect(inst("schluessel-rotieren", "--rolle", "k2", "--ausfuehren").code).toBe(3);
    expect(inst("schluessel-entsorgen").code).toBe(0);
    const n = inst("schluessel-rotieren", "--rolle", "k2", "--ausfuehren");
    expect(n.code, n.aus).toBe(0);
    expect(n.aus).toContain("bleibt vorläufig");
    expect(liste()).toMatch(/^k2 SHA256:\S{43} vorlaeufig$/m);
    expect(existsSync(path.join(P.journal, "h6"))).toBe(false);
  });

  it("--entwicklung-rolle k1 nur ausdrücklich", () => {
    installieren("--entwicklung", path.join(t, "schluessel/entwicklung.pub"), "--entwicklung-rolle", "k1");
    expect(ak()).toContain(`command="${P.tor}/tor-ssh k1",restrict ${blob("entwicklung")} centric-entwicklung\n`);
  });

  it("Selbstprüfung scheitert ⇒ sofort Rückbau: Zugänge, Tor, Ablage weg, Zustand beiseite, Rückgabe 4", () => {
    writeFileSync(path.join(t, "status_fehler"), "");
    const r = inst("ausfuehren", ...STANDARD());
    expect(r.code).toBe(4);
    expect(r.aus).toContain("GESCHEITERT: Selbstprüfung");
    expect(r.aus).toContain("Rückbau vollständig");
    expect(ak()).toBe(AK_VORHER());
    expect(existsSync(P.tor)).toBe(false);
    expect(existsSync(P.ablage)).toBe(false);
    expect(existsSync(P.zustand)).toBe(false);
    expect(readdirSync(path.join(t, "var")).some((n) => n.startsWith("centric-tor.rueckbau-"))).toBe(true);
    expect(existsSync(P.journal)).toBe(false);
  });

  it("rueckbau entfernt nur die Zugänge des Tors; später eingetragene Zeilen bleiben", () => {
    installieren();
    writeFileSync(path.join(P.heim, ".ssh/authorized_keys"), ak() + `${pub("betreiber2")}\n`);
    expect(inst("rueckbau-trocken").aus).toContain("TROCKENLAUF");
    expect(existsSync(P.tor)).toBe(true);
    const r = inst("rueckbau");
    expect(r.code, r.aus).toBe(0);
    expect(ak()).toBe(AK_VORHER() + `${pub("betreiber2")}\n`);
    expect(existsSync(P.tor)).toBe(false);
    expect(inst("rueckbau").code).toBe(3);
  });

  it("schluessel-entsorgen löscht die Ablage; schluessel-rotieren ersetzt genau die eine Zeile der Rolle", () => {
    installieren();
    expect(inst("schluessel-rotieren", "--rolle", "k2").aus).toContain("besteht noch (erst schluessel-entsorgen)");
    expect(inst("schluessel-entsorgen").code).toBe(0);
    expect(existsSync(P.ablage)).toBe(false);
    const vorher = ak();
    const alt = vorher.split("\n").find((x) => x.includes("tor-ssh k2"));
    const trocken = inst("schluessel-rotieren", "--rolle", "k2");
    expect(trocken.aus).toContain("TROCKENLAUF");
    expect(ak()).toBe(vorher);
    const r = inst("schluessel-rotieren", "--rolle", "k2", "--ausfuehren");
    expect(r.code, r.aus).toBe(0);
    const neu = ak().split("\n").find((x) => x.includes("tor-ssh k2"));
    expect(neu).not.toBe(alt);
    expect(ak().split("\n").filter((x) => x.includes("tor-ssh k2"))).toHaveLength(1);
    expect(ak().replace(neu, alt)).toBe(vorher);
    expect(r.aus).not.toContain("PRIVATE KEY");
    expect(readdirSync(P.journal).some((n) => n.startsWith("rotation-") && n.endsWith("-k2-authorized_keys"))).toBe(true);
  });

  it("H-1: tor-schluessel nennt Rolle und Fingerabdruck jeder Zeile; die Rotation schreibt sie mit", () => {
    installieren("--entwicklung", path.join(t, "schluessel/entwicklung.pub"));
    const fpAblage = (k) => execFileSync("ssh-keygen", ["-l", "-E", "sha256", "-f", path.join(P.ablage, `${k}.pub`)], { encoding: "utf8" }).split(" ")[1];
    const liste = () => lies(path.join(P.tor, "tor-schluessel")).split("\n").filter((z) => z && !z.startsWith("#")).map((z) => z.split(" ").slice(0, 2).join(" "));
    expect(liste()).toEqual([...["k1", "k2", "k3"].map((k) => `${k} ${fpAblage(k)}`), `k0 ${fp("entwicklung")}`]);
    expect(statSync(path.join(P.tor, "tor-schluessel")).mode & 0o777).toBe(0o644);
    const alt = liste().find((z) => z.startsWith("k2 "));
    expect(inst("schluessel-entsorgen").code).toBe(0);
    expect(inst("schluessel-rotieren", "--rolle", "k2", "--ausfuehren").code).toBe(0);
    expect(liste()).toContain(`k2 ${fpAblage("k2")}`);
    expect(liste()).not.toContain(alt);
    expect(liste()).toHaveLength(4);
  });
  it("H-1: Entwicklungsrechner mit k1 ⇒ die Rotation von k1 ersetzt nur den Zugang der Umgebung", () => {
    installieren("--entwicklung", path.join(t, "schluessel/entwicklung.pub"), "--entwicklung-rolle", "k1");
    expect(inst("schluessel-entsorgen").code).toBe(0);
    const r = inst("schluessel-rotieren", "--rolle", "k1", "--ausfuehren");
    expect(r.code, r.aus).toBe(0);
    expect(ak()).toContain(blob("entwicklung"));
    expect(ak().split("\n").filter((x) => x.includes("tor-ssh k1"))).toHaveLength(2);
  });

  it.each([
    ["unversionierte Datei im Klon", () => writeFileSync(path.join(klon, "neu.txt"), "x"), "Klon nicht sauber"],
    ["anderer Stand als im Journal", () => git("commit", "-q", "--allow-empty", "-m", "anders"), "HEAD des Klons ist nicht"],
    ["Journal ohne Commit", () => {
      const f = path.join(P.journal, "angaben");
      writeFileSync(f, lies(f).replace(/^commit=.*\n/m, ""));
    }, "Journal nennt keinen Commit"],
  ])("D-1: %s ⇒ Rotation, Entsorgen und Entzug verweigern, nichts verändert", (_n, angriff, text) => {
    installieren();
    writeFileSync(path.join(P.zustand, "protokoll.log"), `2026-12-08T10:00:00Z abnahme OK abgenommen commit=${"1".repeat(40)} bild=${STARTBILD}\n`);
    angriff();
    const vorher = [ak(), lies(path.join(P.tor, "tor-schluessel")), ...["k1", "k2", "k3"].map((k) => lies(path.join(P.ablage, `${k}.b64`)))];
    for (const a of [["schluessel-entsorgen"], ["schluessel-rotieren", "--rolle", "k2", "--ausfuehren"],
      ["alte-zugaenge-entziehen", "--ausfuehren", "--zweite-sitzung-offen", "--notzugang-geprueft"], ["root-anmeldung-binden", "--ausfuehren", "--root-abgewiesen", "--notzugang-geprueft"]]) {
      const r = inst(...a);
      expect(r.code, a[0] + r.aus).toBe(3);
      expect(r.aus).toContain(text);
    }
    expect([ak(), lies(path.join(P.tor, "tor-schluessel")), ...["k1", "k2", "k3"].map((k) => lies(path.join(P.ablage, `${k}.b64`)))]).toEqual(vorher);
    expect(inst("rueckbau-trocken").code).toBe(0);
  });

  // M-2b: /root bleibt 0700. Statt die Schlüssel von root zu lesen, bindet sich das Tor an die gesperrte root-Anmeldung.
  describe("root-anmeldung-binden (M-2b)", () => {
    const GESPERRT = SSHD_VORGABE + "permitrootlogin no\n";
    const konf = () => lies(path.join(P.tor, "tor.conf"));
    const binden = (...a) => inst("root-anmeldung-binden", ...a);
    const echtesTor = () => {
      const f = path.join(P.tor, "tor.sh");
      writeFileSync(f, lies(f).replace(/^CODE_UID=0$/m, `CODE_UID=${UID}`).replace(/^PLUGIN_VERZ=.*$/m, `PLUGIN_VERZ="${t}/plugins"`));
      return () => /zugang=([a-z]+)/.exec(spawnSync(f, ["status"], { encoding: "utf8", timeout: 60_000, env: {} }).stdout)?.[1];
    };
    const warten = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30); // gröber als ein Zeitstempel-Takt
    const defaultSsh = () => path.join(P.etc, "default/ssh");
    // Lage nach H6 und Rotation, ohne beides auszuführen (den echten Weg geht der Ende-zu-Ende-Fall).
    const nachRotation = () => {
      const f = path.join(P.tor, "tor-schluessel");
      writeFileSync(f, lies(f).replaceAll(" vorlaeufig", ""));
      writeFileSync(path.join(P.journal, "h6"), "x\n");
    };
    const bereit = () => { installieren(); nachRotation(); };
    beforeEach(() => schreibe(defaultSsh(), "# Vorgabe\nSSHD_OPTS=\n"));
    it("harte Voraussetzung: ohne --notzugang-geprueft wird nicht gebunden (Aufruf 2); die Probe nennt die Voraussetzungen", () => {
      bereit();
      writeFileSync(path.join(t, "sshd.wirksam"), GESPERRT);
      const alt = konf();
      const probe = binden();
      expect(probe.code, probe.aus).toBe(0);
      expect(probe.aus).toContain("VORAUSSETZUNG (hart; fehlt eines, nichts entziehen und nichts binden)");
      expect(probe.aus).toContain("Konsole des Anbieters");
      expect(binden("--ausfuehren", "--root-abgewiesen").code).toBe(2);
      expect(binden("--ausfuehren", "--notzugang-geprueft").code).toBe(2);
      expect(konf()).toBe(alt);
    });
    it.each([
      ["H6 nicht vermerkt", () => rmSync(path.join(P.journal, "h6")), "H6 ist nicht vermerkt"],
      ["k2 noch vorläufig", () => {
        const f = path.join(P.tor, "tor-schluessel");
        writeFileSync(f, lies(f).replace(/^(k2 \S+)$/m, "$1 vorlaeufig"));
      }, "k2 ist noch vorläufig"],
      ["/etc/default/ssh fehlt", () => rmSync(defaultSsh()), "fehlt, ist unsicher"],
      ["/etc/default/ssh ohne SSHD_OPTS=", () => writeFileSync(defaultSsh(), "# nichts\n"), "fehlt die Zeile SSHD_OPTS="],
      ["übergreifendes Drop-in service.d", () => schreibe(path.join(P.etc, "systemd/system/service.d/x.conf"), "[Service]\nEnvironment=SSHD_OPTS=-oPermitRootLogin=yes\n"), "übergreifendes Drop-in"],
      ["übergreifendes Drop-in socket.d", () => schreibe(path.join(P.etc, "systemd/system/socket.d/x.conf"), "[Socket]\n"), "übergreifendes Drop-in"],
      ["system.control", () => schreibe(path.join(P.etc, "systemd/system.control/ssh.service.d/x.conf"), "[Service]\n"), "übergreifendes Drop-in"],
      ["PermitRootLogin prohibit-password", () => writeFileSync(path.join(t, "sshd.wirksam"), SSHD_VORGABE + "permitrootlogin prohibit-password\n"), "PermitRootLogin ist nicht no"],
      ["PermitRootLogin fehlt", () => writeFileSync(path.join(t, "sshd.wirksam"), SSHD_VORGABE), "PermitRootLogin ist nicht no"],
      ["Startoption in /etc/default/ssh", () => schreibe(path.join(P.etc, "default/ssh"), 'SSHD_OPTS="-o PermitRootLogin=yes"\n'), "Startoption"],
      ["eigene Unit", () => schreibe(path.join(P.etc, "systemd/system/ssh.service"), "[Service]\n"), "eigene Unit"],
      ["Drop-in der Unit", () => schreibe(path.join(P.etc, "systemd/system/ssh.service.d/x.conf"), "[Service]\nExecStart=\n"), "Drop-in"],
      ["Alias auf fremde Unit", () => { mkdirSync(path.join(P.etc, "systemd/system"), { recursive: true }); symlinkSync("/tmp/x.service", path.join(P.etc, "systemd/system/sshd.service")); }, "verweist nicht"],
      ["Match-Block", () => schreibe(path.join(P.sshd, "sshd_config.d/60-x.conf"), "Match Address 203.0.113.7\n  PermitRootLogin yes\n"), "Match in"],
      ["Änderung während der Prüfung", () => {
        // sshd -T läuft zwischen den beiden Erfassungen: Hier ändert „jemand“ die Konfiguration.
        schreibe(path.join(stub, "sshd"), `#!/bin/bash\n[[ "$1 $2" == "-T -C" ]] || exit 1\nsleep 0.05; echo "# x" >>"${P.sshd}/sshd_config.d/50-anbieter.conf"\ncat "${t}/sshd.wirksam"\n`, 0o755);
      }, "während der Prüfung verändert"],
    ])("Mangel: %s ⇒ 3, tor.conf unverändert", (_n, vorher, text) => {
      bereit();
      writeFileSync(path.join(t, "sshd.wirksam"), GESPERRT);
      vorher();
      const alt = konf();
      const r = binden("--ausfuehren", "--root-abgewiesen", "--notzugang-geprueft");
      expect(r.code, r.aus).toBe(3);
      expect(r.aus).toContain(text);
      expect(konf()).toBe(alt);
    });
    it("leeres SSHD_OPTS und der Alias der Distribution sind kein Mangel; Trockenlauf ändert nichts", () => {
      bereit();
      writeFileSync(path.join(t, "sshd.wirksam"), GESPERRT);
      schreibe(path.join(P.etc, "default/ssh"), "# Vorgabe\nSSHD_OPTS=\n");
      mkdirSync(path.join(P.etc, "systemd/system"), { recursive: true });
      symlinkSync("/lib/systemd/system/ssh.service", path.join(P.etc, "systemd/system/sshd.service"));
      const alt = konf();
      const r = binden();
      expect(r.code, r.aus).toBe(0);
      expect(r.aus).toContain("TROCKENLAUF");
      expect(r.aus).toContain("ROOT LOGIN REFUSED");
      expect(r.aus).toContain("Konsole des Anbieters muss einmal tatsächlich gelungen sein");
      expect(r.aus).toMatch(/PLAN: ZUGANG_DATEIEN=\S+ \(ohne root\), SSHD_STAND=[0-9a-f]{64}/);
      expect(konf()).toBe(alt);
    });
    it("F-2: Ablage noch da ⇒ nur Hinweis auf schluessel-entsorgen, Bindung trotzdem möglich; nach dem Entsorgen kein Hinweis", () => {
      bereit();
      writeFileSync(path.join(t, "sshd.wirksam"), GESPERRT);
      expect(existsSync(P.ablage)).toBe(true);
      const hinweis = "HINWEIS: " + P.ablage + " besteht noch";
      const r = binden();
      expect(r.code, r.aus).toBe(0);
      expect(r.aus).toContain(hinweis);
      expect(r.aus).toContain("schluessel-entsorgen");
      const r2 = binden("--ausfuehren", "--root-abgewiesen", "--notzugang-geprueft");
      expect(r2.code, r2.aus).toBe(0);
      expect(r2.aus).toContain(hinweis);
      expect(r2.aus).toContain("Gebunden.");
      expect(inst("schluessel-entsorgen").code).toBe(0);
      expect(existsSync(P.ablage)).toBe(false);
      const r3 = binden();
      expect(r3.code, r3.aus).toBe(0);
      expect(r3.aus).not.toContain("HINWEIS: " + P.ablage);
    });
    it("Ende zu Ende mit dem echten tor.sh: /root unlesbar ⇒ abweichung; nach der Bindung ok; jede Änderung an sshd ⇒ abweichung", () => {
      installieren();
      const zugang = echtesTor();
      writeFileSync(path.join(P.zustand, "protokoll.log"), `2026-12-08T10:00:00Z abnahme OK abgenommen commit=${"1".repeat(40)} bild=${STARTBILD}\n`, { mode: 0o600 });
      expect(inst("alte-zugaenge-entziehen", "--ausfuehren", "--zweite-sitzung-offen", "--notzugang-geprueft").code).toBe(0);
      for (const rolle of ["k1", "k2", "k3"]) expect(inst("schluessel-rotieren", "--rolle", rolle, "--ausfuehren").code).toBe(0);
      expect(zugang()).toBe("ok");
      // M-2b: /root/.ssh für das Betriebskonto nicht lesbar (übliche Rechte) ⇒ dauerhaft abweichung.
      chmodSync(path.dirname(P.rootak), 0o000);
      try {
        expect(zugang()).toBe("abweichung");
        writeFileSync(path.join(t, "sshd.wirksam"), GESPERRT);
        const r = binden("--ausfuehren", "--root-abgewiesen", "--notzugang-geprueft");
        expect(r.code, r.aus).toBe(0);
        expect(konf()).toMatch(new RegExp(`^ZUGANG_DATEIEN=${P.heim}/\\.ssh/authorized_keys$`, "m"));
        expect(konf()).toMatch(/^SSHD_STAND=[0-9a-f]{64}$/m);
        expect(konf()).not.toContain(P.rootak);
        expect(readdirSync(P.journal).some((n) => n.startsWith("tor.conf.vor-bindung-"))).toBe(true);
        expect(r.aus).toContain(`${P.sshd}/sshd_config.d/50-anbieter.conf`);
        expect(zugang()).toBe("ok");
        // Jede spätere Änderung an den Orten von sshd, auch nur der Rechte, ⇒ abweichung (fail-closed), bis root
        // erneut prüft und bindet.
        warten();
        chmodSync(path.join(P.sshd, "sshd_config.d/50-anbieter.conf"), 0o600);
        expect(zugang()).toBe("abweichung");
        warten();
        const r2 = binden("--ausfuehren", "--root-abgewiesen", "--notzugang-geprueft");
        expect(r2.code, r2.aus).toBe(0);
        expect(zugang()).toBe("ok");
        warten();
        schreibe(path.join(P.sshd, "sshd_config.d/60-neu.conf"), "PermitRootLogin yes\n");
        expect(zugang()).toBe("abweichung");
      } finally {
        chmodSync(path.dirname(P.rootak), 0o755);
      }
    });
  });

  describe("alte-zugaenge-entziehen (H6)", () => {
    const abnahmeVermerken = () => writeFileSync(path.join(P.zustand, "protokoll.log"), `2026-12-08T10:00:00Z abnahme OK abgenommen commit=${"1".repeat(40)} bild=${STARTBILD}\n`);
    it("erst nach bestandenem Ersatz (erfolgreiche Abnahme über das Tor)", () => {
      installieren();
      const r = inst("alte-zugaenge-entziehen");
      expect(r.code).toBe(3);
      expect(r.aus).toContain("noch keine erfolgreiche Abnahme");
    });
    it("harte Voraussetzung: ohne --notzugang-geprueft wird nichts entzogen (Aufruf 2); die Probe nennt die Voraussetzungen", () => {
      installieren();
      abnahmeVermerken();
      const vorher = ak();
      const probe = inst("alte-zugaenge-entziehen");
      expect(probe.code, probe.aus).toBe(0);
      expect(probe.aus).toContain("VORAUSSETZUNG (hart; fehlt eines, nichts entziehen und nichts binden)");
      for (const w of ["Konsole des Anbieters", "dritter Betreiberschlüssel", "Kandidat und Abnahme über das Tor", "Betreibertoken widerrufen"]) {
        expect(probe.aus, w).toContain(w);
      }
      for (const a of [["--ausfuehren", "--zweite-sitzung-offen"], ["--ausfuehren", "--notzugang-geprueft"], ["--notzugang-geprueft"]]) {
        const r = inst("alte-zugaenge-entziehen", ...a);
        expect(r.code, a.join(" ")).toBe(2);
      }
      const ohne = inst("alte-zugaenge-entziehen", "--ausfuehren", "--zweite-sitzung-offen");
      expect(ohne.aus).toContain("--notzugang-geprueft");
      expect(ak()).toBe(vorher);
      expect(existsSync(path.join(P.journal, "h6"))).toBe(false);
    });
    it("auch mit der Erklärung bleibt der Ersatzweg des Tors Pflicht: ohne erfolgreiche Abnahme wird nichts entzogen", () => {
      installieren();
      const vorher = ak();
      const r = inst("alte-zugaenge-entziehen", "--ausfuehren", "--zweite-sitzung-offen", "--notzugang-geprueft");
      expect(r.code, r.aus).toBe(3);
      expect(r.aus).toContain("noch keine erfolgreiche Abnahme");
      expect(ak()).toBe(vorher);
    });
    it("trocken zeigt nur Fingerabdrücke; ausführen entfernt den alten Zugang, behält Betreiber und Tor", () => {
      installieren();
      abnahmeVermerken();
      const vorher = ak();
      const r = inst("alte-zugaenge-entziehen");
      expect(r.code, r.aus).toBe(0);
      expect(r.aus).toContain(`BEHALTEN betreiber ${fp("betreiber")}`);
      expect(r.aus).toContain("ENTFERNEN zeile-mit-optionen-oder-unbekannt");
      expect(r.aus).not.toContain(blob("alt").split(" ")[1]);
      expect(ak()).toBe(vorher);
      expect(inst("alte-zugaenge-entziehen", "--ausfuehren").code).toBe(2);
      const a = inst("alte-zugaenge-entziehen", "--ausfuehren", "--zweite-sitzung-offen", "--notzugang-geprueft");
      expect(a.code, a.aus).toBe(0);
      expect(ak()).not.toContain("alter-deploy");
      expect(ak()).toContain(pub("betreiber"));
      for (const k of ["k1", "k2", "k3"]) expect(ak()).toContain(`tor-ssh ${k}",restrict`);
      expect(readdirSync(P.journal).some((n) => n.startsWith("entzug-"))).toBe(true);
    });
    it.each([
      ["Betreiberschlüssel entfernt", (f) => `grep -vF -- '${blob("betreiber")}' '${f}' >'${f}.x'; cat '${f}.x' >'${f}'; rm '${f}.x'`],
      ["Zeile ergänzt", (f) => `echo '# später' >>'${f}'`],
      ["Zweitdatei angelegt", (f) => `echo '# neu' >'${f}2'`],
    ])("N-3: zwischen Prüfung und Schreiben verändert (%s) ⇒ nichts geschrieben, Rückgabe 4", (_n, befehl) => {
      installieren();
      abnahmeVermerken();
      const f = path.join(P.heim, ".ssh/authorized_keys");
      // Die Inventur läuft zwischen Prüfung und Schreiben: hier handelt der „alte Zugang“.
      writeFileSync(path.join(P.tor, "lib/inventur.sh"), `#!/bin/bash\n${befehl(f)}\nexit 0\n`);
      const r = inst("alte-zugaenge-entziehen", "--ausfuehren", "--zweite-sitzung-offen", "--notzugang-geprueft");
      expect(r.code, r.aus).toBe(4);
      expect(r.aus).toContain("seit der Prüfung verändert");
      expect(ak()).toContain("alter-deploy");
      expect(existsSync(path.join(P.journal, "h6"))).toBe(false);
    });
    it.each([
      ["authorizedkeysfile .ssh/authorized_keys /etc/ssh/keys/%u", "AuthorizedKeysFile"],
      ["authorizedkeyscommand /usr/local/bin/k", "authorizedkeyscommand"],
      ["trustedusercakeys /etc/ssh/ca.pub", "trustedusercakeys"],
      ["authorizedprincipalsfile /etc/ssh/p", "authorizedprincipalsfile"],
      ["authorizedprincipalscommand /usr/local/bin/p", "authorizedprincipalscommand"],
      ["passwordauthentication yes", "passwordauthentication"],
      ["kbdinteractiveauthentication yes", "kbdinteractiveauthentication"],
    ])("N-4: sshd mit „%s“ ⇒ Mangel, nichts verändert", (zeile, name) => {
      installieren();
      abnahmeVermerken();
      const schluesselwort = zeile.split(" ")[0] + " ";
      writeFileSync(path.join(t, "sshd.wirksam"), SSHD_VORGABE.split("\n").map((z) => (z.startsWith(schluesselwort) ? zeile : z)).join("\n"));
      const r = inst("alte-zugaenge-entziehen", "--ausfuehren", "--zweite-sitzung-offen", "--notzugang-geprueft");
      expect(r.code, r.aus).toBe(3);
      expect(r.aus).toContain(name);
      expect(ak()).toContain("alter-deploy");
    });
    // AP7: Umgebung erreicht die Anmelde-Shell vor tor-ssh (env -i greift erst dort).
    it.each([
      ["permituserenvironment ändern", (s) => s.replace("permituserenvironment no", "permituserenvironment yes"), "permituserenvironment"],
      ["permituserenvironment mit Liste", (s) => s.replace("permituserenvironment no", "permituserenvironment LD_PRELOAD,BASH_ENV"), "permituserenvironment"],
      ["permituserenvironment fehlt", (s) => s.replace("permituserenvironment no\n", ""), "permituserenvironment"],
      ["permittunnel yes", (s) => s.replace("permittunnel no", "permittunnel yes"), "permittunnel"],
      ["AcceptEnv *", (s) => s + "acceptenv *\n", "AcceptEnv *"],
      ["AcceptEnv BASH_ENV", (s) => s + "acceptenv BASH_ENV\n", "AcceptEnv BASH_ENV"],
      ["AcceptEnv LC_X (nicht genau LC_*)", (s) => s + "acceptenv LC_X\n", "AcceptEnv LC_X"],
      ["SetEnv", (s) => s + "setenv BASH_ENV=/tmp/x\n", "SetEnv"],
    ])("AP7: sshd mit %s ⇒ Mangel, nichts verändert", (_n, aendern, text) => {
      installieren();
      abnahmeVermerken();
      writeFileSync(path.join(t, "sshd.wirksam"), aendern(SSHD_VORGABE));
      const r = inst("alte-zugaenge-entziehen", "--ausfuehren", "--zweite-sitzung-offen", "--notzugang-geprueft");
      expect(r.code, r.aus).toBe(3);
      expect(r.aus).toContain(text);
      expect(ak()).toContain("alter-deploy");
    });
    it("AP7: übliche Vorgabe der Distribution (AcceptEnv LANG LC_* COLORTERM NO_COLOR) ⇒ kein Mangel", () => {
      installieren();
      abnahmeVermerken();
      writeFileSync(path.join(t, "sshd.wirksam"), SSHD_VORGABE + "acceptenv COLORTERM\nacceptenv NO_COLOR\n");
      const r = inst("alte-zugaenge-entziehen");
      expect(r.code, r.aus).toBe(0);
    });
    it.each([
      ["Match in sshd_config", "sshd_config", "Match Address 203.0.113.7\n", "Match in"],
      ["Match eingerückt, klein, in sshd_config.d", "sshd_config.d/50-anbieter.conf", "  match user x\n", "Match in"],
      ["Match mit =", "sshd_config.d/99-x.conf", "Match=User x\n", "Match in"],
      ["Match in Datei ohne .conf", "sshd_config.d/.versteckt", "Match all\n", "Match in"],
      ["Match in Anführungszeichen", "sshd_config", '"Match" all\n', "nicht beurteilbar"],
      ["fremdes Include", "sshd_config", "Include /var/tmp/x.conf\n", "fremdes Include"],
      ["relatives Include", "sshd_config", "Include sshd_config.d/*\n", "fremdes Include"],
      ["übliches Include mit Zusatz", "sshd_config", "Include @DIR@/*.conf /var/tmp/x\n", "fremdes Include"],
      ["übliche Zeile in einer eingebundenen Datei", "sshd_config.d/99-x.conf", "Include @DIR@/*.conf\n", "fremdes Include"],
    ])("N-4: %s ⇒ Mangel, nichts verändert", (_n, datei, zeile, text) => {
      installieren();
      abnahmeVermerken();
      const f = path.join(P.sshd, datei);
      schreibe(f, (existsSync(f) ? lies(f) : "") + zeile.replace("@DIR@", `${P.sshd}/sshd_config.d`));
      const r = inst("alte-zugaenge-entziehen", "--ausfuehren", "--zweite-sitzung-offen", "--notzugang-geprueft");
      expect(r.code, r.aus).toBe(3);
      expect(r.aus).toContain(text);
      expect(ak()).toContain("alter-deploy");
    });
    it("N-4: sshd_config fehlt oder Verweis im Verzeichnis ⇒ Mangel; ohne sshd_config.d kein Mangel", () => {
      installieren();
      abnahmeVermerken();
      rmSync(path.join(P.sshd, "sshd_config.d"), { recursive: true });
      expect(inst("alte-zugaenge-entziehen").code).toBe(0);
      mkdirSync(path.join(P.sshd, "sshd_config.d"), { mode: 0o755 });
      symlinkSync("/etc/hostname", path.join(P.sshd, "sshd_config.d/x.conf"));
      expect(inst("alte-zugaenge-entziehen").code).toBe(3);
      rmSync(path.join(P.sshd, "sshd_config.d/x.conf"));
      rmSync(path.join(P.sshd, "sshd_config"));
      const r = inst("alte-zugaenge-entziehen");
      expect(r.code).toBe(3);
      expect(r.aus).toContain("sshd_config fehlt");
    });
    it("N-4: sshd -T ohne Antwort ⇒ Mangel", () => {
      installieren();
      abnahmeVermerken();
      writeFileSync(path.join(t, "sshd.wirksam"), "");
      const r = inst("alte-zugaenge-entziehen");
      expect(r.code).toBe(3);
      expect(r.aus).toContain("nicht ermittelbar");
    });
    it("H-1: fremde Zeilen mit dem Zwangsbefehl des Tors werden entzogen, auch aus authorized_keys2", () => {
      installieren();
      abnahmeVermerken();
      const fremd = (k) => `command="${P.tor}/tor-ssh ${k}",restrict ${blob("alt")} agent`;
      const echt = ak().split("\n").find((x) => x.includes("tor-ssh k2"));
      writeFileSync(path.join(P.heim, ".ssh/authorized_keys"), `${ak()}${fremd("k2")}\n${fremd("k3")}\n`);
      schreibe(path.join(P.heim, ".ssh/authorized_keys2"), `${echt}\n`, 0o600);
      const r = inst("alte-zugaenge-entziehen", "--ausfuehren", "--zweite-sitzung-offen", "--notzugang-geprueft");
      expect(r.code, r.aus).toBe(0);
      expect(r.aus).toContain(`ENTFERNEN tor-ssh k2 ${fp("alt")}`);
      expect(ak()).not.toContain(blob("alt").split(" ")[1]);
      expect(ak()).toContain(echt);
      expect(lies(path.join(P.heim, ".ssh/authorized_keys2"))).not.toContain("tor-ssh");
    });
    it("H-1: eine fremde Zeile ersetzt keinen fehlenden Zugang der Rolle", () => {
      installieren();
      abnahmeVermerken();
      writeFileSync(path.join(P.heim, ".ssh/authorized_keys"), ak().split("\n").map((x) => (x.includes("tor-ssh k3")
        ? `command="${P.tor}/tor-ssh k3",restrict ${blob("alt")} agent` : x)).join("\n"));
      const r = inst("alte-zugaenge-entziehen", "--ausfuehren", "--zweite-sitzung-offen", "--notzugang-geprueft");
      expect(r.code).toBe(3);
      expect(r.aus).toContain("fehlt der Zugang k3");
    });
    it("ohne Betreiberschlüssel in der Datei ⇒ Mangel (sonst sperrte sich der Betreiber aus)", () => {
      installieren();
      abnahmeVermerken();
      writeFileSync(path.join(P.heim, ".ssh/authorized_keys"), ak().replace(`${pub("betreiber")}\n`, ""));
      const r = inst("alte-zugaenge-entziehen", "--ausfuehren", "--zweite-sitzung-offen", "--notzugang-geprueft");
      expect(r.code).toBe(3);
      expect(r.aus).toContain("kein Betreiberschlüssel");
      expect(ak()).toContain("alter-deploy");
    });
    it.each([
      ["fremder Schlüssel", "", () => `${pub("betreiber")}\n${pub("alt")}\n`],
      ["Zeile mit Zwangsbefehl des Tors", "", () => `command="${P.tor}/tor-ssh k2",restrict ${blob("alt")}\n`],
      ["fremder Schlüssel in authorized_keys2", "2", () => `${pub("alt")}\n`],
    ])("bei root: %s ⇒ Mangel, nichts verändert", (_n, zusatz, inhalt) => {
      installieren();
      abnahmeVermerken();
      schreibe(P.rootak + zusatz, inhalt(), 0o600);
      const vorher = ak();
      const r = inst("alte-zugaenge-entziehen", "--ausfuehren", "--zweite-sitzung-offen", "--notzugang-geprueft");
      expect(r.code, r.aus).toBe(3);
      expect(r.aus).toContain(`fremde Zeile(n) in ${P.rootak}${zusatz}:`);
      expect(lies(P.rootak + zusatz)).toBe(inhalt());
      expect(ak()).toBe(vorher);
    });
    it("bei root: Verweis ⇒ Mangel; ohne Datei kein Mangel", () => {
      installieren();
      abnahmeVermerken();
      rmSync(P.rootak);
      expect(inst("alte-zugaenge-entziehen").code).toBe(0);
      symlinkSync(path.join(P.heim, ".ssh/authorized_keys"), P.rootak);
      const r = inst("alte-zugaenge-entziehen");
      expect(r.code).toBe(3);
      expect(r.aus).toContain("nicht beurteilbar");
    });
    it("fehlt ein Zugang des Tors ⇒ Mangel", () => {
      installieren();
      abnahmeVermerken();
      writeFileSync(path.join(P.heim, ".ssh/authorized_keys"), ak().split("\n").filter((x) => !x.includes("tor-ssh k3")).join("\n"));
      const r = inst("alte-zugaenge-entziehen");
      expect(r.code).toBe(3);
      expect(r.aus).toContain("fehlt der Zugang k3");
    });
  });
});

describe("Anleitung", () => {
  const d = () => lies(path.join(REPO, "docs/acc45/E-DEPLOY-1a-STAND-2026-12-08.md"));
  it("D-2: Vorbedingung vor H4; Prüfliste nach H6 vor der Rotation", () => {
    const s = d();
    const vorab = (s.split("## Vorbedingung")[1]?.split("\n## ")[0] ?? "").replace(/\s+/g, " ");
    for (const w of ["nur bekannte Zugänge", "kann das Tor nicht feststellen", "Prüfliste unten", "Neuaufsetzen", "vertraulichen Betreiberunterlage"]) expect(vorab, w).toContain(w);
    expect(s.indexOf("## Vorbedingung")).toBeLessThan(s.indexOf("## Reihenfolge der Betreiberschritte"));
    const liste = s.split("## Prüfliste nach H6, vor der Rotation")[1]?.split("\n## ")[0] ?? "";
    for (const w of ["dpkg --verify", "docker ps -a", "crontab -l", "systemctl list-unit-files", "/etc/ld.so.preload", "/etc/sudoers.d", "sshd_config.d",
      "systemctl show ssh.service ssh.socket -p FragmentPath -p DropInPaths -p ExecStart -p EnvironmentFiles",
      "authorized_keys", "-perm /6000", "cat /opt/centric-tor/tor-schluessel"]) expect(liste, w).toContain(w);
  });
  it("D-3: SSH-Härtung als eigener Schritt vor H6, mit zweiter Sitzung und sshd -t vor dem Neuladen", () => {
    const a = d().split("## SSH-Härtung (eigener Schritt vor H6)")[1]?.split("\n## ")[0] ?? "";
    for (const w of ["zweite Sitzung", "sshd -t", "systemctl reload ssh", "passwordauthentication no", "kbdinteractiveauthentication no"]) expect(a, w).toContain(w);
    expect(a.indexOf("zweite Sitzung")).toBeLessThan(a.indexOf("sshd -t"));
    expect(a.indexOf("sshd -t")).toBeLessThan(a.indexOf("systemctl reload ssh"));
  });
});

describe("Anleitung M-2b (Delta-Review E-1 bis E-5)", () => {
  const d = () => lies(path.join(REPO, "docs/acc45/E-DEPLOY-1a-STAND-2026-12-08.md"));
  const abschnitt = (titel) => (d().split(titel)[1]?.split("\n## ")[0] ?? "").replace(/\s+/g, " ");
  const m2b = () => abschnitt("## M-2b:");
  it.each([
    ["E-1: Grenzen und übergreifende Drop-ins", ["system.control", "service.d", "socket.d", "`SSHD_OPTS=` (Pflicht", "prüft das Skript **nicht**", "`systemctl show`"]],
    ["E-2: Positivkontrolle und Journalnachweis", ["Positivkontrolle", "ssh root@<server> true", "journalctl -u ssh --since", "ROOT LOGIN REFUSED", "Selbsterklärung"]],
    ["E-3: die Bindung ersetzt keine Prüfung durch root", ["ersetzt keine Prüfung des Systems durch root (Prüfliste)"]],
    ["E-4: erwartbare Abweichung", ["Gerätenummer", "cloud-init"]],
    ["E-5: AllowUsers nur als Option", ["Option, nicht verlangt: `AllowUsers <konto>`", "Der Installer prüft den Wert nicht"]],
    ["Konsole wirklich durchführen; erst nach H6 und Rotation", ["an der Konsole einmal tatsächlich als root angemeldet", "erst nach H6 und der Rotation aller drei Rollen"]],
  ])("%s", (_n, worte) => { for (const w of worte) expect(m2b(), w).toContain(w); });
  it("E-2: Positivkontrolle vor der Sperre, Journal danach und vor dem Binden", () => {
    const s = m2b();
    const reihe = ["Positivkontrolle", "`PermitRootLogin no` setzen", "systemctl reload ssh", "ROOT LOGIN REFUSED", "--ausfuehren --root-abgewiesen"].map((w) => s.indexOf(w, s.indexOf("**Ablauf**")));
    expect(reihe.every((i, n) => i >= 0 && (n === 0 || i > reihe[n - 1])), String(reihe)).toBe(true);
  });
  it("E-1: Prüfliste sieht nach einem zweiten Listener", () => {
    expect(abschnitt("## Prüfliste nach H6, vor der Rotation")).toContain("ss -tlnp");
  });
});

describe("installieren.sh: Text", () => {
  const text = lies(path.join(REPO, "tor/installieren.sh"));
  it("schreibt private Schlüssel nie auf die Ausgabe und verändert Betriebsverzeichnis, sshd und Cron nicht", () => {
    expect(text).not.toMatch(/cat[^\n]*\.b64/);
    expect(text).not.toMatch(/echo[^\n]*\$\(cat/);
    expect(text).not.toMatch(/crontab|visudo|sudoers/);
    // Die sshd-Dateien werden nur gelesen (N-4): kein Befehl und keine Umleitung schreibt dorthin.
    expect(text).not.toMatch(/(>|\btee\b|sed -i|\b(mv|cp|rm|install|chmod|chown|ln) )[^\n]*(SSHD_ETC|sshd_config|\$haupt|\$dir\b)/);
    expect(text).not.toMatch(/chown[^\n]*\$VERZ|chmod[^\n]*\$VERZ/);
  });
  it("feste Orte stehen nur im Block oben; kein Ort kommt aus einem Argument", () => {
    const block = text.slice(text.indexOf("# --- Feste Orte"), text.indexOf("# --- Ende der festen Orte"));
    for (const k of ["TOR", "ZUSTAND", "JOURNAL", "ABLAGE", "VERZ", "WEB_DIR", "ROOT_UID", "ROOT_GID"]) expect(block).toMatch(new RegExp(`^${k}=`, "m"));
    expect(text).not.toMatch(/--(tor|zustand|verz|web|journal)\b/);
  });
});
