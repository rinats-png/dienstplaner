/* W14 L-1: Prüfskript für die Produktionskopie db.tarife gegen die Altversion — nur lesend, ohne Personendaten.
   Synthetische Ablagedateien; geprüft wird die reine Funktion und der Aufruf als Werkzeug (Exit-Code, Ausgabe). */
import { describe, it, expect } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { tarifkopiePruefen, bestandAus, KOPIE_FELDER } from "../werkzeug/tarifkopie-pruefen.mjs";
import { stufenFuer } from "../src/stufen.js";
import { ALTE_PREISVERSION, AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";

const ALT = stufenFuer(ALTE_PREISVERSION);
const kopie = () => JSON.parse(JSON.stringify(ALT));
const BETRIEBE = [
  { id: "m1", name: "Synth Haus GmbH", tarif: "pro", status: "aktiv", kontaktName: "Erika Synth", personen: [{ vorname: "Max" }] },
  { id: "m2", name: "Neu GmbH", tarif: "basis", status: "test", preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [] },
];
const WERKZEUG = new URL("../werkzeug/tarifkopie-pruefen.mjs", import.meta.url).pathname;
const lauf = (inhalt, gz = false) => {
  const d = mkdtempSync(join(tmpdir(), "tarifkopie-"));
  try {
    const f = join(d, gz ? "kern.json.gz" : "kern.json");
    const roh = JSON.stringify(inhalt);
    writeFileSync(f, gz ? gzipSync(roh) : roh);
    return spawnSync(process.execPath, [WERKZEUG, f], { encoding: "utf8" });
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
};

describe("werkzeug/tarifkopie-pruefen.mjs (W14 L-1)", () => {
  it("dieselben Felder wie die Betreiberkonsole, mit paketeFrei", () => {
    expect(KOPIE_FELDER).toEqual(["grund", "planerInklusive", "standorteInklusive", "paketeFrei"]);
  });
  it("Kopie = Altversion: keine Abweichung; Betriebe nur mit Kennung, Tarif, Status, Version", () => {
    const r = tarifkopiePruefen({ tarife: kopie(), mandanten: BETRIEBE }, "2027-01");
    expect(r.abweichungen).toEqual([]);
    expect(r.betriebe).toEqual([
      { id: "m1", tarif: "pro", status: "aktiv", preisversion: ALTE_PREISVERSION, altversion: true },
      { id: "m2", tarif: "basis", status: "test", preisversion: AKTUELLE_PREISVERSION, altversion: false },
    ]);
  });
  it("Abweichungen je Tarif und Feld: Grundpreis, paketeFrei, fehlender und unbekannter Tarif", () => {
    const k = kopie();
    k[0].grund = 79;
    k[2].paketeFrei = 1;
    k.splice(1, 1);
    k.push({ id: "sonder", grund: 1 });
    const r = tarifkopiePruefen({ tarife: k, mandanten: [] });
    expect(r.abweichungen).toEqual([
      { tarif: "basis", feld: "grund", gespeichert: 79, quelle: 89 },
      { tarif: "enterprise", feld: "paketeFrei", gespeichert: 1, quelle: 2 },
      { tarif: "sonder", feld: "*", gespeichert: "unbekannter Tarif", quelle: null },
      { tarif: "pro", feld: "*", gespeichert: "fehlt", quelle: "vorhanden" },
    ]);
  });
  it("findet den Bestand oben oder unter bestand/daten/kern", () => {
    const b = { tarife: [], mandanten: [] };
    for (const h of [b, { bestand: b }, { daten: b }, { kern: b }]) expect(bestandAus(h)).toBe(b);
    expect(bestandAus({ x: 1 })).toBeNull();
  });
  it("als Werkzeug: Exit 0/1/2, auch .gz; die Ausgabe enthält keine Namen und keine Personen", () => {
    const ok = lauf({ tarife: kopie(), mandanten: BETRIEBE });
    expect(ok.status).toBe(0);
    expect(ok.stdout).toContain("keine Abweichung");
    for (const geheim of ["Synth Haus", "Erika", "Max", "Neu GmbH"]) expect(ok.stdout + ok.stderr).not.toContain(geheim);
    const k = kopie(); k[2].paketeFrei = 1;
    const ab = lauf({ bestand: { tarife: k, mandanten: BETRIEBE } }, true);
    expect(ab.status).toBe(1);
    expect(ab.stdout).toMatch(/Tarif enterprise {2}Feld paketeFrei: gespeichert 1, Quelle 2/);
    expect(lauf({ x: 1 }).status).toBe(2);
  });
});
