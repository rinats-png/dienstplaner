/* ==========================================================================
   STÖRUNGEN der Verwaltung durch die Leitung (Einladung, Faktorcode, Widerruf, Personalimport, Sicherung):
   Netzfehler, verlorene Antwort, Absage, hängende Antwort. Nichts gilt als gelungen, was nicht bestätigt ist;
   ein nur einmal gezeigter Code verschwindet nicht durch eine Absage.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import * as SP from "../src/speicher.js";
import { nachFehlschlag } from "../src/ansichten/einladungen.jsx";
import { erzeugeAblauf } from "../src/lib/import-ablauf.js";
import { erzeugeImportSchnittstelle } from "../src/lib/import-schnittstelle.js";

const antwort = (status, d) => ({ ok: status < 300, status, json: async () => d, headers: new Headers() });
const ohneRumpf = (status) => ({ ok: status < 300, status, json: async () => { throw new SyntaxError("x"); }, headers: new Headers() });
const netzfehler = async () => { throw new TypeError("Failed to fetch"); };
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const WEGE = [
  ["Einladung", () => SP.einladungAusstellen("p1")],
  ["Faktorcode", () => SP.faktorcodeAusstellen("p1")],
  ["Widerruf", () => SP.einladungWiderrufen("e1")],
];

describe.each(WEGE)("%s", (_, senden) => {
  it("Netzfehler, 2xx ohne Rumpf, 502: Ausgang offen, verständliche Meldung", async () => {
    for (const f of [netzfehler, async () => ohneRumpf(200), async () => ohneRumpf(502)]) {
      vi.stubGlobal("fetch", f);
      await expect(senden()).rejects.toMatchObject({ offen: true, message: expect.stringMatching(/Keine Antwort vom Server/) });
    }
  });
  it("429 nennt die Wartezeit und gilt nicht als offen", async () => {
    vi.stubGlobal("fetch", async () => antwort(429, { fehler: "zu viele Anfragen", text: "Bitte in 30 Minuten erneut versuchen." }));
    const e = await senden().catch((x) => x);
    expect(e.message).toMatch(/30 Minuten/);
    expect(e.offen).toBeFalsy();
  });
  it("hängende Antwort: bricht nach der Zeitgrenze ab (Knopf bleibt nicht gesperrt)", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", (_u, o) => new Promise((_j, nein) => { o.signal.addEventListener("abort", () => nein(new Error("abort"))); }));
    const p = expect(senden()).rejects.toThrow(/Keine Antwort vom Server/);
    await vi.advanceTimersByTimeAsync(SP.SCHREIBEN_ZEITGRENZE);
    await p;
  });
});

describe("Einmal gezeigter Code", () => {
  const gezeigt = { fuer: "p1", einladung: "x" };
  it("bleibt bei einer Absage und bei offenem Ausgang für eine andere Person", () => {
    expect(nachFehlschlag(gezeigt, "p1", { status: 403 })).toBe(gezeigt);
    expect(nachFehlschlag(gezeigt, "p1", { status: 429 })).toBe(gezeigt);
    expect(nachFehlschlag(gezeigt, "p2", { offen: true })).toBe(gezeigt);
  });
  it("verschwindet, wenn für dieselbe Person offen ist, ob schon ein neuer gilt", () => {
    expect(nachFehlschlag(gezeigt, "p1", { offen: true })).toBe(null);
  });
});

describe("Personalimport: Übernahme", () => {
  async function bisVorschau(uebernahmen) {
    const ja = (daten) => async () => ({ ok: true, daten });
    const ablauf = erzeugeAblauf({
      upload: ja({ vorgang: "v1", blaetter: [] }), analyse: ja({ datensaetze: [] }),
      vorschau: ja({ vorschau: {}, bestaetigung: "h", bereit: true }),
      uebernahme: () => uebernahmen.shift()(),
    });
    await ablauf.hochladen({ name: "a.csv" });
    await ablauf.vorschauErstellen();
    ablauf.bestaetigtSetzen(true);
    return ablauf;
  }
  const echt = (fetchFn) => () => erzeugeImportSchnittstelle({ fetchFn }).uebernahme({ vorgang: "v1", bestaetigung: "h" });

  it.each([["Netzfehler", netzfehler], ["Proxy 502", async () => ohneRumpf(502)], ["200 ohne Rumpf", async () => ohneRumpf(200)]])(
    "%s: weder „nichts übernommen“ noch „abgeschlossen“", async (_, f) => {
      const a = await bisVorschau([echt(f)]);
      expect(await a.uebernehmen()).toBe(false);
      expect(a.zustand()).toMatchObject({ schritt: "vorschau", laeuft: false, fehlercode: "UEBERNAHME_OFFEN" });
      expect(a.zustand().fehler).not.toMatch(/nichts übernommen/);
    });
  it("erneuter Versuch nach verlorener Antwort schließt mit dem Ergebnis des Servers ab", async () => {
    const a = await bisVorschau([echt(netzfehler),
      echt(async () => antwort(409, { code: "BEREITS_UEBERNOMMEN", ergebnis: { zaehler: { neu: 3 } } }))]);
    await a.uebernehmen();
    expect(await a.uebernehmen()).toBe(true);
    expect(a.zustand()).toMatchObject({ schritt: "fertig", ergebnis: { neu: 3 }, fehler: null });
  });
});

describe("Sicherung anlegen", () => {
  it("Netzfehler und 504: Ausgang offen statt „Failed to fetch“ oder „nicht angelegt“", async () => {
    for (const f of [netzfehler, async () => ohneRumpf(504)]) {
      vi.stubGlobal("fetch", f);
      await expect(SP.sicherung()).rejects.toThrow(/ob die Sicherung angelegt wurde, ist offen/);
    }
  });
});
