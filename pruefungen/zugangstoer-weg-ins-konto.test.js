/* Weg ins Konto bei Netzfehler, verlorener Antwort, 429 und 500: verständliche Meldung statt „Failed to fetch“, die
   Wartezeit bei 429, kein „Sitzung abgelaufen“ bei einem Serverfehler, und der ganze Einladungslink im Feld zählt. */
import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";

let SP, E, K, B;
beforeAll(async () => {
  SP = await import("../src/speicher.js");
  E = await import("../src/ansichten/einladungen.jsx");
  K = await import("../src/lib/konto-api.js");
  B = await import("../src/betreiber-2fa.jsx");
}, 60000);
afterEach(() => vi.unstubAllGlobals());

const json = (status, d) => async () => new Response(JSON.stringify(d), { status });
const html = (status) => async () => new Response("<html>Bad Gateway</html>", { status });
const netzWeg = async () => { throw new TypeError("Failed to fetch"); };
const fehlerVon = async (arbeit) => { try { await arbeit(); } catch (e) { return e; } throw new Error("kein Fehler"); };
const ZUVIEL = { fehler: "zu viele Anfragen", text: "Bitte in 5 Minuten erneut versuchen.", wartet: 300 };

describe("Anmeldung mit Code und Demo", () => {
  const wege = [["anmelden", () => SP.anmelden("AAAA-BBBB-CCCC", false)], ["demoOeffnen", () => SP.demoOeffnen("d1", false)]];
  for (const [name, weg] of wege) {
    it(`${name}: ohne Netz und bei HTML vom Proxy eine deutsche Meldung`, async () => {
      for (const f of [netzWeg, html(502), html(200)]) {
        vi.stubGlobal("fetch", f);
        const e = await fehlerVon(weg);
        expect(e.message).toMatch(/Keine Verbindung zum Server/);
        expect(e.message).not.toMatch(/fetch|JSON|token/i);
      }
    });
    it(`${name}: 429 nennt die Wartezeit`, async () => {
      vi.stubGlobal("fetch", json(429, ZUVIEL));
      expect((await fehlerVon(weg)).message).toBe("Zu viele Versuche. Bitte in 5 Minuten erneut versuchen.");
    });
  }
  it("die Absage mit zweitem Faktor bleibt erkennbar", async () => {
    vi.stubGlobal("fetch", json(401, { fehler: "Code aus der App fehlt.", zweifaktor: "erforderlich" }));
    const e = await fehlerVon(() => SP.anmelden("AAAA-BBBB-CCCC", false));
    expect([e.message, e.zweifaktor]).toEqual(["Code aus der App fehlt.", "erforderlich"]);
  });
});

describe("Einladung einlösen", () => {
  const weg = () => SP.einladungAnnehmen("x".repeat(43));
  it("verlorene Antwort: sagt, was zu tun ist, falls die Einladung danach als verwendet gilt", async () => {
    for (const f of [netzWeg, html(504), html(200)]) {
      vi.stubGlobal("fetch", f);
      const e = await fehlerVon(weg);
      expect(e.message).toMatch(/Antwort vom Server ist nicht angekommen.*noch einmal.*gesperrt/);
    }
  });
  it("Servermeldungen bleiben, 429 mit Wartezeit", async () => {
    vi.stubGlobal("fetch", json(410, { fehler: "Diese Einladung ist ungültig." }));
    expect((await fehlerVon(weg)).message).toBe("Diese Einladung ist ungültig.");
    vi.stubGlobal("fetch", json(429, ZUVIEL));
    expect((await fehlerVon(weg)).message).toMatch(/in 5 Minuten/);
  });
  it("der eingefügte Link zählt wie die Einladung selbst", () => {
    const t = "A".repeat(43);
    expect(E.einladungAusEingabe(`  ${E.einladungsLink("https://app.example", t)} `)).toBe(t);
    expect(E.einladungAusEingabe(` ${t} `)).toBe(t);
    expect(E.einladungAusEingabe("https://app.example/einladung#einladung=kurz")).toBe("https://app.example/einladung#einladung=kurz");
  });
  it("mit angezeigtem Code schließt der Bereich nur nach Rückfrage, während des Einlösens gar nicht", () => {
    const nein = { confirm: vi.fn(() => false) };
    expect(E.darfSchliessen(null, nein)).toBe(true);
    expect(nein.confirm).not.toHaveBeenCalled();
    expect(E.darfSchliessen("laeuft", { confirm: () => true })).toBe(false);
    expect(E.darfSchliessen("code", nein)).toBe(false);
    expect(E.darfSchliessen("code", { confirm: () => true })).toBe(true);
  });
});

describe("Konto und zweiter Faktor", () => {
  it("Arbeitsbereiche: „abgelaufen“ nur bei 401, nicht bei 500", async () => {
    expect((await fehlerVon(() => K.mitgliedschaften(json(500, { ok: false })))).message).not.toMatch(/abgelaufen/);
    expect((await fehlerVon(() => K.mitgliedschaften(json(401, { ok: false })))).message).toMatch(/abgelaufen/);
  });
  it("wiederholbar sind kein Netz, 429 und Serverfehler — nicht eine Absage", () => {
    for (const status of [0, 429, 500, 503]) expect(K.voruebergehend({ status })).toBe(true);
    for (const x of [{ status: 400 }, { status: 410 }, { status: 200 }, {}, null]) expect(K.voruebergehend(x)).toBe(false);
  });
  it("Zugangscode, zweiter Faktor: 429 nennt die Wartezeit", () => {
    expect(B.absageText({ status: 429, ...ZUVIEL })).toBe("Zu viele Versuche. Bitte in 5 Minuten erneut versuchen.");
    expect(B.absageText({ status: 401, fehler: "Code falsch." })).toBe("Code falsch.");
  });
});
