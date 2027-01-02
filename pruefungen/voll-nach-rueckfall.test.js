/* ==========================================================================
   VOLL-PUT NACH RÜCKFALL: frisch lesen und abgleichen (src/app/teilweg-steuerung.js vollAbgleichen, genutzt von src/speicher.js)

   Befund (e2e/mehrbenutzer-fachablauf.spec.mjs, M1): Nach dem Rückfall auf den Voll-PUT lief der Rest der Sitzung mit dem alten ETag und
   ohne Lesen. Änderte die andere Sitzung inzwischen eine fremde Zelle, ging der nächste Voll-PUT mit veraltetem ETag hinaus (409
   „Stammdaten gleichzeitig geändert“ nach der Bestätigung der fremden Zelle). Jetzt wird vor dem Voll-PUT frisch gelesen und mit der
   zuletzt gesendeten Basis abgeglichen. Alles Unklare (Frage, Epoche, Fenster, fehlende Fähigkeit) bleibt auf dem alten, sicheren Weg.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { vollAbgleichen } from "../src/app/teilweg-steuerung.js";

const betrieb = (abw, funktion = "Verkauf") => ({ id: "m1", name: "Haus", personen: [{ id: "a1", vorname: "Ana", nachname: "Alt", funktion }],
  abweichungen: abw, erfassung: {}, anfragen: [], protokoll: [] });
const teile = (epoche = "e0e0e0e0") => ({ format: 1, epoche, versionen: { "kern:personen": "c".repeat(32) } });
const frisch = (m, etag, extra = {}) => ({ bestand: { session: { mandantId: "m1", rolle: "leitung" }, mandanten: [m] }, etag, teile: teile(), ...extra });
const nach = (basis) => ({ mandantId: "m1", epoche: "e0e0e0e0", basis, rolle: "leitung" });

const BASIS = betrieb({ "a1|2026-11-20": { s: "F" } });
const MEINS = betrieb({ "a1|2026-11-20": { s: "F" } }, "Leitung gesetzt");           // nur ich: Funktion geändert
const FREMD = betrieb({ "a1|2026-11-20": { s: "F" }, "a1|2026-11-21": { s: "S" } });  // nur der andere: neue Zelle

describe("vollAbgleichen", () => {
  it("gleicher ETag: unverändert, nichts wird umgebaut", () => {
    expect(vollAbgleichen(nach(BASIS), MEINS, frisch(BASIS, 4), 4)).toEqual({ ergebnis: "unveraendert" });
  });
  it("fremde Zelle inzwischen: abgeglichen, meine Änderung und die fremde Zelle zusammen, frischer ETag", () => {
    const r = vollAbgleichen(nach(BASIS), MEINS, frisch(FREMD, 5), 4);
    expect(r.ergebnis).toBe("abgeglichen");
    expect(r.etag).toBe(5);
    expect(r.mandant.personen[0].funktion).toBe("Leitung gesetzt");
    expect(r.mandant.abweichungen["a1|2026-11-21"]).toEqual({ s: "S" });
    expect(r.mandant.abweichungen["a1|2026-11-20"]).toEqual({ s: "F" });
  });
  it("beide ändern dieselbe Angabe verschieden: zurück auf den alten Weg (der Server entscheidet mit 409)", () => {
    const fremdFunktion = betrieb({ "a1|2026-11-20": { s: "F" } }, "Andere Funktion");
    expect(vollAbgleichen(nach(BASIS), MEINS, frisch(fremdFunktion, 5), 4)).toEqual({ ergebnis: "zurueck", grund: "konflikt" });
  });
  it("andere Epoche: zurück", () => {
    const a = frisch(FREMD, 5); a.teile = teile("ffffffff");
    expect(vollAbgleichen(nach(BASIS), MEINS, a, 4).ergebnis).toBe("zurueck");
  });
  it("Fensterantwort bleibt ungültig: nie eine Zusammenführung über einen Ausschnitt", () => {
    expect(vollAbgleichen(nach(BASIS), MEINS, frisch(FREMD, 5, { fenster: { monate: ["2026-11"] } }), 4).grund).toBe("antwort");
    expect(vollAbgleichen(nach(BASIS), MEINS, frisch(FREMD, "5-fenster"), 4).grund).toBe("antwort");
  });
  it("ohne Teilweg-Fähigkeit des Servers, ohne Basis, ohne Antwort: zurück", () => {
    const ohne = frisch(FREMD, 5); delete ohne.teile;
    expect(vollAbgleichen(nach(BASIS), MEINS, ohne, 4).grund).toBe("ohne-faehigkeit");
    expect(vollAbgleichen(null, MEINS, frisch(FREMD, 5), 4).grund).toBe("ohne-basis");
    expect(vollAbgleichen(nach(BASIS), MEINS, null, 4).grund).toBe("antwort");
    expect(vollAbgleichen(nach(BASIS), null, frisch(FREMD, 5), 4).grund).toBe("ohne-basis");
  });
  it("anderer Betrieb in der Antwort: zurück", () => {
    const a = frisch({ ...FREMD, id: "m9" }, 5);
    expect(vollAbgleichen(nach(BASIS), MEINS, a, 4).ergebnis).toBe("zurueck");
  });
});
