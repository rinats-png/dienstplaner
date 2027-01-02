/* ==========================================================================
   W13-MAILBESTAETIGUNG-RACE (Wave 13 Deep E2E Audit D1, [P1])

   Befund: Nach dem Ändern und Verlassen (Blur) der E-Mail-Adresse unter
   „Benachrichtigungen“ fragte MailBestaetigung den Server nach genau 800 ms ab —
   400 ms vor Ablauf des Autosave-Timers (src/speicher.js, WARTE = 1200 ms).
   Folgen:
     1. „Code per E-Mail senden“ erschien bis zum Neuladen gar nicht.
     2. Bei Änderung einer bereits bestätigten Adresse blieb „Adresse bestätigt.“
        veraltet stehen.

   Korrektur:
     - src/speicher.js: passiver Abschluss-Hook speicherFertig() (wartet auf
       Debounce-Timer, laufenden Request und nachgeschaltete Änderungen, löst
       auch bei Fehler/Konfliktsperre sauber auf, erzwingt keinen vorzeitigen PUT).
     - src/ansichten/mailbestaetigung.jsx: setzt bei Adressänderung veralteten
       Bestätigungsstand sofort zurück, wartet einen Macrotask (damit App-Effekte
       SP.schreib zuerst einreihen) + SP.speicherFertig() und überschreibt den
       Zustand bei fehlgeschlagenem/ausstehendem Speichern nicht mit dem alten
       Serverstand.
   ========================================================================== */
// zeit-ok: Fake-Timer steuern ausschließlich den Autosave-Debounce (WARTE = 1200 ms).

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const WURZEL = path.resolve(import.meta.dirname, "..");

const lokalerSpeicher = () => {
  const d = new Map();
  return {
    getItem: (k) => (d.has(k) ? d.get(k) : null),
    setItem: (k, v) => d.set(k, String(v)),
    removeItem: (k) => d.delete(k),
    key: (i) => [...d.keys()][i] ?? null,
    get length() { return d.size; },
  };
};

const antwortVon = (status, d, kopf = {}) => ({
  status,
  ok: status < 400,
  json: async () => d,
  text: async () => JSON.stringify(d),
  headers: { get: (k) => kopf[String(k).toLowerCase()] ?? null },
});

const bestand = (email) => ({
  version: 9,
  mandanten: [{ id: "m1", name: "Haus", personen: [{ id: "p1", email }] }],
});

