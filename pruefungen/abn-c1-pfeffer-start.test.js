// ABN-C1: Start in der Auslieferung ohne CENTRIC_PFEFFER wird verweigert.
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pfefferStartFehler, pfefferAltPruefen } from "../server/lib/umgebung.mjs";

describe("ABN-C1 pfefferStartFehler", () => {
  it("Produktion ohne, leerer oder nur Leerraum-Pfeffer: Fehler", () => {
    for (const p of [undefined, "", "  ", "\n"]) expect(pfefferStartFehler({ NODE_ENV: "production", CENTRIC_PFEFFER: p })).toMatch(/CENTRIC_PFEFFER/);
    expect(pfefferStartFehler({ NODE_ENV: " Production " })).not.toBeNull();
  });
  it("Produktion mit Pfeffer, Entwicklung und Test ohne: kein Fehler", () => {
    expect(pfefferStartFehler({ NODE_ENV: "production", CENTRIC_PFEFFER: "x" })).toBeNull();
    expect(pfefferStartFehler({ NODE_ENV: "development" })).toBeNull();
    expect(pfefferStartFehler({ NODE_ENV: "test" })).toBeNull();
  });
  it("der Fehlertext enthält nie den Wert", () => {
    expect(pfefferStartFehler({ NODE_ENV: "production", CENTRIC_PFEFFER: "" })).not.toMatch(/geheim/);
  });
  it("OP-13 PR-3: CENTRIC_PFEFFER_ALT ungesetzt = 0 Änderung; gesetzt = gültig & verschieden oder fail-closed", () => {
    expect(pfefferAltPruefen({ NODE_ENV: "production", CENTRIC_PFEFFER: "x" })).toEqual({
      aktiv: false, ok: true, wert: null, fehler: null,
    });
    expect(pfefferStartFehler({ NODE_ENV: "production", CENTRIC_PFEFFER: "aktiv-geheim-1", CENTRIC_PFEFFER_ALT: "alt-geheim-2" })).toBeNull();
    for (const bad of [
      { NODE_ENV: "production", CENTRIC_PFEFFER: "aktiv-geheim-1", CENTRIC_PFEFFER_ALT: "" },
      { NODE_ENV: "production", CENTRIC_PFEFFER: "aktiv-geheim-1", CENTRIC_PFEFFER_ALT: "   " },
      { NODE_ENV: "production", CENTRIC_PFEFFER: "aktiv-geheim-1", CENTRIC_PFEFFER_ALT: " alt-geheim-2 " },
      { NODE_ENV: "production", CENTRIC_PFEFFER: "aktiv-geheim-1", CENTRIC_PFEFFER_ALT: "alt-geheim-2\n" },
      { NODE_ENV: "production", CENTRIC_PFEFFER: "gleicher-wert", CENTRIC_PFEFFER_ALT: "gleicher-wert" },
      { NODE_ENV: "test", CENTRIC_PFEFFER: "gleicher-wert", CENTRIC_PFEFFER_ALT: "gleicher-wert" },
      { NODE_ENV: "test", CENTRIC_PFEFFER_ALT: "nur-alt-gesetzt" },
    ]) {
      const f = pfefferStartFehler(bad);
      expect(f).toMatch(/CENTRIC_PFEFFER_ALT/);
      expect(f).not.toContain("aktiv-geheim-1");
      expect(f).not.toContain("alt-geheim-2");
      expect(f).not.toContain("gleicher-wert");
      expect(f).not.toContain("nur-alt-gesetzt");
    }
  });
});

describe("ABN-C1 server.mjs", () => {
  it("NODE_ENV=production ohne Pfeffer: Exit 1, Meldung, kein Port, Ablage unberührt", () => {
    const d = mkdtempSync(path.join(tmpdir(), "abn-c1-"));
    try {
      const r = spawnSync(process.execPath, ["server.mjs"], {
        cwd: path.resolve(import.meta.dirname, ".."), encoding: "utf8", timeout: 60_000,
        env: { PATH: process.env.PATH, NODE_ENV: "production", CENTRIC_DATEN: d, PORT: "0", CENTRIC_LAUSCHADRESSE: "127.0.0.1" },
      });
      expect(r.status).toBe(1);
      expect(r.stderr).toMatch(/CENTRIC_PFEFFER fehlt.*Start verweigert/);
      expect(r.stdout).not.toMatch(/lauscht|listening/i);
      expect(readdirSync(d)).toEqual([]);   // Ablage unberührt
    } finally { rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
  });
});
