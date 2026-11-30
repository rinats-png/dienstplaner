/* ==========================================================================
   M-UI-1 (Browser-E2E E1, Pin src/module/kern.jsx, Betreiberentscheidung 2026-11-30): Nach dem Einschalten eines Branchenmoduls übernimmt
   die Oberfläche den Serverstand (bestaetigtAm der Mitbestimmung, eingeschaltetAm, geaendertAm setzt nur der Server).

   Vorher: Die Oberfläche übernahm nach dem 200 nur den ETag. Ein mitbestimmungsrelevantes Modul (Wachbuch, Objektbericht) stand bis zum
   Neuladen auf „eingeschaltet, aber ohne Bestätigung der Mitbestimmung — wirkt nicht“, obwohl der Server es wirken ließ.
   Geprüft (ohne Browser):
     A  kern.jsx: der Modulschalter nutzt akt.branchenmoduleSetzen, sonst wie bisher setzeEinstellung (eine Zeile).
     B  betrieb.js: branchenmoduleSetzen schreibt lokal wie setzeEinstellung und lädt danach den Serverstand (erst nach dem Speichern).
     C  nachSpeichernNachladen (src/lib/nachspeichern.js): wartet auf die Übergabe, schließt das Speichern ab, lädt nach — auch ohne Übergabe nach der Frist.
     D  Ursache und Wirkung am Zustand: lokal ohne bestaetigtAm „mitbestimmung-offen“, mit Serverstand „an“ (Prüfmodus, nur Test).
   Aufruf: npx vitest run pruefungen/modul-ui1-status.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { aktionenBetrieb } from "../src/app/aktionen/betrieb.js";
import { nachSpeichernNachladen } from "../src/lib/nachspeichern.js";
import { BRANCHENMODULE, modulZustand } from "../server/lib/branchenmodule.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (p) => readFileSync(path.join(WURZEL, p), "utf8");

describe("A: kern.jsx", () => {
  it("der Modulschalter geht über branchenmoduleSetzen, mit Rückfall auf setzeEinstellung", () => {
    const k = lies("src/module/kern.jsx");
    expect(k.split('const setze = (id, wert) => (akt.branchenmoduleSetzen || ((v) => akt.setzeEinstellung("branchenmodule", v)))').length).toBe(2);
    expect(k).toContain('const setzeRegelwert = (id, wert) => akt.setzeEinstellung("regelwerte"');
  });
});

describe("B: Aktion branchenmoduleSetzen", () => {
  it("schreibt lokal die Schalter und lädt erst danach den Serverstand", async () => {
    const ablauf = [];
    let m = { id: "m1", einstellungen: { regelwerte: { x: 1 } } };
    const mUpd = (fn) => { m = fn(m); ablauf.push("lokal"); };
    let nachladenFertig;
    const fertig = new Promise((r) => { nachladenFertig = r; });
    const serverstandNachladen = async (spiegeln) => { ablauf.push("nachladen"); expect(spiegeln({ a: 1 })).toEqual({ a: 1 }); nachladenFertig(); };
    const akt = aktionenBetrieb({ mUpd, melde: () => {}, ref: {}, sitz: null, serverstandNachladen });
    const wert = { wachbuch: { an: true, mitbestimmung: { bestaetigt: true, grundlage: "BV" } } };
    akt.branchenmoduleSetzen(wert);
    expect(m.einstellungen).toEqual({ regelwerte: { x: 1 }, branchenmodule: wert });
    await fertig;
    expect(ablauf).toEqual(["lokal", "nachladen"]);
  }, 10000);
  it("ohne serverstandNachladen bleibt es beim lokalen Schreiben (kein Fehler)", () => {
    let m = { einstellungen: {} };
    const akt = aktionenBetrieb({ mUpd: (fn) => { m = fn(m); }, melde: () => {}, ref: {}, sitz: null });
    expect(() => akt.branchenmoduleSetzen({ posten: { an: true } })).not.toThrow();
    expect(m.einstellungen.branchenmodule).toEqual({ posten: { an: true } });
  });
});

describe("C: nachSpeichernNachladen", () => {
  it("wartet auf die Übergabe des Auftrags, schließt ab, lädt nach — in dieser Reihenfolge", async () => {
    const ablauf = [];
    let n = 0;
    await nachSpeichernNachladen(async () => { ablauf.push("nachladen"); }, {
      warten: async () => { ablauf.push("warten"); },
      ausstehend: () => ++n > 2,
      abschliessen: async () => { ablauf.push("abschliessen"); },
    });
    expect(ablauf).toEqual(["warten", "warten", "abschliessen", "nachladen"]);
  });
  it("ohne Übergabe nach höchstens 40 Wartezügen trotzdem abschließen und nachladen (der Nachlader prüft selbst)", async () => {
    let warten = 0;
    let geladen = false;
    await nachSpeichernNachladen(async () => { geladen = true; }, { warten: async () => { warten++; }, ausstehend: () => false, abschliessen: async () => {} });
    expect(warten).toBe(40);
    expect(geladen).toBe(true);
  });
});

describe("D: Ursache und Wirkung am Zustand (Prüfmodus nur im Test)", () => {
  const liste = BRANCHENMODULE.map((x) => (x.id === "wachbuch" ? { ...x, status: "vorlaeufig" } : x));
  const betrieb = (e) => ({ pakete: ["sicherheit"], einstellungen: { branchenmodule: { wachbuch: e } } });
  it("lokal gesendeter Stand (ohne bestaetigtAm) wirkt nicht; der Serverstand (mit bestaetigtAm) wirkt", () => {
    expect(modulZustand(betrieb({ an: true, mitbestimmung: { bestaetigt: true, grundlage: "BV" } }), "wachbuch", liste)).toBe("mitbestimmung-offen");
    expect(modulZustand(betrieb({ an: true, eingeschaltetAm: "2026-11-14T08:00:00.000Z",
      mitbestimmung: { grundlage: "BV", bestaetigtAm: "2026-11-14T08:00:00.000Z", bestaetigtVon: "l1" } }), "wachbuch", liste)).toBe("an");
  });
});