function umgebung(fetchImpl, lauscher = {}) {
  globalThis.localStorage = lokalerSpeicher();
  globalThis.sessionStorage = lokalerSpeicher();
  Object.defineProperty(globalThis, "navigator", { configurable: true, writable: true, value: {} });
  globalThis.window = {
    addEventListener: (art, fn) => { lauscher[art] = fn; },
    removeEventListener: (art) => { delete lauscher[art]; },
    location: { reload: () => {} },
  };
  globalThis.document = {
    addEventListener: (art, fn) => { lauscher[`doc:${art}`] = fn; },
    removeEventListener: (art) => { delete lauscher[`doc:${art}`]; },
    visibilityState: "visible",
  };
  globalThis.fetch = fetchImpl;
}

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("W13 SP.speicherFertig() gegen MailBestaetigung-Autosave-Race", () => {
  it("im Leerlauf sofort erfüllt ohne zusätzlichen Schreibvorgang", async () => {
    const aufrufe = [];
    umgebung((url, opt = {}) => {
      aufrufe.push(`${opt.method || "GET"} ${url}`);
      if (url === "/api/anmelden") return Promise.resolve(antwortVon(200, { token: "t-w13", name: "M", rolle: "mitarbeiter" }));
      return Promise.resolve(antwortVon(404, {}));
    });
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-w13-test", false);
    await SP.speicherFertig();
    expect(aufrufe.filter((a) => a.startsWith("PUT"))).toEqual([]);
  });

  it("wartet über WARTE (1200 ms) und laufenden PUT, bevor der Stand abgefragt wird", async () => {
    const ereignisse = [];
    let putAufloesen = null;
    umgebung((url, opt = {}) => {
      const key = `${opt.method || "GET"} ${url}`;
      ereignisse.push(`start:${key}`);
      if (url === "/api/anmelden") return Promise.resolve(antwortVon(200, { token: "t-w13", name: "M", rolle: "mitarbeiter" }));
      if (key === "PUT /api/bestand") {
        return new Promise((res) => {
          putAufloesen = () => {
            ereignisse.push("done:PUT /api/bestand");
            res(antwortVon(200, { ok: true }, { etag: '"2"' }));
          };
        });
      }
      if (key === "GET /zustellung/schluessel") {
        return Promise.resolve(antwortVon(200, { vapid: null, mail: true, mailbestaetigung: true }));
      }
      if (key === "GET /zustellung/mailbestaetigung") {
        return Promise.resolve(antwortVon(200, { modus: "angebot", adresse: true, bestaetigt: false, ausstehend: false }));
      }
      return Promise.resolve(antwortVon(404, {}));
    });

    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-w13-test", false);
    SP.schreib(bestand("mara.neu@example.org"), {});

    let fertig = false;
    const p = SP.speicherFertig().then(() => {
      fertig = true;
      return SP.mailBestaetigungStand();
    });

    // Nach 800 ms (alter Bug-Zeitpunkt) darf weder PUT gestartet noch speicherFertig erfüllt sein.
    await vi.advanceTimersByTimeAsync(800);
    expect(fertig).toBe(false);
    expect(ereignisse).not.toContain("start:PUT /api/bestand");

    // Nach 1200 ms startet PUT; solange dessen Antwort offen ist, wartet speicherFertig weiter.
    await vi.advanceTimersByTimeAsync(450);
    expect(ereignisse).toContain("start:PUT /api/bestand");
    expect(fertig).toBe(false);

    putAufloesen();
    const stand = await p;
    expect(fertig).toBe(true);
    expect(stand).toMatchObject({ modus: "angebot", adresse: true, bestaetigt: false });
    expect(ereignisse.indexOf("done:PUT /api/bestand"))
      .toBeLessThan(ereignisse.indexOf("start:GET /zustellung/mailbestaetigung"));
  });

  it("wartet auf eine nachgeschobene Änderung während des laufenden PUT", async () => {
    const puts = [];
    let ersterAufloesen = null;
    umgebung((url, opt = {}) => {
      const key = `${opt.method || "GET"} ${url}`;
      if (url === "/api/anmelden") return Promise.resolve(antwortVon(200, { token: "t-w13", name: "M", rolle: "mitarbeiter" }));
      if (key === "PUT /api/bestand") {
        const nr = puts.length + 1;
        puts.push(nr);
        if (nr === 1) return new Promise((res) => { ersterAufloesen = () => res(antwortVon(200, { ok: true }, { etag: '"2"' })); });
        return Promise.resolve(antwortVon(200, { ok: true }, { etag: '"3"' }));
      }
      return Promise.resolve(antwortVon(404, {}));
    });

    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-w13-test", false);
    SP.schreib(bestand("eins@example.org"), {});

    let fertig = false;
    const p = SP.speicherFertig().then(() => { fertig = true; });
    await vi.advanceTimersByTimeAsync(1250);
    expect(puts).toEqual([1]);

    // Zweite Änderung, während PUT #1 noch unterwegs ist
    SP.schreib(bestand("zwei@example.org"), {});
    ersterAufloesen();
    await Promise.resolve();
    await Promise.resolve();
    expect(fertig).toBe(false);

    await vi.advanceTimersByTimeAsync(1250);
    await p;
    expect(puts).toEqual([1, 2]);
    expect(fertig).toBe(true);
  });

  it("löst bei fehlgeschlagenem PUT (500) sauber auf und setzt ausstehend()", async () => {
    umgebung((url, opt = {}) => {
      const key = `${opt.method || "GET"} ${url}`;
      if (url === "/api/anmelden") return Promise.resolve(antwortVon(200, { token: "t-w13", name: "M", rolle: "mitarbeiter" }));
      if (key === "PUT /api/bestand") return Promise.resolve(antwortVon(500, { fehler: "kaputt" }));
      return Promise.resolve(antwortVon(404, {}));
    });
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-w13-test", false);
    SP.schreib(bestand("kaputt@example.org"), {});
    const p = SP.speicherFertig();
    await vi.advanceTimersByTimeAsync(1250);
    await expect(p).resolves.toBeUndefined();
    expect(SP.ausstehend()).not.toBeNull();
  });

  it("löst bei 409-Konfliktsperre sauber auf und markiert schreibenAusstehend()", async () => {
    umgebung((url, opt = {}) => {
      const key = `${opt.method || "GET"} ${url}`;
      if (url === "/api/anmelden") return Promise.resolve(antwortVon(200, { token: "t-w13", name: "M", rolle: "mitarbeiter" }));
      if (key === "PUT /api/bestand") return Promise.resolve(antwortVon(409, { fehler: "Gleichzeitig bearbeitet." }));
      return Promise.resolve(antwortVon(404, {}));
    });
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-w13-test", false);
    SP.schreib(bestand("konflikt@example.org"), {});
    const p = SP.speicherFertig();
    await vi.advanceTimersByTimeAsync(1250);
    await expect(p).resolves.toBeUndefined();
    expect(SP.schreibenAusstehend()).toBe(true);
  });

  it("löst bei allesAusstehendeVerwerfen() sofort auf, ohne einen PUT zu senden", async () => {
    const puts = [];
    umgebung((url, opt = {}) => {
      const key = `${opt.method || "GET"} ${url}`;
      if (url === "/api/anmelden") return Promise.resolve(antwortVon(200, { token: "t-w13", name: "M", rolle: "mitarbeiter" }));
      if (key === "PUT /api/bestand") puts.push(opt);
      return Promise.resolve(antwortVon(404, {}));
    });
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-w13-test", false);
    SP.schreib(bestand("verwerfen@example.org"), {});

    let fertig = false;
    const p = SP.speicherFertig().then(() => { fertig = true; });
    await Promise.resolve();
    expect(fertig).toBe(false);

    SP.allesAusstehendeVerwerfen();
    await Promise.resolve();
    expect(fertig).toBe(true);
    await expect(p).resolves.toBeUndefined();

    await vi.advanceTimersByTimeAsync(1500);
    expect(puts).toEqual([]);
    expect(SP.schreibenAusstehend()).toBe(false);
    expect(SP.ausstehend()).toBeNull();
  });

  it("löst bei vorgaengerVerwerfen() (fremder Inhaber nach Sitzungsende) sofort auf, ohne PUT", async () => {
    const puts = [];
    umgebung((url, opt = {}) => {
      const key = `${opt.method || "GET"} ${url}`;
      const auth = opt.headers?.authorization || opt.headers?.Authorization || "";
      if (url === "/api/anmelden") {
        const body = JSON.parse(opt.body || "{}");
        const token = body.zugangscode === "code-w13-b" ? "t-w13-b" : "t-w13-a";
        return Promise.resolve(antwortVon(200, { token, name: "M", rolle: "mitarbeiter" }));
      }
      if (key === "GET /api/bestand") {
        if (auth === "Bearer t-w13-a") {
          return Promise.resolve(antwortVon(200, { bestand: bestand("a@example.org"), etag: '"1"', inhaber: "inh-a", name: "A", rolle: "mitarbeiter" }, { etag: '"1"' }));
        }
        return Promise.resolve(antwortVon(200, { bestand: bestand("b@example.org"), etag: '"1"', inhaber: "inh-b", name: "B", rolle: "mitarbeiter" }, { etag: '"1"' }));
      }
      if (key === "GET /api/vollausgabe") {
        return Promise.resolve(antwortVon(401, { fehler: "Sitzung abgelaufen" }));
      }
      if (key === "PUT /api/bestand") {
        puts.push(opt);
        return Promise.resolve(antwortVon(200, { ok: true }, { etag: '"2"' }));
      }
      return Promise.resolve(antwortVon(404, {}));
    });
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-w13-a", false);
    await SP.lies();
    SP.schreib(bestand("alt@example.org"), {});

    let fertig = false;
    const p = SP.speicherFertig().then(() => { fertig = true; });
    await SP.vollausgabe().catch(() => {}); // 401 -> sitzungEndet setzt vorSitzungsende (inh-a)
    expect(fertig).toBe(false);

    const wechsel = await SP.codeSitzungUebernehmen("code-w13-b", false, undefined, () => true);
    expect(wechsel).toBe("fremd");
    await Promise.resolve();
    expect(fertig).toBe(true);
    await expect(p).resolves.toBeUndefined();

    await vi.advanceTimersByTimeAsync(1500);
    expect(puts).toEqual([]);
    expect(SP.schreibenAusstehend()).toBe(false);
  });

  it("löst bei neuLadenPflichtSetzen() erst nach pflichtAufnehmen()/pflichtMelden() auf", async () => {
    umgebung((url) => {
      if (url === "/api/anmelden") return Promise.resolve(antwortVon(200, { token: "t-w13", name: "M", rolle: "mitarbeiter" }));
      return Promise.resolve(antwortVon(404, {}));
    });
    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-w13-test", false);
    let fehlerLage = null;
    SP.schreib(bestand("pflicht@example.org"), { onFehler: (l) => { fehlerLage = l; } });

    const p = SP.speicherFertig().then(() => ({ ausstehend: SP.ausstehend(), pflicht: SP.neuLadenNoetig() }));
    SP.neuLadenPflichtSetzen();
    const res = await p;
    expect(fehlerLage?.art).toBe("neuLadenPflicht");
    expect(res.pflicht).toBe(true);
    expect(res.ausstehend?.art).toBe("neuLadenPflicht");

    const speicherSrc = readFileSync(path.join(WURZEL, "src/speicher.js"), "utf8");
    const fnMatch = speicherSrc.match(/export function neuLadenPflichtSetzen\(\)\s*\{([\s\S]*?)\n\}/);
    expect(fnMatch).not.toBeNull();
    const body = fnMatch[1];
    expect(body.indexOf("pflichtAufnehmen(a)")).toBeLessThan(body.indexOf("speicherRuhePruefen()"));
    expect(body.indexOf("pflichtMelden()")).toBeLessThan(body.indexOf("speicherRuhePruefen()"));
  });

  it("wartet bei beimSchliessen && vorher auch auf den parallelen keepalive-PUT", async () => {
    const lauscher = {};
    const puts = [];
    const aufloesen = [];
    umgebung((url, opt = {}) => {
      const key = `${opt.method || "GET"} ${url}`;
      if (url === "/api/anmelden") return Promise.resolve(antwortVon(200, { token: "t-w13", name: "M", rolle: "mitarbeiter" }));
      if (key === "PUT /api/bestand") {
        puts.push({ keepalive: !!opt.keepalive });
        return new Promise((res) => {
          aufloesen.push(() => res(antwortVon(200, { ok: true }, { etag: `"${puts.length + 1}"` })));
        });
      }
      return Promise.resolve(antwortVon(404, {}));
    }, lauscher);

    const SP = await import("../src/speicher.js");
    await SP.anmelden("code-w13-test", false);
    SP.schreib(bestand("eins@example.org"), {});

    let fertig = false;
    const p = SP.speicherFertig().then(() => { fertig = true; });
    await vi.advanceTimersByTimeAsync(1250);
    expect(puts).toHaveLength(1);

    SP.schreib(bestand("zwei@example.org"), {});
    lauscher.beforeunload({ preventDefault() {}, returnValue: "" });
    expect(puts).toHaveLength(2);
    expect(puts[1].keepalive).toBe(true);

    // PUT #1 endet zuerst; PUT #2 (keepalive, außerhalb von laufend) läuft noch.
    aufloesen[0]();
    for (let i = 0; i < 12; i++) await Promise.resolve();
    expect(fertig).toBe(false);

    aufloesen[1]();
    await p;
    expect(fertig).toBe(true);
    expect(SP.schreibenAusstehend()).toBe(false);
  });
});

describe("W13 MailBestaetigung-Vertrag (ohne festen 800-ms-Timer)", () => {
  it("setzt veralteten Stand sofort zurück, wartet auf speicherFertig() und übernimmt Fehler nicht als bestätigt", () => {
    const src = readFileSync(path.join(WURZEL, "src/ansichten/mailbestaetigung.jsx"), "utf8");
    expect(src).not.toMatch(/,\s*800\s*\)/);
    expect(src).toContain("SP.speicherFertig()");
    expect(src).toContain("prevEmailRef");
    expect(src).toMatch(/bestaetigt:\s*false,\s*ausstehend:\s*false/);
    expect(src).toMatch(/geaendert\s*&&\s*\(SP\.ausstehend\(\)\s*\|\|\s*SP\.schreibenAusstehend\(\)\)/);
    expect(src).toMatch(/mailBestaetigungStand\(\)[\s\S]*?\.catch\(/);
  });
});
