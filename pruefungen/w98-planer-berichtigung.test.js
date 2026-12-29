/* ==========================================================================
   W98 (Betreiberauftrag Nr. 15, Prüfung docs/acc45/PLANER-BERICHTIGUNG-PRUEFUNG.md): Planer, Verbessern und Übernahme rechnen mit
   wirkenden Nachträgen nach Art. 16 (CENTRIC_BERICHTIGUNG_NACHTRAG) für `postenPlan` und `bereichsPlan` — am Rand
   (planerRechenstand, server/lib/planer-aktion.mjs), geschrieben wird weiter nur auf den Rohstand; FADEN_FELDER unverändert.

     T1  Ohne Schalter: derselbe Stand (dasselbe Objekt), dieselbe Basis, dieselbe Projektion — exakt wie vorher.
     T2  Die Projektion für den Faden trägt nie modulBerichtigungen, Aktenzeichen, Grund oder Prüfwert; FADEN_FELDER unverändert.
     T3  Überholter oder nicht prüfbarer Nachtrag wirkt nicht.
     T4  Nachtrag zu einem ausgeschalteten Modul: identische Befunde in der Kandidatenprüfung jeder Person.
     T5  Übernahme schreibt auf den Rohstand: der Rechenstand verändert den Rohstand nicht; die Schreibwege patchen `m`/`ev.roh`.
     T6  Ein per PUT untergeschobener Nachtrag wirkt auch im Planer nicht.
     T7  Ein Nachtrag nach dem Vorschlag macht ihn „veraltet“ (Kennung der Nachträge an Vorschlag und Liste gebunden).
     T8  Nachträge eines fremden Betriebs bzw. zu einem Datensatz, den der Betrieb nicht hat, wirken nie.
     T9  Fälle 2a/2b (rot vorher): mit Regelwert „achtung“ wird die Person nach dem berichtigten Wert eingesetzt bzw. nicht eingesetzt.
   Nur synthetische Daten (Testhilfe branchenbetrieb, Posten po1…po3).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { readFile } from "node:fs/promises";
import { branchenbestand, SITZUNGEN } from "./hilfen/branchenbetrieb.mjs";

const SCHALTER = "CENTRIC_BERICHTIGUNG_NACHTRAG";
const EIN = "2026-10-01T08:00:00.000Z";
const AUS = { an: false, eingeschaltetAm: EIN, geaendertAm: EIN, geaendertVon: "l1" };
const AN = { an: true, eingeschaltetAm: EIN, geaendertAm: EIN, geaendertVon: "l1" };
const TAG = "2027-04-07";
const K1 = `a1|${TAG}`;
const YM = "2027-04";
const kopie = (x) => JSON.parse(JSON.stringify(x));
const FADEN_FELDER_W97 = ["id", "branche", "bundesland", "anker", "zyklus", "personen", "abwesenheiten", "abweichungen", "angeheftet",
  "monatsabschluss", "istEingefroren", "aufgaben", "bereichsPlan", "betriebsmittel", "dienstarten", "einheiten", "einspruenge", "einstellungen",
  "erfassung", "freigaben", "funktionsbereiche", "kompetenzen", "objekte", "pakete",
  "postenPlan", "qualifikationen", "sichtEntwuerfe", "sichtIstDaten", "standorte", "unterschreitungen", "vorgaben", "zuschlaege", "belegung"];
const REGELWERT = { stufe: "achtung", pruefstatus: "geprueft", quelle: "Q", fundstelle: "§ 1", version: "2026", gueltigAb: "2026-01-01",
  geprueftAm: "2026-11-01T00:00:00.000Z", geprueftVon: "fach" };

let A, MB, AUF, PU, E, R;
beforeAll(async () => {
  A = await import("../server/lib/planer-aktion.mjs");
  MB = await import("../server/lib/modul-berichtigung.mjs");
  AUF = await import("../server/lib/planer-auftrag.mjs");
  PU = await import("../server/lib/engine/planer-uebernahme.mjs");
  E = await import("../server/lib/engine/einsatz.mjs");
  R = await import("../server/lib/rechte.mjs");
}, 120000);
afterEach(() => { delete process.env[SCHALTER]; });
const an = () => { process.env[SCHALTER] = "true"; };

/** Posten Tor (po1, Soll 2), Halle (po2, Soll 1), Rampe (po3, Soll 1); a1 roh auf `roh`, s1 auf Halle. */
function bestand(schalter = AUS, roh = "po1", { regelwert = false } = {}) {
  const g = branchenbestand({ pakete: ["sicherheit"], branchenmodule: { posten: { ...schalter } } });
  const m = g.mandanten[0];
  m.objekte = [
    { id: "ob1", name: "Werk", posten: [{ id: "po1", name: "Tor", soll: { F: 2 } }, { id: "po2", name: "Halle", soll: { F: 1 } }] },
    { id: "ob2", name: "Lager", posten: [{ id: "po3", name: "Rampe", soll: { F: 1 } }] },
  ];
  m.postenPlan = { [K1]: roh, [`s1|${TAG}`]: "po2" };
  if (regelwert) m.einstellungen = { ...m.einstellungen, regelwerte: { "POSTEN-BESETZUNG-01": { ...REGELWERT } } };
  return g;
}
/** Nachtrag im ausgeschalteten Modul (nur dort zulässig), danach das Modul mit `schalter`. */
function mitNachtrag(schalter, roh, wert, o) {
  const n = MB.berichtigungAnwenden(bestand(AUS, roh, o).mandanten[0],
    { modul: "posten", feld: "postenPlan", schluessel: K1, wert, grund: "art16", aktenzeichen: "DS-2027-7" },
    { id: "mb-1", jetzt: "2027-04-10T09:00:00.000Z", von: "l1" });
  expect(n.mandant, JSON.stringify(n)).toBeTruthy();
  const g = bestand(schalter, roh, o);
  g.mandanten[0].modulBerichtigungen = n.mandant.modulBerichtigungen;
  return g;
}
const a1 = (m) => m.personen.find((p) => p.id === "a1");
const F = (m) => m.dienstarten.find((d) => d.id === "F");
const befunde = (m) => E.hindernisBefunde(m, a1(m), TAG, F(m)).map((b) => ({ regel: b.regel, stufe: b.stufe, text: b.text }));
const hart = (m) => E.hindernisBefunde(m, a1(m), TAG, F(m)).some((b) => E.stufeRang(b.stufe) >= 2);

