/* ==========================================================================
   E-DEPLOY-1a: SSH-ZWANGSBEFEHL tor/tor-ssh. Grammatik je Rolle, Fuzzing, Mutationsbelege.
   tor.sh ist hier eine Attrappe, die nur ihre Argumente, ihre Umgebung und stdin festhält:
   Geprüft wird, was überhaupt bis zum Tor kommt. Es entsteht keine SSH-Verbindung; der Aufruf bildet den
   Zwangsbefehl nach (Rolle als Argument, Befehl in SSH_ORIGINAL_COMMAND).
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync, chmodSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ORIGINAL = path.join(REPO, "tor/tor-ssh");
const LINUX = process.platform === "linux";

const C = "0123456789abcdef0123456789abcdef01234567";
const H = "f".repeat(32) + "0".repeat(32);
const B = "sha256:" + H;
/* Genau diese Befehle sind je Rolle zulässig (samt der Argumente, die das Tor erreichen). */
const ERLAUBT = {
  k0: ["status"],
  k1: ["status", `kandidat ${C}`, "abnahme", "rueckweg", "neustart"],
  k2: [`ausliefern ${C} ${B} rueckweg=erlaubt`, `ausliefern ${C} ${B} rueckweg=gesperrt`],
  k3: [`website ${H}`],
};
const GRAMMATIK = {
  k0: /^status$/,
  k1: /^(status|abnahme|rueckweg|neustart|kandidat [0-9a-f]{40})$/,
  k2: /^ausliefern [0-9a-f]{40} sha256:[0-9a-f]{64} rueckweg=(erlaubt|gesperrt)$/,
  k3: /^website [0-9a-f]{64}$/,
};
const ABGEWIESEN = "TOR - UNGUELTIG aufruf\n";

let t, ssh;
const protokoll = () => path.join(t, "tor.log");
const ATTRAPPE = (ziel) => `#!/bin/bash
{ printf 'ANZAHL %s\\n' "$#"; printf 'ARG %q\\n' "$@"; /usr/bin/env | LC_ALL=C sort | sed 's/^/ENV /'; printf 'STDIN '; /bin/cat; printf '\\n'; } >>"${ziel}"
`;

beforeAll(() => {
  t = mkdtempSync(path.join(tmpdir(), "torssh-"));
  ssh = path.join(t, "tor-ssh");
  writeFileSync(ssh, readFileSync(ORIGINAL)); chmodSync(ssh, 0o755);
  writeFileSync(path.join(t, "tor.sh"), ATTRAPPE(protokoll())); chmodSync(path.join(t, "tor.sh"), 0o755);
});
afterAll(() => rmSync(t, { recursive: true, force: true }));
beforeEach(() => rmSync(protokoll(), { force: true }));

/* befehl: String oder Buffer (Rohbytes). Rohbytes gehen über bash-$'…', weil node nur Text in die Umgebung gibt. */
function ruf(rolle, befehl, { umgebung = {}, stdin = "EINGABE", skript = ssh, args } = {}) {
  const a = args ?? (rolle === undefined ? [] : [rolle]);
  let r;
  if (Buffer.isBuffer(befehl)) {
    const roh = [...befehl].map((b) => "\\x" + b.toString(16).padStart(2, "0")).join("");
    r = spawnSync("/bin/bash", ["-c", `SSH_ORIGINAL_COMMAND=$'${roh}' exec "$0" "$@"`, skript, ...a], { encoding: "utf8", input: stdin, env: { PATH: "/usr/bin:/bin", ...umgebung }, cwd: t, timeout: 30_000 });
  } else {
    const env = { PATH: "/usr/bin:/bin", ...umgebung };
    if (befehl !== undefined) env.SSH_ORIGINAL_COMMAND = befehl;
    r = spawnSync(skript, a, { encoding: "utf8", input: stdin, env, cwd: t, timeout: 30_000 });
  }
  const log = existsSync(protokoll()) ? readFileSync(protokoll(), "utf8") : "";
  return { code: r.status, aus: r.stdout, fehler: r.stderr, log };
}
const argumente = (log) => log.split("\n").filter((z) => z.startsWith("ARG ")).map((z) => z.slice(4));
function abgewiesen(r) {
  expect(r.log).toBe("");
  expect(r.aus).toBe(ABGEWIESEN);
  expect(r.code).toBe(2);
}

