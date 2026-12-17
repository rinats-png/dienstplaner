/* ==========================================================================
   „PLAN VERBESSERN“ — FACHKRAFTQUOTE (Qualifikationstausch) UND TAGESWÜNSCHE (server/lib/engine/planer-verbessern.mjs)

   Q  Fachkraftquote (nur mit wirkender Quote; Köpfe „FACHKRAFTQUOTE“):
      Q1 Qualifikationstausch: Hilfskraft und Fachkraft zweier Dienste tauschen am selben Tag — die Quote ist repariert, die Kopfzahl beider
         Dienste bleibt; auch wenn viele Hilfskräfte als Partner davor stünden.
      Q2 Der abgebende Dienst hält danach seine eigene Quote und seine geforderten Qualifikationen; sonst kein Tausch.
      Q3 Ersetzen: nur Fachkräfte als Ersatz; Konflikt sind nur die Hilfskräfte des Diensts.
      Q4 Rückmeldung nach einer Rücknahme (`unterbesetzt`): eine verfehlte Quote bei voller Kopfzahl ist eine Lücke (`quoteFehlt`).
   W  Tageswünsche der Beschäftigten (Kopf „TAGESWÜNSCHE“):
      W1 Auswahl unter zulässigen Ersatzpersonen: „möchte“ zuerst, „lieber nicht“ zuletzt; Fairnessgewicht wie im Planer.
      W2 Nie ein hartes Muss: die einzige zulässige Person wird genommen; Qualifikation und Quote gehen vor.
      W3 Verschieben: Zieltag nach dem Wunsch der Person.
      W4 Datenschutz: nur Zählwerte über den Betrieb, unter der Mindestgruppe (k = 5) keine Zahlen; keine Spur eines Wunschs an einer Änderung.
      W5 Ohne Tageswunsch im Monat: Ergebnis byteweise wie ohne das Feld `wuensche`.
   A  Server-Aktion und Oberfläche: Positivliste der Antwort, Mindestgruppe am Server erneut, eine Zeile in der Fläche.
   M  Planungsassistent (planeMonat, src/lib/fachlogik.js): dieselbe Reihung und dieselben Zählwerte; ohne Tageswunsch wie bisher.
   Nur erfundene Daten. Aufruf: npx vitest run pruefungen/intelligence-planer-verbessern-quote-wunsch.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { planVerbessern, verbesserungAbgleich, verbesserungNachrechnen, verbesserungAnwenden, VERBESSERN_SCHLUESSEL } from "../server/lib/engine/planer-verbessern.mjs";
import { fachkraftLage, fachkraftQuoteDienste } from "../server/lib/engine/befunde.mjs";
import { besetzung } from "../server/lib/engine/plan.mjs";
import { tageswunschVorbereiten, tageswunschReihung, tageswunschZaehlwerte } from "../server/lib/engine/wunsch.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { addDays } from "../server/lib/regelwerk.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { planerUnterbesetzt } from "../server/lib/planer-aktion.mjs";
import { verbessernTageswunschFuerAntwort } from "../server/lib/planer-verbessern-aktion.mjs";
import { unterbesetztAnzeige } from "../src/lib/planer-oberflaeche.js";
import { tageswunschZeile } from "../src/lib/planer-bericht.js";
import { tageswunschZeile as zeileLeicht } from "../src/lib/tageswunsch-text.js";
import { planeMonat } from "../src/lib/fachlogik.js";
import { PlanerVerbessernAnsicht, VERBESSERN_TEXTE } from "../src/komponenten/planer-verbessern.jsx";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

vi.setConfig({ testTimeout: 180000 });
beforeAll(() => { vi.useFakeTimers({ now: new Date("2026-11-20T10:00:00Z"), toFake: ["Date"] }); });
afterAll(() => { vi.useRealTimers(); });

const YM = "2026-12", HEUTE = "2026-12-01", D = "2026-12-10";   // Donnerstag
const TAGE = Array.from({ length: 31 }, (_, i) => `${YM}-${String(i + 1).padStart(2, "0")}`);
const P = (i) => `tp-${1000 + i}`;
const deepFreeze = (o) => { if (o && typeof o === "object" && !Object.isFrozen(o)) { Object.freeze(o); for (const k of Object.getOwnPropertyNames(o)) deepFreeze(o[k]); } return o; };

/** n Personen ohne Schichtfolge; Dienste F, S, N ohne Bedarf; `fk`: Nummern der Fachkräfte (Qualifikation q1, gekennzeichnet `fachkraft`). */
function betrieb(n, { fk = [], quote = { F: 0.5 }, pakete = ["pflege"] } = {}) {
  const m = baueLeerenBetrieb({ name: "Testbetrieb Quote", branche: "pflege", email: "test@example.org", land: "HE", raum: "r-test" }).mandanten[0];
  const e = m.einheiten[0].id;
  m.personen = Array.from({ length: n }, (_, i) => ({ id: P(i), vorname: "Testvorname", nachname: `Testname${i}`, geburtstag: "1980-05-05", eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: e, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: fk.includes(i) ? ["q1"] : [] }));
  for (const d of m.dienstarten) if (quote[d.id]) d.fachkraftQuote = quote[d.id];
  m.pakete = pakete;
  return m;
}
const setze = (m, i, d, da) => { m.abweichungen[`${P(i)}|${d}`] = da; };
const wunsch = (m, i, d, art) => { m.wuensche = [...(m.wuensche || []), { id: `w-${i}-${d}`, personId: P(i), datum: d, art, notiz: "NOTIZX" }]; };
const lauf = (m, extra = {}) => planVerbessern(m, YM, { heute: HEUTE, ...extra });
const nach = (m, r) => ({ ...m, abweichungen: verbesserungAnwenden(m.abweichungen, r.aenderungen) });
const lage = (m, dienst, d = D) => mitTagesdatum(HEUTE, () => fachkraftLage(m, d, dienst));
const kopf = (m, dienst, d = D) => mitTagesdatum(HEUTE, () => besetzung(m, d)[dienst].anzahl);
const kurz = (r) => r.aenderungen.map((a) => [a.typ, a.grund, a.datum, a.dienstId, a.vonPersonId, a.nachPersonId, ...(a.gegenDienstId ? [a.gegenDienstId] : []), ...(a.zielDatum ? [a.zielDatum] : [])]);
const nachrechnen = (m, r) => verbesserungNachrechnen(m, YM, r.aenderungen.map(({ wirkung: _w, ...x }) => x), { heute: HEUTE });   // eslint-disable-line no-unused-vars

