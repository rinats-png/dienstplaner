/* ==========================================================================
   W99 (Altlücke aus W98): Ein über den Fingerabdruck des Rechenpools wiederverwendetes Faden-Ergebnis darf nicht auf einem veralteten
   `postenPlan`/`bereichsPlan` (und den übrigen planrelevanten Modulfeldern im Faden: `objekte`, `funktionsbereiche`) beruhen.
   Die Felder gehen nur als Hash in die Basis (vorschlagBasis) und damit in den Fingerabdruck — keine neuen Felder im Faden.

     P1  Rot vorher: postenPlan (bzw. bereichsPlan, objekte, funktionsbereiche) geändert ⇒ andere Basis, kein Wiederverwenden.
     P2  Ohne Änderung an den Modulfeldern: dieselbe Basis, das Ergebnis wird wiederverwendet; ohne Modulfelder exakt die Basis von vorher.
     P3  Einträge außerhalb des Fensters des Monats ändern die Basis nicht (kein unnötiges Neurechnen).
     P4  Mit CENTRIC_BERICHTIGUNG_NACHTRAG zählt der berichtigte Wert (Rechenstand des Planers, W98); ein überholter Nachtrag nicht.
     P5  Die Liste der Modulfelder = Datenfelder der Branchenmodule ∩ FADEN_FELDER (Drift); FADEN_FELDER unverändert.
   Testfaden statt echter Planerläufe (wie intelligence-rechenpool.test.js). Nur synthetische Daten.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { rechenpoolErzeugen } from "../server/lib/planer-rechenpool.mjs";
import { VERHALTEN as V } from "./hilfen/rechenpool-testworker.mjs";
import { vorschlagBasis } from "../server/lib/engine/planer-uebernahme.mjs";
import { MODUL_PLANFELDER, MODUL_ZUSATZFELDER } from "../server/lib/planer-modulfelder.mjs";
import { readFileSync, readdirSync } from "node:fs";
import { FADEN_FELDER } from "../server/lib/planer-auftrag.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { kleinerBetrieb } from "./hilfen/rechenpool-betrieb.mjs";
import { branchenbestand } from "./hilfen/branchenbetrieb.mjs";

const TESTFADEN = new URL("./hilfen/rechenpool-testworker.mjs", import.meta.url);
const ARTEN = { test: ["verhalten", "ms", "wert", "mb", "kb"] };
const YM = "2026-12", HEUTE = "2026-11-30";
const besitz = { raum: "r-w99", mandantId: "m1", wer: "p:1" };
const SCHALTER = "CENTRIC_BERICHTIGUNG_NACHTRAG";
/** Basis vor W99 (ohne Modulfelder), festgehalten am Stand W98: ohne Modulfelder muss sie exakt gleich bleiben. */
const BASIS_VORHER = Object.freeze({
  klein: "sha256:7d3eaec2e7b2dbb3f1b0fc3337ecda7927bc92ca6664063ad8e9616cbeb288b0",
  einfach: "sha256:0b12ec67506b216558cedc6cf9a86e6af90d00c7a54dd1fc1902e0138f2f530c",
  anker: "2026-11-30",
});

let pools = [];
const jetzt = 1000000;
function neuerPool() {
  const p = rechenpoolErzeugen({ workerDatei: TESTFADEN, arten: ARTEN, uhr: () => jetzt, grenzen: { laufzeitMs: 120000 }, umgebung: () => ({}) });
  pools.push(p);
  return p;
}
afterEach(async () => { for (const p of pools) await p.schliessen(); pools = []; delete process.env[SCHALTER]; });

const grund = (mehr = {}) => ({ abweichungen: { "x|2026-12-02": "w1" }, ...mehr });
const einreihen = (p, bestand) => p.einreihen({ art: "test", besitz, bestand, ym: YM, heute: HEUTE, optionen: { verhalten: V.echo, wert: 1 } });

