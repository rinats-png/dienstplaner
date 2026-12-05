/* ==========================================================================
   W186 = F32, Korrekturen nach Opus-Prüfung (2026-12-05):
   (c) Die serverseitige Begrenzung des Betriebsrats ohne Person steht hinter dem neuen Schalter
       CENTRIC_BR_GELTUNG_SERVER (Vorgabe aus, nur genau „true“). Ohne Schalter: wie vor W186 (ungefiltert, F26-Hinweis bleibt) —
       bestehende Betriebsratscodes mit `gruppe: null` verlören sonst sofort alle Einzelpersonendaten (§ 80 BetrVG).
   (a) Positivliste: Jedes Feld, das der Katalog dem Betriebsrat gibt, hat eine ausdrückliche Regel; Personenkennungen in
       ausschreibungen[].vergebenAn/vergebenZeit, einarbeitung[].mentorId, planstaende, aenderungen, kompetenzen außerhalb des
       Geltungsbereichs fallen weg bzw. werden neutralisiert. Unbekannte Felder gehen nicht hinaus.
   (b) schichtfolgeServer: nur Personen und Tage im Geltungsbereich (Prädikat brGeltungTagFuer).
   Nur synthetische Daten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { demobestand } from "../src/lib/fachlogik.js";
import { bestandFuerAntwort } from "../server/lib/rechte.mjs";
import { BETRIEB, BR_GELTUNG_REGELN, brGeltungFiltern, brGeltungTagFuer } from "../server/lib/sicht.mjs";
import { brGeltungServerAn } from "../server/lib/schalter.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (...t) => readFileSync(path.join(WURZEL, ...t), "utf8");
const N = "CENTRIC_BR_GELTUNG_SERVER";

beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-09-29T07:00:00Z")); });
afterAll(() => { vi.useRealTimers(); });
afterEach(() => { delete process.env[N]; });

const kopie = (x) => JSON.parse(JSON.stringify(x));
const ROH = demobestand();
const M0 = ROH.mandanten[0];
const EA = M0.einheiten[1].id, EB = M0.einheiten[0].id;
const gremium = (p) => p && p.rolle === "betriebsrat";
const nurIn = (e, anders) => M0.personen.find((p) => !gremium(p) && p.status === "aktiv"
  && (p.zugehoerigkeit || []).every((z) => z.einheitId === e) && String(p.bereich) !== String(anders));
const IN_A = nurIn(EA, EB), IN_B = nurIn(EB, EA);
const sicht = (sitzung, roh = ROH) => bestandFuerAntwort(kopie(roh), { betrieb: 0, ...sitzung }).mandanten[0];
const brOhne = (einheit, roh) => sicht({ rolle: "betriebsrat", person: null, einheit }, roh);

describe("W186 (c): Schalter CENTRIC_BR_GELTUNG_SERVER", () => {
  it("aus ohne Angabe und bei jedem Wert außer genau „true“", () => {
    expect(brGeltungServerAn()).toBe(false);
    for (const w of ["", "1", "TRUE", "True", " true", "true ", "ja", "an", "on", "false"]) {
      process.env[N] = w;
      expect(brGeltungServerAn(), JSON.stringify(w)).toBe(false);
    }
    process.env[N] = "true";
    expect(brGeltungServerAn()).toBe(true);
  });
  it("registriert: Register (schalter-aus), Betriebshandbuch (aus), .env.example (auskommentiert), Härtungs-Soll, Inventur-Konsole", () => {
    const reg = JSON.parse(lies("docs", "acc45", "RELEASE-SCHALTER.json")).variablen;
    expect(reg[N] && reg[N].klasse).toBe("schalter-aus");
    const zeile = lies("docs", "BETRIEBSHANDBUCH.md").split("\n").find((z) => z.startsWith(`| \`${N}\` |`));
    expect(zeile).toBeTruthy();
    expect(zeile).toMatch(/\| aus \| ja \(auskommentiert\) \|$/);
    const env = lies(".env.example").split("\n");
    expect(env).toContain(`# ${N}=true`);
    expect(env.some((z) => z.startsWith(`${N}=`))).toBe(false);
    expect(lies("deploy", "haertung-soll.json")).toContain(`"${N}"`);
    expect(lies("deploy", "inventur-konsole.sh").split("\n")).toContain(N);
  });
  it("Einschaltvoraussetzung dokumentiert: Inventur der Codes, Weg zu Einheit/„ALLE“, Betreiberbestätigung", () => {
    const d = lies("docs", "acc45", "F32-BR-GELTUNG.md");
    expect(d).toContain(N);
    expect(d).toMatch(/Einschaltvoraussetzung/);
    expect(d).toMatch(/Inventur/);
    expect(d).toMatch(/\/einrichten/);
    expect(d).toMatch(/Betreiber(bestätigung| bestätigt)/);
  });
  it("AUS: Betriebsrat ohne Person mit Einheit bekommt alles wie bisher (wie „ALLE“), der F26-Hinweis bleibt", () => {
    const alle = brOhne("ALLE");
    for (const e of [EA, null, "e_gibt_es_nicht"]) {
      const m = brOhne(e);
      expect(m.personen, String(e)).toEqual(alle.personen);
      expect(m.abweichungen, String(e)).toEqual(alle.abweichungen);
      expect(m.abwesenheiten, String(e)).toEqual(alle.abwesenheiten);
    }
    expect(brOhne(EA).sichtGeltung).toEqual({ einheit: EA });
    expect(brGeltungTagFuer(M0, { rolle: "betriebsrat", person: null, einheit: EA })).toBe(null);
  });
  it("AN: Begrenzung wirkt (Person nur der anderen Einheit fehlt)", () => {
    process.env[N] = "true";
    const m = brOhne(EA);
    expect(m.personen.map((p) => p.id)).not.toContain(IN_B.id);
    expect(m.personen.map((p) => p.id)).toContain(IN_A.id);
  });
});

describe("W186 (a): Positivliste der Felder", () => {
  it("jedes Feld, das der Katalog dem Betriebsrat gibt, hat eine ausdrückliche Regel", () => {
    const br = Object.entries(BETRIEB).filter(([, r]) => r[1] !== "weg").map(([f]) => f);
    for (const f of br) expect(Object.prototype.hasOwnProperty.call(BR_GELTUNG_REGELN, f), f).toBe(true);
  });
  it("unbekanntes Feld in der Sicht geht nicht hinaus (fail-closed)", () => {
    const s = { ...brOhne("ALLE"), neuesFeld: [{ personId: IN_B.id }], neuesObjekt: { a: 1 }, neuerText: "x" };
    const aus = brGeltungFiltern(s, M0, EA);
    expect(aus.neuesFeld).toEqual([]);
    expect(aus.neuesObjekt).toEqual({});
    expect(aus).not.toHaveProperty("neuerText");
  });
  it("ausschreibungen: vergebenAn/vergebenZeit außerhalb neutralisiert, innerhalb erhalten; Rest der Ausschreibung bleibt", () => {
    process.env[N] = "true";
    const roh = kopie(ROH);
    roh.mandanten[0].ausschreibungen = [
      { id: "as1", datum: "2026-09-20", dienstId: "F", status: "vergeben", vergebenAn: IN_B.id, vergebenZeit: "20.09.2026", bewerbungen: [] },
      { id: "as2", datum: "2026-09-21", dienstId: "F", status: "vergeben", vergebenAn: IN_A.id, vergebenZeit: "21.09.2026", bewerbungen: [] },
      { id: "as3", datum: "2026-09-22", dienstId: "S", status: "offen", vergebenAn: null, bewerbungen: [] }];
    const a = brOhne(EA, roh).ausschreibungen;
    expect(a.map((x) => x.id)).toEqual(["as1", "as2", "as3"]);
    expect(a[0]).toMatchObject({ id: "as1", datum: "2026-09-20", dienstId: "F", status: "vergeben", vergebenAn: null, vergebenZeit: null });
    expect(a[1]).toMatchObject({ vergebenAn: IN_A.id, vergebenZeit: "21.09.2026" });
    expect(JSON.stringify(a)).not.toContain(IN_B.id);
  });
  it("einarbeitung: Eintrag einer Person außerhalb fällt weg; Mentor außerhalb wird neutralisiert", () => {
    process.env[N] = "true";
    const roh = kopie(ROH);
    roh.mandanten[0].einarbeitung = [
      { personId: IN_A.id, mentorId: IN_B.id, von: "2026-09-01", bis: "2026-09-30", ziel: "x" },
      { personId: IN_B.id, mentorId: IN_A.id, von: "2026-09-01", bis: "2026-09-30", ziel: "y" }];
    const e = brOhne(EA, roh).einarbeitung;
    expect(e).toEqual([{ personId: IN_A.id, mentorId: null, von: "2026-09-01", bis: "2026-09-30", ziel: "x" }]);
  });
  it("planstaende, aenderungen, kompetenzen, einsatzbereiche: Personeneinträge außerhalb fallen weg", () => {
    process.env[N] = "true";
    const roh = kopie(ROH);
    const m = roh.mandanten[0];
    m.planstaende = { "2026-09": { [`${IN_A.id}|2026-09-02`]: "F", [`${IN_B.id}|2026-09-02`]: "N" } };
    m.aenderungen = [{ id: "c1", personId: IN_A.id, datum: "2026-09-02", von: "-", nach: "F" },
      { id: "c2", personId: IN_B.id, datum: "2026-09-02", von: "-", nach: "N" }];
    m.kompetenzen = [{ id: "k1", personId: IN_B.id, art: "geraet" }, { id: "k2", art: "geraet", betriebsmittelId: "x" },
      { id: "k3", personIds: [IN_A.id, IN_B.id] }];
    m.einsatzbereiche = { [`${IN_A.id}|2026-09-02`]: "b1", [`${IN_B.id}|2026-09-02`]: "b2" };
    const s = brOhne(EA, roh);
    expect(Object.keys(s.planstaende["2026-09"])).toEqual([`${IN_A.id}|2026-09-02`]);
    expect(s.aenderungen.map((x) => x.id)).toEqual(["c1"]);
    expect(s.kompetenzen).toEqual([{ id: "k2", art: "geraet", betriebsmittelId: "x" }, { id: "k3", personIds: [IN_A.id] }]);
    expect(Object.keys(s.einsatzbereiche)).toEqual([`${IN_A.id}|2026-09-02`]);
    expect(JSON.stringify(s)).not.toContain(`"${IN_B.id}`);
  });
  it("keine Personenkennung außerhalb des Geltungsbereichs irgendwo in der Antwort (alle Felder befüllt)", () => {
    process.env[N] = "true";
    const roh = kopie(ROH);
    const m = roh.mandanten[0];
    const x = IN_B.id;
    m.ausschreibungen = [{ id: "as1", datum: "2026-09-20", dienstId: "F", status: "vergeben", vergebenAn: x, vergebenZeit: "t", bewerbungen: [{ personId: x }] }];
    m.einarbeitung = [{ personId: IN_A.id, mentorId: x, von: "2026-09-01", bis: "2026-09-30" }];
    m.aenderungen = [{ id: "c", personId: x, datum: "2026-09-02", von: "-", nach: "F" }];
    m.abwesenheiten = [...m.abwesenheiten, { id: "a", personId: x, von: "2026-09-01", bis: "2026-09-03", art: "urlaub" }];
    m.planstaende = { "2026-09": { [`${x}|2026-09-02`]: "N" } };
    m.nachrichten = [{ id: "n", personId: x, text: "t" }];
    const t = JSON.stringify(brOhne(EA, roh));
    expect(t).not.toContain(x);
  });
});

describe("W186 (b): schichtfolgeServer nur im Geltungsbereich", () => {
  it("brGeltungTagFuer: Prädikat nur für den Betriebsrat ohne Person, nicht „ALLE“, mit Schalter", () => {
    process.env[N] = "true";
    expect(brGeltungTagFuer(M0, { rolle: "betriebsrat", person: null, einheit: "ALLE" })).toBe(null);
    expect(brGeltungTagFuer(M0, { rolle: "betriebsrat", person: "p", einheit: EA })).toBe(null);
    expect(brGeltungTagFuer(M0, { rolle: "subplaner", person: null, einheit: EA })).toBe(null);
    const f = brGeltungTagFuer(M0, { rolle: "betriebsrat", person: null, einheit: EA });
    expect(typeof f).toBe("function");
    expect(f(IN_A.id, "2026-09-10")).toBe(true);
    expect(f(IN_B.id, "2026-09-10")).toBe(false);
    const g = brGeltungTagFuer(M0, { rolle: "betriebsrat", person: null, einheit: "e_unbekannt" });
    expect(g(IN_A.id, "2026-09-10")).toBe(false);
  });
  it("schichtfolgeFuerSicht mit tagSichtbar: Tage außerhalb null, Personen ohne sichtbaren Tag fehlen", async () => {
    process.env[N] = "true";
    const FP = await import("../server/lib/fachpruefung.mjs");
    const TR = await import("../server/lib/schichtfolge-teilrollen.mjs");
    const zu = (id, ab) => [{ id, modellId: "nacht", gueltigAb: ab, gueltigBis: null, versatz: 0 }];
    const person = (id, zug) => ({ id, vorname: "V", nachname: "Erfunden", eintritt: "2020-01-01", wochenstunden: 40, status: "aktiv",
      rolle: "mitarbeiter", qualifikationen: [], zugehoerigkeit: zug, schichtmodellZuordnungen: zu(`z-${id}`, "2026-01-01") });
    const m = { id: "m1", name: "Haus", bundesland: "HE", dienstarten: [{ id: "N", name: "Nacht", start: "22:00", ende: "06:00" }],
      schichtmodelle: [{ id: "nacht", name: "Nacht", tage: ["N"] }], zyklus: { tage: ["-"], wochen: 1 }, anker: "2026-01-05",
      einheiten: [{ id: "e1", name: "E1" }, { id: "e2", name: "E2" }],
      personen: [person("wechsel", [{ ab: "2020-01-01", einheitId: "e1" }, { ab: "2026-10-01", einheitId: "e2" }]),
        person("nur1", [{ ab: "2020-01-01", einheitId: "e1" }]), person("nur2", [{ ab: "2020-01-01", einheitId: "e2" }])],
      abweichungen: {}, abwesenheiten: [], qualifikationen: [], einstellungen: { ruhezeit: 11 } };
    const tag = brGeltungTagFuer(m, { rolle: "betriebsrat", person: null, einheit: "e2" });
    FP.schichtmodellWirkungSetzen(true); FP.schichtmodellStichtagSetzen(null);
    let a;
    try { a = TR.schichtfolgeFuerSicht(m, m, "2026-09-29", undefined, { rolle: "betriebsrat", tagSichtbar: tag }); }
    finally { FP.schichtmodellWirkungSetzen(false); }
    expect(Object.keys(a.personen).sort()).toEqual(["nur2", "wechsel"]);
    const i = (d) => Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${a.von}T00:00:00Z`)) / 86400000);
    expect(a.personen.wechsel[i("2026-09-30")]).toBe(null);
    expect(a.personen.wechsel[i("2026-10-01")]).toBe("N");
    expect(a.personen.nur2[i("2026-09-30")]).toBe("N");
  });
});