describe("Q1 — Qualifikationstausch repariert die Quote ohne Mehrbesetzung", () => {
  /* Früh: zwei Hilfskräfte (Quote 50 % verfehlt). Spät: zwei Fachkräfte. Niemand ist frei: Ersetzen geht nicht. */
  const zweiDienste = () => { const m = betrieb(4, { fk: [2, 3] }); setze(m, 0, D, "F"); setze(m, 1, D, "F"); setze(m, 2, D, "S"); setze(m, 3, D, "S"); return m; };
  it("das Fixture trägt eine wirkende Quote, und sie ist verfehlt", () => {
    const m = zweiDienste();
    expect(fachkraftQuoteDienste(m).size).toBe(1);
    expect(lage(m, "F")).toMatchObject({ erfuellt: false, fehlt: 1, gesamt: 2 });
  });
  it("Hilfskraft der Früh und Fachkraft des Spätdiensts tauschen; Quote erreicht, Kopfzahl beider Dienste unverändert; nichts geschrieben", () => {
    const m = deepFreeze(zweiDienste());
    const vorher = JSON.stringify(m);
    const r = lauf(m);
    expect(r.ok).toBe(true);
    expect(kurz(r)).toHaveLength(1);
    expect(kurz(r)[0].slice(0, 5)).toEqual(["tauschen", "fachkraft", D, "F", P(0)]);
    expect([P(2), P(3)]).toContain(r.aenderungen[0].nachPersonId);
    expect(r.aenderungen[0].gegenDienstId).toBe("S");
    expect(JSON.stringify(m)).toBe(vorher);
    const n = nach(m, r);
    expect(lage(n, "F").erfuellt).toBe(true);
    expect([kopf(n, "F"), kopf(n, "S")]).toEqual([kopf(m, "F"), kopf(m, "S")]);
    /* Rang: die Stufe Qualifikation ist besser, keine verbindliche Stufe schlechter; der Server rechnet dasselbe nach. */
    expect(r.aenderungen[0].wirkung.nachher.qualifikation).toBeLessThan(r.aenderungen[0].wirkung.vorher.qualifikation);
    expect(verbesserungAbgleich(m, YM, r, { heute: HEUTE })).toEqual({ ok: true });
    expect(nachrechnen(m, r)).toMatchObject({ ok: true });
  });
  it("Konflikt sind nur die Hilfskräfte des Diensts; der zweite gilt nach dem Tausch als mitgelöst", () => {
    const r = lauf(zweiDienste());
    expect(r).toMatchObject({ konflikte: 2, mitgeloest: 1, unveraendert: 0, ungeprueft: 0 });
    /* Früh mit einer Fachkraft und drei Hilfskräften (es fehlt eine Fachkraft): drei Konflikte, nie die Fachkraft. */
    const m = betrieb(6, { fk: [1, 4, 5] });
    for (const i of [0, 1, 2, 3]) setze(m, i, D, "F");
    setze(m, 4, D, "S"); setze(m, 5, D, "S");
    const r2 = lauf(m);
    expect(r2.konflikte).toBe(3);
    expect(r2.aenderungen.map((a) => a.vonPersonId)).not.toContain(P(1));
    expect(lage(nach(m, r2), "F").erfuellt).toBe(true);
  });
  it("viele Hilfskräfte in anderen Diensten stehen nicht im Weg: Partner sind nur Fachkräfte (die Versuche je Konflikt reichen)", () => {
    /* Spät und Nacht: je vier Hilfskräfte mit kleineren Kennungen, die Fachkräfte tragen die größten. */
    const m = betrieb(12, { fk: [10, 11] });
    setze(m, 0, D, "F"); setze(m, 1, D, "F");
    for (const i of [2, 3, 4, 5]) setze(m, i, D, "S");
    for (const i of [6, 7, 8, 9]) setze(m, i, D, "N");
    setze(m, 10, D, "S"); setze(m, 11, D, "N");
    for (const startwert of [0, 1, 2, 5, 7]) {
      const r = lauf(m, { startwert });
      expect(kurz(r).map((x) => x.slice(0, 2)), `Startwert ${startwert}`).toEqual([["tauschen", "fachkraft"]]);
      expect([P(10), P(11)]).toContain(r.aenderungen[0].nachPersonId);
      expect(lage(nach(m, r), "F").erfuellt).toBe(true);
    }
  });
});

