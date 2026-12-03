/* W3 (Befund M-UI-1): Nach dem Einschalten eines Branchenmoduls setzt der Server Wann/Wer (eingeschaltetAm, bei Mitbestimmung
   bestaetigtAm). Die Oberfläche übernahm nach dem 200 nur den ETag; bis zum Neuladen stand „ohne Bestätigung der Mitbestimmung —
   wirkt nicht“. modulstandNachladen erkennt einen gesendeten Stand, dem diese Serverfelder noch fehlen (App.jsx lädt dann nach). */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { modulstandNachladen, modulstandBeobachten } from "../src/app/modulstand.js";

const bestand = (bm) => ({ mandanten: [{ id: "m1", einstellungen: { branchenmodule: bm } }] });

describe("modulstandNachladen", () => {
  it("frisch bestätigte Mitbestimmung ohne Serverzeit: nachladen", () => {
    expect(modulstandNachladen(bestand({ wachbuch: { an: true, mitbestimmung: { bestaetigt: true, grundlage: "BV 1" } } }))).toBe(true);
  });
  it("frisch eingeschaltetes Modul ohne eingeschaltetAm: nachladen", () => {
    expect(modulstandNachladen(bestand({ posten: { an: true } }))).toBe(true);
  });
  it("Serverstand (mit Zeiten) oder ausgeschaltet: nicht nachladen", () => {
    expect(modulstandNachladen(bestand({
      wachbuch: { an: true, eingeschaltetAm: "2026-12-03T08:00:00.000Z", mitbestimmung: { grundlage: "BV 1", bestaetigtAm: "2026-12-03T08:00:00.000Z" } },
      posten: { an: false, geaendertAm: "2026-12-03T08:00:00.000Z" },
    }))).toBe(false);
  });
  it("ohne Module, ohne Bestand, unsinnige Formen: nicht nachladen", () => {
    expect(modulstandNachladen(null)).toBe(false);
    expect(modulstandNachladen({})).toBe(false);
    expect(modulstandNachladen({ mandanten: [null, { einstellungen: { branchenmodule: { x: null, y: "an" } } }] })).toBe(false);
  });
  it("Beobachter: lädt nach dem Speichern nach, nur wenn Serverfelder fehlen", async () => {
    let beob = null;
    const nachladen = vi.fn(async () => {});
    modulstandBeobachten(nachladen, (fn) => { beob = fn; });
    beob(bestand({ posten: { an: true, eingeschaltetAm: "2026-12-03T08:00:00.000Z" } }));
    await new Promise((r) => setTimeout(r, 5));
    expect(nachladen).not.toHaveBeenCalled();
    beob(bestand({ wachbuch: { an: true, mitbestimmung: { bestaetigt: true, grundlage: "BV 1" } } }));
    await new Promise((r) => setTimeout(r, 5));
    expect(nachladen).toHaveBeenCalledTimes(1);
  });
  it("App.jsx meldet serverstandNachladen an; speicher.js meldet jedes gelungene Speichern", () => {
    const app = readFileSync(new URL("../src/App.jsx", import.meta.url), "utf8");
    expect(app.split("    modulstandBeobachten(serverstandNachladen);\n").length).toBe(2);
    const sp = readFileSync(new URL("../src/speicher.js", import.meta.url), "utf8");
    expect(sp.match(/gespeichertMelden\(/g).length).toBe(2);   // beide Erfolgswege (Teilweg, Voll-PUT)
  });
});
