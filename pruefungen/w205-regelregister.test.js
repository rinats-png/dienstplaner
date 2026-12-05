/* ==========================================================================
   W205 Punkt 2 (A-8 „Automatische endgültige Löschung erst nach Bestätigung“): Laufzeitregister der Regelfreigaben —
   je Regel Regel-ID, Status, wer, wann, als Serverfeld (Vermerk des Datenschutzlaufs `regelRegister`).
   Nur LESEMODELL: Die Konstante der Löschtafel bleibt die einzige Quelle des Status. Es gibt keinen Schreibweg — eine
   Regel auf „bestätigt“ zu setzen verlangte den Betreiber mit frischem zweitem Faktor und eine Antwort, wie sich das
   Register gegen das Zurückspielen einer Sicherung verhält (Betreiberfrage, nicht gebaut).
   ========================================================================== */
// zeit-ok: Stichtag fest übergeben.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

let wurzel, laden, D, R;
const HEUTE = "2026-12-05";
beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w205-rr-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = `${wurzel}-zustand`;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w205-regelregister-0123456789";
  D = await import("../server/lib/datenschutzlauf.mjs");
  R = await import("../server/lib/loeschregeln.mjs");
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
});
afterAll(async () => { for (const d of [wurzel, `${wurzel}-zustand`]) await rm(d, { recursive: true, force: true }); });

describe("W205 Laufzeitregister der Regelfreigaben (Lesemodell)", () => {
  it("RR1 je Regel ein Eintrag: Regel-ID, Status (= Konstante), wer, wann, Quelle „vorgabe“", () => {
    const reg = R.regelRegister(R.LOESCHREGELN, HEUTE);
    expect(reg.map((e) => e.name)).toEqual(Object.keys(R.LOESCHREGELN));
    for (const e of reg) {
      expect(Object.keys(e).sort()).toEqual(["name", "quelle", "regelId", "status", "wann", "wer"]);
      expect(e.regelId).toBe(R.LOESCHREGELN[e.name].regelId);
      expect(e.status).toBe(R.regelStatus(R.LOESCHREGELN[e.name], HEUTE));
      expect(e.quelle).toBe("vorgabe");
      expect(typeof e.wer).toBe("string");
      expect(e.wann === null || /^\d{4}-\d{2}-\d{2}$/.test(e.wann)).toBe(true);
    }
    expect(reg.find((e) => e.name === "vorlauf")).toMatchObject({ status: "bestaetigt", wer: "Betreiber", wann: "2026-12-03" });
    expect(reg.find((e) => e.name === "kalenderAltlinks")).toMatchObject({ status: "bestaetigt", wer: "Betreiber", wann: "2026-12-04" });
    expect(reg.find((e) => e.name === "testanspruch")).toMatchObject({ status: "vorlaeufig", wann: null });
  });
  it("RR2 das Register hebt nie an: eine Angabe „freigabe“ an einer vorläufigen Regel macht sie nicht bestätigt", () => {
    const regeln = { ...R.LOESCHREGELN, spur: { ...R.LOESCHREGELN.spur, freigabe: { wer: "Betreiber", wann: "2026-12-05" } } };
    const e = R.regelRegister(regeln, HEUTE).find((x) => x.name === "spur");
    expect(e.status).toBe("vorlaeufig");
    expect(R.loeschtRegel(regeln, "spur", HEUTE)).toBe(false);
  });
  it("RR3 kein Schreibweg im Modul (nur lesen)", () => {
    expect(Object.keys(R).filter((k) => /setzen|bestaetigen|freigeben|schreiben/i.test(k))).toEqual([]);
  });
  it("RR4 Serverfeld: der Vermerk des Datenschutzlaufs trägt das Register", async () => {
    const v = await D.datenschutzLauf(laden(), { jetzt: new Date(`${HEUTE}T10:00:00Z`), spur: false, modus: "vorschau" });
    expect(v.regelRegister).toEqual(R.regelRegister(R.LOESCHREGELN, HEUTE));
  });
});