describe("Q2 — der abgebende Dienst hält seine Quote und seine geforderten Qualifikationen", () => {
  it("Partner kommt aus dem Dienst mit Überhang an Fachkräften, nie aus einem Dienst, dessen Quote danach verfehlt wäre", () => {
    /* Spät: Fachkraft + Hilfskraft (Quote 50 % genau erreicht). Nacht: zwei Fachkräfte (Überhang 1). */
    const m = betrieb(6, { fk: [2, 4, 5], quote: { F: 0.5, S: 0.5, N: 0.5 } });
    setze(m, 0, D, "F"); setze(m, 1, D, "F"); setze(m, 2, D, "S"); setze(m, 3, D, "S"); setze(m, 4, D, "N"); setze(m, 5, D, "N");
    const r = lauf(m);
    expect(kurz(r)).toHaveLength(1);
    expect(r.aenderungen[0]).toMatchObject({ typ: "tauschen", grund: "fachkraft", gegenDienstId: "N" });
    const n = nach(m, r);
    expect(["F", "S", "N"].map((k) => lage(n, k).erfuellt)).toEqual([true, true, true]);
  });
  it("hat kein Dienst einen Überhang, gibt es keinen Tausch (nie eine Quote gegen eine andere getauscht)", () => {
    const m = betrieb(4, { fk: [2], quote: { F: 0.5, S: 0.5 } });
    setze(m, 0, D, "F"); setze(m, 1, D, "F"); setze(m, 2, D, "S"); setze(m, 3, D, "S");
    const r = lauf(m);
    expect(r.ok).toBe(true);
    expect(r.aenderungen).toEqual([]);
  });
  it("die einzige Trägerin einer geforderten Qualifikation des anderen Diensts tauscht nicht", () => {
    /* Spät verlangt eine Person mit q1; dort steht genau eine (zugleich die einzige Fachkraft weit und breit). */
    const m = betrieb(4, { fk: [2] });
    m.dienstarten.find((d) => d.id === "S").mindestQual = { q1: 1 };
    setze(m, 0, D, "F"); setze(m, 1, D, "F"); setze(m, 2, D, "S"); setze(m, 3, D, "S");
    expect(lauf(m).aenderungen).toEqual([]);
  });
});

describe("Q3 — Ersetzen bei verfehlter Quote: nur Fachkräfte als Ersatz", () => {
  it("freie Hilfskräfte mit kleineren Kennungen verbrauchen keine Versuche; die freie Fachkraft ersetzt eine Hilfskraft", () => {
    const m = betrieb(9, { fk: [8] });
    setze(m, 0, D, "F"); setze(m, 1, D, "F");
    const r = lauf(m);
    expect(kurz(r)).toEqual([["ersetzen", "fachkraft", D, "F", P(0), P(8)]]);
    expect(lage(nach(m, r), "F").erfuellt).toBe(true);
    expect(nachrechnen(m, r)).toMatchObject({ ok: true });
  });
  it("ohne wirkende Quote (Paket nicht gebucht) gibt es weder Befund noch Änderung", () => {
    const m = betrieb(9, { fk: [8], pakete: [] });
    setze(m, 0, D, "F"); setze(m, 1, D, "F");
    expect(lauf(m)).toMatchObject({ ok: true, konflikte: 0, aenderungen: [] });
  });
});

