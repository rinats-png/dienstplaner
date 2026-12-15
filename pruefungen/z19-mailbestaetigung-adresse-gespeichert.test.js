/* ==========================================================================
   Z19 (Stabilisierung 15.12.2026) — die Mailbestätigung sendet den Code an die
   Adresse, die die Person gerade eingegeben hat, nicht an die zuvor gespeicherte

   Befund: Die Oberfläche speichert die geänderte Adresse zeitverzögert (src/speicher.js,
   WARTE 1200 ms). „Code per E-Mail senden“ gleich nach der Eingabe erreichte den
   Server vor dem Speichern; der Server sendet (richtig) nur an die GESPEICHERTE
   Adresse — der Code ging an die alte Adresse, die Oberfläche meldete „Code
   verschickt“. Korrektur: Vor dem Anfordern wird ausstehendes Speichern
   abgeschlossen (SP.schreibenAbschliessen); gelingt das nicht, wird nichts angefordert.
   ========================================================================== */
// zeit-ok: keine Uhr — geprüft wird nur die Reihenfolge der Aufrufe (der Zeitgeber des Speicherns wird nicht abgewartet).

import { describe, it, expect, beforeEach, vi } from "vitest";

const lokalerSpeicher = () => { const d = new Map(); return { getItem: (k) => (d.has(k) ? d.get(k) : null),
  setItem: (k, v) => d.set(k, String(v)), removeItem: (k) => d.delete(k),
  key: (i) => [...d.keys()][i] ?? null, get length() { return d.size; } }; };
const antwortVon = (status, d, kopf = {}) => ({ status, ok: status < 400, json: async () => d, text: async () => JSON.stringify(d),
  headers: { get: (k) => kopf[String(k).toLowerCase()] ?? null } });

let aufrufe, putStatus;
function umgebung() {
  aufrufe = [];
  putStatus = 200;
  globalThis.localStorage = lokalerSpeicher();
  globalThis.sessionStorage = lokalerSpeicher();
  Object.defineProperty(globalThis, "navigator", { configurable: true, writable: true, value: {} });
  globalThis.window = { addEventListener: () => {}, removeEventListener: () => {}, location: { reload: () => {} } };
  globalThis.document = { addEventListener: () => {}, removeEventListener: () => {}, visibilityState: "visible" };
  globalThis.fetch = (url, opt = {}) => {
    const art = `${opt.method || "GET"} ${url}`;
    aufrufe.push(art);
    if (url === "/api/anmelden") return Promise.resolve(antwortVon(200, { token: "t-nur-zum-pruefen", name: "B", rolle: "mitarbeiter" }));
    if (art === "PUT /api/bestand") return Promise.resolve(putStatus === 200
      ? antwortVon(200, { ok: true }, { etag: '"2"' }) : antwortVon(putStatus, { fehler: "nein" }));
    if (art === "POST /zustellung/mailbestaetigung/anfordern") return Promise.resolve(antwortVon(200, { ok: true }));
    return Promise.resolve(antwortVon(404, {}));
  };
}
const bestand = (email) => ({ version: 9, mandanten: [{ id: "m1", name: "Haus", personen: [{ id: "p1", email }] }] });

beforeEach(() => { vi.resetModules(); });

describe("Z19 SP.mailBestaetigungAnfordern", () => {
  it("noch nicht gespeicherte Adresse: erst speichern, dann den Code anfordern", async () => {
    umgebung();
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    SP.schreib(bestand("neu@beispiel.example"), {});          // wartet im Zeitgeber, wie nach der Eingabe
    expect(SP.schreibenAusstehend()).toBe(true);
    const r = await SP.mailBestaetigungAnfordern();
    const i = aufrufe.indexOf("PUT /api/bestand"), k = aufrufe.indexOf("POST /zustellung/mailbestaetigung/anfordern");
    expect(i, "die Adresse wurde gespeichert").toBeGreaterThanOrEqual(0);
    expect(k, "der Code wurde angefordert").toBeGreaterThan(i);
    expect(r.ok).toBe(true);
  });

  it("Speichern scheitert: nichts wird angefordert, die Person erfährt es", async () => {
    umgebung();
    putStatus = 500;
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    SP.schreib(bestand("neu@beispiel.example"), {});
    const r = await SP.mailBestaetigungAnfordern();
    expect(aufrufe).not.toContain("POST /zustellung/mailbestaetigung/anfordern");
    expect(r.ok).toBe(false);
    expect(r.text).toMatch(/gespeichert/);
  });

  it("nichts ausstehend: wie bisher, nur der Aufruf", async () => {
    umgebung();
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-nur-zum-pruefen", false);
    const r = await SP.mailBestaetigungAnfordern();
    expect(aufrufe.filter((a) => a.startsWith("PUT"))).toEqual([]);
    expect(r.ok).toBe(true);
  });
});
