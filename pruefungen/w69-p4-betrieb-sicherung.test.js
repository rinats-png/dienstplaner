/* ==========================================================================
   W69-P4-BETRIEB-UND-SICHERUNG — Regressionstests für Betriebswerkzeuge,
   Löschbuch, Sicherungsschlüssel-Ablauf und Betreiber-Runbook.
   ========================================================================== */
// zeit-ok: feste Stichtage und synthetische Testdaten.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { sicherungsschluesselAblauf } from "../server/lib/sicherungsschluessel-ablauf.mjs";
import { loeschbuchNeu, eintragAnhaengen, loeschbuchSiegel, loeschbuchPruefen, LoeschbuchFehler } from "../server/lib/loeschbuch.mjs";
import { main as zaehlvorschauMain, AUSGANG as ZV_AUSGANG } from "../werkzeug/datenschutzlauf-zaehlvorschau.mjs";
import { main as erkennungMain, AUSGANG as EK_AUSGANG } from "../werkzeug/erkennung-gestrandete-betriebe.mjs";
import { ankerInitialisieren, AUSGANG as AI_AUSGANG } from "../werkzeug/anker-initialisieren.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const T0 = Date.UTC(2026, 11, 19, 12, 0, 0);
const TAG = 86_400_000;

function speicherAus(daten) {
  const map = new Map(Object.entries(daten));
  return {
    async get(key, opt) {
      if (!map.has(key)) return null;
      const val = map.get(key);
      return opt && opt.type === "json" ? structuredClone(val) : JSON.stringify(val);
    },
    async list({ prefix = "" } = {}) {
      const blobs = [...map.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key }));
      return { blobs, directories: [] };
    },
  };
}

describe("W69-P4: sicherungsschluessel-ablauf — fail-closed bei defektem bis", () => {
  it.each(["", "   ", false, true, [], "2026-12-19"])("nicht-numerisches sk.bis (%j) meldet stufe „unbekannt“ statt „abgelaufen“", async (badBis) => {
    const ablage = speicherAus({
      "schluessel:epoche": { epoche: "ep1", seit: new Date(T0).toISOString() },
      "sk:abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890": {
        bestand: "raum1",
        mandantId: "m1",
        zweck: "datensicherung",
        angelegt: new Date(T0 - TAG).toISOString(),
        epoche: "ep1",
        ersteller: "p1",
        bis: badBis,
      },
    });
    const erg = await sicherungsschluesselAblauf({ ablage, jetzt: () => T0 });
    expect(erg.ok).toBe(true);
    expect(erg.stufe).toBe("unbekannt");
    expect(erg.betriebe[0].grund).toBe("schluessel-defekt");
  });

  it("numerisch abgelaufenes sk.bis wird weiter als unterbrochen erkannt", async () => {
    const ablage = speicherAus({
      "schluessel:epoche": { epoche: "ep1", seit: new Date(T0).toISOString() },
      "sk:1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef": {
        bestand: "raum1",
        mandantId: "m1",
        zweck: "datensicherung",
        angelegt: new Date(T0 - 10 * TAG).toISOString(),
        epoche: "ep1",
        ersteller: "p1",
        bis: T0 - 1000,
      },
    });
    const erg = await sicherungsschluesselAblauf({ ablage, jetzt: () => T0 });
    expect(erg.ok).toBe(true);
    expect(erg.stufe).toBe("unterbrochen");
  });
});

