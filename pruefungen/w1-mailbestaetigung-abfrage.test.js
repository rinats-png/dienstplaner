/* ==========================================================================
   BEFUND W1-L2 (Live-Prüfung 2026-12-03) — die Oberfläche fragt die
   Mailbestätigung nur, wenn der Server sie anbietet (src/speicher.js)

   Verwaltung › Rechtliches rief für jede Rolle GET /zustellung/mailbestaetigung.
   Bei ausgeschaltetem Schalter antwortet der Weg absichtlich 404 (zustellung.mjs,
   E-9) — der Browser meldet jede solche Antwort als Konsolenfehler, gleich wie
   das Skript sie behandelt. Deshalb fragt die Oberfläche erst /zustellung/schluessel
   (mit Sitzung, Ja/Nein) und den Stand nur bei „ja“.
   ========================================================================== */
// zeit-ok: keine Uhr — geprüft werden nur die Aufrufe.

import { describe, it, expect, beforeEach, vi } from "vitest";

const lokalerSpeicher = () => { const d = new Map(); return { getItem: (k) => (d.has(k) ? d.get(k) : null),
  setItem: (k, v) => d.set(k, String(v)), removeItem: (k) => d.delete(k),
  key: (i) => [...d.keys()][i] ?? null, get length() { return d.size; } }; };
const antwortVon = (status, d) => ({ status, ok: status < 400, json: async () => d, headers: { get: () => null } });

let aufrufe;
function umgebung({ schluessel = { status: 200, d: { vapid: null, mail: false, mailbestaetigung: false } },
  stand = { modus: "angebot", adresse: true, bestaetigt: false, ausstehend: false } } = {}) {
  aufrufe = [];
  globalThis.localStorage = lokalerSpeicher();
  globalThis.sessionStorage = lokalerSpeicher();
  Object.defineProperty(globalThis, "navigator", { configurable: true, writable: true, value: {} });
  globalThis.window = { addEventListener: () => {}, removeEventListener: () => {}, location: { reload: () => {} } };
  globalThis.document = { addEventListener: () => {}, removeEventListener: () => {}, visibilityState: "visible" };
  globalThis.fetch = (url, opt = {}) => {
    aufrufe.push({ url, auth: (opt.headers || {}).authorization });
    if (url === "/api/anmelden") return Promise.resolve(antwortVon(200, { token: "t-nur-zum-pruefen", name: "B", rolle: "betriebsrat" }));
    if (url === "/zustellung/schluessel") return Promise.resolve(antwortVon(schluessel.status, schluessel.d));
    if (url === "/zustellung/mailbestaetigung") return Promise.resolve(antwortVon(200, stand));
    return Promise.resolve(antwortVon(404, {}));
  };
}

beforeEach(() => { vi.resetModules(); });

describe("SP.mailBestaetigungStand", () => {
  it("Schalter aus (mailbestaetigung: false): kein Aufruf des Stands, Ergebnis null", async () => {
    umgebung();
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    expect(await SP.mailBestaetigungStand()).toBe(null);
    expect(aufrufe.map((a) => a.url)).not.toContain("/zustellung/mailbestaetigung");
  });

  it("die Abfrage des Schalters trägt die Sitzung (ohne sie antwortet der Server 401)", async () => {
    umgebung();
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    await SP.mailBestaetigungStand();
    const s = aufrufe.find((a) => a.url === "/zustellung/schluessel");
    expect(s && s.auth).toBe("Bearer t-nur-zum-pruefen");
  });

  it("Schalter an: Stand wird gelesen und geliefert", async () => {
    umgebung({ schluessel: { status: 200, d: { vapid: null, mail: true, mailbestaetigung: true } } });
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    expect(await SP.mailBestaetigungStand()).toMatchObject({ modus: "angebot", adresse: true });
    expect(aufrufe.map((a) => a.url)).toContain("/zustellung/mailbestaetigung");
  });

  it("Schalterabfrage scheitert oder kennt das Feld nicht: nichts anzeigen, kein Aufruf des Stands", async () => {
    for (const schluessel of [{ status: 401, d: {} }, { status: 200, d: { vapid: null, mail: false } }]) {
      vi.resetModules();
      umgebung({ schluessel });
      const SP = await import("../src/speicher.js");
      await SP.anmelden("code-nur-zum-pruefen", false);
      expect(await SP.mailBestaetigungStand()).toBe(null);
      expect(aufrufe.map((a) => a.url)).not.toContain("/zustellung/mailbestaetigung");
    }
  });
});
