/* ==========================================================================
   B-4 SCHRITT 2 — FRIST FÜR terminate() (Review-Hinweis a zu Schritt 1)

   Ein Faden, dessen terminate() nie endet (etwa in nativem Code), darf den Pool nicht für immer blockieren: nach `terminateMs` gilt sein
   Platz als frei (Zähler `terminateFrist`), der nächste Auftrag startet. node:worker_threads ist hier durch eine Attrappe ersetzt (vi.mock),
   deren terminate() nie auflöst; das Verhalten echter Fäden prüft intelligence-rechenpool.test.js.
   Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-rechenpool-frist.test.js
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";


vi.mock("node:worker_threads", async () => {
  const { EventEmitter } = await import("node:events");
  class Worker extends EventEmitter {
    constructor() { super(); globalThis.__fristFaeden = (globalThis.__fristFaeden || 0) + 1; }
    postMessage() { /* rechnet nie: der Auftrag läuft, bis die Laufzeitgrenze greift */ }
    terminate() { globalThis.__fristTerminate = (globalThis.__fristTerminate || 0) + 1; return new Promise(() => {}); }   // endet nie
    ref() {} unref() {}
  }
  return { Worker, parentPort: null, workerData: null, default: { Worker } };
});

const { rechenpoolErzeugen } = await import("../server/lib/planer-rechenpool.mjs");
const BESITZ = Object.freeze({ raum: "r1", mandantId: "m1", wer: "p:1" });
const warte = (ms) => new Promise((res) => setTimeout(res, ms));

describe("terminate() mit harter Frist", () => {
  it("hängt terminate(), wird der Platz nach terminateMs frei und der nächste Auftrag startet (höchstens ein lebender Faden)", async () => {
    const p = rechenpoolErzeugen({ grenzen: { worker: 1, laufzeitMs: 50, terminateMs: 200, jeBesitzer: 5 } });
    const bestand = { id: "m1", personen: [], abweichungen: {}, einstellungen: {} };
    const a = p.einreihen({ art: "vorschlag", besitz: BESITZ, bestand, ym: "2026-12", heute: "2026-11-30" });
    const b = p.einreihen({ art: "vorschlag", besitz: BESITZ, bestand, ym: "2027-01", heute: "2026-11-30" });
    expect([a.ok, b.ok]).toEqual([true, true]);
    expect(p.auftrag(b.auftragId, BESITZ).zustand).toBe("wartet");
    await warte(120);                                            // Laufzeitgrenze von a: terminate() hängt
    expect(p.auftrag(a.auftragId, BESITZ).code).toBe("planer-zeitueberschreitung");
    expect(p.auftrag(b.auftragId, BESITZ).zustand).toBe("wartet"); // der sterbende Faden zählt noch gegen `worker`
    expect(p.status().faedenBeendend).toBe(1);
    for (let i = 0; i < 100 && p.auftrag(b.auftragId, BESITZ).startNr === null; i++) await warte(10);
    expect(p.auftrag(b.auftragId, BESITZ).startNr).toBe(2);        // nach der Frist frei: b ist gestartet
    expect(p.status().zaehler.terminateFrist).toBeGreaterThanOrEqual(1);
    expect(globalThis.__fristFaeden).toBe(2);
    const zu = p.schliessen();
    await warte(260);   // schliessen() wartet höchstens die Frist ab, nie unendlich
    await expect(Promise.race([zu.then(() => "zu"), warte(50).then(() => "haengt")])).resolves.toBe("zu");
  });
});
