/* ==========================================================================
   P18-6 Rest (mit P18-10 a): Auskunft der Leitung über eine andere Person und Export „Leitung vollständig“ im Entwurfsmodell.
   - Die Leitung bekommt in der Auskunft über eine Person deren Entwurfszellen wie die Selbstauskunft (gekennzeichnet, ohne `von`) —
     aus ihrer Lesesicht (sicht.mjs entwurfLesesicht): nur Planung und Leitung, nie die Altrolle „kunde“, dunkel ohne Schalter/Marke.
   - Die Vollausgabe der Leitung enthält `veroeffentlichung`, `entwuerfe`, `entwurfAbweichungen`; der Sicherungsschlüssel nie.
   Rein, synthetisch.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { auskunftBauen, auskunftQuelleLeitung } from "../server/lib/auskunft.mjs";
import { exportBetrieb, vollausgabeBetrieb, EXPORT_ENTWURFSMODELL } from "../server/lib/sicherungen.mjs";
import { ENTWURFSMODELL_AN } from "../server/lib/entwurfsmodell.mjs";

const WURZEL = path.join(import.meta.dirname, "..");
const YM = "2099-05";
const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", eintritt: "2020-01-01" });
const zelle = (wert, basis) => ({ wert, basis, herkunft: "centric-vorschlag", am: "2099-05-01T08:00:00Z", von: "pl1" });
const betrieb = (markiert = true) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }], zyklus: { tage: ["F", "-"] }, anker: "2099-05-01",
  personen: [person("a1"), person("b1"), person("pl1", "planer"), person("l1", "leitung")], abweichungen: {}, abwesenheiten: [],
  einstellungen: markiert ? { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "l1" } } : {},
  freigaben: { [YM]: { stand: 1, zeit: "2099-05-01T08:00:00.000Z", durch: null } },
  veroeffentlichung: { [YM]: { version: 1, inhalt: `sha256:${"a".repeat(64)}`, am: "2099-05-01T08:00:00Z", von: "pl1", art: "veroeffentlichung", verlauf: [] } },
  entwuerfe: { [YM]: { status: "offen", basisVersion: 1, entwurf: `sha256:${"b".repeat(64)}`, geaendertAm: "2099-05-01T08:00:00Z", zurPruefung: null } },
  entwurfAbweichungen: { "a1|2099-05-20": zelle("-", "F"), "b1|2099-05-21": zelle("F", "-") } });
/** Die Sicht der Leitung ohne die Serverfelder (wie bestandFuerRolle). */
const sicht = (m) => { const x = { ...m }; for (const f of EXPORT_ENTWURFSMODELL) delete x[f]; return x; };
const LT = { rolle: "leitung", person: "l1", mandantId: "m1" };

describe("Auskunft der Leitung über eine andere Person", () => {
  it("Pflicht-Mutation: die Entwurfszellen der Person, gekennzeichnet, ohne `von` und ohne Zellen Dritter", () => {
    const roh = betrieb();
    const q = auskunftQuelleLeitung(sicht(roh), roh, LT, true);
    const a = auskunftBauen(q, q.personen.find((p) => p.id === "a1"), { raum: "r", erstellt: "2099-05-10T10:00:00.000Z", umfang: "leitung" });
    expect(a.entwurfszellen).toEqual([{ datum: "2099-05-20", status: "unveröffentlicht", entwurf: "-", veroeffentlicht: "F", herkunft: "centric-vorschlag", am: "2099-05-01T08:00:00Z" }]);
    expect(a.entwurfHinweis).toMatch(/Entwurf, nicht veröffentlicht/);
    for (const z of a.entwurfszellen) expect(z).not.toHaveProperty("von");
    expect(JSON.stringify(a.entwurfszellen)).not.toMatch(/\bpl1\b/);
    expect(JSON.stringify(a)).not.toContain("2099-05-21");
  });
  it("dunkel: ohne Schalter (Parameter false), ohne Marke, Altrolle „kunde“ oder Schichtverantwortung ohne Kontext — die Sicht unverändert", () => {
    expect(ENTWURFSMODELL_AN).toBe(true);   // seit 17.12.2026; ohne Parameter gilt die Konstante
    const roh = betrieb();
    const s = sicht(roh);
    expect(auskunftQuelleLeitung(s, roh, LT)).not.toBe(s);
    expect(auskunftQuelleLeitung(s, roh, LT)).toEqual(auskunftQuelleLeitung(s, roh, LT, true));
    expect(auskunftQuelleLeitung(s, roh, LT, false)).toBe(s);
    expect(auskunftQuelleLeitung(sicht(betrieb(false)), betrieb(false), LT, true)).not.toHaveProperty("entwurfAbweichungen");
    for (const rolle of ["kunde", "subplaner", "betriebsrat", "mitarbeiter"])
      expect(auskunftQuelleLeitung(s, roh, { ...LT, rolle }, true), rolle).toBe(s);
    expect(auskunftQuelleLeitung(null, roh, LT, true)).toBeNull();
  });
  it("die Route nimmt für die Leitung diese Quelle, für die Selbstauskunft wie bisher den vollen Datensatz", () => {
    const q = readFileSync(path.join(WURZEL, "server/funktionen/daten.mjs"), "utf8");
    expect(q).toContain("const mA = selbst ? eigenerMandant(quelle, s) : auskunftQuelleLeitung(eigenerMandant(quelle, s), eigenerMandant(mitA.bestand, s), s);");
  });
});

describe("Export: Leitung vollständig", () => {
  it("Pflicht-Mutation: die Vollausgabe der Leitung trägt die drei Felder; der Sicherungsschlüssel nie", () => {
    const m = betrieb();
    const aus = exportBetrieb(m, { modus: "leitung", an: true });
    for (const f of EXPORT_ENTWURFSMODELL) expect(aus[f], f).toEqual(m[f]);
    const sich = exportBetrieb(m, { modus: "sicherung", an: true });
    for (const f of EXPORT_ENTWURFSMODELL) expect(sich, f).not.toHaveProperty(f);
  });
  it("dunkel: ohne Schalter (an: false) oder ohne Marke wie bisher; ohne Angabe gilt die Konstante (true), die Route der Vollausgabe führt die Felder nur im markierten Betrieb", () => {
    for (const f of EXPORT_ENTWURFSMODELL) {
      expect(exportBetrieb(betrieb(), { modus: "leitung", an: false }), f).not.toHaveProperty(f);
      expect(exportBetrieb(betrieb(), { modus: "leitung" }), f).toHaveProperty(f);
      expect(exportBetrieb(betrieb(false), { modus: "leitung", an: true }), f).not.toHaveProperty(f);
    }
    const va = vollausgabeBetrieb({ mandanten: [betrieb()] }, LT, { freigabePflicht: false });
    expect(va.modus).toBe("leitung");
    for (const f of EXPORT_ENTWURFSMODELL) expect(va.betrieb, f).toHaveProperty(f);
    const vo = vollausgabeBetrieb({ mandanten: [betrieb(false)] }, LT, { freigabePflicht: false });
    for (const f of EXPORT_ENTWURFSMODELL) expect(vo.betrieb, f).not.toHaveProperty(f);
  });
});
