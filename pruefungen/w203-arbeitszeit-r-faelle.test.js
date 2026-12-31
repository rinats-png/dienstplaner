/* ==========================================================================
   W203 Teil 1: A-7 „R-1 bis R-10 an Fällen vorbereiten; keine unbelegten Ausnahmen aktivieren“
   (docs/acc45/ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md Z. 39; Fragen: docs/acc45/KONZEPT-ARBEITSZEIT-AUSNAHMEN.md 5.3).

   Je Frage ein reproduzierbarer Fall mit synthetischen Daten:
     - „heute“: was der geltende Code ergibt, mit Fundstelle — festgeschrieben, damit eine spätere Ausnahmeregel bewusst
       und sichtbar davon abweicht;
     - „offen“: die Rechtsfrage selbst als it.todo — hier steht KEIN Soll; die Antwort kommt aus der Rechtsprüfung
       (E-30) bzw. der Entscheidung E-A1 bis E-A5. Nichts hier aktiviert eine Ausnahme.
   Übersicht und Grenzen: docs/acc45/A7-R-FAELLE.md.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { ruhezeitLage, ruhezeitVerletzt, ruhezeitStunden, ruhezeitEinstellungFehler, bestandRuhezeitFehler, ruhezeitAusgenommen,
  rufmerkerOhneForm, ausgleichszeitraum, AUSGLEICH_WOCHEN, DURCHSCHNITT_TAG, HOECHST_TAG, tagesgrenzeVerletzt, RUHEZEIT_GESETZ }
  from "../server/lib/regelwerk.mjs";
import { ruheNachEinsatz, ruheFolge, EINSATZ_BEFUND } from "../server/lib/einsatz.mjs";
import { jugendfreizeitSetzen } from "../server/lib/jarbschg13.mjs";
import { schutzBefunde } from "../server/lib/schutzpruefung.mjs";
import { zuschlagsbasisFehler } from "../server/lib/zuschlagsbasis.mjs";

/* Synthetische Dienste (Montag 2026-12-07 ff.). */
const SPAET_20 = { id: "S", kurz: "S", start: "14:00", ende: "20:00" };   // endet 20 Uhr
const FRUEH = { id: "F", kurz: "F", start: "06:00", ende: "14:00" };
const SPAET = { id: "S2", kurz: "S", start: "14:00", ende: "22:00" };
const NACHT = { id: "N", kurz: "N", start: "22:00", ende: "06:00" };
const RUF = { id: "R", kurz: "R", start: "16:00", ende: "08:00", form: "ruf" };
const MO = "2026-12-07";
const betrieb = (einstellungen = {}, branche = "pflege") => ({ id: "m-r", branche, einstellungen });

describe("R-1 § 5 Abs. 2 ArbZG: Betriebsart (Krankenhaus, Pflege …) und Beleg", () => {
  it("heute: auch im Pflegebetrieb gilt 11 h; eine Einstellung unter 11 wird nicht wirksam (regelwerk.mjs ruhezeitLage)", () => {
    for (const branche of ["pflege", "klinik", "rettung", "sicherheit"]) {
      const m = betrieb({ ruhezeit: 10 }, branche);
      expect(ruhezeitLage(m.einstellungen.ruhezeit), branche).toMatchObject({ stunden: RUHEZEIT_GESETZ, angehoben: "unter" });
      expect(ruhezeitStunden(MO, SPAET_20, FRUEH)).toBe(10);
      expect(ruhezeitVerletzt(m.einstellungen, MO, SPAET_20, FRUEH), branche).toBe(true);
    }
  });
  it.todo("offen R-1: welche Betriebsarten fallen unter § 5 Abs. 2, und wie wird die Betriebsart belegt");
});

describe("R-2 bis R-4 Ausgleich einer verkürzten Ruhezeit", () => {
  it("heute: kein Ausgleichsmodell — jede Ruhe unter 11 h ist ein Verstoß, eine spätere lange Ruhe hebt ihn nicht auf", () => {
    const e = { ruhezeit: 11 };
    expect(ruhezeitVerletzt(e, MO, SPAET_20, FRUEH)).toBe(true);                // 10 h
    expect(ruhezeitStunden("2026-12-08", FRUEH, SPAET)).toBe(24);               // danach 24 h Ruhe
    expect(ruhezeitVerletzt(e, "2026-12-08", FRUEH, SPAET)).toBe(false);
    expect(ruhezeitVerletzt(e, MO, SPAET_20, FRUEH)).toBe(true);                // bleibt ein Verstoß
  });
  it.todo("offen R-2: wie wird eine Verkürzung ausgeglichen (welche Ruhezeit, auf welchen Mindestwert)");
  it.todo("offen R-3: Frist Kalendermonat oder vier Wochen — Wahlrecht und Festlegung je Betrieb");
  it.todo("offen R-4: deckt eine verlängerte Ruhezeit genau eine Verkürzung, unabhängig vom Umfang");
});

