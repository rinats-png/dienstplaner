/* N14-REST: Was die Oberfläche tut, wenn Speichern scheitert — nichts geht still verloren.
   keepalive nur bis 64 KiB; Nachfrage beim Verlassen nach jedem gescheiterten Speichern; Abmelden sendet erst und fragt
   dann; Absagen zum Inhalt zeigen den Grund des Servers. Gestellte Antworten, keine Uhr im Prüfwert, kein Netz. */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const lauscher = {};
let aufrufe, antworten, SP, abmelden, bestaetigt, neuGeladen;
const antwort = (status, daten) => ({ status, ok: status < 300, headers: { get: () => null }, json: async () => daten, text: async () => "" });
const stand = (fuell = 0) => ({ mandanten: [{ id: "m1", personen: [], notiz: "ä".repeat(fuell) }], session: { mandantId: "m1" } });
const puts = () => aufrufe.filter((a) => a.opt.method === "PUT");
const schliessen = () => { let verhindert = false; lauscher.beforeunload({ preventDefault() { verhindert = true; }, returnValue: "" }); return verhindert; };

beforeEach(async () => {
  vi.resetModules();
  aufrufe = []; antworten = []; bestaetigt = true; neuGeladen = 0;
  const ablage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
  vi.stubGlobal("sessionStorage", ablage());
  vi.stubGlobal("localStorage", ablage());
  vi.stubGlobal("window", { addEventListener: (n, f) => { lauscher[n] = f; }, confirm: vi.fn(() => bestaetigt), location: { reload: () => { neuGeladen += 1; } } });
  vi.stubGlobal("document", { addEventListener: (n, f) => { lauscher[n] = f; }, visibilityState: "hidden" });
  vi.stubGlobal("fetch", vi.fn(async (url, opt = {}) => {
    aufrufe.push({ url, opt });
    if (opt.method !== "PUT") return antwort(200, {});
    const a = antworten.shift() ?? antwort(200, { etag: "2" });
    if (a === "netz") throw new TypeError("Failed to fetch");
    return a;
  }));
  SP = await import("../src/speicher.js");
  abmelden = await import("../src/app/abmelden.js");
});
afterEach(() => vi.unstubAllGlobals());

describe("Reiterwechsel und Schließen", () => {
  for (const [name, fuell, keepalive] of [["kleiner Bestand: keepalive", 10, true], ["über 64 KiB (auch nur in Bytes): ohne keepalive", 40000, false]]) {
    it(name, async () => {
      SP.schreib(stand(fuell), {});
      lauscher.visibilitychange();
      await SP.schreibenAbschliessen();
      expect(puts()).toHaveLength(1);
      expect(!!puts()[0].opt.keepalive).toBe(keepalive);
    });
  }
});

describe("Verlassen nach gescheitertem Speichern", () => {
  for (const [name, a] of [["Netz", "netz"], ["Server 500", antwort(500, { fehler: "x" })], ["Absage 422", antwort(422, { fehler: "x" })], ["zu groß 413", antwort(413, { fehler: "x" })]]) {
    it(`${name}: beforeunload fragt, nach der Datei-Sicherung nicht mehr`, async () => {
      antworten.push(a);
      await SP.schreib(stand(), { sofort: true, onFehler: () => {} });
      expect(schliessen()).toBe(true);
      SP.ausstehendGesichert();
      expect(schliessen()).toBe(false);
    });
  }
  it("Anfrage unterwegs: fragt; nach der Antwort nicht mehr", async () => {
    let los;
    antworten.push(new Promise((r) => { los = r; }));
    const lauf = SP.schreib(stand(), { sofort: true });
    expect(schliessen()).toBe(true);
    los(antwort(200, { etag: "2" }));
    await lauf;
    expect(schliessen()).toBe(false);
  });
});

describe("Abmelden mit Ungespeichertem", () => {
  it("wartende Eingabe geht vor dem Abmelden hinaus, ohne Rückfrage", async () => {
    SP.schreib(stand(), {});
    abmelden.abmeldenMitHinweis();
    await vi.waitFor(() => expect(neuGeladen).toBe(1));
    expect(puts()).toHaveLength(1);
    expect(window.confirm).not.toHaveBeenCalled();
  });
  it("Senden scheitert: Rückfrage — bei Nein bleibt alles, bei Ja verworfen und abgemeldet", async () => {
    antworten.push("netz", "netz", "netz");
    await SP.schreib(stand(), { sofort: true, onFehler: () => {} });
    bestaetigt = false;
    abmelden.abmeldenMitHinweis();
    await vi.waitFor(() => expect(window.confirm).toHaveBeenCalledTimes(1));
    expect(neuGeladen).toBe(0);
    expect(SP.ausstehend()).not.toBeNull();
    bestaetigt = true;
    abmelden.abmeldenMitHinweis();
    await vi.waitFor(() => expect(neuGeladen).toBe(1));
    expect(SP.ausstehend()).toBeNull();
  });
});

describe("Absagen zum Inhalt", () => {
  it("der Grund des Servers ist die Meldung; nach gelungenem Speichern räumt sich die Lage", async () => {
    const lagen = [];
    antworten.push(antwort(409, { fehler: "Nicht gespeichert.", code: "PERSONALNUMMER_DOPPELT", text: "Personalnummer 7 gibt es schon." }));
    await SP.schreib(stand(), { sofort: true, onFehler: (l) => lagen.push(l) });
    expect(lagen[0]).toMatchObject({ art: "abgewiesen", text: "Personalnummer 7 gibt es schon." });
    await SP.schreib(stand(1), { sofort: true });
    expect(SP.lageNachSpeichern(lagen[0])).toBeNull();
  });
});
