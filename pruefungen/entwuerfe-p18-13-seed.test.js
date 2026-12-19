/* ==========================================================================
   P18-13 (WP-23 Option C, T9): synthetischer Seed des Entwurfsmodells und die übersprungene Browser-Spec. Ohne Browser, ohne Haken.
     A  Im Code steht ENTWURFSMODELL_AN auf true (Sollwert seit 17.12.2026, Gate G3), die Zeile steht genau einmal da.
     E  Seed: synthetisch, markiert, Version 1 gültig, kein Entwurf; zweiter Betrieb getrennt.
     F  Die axe-Flächen der Spec sind eindeutig und nicht als Ausnahme geführt; die Spec läuft in der isolierten Testumgebung
        (Betreiberentscheidung 04.12.2026 Nr. 3), übersprungen nur ohne sie.
   Herkunft: A, E und F standen bis W28 in pruefungen/e2e-entwurf-testumgebung.test.js. Die übrigen Teile dort (Austausch der
   Schalterzeile, Test-Einstieg, Vite-Plugin, Serverumgebung) prüften nur die Testumgebung mit dem zweiten Lade-Haken und sind mit
   ihr zurückgenommen (Wächter W-1, docs/acc45/P18-SCHNITT.md P18-13).
   Rein deterministisch: kein Netz, keine Uhr.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as E from "../server/lib/entwurfsmodell.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { entwurfBestand, ENTWURF_YM, TAG_ENTWURF, TAG_DANACH, ENTWURF_ZUGAENGE, ZWEITER_BETRIEB, ZWEITER_ZUGAENGE } from "../e2e/entwurf-seed.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (p) => readFileSync(path.join(WURZEL, p), "utf8");
const QUELLE = lies("server/lib/entwurfsmodell.mjs");
const SCHALTER_AUS = "export const ENTWURFSMODELL_AN = false;";
const SCHALTER_AN = "export const ENTWURFSMODELL_AN = true;";

describe("A: Schalter im Code an (Sollwert seit 17.12.2026)", () => {
  it("ENTWURFSMODELL_AN ist true, die Zeile steht genau einmal da", () => {
    expect(E.ENTWURFSMODELL_AN).toBe(true);
    expect(QUELLE.split(SCHALTER_AN).length - 1).toBe(1);
    expect(QUELLE).not.toContain(SCHALTER_AUS);
  });
});

describe("E: Seed", () => {
  const k = { baueLeerenBetrieb, planInhaltHash: E.planInhaltHash, aufgeloesterMonat: E.aufgeloesterMonat, dienstzeitenFuerVersion: E.dienstzeitenFuerVersion };
  it("markiert, Version 1 gültig, Frühdienst an beiden Tagen, kein Entwurf, Zugänge auf Personen des Betriebs", () => {
    const g = entwurfBestand(k);
    const m = g.mandanten[0];
    expect(E.betriebMarkiert(m)).toBe(true);
    expect(E.pruefeEntwurfsmodell(m)).toBeNull();
    expect(m.veroeffentlichung[ENTWURF_YM].version).toBe(1);
    expect(m.veroeffentlichung[ENTWURF_YM].inhalt).toBe(E.planInhaltHash(E.aufgeloesterMonat(m, ENTWURF_YM)));
    expect(m.freigaben[ENTWURF_YM].stand).toBe(1);
    expect(m.abweichungen[`a1|${TAG_ENTWURF}`]).toBe("F");
    expect(m.abweichungen[`a1|${TAG_DANACH}`]).toBe("F");
    expect(m.entwurfAbweichungen).toEqual({});
    expect(m.entwuerfe).toEqual({});
    const ids = new Set(m.personen.map((p) => p.id));
    for (const [pid] of Object.values(ENTWURF_ZUGAENGE)) expect(ids.has(pid), pid).toBe(true);
    expect(JSON.stringify(g)).toMatch(/example\.invalid/);
  });
  it("W25: Betriebsrat mit Zugang; zweiter Betrieb markiert, Version 1 gültig, eigene Personen, kein Entwurf", () => {
    const g = entwurfBestand(k);
    expect(g.mandanten.map((m) => m.id)).toEqual(["m-entwurf", ZWEITER_BETRIEB]);
    expect(g.mandanten[0].personen.find((p) => p.id === "br1")).toMatchObject({ rolle: "betriebsrat" });
    const m2 = g.mandanten[1];
    expect(E.betriebMarkiert(m2)).toBe(true);
    expect(E.pruefeEntwurfsmodell(m2)).toBeNull();
    expect(m2.veroeffentlichung[ENTWURF_YM].inhalt).toBe(E.planInhaltHash(E.aufgeloesterMonat(m2, ENTWURF_YM)));
    expect(m2.entwurfAbweichungen).toEqual({});
    const ids0 = new Set(g.mandanten[0].personen.map((p) => p.id));
    const ids2 = m2.personen.map((p) => p.id);
    expect(ids2.filter((id) => ids0.has(id)), "keine gemeinsamen Personenkennungen").toEqual([]);
    for (const [pid] of Object.values(ZWEITER_ZUGAENGE)) expect(ids2).toContain(pid);
  });
});

describe("F: axe-Flächen der Spec", () => {
  it("eindeutig, mit Präfix, ohne Ausnahme", () => {
    const spec = lies("e2e/entwurfsmodell-ablauf.spec.mjs");
    const liste = JSON.parse(/ENTWURF_FLAECHEN = Object\.freeze\((\[[^\]]*\])\)/.exec(spec)[1].replace(/\s+/g, " "));
    expect(new Set(liste).size).toBe(liste.length);
    for (const f of liste) expect(f).toMatch(/^entwurf-/);
    for (const f of liste) expect(spec).toContain(`"${f}")`);
    const ausnahmen = JSON.parse(lies("e2e/axe-ausnahmen.json")).ausnahmen;
    expect(ausnahmen.filter((a) => liste.includes(a.flaeche))).toEqual([]);
  });
  it("Nr. 3 (04.12.2026): die Spec läuft wieder in der isolierten Testumgebung; übersprungen nur ohne sie (fremder Container)", () => {
    /* Ersetzt die W28-Prüfung „ganz übersprungen“: Die Betreiberentscheidung 04.12. Nr. 3 erlaubt den Entwurfs-Haken eng begrenzt. */
    const spec = lies("e2e/entwurfsmodell-ablauf.spec.mjs");
    expect(spec).not.toMatch(/test\.skip\(true\b/);
    expect(spec).not.toContain("UEBERSPRUNGEN_GRUND");
    expect(spec).toMatch(/const U = entwurfUmgebung\(\);/);
    expect(spec).toContain('test.skip(!U, "Testumgebung des Entwurfsmodells nicht gestartet (fremder Container)");');
    for (const d of ["entwurf-testfreigabe.mjs", "entwurf-testfreigabe-haken.mjs", "entwurf-vite.config.mjs", "entwurf-testumgebung.mjs", "entwurf-freigabe.mjs"])
      expect(existsSync(path.join(WURZEL, "e2e", d)), d).toBe(true);
    expect(lies("e2e/global-setup.mjs")).toMatch(/if \(!extern\) entwurfZu = \(await entwurfTestumgebungStarten\(\{ versatz, weg \}\)\)\.aufraeumen;/);
  });
});
