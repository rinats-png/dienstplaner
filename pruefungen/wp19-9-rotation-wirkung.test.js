/* ==========================================================================
   WP-19.9 Rotation — tagesgenaue Wirkung auf Sicht und Schreibgrenzen, bestätigter Wechsel (M-RO1, RO-3, X2)
   Akzeptanz: docs/acc45/WP19-MODULPLAN.md Abschnitt 9 (f): „Am 1. April sieht SV Chirurgie sie, SV Innere nicht mehr
   (tagesgenau); `zugehoerigkeit` bleibt Innere; am 1. Juli ohne Bestätigung keine Änderung der Zugehörigkeit, Hinweis an
   Leitung; nach Bestätigung Zugehörigkeit ab 1. Juli mit Vermerk. SV Chirurgie darf am 31. März nichts für sie schreiben.“

   Nur synthetische Daten, rein (Sicht und Schreibweg ohne HTTP). Das Modul steht unverändert auf „vorlaeufig“; es wirkt nur
   im Betrieb mit Paket und Schalter (hier im Testbetrieb gesetzt).

   RW-1  Überlagerung (rein): Einsatz vor bestätigtem Wechsel vor gespeicherter Zugehörigkeit, tagesgenau, Ränder
   RW-2  Eintrag: Bestätigung und Vermerk nur beim Wechsel, Form; unbestätigter Wechsel wirkt nicht, Hinweis an die Leitung
   RW-3  Lesesicht: Tageseinträge der Person im Einsatz sieht nur die SV der Einsatz-Einheit, am Tag davor/danach die Stammeinheit
   RW-4  Schreibgrenzen: SV Stammeinheit darf nach Beginn des Einsatzes nichts mehr für sie planen, SV Einsatz-Einheit erst ab Beginn
   RW-5  Wechsel: ohne Bestätigung keine Wirkung; bestätigt ab dem Tag; gespeicherte `zugehoerigkeit` nie verändert
   RW-6  Negativ: Modul aus / nicht gebucht / unbekannter Eintrag / Symbol aus Daten: keine Wirkung; Mandantentrennung
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { bestandFuerRolle, zusammenfuehren, schichtBereich, imEigenenBereich } from "../server/lib/rechte.mjs";
import { heuteBerlin, tagePlus } from "../server/lib/zeiterfassung.mjs";
import { abschnitteUeberlagern, betriebMitEinsatz, EINSATZ_UEBER } from "../server/lib/einsatz-ueberlagerung.mjs";
import { zugehoerigkeitsAbschnitte } from "../server/lib/sicht.mjs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { rotationBestaetigen, RotationPflege } from "../src/module/rotation-pflege.js";
import { pruefeRotationEintrag, rotationWirksam, rotationUnbestaetigt, einheitAm, rotationZusammen } from "../server/lib/modul-rotation.mjs";

const HEUTE = heuteBerlin();
const tag = (n) => tagePlus(HEUTE, n);
const EINHEITEN = [{ id: "e1", name: "Innere" }, { id: "e2", name: "Chirurgie" }, { id: "e3", name: "Intensiv" }];
const person = (id, rolle, einheit, extra = {}) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit, status: "aktiv",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }], ...extra });
const EIN = (extra = {}) => ({ id: "r1", personId: "ae", art: "einsatz", einheitId: "e2", von: tag(-3), bis: tag(10), ...extra });
const WECHSEL = (extra = {}) => ({ id: "w1", personId: "ae", art: "zugehoerigkeit", einheitId: "e3", von: tag(20), bis: null, ...extra });
const BEST = { bestaetigt: tag(-1), vermerk: "Bestätigt durch die Leitung" };
const K = (l) => Object.fromEntries(l.map((e) => [`${e.id}|${e.von}`, e]));

const erf = (grund) => ({ start: "06:00", ende: "14:00", pause: 30, bestaetigt: true, grund });
/** Betrieb: SV1 (Innere e1), SV2 (Chirurgie e2), SV3 (Intensiv e3), Assistenzärztin „ae“ in Innere. */
const bestand = ({ rot = [EIN()], an = true, pakete = ["klinik"] } = {}) => ({ version: 3, stand: 1, session: null, mandanten: [{
  id: "m1", name: "Haus", pakete, einheiten: EINHEITEN,
  einstellungen: { branchenmodule: an ? { rotation: { an: true } } : {} },
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
  personen: [person("s1", "subplaner", "e1"), person("s2", "subplaner", "e2"), person("s3", "subplaner", "e3"),
    person("ae", "mitarbeiter", "e1"), person("l1", "leitung", "ALLE")],
  rotationen: K(rot),
  abweichungen: {},
  erfassung: { [`ae|${tag(-6)}`]: erf("vor dem Einsatz"), [`ae|${tag(2)}`]: erf("im Einsatz"), [`ae|${tag(12)}`]: erf("nach dem Einsatz") },
  wuensche: [{ id: "w-vor", personId: "ae", datum: tag(-6), art: "moechte" }, { id: "w-im", personId: "ae", datum: tag(2), art: "moechte" },
    { id: "w-nach", personId: "ae", datum: tag(12), art: "moechte" }],
  einstempeln: {}, nachrichten: [], protokoll: [],
}] });

