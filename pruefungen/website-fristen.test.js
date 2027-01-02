// W1 (Stabilisierung): Zahlen und Fristen, die build.py im Text nennt (AGB, Datenschutzerklärung, Merkmale), stehen nicht
// in preise.json und werden deshalb von website-quelle.test.js nicht gehalten. Diese Prüfung vergleicht sie mit den
// Werten der Anwendung, damit eine Änderung auf einer Seite nicht stillschweigend ohne die andere erfolgt.
// Keine Preise ändern, keine Veröffentlichung; nur Quelltext und Code werden gelesen.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { TESTTAGE, AUFBEWAHRUNG_TAGE } from "../server/lib/aufraeumen.mjs";
import { SPUR_TAGE } from "../server/lib/schutz.mjs";
import { RUHE, DAUER_STANDARD } from "../server/lib/sitzungen.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { websitePreisDaten } from "../werkzeug/website-preise.mjs";

const WURZEL = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
const QUELLE = readFileSync(join(WURZEL, "website", "build.py"), "utf8").replace(/\s+/g, " ");
const WORT = { drei: 3, sechs: 6, zwölf: 12, dreißig: 30, neunzig: 90 };
const zahl = (s) => (/^\d+$/.test(s) ? Number(s) : WORT[s]);
/** Alle Treffer des Musters (Gruppe 1 = Zahl oder Zahlwort), als Zahlen. */
function nennungen(muster) {
  const werte = [...QUELLE.matchAll(muster)].map((m) => zahl(m[1]));
  return werte;
}
const ZW = "(\\d+|drei|sechs|zwölf|dreißig|neunzig)";

describe("W1: Fristen und Zahlen der Website gegen die Anwendung", () => {
  it("Testphase: AGB und Datenschutzerklärung nennen TESTTAGE, ebenso preise.json", () => {
    const agb = nennungen(new RegExp(`Die Testphase beträgt ${ZW} Tage`, "g"));
    const dsk = nennungen(new RegExp(`Testbetrieb kann ${ZW} Tage genutzt`, "g"));
    expect(agb.length, "AGB-Satz nicht gefunden").toBeGreaterThan(0);
    expect(dsk.length, "Datenschutz-Satz nicht gefunden").toBeGreaterThan(0);
    for (const n of [...agb, ...dsk]) expect(n).toBe(TESTTAGE);
    expect(websitePreisDaten().testbetrieb.tage).toBe(TESTTAGE);
  });

  it("Aufbewahrung nach der Testphase: „weitere … Tage gespeichert“ entspricht AUFBEWAHRUNG_TAGE", () => {
    const n = nennungen(new RegExp(`weitere ${ZW} Tage gespeichert`, "g"));
    expect(n.length, "Satz nicht gefunden").toBeGreaterThan(0);
    for (const x of n) expect(x).toBe(AUFBEWAHRUNG_TAGE);
  });

  it("Sicherheitsprotokoll und Kontaktprotokoll: Aufbewahrung entspricht SPUR_TAGE", () => {
    const a = nennungen(new RegExp(`Einträge, die älter als ${ZW} Tage sind`, "g"));
    const b = nennungen(new RegExp(`sobald er älter als ${ZW} Tage ist`, "g"));
    expect(a.length, "Satz Sicherheitsprotokoll nicht gefunden").toBeGreaterThan(0);
    expect(b.length, "Satz Kontaktprotokoll nicht gefunden").toBeGreaterThan(0);
    for (const x of [...a, ...b]) expect(x).toBe(SPUR_TAGE);
  });

  it("Sitzung: Ruhe- und Höchstdauer entsprechen RUHE und DAUER_STANDARD", () => {
    const ruhe = nennungen(new RegExp(`Sitzungen enden nach ${ZW} Minuten ohne Eingabe`, "g"));
    const dauer = nennungen(new RegExp(`spätestens nach ${ZW} Stunden`, "g"));
    const cookie = nennungen(new RegExp(`nach ${ZW} Stunden abläuft`, "g"));
    expect(ruhe.length && dauer.length && cookie.length, "Sitzungssätze nicht gefunden").toBeTruthy();
    for (const x of ruhe) expect(x * 60 * 1000).toBe(RUHE);
    for (const x of [...dauer, ...cookie]) expect(x * 60 * 60 * 1000).toBe(DAUER_STANDARD);
  });

  it("Voreingestellte Aufbewahrungsfristen: Plan- und Zeitdaten, Stammdaten, Abwesenheitsgründe", () => {
    const v = baueLeerenBetrieb({ name: "Probe", branche: "sonstige", email: "probe@example.invalid", land: "DE", raum: "probe" }).mandanten[0].aufbewahrung;
    const mustern = [
      [`Plan- und Zeitdaten ${ZW} Monate`, v.plandatenMonate],
      [`Stammdaten ${ZW} Monate nach Austritt`, v.stammdatenMonate],
      [`Abwesenheitsgründe ${ZW} Monate`, v.gruendeMonate],
      [`${ZW} Monate für Stammdaten nach Austritt`, v.stammdatenMonate],
      [`${ZW} Monate für Plan- und Zeitdaten`, v.plandatenMonate],
    ];
    for (const [m, soll] of mustern) {
      const n = nennungen(new RegExp(m, "g"));
      expect(n.length, `nicht gefunden: ${m}`).toBeGreaterThan(0);
      for (const x of n) expect(x, m).toBe(soll);
    }
  });

  it("Gegenprobe: eine abweichende Zahl im Quelltext würde erkannt", () => {
    const text = "Die Testphase beträgt 31 Tage ab Bereitstellung";
    const n = [...text.matchAll(new RegExp(`Die Testphase beträgt ${ZW} Tage`, "g"))].map((m) => zahl(m[1]));
    expect(n).toEqual([31]);
    expect(n[0]).not.toBe(TESTTAGE);
  });
});
