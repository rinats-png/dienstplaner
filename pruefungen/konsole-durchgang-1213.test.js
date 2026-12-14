/* Befunde aus dem Durchgang der Betreiberkonsole im Browser (13.12.): falscher zweiter Faktor meldete ab, leerer oder
   künftiger Abrechnungsmonat und „Rückgängig“ nach dem Rechnungslauf blockierten das Speichern, Freitext als Stichtag,
   Rechnung trotz Testphase, Zugangsdatei in einer Zeile, Überbreite und widersprüchliche Sätze. Feste Uhr, ohne DOM. */
import { readFileSync } from "node:fs";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as SP from "../src/speicher.js";
import { aktionenBetreiber } from "../src/app/aktionen/betreiber.js";
import { uebergabenGeaendert } from "../src/app/verlauf-grenze.js";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const antwort = (status, rumpf) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(rumpf), { status })));
const fehlerVon = async (p) => { try { await p; } catch (e) { return e; } throw new Error("kein Fehler"); };

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-13T10:00:00Z")); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function aktionen(status = "aktiv") {
  const anfang = { mandanten: [{ id: "m1", name: "Nord", status }], rechnungen: [], protokoll: [] };
  let s = anfang;
  const meldungen = [];
  const akt = aktionenBetreiber({ db: s, ym: "2026-12", melde: (t) => meldungen.push(t), setAusgabe() {}, setDetail() {},
    bLog: (x) => x, upd: (f) => { s = f(s); } });
  return { akt, meldungen, anfang, stand: () => s };
}

describe("Zweiter Faktor an den Schreibwegen der Konsole", () => {
  const erzeugen = () => SP.zugaengeErzeugen("r-abc", [{ rolle: "leitung" }], "000000");
  for (const art of ["erforderlich", "falsch"])
    it(`401 „${art}“ ist eine Absage mit dem Satz des Servers, kein Sitzungsende`, async () => {
      antwort(401, { fehler: "Der zweite Faktor stimmt nicht.", zweifaktor: art });
      const e = await fehlerVon(erzeugen());
      expect([e.message, e.status, e.zweifaktor]).toEqual(["Der zweite Faktor stimmt nicht.", 401, art]);
    });
  it("jede andere 401 beendet die Sitzung wie bisher", async () => {
    for (const rumpf of [{}, { zweifaktor: "neu-anmelden" }]) {
      antwort(401, rumpf);
      expect((await fehlerVon(erzeugen())).message).toMatch(/Sitzung ist beendet/);
    }
  });
  it("429 nennt den Grund vor der Wartezeit", async () => {
    antwort(429, { fehler: "zu viele Anfragen", text: "Bitte in 30 Minuten erneut versuchen." });
    expect((await fehlerVon(erzeugen())).message).toBe("Zu viele Versuche. Bitte in 30 Minuten erneut versuchen.");
    antwort(429, { fehler: "zu viele Anfragen", text: "Bitte in 30 Minuten erneut versuchen." });
    expect((await fehlerVon(SP.zugaengeUebersicht())).message).toBe("Zu viele Abrufe. Bitte in 30 Minuten erneut versuchen.");
  });
});

describe("Rechnungen und Status", () => {
  it("leerer, unsinniger oder künftiger Monat erzeugt keine Rechnung", () => {
    for (const monat of ["", "2027-01", "2026-13", "morgen"]) {
      const a = aktionen();
      a.akt.rechnungslauf(monat);
      expect(a.stand()).toBe(a.anfang);
      expect(a.meldungen.at(-1)).toMatch(/keine Rechnung erzeugt/);
    }
  });
  it("Testphase und Sperre: auch einzeln keine Rechnung", () => {
    for (const status of ["test", "gesperrt"]) {
      const a = aktionen(status);
      a.akt.rechnungStellen("m1");
      expect(a.stand()).toBe(a.anfang);
      expect(a.meldungen.at(-1)).toMatch(/wird nicht berechnet/);
    }
  });
  it("Stichtag nur als echter Tag", () => {
    for (const eingabe of ["morgen", "2027-02-30", "1.3.2027"]) {
      vi.stubGlobal("window", { prompt: () => eingabe });
      const a = aktionen();
      a.akt.setzeStatus("m1", "gekuendigt");
      expect(a.stand()).toBe(a.anfang);
      expect(a.meldungen.at(-1)).toMatch(/JJJJ-MM-TT/);
    }
    vi.stubGlobal("window", { prompt: () => " 2027-03-31 " });
    const a = aktionen();
    a.akt.setzeStatus("m1", "gekuendigt");
    expect(a.stand().mandanten[0].stichtag).toBe("2027-03-31");
  });
  it("eine neue Rechnung beendet den Verlauf für „Rückgängig“", () => {
    const s = { mandanten: [], rechnungen: [] };
    expect(uebergabenGeaendert(s, { ...s, rechnungen: [{ nummer: "202612-M1" }] })).toBe(true);
    expect(uebergabenGeaendert(s, { ...s, rechnungen: [] })).toBe(false);
  });
});

describe("Sätze und Breite", () => {
  it("Zugangsdatei hat echte Zeilenumbrüche", () => {
    expect(lies("src/ansichten/mandantneuanlegen.jsx")).toContain('.join("\\n");');
  });
  it("Anlagedialog verspricht keinen Zugang, Telefonhinweis widerspricht sich nicht", () => {
    expect(lies("src/ansichten/mandantanlegen.jsx")).not.toMatch(/Zugang erzeugen|Hauptzugang an /);
    expect(lies("src/App.jsx")).not.toContain('" diese Konsole"');
  });
  it("Anlagedialog: Qualifikationszeilen brechen am Telefon um statt Felder auf 0 px zu drücken", () => {
    expect(lies("src/ansichten/mandantanlegen.jsx")).not.toMatch(/"2fr 90px 130px auto auto auto"|"1fr 190px 190px"|"2fr 1fr 1fr auto"/);
  });
  it("lange Namen und Adressen in „Selbststarts“ brechen um", () => {
    expect(lies("src/ansichten/selbststarts.jsx").match(/overflowWrap: "anywhere"/g)).toHaveLength(2);
  });
});