describe("Q4 — Rückmeldung nach einer Rücknahme kennt die Quote", () => {
  const eintraege = [{ schluessel: `${P(0)}|${D}`, nachher: "F" }];
  it("volle Kopfzahl, Quote verfehlt: Lücke mit `quoteFehlt`; erreicht: keine Lücke; ohne wirkende Quote wie bisher", () => {
    const m = betrieb(4, { fk: [2] });
    setze(m, 0, D, "F"); setze(m, 1, D, "F");
    expect(planerUnterbesetzt(m, eintraege, HEUTE)).toEqual([{ datum: D, dienstId: "F", fehlt: 0, qualFehlt: false, quoteFehlt: 1 }]);
    const gut = betrieb(4, { fk: [1] });
    setze(gut, 0, D, "F"); setze(gut, 1, D, "F");
    expect(planerUnterbesetzt(gut, eintraege, HEUTE)).toEqual([]);
    const ohne = betrieb(4, { fk: [2], pakete: [] });
    setze(ohne, 0, D, "F"); setze(ohne, 1, D, "F");
    expect(planerUnterbesetzt(ohne, eintraege, HEUTE)).toEqual([]);
  });
  it("Kopfzahl und Quote zugleich verfehlt: beide Angaben in einem Eintrag", () => {
    const m = betrieb(4, { fk: [2] });
    m.dienstarten[0].mindest = { mo_do: 3, fr: 3, sa: 3, so: 3 };
    setze(m, 0, D, "F"); setze(m, 1, D, "F");
    expect(planerUnterbesetzt(m, eintraege, HEUTE)).toEqual([{ datum: D, dienstId: "F", fehlt: 1, qualFehlt: false, quoteFehlt: 1 }]);
  });
  it("Anzeige: `quoteFehlt` wird übernommen; ein unlesbarer Wert macht die Angabe „nicht bewertbar“ (nie „keine Lücke“)", () => {
    const m = betrieb(2);
    expect(unterbesetztAnzeige([{ datum: D, dienstId: "F", fehlt: 0, qualFehlt: false, quoteFehlt: 2 }], m)).toEqual({ zustand: "luecken", zeilen: [{ datum: D, dienstName: "Frühdienst", fehlt: 0, qualFehlt: false, quoteFehlt: 2 }] });
    expect(unterbesetztAnzeige([{ datum: D, dienstId: "F", fehlt: 1, qualFehlt: false }], m).zeilen[0]).toEqual({ datum: D, dienstName: "Frühdienst", fehlt: 1, qualFehlt: false });
    for (const kaputt of [0, -1, 1.5, "1", null, true]) expect(unterbesetztAnzeige([{ datum: D, dienstId: "F", fehlt: 0, qualFehlt: false, quoteFehlt: kaputt }], m).zustand, String(kaputt)).toBe("nicht_bewertbar");
  });
});

/* ---------------------------------------------------------------- Tageswünsche ---------------------------------------------------------------- */
/** Ruhezeitkonflikt: Person 0 hat S am Vortag und F am Tag D; die Personen 1 … n−1 sind frei und kommen als Ersatz in Frage. */
function ruheBetrieb(n = 6, opt = {}) {
  const m = betrieb(n, { pakete: [], ...opt });
  setze(m, 0, addDays(D, -1), "S"); setze(m, 0, D, "F");
  return m;
}

describe("W1 — Auswahl unter zulässigen Ersatzpersonen", () => {
  it("ohne Wunsch: die neutrale Reihenfolge entscheidet (Grundlage des Vergleichs)", () => {
    const r = lauf(ruheBetrieb());
    expect(kurz(r)).toHaveLength(1);
    expect(r.aenderungen[0]).toMatchObject({ typ: "ersetzen", grund: "ruhezeit", vonPersonId: P(0) });
  });
  it("wer an dem Tag arbeiten möchte, übernimmt — gleich, wo die Person in der neutralen Reihenfolge steht", () => {
    const neutral = lauf(ruheBetrieb()).aenderungen[0].nachPersonId;
    for (const i of [1, 2, 3, 4, 5]) {
      const m = ruheBetrieb();
      wunsch(m, i, D, "moechte");
      const r = lauf(m);
      expect(r.aenderungen[0].nachPersonId, `Wunsch von ${i}`).toBe(P(i));
      expect(verbesserungAbgleich(m, YM, r, { heute: HEUTE })).toEqual({ ok: true });
      expect(nachrechnen(m, r)).toMatchObject({ ok: true });
    }
    /* „lieber nicht“ der neutral ersten Person: eine andere übernimmt. */
    const m = ruheBetrieb();
    wunsch(m, Number(neutral.slice(3)) - 1000, D, "lieber_nicht");
    expect(lauf(m).aenderungen[0].nachPersonId).not.toBe(neutral);
  });
  it("Fairness wie im Planer: wessen Wünsche in den Vormonaten nicht erfüllt wurden, kommt bei gleichem Wunsch zuerst", () => {
    const m = ruheBetrieb();
    wunsch(m, 2, D, "moechte"); wunsch(m, 4, D, "moechte");
    const ohneVorlauf = lauf(m).aenderungen[0].nachPersonId;
    expect([P(2), P(4)]).toContain(ohneVorlauf);
    const andere = ohneVorlauf === P(2) ? 4 : 2;
    /* Die andere Person wollte im November zweimal arbeiten und war frei: ihr Wunsch wiegt jetzt mehr. */
    wunsch(m, andere, "2026-11-10", "moechte"); wunsch(m, andere, "2026-11-17", "moechte");
    expect(lauf(m).aenderungen[0].nachPersonId).toBe(P(andere));
    /* Dieselbe Reihung wie im Planer (eine Quelle: wunsch.mjs). */
    const tw = mitTagesdatum(HEUTE, () => tageswunschVorbereiten(m, TAGE));
    expect(tageswunschReihung(tw, D, m.personen, (p) => p.id).slice(0, 2).map((p) => p.id)).toEqual([P(andere), ohneVorlauf]);
  });
});

