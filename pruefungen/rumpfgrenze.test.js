/* ==========================================================================
   Große Anfragerümpfe: Empfang und Verarbeitung begrenzt (lib/rumpfgrenze.mjs)

   - Warten statt abweisen; eine einzelne Anfrage läuft immer.
   - Je Sitzung und je Betrieb begrenzt, andere Betriebe kommen weiter durch.
   - Server: Ein wartender großer Rumpf kommt an die Reihe, sobald Platz ist.
   - Oberfläche: Speichern nach 503 SPEICHERN_BELEGT wird begrenzt wiederholt.
   Nur synthetische Daten, feste Uhr.
   Aufruf: npx vitest run pruefungen/rumpfgrenze.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { rumpfPlatz, rumpfgrenzeStand, RUMPFGRENZE } from "../server/lib/rumpfgrenze.mjs";
import { serverStarten } from "./hilfen/port.mjs";

const MB = 1024 * 1024;
const VORGABE = { ...RUMPFGRENZE };
const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

beforeAll(() => { vi.useFakeTimers({ now: new Date("2026-11-14T09:00:00.000Z"), toFake: ["Date"] }); });   // zeit-ok: feste Uhr der Prüfung
afterAll(() => vi.useRealTimers());
afterEach(() => { Object.assign(RUMPFGRENZE, VORGABE); });

const wer = (betrieb) => ({ betrieb });
const offen = async (p) => (await Promise.race([p.then(() => "fertig"), new Promise((r) => setTimeout(() => r("offen"), 20))])) === "offen";

describe("Empfang und Verarbeitung", () => {
  const frei = { bytes: 0, laufend: 0, wartend: 0 };

  it("Verarbeitung: eine große Anfrage läuft immer, die nächste wartet; die Freigabe gilt auch ohne Kosten", async () => {
    RUMPFGRENZE.heapGrenze = 16 * MB;                       // weniger als eine Anfrage braucht
    const a = rumpfPlatz(wer("a")), b = rumpfPlatz(wer("b"));
    expect(a.empfangen(6 * MB) && b.empfangen(6 * MB)).toBe(true);
    expect(await a.verarbeiten()).toBe(true);
    const zweite = b.verarbeiten();
    expect(await offen(zweite)).toBe(true);
    a.frei();
    expect(await zweite).toBe(true);
    b.frei(); b.frei();
    const leer = rumpfPlatz(wer("c"));
    expect(await leer.verarbeiten()).toBe(true);
    leer.frei();
    expect(rumpfgrenzeStand()).toEqual(frei);
  });

  it("Empfang: ohne angekommene Daten ist nichts belegt; ein Betrieb bekommt nur seinen Teil", () => {
    const stumm = Array.from({ length: 20 }, () => rumpfPlatz(wer("A")));
    const a1 = rumpfPlatz(wer("A")), a2 = rumpfPlatz(wer("A")), a3 = rumpfPlatz(wer("A"));
    expect(a1.empfangen(10 * MB) && a2.empfangen(8 * MB)).toBe(true);
    expect(a3.empfangen(MB)).toBe(false);
    const b = rumpfPlatz(wer("B")), c = rumpfPlatz(wer("C"));
    expect(b.empfangen(12 * MB)).toBe(true);
    expect(c.empfangen(MB)).toBe(false);
    for (const p of [...stumm, a1, a2, a3, b, c]) p.frei();
    expect(rumpfgrenzeStand()).toEqual(frei);
  });

  it("Absage nach der Wartezeit und beim Auflegen — nichts bleibt belegt", async () => {
    RUMPFGRENZE.heapGrenze = MB;
    const a = rumpfPlatz(wer("a")), weg = new AbortController();
    a.empfangen(MB);
    expect(await a.verarbeiten()).toBe(true);
    const b = rumpfPlatz(wer("b"));
    b.empfangen(MB);
    RUMPFGRENZE.warteMs = 30;
    expect(await b.verarbeiten()).toBe(false);
    b.frei();
    RUMPFGRENZE.warteMs = 60_000;
    const c = rumpfPlatz({ ...wer("c"), abbruch: weg.signal });
    c.empfangen(MB);
    const wartet = c.verarbeiten();
    weg.abort();
    expect(await wartet).toBe(false);
    c.frei(); a.frei();
    expect(rumpfgrenzeStand()).toEqual(frei);
  });

  it("die Wartezeiten beim Speichern bleiben zusammen unter der Zeitgrenze der Oberfläche", async () => {
    const { LESEGRENZE } = await import("../server/lib/lesegrenze.mjs");
    const { SPERRE_ZEITGRENZE_MS } = await import("../server/lib/raumsperre.mjs");
    const { SCHREIBEN_ZEITGRENZE } = await import("../src/speicher.js");
    expect(RUMPFGRENZE.warteMs + LESEGRENZE.warteSchreibenMs + SPERRE_ZEITGRENZE_MS).toBeLessThan(SCHREIBEN_ZEITGRENZE);
  });
});

describe("Wege mit eigener Lesegrenze", () => {
  it("Handler außerhalb von daten.mjs, die den Raum lesen, nennen config.lesegrenze", async () => {
    for (const n of ["altplan", "ausfallvorschlag", "einladung", "einsatzauswertung", "erklaerer", "fragendaten", "governance", "gutachten", "hilfe",
      "nachrichtenwerkstatt", "planaenderungen", "qa-testausgang", "vertretung"])
      expect((await import(`../server/funktionen/${n}.mjs`)).config.lesegrenze, n).toBe(true);
    const z = (await import("../server/funktionen/zustellung.mjs")).config.lesegrenze;
    expect(["/zustellung/senden", "/zustellung/anmelden", "/zustellung/schluessel", "/zustellung/abmelden"].map(z))
      .toEqual([true, true, false, false]);
  });
});

describe("Server: große Rümpfe", { timeout: 60000 }, () => {
  const token = "merkmal-nur-zum-pruefen", fremd = "merkmal-eines-anderen-betriebs", alt = "merkmal-abgelaufen", kaputt = "merkmal-unlesbar";
  let kind, port, statik, daten;
  beforeAll(async () => {
    statik = await mkdtemp(path.join(tmpdir(), "centric-rg-statik-"));
    daten = await mkdtemp(path.join(tmpdir(), "centric-rg-daten-"));
    await mkdir(path.join(statik, "assets"));
    await writeFile(path.join(statik, "index.html"), "<!doctype html><title>Probe</title>");
    const vorher = process.env.CENTRIC_DATEN;
    process.env.CENTRIC_DATEN = daten;
    process.env.CENTRIC_ABLAGE = "dateien";
    const { getStore } = await import("../server/lib/ablage.mjs");
    const sitzungen = getStore({ name: "centric-sitzungen", consistency: "strong" });
    for (const [t, satz] of [[token, { bestand: "raum-rg" }], [fremd, { bestand: "raum-b" }], [alt, { bestand: "raum-rg", bis: 1 }],
      [kaputt, { bestand: "raum-kaputt" }]])
      await sitzungen.setJSON(`t:${createHash("sha256").update(t).digest("hex")}`, { mandantId: "m1", ...satz });
    /* Den Datensatz einer Sitzung unlesbar machen. */
    let beschaedigt = 0;
    for (const f of await readdir(daten, { recursive: true, withFileTypes: true })) {
      if (!f.isFile()) continue;
      const datei = path.join(f.parentPath, f.name);
      if (!(await readFile(datei, "utf8")).includes("raum-kaputt")) continue;
      await writeFile(datei, "{ raum-kaputt");
      beschaedigt += 1;
    }
    expect(beschaedigt).toBe(1);
    process.env.CENTRIC_DATEN = vorher;
    const s = await serverStarten({ cwd: WURZEL, env: { CENTRIC_STATIK: statik, CENTRIC_DATEN: daten,
      CENTRIC_ABLAGE: "dateien", NODE_ENV: "production",
      CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789" } });
    kind = s.kind;
    port = Number(new URL(s.basis).port);
  }, 60000);
  afterAll(async () => {
    if (kind && kind.exitCode === null) kind.kill("SIGKILL");
    await rm(statik, { recursive: true, force: true });
    await rm(daten, { recursive: true, force: true });
  });

  /** Anfrage an einen Weg der Anmeldung; `ganz` falsch: nur der Kopf, der Rest bleibt aus. */
  let nr = 0;                                             // je Anfrage eine eigene Herkunft (Anmeldebremse)
  const anfrage = (bytes, merkmal = token, ganz = true) => {
    nr += 1;
    const q = http.request({ host: "127.0.0.1", port, path: "/api/anmelden", method: "POST", agent: false,
      headers: { origin: `http://127.0.0.1:${port}`, "content-type": "application/json", "content-length": bytes,
        authorization: `Bearer ${merkmal}`, "x-forwarded-for": `10.9.0.${nr}` } });
    q.on("error", () => {});
    const status = new Promise((r) => q.on("response", (a) => { a.resume(); r(a.statusCode); }));
    if (ganz) q.end(Buffer.alloc(bytes, 0x20)); else q.flushHeaders();
    return { q, status };
  };
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));

  it("trennen direkt nach dem Kopf lässt keinen Platz belegt", async () => {
    for (let i = 0; i < 20; i++) {
      const a = anfrage(MB, token, false);
      a.q.on("socket", (s) => s.once("connect", () => setImmediate(() => a.q.destroy())));
    }
    await pause(1000);
    expect(await anfrage(MB).status).toBe(400);
    const b = anfrage(MB), c = anfrage(MB);
    expect([await b.status, await c.status]).toEqual([400, 400]);
  });

  it("leere Anfragen belegen nichts und sperren die Sitzung nicht", async () => {
    for (let i = 0; i < 4; i++) expect(await anfrage(0).status).toBe(400);
    expect([await anfrage(MB).status, await anfrage(MB).status]).toEqual([400, 400]);
  });

  it("hängende Sendungen sperren weder den eigenen noch fremde Betriebe", async () => {
    const haengen = [anfrage(6 * MB, token, false), anfrage(6 * MB, token, false), anfrage(6 * MB, token, false)];
    await pause(300);
    expect(await anfrage(MB).status).toBe(400);
    expect(await anfrage(6 * MB, fremd).status).toBe(400);
    /* Nach der längsten Pause kommt die Absage, der Platz ist zurück. */
    for (const h of haengen) expect(await h.status).toBe(503);
    for (const h of haengen) h.q.destroy();
  });

  it("ist die Sitzung nicht lesbar, kommt 503 statt 401", async () => {
    expect(await anfrage(MB, kaputt).status).toBe(503);
  });

  it("eine abgelaufene Sitzung bekommt 401 und belegt nichts", async () => {
    const haengen = [anfrage(6 * MB, alt, false), anfrage(6 * MB, alt, false)];
    for (const h of haengen) expect(await h.status).toBe(401);
    expect(await anfrage(MB).status).toBe(400);
    for (const h of haengen) h.q.destroy();
  });
});
