/* ==========================================================================
   MEHRARBEIT IM PLANVORSCHLAG JE BETRIEB (Betreiberentscheidung, Planer Nr. 1)

   1. Grenzen (planer-mehrarbeit.mjs): gesetzlicher Durchschnitt 48 h je Woche, Vollzeitmaß und mittlere Dienstdauer des Betriebs
      ergeben die höchste einstellbare Zahl; feste Obergrenze; Standard 3; wirksamer Wert (gekürzt, wenn die Grenze sinkt).
   2. Schreibweg (ki-steuerung.mjs): nur die Leitung, nicht Demo; Stempel vom Server; Protokolleintrag; ungültige Werte und Werte über
      der Grenze des Betriebs abgewiesen; unveränderter Wert keine Änderung; unlesbarer Wert = Standard; Sicht des Betriebsrats ohne Person.
   3. Planer (engine/planer.mjs): ohne Einstellung das bisherige Ergebnis (wie maxProPerson 3); der eingestellte Wert statt der festen 3
      (0: niemand über dem Monatssoll; mehr: höchstens so viele Dienste darüber, Teilzeit anteilig); `mehrarbeit` im Ergebnis.
   4. Arbeitszeitgrenzen: auch beim höchsten Wert besteht jede Einteilung die Nachprüfung; die Planprüfung meldet keinen neuen Befund
      der Stufe Gefahr; Ruhezeit und Dienste in Folge bleiben gewahrt.
   5. Stundenkonto: Mehrarbeit nur unter der Ausgleichsgrenze; Dienste bis zum Monatssoll bleiben; Zahl der gekürzten Personen.
      Die Kontogrenze wirkt erst mit einer Einstellung des Betriebs: ohne Einstellung ändert sich kein Vorschlag (bisheriges Verhalten).
   6. Bericht und Oberfläche: Erfüllungsbericht und Schema der Antwort tragen die Angabe (Formprüfung, nichts je Person); Text des
      Berichts; Abschnitt in den Planer-Einstellungen (Wert, Grenzen, Wirkung; Knöpfe nur für die Leitung).
   Nur erfundene Daten. Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-planer-mehrarbeit.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { planeVorschlag, nachpruefen } from "../server/lib/engine/planer.mjs";
import { MEHRARBEIT, mehrarbeitGrenzen, mehrarbeitWirksam, mehrarbeitWertOk, mittlereDienstdauer } from "../server/lib/planer-mehrarbeit.mjs";
import { kiSteuerungZusammen, kiSteuerungLesen, kiSteuerungSicht, KI_RECHTE } from "../server/lib/ki-steuerung.mjs";
import { erfuellungsbericht } from "../server/lib/engine/erfuellungsbericht.mjs";
import { berichtFuerAntwort } from "../server/lib/planer-aktion.mjs";
import { sollStunden, istStunden, kontoPrognose, personTag } from "../server/lib/engine/plan.mjs";
import { vertragsstundenMonat } from "../server/lib/monatssoll.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";
import { VORGABEN_WIRKUNG_GRENZE } from "../server/lib/vorgaben.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { dauer } from "../server/lib/schutzpruefung.mjs";
import { berichtAnzeige, mehrarbeitText } from "../src/lib/planer-bericht.js";
import { planerMehrarbeitZustand, planerZustand, MEHRARBEIT_TEXTE } from "../src/lib/planer-oberflaeche.js";
import { PlanerSteuerungAnsicht } from "../src/ansichten/planer-steuerung.jsx";
import { kiAbsichtAnwenden, kiSteuerungBestaetigt } from "../src/lib/ki-steuerung-aktionen.js";

const T0 = "2026-11-28T10:00:00.000Z";
const FREI = { betrieb: { an: true, am: T0, vonRolle: "leitung" }, betriebsratFrage: { antwort: "nein", am: T0, vonRolle: "leitung" }, planerSchalter: { an: true, am: T0, vonRolle: "leitung" } };
const YM = "2027-03", HEUTE = "2027-02-15";
const LEIT = { rolle: "leitung", person: "L1" };

/** Zehn Personen ohne Schichtfolge (Springer), Eintritt am Monatsersten (das Konto beginnt mit dem Übertrag), acht mit 40 h, zwei mit 20 h; Bedarf je Tag 5 Früh, 3 Spät, 1 Nacht (279 Besetzungen):
    mehr, als das Monatssoll aller hergibt — die Mehrarbeit entscheidet, wie viel offen bleibt. */
