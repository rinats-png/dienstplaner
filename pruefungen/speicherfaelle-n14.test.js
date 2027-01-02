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
  it("409 STARTSALDO_ABGEWIESEN und 429 zeigen den Grund bzw. die Wartezeit des Servers; beforeunload fragt", async () => {
    const lagen = [];
    antworten.push(antwort(409, { fehler: "Der Startsaldo wurde nicht gespeichert.", code: "STARTSALDO_ABGEWIESEN", text: "Startsaldo nur im ersten Kontojahr." }));
    await SP.schreib(stand(), { sofort: true, onFehler: (l) => lagen.push(l) });
    expect(lagen[0]).toMatchObject({ art: "abgewiesen", text: "Startsaldo nur im ersten Kontojahr." });
    expect(schliessen()).toBe(true);
    antworten.push(antwort(429, { fehler: "zu viele Anfragen", text: "Bitte in 30 Sekunden erneut versuchen.", wartet: 30 }));
    await SP.schreib(stand(1), { sofort: true, onFehler: (l) => lagen.push(l) });
    expect(lagen[1]).toMatchObject({ art: "zuViel", text: "Bitte in 30 Sekunden erneut versuchen." });
    expect(schliessen()).toBe(true);
  });
  it("Zeitüberschreitung (AbortError) wird als Netzlage gehalten; Abmelden fragt bei offenem Konflikt", async () => {
    const lagen = [];
    const abbruch = Object.assign(new Error("abgebrochen"), { name: "AbortError" });
    globalThis.fetch.mockImplementationOnce(async () => { throw abbruch; });
    await SP.schreib(stand(), { sofort: true, onFehler: (l) => lagen.push(l) });
    expect(lagen[0]).toMatchObject({ art: "netz" });
    expect(schliessen()).toBe(true);
    antworten.push(antwort(409, { fehler: "konflikt", etag: "9", bestand: stand() }));
    await SP.schreib(stand(1), { sofort: true, onFehler: () => {} });
    bestaetigt = false;
    abmelden.abmeldenMitHinweis();
    await vi.waitFor(() => expect(window.confirm).toHaveBeenCalledTimes(1));
    expect(neuGeladen).toBe(0);
  });
  it("Teilweg 409 STARTSALDO_ABGEWIESEN und 429 TEILANFRAGEN_VOLL tragen den Text des Servers", async () => {
    const lagen = [], basis = stand();
    globalThis.fetch.mockImplementation(async (url, opt = {}) => {
      aufrufe.push({ url, opt });
      if (url === "/api/anmelden") return antwort(200, { token: "t-teil", rolle: "leitung", person: "p1" });
      if (url === "/api/bestand" && !opt.method)
        return antwort(200, { etag: "1", bestand: basis, teile: { format: 1, epoche: "abcdef01", versionen: { "kern:notiz": "a".repeat(32) } } });
      if (url === "/api/bestand/teile") return antworten.shift();
      return antwort(200, { etag: "2" });
    });
    await SP.anmelden("CODE", false);
    SP.teilwegUebernehmen((await SP.lies()).teilAntwort);
    antworten.push(antwort(409, { fehler: "Der Startsaldo wurde nicht gespeichert.", code: "STARTSALDO_ABGEWIESEN", text: "Startsaldo gesperrt." }));
    await SP.schreib(stand(1), { sofort: true, onFehler: (l) => lagen.push(l) });
    expect(lagen[0]).toMatchObject({ art: "abgewiesen", text: "Startsaldo gesperrt." });
    expect(lagen[0].fehler.message).toBe("Startsaldo gesperrt.");
    antworten.push(antwort(429, { fehler: "Gerade wird sehr viel gespeichert.", code: "TEILANFRAGEN_VOLL", text: "Es wurde nichts gespeichert. Bitte später noch einmal versuchen." }));
    await SP.schreib(stand(2), { sofort: true, onFehler: (l) => lagen.push(l) });
    expect(lagen[1]).toMatchObject({ art: "zuViel", text: "Es wurde nichts gespeichert. Bitte später noch einmal versuchen." });
  });
});

