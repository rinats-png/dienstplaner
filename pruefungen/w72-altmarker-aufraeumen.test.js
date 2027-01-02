/* ==========================================================================
   W72 (Koordinator 04.12.2026): werkzeug/staging-aufraeumen.mjs --altmarker-ppg
   Alte Gate-Räume (vor W60, Kennzeichnung „PPG-GATE“) ließen das Aufräumen mit Exit 3 enden. Jetzt ausdrücklich:
     --altmarker-ppg               Trockenlauf (Standard), nichts gelöscht
     --altmarker-ppg --ausfuehren  löscht — nur Räume mit exakt dem Altmuster UND dem Wegwerf-Kennzeichen „(Wegwerf)“
   Alles andere fail-closed (Exit 3, in keinem Raum gelöscht). Ohne Argumente unverändert (WEGWERFPROBE).
   Jeder Fall in einer eigenen Wegwerfablage (Kindprozesse), synthetische Daten. Nie gegen Staging.
   ========================================================================== */
import { describe, it, expect, afterAll } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WERKZEUG = path.join(WURZEL, "werkzeug", "staging-aufraeumen.mjs");
const ordner = [];
afterAll(() => { for (const d of ordner) rmSync(d, { recursive: true, force: true }); });

const ALT_RAEUME = {
  "ppg-gate-a": { betrieb: "PPG-GATE Betrieb A (Wegwerf)", zugaenge: [["leitung", "l", "PPG-GATE A leitung l"], ["mitarbeiter", "m1", "PPG-GATE A mitarbeiter m1"],
    ["betreiber", null, "Wegwerf-Betreiber"]] },
  "ppg-gate-b": { betrieb: "PPG-GATE Betrieb B (Wegwerf)", zugaenge: [["leitung", "lb", "PPG-GATE B leitung lb"]] },
  "ppg-gate-geo": { betrieb: "PPG-GATE Geobetrieb (Wegwerf)", zugaenge: [["leitung", "l", "PPG-GATE Geo leitung l"], ["betreiber", null, "Wegwerf-Betreiber Standort"]] },
};
const FREMD = { raum: "kunde-w72", betrieb: "Pflegedienst Probe (erfunden)", zugaenge: [["leitung", "x1", "Leitung Probe"]] };

