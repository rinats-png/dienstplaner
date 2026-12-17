/* ==========================================================================
   DEMO-PAUSEN: Die Dienstarten der Vorführbetriebe tragen die gesetzliche Ruhepause (§ 4 ArbZG)

   Befund (17.12.2026): Die öffentliche Demo zeigte in der Prüfung „0 % regelkonform, 991 Verstöße“. Ursache: baueMandant
   (src/lib/fachlogik.js) legte alle Dienstarten mit Pause 0 an, und die Prüfung verlangt bei mehr als 6 h Arbeitszeit
   30 min, bei mehr als 9 h 45 min — jeder lange Dienst war damit ein Befund „Ruhepause zu kurz“.

   Geprüft wird über die ECHTE Engine (pruefen, pruefGesamtbild): Der Vorlagenbestand der Demo (demoAnlage, wie ihn
   „Demo-Bestand anlegen“ übermittelt) hat Pausen an allen langen Diensten, keinen Pausenbefund und nur eine kleine
   Verstoßzahl (die absichtlichen Beispielfälle: § 34a-Testfall, Staplerschein; dazu die Jahresbilanz freier Sonntage
   an einem Dezember-Sonntag). Feste Uhr (nur Date); synthetische Daten, kein Netz.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { demoAnlage, dienstartPause, pruefen } from "../src/lib/fachlogik.js";
import { pruefGesamtbild } from "../src/komponenten/uebersichten-daten.js";
import { pausePflicht, pauseGenuegt } from "../server/lib/regelwerk.mjs";
import { argumente, basisPruefen, benoetigtePause, codesAusDatei, pausenPlan, planAnwenden, Aufruffehler } from "../werkzeug/demo-pausen-korrigieren.mjs";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

vi.setConfig({ testTimeout: 120000 });

/* Zwei Stichtage: Dezember (der gemeldete Fall) und Mitte des Jahres (ohne Jahresbilanz der freien Sonntage). */
const STICHTAGE = [["2026-12-17T10:00:00Z", "2026-12-01", "2026-12-31"], ["2026-06-17T10:00:00Z", "2026-06-01", "2026-06-30"]];

const dauerStunden = (start, ende) => {
  const min = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  let d = min(ende) - min(start);
  if (d <= 0) d += 1440;
  return d / 60;
};

beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); });
afterAll(() => { vi.useRealTimers(); });

describe("dienstartPause: kürzeste übliche Pause, die § 4 ArbZG genügt", () => {
  it.each([
    ["06:00", "12:00", 0],      // 6 h: keine Pflicht
    ["06:00", "12:30", 30],     // über 6 h
    ["06:00", "14:00", 30],     // 8 h
    ["22:00", "06:00", 30],     // 8 h über Mitternacht
    ["06:00", "15:00", 30],     // 9 h: netto 8,5 h
    ["06:00", "15:45", 45],     // 9,75 h: mit 30 min bliebe netto über 9 h
    ["13:45", "23:30", 45],
    ["21:30", "07:15", 45],     // 9,75 h über Mitternacht
    ["06:00", "16:00", 45],     // 10 h
  ])("%s bis %s: %i min", (start, ende, erwartet) => {
    expect(dienstartPause(start, ende)).toBe(erwartet);
    expect(pauseGenuegt({ start, ende, pause: erwartet })).toBe(true);
  });
});

for (const [uhr, von, bis] of STICHTAGE) {
  describe(`Vorlagenbestand der Demo am ${uhr.slice(0, 10)}`, () => {
    /** @type {any[]} */ let betriebe;
    beforeAll(() => { vi.setSystemTime(new Date(uhr)); betriebe = demoAnlage().mandanten; });

    it("drei Betriebe; jede Dienstart über 6 h (außer Rufbereitschaft) trägt eine ausreichende Pause", () => {
      expect(betriebe).toHaveLength(3);
      for (const m of betriebe) for (const da of m.dienstarten) {
        if (da.form === "ruf") { expect(da.pause, `${m.name} ${da.id}`).toBe(0); continue; }
        const std = dauerStunden(da.start, da.ende);
        expect(Number.isInteger(da.pause) && da.pause >= 0, `${m.name} ${da.id}`).toBe(true);
        if (std > 6) {
          expect(da.pause, `${m.name} ${da.id} (${std} h)`).toBeGreaterThanOrEqual(30);
          expect(da.pause, `${m.name} ${da.id}`).toBeGreaterThanOrEqual(pausePflicht(std - da.pause / 60));
          if (std - 0.75 > 9) expect(da.pause, `${m.name} ${da.id}`).toBeGreaterThanOrEqual(45);
        }
      }
    });

    it("die echte Engine meldet keinen einzigen Pausenbefund", () => {
      for (const m of betriebe) {
        const bef = pruefen(m, von, bis);
        expect(bef.filter((b) => b.art === "pause").length, m.name).toBe(0);
      }
    });

    it("die Verstoßzahl ist klein (nicht Hunderte) und fast alle Dienste sind ohne Befund", () => {
      for (const m of betriebe) {
        const g = pruefGesamtbild(m, pruefen(m, von, bis), von, bis);
        expect(g.dienste, m.name).toBeGreaterThan(300);
        expect(g.verstoesse, `${m.name}: ${g.verstoesse} Verstöße`).toBeLessThanOrEqual(60);
        /* Die Obergrenze trägt noch die Jahresbilanz der freien Sonntage (§ 11 ArbZG) der Vierergruppen-Vorlage v4 im Dezember:
           jede Person der Wechselschicht arbeitet drei von vier Sonntagen. Das ist eine Eigenschaft der Vorlage, kein Pausenfehler. */
        expect(g.verstoesse / g.dienste, m.name).toBeLessThan(0.07);
        expect(g.quote, m.name).toBeGreaterThanOrEqual(85);
      }
    });

    it("die absichtlichen Beispielfälle bleiben sichtbar (§ 34a-Testfall der Demo-Bewachung)", () => {
      const nordwacht = betriebe.find((m) => m.branche === "sicherheit");
      expect(pruefen(nordwacht, von, bis).some((b) => b.art === "sperre")).toBe(true);
    });
  });
}

