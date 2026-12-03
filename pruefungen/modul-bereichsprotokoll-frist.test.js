/* ==========================================================================
   WP-19.4 E7, Review W10 L-3 — kein stilles Löschen des Bereichsprotokolls über die Aufbewahrungsfrist

   Betreiberentscheidung 2026-11-26 (A1–A12): Einträge des Änderungsprotokolls der Schichtverantwortung (bereich-zuordnung) und
   ihre Archiv-/Lückenvermerke verlassen das Live-Protokoll nur über Export und Archivierung durch die Leitung — und auch die ist
   gesperrt, solange ARCHIV_ENTFERNEN_FREIGEGEBEN nicht true ist (E8/E10/E11 offen). Die gemeinsame Fälligkeit des Modulprotokolls
   (modulprotokollFaellig) speist Datenschutz-/Löschlauf (aufbewahrung.mjs vorschau/raeumen) und die Verdrängung an der gemeinsamen
   Grenze (branchenmoduleZusammen, anheften.mjs, planer-aktion.mjs, vorgaben.mjs). Sobald FN-32 die Frist auf „geprüft“ setzt,
   hätte sie diese Einträge ohne Export entfernt.
     F1  Regel „geprüft“ injiziert, alle Einträge älter als 24 Monate: Bereichsprotokoll-Einträge bleiben, andere werden fällig.
     F2  Datenschutz-/Löschlauf (raeumen/vorschau) ebenso.
     F3  Gegenprobe: mit ausdrücklich injizierter Freigabe des Entfernens wären sie fällig (die Ausnahme hängt an der Sperre).
     F4  Alle Verdrängungsstellen nehmen die Fälligkeit aus modulprotokollFaellig (keine eigene Fristrechnung daneben).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { modulprotokollFaellig, MODULPROTOKOLL_FRIST, BEREICH_PROTOKOLL_ART, BEREICH_ARCHIV_ART, BEREICH_LUECKE_ART,
  ARCHIV_ENTFERNEN_FREIGEGEBEN } from "../server/lib/branchenmodule.mjs";
import { vorschau, raeumen } from "../server/lib/aufbewahrung.mjs";

const HEUTE = "2026-12-03";
const GEPRUEFT = Object.freeze({ ...MODULPROTOKOLL_FRIST, pruefstatus: "geprueft", geprueftAm: "2026-11-01T00:00:00.000Z", geprueftVon: "fach",
  gueltigAb: "2026-01-01" });
const ALT = "2024-01-10T08:00:00.000Z";   // mehr als 24 Monate vor HEUTE
const BEREICH = Object.freeze([
  { art: BEREICH_PROTOKOLL_ART, modul: "bereichsplan", am: ALT, von: "s1", einheit: "e1", anzahl: 1,
    zuordnungen: [{ person: "a1", tag: "2024-01-10", vorher: null, nachher: "b1" }] },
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

  it("F1: Verdrängungsweg ohne Regelangabe (anheften/planer-aktion/vorgaben) — heute vorläufig, nichts entfernt", () => {
    const r = modulprotokollFaellig({ einstellungen: { modulprotokoll: kopie([...ANDERE_ALT, ...BEREICH]) } }, HEUTE);
    expect(r.faellig).toBe(0);
    expect(bereichsEintraege(r.rest)).toEqual(kopie(BEREICH));
  });

  it("F2: Datenschutz-/Löschlauf mit geprüfter Regel entfernt die anderen, das Bereichsprotokoll bleibt vollständig", () => {
    const regeln = { modulprotokoll: GEPRUEFT };
    expect(vorschau(betrieb(), HEUTE, { regeln }).modulprotokoll).toBe(ANDERE_ALT.length);
    const r = raeumen(betrieb(), HEUTE, { regeln });
    const liste = r.mandant.einstellungen.modulprotokoll;
    expect(bereichsEintraege(liste)).toEqual(kopie(BEREICH));
    expect(liste.filter((x) => x.art === "anheften-gesetzt")).toEqual([]);
  });

  it("F3: Gegenprobe — mit ausdrücklich injizierter Freigabe des Entfernens wären sie nach der Frist fällig", () => {
    const r = modulprotokollFaellig(betrieb(), HEUTE, { regel: GEPRUEFT, archivEntfernen: true });
    expect(r.faellig).toBe(ANDERE_ALT.length + BEREICH.length);
    expect(bereichsEintraege(r.rest)).toEqual([]);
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
