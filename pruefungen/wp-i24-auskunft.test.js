/* WP-I24 Auflage Art. 15: die Selbstauskunft nennt den eigenen Änderungsstand (nur Art und Zeit, keine Zellen). Rein, synthetisch. */
import { describe, it, expect } from "vitest";
import { auskunftBauen } from "../server/lib/auskunft.mjs";
import { AENDERUNGEN_VERSION } from "../server/lib/engine/aenderungen.mjs";
import { standSchreiben, standFuerAuskunft, STAND_FRIST_TAGE } from "../server/lib/aenderungsstand.mjs";

const speicher = () => { const m = new Map(); return {
  get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), setJSON: async (k, v) => { m.set(k, JSON.stringify(v)); }, delete: async (k) => { m.delete(k); }, list: async () => ({ blobs: [] }), m }; };
const K = { raum: "r1", person: "a1", betrieb: "m1", art: "eigen" };
const zellen = { version: AENDERUNGEN_VERSION, von: "2099-05-01", bis: "2099-05-02", personen: ["a1"], zellen: { a1: ["F", "-"] }, dienste: { F: { kurz: "F", beginn: "06:00", ende: "14:00" } } };
const m = { id: "m1", personen: [{ id: "a1", vorname: "A", nachname: "B", rolle: "mitarbeiter" }] };
const bauen = (extra, umfang = "selbst") => auskunftBauen(m, m.personen[0], { raum: "r1", erstellt: "2099-05-10T00:00:00.000Z", umfang, ...extra });

describe("WP-I24 Auskunft", () => {
  it("liefert Art und Zeiten, nie Zellen", async () => {
    const s = speicher(); const t = Date.parse("2099-05-10T00:00:00Z");
    expect(await standSchreiben(s, K, zellen, t)).toBe(true);
    const e = await standFuerAuskunft(s, "r1", "a1", t + 1000);
    expect(e).toEqual({ art: "eigen", gemerktAm: "2099-05-10T00:00:00.000Z", loeschtSpaetestensAm: new Date(t + STAND_FRIST_TAGE * 86400_000).toISOString() });
    expect(JSON.stringify(bauen({ aenderungsstand: e }))).not.toContain("zellen");
    expect(bauen({ aenderungsstand: e }).aenderungsstand).toEqual(e);
  });
  it("nichts gespeichert, abgelaufen oder fremde Person: kein Feld", async () => {
    const s = speicher(); const t = Date.parse("2099-05-10T00:00:00Z");
    expect(await standFuerAuskunft(s, "r1", "a1", t)).toBeNull();
    await standSchreiben(s, K, zellen, t);
    expect(await standFuerAuskunft(s, "r1", "a1", t + (STAND_FRIST_TAGE + 1) * 86400_000)).toBeNull();
    expect(await standFuerAuskunft(s, "r1", "b1", t)).toBeNull();
    expect(bauen({ aenderungsstand: null })).not.toHaveProperty("aenderungsstand");
  });
  it("Leitungsauskunft enthält den Stand nie", () => {
    expect(bauen({ aenderungsstand: { art: "voll", gemerktAm: "x", loeschtSpaetestensAm: "y" } }, "leitung")).not.toHaveProperty("aenderungsstand");
  });
});
