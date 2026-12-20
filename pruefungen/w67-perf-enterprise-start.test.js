import { describe, it, expect } from "vitest";
import { zeitraumMonat } from "../server/lib/istdaten.mjs";
import { modulVon, BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { freezeStatus } from "../server/lib/isteinfrieren.mjs";
import { personTag } from "../server/lib/engine/plan.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { ersatzVorschlaege } from "../server/lib/engine/einsatz.mjs";
import { baueQaBestand } from "../werkzeug/qa-abnahme/seed-qa.mjs";

const refLetzterTag = (j, mo) => new Date(Date.UTC(j, mo, 0)).toISOString().slice(0, 10);

describe("W67 Performance & Ergebnisparität Enterprise-Start (499 MA, 12 Module)", () => {
  it("zeitraumMonat stimmt exakt mit Date.UTC-Referenz überein (inkl. Schaltjahre 2024/2028/2100/2000)", () => {
    for (const j of [2000, 2024, 2025, 2026, 2028, 2100]) {
      for (let mo = 1; mo <= 12; mo += 1) {
        const ym = `${j}-${String(mo).padStart(2, "0")}`;
        expect(zeitraumMonat(ym)).toEqual({ von: `${ym}-01`, bis: refLetzterTag(j, mo) });
      }
    }
    /* Zurückgegebenes Objekt ist eine frische Kopie (Cache-Isolation). */
    const a = zeitraumMonat("2026-12");
    a.bis = "kaputt";
    expect(zeitraumMonat("2026-12").bis).toBe("2026-12-31");
  });

  it("modulVon O(1)-Map liefert identische Treffer wie lineare Suche", () => {
    for (const mod of BRANCHENMODULE) {
      expect(modulVon(mod.id)).toBe(mod);
    }
    expect(modulVon("nicht-vorhanden")).toBeNull();
    const sonder = [{ id: "probe", name: "Probe" }];
    expect(modulVon("probe", sonder)).toBe(sonder[0]);
    expect(modulVon("posten", sonder)).toBeNull();
  });

  it("freezeStatus behandelt leeres istEingefroren exakt wie bisher", () => {
    const mLeer = { monatsabschluss: { "2026-10": { abgeschlossen: true, schema: 3 } }, istEingefroren: {} };
    expect(freezeStatus(mLeer, "2026-10")).toEqual({ unbekannt: true, grund: "verzeichnis" });
    const mOffen = { monatsabschluss: {}, istEingefroren: {} };
    expect(freezeStatus(mOffen, "2026-12")).toBeNull();
  });

  it("personTag-Memoisierung ist deterministisch und hält Enterprise-Budgets (499 MA, 12/12 Module)", () => {
    const b = baueQaBestand({ stichtag: "2026-12-20" });
    const m = b.mandanten.find((x) => x.id === "qa-klinik-499");
    const p = m.personen[10];
    const d = "2026-12-20";
    const t1 = personTag(m, p, d);
    const t2 = personTag(m, p, d);
    expect(t2).toEqual(t1);

    const s0 = performance.now();
    const befunde = pruefen(m, "2026-12-01", "2026-12-31");
    const pruefenMs = performance.now() - s0;
    expect(Array.isArray(befunde)).toBe(true);
    expect(pruefenMs).toBeLessThan(3000);

    const s1 = performance.now();
    const ersatz = ersatzVorschlaege(m, d, m.dienstarten[0].id);
    const ersatzMs = performance.now() - s1;
    expect(ersatz.length).toBeGreaterThan(0);
    expect(ersatzMs).toBeLessThan(3000);
  });
});
