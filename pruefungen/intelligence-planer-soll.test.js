/* ==========================================================================
   PLANER — SOLL-ORIENTIERTE HÖCHSTZAHL (Option `sollOrientiert`, der Weg „Planvorschlag“ des Servers)

   Geprüft am echten Planer-Kern (planeVorschlag) mit einem Betrieb OHNE Schichtfolge (der Monat ist leer):
   1. Ohne die Option bleibt alles wie bisher (höchstens drei Dienste je Person).
   2. Mit der Option füllt der Vorschlag den Monat bis zum Monatssoll; Teilzeit bekommt entsprechend weniger; niemand über Soll + Mehrarbeit.
   3. Jede Einteilung besteht die unveränderte Nachprüfung (dieselbe Einsatzprüfung); deterministisch.
   4. Reicht das Personal nicht, verteilt sich die Unterbesetzung (keine leere Stelle, kein leeres Monatsende); der Grund heißt
      „hoechstzahl“ und hat einen Text in der Oberfläche; der Erfüllungsbericht nimmt ihn an.
   5. Fehlt nur noch eine Qualifikation, setzt der Planer niemanden ohne sie.
   6. Eingabeprüfung, Optionsliste des Rechenpools, Verdrahtung des Servers, Rechenweg des Fadens samt Bericht.
   7. Das Messwerkzeug (werkzeug/messung-planqualitaet.mjs) rechnet einen synthetischen Betrieb: mit der Option deutlich weniger Lücken.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { planeVorschlag, nachpruefen, PLANER_STANDARD } from "../server/lib/engine/planer.mjs";
import { besetzung, sollStunden } from "../server/lib/engine/plan.mjs";
import { erfuellungsbericht, BERICHT_GRUENDE } from "../server/lib/engine/erfuellungsbericht.mjs";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { dauer } from "../server/lib/schutzpruefung.mjs";
import { RECHENARTEN } from "../server/lib/planer-rechenpool.mjs";
import { rechnen } from "../server/lib/planer-rechenworker.mjs";
import { BERICHT_STELLE_GRUND_TEXT } from "../src/lib/planer-bericht.js";
import { synthetischerBetrieb, planqualitaet, MESS_YM } from "../werkzeug/messung-planqualitaet.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const T0 = "2026-11-28T10:00:00.000Z";
const FREI = { betrieb: { an: true, am: T0, vonRolle: "leitung" }, betriebsratFrage: { antwort: "nein", am: T0, vonRolle: "leitung" }, planerSchalter: { an: true, am: T0, vonRolle: "leitung" } };
const YM = "2027-03", HEUTE = "2027-02-15";
const TAGE = Array.from({ length: 31 }, (_, i) => `${YM}-${String(i + 1).padStart(2, "0")}`);
const TEILZEIT = ["p05", "p11"];

/** Zwölf Personen ohne Schichtfolge: zehn mit 40 h, zwei mit 20 h (Teilzeit); jede dritte mit Qualifikation q1; eine zwei Wochen im Urlaub.
    Bedarf je Tag für Früh-, Spät- und Nachtdienst; der Frühdienst verlangt eine Person mit q1. */
