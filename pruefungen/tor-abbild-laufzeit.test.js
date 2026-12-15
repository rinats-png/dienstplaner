/* ==========================================================================
   LAUFZEITPRÜFUNG DES ABBILDES (tor/pruefung/abbild.mjs) — ohne Docker

   Die Abnahme des Freigabetors (tor.sh abnahme) führt tor/pruefung/abbild.mjs im gestarteten Auslieferungsabbild aus.
   Diese Prüfung belegt, dass das Skript selbst taugt: Es wird gegen ein „Abbild aus dem Verzeichnis“ gefahren, das genau die
   Dateien enthält, die tor/Dockerfile in die Laufzeitstufe kopiert (COPY-Zeilen), mit einem echten Server in
   Produktionsart (NODE_ENV=production, Loopback, Wegwerf-Ablage, erfundene Geheimnisse).

     - vollständiges Abbild  ⇒ „ABBILD OK“, Exit 0
     - Abbild ohne eine Datei aus src/ (der Fehler, den das Abnahmeverfahren früher nicht bemerkt hat)  ⇒ rot, und zwar
       statisch (Importhülle), bei den Laufzeitimporten und im Urlaubskonto (Jahreswechsel, Halbtag)
     - Abbild ohne Werkzeugdatei  ⇒ rot
     - Skript ohne Verwalterschlüssel im Container  ⇒ rot (keine stille Auslassung der Anmeldeprüfung)

   Die Auslieferungsprobe im echten Container (docker) bleibt Sache von tor.sh abnahme; die Stubs dort stehen in
   edeploy1-freigabetor.test.js. Aufruf: npx vitest run pruefungen/tor-abbild-laufzeit.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

const REPO = process.cwd();
const LINUX = process.platform === "linux";

/** Dateien der Laufzeitstufe aus den COPY-Zeilen (wie abbild-huelle.test.js): Pfad im Bild → Pfad im Repository. */
function bildDateien() {
  const df = readFileSync(path.join(REPO, "tor/Dockerfile"), "utf8").replace(/\r\n/g, "\n");
  const bild = df.slice(df.lastIndexOf("\nFROM ")).replace(/\\\n/g, " ");
  const unter = (o) => readdirSync(path.join(REPO, o), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? unter(`${o}/${e.name}`) : [`${o}/${e.name}`]));
  const dateien = new Map();
  for (const m of bild.matchAll(/^COPY\s+(.+)$/gm)) {
    const teile = m[1].trim().split(/\s+/);
    if (teile.some((t) => t.startsWith("--from="))) continue;
    const ziel = teile.pop();
    for (const quelle of teile) {
      if (statSync(path.join(REPO, quelle)).isDirectory()) {
        for (const d of unter(quelle.replace(/\/$/, ""))) dateien.set(path.posix.join(ziel, path.posix.relative(quelle, d)), d);
      } else dateien.set(path.posix.join(ziel, ziel.endsWith("/") ? path.posix.basename(quelle) : ""), quelle);
    }
  }
  return dateien;
}

/** Ein „Abbild“ als Verzeichnis: die COPY-Dateien (ohne die genannten), node_modules des Repositorys, ein kleines dist/. */
function abbildBauen(ziel, ohne = []) {
  for (const [im, aus] of bildDateien()) {
    if (ohne.includes(im)) continue;
    const z = path.join(ziel, im.replace(/^\.\//, ""));
    mkdirSync(path.dirname(z), { recursive: true });
    cpSync(path.join(REPO, aus), z);
  }
  symlinkSync(path.join(REPO, "node_modules"), path.join(ziel, "node_modules"));
  mkdirSync(path.join(ziel, "dist/assets"), { recursive: true });
  writeFileSync(path.join(ziel, "dist/index.html"), '<!doctype html><html><head><script type="module" src="/assets/a.js"></script></head><body></body></html>\n');
  writeFileSync(path.join(ziel, "dist/assets/a.js"), `// ${"x".repeat(2000)}\n`);
}

const freierPort = () => new Promise((ok, nein) => {
  const s = createServer();
  s.once("error", nein);
  s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); });
});
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

