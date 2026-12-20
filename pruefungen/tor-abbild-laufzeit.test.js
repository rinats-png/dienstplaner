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
import { createServer as httpServer } from "node:http";
import { tmpdir } from "node:os";
import { brotliCompressSync } from "node:zlib";
import path from "node:path";

const REPO = process.cwd();
const LINUX = process.platform === "linux";

let bildDateienCache = null;
/** Dateien der Laufzeitstufe aus den COPY-Zeilen (wie abbild-huelle.test.js): Pfad im Bild → Pfad im Repository. */
function bildDateien() {
  if (bildDateienCache) return bildDateienCache;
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
  bildDateienCache = dateien;
  return dateien;
}

/** Kleine Oberfläche mit allem, was die Statikprüfung verfolgt: Skript, Stylesheet, Schrift, Lazy-Chunk, Manifest, Symbol, sw.js. */
const DIST = {
  "dist/index.html": '<!doctype html><html><head><link rel="icon" href="/icon.svg"><link rel="manifest" href="/manifest.webmanifest">'
    + '<script type="module" src="/assets/a.js"></script><link rel="stylesheet" href="/assets/a.css"></head><body><div id="root"></div></body></html>\n',
  "dist/assets/a.js": `import("./lazy-AbCdEfGh.js");const v=["assets/lazy-AbCdEfGh.js"];// ${"x".repeat(2000)}\n`,
  "dist/assets/a.css": "@font-face{font-family:p;src:url(/assets/schrift-Abc12345.woff2) format('woff2')}body{font-family:p}\n",
  "dist/assets/lazy-AbCdEfGh.js": "export default 1;\n",
  "dist/assets/schrift-Abc12345.woff2": "wOF2-attrappe",
  "dist/manifest.webmanifest": JSON.stringify({ name: "x", start_url: "/", icons: [{ src: "/icon.svg", sizes: "any" }], shortcuts: [{ name: "k", url: "/?a=1", icons: [{ src: "/icon.svg" }] }] }),
  "dist/icon.svg": "<svg xmlns='http://www.w3.org/2000/svg'/>",
  "dist/sw.js": "// dienstarbeiter\n",
};

