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
   8. Zwischenergebnisse (inkrementelle Rechnung): dieselben Ergebnisse wie die Rechnung ohne sie (planbefundeNeu mit und ohne `merk`,
      Nachprüfung), die Reserve der Nachprüfung ist nie kleiner als ihr Verbrauch, der große Betrieb wird ohne Grund „aufwand“ fertig, und ein
      zweiter Lauf auf dem übernommenen Stand setzt fort.
   9. Takt nach dem Aufbau: Umbesetzen, Ausgleichen und Tauschen vergrößern den Überhang keiner Person.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { planeVorschlag, nachpruefen, PLANER_STANDARD, PLANER_EINTEILUNGEN_HOECHST } from "../server/lib/engine/planer.mjs";
import { UEBERNAHME_GRENZE } from "../server/lib/engine/planer-uebernahme.mjs";
import { planbefundeNeu, planbefundAufwandHoechst, planbefundAufwandMonat } from "../server/lib/engine/einsatz.mjs";
import { sonntagsArbeit } from "../server/lib/engine/befunde.mjs";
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

describe("8. Zwischenergebnisse: gleiche Ergebnisse, weniger Rechenarbeit", () => {
  const mh = (fn) => mitTagesdatum("2026-12-17", fn);
  it("planbefundeNeu mit Zwischenergebnissen liefert für jede Einteilung dasselbe wie ohne; angemeldet wird nie mehr, und mit vorliegenden Werten weniger", () => {
    const m = synthetischerBetrieb("sicherheit", { frei: true });
    const r = mh(() => planeVorschlag(m, MESS_YM, { freigabe: true, sollOrientiert: true }));
    expect(r.status).toBe("ok");
    mh(() => {
      const stand = { ...m, abweichungen: r.abweichungen };
      const jeP = new Map();
      let ohneSumme = 0, mitSumme = 0, geprueft = 0;
      for (const e of r.gesetzt) {
        const p = m.personen.find((x) => x.id === e.personId), da = m.dienstarten.find((x) => x.id === e.dienstId);
        /* Zwei Fälle je Einteilung: gegen den fertigen Plan (besteht) und eine zusätzliche Einteilung am nächsten freien Tag (kann scheitern). */
        const ohne = { ...stand, abweichungen: { ...stand.abweichungen } };
        delete ohne.abweichungen[`${p.id}|${e.datum}`];
        let x = jeP.get(p.id);
        if (!x) { x = { arbeit: sonntagsArbeit(stand, p), neu: { ersatz: new Map(), sonntag: new Map() } }; jeP.set(p.id, x); }
        const amTag = sonntagsArbeit(ohne, p)(e.datum);
        let a = 0, b = 0;
        const frisch = planbefundeNeu(ohne, p, e.datum, da, (k) => { a += k; return true; }, stand);
        const merk = planbefundeNeu(ohne, p, e.datum, da, (k) => { b += k; return true; }, stand, { arbeitVorher: (t) => (t === e.datum ? amTag : x.arbeit(t)), neu: x.neu });
        expect(merk, `${p.id} ${e.datum}`).toEqual(frisch);
        expect(b).toBeLessThanOrEqual(a);
        ohneSumme += a; mitSumme += b; geprueft++;
      }
      expect(geprueft).toBeGreaterThan(400);
      expect(mitSumme).toBeLessThan(ohneSumme * 0.75);
      /* Stand davor: `alt` aus einer ersten Rechnung, danach dieselbe Antwort ohne erneute Rechnung dieser Seite — auch bei einem Befund. */
      let befunde = 0;
      for (const p of m.personen) for (const d of Array.from({ length: 31 }, (_, i) => `2027-01-${String(i + 1).padStart(2, "0")}`)) {
        if (stand.abweichungen[`${p.id}|${d}`] !== undefined) continue;
        for (const da of m.dienstarten.filter((y) => !y.rufbereitschaft)) {
          const alt = new Map(), neuAus = new Map();
          let a = 0, b = 0;
          const frisch = planbefundeNeu(stand, p, d, da, (k) => { a += k; return true; });
          const erste = planbefundeNeu(stand, p, d, da, () => true, undefined, { alt, neuAus });
          const zweite = planbefundeNeu(stand, p, d, da, (k) => { b += k; return true; }, undefined, { alt });
          expect(erste).toEqual(frisch);
          expect(zweite).toEqual(frisch);
          if (alt.size) expect(b).toBeLessThan(a);
          if (frisch) befunde++;
          /* Was die Rechnung MIT der Einteilung ablegt, ist der Wert DAVOR des Stands mit ihr. */
          if (frisch === null && neuAus.size) {
            const mit = { ...stand, abweichungen: { ...stand.abweichungen, [`${p.id}|${d}`]: da.id } };
            const frei = ["2027-01-05", "2027-01-12", "2027-01-19"].find((t) => mit.abweichungen[`${p.id}|${t}`] === undefined);
            if (frei) expect(planbefundeNeu(mit, p, frei, da, () => true, undefined, { alt: new Map(neuAus) })).toEqual(planbefundeNeu(mit, p, frei, da, () => true));
          }
        }
      }
      expect(befunde).toBeGreaterThan(0);
    });
  }, 120000);
  it("Reserve der Nachprüfung: genau für den Monat, je Person und je Einteilung; nie über der Obergrenze eines Aufrufs und nie unter dem Verbrauch", () => {
    const m = synthetischerBetrieb("klinik", { frei: true });
    const t = planbefundAufwandMonat(m, MESS_YM), h = planbefundAufwandHoechst(m, 2027);
    expect(t.jeEinteilung + t.jePerson).toBeLessThanOrEqual(h);
    expect(t.jeEinteilung).toBeGreaterThan(0);
    expect(t.jePerson).toBeGreaterThan(2 * 365);
    const r = mh(() => planeVorschlag(m, MESS_YM, { freigabe: true, sollOrientiert: true, zuege: 0 }));
    mh(() => {
      const stand = { ...m, abweichungen: r.abweichungen };
      const jeP = new Map();
      let summe = 0;
      for (const e of r.gesetzt) {
        const p = m.personen.find((x) => x.id === e.personId), da = m.dienstarten.find((x) => x.id === e.dienstId);
        const ohne = { ...stand, abweichungen: { ...stand.abweichungen } };
        delete ohne.abweichungen[`${p.id}|${e.datum}`];
        let x = jeP.get(p.id);
        if (!x) { x = { ersatz: new Map(), sonntag: new Map() }; jeP.set(p.id, x); }
        let k = 0;
        expect(planbefundeNeu(ohne, p, e.datum, da, (n) => { k += n; return true; }, stand, { neu: x })).toBe(null);
        expect(k, `${p.id} ${e.datum}`).toBeLessThanOrEqual(t.jeEinteilung + t.jePerson);
        summe += k;
      }
      expect(summe).toBeLessThanOrEqual(r.gesetzt.length * t.jeEinteilung + jeP.size * t.jePerson);
    });
    expect(r.aufwand.planbefund.verbraucht).toBeLessThanOrEqual(r.aufwand.planbefund.grenze);
  }, 120000);
  it("doppelt so großer Betrieb ohne Schichtfolge: der Lauf wird fertig, keine Stelle mit Grund „aufwand“ (vorher 928 gesetzt, 93 Stellen „aufwand“); knappes Budget bleibt fail-closed", () => {
    const m = synthetischerBetrieb("klinik", { frei: true, faktor: 2 });
    const q = planqualitaet(m, MESS_YM, { sollOrientiert: true });
    expect(q.status).toBe("ok");
    expect(q.gruende.aufwand || 0).toBe(0);
    expect(q.gesetzt).toBeGreaterThan(1700);
    expect(q.nachher.fehlt).toBeLessThan(q.vorher.fehlt / 10);
    expect(q.aufwand.planbefund.verbraucht).toBeLessThanOrEqual(q.aufwand.planbefund.grenze);
    const np = mh(() => nachpruefen(m, { ...m, abweichungen: q.ergebnis.abweichungen }, q.ergebnis.gesetzt, neuesVorgabenBudget()));
    expect(np).toMatchObject({ durch: true, gesetz: 0, verdraengte: 0 });
    /* Der Erfüllungsbericht kommt auch für den großen Vorschlag zustande (vorher: „aufwand“ ab rund 1450 Einteilungen). */
    const b = mh(() => erfuellungsbericht(m, q.ergebnis));
    expect(b.ok, JSON.stringify(b).slice(0, 200)).toBe(true);
    expect(q.gesetzt).toBeLessThanOrEqual(UEBERNAHME_GRENZE.eintraege);
    /* Knappes Budget der Planbefunde: weniger Einteilungen, Grund „aufwand“, Verbrauch nie über der Grenze; ein zweiter Lauf auf dem
       übernommenen Stand setzt fort (der Bestand bleibt, es kommt nur dazu). */
    const knapp = planqualitaet(m, MESS_YM, { sollOrientiert: true, planbefundAufwand: 12000000 });
    expect(knapp.status).toBe("ok");
    expect(knapp.gruende.aufwand).toBeGreaterThan(0);
    expect(knapp.gesetzt).toBeLessThan(q.gesetzt);
    expect(knapp.aufwand.planbefund.verbraucht).toBeLessThanOrEqual(12000000);
    const weiter = planqualitaet({ ...m, abweichungen: knapp.ergebnis.abweichungen }, MESS_YM, { sollOrientiert: true, planbefundAufwand: 12000000 });
    expect(weiter.status).toBe("ok");
    expect(weiter.gesetzt).toBeGreaterThan(0);
    expect(weiter.nachher.fehlt).toBeLessThan(knapp.nachher.fehlt);
    for (const [k, v] of Object.entries(knapp.ergebnis.abweichungen)) expect(weiter.ergebnis.abweichungen[k], k).toBe(v);
  }, 240000);
});