function betrieb({ bedarf = [3, 2, 1], fruehQual = { q1: 1 }, qualBei = (i) => i % 3 === 0 } = {}) {
  const m = baueLeerenBetrieb({ name: "Sollbetrieb", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" }).mandanten[0];
  const e = m.einheiten[0].id;
  m.personen = Array.from({ length: 12 }, (_, i) => ({ id: `p${String(i).padStart(2, "0")}`, vorname: "Test", nachname: `Person${i}`, geburtstag: "1985-05-05", eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: e, ab: "2020-01-01" }], wochenstunden: i % 6 === 5 ? 20 : 40, status: "aktiv", qualifikationen: qualBei(i) ? ["q1"] : [],
    ...(i % 6 === 5 ? { teilzeit: { aktiv: true, modus: "quote", wochentage: [0, 1, 2, 3, 4] } } : {}) }));
  m.dienstarten.forEach((d, k) => { d.mindest = { mo_do: bedarf[k], fr: bedarf[k], sa: bedarf[k], so: bedarf[k] }; if (k === 0) d.mindestQual = { ...fruehQual }; });
  m.abwesenheiten = [{ id: "a1", personId: "p01", art: "urlaub", von: `${YM}-08`, bis: `${YM}-21` }];
  m.einstellungen.kiSteuerung = structuredClone(FREI);
  return m;
}
const plane = (m, opt = {}) => mitTagesdatum(HEUTE, () => planeVorschlag(m, YM, { freigabe: true, ...opt }));
/** Besetzung des Monats mit dem Vorschlag: fehlende Besetzungen, leere Stellen, größte Lücke, Stellen ohne verlangte Qualifikation. */
const lage = (m, r) => mitTagesdatum(HEUTE, () => {
  const s = { ...m, abweichungen: r.abweichungen };
  const z = { fehlt: 0, leer: 0, max: 0, qual: 0, ueber: 0, jeTag: [] };
  for (const d of TAGE) {
    let tag = 0;
    for (const x of Object.values(besetzung(s, d))) {
      z.fehlt += Math.max(0, -x.diff); z.max = Math.max(z.max, -x.diff); z.ueber += Math.max(0, x.diff); tag += Math.max(0, -x.diff);
      if (x.soll > 0 && x.anzahl === 0) z.leer++;
      if (x.qualFehlt) z.qual++;
    }
    z.jeTag.push(tag);
  }
  return z;
});
const jePerson = (r) => { const z = {}; for (const g of r.gesetzt) z[g.personId] = (z[g.personId] || 0) + 1; return z; };

describe("1. Ohne die Option: wie bisher", () => {
  it("höchstens drei Dienste je Person, der leere Monat bleibt weitgehend leer; kein Grund „hoechstzahl“", () => {
    const m = betrieb();
    const r = plane(m);
    expect(r.status).toBe("ok");
    expect(PLANER_STANDARD.maxProPerson).toBe(3);
    expect(Math.max(...Object.values(jePerson(r)))).toBe(3);
    expect(r.gesetzt.length).toBe(36);
    expect(lage(m, r).leer).toBeGreaterThan(50);
    expect(r.offen.some((o) => o.grund === "hoechstzahl")).toBe(false);
    /* Die Option ausdrücklich aus ist dasselbe wie ohne. */
    expect(plane(betrieb(), { sollOrientiert: false }).gesetzt).toEqual(r.gesetzt);
  });
});

describe("2. Mit der Option: bis zum Monatssoll", () => {
  const m = betrieb();
  const r = plane(m, { sollOrientiert: true });
  it("der Monat ohne Schichtfolge wird vollständig besetzt, ohne Überbesetzung", () => {
    expect(r.status).toBe("ok");
    expect(r.offen).toEqual([]);
    expect(lage(m, r)).toMatchObject({ fehlt: 0, leer: 0, max: 0, qual: 0, ueber: 0 });
    expect(r.gesetzt.length).toBe(31 * 6);
    expect(r.rang).toMatchObject({ gesetz: 0, besetzung: 0, muss: 0 });
  });
  it("niemand bekommt mehr Stunden als Monatssoll plus Mehrarbeit (Vollzeit drei Dienste, Teilzeit im Verhältnis); Teilzeit deutlich weniger als Vollzeit", () => {
    const je = jePerson(r);
    const stunden = (pid) => r.gesetzt.filter((g) => g.personId === pid).reduce((a, g) => a + dauer(m.dienstarten.find((x) => x.id === g.dienstId)), 0);
    const mittel = m.dienstarten.reduce((a, d) => a + dauer(d), 0) / m.dienstarten.length;
    mitTagesdatum(HEUTE, () => {
      for (const p of m.personen) {
        const soll = sollStunden(m, p, YM);
        const mehr = TEILZEIT.includes(p.id) ? 2 : 3;
        expect(stunden(p.id), p.id).toBeLessThanOrEqual(soll + mehr * mittel + 0.01);
        expect(je[p.id] || 0, p.id).toBeGreaterThan(0);
      }
    });
    const voll = m.personen.filter((p) => !TEILZEIT.includes(p.id) && p.id !== "p01").map((p) => je[p.id]);
    for (const pid of TEILZEIT) expect(je[pid]).toBeLessThanOrEqual(Math.min(...voll) * 0.6);
    /* Vollzeit untereinander gleichmäßig. */
    expect(Math.max(...voll) - Math.min(...voll)).toBeLessThanOrEqual(2);
    /* Urlaub: keine Einteilung im Urlaub, und weniger Dienste als die übrige Vollzeit. */
    expect(r.gesetzt.filter((g) => g.personId === "p01" && g.datum >= `${YM}-08` && g.datum <= `${YM}-21`)).toEqual([]);
    expect(je.p01).toBeLessThan(Math.min(...voll));
  });
});

