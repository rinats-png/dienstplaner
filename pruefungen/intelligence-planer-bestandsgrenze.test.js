/* Planer-Aufträge bei großem Bestand: Absage mit `planer-bestand-zu-gross`, BEVOR der Bestand gelesen wird (nur Dateigrößen). */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { VORSCHLAG_FEHLER } from "../src/lib/planer-oberflaeche.js";

vi.mock("../server/lib/engine/planer.mjs", async (original) => ({ .../** @type {any} */ (await original()), PLANER_AN: true }));

const jetzt = new Date("2026-11-27T10:00:00.000Z");
const raum = "bestandsgrenze";
const sitzung = { bestand: raum, name: "Stab", rolle: "leitung", person: "zl1", betrieb: 0, mandantId: "m1" };
let wurzel, store, A, V, P, gelesen = [];

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-grenze-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  const echt = getStore({ name: "centric", consistency: "strong" });
  await echt.setJSON(`kern:${raum}`, { fuellung: "x".repeat(2000) });
  store = new Proxy(echt, { get: (o, n) => (["get", "getWithMetadata", "getMetadata"].includes(String(n))
    ? (/** @type {any[]} */ ...a) => { gelesen.push(a[0]); return o[n](...a); } : o[n]) });
  A = await import("../server/lib/planer-auftrag.mjs");
  V = await import("../server/lib/planer-verbessern-aktion.mjs");
  P = await import("../server/lib/planer-aktion.mjs");
});
afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

describe("Bestandsgrenze der Planer-Aufträge", () => {
  it("Grenze: der belegte Bestand liegt darunter, der nicht tragbare Bestand darüber", () => {
    const BELEGT = 33_729_681, NICHT_TRAGBAR = 79_474_833;   // gemessene Größen eines Raumbestands (Bytes auf der Platte)
    expect(A.AUFTRAG_BESTAND.maxBytes).toBeGreaterThan(BELEGT);
    expect(A.AUFTRAG_BESTAND.maxBytes).toBeLessThan(NICHT_TRAGBAR);
  });

  it("darüber: Verbessern, Planvorschlag und Zählauftrag sagen ab, ohne den Bestand zu lesen", async () => {
    const vorher = A.AUFTRAG_BESTAND.maxBytes;
    A.AUFTRAG_BESTAND.maxBytes = 1000;
    try {
      const rumpf = { ym: "2026-12" };
      for (const r of [await V.verbessernAktion("planer-verbessern", { store, sitzung, rumpf, jetzt }),
        await P.planerAktion("planer-vorschlag", { store, sitzung, rumpf, jetzt })]) {
        expect(r.status).toBe(413);
        expect(r.daten).toMatchObject({ ok: false, code: "planer-bestand-zu-gross" });
      }
      expect(await V.verbessernZaehlAuftrag({ store, sitzung, ym: "2026-12", jetzt, auswerten: async () => null })).toBeNull();
      expect(gelesen).toEqual([]);
    } finally { A.AUFTRAG_BESTAND.maxBytes = vorher; }
  });

  it("darunter oder Größe unbekannt: nicht gesperrt", async () => {
    expect(await A.bestandZuGrossFuerAuftrag(store, raum)).toBe(false);
    expect(await A.bestandZuGrossFuerAuftrag({}, "ohne-groesse")).toBe(false);
  });

  it("die Oberfläche hat einen Text, der kein fachliches Negativergebnis ausgibt", () => {
    expect(VORSCHLAG_FEHLER["planer-bestand-zu-gross"]).toMatch(/nicht gestartet.*nichts geprüft.*offen/);
  });
});