describe("T1 — ohne Schalter exakt wie vorher", () => {
  it("derselbe Stand (Objekt), dieselbe Basis, dieselbe Projektion, keine Kennung", () => {
    const m = mitNachtrag(AN, "po1", "po3").mandanten[0];
    const vorher = kopie(m);
    const r = A.planerRechenstand(m);
    expect(r.m).toBe(m);
    expect(r.nachtraege).toBeNull();
    expect(PU.vorschlagBasis(r.m, YM)).toBe(PU.vorschlagBasis(m, YM));
    expect(JSON.stringify(AUF.projektionFuerFaden(r.m))).toBe(JSON.stringify(AUF.projektionFuerFaden(m)));
    expect(befunde(r.m)).toEqual(befunde(m));
    expect(m).toEqual(vorher);
  });
  it("auch mit Schalter ohne Nachträge: dasselbe Objekt", () => {
    an();
    const m = bestand(AN).mandanten[0];
    const r = A.planerRechenstand(m);
    expect(r.m).toBe(m);
    expect(r.nachtraege).toBeNull();
  });
});

describe("T2 — Projektion datensparsam, FADEN_FELDER unverändert", () => {
  it("berichtigter Wert im postenPlan, aber kein Nachtragsfeld, Aktenzeichen, Grund oder Prüfwert", () => {
    an();
    const m = mitNachtrag(AN, "po1", "po3").mandanten[0];
    const r = A.planerRechenstand(m);
    const p = AUF.projektionFuerFaden(r.m);
    expect(p.postenPlan[K1]).toBe("po3");
    const t = JSON.stringify(p);
    for (const x of ["modulBerichtigungen", "DS-2027-7", "art16", "originalPruef", "\"p1:"]) expect(t).not.toContain(x);
    /* Seit W97 erweitert um `wuensche` (Tageswünsche; Positivliste), `einsatzbereiche`/`rotationen` (Bedarf je Einheit) und
       die 12 in MODUL_ZUSATZFELDER gehashten Modulfelder (PR #959: Basis-Parität zwischen vollem Betrieb und Faden-Projektion). */
    expect([...AUF.FADEN_FELDER]).toEqual([...FADEN_FELDER_W97, "wuensche", "einsatzbereiche", "rotationen",
      "pflegeNiveaus", "bereitschaftStufen", "bereitschaft", "funktionsPlan",
      "touren", "tourenPlan", "lagerbereiche", "wellenPlan", "reviere", "revierPlan", "wechselgruppen", "wechselPlan"]);
    expect(typeof r.nachtraege).toBe("string");
    /* nur die Kennung (Hash) — kein Wert, keine Posten-ID im Klartext */
    expect(r.nachtraege).toMatch(/^sha256:[0-9a-f]{64}$/);
  });
});

