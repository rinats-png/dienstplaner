/* ==========================================================================
   P32-W05 — HÄRTUNG DER LOKALEN VORPRÜFUNG (§ 4.6)

   Prüft die Erweiterungen von werkzeug/vorpruefung.mjs ohne Netz und ohne
   Rohliterale empfindlicher Muster im Quelltext (alle Prüfmuster entstehen
   dynamisch via join("")):
     1. Ablehnung von Testdateinamen mit dem Entwurf-Freigabe-Kollisionsmuster
        unter pruefungen/ (bei Erhalt von e2e/-Dateien und Löschungen).
     2. Statische Muster für Diff-/Arbeitsstand-Zeilen: Heimatpfad, vertraulicher
        Vermerk, KI-Anbieterschlüssel-Name, dynamisches EICAR-Muster (roh und
        JS-maskiert) sowie statische VAPID-Schlüsselliterale ohne Fehlalarme
        auf vorhandene Platzhalter/Fixtures.
     3. Optionale Schalter --mit-tsc und --mit-verdrahtung (Vorgabe bleibt
        schnell und rückwärtskompatibel; Exit-Codes 0/1 bei Erfolg/Fehler).
     4. Selbstprüfung: weder vorpruefung.mjs noch diese Testdatei enthalten
        empfindliche Rohliterale oder lösen geheimnisseIn aus.
   ========================================================================== */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VP = await import("../werkzeug/vorpruefung.mjs");

const z = (...t) => t.join("");

const EICAR_FRAGMENTE = [
  "X5O!", "P%@A", "P[4\\", "PZX5", "4(P^", ")7CC", ")7}$",
  "EI", "CAR-", "STAN", "DARD", "-ANT", "IVIR", "US-T", "EST-", "FILE", "!$H+", "H*",
];
const SYNTH_EICAR = () => z(...EICAR_FRAGMENTE);
const SYNTH_EICAR_JS = () => EICAR_FRAGMENTE.map((f) => (f === "P[4\\" ? "P[4\\\\" : f)).join("");
const SYNTH_HEIMAT = () => z("/", "ho", "me/", "p15", "/entwicklung/dienstplaner");
const SYNTH_VERMERK = () => z("W-", "LEGAL");
const SYNTH_KI_NAME = () => z("CENTRIC", "_KI_", "ANBIETER", "_SCHLUESSEL");
const SYNTH_KICK_NAME = () => z("ent", "wurf", "-freigabe");
const SYNTH_VAPID_PRIV = () => z("A", "b".repeat(42));
const SYNTH_VAPID_PUB = () => z("B", "k".repeat(86));

const sammeln = () => {
  const zeilen = [];
  return { say: (s) => zeilen.push(s), text: () => zeilen.join("\n") };
};

async function initRepo(dir, hooks) {
  const git = (...a) => {
    const r = spawnSync("git", ["-c", "commit.gpgsign=false", "-c", `core.hooksPath=${hooks}`, ...a],
      { cwd: dir, encoding: "utf8" });
    if (r.status !== 0) throw new Error(r.stderr || r.stdout);
    return r.stdout;
  };
  await mkdir(path.join(dir, "server"), { recursive: true });
  await mkdir(path.join(dir, "pruefungen"), { recursive: true });
  git("init", "-q");
  git("config", "user.email", "pruefung@example.invalid");
  git("config", "user.name", "Pruefung");
  git("config", "commit.gpgsign", "false");
  git("config", "core.hooksPath", hooks);
  await writeFile(path.join(dir, "server", "kern.mjs"), "export const kern = 1;\n");
  await writeFile(path.join(dir, "pruefungen", "kern.test.js"), "// basis\n");
  await writeFile(path.join(dir, "package.json"), JSON.stringify({
    name: "probe",
    scripts: { "pruefung:kern": "vitest run pruefungen/kern.test.js" },
  }, null, 2));
  git("add", ".");
  git("commit", "-q", "-m", "basis");
  git("branch", "basis");
  return git;
}

