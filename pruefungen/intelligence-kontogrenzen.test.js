/* ==========================================================================
   GRENZEN DES STUNDENKONTOS: WARNSCHWELLE UND HARTE GRENZE
   (Betreiberentscheidung 15.12.2026; server/lib/kontogrenzen.mjs)

   1. Die Grenzen des Betriebs: Warnschwelle = bisheriges Feld ausgleichGrenze (sonst 40 h), harte Grenze = kontoGrenzeHart
      (fehlt: keine). Ungültige Angabe wirkt nie; der Schreibweg weist eine neue ungültige Angabe ab, unverändert blockiert nicht.
   2. Urteil über einen Kontostand: „über der harten Grenze“ (Überschreitung, Stufe danger) ist etwas anderes als „über der Grenze“
      (Warnschwelle, Hinweis). Ohne harte Grenze dieselben Texte wie bisher (Zeitkonten, Jahresübersicht, Datei).
   3. Planer: ohne hinterlegte harte Grenze unverändert (auch die Form der Angabe). Mit harter Grenze: nie ein Konto darüber durch
      Mehrarbeit — auch ohne Einstellung der Mehrarbeit; die Warnschwelle kürzt dann nichts und wird nur gezählt.
   4. Bericht und Oberfläche: Erfüllungsbericht und Schema der Antwort tragen die Angabe (Positivliste, nur Summen); Texte.
   5. Konto und Anzeige: Ausgleichsbedarf nennt die Überschreitung der harten Grenze; die Summen zählen sie eigens.
   Nur erfundene Daten. Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-kontogrenzen.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { planeVorschlag } from "../server/lib/engine/planer.mjs";
import { kontoGrenzen, kontoUrteil, kontoGrenzeHartFehler, diensteBisHart, bestandKontoregelnFehler, KONTOGRENZE, KONTOGRENZE_HART_FELD,
  KONTO_URTEIL_TEXT } from "../server/lib/kontogrenzen.mjs";
import { erfuellungsbericht } from "../server/lib/engine/erfuellungsbericht.mjs";
import { berichtFuerAntwort } from "../server/lib/planer-aktion.mjs";
import { sollStunden, istStunden, kontoPrognose } from "../server/lib/engine/plan.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { dauer } from "../server/lib/schutzpruefung.mjs";
import { mehrarbeitText } from "../src/lib/planer-bericht.js";
import { planerMehrarbeitZustand } from "../src/lib/planer-oberflaeche.js";
import { grenzeUrteil, grenzeVon, grenzenVon, grenzenText, zeitkontenSumme } from "../src/lib/zeitkonten.js";
import { jahresuebersichtSumme } from "../src/lib/jahresuebersicht.js";
import { ausgleichBedarf, ausgleichTage, tagesaufgaben } from "../src/lib/fachlogik.js";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { KontoregelnFelder, kontoGrenzeHartEingabe } from "../src/ansichten/regelwerk.jsx";
import { Kontoblatt } from "../src/ansichten/kontoblatt.jsx";

const T0 = "2026-11-28T10:00:00.000Z";
const FREI = { betrieb: { an: true, am: T0, vonRolle: "leitung" }, betriebsratFrage: { antwort: "nein", am: T0, vonRolle: "leitung" }, planerSchalter: { an: true, am: T0, vonRolle: "leitung" } };
const YM = "2027-03", HEUTE = "2027-02-15";

/** Wie in intelligence-planer-mehrarbeit.test.js: zehn Personen ohne Schichtfolge, Eintritt am Monatsersten (das Konto beginnt mit dem
    Übertrag), acht mit 40 h, zwei mit 20 h; mehr Bedarf, als das Monatssoll aller hergibt. */
