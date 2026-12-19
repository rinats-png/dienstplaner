/* ==========================================================================
   E-6 E6-2 — Ehrlicher Paketstand in App und Betreiberansicht

   Koordinatorentscheidung (2026-12-03): Zustand 3 heißt „technisch fertig, im Testbetrieb freischaltbar – fachliche
   Abnahme offen“ (nicht „getestet und abgenommen“: ABNAHME_LIVE ist eine Betreiberentscheidung plus technische Prüfung,
   keine fachliche Abnahme). Fehlende Preise blockieren nicht; sichtbar als „Preis nicht festgelegt“. Die
   Paketbeschreibung nennt genau den Umfang, den es gibt — die Module aus der Registry. Nichts wird gebucht oder berechnet.
   Bestandsaufnahme: docs/acc45/E6-MODULSTAND.md (Q-A, Q-B, Q-C).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { PAKET_ZUSTAENDE, paketZustandText, paketAnzeige, merkmaleInVorbereitung } from "../server/lib/paketstand.mjs";
import { PAKETE } from "../server/lib/paketliste.mjs";
import { paketeAngebot } from "../src/stufen.js";

const PAKET_IDS = ["sicherheit", "pflege", "klinik", "industrie"];
const ZUSTAND_3 = "technisch fertig, im Testbetrieb freischaltbar – fachliche Abnahme offen";
const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const GEPLANT = BRANCHENMODULE.map((m) => ({ ...m, status: "geplant", abnahme: null }));

describe("Q-A: Zustand 3 täuscht keine Abnahme vor", () => {
  it("Wortlaut Zustand 3", () => {
    expect(PAKET_ZUSTAENDE[3]).toBe(ZUSTAND_3);
    expect(Object.values(PAKET_ZUSTAENDE).join("|")).not.toMatch(/abgenommen/);
  });
  it("Betreiberansicht: Zustandstext ohne „In Vorbereitung“, mit Preis „nicht festgelegt“, nichts berechnet", () => {
    for (const o of [{}, { pilot: true }, { an: true, pilot: true }, { an: true }]) {
      const t = paketZustandText(3, o);
      expect(t, JSON.stringify(o)).toContain(`Zustand 3: ${ZUSTAND_3}`);
      expect(t).toContain("Preis nicht festgelegt");
      expect(t).toMatch(/nicht berechnet\.$/i);
      expect(t).not.toMatch(/In Vorbereitung/);
    }
    /* Zustand 1/2: weiterhin „In Vorbereitung“ */
    expect(paketZustandText(1)).toMatch(/^In Vorbereitung – Zustand 1: geplant\./);
  });
  it("Paketanzeige ohne Pilot: Zustand 3 (sicherheit, klinik) und Gegenprobe {}; Zustand 5 (industrie, pflege) leer", () => {
    for (const p of ["sicherheit", "klinik"])
      expect(paketAnzeige(p), p).toBe(`Zustand 3: ${ZUSTAND_3}. Preis nicht festgelegt. Berechnung ausgesetzt, bis das Paket freigegeben ist.`);
    for (const p of ["industrie", "pflege"]) {
      expect(paketAnzeige(p), p).toBe("");
      expect(paketAnzeige(p, { freigaben: {} }), `${p} bei {}`).toBe(`Zustand 3: ${ZUSTAND_3}. Preis nicht festgelegt. Berechnung ausgesetzt, bis das Paket freigegeben ist.`);
    }
    expect(paketAnzeige("industrie", { liste: GEPLANT })).toBe("In Vorbereitung (Zustand 1: geplant). Berechnung ausgesetzt, bis das Paket freigegeben ist.");
  });
  it("Pilotanzeige: „eingeschränkter Umfang“ nur, wenn etwas in Vorbereitung ist", () => {
    for (const p of PAKET_IDS) {
      expect(merkmaleInVorbereitung(p)).toEqual([]);
      expect(paketAnzeige(p, { pilot: true }), p).toMatch(/^Pilot – freigeschaltet, nicht berechnet: nutzbar: .+; in Vorbereitung: nichts\.$/);
    }
    expect(paketAnzeige("klinik", { pilot: true, liste: GEPLANT })).toMatch(/^Pilot – freigeschaltet, nicht berechnet \(eingeschränkter Umfang\): /);
  });
});

