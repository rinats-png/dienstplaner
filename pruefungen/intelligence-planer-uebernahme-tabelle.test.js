/* ==========================================================================
   Planer-Übernahme und Nachprüfung: eine gemeinsame Abweichungstabelle statt einer Kopie je Einteilung

   Befund der Messung mit 200 Personen (werkzeug/messung-uebernahme-profil.mjs): `uebernahmePruefen` und `nachpruefen` kopierten die ganze
   Abweichungstabelle (rund 12 000 Schlüssel bei einem Jahr Verlauf) je Einteilung, 3 bis 9 ms je Kopie. Bei 1 400 Einteilungen waren das 11 s
   am Stück in der Ereignisschleife, bei der bestätigten Übernahme doppelt. Jetzt liegt ein Schlüssel zeitweise zurückgesetzt in EINER Tabelle.

   Geprüft (synthetisch, ohne Uhr): Eingaben bleiben unverändert (auch die Schlüsselreihenfolge), das Ergebnis hängt nicht von der Reihenfolge der
   Einteilungen ab (kein Zustand wandert von einer Einteilung zur nächsten), eine regelwidrige Einteilung wird in jeder Lage erkannt, und die
   Prüfung einer großen Auswahl bleibt in der Größenordnung eines Aufrufs je Einteilung (keine Kopie der Tabelle je Einteilung).

   Aufruf: npx vitest run pruefungen/intelligence-planer-uebernahme-tabelle.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { nachpruefen } from "../server/lib/engine/planer.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";
import { vorschlagBasis, uebernahmePruefen } from "../server/lib/engine/planer-uebernahme.mjs";

const T0 = "2026-11-27T10:00:00.000Z";
const HEUTE = "2026-11-27";
const YM = "2026-12";
const st = { am: T0, vonRolle: "leitung" };
const FREI = { betrieb: { an: true, ...st }, betriebsratFrage: { antwort: "nein", ...st }, planerSchalter: { an: true, ...st } };
const KONTEXT = Object.freeze({ rolle: "leitung", demo: false, jetzt: T0, freigabe: true, bestaetigt: false });
const tag = (n) => `2026-12-${String(n).padStart(2, "0")}`;

/** Betrieb mit n Personen, je Tag ein Früh-, Spät- und Nachtdienst Mindestbesetzung 1, plus viel Verlauf in der Tabelle. */
const betrieb = (n, verlaufTage = 0) => {
  const m = baueLeerenBetrieb({ name: "T", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" }).mandanten[0];
  m.personen = Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, vorname: "Vorname", nachname: `Zuname${i + 1}`, eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: m.einheiten[0].id, ab: "2020-01-01" }], wochenstunden: 39, imSchichtdienst: true }));
  m.dienstarten = m.dienstarten.map((d) => (["F", "S", "N"].includes(d.id) ? { ...d, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } } : d));
  m.einstellungen = { ...m.einstellungen, kiSteuerung: structuredClone(FREI) };
  /* Verlauf: viele fremde Schlüssel in der Tabelle (wie ein Jahr Plan), ohne den Planmonat zu berühren. */
  for (let p = 0; p < n; p++) for (let t = 0; t < verlaufTage; t++) m.abweichungen[`p${p + 1}|${new Date(Date.UTC(2020, 0, 1 + t)).toISOString().slice(0, 10)}`] = "F";
  return m;
};
const eintrag = (personId, d, dienstId) => ({ personId, datum: tag(d), dienstId });
const mitEintraegen = (m, liste) => ({ ...m, abweichungen: { ...m.abweichungen, ...Object.fromEntries(liste.map((e) => [`${e.personId}|${e.datum}`, e.dienstId])) } });
const pruefen = (m, liste) => mitTagesdatum(HEUTE, () => nachpruefen(m, mitEintraegen(m, liste), liste, neuesVorgabenBudget()));