const SV = (n) => ({ rolle: "subplaner", person: `s${n}`, betrieb: 0 });
const sicht = (g, n) => bestandFuerRolle(g, SV(n)).mandanten[0];
const wunschIds = (g, n) => sicht(g, n).wuensche.map((x) => x.id).sort();
/** Schreibt eine Planänderung für „ae“ an einem Tag als SV n über den echten Schreibweg. */
const plane = (g, n, t) => {
  const gelesen = JSON.parse(JSON.stringify(bestandFuerRolle(g, SV(n))));
  gelesen.mandanten[0].abweichungen[`ae|${t}`] = "F";
  return zusammenfuehren(g, gelesen, SV(n));
};

describe("RW-1 Überlagerung (rein)", () => {
  const basis = [{ von: "2020-01-01", bis: "9999-12-31", einheitId: "e1" }];
  it("Einsatz ersetzt die Zugehörigkeit genau an seinen Tagen, davor und danach gilt die Stammeinheit", () => {
    const a = abschnitteUeberlagern(basis, "e1", [{ art: "einsatz", von: "2026-04-01", bis: "2026-06-30", einheitId: "e2" }]);
    expect(a).toEqual([{ von: "2020-01-01", bis: "2026-03-31", einheitId: "e1" }, { von: "2026-04-01", bis: "2026-06-30", einheitId: "e2" },
      { von: "2026-07-01", bis: "9999-12-31", einheitId: "e1" }]);
  });
  it("Einsatz geht vor bestätigtem Wechsel, der Wechsel vor der Stammeinheit; ohne Segmente unverändert", () => {
    const a = abschnitteUeberlagern(basis, "e1", [{ art: "wechsel", von: "2026-07-01", bis: "9999-12-31", einheitId: "e3" },
      { art: "einsatz", von: "2026-07-10", bis: "2026-07-12", einheitId: "e2" }]);
    expect(a.map((x) => [x.von, x.einheitId])).toEqual([["2020-01-01", "e1"], ["2026-07-01", "e3"], ["2026-07-10", "e2"], ["2026-07-13", "e3"]]);
    expect(abschnitteUeberlagern(basis, "e1", [])).toBe(basis);
  });
  it("ohne gespeicherte Abschnitte zählt `bereich`; ohne beides bleiben Tage ohne Einheit", () => {
    const a = abschnitteUeberlagern(null, "e1", [{ art: "einsatz", von: "2026-04-01", bis: "2026-04-02", einheitId: "e2" }]);
    expect(a.map((x) => x.einheitId)).toEqual(["e1", "e2", "e1"]);
    const b = abschnitteUeberlagern(null, undefined, [{ art: "einsatz", von: "2026-04-01", bis: "2026-04-02", einheitId: "e2" }]);
    expect(b).toEqual([{ von: "2026-04-01", bis: "2026-04-02", einheitId: "e2" }]);
  });
});

