/* ==========================================================================
   URLAUBSANSPRUCH UND -VERBRAUCH NACH ARBEITSTAGEN (Betreiberentscheidung 2026-12-12 Nr. 2)

   - Vorbelegung nach Arbeitstagen, nicht nach Wochenstunden: Referenz 30 Tage
     (konfigurierbar, einstellungen.urlaubsanspruch) bei fünf Tagen;
     4 = 24, 3 = 18, 2 = 12. Weniger Stunden je Tag kürzen nicht.
   - Verbrauch nur an Tagen mit Arbeitspflicht — wo sie hinterlegt ist
     (Arbeitszeitverteilung). Ohne Hinterlegung zählt es wie bisher, mit
     Kennzeichen (kein unterstelltes Modell, keine stille Änderung).
   - Gespeicherte Ansprüche werden nie überschrieben; Tage in abgeschlossenen
     Monaten zählen wie zum Abschluss (alte Regel).
   Kalender: 02.03.2026 ist ein Montag. Schichtfolge im Test Mo–Fr.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { urlaubskonto } from "../src/lib/fachlogik.js";
import { istEinfrieren } from "../server/lib/isteinfrieren.mjs";
import { anspruchNachArbeitstagen, urlaubsReferenz, azvWertFehler } from "../server/lib/arbeitszeitverteilung.mjs";
import { aktionenPlan } from "../src/app/aktionen/plan.js";
import { neuePersonFormular } from "../src/ansichten/personal.jsx";

const urlaub = (von, bis, id = `${von}-${bis}`) => ({ id, personId: "p1", art: "urlaub", von, bis });
const WOCHE = [urlaub("2026-03-02", "2026-03-08")];
function betrieb(abwesenheiten, person = {}, extra = {}) {
  const p = { id: "p1", wochenstunden: 40, urlaubsanspruch: 30, urlaubsuebertrag: 0, eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: "e1" }], ...person };
  const m = { bundesland: "BE", anker: "2026-01-05", zyklus: { tage: ["F", "F", "F", "F", "F", "-", "-"] },
    einheiten: [{ id: "e1", versatzTage: 0 }], personen: [p], abwesenheiten, abweichungen: {}, einstellungen: {}, ...extra };
  return { m, p };
}
const konto = (...a) => { const { m, p } = betrieb(...a); return urlaubskonto(m, p, 2026); };

describe("Vorbelegung nach Arbeitstagen", () => {
  it.each([[5, 30], [4, 24], [3, 18], [2, 12], [6, 36]])("%i Arbeitstage → %i Tage (Referenz 30)", (n, tage) => {
    expect(anspruchNachArbeitstagen({ einstellungen: {} }, n)).toBe(tage);
  });
  it("Referenz ist konfigurierbar; Bruchteile werden nicht gerundet (Rundung nicht festgelegt)", () => {
    expect(urlaubsReferenz({ einstellungen: { urlaubsanspruch: 28 } })).toBe(28);
    expect(anspruchNachArbeitstagen({ einstellungen: { urlaubsanspruch: 28 } }, 3)).toBe(16.8);
    expect(urlaubsReferenz({ einstellungen: { urlaubsanspruch: "x" } })).toBe(30);
    expect(anspruchNachArbeitstagen({ einstellungen: {} }, 0)).toBeNull();
  });
});

describe("Verbrauch nur an Arbeitspflichttagen", () => {
  it("Schichtfolge mit hinterlegten Arbeitstagen Mo–Mi: die Woche kostet drei Tage", () => {
    const k = konto(WOCHE, { wochenstunden: 24, urlaubsanspruch: 18, arbeitszeitverteilung: [{ ab: "2026-01-01", tage: [0, 1, 2] }] });
    expect([k.genommen, k.rest, k.zeilen[0].tage]).toEqual([3, 15, 3]);
  });
  it("weniger Stunden je Tag bei fünf Tagen: fünf Urlaubstage", () => {
    expect(konto(WOCHE, { wochenstunden: 20, arbeitszeitverteilung: [{ ab: "2026-01-01", tage: [0, 1, 2, 3, 4] }] }).genommen).toBe(5);
  });
  it("ohne Schichtfolge (Geschäftszimmer) mit Verteilung Di, Do: zwei Tage, Feiertage zählen nicht", () => {
    expect(konto(WOCHE, { imSchichtdienst: false, arbeitszeitverteilung: [{ ab: "2026-01-01", tage: [1, 3] }] }).genommen).toBe(2);
    /* 01.05.2026 (Fr, Feiertag) mit Verteilung Mo–Fr: 27.04.–03.05. → 4 Tage */
    expect(konto([urlaub("2026-04-27", "2026-05-03")], { springer: true, arbeitszeitverteilung: [{ ab: "2026-01-01", tage: [0, 1, 2, 3, 4] }] }).genommen).toBe(4);
  });
  it("ohne Verteilung zählt es wie bisher und ist gekennzeichnet (nur ohne Schichtfolge)", () => {
    const ohneFolge = konto(WOCHE, { imSchichtdienst: false });
    expect([ohneFolge.genommen, ohneFolge.verteilungOffen]).toEqual([5, 5]);
    const mitFolge = konto(WOCHE, { teilzeit: { aktiv: true, modus: "wochentage", wochentage: [0, 1, 2] } });
    expect([mitFolge.genommen, mitFolge.verteilungOffen]).toEqual([5, undefined]);   // zurückgestellte Regel bleibt ohne Hinterlegung aus
  });
  it("Betrieb ohne Schichtfolge und ohne Verteilung: nichts unterstellt, die Werktage sind genannt statt still 0", () => {
    const { m, p } = betrieb(WOCHE);
    delete m.zyklus;
    const k = urlaubskonto(m, p, 2026);
    expect([k.genommen, k.verteilungUngezaehlt]).toEqual([0, 5]);
    expect(konto(WOCHE).verteilungUngezaehlt).toBeUndefined();   // mit Schichtfolge wie bisher
  });
  it("unterjähriger Wechsel: ab dem Stichtag die neuen Arbeitstage", () => {
    const k = konto([urlaub("2026-03-02", "2026-03-15")], { arbeitszeitverteilung: [{ ab: "2026-01-01", tage: [0, 1, 2, 3, 4] }, { ab: "2026-03-09", tage: [0] }] });
    expect(k.genommen).toBe(6);
  });
});

