/* ==========================================================================
   BL-K1-15 (Erfolgskontrolle der Auslieferung): zugangssperreLage() / detailInhalt() in server/lib/gesund.mjs

   Die Auslieferungsvorlage (werkzeug/ausliefern/) fragt im Container /gesund?detail=1 und wertet das Feld "zugangssperre" aus.
   Hier: wann das Feld "geschlossen" meldet (Rücksprung, Tor, Räume, Codebuch, Kontobuch nicht prüfbar), dass ein Hinweis ohne
   Sperre NICHT dazu zählt, dass das Feld nur im Detail liegt (nicht in "pruefungen") und immer den aktuellen Stand nennt.
   Die Zustände der beiden Bücher kommen aus Attrappen (ihre echte Entstehung prüfen em6-rollback-codes und be1-konto-widerrufbuch).
   ========================================================================== */
import { describe, it, expect, beforeEach, vi } from "vitest";

const buch = vi.hoisted(() => ({ code: false, konto: false }));
vi.mock("../server/lib/widerrufbuch.mjs", async (original) => ({ ...(await original()), widerrufbuchLage: () => ({ stufe: "ok" }), widerrufbuchUnklar: () => buch.code }));
vi.mock("../server/lib/kontowiderrufbuch.mjs", async (original) => ({ ...(await original()), kontoWiderrufbuchLage: () => ({ stufe: "ok" }), kontoWiderrufbuchUnklar: () => buch.konto }));

process.env.NODE_ENV = "test";
const G = await import("../server/lib/gesund.mjs");
const T = await import("../server/lib/widerrufstand-tor.mjs");

beforeEach(() => { buch.code = false; buch.konto = false; T.widerrufstandTorZuruecksetzen(); });

describe("zugangssperreLage", () => {
  it("nichts gesperrt: offen", () => {
    expect(G.zugangssperreLage()).toEqual({ geschlossen: false, arten: [], raeume: 0 });
  });
  it("Hinweis ohne Sperre (Höchststand der Ablage fehlte) und laufende Warnung sind keine geschlossene Sperre", () => {
    T.widerrufstandHinweisSetzen("Höchststand fehlt in Ablage und Zustand (Erstinbetriebnahme)");
    T.widerrufstandLaufendSetzen("laufende Rücksprungprüfung nicht möglich");
    expect(G.zugangssperreLage().geschlossen).toBe(false);
  });
  it("Rücksprung erkannt: geschlossen, Art ruecksprung (nicht zusätzlich tor)", () => {
    T.widerrufstandRuecksprungSperren({ quelle: "letzte-kopie", buecher: ["code"], fehlend: 2 });
    expect(G.zugangssperreLage()).toEqual({ geschlossen: true, arten: ["ruecksprung"], raeume: 0 });
  });
  it("Widerrufstand beim Start nicht angewandt (Tor zu): Art tor", () => {
    T.widerrufstandTorSchliessen();
    expect(G.zugangssperreLage()).toEqual({ geschlossen: true, arten: ["tor"], raeume: 0 });
  });
  it("einzelne Räume gesperrt: Art raeume mit Zahl", () => {
    T.widerrufstandRaeumeSperren(["raum-a", "raum-b"]);
    expect(G.zugangssperreLage()).toEqual({ geschlossen: true, arten: ["raeume"], raeume: 2 });
  });
  it("Zugangscode-Buch oder Konto-Widerrufbuch nicht prüfbar: geschlossen, je eine Art", () => {
    buch.code = true;
    expect(G.zugangssperreLage()).toEqual({ geschlossen: true, arten: ["codebuch"], raeume: 0 });
    buch.code = false; buch.konto = true;
    expect(G.zugangssperreLage()).toEqual({ geschlossen: true, arten: ["kontobuch"], raeume: 0 });
    buch.code = true;
    expect(G.zugangssperreLage().arten).toEqual(["codebuch", "kontobuch"]);
  });
  it("mehrere Ursachen zugleich werden alle genannt", () => {
    T.widerrufstandRuecksprungSperren({ quelle: "x" });
    T.widerrufstandRaeumeSperren(["r"]);
    buch.konto = true;
    expect(G.zugangssperreLage()).toEqual({ geschlossen: true, arten: ["ruecksprung", "raeume", "kontobuch"], raeume: 1 });
  });
});

describe("echte Bücher", () => {
  it("die beiden Zustandsfunktionen existieren in den echten Modulen und melden im Ausgangszustand nichts", async () => {
    const W = await vi.importActual("../server/lib/widerrufbuch.mjs");
    const K = await vi.importActual("../server/lib/kontowiderrufbuch.mjs");
    expect(W.widerrufbuchUnklar()).toBe(false);
    expect(K.kontoWiderrufbuchUnklar()).toBe(false);
  });
});

describe("detailInhalt", () => {
  it("fügt zugangssperre neben dem Prüfergebnis an und nennt immer den aktuellen Stand (nicht den zwischengespeicherten)", () => {
    const e = { stufe: "ok", pruefungen: { platz: { stufe: "ok" } }, zeit: "2026-12-16T00:00:00.000Z" };
    const vorher = G.detailInhalt(e);
    expect(vorher).toEqual({ ...e, zugangssperre: { geschlossen: false, arten: [], raeume: 0 } });
    T.widerrufstandTorSchliessen();            // dasselbe (zwischengespeicherte) Ergebnis e, die Sperre schließt danach
    expect(G.detailInhalt(e).zugangssperre.geschlossen).toBe(true);
    expect(e.zugangssperre).toBeUndefined();   // das Eingabeobjekt bleibt unverändert
    expect(Object.keys(e.pruefungen)).not.toContain("zugangssperre");
  });
  it("die öffentliche Antwort kennt das Feld nicht", () => {
    T.widerrufstandTorSchliessen();
    const e = { stufe: "warnung", pruefungen: { widerrufbuch: { stufe: "warnung" } }, zeit: "z" };
    expect(G.oeffentlich(e)).toEqual({ status: 200, inhalt: { status: "warnung" } });
  });
});
