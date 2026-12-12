/* ==========================================================================
   Erkennungslauf Lohnexport (werkzeug/erkennung-lohnexport.mjs) und Kennzeichnung der Zuschlags-CSV (V4.0-Schnitt C1)

   Nur synthetische Daten in Wegwerfordnern; kein Netz. Geprüft: sauber ⇒ 0; Exportmarke ⇒ 2; laufende Korrektur ⇒ 2;
   Revisionen ⇒ 2; unlesbare Datei ⇒ 1; keine Personendaten in der Ausgabe; Eingabe unverändert; Mutation (Marke ignorieren
   ⇒ rot); Zuschlags-CSV: Hinweis vorhanden, Spaltenstruktur unverändert.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { planAnteilHinweis } from "../src/lib/fachlogik.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let basis, L, W, zaehler = 0;
const NAME = "Nachname4711Erfunden";

const betrieb = (id, abschluss) => ({ id, name: `Pflegeheim Sonnenschein ${id}`, einheiten: [{ id: "e1", name: "Station" }],
  personen: [{ id: `p${id}`, vorname: "Vorname4711", nachname: NAME, email: `x.${id}@beispiel.invalid`, rolle: "mitarbeiter", status: "aktiv" }],
  ...(abschluss ? { monatsabschluss: abschluss } : {}) });

async function ablage(mandanten) {
  const dir = path.join(basis, `a${++zaehler}`); await mkdir(dir, { recursive: true });
  const alt = process.env.CENTRIC_DATEN; process.env.CENTRIC_DATEN = dir;
  const store = L.getStore({ name: "centric", consistency: "strong" });
  const erg = await L.bestandSchreiben(store, `raum-${zaehler}-geheim`, { mandanten }, { erwarteterStand: null, durch: "Prüfung" });
  expect(erg.ok).toBe(true);
  process.env.CENTRIC_DATEN = alt;
  return dir;
}
async function lauf(pfad) {
  let aus = "", err = "";
  const code = await W.main([pfad], { aus: (s) => { aus += s; }, fehler: (s) => { err += s; }, env: { CENTRIC_DATEN: path.join(basis, "unbenutzt") } });
  return { code, aus, err };
}
async function abdruck(d) {
  const o = {}; const gehen = async (p) => { for (const e of await readdir(p, { withFileTypes: true })) {
    const q = path.join(p, e.name); if (e.isDirectory()) await gehen(q); else o[q] = createHash("sha256").update(await readFile(q)).digest("hex"); } };
  await gehen(d); return o;
}

beforeAll(async () => {
  basis = await mkdtemp(path.join(tmpdir(), "centric-lohnerkennung-"));
  process.env.CENTRIC_ABLAGE = "dateien"; process.env.CENTRIC_PFEFFER = "pfeffer-lohnerkennung-0123456789";
  process.env.CENTRIC_DATEN = path.join(basis, "unbenutzt");
  L = { ...(await import("../server/lib/ablage.mjs")), ...(await import("../server/lib/bestand.mjs")) };
  W = await import("../werkzeug/erkennung-lohnexport.mjs");
});
afterAll(async () => { await rm(basis, { recursive: true, force: true }); });

describe("Erkennungslauf Lohnexport", () => {
  it("sauberer Bestand (nur Abschluss, keine Marke) ⇒ 0", async () => {
    const d = await ablage([betrieb("b1", { "2026-09": { abgeschlossen: true, am: "2026-10-01T00:00:00.000Z" } })]);
    const vorher = await abdruck(d);
    const r = await lauf(d);
    expect(r.code, r.err).toBe(0);
    expect(r.aus).toContain("Nichts gefunden");
    expect(await abdruck(d)).toEqual(vorher);
  });
  it("Exportmarke ⇒ 2 mit Zählung und Monat", async () => {
    const d = await ablage([betrieb("b1", { "2026-08": { abgeschlossen: true, lohnexport: { am: "2026-09-02T00:00:00.000Z", n: 3 } } })]);
    const r = await lauf(d);
    expect(r.code).toBe(2);
    expect(r.aus).toMatch(/Exportmarke 1/); expect(r.aus).toContain("2026-08");
  });
  it("laufende Korrektur ⇒ 2", async () => {
    const d = await ablage([betrieb("b1", { "2026-07": { abgeschlossen: false, korrektur: { offen: true } } })]);
    const r = await lauf(d);
    expect(r.code).toBe(2); expect(r.aus).toMatch(/laufende Korrektur 1/); expect(r.aus).toContain("2026-07");
  });
  it("gespeicherte Revisionen ⇒ 2", async () => {
    const d = await ablage([betrieb("b1", { "2026-06": { abgeschlossen: true, revisionen: [{ revision: 1 }] } })]);
    const r = await lauf(d);
    expect(r.code).toBe(2); expect(r.aus).toMatch(/Revisionen 1/);
  });
  it("keine Personendaten, Namen oder Raumkennungen in der Ausgabe", async () => {
    const d = await ablage([betrieb("b9", { "2026-08": { abgeschlossen: true, lohnexport: { am: "x" } } })]);
    const r = await lauf(d);
    const alles = r.aus + r.err;
    for (const s of [NAME, "Vorname4711", "beispiel.invalid", "Sonnenschein", "geheim", "p b9", "pb9", "raum-"]) expect(alles).not.toContain(s);
  });
  it("unlesbare Datei ⇒ 1", async () => {
    const d = await ablage([betrieb("b1")]);
    const dateien = [];
    const gehen = async (p) => { for (const e of await readdir(p, { withFileTypes: true })) { const q = path.join(p, e.name);
      if (e.isDirectory()) await gehen(q); else dateien.push(q); } };
    await gehen(d);
    const ziel = dateien.find((f) => /kern|bestand/i.test(path.basename(f))) || dateien[0];
    await writeFile(ziel, "{ kaputt");
    const r = await lauf(d);
    expect(r.code).toBe(1);
  });
  it("Raum nur mit Journal/Scherbe (ohne Kern) ⇒ 1 (unvollständig), nicht „0 Räume“", async () => {
    const d = await ablage([betrieb("b1")]);
    const alt = process.env.CENTRIC_DATEN; process.env.CENTRIC_DATEN = d;
    const store = L.getStore({ name: "centric", consistency: "strong" });
    await store.setJSON("journal:waisenraum", { x: 1 });
    process.env.CENTRIC_DATEN = alt;
    const r = await lauf(d);
    expect(r.code).toBe(1); expect(r.err).toContain("Unvollständig");
  });
  it("ERKENNUNG_LAUFSCHLUESSEL macht die Pseudonyme wiederholbar", async () => {
    const d = await ablage([betrieb("b1", { "2026-08": { abgeschlossen: true, lohnexport: { am: "x" } } })]);
    const env = { CENTRIC_DATEN: path.join(basis, "unbenutzt"), ERKENNUNG_LAUFSCHLUESSEL: "ab".repeat(32) };
    const a = [], b = [];
    await W.main([d], { aus: (s) => a.push(s), fehler() {}, env }); await W.main([d], { aus: (s) => b.push(s), fehler() {}, env });
    expect(a.join("")).toBe(b.join(""));
  });
  it("Aufruf ohne Pfad oder nicht vorhandener Pfad ⇒ 1", async () => {
    expect((await W.main([], { aus() {}, fehler() {} })).valueOf()).toBe(1);
    expect((await lauf(path.join(basis, "gibtsnicht"))).code).toBe(1);
  });
  it("Mutation: Marke ignorieren ⇒ Fund verschwindet (die Prüfung würde rot)", async () => {
    const m = betrieb("b1", { "2026-08": { abgeschlossen: true, lohnexport: { am: "x" } } });
    expect(W.befundJeBetrieb(m).marke).toEqual(["2026-08"]);
    const ohneMarke = { ...m, monatsabschluss: { "2026-08": { abgeschlossen: true } } };
    expect(W.befundJeBetrieb(ohneMarke).marke).toEqual([]);   // wäre die Erkennung blind, bliebe auch der Fund oben leer
    expect(W.befundJeBetrieb({ ...m, monatsabschluss: { "2026-08": { abgeschlossen: true, lohnexportiert: true } } }).marke).toEqual(["2026-08"]);
  });
});

describe("Zuschlags-CSV (Lohnexport aktiv; Zuschlagsbasis vorläufig)", () => {
  const quelle = readFileSync(path.join(WURZEL, "src/app/aktionen/ausgaben.js"), "utf8");
  it("Rückmeldung kennzeichnet: Auswertung, Zuschlagsbasis vorläufig (Prüfung durch das Lohnbüro steht aus); kein „Export für die Lohnstelle“", async () => {
    expect(quelle).toContain('const ZUSCHLAG_HINWEIS = "Auswertung der Zuschläge – Zuschlagsbasis vorläufig: Prüfung durch das Lohnbüro steht aus"');
    expect(quelle).not.toContain("export const ZUSCHLAG_HINWEIS");   // wp39-app-aufbau: jeder Export unter aktionen/ gilt als Fabrik
    expect(quelle).toContain("ZUSCHLAG_HINWEIS");
    expect(quelle).not.toContain("Export für die Lohnstelle");
  });
  it("Spaltenstruktur und Dateiname unverändert", () => {
    expect(quelle).toContain('["Nachname", "Vorname", "Personalnummer", plan ? "Gearbeitet und geplant" : "Gearbeitet", "Nacht", "Sonntag", "Feiertag", "Samstag",');
    expect(quelle).toContain('"Zuschlagswert gesamt"]');
    expect(quelle).toContain('`zuschlaege_${plan ? "VORLAEUFIG_mit_Planzeit_" : ""}${ym2}.csv`');
  });
});

describe("Zuschlagsausgabe: Planzeit im laufenden Monat wird benannt", () => {
  it("laufender und künftiger Monat mit Hinweis, vergangener ohne", () => {
    for (const ym of ["2026-12", "2027-01"]) expect(planAnteilHinweis({}, ym, "2026-12-12")).toMatch(/auch geplante.*Planzeit/);
    expect(planAnteilHinweis({}, "2026-11", "2026-12-12")).toBeNull();
  });
  it("Ansicht, Zuschläge-CSV und Lohnausgabe fragen denselben Hinweis ab", () => {
    for (const f of ["src/ansichten/abrechnungsdaten.jsx", "src/app/aktionen/ausgaben.js", "src/app/aktionen/stammdaten.js"])
      expect(readFileSync(path.join(WURZEL, f), "utf8")).toContain("planAnteilHinweis(");
  });
});

describe("Anträge: Weg zur Krankmeldung", () => {
  it("nutzt die vorhandene Krankmeldefunktion", () => {
    expect(readFileSync(path.join(WURZEL, "src/ansichten/antraegegeteilt.jsx"), "utf8")).toContain("akt.oeffneKrankmeldung(null)");
  });
});