describe("Q-B: Paketbeschreibung aus der Registry — genau der Umfang, den es gibt", () => {
  it("jede Beschreibung nennt jedes Modul des Pakets mit Namen und als im Testbetrieb freischaltbar", () => {
    for (const id of PAKET_IDS) {
      const p = PAKETE.find((x) => x.id === id);
      const module = BRANCHENMODULE.filter((m) => m.pakete.includes(id));
      expect(module.length, id).toBeGreaterThan(0);
      for (const m of module) expect(p.beschreibung, `${id}/${m.id}`).toContain(m.name);
      expect(p.beschreibung, id).toMatch(/im Testbetrieb freischaltbar/);
      expect(p.beschreibung, id).toMatch(/fachliche Abnahme offen/);
      expect(p.beschreibung, id).not.toMatch(/In Vorbereitung/);
    }
  });
  it("Modulnamen stehen nur einmal (der Bestandstext nennt keine Module doppelt)", () => {
    for (const id of PAKET_IDS) {
      const p = PAKETE.find((x) => x.id === id);
      for (const m of BRANCHENMODULE.filter((x) => x.pakete.includes(id)))
        expect(p.beschreibung.split(m.name).length - 1, `${id}/${m.id}`).toBe(1);
    }
  });
  it("Fixture (alle Module geplant): keine Module als freischaltbar, alle „In Vorbereitung“", async () => {
    const { mitModulstand, PAKETE_ROH } = await import("../server/lib/paketliste.mjs");
    expect(typeof mitModulstand).toBe("function");
    const { paketBeschreibung } = await import("../server/lib/paketliste.mjs");
    const kl = paketBeschreibung(PAKETE_ROH.find((x) => x.id === "klinik"), GEPLANT);
    expect(kl).not.toMatch(/im Testbetrieb freischaltbar/);
    expect(kl).toMatch(/In Vorbereitung: .*Geteilte Dienste/);
  });
});

describe("Q-C: Preis sichtbar als „nicht festgelegt“, nicht buchbar", () => {
  it("Angebot: Zustand 3 (sicherheit, klinik) und Gegenprobe {} ohne Preis, Preistext „Preis nicht festgelegt“; Zustand 5 (industrie, pflege) buchbar", () => {
    for (const p of paketeAngebot(BRANCHENMODULE, {})) {
      expect(p.aufpreis, `${p.id} bei {}`).toBeNull();
      expect(p.preisText, `${p.id} bei {}`).toBe("Preis nicht festgelegt");
      expect(p.buchbar, `${p.id} bei {}`).toBe(false);
    }
    for (const p of paketeAngebot()) {
      const frei = p.id === "industrie" || p.id === "pflege";
      expect(p.buchbar, p.id).toBe(frei);
      if (!frei) {
        expect(p.aufpreis, p.id).toBeNull();
        expect(p.preisText, p.id).toBe("Preis nicht festgelegt");
      }
    }
  });
  it("Rechner (main.jsx) zeigt den Preistext statt eines Betrags, Selbststart nennt nichts Nutzbares als „in Vorbereitung“", () => {
    const main = lies("src/main.jsx");
    expect(main).toMatch(/\{p\.preisText\} – nicht buchbar/);
    expect(main).not.toMatch(/in Vorbereitung – nicht buchbar/);
    const zeilen = main.split("\n").filter((z) => /^\s*\["(sicherheit|pflege|klinik|industrie)", "/.test(z));
    expect(zeilen).toHaveLength(4);
    for (const z of zeilen) {
      expect(z).not.toMatch(/in Vorbereitung/);
    }
    expect(main).toMatch(/const paketHinweis = \(id\) => \(paketBuchbar\(id\)\s*\?\s*"– als Branchenpaket zubuchbar \(im Selbststart nicht automatisch gebucht\)"\s*:\s*"im Pilot nach Freischaltung durch den Betreiber"\);/);
    expect(main).toMatch(/\.map\(\(\[id, titel, text\]\) => \[id, titel, id === "sonstige" \? text : `\$\{text\} \$\{paketHinweis\(id\)\}`\]\)/);
  });
});
