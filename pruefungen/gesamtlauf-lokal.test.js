// Prüfung von werkzeug/gesamtlauf-lokal.mjs mit Attrappen: Fixture-Verzeichnisse mit eigenem Git-Repository und erfundene
// Vitest-Ausgaben. Es läuft kein echter Gesamtlauf, keine Isolierung, kein Netz; die Teilbefehle werden nur als Feldliste
// erzeugt und von einer Attrappe beantwortet (die echten Skripte werden nicht gestartet).
// Kernaussage: Das lokale Gesamtergebnis ist nur „BESTANDEN“, wenn beide Vitest-Schritte grün sind, die Mengen sich
// vollständig und überschneidungsfrei ergänzen, Schritt 2 die Mindestzahl erreicht und der Stand sauber bleibt; jede
// Abschottung (isoliert.sh, tor-pruefungen.sh) bleibt in den Befehlszeilen erhalten.
import { describe, it, expect, afterAll } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  MINDEST_TESTS_SCHRITT2,
  AUSSCHLUSS_GLOB,
  ISOLIERT_SKRIPT,
  TOR_SKRIPT,
  befehlSchritt1,
  befehlSchritt2,
  befehlNpm,
  testdateienSammeln,
  torListeLesen,
  mengenPruefen,
  schritt1Auswerten,
  schritt2Auswerten,
  npmSchritte,
  gesamtlauf,
  aufruf,
  torNodeVersion,
} from "../werkzeug/gesamtlauf-lokal.mjs";
import { TOR_DATEIEN } from "../werkzeug/gesamtlauf-ausweisen.mjs";

const wurzel = resolve(fileURLToPath(new URL("..", import.meta.url)));
const werkzeug = join(wurzel, "werkzeug/gesamtlauf-lokal.mjs");

const sauber = [];
afterAll(() => {
  for (const d of sauber) rmSync(d, { recursive: true, force: true });
});

// ---- Fixture: ein kleines Git-Repository mit Prüfdateien, Tor-Skript, package.json und Workflow --------------------------
const NORMAL = { "pruefungen/a.test.js": 10, "pruefungen/b.test.js": 20 };
const TOR = { "pruefungen/edeploy1-a.test.js": 400, "pruefungen/edeploy1a-b.test.js": 393 };

const git = (dir, ...a) =>
  spawnSync("git", ["-c", "user.name=Pruefung", "-c", "user.email=pruefung@example.invalid", "-c", "commit.gpgsign=false", "-C", dir, ...a], { encoding: "utf8" });

function torSkript(dateien) {
  return [
    "#!/usr/bin/env bash",
    "# Kommentar nennt pruefungen/edeploy1*.test.js und vitest.mjs run pruefungen/nicht-diese.test.js",
    'env -i PATH="$PATH" /usr/bin/python3 -I -c "$SPERRE" "$node" node_modules/vitest/vitest.mjs run \\',
    `  ${dateien.join(" \\\n  ")} \\`,
    "  --testTimeout=60000 --reporter=default --reporter=json",
    "",
  ].join("\n");
}

const PAKET = {
  scripts: {
    "pruefung:nur-vitest": "vitest run pruefungen/a.test.js",
    "pruefung:typen": "tsc -p jsconfig.json",
    "pruefung:rechte": "node --import ./werkzeug/betreiber-faktor-vorlauf.mjs pruefungen/rechte.mjs",
    "pruefung:sicht-schicht-http": "node --import ./werkzeug/betreiber-faktor-vorlauf.mjs pruefungen/sicht-schichtverantwortung.mjs",
    "pruefung:gemischt": "node werkzeug/x.mjs && vitest run pruefungen/a.test.js",
    "pruefung:nur-in-anderem-job": "node y.mjs",
  },
};
const WORKFLOW = `name: Prüfung
jobs:
  pruefen-a:
    steps:
      - run: npm run pruefung:nur-vitest
      - run: npm run pruefung:typen
      - name: Mehrere
        run: |
          npm run pruefung:rechte
          npm run pruefung:gemischt
  pruefen-b:
    steps:
      - run: npm run pruefung:typen
      - run: npm run pruefung:sicht-schicht-http
  container:
    steps:
      - run: npm run pruefung:nur-in-anderem-job
`;

/** Baut ein Fixture-Repository (sauber, ein Commit). opt.tor: Dateien der Tor-Liste (Vorgabe: die Tor-Dateien des Fixtures). */
function fixture({ normal = NORMAL, torDateien = TOR, torListe = Object.keys(torDateien), ausfuehrbar = true, ohneVitest = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "gesamtlauf-lokal-"));
  sauber.push(dir);
  mkdirSync(join(dir, "pruefungen"));
  mkdirSync(join(dir, "werkzeug"));
  mkdirSync(join(dir, ".github/workflows"), { recursive: true });
  for (const d of [...Object.keys(normal), ...Object.keys(torDateien)]) writeFileSync(join(dir, d), "// leer\n");
  writeFileSync(join(dir, ISOLIERT_SKRIPT), "#!/usr/bin/env bash\nexit 0\n");
  writeFileSync(join(dir, TOR_SKRIPT), torSkript(torListe));
  if (ausfuehrbar) for (const s of [ISOLIERT_SKRIPT, TOR_SKRIPT]) chmodSync(join(dir, s), 0o755);
  writeFileSync(join(dir, "package.json"), JSON.stringify(PAKET));
  writeFileSync(join(dir, ".github/workflows/pruefung.yml"), WORKFLOW);
  writeFileSync(join(dir, ".gitignore"), "node_modules\n");
  if (!ohneVitest) {
    mkdirSync(join(dir, "node_modules/vitest"), { recursive: true });
    writeFileSync(join(dir, "node_modules/vitest/vitest.mjs"), "// attrappe\n");
  }
  git(dir, "init", "-q");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "Fixture");
  return { dir, normal, torDateien };
}