describe("T3 — überholt oder nicht prüfbar: ohne Wirkung", () => {
  it("geänderter Datensatz und Nachtrag ohne Prüfwert", () => {
    an();
    const g = mitNachtrag(AN, "po1", "po3");
    const m = { ...g.mandanten[0], postenPlan: { ...g.mandanten[0].postenPlan, [K1]: "po2" } };
    const r = A.planerRechenstand(m);
    expect(r.m.postenPlan[K1]).toBe("po2");
    expect(r.nachtraege).toBeNull();
    const ohnePruef = g.mandanten[0].modulBerichtigungen.map(({ originalPruef: _o, ...b }) => b);
    const m2 = { ...g.mandanten[0], modulBerichtigungen: ohnePruef };
    expect(A.planerRechenstand(m2).m.postenPlan[K1]).toBe("po1");
  });
});

describe("T4 — Nachtrag zu einem ausgeschalteten Modul", () => {
  it("identische Befunde für jede Person (Kandidatenprüfung)", () => {
    an();
    const m = mitNachtrag(AUS, "po1", "po3", { regelwert: true }).mandanten[0];
    const r = A.planerRechenstand(m);
    expect(befunde(r.m)).toEqual(befunde(m));
    /* Kandidatenprüfung des Planers für jede Person: dieselben Befunde. */
    const alle = (x) => x.personen.map((p) => [p.id, E.hindernisBefunde(x, p, TAG, F(x)).map((b) => [b.regel, b.stufe, b.text])]);
    expect(alle(r.m)).toEqual(alle(m));
  });
});

