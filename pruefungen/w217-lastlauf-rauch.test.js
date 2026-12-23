/* W217 (WP-48.9, Teil 2 und 3): Rauchtest der Lastlauf-Werkzeuge (werkzeug/wp48-lastlauf.mjs, wp48-gleichwertig.mjs und
   der B-/Bremsen-Optionen in wp48-messung.mjs). Klein (20 × 12), synthetisch, Wegwerfablage, über den echten Handler.
   Die Messung selbst läuft von Hand; Werte sind lokal und kein Produktionsnachweis. */
import { describe, it, expect, vi } from "vitest";

const M = await import("../werkzeug/wp48-messung.mjs");
const L = await import("../werkzeug/wp48-lastlauf.mjs");
const G = await import("../werkzeug/wp48-gleichwertig.mjs");
const { GRENZEN } = await import("../server/lib/schutz.mjs");

const lauf = (extra = {}) => ({ nr: 1, teilput: { teilPutRumpfKB: 0.3, teilPutStatus: 200, teilPutP95Ms: 500, teilPutSchleifeMaxMs: 100 },
  abschluss: { stufeAHaltMs: 900, stufeBHaltMs: 100 },
  nebenbetriebOberflaeche: { fehlerGesamt: 0, fehlerStatus: {}, fehlerProben: [] },
  nebenbetriebDauerlast: { fehlerGesamt: 0, fehlerStatus: {}, fehlerProben: [] },
  stempel: { stempelMaxMs: 3000, stempelStatus: { "200": 100 }, gesundStufen: { ok: 40 }, gesundRouteMaxMs: 5, gesundFrischMaxMs: 20, platteA: { vermerkMaxKB: 2, bytes: 1000, scherbenMaxKB: 50 } },
  gleichwertig: { gleichwertig: true, geaendertGegenStart: true }, ...extra });

describe("W217 Auswertung (ohne Messung)", () => {
  it("R1 jeder Durchlauf muss das Ziel erfüllen: ein schlechter Durchlauf macht die Zelle rot, Grenzwert selbst ist nicht erfüllt", () => {
    expect(L.zelleAuswerten([lauf(), lauf(), lauf()]).alleErfuellt).toBe(true);
    const schlecht = lauf({ teilput: { teilPutRumpfKB: 0.3, teilPutStatus: 200, teilPutP95Ms: 1000, teilPutSchleifeMaxMs: 100 } });
    const a = L.zelleAuswerten([lauf(), schlecht, lauf()]);
    expect(a.alleErfuellt).toBe(false);
    expect(a.kriterien["3 Teil-PUT p95"].erfuellt).toBe(false);
    expect(a.kriterien["3 Teil-PUT p95"].schlechtester).toBe(1000);
  });
  it("R2 kritisch bei /gesund, 503 bei Stempeln, fehlende Gleichwertigkeit und 413 machen die Zelle rot", () => {
    expect(L.zelleAuswerten([lauf({ stempel: { ...lauf().stempel, gesundStufen: { ok: 3, kritisch: 1 } } })]).kriterien["5 /gesund unter Last"].erfuellt).toBe(false);
    expect(L.zelleAuswerten([lauf({ stempel: { ...lauf().stempel, stempelStatus: { "200": 49, "503 SPERRZEIT": 1 } } })]).kriterien["4 Stempel Status"].erfuellt).toBe(false);
    expect(L.zelleAuswerten([lauf({ gleichwertig: { gleichwertig: false, geaendertGegenStart: true, ersterUnterschied: "/mandanten/0/x" } })])
      .kriterien["6 Gleichwertigkeit (Orakel Voll-Weg)"].erfuellt).toBe(false);
    expect(L.zelleAuswerten([lauf({ teilput: { ...lauf().teilput, teilPutStatus: 413 } })]).kriterien["2 kein 413"].erfuellt).toBe(false);
  });
  it("R3 Bericht: Kennzeichnung als lokale Messung, Fehlerantworten von B und offene Kriterien stehen drin", () => {
    const dl = [lauf({ nebenbetriebDauerlast: { fehlerGesamt: 2, fehlerStatus: { "Teil-PUT 429": 2 }, fehlerProben: [{ art: "Teil-PUT", status: 429, antwort: "{}" }] } })];
    const e = { schema: L.SCHEMA, kennzeichnung: L.KENNZEICHNUNG, erzeugtAm: "2026-12-06T10:00:00Z", umgebung: L.umgebung(), seed: 1, laufenderMonat: "2026-11",
      parameter: { durchlaeufe: 1, wiederholungen: 3, bTaktMs: 1000 }, zellen: [{ personen: 60, monate: 36, durchlaeufe: dl, auswertung: L.zelleAuswerten(dl) }] };
    const md = L.berichtMarkdown(e);
    expect(md).toMatch(/kein Produktionsnachweis/);
    expect(md).toMatch(/Teil-PUT 429/);
    expect(md).toMatch(/inkrementell: false/);
    expect(L.KENNZEICHNUNG).toMatch(/kein Produktionsnachweis/);
  });
  it("R8 --inkrementell: Default bleibt false, Flag aktiviert, Env wirkt nur bei genau true, Bericht weist inkrementell aus, Env wird wiederhergestellt", async () => {
    expect(L.parameterAusArgs(["--aus", "/tmp/x"], {}).inkrementell).toBe(false);
    expect(L.parameterAusArgs(["--aus", "/tmp/x", "--inkrementell"], {}).inkrementell).toBe(true);
    expect(L.parameterAusArgs(["--aus", "/tmp/x"], { CENTRIC_TEILPUT_INKREMENTELL: "true" }).inkrementell).toBe(true);
    expect(L.parameterAusArgs(["--aus", "/tmp/x"], { CENTRIC_TEILPUT_INKREMENTELL: "an" }).inkrementell).toBe(false);
    const basis = { schema: L.SCHEMA, kennzeichnung: L.KENNZEICHNUNG, erzeugtAm: "2026-12-23T18:00:00Z", umgebung: L.umgebung(), seed: 1, laufenderMonat: "2026-11",
      parameter: { durchlaeufe: 1, wiederholungen: 3, bTaktMs: 1000, inkrementell: true }, inkrementell: true, zellen: [] };
    expect(L.berichtMarkdown(basis)).toMatch(/inkrementell: true/);
    expect(L.berichtMarkdown({ ...basis, inkrementell: false, parameter: { ...basis.parameter, inkrementell: false } })).toMatch(/inkrementell: false/);
    const vorher = process.env.CENTRIC_TEILPUT_INKREMENTELL;
    try {
      delete process.env.CENTRIC_TEILPUT_INKREMENTELL;
      await expect(M.teilputMessen(20, 12, { bremsen: "irgendwas", inkrementell: true, ohneAbschluss: true })).rejects.toThrow(/unbekannter Wert/);
      expect(process.env.CENTRIC_TEILPUT_INKREMENTELL).toBeUndefined();
      process.env.CENTRIC_TEILPUT_INKREMENTELL = "true";
      await expect(M.teilputMessen(20, 12, { bremsen: "irgendwas", inkrementell: false, ohneAbschluss: true })).rejects.toThrow(/unbekannter Wert/);
      expect(process.env.CENTRIC_TEILPUT_INKREMENTELL).toBe("true");
    } finally {
      if (vorher === undefined) delete process.env.CENTRIC_TEILPUT_INKREMENTELL;
      else process.env.CENTRIC_TEILPUT_INKREMENTELL = vorher;
    }
  });
});

