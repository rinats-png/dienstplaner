/* ==========================================================================
   W236 — Modulprüfung gegen den Kandidaten (werkzeug/modulpruefung-kandidat.mjs, E-DEPLOY-1 §5 Schritt 1)

   Auswertung fail-closed, kein fremdes Ziel, Kandidat = genau der Commit, Schutz fremder Ergebnisdateien.
   Der echte Lauf (npm ci aus der Registry, Bau, Server, zwölf Module) braucht Netz zur Registry, unshare und Minuten:
   nur mit W236_ECHT=1. Ohne ihn belegt diese Datei den Lauf NICHT.
   zeit-ok: echte Prozesse; Fristen gelten für die Kindprozesse.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { bewerten, gruen, MODULE, SPALTEN, OHNE_DATEN, VORBEREITUNG, PFLICHT,
  KENNUNG, kandidatHolen, lockMaengel, eigeneErgebnisdatei } from "../werkzeug/modulpruefung-kandidat.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const SKRIPT = path.join(WURZEL, "werkzeug", "modulpruefung-kandidat.mjs");

const zeile = (id, aendern = {}) => `${id.padEnd(19)}  ${SPALTEN.map((s) =>
  (aendern[s] || (s === "Daten" && OHNE_DATEN.includes(id) ? "übersprungen" : "bestanden")).padEnd(14)).join("  ")}`;
const gut = () => [
  `${"Modul".padEnd(19)}  ${SPALTEN.map((s) => s.padEnd(14)).join("  ")}`, ...MODULE.map((id) => zeile(id)),
  `Vorbereitung: ${VORBEREITUNG} bestanden · 0 fehlgeschlagen`, "  Betreiberzugang der Prüfung gesperrt (samt den Zugängen seines Raums).",
  `ERGEBNIS ${JSON.stringify({ bestanden: 106, fehlgeschlagen: 0, uebersprungen: 2, vorbereitungFehlgeschlagen: 0 })}`, ""].join("\n");

describe("W236 Auswertung ist fail-closed", () => {
  it("die fest hinterlegten Module sind die des Stands", () => {
    expect([...MODULE].sort()).toEqual(BRANCHENMODULE.map((x) => x.id).sort());
    expect(readFileSync(path.join(WURZEL, "werkzeug", "modulpruefung.mjs"), "utf8"))
      .toContain(`export const PRUEFUNGEN = Object.freeze(${JSON.stringify(SPALTEN).replaceAll(",", ", ")});`);
  });
  it("vollständige Tabelle ist grün", () => expect(bewerten(gut(), 0)).toMatchObject({ ok: true, maengel: [] }));
  it.each([
    ["Exitcode", gut(), 1],
    ["leere Ausgabe", "", 0],
    ["fehlende Modulzeile", gut().replace(`${zeile("rotation")}\n`, ""), 0],
    ["zusätzlich übersprungen", gut().replace(zeile("posten"), zeile("posten", { Daten: "übersprungen" })), 0],
    ["fehlgeschlagene Zelle", gut().replace(zeile("anlagen"), zeile("anlagen", { Sicht: "FEHLGESCHLAGEN" })), 0],
    ["fehlende Summenzeile", gut().replace(/ERGEBNIS .*/, ""), 0],
    ["weniger Vorbereitung", gut().replace(`${VORBEREITUNG} bestanden`, `${VORBEREITUNG - 1} bestanden`), 0],
    ["Zugang nicht gesperrt", gut().replace("Betreiberzugang der Prüfung gesperrt", "Zugang offen"), 0],
  ])("%s ist rot", (_n, aus, code) => expect(bewerten(aus, code).ok).toBe(false));
  it("jede fehlende oder nicht bestandene Pflichtprüfung ist rot", () => {
    const alle = Object.fromEntries(PFLICHT.map((n) => [n, { ok: true }]));
    expect(gruen(alle)).toBe(true);
    for (const n of PFLICHT) {
      const ohne = { ...alle }; delete ohne[n];
      expect(gruen(ohne), n).toBe(false);
      expect(gruen({ ...alle, [n]: { ok: null } }), n).toBe(false);
    }
  });
});

