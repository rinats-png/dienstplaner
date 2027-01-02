/* ==========================================================================
   TAUSCHEN UND VERSCHIEBEN (Plan verbessern) — GRENZFÄLLE

   Integrations- und Regressionsprüfungen der beiden Änderungsarten aus server/lib/engine/planer-verbessern.mjs:
   Monats- und Jahresgrenze, Ruhezeit, Qualifikation, Abwesenheit, Einheiten und Standorte, Ist-Zeiten,
   Arbeitszeitkonto, Rücknahme, Nachvollziehbarkeit. Nur erfundene Daten, Betriebstag als Parameter.

   Aufruf: npx vitest run pruefungen/p13-tauschen-verschieben.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { planVerbessern, verbesserungNachrechnen } from "../server/lib/engine/planer-verbessern.mjs";
import { ersetzenAnwenden, ersetzenRueckgaengigAnwenden, patchAnwenden } from "../server/lib/engine/planer-uebernahme.mjs";
import { besetzung, istStunden } from "../server/lib/engine/plan.mjs";
import { besetzungEinheit } from "../server/lib/engine/bereich.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { addDays } from "../server/lib/regelwerk.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { antragUmsetzen, planungssicherheit, tagesaufgaben } from "../src/lib/fachlogik.js";
import { verteilung } from "../server/lib/engine/kennzahlen.mjs";
import { bestandFuerRolle, zusammenfuehren } from "../server/lib/rechte.mjs";

vi.setConfig({ testTimeout: 180000 });
beforeAll(() => { vi.useFakeTimers({ now: new Date("2026-11-20T10:00:00Z"), toFake: ["Date"] }); });
afterAll(() => { vi.useRealTimers(); });

const P = (i) => `tp-${1000 + i}`;
/** Betrieb mit n Personen und den Diensten F (06–14), S (14–22), N (22–06) ohne Bedarf. */
function betrieb(n = 2) {
  const m = baueLeerenBetrieb({ name: "Testbetrieb", branche: "pflege", email: "test@example.org", land: "HE", raum: "r-p13" }).mandanten[0];
  const e = m.einheiten[0].id;
  m.personen = Array.from({ length: n }, (_, i) => ({ id: P(i), vorname: "Test", nachname: `Person${i}`, geburtstag: "1980-05-05",
    eintritt: "2020-01-01", zugehoerigkeit: [{ einheitId: e, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] }));
  return m;
}
const setze = (m, i, d, da) => { m.abweichungen[`${P(i)}|${d}`] = da; };
/** Ruhezeitkonflikt: S am Vortag, F am Tag. */
const ruhezeit = (m, i, d) => { setze(m, i, addDays(d, -1), "S"); setze(m, i, d, "F"); };
const urlaub = (m, i, von, bis = von) => { m.abwesenheiten = [...m.abwesenheiten, { id: `a-${i}-${von}`, personId: P(i), art: "urlaub", von, bis }]; };
const bedarf = (m, id, werktags) => { m.dienstarten.find((d) => d.id === id).mindest = { mo_do: werktags, fr: werktags, sa: 0, so: 0 }; };
const lauf = (m, ym, heute = "2026-11-20") => planVerbessern(m, ym, { heute });
const typen = (r) => r.aenderungen.map((a) => [a.typ, a.datum, a.vonPersonId, a.nachPersonId, ...(a.zielDatum ? [a.zielDatum] : [])]);
const LEITUNG = (jetzt = "2026-11-20T10:00:00.000Z") => ({ rolle: "leitung", demo: false, jetzt, bestaetigt: true });
const anwenden = (m, ym, r) => ersetzenAnwenden(m, ym, r.aenderungen, LEITUNG(), { benutzer: "zl1", basis: "sha256:test", variante: "standard" });

/** Zwei Personen am selben Tag (F mit Ruhezeitkonflikt, N): der Tausch löst den Konflikt. */
const tauschfall = (d = "2026-12-09") => { const m = betrieb(2); ruhezeit(m, 0, d); setze(m, 1, d, "N"); return m; };
/** F braucht werktags eine Person; am 09.12. zwei da, an den übrigen Tagen der Woche niemand. */
const schiebefall = () => { const m = betrieb(2); bedarf(m, "F", 1); ruhezeit(m, 0, "2026-12-09"); setze(m, 1, "2026-12-09", "F"); return m; };

describe("Grundfälle (Gegenprobe für alle Sperren darunter)", () => {
  it("Tausch und Verschiebung werden ohne Sperre vorgeschlagen", () => {
    expect(typen(lauf(tauschfall(), "2026-12"))).toEqual([["tauschen", "2026-12-09", P(0), P(1)]]);
    const v = lauf(schiebefall(), "2026-12");
    expect(v.aenderungen.map((a) => a.typ)).toEqual(["verschieben"]);
    expect(v.aenderungen[0].zielDatum.slice(0, 7)).toBe("2026-12");
  });
});

describe("Monats- und Jahresgrenze", () => {
  it("verschoben wird nie über die Monatsgrenze, auch wenn die offene Stelle in derselben Kalenderwoche liegt", () => {
    /* 01.12.2026 ist Dienstag: Montag 30.11. gehört zur selben Woche, aber zum Vormonat. */
    const m = betrieb(2);
    bedarf(m, "F", 1);
    ruhezeit(m, 0, "2026-12-01"); setze(m, 1, "2026-12-01", "F");
    for (const d of ["2026-12-02", "2026-12-03", "2026-12-04"]) for (const i of [0, 1]) urlaub(m, i, d);
    expect(lauf(m, "2026-12").aenderungen).toEqual([]);
  });
  it("Jahreswechsel: am 31.12. wird nicht auf den 01.01. verschoben", () => {
    const m = betrieb(2);
    bedarf(m, "F", 1);
    ruhezeit(m, 0, "2026-12-31"); setze(m, 1, "2026-12-31", "F");
    for (const d of ["2026-12-28", "2026-12-29"]) for (const i of [0, 1]) urlaub(m, i, d);
    for (const d of ["2026-12-28", "2026-12-29", "2026-12-30"]) setze(m, 1, d, "-");
    const r = lauf(m, "2026-12");
    expect(r.aenderungen.filter((a) => a.zielDatum && a.zielDatum.slice(0, 4) !== "2026")).toEqual([]);
  });
  it("Jahreswechsel: ein Tausch, der die Ruhezeit zum 01.01. bricht, wird nicht vorgeschlagen", () => {
    /* Person 0 bekäme am 31.12. den Nachtdienst (bis 06:00) und hat am 01.01. Frühdienst ab 06:00. */
    const frei = tauschfall("2026-12-31");
    expect(typen(lauf(frei, "2026-12"))).toEqual([["tauschen", "2026-12-31", P(0), P(1)]]);
    const m = tauschfall("2026-12-31");
    setze(m, 0, "2027-01-01", "F");
    expect(lauf(m, "2026-12").aenderungen).toEqual([]);
  });
  it("Monatsanfang: ein Tausch, der die Ruhezeit zum Vormonat bricht, wird nicht vorgeschlagen", () => {
    /* Person 1 hatte am 30.11. Spätdienst bis 22:00 und bekäme am 01.12. den Frühdienst. */
    const m = tauschfall("2026-12-01");
    setze(m, 1, "2026-11-30", "S");
    expect(lauf(m, "2026-12").aenderungen).toEqual([]);
  });
});

describe("Ruhezeit, Qualifikation, Abwesenheit", () => {
  it("Verschieben auf einen Tag mit Ruhezeitbruch zum Folgetag: dieser Tag wird nicht gewählt", () => {
    const m = schiebefall();
    const ziel = lauf(m, "2026-12").aenderungen[0].zielDatum;
    const n = schiebefall();
    setze(n, 0, addDays(ziel, -1), "N");
    const r = lauf(n, "2026-12");
    expect(r.aenderungen.map((a) => a.zielDatum)).not.toContain(ziel);
  });
  it("Qualifikation am Dienst: ohne sie übernimmt die Gegenseite den Dienst nicht", () => {
    const m = tauschfall();
    m.qualifikationen.push({ id: "qt", name: "Testqualifikation", kurz: "TQ", ebene: "betrieb", bezug: "person", gueltigMonate: null, nachweisPflicht: false, fachkraft: false });
    m.dienstarten.find((d) => d.id === "F").mindestQual = { qt: 1 };
    m.personen[0].qualifikationen = ["qt"];
    expect(lauf(m, "2026-12").aenderungen).toEqual([]);
    m.personen[1].qualifikationen = ["qt"];
    expect(typen(lauf(m, "2026-12"))).toEqual([["tauschen", "2026-12-09", P(0), P(1)]]);
  });
  it("abwesende Gegenseite und abwesende eigene Person: kein Tausch", () => {
    for (const i of [0, 1]) {
      const m = tauschfall();
      urlaub(m, i, "2026-12-09");
      expect(lauf(m, "2026-12").aenderungen.filter((a) => a.typ === "tauschen"), `Person ${i} abwesend`).toEqual([]);
    }
  });
  it("auf einen Abwesenheitstag wird nicht verschoben", () => {
    const m = schiebefall();
    for (let d = "2026-12-07"; d <= "2026-12-13"; d = addDays(d, 1)) if (d !== "2026-12-08" && d !== "2026-12-09") urlaub(m, 0, d);
    expect(lauf(m, "2026-12").aenderungen).toEqual([]);
  });
});

describe("Einheiten und Standorte: der Bedarf je Einheit wird nicht schlechter", () => {
  /** Person 0 in Einheit 1 (Bedarf F), Person 1 in Einheit 2 (Bedarf N); betriebsweit ändert der Tausch nichts. */
  const zweiEinheiten = (mitBedarf = true) => {
    const m = tauschfall();
    const [a] = m.einheiten;
    const b = { ...structuredClone(a), id: "e-zwei", name: "Einheit 2", standortId: "so-2" };
    m.einheiten = [a, b];
    m.standorte = [{ id: "so-2", name: "Zweiter Standort", bundesland: "BY" }];
    m.personen[1].zugehoerigkeit = [{ einheitId: "e-zwei", ab: "2020-01-01" }];
    const satz = { mo_do: 1, fr: 1, sa: 0, so: 0 };
    if (mitBedarf) { a.bedarf = { F: { ...satz } }; b.bedarf = { N: { ...satz } }; }
    return m;
  };
  it("Tausch über Einheiten: nicht vorgeschlagen, wenn dadurch eine Einheit unter ihren Bedarf fällt", () => {
    expect(lauf(zweiEinheiten(), "2026-12").aenderungen).toEqual([]);
  });
  it("ohne Bedarf je Einheit bleibt der Tausch über Einheiten möglich", () => {
    expect(typen(lauf(zweiEinheiten(false), "2026-12"))).toEqual([["tauschen", "2026-12-09", P(0), P(1)]]);
  });
  it("auch die Nachrechnung vor der Übernahme weist ab, wenn der Bedarf je Einheit inzwischen festgelegt wurde", () => {
    const vorher = zweiEinheiten(false);
    const { wirkung: _w, ...aenderung } = lauf(vorher, "2026-12").aenderungen[0];
    expect(verbesserungNachrechnen(vorher, "2026-12", [aenderung], { heute: "2026-11-20" })).toMatchObject({ ok: true });
    expect(verbesserungNachrechnen(zweiEinheiten(), "2026-12", [aenderung], { heute: "2026-11-20" })).toMatchObject({ ok: false, pruefung: "verdraengt" });
  });
  it("Verschieben: der Tag, von dem geschoben wird, behält den Bedarf der Einheit", () => {
    /* Betriebsweit sind am 09.12. zwei Personen im Frühdienst bei Bedarf 1, in Einheit 1 ist es nur Person 0 bei Bedarf 1. */
    const m = schiebefall();
    const [a] = m.einheiten;
    m.einheiten = [{ ...a, bedarf: { F: { mo_do: 1, fr: 1, sa: 0, so: 0 } } }, { ...structuredClone(a), id: "e-zwei", name: "Einheit 2" }];
    m.personen[1].zugehoerigkeit = [{ einheitId: "e-zwei", ab: "2020-01-01" }];
    const r = lauf(m, "2026-12");
    mitTagesdatum("2026-11-20", () => {
      for (const x of r.aenderungen.filter((y) => y.typ === "verschieben")) {
        const p = anwenden(m, "2026-12", { aenderungen: [x] });
        const neu = patchAnwenden(m, p.patch).mandant;
        expect(besetzungEinheit(neu, a.id, x.datum).F.diff).toBeGreaterThanOrEqual(0);
      }
    });
    expect(r.aenderungen.filter((y) => y.vonPersonId === P(0) && y.typ === "verschieben")).toEqual([]);
  });
});

describe("Wirkung auf Plan, Ist-Zeiten, Konto, Rücknahme und Nachvollziehbarkeit", () => {
  const ist = (m, i) => mitTagesdatum("2027-01-10", () => istStunden(m, m.personen[i], "2026-12").gesamt);
  it("Tausch: genau zwei Zellen, Erfassung und Abwesenheiten unberührt, Stunden wandern mit dem Dienst, Rücknahme stellt alles her", () => {
    const m = tauschfall();
    m.dienstarten.find((d) => d.id === "N").ende = "08:00";                  // zehn statt acht Stunden
    const vorher = structuredClone(m);
    const r = lauf(m, "2026-12");
    const a = anwenden(m, "2026-12", r);
    expect(Object.keys(a.patch)).toEqual(["abweichungen"]);
    expect(a.patch.abweichungen).toEqual({ [`${P(0)}|2026-12-09`]: "N", [`${P(1)}|2026-12-09`]: "F" });
    const neu = patchAnwenden(m, a.patch).mandant;
    expect(neu.abwesenheiten).toEqual(vorher.abwesenheiten);
    expect(neu.erfassung).toEqual(vorher.erfassung);
    /* Das Arbeitszeitkonto folgt dem Plan: die Summe beider bleibt, die Verteilung wechselt. */
    expect(ist(neu, 0) + ist(neu, 1)).toBeCloseTo(ist(m, 0) + ist(m, 1), 5);
    expect(ist(neu, 0)).toBeGreaterThan(ist(m, 0));
    /* Nachvollziehbar: je Zelle ein Eintrag mit vorher, nachher und wer. */
    expect(a.aenderungen.map((x) => [x.personId, x.datum, x.von, x.nach, x.uebernommenVon])).toEqual([
      [P(0), "2026-12-09", "F", "N", "zl1"], [P(1), "2026-12-09", "N", "F", "zl1"]]);
    expect(a.protokoll).toMatchObject({ anzahl: 1, von: "zl1", rolle: "leitung", zeitraum: { von: "2026-12-09", bis: "2026-12-09" } });
    const z = ersetzenRueckgaengigAnwenden(neu, "2026-12", a.rueckgaengig, LEITUNG(), { benutzer: "zl1", variante: "standard" });
    expect(patchAnwenden(neu, z.patch).mandant.abweichungen).toEqual(vorher.abweichungen);
  });
  it("Verschieben: Monatsstunden bleiben, die Besetzung am Zieltag steigt, die Änderungseinträge nennen beide Tage", () => {
    const m = schiebefall();
    const r = lauf(m, "2026-12");
    const { datum, zielDatum } = r.aenderungen[0];
    const a = anwenden(m, "2026-12", r);
    const neu = patchAnwenden(m, a.patch).mandant;
    expect(ist(neu, 0)).toBeCloseTo(ist(m, 0), 5);
    mitTagesdatum("2026-11-20", () => {
      expect(besetzung(neu, zielDatum).F.anzahl).toBe(besetzung(m, zielDatum).F.anzahl + 1);
      expect(besetzung(neu, datum).F.diff).toBeGreaterThanOrEqual(0);
    });
    expect(a.aenderungen.map((x) => [x.datum, x.von, x.nach])).toEqual([[datum, "F", "-"], [zielDatum, "-", "F"]]);
    expect(a.protokoll.zeitraum).toEqual({ von: [datum, zielDatum].sort()[0], bis: [datum, zielDatum].sort()[1] });
  });
  it("Rücknahme nach einer späteren Änderung: ganz abgelehnt, nichts halb zurückgesetzt", () => {
    for (const fall of [tauschfall(), schiebefall()]) {
      const a = anwenden(fall, "2026-12", lauf(fall, "2026-12"));
      const neu = patchAnwenden(fall, a.patch).mandant;
      const [erste] = a.rueckgaengig.eintraege;
      neu.abweichungen[erste.schluessel] = "S";
      const z = ersetzenRueckgaengigAnwenden(neu, "2026-12", a.rueckgaengig, LEITUNG(), { benutzer: "zl1", variante: "standard" });
      expect(z).toMatchObject({ ok: false, grund: "eintrag-abgelehnt" });
    }
  });
  it("Übernahme nach Beginn des Tages (heute, vergangen): abgelehnt, für beide Tage einer Verschiebung", () => {
    const m = schiebefall();
    const r = lauf(m, "2026-12");
    const { datum, zielDatum } = r.aenderungen[0];
    for (const tag of [datum, zielDatum]) {
      const e = ersetzenAnwenden(m, "2026-12", r.aenderungen, LEITUNG(`${tag}T10:00:00.000Z`), { benutzer: "zl1", basis: "sha256:test", variante: "standard" });
      expect(e, tag).toMatchObject({ ok: false, grund: "vergangen" });
    }
  });
});

describe("Tausch mit festem Partner (Anträge): Wirkung und Nachvollziehbarkeit", () => {
  it("genehmigter Tausch schreibt beide Zellen und je Person einen Eintrag der Änderungshistorie; Ist-Zeiten und Abwesenheiten bleiben", () => {
    const m = betrieb(2);
    const tag = "2026-12-10";
    m.abweichungen = { [`${P(0)}|${tag}`]: "F", [`${P(1)}|${tag}`]: "-" };
    m.aenderungen = [{ id: "c0", personId: P(0), datum: "2026-12-01", von: "-", nach: "F" }];
    const neu = antragUmsetzen(m, { id: "t", typ: "tausch", personId: P(0), partnerId: P(1), von: tag, bis: tag });
    expect([neu.abweichungen[`${P(0)}|${tag}`], neu.abweichungen[`${P(1)}|${tag}`]]).toEqual(["-", "F"]);
    expect(neu.aenderungen.map((x) => [x.personId, x.datum, x.von, x.nach, x.vorlauf])).toEqual([
      [P(0), tag, "F", "-", 20], [P(1), tag, "-", "F", 20], [P(0), "2026-12-01", "-", "F", undefined]]);
    expect([neu.erfassung, neu.abwesenheiten]).toEqual([m.erfassung, m.abwesenheiten]);
  });
});

describe("Aufgabe „Tauschgesuch mit Meldung“ zählt nur, was die Börse noch zeigt", () => {
  const gesuch = (id, von, x = {}) => ({ id, personId: P(0), typ: "tausch", status: "offen", partnerId: null, interessenten: [P(1)], von, bis: von, ...x });
  const titel = (anfragen) => {
    const m = betrieb(2);
    m.anfragen = anfragen;
    const leitung = { ...m.personen[1], rolle: "leitung" };
    const a = tagesaufgaben({ db: { mandanten: [m] }, mandant: m, person: leitung, rolle: "kunde" }).find((x) => x.art === "boerse");
    return a ? a.titel : null;
  };
  it("vergangene, bestätigte und abgelehnte Gesuche zählen nicht; der heutige Tag zählt", () => {
    expect(titel([gesuch("alt", "2026-11-19"), gesuch("heute", "2026-11-20")])).toBe("1 Tauschgesuch mit Meldung");
    expect(titel([gesuch("alt", "2026-11-19"), gesuch("ja", "2026-11-25", { status: "genehmigt" }), gesuch("nein", "2026-11-26", { status: "abgelehnt" })])).toBeNull();
  });
});

describe("Tausch bestätigen durch die Schichtverantwortung (Schreibweg des Servers)", () => {
  const tag = "2026-12-10";
  const SV = { rolle: "subplaner", person: "sv1", betrieb: 0 };
  /** Zwei Einheiten; die Schichtverantwortung gehört zur ersten, `partnerEinheit` bestimmt, wo die zweite Person steht. */
  const fall = (partnerEinheit) => {
    const m = betrieb(2);
    const e1 = m.einheiten[0].id;
    m.einheiten = [m.einheiten[0], { id: "e-zwei", name: "Gruppe Zwei", versatz: 0, versatzTage: 0, farbe: "#356", pool: false, standortId: m.einheiten[0].standortId }];
    m.personen[1].zugehoerigkeit = [{ einheitId: partnerEinheit === 2 ? "e-zwei" : e1, ab: "2020-01-01" }];
    m.personen.push({ id: "sv1", vorname: "Test", nachname: "Schichtleitung", rolle: "subplaner", status: "aktiv", wochenstunden: 40,
      eintritt: "2020-01-01", zugehoerigkeit: [{ einheitId: e1, ab: "2020-01-01" }], qualifikationen: [] });
    m.abweichungen = { [`${P(0)}|${tag}`]: "F", [`${P(1)}|${tag}`]: "S" };
    m.anfragen = [{ id: "t1", personId: P(0), typ: "tausch", von: tag, bis: tag, status: "offen", partnerId: P(1), erstellt: "1", antwort: "" }];
    return { version: 9, mandanten: [m], session: null };
  };
  const bestaetigt = (g) => {
    const neu = structuredClone(g);
    const m = antragUmsetzen(neu.mandanten[0], neu.mandanten[0].anfragen[0]);
    neu.mandanten[0] = { ...m, anfragen: m.anfragen.map((a) => ({ ...a, status: "genehmigt" })) };
    return neu;
  };

  it("beide Personen in der eigenen Einheit: beide Zellen und beide Historieneinträge werden angenommen", () => {
    const g = fall(1);
    const e = zusammenfuehren(g, bestaetigt(g), SV);
    expect(e.verweigert).toBeUndefined();
    const m = e.mandanten[0];
    expect([m.abweichungen[`${P(0)}|${tag}`], m.abweichungen[`${P(1)}|${tag}`], m.anfragen[0].status]).toEqual(["S", "F", "genehmigt"]);
    expect(m.aenderungen.map((x) => [x.personId, x.von, x.nach])).toEqual([[P(0), "F", "S"], [P(1), "S", "F"]]);
  });
  it("Partner aus einer anderen Einheit: als Ganzes abgewiesen, es entsteht kein halber Tausch", () => {
    const g = fall(2);
    const vorher = JSON.stringify(g);
    const e = zusammenfuehren(g, bestaetigt(g), SV);
    expect(e.verweigert).toEqual(expect.stringContaining("nicht zu deinem Bereich"));
    expect(e.mandanten).toBeUndefined();
    expect(JSON.stringify(g)).toBe(vorher);
  });
});

describe("Ersetzen: keine Einheit fällt durch die Übernahme unter ihren Bedarf (E-15)", () => {
  const D = "2026-12-09";
  /** `n1` Personen in Einheit 1 (F braucht dort `soll`), `n2` in Einheit 2; tp-1000 (Einheit 1) hat an D den Ruhezeitkonflikt. */
  const zwei = (n1, n2, soll = 1) => {
    const m = betrieb(n1 + n2);
    const [e1] = m.einheiten.map((e) => e.id);
    if (!m.einheiten[1]) m.einheiten.push({ ...m.einheiten[0], id: "e-zwei", name: "Einheit zwei" });
    const e2 = m.einheiten[1].id;
    m.personen.forEach((p, i) => { p.zugehoerigkeit = [{ einheitId: i < n1 ? e1 : e2, ab: "2020-01-01" }]; });
    if (soll) m.einheiten[0].bedarf = { F: { mo_do: soll, fr: soll, sa: 0, so: 0 } };
    ruhezeit(m, 0, D);
    return { m, e1 };
  };
  const nach = (m, r) => {
    const x = { ...m, abweichungen: { ...m.abweichungen } };
    for (const a of r.aenderungen) { x.abweichungen[`${a.vonPersonId}|${a.datum}`] = "-"; x.abweichungen[`${a.nachPersonId}|${a.datum}`] = a.dienstId; }
    return x;
  };
  const fehltNicht = (m, e1) => Math.max(0, -besetzungEinheit(m, e1, D).F.diff);
  const nachrechnen = (m, liste) => verbesserungNachrechnen(m, "2026-12", liste.map(({ wirkung: _w, ...a }) => a), { heute: "2026-11-20" });

  it("Ersatz aus einer anderen Einheit, der eine Lücke öffnet, wird nicht vorgeschlagen", () => {
    const { m } = zwei(1, 1);
    expect(lauf(m, "2026-12").aenderungen).toEqual([]);
    const ohne = zwei(1, 1, 0).m;
    expect(typen(lauf(ohne, "2026-12"))).toEqual([["ersetzen", D, P(0), P(1)]]);   // Gegenprobe ohne Bedarf je Einheit
  });
  it("der Ersatz aus der eigenen Einheit wird gefunden, auch hinter vielen aus der anderen", () => {
    const { m, e1 } = zwei(2, 12);
    const x = m.personen.splice(1, 1)[0];
    m.personen.push(x);                                                             // in der Liste hinter allen anderen
    const r = lauf(m, "2026-12");
    expect(typen(r)).toEqual([["ersetzen", D, P(0), P(1)]]);
    expect(fehltNicht(nach(m, r), e1)).toBe(0);
  });
  it("ist die Einheit über Bedarf, darf auch jemand aus der anderen übernehmen", () => {
    const { m, e1 } = zwei(2, 1);
    setze(m, 1, D, "F");
    const r = lauf(m, "2026-12");
    expect(typen(r)).toEqual([["ersetzen", D, P(0), P(2)]]);
    expect(fehltNicht(nach(m, r), e1)).toBe(0);
  });
  it("Nachrechnung vor der Übernahme: ein inzwischen hinterlegter Bedarf macht die Ersetzung ungültig", () => {
    const { m } = zwei(1, 1, 0);
    const r = lauf(m, "2026-12");
    expect(nachrechnen(m, r.aenderungen)).toMatchObject({ ok: true });
    m.einheiten[0].bedarf = { F: { mo_do: 1, fr: 1, sa: 0, so: 0 } };
    expect(nachrechnen(m, r.aenderungen)).toMatchObject({ ok: false, pruefung: "verdraengt" });
  });
  it("Nachrechnung: zwei Ersetzungen, die nur zusammen unter den Bedarf führen, werden gemeinsam abgelehnt", () => {
    const { m, e1 } = zwei(3, 2, 0);
    setze(m, 2, D, "F");
    ruhezeit(m, 1, D);
    const r = lauf(m, "2026-12");
    expect(r.aenderungen.map((a) => [a.typ, a.vonPersonId])).toEqual([["ersetzen", P(0)], ["ersetzen", P(1)]]);
    expect(r.aenderungen.every((a) => [P(3), P(4)].includes(a.nachPersonId))).toBe(true);
    m.einheiten[0].bedarf = { F: { mo_do: 2, fr: 2, sa: 0, so: 0 } };               // drei da, zwei nötig: eine Abgabe geht, zwei nicht
    for (const a of r.aenderungen) expect(nachrechnen(m, [a])).toMatchObject({ ok: true });
    expect(nachrechnen(m, r.aenderungen)).toMatchObject({ ok: false, pruefung: "verdraengt" });
    const neu = lauf(m, "2026-12");
    expect(fehltNicht(nach(m, neu), e1) <= fehltNicht(m, e1)).toBe(true);
  });
  it("Ersetzen, dann Tauschen: jede vorgeschlagene Änderung besteht auch für sich; nie wird die ganze Liste verworfen", () => {
    /* tp-1001 (Einheit zwei) ersetzt tp-1000; dadurch wäre in Einheit zwei scheinbar Luft für einen Tausch von tp-1002. */
    const { m } = zwei(1, 2, 0);
    m.personen.push({ ...m.personen[0], id: P(3), nachname: "Person3" });
    m.einheiten[1].bedarf = { F: { mo_do: 1, fr: 1, sa: 0, so: 0 } };
    ruhezeit(m, 2, D);
    setze(m, 3, D, "N");
    const r = lauf(m, "2026-12");
    expect(r).toMatchObject({ ok: true });
    expect(r.aenderungen.length).toBeGreaterThan(0);
    for (const a of r.aenderungen) expect(nachrechnen(m, [a])).toMatchObject({ ok: true });
    expect(nachrechnen(m, r.aenderungen)).toMatchObject({ ok: true });
  });
});

describe("Freiwilliger Tausch: steht in der Historie, zählt nicht in Planungssicherheit und Verteilung", () => {
  const tag = "2026-11-25";                                                        // fünf Tage nach „heute“: kurzfristig
  const getauscht = () => {
    const m = betrieb(2);
    m.abweichungen = { [`${P(0)}|${tag}`]: "F", [`${P(1)}|${tag}`]: "S" };
    return antragUmsetzen(m, { id: "t1", personId: P(0), typ: "tausch", von: tag, bis: tag, partnerId: P(1) });
  };
  const kurz = (m) => verteilung(m, "2026-11-01", "2026-11-30").zeilen.map((z) => [z.person.id, z.kurzfristig]).sort();

  it("Historie trägt die Herkunft; beide Kennzahlen bleiben wie ohne Eintrag", () => {
    const m = getauscht();
    expect(m.aenderungen.map((x) => [x.personId, x.von, x.nach, x.quelle])).toEqual([[P(0), "F", "S", "tausch"], [P(1), "S", "F", "tausch"]]);
    expect(planungssicherheit(m, "2026-11")).toMatchObject({ gesamt: 0, kurzfristig: 0, anteil: 0, jePerson: {} });
    expect(kurz(m)).toEqual([[P(0), 0], [P(1), 0]]);
  });
  it("Gegenprobe: eine Änderung ohne diese Herkunft zählt in beiden", () => {
    const m = getauscht();
    m.aenderungen = [...m.aenderungen, { id: "c-x", personId: P(0), datum: tag, von: "S", nach: "N", vorlauf: 5 }];
    expect(planungssicherheit(m, "2026-11")).toMatchObject({ gesamt: 1, kurzfristig: 1, anteil: 100 });
    expect(kurz(m)).toEqual([[P(0), 1], [P(1), 0]]);
  });
  it("Schreibweg der Schichtverantwortung: die Herkunft „tausch“ bleibt, jede andere wird nicht übernommen", () => {
    const m = betrieb(2);
    m.personen.push({ id: "sv1", vorname: "Test", nachname: "Schichtleitung", rolle: "subplaner", status: "aktiv", wochenstunden: 40,
      eintritt: "2020-01-01", zugehoerigkeit: [{ einheitId: m.einheiten[0].id, ab: "2020-01-01" }], qualifikationen: [] });
    const alt = { version: 9, mandanten: [m], session: null };
    const neu = structuredClone(alt);
    neu.mandanten[0].aenderungen = [
      { id: "c-t", personId: P(0), datum: tag, von: "F", nach: "S", vorlauf: 5, quelle: "tausch" },
      { id: "c-p", personId: P(1), datum: tag, von: "S", nach: "F", vorlauf: 5, quelle: "planer-verbessern" }];
    const e = zusammenfuehren(alt, neu, { rolle: "subplaner", person: "sv1", betrieb: 0 });
    expect(e.verweigert).toBeUndefined();
    expect(e.mandanten[0].aenderungen.map((x) => [x.id, x.quelle])).toEqual([["c-t", "tausch"], ["c-p", undefined]]);
  });
  it("gefilterte Sichten (Schichtverantwortung, Betriebsrat) geben nur diese Herkunft weiter", () => {
    const m = getauscht();
    m.personen.push({ id: "sv1", vorname: "Test", nachname: "Schichtleitung", rolle: "subplaner", status: "aktiv", wochenstunden: 40,
      eintritt: "2020-01-01", zugehoerigkeit: [{ einheitId: m.einheiten[0].id, ab: "2020-01-01" }], qualifikationen: [] });
    for (const p of m.personen) p.bereich = m.einheiten[0].id;
    m.aenderungen.push({ id: "c-p", personId: P(0), datum: tag, von: "S", nach: "N", vorlauf: 5, quelle: "planer" });
    for (const sitzung of [{ rolle: "subplaner", person: "sv1", betrieb: 0 }, { rolle: "betriebsrat", person: "sv1", betrieb: 0 }]) {
      const sicht = bestandFuerRolle({ version: 9, mandanten: [m], session: null }, sitzung).mandanten[0];
      expect(sicht.aenderungen.map((x) => x.quelle), sitzung.rolle).toEqual(["tausch", "tausch", undefined]);
    }
  });
});
