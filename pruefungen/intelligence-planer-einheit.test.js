/* ==========================================================================
   PLANER — BEDARF JE EINHEIT (Wohnbereich, Station; server/lib/engine/planer-einheit.mjs)

   Geprüft am echten Planer-Kern (planeVorschlag, Weg „Planvorschlag“ mit sollOrientiert) mit einem synthetischen Betrieb aus zwei Einheiten
   und einem Springerpool, ohne Schichtfolge. Gemessen wird mit der Bereichsrechnung der Anzeige (bereich.mjs besetzungEinheit), nicht mit der
   Rechnung des Planers.
   1. Ohne Einheitenbedarf rechnet der Planer byteweise wie bisher (kein Feld `einheiten`, kein Rang `einheit`).
   2. Mit Bedarf je Einheit: jede Einheit an jedem Tag auf Bedarf, keine Überbesetzung; die betriebsweite Planung desselben Betriebs lässt
      Einheiten unter- und überbesetzt (Gegenprobe). Personen werden nur in ihrer Einheit eingeteilt.
   3. Springerpool: kein Springerdienst, solange die Personen der Einheiten reichen; reichen sie nicht, springen Springer genau dort ein —
      nie mehr, als den Einheiten fehlen. Eine Tageszuordnung (`einsatzbereiche`) zählt wie in der Bereichsansicht.
   4. Fachkraftquote je Einheit: jede Einheit hat an jedem Tag ihre Fachkraft, nicht nur der Betrieb in Summe.
   5. Das Regelwerk bleibt: Nachprüfung bestanden, Rang „Gesetz“ 0, Höchstzahl gewahrt, Tageswünsche erfüllt; deterministisch.
   6. Übernahme: Eine Einteilung, die nur die Lücke der Einheit schließt (betriebsweit ist die Kopfzahl erreicht), ist eine Lücke; eine
      Einteilung in der überbesetzten Einheit bleibt „keine-luecke“.
   7. Bericht: Erfüllungsbericht mit dem Konto der Einheiten (frisch gerechnet), Schema der Antwort, Text der Oberfläche, Grund „einheit“.
   8. Faden: Tageszuordnung und Rotation gehen an den Faden (Rotation ohne Vermerk und ohne Ziele), Ergebnis und Basis wie mit dem vollen
      Betrieb; eine geänderte Tageszuordnung macht den Vorschlag alt.
   Nur erfundene Daten. Aufruf: npx vitest run pruefungen/intelligence-planer-einheit.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { planeVorschlag, nachpruefen, rangVergleich } from "../server/lib/engine/planer.mjs";
import { einheitenRechner, EINHEIT_PASST } from "../server/lib/engine/planer-einheit.mjs";
import { besetzungEinheit } from "../server/lib/engine/bereich.mjs";
import { fachkraftQuoteDienste, istFachkraftQuote } from "../server/lib/engine/befunde.mjs";
import { erfuellungsbericht, BERICHT_GRUENDE } from "../server/lib/engine/erfuellungsbericht.mjs";
import { uebernahmePruefen, vorschlagBasis, rotationenFuerPlaner, ROTATION_PLANER_FELDER } from "../server/lib/engine/planer-uebernahme.mjs";
import { projektionFuerFaden, FADEN_FELDER } from "../server/lib/planer-auftrag.mjs";
import { berichtFuerAntwort } from "../server/lib/planer-aktion.mjs";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { BERICHT_STELLE_GRUND_TEXT, berichtAnzeige, einheitenText } from "../src/lib/planer-bericht.js";

const T0 = "2026-11-28T10:00:00.000Z";
const FREI = { betrieb: { an: true, am: T0, vonRolle: "leitung" }, betriebsratFrage: { antwort: "nein", am: T0, vonRolle: "leitung" }, planerSchalter: { an: true, am: T0, vonRolle: "leitung" } };
const YM = "2027-03", HEUTE = "2027-02-15";
const TAGE = Array.from({ length: 31 }, (_, i) => `${YM}-${String(i + 1).padStart(2, "0")}`);
const satz = (n) => ({ mo_do: n, fr: n, sa: n, so: n });

/**
 * Zwei Einheiten A und B und ein Springerpool SP; Frühdienst mit Bedarf je Einheit (`bedarf`), betriebsweit die Summe. Personen a0… in A,
 * b0… in B, s0… im Pool; ohne Schichtfolge. `mitBedarf: false` lässt den Bedarf je Einheit weg (derselbe Betrieb, betriebsweit geplant).
 */