describe("P1 — geänderte Modulfelder: andere Basis, kein Wiederverwenden (rot vorher)", () => {
  it("postenPlan geändert: der Pool rechnet neu statt das alte Ergebnis wiederzuverwenden", async () => {
    const p = neuerPool();
    const r1 = einreihen(p, grund({ postenPlan: { "a1|2026-12-03": "po1" } }));
    expect(r1).toMatchObject({ ok: true, wiederverwendet: null });
    expect((await p.warten(r1.auftragId, besitz)).zustand).toBe("fertig");
    const r2 = einreihen(p, grund({ postenPlan: { "a1|2026-12-03": "po2" } }));
    expect(r2.basis).not.toBe(r1.basis);
    expect(r2).toMatchObject({ ok: true, wiederverwendet: null });
    expect(r2.auftragId).not.toBe(r1.auftragId);
  });
  it("bereichsPlan, objekte und funktionsbereiche ebenso", () => {
    const b = (mehr) => vorschlagBasis(grund(mehr), YM);
    expect(b({ bereichsPlan: { "a1|2026-12-03": "b1" } })).not.toBe(b({ bereichsPlan: { "a1|2026-12-03": "b2" } }));
    expect(b({ objekte: [{ id: "ob1", posten: [{ id: "po1", soll: { F: 1 } }] }] }))
      .not.toBe(b({ objekte: [{ id: "ob1", posten: [{ id: "po1", soll: { F: 2 } }] }] }));
    expect(b({ funktionsbereiche: [{ id: "f1", soll: { F: 1 } }] })).not.toBe(b({ funktionsbereiche: [{ id: "f1", soll: { F: 2 } }] }));
  });
});

describe("P2 — ohne Änderung an den Modulfeldern stabil", () => {
  it("gleiche Modulfelder: dieselbe Basis, das fertige Ergebnis wird wiederverwendet", async () => {
    const p = neuerPool();
    const r1 = einreihen(p, grund({ postenPlan: { "a1|2026-12-03": "po1" } }));
    expect((await p.warten(r1.auftragId, besitz)).zustand).toBe("fertig");
    const r2 = einreihen(p, grund({ postenPlan: { "a1|2026-12-03": "po1" } }));
    expect(r2).toEqual({ ok: true, auftragId: r1.auftragId, basis: r1.basis, wiederverwendet: "fertig" });
  });
  it("ohne Modulfelder (auch leer): exakt die Basis von vorher", () => {
    /* Der Anker des Leerbetriebs ist der Montag der laufenden Woche; der Hash wurde am Stand W98/W224 mit Anker 2026-11-30
       und der damaligen Standard-Einheitsfarbe #017070 (vor CR-12 #1D4ED8 in server/lib/leerbetrieb.mjs) festgehalten. */
    const b = kleinerBetrieb(12);
    const kleinVorCR12 = { ...b, anker: BASIS_VORHER.anker, einheiten: b.einheiten.map((e, i) => (i === 0 ? { ...e, farbe: "#017070" } : e)) };
    expect(vorschlagBasis(kleinVorCR12, YM)).toBe(BASIS_VORHER.klein);
    expect(vorschlagBasis(grund(), YM)).toBe(BASIS_VORHER.einfach);
    expect(vorschlagBasis(grund({ postenPlan: {}, bereichsPlan: {}, objekte: [], funktionsbereiche: [] }), YM)).toBe(BASIS_VORHER.einfach);
  });
});

describe("P3 — Einträge außerhalb des Fensters", () => {
  it("postenPlan/bereichsPlan weit vor oder nach dem Monat ändern die Basis nicht", () => {
    const b = (k, v) => vorschlagBasis(grund({ postenPlan: { "a1|2026-12-03": "po1", [k]: v } }), YM);
    expect(b("a1|2025-03-01", "po1")).toBe(b("a1|2025-03-01", "po2"));
    expect(b("a1|2027-06-01", "po1")).toBe(b("a1|2027-06-01", "po2"));
    expect(b("a1|2026-12-20", "po1")).not.toBe(b("a1|2026-12-20", "po2"));
  });
});

describe("P4 — mit Schalter zählt der berichtigte Wert", () => {
  it("wirkender Nachtrag ändert die Basis des Rechenstands; überholter nicht", async () => {
    const MB = await import("../server/lib/modul-berichtigung.mjs");
    const A = await import("../server/lib/planer-aktion.mjs");
    const EIN = "2026-10-01T08:00:00.000Z";
    const K = "a1|2026-12-07";
    const bestand = (an) => {
      const g = branchenbestand({ pakete: ["sicherheit"], branchenmodule: { posten: { an, eingeschaltetAm: EIN, geaendertAm: EIN, geaendertVon: "l1" } } });
      const m = g.mandanten[0];
      m.objekte = [{ id: "ob1", name: "Werk", posten: [{ id: "po1", name: "Tor", soll: { F: 1 } }, { id: "po3", name: "Rampe", soll: { F: 1 } }] }];
      m.postenPlan = { [K]: "po1" };
      return m;
    };
    const n = MB.berichtigungAnwenden(bestand(false), { modul: "posten", feld: "postenPlan", schluessel: K, wert: "po3", grund: "art16",
      aktenzeichen: "DS-2027-7" }, { id: "mb-1", jetzt: "2026-11-30T09:00:00.000Z", von: "l1" }).mandant.modulBerichtigungen;
    const roh = { ...bestand(true), modulBerichtigungen: n };
    const ohne = vorschlagBasis(A.planerRechenstand(roh).m, YM);
    expect(ohne).toBe(vorschlagBasis(roh, YM));
    process.env[SCHALTER] = "true";
    const mit = vorschlagBasis(A.planerRechenstand(roh).m, YM);
    expect(mit).not.toBe(ohne);
    expect(mit).toBe(vorschlagBasis({ ...roh, postenPlan: { [K]: "po3" } }, YM));
    const ueberholt = { ...roh, postenPlan: { [K]: "po2" } };
    expect(vorschlagBasis(A.planerRechenstand(ueberholt).m, YM)).toBe(vorschlagBasis(ueberholt, YM));
  });
});

