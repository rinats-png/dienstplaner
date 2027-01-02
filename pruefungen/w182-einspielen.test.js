/* W182 (F25, Voraussetzung b): Einspielweg für den synthetischen Bestand in eine Wegwerfinstanz — und als Probe
   über Loopback der Netzclient (a) gegen einen echten server.mjs, der genau diese Ablage liest.
   Nur Wegwerfordner unter dem Temp-Verzeichnis, eigener Testpfeffer, kein Netz außer 127.0.0.1. */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, rmSync, readdirSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { einspielen, imRepo, zufallsCode, RAUM_GROSS, RAUM_B } from "../werkzeug/last/einspielen.mjs";
import { zielPruefen, zielAufloesen, netzClient } from "../werkzeug/last/ziel.mjs";
import { l1, lesen } from "../werkzeug/last/netz-lauf.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PFEFFER = "w182-einspielen-pfeffer-nur-test-0123456789abcdef";
const tmp = mkdtempSync(path.join(tmpdir(), "w182-einspielen-"));
const daten = path.join(tmp, "daten"), zustand = path.join(tmp, "zustand"), codesDatei = path.join(tmp, "codes.json");
let server = null, bericht = null;
let PORT = 0;
const freierPort = () => new Promise((ok, nein) => {
  const s = createServer();
  s.once("error", nein);
  s.listen(0, "127.0.0.1", () => {
    const adr = s.address();
    const p = adr && typeof adr === "object" ? adr.port : 0;
    s.close((err) => (err || !p ? nein(err || new Error("Kein freier Port")) : ok(p)));
  });
});

describe("W182 einspielen: Abweisungen vor jedem Schreiben", () => {
  it("ohne oder mit kurzem Pfeffer: Abbruch", async () => {
    await expect(einspielen({ daten: path.join(tmp, "x1"), codes: path.join(tmp, "x1.json"), env: {} })).rejects.toThrow(/PFEFFER/);
    await expect(einspielen({ daten: path.join(tmp, "x2"), codes: path.join(tmp, "x2.json"), env: { CENTRIC_PFEFFER: "kurz" } })).rejects.toThrow(/PFEFFER/);
  });
  it("Daten oder Codes im Repository: Abbruch", async () => {
    const env = { CENTRIC_PFEFFER: PFEFFER };
    await expect(einspielen({ daten: path.join(WURZEL, "tmp-w182-daten"), codes: path.join(tmp, "y.json"), env })).rejects.toThrow(/außerhalb/);
    await expect(einspielen({ daten: path.join(tmp, "y"), codes: path.join(WURZEL, "codes.json"), env })).rejects.toThrow(/außerhalb/);
    expect(imRepo(path.join(WURZEL, "a", "b.json"))).toBe(true);
    expect(imRepo(path.join(tmp, "b.json"))).toBe(false);
  });
  it("nicht leerer Datenordner: Abbruch", async () => {
    const voll = path.join(tmp, "voll"); mkdirSync(voll); writeFileSync(path.join(voll, "x"), "1");
    await expect(einspielen({ daten: voll, codes: path.join(tmp, "z.json"), env: { CENTRIC_PFEFFER: PFEFFER } })).rejects.toThrow(/nicht leer/);
  });
  it("Codes sind zufällig und lang genug", () => {
    const a = zufallsCode(), b = zufallsCode();
    expect(a).toMatch(/^LAST-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(a).not.toBe(b);
  });
});

describe("W182 einspielen + Netzclient über Loopback gegen server.mjs", () => {
  beforeAll(async () => {
    bericht = await einspielen({ daten, codes: codesDatei, personen: 20, monate: 2, zugaenge: 12, planraeume: 0, planer: 0, env: { CENTRIC_PFEFFER: PFEFFER } });
    mkdirSync(zustand);
    PORT = await freierPort();
    let errText = "";
    server = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, stdio: ["ignore", "ignore", "pipe"],
      env: { ...process.env, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(PORT), CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien",
        CENTRIC_PFEFFER: PFEFFER, CENTRIC_ADMIN: "w182-verwalter-nur-test", NODE_ENV: "development",
        CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1", CENTRIC_AUFRAEUMEN: "aus", CENTRIC_UEBERWACHUNG: "aus" } });
    server.stderr?.on("data", (d) => { if (errText.length < 2000) errText += String(d); });
    for (let i = 0; i < 600; i++) {
      if (await fetch(`http://127.0.0.1:${PORT}/gesund`).then((r) => r.ok).catch(() => false)) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`Server startet nicht (Port ${PORT}): ${errText.trim().slice(0, 600)}`);
  }, 120000);
  afterAll(() => { if (server) server.kill("SIGTERM"); rmSync(tmp, { recursive: true, force: true }); });

  it("schreibt beide Räume mit Kern und Scherben; Codes nur gepfeffert in der Ablage, Codedatei 0600", () => {
    expect(Object.keys(bericht.raeume)).toEqual([RAUM_GROSS, RAUM_B]);
    const dateien = readdirSync(path.join(daten, "centric"));
    expect(dateien.some((d) => d.startsWith(`kern%3A${RAUM_GROSS}`))).toBe(true);
    expect(dateien.filter((d) => d.startsWith(`scherbe%3A${RAUM_GROSS}`)).length).toBe(2);
    const codes = JSON.parse(readFileSync(codesDatei, "utf8"));
    expect(codes.raeume[RAUM_GROSS].mitarbeiter.length).toBe(12);
    if (process.platform !== "win32") expect(statSync(codesDatei).mode & 0o777).toBe(0o600);
    const alles = dateien.map((d) => readFileSync(path.join(daten, "centric", d), "utf8")).join("\n");
    for (const c of [...codes.raeume[RAUM_GROSS].mitarbeiter, ...codes.raeume[RAUM_GROSS].leitung]) expect(alles.includes(c)).toBe(false);
  });

  it("der Netzclient meldet sich mit den Codes an, stempelt gleichzeitig ohne Verlust und liest den Bestand", async () => {
    const c = netzClient(await zielAufloesen(zielPruefen(`http://127.0.0.1:${PORT}`, { bestaetigung: `127.0.0.1:${PORT}`, loopbackPorts: [PORT] })));
    const codes = JSON.parse(readFileSync(codesDatei, "utf8"));
    const r = await l1(c, RAUM_GROSS, codes.raeume[RAUM_GROSS], { parallel: 10, runden: 2 });
    expect(r.anmeldungOhneToken).toBe(0);
    expect(r.leitungAngemeldet).toBe(true);
    expect(r.status["200"]).toBe(20);
    expect(r.verluste).toBe(0);
    const g = await lesen(c, RAUM_GROSS, codes.raeume[RAUM_GROSS], { anzahl: 2 });
    expect(g.status).toEqual({ 200: 2 });
  }, 120000);
});
