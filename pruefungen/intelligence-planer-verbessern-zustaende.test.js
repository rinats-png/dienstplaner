/* ==========================================================================
   „Plan verbessern“: die Zustände eines Ergebnisses in Engine und Oberfläche (nur synthetische Daten).
   gefunden · ohne Verbesserung in den Suchgrenzen · unvollständig · blockiert · keine zulässige Änderung · kein Tag nach heute.
   Ein Abbruch, eine Sperre oder eine unmögliche Lage wird nie als „keine Verbesserung gefunden“ ausgegeben.
   Die Protokollzeilen prüft intelligence-planer-verbessern-aktion.test.js (über den Handler).

   Aufruf: npx vitest run pruefungen/intelligence-planer-verbessern-zustaende.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { planVerbessern, ergebnisArtVon } from "../server/lib/engine/planer-verbessern.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { verbessernLeerText, verbessernLeerZusatz, VERBESSERN_TEXTE } from "../src/komponenten/planer-verbessern.jsx";

vi.setConfig({ testTimeout: 120000 });
const YM = "2026-12";
beforeAll(() => { vi.useFakeTimers({ now: new Date("2026-11-20T10:00:00Z"), toFake: ["Date"] }); });
afterAll(() => { vi.useRealTimers(); });

/** `n` Personen; tp-0 hat einen Ruhezeitkonflikt (S am 06.12., F am 07.12.). */
function betrieb(n = 3) {
  const m = baueLeerenBetrieb({ name: "Testbetrieb Zustaende", branche: "pflege", email: "test@example.org", land: "HE", raum: "r-test" }).mandanten[0];
  const e = m.einheiten[0].id;
  m.personen = Array.from({ length: n }, (_, i) => ({ id: `tp-${i}`, vorname: "Test", nachname: `Person${i}`, eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: e, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] }));
  m.abweichungen = { "tp-0|2026-12-06": "S", "tp-0|2026-12-07": "F" };
  return m;
}
const lauf = (m, heute = "2026-12-01", opt = {}) => planVerbessern(m, YM, { heute, ...opt });
/** Antwort, wie die Oberfläche sie bekommt. */
const antwort = (r) => ({ ...r, ergebnisArt: ergebnisArtVon(r) });
const KEINE = /keine Verbesserung gefunden/;
const anheften = (m, ...tage) => { m.angeheftet = Object.fromEntries(tage.map((t) => [`tp-0|${t}`, { am: "2026-11-01T00:00:00.000Z", vonRolle: "leitung" }])); return m; };

