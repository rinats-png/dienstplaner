/* ==========================================================================
   W05 Step 2 — Restliche technisch lösbare Visionslücken:
     - W4: Doku-Drift INTELLIGENCE.md (Fassung 6 -> Fassung 7, D-24/F13/F16/F17/F18)
     - W5: w5SperrKlassifikation() trennt gesetzliche Sperren (fail-closed)
           sauber von warnenden E-19-Regeln (ohne Aufweichung)
     - F4/F11/F12 & Opt-in-Bereitschaft (alle Standardschalter konservativ AUS,
       extern blockierte Rechts-/UG-Flags unberührt)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BEFUND_KATALOG, w5SperrKlassifikation } from "../server/lib/bestaetigungen.mjs";
import { optInBereitschaft } from "../server/lib/schalter.mjs";
import { NACHTLAUF_FUNKTIONEN, erzeugeBatchNachtlauf } from "../server/lib/intelligence/funktionen/batch-nachtlauf.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("W05 Step 2: W4 Doku-Drift, W5 Klassifikation & Opt-in-Bereitschaft", () => {
  it("W4: docs/intelligence/INTELLIGENCE.md verweist auf Fassung 7 und F13/F16/F17/F18", () => {
    const doc = readFileSync(path.join(WURZEL, "docs/intelligence/INTELLIGENCE.md"), "utf8");
    expect(doc).toContain("Fassung 7, 16.10.2026");
    expect(doc).toContain("D-24 geändert");
    for (const f of ["F13", "F16", "F17", "F18"]) expect(doc).toContain(f);
    expect(doc).not.toContain("F13 (Optimierer) bleibt ein eigenes spätes Projekt");
  });

  it("W5: w5SperrKlassifikation() bildet BEFUND_KATALOG exakt und fail-closed ab", () => {
    const k = w5SperrKlassifikation();
    expect(k.anzahlSperrend + k.anzahlWarnend).toBe(Object.keys(BEFUND_KATALOG).length);
    for (const e of k.gesetzlichSperrend) {
      expect(e.stufe, e.id).toBe("recht");
      expect(BEFUND_KATALOG[e.id].sperrt).toBe(true);
    }
    for (const e of k.warnendMitBestaetigung) {
      expect(BEFUND_KATALOG[e.id].sperrt).not.toBe(true);
    }
    // Gesetzliche Kernverbote bleiben unverändert sperrend.
    for (const id of ["ruhezeitGesetz", "bewachungNachweis", "kompetenz", "bestand", "schutz"]) {
      expect(BEFUND_KATALOG[id].sperrt, id).toBe(true);
    }
  });

  it("F4/F11/F12 & Opt-in-Bereitschaft: Defaults bleiben konservativ AUS, UG/Rechtsflags gesperrt", async () => {
    const status = optInBereitschaft();
    expect(status.altplanVorschau).toBe(false);
    expect(status.vorgabenProbelauf).toBe(false);
    expect(status.berichtWunsch).toBe(false);
    expect(status.leitstandHinweise).toBe(false);
    expect(status.externBlockiert).toEqual([
      "F7B_DSFA",
      "buchungAktiv",
      "SELBSTBUCHUNG_FREIGEGEBEN",
      "LOESCHWIRKUNG_FREIGEGEBEN",
    ]);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(NACHTLAUF_FUNKTIONEN).toEqual(["F4", "F11", "F12"]);
    expect(typeof erzeugeBatchNachtlauf).toBe("function");
  });
});
