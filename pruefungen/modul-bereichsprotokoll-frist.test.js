/* ==========================================================================
   WP-19.4 E7 / Betreiberklarstellung E-2 (2026-12-03) — Bereichsprotokoll und Aufbewahrungsfrist

   Die Sperre der endgültigen Archiventfernung (ARCHIV_ENTFERNEN_FREIGEGEBEN, 423) gilt NUR für den manuellen Weg der Rollen
   (POST /api/bereichsprotokoll-archivieren). Gesetzlich erforderliche, kontrollierte Löschverfahren unterbindet sie nicht
   (Speicherbegrenzung, Art. 5 Abs. 1 lit. e DSGVO): Der Löschlauf nach der Aufbewahrungsregel entfernt fristfällige
   Einträge bereich-zuordnung (Person, Tag, Bereich) wie andere Modulprotokolleinträge — nur mit Regel „geprueft“ (Bedingung a)
   und mit der Zahl im Löschbericht. Die Verdrängung an der gemeinsamen Grenze ist keine gesetzliche Löschung: Zuordnungen haben
   eigene Grenzen und werden dort nie still verdrängt. Archiv- und Lückenvermerke (A4) werden nie fristfällig.
     F1  Löschlauf mit geprüfter Regel: Zuordnungen und andere fristfällige Einträge gehen, Vermerke bleiben; Bericht mit Zahl.
     F1a Regel vorläufig: nichts gelöscht, zurückgehalten (auch die Zuordnungen).
     F1b Verdrängung über branchenmoduleZusammen an der gemeinsamen Grenze (geprüfte Regel): Bereichsprotokoll bleibt vollständig.
     F2  modulprotokollFaellig: Vorgabe = Verdrängung (Zuordnungen bleiben), `zweck: "loeschlauf"` nur im Löschlauf.
     F3  Die Fälligkeit hängt nicht an ARCHIV_ENTFERNEN_FREIGEGEBEN (die Konstante sperrt nur den manuellen Weg).
     F4  Verdrängungsstellen nehmen die Fälligkeit aus modulprotokollFaellig, ohne `zweck: "loeschlauf"`; nur aufbewahrung.mjs mit.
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

describe("Bereichsprotokoll und Aufbewahrungsfrist (E-2-Klarstellung, W10 L-3)", () => {
  it("Voraussetzung: der manuelle Entfernungsweg ist ausgeliefert gesperrt", () => {
    expect(ARCHIV_ENTFERNEN_FREIGEGEBEN).toBe(false);
  });

  it("F1: Löschlauf mit geprüfter Regel — fristfällige Zuordnungen gehen wie andere Einträge, Vermerke bleiben, Bericht mit Zahl", () => {
    const regeln = { modulprotokoll: GEPRUEFT };
    const v = vorschau(betrieb(), HEUTE, { regeln });
    expect(v.modulprotokoll).toBe(ANDERE_ALT.length + ZUORDNUNGEN);
    expect(v.bereichsprotokoll).toBe(ZUORDNUNGEN);
    const r = raeumen(betrieb(), HEUTE, { regeln });
    const liste = r.mandant.einstellungen.modulprotokoll;
    expect(bereichsEintraege(liste)).toEqual(kopie(VERMERKE));
    expect(liste).toEqual(kopie([TRAGEND[0], ...VERMERKE, TRAGEND[1]]));
    expect(r.bericht.bereichsprotokoll).toBe(ZUORDNUNGEN);
    const t = berichtstext(r.bericht);
    expect(t).toMatch(/4 Einträge im Modulprotokoll entfernt \(davon 2 Einträge des Bereichsprotokolls\)/);
    expect(t).not.toMatch(/s1|l1|a1|b1|e1|2024-01|Freigabe des Archivwegs/);
  });

  it("F1a: Regel vorläufig (Vorgabe) — nichts gelöscht, auch die Zuordnungen nur zurückgehalten", () => {
    const v = vorschau(betrieb(), HEUTE);
    expect(v.modulprotokoll).toBe(0);
    expect(v.bereichsprotokoll).toBe(0);
    expect(v.modulprotokollZurueckgehalten).toBe(ANDERE_ALT.length + ZUORDNUNGEN);
    expect(raeumen(betrieb(), HEUTE).mandant.einstellungen.modulprotokoll).toEqual(betrieb().einstellungen.modulprotokoll);
    expect(berichtstext(v)).not.toMatch(/Bereichsprotokoll/);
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

  it("F2: modulprotokollFaellig — Vorgabe Verdrängung (Zuordnungen bleiben), Löschlauf nur ausdrücklich", () => {
    const verdr = modulprotokollFaellig(betrieb(), HEUTE, { regel: GEPRUEFT });
    expect(verdr.faellig).toBe(ANDERE_ALT.length);
    expect(bereichsEintraege(verdr.rest)).toEqual(kopie(BEREICH));
    const loesch = modulprotokollFaellig(betrieb(), HEUTE, { regel: GEPRUEFT, zweck: "loeschlauf" });
    expect(loesch.faellig).toBe(ANDERE_ALT.length + ZUORDNUNGEN);
    expect(loesch.bereichsprotokoll).toBe(ZUORDNUNGEN);
    expect(bereichsEintraege(loesch.rest)).toEqual(kopie(VERMERKE));
    /* Junge Zuordnungen (innerhalb der Frist) bleiben auch im Löschlauf. */
    const jung = { einstellungen: { modulprotokoll: [{ ...BEREICH[0], am: "2026-11-30T08:00:00.000Z" }] } };
    expect(modulprotokollFaellig(jung, HEUTE, { regel: GEPRUEFT, zweck: "loeschlauf" }).faellig).toBe(0);
  });

  it("F3: die Fälligkeit hängt nicht an ARCHIV_ENTFERNEN_FREIGEGEBEN", () => {
    expect(String(modulprotokollFaellig)).not.toMatch(/ARCHIV_ENTFERNEN_FREIGEGEBEN|archivEntfernen/);
    expect(readFileSync("server/lib/aufbewahrung.mjs", "utf8")).not.toMatch(/ARCHIV_ENTFERNEN_FREIGEGEBEN|bereichsprotokollGesperrt/);
  });

  it("F4: Verdrängungsstellen nehmen die Fälligkeit aus modulprotokollFaellig, nie als Löschlauf; aufbewahrung.mjs immer als Löschlauf", () => {
    for (const datei of ["server/lib/anheften.mjs", "server/lib/planer-aktion.mjs", "server/lib/vorgaben.mjs", "server/lib/aufbewahrung.mjs"]) {
      const t = readFileSync(datei, "utf8");
      expect(t, datei).toMatch(/modulprotokollFaellig\(/);
      /* Keine eigene Fristrechnung am Modulprotokoll vorbei (z. B. ein Filter nach Datum auf modulprotokoll). */
      expect(t, datei).not.toMatch(/modulprotokoll\s*\.filter\([^)]*\bam\b/);
    }
    for (const datei of ["server/lib/anheften.mjs", "server/lib/planer-aktion.mjs", "server/lib/vorgaben.mjs"])
      expect(readFileSync(datei, "utf8"), datei).not.toMatch(/loeschlauf/);
    expect(readFileSync("server/lib/branchenmodule.mjs", "utf8")).toMatch(/bisher = modulprotokollFaellig\(altM, jetzt\.slice\(0, 10\), \{ regel: protokollRegel \}\)\.rest/);
    const auf = readFileSync("server/lib/aufbewahrung.mjs", "utf8");
    const aufrufe = auf.match(/modulprotokollFaellig\([^)]*\)/g) || [];
    expect(aufrufe.length).toBe(2);
    for (const a of aufrufe) expect(a).toMatch(/zweck: "loeschlauf"/);
  });
});