describe.skipIf(!LINUX)("tor-ssh: Grammatik je Rolle", () => {
  const alle = Object.entries(ERLAUBT).flatMap(([r, l]) => l.map((b) => [r, b]));
  it.each(alle)("%s: „%s“ erreicht das Tor als genau diese Argumente", (rolle, befehl) => {
    const r = ruf(rolle, befehl);
    expect(r.code, r.aus + r.fehler).toBe(0);
    const teile = befehl.split(" ");
    expect(r.log).toContain(`ANZAHL ${teile.length}\n`);
    expect(argumente(r.log).map((a) => a.replaceAll("\\", ""))).toEqual(teile);
  });
  const fremd = Object.keys(ERLAUBT).flatMap((rolle) => alle.filter(([r, b]) => r !== rolle && !ERLAUBT[rolle].includes(b)).map(([, b]) => [rolle, b]));
  it.each(fremd)("Rolle %s darf „%s“ nicht", (rolle, befehl) => abgewiesen(ruf(rolle, befehl)));
  it.each(["quittieren", "kandidat", `kandidat ${C} ${C}`, "status status", "status x", "tor.sh status", "/opt/centric-tor/tor.sh status",
    `kandidat ${C.slice(1)}`, `kandidat ${C}0`, `kandidat main`, `kandidat ${C.toUpperCase()}`, "STATUS", "bash", "sh -c id", "scp -t /tmp",
    "internal-sftp", "rsync --server", "git-upload-pack x"])("k1: „%s“ ⇒ abgewiesen", (b) => abgewiesen(ruf("k1", b)));
  it.each([`ausliefern ${C} ${B}`, `ausliefern ${C} ${H} rueckweg=erlaubt`, `ausliefern ${C} ${B} rueckweg=`, `ausliefern ${C} ${B} rueckweg=ja`,
    `ausliefern ${B} ${C} rueckweg=erlaubt`, `ausliefern ${C} ${B} rueckweg=erlaubt x`, `ausliefern ${C} ${B}0 rueckweg=erlaubt`,
    `ausliefern ${C} SHA256:${H} rueckweg=erlaubt`])("k2: „%s“ ⇒ abgewiesen", (b) => abgewiesen(ruf("k2", b)));
  it.each([`website ${H.slice(1)}`, `website ${B}`, "website", `website ${H} /tmp`])("k3: „%s“ ⇒ abgewiesen", (b) => abgewiesen(ruf("k3", b)));
  it("ohne Befehl (Anmeldung ohne Kommando) und mit leerem Befehl ⇒ abgewiesen", () => {
    abgewiesen(ruf("k1", undefined));
    abgewiesen(ruf("k1", ""));
  });
  it.each([["ohne Rolle", []], ["zwei Argumente", ["k1", "k2"]], ["unbekannte Rolle", ["k4"]], ["Rolle admin", ["admin"]],
    ["leere Rolle", [""]], ["Rolle mit Zusatz", ["k1 "]], ["Rolle mit Doppelpunkt", ["k1:status"]]])("%s ⇒ abgewiesen", (_n, args) => {
    abgewiesen(ruf(undefined, "status", { args }));
  });
  it("Befehlszeilenargumente ersetzen SSH_ORIGINAL_COMMAND nie", () => abgewiesen(ruf(undefined, undefined, { args: ["k1", "status"] })));
});

