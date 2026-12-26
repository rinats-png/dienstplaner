/* ==========================================================================
   E-6 (Koordinator 2026-12-03): PAKETE_ROH.aufpreis ist ein Platzhalter.

   Er erscheint in keiner Ausgabe als Preis, bevor der Betreiber ihn bestätigt; Zustand 5 („buchbar") setzt nur der Betreiber
   über die Freigabeliste im Code (PAKET_FREIGABEN, server/lib/paketstand.mjs), nie ein Betrieb über seine Daten.
   Geprüft je Ausgabestelle: Angebot (Rechner), Paketkosten und Preis eines Betriebs (gebucht, mit und ohne Pilot, mit
   Zustimmung im Bestand), Rechnungspositionen, Zustimmung, Rechnungsausgang des Servers, Anzeigetexte. Gegenprobe mit
   einer Freigabe „buchbar" beweist, dass die Prüfung rot werden kann.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { PAKETE_ROH } from "../server/lib/paketliste.mjs";
import { PAKET_FREIGABEN, paketZustand, paketBuchbar, paketAnzeige, paketZustandText, PREIS_NICHT_FESTGELEGT } from "../server/lib/paketstand.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { paketeAngebot, paketkosten, preisFuer, STUFEN } from "../src/stufen.js";
import { mandantPaketkosten, paketPositionen, zustimmungErfassen } from "../src/paketlogik.js";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const PAKETE = PAKETE_ROH.filter((p) => !p.pflicht);
const IDS = PAKETE.map((p) => p.id);
/** Jeder Platzhalter als Zahl im Text (79, 89, 129, 59 — mit Wortgrenzen). */
const preisIn = (text) => PAKETE.filter((p) => new RegExp(`(^|\\D)${p.aufpreis}(\\D|$)`).test(String(text))).map((p) => p.id);
/** Freigabe „buchbar" — nur für die Gegenprobe; im Code ist die Liste leer. */
const FREI = Object.freeze({ sicherheit: { stufe: "buchbar", datum: "2026-12-01", von: "Betreiber (Gegenprobe)", nachweis: "Gegenprobe im Test" } });