/** Server aus dem Abbildverzeichnis starten; Rückgabe { basis, beenden }. */
async function serverStarten(abbild, t) {
  const port = await freierPort();
  const wegwerf = () => `${Math.random().toString(16).slice(2)}${Math.random().toString(16).slice(2)}${Math.random().toString(16).slice(2)}`.padEnd(40, "a");
  const env = {
    PATH: process.env.PATH, HOME: t, NODE_ENV: "production", PORT: String(port), CENTRIC_LAUSCHADRESSE: "127.0.0.1",
    CENTRIC_DATEN: path.join(t, "daten"), CENTRIC_ZUSTAND: path.join(t, "zustand"), CENTRIC_ABLAGE: "dateien",
    CENTRIC_PFEFFER: wegwerf(), CENTRIC_ADMIN: wegwerf(), CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1",
  };
  mkdirSync(env.CENTRIC_DATEN, { recursive: true, mode: 0o700 });
  mkdirSync(env.CENTRIC_ZUSTAND, { recursive: true, mode: 0o700 });
  const kind = spawn(process.execPath, ["server.mjs"], { cwd: abbild, env, stdio: ["ignore", "pipe", "pipe"] });
  let aus = "";
  kind.stdout.on("data", (d) => { aus += d; });
  kind.stderr.on("data", (d) => { aus += d; });
  const basis = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 120; i++) {
    if (kind.exitCode !== null) break;
    try { if ((await fetch(`${basis}/gesund`)).ok) break; } catch { /* noch nicht bereit */ }
    await warte(250);
  }
  return { basis, env, protokoll: () => aus, beenden: async () => { kind.kill("SIGTERM"); await warte(300); if (kind.exitCode === null) kind.kill("SIGKILL"); } };
}

/** abbild.mjs wie im Container: als Datei, mit node gestartet (nicht über stdin mit --input-type: Fäden erben die Option). */
function abbildPruefen(abbild, basis, env, zusatzEnv = {}) {
  return new Promise((ok) => {
    const datei = path.join(env.HOME, "abbild.mjs");
    writeFileSync(datei, readFileSync(path.join(REPO, "tor/pruefung/abbild.mjs")));
    const kind = spawn(process.execPath, [datei], {
      cwd: abbild, stdio: ["ignore", "pipe", "pipe"],
      env: { PATH: process.env.PATH, HOME: env.HOME, NODE_ENV: "production", CENTRIC_ABBILD_WURZEL: abbild, CENTRIC_ABBILD_BASIS: basis,
        CENTRIC_ADMIN: env.CENTRIC_ADMIN, CENTRIC_PFEFFER: env.CENTRIC_PFEFFER, CENTRIC_ZUSTAND: env.CENTRIC_ZUSTAND, ...zusatzEnv },
    });
    let aus = "";
    kind.stdout.on("data", (d) => { aus += d; });
    kind.stderr.on("data", (d) => { aus += d; });
    kind.on("close", (code) => ok({ code, aus }));
  });
}
const fehlerzeilen = (aus) => aus.split("\n").filter((z) => z.startsWith("FEHLER"));