describe("3. Dieselbe Einsatzprüfung, deterministisch", () => {
  it("jede Einteilung besteht die unveränderte Nachprüfung; zwei Läufe liefern dasselbe", () => {
    const m = betrieb();
    const r = plane(m, { sollOrientiert: true });
    const np = mitTagesdatum(HEUTE, () => nachpruefen(m, { ...m, abweichungen: r.abweichungen }, r.gesetzt, neuesVorgabenBudget()));
    expect(np).toMatchObject({ durch: true, gesetz: 0, muss: 0, verdraengte: 0 });
    const r2 = plane(betrieb(), { sollOrientiert: true });
    expect(r2.gesetzt).toEqual(r.gesetzt);
    expect(r2.offen).toEqual(r.offen);
    /* Der Bestand wird nie verändert. */
    expect(m.abweichungen).toEqual({});
  });
});

describe("4. Zu wenig Personal: Unterbesetzung verteilt, Grund benannt", () => {
  const m = betrieb({ bedarf: [5, 4, 2] });
  const ohne = plane(betrieb({ bedarf: [5, 4, 2] }));
  const r = plane(m, { sollOrientiert: true });
  it("deutlich weniger Lücken als ohne die Option; keine Stelle bleibt leer, keine Lücke über zwei; das Monatsende ist nicht schlechter besetzt als der Anfang", () => {
    const vorher = lage(m, ohne), nachher = lage(m, r);
    expect(vorher.fehlt).toBeGreaterThan(300);
    expect(nachher.fehlt).toBeLessThan(vorher.fehlt / 3);
    expect(vorher.leer).toBeGreaterThan(50);
    expect(nachher.leer).toBe(0);
    expect(nachher.max).toBeLessThanOrEqual(2);
    const summe = (l) => l.reduce((a, b) => a + b, 0);
    const ersteWoche = summe(nachher.jeTag.slice(0, 7)), letzteWoche = summe(nachher.jeTag.slice(-7));
    expect(Math.abs(letzteWoche - ersteWoche)).toBeLessThanOrEqual(7);
  });
  it("offene Stellen tragen den Grund „hoechstzahl“ (Text in der Oberfläche), der Erfüllungsbericht nimmt ihn an", () => {
    const gruende = new Set(r.offen.map((o) => o.grund).filter(Boolean));
    expect(gruende.has("hoechstzahl")).toBe(true);
    expect(BERICHT_GRUENDE).toContain("hoechstzahl");
    expect(BERICHT_STELLE_GRUND_TEXT.hoechstzahl).toMatch(/Monatssoll/);
    const b = mitTagesdatum(HEUTE, () => erfuellungsbericht(m, r));
    expect(b.ok, JSON.stringify(b).slice(0, 200)).toBe(true);
    expect(b.konflikte.some((k) => k.grund === "hoechstzahl")).toBe(true);
    expect(b.zusammenfassung.konflikte.ursacheUnvollstaendig).toBe(0);
  });
});