describe("Bestandsschutz", () => {
  it("der gespeicherte Anspruch bleibt, auch wenn er nicht zur Vorbelegung passt", () => {
    const k = konto(WOCHE, { urlaubsanspruch: 30, arbeitszeitverteilung: [{ ab: "2026-01-01", tage: [0, 1, 2] }] });
    expect(k.anspruch).toBe(30);
    expect(k.anspruchVorschlag).toBe(18);
  });
  it("Altabschluss ohne festgehaltene Verteilung zählt wie bisher nach der Folge", () => {
    const azv = { arbeitszeitverteilung: [{ ab: "2026-01-01", tage: [0, 1, 2] }] };
    const offen = betrieb(WOCHE, azv);
    expect(urlaubskonto(offen.m, offen.p, 2026).genommen).toBe(3);
    const zu = betrieb(WOCHE, azv, { monatsabschluss: { "2026-03": { abgeschlossen: true } }, istEingefroren: { "*|2026-03": { v: 3, da: {} } } });
    expect(urlaubskonto(zu.m, zu.p, 2026).genommen).toBe(5);
  });
});

describe("Monatsabschluss ändert den Urlaubsstand nicht", () => {
  const MOFR = [{ ab: "2026-01-01", tage: [0, 1, 2, 3, 4] }];
  const abschliessen = ({ m }) => {
    const zu = { ...structuredClone(m), monatsabschluss: { "2026-03": { abgeschlossen: true, schema: 3 } } };
    zu.istEingefroren = JSON.parse(JSON.stringify(istEinfrieren(zu, "2026-03")));
    return { m: zu, p: zu.personen[0] };
  };
  const genommen = ({ m, p }) => urlaubskonto(m, p, 2026).genommen;
  const folgeMoMi = { zyklus: { tage: ["F", "F", "F", "-", "-", "-", "-"] }, dienstarten: [{ id: "F", start: "06:00", ende: "14:00", pause: 30 }] };
  it.each([
    ["Verwaltung Mo–Fr", { imSchichtdienst: false, arbeitszeitverteilung: MOFR }, 5],
    ["Schichtfolge, Verteilung nur Montag", { arbeitszeitverteilung: [{ ab: "2026-01-01", tage: [0] }] }, 1],
    ["ohne Verteilung, Geschäftszimmer", { imSchichtdienst: false }, 3],
    ["ohne Verteilung, Schichtfolge", {}, 3],
  ])("%s: offen wie abgeschlossen", (_n, person, tage) => {
    const offen = betrieb(WOCHE, person, folgeMoMi);
    expect(genommen(offen)).toBe(tage);
    expect(genommen(abschliessen(offen))).toBe(tage);
  });
  it("eine spätere Änderung der Verteilung erreicht den abgeschlossenen Monat nicht; ohne Verteilung kein Feld im Freeze", () => {
    const zu = abschliessen(betrieb(WOCHE, { imSchichtdienst: false, arbeitszeitverteilung: MOFR }, folgeMoMi));
    zu.m = { ...zu.m, personen: [{ ...zu.p, arbeitszeitverteilung: [{ ab: "2026-01-01", tage: [0] }] }] };
    expect(genommen({ m: zu.m, p: zu.m.personen[0] })).toBe(5);
    expect(abschliessen(betrieb(WOCHE, {}, folgeMoMi)).m.istEingefroren["p1|2026-03"]).not.toHaveProperty("az");
  });
});

describe("Einzelanlage", () => {
  const m0 = { einheiten: [{ id: "e1", name: "E1" }], einstellungen: { sollWochenstunden: 40, urlaubsanspruch: 28 }, personen: [] };
  const anlegen = (f) => {
    const st = { m: m0 };
    const k = new Proxy({ mUpd: (fn) => { st.m = fn(st.m); }, melde: () => {}, sitz: { person: { id: "l1", rolle: "leitung" } }, ref: { current: null } },
      { get: (z, key) => (key in z ? z[key] : () => {}) });
    aktionenPlan(k).neuePerson({ ...neuePersonFormular(m0), vorname: "Ida", nachname: "Neu", ...f });
    return st.m.personen[st.m.personen.length - 1];
  };
  it("Vorgabe ist der Referenzwert des Betriebs; ohne Arbeitstage keine Verteilung", () => {
    expect(neuePersonFormular(m0)).toMatchObject({ urlaubsanspruch: 28, arbeitstage: [] });
    expect(anlegen({ eintritt: "2026-02-01" }).arbeitszeitverteilung).toBeUndefined();
  });
  it("gewählte Arbeitstage werden als gültige Verteilung ab Eintritt angelegt, der Anspruch wie im Formular", () => {
    const p = anlegen({ eintritt: "2026-02-01", arbeitstage: [0, 2, 4], urlaubsanspruch: 16.8 });
    expect(p.arbeitszeitverteilung).toEqual([{ ab: "2026-02-01", tage: [0, 2, 4] }]);
    expect(azvWertFehler(p.arbeitszeitverteilung)).toBeNull();
    expect(p.urlaubsanspruch).toBe(16.8);
  });
});