describe("RW-2 Eintrag: Bestätigung, Vermerk, Hinweis", () => {
  const o = { einheiten: EINHEITEN };
  it("Bestätigung nur beim Wechsel, mit Vermerk, echter Tag", () => {
    expect(pruefeRotationEintrag(WECHSEL(), o)).toBeNull();
    expect(pruefeRotationEintrag(WECHSEL(BEST), o)).toBeNull();
    expect(pruefeRotationEintrag(EIN(BEST), o)).toMatch(/nur für den Wechsel/);
    expect(pruefeRotationEintrag(WECHSEL({ bestaetigt: tag(-1) }), o)).toMatch(/Vermerk/);
    expect(pruefeRotationEintrag(WECHSEL({ vermerk: "ohne Tag" }), o)).toMatch(/gehört zur Bestätigung/);
    expect(pruefeRotationEintrag(WECHSEL({ bestaetigt: "2026-02-31", vermerk: "abc" }), o)).toMatch(/JJJJ-MM-TT/);
    expect(pruefeRotationEintrag(WECHSEL({ bestaetigt: tag(-1), vermerk: "ab" }), o)).toMatch(/3 bis 200/);
    expect(pruefeRotationEintrag(WECHSEL({ bestaetigt: tag(-1), vermerk: "x".repeat(201) }), o)).toMatch(/3 bis 200/);
    expect(pruefeRotationEintrag(WECHSEL({ bestaetigt: tag(-1), vermerk: 7 }), o)).toMatch(/Vermerk/);
  });
  it("N-RO2: Spanne höchstens fünf Jahre (Einsatz und befristeter Wechsel), offener Wechsel bleibt frei", () => {
    expect(pruefeRotationEintrag(EIN({ von: "2026-03-01", bis: "2031-03-01" }), o)).toBeNull();
    expect(pruefeRotationEintrag(EIN({ von: "2026-03-01", bis: "2031-03-02" }), o)).toMatch(/5 Jahre/);
    expect(pruefeRotationEintrag(EIN({ von: "2024-02-29", bis: "2029-02-28" }), o)).toBeNull();
    expect(pruefeRotationEintrag(EIN({ von: "2024-02-29", bis: "2029-03-01" }), o)).toMatch(/5 Jahre/);
    expect(pruefeRotationEintrag(WECHSEL({ von: "2026-03-01", bis: "2040-01-01" }), o)).toMatch(/5 Jahre/);
    expect(pruefeRotationEintrag(WECHSEL({ von: "2026-03-01", bis: null }), o)).toBeNull();
  });
  it("wirksam: Einsatz immer, Wechsel nur bestätigt, Ziel nie", () => {
    expect(rotationWirksam(EIN())).toBe(true);
    expect(rotationWirksam(WECHSEL())).toBe(false);
    expect(rotationWirksam(WECHSEL(BEST))).toBe(true);
    expect(rotationWirksam({ id: "z", personId: "ae", art: "ziel", einheitId: "e2", von: tag(0), bestaetigt: tag(0) })).toBe(false);
    expect(rotationWirksam(null)).toBe(false);
  });
  it("Hinweis an die Leitung: fällige, nicht bestätigte Wechsel (kein Name, nur die Einträge)", () => {
    const w = K([WECHSEL({ von: tag(-2) }), WECHSEL({ id: "w2", von: tag(-1), ...BEST }), WECHSEL({ id: "w3", von: tag(5) })]);
    expect(rotationUnbestaetigt(w, HEUTE).map((e) => e.id)).toEqual(["w1"]);
    expect(rotationUnbestaetigt(w, tag(9)).map((e) => e.id)).toEqual(["w1", "w3"]);
  });
  it("Schreibweg prüft die Felder mit (unbekanntes Feld weiter abgewiesen)", () => {
    expect(rotationZusammen({ einheiten: EINHEITEN, rotationen: K([WECHSEL(BEST)]) })).toEqual({});
    expect(rotationZusammen({ einheiten: EINHEITEN, rotationen: K([WECHSEL({ vermerk: "x y z" })]) }).grund).toMatch(/Bestätigung/);
    expect(rotationZusammen({ einheiten: EINHEITEN, rotationen: K([WECHSEL({ geheim: 1 })]) }).grund).toMatch(/unbekannte Felder/);
  });
});