describe("T5 — geschrieben wird auf den Rohstand", () => {
  it("der Rechenstand verändert den Rohstand nicht", () => {
    an();
    const m = mitNachtrag(AN, "po1", "po3").mandanten[0];
    const vorher = kopie(m);
    const r = A.planerRechenstand(m);
    expect(r.m).not.toBe(m);
    expect(m).toEqual(vorher);
    expect(r.m.modulBerichtigungen).toBe(m.modulBerichtigungen);
  });
  it("Übernahme (Vorschlag, Verbessern) patcht den Rohstand `m` bzw. `ev.roh`, nie den Rechenstand", async () => {
    for (const datei of ["../server/lib/planer-aktion.mjs", "../server/lib/planer-verbessern-aktion.mjs"]) {
      const q = await readFile(new URL(datei, import.meta.url), "utf8");
      expect(q, datei).toMatch(/patchAnwenden\(m, r\.patch\)/);
      expect(q, datei).toMatch(/patchInEntwurf\(ev\.roh,/);
      expect(q, datei).not.toMatch(/(patchAnwenden|patchInEntwurf)\(rechen\b/);
      expect(q, datei).toMatch(/planerRechenstand\(/);
    }
  });
});

describe("T6 — per PUT untergeschobener Nachtrag", () => {
  it("wird nicht gespeichert und wirkt im Planer nicht", () => {
    an();
    const g = bestand(AN, "po1");
    const s = kopie(R.bestandFuerAntwort(g, SITZUNGEN.LT));
    const fremd = MB.berichtigungAnwenden(bestand(AUS, "po1").mandanten[0],
      { modul: "posten", feld: "postenPlan", schluessel: K1, wert: "po3", grund: "art16", aktenzeichen: "DS-2027-9" },
      { id: "mb-x", jetzt: "2027-04-10T09:00:00.000Z", von: "l1" }).mandant.modulBerichtigungen;
    s.mandanten[0].modulBerichtigungen = fremd;
    const z = R.zusammenfuehren(g, s, SITZUNGEN.LT);
    const m = (z.mandanten || g.mandanten)[0];
    const r = A.planerRechenstand(m);
    expect(r.m.postenPlan[K1]).toBe("po1");
    expect(r.nachtraege).toBeNull();
  });
});

describe("T7 — Nachtrag nach dem Vorschlag: veraltet", () => {
  it("die Kennung der Nachträge ändert sich mit Nachtrag und Wert; Vorschlag und Liste sind an sie gebunden", async () => {
    an();
    const vor = A.planerRechenstand(bestand(AN, "po1").mandanten[0]);
    const nach = A.planerRechenstand(mitNachtrag(AN, "po1", "po3").mandanten[0]);
    const anders = A.planerRechenstand(mitNachtrag(AN, "po1", "po2").mandanten[0]);
    expect(vor.nachtraege).toBeNull();
    expect(nach.nachtraege).toMatch(/^sha256:/);
    expect(anders.nachtraege).not.toBe(nach.nachtraege);
    /* Seit W99 trägt auch die Basis den (berichtigten) postenPlan als Hash; gebunden wird zusätzlich an die Kennung. */
    expect(PU.vorschlagBasis(nach.m, YM)).not.toBe(PU.vorschlagBasis(vor.m, YM));
    for (const datei of ["../server/lib/planer-aktion.mjs", "../server/lib/planer-verbessern-aktion.mjs"]) {
      const q = await readFile(new URL(datei, import.meta.url), "utf8");
      expect((q.match(/\(v\.nachtraege \|\| null\) !== [a-zA-Z.]*nachtraege/g) || []).length, datei).toBeGreaterThanOrEqual(1);
      expect(q, datei).toMatch(/\.nachtraege !== v\.nachtraege|v\.nachtraege !== nachtraege|w\.nachtraege !== v\.nachtraege/);
    }
  });
});

describe("T8 — fremder Betrieb, fremder Datensatz", () => {
  it("ein Nachtrag zu einem Datensatz, den dieser Betrieb nicht hat, wirkt nie", () => {
    an();
    const fremd = mitNachtrag(AN, "po1", "po3").mandanten[0].modulBerichtigungen;
    const eigen = bestand(AN, "po1").mandanten[0];
    const { [K1]: _weg, ...ohneK1 } = eigen.postenPlan;
    const m = { ...eigen, id: "m2", postenPlan: ohneK1, modulBerichtigungen: fremd };
    const r = A.planerRechenstand(m);
    expect(r.m.postenPlan).toEqual(ohneK1);
    expect(r.nachtraege).toBeNull();
  });
});

describe("T9 — Fälle 2a/2b mit Regelwert „achtung“ (rot vorher)", () => {
  it("2a: roh nicht einsetzbar (Tor 1 von 2), berichtigt (Rampe 1 von 1) einsetzbar", () => {
    an();
    const m = mitNachtrag(AN, "po1", "po3", { regelwert: true }).mandanten[0];
    expect(hart(m), JSON.stringify(befunde(m))).toBe(true);
    expect(hart(A.planerRechenstand(m).m)).toBe(false);
  });
  it("2b: roh einsetzbar (Rampe), berichtigt (Tor 1 von 2) nicht einsetzbar", () => {
    an();
    const m = mitNachtrag(AN, "po3", "po1", { regelwert: true }).mandanten[0];
    expect(hart(m)).toBe(false);
    expect(hart(A.planerRechenstand(m).m)).toBe(true);
  });
});