const mitVerzeichnis = (tun) => {
  const d = mkdtempSync(path.join(tmpdir(), "centric-w236-"));
  try { return tun(d); } finally { rmSync(d, { recursive: true, force: true }); }
};
const starte = (args, env = {}) => spawnSync(process.execPath, [SKRIPT, ...args], { cwd: WURZEL, encoding: "utf8", timeout: 60000,
  env: { PATH: process.env.PATH, ...env } });

describe("W236 Aufruf und Ergebnisdatei", () => {
  it.each([[["--basis", "https://app.example.invalid"]], [["https://app.example.invalid"]], [["--ohne-netzsperre"]], [["--commit"]],
    [["--commit", "HEAD"]], [["--commit", "--upload-pack=x"]]])("kein Ziel, kein Abschalter, nur Hex-Commit: %j → Exit 2", (args) => {
    const r = starte(args);
    expect(r.status).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).not.toContain("example.invalid");
  });
  it("bei Exit 2 verschwindet das alte eigene Ergebnis; fremde Dateien bleiben und werden nie überschrieben", () => mitVerzeichnis((d) => {
    const eigen = path.join(d, "alt.json");
    const fremd = path.join(d, "fremd.json");
    for (const args of [["--ergebnis", eigen, "--basis", "x"], ["--basis", "x", "--ergebnis", eigen], [`--ergebnis=${eigen}`]]) {
      writeFileSync(eigen, JSON.stringify({ werkzeug: KENNUNG, gruen: true }));
      expect(starte(args).status).toBe(2);
      expect(existsSync(eigen), args.join(" ")).toBe(false);
    }
    for (const inhalt of ['{"gruen":true}', "kein json"]) {
      writeFileSync(fremd, inhalt);
      expect(eigeneErgebnisdatei(fremd)).toBe(false);
      for (const args of [["--ergebnis", fremd], ["--ergebnis", fremd, "--unbekannt"]]) {
        expect(starte(args).status).toBe(2);
        expect(readFileSync(fremd, "utf8")).toBe(inhalt);
      }
    }
  }));
  it("unbekannter Commit ist rot, mit eigenem Ergebnis, ohne Rückstände", () => mitVerzeichnis((d) => {
    const datei = path.join(d, "e.json");
    const r = starte(["--commit", "0000000000", "--ergebnis", datei], { TMPDIR: d });
    expect(r.status, r.stdout + r.stderr).toBe(1);
    const e = JSON.parse(readFileSync(datei, "utf8"));
    expect(e).toMatchObject({ werkzeug: KENNUNG, gruen: false, commit: null });
    expect(Object.keys(e.pruefungen).sort()).toEqual([...PFLICHT].sort());
    expect(e.pruefungen.kandidat.ok).toBe(false);
    expect(readdirSync(d)).toEqual(["e.json"]);
  }), 60000);
});