describe("RW-3 Lesesicht tagesgenau", () => {
  it("Einsatz-Einheit sieht die Tage im Einsatz, die Stammeinheit nur davor und danach", () => {
    const g = bestand();
    expect(wunschIds(g, 1)).toEqual(["w-nach", "w-vor"]);
    expect(wunschIds(g, 2)).toEqual(["w-im"]);
    expect(wunschIds(g, 3)).toEqual([]);
    const e1 = sicht(g, 1).erfassung, e2 = sicht(g, 2).erfassung;
    expect(Object.keys(e1).filter((k) => k.startsWith("ae|")).sort()).toEqual([`ae|${tag(-6)}`, `ae|${tag(12)}`].sort());
    expect(Object.keys(e2).filter((k) => k.startsWith("ae|"))).toEqual([`ae|${tag(2)}`]);
  });
  it("die gespeicherte Zugehörigkeit bleibt in der Sicht die Stammeinheit (keine Versetzung)", () => {
    const ae = sicht(bestand(), 2).personen.find((p) => p.id === "ae");
    expect(ae.sichtbereich).toBe("bereich");
    expect(JSON.stringify(sicht(bestand(), 2).personen)).not.toContain("symbol");
  });
  it("Leitung sieht unverändert alles", () => {
    const g = bestand();
    const m = bestandFuerRolle(g, { rolle: "leitung", person: "l1", betrieb: 0 }).mandanten[0];
    expect(m.wuensche.map((x) => x.id).sort()).toEqual(["w-im", "w-nach", "w-vor"]);
  });
});

describe("RW-4 Schreibgrenzen tagesgenau", () => {
  it("SV Einsatz-Einheit plant ab dem ersten Tag des Einsatzes, am Vortag nicht; SV Stammeinheit umgekehrt", () => {
    const g = bestand();
    expect(plane(g, 2, tag(-3)).verweigert).toBeFalsy();
    expect(plane(g, 2, tag(10)).verweigert).toBeFalsy();
    expect(plane(g, 2, tag(-4)).verweigert).toBeTruthy();
    expect(plane(g, 2, tag(11)).verweigert).toBeTruthy();
    expect(plane(g, 1, tag(-4)).verweigert).toBeFalsy();
    expect(plane(g, 1, tag(11)).verweigert).toBeFalsy();
    expect(plane(g, 1, tag(-3)).verweigert).toBeTruthy();
    expect(plane(g, 1, tag(10)).verweigert).toBeTruthy();
    expect(plane(g, 3, tag(2)).verweigert).toBeTruthy();
  });
  it("Fachprüfung (schichtBereich) und Versand (imEigenenBereich) rechnen mit demselben Tag", () => {
    const m = bestand().mandanten[0];
    const bereich2 = schichtBereich(m, { person: "s2" }), bereich1 = schichtBereich(m, { person: "s1" });
    expect(bereich2("ae", tag(2))).toBe(true);
    expect(bereich2("ae", tag(-4))).toBe(false);
    expect(bereich1("ae", tag(2))).toBe(false);
    expect(bereich1("ae", tag(-4))).toBe(true);
    expect(imEigenenBereich(m, "s2", "ae")).toBe(true);      // heute liegt im Einsatz
    expect(imEigenenBereich(m, "s1", "ae")).toBe(false);
  });
  it("Rundweg: die gespeicherte Zugehörigkeit der Person bleibt nach dem Speichern unverändert", () => {
    const g = bestand();
    const e = plane(g, 2, tag(2));
    expect(e.verweigert).toBeFalsy();
    const ae = e.mandanten[0].personen.find((p) => p.id === "ae");
    expect(ae.zugehoerigkeit).toEqual([{ ab: "2020-01-01", einheitId: "e1" }]);
    expect(ae.bereich).toBe("e1");
    expect(e.mandanten[0].rotationen).toEqual(g.mandanten[0].rotationen);
  });
  it("SV Einsatz-Einheit kann die Rotation selbst nicht schreiben und nichts am Einsatz ändern", () => {
    const g = bestand();
    const gelesen = JSON.parse(JSON.stringify(bestandFuerRolle(g, SV(2))));
    gelesen.mandanten[0].rotationen = K([EIN({ bis: tag(500) })]);
    const e = zusammenfuehren(g, gelesen, SV(2));
    if (!e.verweigert) expect(e.mandanten[0].rotationen).toEqual(g.mandanten[0].rotationen);
  });
});

