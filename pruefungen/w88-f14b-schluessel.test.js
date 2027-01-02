/* W88 F14b (Entscheidung 04.12.2026 19:00): Der Verwalterschlüssel kommt zur Modulprüfung nur verdeckt über stdin
   (bzw. TTY ohne Echo) ins Werkzeug — nie als Argument, nie als Umgebungsvariable gegen eine fremde Basis, nie in die Ausgabe.
   Gegenstelle ist ein kleiner HTTP-Stub (127.0.0.1), der nur festhält, was bei /einrichten ankommt. Synthetisch. */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const WURZEL = path.resolve(import.meta.dirname, "..");
const SCHLUESSEL = "w88-verwalter-synthetisch-5d1e8b20c4";
let server, basis, tmp;
const empfangen = [];

beforeAll(async () => {
  tmp = mkdtempSync(path.join(tmpdir(), "centric-w88b-"));
  server = createServer((req, res) => {
    let rumpf = "";
    req.on("data", (d) => { rumpf += d; });
    req.on("end", () => {
      if (req.url === "/gesund") { res.writeHead(200, { "content-type": "application/json" }); res.end('{"status":"ok"}'); return; }
      if (req.url === "/einrichten") {
        try { empfangen.push(JSON.parse(rumpf)); } catch { empfangen.push(null); }
        /* Antwort mit dem Echo des Schlüssels: auch dann darf er nicht in die Ausgabe. */
        res.writeHead(403, { "content-type": "application/json" });
        res.end(JSON.stringify({ fehler: `abgelehnt ${SCHLUESSEL}` }));
        return;
      }
      res.writeHead(404); res.end("{}");
    });
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  basis = `http://127.0.0.1:${server.address().port}`;
});
afterAll(async () => {
  await new Promise((ok) => server.close(ok));
  rmSync(tmp, { recursive: true, force: true });
});

function lauf(args, { env = {}, stdin = null } = {}) {
  return new Promise((ok) => {
    const k = spawn(process.execPath, ["werkzeug/modulpruefung.mjs", ...args], { cwd: WURZEL,
      env: { PATH: process.env.PATH, HOME: tmp, ...env } });
    let aus = "";
    k.stdout.on("data", (d) => { aus += d; });
    k.stderr.on("data", (d) => { aus += d; });
    if (stdin !== null) k.stdin.end(stdin); else k.stdin.end();
    k.on("exit", (code) => ok({ code, aus, argv: k.spawnargs }));
  });
}

describe("F14b Verwalterschlüssel über stdin", () => {
  it("kommt über stdin beim Server an; weder im Argument-Array noch in der Ausgabe", async () => {
    const vorher = empfangen.length;
    const r = await lauf(["--basis", basis, "--schluessel-stdin", "--zustand", path.join(tmp, "z1.json")], { stdin: `${SCHLUESSEL}\n` });
    expect(empfangen.length).toBe(vorher + 1);
    expect(empfangen.at(-1).verwaltung).toBe(SCHLUESSEL);
    expect(r.argv.join(" ")).not.toContain(SCHLUESSEL);
    expect(r.aus).not.toContain(SCHLUESSEL);
    expect(r.code).toBe(1);
    expect(r.aus).toMatch(/Ohne Betreiberzugang keine Prüfung/);
  }, 30000);

  it("Zustandsdatei enthält den Schlüssel nicht", async () => {
    const z = path.join(tmp, "z2.json");
    await lauf(["--basis", basis, "--schluessel-stdin", "--zustand", z], { stdin: SCHLUESSEL });
    let inhalt = "";
    try { inhalt = readFileSync(z, "utf8"); } catch { /* nicht angelegt */ }
    expect(inhalt).not.toContain(SCHLUESSEL);
  }, 30000);

  it("leere Eingabe → Abbruch 2, kein Aufruf von /einrichten", async () => {
    const vorher = empfangen.length;
    const r = await lauf(["--basis", basis, "--schluessel-stdin"], { stdin: "\n" });
    expect(r.code).toBe(2);
    expect(r.aus).toMatch(/Verwalterschlüssel leer/);
    expect(empfangen.length).toBe(vorher);
  }, 30000);

  it("stdin und CENTRIC_ADMIN zugleich → Abbruch 2 (eindeutiger Weg)", async () => {
    const r = await lauf(["--basis", basis, "--schluessel-stdin"], { stdin: SCHLUESSEL, env: { CENTRIC_ADMIN: "anderer-synthetischer-wert" } });
    expect(r.code).toBe(2);
    expect(r.aus).not.toContain(SCHLUESSEL);
    expect(r.aus).not.toContain("anderer-synthetischer-wert");
  }, 30000);

  it("fremde Basis: CENTRIC_ADMIN als Umgebungsvariable wird abgelehnt, nur --schluessel-stdin", async () => {
    const r = await lauf(["--basis", "https://staging.example.invalid"],
      { env: { CENTRIC_ADMIN: SCHLUESSEL, MODULPRUEFUNG_BESTAETIGT: "staging.example.invalid" } });
    expect(r.code).toBe(2);
    expect(r.aus).toMatch(/--schluessel-stdin/);
    expect(r.aus).not.toContain(SCHLUESSEL);
  }, 30000);

  it("der Schlüssel wird nie als Wert eines Arguments angenommen", async () => {
    const r = await lauf(["--basis", basis, "--schluessel", SCHLUESSEL]);
    expect(r.code).toBe(2);
    expect(r.aus).not.toContain(SCHLUESSEL);
    /* versehentlich als freies Argument: abgelehnt, ohne den Wert zu wiederholen */
    const frei = await lauf(["--basis", basis, SCHLUESSEL]);
    expect(frei.code).toBe(2);
    expect(frei.aus).not.toContain(SCHLUESSEL);
  }, 30000);
});

describe("F14b Werkzeug und Ablauf", () => {
  const werkzeug = readFileSync(path.join(WURZEL, "werkzeug", "modulpruefung.mjs"), "utf8");
  const mp = readFileSync(path.join(WURZEL, "docs", "acc45", "MODULPRUEFUNG-ABLAUF.md"), "utf8");

  /* W191 (F34): Die verdeckte Eingabe steht seitdem in werkzeug/verdeckte-eingabe.mjs (auch für den Faktorcode und das
     Aufräumen); modulpruefung.mjs bindet sie ein. Das Verhalten am Terminal (kein Echo, Rohmodus an/aus, Aufforderung nur
     auf der Ausgabe) prüft pruefungen/w191-f34-nachweis.test.js an einem Schein-Terminal. */
  it("TTY: Eingabe ohne Echo (Rohmodus), Aufforderung auf stderr", () => {
    const verdeckt = readFileSync(path.join(WURZEL, "werkzeug", "verdeckte-eingabe.mjs"), "utf8");
    expect(werkzeug).toMatch(/import \{ verdecktLesen, ueberschreiben \} from "\.\/verdeckte-eingabe\.mjs";/);
    expect(verdeckt).toMatch(/setRawMode\(true\)/);
    expect(verdeckt).toMatch(/setRawMode\(false\)/);
    expect(verdeckt).toMatch(/aus = process\.stderr/);
  });

  it("die synthetischen Sperren bleiben (Marke, Bestätigung des Hosts)", () => {
    expect(werkzeug).toMatch(/const MARKE = "ZZ-MODULPRUEFUNG"/);
    expect(werkzeug).toMatch(/MODULPRUEFUNG_BESTAETIGT !== HOST/);
  });

  it("MP beschreibt den verdeckten Weg statt export CENTRIC_ADMIN", () => {
    expect(mp).toMatch(/--schluessel-stdin/);
    expect(mp).not.toMatch(/export CENTRIC_ADMIN/);
    expect(mp).toMatch(/F14b/);
  });
});