describe("W2 — nie ein hartes Muss; Qualifikation und Quote gehen vor", () => {
  it("die einzige zulässige Ersatzperson wird genommen, auch wenn sie lieber nicht arbeitet", () => {
    const m = ruheBetrieb(2);
    wunsch(m, 1, D, "lieber_nicht");
    const r = lauf(m);
    expect(kurz(r)).toEqual([["ersetzen", "ruhezeit", D, "F", P(0), P(1)]]);
    /* Alle wollen lieber nicht: der Konflikt wird trotzdem gelöst. */
    const alle = ruheBetrieb(4);
    for (const i of [1, 2, 3]) wunsch(alle, i, D, "lieber_nicht");
    expect(lauf(alle).aenderungen).toHaveLength(1);
  });
  it("ein Wunsch erzeugt nie eine Änderung: ohne Befund bleibt der Plan, wie er ist", () => {
    const m = betrieb(6, { pakete: [] });
    setze(m, 0, D, "F");
    wunsch(m, 0, D, "lieber_nicht"); wunsch(m, 1, D, "moechte");
    expect(lauf(m)).toMatchObject({ ok: true, konflikte: 0, aenderungen: [] });
  });
  it("Qualifikation geht vor: wer die geforderte Qualifikation des Diensts trägt, kommt vor einer Person mit Wunsch ohne sie", () => {
    const m = ruheBetrieb(6, { fk: [0, 3] });
    m.dienstarten[0].mindestQual = { q1: 1 };
    wunsch(m, 1, D, "moechte"); wunsch(m, 3, D, "lieber_nicht");
    const r = lauf(m);
    expect(r.aenderungen[0].nachPersonId).toBe(P(3));
  });
  it("Quote geht vor: die freie Fachkraft ersetzt, auch wenn sie lieber nicht arbeitet und eine Hilfskraft arbeiten möchte; unter Fachkräften entscheidet der Wunsch", () => {
    const m = betrieb(9, { fk: [7, 8] });
    setze(m, 0, D, "F"); setze(m, 1, D, "F");
    wunsch(m, 2, D, "moechte"); wunsch(m, 7, D, "lieber_nicht"); wunsch(m, 8, D, "lieber_nicht");
    const r = lauf(m);
    expect([P(7), P(8)]).toContain(r.aenderungen[0].nachPersonId);
    expect(lage(nach(m, r), "F").erfuellt).toBe(true);
    const m2 = betrieb(9, { fk: [7, 8] });
    setze(m2, 0, D, "F"); setze(m2, 1, D, "F");
    const ohneWunsch = lauf(m2).aenderungen[0].nachPersonId;
    const andere = ohneWunsch === P(7) ? 8 : 7;
    wunsch(m2, andere, D, "moechte");
    expect(lauf(m2).aenderungen[0].nachPersonId).toBe(P(andere));
  });
});

describe("W3 — Verschieben: Zieltag nach dem Wunsch der Person", () => {
  /** F braucht werktags eine Person; am 09.12. sind zwei da, an den anderen Tagen der Woche niemand (wie p13/TV). */
  const schiebe = () => {
    const m = betrieb(2, { pakete: [] });
    m.dienstarten[0].mindest = { mo_do: 1, fr: 1, sa: 0, so: 0 };
    setze(m, 0, "2026-12-08", "S"); setze(m, 0, "2026-12-09", "F"); setze(m, 1, "2026-12-09", "F");
    return m;
  };
  it("ohne Wunsch der nächste Tag; mit „möchte“ dieser Tag; „lieber nicht“ am nächsten Tag: ein anderer; überall „lieber nicht“: trotzdem verschoben", () => {
    expect(kurz(lauf(schiebe()))).toEqual([["verschieben", "ruhezeit", "2026-12-09", "F", P(0), P(0), "2026-12-10"]]);
    const m1 = schiebe();
    wunsch(m1, 0, "2026-12-11", "moechte");
    const r1 = lauf(m1);
    expect(r1.aenderungen[0].zielDatum).toBe("2026-12-11");
    expect(nachrechnen(m1, r1)).toMatchObject({ ok: true });
    const m2 = schiebe();
    wunsch(m2, 0, "2026-12-10", "lieber_nicht");
    expect(lauf(m2).aenderungen[0].zielDatum).not.toBe("2026-12-10");
    const m3 = schiebe();
    for (const t of ["2026-12-07", "2026-12-10", "2026-12-11"]) wunsch(m3, 0, t, "lieber_nicht");
    expect(lauf(m3).aenderungen.map((a) => a.typ)).toEqual(["verschieben"]);
  });
});