function betrieb({ a = 6, b = 6, s = 2, bedarf = { A: 2, B: 2 }, mitBedarf = true, quote = null, fk = [] } = {}) {
  const m = baueLeerenBetrieb({ name: "Einheitenbetrieb", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" }).mandanten[0];
  const einheit = (id, pool) => ({ id, name: `Bereich ${id}`, farbe: "#017070", versatz: 0, pool, standortId: "st1" });
  m.einheiten = [einheit("A", false), einheit("B", false), einheit("SP", true)];
  if (mitBedarf) for (const e of m.einheiten) if (!e.pool) e.bedarf = { F: satz(bedarf[e.id]) };
  const person = (id, eid, springer) => ({ id, vorname: "Test", nachname: `Person ${id}`, geburtstag: "1985-05-05", eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: eid, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", springer, qualifikationen: fk.includes(id) ? ["q1"] : [] });
  m.personen = [...Array.from({ length: a }, (_, i) => person(`a${i}`, "A", false)), ...Array.from({ length: b }, (_, i) => person(`b${i}`, "B", false)),
    ...Array.from({ length: s }, (_, i) => person(`s${i}`, "SP", true))];
  const summe = bedarf.A + bedarf.B;
  m.dienstarten.forEach((d, k) => { d.mindest = satz(k === 0 ? summe : 0); });
  if (quote !== null) m.dienstarten[0].fachkraftQuote = quote;
  m.pakete = ["pflege"];
  m.einstellungen.kiSteuerung = structuredClone(FREI);
  return m;
}
const plane = (m, opt = {}) => mitTagesdatum(HEUTE, () => planeVorschlag(m, YM, { freigabe: true, sollOrientiert: true, ...opt }));
/** Lage der Einheiten nach der Bereichsrechnung der Anzeige: fehlende und überzählige Besetzungen im Frühdienst über den Monat. */
const lage = (m, abweichungen) => mitTagesdatum(HEUTE, () => {
  const stand = { ...m, abweichungen };
  const aus = { A: { fehlt: 0, ueber: 0 }, B: { fehlt: 0, ueber: 0 } };
  for (const d of TAGE) for (const eid of ["A", "B"]) { const x = besetzungEinheit(stand, eid, d).F; aus[eid].fehlt += Math.max(0, -x.diff); aus[eid].ueber += Math.max(0, x.diff); }
  return aus;
});
const springerDienste = (r) => r.gesetzt.filter((g) => g.personId.startsWith("s"));

describe("1. Ohne Einheitenbedarf: Ergebnis byteweise wie bisher", () => {
  it("kein Bedarf je Einheit, ein leerer Bedarf und ein Bedarf nur am Springerpool ändern nichts; das Ergebnis kennt weder `einheiten` noch den Rang `einheit`", () => {
    const ohne = plane(betrieb({ mitBedarf: false }));
    expect(ohne.status).toBe("ok");
    expect(ohne.gesetzt.length).toBeGreaterThan(100);
    expect(ohne.einheiten).toBeUndefined();
    expect(Object.keys(ohne.rang)).toEqual(["gesetz", "besetzung", "muss", "soll", "verteilung", "wunsch", "stabilitaet"]);
    const leer = betrieb({ mitBedarf: false }); for (const e of leer.einheiten) e.bedarf = {};
    expect(JSON.stringify(plane(leer))).toBe(JSON.stringify(ohne));
    const pool = betrieb({ mitBedarf: false }); pool.einheiten[2].bedarf = { F: satz(2) };
    expect(JSON.stringify(plane(pool))).toBe(JSON.stringify(ohne));
    expect(einheitenRechner(leer).an).toBe(false);
    expect(einheitenRechner(pool).an).toBe(false);
  });
  it("auch ohne die Option sollOrientiert und ohne Blöcke", () => {
    for (const opt of [{ sollOrientiert: false }, { bloecke: false }]) {
      const leer = betrieb({ mitBedarf: false }); for (const e of leer.einheiten) e.bedarf = {};
      expect(JSON.stringify(plane(leer, opt)), JSON.stringify(opt)).toBe(JSON.stringify(plane(betrieb({ mitBedarf: false }), opt)));
    }
  });
});

describe("2. Mit Bedarf je Einheit: jede Einheit auf Bedarf, keine Überbesetzung", () => {
  it("Gegenprobe: betriebsweit geplant fehlt im Betrieb nichts, aber Einheiten sind unter- und überbesetzt", () => {
    const r = plane(betrieb({ mitBedarf: false }));
    expect(r.offen).toEqual([]);
    const l = lage(betrieb(), r.abweichungen);
    expect(l.A.fehlt + l.B.fehlt).toBeGreaterThan(10);
    expect(l.A.ueber + l.B.ueber).toBeGreaterThan(0);
  });
  it("mit Bedarf: keine Einheit unter oder über Bedarf, betriebsweit nichts offen; das Ergebnis nennt das Konto der Einheiten", () => {
    const m = betrieb();
    const r = plane(m);
    expect(r.status).toBe("ok");
    expect(r.offen).toEqual([]);
    expect(lage(m, r.abweichungen)).toEqual({ A: { fehlt: 0, ueber: 0 }, B: { fehlt: 0, ueber: 0 } });
    expect(r.rang).toMatchObject({ gesetz: 0, besetzung: 0, einheit: 0 });
    expect(r.einheiten.vorher).toMatchObject({ fehlt: 124, ueber: 0, netto: 124 });
    expect(r.einheiten.nachher).toEqual({ fehlt: 0, ueber: 0, quoteFehlt: 0, springerOhneZuordnung: 0, netto: 0,
      einheiten: [{ einheitId: "A", fehlt: 0, ueber: 0, quoteFehlt: 0 }, { einheitId: "B", fehlt: 0, ueber: 0, quoteFehlt: 0 }] });
    /* Nur Einheiten und Zahlen im Konto, keine Person. */
    expect(JSON.stringify(r.einheiten)).not.toMatch(/personId|"a\d"|"b\d"/);
  });
  it("ungleicher Bedarf (3 und 1) wird je Einheit getroffen, nicht im Verhältnis der Kopfzahl", () => {
    const m = betrieb({ bedarf: { A: 3, B: 1 } });
    const r = plane(m);
    expect(lage(m, r.abweichungen)).toEqual({ A: { fehlt: 0, ueber: 0 }, B: { fehlt: 0, ueber: 0 } });
    expect(r.gesetzt.filter((g) => g.personId.startsWith("a")).length).toBe(93);
    expect(r.gesetzt.filter((g) => g.personId.startsWith("b")).length).toBe(31);
  });
  it("auch mit der festen Höchstzahl (ohne sollOrientiert) wird niemand in einer fremden Einheit oder über Bedarf eingeteilt", () => {
    const m = betrieb();
    const r = plane(m, { sollOrientiert: false });
    const l = lage(m, r.abweichungen);
    expect(l.A.ueber + l.B.ueber).toBe(0);
    expect(r.einheiten.nachher.ueber).toBe(0);
    expect(r.einheiten.vorher).toBeUndefined();   // der Bestand wird nur im Soll-Modus vorab gerechnet
  });
});

describe("3. Springerpool nur, wo die Einheit sonst unterbesetzt bleibt", () => {
  it("reichen die Personen der Einheiten, bekommt kein Springer einen Dienst", () => {
    expect(springerDienste(plane(betrieb()))).toEqual([]);
  });
  it("reichen sie in einer Einheit nicht, springen Springer dort ein — an keinem Tag mehr, als den Einheiten fehlen", () => {
    const m = betrieb({ b: 2 });
    const r = plane(m);
    const sp = springerDienste(r);
    expect(sp.length).toBeGreaterThan(0);
    const l = lage(m, r.abweichungen);
    expect(l.A).toEqual({ fehlt: 0, ueber: 0 });
    expect(l.B.ueber).toBe(0);
    /* Springer ohne Tageszuordnung zählen in keiner Einheit: Die Bereichsrechnung weist ihre Stellen weiter als fehlend aus; netto fehlt nichts. */
    expect(l.B.fehlt).toBe(sp.length);
    expect(r.einheiten.nachher).toMatchObject({ fehlt: sp.length, springerOhneZuordnung: sp.length, netto: 0, ueber: 0 });
    expect(r.offen).toEqual([]);
    mitTagesdatum(HEUTE, () => {
      const stand = { ...m, abweichungen: r.abweichungen };
      for (const d of TAGE) expect(sp.filter((g) => g.datum === d).length, d).toBe(Math.max(0, -besetzungEinheit(stand, "B", d).F.diff));
    });
    /* Die Personen der Einheit B arbeiten zuerst: beide mindestens bis zum Monatssoll, bevor ein Springer einspringt. */
    for (const id of ["b0", "b1"]) expect(r.gesetzt.filter((g) => g.personId === id).length, id).toBeGreaterThanOrEqual(20);
  });
  it("eine Tageszuordnung zählt wie in der Bereichsansicht: ein zugeordneter Springer deckt die Einheit, eine Aushilfe zählt in der anderen Einheit", () => {
    const m = betrieb();
    m.abweichungen = { [`s0|${YM}-10`]: "F", [`a0|${YM}-11`]: "F" };
    m.einsatzbereiche = { [`s0|${YM}-10`]: "B", [`a0|${YM}-11`]: "B" };
    const r = plane(m);
    expect(lage(m, r.abweichungen)).toEqual({ A: { fehlt: 0, ueber: 0 }, B: { fehlt: 0, ueber: 0 } });
    expect(r.gesetzt.filter((g) => g.datum === `${YM}-10` && g.personId.startsWith("b")).length).toBe(1);
    expect(r.gesetzt.filter((g) => g.datum === `${YM}-11` && g.personId.startsWith("b")).length).toBe(1);
    expect(r.gesetzt.filter((g) => g.datum === `${YM}-11` && g.personId.startsWith("a")).length).toBe(2);
  });
  it("Rechner: Person der Einheit nur für die eigene Lücke, Springer nur bei Netto-Lücke und nur, wenn freigegeben", () => {
    const m = betrieb();
    const d = `${YM}-10`;
    m.abweichungen = { [`a0|${d}`]: "F", [`a1|${d}`]: "F", [`b0|${d}`]: "F" };
    mitTagesdatum(HEUTE, () => {
      const R = einheitenRechner(m);
      const p = (id) => m.personen.find((x) => x.id === id);
      expect(R.passt(m, p("a2"), d, "F")).toBe(EINHEIT_PASST.nein);        // A ist auf Bedarf
      expect(R.passt(m, p("b1"), d, "F")).toBe(EINHEIT_PASST.einheit);     // B fehlt eine Person
      expect(R.passt(m, p("s0"), d, "F", 1, false)).toBe(EINHEIT_PASST.nein);
      expect(R.passt(m, p("s0"), d, "F", 1, true)).toBe(EINHEIT_PASST.pool);
      expect(R.passt(m, p("a2"), d, "S")).toBe(EINHEIT_PASST.betrieb);     // Spätdienst trägt keinen Bedarf je Einheit
      /* Steht schon ein Springer ohne Tageszuordnung im Dienst, ist die Lücke gedeckt: niemand kommt mehr dazu. */
      const mit = { ...m, abweichungen: { ...m.abweichungen, [`s0|${d}`]: "F" } };
      expect(R.lage(mit, d, "F")).toMatchObject({ fehlt: 1, frei: 1, netto: 0 });
      expect(R.passt(mit, p("b1"), d, "F")).toBe(EINHEIT_PASST.nein);
      expect(R.passt(mit, p("s1"), d, "F")).toBe(EINHEIT_PASST.betrieb);
      expect(R.offen(mit, d, "F")).toBe(false);
    });
  });
});

describe("4. Fachkraftquote je Einheit", () => {
  const FK = ["a0", "a1", "a2", "b0", "b1", "b2"];
  const ohneFk = (m, abweichungen) => mitTagesdatum(HEUTE, () => {
    const stand = { ...m, abweichungen }, info = fachkraftQuoteDienste(m).get("F");
    let n = 0;
    for (const d of TAGE) for (const eid of ["A", "B"]) { const x = besetzungEinheit(stand, eid, d).F; if (x.anzahl && !x.personen.some((p) => istFachkraftQuote(m, p, info))) n++; }
    return n;
  });
  it("jede Einheit hat an jedem Tag ihre Fachkraft (Quote 50 % von 2), Kopfzahl auf Bedarf", () => {
    const m = betrieb({ quote: 0.5, fk: FK });
    expect(fachkraftQuoteDienste(m).get("F")).toEqual({ quote: 0.5, quals: ["q1"] });
    const r = plane(m);
    expect(r.status).toBe("ok");
    expect(lage(m, r.abweichungen)).toEqual({ A: { fehlt: 0, ueber: 0 }, B: { fehlt: 0, ueber: 0 } });
    expect(ohneFk(m, r.abweichungen)).toBe(0);
    expect(r.rang).toMatchObject({ einheit: 0, einheitQuote: 0, quote: 0 });
    expect(r.einheiten.nachher.quoteFehlt).toBe(0);
  });
  it("fehlt einer Einheit die Fachkraft, bleibt das sichtbar (Konto, Rang) — eine Fachkraft der anderen Einheit wird dafür nicht eingeteilt", () => {
    const m = betrieb({ quote: 0.5, fk: ["a0", "a1", "a2", "a3"] });   // B hat keine Fachkraft
    const r = plane(m);
    expect(r.status).toBe("ok");
    const l = lage(m, r.abweichungen);
    expect(l.A).toEqual({ fehlt: 0, ueber: 0 });
    expect(l.B.ueber).toBe(0);
    expect(r.einheiten.nachher.einheiten.find((x) => x.einheitId === "A").quoteFehlt).toBe(0);
    expect(r.einheiten.nachher.einheiten.find((x) => x.einheitId === "B").quoteFehlt).toBeGreaterThan(0);
    expect(r.rang.einheitQuote).toBeGreaterThan(0);
  });
});

describe("5. Das Regelwerk bleibt; deterministisch", () => {
  it("jede Einteilung besteht die unveränderte Nachprüfung; Höchstzahl gewahrt; gleiche Eingabe, gleiches Ergebnis", () => {
    const m = betrieb({ b: 2 });
    const r = plane(m), r2 = plane(m);
    expect(JSON.stringify(r2)).toBe(JSON.stringify(r));
    const np = mitTagesdatum(HEUTE, () => nachpruefen(m, { ...m, abweichungen: r.abweichungen }, r.gesetzt, neuesVorgabenBudget()));
    expect(np.durch).toBe(true);
    expect(np.gesetz).toBe(0);
    const je = {}; for (const g of r.gesetzt) je[g.personId] = (je[g.personId] || 0) + 1;
    for (const n of Object.values(je)) expect(n).toBeLessThanOrEqual(31);
    /* Kein Eintrag außerhalb der Form des Vorschlags (keine Einheit, keine Tageszuordnung am Eintrag). */
    for (const g of r.gesetzt) expect(Object.keys(g)).toEqual(["personId", "datum", "dienstId", "art"]);
  });
  it("Tageswünsche bleiben ein weiches Ziel innerhalb der Einheit: „möchte“ wird erfüllt, „lieber nicht“ gemieden, keine Stelle bleibt deshalb offen", () => {
    const m = betrieb();
    m.wuensche = [{ id: "w1", personId: "a5", datum: `${YM}-03`, art: "moechte" }, { id: "w2", personId: "b5", datum: `${YM}-04`, art: "moechte" },
      { id: "w3", personId: "a0", datum: `${YM}-05`, art: "lieber_nicht" }, { id: "w4", personId: "b0", datum: `${YM}-06`, art: "lieber_nicht" }];
    const r = plane(m);
    expect(lage(m, r.abweichungen)).toEqual({ A: { fehlt: 0, ueber: 0 }, B: { fehlt: 0, ueber: 0 } });
    expect(r.abweichungen[`a5|${YM}-03`]).toBe("F");
    expect(r.abweichungen[`b5|${YM}-04`]).toBe("F");
    expect(r.abweichungen[`a0|${YM}-05`]).toBeUndefined();
    expect(r.abweichungen[`b0|${YM}-06`]).toBeUndefined();
  });
  it("Rang: bei gleicher betriebsweiter Besetzung entscheidet die Lücke der Einheiten, dann ihre Quote; ohne die Felder wie bisher", () => {
    const basis = { gesetz: 0, besetzung: 3, quote: 0, muss: 0, soll: 0, verteilung: null, wunsch: null, stabilitaet: 5 };
    expect(rangVergleich({ ...basis, einheit: 1 }, { ...basis, einheit: 2 })).toBeLessThan(0);
    expect(rangVergleich({ ...basis, einheit: 1, einheitQuote: 4 }, { ...basis, einheit: 1, einheitQuote: 2 })).toBeGreaterThan(0);
    expect(rangVergleich({ ...basis, besetzung: 2, einheit: 9 }, { ...basis, einheit: 0 })).toBeLessThan(0);
    expect(rangVergleich({ ...basis, einheit: 1 }, basis)).toBe(0);
  });
});

describe("6. Übernahme", () => {
  const kontext = { rolle: "leitung", demo: false, jetzt: "2027-02-15T10:00:00.000Z", freigabe: true, bestaetigt: true };
  const TAG = `${YM}-10`;
  /* Bestand: am 10. vier Personen der Einheit A im Frühdienst (A zwei über Bedarf), B leer — betriebsweit ist die Kopfzahl erreicht. */
  const mitUeberhang = (o) => { const m = betrieb(o); m.abweichungen = Object.fromEntries(["a0", "a1", "a2", "a3"].map((id) => [`${id}|${TAG}`, "F"])); return m; };
  it("der Planer füllt die Lücke der Einheit B, obwohl betriebsweit niemand fehlt; die Übernahme erkennt sie als Lücke", () => {
    const m = mitUeberhang();
    const r = plane(m);
    const am = r.gesetzt.filter((g) => g.datum === TAG);
    expect(am.map((g) => g.personId[0])).toEqual(["b", "b"]);
    expect(r.offen.filter((x) => x.datum === TAG)).toEqual([]);
    const u = mitTagesdatum(HEUTE, () => uebernahmePruefen(m, YM, { ...r, basis: vorschlagBasis(m, YM) }, am, kontext));
    expect(u.ok).toBe(true);
    /* Der ganze Vorschlag ist übernehmbar. */
    expect(mitTagesdatum(HEUTE, () => uebernahmePruefen(m, YM, { ...r, basis: vorschlagBasis(m, YM) }, r.gesetzt, kontext)).ok).toBe(true);
  });
  it("derselbe Eintrag ohne Bedarf je Einheit und ein Eintrag in der überbesetzten Einheit bleiben „keine-luecke“", () => {
    const m = mitUeberhang();
    const eB = { personId: "b0", datum: TAG, dienstId: "F", art: "einzel" }, eA = { personId: "a4", datum: TAG, dienstId: "F", art: "einzel" };
    const pruefe = (x, e) => JSON.stringify(mitTagesdatum(HEUTE, () => uebernahmePruefen(x, YM, { status: "ok", ym: YM, gesetzt: [e], basis: vorschlagBasis(x, YM) }, [e], kontext)));
    expect(pruefe(m, eB)).toContain("\"ok\":true");
    expect(pruefe(m, eA)).toContain("keine-luecke");
    expect(pruefe(mitUeberhang({ mitBedarf: false }), eB)).toContain("keine-luecke");
    /* Ein dritter Eintrag in B über den Bedarf hinaus ist keine Lücke mehr. */
    const drei = ["b0", "b1", "b2"].map((id) => ({ personId: id, datum: TAG, dienstId: "F", art: "einzel" }));
    const u = mitTagesdatum(HEUTE, () => uebernahmePruefen(m, YM, { status: "ok", ym: YM, gesetzt: drei, basis: vorschlagBasis(m, YM) }, drei, kontext));
    expect(JSON.stringify(u)).toContain("keine-luecke");
  });
});

describe("7. Bericht", () => {
  it("der Erfüllungsbericht nimmt den Vorschlag an und nennt das Konto der Einheiten (frisch gerechnet, nur Summen)", () => {
    const m = betrieb({ b: 2 });
    const r = plane(m);
    const b = mitTagesdatum(HEUTE, () => erfuellungsbericht(m, r));
    expect(b.ok).toBe(true);
    const n = r.einheiten.nachher;
    /* Erwartung angepasst (Springer-Zuordnung im Bericht): Das Konto des Berichts rechnet mit den Tageszuordnungen des Vorschlags. Die Springerdienste,
       die das Ergebnis vor der Zuordnung als „ohne Zuordnung“ führt, sind im Bericht zugeordnet (`springerZugeordnet`), die Lücke, die sie decken, fehlt nicht mehr. */
    expect(b.zusammenfassung.einheiten).toEqual({ fehlt: n.fehlt - n.springerOhneZuordnung, ueber: n.ueber, quoteFehlt: n.quoteFehlt, springerOhneZuordnung: 0, netto: n.netto,
      ...(n.springerOhneZuordnung ? { springerZugeordnet: n.springerOhneZuordnung } : {}) });
    /* Nicht aus dem Ergebnis übernommen: ein verfälschtes Konto im Ergebnis ändert den Bericht nicht. */
    const bx = mitTagesdatum(HEUTE, () => erfuellungsbericht(m, { ...r, einheiten: { nachher: { ...n, fehlt: 0, netto: 99 } } }));
    expect(bx.zusammenfassung.einheiten).toEqual(b.zusammenfassung.einheiten);
  });
  it("ohne Einheitenbedarf fehlt die Angabe im Bericht", () => {
    const m = betrieb({ mitBedarf: false });
    const b = mitTagesdatum(HEUTE, () => erfuellungsbericht(m, plane(m)));
    expect(b.ok).toBe(true);
    expect(b.zusammenfassung.einheiten).toBeUndefined();
  });
  it("die Antwort des Servers (Schema) lässt das Konto zu; die Oberfläche nennt es als Notiz", () => {
    const m = betrieb({ b: 2 });
    const r = plane(m);
    const a = mitTagesdatum(HEUTE, () => berichtFuerAntwort(m, r));
    expect(a.berichtGrund).toBeNull();
    expect(a.bericht.zusammenfassung.einheiten.netto).toBe(0);
    const mod = berichtAnzeige(a.bericht, null, m, YM);
    expect(mod.verfuegbar).toBe(true);
    expect(mod.notizen.some((t) => t.startsWith("Bedarf je Einheit: "))).toBe(true);
  });
  it("Text: nur, wenn etwas zu sagen ist; Zahlen der Einheiten, keine Person; ungültige Form ergibt keinen Text", () => {
    expect(einheitenText({ fehlt: 0, ueber: 0, quoteFehlt: 0, springerOhneZuordnung: 0, netto: 0 })).toBeNull();
    expect(einheitenText({ fehlt: 5, ueber: 0, quoteFehlt: 0, springerOhneZuordnung: 3, netto: 2 }))
      .toBe("Bedarf je Einheit: In den Einheiten fehlen zusammen 5 Besetzungen; 3 davon decken Dienste aus dem Springerpool, sobald die Planung die Springer am Tag einer Einheit zuordnet; 2 bleiben offen.");
    expect(einheitenText({ fehlt: 1, ueber: 2, quoteFehlt: 1, springerOhneZuordnung: 0, netto: 1 }))
      .toBe("Bedarf je Einheit: In den Einheiten fehlt 1 Besetzung; 1 bleibt offen. 2 Besetzungen liegen über dem Bedarf einer Einheit. In 1 Dienst erreicht eine Einheit die Fachkraftquote nicht.");
    for (const falsch of [null, {}, { fehlt: 1 }, { fehlt: "1", ueber: 0, quoteFehlt: 0, springerOhneZuordnung: 0, netto: 0 }]) expect(einheitenText(falsch)).toBeNull();
  });
  it("„einheit“ ist ein Grund der offenen Stelle mit Text; reicht die Einheit samt Springerpool nicht, bleibt die Stelle mit diesem Grund offen", () => {
    expect(BERICHT_GRUENDE).toContain("einheit");
    expect(BERICHT_STELLE_GRUND_TEXT.einheit).toMatch(/Einheit/);
    expect(Object.keys(BERICHT_STELLE_GRUND_TEXT).sort()).toEqual([...BERICHT_GRUENDE].sort());
    const m = betrieb({ b: 1, s: 0 });   // B: eine Person für zwei Stellen je Tag, kein Springer; A hat freie Personen
    const r = plane(m);
    expect(r.status).toBe("ok");
    const l = lage(m, r.abweichungen);
    expect(l.A).toEqual({ fehlt: 0, ueber: 0 });
    expect(l.B.fehlt).toBeGreaterThan(31);
    expect(r.gesetzt.filter((g) => g.personId.startsWith("a")).length).toBe(62);
    expect(r.offen.length).toBe(31);
    expect(r.offen.filter((x) => x.grund === "einheit").length).toBeGreaterThan(0);
    expect(r.offen.every((x) => ["einheit", "hoechstzahl"].includes(x.grund))).toBe(true);
    const b = mitTagesdatum(HEUTE, () => erfuellungsbericht(m, r));
    expect(b.ok).toBe(true);
    expect(b.zusammenfassung.einheiten.netto).toBe(l.B.fehlt);
  });
});

describe("8. Faden: Tageszuordnung und Rotation in Projektion und Basis", () => {
  it("die Projektion trägt `einsatzbereiche` unverändert und `rotationen` ohne Vermerk und ohne Ziele", () => {
    expect(FADEN_FELDER).toContain("einsatzbereiche");
    expect(FADEN_FELDER).toContain("rotationen");
    expect([...ROTATION_PLANER_FELDER]).toEqual(["id", "personId", "art", "von", "bis", "einheitId", "bestaetigt"]);
    const m = betrieb();
    m.einsatzbereiche = { [`a0|${YM}-11`]: "B" };
    m.rotationen = {
      "r1|2027-03-01": { id: "r1", personId: "a1", art: "einsatz", einheitId: "B", von: "2027-03-01", bis: "2027-03-14" },
      "r2|2027-03-01": { id: "r2", personId: "a2", art: "zugehoerigkeit", einheitId: "B", von: "2027-03-01", bestaetigt: "2027-02-10", vermerk: "VERMERK-FREITEXT Gespräch mit Testperson" },
      "r3|2027-03-01": { id: "r3", personId: "a3", art: "ziel", einheitId: "B", von: "2027-03-01", pflicht: true },
    };
    const p = projektionFuerFaden(m);
    expect(p.einsatzbereiche).toEqual(m.einsatzbereiche);
    expect(Object.keys(p.rotationen)).toEqual(["r1|2027-03-01", "r2|2027-03-01"]);
    expect(JSON.stringify(p.rotationen)).not.toContain("VERMERK-FREITEXT");
    expect(p.rotationen["r2|2027-03-01"]).toEqual({ id: "r2", personId: "a2", art: "zugehoerigkeit", von: "2027-03-01", einheitId: "B", bestaetigt: "2027-02-10" });
    for (const unlesbar of [null, "x", 7, []]) expect(rotationenFuerPlaner(unlesbar)).toBe(unlesbar);
  });
  it("gleiches Ergebnis und gleiche Basis wie mit dem vollen Betrieb, auch mit Tageszuordnung und Rotation", () => {
    const m = betrieb();
    m.abweichungen = { [`a0|${YM}-11`]: "F" };
    m.einsatzbereiche = { [`a0|${YM}-11`]: "B" };
    m.rotationen = { "r2|2027-03-01": { id: "r2", personId: "a2", art: "zugehoerigkeit", einheitId: "B", von: "2027-03-01", bestaetigt: "2027-02-10", vermerk: "Vermerk der Leitung" } };
    const p = projektionFuerFaden(m);
    expect(vorschlagBasis(p, YM)).toBe(vorschlagBasis(m, YM));
    const voll = plane(m), teil = plane(p);
    expect(JSON.stringify(teil)).toBe(JSON.stringify(voll));
    expect(lage(m, voll.abweichungen)).toEqual({ A: { fehlt: 0, ueber: 0 }, B: { fehlt: 0, ueber: 0 } });
  });
  it("Basis: ohne Tageszuordnung und Rotation wie bisher; eine Tageszuordnung im Fenster ändert sie, eine weit außerhalb nicht", () => {
    const m = betrieb();
    const ohne = vorschlagBasis(m, YM);
    expect(vorschlagBasis({ ...m, einsatzbereiche: {}, rotationen: {} }, YM)).toBe(ohne);
    expect(vorschlagBasis({ ...m, einsatzbereiche: { [`a0|${YM}-11`]: "B" } }, YM)).not.toBe(ohne);
    expect(vorschlagBasis({ ...m, einsatzbereiche: { "a0|2026-06-11": "B" } }, YM)).toBe(ohne);
    const rot = { "r1|2027-03-01": { id: "r1", personId: "a1", art: "einsatz", einheitId: "B", von: "2027-03-01", bis: "2027-03-14" } };
    expect(vorschlagBasis({ ...m, rotationen: rot }, YM)).not.toBe(ohne);
    /* Eine seit dem Vorschlag geänderte Tageszuordnung macht den Vorschlag alt. */
    const r = plane(m);
    const kontext = { rolle: "leitung", demo: false, jetzt: "2027-02-15T10:00:00.000Z", freigabe: true, bestaetigt: true };
    const spaeter = { ...m, einsatzbereiche: { [`a0|${YM}-11`]: "B" } };
    const u = mitTagesdatum(HEUTE, () => uebernahmePruefen(spaeter, YM, { ...r, basis: ohne }, r.gesetzt.slice(0, 3), kontext));
    expect(u).toMatchObject({ ok: false, grund: "seit-vorschlag-geaendert" });
  });
});