// ---- Erfundene Vitest-Ausgaben -----------------------------------------------------------------------------------------
/** rot: [{ datei, name }]; uebersprungen: Zahl übersprungener Tests (in der ersten Datei, nur Zusammenfassung). */
function vitestLog(dateien, { rot = [], uebersprungen = 0, ohneDuration = false, summenAbweichung = 0 } = {}) {
  const z = [" RUN  v5.1.0 /fixture", ""];
  let summe = 0;
  for (const [d, n] of Object.entries(dateien)) {
    const r = rot.filter((x) => x.datei === d).length;
    summe += n;
    z.push(` ${r ? "❯" : "✓"} ${d} (${n} tests${r ? ` | ${r} failed` : ""}${uebersprungen && d === Object.keys(dateien)[0] ? ` | ${uebersprungen} skipped` : ""}) 5ms`);
  }
  const dateienRot = new Set(rot.map((x) => x.datei)).size;
  const nDateien = Object.keys(dateien).length;
  z.push("");
  z.push(` Test Files  ${dateienRot ? `${dateienRot} failed | ` : ""}${nDateien - dateienRot} passed (${nDateien})`);
  const ok = summe - rot.length - uebersprungen;
  z.push(`      Tests  ${rot.length ? `${rot.length} failed | ` : ""}${ok} passed${uebersprungen ? ` | ${uebersprungen} skipped` : ""} (${summe + summenAbweichung})`);
  z.push("   Start at  10:00:00");
  if (!ohneDuration) z.push("   Duration  5.00s (tests 90%)");
  z.push("");
  if (rot.length) {
    z.push(`⎯⎯⎯⎯⎯⎯ Failed Tests ${rot.length} ⎯⎯⎯⎯⎯⎯`, "");
    rot.forEach((x, i) => z.push(` FAIL  ${x.datei} > ${x.name}`, "AssertionError: erwartet 1", "", ` ❯ ${x.datei}:10:5`, "", `⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[${i + 1}/${rot.length}]⎯`, ""));
  }
  return z.join("\n");
}

function torLog(dateien, { schluss = true, rot = 0, uebersprungen = 0, offen = 0, ...rest } = {}) {
  const l = vitestLog(dateien, { rot: Array.from({ length: rot }, (_, i) => ({ datei: Object.keys(dateien)[0], name: `t${i}` })), uebersprungen, ...rest });
  const gesamt = Object.values(dateien).reduce((s, n) => s + n, 0);
  const gruen = gesamt - rot - uebersprungen;
  return schluss ? `${l}\nTor-Prüfungen: ${gesamt} gesamt, ${gruen} grün, ${rot} rot, ${uebersprungen} übersprungen, ${offen} offen\n` : l;
}

/** Attrappe für die Teilbefehle. Verhalten je Schritt überschreibbar; jede Befehlszeile wird festgehalten. */
function attrappe(fx, { s1 = {}, s2 = {}, npm = {}, exit1 = 0, exit2 = 0, npmExit = {}, bei = null } = {}) {
  const aufrufe = [];
  const ausfuehren = (befehl) => {
    aufrufe.push(befehl);
    if (bei) bei(befehl);
    if (befehl.includes(TOR_SKRIPT)) return { exit: exit2, stdout: s2.text ?? torLog(fx.torDateien, s2), stderr: "" };
    const i = befehl.indexOf("--");
    const cmd = befehl.slice(i + 1);
    if (cmd[2] === "vitest") {
      const dateien = cmd.includes("--exclude") ? fx.normal : Object.fromEntries(cmd.slice(4).map((d) => [d, fx.normal[d]]));
      return { exit: exit1, stdout: s1.text ?? vitestLog(dateien, s1), stderr: "stderr | rauschen\nTests  1 failed\n" };
    }
    const name = cmd[0] === "npm" ? cmd[3] : `serverlauf:${cmd[2]}`;
    return { exit: npmExit[name] ?? 0, stdout: `${name}\n`, stderr: npm.stderr ?? "" };
  };
  return { aufrufe, ausfuehren };
}

const JETZT = "2026-12-15T12:00:00.000Z";
const deps = (a, extra = {}) => ({ ausfuehren: a.ausfuehren, jetzt: () => JETZT, versionen: () => ({ node: "v22.23.5", npx: "v22.23.5", nodeTor: "v22.23.5" }), melden: () => {}, ...extra });
const lauf = (fx, a, o = {}, extra = {}) => gesamtlauf({ repo: fx.dir, nurVitestUndTor: false, kurzprobe: null, ...o }, deps(a, extra));