/** Neue Wegwerfablage; `raeume`: { raum: { betrieb, zugaenge: [rolle, person, name][] } }; `extra`: rohe Ablageeinträge. */
function ablage(raeume, extra = {}) {
  const daten = mkdtempSync(path.join(tmpdir(), "centric-w72-alt-"));
  const zustand = mkdtempSync(path.join(tmpdir(), "centric-w72-alt-z-"));
  ordner.push(daten, zustand);
  const env = { ...process.env, CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien",
    CENTRIC_PFEFFER: "pfeffer-w72-nur-zum-pruefen-0123456789", NODE_ENV: "test" };
  const skript = `
    const { getStore } = await import(${JSON.stringify(path.join(WURZEL, "server/lib/ablage.mjs"))});
    const B = await import(${JSON.stringify(path.join(WURZEL, "server/lib/bestand.mjs"))});
    const K = await import(${JSON.stringify(path.join(WURZEL, "server/lib/konten.mjs"))});
    const { VERSION } = await import(${JSON.stringify(path.join(WURZEL, "src/migration.js"))});
    const store = getStore({ name: "centric", consistency: "strong" });
    const raeume = ${JSON.stringify({ ...raeume, [FREMD.raum]: FREMD })};
    let n = 0;
    for (const [raum, r] of Object.entries(raeume)) {
      await B.bestandSchreiben(store, raum, { version: VERSION, mandanten: [{ id: raum === ${JSON.stringify(FREMD.raum)} ? "kunde-m" : raum + "-m",
        name: r.betrieb, personen: [], einheiten: [] }] }, { durch: "Pruefung W72" });
      for (const [rolle, person, name] of r.zugaenge)
        await K.kontoSchreiben(store, "pruef-w72-" + (++n), { bestand: raum, rolle, person, betrieb: 0, mandantId: null, name, angelegt: "2026-10-01T00:00:00.000Z" });
    }
    for (const [k, v] of Object.entries(${JSON.stringify(extra)})) await store.setJSON(k, v);
  `;
  const s = spawnSync(process.execPath, ["--input-type=module", "-e", skript], { cwd: WURZEL, env, encoding: "utf8", timeout: 60000 });
  expect(s.status, s.stderr).toBe(0);
  const lauf = (...args) => {
    const r = spawnSync(process.execPath, [WERKZEUG, ...args], { cwd: WURZEL, env, encoding: "utf8", timeout: 120000 });
    return { exit: r.status, aus: `${r.stdout}\n${r.stderr}` };
  };
  const belegt = (raum) => {
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", `
      const { getStore } = await import(${JSON.stringify(path.join(WURZEL, "server/lib/ablage.mjs"))});
      const B = await import(${JSON.stringify(path.join(WURZEL, "server/lib/bestand.mjs"))});
      process.stdout.write(String(await B.raumBelegt(getStore({ name: "centric", consistency: "strong" }), ${JSON.stringify(raum)})));`],
    { cwd: WURZEL, env, encoding: "utf8", timeout: 60000 });
    return r.stdout.trim().split("\n").pop() === "true";   // davor steht die Startzeile der Ablage
  };
  return { lauf, belegt };
}
const alleBelegt = (a) => [...Object.keys(ALT_RAEUME), FREMD.raum].every((r) => a.belegt(r));

describe("W72 staging-aufraeumen --altmarker-ppg", { timeout: 300000 }, () => {
  it("Aufrufe: --ausfuehren allein, unbekannte oder doppelte Argumente → Exit 2, nichts gelöscht", () => {
    const a = ablage(ALT_RAEUME);
    for (const args of [["--ausfuehren"], ["--altmarker"], ["--altmarker-ppg", "--altmarker-ppg"], ["--altmarker-ppg", "--ausfuehren", "x"]])
      expect(a.lauf(...args).exit, args.join(" ")).toBe(2);
    expect(alleBelegt(a)).toBe(true);
  });
  it("ohne Argumente bleibt es beim Exit 3 für Alträume (Kennzeichnung WEGWERFPROBE unverändert)", () => {
    const a = ablage(ALT_RAEUME);
    const r = a.lauf();
    expect(r.exit, r.aus).toBe(3);
    expect(alleBelegt(a)).toBe(true);
  });
  it("Trockenlauf ist der Standard: nennt die Räume, löscht nichts (Exit 0)", () => {
    const a = ablage(ALT_RAEUME);
    const r = a.lauf("--altmarker-ppg");
    expect(r.exit, r.aus).toBe(0);
    expect(r.aus).toContain("TROCKENLAUF: würde löschen: ppg-gate-a, ppg-gate-b, ppg-gate-geo — nichts gelöscht.");
    expect(alleBelegt(a)).toBe(true);
  });
  it("--ausfuehren: genau die Alträume gelöscht und nachgewiesen; der fremde Raum bleibt", () => {
    const a = ablage(ALT_RAEUME);
    const r = a.lauf("--altmarker-ppg", "--ausfuehren");
    expect(r.exit, r.aus).toBe(0);
    expect(r.aus).not.toContain("FEHLGESCHLAGEN");
    expect(r.aus).toContain("alle anderen Räume und Zugänge unverändert vorhanden");
    for (const raum of Object.keys(ALT_RAEUME)) expect(a.belegt(raum), raum).toBe(false);
    expect(a.belegt(FREMD.raum)).toBe(true);
  });
  const failClosed = [
    ["Betriebsname ohne Wegwerf-Kennzeichen („(verändert)“)", { ...ALT_RAEUME, "ppg-gate-a": { ...ALT_RAEUME["ppg-gate-a"], betrieb: "PPG-GATE Betrieb A (verändert)" } }, {}],
    ["Betriebsname der Abnahme ohne „(Wegwerf)“", { ...ALT_RAEUME, "ppg-gate-a": { ...ALT_RAEUME["ppg-gate-a"], betrieb: "PPG-GATE Betrieb" } }, {}],
    ["neue Kennzeichnung im Altmodus", { ...ALT_RAEUME, "ppg-gate-b": { betrieb: "WEGWERFPROBE Betrieb B (Wegwerf)", zugaenge: [["leitung", "lb", "WEGWERFPROBE B leitung lb"]] } }, {}],
    ["fremder Zugangsname im Raum", { ...ALT_RAEUME, "ppg-gate-b": { ...ALT_RAEUME["ppg-gate-b"], zugaenge: [["leitung", "lb", "Leitung Echtbetrieb"]] } }, {}],
    ["Zugang mit Muster eines anderen Raums", { ...ALT_RAEUME, "ppg-gate-b": { ...ALT_RAEUME["ppg-gate-b"], zugaenge: [["leitung", "lb", "PPG-GATE A leitung lb"]] } }, {}],
    ["Betreibername in einem Raum ohne Betreiberzugang", { ...ALT_RAEUME, "ppg-gate-b": { ...ALT_RAEUME["ppg-gate-b"], zugaenge: [["betreiber", null, "Wegwerf-Betreiber"]] } }, {}],
    ["Betreibername mit Person", { ...ALT_RAEUME, "ppg-gate-a": { ...ALT_RAEUME["ppg-gate-a"], zugaenge: [["leitung", "l", "Wegwerf-Betreiber"]] } }, {}],
    ["persönliche Mitgliedschaft im Raum", ALT_RAEUME, { "mitglied:acc-w72:ppg-gate-geo": { accountId: "acc-w72", raum: "ppg-gate-geo" } }],
  ];
  for (const [name, raeume, extra] of failClosed) {
    it(`fail-closed: ${name} → Exit 3 im Trockenlauf und mit --ausfuehren, in keinem Raum gelöscht`, () => {
      const a = ablage(raeume, extra);
      for (const args of [["--altmarker-ppg"], ["--altmarker-ppg", "--ausfuehren"]]) {
        const r = a.lauf(...args);
        expect(r.exit, `${args.join(" ")}\n${r.aus}`).toBe(3);
        expect(r.aus).toContain("Nichts gelöscht");
      }
      expect(alleBelegt(a)).toBe(true);
    });
  }
});