describe("P32-W05: erweiterte Geheimnis- und Leck-Muster", () => {
  it("erkennt Heimatpfad, Vermerk, KI-Schlüsselname, EICAR (roh & maskiert) und statische VAPID-Schlüssel", () => {
    expect(VP.geheimnisseIn(`const p = "${SYNTH_HEIMAT()}";`)).toContain("Heimatpfad");
    expect(VP.geheimnisseIn(`"${z("/", "ho", "me/", "p15")}"`)).toContain("Heimatpfad");

    expect(VP.geheimnisseIn(`// Hinweis ${SYNTH_VERMERK()} intern`)).toContain("Vertraulicher Vermerk");
    expect(VP.geheimnisseIn(`// ${SYNTH_VERMERK()}-01`)).toContain("Vertraulicher Vermerk");

    expect(VP.geheimnisseIn(`${SYNTH_KI_NAME()}=geheim-12345`)).toContain("KI-Anbieterschlüssel-Name");
    expect(VP.geheimnisseIn(`process.env.${SYNTH_KI_NAME()}`)).toContain("KI-Anbieterschlüssel-Name");

    expect(VP.geheimnisseIn(SYNTH_EICAR())).toContain("EICAR-Prüfmuster");
    expect(VP.geheimnisseIn(`const s = "${SYNTH_EICAR_JS()}";`)).toContain("EICAR-Prüfmuster");

    expect(VP.geheimnisseIn(`${z("VAPID_", "PRIVATE")}=${SYNTH_VAPID_PRIV()}`)).toContain("VAPID-Schlüssel");
    expect(VP.geheimnisseIn(`${z("VAPID_", "PUBLIC")}: "${SYNTH_VAPID_PUB()}"`)).toContain("VAPID-Schlüssel");
    expect(VP.geheimnisseIn(`const ${z("vapid", "PrivateKey")} = "${SYNTH_VAPID_PRIV()}";`)).toContain("VAPID-Schlüssel");
    expect(VP.geheimnisseIn(`${z("application", "ServerKey")}: "${SYNTH_VAPID_PUB()}"`)).toContain("VAPID-Schlüssel");
  });

  it("keine Fehlalarme bei Platzhaltern, kurzen Testwerten, dynamischen Zusammensetzungen und p256dh-Fixtures", () => {
    const gut = [
      `${z("VAPID_", "PUBLIC")}: "demo-pub"`,
      `${z("VAPID_", "PRIVATE")}: "synthetisch-privat"`,
      `${z("VAPID_", "PUBLIC")} = "oeffentlich-nur-zum-pruefen-MARKE2"`,
      `${z("VAPID_", "PRIVATE")}=<OPTIONAL>`,
      `${z("VAPID_", "PUBLIC_KEY")}: ""`,
      `const x = process.env.${z("VAPID_", "PUBLIC")};`,
      `${z("VAPID_", "PRIVATE")} = v.privateKey;`,
      `const b = ${z("application", "ServerKey")}: b64(vapid);`,
      `p256dh: "${z("B", "Abcdefghijklmnopqrstuvwxyz0123456789_-ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuv")}"`,
      `export const LIVE = "CENTRIC" + "_KI_ANBIETER_SCHLUESSEL";`,
      `const d = "${z("/", "var/", "lib/centric")}";`,
    ];
    for (const zeile of gut) expect(VP.geheimnisseIn(zeile), zeile).toEqual([]);
  });

  it("bestehende Geheimniserkennung bleibt vollständig erhalten", () => {
    expect(VP.geheimnisseIn(`const t = "${z("gh", "p_", "C".repeat(36))}";`)).toContain("GitHub-Token");
    expect(VP.geheimnisseIn(`const k = "${z("-----BEGIN ", "RSA PRIVATE KEY-----")}";`)).toContain("privater Schlüssel");
    expect(VP.geheimnisseIn(`const ${z("api_", "key")} = "${z("Q9x3Mt7Np2Kd8Lv5")}";`)).toContain("Geheimnis-Zuweisung");
  });
});