describe("W4 — Datenschutz: nur Zählwerte über den Betrieb", () => {
  const mitWuenschen = (anzahl) => {
    const m = ruheBetrieb(8);
    for (let i = 1; i <= anzahl; i++) wunsch(m, i, i === 1 ? D : `2026-12-${String(10 + i).padStart(2, "0")}`, i % 2 ? "moechte" : "lieber_nicht");
    return m;
  };
  it("ab der Mindestgruppe (5 Personen mit Wunsch): Zählwerte auf dem Stand mit allen Änderungen, je Wunschart", () => {
    const m = mitWuenschen(5);
    const r = lauf(m);
    expect(r.aenderungen[0].nachPersonId).toBe(P(1));
    expect(r.tageswunsch).toEqual({ status: "verletzt", personen: 5, erfuellt: 3, nichtErfuellt: 2, unbekannt: 0,
      moechte: { erfuellt: 1, nichtErfuellt: 2, unbekannt: 0 }, lieberNicht: { erfuellt: 2, nichtErfuellt: 0, unbekannt: 0 } });
    expect(tageswunschZeile(r.tageswunsch)).toBe("Wunschdienste der Beschäftigten: 3 von 5 erfüllt („möchte arbeiten“ 1 von 3, „lieber nicht“ 2 von 2).");
  });
  it("unter der Mindestgruppe: keine Zahlen (nur die Zahl der Personen mit Wunsch und der Hinweis)", () => {
    const r = lauf(mitWuenschen(4));
    expect(r.tageswunsch).toEqual({ status: expect.any(String), personen: 4, kleineGruppe: true, erfuellt: null, nichtErfuellt: null, unbekannt: null,
      moechte: { erfuellt: null, nichtErfuellt: null, unbekannt: null }, lieberNicht: { erfuellt: null, nichtErfuellt: null, unbekannt: null } });
    expect(tageswunschZeile(r.tageswunsch)).toBe("Wunschdienste der Beschäftigten: Kleine Gruppe: Zahlen werden nicht genannt.");
  });
  it("keine Spur eines Wunschs an einer Änderung: Schlüssel der Änderungen und der Wirkung wie ohne Wünsche; kein Gewicht, keine Notiz, keine Wunschkennung", () => {
    const m = mitWuenschen(5);
    wunsch(m, 1, "2026-11-10", "moechte");   // Vorlauf: Gewicht 2 — darf nirgends erscheinen
    const r = lauf(m);
    const ohne = lauf(ruheBetrieb(8));
    expect(Object.keys(r.aenderungen[0]).sort()).toEqual(Object.keys(ohne.aenderungen[0]).sort());
    expect(Object.keys(r.aenderungen[0].wirkung.nachher).sort()).toEqual(Object.keys(ohne.aenderungen[0].wirkung.nachher).sort());
    expect(Object.keys(r).filter((k) => !VERBESSERN_SCHLUESSEL.ergebnis.includes(k))).toEqual(["tageswunsch"]);
    expect(Object.keys(r.tageswunsch).every((k) => VERBESSERN_SCHLUESSEL.tageswunsch.includes(k))).toBe(true);
    const text = JSON.stringify(r);
    for (const nie of ["gewicht", "NOTIZX", "w-1-", "wuensche", "lieber_nicht"]) expect(text, nie).not.toContain(nie);
    expect(r.nichtBewertet).toContain("wunsch");   // Wunschvorgaben bleiben unbewertet; die Bestätigung der Übernahme gilt weiter
  });
  it("Abgleich (fail closed): ein verfälschtes Zählfeld wird abgelehnt; ohne das Feld und mit dem echten Feld besteht er", () => {
    const m = mitWuenschen(5);
    const r = lauf(m);
    expect(verbesserungAbgleich(m, YM, r, { heute: HEUTE })).toEqual({ ok: true });
    const { tageswunsch: _t, ...ohne } = r; // eslint-disable-line no-unused-vars
    expect(verbesserungAbgleich(m, YM, ohne, { heute: HEUTE })).toEqual({ ok: true });
    for (const falsch of [{ ...r.tageswunsch, personIds: [P(1)] }, { ...r.tageswunsch, erfuellt: -1 }, { ...r.tageswunsch, status: "gut" }, { ...r.tageswunsch, moechte: { erfuellt: 1 } },
      { ...r.tageswunsch, kleineGruppe: false }, { ...r.tageswunsch, grund: "Text mit Leerzeichen" }, null, "x", []])
      expect(verbesserungAbgleich(m, YM, { ...r, tageswunsch: falsch }, { heute: HEUTE }), JSON.stringify(falsch)).toMatchObject({ ok: false, grund: "ergebnis_passt_nicht", pruefung: "form" });
  });
  it("Abwesenheit geht vor: ein Wunsch an einem Abwesenheitstag ist nicht bewertbar, nie erfüllt", () => {
    const m = mitWuenschen(5);
    m.abwesenheiten = [...m.abwesenheiten, { id: "a1", personId: P(3), art: "urlaub", von: "2026-12-13", bis: "2026-12-13" }];
    const r = lauf(m);
    expect(r.tageswunsch).toMatchObject({ personen: 5, unbekannt: 1, moechte: { unbekannt: 1 } });
    expect(r.tageswunsch.erfuellt + r.tageswunsch.nichtErfuellt).toBe(4);
  });
});

describe("W5 — ohne Tageswunsch im Monat: byteweise wie vorher", () => {
  it("leere Liste, Wünsche anderer Monate, unlesbare Einträge, Wünsche gesperrter oder nicht planbarer Personen: gleiches Ergebnis, kein Feld", () => {
    const basis = JSON.stringify(lauf(ruheBetrieb()));
    expect(basis).not.toContain("tageswunsch");
    const faelle = {
      leer: (m) => { m.wuensche = []; },
      andererMonat: (m) => { wunsch(m, 1, "2026-11-10", "moechte"); wunsch(m, 2, "2027-01-10", "lieber_nicht"); },
      unlesbar: (m) => { m.wuensche = [null, "x", { personId: P(1), datum: "10.12.2026", art: "moechte" }, { personId: P(1), datum: D, art: "vielleicht" }, { datum: D, art: "moechte" }]; },
      unbekanntePerson: (m) => { m.wuensche = [{ personId: "tp-9999", datum: D, art: "moechte" }]; },
      nichtImSchichtdienst: (m) => { m.personen[1].imSchichtdienst = false; wunsch(m, 1, D, "moechte"); },
    };
    for (const [name, aendern] of Object.entries(faelle)) {
      const m = ruheBetrieb();
      const vergleich = name === "nichtImSchichtdienst" ? (() => { const x = ruheBetrieb(); x.personen[1].imSchichtdienst = false; return JSON.stringify(lauf(x)); })() : basis;
      aendern(m);
      expect(JSON.stringify(lauf(m)), name).toBe(vergleich);
    }
  });
  it("Quote ohne Tageswunsch und Tageswunsch ohne Quote stören einander nicht (jeweils deterministisch)", () => {
    const m = ruheBetrieb();
    wunsch(m, 3, D, "moechte");
    expect(JSON.stringify(lauf(m))).toBe(JSON.stringify(lauf(m)));
  });
});