describe("8b. Höchstzahl je Vorschlag und Betrieb mit Postendienst", () => {
  it("ein Vorschlag hat nie mehr Einteilungen, als eine Übernahme annimmt; der Text zum Grund „aufwand“ nennt den Weg weiter", () => {
    expect(PLANER_EINTEILUNGEN_HOECHST).toBe(UEBERNAHME_GRENZE.eintraege);
    const quelle = readFileSync(path.join(WURZEL, "server", "lib", "engine", "planer.mjs"), "utf8");
    /* Aufbau (Stelle, Blockfortsetzung) und gezieltes Umbesetzen (pruefungen/intelligence-planer-umbesetzen.test.js). */
    expect(quelle.match(/eigene\.size >= PLANER_EINTEILUNGEN_HOECHST/g).length).toBe(3);
    expect(quelle).toContain("eigene.size < PLANER_EINTEILUNGEN_HOECHST");
    expect(BERICHT_STELLE_GRUND_TEXT.aufwand).toMatch(/weiterer Vorschlag/);
    const m = synthetischerBetrieb("klinik", { frei: true, faktor: 3 });
    const q = planqualitaet(m, MESS_YM, { sollOrientiert: true });
    expect(q.status).toBe("ok");
    expect(q.gesetzt).toBeGreaterThan(1500);
    expect(q.gesetzt).toBeLessThanOrEqual(PLANER_EINTEILUNGEN_HOECHST);
    expect(q.aufwand.verbraucht).toBeLessThanOrEqual(q.aufwand.grenze);
    expect(q.aufwand.planbefund.verbraucht).toBeLessThanOrEqual(q.aufwand.planbefund.grenze);
    expect(mitTagesdatum("2026-12-17", () => nachpruefen(m, { ...m, abweichungen: q.ergebnis.abweichungen }, q.ergebnis.gesetzt, neuesVorgabenBudget()))).toMatchObject({ durch: true, verdraengte: 0 });
  }, 240000);
  it("Betrieb mit Postendienst: der Vergleich der Bestandspersonen bleibt (keine Verdrängung aus der Postenbesetzung); ohne Postendienst dasselbe Ergebnis bei weniger Aufwand", () => {
    const ohne = betrieb();
    const mit = betrieb();
    /* Ein Postendienst ohne Bedarf: ändert keinen Plan, schaltet aber den Vergleich ein. */
    mit.dienstarten.push({ ...mit.dienstarten[0], id: "PO", name: "Posten", kurz: "PO", posten: true, quelle: "X-nie", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} });
    const a = plane(ohne, { sollOrientiert: true }), b = plane(mit, { sollOrientiert: true });
    expect(a.status).toBe("ok");
    expect(b.status).toBe("ok");
    expect(b.gesetzt).toEqual(a.gesetzt);
    expect(a.aufwand.verbraucht).toBeLessThan(b.aufwand.verbraucht);
    const np = mitTagesdatum(HEUTE, () => nachpruefen(mit, { ...mit, abweichungen: b.abweichungen }, b.gesetzt, neuesVorgabenBudget()));
    expect(np).toMatchObject({ durch: true, verdraengte: 0 });
  }, 120000);
});

