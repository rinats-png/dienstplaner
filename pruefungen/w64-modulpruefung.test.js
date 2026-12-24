/* ==========================================================================
   W64 — Modulprüfung der zwölf Branchenmodule (Betreiberentscheidung 04.12.2026 11:00 Nr. 3)

   Startet einen frischen lokalen Server (node server.mjs, NODE_ENV=production, Wegwerf-Ablage, synthetische Schlüssel)
   und lässt werkzeug/modulpruefung.mjs dagegen laufen: fünf synthetische Prüfbetriebe (je Paket einer, einer ohne),
   Freischaltung über den Pilot (ohne Buchung), Tabelle Modul × Prüfung. Erwartet: keine Zeile „fehlgeschlagen“;
   übersprungen nur „Daten“ der zwei Module ohne eigene Moduldaten. Danach räumt --aufraeumen mit einem zweiten
   Betreiberzugang auch den eigenen Raum des Prüfbetreibers ab. Dazu Grenzen des Werkzeugs (fremde Basis nur bestätigt,
   keine Codes in Ausgabe und Zustandsdatei) und das Ablaufdokument.
   zeit-ok: echter Serverprozess über HTTP; Fristen gelten für den Kindprozess, die Uhr des Servers ist nicht zu fälschen.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";
import { GRENZEN, WEITERE, GLEICHZEITIG_DICHT } from "../server/lib/schutz.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const ADMIN = "w64-verwaltung-nur-pruefung-0123456789";
const PFEFFER = "w64-pfeffer-nur-pruefung-0123456789";
let daten, statik, server, basis, log = "";

const freierPort = () => new Promise((ok) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
function lauf(args, env = {}) {
  return new Promise((ok) => {
    const k = spawn(process.execPath, ["werkzeug/modulpruefung.mjs", ...args], { cwd: WURZEL,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER, ...env } });
    let aus = "";
    k.stdout.on("data", (d) => { aus += d; });
    k.stderr.on("data", (d) => { aus += d; });
    k.on("exit", (code) => ok({ code, aus }));
  });
}

beforeAll(async () => {
  daten = await mkdtemp(path.join(tmpdir(), "centric-w64-daten-"));
  statik = await mkdtemp(path.join(tmpdir(), "centric-w64-statik-"));
  await writeFile(path.join(statik, "index.html"), "<!doctype html><title>CENTRIC Prüfung</title>");
  const port = await freierPort();
  basis = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, stdio: ["ignore", "pipe", "pipe"],
    env: { PATH: process.env.PATH, HOME: process.env.HOME, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(port), CENTRIC_STATIK: statik, CENTRIC_DATEN: daten,
      CENTRIC_ABLAGE: "dateien", CENTRIC_ADMIN: ADMIN, CENTRIC_PFEFFER: PFEFFER, NODE_ENV: "production" } });
  server.stdout.on("data", (d) => { log += d; });
  server.stderr.on("data", (d) => { log += d; });
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`${basis}/gesund`)).status === 200) return; } catch { /* startet */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Server kam nicht hoch:\n${log}`);
}, 60000);
afterAll(async () => {
  if (server && server.exitCode === null) { server.kill("SIGTERM"); await new Promise((r) => setTimeout(r, 300)); }
  for (const d of [daten, `${daten}-zustand`, statik]) if (d) await rm(d, { recursive: true, force: true });
});

describe("W64 Modulprüfung gegen einen lokalen Server (synthetisch)", () => {
  let zustandsdatei, ergebnis;

  it("Tabelle Modul × Prüfung: alles bestanden, übersprungen nur die Datenprobe der Module ohne eigene Daten", async () => {
    zustandsdatei = path.join(daten, "..", `w64-zustand-${process.pid}.json`);
    ergebnis = await lauf(["--basis", basis, "--zustand", zustandsdatei], { CENTRIC_ADMIN: ADMIN });
    const zeile = ergebnis.aus.split("\n").find((z) => z.startsWith("ERGEBNIS "));
    expect(zeile, ergebnis.aus.slice(-4000)).toBeTruthy();
    const e = JSON.parse(zeile.slice("ERGEBNIS ".length));
    expect(e, ergebnis.aus.slice(-4000)).toEqual({ bestanden: 16 * 9 - 2, fehlgeschlagen: 0, uebersprungen: 2, vorbereitungFehlgeschlagen: 0 });
    expect(ergebnis.code).toBe(0);
    expect(ergebnis.aus).toMatch(/übersprungen: objektbericht · Daten/);
    expect(ergebnis.aus).toMatch(/übersprungen: kontimodelle · Daten/);
    for (const id of ["posten", "wachbuch", "objektbericht", "bereichsplan", "pflegequal", "bereitschaftsdienst", "geteilterdienst",
      "funktionsdienst", "rotation", "anlagen", "maschinenqual", "kontimodelle",
      "tourenplan", "lagerwellen", "revierkontrolle", "wechselschicht"]) expect(ergebnis.aus).toMatch(new RegExp(`\\n${id} +bestanden`));
  }, 600000);

  it("keine Zugangscodes, Token oder der Verwalterschlüssel in Ausgabe und Zustandsdatei; dort nur Raumkennungen", async () => {
    expect(ergebnis.aus).not.toContain(ADMIN);
    expect(ergebnis.aus).not.toMatch(/\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/);
    const z = JSON.parse(await readFile(zustandsdatei, "utf8"));
    expect(Object.keys(z).sort()).toEqual(["angelegt", "basis", "eigenerRaum", "raeume"]);
    /* Nach dem Lauf offen: nur der eigene Raum des Prüfbetreibers (die acht Paketräume hat der Lauf gelöscht). */
    expect(z.raeume).toEqual([{ paket: "ohne", bestand: z.eigenerRaum }]);
    expect(z.eigenerRaum).toMatch(/^r-[a-z0-9]+$/);
    expect(JSON.stringify(z)).not.toMatch(/token|zugangscode|ZZ-MODULPRUEFUNG/i);
  });

  it("Aufräumen mit einem Betreiberzugang: auch der eigene Raum des Prüfbetreibers ist danach weg", async () => {
    /* Ein Betreiberzugang des Betreibers (hier direkt in der Wegwerf-Ablage angelegt, ohne Faktor: den richtet der Vorlauf
       des Werkzeugs bei der Anmeldung ein — wie bei jedem frischen Betreibercode). */
    process.env.CENTRIC_DATEN = daten; process.env.CENTRIC_ABLAGE = "dateien"; process.env.CENTRIC_PFEFFER = PFEFFER;
    const { getStore } = await import("../server/lib/ablage.mjs");
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    const code = "W64A-UFRA-EUME";
    await kontoSchreiben(getStore({ name: "centric", consistency: "strong" }), ablageSchluessel(code),
      { name: "Aufraeumen", bestand: "w64-aufraeumen", rolle: "betreiber", person: null, betrieb: 0, mandantId: null, angelegt: new Date().toISOString() });
    const r = await lauf(["--basis", basis, "--aufraeumen", zustandsdatei], { MODULPRUEFUNG_BETREIBERCODE: code });
    expect(r.aus).not.toContain(code);
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toMatch(/aufgeräumt/);
    const z = JSON.parse(await readFile(zustandsdatei, "utf8"));
    expect(z.raeume).toEqual([]);
  }, 120000);

  it("fremde Basis nur mit Bestätigung des Hosts; ohne CENTRIC_ADMIN kein Lauf", async () => {
    const fremd = await lauf(["--basis", "https://staging.example.invalid"], { CENTRIC_ADMIN: ADMIN });
    expect(fremd.code).toBe(2);
    expect(fremd.aus).toMatch(/MODULPRUEFUNG_BESTAETIGT=staging\.example\.invalid/);
    const ohne = await lauf(["--basis", basis]);
    expect(ohne.code).toBe(2);
    expect(ohne.aus).toMatch(/CENTRIC_ADMIN fehlt/);
  }, 60000);
});

describe("W64 Werkzeug und Ablaufdokument", () => {
  const werkzeug = readFileSync(path.join(WURZEL, "werkzeug", "modulpruefung.mjs"), "utf8");
  const doku = readFileSync(path.join(WURZEL, "docs", "acc45", "MODULPRUEFUNG-ABLAUF.md"), "utf8");

  it("Freischaltung nur über den Pilot: keine Zustimmung, keine Grundlage, kein Preisversionswechsel, keine Rechnung", () => {
    expect(werkzeug).toMatch(/preisgestaltung: \{ pilot:/);
    for (const verboten of [/paketZustimmungen\s*[:=]\s*\[/, /paketGrundlage\s*[:=]\s*\[/, /\/api\/preisversion/, /\/api\/rechnung/])
      expect(werkzeug).not.toMatch(verboten);
  });

  it("Ablauf: Zugänge ohne Werte, Bestätigung des Hosts, Aufräumen, synthetische Namen, kein Lauf vor E-8 gegen die Produktion", () => {
    for (const muss of [/E-8/, /CENTRIC_ADMIN/, /CENTRIC_ZWEIFAKTOR_NACHWEIS/, /MODULPRUEFUNG_BESTAETIGT/, /MODULPRUEFUNG_BETREIBERCODE/,
      /--aufraeumen/, /ZZ-MODULPRUEFUNG/, /Pilot/, /keine Buchung/i, /Preisversion/, /übersprungen/])
      expect(doku, String(muss)).toMatch(muss);
    expect(doku).not.toMatch(/\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/);
  });

  it("eigener Ratenbegrenzer raum-loeschen mit identischen Schwellen wie zugaenge und nebenläufigkeitsdicht", () => {
    expect(GRENZEN["raum-loeschen"]).toEqual(GRENZEN.zugaenge);
    expect(WEITERE["raum-loeschen"].gesamt).toEqual(WEITERE.zugaenge.gesamt);
    expect(GLEICHZEITIG_DICHT.has("raum-loeschen")).toBe(true);
  });
});
