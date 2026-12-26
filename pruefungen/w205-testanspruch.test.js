/* ==========================================================================
   W205 Punkt 1 (A-8 „Missbrauchsschutz Testbetriebe minimiert 12 Monate“): Der Vermerk `testanspruch:<Prüfwert>`
   (provisionierung.mjs, W6e) hält nur Kontokennung und Zeit — er wird nach 12 Monaten gelöscht, im täglichen
   Datenschutzlauf, an einer eigenen Regel der Löschtafel (S-8). Die Regel ist VORLÄUFIG: auch im Modus „an“ wird nur
   gezählt und als zurückgehalten berichtet; es löscht erst, wenn der Betreiber sie bestätigt. Synthetische Daten.
   ========================================================================== */
// zeit-ok: Uhr fest übergeben.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

let wurzel, laden, D, P, R;
beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w205-ta-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = `${wurzel}-zustand`;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w205-testanspruch-0123456789";
  D = await import("../server/lib/datenschutzlauf.mjs");
  P = await import("../server/lib/provisionierung.mjs");
  R = await import("../server/lib/loeschregeln.mjs");
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
});
afterAll(async () => { for (const d of [wurzel, `${wurzel}-zustand`]) await rm(d, { recursive: true, force: true }); });

const JETZT = new Date("2026-12-05T10:00:00Z");
async function belegen() {
  const st = laden();
  await st.setJSON("testanspruch:alt", { accountId: "konto-1", zeit: "2025-11-30T08:00:00.000Z" });     // > 12 Monate
  await st.setJSON("testanspruch:grenze", { accountId: "konto-2", zeit: "2025-12-06T08:00:00.000Z" });  // < 12 Monate
  await st.setJSON("testanspruch:neu", { accountId: "konto-3", zeit: "2026-11-01T08:00:00.000Z" });
  await st.setJSON("testanspruch:ohnezeit", { accountId: "konto-4" });                                  // fail-closed: bleibt
  return st;
}
const da = async (st, k) => (await st.get(`testanspruch:${k}`, { type: "json" })) !== null;

describe("W205 testanspruch nach 12 Monaten", () => {
  it("T1 eigene Regel, vorläufig (löscht nicht ohne Bestätigung)", () => {
    expect(R.LOESCHREGELN.testanspruch).toMatchObject({ regelId: "AUFB-TESTANSPRUCH-01", status: "vorlaeufig" });
    expect(P.TESTANSPRUCH_MONATE).toBe(12);
  });
  it("T2 Modus „an“ mit der Tafel: gezählt und zurückgehalten, nichts gelöscht", async () => {
    const st = await belegen();
    const v = await D.datenschutzLauf(st, { jetzt: JETZT, spur: false, modus: "an" });
    expect([v.testanspruchFaellig, v.testanspruchZurueckgehalten, v.testanspruchGeloescht]).toEqual([1, 1, 0]);
    for (const k of ["alt", "grenze", "neu", "ohnezeit"]) expect(await da(st, k), k).toBe(true);
  });
  it("T3 Vorschau: nur gezählt", async () => {
    const st = await belegen();
    const v = await D.datenschutzLauf(st, { jetzt: JETZT, spur: false, modus: "vorschau" });
    expect([v.testanspruchFaellig, v.testanspruchGeloescht]).toEqual([1, 0]);
    expect(await da(st, "alt")).toBe(true);
  });
  it("T4 nach Bestätigung und „an“: nur das Abgelaufene geht; ohne Zeit bleibt (fail-closed); kein Klartext im Vermerk", async () => {
    const st = await belegen();
    const regeln = { ...R.LOESCHREGELN, testanspruch: { ...R.LOESCHREGELN.testanspruch, status: "bestaetigt" } };
    const v = await D.datenschutzLauf(st, { jetzt: JETZT, spur: false, modus: "an", regeln });
    expect([v.testanspruchFaellig, v.testanspruchGeloescht]).toEqual([1, 1]);
    expect(await da(st, "alt")).toBe(false);
    for (const k of ["grenze", "neu", "ohnezeit"]) expect(await da(st, k), k).toBe(true);
    expect(JSON.stringify(v)).not.toMatch(/konto-\d/);
  });
});
