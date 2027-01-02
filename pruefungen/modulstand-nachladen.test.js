/* W3 (Befund M-UI-1): Nach dem Einschalten eines Branchenmoduls setzt der Server Wann/Wer (eingeschaltetAm, bei Mitbestimmung
   bestaetigtAm). Die Oberfläche übernahm nach dem 200 nur den ETag; bis zum Neuladen stand „ohne Bestätigung der Mitbestimmung —
   wirkt nicht“. modulstandNachladen erkennt einen gesendeten Stand, dem diese Serverfelder noch fehlen (App.jsx lädt dann nach). */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { modulstandNachladen, modulstandBeobachten, speicherhinweisText } from "../src/app/modulstand.js";
import * as SP from "../src/speicher.js";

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
    /* W188 X1: App gibt `melde` mit (Hinweis nach dem Speichern, Nachtrag in v4-3b-querschnitt-1/2). */
    expect(app.split("    modulstandBeobachten(serverstandNachladen, undefined, melde);\n").length).toBe(2);
    const sp = readFileSync(new URL("../src/speicher.js", import.meta.url), "utf8");
    expect(sp.match(/gespeichertMelden\(/g).length).toBe(2);   // beide Erfolgswege (Teilweg, Voll-PUT)
  });
});

/* W188 X1 (Opus-Prüfung 2026-12-05): Der Server übernimmt Plandaten jenseits der Plandatenfrist nicht und antwortet 200 mit
   `fristVerworfen` und `hinweis`. Die Oberfläche zeigte das nicht; die verworfene Zeile stand lokal weiter, als wäre sie
   gespeichert. Jetzt: verständliche Meldung, danach den gespeicherten Stand nachladen (App.jsx serverstandNachladen —
   übernimmt ihn nur ohne ausstehende Arbeit, sonst bleibt der lokale Stand und der nächste Abgleich versucht es wieder). */
describe("W188 X1: Hinweis „Plandatenfrist“ nach dem Speichern", () => {
  it("Text: Anzahl, Aufbewahrungsfrist, nicht gespeichert, wird nachgeladen", () => {
    const t = speicherhinweisText({ fristVerworfen: 2 });
    expect(t).toMatch(/^2 Einträge/);
    expect(t).toMatch(/Aufbewahrungsfrist/);
    expect(t).toMatch(/nicht gespeichert/);
    expect(t).toMatch(/gespeicherte Stand wird geladen, sobald keine ungespeicherte Arbeit aussteht; sonst erst nach dem nächsten Speichern\.$/);
    expect(speicherhinweisText({ fristVerworfen: 1 })).toMatch(/^1 Eintrag /);
  });
  it("Beobachter: meldet und lädt nach; ohne Verworfenes nichts", async () => {
    let hinweis = null;
    const nachladen = vi.fn(async () => {});
    const melde = vi.fn();
    modulstandBeobachten(nachladen, () => {}, melde, (fn) => { hinweis = fn; });
    hinweis({ fristVerworfen: 0 });
    await new Promise((r) => setTimeout(r, 5));
    expect(melde).not.toHaveBeenCalled();
    expect(nachladen).not.toHaveBeenCalled();
    hinweis({ fristVerworfen: 3, hinweis: "vom Server" });
    await new Promise((r) => setTimeout(r, 5));
    expect(melde).toHaveBeenCalledWith(speicherhinweisText({ fristVerworfen: 3 }));
    expect(nachladen).toHaveBeenCalledTimes(1);
  });
  it("speicher.js: ein Voll-PUT mit 200 und fristVerworfen meldet den Hinweis; ohne meldet er nichts", async () => {
    const vorher = globalThis.fetch;
    const antworten = [[200, { ok: true, etag: "e1", fristVerworfen: 1, hinweis: "1 Einträge jenseits der Aufbewahrungsfrist …" }],
      [200, { ok: true, etag: "e2" }]];
    globalThis.fetch = async () => { const [status, d] = antworten.shift(); return { status, headers: { get: () => null }, json: async () => d }; };
    const gemeldet = [];
    SP.beiSpeicherhinweis((h) => gemeldet.push(h));
    try {
      const b = { version: 9, mandanten: [{ id: "m1", abweichungen: { "p-1|2024-10-03": "F" } }] };
      await SP.schreib(b, { durch: "Test", sofort: true });
      expect(gemeldet).toEqual([{ fristVerworfen: 1, hinweis: "1 Einträge jenseits der Aufbewahrungsfrist …" }]);
      await SP.schreib({ ...b, mandanten: [{ id: "m1", abweichungen: {} }] }, { durch: "Test", sofort: true });
      expect(gemeldet).toHaveLength(1);
    } finally { globalThis.fetch = vorher; SP.beiSpeicherhinweis(null); SP.ausstehendVerwerfen(); }
  });
  it("beide Erfolgswege melden (Voll-PUT, Teilweg); der Teilweg reicht die Antwort durch", () => {
    const sp = readFileSync(new URL("../src/speicher.js", import.meta.url), "utf8");
    expect(sp.match(/speicherhinweisMelden\(/g).length).toBe(3);   // zwei Erfolgswege (Teilweg, Voll-PUT) + E-K1 (18.12.): Anträge, bei denen der Server gewonnen hat
    expect(sp.match(/speicherhinweisMelden\(null, r\.hinweise\)/g).length).toBe(1);   // genau diese eine Zusatzstelle, ohne Plandaten
    const tw = readFileSync(new URL("../src/app/teilweg-steuerung.js", import.meta.url), "utf8");
    expect(tw).toMatch(/ergebnis: "gespeichert", gesendet: bestand, antwort: a/);
  });
});