describe("W236 Kandidat ist genau der Commit", () => {
  const repo = (d, dateien) => {
    const r = path.join(d, "repo");
    mkdirSync(r);
    const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", ...a],
      { cwd: r, env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" }, encoding: "utf8" }).trim();
    git("init", "-q");
    for (const [n, t] of Object.entries(dateien)) writeFileSync(path.join(r, n), t);
    git("add", "-A", "-f"); git("commit", "-qm", "eins");
    return { r, git, sha: git("rev-parse", "HEAD") };
  };
  it("Stand des Commits, nicht des Arbeitsbaums; ohne unversionierte Dateien, .env* und .npmrc", () => mitVerzeichnis((d) => {
    const { r, git, sha } = repo(d, { "a.txt": "alt\n", ".env.production": "VITE_X=1\n", ".npmrc": "registry=x\n", ".gitignore": "geheim\n" });
    writeFileSync(path.join(r, "a.txt"), "neu\n"); git("commit", "-qam", "zwei");
    writeFileSync(path.join(r, "a.txt"), "schmutzig\n");
    writeFileSync(path.join(r, "geheim"), "x"); writeFileSync(path.join(r, "unversioniert"), "x");
    const ziel = path.join(d, "ziel");
    kandidatHolen(r, sha, ziel);
    expect(readdirSync(ziel).sort()).toEqual([".gitignore", "a.txt"]);
    expect(readFileSync(path.join(ziel, "a.txt"), "utf8")).toBe("alt\n");
  }));
  it.each([["export-ignore", "a.txt export-ignore\n", /fehlt im Archiv/], ["export-subst", "a.txt export-subst\n", /weicht vom Commit ab/]])(
    "%s verändert den Kandidaten → Fehler", (_n, attribute, fehler) => mitVerzeichnis((d) => {
      const { r, sha } = repo(d, { "a.txt": "$Format:%H$\n", ".gitattributes": attribute });
      expect(() => kandidatHolen(r, sha, path.join(d, "ziel"))).toThrow(fehler);
    }));
  it.each([["innerhalb", "a.txt"], ["nach außen", "../draussen"], ["absolut", "/etc/hostname"], ["ins Leere", "fehlt"]])(
    "symbolischer Link (%s) → ganzer Kandidat abgewiesen, nichts entpackt", (_n, wohin) => mitVerzeichnis((d) => {
      const { r, git } = repo(d, { "a.txt": "a\n" });
      symlinkSync(wohin, path.join(r, "verweis"));
      git("add", "-A"); git("commit", "-qm", "link");
      expect(git("ls-files", "-s", "verweis")).toMatch(/^120000 /);
      const ziel = path.join(d, "ziel");
      expect(() => kandidatHolen(r, git("rev-parse", "HEAD"), ziel)).toThrow(/verweis: symbolischer Link/);
      expect(existsSync(ziel) ? readdirSync(ziel) : []).toEqual([]);
    }));
  it("package-lock: nur Registry-Pakete mit Prüfsumme", () => {
    const gutesPaket = { resolved: "https://registry.npmjs.org/a/-/a-1.tgz", integrity: "sha512-x" };
    expect(lockMaengel(JSON.parse(readFileSync(path.join(WURZEL, "package-lock.json"), "utf8")))).toEqual([]);
    for (const e of [{ ...gutesPaket, resolved: "https://example.invalid/a.tgz" }, { ...gutesPaket, integrity: undefined },
      { resolved: "git+ssh://x", integrity: "sha512-x" }, { link: true, resolved: "../a" }])
      expect(lockMaengel({ packages: { "": {}, "node_modules/a": e } }), JSON.stringify(e)).toEqual(["node_modules/a"]);
    expect(lockMaengel({})).not.toEqual([]);
  });
});

describe.skipIf(process.env.W236_ECHT !== "1")("W236 echter Lauf (W236_ECHT=1)", () => {
  it("HEAD: alle Prüfungen am Kandidaten bestanden, Wegwerfverzeichnis weg", () => mitVerzeichnis((d) => {
    const datei = path.join(d, "ergebnis.json");
    const r = spawnSync(process.execPath, [SKRIPT, "--ergebnis", datei], { cwd: WURZEL, encoding: "utf8", timeout: 900000,
      maxBuffer: 1 << 26, env: { PATH: process.env.PATH, TMPDIR: d, CENTRIC_ADMIN: "fremd-darf-nicht-wirken", GIT_DIR: "/nirgends" } });
    const e = JSON.parse(readFileSync(datei, "utf8"));
    const { werkzeugstand, ...rest } = e.pruefungen; // hängt am Arbeitsbaum des Aufrufers
    expect(Object.keys(rest).sort()).toEqual(PFLICHT.filter((n) => n !== "werkzeugstand").sort());
    for (const [n, p] of Object.entries(rest)) expect(p, `${n}\n${r.stdout.slice(-4000)}`).toEqual({ ok: true });
    expect(e.gruen).toBe(werkzeugstand.ok);
    expect(readdirSync(d)).toEqual(["ergebnis.json"]);
  }), 960000);
});