describe("P5 — Drift der Modulfelder, FADEN_FELDER unverändert", () => {
  it("MODUL_PLANFELDER ∪ MODUL_ZUSATZFELDER = Datenfelder der Branchenmodule ∩ FADEN_FELDER (keine Basis-/Projektions-Drift)", () => {
    const daten = new Set(BRANCHENMODULE.flatMap((x) => x.datenfelder || []));
    /* `rotationen` (Datenfeld des Moduls Rotation) geht seit dem Bedarf je Einheit im Planer an den Faden, aber NICHT über MODUL_PLANFELDER in die
       Basis: Der Faden bekommt die Einträge ohne Vermerk (rotationenFuerPlaner); als rohes Modulfeld gehasht wiche die Basis der Projektion von der
       des vollen Betriebs ab. Die Basis nimmt sie deshalb in derselben Form selbst auf (vorschlagBasis, Teil `zuordnung`;
       pruefungen/intelligence-planer-einheit.test.js Abschnitt 8). */
    const EIGENE_FORM = ["rotationen"];
    const ALLE_BASIS = [...MODUL_PLANFELDER, ...MODUL_ZUSATZFELDER];
    /* `betriebsmittel` und `kompetenzen` stehen in MODUL_ZUSATZFELDER + FADEN_FELDER, sind aber nicht in BRANCHENMODULE[].datenfelder gelistet. */
    expect(ALLE_BASIS.filter((f) => daten.has(f)).sort()).toEqual(FADEN_FELDER.filter((f) => daten.has(f) && !EIGENE_FORM.includes(f)).sort());
    /* Invariante gegen PR-#959-Regression: jedes in modulPlananteil() gehashte Feld muss an den Faden gehen, sonst bricht r.basis !== e.basis (HTTP 500). */
    expect(MODUL_ZUSATZFELDER.filter((f) => !FADEN_FELDER.includes(f))).toEqual([]);
    expect(EIGENE_FORM.filter((f) => !FADEN_FELDER.includes(f) || !daten.has(f))).toEqual([]);
    /* 34 seit den Tageswünschen der Beschäftigten im Planer: `wuensche` (kein Modulfeld; Positivliste je Eintrag, pruefungen/intelligence-planer-tageswunsch.test.js Abschnitt 6).
       36 seit dem Bedarf je Einheit im Planer: `einsatzbereiche` (kein Modulfeld) und `rotationen` (oben).
       48 seit PR #959: die 12 bisher fehlenden Felder aus MODUL_ZUSATZFELDER (pflegeNiveaus, bereitschaftStufen, bereitschaft, funktionsPlan,
       touren, tourenPlan, lagerbereiche, wellenPlan, reviere, revierPlan, wechselgruppen, wechselPlan). */
    expect(FADEN_FELDER).toHaveLength(48);
    expect(FADEN_FELDER.filter((f) => f === "wuensche")).toHaveLength(1);
  });  /* W106: Der Rechenkern nennt die Modulfelder nicht (Pin modul-posten-wechsel Teil B); er holt nur den Hash-Anteil aus dem Randmodul. */
  it("W106 kein Modulfeldname im Rechenkern; die Basis holt den Anteil aus planer-modulfelder.mjs", () => {
    const dir = new URL("../server/lib/engine/", import.meta.url);
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".mjs")))
      expect(readFileSync(new URL(f, dir), "utf8"), f).not.toMatch(/postenPlan|bereichsPlan|MODUL_PLANFELDER/);
    expect(readFileSync(new URL("planer-uebernahme.mjs", dir), "utf8")).toMatch(/modulPlananteil\(m, imFenster\)/);
  });
});