describe("W217 Messoptionen über den echten Handler (20 × 12)", { timeout: 300000 }, () => {
  it("R4 bremsen: ohne-schreiben nimmt die Art teile für den Lauf aus GRENZEN und stellt sie danach wieder her; unbekannter Wert wirft", async () => {
    const vorher = GRENZEN.teile;
    const z = await M.teilputMessen(20, 12, { wiederholungen: 2, bModus: "oberflaeche", bTaktMs: 50, bremsen: "ohne-schreiben", ohneAbschluss: true });
    expect(z.bremsen).toBe("ohne-schreiben");
    expect(z.bModus).toBe("oberflaeche");
    expect(z.teilPutStatus).toBe(200);
    expect(GRENZEN.teile).toBe(vorher);
    expect(GRENZEN["lesen-raum"]).toBeDefined();
    await expect(M.teilputMessen(20, 12, { bremsen: "irgendwas", ohneAbschluss: true })).rejects.toThrow(/unbekannter Wert/);
    expect(GRENZEN.teile).toBe(vorher);
  });
  it("R5 Fehlerstatus von B wird mit Art, Status, Code und Antwortkörper festgehalten (künstlich: Schreibbremse eng gestellt)", async () => {
    const alt = GRENZEN.teile;
    GRENZEN.teile = { ...alt, versuche: 2 };
    try {
      const z = await M.teilputMessen(20, 12, { wiederholungen: 4, bModus: "dauer", bremsen: "an", ohneAbschluss: true });
      expect(Object.keys(z.bFehlerStatus).some((k) => /^Teil-PUT 429/.test(k))).toBe(true);
      expect(z.bFehlerProben[0]).toMatchObject({ art: "Teil-PUT", status: 429 });
      expect(z.bFehlerProben[0].antwort).toMatch(/zu viele Anfragen/);
      expect(z.bAnfragen["Teil-PUT"]).toBeGreaterThan(2);
    } finally { GRENZEN.teile = alt; }
  });
  it("R9 vollPut crasht nicht bei 429 vom vorangestellten GET, sondern zählt den Status (künstlich: Lesebremse eng gestellt)", async () => {
    vi.resetModules();
    const { GRENZEN: g } = await import("../server/lib/schutz.mjs");
    const { teilputMessen } = await import("../werkzeug/wp48-messung.mjs");
    const alt = g.bestandlesen;
    g.bestandlesen = { ...alt, versuche: 3 };
    try {
      const z = await teilputMessen(20, 12, { wiederholungen: 3, bModus: "oberflaeche", bTaktMs: 500, bremsen: "an", ohneAbschluss: true });
      expect(z.getStatus).toBe(200);
      expect(z.teilPutStatus).toBe(200);
      expect(z.vollPutLaeufe).toBe(3);
      expect(z.vollPutStatus).toBe(429);
    } finally { g.bestandlesen = alt; }
  });
});

describe("W217 Gleichwertigkeit gegen den Voll-Weg als Orakel", { timeout: 300000 }, () => {
  it("R6 Teilweg und Voll-Weg liefern denselben Bestand; die Folge hat etwas geändert", async () => {
    const g = await G.gleichwertigMessen(20, 12, { schritte: 4 });
    expect(g.ersterUnterschied).toBeNull();
    expect(g.gleichwertig).toBe(true);
    expect(g.geaendertGegenStart).toBe(true);
    expect(g.hashTeilweg).toBe(g.hashVollweg);
    expect(g.schritte).toBeGreaterThan(2);
    expect(g.schritte + g.uebersprungen).toBeGreaterThanOrEqual(6);
  });
  it("R7 das Orakel erkennt einen Unterschied (ersterUnterschied nennt den Pfad)", () => {
    expect(G.ersterUnterschied({ a: { b: [1, 2] } }, { a: { b: [1, 3] } })).toBe("/a/b/1");
    expect(G.ersterUnterschied({ a: 1 }, { a: 1 })).toBeNull();
  });
});
