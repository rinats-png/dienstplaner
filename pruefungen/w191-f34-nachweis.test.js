/* ==========================================================================
   W191 = F34 (Betreiberentscheidung 2026-12-05 11:00): verdeckter Nachweisweg für die Modulprüfung.

   Bisher brauchte die Modulprüfung gegen die Auslieferung einen Nachweis des Verwalterfaktors als Umgebungsvariable
   (CENTRIC_ZWEIFAKTOR_NACHWEIS), den der Betreiber nur mit einem Aufruf samt Verwalterschlüssel holen konnte, und zum
   Aufräumen Betreibercode und TOTP-Code als Umgebungsvariablen. Jetzt:
   - werkzeug/verdeckte-eingabe.mjs: Eingabe am Terminal ohne Echo (Rohmodus), sonst Zeilen von stdin; Ergebnis als
     Puffer, die der Aufrufer nach Gebrauch überschreibt.
   - modulpruefung.mjs --schluessel-stdin fragt Verwalterschlüssel UND den aktuellen Code des Verwalterfaktors verdeckt ab
     und schickt den Code mit dem einen Aufruf von /einrichten — kein Nachweis, kein zweiter Aufruf.
   - --aufraeumen --zugang-stdin: Betreibercode und TOTP-Code verdeckt.
   - Gegen eine fremde Basis gelten diese Werte nur verdeckt (Umgebungsvariablen → Abbruch 2).
   - Am Ende sperrt der Lauf den Betreiberzugang der Prüfung und die Zugänge in dessen Raum: keine dauerhaft gültigen
     privilegierten Zugangsdaten bleiben zurück.
   Nur lokal und synthetisch (Stub bzw. frischer node server.mjs mit Wegwerf-Ablage); nie gegen die Produktion.
   zeit-ok: echter Serverprozess über HTTP; TOTP aus der echten Uhr wie beim Betreiber.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { spawn } from "node:child_process";
import { createServer as httpServer } from "node:http";
import { createServer } from "node:net";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { verdecktLesen, ueberschreiben } from "../werkzeug/verdeckte-eingabe.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");

/* ------------------------- verdeckte Eingabe (rein) ------------------------- */

/** Ein Terminal zum Schein: zeichnet Rohmodus und alles Geschriebene auf. */
function scheinTerminal() {
  const ein = new EventEmitter();
  Object.assign(ein, { isTTY: true, roh: [], setRawMode(x) { this.roh.push(x); }, resume() {}, pause() {} });
  const geschrieben = [];
  const aus = { write: (s) => { geschrieben.push(String(s)); return true; } };
  return { ein, aus, geschrieben };
}

describe("W191 verdeckte Eingabe", () => {
  it("Terminal: ohne Echo (Rohmodus an und wieder aus), Rücktaste, zwei Abfragen; Aufforderungen nur auf der Ausgabe", async () => {
    const t = scheinTerminal();
    const p = verdecktLesen(["Erstes", "Zweites"], { ein: t.ein, aus: t.aus });
    t.ein.emit("data", Buffer.from("geh\u007fheim-1\r"));
    await new Promise((r) => setTimeout(r, 0));
    t.ein.emit("data", Buffer.from("123 456\n"));
    const [a, b] = await p;
    expect(a.toString()).toBe("geheim-1");
    expect(b.toString()).toBe("123 456");
    expect(t.ein.roh).toEqual([true, false, true, false]);
    const alles = t.geschrieben.join("");
    expect(alles).toContain("Erstes");
    expect(alles).toContain("Zweites");
    for (const x of ["geheim", "123", "456"]) expect(alles).not.toContain(x);
  });
  it("Terminal: Strg-C bricht ab (Code 130), Rohmodus wieder aus, nichts geliefert", async () => {
    const t = scheinTerminal();
    const p = verdecktLesen(["Eins"], { ein: t.ein, aus: t.aus });
    t.ein.emit("data", Buffer.from("abc\u0003"));
    await expect(p).rejects.toMatchObject({ code: 130 });
    expect(t.ein.roh).toEqual([true, false]);
  });
  it("ohne Terminal: Zeilen von stdin (Pipe, Dateideskriptor); fehlende Zeilen leer", async () => {
    const [a, b, c] = await verdecktLesen(["a", "b", "c"], { ein: Readable.from([Buffer.from("schl\r\n"), Buffer.from("654321\n")]), aus: { write: () => true } });
    expect([a.toString(), b.toString(), c.toString()]).toEqual(["schl", "654321", ""]);
  });
  it("ueberschreiben füllt die Puffer mit Nullen", () => {
    const a = Buffer.from("geheim"), b = Buffer.from("123456");
    ueberschreiben(a, b, null);
    expect([...a, ...b].every((x) => x === 0)).toBe(true);
  });
});