describe("RW-5 Wechsel der Zugehörigkeit: nur bestätigt", () => {
  it("ohne Bestätigung keine Wirkung auf Sicht und Schreibgrenzen; Zugehörigkeit unverändert", () => {
    const g = bestand({ rot: [WECHSEL({ von: tag(-3) })] });
    expect(wunschIds(g, 3)).toEqual([]);
    expect(wunschIds(g, 1)).toEqual(["w-im", "w-nach", "w-vor"]);
    expect(plane(g, 3, tag(2)).verweigert).toBeTruthy();
    expect(plane(g, 1, tag(2)).verweigert).toBeFalsy();
  });
  it("bestätigt: ab dem Tag in der neuen Einheit, davor in der alten; Vermerk steht am Eintrag", () => {
    const g = bestand({ rot: [WECHSEL({ von: tag(0), ...BEST })] });
    expect(wunschIds(g, 3)).toEqual(["w-im", "w-nach"]);
    expect(wunschIds(g, 1)).toEqual(["w-vor"]);
    expect(plane(g, 3, tag(-1)).verweigert).toBeTruthy();
    expect(plane(g, 3, tag(1)).verweigert).toBeFalsy();
    expect(plane(g, 1, tag(1)).verweigert).toBeTruthy();
    expect(plane(g, 1, tag(-1)).verweigert).toBeFalsy();
    expect(Object.values(g.mandanten[0].rotationen)[0].vermerk).toBe("Bestätigt durch die Leitung");
  });
  it("modul-rotation einheitAm und die Überlagerung rechnen gleich (Plan und Rechte)", () => {
    const w = K([EIN(), WECHSEL({ von: tag(0), ...BEST })]);
    const m = bestand({ rot: [EIN(), WECHSEL({ von: tag(0), ...BEST })] }).mandanten[0];
    const ae = betriebMitEinsatz(m).personen.find((p) => p.id === "ae");
    for (const n of [-10, -4, -3, 0, 5, 10, 11, 30]) {
      const t = tag(n);
      const a = zugehoerigkeitsAbschnitte(ae).find((x) => x.von <= t && t <= x.bis);
      expect(a ? a.einheitId : null, t).toBe(einheitAm(w, "ae", t) || "e1");
    }
  });
});

describe("RW-6 Negativ und Mandantentrennung", () => {
  it("Modul aus, Paket nicht gebucht: kein Einfluss auf Sicht und Schreibgrenzen", () => {
    for (const g of [bestand({ an: false }), bestand({ pakete: [] })]) {
      expect(wunschIds(g, 2)).toEqual([]);
      expect(wunschIds(g, 1)).toEqual(["w-im", "w-nach", "w-vor"]);
      expect(plane(g, 2, tag(2)).verweigert).toBeTruthy();
      expect(plane(g, 1, tag(2)).verweigert).toBeFalsy();
    }
  });
  it("ohne Rotationseinträge ist es derselbe Betrieb (kein Kopieren), Ziele wirken nie", () => {
    const m = bestand({ rot: [] }).mandanten[0];
    expect(betriebMitEinsatz(m)).toBe(m);
    const z = bestand({ rot: [{ id: "z1", personId: "ae", art: "ziel", einheitId: "e2", von: tag(-3) }] }).mandanten[0];
    expect(betriebMitEinsatz(z)).toBe(z);
  });
  it("Eintrag auf eine andere Person betrifft nur diese; unbekannte Person und Fremdform wirken nicht", () => {
    const m = bestand({ rot: [EIN({ personId: "gibts-nicht" })] }).mandanten[0];
    expect(betriebMitEinsatz(m).personen.some((p) => p[EINSATZ_UEBER])).toBe(false);
    const k = bestand({ rot: [] }).mandanten[0];
    k.rotationen = [EIN()];
    expect(betriebMitEinsatz(k)).toBe(k);
  });
  it("ein Symbol oder eine gleichnamige Eigenschaft in gespeicherten Daten schleust nichts ein", () => {
    const g = bestand({ rot: [] });
    const ae = g.mandanten[0].personen.find((p) => p.id === "ae");
    ae.__rotation = [{ art: "einsatz", von: "2000-01-01", bis: "2999-12-31", einheitId: "e2" }];
    ae["centric.rotation.einsatz"] = ae.__rotation;
    expect(wunschIds(g, 2)).toEqual([]);
    expect(plane(g, 2, tag(2)).verweigert).toBeTruthy();
    expect(zugehoerigkeitsAbschnitte(JSON.parse(JSON.stringify(ae)))).toEqual([{ von: "2020-01-01", bis: "9999-12-31", einheitId: "e1" }]);
  });
  it("die Überlagerung ist nur im Speicher: die Kopie trägt sie nicht aufzählbar, der Betrieb bleibt unverändert", () => {
    const g = bestand();
    const vorher = JSON.stringify(g);
    const kopie = betriebMitEinsatz(g.mandanten[0]);
    const ae = kopie.personen.find((p) => p.id === "ae");
    expect(Object.keys(ae)).not.toContain("centric.rotation.einsatz");
    expect(JSON.stringify(ae)).toBe(JSON.stringify(g.mandanten[0].personen.find((p) => p.id === "ae")));
    expect(JSON.stringify(g)).toBe(vorher);
  });
  it("anderer Betrieb: ein Einsatz im Betrieb 0 ändert nichts an der Sicht der SV eines anderen Betriebs", () => {
    const g = bestand();
    g.mandanten.push({ id: "m2", name: "Anderes Haus", pakete: ["klinik"], einheiten: EINHEITEN, einstellungen: {},
      dienstarten: [], personen: [person("t2", "subplaner", "e2"), person("ae", "mitarbeiter", "e1")], rotationen: {}, abweichungen: {},
      erfassung: { [`ae|${tag(2)}`]: erf("fremder Betrieb") }, wuensche: [], einstempeln: {}, nachrichten: [], protokoll: [] });
    const fremd = bestandFuerRolle(g, { rolle: "subplaner", person: "t2", betrieb: 1 }).mandanten.find((m) => m.id === "m2");
    expect(Object.keys(fremd.erfassung)).toEqual([]);
  });
});