describe("5. Fehlt nur die Qualifikation, setzt der Planer niemanden ohne sie", () => {
  it("Frühdienst verlangt eine Person mit q1, niemand hat sie: Kopfzahl erfüllt, keine Überbesetzung, jede Stelle offen wegen der Qualifikation", () => {
    const m = betrieb({ bedarf: [2, 0, 0], qualBei: () => false });
    const r = plane(m, { sollOrientiert: true });
    expect(r.status).toBe("ok");
    const l = lage(m, r);
    expect(l).toMatchObject({ fehlt: 0, ueber: 0, qual: 31 });
    expect(r.gesetzt.length).toBe(62);
    expect(r.offen.length).toBe(31);
    expect(r.offen.every((o) => o.fehlt === 0 && o.qualFehlt === true)).toBe(true);
  });
  it("eine Person hat q1, verlangt sind zwei: über die Kopfzahl hinaus kommt nur sie dazu, nie eine Person ohne q1", () => {
    const m = betrieb({ bedarf: [2, 0, 0], fruehQual: { q1: 2 }, qualBei: (i) => i === 0 });
    const r = plane(m, { sollOrientiert: true });
    expect(r.status).toBe("ok");
    mitTagesdatum(HEUTE, () => {
      const s = { ...m, abweichungen: r.abweichungen };
      for (const d of TAGE) {
        const f = besetzung(s, d).F;
        expect(f.diff, d).toBeGreaterThanOrEqual(0);
        expect(f.personen.filter((p) => p.id !== "p00").length, d).toBeLessThanOrEqual(2);
      }
    });
  });
});

describe("6. Eingabe, Pool, Server, Rechenweg", () => {
  it("ungültige Angabe rechnet nichts", () => {
    for (const w of ["ja", 1, null]) expect(plane(betrieb(), { sollOrientiert: w }).status, String(w)).toBe("ungueltig");
  });
  it("der Rechenpool lässt die Option zu, der Weg „Planvorschlag“ setzt sie", () => {
    expect(RECHENARTEN.vorschlag).toContain("sollOrientiert");
    expect(RECHENARTEN.verbessern).not.toContain("sollOrientiert");
    const aktion = readFileSync(path.join(WURZEL, "server", "lib", "planer-aktion.mjs"), "utf8");
    expect(aktion).toMatch(/optionen: \{ freigabe: kontext\.freigabe, sollOrientiert: true,/);
  });
  it("der Faden rechnet mit der Option Vorschlag und Bericht", () => {
    const m = betrieb({ bedarf: [5, 4, 2] });
    const r = rechnen({ art: "vorschlag", bestand: m, ym: YM, heute: HEUTE, optionen: { freigabe: true, sollOrientiert: true } });
    expect(r.ok).toBe(true);
    expect(r.ergebnis.planer.status).toBe("ok");
    expect(r.ergebnis.planer.gesetzt.length).toBeGreaterThan(200);
    expect(r.ergebnis.bericht && r.ergebnis.bericht.ok).toBe(true);
    expect(r.ergebnis.berichtFehler).toBe(false);
  });
});

describe("7. Messwerkzeug: synthetischer Betrieb", () => {
  it("Sicherheitsbetrieb ohne Schichtfolge: mit der Option höchstens ein Zwanzigstel der Lücken, keine leere Stelle, keine Qualifikationslücke", () => {
    const fest = planqualitaet(synthetischerBetrieb("sicherheit", { frei: true }), MESS_YM);
    const soll = planqualitaet(synthetischerBetrieb("sicherheit", { frei: true }), MESS_YM, { sollOrientiert: true });
    expect(fest.status).toBe("ok");
    expect(soll.status).toBe("ok");
    expect(fest.nachher.fehlt).toBeGreaterThan(300);
    expect(soll.nachher.fehlt).toBeLessThan(fest.nachher.fehlt / 20);
    expect(soll.nachher).toMatchObject({ leer: 0, qual: 0, ueber: 0 });
    expect(soll.aufwand.verbraucht).toBeLessThan(soll.aufwand.grenze / 2);
  }, 60000);
});
