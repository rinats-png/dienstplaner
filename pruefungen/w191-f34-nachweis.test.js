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

  it("Aufräumen mit --zugang-stdin: leere TOTP-Zeile → Abbruch 2, keine Anmeldung (kein neuer Faktor)", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "centric-w191t-"));
    const z = path.join(dir, "z.json");
    await writeFile(z, JSON.stringify({ basis: stubBasis, raeume: [] }));
    const vorher = empfangen.length;
    const r = await lauf(["--basis", stubBasis, "--aufraeumen", z, "--zugang-stdin"], { stdin: "W191-LEER-ZEIL\n\n" });
    expect(r.code).toBe(2);
    expect(r.aus).toMatch(/TOTP-Code fehlt/);
    expect(empfangen.slice(vorher).filter((e) => e.pfad === "/api/anmelden")).toHaveLength(0);
    expect(r.aus).not.toContain("W191-LEER-ZEIL");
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
  let daten, statik, server, basis, log = "", geheimnis, bestaetigSchritt;
  const freierPort = () => new Promise((ok) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
  beforeAll(async () => {
    daten = await mkdtemp(path.join(tmpdir(), "centric-w191-daten-"));
    statik = await mkdtemp(path.join(tmpdir(), "centric-w191-statik-"));
    await writeFile(path.join(statik, "index.html"), "<!doctype html><title>CENTRIC Prüfung</title>");
    const port = await freierPort();
    basis = `http://127.0.0.1:${port}`;
    server = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, stdio: ["ignore", "pipe", "pipe"],
      env: { PATH: process.env.PATH, HOME: process.env.HOME, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(port), CENTRIC_STATIK: statik, CENTRIC_DATEN: daten,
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
    bestaetigSchritt = schrittZu(Date.now()); // zeit-ok: Live-TOTP gegen Serveruhr, gemeinsamer Startschritt
    const f = await z({ aktion: "bestaetigen", zweifaktor: hotp(base32Dekodieren(geheimnis), bestaetigSchritt) });
    if (f.status !== 200) throw new Error(`Verwalterfaktor nicht eingerichtet: ${f.status}\n${log}`);
  }, 60000);
  afterAll(async () => {
    if (server && server.exitCode === null) { server.kill("SIGTERM"); await new Promise((r) => setTimeout(r, 300)); }
    for (const d of [daten, `${daten}-zustand`, statik]) if (d) await rm(d, { recursive: true, force: true });
  });

  let ergebnis, zustandsdatei, code;
  it("Lauf mit Schlüssel und Faktorcode nur über stdin (ohne Datenordner und Pfeffer in der Umgebung des Werkzeugs): 0 fehlgeschlagen", async () => {
    const { hotp, base32Dekodieren, schrittZu } = await import("../server/lib/zweifaktor.mjs");
    const naechsterSchritt = Math.max(bestaetigSchritt + 1, schrittZu(Date.now())); // zeit-ok: unbenutzt und innerhalb ±1
    code = hotp(base32Dekodieren(geheimnis), naechsterSchritt);   // der Bestätigungsschritt ist verbraucht
    zustandsdatei = path.join(daten, "..", `w191-zustand-${process.pid}.json`);
    ergebnis = await lauf(["--basis", basis, "--schluessel-stdin", "--zustand", zustandsdatei], { stdin: `${ADMIN}\n${code}\n` });
    const zeile = ergebnis.aus.split("\n").find((z) => z.startsWith("ERGEBNIS "));
    expect(zeile, ergebnis.aus.slice(-4000)).toBeTruthy();
    expect(JSON.parse(zeile.slice("ERGEBNIS ".length)), ergebnis.aus.slice(-4000))
      .toEqual({ bestanden: 16 * 9 - 2, fehlgeschlagen: 0, uebersprungen: 2, vorbereitungFehlgeschlagen: 0 });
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

  it("Aufräumen löscht nur Räume, deren Zugänge alle die Marke ZZ-MODULPRUEFUNG tragen (Server-Übersicht, nicht die Zustandsdatei)", async () => {
    process.env.CENTRIC_DATEN = daten; process.env.CENTRIC_ABLAGE = "dateien"; process.env.CENTRIC_PFEFFER = PFEFFER;
    const { getStore } = await import("../server/lib/ablage.mjs");
    const { kontoSchreiben, alleKonten } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    const store = getStore({ name: "centric", consistency: "strong" });
    const jetzt = new Date().toISOString();
    /* ein fremder Raum (Kunde, synthetisch) und ein Betreiberzugang des Betreibers zum Aufräumen */
    await kontoSchreiben(store, ablageSchluessel("W191-KUND-EECH"),
      { name: "Kunde Muster Leitung", bestand: "w191-kunde", rolle: "leitung", person: null, betrieb: 0, mandantId: null, angelegt: jetzt });
    const BC = "W191-AUFR-AEUM";
    await kontoSchreiben(store, ablageSchluessel(BC),
      { name: "Aufraeumen", bestand: "w191-betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null, angelegt: jetzt });
    const z = JSON.parse(await readFile(zustandsdatei, "utf8"));
    await writeFile(zustandsdatei, JSON.stringify({ ...z, raeume: [...z.raeume, { paket: "vertauscht", bestand: "w191-kunde" }] }));
    const r = await lauf(["--basis", basis, "--aufraeumen", zustandsdatei],
      { env: { MODULPRUEFUNG_BETREIBERCODE: BC, CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER } });
    expect(r.aus).toMatch(/w191-kunde \(vertauscht\) — kein Prüfraum/);
    expect(r.code, r.aus).toBe(1);
    const konten = Object.values(await alleKonten(store)).filter(Boolean);
    expect(konten.filter((k) => k.bestand === "w191-kunde")).toHaveLength(1);           // Kundenraum unberührt
    expect(konten.filter((k) => k.bestand === z.eigenerRaum)).toHaveLength(0);          // Prüfraum gelöscht
    expect(r.aus).not.toContain(BC);
  }, 120000);
});

/* ------- Abbruchwege nach /einrichten: Sperre im Abbruch-, Fehler- und Signalpfad (Review W191) ------- */

const ADMIN_B = "w191b-verwaltung-nur-pruefung-0123456789";
const PFEFFER_B = "w191b-pfeffer-nur-pruefung-0123456789";

/** Frischer Server (production, Wegwerf-Ablage) hinter einem Vermittler, der einzelne Anfragen kappen, halten oder
    beantworten kann. `regel(pfad, n)` → "weiter" | "kappen" | "halten" | { status } (n: wievielte Anfrage auf diesem Pfad). */
async function szenario(regel) {
  const daten = await mkdtemp(path.join(tmpdir(), "centric-w191b-daten-"));
  const statik = await mkdtemp(path.join(tmpdir(), "centric-w191b-statik-"));
  await writeFile(path.join(statik, "index.html"), "<!doctype html><title>CENTRIC Prüfung</title>");
  const port = await new Promise((ok) => { const x = createServer(); x.listen(0, "127.0.0.1", () => { const p = x.address().port; x.close(() => ok(p)); }); });
  const ziel = `http://127.0.0.1:${port}`;
  let log = "";
  const server = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, stdio: ["ignore", "pipe", "pipe"],
    env: { PATH: process.env.PATH, HOME: process.env.HOME, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(port), CENTRIC_STATIK: statik, CENTRIC_DATEN: daten,
      CENTRIC_ABLAGE: "dateien", CENTRIC_ADMIN: ADMIN_B, CENTRIC_PFEFFER: PFEFFER_B, NODE_ENV: "production" } });
  server.stdout.on("data", (d) => { log += d; });
  server.stderr.on("data", (d) => { log += d; });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${ziel}/gesund`)).status === 200) break; } catch { /* startet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  const zaehler = new Map(), gehalten = [], pfade = [];
  const vermittler = httpServer((req, res) => {
    const pfad = new URL(req.url, "http://x").pathname;
    const n = (zaehler.get(pfad) || 0) + 1; zaehler.set(pfad, n); pfade.push(pfad);
    const was = regel(pfad, n);
    if (was === "kappen") { req.socket.destroy(); return; }
    if (was === "halten") { gehalten.push(res); szenario.gehalten?.(pfad); return; }
    if (was && typeof was === "object") { res.writeHead(was.status, { "content-type": "application/json" }); res.end("{}"); return; }
    const teile = [];
    req.on("data", (d) => teile.push(d));
    req.on("end", async () => {
      try {
        const a = await fetch(`${ziel}${req.url}`, { method: req.method, redirect: "manual",
          headers: Object.fromEntries(Object.entries(req.headers).filter(([k]) => !["host", "connection", "content-length"].includes(k))),
          body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(teile) });
        const text = await a.text();
        res.writeHead(a.status, Object.fromEntries([...a.headers].filter(([k]) => !["content-length", "content-encoding", "transfer-encoding", "connection"].includes(k))));
        res.end(text);
      } catch { res.destroy(); }
    });
  });
  await new Promise((ok) => vermittler.listen(0, "127.0.0.1", ok));
  const basis = `http://127.0.0.1:${vermittler.address().port}`;
  const zustand = path.join(daten, "..", `w191b-zustand-${path.basename(daten)}.json`);
  /** Lauf; `nachHalten(kind)` wird gerufen, sobald eine Anfrage gehalten wird. */
  const lauf2 = (nachHalten) => new Promise((ok) => {
    const k = spawn(process.execPath, ["werkzeug/modulpruefung.mjs", "--basis", basis, "--zustand", zustand], { cwd: WURZEL,
      env: { PATH: process.env.PATH, HOME: tmpdir(), CENTRIC_ADMIN: ADMIN_B, CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER_B } });
    szenario.gehalten = () => { if (nachHalten) setTimeout(() => nachHalten(k), 200); };
    let aus = "";
    k.stdout.on("data", (d) => { aus += d; });
    k.stderr.on("data", (d) => { aus += d; });
    k.stdin.end();
    k.on("exit", (code, signal) => ok({ code, signal, aus }));
  });
  /** Konten des eigenen Raums der Prüfung, in einem eigenen Prozess gelesen (eigene Ablage je Szenario). */
  const kontenDesRaums = async () => {
    const z = JSON.parse(await readFile(zustand, "utf8"));
    const skript = `const { getStore } = await import(${JSON.stringify(path.join(WURZEL, "server/lib/ablage.mjs"))});`
      + `const { alleKonten } = await import(${JSON.stringify(path.join(WURZEL, "server/lib/konten.mjs"))});`
      + `const k = Object.values(await alleKonten(getStore({ name: "centric", consistency: "strong" }))).filter(Boolean);`
      + `process.stdout.write("\\nERG " + JSON.stringify(k.filter((x) => x.bestand === ${JSON.stringify(z.eigenerRaum)}).map((x) => ({ rolle: x.rolle, gesperrt: !!x.gesperrt }))));`;
    const aus = await new Promise((ok) => {
      const k = spawn(process.execPath, ["--input-type=module", "-e", skript], { cwd: WURZEL,
        env: { PATH: process.env.PATH, CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER_B } });
      let t = ""; k.stdout.on("data", (d) => { t += d; }); k.on("exit", () => ok(t));
    });
    return { raum: z.eigenerRaum, konten: JSON.parse(aus.split("\nERG ").pop()) };
  };
  const ende = async () => {
    for (const r of gehalten) r.destroy();
    await new Promise((ok) => vermittler.close(ok));
    vermittler.closeAllConnections?.();
    if (server.exitCode === null) {
      const beendet = new Promise((ok) => server.once("exit", ok));
      server.kill("SIGTERM");
      await Promise.race([beendet, new Promise((r) => setTimeout(r, 3000))]);
    }
    for (const d of [daten, `${daten}-zustand`, statik, zustand]) await rm(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  };
  return { lauf2, kontenDesRaums, ende, pfade, log: () => log };
}

describe("W191 Korrektur: jeder Ausgang nach /einrichten sperrt den Betreiberzugang der Prüfung", () => {
  it("Netzfehler mitten im Lauf: Zugang gesperrt, Exit ≠ 0", async () => {
    const s = await szenario((pfad, n) => (pfad === "/api/bestand-anlegen" && n === 1 ? "kappen" : "weiter"));
    try {
      const r = await s.lauf2();
      expect(r.code, r.aus).not.toBe(0);
      expect(r.aus).toMatch(/ABBRUCH — unerwarteter Fehler/);
      expect(r.aus).toMatch(/Betreiberzugang der Prüfung gesperrt/);
      expect(s.pfade.filter((p) => p === "/api/zugang-sperren")).toHaveLength(1);
      const { konten } = await s.kontenDesRaums();
      expect(konten.filter((k) => k.rolle === "betreiber")).toHaveLength(1);
      for (const k of konten) expect(k.gesperrt, k.rolle).toBe(true);
    } finally { await s.ende(); }
  }, 120000);

  it("Strg-C (SIGINT) während einer Anfrage: Zugang gesperrt, Exit 130", async () => {
    const s = await szenario((pfad, n) => (pfad === "/api/bestand-anlegen" && n === 1 ? "halten" : "weiter"));
    try {
      const r = await s.lauf2((kind) => kind.kill("SIGINT"));
      expect(r.code, r.aus).toBe(130);
      expect(r.aus).toMatch(/Betreiberzugang der Prüfung gesperrt/);
      expect(s.pfade.filter((p) => p === "/api/zugang-sperren")).toHaveLength(1);
      const { konten } = await s.kontenDesRaums();
      for (const k of konten) expect(k.gesperrt, k.rolle).toBe(true);
    } finally { await s.ende(); }
  }, 120000);

  it("Abbruch nach /einrichten ohne Sitzung (Anmeldung scheitert): ehrliche Meldung „Zugang offen, Raum …“, Exit ≠ 0", async () => {
    const s = await szenario((pfad) => (pfad === "/api/anmelden" ? { status: 503 } : "weiter"));
    try {
      const r = await s.lauf2();
      const { raum } = await s.kontenDesRaums();
      expect(r.code, r.aus).not.toBe(0);
      expect(r.aus).toMatch(/ABBRUCH — Anmeldung des Betreibers gescheitert/);
      expect(r.aus).toContain(`Zugang offen — Raum ${raum} in der Betreiberkonsole sperren`);
    } finally { await s.ende(); }
  }, 120000);

  it("Netzfehler und auch die Sperre scheitert: genau ein Versuch, keine Schleife, ehrliche Meldung, Exit ≠ 0", async () => {
    const s = await szenario((pfad, n) => ((pfad === "/api/bestand-anlegen" && n === 1) || pfad === "/api/zugang-sperren" ? "kappen" : "weiter"));
    try {
      const r = await s.lauf2();
      const { raum, konten } = await s.kontenDesRaums();
      expect(r.code, r.aus).not.toBe(0);
      expect(r.aus).toContain(`Zugang offen — Raum ${raum} in der Betreiberkonsole sperren`);
      expect(s.pfade.filter((p) => p === "/api/zugang-sperren")).toHaveLength(1);
      expect(konten.find((k) => k.rolle === "betreiber").gesperrt).toBe(false);
    } finally { await s.ende(); }
  }, 120000);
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