describe("W69-P4: CLI-Eingabeprüfungen (Zählvorschau, Erkennung, Anker)", () => {
  it("datenschutzlauf-zaehlvorschau weist leeren Pfad, fehlendes --stichtag und 2025-02-29 ab", async () => {
    const fehler = [];
    const io = { aus: () => {}, fehler: (s) => fehler.push(s), env: {} };
    expect(await zaehlvorschauMain([""], io)).toBe(ZV_AUSGANG.FEHLER);
    expect(await zaehlvorschauMain(["   "], io)).toBe(ZV_AUSGANG.FEHLER);
    expect(await zaehlvorschauMain(["./irgendwo", "--stichtag"], io)).toBe(ZV_AUSGANG.FEHLER);
    expect(await zaehlvorschauMain(["./irgendwo", "--stichtag", "2025-02-29"], io)).toBe(ZV_AUSGANG.FEHLER);
  });

  it("erkennung-gestrandete-betriebe weist ungültige Kalendertage bei --stichtag ab", async () => {
    const fehler = [];
    const io = { aus: () => {}, fehler: (s) => fehler.push(s), env: {} };
    expect(await erkennungMain(["--sicherung", "./irgendwo", "--stichtag", "2025-02-29"], io)).toBe(EK_AUSGANG.ABGELEHNT);
    expect(await erkennungMain(["--sicherung", "./irgendwo", "--stichtag", "2026-13-45"], io)).toBe(EK_AUSGANG.ABGELEHNT);
    expect(fehler.some((m) => /Kalendertag/.test(m))).toBe(true);
  });

  it("ankerInitialisieren weist überlappende Verzeichnisse und leeren Pfeffer mit exit 2 ab", async () => {
    const store = speicherAus({});
    const ueber = await ankerInitialisieren({
      store,
      datenVerz: "/tmp/w69-anker-test/daten",
      zustandVerz: "/tmp/w69-anker-test/daten/zustand",
      pfeffer: "synthetischer-pfeffer-0123456789",
    });
    expect(ueber.ok).toBe(false);
    expect(ueber.exitCode).toBe(AI_AUSGANG.KONFIG_FEHLER);

    const leerPfeffer = await ankerInitialisieren({
      store,
      datenVerz: "/tmp/w69-anker-test/daten",
      zustandVerz: "/tmp/w69-anker-test/zustand",
      pfeffer: "   ",
    });
    expect(leerPfeffer.ok).toBe(false);
    expect(leerPfeffer.exitCode).toBe(AI_AUSGANG.KONFIG_FEHLER);
  });
});

describe("W69-P4: Löschbuch-Kette & Runbook-Check", () => {
  it("eintragAnhaengen ist idempotent und loeschbuchPruefen erkennt Manipulation / falschen Pfeffer", () => {
    const pfeffer = "test-pfeffer-loeschbuch-0123456789";
    const buch = loeschbuchNeu();
    expect(eintragAnhaengen(buch, { art: "person", raum: "r1", mandantId: "m1", personId: "p1" }, "2026-12-19", pfeffer)).toBe(true);
    expect(eintragAnhaengen(buch, { art: "person", raum: "r1", mandantId: "m1", personId: "p1" }, "2026-12-19", pfeffer)).toBe(false);
    buch.siegel = loeschbuchSiegel(buch, pfeffer);

    expect(() => loeschbuchPruefen(buch, pfeffer)).not.toThrow();
    expect(() => loeschbuchPruefen(buch, "anderer-pfeffer")).toThrow(LoeschbuchFehler);

    const manipuliert = structuredClone(buch);
    manipuliert.eintraege[0].am = "2026-12-20";
    expect(() => loeschbuchPruefen(manipuliert, pfeffer)).toThrow(LoeschbuchFehler);
  });

  it("Betreiber-Runbook existiert ohne harte lokale Pfade", () => {
    const text = readFileSync(path.join(WURZEL, "docs/betrieb/P4-BETRIEBSMASSNAHMEN-2026-12-19.md"), "utf8");
    expect(text).toContain("P0-E1");
    expect(text).toContain("erstleitung-streng");
    expect(text).toContain("A32");
    expect(text).toContain("anker-initialisieren.mjs");
    expect(text).not.toContain("/home/");
    expect(text).not.toContain(["centric", "-vps"].join(""));
    expect(text).not.toContain(["centric", "-vertraulich"].join(""));
  });
});
