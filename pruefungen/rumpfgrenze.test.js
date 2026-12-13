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

describe("Stufen", () => {
  it("Verarbeitung: eine große Anfrage läuft immer, die nächste wartet bis zur Freigabe", async () => {
    RUMPFGRENZE.heapGrenze = 16 * MB;                       // weniger als eine Anfrage braucht
    const a = await rumpfPlatz(6 * MB, wer("a")), b = await rumpfPlatz(6 * MB, wer("b"));
    expect(await a.verarbeiten()).toBe(true);
    const zweite = b.verarbeiten();
    expect(await offen(zweite)).toBe(true);
    a.frei();
    expect(await zweite).toBe(true);
    b.frei(); b.frei();
    expect(rumpfgrenzeStand()).toEqual({ empfang: { belegt: 0, wartend: 0 }, verarbeitung: { belegt: 0, wartend: 0 } });
  });

  it("Empfang: ein Betrieb bekommt nur seinen Teil, ein anderer kommt an ihm vorbei", async () => {
    RUMPFGRENZE.empfangBytes = 18 * MB;                     // je Betrieb 12 MB
    const eins = await rumpfPlatz(6 * MB, wer("s1", "A")), zwei = await rumpfPlatz(6 * MB, wer("s2", "A"));
    const drei = rumpfPlatz(6 * MB, wer("s3", "A"));
    expect(await offen(drei)).toBe(true);
    const fremd = await rumpfPlatz(6 * MB, wer("s4", "B"));
    expect(fremd).not.toBeNull();
    eins.frei();
    expect(await drei).not.toBeNull();
    zwei.frei(); fremd.frei();
  });

  it("Empfang: je Sitzung höchstens zwei zugleich", async () => {
    const a = await rumpfPlatz(MB, wer("s")), b = await rumpfPlatz(MB, wer("s"));
    const c = rumpfPlatz(MB, wer("s"));
    expect(await offen(c)).toBe(true);
    a.frei();
    (await c).frei(); b.frei();
  });

  it("Absage nach der Wartezeit, bei voller Reihe und beim Auflegen — nichts bleibt belegt", async () => {
    RUMPFGRENZE.empfangBytes = 6 * MB;
    RUMPFGRENZE.warteMs = 30;
    const a = await rumpfPlatz(6 * MB, wer("a"));
    expect(await rumpfPlatz(6 * MB, wer("b"))).toBeNull();
    RUMPFGRENZE.warteMs = 5000;
    const weg = new AbortController();
    const c = rumpfPlatz(6 * MB, { ...wer("c"), abbruch: weg.signal });
    weg.abort();
    expect(await c).toBeNull();
    RUMPFGRENZE.reiheMax = 0;
    expect(await rumpfPlatz(6 * MB, wer("d"))).toBeNull();
    a.frei();
    expect(rumpfgrenzeStand().empfang).toEqual({ belegt: 0, wartend: 0 });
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

describe("Server: große Rümpfe bekannter Sitzungen warten", { timeout: 60000 }, () => {
  const token = "merkmal-nur-zum-pruefen";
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
    await getStore({ name: "centric-sitzungen", consistency: "strong" })
      .setJSON(`t:${createHash("sha256").update(token).digest("hex")}`, { bestand: "raum-rg", mandantId: "m1" });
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

  /** Anfrage an einen Weg der Anmeldung; `ganz` falsch: Kopf und ein Byte, der Rest bleibt aus. */
  const anfrage = (bytes, ganz = true) => {
    let status;
    const q = http.request({ host: "127.0.0.1", port, path: "/api/anmelden", method: "POST", agent: false,
      headers: { origin: `http://127.0.0.1:${port}`, "content-type": "application/json", "content-length": bytes,
        authorization: `Bearer ${token}` } });
    q.on("error", () => {});
    status = new Promise((r) => q.on("response", (a) => { a.resume(); r(a.statusCode); }));
    if (ganz) q.end(Buffer.alloc(bytes, 0x20)); else q.write(" ");
    return { q, status };
  };
  const kurz = (p) => Promise.race([p, new Promise((r) => setTimeout(() => r("wartet"), 500))]);

  it("der dritte große Rumpf derselben Sitzung wartet und läuft, sobald ein Platz frei wird; kleine laufen weiter", async () => {
    const a = anfrage(MB, false), b = anfrage(MB, false);
    await new Promise((r) => setTimeout(r, 300));
    const c = anfrage(MB);
    expect(await kurz(c.status)).toBe("wartet");
    expect(await anfrage(1000).status).toBe(400);
    a.q.destroy();
    expect(await c.status).toBe(400);
    b.q.destroy();
    expect(await anfrage(MB).status).toBe(400);
  });
});

describe("Oberfläche: Speichern bei Auslastung", () => {
  const belegt = { status: 503, daten: { code: "SPEICHERN_BELEGT" }, retryAfter: "2" };

  it("wiederholt höchstens zweimal nach Retry-After und gibt sonst die Absage weiter", async () => {
    const { speichernMitWiederholung } = await import("../src/speicher.js");
    const warten = vi.fn(async () => {});
    let n = 0;
    expect((await speichernMitWiederholung(async () => (++n < 2 ? belegt : { status: 200 }), { warten, zufall: () => 0 })).status).toBe(200);
    expect(warten.mock.calls).toEqual([[2000]]);
    n = 0;
    expect(await speichernMitWiederholung(async () => { n += 1; return belegt; }, { warten })).toBe(belegt);
    expect(n).toBe(3);
  });

  it("wiederholt weder andere Absagen noch nach geänderter Lage", async () => {
    const { speichernMitWiederholung } = await import("../src/speicher.js");
    const warten = vi.fn(async () => {});
    for (const r of [{ status: 503, daten: { code: "SPEICHERN_GESTOPPT" } }, { status: 409, daten: {} }])
      expect(await speichernMitWiederholung(async () => r, { warten })).toBe(r);
    expect(await speichernMitWiederholung(async () => belegt, { warten, darf: () => false })).toBe(belegt);
    expect(warten).not.toHaveBeenCalled();
  });
});