/* ---------------------- Werkzeug gegen einen Stub (lokal) ------------------- */

const SCHLUESSEL = "w191-verwalter-synthetisch-7c2e19a4";
const CODE = "482913";

function lauf(args, { env = {}, stdin = null } = {}) {
  return new Promise((ok) => {
    const k = spawn(process.execPath, ["werkzeug/modulpruefung.mjs", ...args], { cwd: WURZEL,
      env: { PATH: process.env.PATH, HOME: tmpdir(), ...env } });
    let aus = "";
    k.stdout.on("data", (d) => { aus += d; });
    k.stderr.on("data", (d) => { aus += d; });
    if (stdin !== null) k.stdin.end(stdin); else k.stdin.end();
    k.on("exit", (code) => ok({ code, aus, argv: k.spawnargs }));
  });
}

describe("W191 Werkzeug: verdeckter Schlüssel und Faktorcode (Stub)", () => {
  let stub, stubBasis;
  const empfangen = [];
  beforeAll(async () => {
    stub = httpServer((req, res) => {
      let rumpf = "";
      req.on("data", (d) => { rumpf += d; });
      req.on("end", () => {
        let j = null; try { j = JSON.parse(rumpf); } catch { /* leer */ }
        empfangen.push({ pfad: req.url, rumpf: j, kopf: req.headers });
        if (req.url === "/gesund") { res.writeHead(200, { "content-type": "application/json" }); res.end('{"status":"ok"}'); return; }
        res.writeHead(403, { "content-type": "application/json" });
        res.end(JSON.stringify({ fehler: `abgelehnt ${SCHLUESSEL} ${CODE}` }));   // Echo: darf nicht in die Ausgabe
      });
    });
    await new Promise((ok) => stub.listen(0, "127.0.0.1", ok));
    stubBasis = `http://127.0.0.1:${stub.address().port}`;
  });
  afterAll(async () => { await new Promise((ok) => stub.close(ok)); });

  it("Schlüssel und Faktorcode gehen in genau einem Aufruf von /einrichten hinaus; kein Nachweis-Umweg, nichts in Argumenten oder Ausgabe", async () => {
    const vorher = empfangen.length;
    const r = await lauf(["--basis", stubBasis, "--schluessel-stdin"], { stdin: `${SCHLUESSEL}\n${CODE}\n` });
    const neu = empfangen.slice(vorher).filter((e) => e.pfad.startsWith("/einrichten"));
    expect(neu.map((e) => e.pfad)).toEqual(["/einrichten"]);
    expect(neu[0].rumpf).toMatchObject({ verwaltung: SCHLUESSEL, zweifaktor: CODE });
    expect(neu[0].kopf["x-centric-zweifaktor-nachweis"]).toBeUndefined();
    expect(r.argv.join(" ")).not.toContain(SCHLUESSEL);
    expect(r.argv.join(" ")).not.toContain(CODE);
    expect(r.aus).not.toContain(SCHLUESSEL);
    expect(r.aus).not.toContain(CODE);
    expect(r.code).toBe(1);
  }, 30000);

  it("Aufräumen mit --zugang-stdin: Betreibercode und TOTP-Code kommen verdeckt bei der Anmeldung an", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "centric-w191z-"));
    const z = path.join(dir, "z.json");
    await writeFile(z, JSON.stringify({ basis: stubBasis, raeume: [] }));
    const BC = "W191-ZUGA-NGCO";
    const vorher = empfangen.length;
    const r = await lauf(["--basis", stubBasis, "--aufraeumen", z, "--zugang-stdin"], { stdin: `${BC}\n${CODE}\n` });
    const an = empfangen.slice(vorher).find((e) => e.pfad === "/api/anmelden");
    expect(an && an.rumpf).toMatchObject({ zugangscode: BC, zweifaktor: CODE });
    expect(r.aus).not.toContain(BC);
    expect(r.aus).not.toContain(CODE);
    await rm(dir, { recursive: true, force: true });
  }, 30000);

  it("fremde Basis: Nachweis, Betreibercode oder TOTP als Umgebungsvariable → Abbruch 2, Werte nie wiederholt", async () => {
    const fremd = { MODULPRUEFUNG_BESTAETIGT: "staging.example.invalid" };
    const n = await lauf(["--basis", "https://staging.example.invalid", "--schluessel-stdin"],
      { env: { ...fremd, CENTRIC_ZWEIFAKTOR_NACHWEIS: "nachweis-synthetisch-0001" }, stdin: `${SCHLUESSEL}\n${CODE}\n` });
    expect(n.code).toBe(2);
    expect(n.aus).toMatch(/verdeckt/);
    expect(n.aus).not.toContain("nachweis-synthetisch-0001");
    const a = await lauf(["--basis", "https://staging.example.invalid", "--aufraeumen", "/nicht/da.json"],
      { env: { ...fremd, MODULPRUEFUNG_BETREIBERCODE: "W191-FREM-DCOD", MODULPRUEFUNG_ZWEIFAKTOR: CODE } });
    expect(a.code).toBe(2);
    expect(a.aus).toMatch(/--zugang-stdin/);
    expect(a.aus).not.toContain("W191-FREM-DCOD");
    expect(a.aus).not.toContain(CODE);
  }, 30000);

  it("fremde Basis: ohne Faktorcode in der verdeckten Eingabe kein Aufruf, Abbruch 2", async () => {
    const r = await lauf(["--basis", "https://staging.example.invalid", "--schluessel-stdin"],
      { env: { MODULPRUEFUNG_BESTAETIGT: "staging.example.invalid" }, stdin: `${SCHLUESSEL}\n` });
    expect(r.code).toBe(2);
    expect(r.aus).toMatch(/Code des Verwalterfaktors/);
    expect(r.aus).not.toContain(SCHLUESSEL);
  }, 30000);
});