// =====================================================================================================================
describe("Mengenprüfung: Vollständigkeit und Überschneidungsfreiheit", () => {
  const alle = ["pruefungen/a.test.js", "pruefungen/b.test.js", "pruefungen/edeploy1-x.test.js", "pruefungen/edeploy1a-y.test.js"];
  const torOk = ["pruefungen/edeploy1-x.test.js", "pruefungen/edeploy1a-y.test.js"];

  it("grün: Vereinigung == alle, Schnittmenge leer", () => {
    const m = mengenPruefen(alle, torOk);
    expect(m.probleme).toEqual([]);
    expect(m.ok).toBe(true);
    expect(m.schritt1).toEqual(["pruefungen/a.test.js", "pruefungen/b.test.js"]);
    expect(m.schritt2).toEqual(torOk);
  });

  it("NEUE edeploy1*-Datei ohne Eintrag in der Tor-Liste: rot (läuft in keinem Schritt)", () => {
    const m = mengenPruefen([...alle, "pruefungen/edeploy1b-neu.test.js"], torOk);
    expect(m.ok).toBe(false);
    expect(m.probleme.join("\n")).toMatch(/KEINEM Schritt.*edeploy1b-neu/);
  });

  it("Tor-Liste nennt eine Datei, die es nicht gibt (überzählig): rot", () => {
    const m = mengenPruefen(alle, [...torOk, "pruefungen/edeploy1z-weg.test.js"]);
    expect(m.ok).toBe(false);
    expect(m.probleme.join("\n")).toMatch(/nicht vorhandene Datei: pruefungen\/edeploy1z-weg/);
  });

  it("Tor-Liste nennt eine Datei außerhalb von edeploy1*: Schnittmenge nicht leer, rot", () => {
    const m = mengenPruefen(alle, [...torOk, "pruefungen/a.test.js"]);
    expect(m.ok).toBe(false);
    expect(m.probleme.join("\n")).toMatch(/BEIDEN Schritten.*a\.test\.js/);
  });

  it("Datei doppelt in der Tor-Liste: rot", () => {
    const m = mengenPruefen(alle, [...torOk, torOk[0]]);
    expect(m.ok).toBe(false);
    expect(m.probleme.join("\n")).toMatch(/mehrfach/);
  });

  it("Tor-Datei in einem Unterordner gehört nicht zum Glob und läuft dann in Schritt 1 UND, falls genannt, in Schritt 2", () => {
    const m = mengenPruefen([...alle, "pruefungen/unter/edeploy1-q.test.js"], torOk);
    expect(m.schritt1).toContain("pruefungen/unter/edeploy1-q.test.js");
    expect(m.ok).toBe(true);
  });

  it("testdateienSammeln: findet *.test|spec.* außer in node_modules, .git, e2e und .claude", () => {
    const dir = mkdtempSync(join(tmpdir(), "gesamtlauf-lokal-sammeln-"));
    sauber.push(dir);
    for (const d of ["pruefungen", "node_modules/x", ".git/x", "e2e", ".claude", "src/e2e", "server"]) mkdirSync(join(dir, d), { recursive: true });
    for (const f of ["pruefungen/a.test.js", "pruefungen/b.spec.mjs", "node_modules/x/n.test.js", ".git/x/g.test.js", "e2e/e.spec.mjs", ".claude/c.test.js", "src/e2e/s.test.js", "server/ohne.js", "pruefungen/hilfe.mjs"])
      writeFileSync(join(dir, f), "");
    expect(testdateienSammeln(dir)).toEqual(["pruefungen/a.test.js", "pruefungen/b.spec.mjs", "src/e2e/s.test.js"]);
  });
});

describe("Tor-Liste aus tor-pruefungen.sh", () => {
  it("liest die Dateien hinter „vitest.mjs run“ samt Fortsetzungszeilen, ohne Kommentare und Optionen", () => {
    const t = torListeLesen(torSkript(["pruefungen/edeploy1-a.test.js", "pruefungen/edeploy1a-b.test.js"]));
    expect(t.probleme).toEqual([]);
    expect(t.dateien).toEqual(["pruefungen/edeploy1-a.test.js", "pruefungen/edeploy1a-b.test.js"]);
  });

  it("unlesbare oder fremde Argumente sind ein Problem, keine stille Auslassung", () => {
    expect(torListeLesen("echo nichts").probleme.join()).toMatch(/nicht lesbar|nicht gefunden/);
    const t = torListeLesen("x node_modules/vitest/vitest.mjs run pruefungen/*.test.js --testTimeout=1\n");
    expect(t.probleme.join("\n")).toMatch(/unerwartetes Argument/);
  });

  it("das echte tor-pruefungen.sh: genau die sieben Dateien, die auch gesamtlauf-ausweisen.mjs kennt; alle vorhanden", () => {
    const t = torListeLesen(readFileSync(join(wurzel, TOR_SKRIPT), "utf8"));
    expect(t.probleme).toEqual([]);
    expect([...t.dateien].sort()).toEqual([...TOR_DATEIEN].sort());
    expect(t.dateien).toHaveLength(7);
  });

  it("das echte Repository: Schritt 1 und Schritt 2 ergänzen sich vollständig und überschneidungsfrei", () => {
    const alle = testdateienSammeln(wurzel);
    const t = torListeLesen(readFileSync(join(wurzel, TOR_SKRIPT), "utf8"));
    const m = mengenPruefen(alle, t.dateien);
    expect(m.probleme).toEqual([]);
    expect(m.schritt1.length + m.schritt2.length).toBe(alle.length);
    expect(m.schritt1.some((d) => /edeploy1/.test(d))).toBe(false);
    expect(alle).toContain("pruefungen/gesamtlauf-lokal.test.js");
  });
});