describe("RW-7 Maske der Leitung: Bestätigung mit Vermerk", () => {
  const m = () => ({ einheiten: EINHEITEN, personen: [person("ae", "mitarbeiter", "e1")], rotationen: K([WECHSEL({ von: tag(-2) }), EIN()]) });
  it("rotationBestaetigen setzt Tag und Vermerk, prüft wie der Server, verändert die Eingabe nicht", () => {
    const x = m();
    const vorher = JSON.stringify(x);
    const r = rotationBestaetigen(x, `w1|${tag(-2)}`, "  Betriebsrat beteiligt  ", HEUTE);
    expect(r.rotationen[`w1|${tag(-2)}`]).toMatchObject({ bestaetigt: HEUTE, vermerk: "Betriebsrat beteiligt" });
    expect(rotationZusammen({ ...x, rotationen: r.rotationen })).toEqual({});
    expect(JSON.stringify(x)).toBe(vorher);
    expect(rotationBestaetigen(x, `w1|${tag(-2)}`, "ab", HEUTE).grund).toMatch(/3 bis 200/);
    expect(rotationBestaetigen(x, `r1|${tag(-3)}`, "Einsatz bestätigen", HEUTE).grund).toMatch(/Nur ein Wechsel/);
    expect(rotationBestaetigen(x, "gibts|nicht", "Vermerk", HEUTE).grund).toMatch(/Nur ein Wechsel/);
    const schon = { ...x, rotationen: r.rotationen };
    expect(rotationBestaetigen(schon, `w1|${tag(-2)}`, "nochmal", HEUTE).grund).toMatch(/schon bestätigt/);
  });
  it("Maske: fälliger unbestätigter Wechsel zeigt Hinweis, Vermerkfeld und Knopf; bestätigter zeigt Datum und Vermerk", () => {
    const html = renderToStaticMarkup(h(RotationPflege, { m: m(), heute: HEUTE, schreibe: () => {} }));
    expect(html).toContain("fällig, aber nicht bestätigt");
    expect(html).toContain("Nicht bestätigt");
    expect(html).toContain("Vermerk zur Bestätigung");
    expect(html).toContain("Wechsel bestätigen:");
    const b = m();
    b.rotationen = K([WECHSEL({ von: tag(-2), ...BEST })]);
    const html2 = renderToStaticMarkup(h(RotationPflege, { m: b, heute: HEUTE, schreibe: () => {} }));
    expect(html2).not.toContain("fällig, aber nicht bestätigt");
    expect(html2).toContain(`Bestätigt am ${tag(-1)}: Bestätigt durch die Leitung`);
  });
  it("ohne Schreibrecht keine Bestätigung", () => {
    expect(renderToStaticMarkup(h(RotationPflege, { m: m(), heute: HEUTE, schreibe: null }))).not.toContain("Wechsel bestätigen");
  });
});
