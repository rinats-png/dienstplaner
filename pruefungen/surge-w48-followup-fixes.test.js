// SURGE-W48: Folge-Korrekturen nach PR #889 (W83, W93, W23, W58 F-06). Quelltext-Pins + Label-Gleichlauf.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Z5_BRANCHENPAKET_PROFILE } from "../server/lib/branchenregelwerke.mjs";
import { PAKETE_ROH } from "../server/lib/paketliste.mjs";

const wurzel = resolve(fileURLToPath(new URL("..", import.meta.url)));
const lesen = (rel) => readFileSync(join(wurzel, rel), "utf8").replace(/\r\n/g, "\n");

describe("W83: Preisverwaltung nutzt die aktuelle Preisversion als Vorgabe", () => {
  const q = lesen("server/funktionen/preisverwaltung.mjs");
  it("Basisversion und Auswirkungsübersicht fallen nicht auf die Altversion 2027 zurück", () => {
    expect(q).not.toMatch(/\? daten\.basisVersion\s*\n\s*: PREISVERSION_2027/);
    expect(q).not.toMatch(/daten\.versionId\.trim\(\) : PREISVERSION_2027/);
    expect(q).toMatch(/daten\.basisVersion\s*\n\s*: AKTUELLE_PREISVERSION/);
    expect(q).toMatch(/hatVersionId \? sauberTeil\(daten\.versionId, ""\) : AKTUELLE_PREISVERSION/);
  });
});

describe("W83: Branchenregelwerke-Bezeichnungen gleich Paketliste", () => {
  it("Pflege-Profil trägt dieselbe Bezeichnung wie das Paket", () => {
    const paket = PAKETE_ROH.find((p) => p.id === "pflege");
    expect(Z5_BRANCHENPAKET_PROFILE.pflege.label).toBe(paket.name);
    expect(Z5_BRANCHENPAKET_PROFILE.pflege.label).toBe("Pflege");
  });
});

describe("W93: Hilfe-Gateway Betriebsschlüssel kanonisch", () => {
  const q = lesen("server/lib/intelligence/hilfe/gateway.mjs");
  it("betriebKey und sitzungLokal nutzen den aufgelösten Index", () => {
    expect(q).toContain("const betriebKey = `${sitzung.bestand}|${idx}`;");
    expect(q).toMatch(/const sitzungLokal = \{\s*\.\.\.sitzung,\s*betrieb: idx,/);
    expect(q.indexOf("const sitzungLokal")).toBeLessThan(q.indexOf("eintrag.kontext.set(betriebKey"));
  });
});

describe("W23 P3-1: Messwerkzeug reicht { gelesen } weiter", () => {
  const q = lesen("werkzeug/wp48-messung.mjs");
  it("liest mit segmente: true und übergibt gelesen an beide Schreibvorgänge", () => {
    expect(q).toContain("bestandLesenStreng(store, raum, { segmente: true })");
    expect((q.match(/gelesen: gelesen\.erg/g) || []).length).toBeGreaterThanOrEqual(2);
  });
});

describe("W23 P2-2: index.html mit Registrierungs-Meta behält Sicherheitsköpfe", () => {
  const q = lesen("server.mjs");
  it("lokale Pufferreferenz statt erneutem Cache-Zugriff und Lesefehler → 404 mit Köpfen", () => {
    expect(q).toContain("const regBuf = regMetaCache.buf;");
    expect(q).toContain("res.end(regBuf)");
    expect(q).not.toContain("res.end(regMetaCache.buf)");
    expect(q).toMatch(/readFile\(datei, "utf8"\)\.catch\(\(\) => null\)/);
    expect(q).toMatch(/\.\.\.SICHERHEIT,\n\s+"content-type"/);
  });
});

describe("W58 F-06: auswahlLesen überspringt doppelte Mandanten-IDs", () => {
  const q = lesen("server/lib/bestand.mjs");
  const i = q.indexOf("async function auswahlLesen");
  const k = q.slice(i, q.indexOf("export async function unveraenderteScherben"));
  it("doppelte m.id werden nicht zusammengesetzt/eingefroren", () => {
    expect(k).toContain("doppelteIds");
    expect(k).toMatch(/doppelteIds\.has\(m\.id\)/);
  });
});
