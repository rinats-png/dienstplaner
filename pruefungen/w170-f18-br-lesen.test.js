/* ==========================================================================
   W170 (Betreiberentscheidung F18): keine routinemäßige personenbezogene Protokollierung fachlicher Lesezugriffe des
   Betriebsrats, insbesondere keine für die Leitung einsehbare. Technische Sicherheitsprotokolle, fehlgeschlagene Zugriffe
   und Missbrauchserkennung bleiben, getrennt. Dieser Test pinnt den Ist-Stand (docs/acc45/F18-IST-STAND.md):
   1. Fachliches Lesen des Betriebsrats (GET /api/bestand, GET /api/br-auswertung) schreibt keine Zeile in die Spur
      (centric-spur) — weder erfolgreich noch „berechnet“.
   2. Die eigene Auskunft nach Art. 15 (Datenschutzvorgang der Person, kein fachliches Lesen) schreibt genau eine Zeile
      „auskunft · selbst“.
   3. Ein fehlgeschlagener Zugriff (Leitung auf die BR-Auswertung) bleibt protokolliert („lesen“, „abgewiesen“).
   4. Leserechte an der Spur: Die Betreiber-Lage liest die Arten „lesen“ und „auskunft“ nicht (spurLesen), ohne Person
      (spurFuerBetreiber); die Auskunft liest die Spur nur für die Person selbst (daten.mjs, Zweig `selbst`); es gibt keinen
      Weg der Leitung zur Spur. Aufbewahrung 30 Tage (SPUR_TAGE, PROTOKOLL_TAGE).
   Aufruf: npx vitest run pruefungen/w170-f18-br-lesen.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { aufbauen } from "./hilfen/szenario.mjs";

const LIMIT = 90000;
const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("W170 F18: Lesezugriffe des Betriebsrats und die Spur", () => {
  let Z;
  beforeAll(async () => { Z = await aufbauen("w170f18"); }, LIMIT);
  afterAll(async () => { await Z.abbauen(); });
  beforeEach(async () => { await Z.taktLeeren(); });

  /** Alle Zeilen der Spur mit ihrem Schlüssel. */
  const spur = async () => {
    const s = Z.ablageSpur();
    const { blobs } = await s.list({});
    const aus = [];
    for (const b of blobs) {
      const z = await s.get(b.key, { type: "json" }).catch(() => null);
      for (const r of Array.isArray(z) ? z : z ? [z] : []) aus.push({ schluessel: b.key, ...r });
    }
    return aus;
  };
  const neu = (vorher, nachher) => { const alt = new Set(vorher.map((r) => r.schluessel)); return nachher.filter((r) => !alt.has(r.schluessel)); };

  it("fachliches Lesen des Betriebsrats: keine Spurzeile; eigene Auskunft: genau „auskunft · selbst“", async () => {
    const br = await Z.arbeitsbereich("br", { rolle: "betriebsrat" });
    const vorher = await spur();
    for (let i = 0; i < 3; i++) expect((await Z.bearer(Z.daten, "/api/bestand", br.token)).status).toBe(200);
    let r;
    for (let i = 0; i < 200; i++) {
      r = await Z.bearer(Z.daten, "/api/br-auswertung", br.token);
      if (r.status !== 202) break;
      await new Promise((w) => setTimeout(w, 20));
    }
    expect(r.status).toBe(200);
    expect((await Z.bearer(Z.daten, "/api/br-auswertung", br.token)).status).toBe(200);
    expect(neu(vorher, await spur()), "Lesen des Betriebsrats schreibt nichts in die Spur").toEqual([]);

    const vorA = await spur();
    expect((await Z.bearer(Z.daten, "/api/auskunft", br.token)).status).toBe(200);
    const a = neu(vorA, await spur());
    expect(a.map((x) => [x.art, x.ausgang, x.zusatz, x.rolle])).toEqual([["auskunft", "erfolg", "selbst · Person p_1", "betriebsrat"]]);
  }, LIMIT);

  it("fehlgeschlagener Zugriff bleibt protokolliert: Leitung auf die BR-Auswertung → 403 und „lesen · abgewiesen“", async () => {
    const lt = await Z.arbeitsbereich("lt", { rolle: "leitung" });
    const vorher = await spur();
    expect((await Z.bearer(Z.daten, "/api/br-auswertung", lt.token)).status).toBe(403);
    const z = neu(vorher, await spur());
    expect(z.map((x) => [x.art, x.ausgang, x.zusatz, x.rolle])).toEqual([["lesen", "abgewiesen", "Auswertung Betriebsrat, Rolle leitung", "leitung"]]);
  }, LIMIT);

  it("Leserechte und Aufbewahrung der Spur (Quelltext gepinnt)", () => {
    const schutz = lies("server/lib/schutz.mjs");
    expect(schutz).toMatch(/const SPUR_TAGE = 30;/);
    const arten = /for \(const art of (\[[^\]]*\])\)/.exec(schutz.slice(schutz.indexOf("export async function spurLesen")));
    expect(arten, "Artenliste der Betreiber-Lage").not.toBeNull();
    const liste = JSON.parse(arten[1].replace(/\s+/g, " "));
    expect(liste).not.toContain("lesen");
    expect(liste).not.toContain("auskunft");
    expect(lies("server/lib/auskunft.mjs")).toMatch(/export const PROTOKOLL_TAGE = 30;/);
    /* Einzige Leser der Spur: Betreiber-Lage und die eigene Auskunft. */
    const leser = [];
    for (const f of ["server/funktionen/daten.mjs", "server/funktionen/lage.mjs"]) {
      const t = lies(f);
      if (t.includes("spurLesen(")) leser.push(`${f}: spurLesen`);
      if (t.includes("protokollZurPerson(")) leser.push(`${f}: protokollZurPerson`);
    }
    expect(leser).toEqual(["server/funktionen/daten.mjs: protokollZurPerson", "server/funktionen/lage.mjs: spurLesen"]);
    const d = lies("server/funktionen/daten.mjs");
    const i = d.indexOf("protokollZurPerson(getStore");
    expect(d.lastIndexOf("if (selbst) {", i)).toBeGreaterThan(d.lastIndexOf('if (pfad === "auskunft"', i));
    /* Die BR-Auswertung protokolliert nur Absagen (Rolle + blockierter Tarifzugriff R6), nie einen lesenden Abruf. */
    const br = d.slice(d.indexOf('if (pfad === "br-auswertung"'), d.indexOf("/* ----------------------------- Schreiben"));
    const brProtokolle = [...br.matchAll(/protokoll\([^\n]+/g)].map((m) => m[0]);
    expect(brProtokolle).toHaveLength(2);
    for (const p of brProtokolle) expect(p).toMatch(/protokoll\("lesen", kennung\(req, s\), "abgewiesen"/);
    const bestand = d.slice(d.indexOf('if (pfad === "bestand" && req.method === "GET")'), d.indexOf('if (pfad === "br-auswertung"'));
    expect(bestand).not.toMatch(/protokoll\(|ereignis\(/);
  });
});
