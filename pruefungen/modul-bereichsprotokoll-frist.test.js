/* ==========================================================================
   WP-19.4 E7, Review W10 L-3 — kein stilles Löschen des Bereichsprotokolls über die Aufbewahrungsfrist

   Betreiberentscheidung 2026-11-26 (A1–A12): Einträge des Änderungsprotokolls der Schichtverantwortung (bereich-zuordnung)
   verlassen das Live-Protokoll nur über Export und Archivierung durch die Leitung — und die ist gesperrt, solange
   ARCHIV_ENTFERNEN_FREIGEGEBEN nicht true ist (E8/E10/E11 offen). Archiv- und Lückenvermerke sind nach A4 dauerhaft und durch
   keinen Rollenweg löschbar — auch nicht über die Frist, auch nicht nach einer Freigabe (Umsetzung von A4, keine neue Entscheidung).
   Die gemeinsame Fälligkeit (modulprotokollFaellig) speist Datenschutz-/Löschlauf (aufbewahrung.mjs vorschau/raeumen) und die
   Verdrängung an der gemeinsamen Grenze (branchenmoduleZusammen, anheften.mjs, planer-aktion.mjs, vorgaben.mjs).
     F1  Regel „geprüft“ injiziert, alle Einträge älter als 24 Monate: Bereichsprotokoll-Einträge bleiben, andere werden fällig.
     F1b Dasselbe über branchenmoduleZusammen an der gemeinsamen Grenze mit protokollRegel „geprüft“ (Verdrängung, W10).
     F2  Datenschutz-/Löschlauf (raeumen/vorschau) ebenso.
     F3  Gegenprobe Freigabe = true: bereich-zuordnung wird fristfällig, Archiv- und Lückenvermerk bleiben (A4).
     F4  Alle Verdrängungsstellen nehmen die Fälligkeit aus modulprotokollFaellig (keine eigene Fristrechnung daneben).
     F5/F6 Zähler bereichsprotokollGesperrt (nur die Zahl) und Satz im Löschlauf-Bericht.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { modulprotokollFaellig, MODULPROTOKOLL_FRIST, BEREICH_PROTOKOLL_ART, BEREICH_ARCHIV_ART, BEREICH_LUECKE_ART,
  ARCHIV_ENTFERNEN_FREIGEGEBEN, MODULPROTOKOLL_GRENZE, BRANCHENMODULE, branchenmoduleZusammen } from "../server/lib/branchenmodule.mjs";
import { vorschau, raeumen, berichtstext } from "../server/lib/aufbewahrung.mjs";

const HEUTE = "2026-12-03";
const GEPRUEFT = Object.freeze({ ...MODULPROTOKOLL_FRIST, pruefstatus: "geprueft", geprueftAm: "2026-11-01T00:00:00.000Z", geprueftVon: "fach",
  gueltigAb: "2026-01-01" });
const ALT = "2024-01-10T08:00:00.000Z";   // mehr als 24 Monate vor HEUTE
const BEREICH = Object.freeze([
  { art: BEREICH_PROTOKOLL_ART, modul: "bereichsplan", am: ALT, von: "s1", einheit: "e1", anzahl: 1,
    zuordnungen: [{ person: "a1", tag: "2024-01-10", vorher: null, nachher: "b1" }] },
  { art: BEREICH_PROTOKOLL_ART, modul: "bereichsplan", am: "2024-01-10T09:00:00.000Z", von: "s1", einheit: "e1", anzahl: 1,
    zuordnungen: [{ person: "a1", tag: "2024-01-11", vorher: "b1", nachher: null }] },
  { art: BEREICH_LUECKE_ART, modul: "bereichsplan", am: "2024-01-11T08:00:00.000Z", rolle: "leitung", von: "l1", anzahl: 1 },
  { art: BEREICH_ARCHIV_ART, modul: "bereichsplan", am: "2024-01-12T08:00:00.000Z", von: "l1", anzahl: 1, bytes: 10,
    pruefsumme: "0".repeat(64), erster: ALT, letzter: ALT },
]);
/* Andere Einträge: ein alter Parameter (durch einen späteren desselben Moduls nicht mehr zustandsbegründend) und ein Anheft-Vermerk. */
const ANDERE_ALT = Object.freeze([
  { art: "parameter", modul: "bereichsplan", am: "2024-01-05T08:00:00.000Z", von: "l1" },
  { art: "anheften-gesetzt", modul: "planer", am: "2024-01-06T08:00:00.000Z", von: "p1" },
]);
const TRAGEND = Object.freeze([
  { art: "eingeschaltet", modul: "bereichsplan", am: "2024-01-01T08:00:00.000Z", von: "l1" },
  { art: "parameter", modul: "bereichsplan", am: "2026-11-20T08:00:00.000Z", von: "l1" },
]);
const kopie = (x) => JSON.parse(JSON.stringify(x));
const betrieb = () => ({ id: "m1", aufbewahrung: {}, personen: [],
  einstellungen: { modulprotokoll: kopie([TRAGEND[0], ...ANDERE_ALT, ...BEREICH, TRAGEND[1]]) } });