describe("A — Server-Antwort und Oberfläche", () => {
  const zaehl = { status: "verletzt", personen: 6, erfuellt: 4, nichtErfuellt: 2, unbekannt: 0, moechte: { erfuellt: 2, nichtErfuellt: 2, unbekannt: 0 }, lieberNicht: { erfuellt: 2, nichtErfuellt: 0, unbekannt: 0 } };
  it("Positivliste: nur die Zählfelder gehen hinaus; Unlesbares ergibt kein Feld", () => {
    const m = betrieb(8);
    expect(verbessernTageswunschFuerAntwort({ ...zaehl, personIds: [P(1)], gewicht: 3, moechte: { ...zaehl.moechte, tage: [D] } }, m)).toEqual(zaehl);
    for (const kaputt of [null, undefined, "x", [], { status: "gut" }, { ...zaehl, erfuellt: "4" }, { ...zaehl, personen: -1 }]) expect(verbessernTageswunschFuerAntwort(kaputt, m), JSON.stringify(kaputt)).toBeNull();
    expect(verbessernTageswunschFuerAntwort({ status: "nicht-bewertbar", grund: "aufwand", personen: 0 }, m)).toEqual({ status: "nicht-bewertbar", grund: "aufwand", personen: 0 });
  });
  it("Mindestgruppe am Server erneut (der Rechenfaden kennt eine betriebliche Erhöhung nicht zwingend): unter k keine Zahlen", () => {
    const m = betrieb(8);
    m.einstellungen.kleingruppeK = 7;
    expect(verbessernTageswunschFuerAntwort(zaehl, m)).toEqual({ status: "verletzt", personen: 6, kleineGruppe: true, erfuellt: null, nichtErfuellt: null, unbekannt: null,
      moechte: { erfuellt: null, nichtErfuellt: null, unbekannt: null }, lieberNicht: { erfuellt: null, nichtErfuellt: null, unbekannt: null } });
    /* Dieselbe Form wie der Kern selbst unter der Mindestgruppe. */
    const kern = ruheBetrieb(8);
    for (let i = 1; i <= 6; i++) wunsch(kern, i, `2026-12-${String(10 + i).padStart(2, "0")}`, "moechte");
    const tw = mitTagesdatum(HEUTE, () => tageswunschVorbereiten(kern, TAGE));
    expect(Object.keys(mitTagesdatum(HEUTE, () => tageswunschZaehlwerte(tw, kern, 7))).sort()).toEqual(Object.keys(verbessernTageswunschFuerAntwort(zaehl, m)).sort());
  });
});

describe("A — Oberfläche „Plan verbessern“", () => {
  const zeile = { index: 0, typ: "ersetzen", datum: D, dienstName: "Frühdienst", vonName: "Testvorname Testname0", nachName: "Testvorname Testname1", grundText: "Ruhezeit", wirkung: [] };
  const zeige = (liste) => renderToStaticMarkup(React.createElement(PlanerVerbessernAnsicht, { m: betrieb(2), ym: YM, offen: true, liste, auswahl: [] }));
  it("die Zeile der Wunschdienste steht bei der Liste, mit dem Hinweis, dass Wünsche nie der Grund einer Änderung sind; ohne Angabe keine Zeile", () => {
    const basis = { zeilen: [zeile], zaehler: "Gefundene Konflikte: 1", grenze: false, ziel: "plan" };
    const mit = zeige({ ...basis, wunsch: "Wunschdienste der Beschäftigten: 3 von 5 erfüllt." });
    expect(mit).toContain("data-testid=\"planer-verbessern-wunsch\"");
    expect(mit).toContain("Wunschdienste der Beschäftigten: 3 von 5 erfüllt.");
    expect(mit).toContain(VERBESSERN_TEXTE.wunschHinweis);
    expect(zeige(basis)).not.toContain("planer-verbessern-wunsch");
    expect(zeige({ ...basis, wunsch: null })).not.toContain("planer-verbessern-wunsch");
  });
  it("ein Text für Bericht, „Plan verbessern“ und Assistent (eine Quelle, ohne den Erfüllungsbericht zu laden)", () => {
    expect(zeileLeicht).toBe(tageswunschZeile);
    const quelle = readFileSync(new URL("../src/lib/tageswunsch-text.js", import.meta.url), "utf8");
    expect(quelle).not.toMatch(/^import /m);
    for (const datei of ["../src/ansichten/assistent.jsx", "../src/komponenten/planer-verbessern.jsx"])
      expect(readFileSync(new URL(datei, import.meta.url), "utf8"), datei).toContain("from \"../lib/tageswunsch-text.js\"");
  });
});

