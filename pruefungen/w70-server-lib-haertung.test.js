/* W70-SERVER-LIB-HAERTUNG: Regressionstests für adressen, rumpfgrenze, codes, aenderungsstand und sitzungen. */
import { describe, it, expect, afterEach } from "vitest";
import { randomBytes } from "node:crypto";
import { mailBrauchbar } from "../server/lib/adressen.mjs";
import { RUMPFGRENZE, rumpfPlatz, rumpfgrenzeStand } from "../server/lib/rumpfgrenze.mjs";
import { findeKonto, umschluesseln } from "../server/lib/codes.mjs";
import { standSchreiben, standFuerAuskunft, STAND_VERSION } from "../server/lib/aenderungsstand.mjs";
import { merkmalAus } from "../server/lib/sitzungen.mjs";

const alterPfeffer = process.env.CENTRIC_PFEFFER;
afterEach(() => {
  if (alterPfeffer === undefined) delete process.env.CENTRIC_PFEFFER;
  else process.env.CENTRIC_PFEFFER = alterPfeffer;
});

describe("W70-SERVER-LIB-HAERTUNG", () => {
  it("adressen.mailBrauchbar weist Nicht-Strings, Steuerzeichen und doppelte Domänenpunkte ab", () => {
    expect(mailBrauchbar({ toString: () => "max@example.org" })).toBe(false);
    expect(mailBrauchbar("max\u0000@example.org")).toBe(false);
    expect(mailBrauchbar("max@example.org\u007F")).toBe(false);
    expect(mailBrauchbar("max@a..de")).toBe(false);
    expect(mailBrauchbar("max.mueller+tag@example.org")).toBe(true);
  });

  it("rumpfgrenze weist NaN/negative Bytes ab und entfernt wartende Einträge bei frei()", async () => {
    const vorher = rumpfgrenzeStand().bytes;
    const p1 = rumpfPlatz({ betrieb: "w70-a" });
    expect(p1.empfangen(NaN)).toBe(false);
    expect(p1.empfangen(-10)).toBe(false);
    expect(p1.empfangen(Infinity)).toBe(false);
    expect(rumpfgrenzeStand().bytes).toBe(vorher);
    p1.frei();

    // Queue-Bereinigung bei frei() während des Wartens (Budget klein setzen, damit wartend wirklich wartet)
    const alteGrenze = RUMPFGRENZE.heapGrenze;
    RUMPFGRENZE.heapGrenze = 80 * 1024 * 1024;
    const gross = rumpfPlatz({ betrieb: "w70-q" });
    const wartend = rumpfPlatz({ betrieb: "w70-q2" });
    try {
      expect(gross.empfangen(10 * 1024 * 1024)).toBe(true);
      expect(await gross.verarbeiten()).toBe(true);
      expect(wartend.empfangen(10 * 1024 * 1024)).toBe(true);
      const pr = wartend.verarbeiten();
      expect(rumpfgrenzeStand().wartend).toBe(1);
      wartend.frei();
      expect(await pr).toBe(false);
      expect(rumpfgrenzeStand().wartend).toBe(0);
    } finally {
      wartend.frei();
      gross.frei();
      RUMPFGRENZE.heapGrenze = alteGrenze;
    }
    expect(rumpfgrenzeStand().bytes).toBe(vorher);
  });

  it("codes.findeKonto/umschluesseln sind gegen Prototyp-Schlüssel und Nicht-Objekte geschützt", () => {
    process.env.CENTRIC_PFEFFER = randomBytes(16).toString("hex");
    expect(findeKonto(null, "CODE")).toEqual({ eintrag: null, schluessel: null, umschluesseln: false });
    expect(umschluesseln({}, "CODE", "toString")).toBe(false);
    expect(umschluesseln(Object.create({ inherited: { rolle: "betreiber" } }), "CODE", "inherited")).toBe(false);
  });

  it("aenderungsstand weist NaN-Zeit beim Schreiben und ferne Zukunftszeit in standFuerAuskunft ab", async () => {
    let geschrieben = false;
    const store = {
      async setJSON() { geschrieben = true; },
      async get() {
        return { v: STAND_VERSION, raum: "r1", person: "p1", betrieb: "m1", art: "eigen", am: "2099-01-01T00:00:00.000Z" };
      },
    };
    const ok = await standSchreiben(store, { raum: "r1", person: "p1", betrieb: "m1", art: "eigen" },
      { von: "2026-12-01", bis: "2026-12-01", personen: ["p1"], zeilen: [] }, NaN);
    expect(ok).toBe(false);
    expect(geschrieben).toBe(false);
    expect(await standFuerAuskunft(store, "r1", "p1", "m1", Date.parse("2026-12-19T00:00:00.000Z"))).toBeNull();
  });

  it("sitzungen.merkmalAus stürzt bei Nicht-String-Authorization-Header nicht ab", () => {
    expect(merkmalAus({ headers: { get: () => ["Bearer x"] } })).toBeNull();
    expect(merkmalAus({ headers: { get: () => 123 } })).toBeNull();
    expect(merkmalAus({ headers: { get: () => "Bearer abc" } })).toBe("abc");
  });
});
