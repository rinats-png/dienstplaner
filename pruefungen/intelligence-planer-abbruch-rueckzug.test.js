/* ==========================================================================
   WP-I7 — Monatswechsel-Ablauf (docs/acc45/WP-I7-monatswechsel-ablauf.md, Lücke L-3): Abbruch einer Berechnung WÄHREND des Rückzugs
   nach 429/503 beim Abfragen des Auftrags (src/lib/planer-aktionen.js).

   Befund vor der Korrektur: Der Monatswechsel (und das Verlassen der Ansicht, der Knopf „Berechnung abbrechen“) ruft
   planerBerechnungAbbrechen; die Abfrageschleife sah den Abbruch aber erst nach dem laufenden Abstand. Nach 429 wächst der Abstand bis
   AUFTRAG_ABFRAGE.bremseMaxMs (30 s) — so lange blieben die Sperre des Planers (planerLauf) und `beschaeftigt` der Fläche bestehen: Im
   NEUEN Monat waren „Vorschlag erstellen“ und „Plan begutachten“ bis zu 30 s aus, ein Klick dort lieferte „Es läuft gerade schon eine
   Anfrage an den Planer“. Jetzt weckt der Abbruch das Warten sofort.
   1. Vorschlag: Abbruch mitten im 30-s-Rückzug endet sofort mit planer-abgebrochen; der Server bekommt den Abbruch; danach sofort ein neuer
      Auftrag möglich (kein „laeuft“) — wie nach dem Wechsel in den Folgemonat.
   2. Verbessern: derselbe Weg.
   3. Gegenprobe: ohne Abbruch wird der Rückzug weiter eingehalten (keine Abfrage vor Ablauf des Abstands), danach fertig.
   Nur synthetische Daten, kein Netz: der Browser-Speicher (src/speicher.js) ist ersetzt. Uhr: falsche Zeitgeber (relativ, kein Kalendertag).
   Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-planer-abbruch-rueckzug.test.js --maxWorkers=1 --testTimeout=180000
   ========================================================================== */
import { describe, it, expect, afterEach, vi } from "vitest";

const SPM = vi.hoisted(() => ({ planerWegSenden: null, planerAuftragSenden: null }));
vi.mock("../src/speicher.js", () => ({ planerWegSenden: (...a) => SPM.planerWegSenden(...a), planerAuftragSenden: (...a) => SPM.planerAuftragSenden(...a),
  zugangsdaten: () => ({}) }));

import { planerAktionen, AUFTRAG_ABFRAGE } from "../src/lib/planer-aktionen.js";

const antwort = (status, daten) => ({ status, daten });
const AUFTRAG = `pa-${"c".repeat(32)}`;
const YM = "2026-12", FOLGE = "2027-01";
const aktionen = () => planerAktionen({ melde: () => {}, ref: { current: null }, upd: () => {}, serverstandNachladen: async () => {} });
afterEach(() => { SPM.planerWegSenden = null; SPM.planerAuftragSenden = null; vi.useRealTimers(); });

/** Start 202, danach antwortet jede Abfrage 429 mit „wartet: 30“ (Abstand → bremseMaxMs). Abbruch und neue Starts werden gezählt. */
function aufbau(ergebnis) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  const a = aktionen();
  const starts = [];
  SPM.planerWegSenden = vi.fn(async (weg, rumpf) => { starts.push([weg, rumpf.ym]); return antwort(202, { ok: true, auftragId: AUFTRAG, zustand: "wartet", ym: rumpf.ym }); });
  const abfragen = [];
  SPM.planerAuftragSenden = vi.fn(async (id, o = {}) => {
    if (o.abbrechen) return antwort(200, { ok: true, zustand: "abgebrochen" });
    abfragen.push(Date.now());
    return abfragen.length === 1 || !ergebnis ? antwort(429, { ok: false, code: "zu-viele-anfragen", wartet: 30 }) : antwort(200, ergebnis);
  });
  return { a, starts, abfragen };
}
const beobachte = (p) => { const z = { fertig: false, r: null }; p.then((r) => { z.fertig = true; z.r = r; }); return z; };

