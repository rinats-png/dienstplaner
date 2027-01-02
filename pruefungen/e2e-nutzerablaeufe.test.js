/* ==========================================================================
   Browserbeleg der Nutzerabläufe auf den Testbetrieben (e2e/nutzerablaeufe-testbetrieb.spec.mjs, e2e/nutzerablauf-hilfen.mjs): Vertrag ohne Browser.

   Geprüft: Die Spec läuft in den Projekten 1024x768 und 390x844, überspringt sich ohne die Schalter der Produktivfunktionen und ohne
   Festuhr, enthält die Abläufe A0 bis A7, nimmt die Daten aus den Testbetrieben (kein Demo-Betrieb, kein Netz außer der Schleife, kein
   Zugangsdatum im Quelltext) und lässt keine Reste der Fehlersuche stehen. Aufruf des Browserlaufs von Hand und nur isoliert:
   npm run e2e:produktiv -- e2e/nutzerablaeufe-testbetrieb.spec.mjs --project=1024x768 --project=390x844 --workers=1 --trace off
   Aufruf: npx vitest run pruefungen/e2e-nutzerablaeufe.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { VIEWPORTS } from "../e2e/umgebung.mjs";

const lies = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const SPEC = lies("e2e/nutzerablaeufe-testbetrieb.spec.mjs");
const HILFEN = lies("e2e/nutzerablauf-hilfen.mjs");
const PAKET = JSON.parse(lies("package.json"));

describe("Nutzerabläufe im Browser: Spec und Hilfen", () => {
  it("läuft in 1024x768 und 390x844 und überspringt sich ohne Schalter und ohne Festuhr", () => {
    const projekte = /const PROJEKTE = (\[[^\]]*\]);/.exec(SPEC);
    expect(projekte).not.toBeNull();
    expect(JSON.parse(projekte[1])).toEqual(["1024x768", "390x844"]);
    for (const p of JSON.parse(projekte[1])) expect(VIEWPORTS.map((v) => v.id)).toContain(p);
    expect(SPEC).toMatch(/test\.skip\([^)]*produktivAn\(\)/);
    expect(SPEC).toContain("versatzMs()");
  });
  it("hat die Abläufe A0 bis A7", () => {
    for (let i = 0; i <= 7; i++) expect(SPEC, `A${i}`).toMatch(new RegExp(`test\\("A${i} `));
  });
  it("nimmt die Testbetriebe als Eingabe und legt einen eigenen Raum an (der Demo-Betrieb bleibt unberührt)", () => {
    expect(HILFEN).toContain("testbetriebBestand");
    expect(HILFEN).toContain("/api/bestand-anlegen");
    expect(HILFEN).toContain("/api/zugaenge");
    expect(SPEC).toContain("testbetriebAnlegen(");
  });
  it("kein Netz außerhalb der Schleife, kein Zugangs- oder Betreiberwert im Quelltext, keine Reste der Fehlersuche", () => {
    for (const q of [SPEC, HILFEN]) {
      expect(q).not.toMatch(/https?:\/\/(?!127\.0\.0\.1|localhost)/);
      expect(q).not.toMatch(/centric-dienstplanung\.de/);
      expect(q).not.toMatch(/console\.log\(|\.only\(|test\.fixme|debugger/);
    }
  });
  it("die Hilfen lesen den Betreibercode nur aus der Umgebung des Laufs", () => {
    expect(HILFEN).toMatch(/process\.env|BETREIBER_VAR/);
    expect(HILFEN).not.toMatch(/["'`][A-Za-z0-9_-]{32,}["'`]/);
  });
  it("ein Skript für den isolierten Lauf besteht", () => {
    expect(PAKET.scripts["e2e:produktiv"]).toMatch(/^werkzeug\/isoliert\.sh /);
  });
});