describe("Nachprüfung: gemeinsame Tabelle", () => {
  it("lässt Bestand, Stand und Schlüsselreihenfolge unverändert", () => {
    const m = betrieb(6, 20);
    const liste = [eintrag("p1", 2, "F"), eintrag("p1", 3, "F"), eintrag("p2", 2, "S"), eintrag("p3", 2, "N"), eintrag("p3", 5, "F")];
    const stand = mitEintraegen(m, liste);
    const vorherBestand = JSON.stringify(Object.entries(m.abweichungen)), vorherStand = JSON.stringify(Object.entries(stand.abweichungen));
    mitTagesdatum(HEUTE, () => nachpruefen(m, stand, liste, neuesVorgabenBudget()));
    expect(JSON.stringify(Object.entries(m.abweichungen))).toBe(vorherBestand);
    expect(JSON.stringify(Object.entries(stand.abweichungen))).toBe(vorherStand);
  });

  it("Ergebnis hängt nicht von der Reihenfolge der Einteilungen ab", () => {
    const m = betrieb(6, 20);
    const liste = [eintrag("p1", 2, "N"), eintrag("p1", 3, "F"), eintrag("p2", 2, "S"), eintrag("p2", 3, "S"), eintrag("p3", 4, "F"), eintrag("p3", 5, "N"), eintrag("p4", 9, "F")];
    const vor = pruefen(m, liste), rueck = pruefen(m, [...liste].reverse()), mitte = pruefen(m, [...liste.slice(3), ...liste.slice(0, 3)]);
    expect(rueck).toEqual(vor);
    expect(mitte).toEqual(vor);
  });

  it("erkennt eine Verletzung der Ruhezeit (Nacht, dann Früh) in jeder Lage in der Auswahl", () => {
    const m = betrieb(6, 20);
    const gut = [eintrag("p2", 2, "F"), eintrag("p3", 3, "S"), eintrag("p4", 5, "F"), eintrag("p5", 7, "N")];
    expect(pruefen(m, gut).durch).toBe(true);
    const schlecht = eintrag("p1", 10, "N"), folge = eintrag("p1", 11, "F");
    for (const liste of [[schlecht, folge, ...gut], [...gut, schlecht, folge], [folge, ...gut, schlecht]]) {
      const r = pruefen(m, liste);
      expect(r.durch).toBe(false);
    }
  });

  it("Übernahmeprüfung: Ergebnis unabhängig von der Reihenfolge, Eingaben unverändert", () => {
    const m = betrieb(6, 20);
    const gesetzt = [eintrag("p1", 2, "F"), eintrag("p2", 2, "S"), eintrag("p3", 2, "N"), eintrag("p4", 3, "F"), eintrag("p5", 3, "S"), eintrag("p6", 3, "N")];
    const vorherAb = JSON.stringify(Object.entries(m.abweichungen));
    const lauf = (liste) => {
      const vs = { status: "ok", ym: YM, gesetzt: liste, offen: [], basis: vorschlagBasis(m, YM) };
      return mitTagesdatum(HEUTE, () => uebernahmePruefen(m, YM, vs, liste, KONTEXT));
    };
    const a = lauf(gesetzt), b = lauf([...gesetzt].reverse());
    expect(a.ok, a.grund).toBe(true);
    expect(b.ok, b.grund).toBe(true);
    expect(new Set(a.eintraege.map((e) => `${e.personId}|${e.datum}|${e.dienstId}`))).toEqual(new Set(b.eintraege.map((e) => `${e.personId}|${e.datum}|${e.dienstId}`)));
    expect(JSON.stringify(Object.entries(m.abweichungen))).toBe(vorherAb);
    /* Eine belegte Zelle bleibt belegt, auch wenn davor Einträge geprüft wurden (der Schlüssel wird nach jedem Eintrag zurückgestellt). */
    const m2 = betrieb(6, 20); m2.abweichungen["p4|2026-12-03"] = "F";
    const r = mitTagesdatum(HEUTE, () => uebernahmePruefen(m2, YM, { status: "ok", ym: YM, gesetzt, offen: [], basis: vorschlagBasis(m2, YM) }, gesetzt, KONTEXT));
    expect(r.ok).toBe(false);
    expect(r.grund).toBe("eintrag-abgelehnt");
    expect(r.abgelehnt.map((x) => x.grund)).toEqual(["schluessel-belegt"]);
  });

  it("Aufwand wächst nicht mit der Größe der Tabelle (keine Kopie der Tabelle je Einteilung)", () => {
    const liste = [];
    for (let d = 1; d <= 10; d++) for (let p = 1; p <= 30; p++) if ((p + d) % 6 !== 0) liste.push(eintrag(`p${p}`, d, (p + d) % 3 === 0 ? "S" : "F"));
    const messen = (verlaufTage) => {
      const m = betrieb(30, verlaufTage);
      pruefen(m, liste.slice(0, 20));   // Anlauf
      let best = Infinity;
      for (let i = 0; i < 3; i++) { const t0 = performance.now(); pruefen(m, liste); best = Math.min(best, performance.now() - t0); }
      return { ms: best, schluessel: Object.keys(m.abweichungen).length };
    };
    const klein = messen(20), gross = messen(2000);
    expect(gross.schluessel).toBeGreaterThan(8 * klein.schluessel);
    /* Mit einer Kopie je Einteilung wüchse die Zeit mit den Schlüsseln (hier um ein Vielfaches); jetzt bleibt sie in derselben Größenordnung. */
    expect(gross.ms).toBeLessThan(klein.ms * 3 + 50);
  });
});
