/* ==========================================================================
   EINSATZANGEBOT BEANTWORTEN: EIGENE UNGESENDETE ÄNDERUNG GEHT VOR DER ANTWORT HINAUS

   Befund des Browserablaufs A3 (e2e/nutzerablaeufe-testbetrieb.spec.mjs): Sagt die Schichtverantwortung ein Einsatzangebot zu, solange
   noch eine eigene Änderung auf den verzögerten Speichervorgang wartet (etwa die gemerkte Tour), schreibt der Server die Zusage und
   der Speichervorgang trägt danach den Stand davor zurück: 403 „einspruenge: Bestehende Einträge lassen sich nicht löschen“, sichtbar
   als „Diese Änderung ist mit deiner Rolle nicht zulässig … gespeichert ist er nicht“. Jetzt wird zuerst gesichert, dann geantwortet.
   Aufruf: npx vitest run pruefungen/einsatz-zusage-schreiben-zuerst.test.js
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";

const LAUF = [];
const STOERUNG = { sichern: false };
vi.mock("../src/speicher.js", async (original) => ({ ...(await original()),
  schreibenAbschliessen: async () => { LAUF.push("sichern"); if (STOERUNG.sichern) throw new Error("Netz"); },
  einsatzZusagen: async () => { LAUF.push("zusagen"); return { status: 200, daten: { ok: true, geschrieben: true } }; },
  einsatzAbsagen: async () => { LAUF.push("absagen"); return { status: 200, daten: { ok: true, geschrieben: true } }; } }));

const { einsatzBeantworten } = await import("../src/lib/entwurfsweg.js");
const kontext = () => ({ melde: vi.fn(), serverstandNachladen: vi.fn(async () => { LAUF.push("nachladen"); }) });

describe("einsatzBeantworten", () => {
  it("Zusage: erst sichern, dann zusagen, dann nachladen", async () => {
    LAUF.length = 0;
    const k = kontext();
    await einsatzBeantworten(k, "r1", true);
    expect(LAUF).toEqual(["sichern", "zusagen", "nachladen"]);
    expect(k.melde).toHaveBeenCalledWith("Zusage erfasst, du bist eingeteilt.");
  });
  it("Absage: dieselbe Reihenfolge", async () => {
    LAUF.length = 0;
    await einsatzBeantworten(kontext(), "r1", false);
    expect(LAUF).toEqual(["sichern", "absagen", "nachladen"]);
  });
  it("scheitert das Sichern, wird trotzdem geantwortet (der Speicher meldet es selbst)", async () => {
    LAUF.length = 0;
    STOERUNG.sichern = true;
    try { await einsatzBeantworten(kontext(), "r2", true); } finally { STOERUNG.sichern = false; }
    expect(LAUF).toEqual(["sichern", "zusagen", "nachladen"]);
  });
});