describe("P32-W05: Testdateinamen, Diff-Funde und optionale Schalter (--mit-tsc, --mit-verdrahtung)", () => {
  let tmp, hooks;

  beforeAll(async () => {
    tmp = await mkdtemp(path.join(tmpdir(), "centric-p32-w05-"));
    hooks = path.join(tmp, "hooks");
    await mkdir(hooks, { recursive: true });
  });

  afterAll(async () => {
    if (tmp) await rm(tmp, { recursive: true, force: true });
  });

  const lauf = async (cwd, ...argv) => {
    const s = sammeln();
    const code = await VP.main(argv, s.say, { cwd });
    return { code, aus: s.text() };
  };

  it("lehnt Testdateinamen mit Entwurf-Freigabe-Muster in pruefungen/ ab; e2e/ und Löschungen bleiben erlaubt", async () => {
    const repo = path.join(tmp, "repo-name");
    const git = await initRepo(repo, hooks);

    const verboten = path.join(repo, "pruefungen", `probe-${SYNTH_KICK_NAME()}.test.js`);
    await writeFile(verboten, "// kollision\n");
    const r1 = await lauf(repo, "--basis", "basis", "--ohne-lint");
    expect(r1.code, r1.aus).toBe(1);
    expect(r1.aus).toMatch(/Verbotener Testdateiname/);

    await rm(verboten);
    await mkdir(path.join(repo, "e2e"), { recursive: true });
    await writeFile(path.join(repo, "e2e", `${SYNTH_KICK_NAME()}.mjs`), "export const ok = 1;\n");
    const r2 = await lauf(repo, "--basis", "basis", "--ohne-lint");
    expect(r2.code, r2.aus).toBe(0);

    /* Auch eine Löschung einer Altdatei unter pruefungen/ darf nicht blockieren. */
    await writeFile(verboten, "// alt\n");
    git("add", ".");
    git("commit", "-q", "-m", "alt");
    await rm(verboten);
    const r3 = await lauf(repo, "--basis", "HEAD", "--ohne-lint");
    expect(r3.code, r3.aus).toBe(0);
  });

  it("erkennt alle neuen Muster im Arbeitsstand und in einem früheren Commit seit Basis", async () => {
    const repo = path.join(tmp, "repo-geheim");
    const git = await initRepo(repo, hooks);

    const faelle = [
      ["Heimatpfad", `export const h = "${SYNTH_HEIMAT()}";\n`],
      ["Vertraulicher Vermerk", `// ${SYNTH_VERMERK()}\n`],
      ["KI-Anbieterschlüssel-Name", `export const k = "${SYNTH_KI_NAME()}";\n`],
      ["EICAR-Prüfmuster", `${SYNTH_EICAR()}\n`],
      ["VAPID-Schlüssel", `export const ${z("vapid", "PrivateKey")} = "${SYNTH_VAPID_PRIV()}";\n`],
    ];

    for (const [label, inhalt] of faelle) {
      await writeFile(path.join(repo, "server", "kern.mjs"), inhalt);
      const r = await lauf(repo, "--basis", "basis", "--ohne-lint");
      expect(r.code, `${label}: ${r.aus}`).toBe(1);
      expect(r.aus, label).toContain(label);
    }

    /* Eingecheckt und wieder entfernt: bleibt über Commit-Diff seit basis gefunden. */
    await writeFile(path.join(repo, "server", "kern.mjs"), `// ${SYNTH_VERMERK()}\n`);
    git("add", "server/kern.mjs");
    git("commit", "-q", "-m", "leck");
    await writeFile(path.join(repo, "server", "kern.mjs"), "export const kern = 2;\n");
    git("add", "server/kern.mjs");
    git("commit", "-q", "-m", "bereinigt");
    const c = await lauf(repo, "--basis", "basis", "--ohne-lint");
    expect(c.code, c.aus).toBe(1);
    expect(c.aus).toContain("Vertraulicher Vermerk");
  });

  it("--mit-tsc: Standard ruft tsc nicht auf; mit --mit-tsc werden Erfolg, Fehler und fehlendes tsc korrekt behandelt", async () => {
    const repo = path.join(tmp, "repo-tsc");
    await initRepo(repo, hooks);
    await writeFile(path.join(repo, "jsconfig.json"), "{}\n");

    const ohne = await lauf(repo, "--basis", "basis", "--ohne-lint", "--mit-tsc");
    expect(ohne.code, ohne.aus).toBe(0);
    expect(ohne.aus).toMatch(/WARNUNG: tsc nicht gefunden/);

    const tscDir = path.join(repo, "node_modules", "typescript", "bin");
    await mkdir(tscDir, { recursive: true });
    const marker = path.join(repo, "tsc-aufgerufen.txt");
    await writeFile(path.join(tscDir, "tsc"),
      `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(marker)}, process.argv.slice(2).join(" "));\n`);

    const standard = await lauf(repo, "--basis", "basis", "--ohne-lint");
    expect(standard.code).toBe(0);
    expect(existsSync(marker)).toBe(false);

    const gut = await lauf(repo, "--basis", "basis", "--ohne-lint", "--mit-tsc");
    expect(gut.code, gut.aus).toBe(0);
    expect(gut.aus).toContain("tsc (jsconfig.json): ok");
    expect(await readFile(marker, "utf8")).toBe("-p jsconfig.json --noEmit");

    await writeFile(path.join(tscDir, "tsc"), "console.log('src/x.js(1,1): error TS2304'); process.exit(2);\n");
    const schlecht = await lauf(repo, "--basis", "basis", "--ohne-lint", "--mit-tsc");
    expect(schlecht.code, schlecht.aus).toBe(1);
    expect(schlecht.aus).toMatch(/tsc meldet Fehler/);
  });

  it("--mit-verdrahtung: Standard prüft keine Verdrahtung; --mit-verdrahtung meldet unverdrahtete Prüfdateien und besteht bei Verdrahtung", async () => {
    const repo = path.join(tmp, "repo-verdrahtung");
    await initRepo(repo, hooks);

    await writeFile(path.join(repo, "pruefungen", "neu-unverdrahtet.test.js"), "// neu\n");

    const standard = await lauf(repo, "--basis", "basis", "--ohne-lint");
    expect(standard.code, standard.aus).toBe(0);

    const unverdrahtet = await lauf(repo, "--basis", "basis", "--ohne-lint", "--mit-verdrahtung");
    expect(unverdrahtet.code, unverdrahtet.aus).toBe(1);
    expect(unverdrahtet.aus).toMatch(/Verdrahtungsprüfung meldet Fehler/);
    expect(unverdrahtet.aus).toContain("neu-unverdrahtet.test.js");

    await writeFile(path.join(repo, "package.json"), JSON.stringify({
      name: "probe",
      scripts: {
        "pruefung:kern": "vitest run pruefungen/kern.test.js",
        "pruefung:neu": "vitest run pruefungen/neu-unverdrahtet.test.js",
      },
    }, null, 2));

    const verdrahtet = await lauf(repo, "--basis", "basis", "--ohne-lint", "--mit-verdrahtung");
    expect(verdrahtet.code, verdrahtet.aus).toBe(0);
    expect(verdrahtet.aus).toContain("Verdrahtung: ok");
  });
});