describe("M — Planungsassistent (planeMonat)", () => {
  /** Früh braucht am Tag D eine Person (sonst nichts); n Personen sind frei. */
  const offen = (n = 6) => {
    const m = betrieb(n, { pakete: [] });
    m.dienstarten[0].mindest = { mo_do: 0, fr: 0, sa: 0, so: 0 };
    m.dienstarten[0].mindestTage = undefined;
    return m;
  };
  /** Bedarf nur am Tag D: über den Bedarf je Wochentag (Donnerstag) und ein Ergebnisfilter auf D. */
  const mitBedarf = (n) => { const m = offen(n); m.dienstarten[0].mindest = { mo_do: 1, fr: 0, sa: 0, so: 0 }; return m; };
  const amTag = (r) => r.gesetzt.filter((g) => g.datum === D).map((g) => g.personId);
  it("ohne Tageswunsch: Ergebnis byteweise wie ohne das Feld `wuensche`, kein Feld `tageswunsch`", () => {
    const basis = JSON.stringify(planeMonat(mitBedarf(6), YM, { maxProPerson: 31 }));
    expect(basis).not.toContain("tageswunsch");
    const leer = mitBedarf(6); leer.wuensche = [];
    expect(JSON.stringify(planeMonat(leer, YM, { maxProPerson: 31 }))).toBe(basis);
    const fremd = mitBedarf(6); wunsch(fremd, 2, "2026-11-12", "moechte"); wunsch(fremd, 3, "2027-01-12", "lieber_nicht");
    expect(JSON.stringify(planeMonat(fremd, YM, { maxProPerson: 31 }))).toBe(basis);
  });
  it("wer arbeiten möchte, bekommt die Stelle des Tags; wer lieber nicht arbeitet, nur wenn sonst niemand zulässig ist", () => {
    const ohne = amTag(planeMonat(mitBedarf(6), YM, { maxProPerson: 31 }));
    expect(ohne).toHaveLength(1);
    for (const i of [0, 3, 5]) {
      const m = mitBedarf(6);
      wunsch(m, i, D, "moechte");
      expect(amTag(planeMonat(m, YM, { maxProPerson: 31 })), `Wunsch von ${i}`).toEqual([P(i)]);
    }
    const m = mitBedarf(6);
    wunsch(m, Number(ohne[0].slice(3)) - 1000, D, "lieber_nicht");
    const r = planeMonat(m, YM, { maxProPerson: 31 });
    expect(amTag(r)).toHaveLength(1);
    expect(amTag(r)).not.toEqual(ohne);
    /* Einzige Person: die Stelle bleibt wegen des Wunschs nie offen. */
    const eine = mitBedarf(1);
    wunsch(eine, 0, D, "lieber_nicht");
    const re = planeMonat(eine, YM, { maxProPerson: 31 });
    expect(amTag(re)).toEqual([P(0)]);
    expect(re.offen.filter((o) => o.datum === D)).toEqual([]);
  });
  it("eine fehlende Qualifikation der Stelle geht vor dem Wunsch", () => {
    const m = mitBedarf(6);
    m.personen[4].qualifikationen = ["q1"];
    m.dienstarten[0].mindestQual = { q1: 1 };
    wunsch(m, 1, D, "moechte"); wunsch(m, 4, D, "lieber_nicht");
    const r = planeMonat(m, YM, { maxProPerson: 31 });
    expect(amTag(r)[0]).toBe(P(4));
    expect(mitTagesdatum("2026-11-20", () => besetzung({ ...m, abweichungen: r.abweichungen }, D).F.qualFehlt)).toBe(false);
  });
  it("Zählwerte über den Betrieb; unter der Mindestgruppe keine Zahlen; keine Person, kein Gewicht im Feld", () => {
    const m = mitBedarf(8);
    for (let i = 0; i < 5; i++) wunsch(m, i, i === 0 ? D : `2026-12-${String(11 + i).padStart(2, "0")}`, i === 0 ? "moechte" : "lieber_nicht");
    const r = planeMonat(m, YM, { maxProPerson: 31 });
    expect(r.tageswunsch).toMatchObject({ personen: 5, moechte: { erfuellt: 1, nichtErfuellt: 0 } });
    expect(r.tageswunsch.erfuellt + r.tageswunsch.nichtErfuellt + r.tageswunsch.unbekannt).toBe(5);
    expect(Object.keys(r.tageswunsch).every((k) => VERBESSERN_SCHLUESSEL.tageswunsch.includes(k))).toBe(true);
    expect(JSON.stringify(r.tageswunsch)).not.toMatch(/tp-|gewicht|NOTIZX/);
    const klein = mitBedarf(8);
    wunsch(klein, 0, D, "moechte"); wunsch(klein, 1, "2026-12-14", "lieber_nicht");
    expect(planeMonat(klein, YM, { maxProPerson: 31 }).tageswunsch).toMatchObject({ personen: 2, kleineGruppe: true, erfuellt: null, nichtErfuellt: null });
  });
});
