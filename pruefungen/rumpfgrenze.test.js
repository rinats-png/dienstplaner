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
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { rumpfPlatz, rumpfgrenzeStand, rumpfgrenzeZuruecksetzen, RUMPFGRENZE } from "../server/lib/rumpfgrenze.mjs";
import { serverStarten } from "./hilfen/port.mjs";

const MB = 1024 * 1024;
const VORGABE = { ...RUMPFGRENZE };
const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

beforeAll(() => { vi.useFakeTimers({ now: new Date("2026-11-14T09:00:00.000Z"), toFake: ["Date"] }); });   // zeit-ok: feste Uhr der Prüfung
afterAll(() => vi.useRealTimers());
afterEach(() => { rumpfgrenzeZuruecksetzen(); Object.assign(RUMPFGRENZE, VORGABE); });

const wer = (sitzung, betrieb = sitzung) => ({ sitzung, betrieb });
const offen = async (p) => (await Promise.race([p.then(() => "fertig"), new Promise((r) => setTimeout(() => r("offen"), 20))])) === "offen";

describe("Zulassung, Empfang, Verarbeitung", () => {
  const frei = { bytes: 0, anfragen: 0, rechnet: 0, wartend: 0 };

  it("Verarbeitung: eine große Anfrage läuft immer, die nächste wartet bis zur Freigabe", async () => {
    RUMPFGRENZE.heapGrenze = 16 * MB;                       // weniger als eine Anfrage braucht
    const a = rumpfPlatz(wer("a")), b = rumpfPlatz(wer("b"));
    expect(a.empfangen(6 * MB) && b.empfangen(6 * MB)).toBe(true);
    expect(await a.verarbeiten()).toBe(true);
    const zweite = b.verarbeiten();
    expect(await offen(zweite)).toBe(true);
    a.frei();
    expect(await zweite).toBe(true);
    b.frei(); b.frei();
    expect(rumpfgrenzeStand()).toEqual(frei);
  });

  it("Zulassung: je Sitzung und je Betrieb begrenzt, auch während des Wartens; andere Betriebe nicht", () => {
    const a = rumpfPlatz(wer("s1", "A")), b = rumpfPlatz(wer("s1", "A"));
    expect(rumpfPlatz(wer("s1", "A"))).toBeNull();
    const c = rumpfPlatz(wer("s2", "A"));
    expect(rumpfPlatz(wer("s3", "A"))).toBeNull();
    const d = rumpfPlatz(wer("s4", "B"));
    expect(d).not.toBeNull();
    for (const p of [a, b, c, d]) p.frei();
    expect(rumpfgrenzeStand()).toEqual(frei);
  });

  it("Empfang: wer nicht sendet, belegt keinen Platz — ein fremder Betrieb kommt durch", () => {
    for (let i = 0; i < 20; i++) rumpfPlatz(wer(`t${i}`, `T${i}`));
    expect(rumpfPlatz(wer("b")).empfangen(6 * MB)).toBe(true);
  });

  it("Empfang: ein Betrieb bekommt nur seinen Teil; ist alles belegt, kommt die Absage", () => {
    const a1 = rumpfPlatz(wer("a1", "A")), a2 = rumpfPlatz(wer("a2", "A")), a3 = rumpfPlatz(wer("a3", "A"));
    expect(a1.empfangen(10 * MB) && a2.empfangen(8 * MB)).toBe(true);
    expect(a3.empfangen(MB)).toBe(false);
    const b = rumpfPlatz(wer("b", "B"));
    expect(b.empfangen(12 * MB)).toBe(true);
    expect(rumpfPlatz(wer("c", "C")).empfangen(MB)).toBe(false);
    for (const p of [a1, a2, a3, b]) p.frei();
    expect(rumpfgrenzeStand().bytes).toBe(0);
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
    expect(rumpfPlatz({ ...wer("d"), abbruch: weg.signal })).toBeNull();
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
    for (const n of ["altplan", "ausfallvorschlag", "einladung", "einsatzauswertung", "fragendaten", "hilfe",
      "nachrichtenwerkstatt", "planaenderungen", "vertretung"])
      expect((await import(`../server/funktionen/${n}.mjs`)).config.lesegrenze, n).toBe(true);
    const z = (await import("../server/funktionen/zustellung.mjs")).config.lesegrenze;
    expect(["/zustellung/senden", "/zustellung/anmelden", "/zustellung/schluessel", "/zustellung/abmelden"].map(z))
      .toEqual([true, true, false, false]);
  });
});

describe("Server: große Rümpfe", { timeout: 60000 }, () => {
  const token = "merkmal-nur-zum-pruefen", fremd = "merkmal-eines-anderen-betriebs", alt = "merkmal-abgelaufen";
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
    for (const [t, satz] of [[token, { bestand: "raum-rg" }], [fremd, { bestand: "raum-b" }], [alt, { bestand: "raum-rg", bis: 1 }]])
      await sitzungen.setJSON(`t:${createHash("sha256").update(t).digest("hex")}`, { mandantId: "m1", ...satz });
    process.env.CENTRIC_DATEN = vorher;
    const s = await serverStarten({ cwd: WURZEL, env: { CENTRIC_STATIK: statik, CENTRIC_DATEN: daten,
      CENTRIC_ABLAGE: "dateien", NODE_ENV: "production", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789" } });
    kind = s.kind;
    port = Number(new URL(s.basis).port);
  }, 60000);
  afterAll(async () => {
    if (kind && kind.exitCode === null) kind.kill("SIGKILL");
    await rm(statik, { recursive: true, force: true });
    await rm(daten, { recursive: true, force: true });
  });

  /** Anfrage an einen Weg der Anmeldung; `ganz` falsch: nur der Kopf, der Rest bleibt aus. */
  const anfrage = (bytes, merkmal = token, ganz = true) => {
    const q = http.request({ host: "127.0.0.1", port, path: "/api/anmelden", method: "POST", agent: false,
      headers: { origin: `http://127.0.0.1:${port}`, "content-type": "application/json", "content-length": bytes,
        authorization: `Bearer ${merkmal}` } });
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

  it("hängende Sendungen begrenzen die eigene Sitzung sofort mit 503, fremde Betriebe nicht; danach ist der Platz frei", async () => {
    const a = anfrage(6 * MB, token, false), b = anfrage(6 * MB, token, false);
    await pause(300);
    expect(await anfrage(MB).status).toBe(503);
    expect(await anfrage(6 * MB, fremd).status).toBe(400);
    expect(await anfrage(1000).status).toBe(400);
    a.q.destroy(); b.q.destroy();
    await pause(300);
    expect(await anfrage(MB).status).toBe(400);
  });

  it("eine abgelaufene Sitzung bekommt 401 und belegt nichts", async () => {
    const haengen = [anfrage(6 * MB, alt, false), anfrage(6 * MB, alt, false)];
    for (const h of haengen) expect(await h.status).toBe(401);
    expect(await anfrage(MB).status).toBe(400);
    for (const h of haengen) h.q.destroy();
  });
});