describe("Zustände ohne Änderungsliste", () => {
  it("gefunden: mindestens eine Änderung", () => {
    const r = lauf(betrieb());
    expect(r.aenderungen.length).toBeGreaterThan(0);
    expect(ergebnisArtVon(r)).toBe("gefunden");
  });
  it("ohne Verbesserung: ohne Konflikt der gewohnte Satz mit Suchgrenze und ohne Optimalitätsaussage", () => {
    const m = betrieb();
    m.abweichungen = {};
    const d = antwort(lauf(m));
    expect(d.ergebnisArt).toBe("ohne-verbesserung");
    expect(verbessernLeerText(d)).toBe(VERBESSERN_TEXTE.keiner);
    expect(verbessernLeerZusatz(d)).toContain("untersucht nur Konflikte an eingeteilten Diensten nach heute");
    expect(verbessernLeerZusatz(d)).toContain("Das heißt nicht, dass keine Verbesserung möglich ist.");
  });
  it("ohne Verbesserung mit untersuchten Konflikten: Zahl und Suchgrenze genannt", () => {
    const d = { ergebnisArt: "ohne-verbesserung", konflikte: 2 };
    expect(verbessernLeerText(d)).toBe(VERBESSERN_TEXTE.keiner);
    expect(verbessernLeerZusatz(d)).toContain("Die 2 gefundenen Konflikte wurden in den Suchgrenzen des Planers untersucht");
    expect(verbessernLeerZusatz({ ergebnisArt: "ohne-verbesserung", konflikte: 1 })).toContain("Der gefundene Konflikt wurde");
  });
  it("blockiert: alles angeheftet ist keine abgeschlossene Suche ohne Verbesserung", () => {
    const d = antwort(lauf(anheften(betrieb(), "2026-12-06", "2026-12-07")));
    expect(d).toMatchObject({ aenderungen: [], konflikte: 2, angeheftet: 2, blockiert: 2 });
    expect(d.ergebnisArt).toBe("blockiert");
    expect(verbessernLeerText(d)).toContain("Bei 2 von 2 gefundenen Konflikten darf der Planer die Einteilung nicht ändern");
    expect(verbessernLeerText(d)).not.toMatch(KEINE);
    expect(verbessernLeerZusatz(d)).toBeNull();
  });
  it("keine zulässige Änderung: niemand sonst da — nachgewiesen, nicht „nicht gefunden“", () => {
    const d = antwort(lauf(betrieb(1)));
    expect(d).toMatchObject({ aenderungen: [], konflikte: 2, ohneZulaessige: 2 });
    expect(d.ergebnisArt).toBe("keine-zulaessige");
    expect(verbessernLeerText(d)).toContain("Für keinen der 2 gefundenen Konflikte gibt es eine zulässige Änderung");
    expect(verbessernLeerText(d)).not.toMatch(KEINE);
    expect(verbessernLeerText({ ergebnisArt: "keine-zulaessige", konflikte: 1 })).toContain("Für den gefundenen Konflikt gibt es keine zulässige Änderung");
  });
  it("kein Tag nach heute: nichts begutachtet", () => {
    const d = antwort(lauf(betrieb(), "2026-12-31"));
    expect(d).toMatchObject({ aenderungen: [], konflikte: 0, tageOffen: false });
    expect(d.ergebnisArt).toBe("kein-tag");
    expect(verbessernLeerText(d)).toContain("kein Tag mehr nach heute");
    expect(verbessernLeerText(d)).not.toMatch(KEINE);
  });
  it("unvollständig: an jeder Aufwandsgrenze entweder `aufwand` oder ein Zustand, der den Abbruch nennt", () => {
    /* Die Kosten wachsen mit der Personenzahl: 10 Personen bei gleich vielen Grenzen (mindestens 914, Schritt im Verhältnis
       zum Verbrauch) durchlaufen dieselben Zustände wie 30, in rund einem Drittel der Zeit. */
    const m = betrieb(10);
    const voll = lauf(m);
    const schritt = Math.floor(voll.aufwand.verbraucht / 914);
    expect(schritt).toBeGreaterThan(0);
    const gesehen = { abgelehnt: 0, leer: 0, liste: 0 };
    /** Prüft eine Grenze; liefert, woran sich zwei Läufe unterscheiden. */
    const pruefe = (aufwand) => {
      const r = lauf(m, "2026-12-01", { aufwand });
      const bild = JSON.stringify([r.ok, r.grund, r.aufwand?.verbraucht]);
      if (!r.ok) { gesehen.abgelehnt++; expect([aufwand, r.grund]).toEqual([aufwand, "aufwand"]); return bild; }
      expect(r.aufwand.verbraucht).toBeLessThanOrEqual(aufwand);
      if (r.aenderungen.length) { gesehen.liste++; return bild; }
      gesehen.leer++;
      const d = antwort(r);
      expect([aufwand, d.ergebnisArt]).toEqual([aufwand, "unvollstaendig"]);
      expect(verbessernLeerText(d)).not.toMatch(KEINE);
      return bild;
    };
    let links = pruefe(0);
    for (let aufwand = schritt; aufwand < voll.aufwand.verbraucht; aufwand += schritt) {
      const rechts = pruefe(aufwand);
      /* Wo sich das Ergebnis ändert, auch die genaue Schwelle prüfen: Reservefehler liegen dicht darüber. */
      if (rechts !== links) for (let u = aufwand - schritt, o = aufwand; o - u > 1;) { const x = (u + o) >> 1; if (pruefe(x) === links) u = x; else o = x; }
      links = rechts;
    }
    expect(Math.min(...Object.values(gesehen))).toBeGreaterThan(0);
  });
  it("unvollständig auch bei nicht bewertbaren Möglichkeiten (fehlende Ist-Daten)", () => {
    for (const d of [{ konflikte: 2, nichtBewertbar: 1 }, { konflikte: 0, datenOffen: true }]) {
      const x = { aenderungen: [], tageOffen: true, ungeprueft: 0, konflikteAbgeschnitten: 0, blockiert: 0, ohneZulaessige: 0, nichtBewertbar: 0, datenOffen: false,
        aufwand: { ausgeschoepft: false }, ...d };
      expect(ergebnisArtVon(x)).toBe("unvollstaendig");
      expect(verbessernLeerText({ ...x, ergebnisArt: "unvollstaendig" })).toContain("weil Ist-Daten fehlen");
    }
  });
});