describe("9. Takt nach dem Aufbau (Umbesetzen, Ausgleichen, Tauschen)", () => {
  it("kein Zug vergrößert den Überhang einer Person über ihren Anteil am Monat; Züge, die es täten, werden ausgelassen", () => {
    let abgelehnt = 0, verbessert = 0;
    for (const [art, frei, startwert] of [["sicherheit", false, 7], ["sicherheit", true, 7], ["klinik", false, 7], ["pflege", false, 11]]) {
      const m = synthetischerBetrieb(art, { frei, startwert });
      let d = null;
      const r = mitTagesdatum("2026-12-17", () => planeVorschlag(m, MESS_YM, { freigabe: true, sollOrientiert: true, diagnose: (x) => { d = x; } }));
      expect(r.status).toBe("ok");
      expect(d && d.takt, art).toBeTruthy();
      for (const [pid, u] of Object.entries(d.takt.ergebnis)) expect(u, `${art} ${pid}`).toBeLessThanOrEqual(d.takt.aufbau[pid] || 0);
      abgelehnt += d.takt.abgelehnt; verbessert += r.verbessert;
      /* Die Diagnose wirkt nicht auf das Ergebnis. */
      if (art === "sicherheit" && !frei) expect(mitTagesdatum("2026-12-17", () => planeVorschlag(synthetischerBetrieb(art, { frei, startwert }), MESS_YM, { freigabe: true, sollOrientiert: true })).gesetzt).toEqual(r.gesetzt);
    }
    expect(verbessert, "die Phasen nach dem Aufbau arbeiten").toBeGreaterThan(0);
    expect(abgelehnt, "der Takt greift").toBeGreaterThan(0);
  }, 240000);
  it("ohne die Option gibt es keine Diagnose und keinen Takt (wie bisher)", () => {
    let d = null;
    const r = plane(betrieb(), { diagnose: (x) => { d = x; } });
    expect(r.status).toBe("ok");
    expect(d).toBe(null);
  });
});