/** Ein „Abbild“ als Verzeichnis: die COPY-Dateien (ohne die genannten), node_modules des Repositorys, eine kleine Oberfläche. `zusatz`: Pfad → Inhalt. */
function abbildBauen(ziel, ohne = [], zusatz = {}) {
  for (const [im, aus] of bildDateien()) {
    if (ohne.includes(im)) continue;
    const z = path.join(ziel, im.replace(/^\.\//, ""));
    mkdirSync(path.dirname(z), { recursive: true });
    cpSync(path.join(REPO, aus), z);
  }
  symlinkSync(path.join(REPO, "node_modules"), path.join(ziel, "node_modules"));
  const alle = { ...DIST, ...zusatz };
  for (const [rel, inhalt] of Object.entries(alle)) {
    if (ohne.includes(rel)) continue;
    mkdirSync(path.dirname(path.join(ziel, rel)), { recursive: true });
    writeFileSync(path.join(ziel, rel), inhalt);
  }
  /* Brotli-Zwillinge wie werkzeug/br-vorkomprimieren.mjs (js, css, svg, html), danach geschrieben und damit nicht älter als das Original;
     `zusatz` mit einem Pfad auf ".br" ersetzt den Zwilling (z. B. leer oder zerbrochen). */
  for (const [rel, inhalt] of Object.entries(DIST)) {
    if (!/\.(js|css|svg|html)$/.test(rel) || ohne.includes(rel) || `${rel}.br` in zusatz) continue;
    writeFileSync(path.join(ziel, `${rel}.br`), brotliCompressSync(Buffer.from(inhalt)));
  }
}

const genutztePorts = new Set();
const freierPort = async () => {
  for (let i = 0; i < 20; i++) {
    const port = await new Promise((ok, nein) => {
      const s = createServer();
      s.once("error", nein);
      s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); });
    });
    if (!genutztePorts.has(port)) { genutztePorts.add(port); return port; }
  }
  throw new Error("Kein eindeutiger freier Port gefunden");
};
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
  /** @type {Map<string, any>} */
  const ergebnisse = new Map();

  /** Ein Lauf: Abbild bauen (ohne …), Server starten, abbild.mjs ausführen, aufräumen. */
  async function laufEinzeln(name, { ohne = [], ohneAdmin = false, zusatz = {} } = {}) {
    const t = path.join(wurzel, name);
    const abbild = path.join(t, "app");
    mkdirSync(abbild, { recursive: true });
    abbildBauen(abbild, ohne, zusatz);
    const s = await serverStarten(abbild, t);
    try {
      const r = await abbildPruefen(abbild, s.basis, s.env, ohneAdmin ? { CENTRIC_ADMIN: "" } : {});
      return { ...r, serverProtokoll: s.protokoll() };
    } finally { await s.beenden(); }
  }

  /* Die 14 isolierten Abbild-Proben sind überwiegend durch die 30-s-TOTP-Wartefenster in abbild.mjs gebunden
     (eigenes Temp-Verzeichnis, eigener Port, eigene Wegwerf-Geheimnisse je Lauf). Begrenzt parallel (4) halbiert
     bzw. viertelt die Wandzeit ohne jede Testabschwächung; br-gruen prüft exakt denselben voll-Lauf. */
  beforeAll(async () => {
    wurzel = mkdtempSync(path.join(tmpdir(), "tor-abbild-"));
    const auftraege = [
      ["voll", {}],
      ["ohne-fachlogik", { ohne: ["src/lib/fachlogik.js"] }],
      ["ohne-regelwerk", { ohne: ["src/regelwerk.js"] }],
      ["ohne-werkzeug", { ohne: ["werkzeug/betreiber-faktor-vorlauf.mjs"] }],
      ["ohne-admin", { ohneAdmin: true }],
      ["ohne-a.css", { ohne: ["dist/assets/a.css"] }],
      ["ohne-schrift-Abc12345.woff2", { ohne: ["dist/assets/schrift-Abc12345.woff2"] }],
      ["ohne-lazy-AbCdEfGh.js", { ohne: ["dist/assets/lazy-AbCdEfGh.js"] }],
      ["ohne-icon.svg", { ohne: ["dist/icon.svg"] }],
      ["ohne-sw.js", { ohne: ["dist/sw.js"] }],
      ["br-a.js.br", { zusatz: { "dist/assets/a.js.br": Buffer.alloc(0) } }],
      ["br-a.css.br", { zusatz: { "dist/assets/a.css.br": Buffer.from("kein brotli") } }],
      ["br-index.html.br", { zusatz: { "dist/index.html.br": brotliCompressSync(Buffer.from("<html>anderes</html>")) } }],
      ["exit0", { zusatz: { "server/lib/zzz-exit0.mjs": "process.exit(0);\n" } }],
    ];
    let index = 0;
    const arbeiter = async () => {
      while (index < auftraege.length) {
        const [name, opt] = auftraege[index++];
        ergebnisse.set(name, await laufEinzeln(name, opt));
      }
    };
    await Promise.all(Array.from({ length: 4 }, arbeiter));
  }, 300_000);
  afterAll(() => rmSync(wurzel, { recursive: true, force: true }));

  const lauf = async (name, opt = {}) => ergebnisse.has(name) ? ergebnisse.get(name) : laufEinzeln(name, opt);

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

  /* Statik der Oberfläche (Auflage 2): fehlt eine referenzierte Datei, wird das Abbild nicht abgenommen. */
  it.each([
    ["Stylesheet", "dist/assets/a.css"],
    ["Schrift (woff2, aus dem CSS)", "dist/assets/schrift-Abc12345.woff2"],
    ["Lazy-Chunk (aus dem Skript)", "dist/assets/lazy-AbCdEfGh.js"],
    ["Symbol aus dem Manifest", "dist/icon.svg"],
    ["Dienstarbeiter", "dist/sw.js"],
  ])("Abbild ohne %s: rot", async (_name, datei) => {
    const r = await lauf(`ohne-${path.basename(datei)}`, { ohne: [datei] });
    expect(r.code).toBe(1);
    expect(r.aus).toContain("ABBILD FEHLGESCHLAGEN");
    expect(fehlerzeilen(r.aus).join("\n")).toContain(`/${datei.replace(/^dist\//, "")}`);
    /* Nur diese eine Abweichung: sonst nichts rot außer der Statik. */
    expect(fehlerzeilen(r.aus).filter((z) => !z.includes("referenzierten Dateien"))).toEqual([]);
  }, 300_000);

  /* Brotli-Zwillinge: Die Abfrage ohne br bemerkt einen kaputten Zwilling nicht, ein Browser mit br bekommt aber genau ihn.
     Prüft dasselbe unveränderte vollständige Abbild wie „voll“ (kein doppelter Server-/TOTP-Lauf). */
  it("vollständiges Abbild: die Brotli-Zwillinge werden geprüft (Abschnitt 10b)", async () => {
    const r = await lauf("voll");
    expect(r.code).toBe(0);
    expect(r.aus).toMatch(/ok\s+alle Brotli-Zwillinge sind gültig .*\(6 Zwillinge\)/);
  }, 300_000);

  it.each([
    ["leerer Zwilling des Hauptskripts", "dist/assets/a.js.br", Buffer.alloc(0), "leer"],
    ["zerbrochener Zwilling des Stylesheets", "dist/assets/a.css.br", Buffer.from("kein brotli"), "nicht entpackbar|entpackt nicht"],
    ["Zwilling mit fremdem Inhalt (index.html)", "dist/index.html.br", brotliCompressSync(Buffer.from("<html>anderes</html>")), "entpackt nicht gleich"],
  ])("Abbild mit %s: rot", async (_name, datei, inhalt, muster) => {
    const r = await lauf(`br-${path.basename(datei)}`, { zusatz: { [datei]: inhalt } });
    expect(r.code).toBe(1);
    expect(r.aus).toContain("ABBILD FEHLGESCHLAGEN");
    expect(fehlerzeilen(r.aus).join("\n")).toMatch(new RegExp(`${datei.replace(/^dist/, "").replace(/\./g, "\\.")}.*(${muster})`));
    expect(fehlerzeilen(r.aus).filter((z) => !z.includes("Brotli-Zwillinge"))).toEqual([]);
  }, 300_000);

  /* Auflage 1: Ein Modul, das beim Import process.exit(0) ruft, beendet abbild.mjs mit Exit 0, aber ohne „ABBILD OK“.
     tor.sh prüft deshalb die Schlusszeile (edeploy1-freigabetor.test.js: Attrappe ohne Schlusszeile ⇒ 5). */
  it("Modul mit process.exit(0) beim Import: Exit 0, aber keine Schlusszeile „ABBILD OK“ (darum prüft tor.sh die Schlusszeile)", async () => {
    const r = await lauf("exit0", { zusatz: { "server/lib/zzz-exit0.mjs": "process.exit(0);\n" } });
    expect(r.code).toBe(0);
    expect(r.aus.trim().split("\n").at(-1)).not.toBe("ABBILD OK");
    expect(r.aus).not.toContain("ABBILD OK");
  }, 300_000);
});

