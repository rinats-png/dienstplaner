/* ==========================================================================
   FB1-03 — Regressionstest für CENTRIC_AUSFALLKETTE_AN / CENTRIC_AUSFALLKETTE_TAKT_MS

   Prüft:
   - Default von AUSFALLKETTE_AN bleibt strikt false (fail-closed)
   - CENTRIC_AUSFALLKETTE_AN wirkt nur bei exakt "true"
   - Abwärtskompatibler Alt-Fallback AUSFALLKETTE_AN greift nur bei ungesetztem
     CENTRIC_AUSFALLKETTE_AN (explizites false/leer/ungültig überschreibt Fallback)
   - ausfallketteTaktMs wirkt nur im QA-Modus (CENTRIC_QA_MODUS=1), klemmt
     auf 200..30000 ms (Vorgabe 500 ms), sonst fest 30000 ms; Alt-Fallback nur
     bei ungesetztem CENTRIC_AUSFALLKETTE_TAKT_MS
   - Manifest-Parität: RELEASE-SCHALTER.json, .env.example, haertung-soll.json,
     BETRIEBSHANDBUCH.md und server.mjs
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  AUSFALLKETTE_AN,
  ausfallketteMasterAn,
  ausfallketteTaktMs,
} from "../server/lib/ausfallkette.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");

describe("FB1-03: CENTRIC_AUSFALLKETTE_AN & CENTRIC_AUSFALLKETTE_TAKT_MS", () => {
  it("lässt AUSFALLKETTE_AN im Standard fail-closed auf false", () => {
    expect(AUSFALLKETTE_AN).toBe(false);
    expect(ausfallketteMasterAn({})).toBe(false);
    expect(ausfallketteMasterAn(null)).toBe(false);
    expect(ausfallketteMasterAn(undefined)).toBe(false);
  });

  it("aktiviert CENTRIC_AUSFALLKETTE_AN ausschließlich bei exakt \"true\"", () => {
    expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "true" })).toBe(true);
    for (const wert of ["false", "", "TRUE", "True", " true", "true ", "1", "0", "ja", "an", "yes"]) {
      expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: wert }), JSON.stringify(wert)).toBe(false);
    }
  });

  it("nutzt Alt-Fallback AUSFALLKETTE_AN nur bei ungesetztem CENTRIC_AUSFALLKETTE_AN", () => {
    expect(ausfallketteMasterAn({ AUSFALLKETTE_AN: "true" })).toBe(true);
    for (const wert of ["false", "", "TRUE", "1", " true", "true "]) {
      expect(ausfallketteMasterAn({ AUSFALLKETTE_AN: wert }), JSON.stringify(wert)).toBe(false);
    }
    // Explizit gesetztes CENTRIC_AUSFALLKETTE_AN gewinnt immer (fail-closed bei Abweichung).
    for (const wert of ["false", "", "TRUE", "1"]) {
      expect(
        ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: wert, AUSFALLKETTE_AN: "true" }),
        `CENTRIC=${JSON.stringify(wert)}`,
      ).toBe(false);
    }
    expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "true", AUSFALLKETTE_AN: "false" })).toBe(true);
  });

  it("ermittelt ausfallketteTaktMs fail-closed mit QA-Klemme und Alt-Fallback", () => {
    expect(ausfallketteTaktMs({})).toBe(30_000);
    expect(ausfallketteTaktMs({ CENTRIC_AUSFALLKETTE_TAKT_MS: "250" })).toBe(30_000);
    expect(ausfallketteTaktMs({ AUSFALLKETTE_TAKT_MS: "250" })).toBe(30_000);
    expect(ausfallketteTaktMs({ CENTRIC_QA_MODUS: "0", CENTRIC_AUSFALLKETTE_TAKT_MS: "250" })).toBe(30_000);
    expect(ausfallketteTaktMs({ CENTRIC_QA_MODUS: "1" })).toBe(500);
    expect(ausfallketteTaktMs({ CENTRIC_QA_MODUS: "1", CENTRIC_AUSFALLKETTE_TAKT_MS: "250" })).toBe(250);
    expect(ausfallketteTaktMs({ CENTRIC_QA_MODUS: "1", CENTRIC_AUSFALLKETTE_TAKT_MS: "50" })).toBe(200);
    expect(ausfallketteTaktMs({ CENTRIC_QA_MODUS: "1", CENTRIC_AUSFALLKETTE_TAKT_MS: "90000" })).toBe(30_000);
    expect(ausfallketteTaktMs({ CENTRIC_QA_MODUS: "1", CENTRIC_AUSFALLKETTE_TAKT_MS: "ungueltig" })).toBe(500);
    // Alt-Fallback nur bei ungesetztem CENTRIC_AUSFALLKETTE_TAKT_MS.
    expect(ausfallketteTaktMs({ CENTRIC_QA_MODUS: "1", AUSFALLKETTE_TAKT_MS: "350" })).toBe(350);
    expect(ausfallketteTaktMs({
      CENTRIC_QA_MODUS: "1",
      CENTRIC_AUSFALLKETTE_TAKT_MS: "400",
      AUSFALLKETTE_TAKT_MS: "250",
    })).toBe(400);
    expect(ausfallketteTaktMs({
      CENTRIC_QA_MODUS: "1",
      CENTRIC_AUSFALLKETTE_TAKT_MS: "",
      AUSFALLKETTE_TAKT_MS: "250",
    })).toBe(500);
  });

  it("hält RELEASE-SCHALTER.json, .env.example, haertung-soll.json, Handbuch und server.mjs konsistent", () => {
    const schalter = JSON.parse(lies("docs/acc45/RELEASE-SCHALTER.json")).variablen;
    expect(schalter.CENTRIC_AUSFALLKETTE_AN?.klasse).toBe("schalter-aus");
    expect("werteform" in schalter.CENTRIC_AUSFALLKETTE_AN).toBe(false);
    expect(schalter.CENTRIC_AUSFALLKETTE_TAKT_MS?.klasse).toBe("konfiguration");

    const envBeispiel = lies(".env.example");
    expect(envBeispiel).toContain("# CENTRIC_AUSFALLKETTE_AN=false");
    expect(envBeispiel).toContain("# CENTRIC_AUSFALLKETTE_TAKT_MS=30000");
    expect(envBeispiel).not.toMatch(/^\s*(CENTRIC_)?AUSFALLKETTE_(AN|TAKT_MS)=/m);

    const soll = JSON.parse(lies("deploy/haertung-soll.json")).umgebung;
    expect(soll).toContain("CENTRIC_AUSFALLKETTE_AN");
    expect(soll).toContain("CENTRIC_AUSFALLKETTE_TAKT_MS");
    expect(soll).not.toContain("AUSFALLKETTE_AN");
    expect(soll).not.toContain("AUSFALLKETTE_TAKT_MS");

    const handbuch = lies("docs/BETRIEBSHANDBUCH.md");
    expect(handbuch).toContain("| `CENTRIC_AUSFALLKETTE_AN` |");
    expect(handbuch).toContain("| `CENTRIC_AUSFALLKETTE_TAKT_MS` |");

    const serverQuelle = lies("server.mjs");
    expect(serverQuelle).toContain("ausfallketteTaktMs(process.env)");
    expect(serverQuelle).not.toContain("process.env.AUSFALLKETTE_TAKT_MS");
  });
});
