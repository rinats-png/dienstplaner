/* ==========================================================================
   S-8 Nachtrag (Konzept S-1, Befund centric-spur): die Spur nicht destruktiv datensparsamer machen.

     P1  Ohne CENTRIC_PFEFFER wird die Herkunft verworfen (bisher ungesalzener SHA-256, auf 64 Bit gekürzt — über alle
         IPv4-Adressen umkehrbar). Mit Pfeffer wie bisher das HMAC-Kürzel (16 Hex).
     P2  Keine Klarnamen von Verwaltern oder Betreiber in Zeilen zum zweiten Faktor und zum Verwalter
         (server/funktionen/einrichten.mjs): dort steht die Verwalterkennung, nie `wer.name` oder `body.neuerName`.
   Die tägliche 30-Tage-Löschung bleibt aus (destruktiv erst nach Freigabe, S-8).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

describe("P1 — Herkunft ohne Pfeffer verwerfen", () => {
  let wurzel, S, spur;
  const zeilen = async () => {
    const out = [];
    for (const b of (await spur().list()).blobs) out.push(await spur().get(b.key, { type: "json" }));
    return out;
  };
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-spur-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    const { getStore } = await import("../server/lib/ablage.mjs");
    spur = () => getStore({ name: "centric-spur" });
    S = await import("../server/lib/schutz.mjs");
  });
  afterAll(async () => { delete process.env.CENTRIC_PFEFFER; await rm(wurzel, { recursive: true, force: true }); });

  it("ohne Pfeffer keine Herkunft, mit Pfeffer HMAC-Kürzel", async () => {
    delete process.env.CENTRIC_PFEFFER;
    expect(await S.protokoll("probe", "k", "ohne", undefined, { rolle: "leitung", herkunft: "203.0.113.7" })).toBe(true);
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    expect(await S.protokoll("probe", "k", "mit", undefined, { rolle: "leitung", herkunft: "203.0.113.7" })).toBe(true);
    const z = await zeilen();
    const ohne = z.find((x) => x.ausgang === "ohne"), mit = z.find((x) => x.ausgang === "mit");
    expect(ohne.rolle).toBe("leitung");
    expect(ohne.herkunft).toBeUndefined();
    expect(mit.herkunft).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("P2 — keine Klarnamen in Zeilen zum zweiten Faktor und zum Verwalter", () => {
  it("einrichten.mjs schreibt die Verwalterkennung, nie den Namen", async () => {
    const q = await readFile("server/funktionen/einrichten.mjs", "utf8");
    const aufrufe = q.split(/(?=await protokoll\()/).slice(1).map((t) => t.slice(0, t.indexOf(");") + 2));
    expect(aufrufe.length).toBeGreaterThan(10);
    for (const a of aufrufe) {
      expect(a, a).not.toMatch(/wer\.name|body\.neuerName/);
    }
    expect(q).toMatch(/verwalterKennung\(wer\)/);
  });
});