/* Auflage 3: Bei einem Fehlschlag keine Wegwerf-Zugangscodes, Token oder Schlüssel im Lauflog. Eine Attrappe antwortet auf alles mit
   200 und Geheimnissen; die Proben „darf keinen Zugangscode liefern“ schlagen fehl und zeigen dabei die Antwort. */
describe.skipIf(!LINUX)("tor/pruefung/abbild.mjs: Geheimnisse werden maskiert", () => {
  const GEHEIMNISSE = ["TokenWertGeheim0123456789abcdef", "CODE-GEHEIM-1234-ABCD", "verwalter-schluessel-wegwerf-4711", "zugang-xyz-98765-geheim"];
  it("Ausgabe enthält bei fehlschlagenden Proben keinen Zugangscode, kein Token, keinen Verwalterschlüssel", async () => {
    const wurzel = mkdtempSync(path.join(tmpdir(), "tor-abbild-mask-"));
    const abbild = path.join(wurzel, "app");
    mkdirSync(abbild, { recursive: true });
    abbildBauen(abbild);
    const antwort = JSON.stringify({ ok: true, token: GEHEIMNISSE[0], zugangscode: GEHEIMNISSE[1], code: GEHEIMNISSE[3], fehler: `Schlüssel ${GEHEIMNISSE[2]}`, zugaenge: [{ code: GEHEIMNISSE[3] }] });
    const srv = httpServer((q, a) => { q.resume(); a.writeHead(200, { "content-type": "application/json" }); a.end(antwort); });
    await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
    const basis = `http://127.0.0.1:${srv.address().port}`;
    try {
      const env = { HOME: wurzel, CENTRIC_ADMIN: GEHEIMNISSE[2], CENTRIC_PFEFFER: "p".repeat(40), CENTRIC_ZUSTAND: wurzel };
      const r = await abbildPruefen(abbild, basis, env);
      expect(r.code).toBe(1);
      expect(fehlerzeilen(r.aus).length).toBeGreaterThan(5);
      for (const g of GEHEIMNISSE) expect(r.aus, g).not.toContain(g);
      expect(r.aus).toContain("***");
    } finally { srv.close(); rmSync(wurzel, { recursive: true, force: true }); }
  }, 300_000);
});