describe("R-5 § 7 Abs. 1 Nr. 3 ArbZG: tarifliche Abweichung der Ruhezeit", () => {
  it("heute: eine neu geschriebene Einstellung unter 11 h wird abgewiesen; ein Altwert unter 11 gilt als 11 (kein Tarifweg)", () => {
    for (const w of [9, 10, 10.5]) expect(ruhezeitEinstellungFehler(w), String(w)).toMatch(/11/);
    expect(ruhezeitEinstellungFehler(11)).toBe(null);
    const alt = { mandanten: [{ id: "m1", einstellungen: { ruhezeit: 12 } }] };
    expect(bestandRuhezeitFehler(alt, { mandanten: [{ id: "m1", einstellungen: { ruhezeit: 9 } }] })).not.toBe(null);
    expect(ruhezeitLage(9).stunden).toBe(11);
  });
  it.todo("offen R-5: Untergrenze, Voraussetzungen und Ausgleichszeitraum einer tariflichen Abweichung");
});

describe("R-6 Übernahme tariflicher Regelungen durch nicht tarifgebundene Arbeitgeber", () => {
  it("heute: die Zuschlagsbasis „tarif“ verlangt einen Beleg (zuschlagsbasis.mjs); das Merkmal der Tarifbindung (W206) ist ein Datenfeld ohne Wirkung (w206-tarifbindung.test.js)", () => {
    expect(zuschlagsbasisFehler({ nacht: { basis: "tarif" } })).toMatch(/Quelle/);
    expect(zuschlagsbasisFehler({ nacht: { basis: "tarif", quelle: "TV Probe", fundstelle: "§ 1", rechnet: "anwesenheit" } })).toBe(null);
  });
  it.todo("offen R-6: Übernahme nach § 7 Abs. 3 ArbZG durch Nicht-Tarifgebundene und ihr Nachweis (Merkmal tarifbindung, Sperre)");
});

describe("R-7 Inanspruchnahme aus Rufbereitschaft und Ruhezeit (§ 5 Abs. 3 ArbZG)", () => {
  it("heute: Rufbereitschaft (Dienstform „ruf“) zählt nicht zur Ruhezeitprüfung; ein Merker ohne Form wird abgewiesen", () => {
    expect(ruhezeitAusgenommen(RUF)).toBe(true);
    expect(ruhezeitAusgenommen(SPAET)).toBe(false);
    expect(rufmerkerOhneForm({ id: "X", ruhezeitNeutral: true })).toBe(true);
  });
  it.todo("offen R-7: wie wirken Inanspruchnahmen während der Rufbereitschaft auf die Ruhezeit in Krankenhäusern (FN-19)");
});

describe("R-8 § 3 ArbZG: Bezugszeitraum", () => {
  it("heute: Vorgabe 24 Wochen, Durchschnitt 8 h je Werktag, Tagesgrenze 10 h; die Wochenzahl folgt der Einstellung ohne Obergrenze", () => {
    expect([AUSGLEICH_WOCHEN, DURCHSCHNITT_TAG, HOECHST_TAG]).toEqual([24, 8, 10]);
    const zehn = (d) => (new Date(`${d}T12:00:00Z`).getUTCDay() === 0 ? 0 : 10);  // Mo–Sa je 10 h
    const r = ausgleichszeitraum(zehn, "2026-12-05");
    expect(r).toMatchObject({ werktage: 144, stunden: 1440, zulaessig: 1152, eingehalten: false, ueberhang: 288 });
    expect(ausgleichszeitraum(zehn, "2026-12-05", { wochen: 60 }).werktage).toBe(360);
    expect(tagesgrenzeVerletzt(10)).toBe(false);
    expect(tagesgrenzeVerletzt(10.5)).toBe(true);
  });
  it.todo("offen R-8: sechs Kalendermonate oder 24 Wochen; tarifliche Verlängerung (§ 7 Abs. 1 Nr. 1 ArbZG) und Obergrenze der Einstellung");
});

describe("R-9 Beteiligung der Mitbestimmungsvertretung (§ 87 Abs. 1 Nr. 2 BetrVG)", () => {
  it("heute: die Einstellung der Ruhezeit wird nur auf ihren Wert geprüft; ein Beteiligungsschritt existiert nicht", () => {
    const alt = { mandanten: [{ id: "m1", einstellungen: { ruhezeit: 11 } }] };
    expect(bestandRuhezeitFehler(alt, { mandanten: [{ id: "m1", einstellungen: { ruhezeit: 12 } }] })).toBe(null);
  });
  it.todo("offen R-9: ob und wie die Vertretung bei Einführung und Anwendung einer Ausnahme zu beteiligen ist (nur benannt)");
});