describe.skipIf(!LINUX)("tor/pruefung/abbild.mjs gegen ein Abbild aus dem Verzeichnis", () => {
  let wurzel;
  beforeAll(() => { wurzel = mkdtempSync(path.join(tmpdir(), "tor-abbild-")); });
  afterAll(() => rmSync(wurzel, { recursive: true, force: true }));

  /** Ein Lauf: Abbild bauen (ohne …), Server starten, abbild.mjs ausführen, aufräumen. */
  async function lauf(name, { ohne = [], ohneAdmin = false } = {}) {
    const t = path.join(wurzel, name);
    const abbild = path.join(t, "app");
    mkdirSync(abbild, { recursive: true });
    abbildBauen(abbild, ohne);
    const s = await serverStarten(abbild, t);
    try {
      const r = await abbildPruefen(abbild, s.basis, s.env, ohneAdmin ? { CENTRIC_ADMIN: "" } : {});
      return { ...r, serverProtokoll: s.protokoll() };
    } finally { await s.beenden(); }
  }

  it("die COPY-Zeilen bilden eine src/-Hülle, die geprüft werden kann", () => {
    const im = [...bildDateien().keys()];
    expect(im).toContain("src/lib/fachlogik.js");
    expect(im).toContain("server.mjs");
    expect(existsSync(path.join(REPO, "node_modules"))).toBe(true);
  });

  it("vollständiges Abbild: alle Prüfungen grün (Importhülle, Module, Schalter, Anmeldung, Urlaubskonto, Fäden, Köpfe)", async () => {
    const r = await lauf("voll");
    expect(fehlerzeilen(r.aus)).toEqual([]);
    expect(r.aus).toContain("ABBILD OK");
    expect(r.code).toBe(0);
    for (const teil of ["Jahreswechsel: 200", "Halbtag an einem Arbeitstag: 200", "Halbtag doppelt: 422", "Betreiber angemeldet",
      "Teilspeicherung aus", "Abmelden macht das Token ungültig", "Planer im Faden: verbessern", "Schichtprüfung im Faden", "Kopf strict-transport-security"]) {
      expect(r.aus).toContain(teil);
    }
    /* Keine Geheimnisse in der Ausgabe. */
    expect(r.aus).not.toMatch(/\b[0-9a-f]{32,}\b/i);
  }, 300_000);

  it("Abbild ohne src/lib/fachlogik.js (der frühere Fehler): rot — in der Importhülle und im Urlaubskonto (HTTP 500)", async () => {
    const r = await lauf("ohne-fachlogik", { ohne: ["src/lib/fachlogik.js"] });
    expect(r.code).toBe(1);
    expect(r.aus).toContain("ABBILD FEHLGESCHLAGEN");
    const f = fehlerzeilen(r.aus).join("\n");
    /* daten.mjs lädt fachlogik.js erst beim Aufruf (dynamisch): „Module geladen“ allein bliebe grün — erst die Importhülle
       und der Weg über HTTP (500) zeigen den Fehler. Genau deshalb prüft abbild.mjs beides. */
    expect(f).toMatch(/Importe auflösbar.*server\/funktionen\/daten\.mjs → \.\.\/\.\.\/src\/lib\/fachlogik\.js/);
    expect(f).toMatch(/Jahreswechsel: 200.*\[500 /);
    expect(f).toMatch(/Jahreswechsel|Halbtag|Fachlogik im Abbild nicht ladbar/);
  }, 300_000);

  it("Abbild ohne eine weitere src-Datei (regelwerk.js): rot", async () => {
    const r = await lauf("ohne-regelwerk", { ohne: ["src/regelwerk.js"] });
    expect(r.code).toBe(1);
    expect(fehlerzeilen(r.aus).join("\n")).toMatch(/Importe auflösbar|Module geladen/);
  }, 300_000);

  it("Abbild ohne Werkzeugdatei (werkzeug/betreiber-faktor-vorlauf.mjs): rot", async () => {
    const r = await lauf("ohne-werkzeug", { ohne: ["werkzeug/betreiber-faktor-vorlauf.mjs"] });
    expect(r.code).toBe(1);
    expect(r.aus).toContain("ABBILD FEHLGESCHLAGEN");
  }, 300_000);

  it("ohne Verwalterschlüssel im Container: rot, die Anmeldeprüfung wird nicht stillschweigend ausgelassen", async () => {
    const r = await lauf("ohne-admin", { ohneAdmin: true });
    expect(r.code).toBe(1);
    expect(fehlerzeilen(r.aus).join("\n")).toMatch(/CENTRIC_ADMIN fehlt/);
  }, 300_000);
});