/* Fehlerkennungen der Server-Antworten ("code":"keine-berechtigung") bleiben lesbar, Geheimnisse nicht. */
describe.skipIf(!LINUX)("tor/pruefung/abbild.mjs: Fehlerkennungen bleiben lesbar", () => {
  it("\"code\":\"keine-berechtigung\" steht in der Ausgabe, ein Code mit Ziffern und der bekannte Schlüssel nicht", async () => {
    const wurzel = mkdtempSync(path.join(tmpdir(), "tor-abbild-kennung-"));
    const abbild = path.join(wurzel, "app");
    mkdirSync(abbild, { recursive: true });
    abbildBauen(abbild);
    const schluessel = "verwalter-schluessel-wegwerf-4712";
    const antwort = JSON.stringify({ fehler: "Nicht erlaubt.", code: "keine-berechtigung", ids: [{ code: "PRUEFUNG_FEHLGESCHLAGEN" }, { code: "ab12-cd34-ef56" }, { leitungscode: "ABCD-EFGH-JKLM" }, { code: "QRTU-VWXY-ACDE" }], hinweis: schluessel });
    const srv = httpServer((q, a) => { q.resume(); a.writeHead(403, { "content-type": "application/json" }); a.end(antwort); });
    await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
    try {
      const env = { HOME: wurzel, CENTRIC_ADMIN: schluessel, CENTRIC_PFEFFER: "p".repeat(40), CENTRIC_ZUSTAND: wurzel };
      const r = await abbildPruefen(abbild, `http://127.0.0.1:${srv.address().port}`, env);
      expect(r.aus).toContain('"code":"keine-berechtigung"');
      expect(r.aus).toContain('"code":"PRUEFUNG_FEHLGESCHLAGEN"');
      expect(r.aus).not.toContain("ab12-cd34-ef56");
      expect(r.aus).not.toContain("ABCD-EFGH-JKLM");
      expect(r.aus).not.toContain("QRTU-VWXY-ACDE");
      expect(r.aus).not.toContain(schluessel);
    } finally { srv.close(); rmSync(wurzel, { recursive: true, force: true }); }
  }, 300_000);
});

/* Delta-Review T1: Die Maskierung darf nur das Feld exakt "code" mit einer echten Fehlerkennung lesbar lassen. Zugangscodes im Format
   XXXX-XXXX-XXXX haben zu 7 % keine Ziffer; Felder wie leitungscode oder ersteinrichtungscode sind immer Geheimnisse.
   Die Maskierung wird aus abbild.mjs herausgeschnitten und einzeln ausgeführt (die Datei ist ein Skript mit Nebenwirkungen). */
