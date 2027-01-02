/* ==========================================================================
   FB5-17 — Regressionstest: unverzerrte Code-Erzeugung mit crypto.randomInt

   Prüft:
     1. einrichten.mjs und starten.mjs nutzen crypto.randomInt(26) statt
        randomBytes(4) + Modulo (kein Modulo-Bias 256 % 26).
     2. Jeder erzeugte Code hat genau 3 Blöcke à 4 Zeichen aus dem
        26-Zeichen-Alphabet ACDEFGHJKLMNPQRTUVWXY34679 (12 randomInt-Aufrufe
        je Code, inkl. Randwerten 0 -> „A“ und 25 -> „9“).
     3. Statisch: kein randomBytes und kein Modulo auf alphabet in beiden Dateien.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mitEinw, TESTSTAND } from "./hilfen/einwilligung.mjs";

const cryptoSpion = vi.hoisted(() => ({ fn: null }));
vi.mock("node:crypto", async (importOriginal) => {
  const real = await importOriginal();
  const fn = vi.fn((...args) => real.randomInt(...args));
  cryptoSpion.fn = fn;
  return { ...real, randomInt: fn };
});

const WIRT = "127.0.0.1:3000";
const ADMIN = "fb5-17-admin-schluessel-0123456789abcdef";
const ALPHABET = "ACDEFGHJKLMNPQRTUVWXY34679";
const CODE_MUSTER = /^[ACDEFGHJKLMNPQRTUVWXY34679]{4}-[ACDEFGHJKLMNPQRTUVWXY34679]{4}-[ACDEFGHJKLMNPQRTUVWXY34679]{4}$/;

let wurzel, getStore, starten, einrichten, standFuerPruefungen;
let ipNr = 0;
const nextIp = () => `10.51.${Math.floor(++ipNr / 250) + 1}.${(ipNr % 250) + 1}`;

function reqStarten(rumpf) {
  return new Request(`http://${WIRT}/starten`, {
    method: "POST",
    headers: {
      host: WIRT,
      origin: `http://${WIRT}`,
      "content-type": "application/json",
      "x-forwarded-for": nextIp(),
    },
    body: JSON.stringify(mitEinw(rumpf)),
  });
}

function reqEinrichten(rumpf) {
  return new Request(`http://${WIRT}/einrichten`, {
    method: "POST",
    headers: {
      host: WIRT,
      origin: `http://${WIRT}`,
      "content-type": "application/json",
      "x-forwarded-for": nextIp(),
    },
    body: JSON.stringify({ verwaltung: ADMIN, ...rumpf }),
  });
}

describe("FB5-17 — Code-Erzeugung ohne Modulo-Bias", () => {
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-fb5-17-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-fb5-17-nur-fuer-pruefung-0123456789";
    process.env.CENTRIC_ADMIN = ADMIN;
    process.env.CENTRIC_SELBSTSTART = "true";
    delete process.env.CENTRIC_SELBSTSTART_PERSONENGEBUNDEN;

    ({ getStore } = await import("../server/lib/ablage.mjs"));
    ({ standFuerPruefungen } = await import("../server/lib/einwilligung.mjs"));
    starten = (await import("../server/funktionen/starten.mjs")).default;
    einrichten = (await import("../server/funktionen/einrichten.mjs")).default;
  });

  afterAll(async () => {
    delete process.env.CENTRIC_SELBSTSTART;
    delete process.env.CENTRIC_SELBSTSTART_PERSONENGEBUNDEN;
    delete process.env.CENTRIC_ADMIN;
    standFuerPruefungen(TESTSTAND);
    await rm(wurzel, { recursive: true, force: true });
  });

  beforeEach(async () => {
    cryptoSpion.fn.mockClear();
    const takt = getStore({ name: "centric-takt", consistency: "strong" });
    const { blobs } = await takt.list({});
    for (const b of blobs) await takt.delete(b.key).catch(() => {});
  });

  it("statisch: einrichten.mjs und starten.mjs nutzen randomInt ohne randomBytes/Modulo", () => {
    for (const rel of ["../server/funktionen/einrichten.mjs", "../server/funktionen/starten.mjs"]) {
      const q = readFileSync(new URL(rel, import.meta.url), "utf8");
      expect(q, rel).toContain("randomInt(alphabet.length)");
      expect(q, rel).not.toMatch(/\brandomBytes\b/);
      expect(q, rel).not.toMatch(/%\s*alphabet\.length/);
    }
  });

  it("einrichten.mjs erzeugt Code über 12 Aufrufe randomInt(26) inkl. Randwerten", async () => {
    const werte = [0, 25, 0, 25, 1, 2, 3, 4, 24, 23, 22, 21];
    const erwarteterCode = werte.map((i) => ALPHABET[i]).join("")
      .replace(/^(.{4})(.{4})(.{4})$/, "$1-$2-$3");
    for (const w of werte) cryptoSpion.fn.mockImplementationOnce(() => w);

    const res = await einrichten(reqEinrichten({ name: "BiasTest", bestand: "neu", rolle: "betreiber" }));
    expect(res.status).toBe(200);
    const daten = await res.json();
    expect(daten.zugangscode).toBe(erwarteterCode);
    expect(daten.zugangscode).toMatch(CODE_MUSTER);
    expect(cryptoSpion.fn).toHaveBeenCalledTimes(12);
    expect(cryptoSpion.fn.mock.calls.every((args) => args.length === 1 && args[0] === ALPHABET.length)).toBe(true);
  });

  it("starten.mjs erzeugt jeden Zugangscode über randomInt(26)", async () => {
    const res = await starten(reqStarten({
      name: "BiasStart GmbH",
      branche: "pflege",
      email: "bias@example.org",
      land: "HE",
      rollen: ["subplaner"],
    }));
    expect(res.status).toBe(200);
    const daten = await res.json();
    expect(daten.zugaenge).toHaveLength(3);
    for (const z of daten.zugaenge) expect(z.code).toMatch(CODE_MUSTER);
    expect(cryptoSpion.fn).toHaveBeenCalledTimes(3 * 12);
    expect(cryptoSpion.fn.mock.calls.every((args) => args.length === 1 && args[0] === ALPHABET.length)).toBe(true);
  });
});