describe("Übrige npm-Schritte aus der CI-Liste", () => {
  it("nimmt Jobs pruefen-a/b/c, lässt reine Vitest-Läufe weg, entdoppelt und ordnet serverbasierte Skripte dem Serverlauf zu", () => {
    const n = npmSchritte(JSON.stringify(PAKET), WORKFLOW);
    expect(n.namenGesamt).toBe(5);
    expect(n.schritte.map((s) => s.name)).toEqual(["pruefung:typen", "pruefung:rechte", "pruefung:gemischt", "pruefung:sicht-schicht-http"]);
    expect(n.schritte[0].befehl).toEqual(["npm", "run", "-s", "pruefung:typen"]);
    expect(n.schritte[1].befehl).toEqual(["node", "pruefungen/serverlauf.mjs", "rechte"]);
    expect(n.schritte[3].befehl).toEqual(["node", "pruefungen/serverlauf.mjs", "sicht-schichtverantwortung"]);
    expect(n.schritte.map((s) => s.name)).not.toContain("pruefung:nur-in-anderem-job");
  });

  it("CI-V3-Aggregatoren: folgt transitiv den needs:-Jobs (Blockliste, Flow-Array, Einzelwert) und ignoriert fremde Jobs", () => {
    const ciV3 = `name: Prüfung
jobs:
  gruppe-a-fastfail:
    steps:
      - run: npm run pruefung:typen
  vitest-1:
    steps:
      - run: npm run pruefung:nur-vitest
  pruefen-c-container:
    needs: gruppe-a-fastfail
    steps:
      - run: npm run pruefung:rechte
      - run: npm run pruefung:sicht-schicht-http
  browser-shards:
    steps:
      - run: npm run pruefung:nur-in-anderem-job
  pruefen-a:
    needs:
      - gruppe-a-fastfail
      - vitest-1
    if: always()
    steps:
      - run: echo aggregator
  pruefen-b:
    needs: [vitest-1]
    if: always()
    steps:
      - run: echo aggregator
  pruefen-c:
    needs:
      - pruefen-c-container
    if: always()
    steps:
      - run: echo aggregator
`;
    const n = npmSchritte(JSON.stringify(PAKET), ciV3);
    expect(n.namenGesamt).toBe(4);
    expect(n.schritte.map((s) => s.name)).toEqual(["pruefung:typen", "pruefung:rechte", "pruefung:sicht-schicht-http"]);
    expect(n.schritte[1].befehl).toEqual(["node", "pruefungen/serverlauf.mjs", "rechte"]);
    expect(n.schritte.map((s) => s.name)).not.toContain("pruefung:nur-in-anderem-job");
  });

  it("Spalte-0-Kommentare innerhalb von jobs: beenden den Abschnitt nicht vorzeitig", () => {
    const mitKommentar = `name: Prüfung
jobs:
  gruppe-a-fastfail:
    steps:
      - run: npm run pruefung:typen
# Kommentar in Spalte 0 zwischen zwei Jobs
  pruefen-c-container:
    steps:
      - run: npm run pruefung:rechte
  pruefen-a:
    needs:
      - gruppe-a-fastfail
    steps:
      - run: echo aggregator
# Weiterer Kommentar in Spalte 0 vor pruefen-c
  pruefen-c:
    needs:
      - pruefen-c-container
    steps:
      - run: echo aggregator
`;
    const n = npmSchritte(JSON.stringify(PAKET), mitKommentar);
    expect(n.namenGesamt).toBe(2);
    expect(n.schritte.map((s) => s.name)).toEqual(["pruefung:typen", "pruefung:rechte"]);
  });

  it("das echte Repository: jeder Schritt ist npm oder Serverlauf, keiner ist ein reiner Vitest-Lauf", () => {
    const n = npmSchritte(readFileSync(join(wurzel, "package.json"), "utf8"), readFileSync(join(wurzel, ".github/workflows/pruefung.yml"), "utf8"));
    const skripte = JSON.parse(readFileSync(join(wurzel, "package.json"), "utf8")).scripts;
    expect(n.schritte.length).toBeGreaterThan(0);
    for (const s of n.schritte) {
      expect(s.befehl[0] === "npm" || (s.befehl[0] === "node" && s.befehl[1] === "pruefungen/serverlauf.mjs"), s.name).toBe(true);
      expect(skripte[s.name].split("&&").every((t) => t.trim().startsWith("vitest ")), s.name).toBe(false);
    }
  });
});