describe("R-10 Verhältnis zu JArbSchG und MuSchG", () => {
  const jugendlich = { id: "j", geburtstag: "2010-06-01" };                    // 16 Jahre
  it("heute: Schutzbefunde hängen nicht an der Ruhezeit-Einstellung; Nacht für Jugendliche und ohne Einwilligung bei Mutterschutz hart", () => {
    for (const einst of [{}, { ruhezeit: 9 }, { ruhezeit: 24 }]) {
      expect(schutzBefunde(jugendlich, NACHT, MO, einst).some((b) => b.regel === "JArbSchG § 14" && b.hart), JSON.stringify(einst)).toBe(true);
      expect(schutzBefunde({ id: "w", geburtstag: "1990-01-01", mutterschutz: true }, NACHT, MO, einst)
        .some((b) => b.regel === "MuSchG § 5" && b.hart)).toBe(true);
    }
    expect(schutzBefunde(jugendlich, { ...FRUEH, ende: "15:00" }, MO, {}).some((b) => b.regel === "JArbSchG § 8" && b.hart)).toBe(true);
  });
  it("heute: die Ruhezeitprüfung kennt keine eigene Grenze für Jugendliche (11 h wie für alle; JArbSchG § 13 nennt 12 h) — Befund W203", () => {
    /* 11,5 h Ruhe: für Erwachsene zulässig; eine eigene Jugendgrenze gibt es im Code nicht (siehe A7-R-FAELLE.md, Befund). */
    const SPAET_1830 = { id: "S3", kurz: "S", start: "10:30", ende: "18:30" };
    expect(ruhezeitStunden(MO, SPAET_1830, FRUEH)).toBe(11.5);
    expect(ruhezeitVerletzt({}, MO, SPAET_1830, FRUEH)).toBe(false);
  });
  afterEach(() => { delete process.env.CENTRIC_JARBSCHG13_HINWEIS; jugendfreizeitSetzen(undefined); });
  it("heute (PB-33 / E7.2, einsatz.mjs): ruheNachEinsatz/ruheFolge sperren 11 bis < 12 h für Jugendliche hart (unabhängig vom Alt-Schalter)", () => {
    const ende = "2026-12-07T17:30:00Z", start115 = "2026-12-08T05:00:00Z", start105 = "2026-12-08T04:00:00Z";
    expect(ruheNachEinsatz(ende, start115, { jugendlich: true })).toMatchObject({
      bewertbar: true, stunden: 11.5, noetigStunden: 12, unterschritten: true,
      befund: { art: "schutz", schwere: "danger", code: EINSATZ_BEFUND.JUGEND_FREIZEIT },
    });
    process.env.CENTRIC_JARBSCHG13_HINWEIS = "true";
    expect(ruheNachEinsatz(ende, start115, { jugendlich: true })).toMatchObject({
      bewertbar: true, stunden: 11.5, noetigStunden: 12, unterschritten: true,
      befund: { art: "schutz", schwere: "danger", code: EINSATZ_BEFUND.JUGEND_FREIZEIT },
    });
    expect(ruheNachEinsatz(ende, start105, { jugendlich: true })).toMatchObject({
      bewertbar: true, stunden: 10.5, noetigStunden: 12, unterschritten: true,
      befund: { art: "schutz", schwere: "danger", code: EINSATZ_BEFUND.JUGEND_FREIZEIT },
    });
    expect(ruheNachEinsatz(ende, start115, { jugendlich: false }).befund).toBeUndefined();
    expect(ruheFolge([{ startAm: "2026-12-07T09:30:00Z", endeAm: ende }, { startAm: start115, endeAm: "2026-12-08T13:00:00Z" }], { jugendlich: true })[0])
      .toMatchObject({ unterschritten: true, noetigStunden: 12, befund: { art: "schutz", schwere: "danger", code: EINSATZ_BEFUND.JUGEND_FREIZEIT } });
  });
  it.todo("offen R-10: Bestätigung, dass Ausnahmen nach ArbZG die Schutzgesetze nie lockern (nichtFuer-Voraussetzungen genügen)");
  it.todo("Befund W203 (zur Entscheidung, kein R-Punkt): eigene Freizeitgrenze für Jugendliche nach JArbSchG § 13 in der Ruhezeitprüfung");
});