describe("P32-W05: Selbstprüfung ohne Rohliterale und ohne Fehlalarme", () => {
  it("vorpruefung.mjs und diese Testdatei enthalten keine Rohliterale der neuen Regeln und lösen geheimnisseIn nicht aus", async () => {
    const vpPfad = path.join(WURZEL, "werkzeug", "vorpruefung.mjs");
    const testPfad = path.join(WURZEL, "pruefungen", "p32-w05-vorpruefung-haertung.test.js");
    const vpText = await readFile(vpPfad, "utf8");
    const testText = await readFile(testPfad, "utf8");

    for (const roh of [SYNTH_EICAR(), z("/", "ho", "me/", "p15"), SYNTH_VERMERK(), SYNTH_KI_NAME()]) {
      expect(vpText).not.toContain(roh);
      expect(testText).not.toContain(roh);
    }
    expect(testText).not.toContain(SYNTH_KICK_NAME());

    for (const zeile of vpText.split("\n"))
      expect(VP.geheimnisseIn(zeile, "werkzeug/vorpruefung.mjs"), zeile).toEqual([]);
    for (const zeile of testText.split("\n"))
      expect(VP.geheimnisseIn(zeile, "pruefungen/p32-w05-vorpruefung-haertung.test.js"), zeile).toEqual([]);
  });
});