describe("Konto-Anmeldung nach dem Sitzungsende", () => {
  const sitzungen = async (inhaberNeu) => {
    let tot = false;
    globalThis.fetch.mockImplementation(async (url, opt = {}) => {
      aufrufe.push({ url, opt });
      const auth = (opt.headers || {}).authorization;
      if (url === "/api/anmelden") return antwort(200, { token: "alt", rolle: "leitung", person: "p1" });
      if (url === "/api/abmelden") return antwort(200, {});
      if (opt.method === "PUT") return tot ? antwort(401, {}) : antwort(200, { etag: "8" });
      return antwort(200, { etag: "7", bestand: stand(), inhaber: auth === "Bearer neu" ? inhaberNeu : "i-1", rolle: "leitung", person: "p1" });
    });
    await SP.anmelden("CODE", false);
    await SP.lies();
    tot = true;
    await SP.schreib(stand(1), { sofort: true, onFehler: () => {} });
    expect(SP.ausstehend().art).toBe("abgemeldet");
    tot = false; aufrufe.length = 0;
  };
  it("gleicher Inhaber: die Eingaben gehen mit dem alten Stand hinaus", async () => {
    await sitzungen("i-1");
    expect(await SP.kontoSitzungUebernehmen("neu")).toBe("ok");
    expect((await SP.nochmalSchreiben()).ok).toBe(true);
    expect(puts()).toHaveLength(1);
    expect(JSON.parse(puts()[0].opt.body).etag).toBe("7");
    expect(puts()[0].opt.headers.authorization).toBe("Bearer neu");
  });
  it("anderer Inhaber: neue Sitzung beendet, nichts gesendet, Eingaben bleiben", async () => {
    await sitzungen("i-2");
    expect(await SP.kontoSitzungUebernehmen("neu")).toBe("fremd");
    expect(aufrufe.some((a) => a.url === "/api/abmelden")).toBe(true);
    expect(puts()).toHaveLength(0);
    expect(SP.ausstehend().art).toBe("abgemeldet");
    expect(SP.angemeldet()).toBe(false);
  });
  it("fehlender Inhaber in der Antwort: unklar statt fremd, neue Sitzung beendet, nichts gesendet", async () => {
    await sitzungen(undefined);
    expect(await SP.kontoSitzungUebernehmen("neu")).toBe("unklar");
    expect(aufrufe.some((a) => a.url === "/api/abmelden")).toBe(true);
    expect(puts()).toHaveLength(0);
    expect(SP.ausstehend().art).toBe("abgemeldet");
    expect(SP.angemeldet()).toBe(false);
  });
  it("neuerer wartender Auftrag nach 401: nochmalSchreiben sendet genau einmal den neueren Stand", async () => {
    await sitzungen("i-1");
    SP.schreib(stand(9), { onFehler: () => {} });
    expect(await SP.kontoSitzungUebernehmen("neu")).toBe("ok");
    expect(await SP.nochmalSchreiben()).toEqual({ ok: true });
    expect(puts()).toHaveLength(1);
    expect(JSON.parse(puts()[0].opt.body).bestand.mandanten[0].notiz).toHaveLength(9);
  });
  it("neuerer laufender Auftrag nach 401: nochmalSchreiben wartet ab und sendet den älteren nicht hinterher", async () => {
    let putLos;
    let putNr = 0;
    let tot = false;
    globalThis.fetch.mockImplementation(async (url, opt = {}) => {
      aufrufe.push({ url, opt });
      if (url === "/api/anmelden") return antwort(200, { token: "alt", rolle: "leitung", person: "p1" });
      if (url === "/api/abmelden") return antwort(200, {});
      if (opt.method === "PUT") {
        if (tot) return antwort(401, {});
        putNr += 1;
        return new Promise((res) => { putLos = () => res(antwort(200, { etag: "8" })); });
      }
      return antwort(200, { etag: "7", bestand: stand(), inhaber: "i-1", rolle: "leitung", person: "p1" });
    });
    await SP.anmelden("CODE", false);
    await SP.lies();
    tot = true;
    await SP.schreib(stand(1), { sofort: true, onFehler: () => {} });
    expect(SP.ausstehend().art).toBe("abgemeldet");
    tot = false; aufrufe.length = 0;
    expect(await SP.kontoSitzungUebernehmen("neu")).toBe("ok");
    const laufendNeu = SP.schreib(stand(9), { sofort: true, onFehler: () => {} });
    await vi.waitFor(() => expect(putNr).toBe(1));
    const wiederholung = SP.nochmalSchreiben();
    putLos();
    await laufendNeu;
    expect(await wiederholung).toEqual({ ok: true, nichts: true });
    expect(puts()).toHaveLength(1);
    expect(JSON.parse(puts()[0].opt.body).bestand.mandanten[0].notiz).toHaveLength(9);
  });
});