describe("aufpreis ist Platzhalter: keine Ausgabe als Preis vor Zustand 5", () => {
  it("Zustand 5 setzt nur die Betreiberfreigabe im Code: PAKET_FREIGABEN ist tief eingefroren (alle 4 Branchenpakete buchbar seit 2026-12-19)", () => {
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual(["ambulante_pflege", "industrie", "klinik", "komplexe_wechselschicht", "logistik", "pflege", "sicherheit", "werk_objektschutz"]);
    expect(Object.isFrozen(PAKET_FREIGABEN)).toBe(true);
    for (const f of Object.values(PAKET_FREIGABEN)) expect(Object.isFrozen(f)).toBe(true);
    for (const id of ["industrie", "klinik", "pflege", "sicherheit"]) {
      expect(paketZustand(id), id).toBe(5);
      expect(paketBuchbar(id), id).toBe(true);
      expect(paketZustand(id, BRANCHENMODULE, {}), `${id} bei {}`).toBe(3);
      expect(paketBuchbar(id, BRANCHENMODULE, {}), `${id} buchbar bei {}`).toBe(false);
    }
    /* Die Zustandsrechnung kennt keinen Betrieb: Es gibt keinen Weg, über Bestandsdaten Zustand 5 zu erreichen. */
    expect(paketZustand.length).toBeLessThanOrEqual(3);
  });

  it("Angebot (Rechner): Zustand 3 (sicherheit, klinik) und Gegenprobe {} ohne Aufpreis, Preistext „Preis nicht festgelegt“ ohne Zahl", () => {
    for (const p of paketeAngebot(BRANCHENMODULE, {})) {
      expect(p.aufpreis, `${p.id} bei {}`).toBeNull();
      expect(p.preisText, `${p.id} bei {}`).toBe(PREIS_NICHT_FESTGELEGT);
      expect(preisIn(p.preisText), `${p.id} bei {}`).toEqual([]);
    }
    for (const p of paketeAngebot().filter((x) => !x.buchbar)) {
      expect(p.aufpreis, p.id).toBeNull();
      expect(p.preisText, p.id).toBe(PREIS_NICHT_FESTGELEGT);
      expect(preisIn(p.preisText), p.id).toEqual([]);
    }
  });

  it("Paketkosten und Preis: bei {} und im Pilot Summe 0, keine zahlenden, alle „nicht berechnet“", () => {
    for (const [label, fg, pilot] of [["ohne Freigabe {}", {}, false], ["Pilot {}", {}, true], ["Pilot echt", PAKET_FREIGABEN, true]]) {
      const k = paketkosten(IDS, 0, BRANCHENMODULE, fg, pilot);
      expect(k.summe, label).toBe(0);
      expect(k.zahlend, label).toEqual([]);
      expect(k.nichtBerechnet.map((p) => p.id).sort(), label).toEqual([...IDS].sort());
      const st = STUFEN.find((s) => s.id === "enterprise") || STUFEN[STUFEN.length - 1];
      const ohne = preisFuer(st, 1, [20], [], BRANCHENMODULE, fg, pilot);
      const mit = preisFuer(st, 1, [20], IDS, BRANCHENMODULE, fg, pilot);
      expect(mit.gesamt, label).toBe(ohne.gesamt);
      expect(mit.summePakete, label).toBe(0);
    }
  });

  it("Betrieb mit gebuchten Paketen und Zustimmung im Bestand: bei {} nichts berechnet; bei echt ohne gültigen Grund ebenfalls 0", () => {
    const m = { id: "m1", pakete: [...IDS],
      paketZustimmungen: IDS.map((id) => ({ paket: id, datum: "2026-11-01", preis: 1, intervall: "monatlich", von: "Kunde (synthetisch)" })) };
    const k = mandantPaketkosten(m, 0);
    expect(k.summe).toBe(0);
    expect(k.zahlend).toEqual([]);
    const pos = paketPositionen({ pakete: k.gewaehlt, paketeFrei: k.frei, paketeNichtBerechnet: k.nichtBerechnet, anteil: 1 });
    expect(pos).toEqual([]);
    const Z5_IDS = new Set(["sicherheit", "pflege", "klinik", "industrie", "ambulante_pflege", "logistik", "werk_objektschutz", "komplexe_wechselschicht"]);
    for (const id of IDS) expect(zustimmungErfassen(m, id, "2026-12-03", "Kunde (synthetisch)").ok, id).toBe(Z5_IDS.has(id));
    for (const id of IDS) expect(zustimmungErfassen(m, id, "2026-12-03", "Kunde (synthetisch)", BRANCHENMODULE, {}).ok, `${id} bei {}`).toBe(false);
  });

  it("Anzeigetexte (Betreiber, Paketseite, Pilot) nennen keinen Platzhalter", () => {
    for (const id of IDS) {
      for (const o of [{}, { pilot: true }, { pilot: true, zustimmungFehlt: true }]) expect(preisIn(paketAnzeige(id, o)), `${id} ${JSON.stringify(o)}`).toEqual([]);
      for (const o of [{}, { an: true }, { pilot: true }, { an: true, pilot: true }]) expect(preisIn(paketZustandText(paketZustand(id), o)), id).toEqual([]);
    }
  });

  it("Oberfläche: der rohe Aufpreis wird nur hinter Zustand 5 bzw. „buchbar“ oder „berechnet“ gedruckt", () => {
    expect(lies("src/ansichten/pakete.jsx")).toMatch(/const nutzbar = zustand === 5;/);
    expect(lies("src/ansichten/pakete.jsx")).toMatch(/!nutzbar\s*\n?\s*\? <div[^]*?:\s*aufpreis\s*\n?\s*\? <div[^>]*>\+\{eur0\(aufpreis\)\}/);
    /* W14 M-2: hinter dem Betrag steht zusätzlich die Kennzeichnung aus der Quelle (<Kennz>); die Bedingung bleibt gleich. */
    expect(lies("src/main.jsx")).toMatch(/\{p\.buchbar\s*\n\s*\? <span[^]*?\+\{p\.aufpreis\} €<Kennz t=\{K\.paket\(p\.id\)\} \/><\/span>\s*\n\s*: <span[^>]*>\{p\.preisText\} – nicht buchbar<\/span>\}/);
    expect(lies("src/main.jsx")).toMatch(/passend\.pakete\.zahlend\.map\(\(p\) =>/);
    expect(lies("src/ansichten/betreiberdetail.jsx")).toMatch(/const nichtBerechnet = \(p\.paketeNichtBerechnet \|\| \[\]\)\.some\(\(x\) => x\.id === pk\.id\);[\s\S]*?nichtBerechnet \|\| frei \|\| enthalten \? eur\(0\) : eur\(pk\.angerechnet \? pk\.restbetrag : pk\.aufpreis\)/);
  });

  it("Gegenprobe: mit Betreiberfreigabe „buchbar“ erscheint der Aufpreis (die Prüfung kann rot werden)", () => {
    expect(paketZustand("sicherheit", BRANCHENMODULE, FREI)).toBe(5);
    const a = paketeAngebot(BRANCHENMODULE, FREI).find((p) => p.id === "sicherheit");
    expect(preisIn(a.preisText)).toContain("sicherheit"); // 2026-12-21: sicherheit und industrie teilen 99 €
    expect(paketkosten(["sicherheit"], 0, BRANCHENMODULE, FREI, false).summe).toBe(PAKETE.find((p) => p.id === "sicherheit").aufpreis);
    /* … aber nie im Pilot. */
    expect(paketkosten(["sicherheit"], 0, BRANCHENMODULE, FREI, true).summe).toBe(0);
  });
});