const ZUORDNUNGEN = BEREICH.filter((x) => x.art === BEREICH_PROTOKOLL_ART).length;
const VERMERKE = BEREICH.filter((x) => x.art !== BEREICH_PROTOKOLL_ART);
const bereichsEintraege = (liste) => liste.filter((x) => [BEREICH_PROTOKOLL_ART, BEREICH_ARCHIV_ART, BEREICH_LUECKE_ART].includes(x.art));

describe("Bereichsprotokoll und Aufbewahrungsfrist (W10 L-3)", () => {
  it("Voraussetzung: das Entfernen ist ausgeliefert nicht freigegeben", () => {
    expect(ARCHIV_ENTFERNEN_FREIGEGEBEN).toBe(false);
  });

  it("F1: geprüfte Regel, alles älter als 24 Monate → Bereichsprotokoll-Einträge bleiben, andere werden fällig", () => {
    const m = betrieb();
    const r = modulprotokollFaellig(m, HEUTE, { regel: GEPRUEFT });
    expect(r.faellig).toBe(ANDERE_ALT.length);
    expect(bereichsEintraege(r.rest)).toEqual(kopie(BEREICH));
    expect(r.rest.some((x) => x.art === "anheften-gesetzt")).toBe(false);
    expect(r.rest).toEqual(kopie([TRAGEND[0], ...BEREICH, TRAGEND[1]]));
  });

  it("F1b: Verdrängung an der gemeinsamen Grenze (branchenmoduleZusammen, protokollRegel „geprüft“) — Bereichsprotokoll bleibt", () => {
    const TM = Object.freeze({ id: "testmodul", merkmal: "testmodul", name: "Testmodul", pakete: ["sicherheit"], status: "vorlaeufig",
      abhaengigVon: [], mitbestimmung: false, datenfelder: [], personenfelder: [], sachfelder: [], regelIds: [], parameter: {},
      abnahme: { datum: "2026-12-01", nachweis: "docs/acc45/wp19-13-nachweis.md" } });
    const EIN = "2026-10-01T08:00:00.000Z";
    const voll = Array.from({ length: MODULPROTOKOLL_GRENZE }, (_, i) => ({ art: "parameter", modul: "testmodul", am: "2020-01-01T00:00:00.000Z", von: "l1", n: i }));
    const alt = { id: "m1", pakete: ["sicherheit"], einstellungen: {
      branchenmodule: { testmodul: { an: false, eingeschaltetAm: EIN, geaendertAm: EIN, geaendertVon: "l1" } },
      modulprotokoll: [...kopie(BEREICH), ...voll] } };
    const neu = { ...kopie(alt), einstellungen: { ...kopie(alt.einstellungen), branchenmodule: { testmodul: { an: true } } } };
    const r = branchenmoduleZusammen(alt, neu, { person: "l1" }, true, [...BRANCHENMODULE, TM], { protokollRegel: GEPRUEFT });
    expect(r.grund).toBeUndefined();
    const liste = r.mandant.einstellungen.modulprotokoll;
    expect(liste.filter((x) => x.art === "parameter").length).toBeLessThan(MODULPROTOKOLL_GRENZE);   // Verdrängung hat gewirkt
    expect(bereichsEintraege(liste)).toEqual(kopie(BEREICH));
  });

  it("F2: Datenschutz-/Löschlauf mit geprüfter Regel entfernt die anderen, das Bereichsprotokoll bleibt vollständig", () => {
    const regeln = { modulprotokoll: GEPRUEFT };
    expect(vorschau(betrieb(), HEUTE, { regeln }).modulprotokoll).toBe(ANDERE_ALT.length);
    const r = raeumen(betrieb(), HEUTE, { regeln });
    const liste = r.mandant.einstellungen.modulprotokoll;
    expect(bereichsEintraege(liste)).toEqual(kopie(BEREICH));
    expect(liste.filter((x) => x.art === "anheften-gesetzt")).toEqual([]);
  });

  it("F3: Gegenprobe Freigabe = true — bereich-zuordnung wird fristfällig, Archiv- und Lückenvermerk bleiben dauerhaft (A4)", () => {
    const r = modulprotokollFaellig(betrieb(), HEUTE, { regel: GEPRUEFT, archivEntfernen: true });
    expect(r.faellig).toBe(ANDERE_ALT.length + ZUORDNUNGEN);
    expect(bereichsEintraege(r.rest)).toEqual(kopie(VERMERKE));
    const l = raeumen(betrieb(), HEUTE, { regeln: { modulprotokoll: GEPRUEFT } }).mandant.einstellungen.modulprotokoll;
    expect(bereichsEintraege(l)).toEqual(kopie(BEREICH));   // ausgeliefert (gesperrt): alles bleibt
  });

  it("F5: Zähler — fristüberschrittene, wegen der Archivsperre gehaltene Zuordnungseinträge werden gezählt (Vermerke nicht: dauerhaft) (nur die Zahl), auch bei vorläufiger Regel", () => {
    expect(modulprotokollFaellig(betrieb(), HEUTE, { regel: GEPRUEFT }).bereichsprotokollGesperrt).toBe(ZUORDNUNGEN);
    expect(modulprotokollFaellig(betrieb(), HEUTE).bereichsprotokollGesperrt).toBe(ZUORDNUNGEN);
    expect(modulprotokollFaellig(betrieb(), HEUTE, { regel: GEPRUEFT, archivEntfernen: true }).bereichsprotokollGesperrt).toBe(0);
    /* Junge Einträge (innerhalb der Frist) zählen nicht. */
    const jung = { einstellungen: { modulprotokoll: [{ ...BEREICH[0], am: "2026-11-30T08:00:00.000Z" }] } };
    expect(modulprotokollFaellig(jung, HEUTE, { regel: GEPRUEFT }).bereichsprotokollGesperrt).toBe(0);
  });

  it("F6: Löschlauf-Bericht nennt die Zahl, ohne Personendaten", () => {
    const v = vorschau(betrieb(), HEUTE, { regeln: { modulprotokoll: GEPRUEFT } });
    expect(v.bereichsprotokollGesperrt).toBe(ZUORDNUNGEN);
    const t = berichtstext(v);
    expect(t).toMatch(/2 Einträge des Bereichsprotokolls bleiben bis zur Freigabe des Archivwegs erhalten/);
    expect(t).not.toMatch(/s1|l1|a1|b1|e1|2024-01/);
    /* Auch wenn sonst nichts fällig ist, steht der Satz im Bericht. */
    const nur = { id: "m1", aufbewahrung: {}, personen: [], einstellungen: { modulprotokoll: kopie([BEREICH[0]]) } };
    const v1 = vorschau(nur, HEUTE, { regeln: { modulprotokoll: GEPRUEFT } });
    expect(v1.gesamt).toBe(0);
    expect(berichtstext(v1)).toMatch(/1 Eintrag des Bereichsprotokolls bleibt bis zur Freigabe des Archivwegs erhalten/);
    /* Ohne gehaltene Einträge kein Satz. */
    expect(berichtstext(vorschau({ id: "m1", aufbewahrung: {}, personen: [] }, HEUTE))).not.toMatch(/Bereichsprotokoll/);
  });

  it("F4: jede Verdrängungs- und Löschstelle nimmt die Fälligkeit aus modulprotokollFaellig", () => {
    for (const datei of ["server/lib/anheften.mjs", "server/lib/planer-aktion.mjs", "server/lib/vorgaben.mjs", "server/lib/aufbewahrung.mjs"]) {
      const t = readFileSync(datei, "utf8");
      expect(t, datei).toMatch(/modulprotokollFaellig\(/);
      /* Keine eigene Fristrechnung am Modulprotokoll vorbei (z. B. ein Filter nach Datum auf modulprotokoll). */
      expect(t, datei).not.toMatch(/modulprotokoll\s*\.filter\([^)]*\bam\b/);
    }
    expect(readFileSync("server/lib/branchenmodule.mjs", "utf8")).toMatch(/bisher = modulprotokollFaellig\(altM, jetzt\.slice\(0, 10\), \{ regel: protokollRegel \}\)\.rest/);
  });
});