describe("Abschottung bleibt erhalten (Befehlszeilen als Zeichenkette)", () => {
  it("Schritt 1: ausschließlich in isoliert.sh, Vitest hinter „--“, edeploy1* ausgeschlossen", () => {
    const b = befehlSchritt1();
    const s = b.join(" ");
    expect(s).toBe(`timeout -k 30 1500 ${ISOLIERT_SKRIPT} --zeit 1450 -- npx --no-install vitest run --exclude ${AUSSCHLUSS_GLOB}`);
    expect(b.indexOf("vitest")).toBeGreaterThan(b.indexOf("--"));
    expect(b.indexOf(ISOLIERT_SKRIPT)).toBeLessThan(b.indexOf("vitest"));
  });

  it("Schritt 2: ausschließlich tor-pruefungen.sh ohne Argumente (kein eigener Vitest-Aufruf, kein Namensraum, keine Shell)", () => {
    const b = befehlSchritt2();
    expect(b.join(" ")).toBe(`timeout -k 30 1500 ${TOR_SKRIPT}`);
    expect(b.join(" ")).not.toMatch(/vitest|unshare|isoliert|bash|sh -c/);
  });

  it("übrige Schritte laufen in isoliert.sh", () => {
    const s = befehlNpm({ name: "pruefung:typen", befehl: ["npm", "run", "-s", "pruefung:typen"] }).join(" ");
    expect(s).toBe(`timeout -k 30 1500 ${ISOLIERT_SKRIPT} --zeit 1450 -- npm run -s pruefung:typen`);
  });

  it("Kurzprobe: Dateiliste statt Ausschluss, aber nie eine edeploy1*-Datei in isoliert.sh", () => {
    expect(befehlSchritt1(["pruefungen/a.test.js"]).join(" ")).toBe(`timeout -k 30 1500 ${ISOLIERT_SKRIPT} --zeit 1450 -- npx --no-install vitest run pruefungen/a.test.js`);
    expect(() => befehlSchritt1(["pruefungen/edeploy1-freigabetor.test.js"])).toThrow(/Schritt 2/);
  });

  it("im vollständigen Ablauf trägt jede ausgeführte Befehlszeile eine der beiden Abschottungen", () => {
    const fx = fixture();
    const a = attrappe(fx);
    const e = lauf(fx, a);
    expect(e.exit).toBe(0);
    expect(a.aufrufe.length).toBe(2 + 4);
    for (const b of a.aufrufe) {
      expect(b.slice(0, 4)).toEqual(["timeout", "-k", "30", "1500"]);
      expect([ISOLIERT_SKRIPT, TOR_SKRIPT]).toContain(b[4]);
      if (b[4] === ISOLIERT_SKRIPT) expect(b.slice(5, 8)).toEqual(["--zeit", "1450", "--"]);
      else expect(b).toHaveLength(5);
      expect(b.join(" ")).not.toMatch(/\bsh -c\b|\bbash\b|unshare|--no-sandbox|CENTRIC_ISOLATION/);
    }
    // Vitest taucht nur hinter isoliert.sh oder gar nicht auf: die zwei Vitest-Schritte
    const vitest = a.aufrufe.filter((b) => b.includes("vitest"));
    expect(vitest).toHaveLength(1);
    expect(vitest[0][4]).toBe(ISOLIERT_SKRIPT);
    expect(a.aufrufe.filter((b) => b[4] === TOR_SKRIPT)).toHaveLength(1);
  });

  it("Quelltext: das Werkzeug startet nirgends Vitest, Namensräume oder Shells selbst", () => {
    const q = readFileSync(werkzeug, "utf8").split("\n").filter((z) => !/^\s*(\/\/|\*|\/\*)/.test(z)).join("\n");
    expect(q).not.toMatch(/unshare|\bshell:\s*true|(?<![.\w])exec\(|execSync|bash -c|sh -c/);
    // Teilbefehle nur über ausfuehrenEcht (Feldliste aus den Befehlsbauern), daneben nur git und die Versionsabfrage
    expect(q.match(/spawnSync\((?!befehl\[0\]|"git"|befehl\[0\], befehl)/g)).toBeNull();
  });
});

describe("Auswertung Schritt 1", () => {
  const erwartet = Object.keys(NORMAL);

  it("grün: alle erwarteten Dateien, Summen stimmen", () => {
    const r = schritt1Auswerten({ stdout: vitestLog(NORMAL), exit: 0, erwartet });
    expect(r.probleme).toEqual([]);
    expect(r.bestanden).toBe(true);
    expect(r.tests.passed).toBe(30);
  });

  it("eine erwartete Datei fehlt in der Ausgabe: rot", () => {
    const r = schritt1Auswerten({ stdout: vitestLog({ "pruefungen/a.test.js": 10 }), exit: 0, erwartet });
    expect(r.bestanden).toBe(false);
    expect(r.probleme.join("\n")).toMatch(/fehlen in der Ausgabe.*b\.test\.js/);
  });

  it("eine unerwartete Datei (z. B. edeploy1* in Schritt 1) in der Ausgabe: rot", () => {
    const r = schritt1Auswerten({ stdout: vitestLog({ ...NORMAL, "pruefungen/edeploy1-a.test.js": 5 }), exit: 0, erwartet });
    expect(r.bestanden).toBe(false);
    expect(r.probleme.join("\n")).toMatch(/unerwartete Datei.*edeploy1-a/);
  });

  it("roter Test, Exitcode ≠ 0, abgeschnittenes Log, falsche Summe: je rot", () => {
    const rot = schritt1Auswerten({ stdout: vitestLog(NORMAL, { rot: [{ datei: "pruefungen/a.test.js", name: "x" }] }), exit: 1, erwartet });
    expect(rot.bestanden).toBe(false);
    expect(rot.rot).toEqual(["pruefungen/a.test.js > x"]);
    expect(schritt1Auswerten({ stdout: vitestLog(NORMAL), exit: 1, erwartet }).bestanden).toBe(false);
    expect(schritt1Auswerten({ stdout: vitestLog(NORMAL, { ohneDuration: true }), exit: 0, erwartet }).bestanden).toBe(false);
    expect(schritt1Auswerten({ stdout: vitestLog(NORMAL, { summenAbweichung: 1 }), exit: 0, erwartet }).bestanden).toBe(false);
  });

  it("Exitcode 97 (Isolierung nicht herstellbar) ist eine fehlende Voraussetzung, kein Testergebnis", () => {
    const r = schritt1Auswerten({ stdout: "", exit: 97, erwartet });
    expect(r.voraussetzung).toBe(true);
    expect(r.bestanden).toBe(false);
  });

  it("nur stdout zählt: Zeilen, die Tests auf stderr ausgeben, ändern nichts (die Attrappe liefert „Tests  1 failed“ auf stderr)", () => {
    const fx = fixture();
    const e = lauf(fx, attrappe(fx));
    expect(e.schritt1.bestanden).toBe(true);
  });
});

describe("Auswertung Schritt 2 und Mindestzahl", () => {
  const erwartet = Object.keys(TOR);

  it("die Konstante ist 793", () => {
    expect(MINDEST_TESTS_SCHRITT2).toBe(793);
  });

  it("793 von 793: grün", () => {
    const r = schritt2Auswerten({ stdout: torLog(TOR), exit: 0, erwartet });
    expect(r.probleme).toEqual([]);
    expect(r.bestanden).toBe(true);
    expect(r.tests.passed).toBe(793);
  });

  it("mehr als 793: grün", () => {
    expect(schritt2Auswerten({ stdout: torLog({ ...TOR, "pruefungen/edeploy1a-b.test.js": 400 }), exit: 0, erwartet }).bestanden).toBe(true);
  });

  it("792 von 792 (alles grün, aber unter der Mindestzahl): rot", () => {
    const r = schritt2Auswerten({ stdout: torLog({ ...TOR, "pruefungen/edeploy1a-b.test.js": 392 }), exit: 0, erwartet });
    expect(r.bestanden).toBe(false);
    expect(r.probleme.join("\n")).toMatch(/nur 792 erfolgreiche Tests.*mindestens 793/);
  });

  it("ein übersprungener Test: rot, auch wenn der Exitcode 0 wäre", () => {
    const r = schritt2Auswerten({ stdout: torLog(TOR, { uebersprungen: 1 }), exit: 0, erwartet });
    expect(r.bestanden).toBe(false);
    expect(r.probleme.join("\n")).toMatch(/übersprungen/);
  });

  it("ein roter Test: rot", () => {
    expect(schritt2Auswerten({ stdout: torLog(TOR, { rot: 1, schluss: false }), exit: 1, erwartet }).bestanden).toBe(false);
  });

  it("Schlusszeile fehlt (Skript nicht grün durchgelaufen): rot", () => {
    const r = schritt2Auswerten({ stdout: torLog(TOR, { schluss: false }), exit: 0, erwartet });
    expect(r.bestanden).toBe(false);
    expect(r.probleme.join("\n")).toMatch(/Schlusszeile/);
  });

  it("eine der Tor-Dateien fehlt in der Ausgabe: rot", () => {
    const r = schritt2Auswerten({ stdout: torLog({ "pruefungen/edeploy1-a.test.js": 793 }), exit: 0, erwartet });
    expect(r.bestanden).toBe(false);
    expect(r.probleme.join("\n")).toMatch(/fehlen in der Ausgabe/);
  });

  it("Exitcode 97 (Voraussetzung fehlt, nichts ausgeführt): Voraussetzung, nicht grün", () => {
    const r = schritt2Auswerten({ stdout: "tor-pruefungen.sh: Node 22 fehlt (CI-Stand) — nichts ausgeführt.", exit: 97, erwartet });
    expect(r.voraussetzung).toBe(true);
    expect(r.bestanden).toBe(false);
  });
});

describe("Gesamtergebnis: beide Schritte, Stand, Mengen", () => {
  it("alles grün, sauber: BESTANDEN, Exitcode 0", () => {
    const fx = fixture();
    const e = lauf(fx, attrappe(fx));
    expect(e.urteil).toBe("BESTANDEN");
    expect(e.exit).toBe(0);
    expect(e.weitere.map((w) => w.name)).toEqual(["pruefung:typen", "pruefung:rechte", "pruefung:gemischt", "pruefung:sicht-schicht-http"]);
    expect(e.kopf.vorher.sauber).toBe(true);
  });

  it("Schritt 1 rot, Schritt 2 grün: NICHT BESTANDEN, Exitcode 1", () => {
    const fx = fixture();
    const e = lauf(fx, attrappe(fx, { s1: { rot: [{ datei: "pruefungen/a.test.js", name: "t" }] }, exit1: 1 }));
    expect(e.urteil).toBe("NICHT BESTANDEN");
    expect(e.exit).toBe(1);
    expect(e.schritt2.bestanden).toBe(true);
  });

  it("Schritt 1 grün, Schritt 2 rot: NICHT BESTANDEN, Exitcode 1", () => {
    const fx = fixture();
    const e = lauf(fx, attrappe(fx, { s2: { rot: 1, schluss: false }, exit2: 1 }));
    expect(e.urteil).toBe("NICHT BESTANDEN");
    expect(e.exit).toBe(1);
    expect(e.schritt1.bestanden).toBe(true);
  });

  it("Schritt 2 mit 792 Tests: NICHT BESTANDEN trotz Exitcode 0", () => {
    const fx = fixture({ torDateien: { ...TOR, "pruefungen/edeploy1a-b.test.js": 392 } });
    const e = lauf(fx, attrappe(fx));
    expect(e.urteil).toBe("NICHT BESTANDEN");
    expect(e.exit).toBe(1);
  });

  it("ein übriger npm-Schritt rot: NICHT BESTANDEN, Fehlerzeilen stehen (geschwärzt) im Blatt", () => {
    const fx = fixture();
    const a = attrappe(fx, { npmExit: { "pruefung:typen": 2 }, npm: { stderr: "Fehler passwort=geheimwert123 in x.ts\n" } });
    const e = lauf(fx, a);
    expect(e.urteil).toBe("NICHT BESTANDEN");
    expect(e.exit).toBe(1);
    expect(e.markdown).toMatch(/pruefung:typen \| ROT \| 2/);
    expect(e.markdown).not.toContain("geheimwert123");
  });

  it("--nur-vitest-und-tor: keine weiteren Schritte, Ergebnis ausdrücklich als Teilumfang", () => {
    const fx = fixture();
    const a = attrappe(fx);
    const e = lauf(fx, a, { nurVitestUndTor: true });
    expect(a.aufrufe).toHaveLength(2);
    expect(e.exit).toBe(0);
    expect(e.urteil).toMatch(/^BESTANDEN \(nur Vitest und Tor/);
    expect(e.markdown).toMatch(/Teilumfang/);
  });

  it("neue edeploy1*-Datei nicht in der Tor-Liste: Mengenprüfung rot, NICHTS wird ausgeführt", () => {
    const fx = fixture({ torDateien: { ...TOR, "pruefungen/edeploy1c-neu.test.js": 5 }, torListe: Object.keys(TOR) });
    const a = attrappe(fx);
    const e = lauf(fx, a);
    expect(a.aufrufe).toEqual([]);
    expect(e.exit).toBe(1);
    expect(e.urteil).toMatch(/^NICHT BESTANDEN \(Mengenprüfung rot/);
    expect(e.markdown).toMatch(/KEINEM Schritt.*edeploy1c-neu/);
  });

  it("Datei in beiden Mengen oder nirgends: rot vor dem Lauf", () => {
    const fx = fixture({ torListe: [...Object.keys(TOR), "pruefungen/a.test.js"] });
    const a = attrappe(fx);
    expect(lauf(fx, a).exit).toBe(1);
    expect(a.aufrufe).toEqual([]);
  });

  it("die Ausgabe von Schritt 1 enthält eine Datei, die nicht erwartet war (z. B. neu hinzugekommen): rot", () => {
    const fx = fixture();
    const a = attrappe(fx, { s1: { text: vitestLog({ ...NORMAL, "pruefungen/c.test.js": 3 }) } });
    const e = lauf(fx, a);
    expect(e.schritt1.bestanden).toBe(false);
    expect(e.exit).toBe(1);
  });

  it("Arbeitsbaum unsauber: NICHT NACHGEWIESEN, Exitcode 1, auch wenn alles grün ist", () => {
    const fx = fixture();
    writeFileSync(join(fx.dir, "pruefungen/a.test.js"), "// geändert\n");
    const e = lauf(fx, attrappe(fx));
    expect(e.urteil).toMatch(/^NICHT NACHGEWIESEN/);
    expect(e.exit).toBe(1);
    expect(e.schritt1.bestanden && e.schritt2.bestanden).toBe(true);
    expect(e.markdown).toMatch(/UNSAUBER/);
    expect(e.markdown).toMatch(/Stand nicht belegt/);
  });

  it("unverfolgte Datei zählt als unsauber", () => {
    const fx = fixture();
    writeFileSync(join(fx.dir, "pruefungen/neu.test.js"), "// neu\n");
    // die neue Datei ist auch eine Testdatei außerhalb beider Mengen: Mengen bleiben stimmig nur, wenn sie erwartet ist
    const a = attrappe(fx, { s1: { text: vitestLog({ ...NORMAL, "pruefungen/neu.test.js": 1 }) } });
    const e = lauf(fx, a);
    expect(e.kopf.vorher.sauber).toBe(false);
    expect(e.exit).toBe(1);
  });

  it("Stand ändert sich während des Laufs: NICHT NACHGEWIESEN", () => {
    const fx = fixture();
    let n = 0;
    const a = attrappe(fx, { bei: () => { if (++n === 3) writeFileSync(join(fx.dir, "package.json"), `${JSON.stringify(PAKET)}\n`); } });
    const e = lauf(fx, a);
    expect(e.urteil).toMatch(/^NICHT NACHGEWIESEN/);
    expect(e.exit).toBe(1);
    expect(e.kopf.nachher.sauber).toBe(false);
  });

  it("rot und unsauber zugleich: das Rot gewinnt (NICHT BESTANDEN)", () => {
    const fx = fixture();
    writeFileSync(join(fx.dir, "pruefungen/a.test.js"), "// geändert\n");
    const e = lauf(fx, attrappe(fx, { exit2: 1, s2: { rot: 1, schluss: false } }));
    expect(e.urteil).toBe("NICHT BESTANDEN");
  });

  it("Voraussetzung fehlt (Skript nicht ausführbar, node_modules fehlt): Exitcode 2, nichts ausgeführt", () => {
    const fx = fixture({ ausfuehrbar: false, ohneVitest: true });
    const a = attrappe(fx);
    const e = lauf(fx, a);
    expect(e.exit).toBe(2);
    expect(a.aufrufe).toEqual([]);
    expect(e.markdown).toMatch(/Voraussetzung fehlt/);
    expect(e.voraussetzungen.join("\n")).toMatch(/isoliert\.sh.*nicht ausführbar/);
    expect(e.voraussetzungen.join("\n")).toMatch(/tor-pruefungen\.sh.*nicht ausführbar/);
    expect(e.voraussetzungen.join("\n")).toMatch(/node_modules\/vitest/);
  });

  it("ein Teilschritt meldet 97 (z. B. Node 22 fehlt für das Tor): Exitcode 2, nicht „bestanden“", () => {
    const fx = fixture();
    const e = lauf(fx, attrappe(fx, { exit2: 97, s2: { text: "tor-pruefungen.sh: Node 22 fehlt (CI-Stand) — nichts ausgeführt.\n" } }));
    expect(e.exit).toBe(2);
    expect(e.urteil).toMatch(/Voraussetzung/);
  });

  it("kein Git-Repository: Exitcode 2", () => {
    const dir = mkdtempSync(join(tmpdir(), "gesamtlauf-lokal-leer-"));
    sauber.push(dir);
    const e = gesamtlauf({ repo: dir, nurVitestUndTor: false, kurzprobe: null }, deps(attrappe({ dir, normal: {}, torDateien: {} })));
    expect(e.exit).toBe(2);
    expect(e.voraussetzungen.join("\n")).toMatch(/Git/);
  });
});

describe("Kurzprobe (--schritt-vitest-nur)", () => {
  it("nur die gewählte Datei in Schritt 1, Schritt 2 vollständig; grün ist KEIN Gesamtergebnis (Exitcode 3, nie 0)", () => {
    const fx = fixture();
    const a = attrappe(fx);
    const e = lauf(fx, a, { kurzprobe: ["pruefungen/a.test.js"] });
    expect(a.aufrufe).toHaveLength(2);
    expect(a.aufrufe[0].join(" ")).toMatch(/vitest run pruefungen\/a\.test\.js$/);
    expect(e.exit).toBe(3);
    expect(e.urteil).toMatch(/^KURZPROBE GRÜN \(kein Gesamtergebnis/);
    expect(e.markdown).toMatch(/Kurzprobe/);
  });

  it("eine Datei, die nicht zu Schritt 1 gehört (edeploy1* oder unbekannt): Aufruffehler, nichts ausgeführt", () => {
    const fx = fixture();
    const a = attrappe(fx);
    for (const d of ["pruefungen/edeploy1-a.test.js", "pruefungen/gibt-es-nicht.test.js"]) {
      const e = lauf(fx, a, { kurzprobe: [d] });
      expect(e.exit).toBe(64);
    }
    expect(a.aufrufe).toEqual([]);
  });

  it("Kurzprobe mit rotem Schritt 2: Exitcode 1", () => {
    const fx = fixture();
    const e = lauf(fx, attrappe(fx, { s2: { uebersprungen: 1 } }), { kurzprobe: ["pruefungen/a.test.js"] });
    expect(e.exit).toBe(1);
  });

  it("Kurzprobe auf unsauberem Baum: nicht nachgewiesen, Exitcode 1 (nie 3)", () => {
    const fx = fixture();
    writeFileSync(join(fx.dir, "pruefungen/a.test.js"), "// geändert\n");
    expect(lauf(fx, attrappe(fx), { kurzprobe: ["pruefungen/a.test.js"] }).exit).toBe(1);
  });
});

describe("Ausgabeform des Ausweisblatts", () => {
  const fx = fixture();
  const e = lauf(fx, attrappe(fx));
  const blatt = e.markdown;

  it("trennt „LOKALES Gesamtergebnis“ klar von „GitHub-CI: NICHT gelaufen / nicht Gegenstand“ und nennt es nie CI-Ergebnis", () => {
    expect(blatt).toMatch(/^\*\*LOKALES Gesamtergebnis: BESTANDEN\*\*$/m);
    expect(blatt).toMatch(/^\*\*GitHub-CI: NICHT gelaufen \/ nicht Gegenstand dieses Blatts\.\*\*/m);
    expect(blatt).toMatch(/kein Ergebnis der GitHub-CI/);
    expect(blatt).not.toMatch(/CI[- ](?:Ergebnis|grün|bestanden)\s*:?\s*(?:BESTANDEN|grün)/i);
    expect(blatt.indexOf("LOKALES Gesamtergebnis")).toBeLessThan(blatt.indexOf("GitHub-CI: NICHT gelaufen"));
  });

  it("Kopf: Commit, Baum-Hash, Status, Node-Version, Datum, Dateizahlen", () => {
    const head = git(fx.dir, "rev-parse", "HEAD").stdout.trim();
    const tree = git(fx.dir, "rev-parse", "HEAD^{tree}").stdout.trim();
    expect(head).toMatch(/^[0-9a-f]{40}$/);
    expect(blatt).toContain(`| Commit (HEAD) | ${head} |`);
    expect(blatt).toContain(`| Baum-Hash (HEAD^{tree}) | ${tree} |`);
    expect(blatt).toContain("| Arbeitsbaum vor dem Lauf | sauber |");
    expect(blatt).toContain("| Arbeitsbaum nach dem Lauf | sauber |");
    expect(blatt).toContain("| Node (PATH) | v22.23.5 |");
    expect(blatt).toContain("| Node (Schritt 2, Auswahl wie in tor-pruefungen.sh) | v22.23.5 |");
    expect(blatt).toContain(`| Datum (UTC) | ${JETZT} |`);
    expect(blatt).toContain("| Testdateien gesamt | 4 (Schritt 1: 2, Schritt 2: 2) |");
  });

  it("Zahlen der beiden Schritte getrennt, Mindestzahl und Exitcodes der Teilschritte genannt", () => {
    expect(blatt).toMatch(/## Schritt 1: Vitest ohne edeploy1\* in werkzeug\/isoliert\.sh/);
    expect(blatt).toMatch(/## Schritt 2: Tor-Dateien über werkzeug\/tor-pruefungen\.sh/);
    const s1 = blatt.split(/^## Schritt 1[^\n]*\n/m)[1].split(/^## Schritt 2[^\n]*\n/m)[0];
    const rest = blatt.split(/^## Schritt 2[^\n]*\n/m)[1];
    expect(s1).toMatch(/Tests: 30 bestanden, 0 rot, 0 übersprungen/);
    expect(rest).toMatch(/Tests: 793 bestanden, 0 rot, 0 übersprungen/);
    expect(rest).toMatch(/Mindestzahl erfolgreicher Tests: 793; erreicht: 793/);
    expect(rest).toMatch(/Dateisystem und Prozesse NICHT abgeschottet/);
    expect(blatt).toMatch(/Exitcode 0; \d+ s/);
  });

  it("enthält die Befehlszeilen beider Teilschritte und die übrigen Schritte als Tabelle", () => {
    expect(blatt).toContain(`\`${befehlSchritt1().join(" ")}\``);
    expect(blatt).toContain(`\`${befehlSchritt2().join(" ")}\``);
    expect(blatt).toMatch(/\| pruefung:typen \| grün \| 0 \| \d+ s \|/);
  });

  it("rotes Ergebnis: das Blatt sagt NICHT BESTANDEN und nennt die rote Datei", () => {
    const f = fixture();
    const r = lauf(f, attrappe(f, { s1: { rot: [{ datei: "pruefungen/b.test.js", name: "kaputt" }] }, exit1: 1 }));
    expect(r.markdown).toMatch(/^\*\*LOKALES Gesamtergebnis: NICHT BESTANDEN\*\*$/m);
    expect(r.markdown).toMatch(/rot: pruefungen\/b\.test\.js > kaputt/);
  });

  it("Ausgabe schreibt Logs über die Rückrufe (ein Name je Teilschritt), ohne Inhalt in das Blatt zu übernehmen", () => {
    const f = fixture();
    const namen = [];
    const r = lauf(f, attrappe(f), {}, { logSchreiben: (n) => namen.push(n) });
    expect(namen.slice(0, 2)).toEqual(["schritt1-vitest", "schritt2-tor"]);
    expect(namen).toHaveLength(6);
    expect(r.markdown).not.toContain("rauschen");
  });
});

describe("Node-Version von Schritt 2", () => {
  it("nimmt wie tor-pruefungen.sh die letzte Installation v22.* unter ~/.nvm, sonst die Rückfallangabe", () => {
    const heim = mkdtempSync(join(tmpdir(), "gesamtlauf-lokal-nvm-"));
    sauber.push(heim);
    for (const v of ["v22.1.0", "v22.9.0", "v20.5.0"]) {
      mkdirSync(join(heim, ".nvm/versions/node", v, "bin"), { recursive: true });
      writeFileSync(join(heim, ".nvm/versions/node", v, "bin/node"), `#!/bin/sh\necho ${v}-attrappe\n`);
      chmodSync(join(heim, ".nvm/versions/node", v, "bin/node"), 0o755);
    }
    expect(torNodeVersion(heim, "v99")).toBe("v22.9.0-attrappe");
    expect(torNodeVersion(join(heim, "leer"), "v99")).toBe("v99");
  });
});

describe("Aufruf und Befehlszeile", () => {
  it("Optionen", () => {
    const o = aufruf(["--repo", ".", "--nur-vitest-und-tor", "--ausgabe", "x.md", "--logs", "l", "--schritt-vitest-nur", "pruefungen/a.test.js", "--schritt-vitest-nur", "pruefungen/b.test.js"]);
    expect(o.nurVitestUndTor).toBe(true);
    expect(o.ausgabe).toBe("x.md");
    expect(o.kurzprobe).toEqual(["pruefungen/a.test.js", "pruefungen/b.test.js"]);
    expect(() => aufruf(["--unbekannt"])).toThrow(/unbekannte Option/);
    expect(() => aufruf(["--repo"])).toThrow(/braucht einen Wert/);
  });

  it("Programm: --hilfe Exitcode 0; unbekannte Option 64; leeres Verzeichnis ohne Git: Exitcode 2 mit Blatt auf stdout", () => {
    const lauf1 = (...a) => spawnSync(process.execPath, [werkzeug, ...a], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: tmpdir() } });
    expect(lauf1("--hilfe").status).toBe(0);
    expect(lauf1("--nein").status).toBe(64);
    const leer = mkdtempSync(join(tmpdir(), "gesamtlauf-lokal-cli-"));
    sauber.push(leer);
    const r = lauf1("--repo", leer);
    expect(r.status).toBe(2);
    expect(r.stdout).toMatch(/LOKALES Gesamtergebnis: NICHT AUSGEFÜHRT \(Voraussetzung fehlt\)/);
    expect(r.stdout).toMatch(/GitHub-CI: NICHT gelaufen/);
    expect(dirname(werkzeug)).toBe(join(wurzel, "werkzeug"));
  });
});