describe("Abbruch während des Rückzugs nach 429 (Monatswechsel)", () => {
  for (const [name, erzeugen, weg] of [["Vorschlag", "planerVorschlagErzeugen", "planer-vorschlag"], ["Verbessern", "planerVerbessernErzeugen", "planer-verbessern"]]) {
    it(`${name}: der Abbruch beendet das Warten sofort (nicht erst nach ${AUFTRAG_ABFRAGE.bremseMaxMs / 1000} s); danach ist sofort ein neuer Auftrag im Folgemonat möglich`, async () => {
      const { a, starts, abfragen } = aufbau(null);
      const z = beobachte(a[erzeugen](YM));
      await vi.advanceTimersByTimeAsync(AUFTRAG_ABFRAGE.abstandMs + 10);   // erste Abfrage: 429 → Rückzug bis 30 s
      expect(abfragen).toHaveLength(1);
      expect(z.fertig).toBe(false);
      /* Monatswechsel: die Fläche ruft planerBerechnungAbbrechen (src/ansichten/planer-vorschlag.jsx bzw. src/komponenten/planer-verbessern.jsx). */
      const ab = await a.planerBerechnungAbbrechen();
      expect(ab.ok).toBe(true);
      await vi.advanceTimersByTimeAsync(5);
      expect(z.fertig, "die Aktion endet ohne den Rest des Rückzugs abzuwarten").toBe(true);
      expect(z.r).toMatchObject({ ok: false, code: "planer-abgebrochen" });
      expect(SPM.planerAuftragSenden.mock.calls.filter((c) => c[1] && c[1].abbrechen === true)).toHaveLength(1);
      expect(abfragen, "nach dem Abbruch keine weitere Abfrage").toHaveLength(1);
      /* Die Sperre des Planers ist frei: der neue Monat rechnet sofort (kein „laeuft“). */
      const neu = beobachte(a[erzeugen](FOLGE));
      await vi.advanceTimersByTimeAsync(5);
      expect(neu.fertig && neu.r.code === "laeuft", "kein „Es läuft gerade schon eine Anfrage“").toBe(false);
      expect(starts).toEqual([[weg, YM], [weg, FOLGE]]);
      await a.planerBerechnungAbbrechen();
      await vi.advanceTimersByTimeAsync(5);
      expect(neu.fertig).toBe(true);
    });
  }

  it("Gegenprobe ohne Abbruch: der Rückzug gilt weiter (keine Abfrage vor Ablauf des Abstands), danach fertig", async () => {
    const FERTIG = { ok: true, zustand: "fertig", code: null, ergebnisStatus: 201, ergebnis: { ok: true, vorschlag: `pv-${"a".repeat(32)}`, eintraege: [], offen: 0 } };
    const { a, abfragen } = aufbau(FERTIG);
    const z = beobachte(a.planerVorschlagErzeugen(YM));
    await vi.advanceTimersByTimeAsync(AUFTRAG_ABFRAGE.abstandMs + 10);
    expect(abfragen).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(AUFTRAG_ABFRAGE.bremseMaxMs - 1000);
    expect(abfragen, "während des Rückzugs nicht abgefragt").toHaveLength(1);
    expect(z.fertig).toBe(false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(abfragen).toHaveLength(2);
    expect(z.fertig).toBe(true);
    expect(z.r).toMatchObject({ ok: true });
  });

  it("ein Abbruch ohne laufende Berechnung tut nichts (kein Wecken, keine Anfrage)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    SPM.planerAuftragSenden = vi.fn();
    expect(await aktionen().planerBerechnungAbbrechen()).toEqual({ ok: false, text: "" });
    expect(SPM.planerAuftragSenden).not.toHaveBeenCalled();
  });
});