function betrieb({ mehrarbeit, ausgleichGrenze, hart, uebertrag = 0 } = {}) {
  const m = baueLeerenBetrieb({ name: "Kontogrenzenbetrieb", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" }).mandanten[0];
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
  if (hart !== undefined) m.einstellungen[KONTOGRENZE_HART_FELD] = hart;
  return m;
}
const plane = (m, opt = {}) => mitTagesdatum(HEUTE, () => planeVorschlag(m, YM, { freigabe: true, sollOrientiert: true, ...opt }));
/** Konto am Monatsende je Person, vor und mit dem Vorschlag. */
const konten = (m, r) => mitTagesdatum(HEUTE, () => { const s = { ...m, abweichungen: r.abweichungen };
  return m.personen.map((p) => ({ id: p.id, vorher: kontoPrognose(m, p, YM), nachher: kontoPrognose(s, p, YM),
    ueberSoll: Math.round((istStunden(s, p, YM).gesamt - sollStunden(s, p, YM)) * 100) / 100 })); });

describe("1. Grenzen des Betriebs", () => {
  it("ohne Angaben: Warnschwelle 40 h wie bisher, keine harte Grenze", () => {
    expect(kontoGrenzen({ einstellungen: {} })).toEqual({ warn: 40, warnHinterlegt: false, hart: null });
    expect(kontoGrenzen(null)).toEqual({ warn: 40, warnHinterlegt: false, hart: null });
    expect(KONTOGRENZE.warnStandard).toBe(40);
  });
  it("hinterlegt: ausgleichGrenze ist die Warnschwelle, kontoGrenzeHart die harte Grenze", () => {
    expect(kontoGrenzen({ einstellungen: { ausgleichGrenze: 25, kontoGrenzeHart: 60 } })).toEqual({ warn: 25, warnHinterlegt: true, hart: 60 });
    expect(kontoGrenzen({ einstellungen: { ausgleichGrenze: "25" } })).toEqual({ warn: 25, warnHinterlegt: true, hart: null });
    expect(kontoGrenzen(betrieb())).toEqual({ warn: 40, warnHinterlegt: true, hart: null });   // ein neuer Betrieb trägt 40 h als Warnschwelle
  });
  it("ungültige Warnschwelle (boolean, Array, leer, <= 0, NaN) wird nicht zu 1/25 umgewandelt", () => {
    for (const falsch of [true, false, [25], {}, "", "   ", 0, -10, NaN, Infinity, null, undefined]) {
      expect(kontoGrenzen({ einstellungen: { ausgleichGrenze: falsch } }), String(falsch))
        .toEqual({ warn: 40, warnHinterlegt: false, hart: null });
      expect(grenzeVon({ einstellungen: { ausgleichGrenze: falsch } }), String(falsch)).toBe(40);
    }
    expect(grenzeVon({ einstellungen: { ausgleichGrenze: 25 } })).toBe(25);
  });
  it("ungültige harte Grenze wirkt nie; Wertform", () => {
    for (const falsch of [0, -5, "60", NaN, Infinity, 2001, {}, [], true]) {
      expect(kontoGrenzeHartFehler(falsch), String(falsch)).toBeTruthy();
      expect(kontoGrenzen({ einstellungen: { kontoGrenzeHart: falsch } }).hart).toBeNull();
    }
    for (const gut of [undefined, null, 0.5, 60, 2000]) expect(kontoGrenzeHartFehler(gut)).toBeNull();
  });
  it("Schreibweg: neue oder geänderte ungültige Angabe abgewiesen (Feld benannt); unverändert, gültig und entfernt gehen durch", () => {
    const b = (w) => ({ mandanten: [{ id: "m1", einstellungen: w === undefined ? {} : { kontoGrenzeHart: w } }] });
    expect(bestandKontoregelnFehler(null, b(-1))).toMatchObject({ feld: "mandanten[0].einstellungen.kontoGrenzeHart" });
    expect(bestandKontoregelnFehler(b(60), b("viel"))).toBeTruthy();
    expect(bestandKontoregelnFehler(b(-1), b(-1))).toBeNull();                  // unveränderter Altwert blockiert nie
    expect(bestandKontoregelnFehler(b(60), b(80))).toBeNull();
    expect(bestandKontoregelnFehler(b(60), b(undefined))).toBeNull();
    expect(bestandKontoregelnFehler(b(60), b(null))).toBeNull();
    expect(bestandKontoregelnFehler(null, { mandanten: [null, { id: "x" }] })).toBeNull();
  });
});

describe("2. Urteil über einen Kontostand", () => {
  it("harte Grenze und Warnschwelle werden unterschieden", () => {
    const g = { warn: 40, hart: 60 };
    expect(kontoUrteil(30, g)).toEqual({ art: "rahmen", text: "im Rahmen", stufe: "ok", sperre: false });
    expect(kontoUrteil(40, g).art).toBe("rahmen");                              // genau auf der Schwelle: im Rahmen (wie bisher „>“)
    expect(kontoUrteil(40.1, g)).toEqual({ art: "warn-ueber", text: "über der Grenze", stufe: "warn", sperre: false });
    expect(kontoUrteil(60, g).art).toBe("warn-ueber");                          // genau auf der harten Grenze: nicht überschritten
    expect(kontoUrteil(60.1, g)).toEqual({ art: "hart-ueber", text: "über der harten Grenze", stufe: "danger", sperre: true });
    expect(kontoUrteil(-40.1, g)).toEqual({ art: "warn-unter", text: "unter der Grenze", stufe: "warn", sperre: false });
    expect(kontoUrteil(-500, g).art).toBe("warn-unter");                        // nach unten gibt es keine harte Grenze
    for (const k of [null, undefined, NaN, "50"]) expect(kontoUrteil(k, g)).toMatchObject({ art: "nicht-verfuegbar", stufe: null, sperre: false });
  });
  it("harte Grenze unter der Warnschwelle: sie gilt trotzdem", () => {
    expect(kontoUrteil(25, { warn: 40, hart: 20 }).art).toBe("hart-ueber");
  });
  it("ohne harte Grenze: dieselben Texte wie bisher, auch über die alte Aufrufform mit der Zahl", () => {
    for (const [konto, text] of [[41, "über der Grenze"], [-41, "unter der Grenze"], [0, "im Rahmen"], [40, "im Rahmen"], [null, "nicht verfügbar"], [NaN, "nicht verfügbar"], [1000, "über der Grenze"]]) {
      expect(grenzeUrteil(konto, 40)).toBe(text);
      expect(grenzeUrteil(konto, { warn: 40, hart: null })).toBe(text);
    }
    expect(grenzeUrteil(70, { warn: 40, hart: 60 })).toBe(KONTO_URTEIL_TEXT["hart-ueber"]);
  });
  it("Zeitkonten und Jahresübersicht: Grenzen des Betriebs, Beschriftung, Summen mit eigener Zahl „hart“", () => {
    const m = betrieb({ ausgleichGrenze: 30 });
    expect(grenzeVon(m)).toBe(30);
    expect(grenzenVon(m)).toEqual({ warn: 30, hart: null });
    expect(grenzenText(m)).toBe("Grenze ± 30,0 h");
    const mh = betrieb({ ausgleichGrenze: 30, hart: 55.5 });
    expect(grenzenVon(mh)).toEqual({ warn: 30, hart: 55.5 });
    expect(grenzenText(mh)).toBe("Grenze ± 30,0 h · harte Grenze 55,5 h");
    const zeilen = [{ konto: 10, status: "im Rahmen" }, { konto: 35, status: "über der Grenze" }, { konto: 70, status: "über der harten Grenze" }, { konto: -31, status: "unter der Grenze" }, { konto: null, status: "nicht verfügbar" }];
    expect(zeitkontenSumme(zeilen)).toEqual({ personen: 5, ohneKonto: 1, ueber: 2, hart: 1, unter: 1 });
    expect(jahresuebersichtSumme(zeilen)).toMatchObject({ ueber: 2, hart: 1, unter: 1 });
  });
});

describe("3. Planer: harte Grenze sperrt Mehrarbeit, Warnschwelle weist nur hin", () => {
  it("diensteBisHart: so viele Dienste, wie unter der harten Grenze bleiben; ohne Grenze oder Konto begrenzt nichts", () => {
    expect(diensteBisHart({ hart: 20 }, 0, 8)).toBe(2);
    expect(diensteBisHart({ hart: 20 }, 4, 8)).toBe(2);
    expect(diensteBisHart({ hart: 20 }, 4.1, 8)).toBe(1);
    expect(diensteBisHart({ hart: 20 }, 25, 8)).toBe(0);
    expect(diensteBisHart({ hart: null }, 0, 8)).toBe(Infinity);
    expect(diensteBisHart({ hart: 20 }, null, 8)).toBe(Infinity);               // ein nicht verfügbares Konto sperrt nicht
  });
  it("ohne hinterlegte harte Grenze: unverändert — dieselbe Angabe (vier Felder) und derselbe Vorschlag wie zuvor", () => {
    const ohne = plane(betrieb());
    expect(ohne.mehrarbeit).toEqual({ dienste: 3, quelle: "standard", kontoGrenze: null, kontoGekuerzt: 0 });
    const eingestellt = plane(betrieb({ mehrarbeit: 3, uebertrag: (i) => (i < 4 ? 50 : 0) }));
    expect(eingestellt.mehrarbeit).toEqual({ dienste: 3, quelle: "einstellung", kontoGrenze: 40, kontoGekuerzt: 4 });
    /* Eine ungültige Angabe ist keine: derselbe Vorschlag. */
    const kaputt = plane(betrieb({ hart: -3 }));
    expect(kaputt.mehrarbeit).toEqual(ohne.mehrarbeit);
    expect(kaputt.gesetzt).toEqual(ohne.gesetzt);
  });
  it.each([[8], [20], [35]])("harte Grenze %i h, Mehrarbeit nicht eingestellt: kein Konto liegt mit dem Vorschlag darüber", (hart) => {
    const m = betrieb({ hart });
    const r = plane(m);
    expect(r.status).toBe("ok");
    expect(r.mehrarbeit).toMatchObject({ dienste: 3, quelle: "standard", kontoGrenze: hart, kontoArt: "hart", kontoWarnschwelle: 40 });
    for (const k of konten(m, r)) {
      expect(typeof k.nachher).toBe("number");
      expect(k.nachher, `${k.id} bei harter Grenze ${hart}`).toBeLessThanOrEqual(hart);
    }
    /* Die Sperre greift wirklich: ohne sie plant derselbe Betrieb mehr. */
    if (hart === 8) { expect(r.mehrarbeit.kontoGekuerzt).toBeGreaterThan(0); expect(plane(betrieb()).gesetzt.length).toBeGreaterThan(r.gesetzt.length); }
  });
  it("Konto schon über der harten Grenze: keine Mehrarbeit, Dienste bis zum Monatssoll bleiben; der Vorschlag hebt das Konto nicht", () => {
    const m = betrieb({ hart: 30, uebertrag: (i) => (i < 4 ? 50 : 0) });
    const r = plane(m);
    expect(r.mehrarbeit).toMatchObject({ kontoGrenze: 30, kontoArt: "hart", kontoGekuerzt: 4 });
    const k = konten(m, r);
    for (const x of k.slice(0, 4)) { expect(x.ueberSoll, x.id).toBeLessThanOrEqual(0); expect(x.nachher, x.id).toBeLessThanOrEqual(50); }
    const je = {}; for (const g of r.gesetzt) je[g.personId] = (je[g.personId] || 0) + 1;
    for (const p of m.personen.slice(0, 4)) expect(je[p.id], p.id).toBeGreaterThan(15);   // bis zum Soll wird weiter eingeteilt
    for (const x of k.slice(4)) expect(x.nachher, x.id).toBeLessThanOrEqual(30);
  });
  it("die harte Grenze rechnet mit der längsten Dienstdauer (streng), die Warnschwelle wie bisher mit der mittleren", () => {
    const m = betrieb({ hart: 20, mehrarbeit: 4 });
    const laengste = Math.max(...m.dienstarten.map((d) => dauer(d)));
    const r = plane(m);
    for (const k of konten(m, r)) expect(k.nachher).toBeLessThanOrEqual(20);
    expect(laengste).toBeGreaterThan(0);
  });
  it("mit harter Grenze ist die Warnschwelle nur Hinweis: sie kürzt nichts, die betroffenen Personen werden gezählt", () => {
    const nurWarn = plane(betrieb({ mehrarbeit: 4, ausgleichGrenze: 10 }));
    expect(nurWarn.mehrarbeit).toMatchObject({ dienste: 4, quelle: "einstellung", kontoGrenze: 10 });
    expect(Object.keys(nurWarn.mehrarbeit).sort()).toEqual(["dienste", "kontoGekuerzt", "kontoGrenze", "quelle"]);
    expect(nurWarn.mehrarbeit.kontoGekuerzt).toBeGreaterThan(0);
    const m = betrieb({ mehrarbeit: 4, ausgleichGrenze: 10, hart: 200 });
    const r = plane(m);
    expect(r.mehrarbeit).toMatchObject({ dienste: 4, quelle: "einstellung", kontoGrenze: 200, kontoGekuerzt: 0, kontoArt: "hart", kontoWarnschwelle: 10 });
    /* Gezählt werden genau die Personen, die die Warnschwelle allein gekürzt hätte. */
    expect(r.mehrarbeit.kontoUeberWarnung).toBe(nurWarn.mehrarbeit.kontoGekuerzt);
    expect(r.gesetzt.length).toBeGreaterThan(nurWarn.gesetzt.length);
    /* Konten dürfen über die Warnschwelle steigen (keine Sperre), nie über die harte Grenze. */
    const k = konten(m, r);
    expect(k.some((x) => x.nachher > 10)).toBe(true);
    for (const x of k) expect(x.nachher).toBeLessThanOrEqual(200);
  });
  it("ohne die Option sollOrientiert: keine Angabe, die harte Grenze ändert den festen Weg nicht", () => {
    const a = mitTagesdatum(HEUTE, () => planeVorschlag(betrieb(), YM, { freigabe: true }));
    const b = mitTagesdatum(HEUTE, () => planeVorschlag(betrieb({ hart: 8 }), YM, { freigabe: true }));
    expect(b.mehrarbeit).toBeUndefined();
    expect(b.gesetzt).toEqual(a.gesetzt);
  });
});

describe("4. Bericht und Oberfläche", () => {
  const m = betrieb({ mehrarbeit: 4, ausgleichGrenze: 10, hart: 20 });
  const r = plane(m);
  it("Erfüllungsbericht und Schema der Antwort tragen die drei Angaben; unvollständig oder falsch geformt fallen sie weg bzw. macht den Bericht ungültig", () => {
    const b = mitTagesdatum(HEUTE, () => erfuellungsbericht(m, r));
    expect(b.zusammenfassung.mehrarbeit).toEqual(r.mehrarbeit);
    expect(b.zusammenfassung.mehrarbeit).toMatchObject({ kontoArt: "hart", kontoGrenze: 20, kontoWarnschwelle: 10 });
    for (const falsch of [{ kontoArt: "weich" }, { kontoWarnschwelle: "10" }, { kontoUeberWarnung: -1 }, { kontoUeberWarnung: 1.5 }]) {
      const bx = mitTagesdatum(HEUTE, () => erfuellungsbericht(m, { ...r, mehrarbeit: { ...r.mehrarbeit, ...falsch } }));
      expect(Object.keys(bx.zusammenfassung.mehrarbeit).sort(), JSON.stringify(falsch)).toEqual(["dienste", "kontoGekuerzt", "kontoGrenze", "quelle"]);
    }
    const a = mitTagesdatum(HEUTE, () => berichtFuerAntwort(m, r));
    expect(a.bericht.zusammenfassung.mehrarbeit).toEqual(r.mehrarbeit);
    const boese = mitTagesdatum(HEUTE, () => berichtFuerAntwort(m, r, (mm, e) => { const x = erfuellungsbericht(mm, e); x.zusammenfassung.mehrarbeit = { ...x.zusammenfassung.mehrarbeit, kontoArt: "Frau Beispiel" }; return x; }));
    expect(boese.bericht).toBeNull();
    const fremd = mitTagesdatum(HEUTE, () => berichtFuerAntwort(m, r, (mm, e) => { const x = erfuellungsbericht(mm, e); x.zusammenfassung.mehrarbeit = { ...x.zusammenfassung.mehrarbeit, kontoJePerson: 1 }; return x; }));
    expect(fremd.bericht).toBeNull();
  });
  it("Text des Berichts: harte Grenze als Sperre, Warnschwelle als Hinweis ohne Sperre; ohne harte Grenze der bisherige Text", () => {
    expect(mehrarbeitText({ dienste: 3, quelle: "einstellung", kontoGrenze: 60, kontoGekuerzt: 2, kontoArt: "hart", kontoWarnschwelle: 40, kontoUeberWarnung: 1 }))
      .toBe("Mehrarbeit: Der Vorschlag teilt eine Vollzeitkraft höchstens 3 Dienste über ihr Monatssoll hinaus ein, Teilzeit anteilig (Einstellung des Betriebs). Bei 2 Personen sperrt die harte Grenze des Stundenkontos (60 h) weitere Mehrarbeit: Der Vorschlag hebt kein Konto darüber. Hinweis: Bei 1 Person kann das Konto mit der zugelassenen Mehrarbeit über die Ausgleichsgrenze (40 h) steigen; das ist keine Sperre. Jede Einteilung besteht unabhängig davon die Regelprüfung (Ruhezeit, Tages- und Wochengrenzen, Dienste in Folge).");
    expect(mehrarbeitText({ dienste: 3, quelle: "standard", kontoGrenze: 60.5, kontoGekuerzt: 0, kontoArt: "hart", kontoWarnschwelle: 40, kontoUeberWarnung: 0 }))
      .toMatch(/Standard, im Betrieb nichts eingestellt\)\. Die harte Grenze des Stundenkontos \(60,5 h\) sperrt dabei bei niemandem\. Jede/);
    expect(mehrarbeitText({ dienste: 3, quelle: "einstellung", kontoGrenze: 40, kontoGekuerzt: 0 })).toMatch(/Die Ausgleichsgrenze des Stundenkontos \(40 h\) kürzt dabei bei niemandem\./);
    expect(typeof mehrarbeitText(r.mehrarbeit)).toBe("string");
  });
  it("Planer-Einstellungen: mit harter Grenze nennt der Satz zum Stundenkonto Sperre und Hinweis; ohne sie der bisherige Satz", () => {
    const mit = planerMehrarbeitZustand(betrieb({ hart: 60, ausgleichGrenze: 40 })).grenzen.join(" ");
    expect(mit).toMatch(/harte Grenze von 60 Stunden hinterlegt.*keine Mehrarbeit, die ein Konto am Monatsende darüber höbe, auch ohne Einstellung.*Ausgleichsgrenze von 40 Stunden ist daneben ein Hinweis, keine Sperre/);
    const ohne = planerMehrarbeitZustand(betrieb()).grenzen.join(" ");
    expect(ohne).toMatch(/Solange nichts eingestellt ist, rechnet der Planvorschlag wie bisher, ohne Blick auf das Stundenkonto/);
    expect(ohne).not.toMatch(/harte Grenze/);
  });
});

describe("5. Konto und Anzeige", () => {
  it("Ausgleichsbedarf: ohne harte Grenze dieselben Felder wie bisher; mit ihr `hart` und `ueberHart`", () => {
    const m = betrieb({ uebertrag: (i) => (i === 0 ? 75 : i === 1 ? 55 : 0) });
    mitTagesdatum("2027-03-01", () => {
      const a = ausgleichBedarf(m, m.personen[0], YM);
      expect(a).not.toHaveProperty("hart");
      expect(a.faellig).toBe(true);
    });
    const mh = betrieb({ hart: 60, uebertrag: (i) => (i === 0 ? 75 : i === 1 ? 55 : 0) });
    mitTagesdatum("2027-03-01", () => {
      const a0 = ausgleichBedarf(mh, mh.personen[0], YM), a1 = ausgleichBedarf(mh, mh.personen[1], YM), a2 = ausgleichBedarf(mh, mh.personen[2], YM);
      expect(a0).toMatchObject({ hart: 60, faellig: true });
      expect(a0.ueberHart).toBeGreaterThan(0);
      expect(a0.ueberHart).toBe(Math.round((a0.kto - 60) * 10) / 10);
      expect(a1).toMatchObject({ hart: 60, ueberHart: 0, faellig: true });          // über der Warnschwelle, unter der harten Grenze
      expect(a2).toMatchObject({ hart: 60, ueberHart: 0, faellig: false });
    });
    const mOhneIst = betrieb({ hart: 60 });
    mOhneIst.sichtIstDaten = { umfang: "eigene", person: "fremd" };
    mitTagesdatum("2027-03-01", () => {
      expect(ausgleichBedarf(mOhneIst, mOhneIst.personen[0], YM)).toMatchObject({
        kto: null, ueber: null, schichten: null, faellig: false, nichtVerfuegbar: true, hart: 60, ueberHart: null,
      });
    });
    const mOffen = betrieb();
    mOffen.dienstarten = [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }];
    mOffen.abweichungen = { "p00|2027-03-01": "F" };
    mitTagesdatum("2027-03-01", () => {
      expect(ausgleichTage(mOffen, mOffen.personen[0], "2027-03-01", 1)).toEqual([
        { datum: "2027-03-01", dienstId: "F", puffer: null, moeglich: false },
      ]);
    });
  });
  it("Aufgaben des Tages: Überschreitung der harten Grenze dringend und eigens genannt, Warnschwelle bleibt Hinweis", () => {
    const sitzVon = (m) => ({ rolle: "kunde", mandant: m, person: { ...m.personen[9], rolle: "leitung" }, zugangRolle: "leitung" });
    const konto = (m) => mitTagesdatum("2027-03-01", () => tagesaufgaben(sitzVon(m)).filter((a) => a.art === "konto").map((a) => [a.titel, a.dringend, a.anzahl]));
    const ue = (i) => (i === 0 ? 75 : i === 1 ? 55 : 0);
    expect(konto(betrieb({ uebertrag: ue }))).toEqual([["2× Stundenkonto über der Grenze", false, 2]]);   // ohne harte Grenze wie bisher
    expect(konto(betrieb({ hart: 60, uebertrag: ue }))).toEqual([["1× Stundenkonto über der harten Grenze", true, 1], ["1× Stundenkonto über der Grenze", false, 1]]);
    /* Harte Grenze unter der Warnschwelle: auch ein Konto zwischen beiden ist eine Überschreitung. */
    expect(konto(betrieb({ hart: 20, uebertrag: (i) => (i === 0 ? 30 : 0) }))).toEqual([["1× Stundenkonto über der harten Grenze", true, 1]]);
  });
  it("Eingabe im Regelwerk: leer = keine Grenze, Zahl übernommen, Ungültiges nicht übernommen (dieselbe Regel wie der Schreibweg)", () => {
    expect(kontoGrenzeHartEingabe("")).toEqual({ wert: null, fehler: null });
    expect(kontoGrenzeHartEingabe(" 60 ")).toEqual({ wert: 60, fehler: null });
    expect(kontoGrenzeHartEingabe("37,5")).toEqual({ wert: 37.5, fehler: null });
    for (const r of ["0", "-3", "abc", "2001"]) { const e = kontoGrenzeHartEingabe(r); expect(e.wert, r).toBeUndefined(); expect(e.fehler, r).toBeTruthy(); }
    const html = renderToStaticMarkup(createElement(KontoregelnFelder, { m: betrieb({ hart: 60 }), setze: () => {} }));
    expect(html).toContain("Harte Grenze des Stundenkontos in Stunden");
    expect(html).toContain('value="60"');
    expect(html).toContain("bleibt ein Hinweis ohne Sperre");
    expect(html).toContain("Soll entfällt (Standard)");
    expect(html).toContain("keine Wirkung (Standard)");
    const gesetzt = [];
    renderToStaticMarkup(createElement(KontoregelnFelder, { m: betrieb(), setze: (k, v) => gesetzt.push([k, v]) }));
    expect(gesetzt).toEqual([]);                                                 // Anzeigen allein schreibt nichts
  });
  it("Kontoblatt: über der harten Grenze eigens benannt; ohne harte Grenze keine Zeile dazu", () => {
    const verlauf = [{ ym: "2027-02", label: "Feb", kto: 30 }, { ym: "2027-03", label: "Mär", kto: 70 }];
    const mit = renderToStaticMarkup(createElement(Kontoblatt, { m: { einstellungen: { ausgleichGrenze: 40, kontoGrenzeHart: 60 } }, verlauf }));
    expect(mit).toContain("über der harten Grenze");
    const unter = renderToStaticMarkup(createElement(Kontoblatt, { m: { einstellungen: { ausgleichGrenze: 40, kontoGrenzeHart: 80 } }, verlauf }));
    expect(unter).toContain("harte Grenze");
    expect(unter).not.toContain("über der harten Grenze");
    const ohne = renderToStaticMarkup(createElement(Kontoblatt, { m: { einstellungen: { ausgleichGrenze: 40 } }, verlauf }));
    expect(ohne).not.toContain("harte Grenze");
  });
});