describe.skipIf(!LINUX)("tor-ssh: Trennzeichen, Metazeichen, Länge, Rohbytes", () => {
  const gift = [" status", "status ", "status  ", `kandidat  ${C}`, `kandidat\t${C}`, `kandidat ${C}\n`, "status\n", "status\nid", `status\r`,
    "status;id", "status; id", "status && id", "status|id", "status & id", "status>x", "status<x", "$(id)", "`id`", `kandidat $(echo ${C})`,
    "kandidat ${HOME}", "kandidat *", "status *", "stat??", "statu[s]", "~", "status #x", "'status'", '"status"', "stat\\us", "--help", "-c id",
    "status ", "ｓｔａｔｕｓ", "stätus", "status​", "ѕtatus", "{status,x}", "status=1", "eval status"];
  for (const rolle of ["k0", "k1", "k2", "k3"]) {
    it(`${rolle}: keine dieser Eingaben erreicht das Tor`, () => {
      for (const g of gift) abgewiesen(ruf(rolle, g));
      expect(readdirSync(t).sort()).toEqual(["tor-ssh", "tor.sh"]);
    });
  }
  it("Nullbyte: die Umgebung endet dort; was übrig bleibt, muss allein gültig sein und löst nie Zusätze aus", () => {
    const r = ruf("k1", Buffer.from("status\0; id"));
    expect(argumente(r.log)).toEqual(r.log ? ["status"] : []);
    rmSync(protokoll(), { force: true });
    abgewiesen(ruf("k1", Buffer.from("kandidat \0" + C)));
  });
  it("jedes einzelne Byte außerhalb des Zeichensatzes wird abgewiesen", () => {
    for (let b = 1; b < 256; b++) {
      if (/[a-z0-9:= -]/.test(String.fromCharCode(b))) continue;
      abgewiesen(ruf("k1", Buffer.concat([Buffer.from("status"), Buffer.from([b])])));
    }
  }, 120_000);
  it("Länge: 160 Byte sind die Grenze, auch weit darüber bleibt es bei der Abweisung", () => {
    for (const n of [161, 162, 1000, 100_000]) abgewiesen(ruf("k1", "a".repeat(n)));
    const laengster = ERLAUBT.k2[1];
    expect(laengster.length).toBeLessThanOrEqual(160);
    abgewiesen(ruf("k2", laengster + " " + "a".repeat(160)));
  });
  it("Dateinamen im Arbeitsverzeichnis werden nie eingesetzt (kein Globbing)", () => {
    writeFileSync(path.join(t, "status"), "");
    try { for (const g of ["*", "s*", "?????s", "[s]tatus"]) abgewiesen(ruf("k1", g)); } finally { rmSync(path.join(t, "status")); }
  });
});

describe.skipIf(!LINUX)("tor-ssh: Umgebung und stdin", () => {
  it("nichts aus der Sitzung erreicht das Tor (LC_*, BASH_ENV, PATH, Funktionen)", () => {
    const spur = path.join(t, "spur");
    writeFileSync(path.join(t, "boese.sh"), `echo x >"${spur}"\n`);
    try {
      const r = ruf("k1", "status", { umgebung: {
        LC_ALL: "de_DE.UTF-8", LC_TOR_BEFEHL: "x", BASH_ENV: path.join(t, "boese.sh"), ENV: path.join(t, "boese.sh"), SHELLOPTS: "xtrace",
        IFS: "x", PATH: t, "BASH_FUNC_printf%%": "() { echo x; }", "BASH_FUNC_abweisen%%": "() { :; }", HOME: "/nirgends", TOR_BEFEHL: "rueckweg", TOR_ROLLE: "k2",
      } });
      expect(r.code, r.aus + r.fehler).toBe(0);
      expect(argumente(r.log)).toEqual(["status"]);
      expect(existsSync(spur)).toBe(false);
      const namen = r.log.split("\n").filter((z) => z.startsWith("ENV ")).map((z) => z.slice(4).split("=")[0]);
      expect(namen.filter((n) => !["PWD", "SHLVL", "_", "OLDPWD"].includes(n))).toEqual([]);
    } finally { rmSync(path.join(t, "boese.sh")); }
  });
  it("vorgesetzte Saubermarke mit weiteren Variablen ⇒ abgewiesen", () => {
    abgewiesen(ruf("k1", "status", { umgebung: { TOR_SSH_SAUBER: "1", TOR_ROLLE: "k2", TOR_BEFEHL: ERLAUBT.k2[0] } }));
  });
  it("stdin geht nur bei website an das Tor, sonst ist es leer", () => {
    for (const [rolle, liste] of Object.entries(ERLAUBT)) {
      for (const b of liste) {
        rmSync(protokoll(), { force: true });
        const r = ruf(rolle, b);
        expect(r.log, b).toContain(rolle === "k3" ? "STDIN EINGABE\n" : "STDIN \n");
      }
    }
  });
});