describe("werkzeug/demo-pausen-korrigieren.mjs: Plan und Aufruf (ohne Netz)", () => {
  const da = (id, start, ende, extra = {}) => ({ id, name: id, start, ende, pause: 0, ...extra });

  it("setzt die kleinste genügende Pause, senkt nie und lässt Rufbereitschaft aus", () => {
    const m = { dienstarten: [da("F", "06:00", "15:45"), da("A", "08:00", "16:00", { pause: 60 }), da("K", "08:00", "12:00"),
      da("RB", "17:00", "07:00", { form: "ruf" }), da("X", "08:00", "16:00", { pause: "30" }), da("Y", "25:00", "16:00")] };
    const p = pausenPlan(m);
    expect(p.aenderungen.map((a) => [a.id, a.alt, a.neu])).toEqual([["F", 0, 45]]);
    expect(p.uebersprungen.map((u) => u.id).sort()).toEqual(["X", "Y"]);
    const neu = planAnwenden(m, p);
    expect(neu.dienstarten.map((d) => d.pause)).toEqual([45, 60, 0, 0, "30", 0]);
    expect(m.dienstarten[0].pause).toBe(0);   // die Eingabe bleibt unverändert
    expect(pausenPlan(neu).aenderungen).toEqual([]);   // zweiter Lauf: nichts zu tun
  });

  it("der Plan stimmt mit der Vorlage überein: der Demobestand braucht danach keine Änderung", () => {
    vi.setSystemTime(new Date("2026-12-17T10:00:00Z"));
    for (const m of demoAnlage().mandanten) expect(pausenPlan(m).aenderungen, m.name).toEqual([]);
    expect(benoetigtePause(da("N", "21:30", "07:15"))).toBe(45);
  });

  it("nimmt nur https (oder Loopback) und keine Zugangsdaten in der Adresse", () => {
    expect(basisPruefen("https://app.example.org/")).toBe("https://app.example.org");
    expect(basisPruefen("http://127.0.0.1:3000")).toBe("http://127.0.0.1:3000");
    for (const x of ["http://app.example.org", "https://u:p@app.example.org", "https://app.example.org/pfad", "ftp://x", "nonsens"])
      expect(() => basisPruefen(x), x).toThrow(Aufruffehler);
  });

  it("Vorgabe ist Trockenlauf; Codes gehören nicht auf die Kommandozeile", () => {
    const a = argumente(["--basis", "https://app.example.org"]);
    expect(a.ja).toBe(false);
    expect(a.raum).toBe("demo-schau");
    expect(argumente(["--basis", "https://app.example.org", "--ja"]).ja).toBe(true);
    expect(() => argumente(["--basis", "https://app.example.org", "--code", "geheim"])).toThrow(/Unbekannte Angabe/);
    expect(() => argumente(["--basis", "https://app.example.org", "--code-datei", "a", "--code-eingabe"])).toThrow(Aufruffehler);
    expect(() => argumente(["--basis", "https://app.example.org", "--raum", "kunde-1"])).toThrow(Aufruffehler);
    expect(() => argumente([])).toThrow(Aufruffehler);
  });

  it("liest Codes nur aus einer für andere unlesbaren Datei", () => {
    const ordner = mkdtempSync(path.join(tmpdir(), "demo-pausen-"));
    try {
      const datei = path.join(ordner, "codes.txt");
      writeFileSync(datei, "# Kommentar\nAAA-111\n\n BBB-222  # Ende\n");
      chmodSync(datei, 0o644);
      expect(() => codesAusDatei(datei)).toThrow(/lesbar/);
      chmodSync(datei, 0o600);
      expect(codesAusDatei(datei)).toEqual(["AAA-111", "BBB-222"]);
      writeFileSync(datei, "# nichts\n");
      expect(() => codesAusDatei(datei)).toThrow(/keinen Code/);
    } finally { rmSync(ordner, { recursive: true, force: true }); }
  });
});