function betrieb({ mehrarbeit, ausgleichGrenze, uebertrag = 0 } = {}) {
  const m = baueLeerenBetrieb({ name: "Mehrarbeitsbetrieb", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" }).mandanten[0];
  const e = m.einheiten[0].id;
  m.personen = Array.from({ length: 10 }, (_, i) => ({ id: `p${String(i).padStart(2, "0")}`, vorname: "Test", nachname: `Person${i}`, geburtstag: "1985-05-05", eintritt: "2027-03-01",
    zugehoerigkeit: [{ einheitId: e, ab: "2027-03-01" }], wochenstunden: i < 8 ? 40 : 20, status: "aktiv", qualifikationen: [], springer: true,
    stundenuebertrag: typeof uebertrag === "function" ? uebertrag(i) : uebertrag }));
  const bedarf = [5, 3, 1];
  m.dienstarten.forEach((d, k) => { d.mindest = { mo_do: bedarf[k], fr: bedarf[k], sa: bedarf[k], so: bedarf[k] }; });
  m.abwesenheiten = [];
  m.einstellungen.kiSteuerung = structuredClone(FREI);
  if (mehrarbeit !== undefined) m.einstellungen.kiSteuerung.planerMehrarbeit = { dienste: mehrarbeit, am: T0, vonRolle: "leitung" };
  if (ausgleichGrenze !== undefined) m.einstellungen.ausgleichGrenze = ausgleichGrenze;
  return m;
}
const plane = (m, opt = {}) => mitTagesdatum(HEUTE, () => planeVorschlag(m, YM, { freigabe: true, sollOrientiert: true, ...opt }));
const jePerson = (r) => { const z = {}; for (const g of r.gesetzt) z[g.personId] = (z[g.personId] || 0) + 1; return z; };
/** Stunden über dem Monatssoll je Person mit dem Vorschlag. */
const ueberSoll = (m, r) => mitTagesdatum(HEUTE, () => {
  const s = { ...m, abweichungen: r.abweichungen };
  return Object.fromEntries(m.personen.map((p) => [p.id, Math.round((istStunden(s, p, YM).gesamt - sollStunden(s, p, YM)) * 100) / 100]));
});

describe("1. Grenzen der Einstellung", () => {
  it("Standard 3, feste Obergrenze 10, gesetzlicher Durchschnitt 48 h", () => {
    expect(MEHRARBEIT).toEqual({ standard: 3, hoechst: 10, gesetzWoche: 48 });
  });
  it("höchste einstellbare Zahl = (48 − Wochenstunden) · 52/12 / mittlere Dienstdauer, abgerundet", () => {
    const m = betrieb();
    const mittel = mittlereDienstdauer(m);
    expect(mittel).toBeGreaterThan(0);
    const g = mehrarbeitGrenzen({ ...m, einstellungen: { ...m.einstellungen, sollWochenstunden: 40 } });
    expect(g).toMatchObject({ wochenstunden: 40, gesetzWoche: 48, stundenJeMonat: 34.67, standard: 3 });
    expect(g.hoechst).toBe(Math.floor(8 * 52 / 12 / mittel));
    const acht = { ...m, dienstarten: m.dienstarten.map((d) => ({ ...d, start: "06:00", ende: "14:30", pause: 30 })) };
    expect(mehrarbeitGrenzen({ ...acht, einstellungen: { sollWochenstunden: 40 } }).hoechst).toBe(4);       // 34,67 h / 8 h
    expect(mehrarbeitGrenzen({ ...acht, einstellungen: { sollWochenstunden: 38.5 } }).hoechst).toBe(5);     // 41,17 h / 8 h
    expect(mehrarbeitGrenzen({ ...acht, einstellungen: { sollWochenstunden: 48 } }).hoechst).toBe(0);
    expect(mehrarbeitGrenzen({ ...acht, einstellungen: { sollWochenstunden: 20 } }).hoechst).toBe(10);      // feste Obergrenze
    const zwoelf = { ...m, dienstarten: m.dienstarten.map((d) => ({ ...d, start: "06:00", ende: "18:45", pause: 45 })) };
    expect(mehrarbeitGrenzen({ ...zwoelf, einstellungen: { sollWochenstunden: 40 } }).hoechst).toBe(2);     // 34,67 h / 12 h
  });
  it("archivierte Dienstarten und Rufbereitschaft zählen nicht zur mittleren Dauer; ohne Dienstart die feste Obergrenze", () => {
    const m = betrieb();
    const mittel = mittlereDienstdauer(m);
    const mit = { ...m, dienstarten: [...m.dienstarten, { ...m.dienstarten[0], id: "alt", start: "00:00", ende: "23:00", pause: 0, archiviert: true },
      { ...m.dienstarten[0], id: "ruf", start: "00:00", ende: "23:00", pause: 0, rufbereitschaft: true }] };
    expect(mittlereDienstdauer(mit)).toBe(mittel);
    expect(mehrarbeitGrenzen({ dienstarten: [], einstellungen: {} })).toMatchObject({ hoechst: 10, mittlereDauer: 0, wochenstunden: 40, ausgleichGrenze: 40 });
    expect(mehrarbeitGrenzen(null).hoechst).toBe(10);
  });
  it("wirksamer Wert: ohne Einstellung der Standard; eine Einstellung gilt höchstens bis zur Grenze des Betriebs", () => {
    const m = betrieb();
    const g = mehrarbeitGrenzen(m);
    expect(mehrarbeitWirksam(m, null)).toMatchObject({ dienste: 3, quelle: "standard", gekuerzt: false });
    expect(mehrarbeitWirksam(m, undefined).quelle).toBe("standard");
    expect(mehrarbeitWirksam(m, 0)).toMatchObject({ dienste: 0, quelle: "einstellung", gekuerzt: false });
    expect(mehrarbeitWirksam(m, g.hoechst)).toMatchObject({ dienste: g.hoechst, quelle: "einstellung", gekuerzt: false });
    if (g.hoechst < 10) expect(mehrarbeitWirksam(m, 10)).toMatchObject({ dienste: g.hoechst, quelle: "einstellung", gekuerzt: true });
    for (const kaputt of [-1, 1.5, 11, "3", NaN, true, {}]) {
      expect(mehrarbeitWertOk(kaputt), String(kaputt)).toBe(false);
      expect(mehrarbeitWirksam(m, kaputt), String(kaputt)).toMatchObject({ dienste: 3, quelle: "standard" });
    }
  });
});

describe("2. Schreibweg: nur die Leitung, serverseitig geprüft, mit Protokoll", () => {
  const alt = () => { const m = betrieb(); return { ...m, einstellungen: { ...m.einstellungen, kiSteuerung: undefined } }; };
  const mit = (basis, w) => ({ ...basis, einstellungen: { ...basis.einstellungen, kiSteuerung: { ...(basis.einstellungen.kiSteuerung || {}), planerMehrarbeit: w } } });
  it("die Leitung setzt den Wert: Stempel vom Server (nie aus der Anfrage), Protokolleintrag mit Art, Ziel, Wert, Wann, Rolle, Wer", () => {
    const a = alt();
    const r = kiSteuerungZusammen(a, mit(a, { dienste: 2, am: "gefälscht", vonPerson: "X", vonRolle: "betreiber" }), LEIT, { jetzt: T0 });
    expect(r.grund).toBeUndefined();
    const ks = r.mandant.einstellungen.kiSteuerung;
    expect(ks.planerMehrarbeit).toEqual({ dienste: 2, am: T0, vonRolle: "leitung", vonPerson: "L1" });
    expect(ks.protokoll).toEqual([{ art: "planer-mehrarbeit", ziel: "planer", wert: 2, am: T0, vonRolle: "leitung", vonPerson: "L1" }]);
    expect(kiSteuerungLesen(r.mandant.einstellungen).planerMehrarbeit.dienste).toBe(2);
    /* Derselbe Wert noch einmal: keine Änderung, kein zweiter Eintrag. */
    const gleich = kiSteuerungZusammen(r.mandant, mit(r.mandant, { dienste: 2 }), LEIT, { jetzt: "2026-12-01T00:00:00.000Z" });
    expect(gleich.mandant.einstellungen.kiSteuerung).toEqual(ks);
    /* Ein neuer Wert: zweiter Eintrag, der alte bleibt im Protokoll. */
    const neu = kiSteuerungZusammen(r.mandant, mit(r.mandant, { dienste: 0 }), LEIT, { jetzt: "2026-12-01T00:00:00.000Z" });
    expect(neu.mandant.einstellungen.kiSteuerung.planerMehrarbeit.dienste).toBe(0);
    expect(neu.mandant.einstellungen.kiSteuerung.protokoll.map((x) => [x.art, x.wert])).toEqual([["planer-mehrarbeit", 2], ["planer-mehrarbeit", 0]]);
  });
  it("jede andere Rolle und die Demo ändern nichts (der gespeicherte Wert bleibt)", () => {
    expect(KI_RECHTE.leitung).toContain("planerMehrarbeit");
    expect(KI_RECHTE.betriebsrat).not.toContain("planerMehrarbeit");
    const a = alt();
    for (const rolle of ["planer", "betriebsrat", "schichtverantwortung", "mitarbeiter", "kunde", "betreiber"]) {
      const r = kiSteuerungZusammen(a, mit(a, { dienste: 5 }), { rolle, person: "x" }, { jetzt: T0 });
      expect(r.mandant && r.mandant.einstellungen.kiSteuerung, rolle).toBeUndefined();
    }
    expect(kiSteuerungZusammen(a, mit(a, { dienste: 5 }), { ...LEIT, demo: true }, { jetzt: T0 }).mandant.einstellungen.kiSteuerung, "Demo").toBeUndefined();
    const gesetzt = kiSteuerungZusammen(a, mit(a, { dienste: 2 }), LEIT, { jetzt: T0 }).mandant;
    const planer = kiSteuerungZusammen(gesetzt, mit(gesetzt, { dienste: 4 }), { rolle: "planer", person: "P1" }, { jetzt: T0 });
    expect(planer.mandant.einstellungen.kiSteuerung.planerMehrarbeit.dienste).toBe(2);
  });
  it("ungültige Werte werden abgewiesen (Grund), nichts wird gespeichert", () => {
    const a = alt();
    for (const w of [{ dienste: -1 }, { dienste: 1.5 }, { dienste: 11 }, { dienste: "3" }, { dienste: null }, 3, "3", [3]])
      expect(kiSteuerungZusammen(a, mit(a, w), LEIT, { jetzt: T0 }).grund, JSON.stringify(w)).toContain("Mehrarbeit");
  });
  it("ein Wert über der Grenze des Betriebs wird abgewiesen; an der Grenze angenommen", () => {
    const a = alt();
    const g = mehrarbeitGrenzen(a).hoechst;
    expect(g).toBeLessThan(10);
    expect(kiSteuerungZusammen(a, mit(a, { dienste: g }), LEIT, { jetzt: T0 }).mandant.einstellungen.kiSteuerung.planerMehrarbeit.dienste).toBe(g);
    const r = kiSteuerungZusammen(a, mit(a, { dienste: g + 1 }), LEIT, { jetzt: T0 });
    expect(r.grund).toContain(`höchstens ${g} `);
    expect(r.grund).toContain("§ 3 ArbZG");
    /* Die Grenze folgt dem Betrieb, wie er gespeichert wird: mit kürzeren Diensten in derselben Anfrage steigt sie. */
    const kurz = { ...a, dienstarten: a.dienstarten.map((d) => ({ ...d, start: "08:00", ende: "12:00", pause: 0 })) };
    expect(kiSteuerungZusammen(a, mit(kurz, { dienste: g + 1 }), LEIT, { jetzt: T0 }).grund).toBeUndefined();
  });
  it("unlesbarer gespeicherter Wert: gilt als nicht vorhanden (Standard), sperrt nichts", () => {
    for (const kaputt of [{ dienste: 99, am: T0 }, { dienste: 2 }, "viel", 7, null]) {
      const m = betrieb();
      m.einstellungen.kiSteuerung.planerMehrarbeit = kaputt;
      expect(kiSteuerungLesen(m.einstellungen).planerMehrarbeit, JSON.stringify(kaputt)).toBeNull();
      const r = plane(m);
      expect(r.status).toBe("ok");
      expect(r.mehrarbeit).toMatchObject({ dienste: 3, quelle: "standard" });
      expect(planerMehrarbeitZustand(m)).toMatchObject({ dienste: 3, quelle: "standard", unlesbar: true });
    }
  });
  it("Sicht des Betriebsrats: Wert ohne Personenkennung", () => {
    const a = alt();
    const r = kiSteuerungZusammen(a, mit(a, { dienste: 2 }), LEIT, { jetzt: T0 });
    expect(kiSteuerungSicht(r.mandant.einstellungen, "betriebsrat").kiSteuerung.planerMehrarbeit).toEqual({ dienste: 2, am: T0, vonRolle: "leitung" });
    expect(kiSteuerungSicht(r.mandant.einstellungen, "mitarbeiter").kiSteuerung).toBeUndefined();
  });
  it("Oberfläche: die Absicht wird auf den Stand gelegt und am Serverstand bestätigt", () => {
    expect(kiAbsichtAnwenden({ planerModus: { modus: "knopfdruck" } }, { planerMehrarbeit: { dienste: 4 } })).toEqual({ planerModus: { modus: "knopfdruck" }, planerMehrarbeit: { dienste: 4 } });
    expect(kiSteuerungBestaetigt({ planerMehrarbeit: { dienste: 4 } }, { planerMehrarbeit: { dienste: 4, am: T0 } })).toBe(true);
    expect(kiSteuerungBestaetigt({ planerMehrarbeit: { dienste: 4 } }, { planerMehrarbeit: { dienste: 3, am: T0 } })).toBe(false);
    expect(kiSteuerungBestaetigt({ planerMehrarbeit: { dienste: 4 } }, {})).toBe(false);
  });
});

describe("3. Der Planer nutzt den eingestellten Wert", () => {
  const standard = plane(betrieb());
  it("ohne Einstellung: dasselbe Ergebnis wie mit der bisherigen festen Zahl (maxProPerson 3)", () => {
    const fest = plane(betrieb(), { maxProPerson: 3 });
    expect(standard.status).toBe("ok");
    expect(standard.gesetzt).toEqual(fest.gesetzt);
    expect(standard.offen).toEqual(fest.offen);
    expect(standard.kapazitaet).toEqual(fest.kapazitaet);
    expect(standard.mehrarbeit).toEqual({ dienste: 3, quelle: "standard", kontoGrenze: null, kontoGekuerzt: 0 });
    expect(fest.mehrarbeit).toEqual({ dienste: 3, quelle: "aufruf", kontoGrenze: null, kontoGekuerzt: 0 });
    /* Einstellung 3 ausdrücklich: gleich. */
    const drei = plane(betrieb({ mehrarbeit: 3 }));
    expect(drei.gesetzt).toEqual(standard.gesetzt);
    expect(drei.mehrarbeit).toEqual({ dienste: 3, quelle: "einstellung", kontoGrenze: 40, kontoGekuerzt: 0 });
  });
  it("0: niemand wird über sein Monatssoll hinaus eingeteilt; Kapazität „höchstens“ = „bis Soll“", () => {
    const m = betrieb({ mehrarbeit: 0 });
    const r = plane(m);
    expect(r.status).toBe("ok");
    expect(r.mehrarbeit).toMatchObject({ dienste: 0, quelle: "einstellung" });
    expect(r.kapazitaet.hoechstens).toBe(r.kapazitaet.bisSoll);
    expect(r.gesetzt.length).toBeLessThanOrEqual(r.kapazitaet.bisSoll);
    for (const [pid, h] of Object.entries(ueberSoll(m, r))) expect(h, pid).toBeLessThanOrEqual(0);
    expect(r.gesetzt.length).toBeLessThan(standard.gesetzt.length);
  });
  it("mehr Mehrarbeit: mehr Einteilungen, weniger offen; je Person höchstens Soll-Dienste + Wert (Teilzeit anteilig)", () => {
    const zahlen = [];
    for (const n of [0, 1, 2, 3, 4]) {
      const m = betrieb({ mehrarbeit: n });
      expect(mehrarbeitGrenzen(m).hoechst).toBeGreaterThanOrEqual(4);
      const r = plane(m);
      expect(r.status).toBe("ok");
      expect(r.mehrarbeit.dienste).toBe(n);
      zahlen.push(r.gesetzt.length);
      const mittel = mittlereDienstdauer(m);
      const je = jePerson(r);
      for (const p of m.personen) {
        const soll = mitTagesdatum(HEUTE, () => sollStunden(m, p, YM));
        const bisSoll = Math.floor(soll / mittel + 1e-9);
        const ueber = n === 0 ? 0 : Math.max(1, Math.round(n * soll / mitTagesdatum(HEUTE, () => sollStunden(m, m.personen[0], YM))));
        expect(je[p.id] || 0, `${p.id} bei ${n}`).toBeLessThanOrEqual(bisSoll + ueber);
      }
      expect(r.kapazitaet.hoechstens - r.kapazitaet.bisSoll).toBe(n === 0 ? 0 : 8 * n + 2 * Math.max(1, Math.round(n / 2)));
    }
    for (let i = 1; i < zahlen.length; i++) expect(zahlen[i], `Wert ${i}`).toBeGreaterThan(zahlen[i - 1]);
  });
  it("anteilige Mehrarbeit folgt den Vertragsstunden: ohne Modell gleich dem Monatssoll; ein Soll nach Schichtfolge über den Vertragsstunden verschiebt den Anteil der anderen nicht", () => {
    const m = betrieb();
    for (const p of m.personen) expect(vertragsstundenMonat(m, p, YM), p.id).toBe(mitTagesdatum(HEUTE, () => sollStunden(m, p, YM)));
    expect(vertragsstundenMonat(m, { ...m.personen[0], wochenstunden: 0 }, YM)).toBe(0);
    /* Eine Person bekommt eine Schichtfolge, deren Dienste im März gehäuft liegen (Soll über den Vertragsstunden): Die Kapazität der
       Teilzeitkräfte (20 h, Anteil 2 von 3) bleibt, wie sie ohne die Folge ist. */
    const basis = plane(betrieb(), { zuege: 0 });
    const mf = betrieb();
    mf.zyklus = { tage: Array.from({ length: 28 }, (_, i) => (i < 20 ? mf.dienstarten[0].id : "-")) };   // 20 Dienste am Stück, 8 Tage frei: im März 22 Solltage
    mf.anker = "2027-03-01";
    mf.personen[9] = { ...mf.personen[9], springer: false, wochenstunden: 40 };
    const pf = mf.personen[9];
    const sollFolge = mitTagesdatum(HEUTE, () => sollStunden(mf, pf, YM));
    expect(sollFolge, "Soll nach Folge über den Vertragsstunden").toBeGreaterThan(vertragsstundenMonat(mf, pf, YM));
    const rf = plane(mf, { zuege: 0 });
    expect(rf.status).toBe("ok");
    const mittel = mittlereDienstdauer(mf);
    const soll8 = mitTagesdatum(HEUTE, () => sollStunden(mf, mf.personen[8], YM));
    const bisSoll8 = Math.floor(soll8 / mittel + 1e-9);
    /* Teilzeit 20 h: Anteil round(3 · 20/40) = 2 Dienste, mit und ohne die Folge der anderen Person. */
    expect(jePerson(basis).p08).toBe(bisSoll8 + 2);
    expect(jePerson(rf).p08).toBe(bisSoll8 + 2);
  });
  it("Option des Aufrufs geht vor (Prüfungen, Messung); ungültige Option: nichts gerechnet", () => {
    const m = betrieb({ mehrarbeit: 4 });
    expect(plane(m, { mehrarbeit: 1 }).mehrarbeit).toMatchObject({ dienste: 1, quelle: "aufruf" });
    for (const kaputt of [-1, 1.5, 11, "2", NaN]) expect(plane(m, { mehrarbeit: kaputt }).status, String(kaputt)).toBe("ungueltig");
  });
  it("ohne die Option sollOrientiert: keine Angabe, die Einstellung wirkt nicht (fester Weg wie bisher)", () => {
    const a = mitTagesdatum(HEUTE, () => planeVorschlag(betrieb({ mehrarbeit: 0 }), YM, { freigabe: true }));
    const b = mitTagesdatum(HEUTE, () => planeVorschlag(betrieb(), YM, { freigabe: true }));
    expect(a.mehrarbeit).toBeUndefined();
    expect(a.gesetzt).toEqual(b.gesetzt);
  });
  it("gespeicherter Wert über der heutigen Grenze des Betriebs: der Planer rechnet mit der Grenze", () => {
    const m = betrieb({ mehrarbeit: 10 });
    const g = mehrarbeitGrenzen(m).hoechst;
    expect(g).toBeLessThan(10);
    expect(plane(m).mehrarbeit).toMatchObject({ dienste: g, quelle: "einstellung" });
  });
});

describe("4. Arbeitszeitgrenzen bleiben gewahrt, auch beim höchsten Wert", () => {
  const m = betrieb({ ausgleichGrenze: 400 });
  const hoechst = mehrarbeitGrenzen(m).hoechst;
  m.einstellungen.kiSteuerung.planerMehrarbeit = { dienste: hoechst, am: T0, vonRolle: "leitung" };
  const r = plane(m);
  it("der Vorschlag besteht die Nachprüfung jeder Einteilung; kein Gesetzesbefund", () => {
    expect(r.status).toBe("ok");
    expect(r.mehrarbeit).toMatchObject({ dienste: hoechst, kontoGekuerzt: 0 });
    expect(r.rang.gesetz).toBe(0);
    const np = mitTagesdatum(HEUTE, () => nachpruefen(m, { ...m, abweichungen: r.abweichungen }, r.gesetzt, neuesVorgabenBudget(VORGABEN_WIRKUNG_GRENZE.aufwand)));
    expect(np).toMatchObject({ durch: true, gesetz: 0 });
  });
  it("Planprüfung des Monats mit dem Vorschlag: keine Befunde zu Ruhezeit, Diensten in Folge, Nachtfolge, Tagesgrenze, Sonntagsruhe, Ersatzruhe", () => {
    const s = { ...m, abweichungen: r.abweichungen };
    const befunde = mitTagesdatum(HEUTE, () => pruefen(s, `${YM}-01`, `${YM}-31`));
    /* „Freie Sonntage knapp“ (Warnung) ist ein Hinweis auf das Jahr, kein Verstoß; verletzt (Gefahr) darf nichts sein. */
    const arten = new Set(befunde.filter((b) => b.schwere === "danger" || (b.schwere === "warn" && b.art !== "sonntagsfrei")).map((b) => b.art));
    for (const art of ["ruhezeit", "folge", "nachtfolge", "tagesgrenze", "sonntagsfrei", "ersatzruhe", "ueberlappung"]) expect(arten.has(art), art).toBe(false);
  });
  it("je Person: nie mehr als ein Dienst am Tag, höchstens maxFolge Dienste in Folge, in keiner Kalenderwoche mehr als 60 Stunden", () => {
    const s = { ...m, abweichungen: r.abweichungen };
    const maxFolge = Number(m.einstellungen.maxFolge) || 6;
    mitTagesdatum(HEUTE, () => {
      for (const p of m.personen) {
        let folge = 0, woche = 0;
        for (let i = 1; i <= 31; i++) {
          const d = `${YM}-${String(i).padStart(2, "0")}`;
          const id = personTag(s, p, d).dienstId;
          folge = id ? folge + 1 : 0;
          expect(folge, `${p.id} ${d}`).toBeLessThanOrEqual(maxFolge);
          if (new Date(`${d}T00:00:00Z`).getUTCDay() === 1) woche = 0;
          if (id) woche += dauer(m.dienstarten.find((x) => x.id === id));
          expect(woche, `${p.id} Woche bis ${d}`).toBeLessThanOrEqual(60);
        }
      }
    });
  });
});

describe("5. Ausgleichsgrenze des Stundenkontos", () => {
  it("Konto schon über der Grenze: keine Mehrarbeit, Dienste bis zum Monatssoll bleiben", () => {
    /* Übertrag 50 h bei den ersten vier Personen, Grenze 40 h. */
    const m = betrieb({ mehrarbeit: 3, uebertrag: (i) => (i < 4 ? 50 : 0) });
    const konto = mitTagesdatum(HEUTE, () => kontoPrognose(m, m.personen[0], YM));
    expect(typeof konto).toBe("number");
    const r = plane(m);
    expect(r.status).toBe("ok");
    expect(r.mehrarbeit).toEqual({ dienste: 3, quelle: "einstellung", kontoGrenze: 40, kontoGekuerzt: 4 });
    const ueber = ueberSoll(m, r), je = jePerson(r);
    for (const p of m.personen.slice(0, 4)) { expect(ueber[p.id], p.id).toBeLessThanOrEqual(0); expect(je[p.id], p.id).toBeGreaterThan(15); }
    /* Die anderen bekommen ihre Mehrarbeit. */
    expect(Math.max(...m.personen.slice(4, 8).map((p) => ueber[p.id]))).toBeGreaterThan(0);
    /* Vergleich ohne Übertrag: mehr Einteilungen. */
    expect(plane(betrieb()).gesetzt.length).toBeGreaterThan(r.gesetzt.length);
  });
  it("ohne Einstellung des Betriebs: bisheriges Verhalten, das Konto begrenzt nichts (derselbe Vorschlag wie mit der festen Zahl)", () => {
    const m = betrieb({ uebertrag: (i) => (i < 4 ? 50 : 0) });
    const r = plane(m), fest = plane(betrieb({ uebertrag: (i) => (i < 4 ? 50 : 0) }), { maxProPerson: 3 });
    expect(r.mehrarbeit).toEqual({ dienste: 3, quelle: "standard", kontoGrenze: null, kontoGekuerzt: 0 });
    expect(r.gesetzt).toEqual(fest.gesetzt);
    expect(r.gesetzt.length).toBeGreaterThan(plane(betrieb({ mehrarbeit: 3, uebertrag: (i) => (i < 4 ? 50 : 0) })).gesetzt.length);
  });
  it("Konto knapp unter der Grenze: nur so viele Dienste, wie darunter bleiben; das Konto am Monatsende übersteigt die Grenze nicht", () => {
    for (const grenze of [10, 20, 40]) {
      const m = betrieb({ ausgleichGrenze: grenze, mehrarbeit: 4 });
      const r = plane(m);
      expect(r.status).toBe("ok");
      expect(r.mehrarbeit.kontoGrenze).toBe(grenze);
      const s = { ...m, abweichungen: r.abweichungen };
      const mittel = mittlereDienstdauer(m), laengste = Math.max(...m.dienstarten.map((d) => dauer(d)));
      mitTagesdatum(HEUTE, () => {
        for (const p of m.personen) {
          const vorher = kontoPrognose(m, p, YM), nachher = kontoPrognose(s, p, YM);
          /* Nur wer Mehrarbeit bekam (Konto über dem Stand „Soll erfüllt“), ist gebunden. */
          /* Der Planer zählt in Diensten mittlerer Dauer: zulässig ist die Abweichung der längeren Dienste vom Mittel. */
          const eigene = r.gesetzt.filter((g) => g.personId === p.id).length;
          if (eigene && nachher > vorher) expect(nachher, `${p.id} bei Grenze ${grenze}`).toBeLessThanOrEqual(grenze + eigene * (laengste - mittel) + 0.06);
        }
      });
      if (grenze === 10) expect(r.mehrarbeit.kontoGekuerzt).toBeGreaterThan(0);
    }
  });
  it("höhere Ausgleichsgrenze des Betriebs: die Kürzung entfällt", () => {
    const m = betrieb({ mehrarbeit: 3, uebertrag: 50, ausgleichGrenze: 200 });
    expect(plane(m).mehrarbeit).toMatchObject({ kontoGrenze: 200, kontoGekuerzt: 0 });
  });
});

describe("6. Bericht und Oberfläche", () => {
  const m = betrieb({ mehrarbeit: 2, uebertrag: (i) => (i === 0 ? 60 : 0) });
  const r = plane(m);
  it("Erfüllungsbericht: die Angabe steht in der Zusammenfassung; falsche Form fällt weg; nichts je Person", () => {
    const b = mitTagesdatum(HEUTE, () => erfuellungsbericht(m, r));
    expect(b.zusammenfassung.mehrarbeit).toEqual({ dienste: 2, quelle: "einstellung", kontoGrenze: 40, kontoGekuerzt: 1 });
    for (const falsch of [null, 2, {}, { ...r.mehrarbeit, dienste: -1 }, { ...r.mehrarbeit, dienste: 99 }, { ...r.mehrarbeit, quelle: "p00" }, { ...r.mehrarbeit, kontoGrenze: "40" }, { ...r.mehrarbeit, kontoGekuerzt: 1.5 }]) {
      const bx = mitTagesdatum(HEUTE, () => erfuellungsbericht(m, { ...r, mehrarbeit: falsch }));
      expect(bx.zusammenfassung.mehrarbeit, JSON.stringify(falsch)).toBeUndefined();
    }
    const bz = mitTagesdatum(HEUTE, () => erfuellungsbericht(m, { ...r, mehrarbeit: { ...r.mehrarbeit, jePerson: { p00: 0 } } }));
    expect(bz.zusammenfassung.mehrarbeit).toEqual(r.mehrarbeit);
  });
  it("Schema der Antwort: die Angabe geht durch; ein Wert mit falscher Form macht den Bericht ungültig", () => {
    const a = mitTagesdatum(HEUTE, () => berichtFuerAntwort(m, r));
    expect(a.bericht.zusammenfassung.mehrarbeit).toEqual(r.mehrarbeit);
    const falsch = mitTagesdatum(HEUTE, () => berichtFuerAntwort(m, r, (mm, e) => { const b = erfuellungsbericht(mm, e); b.zusammenfassung.mehrarbeit = { ...b.zusammenfassung.mehrarbeit, quelle: "Frau Beispiel" }; return b; }));
    expect(falsch.bericht).toBeNull();
  });
  it("Text des Berichts nennt die verwendete Grenze, ihre Quelle und die Kürzung durch das Stundenkonto", () => {
    expect(mehrarbeitText({ dienste: 3, quelle: "standard", kontoGrenze: null, kontoGekuerzt: 0 })).toMatch(/Standard, im Betrieb nichts eingestellt\)\. Die Ausgleichsgrenze des Stundenkontos begrenzt die Mehrarbeit erst, wenn der Betrieb sie einstellt\. Jede/);
    expect(mehrarbeitText({ dienste: 3, quelle: "einstellung", kontoGrenze: 40, kontoGekuerzt: 0 })).toBe("Mehrarbeit: Der Vorschlag teilt eine Vollzeitkraft höchstens 3 Dienste über ihr Monatssoll hinaus ein, Teilzeit anteilig (Einstellung des Betriebs). Die Ausgleichsgrenze des Stundenkontos (40 h) kürzt dabei bei niemandem. Jede Einteilung besteht unabhängig davon die Regelprüfung (Ruhezeit, Tages- und Wochengrenzen, Dienste in Folge).");
    expect(mehrarbeitText({ dienste: 1, quelle: "einstellung", kontoGrenze: 37.5, kontoGekuerzt: 2 })).toMatch(/höchstens 1 Dienst über.*Einstellung des Betriebs.*Bei 2 Personen begrenzt die Ausgleichsgrenze des Stundenkontos \(37,5 h\)/);
    expect(mehrarbeitText({ dienste: 0, quelle: "einstellung", kontoGrenze: 40, kontoGekuerzt: 0 })).toMatch(/teilt niemanden über das Monatssoll hinaus ein \(Einstellung des Betriebs\)\. Jede/);
    for (const k of [null, {}, { dienste: 3 }, { dienste: "3", quelle: "standard", kontoGrenze: 40, kontoGekuerzt: 0 }, { dienste: 3, quelle: "x", kontoGrenze: 40, kontoGekuerzt: 0 }])
      expect(mehrarbeitText(k), JSON.stringify(k)).toBe(null);
    const a = mitTagesdatum(HEUTE, () => berichtFuerAntwort(m, r));
    const anzeige = berichtAnzeige(a.bericht, null, m, YM);
    expect(anzeige.verfuegbar).toBe(true);
    expect(anzeige.notizen.some((n) => n.startsWith("Mehrarbeit: Der Vorschlag teilt eine Vollzeitkraft höchstens 2 Dienste") && n.includes("Bei 1 Person begrenzt"))).toBe(true);
  });
  it("Einstellungen: Wert, Grenzen und Wirkung stehen als Text da; Knöpfe 0 bis zur Grenze nur für die Leitung", () => {
    const zm = planerMehrarbeitZustand(m);
    const g = mehrarbeitGrenzen(m);
    expect(zm).toMatchObject({ dienste: 2, quelle: "einstellung", gekuerzt: false, unlesbar: false, hoechst: g.hoechst, wertText: "2 Dienste" });
    expect(zm.werte).toEqual(Array.from({ length: g.hoechst + 1 }, (_, i) => i));
    expect(zm.grenzen[0]).toContain("§ 3 ArbZG");
    expect(zm.grenzen[1]).toContain("Ausgleichsgrenze von 40 Stunden");
    expect(planerMehrarbeitZustand(betrieb()).wertText).toBe(`3 Dienste (${MEHRARBEIT_TEXTE.standard})`);
    expect(planerMehrarbeitZustand(betrieb()).grenzen[1]).toContain("wie bisher, ohne Blick auf das Stundenkonto");
    const z = planerZustand(m.einstellungen, { freigegeben: true, reife: { bereit: true, luecken: [] } });
    const leitung = renderToStaticMarkup(React.createElement(PlanerSteuerungAnsicht, { z, mehr: zm, steuern: true }));
    expect(leitung).toContain('data-testid="planer-mehrarbeit"');
    expect(leitung).toContain("Mehrarbeit im Planvorschlag: 2 Dienste");
    expect(leitung).toContain(MEHRARBEIT_TEXTE.wirkungRegeln);
    expect((leitung.match(/aria-label="Mehrarbeit im Planvorschlag: \d+ Dienste?"/g) || []).length).toBe(g.hoechst + 1);
    expect(leitung).toMatch(/aria-pressed="true"[^>]*aria-label="Mehrarbeit im Planvorschlag: 2 Dienste"|aria-label="Mehrarbeit im Planvorschlag: 2 Dienste"[^>]*aria-pressed="true"/);
    const planung = renderToStaticMarkup(React.createElement(PlanerSteuerungAnsicht, { z, mehr: zm, steuern: false }));
    expect(planung).toContain("Mehrarbeit im Planvorschlag: 2 Dienste");
    expect(planung).not.toMatch(/aria-label="Mehrarbeit im Planvorschlag: \d+ Dienste?"/);
    expect(planung).toContain(zm.grenzen[1]);
    /* Ohne die Angabe (ältere Aufrufer): der Abschnitt fehlt, sonst nichts. */
    expect(renderToStaticMarkup(React.createElement(PlanerSteuerungAnsicht, { z }))).not.toContain("planer-mehrarbeit");
  });
});