/* Fuzzing mit festem Startwert: gleiche Folge in jedem Lauf. Erwartung ist die Grammatik selbst. */
describe.skipIf(!LINUX)("tor-ssh: Fuzzing", () => {
  let z = 0x5eed1234;
  const zufall = (n) => { z ^= z << 13; z >>>= 0; z ^= z >>> 17; z ^= z << 5; z >>>= 0; return z % n; };
  const ZEICHEN = ["a", "f", "g", "0", "9", ":", "=", "-", " ", " ", " ", ";", "$", "(", ")", "`", "*", "?", "[", "]", "{", "}", "\n", "\t", "\r", "'", '"',
    "\\", "|", "&", "<", ">", "#", "~", "!", "A", "_", ".", "/", "é"];
  const WOERTER = ["status", "kandidat", "abnahme", "rueckweg", "neustart", "ausliefern", "website", "quittieren", C, H, B, "sha256:", "rueckweg=erlaubt", "rueckweg=gesperrt"];
  const verbiege = (s) => {
    let x = s;
    for (let i = zufall(3) + 1; i > 0; i--) {
      const p = zufall(x.length + 1);
      switch (zufall(5)) {
        case 0: x = x.slice(0, p) + ZEICHEN[zufall(ZEICHEN.length)] + x.slice(p); break;
        case 1: x = x.slice(0, p) + x.slice(p + 1); break;
        case 2: x = x.slice(0, p) + ZEICHEN[zufall(ZEICHEN.length)] + x.slice(p + 1); break;
        case 3: x = x + " " + WOERTER[zufall(WOERTER.length)]; break;
        default: x = x.slice(0, p) + x.slice(zufall(x.length + 1));
      }
    }
    return x;
  };
  const eingabe = () => {
    if (zufall(3) === 0) return Array.from({ length: zufall(6) + 1 }, () => WOERTER[zufall(WOERTER.length)]).join(" ");
    const liste = Object.values(ERLAUBT).flat();
    return verbiege(liste[zufall(liste.length)]);
  };
  it("1200 verbogene Eingaben: durch kommt genau, was die Grammatik der Rolle erlaubt", () => {
    let durch = 0;
    for (let i = 0; i < 1200; i++) {
      const rolle = ["k0", "k1", "k2", "k3"][zufall(4)];
      const b = eingabe();
      rmSync(protokoll(), { force: true });
      const r = ruf(rolle, b);
      const gut = b.length <= 160 && GRAMMATIK[rolle].test(b);
      if (gut) {
        durch++;
        expect(argumente(r.log).map((a) => a.replaceAll("\\", "")), JSON.stringify([rolle, b])).toEqual(b.split(" "));
      } else {
        expect([r.code, r.aus, r.log], JSON.stringify([rolle, b])).toEqual([2, ABGEWIESEN, ""]);
      }
    }
    expect(durch).toBeGreaterThan(0);
    expect(readdirSync(t).filter((n) => n !== "tor.log").sort()).toEqual(["tor-ssh", "tor.sh"]);
  }, 180_000);
});

describe.skipIf(!LINUX)("tor-ssh: Mutationsbelege", () => {
  const mutant = (alt, neu) => {
    const text = readFileSync(ORIGINAL, "utf8");
    expect(text.includes(alt), alt).toBe(true);
    const f = path.join(t, "mutant");
    writeFileSync(f, text.split(alt).join(neu)); chmodSync(f, 0o755);
    return f;
  };
  afterAll(() => rmSync(path.join(t, "mutant"), { force: true }));
  it.each([
    ["Prüfung der Trennzeichen", '[[ "$befehl" != " "* && "$befehl" != *" " && "$befehl" != *"  "* ]] || abweisen', ":", "k1", "status "],
    ["Zeichensatz", '[[ "$befehl" =~ ^[a-z0-9:=\\ -]+$ ]] || abweisen', ":", "k1", "status\nid"],
    ["Teilezahl", "((n == 1)) || abweisen", ":", "k1", "status x"],
    ["Commit-Form", '[[ "${teile[1]}" =~ $HEX40 ]] || abweisen', ":", "k1", "kandidat main"],
    ["Rollenbindung", 'case "$rolle:${teile[0]}" in', 'case "k1:${teile[0]}" in', "k3", "rueckweg"],
  ])("ohne %s kommt der Angriff durch", (_n, alt, neu, rolle, angriff) => {
    abgewiesen(ruf(rolle, angriff));
    const r = ruf(rolle, angriff, { skript: mutant(alt, neu) });
    expect(r.log).toContain("ANZAHL ");
  });
  it("das Skript wertet nie aus: kein eval, kein source, kein -c, keine Befehlsersetzung aus der Eingabe", () => {
    const code = readFileSync(ORIGINAL, "utf8").split("\n").filter((l) => !l.trimStart().startsWith("#")).join("\n");
    expect(code).not.toMatch(/\beval\b|\bsource\b|\s-c\s|^\s*\. /m);
    expect(code.match(/\$\([^)]*\)/g)).toEqual(["$(compgen -e)"]);
    expect(code).toContain("set -uf -o pipefail");
  });
});