/* ----------- echter Server (production, Verwalterfaktor aktiv, lokal) ----------- */

const ADMIN = "w191-verwaltung-nur-pruefung-0123456789";
const PFEFFER = "w191-pfeffer-nur-pruefung-0123456789";

describe("W191 ganzer Lauf wie beim Betreiber: Verwalterfaktor aktiv, Werte nur verdeckt", () => {
  let daten, statik, server, basis, log = "", geheimnis;
  const freierPort = () => new Promise((ok) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
  beforeAll(async () => {
    daten = await mkdtemp(path.join(tmpdir(), "centric-w191-daten-"));
    statik = await mkdtemp(path.join(tmpdir(), "centric-w191-statik-"));
    await writeFile(path.join(statik, "index.html"), "<!doctype html><title>CENTRIC Prüfung</title>");
    const port = await freierPort();
    basis = `http://127.0.0.1:${port}`;
    server = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, stdio: ["ignore", "pipe", "pipe"],
      env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(port), CENTRIC_STATIK: statik, CENTRIC_DATEN: daten,
        CENTRIC_ABLAGE: "dateien", CENTRIC_ADMIN: ADMIN, CENTRIC_PFEFFER: PFEFFER, NODE_ENV: "production" } });
    server.stdout.on("data", (d) => { log += d; });
    server.stderr.on("data", (d) => { log += d; });
    for (let i = 0; i < 100; i++) {
      try { if ((await fetch(`${basis}/gesund`)).status === 200) break; } catch { /* startet */ }
      await new Promise((r) => setTimeout(r, 200));
    }
    /* Der Verwalterfaktor ist eingerichtet, wie in der Auslieferung (über die öffentliche API). */
    const { hotp, base32Dekodieren, schrittZu } = await import("../server/lib/zweifaktor.mjs");
    const z = (rumpf) => fetch(`${basis}/einrichten/zweifaktor`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ verwaltung: ADMIN, ...rumpf }) });
    const b = await (await z({ aktion: "beginnen" })).json();
    geheimnis = b.geheimnis;
    const f = await z({ aktion: "bestaetigen", zweifaktor: hotp(base32Dekodieren(geheimnis), schrittZu(Date.now())) });
    if (f.status !== 200) throw new Error(`Verwalterfaktor nicht eingerichtet: ${f.status}\n${log}`);
  }, 60000);
  afterAll(async () => {
    if (server && server.exitCode === null) { server.kill("SIGTERM"); await new Promise((r) => setTimeout(r, 300)); }
    for (const d of [daten, `${daten}-zustand`, statik]) if (d) await rm(d, { recursive: true, force: true });
  });

  let ergebnis, zustandsdatei, code;
  it("Lauf mit Schlüssel und Faktorcode nur über stdin (ohne Datenordner und Pfeffer in der Umgebung des Werkzeugs): 0 fehlgeschlagen", async () => {
    const { hotp, base32Dekodieren, schrittZu } = await import("../server/lib/zweifaktor.mjs");
    code = hotp(base32Dekodieren(geheimnis), schrittZu(Date.now()) + 1);   // der Bestätigungsschritt ist verbraucht
    zustandsdatei = path.join(daten, "..", `w191-zustand-${process.pid}.json`);
    ergebnis = await lauf(["--basis", basis, "--schluessel-stdin", "--zustand", zustandsdatei], { stdin: `${ADMIN}\n${code}\n` });
    const zeile = ergebnis.aus.split("\n").find((z) => z.startsWith("ERGEBNIS "));
    expect(zeile, ergebnis.aus.slice(-4000)).toBeTruthy();
    expect(JSON.parse(zeile.slice("ERGEBNIS ".length)), ergebnis.aus.slice(-4000))
      .toEqual({ bestanden: 12 * 9 - 2, fehlgeschlagen: 0, uebersprungen: 2, vorbereitungFehlgeschlagen: 0 });
    expect(ergebnis.code).toBe(0);
  }, 600000);

  it("weder Schlüssel noch Code in Argumenten, Ausgabe oder Zustandsdatei", async () => {
    for (const g of [ADMIN, code]) {
      expect(ergebnis.argv.join(" ")).not.toContain(g);
      expect(ergebnis.aus).not.toContain(g);
      expect(await readFile(zustandsdatei, "utf8")).not.toContain(g);
    }
  });

  it("keine dauerhaft gültigen privilegierten Zugangsdaten: Betreiberzugang der Prüfung und alle Zugänge seines Raums gesperrt", async () => {
    const z = JSON.parse(await readFile(zustandsdatei, "utf8"));
    process.env.CENTRIC_DATEN = daten; process.env.CENTRIC_ABLAGE = "dateien"; process.env.CENTRIC_PFEFFER = PFEFFER;
    const { getStore } = await import("../server/lib/ablage.mjs");
    const { alleKonten } = await import("../server/lib/konten.mjs");
    const konten = Object.values(await alleKonten(getStore({ name: "centric", consistency: "strong" }))).filter(Boolean);
    const imRaum = konten.filter((k) => k.bestand === z.eigenerRaum);
    expect(imRaum.filter((k) => k.rolle === "betreiber")).toHaveLength(1);
    expect(imRaum.length).toBeGreaterThanOrEqual(4);                      // Betreiber + Leitung, Planung, Beschäftigte
    for (const k of imRaum) expect(k.gesperrt, `${k.rolle}`).toBeTruthy();
    expect(ergebnis.aus).toMatch(/Betreiberzugang der Prüfung gesperrt/);
  });
});

/* --------------------------- Ablaufdokument (MP) ---------------------------- */

describe("W191 Ablaufdokument", () => {
  const mp = readFileSync(path.join(WURZEL, "docs", "acc45", "MODULPRUEFUNG-ABLAUF.md"), "utf8");
  it("keine Geheimnisse mehr als Umgebungsvariable: kein export des Nachweises, des Betreibercodes oder des TOTP-Codes", () => {
    expect(mp).not.toMatch(/export CENTRIC_ZWEIFAKTOR_NACHWEIS/);
    expect(mp).not.toMatch(/export MODULPRUEFUNG_BETREIBERCODE/);
    expect(mp).not.toMatch(/MODULPRUEFUNG_ZWEIFAKTOR=/);
    expect(mp).toMatch(/--zugang-stdin/);
    expect(mp).toMatch(/F34/);
  });
  it("nennt die verbleibende Mitwirkung des Betreibers und dass der Lauf seinen Betreiberzugang sperrt", () => {
    expect(mp).toMatch(/Mitwirkung des Betreibers/);
    expect(mp).toMatch(/gesperrt/);
  });
});