describe("tor/pruefung/abbild.mjs: Maskierung (Einheit, 200 000 Zugangscodes)", () => {
  const quelltext = readFileSync(path.join(process.cwd(), "tor/pruefung/abbild.mjs"), "utf8");
  const von = quelltext.indexOf("const GEHEIM = ");
  const bis = quelltext.indexOf("{ const ausgabe = console.log");
  const maske = () => new Function("ADMIN", `${quelltext.slice(von, bis)}\nreturn { maskiere, merke, lerne, GEHEIM };`)("");
  const ALPHABET = "ACDEFGHJKLMNPQRTUVWXY34679";   // Zugangscodes der Einladungen (server/lib/einladungen.mjs)
  /** Feste Saat (mulberry32), damit der Lauf wiederholbar ist. */
  const zufall = (saat) => () => { saat = (saat + 0x6D2B79F5) | 0; let t = Math.imul(saat ^ (saat >>> 15), 1 | saat); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  it("200 000 Zugangscodes XXXX-XXXX-XXXX (feste Saat): in keinem Feld Klartext, auch nicht ohne Ziffer, auch nicht im Feld „code“", () => {
    const { maskiere } = maske();
    const z = zufall(20261215);
    let ohneZiffer = 0, klartext = 0;
    for (let n = 0; n < 200_000; n++) {
      const code = [0, 1, 2].map(() => Array.from({ length: 4 }, () => ALPHABET[Math.floor(z() * ALPHABET.length)]).join("")).join("-");
      if (!/[0-9]/.test(code)) ohneZiffer++;
      const aus = maskiere(JSON.stringify({ code, zugangscode: code, leitungscode: code, ersteinrichtungscode: code, zugaenge: [{ code }] }));
      if (aus.includes(code)) klartext++;
    }
    expect(ohneZiffer).toBeGreaterThan(10_000);   // die Sonde enthält die kritische Klasse tatsächlich (rund 7 bis 8 %)
    expect(klartext).toBe(0);
  }, 120_000);

  it("Felder, deren Name „code“ enthält, werden immer maskiert; nur das Feld exakt „code“ mit echter Fehlerkennung bleibt lesbar", () => {
    const { maskiere } = maske();
    for (const feld of ["leitungscode", "ersteinrichtungscode", "zugangscode", "wiederherstellungscode", "Code"]) {
      for (const wert of ["keine-berechtigung", "PRUEFUNG_FEHLGESCHLAGEN", "abc"]) {
        expect(maskiere(JSON.stringify({ [feld]: wert })), `${feld}=${wert}`).toBe(`{"${feld}":"***"}`);
      }
    }
    for (const kennung of ["keine-berechtigung", "auswahl-ungueltig", "vorschau", "PRUEFUNG_FEHLGESCHLAGEN", "KI_LIMIT", "UEBERSCHNEIDUNG"]) {
      expect(maskiere(JSON.stringify({ code: kennung }))).toBe(`{"code":"${kennung}"}`);
    }
    for (const nein of ["ABCD-EFGH-JKLM", "ABCD-EFGH-JKL2", "abcd_efgh", "Keine-Berechtigung", "KEINE-BERECHTIGUNG", "ab12", "", "A_"]) {
      expect(maskiere(JSON.stringify({ code: nein })), nein).toBe('{"code":"***"}');
    }
  });

  it("Geheimnisse aus Antworten werden unabhängig vom Feldnamen im Text ersetzt, sobald sie gelernt sind (Felder mit „code“, „token“ im Namen)", () => {
    const { maskiere, merke } = maske();
    merke("QWERTZUI-1234");
    expect(maskiere("Fehler bei QWERTZUI-1234 aufgetreten")).toBe("Fehler bei *** aufgetreten");
  });

  it("lerne: Werte aus Geheimfeldern (auch tief verschachtelt, auch leitungscode) werden gemerkt, eine Fehlerkennung im Feld „code“ nicht", () => {
    const { maskiere, lerne, GEHEIM } = maske();
    lerne({ code: "keine-berechtigung", ok: false, innen: { liste: [{ leitungscode: "ABCD-EFGH-JKLM" }, { code: "WXYZ-WXYZ-ABCD" }] } });
    expect(GEHEIM.has("keine-berechtigung")).toBe(false);
    expect(maskiere("Text ABCD-EFGH-JKLM und WXYZ-WXYZ-ABCD und keine-berechtigung")).toBe("Text *** und *** und keine-berechtigung");
  });
});

/* Auflage 5: Die Urlaubsprobe wählt den Halbtag auf einem beliebigen Werktag. Landesfeiertage (ohne Land im Probebetrieb) und
   Feiertage dürfen keinen Fehlalarm geben: Mit eingetragenem Dienst gilt „Arbeit“, am Samstag ohne Dienst „frei“. */
describe("Urlaubsprobe: Halbtag an jedem Werktag, auch an (Landes-)Feiertagen", () => {
  it("alle Werktage 2027 und 2028 ohne Land: Halbtag 200; Samstage ohne Dienst: 422", async () => {
    const { urlaubskontoAktion } = await import(path.join(REPO, "server/lib/urlaubskonto.mjs"));
    const F = await import(path.join(REPO, "src/lib/fachlogik.js"));
    const person = (id, rolle) => ({ id, vorname: "Probe", nachname: id, rolle, bereich: "e1", status: "aktiv", eintritt: "2020-01-01",
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], urlaubsanspruch: 30, urlaubsuebertrag: 0 });
    const wer = { personId: "l", name: "x", rolle: "leitung" };
    const wt = (d) => new Date(`${d}T12:00:00Z`).getUTCDay();
    const schlecht = [];
    let werktage = 0, samstage = 0;
    for (const jahr of [2027, 2028]) {
      for (let t = Date.parse(`${jahr}-01-01T12:00:00Z`); t < Date.parse(`${jahr + 1}-01-01T12:00:00Z`); t += 86400000) {
        const d = new Date(t).toISOString().slice(0, 10);
        if (wt(d) === 0) continue;
        const heute = `${jahr}-03-01`;
        let m = { id: "m", name: "x", status: "aktiv", einstellungen: {}, einheitLabel: "B", einheiten: [{ id: "e1", name: "B1" }],
          dienstarten: [{ id: "F", name: "F", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
          personen: [person("l", "leitung"), { ...person("m1", "mitarbeiter"), arbeitszeitverteilung: [{ ab: "2020-01-01", tage: [0, 1, 2, 3, 4] }] }],
          abweichungen: wt(d) === 6 ? {} : { [`m1|${d}`]: "F" }, einstempeln: {}, erfassung: {}, anfragen: [], nachrichten: [], protokoll: [], abwesenheiten: [] };
        const umg = { jetzt: new Date(`${heute}T10:00:00Z`), heute, fristen: F.urlaubsfristen, arbeitstag: F.halbtagLage };
        const los = (rumpf) => { const r = urlaubskontoAktion(m, rumpf, wer, () => true, umg); if (r.mandant) m = r.mandant; return r; };
        los({ aktion: "einstellung", einstellung: { ab: jahr - 1, halbeTage: { grundlage: "Probe" } } });
        los({ aktion: "ereignis", personId: "m1", ereignis: { typ: "aufteilung", jahr, tage: { mindest: 20, vertrag: 10 } } });
        const h = los({ aktion: "ereignis", personId: "m1", ereignis: { typ: "halbtag", datum: d } });
        if (wt(d) === 6) { samstage++; if (h.mandant) schlecht.push(`${d} Samstag angenommen`); } else { werktage++; if (!h.mandant) schlecht.push(`${d}: ${h.grund}`); }
      }
    }
    expect(schlecht).toEqual([]);
    expect(werktage).toBeGreaterThan(500);
    expect(samstage).toBeGreaterThan(100);
  }, 120_000);
});
