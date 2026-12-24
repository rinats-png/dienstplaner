/* ==========================================================================
   WP-19 Modul-Rest (E1) — Ausnahmeweg Art. 16/17/18 DSGVO für bereichsplan und posten

   Die Registry trägt `ausnahmeUi: true` für `bereichsplan` (nur Textwerte) und — seit R2 (Betreiber-
   entscheidung 2026-11-30, Option A) — für `posten`: ein `postenPlan`-Wert kann eine Liste von Abschnitten
   sein (Postenwechsel); Karte und Server berichtigen ihn jetzt fachgerecht (Textform, Wertschema
   bekannterPostenOderWechsel, Dienstprüfung, Waisenschutz). Einzelheiten: modul-posten-berichtigung.test.js.
   Der Status aller zwölf Module ist seit der Betreiberentscheidung 2026-12-02 `vorlaeufig` mit `abnahme` (ABNAHME_LIVE).

     A  Registry: beide tragen das Merkmal; Status unverändert; im Prüfmodus (alle zwölf `vorlaeufig`,
        nur im Test) meldet pruefeModulStatus keinen Blocker; ohne das Merkmal bei bereichsplan oder posten
        je dieses Modul (Mutation).
     B  Oberfläche (ausnahmeweg.js, Karte in kern.jsx): Personenfeld berichtigbar, Sachfeld `objekte`
        nur löschbar, Wertschema der Registry greift (Textwerte beider Module).
     C  Server, Modul ausgeschaltet (nur lesbar): Löschung und Berichtigung über die echte
        Schreibfunktion (zusammenfuehren) — Wertschema, nur Leitung, nur das Benannte (Textwerte).
     D  Server, Modul wirkend (Prüfmodus, Registry-Kopie nur im Test): bereichsplan: Löschweg über den
        Ausnahmeweg, Protokoll ohne Personenbezug; Berichtigung dort nicht; andere Rollen nie.
        posten (mit Merkmal, R2): der Löschweg bei wirkendem Modul ist eröffnet, mit Waisenschutz.
     E  posten: Abschnittslisten (Postenwechsel) sind berichtigbar (Oberfläche und Server); früher als
        bekannte Lücke festgehalten, mit R2 bewusst geändert.
   Aufruf: npm run pruefung:modulabnahme (läuft in der CI mit der Abnahmematrix)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as BM from "../server/lib/branchenmodule.mjs";
import { bestandFuerRolle, zusammenfuehren } from "../server/lib/rechte.mjs";
import { ausnahmeAngabe, leeresFormular, eintraegeListe, mitEinmaligerAngabe } from "../src/module/ausnahmeweg.js";
import { AusnahmewegKarte } from "../src/module/kern.jsx";
import { branchenbestand, SITZUNGEN, vorlaeufigListe } from "./hilfen/branchenbetrieb.mjs";

const kopie = (x) => JSON.parse(JSON.stringify(x));
const EIN = "2026-10-01T08:00:00.000Z";
const AUS = { an: false, eingeschaltetAm: EIN, geaendertAm: EIN, geaendertVon: "l1" };
const AN = { an: true, eingeschaltetAm: EIN, geaendertAm: EIN, geaendertVon: "l1" };
const T1 = "a1|2026-11-02";
const T2 = "a1|2026-11-03";
const OBJ = [{ id: "ob1", name: "Werk", posten: [{ id: "po1", name: "Tor", soll: { F: 1 } }, { id: "po2", name: "Halle", soll: { F: 1 } }] }];
const BER = [{ id: "b1", name: "Bereich Eins", soll: { F: 1 } }, { id: "b2", name: "Bereich Zwei", soll: { F: 1 } }];

/** Betrieb mit Daten beider Module; `bm`: Schalterstand je Modul. */
function betrieb(bm) {
  const g = branchenbestand({ pakete: ["sicherheit", "pflege"], branchenmodule: bm });
  const m = g.mandanten[0];
  m.objekte = kopie(OBJ);
  m.postenPlan = { [T1]: "po1", [T2]: "po1", "s1|2026-11-02": "po2" };
  m.einheiten[0].bereiche = kopie(BER);
  m.bereichsPlan = { [T1]: "b1", [T2]: "b1", "s1|2026-11-02": "b2" };
  return g;
}
const AUS_BEIDE = () => betrieb({ posten: { ...AUS }, bereichsplan: { ...AUS } });
const AN_BEIDE = () => betrieb({ posten: { ...AN }, bereichsplan: { ...AN } });
const PRUEF = () => vorlaeufigListe("posten", "bereichsplan");

/** Die Oberfläche: Formular → Angabe → Änderung; das Ergebnis geht als Schreibversuch der Rolle r an den Server. */
function ueberOberflaeche(g, modulId, form, r = "LT", liste) {
  const mod = BM.modulVon(modulId);
  const sicht = kopie(bestandFuerRolle(g, SITZUNGEN[r]));
  const a = ausnahmeAngabe(sicht.mandanten[0], mod, form);
  if (a.fehler) return { fehler: a.fehler };
  sicht.mandanten[0] = a.aendern(sicht.mandanten[0]);
  const mit = mitEinmaligerAngabe(sicht, { mandantId: "m1", angabe: a.ausnahme, erkennt: a.erkennt });
  expect(mit.verbraucht).toBe(true);
  return { angabe: a, ergebnis: zusammenfuehren(g, mit.bestand, SITZUNGEN[r], liste ? { liste } : {}) };
}
const loeschForm = (feld, ...schl) => ({ ...leeresFormular(), aktenzeichen: "DS-2026-9", auswahl: { [feld]: Object.fromEntries(schl.map((k) => [k, true])) } });
const berichtForm = (feld, schl, neu) => ({ ...leeresFormular(), art: "berichtigung", grund: "art16", auswahl: { [feld]: { [schl]: true } }, neu: { [feld]: { [schl]: neu } } });

/* ======================================================================== */
describe("A — Registry: bereichsplan und posten tragen das Merkmal; alle zwölf vorlaeufig (Live-Aktivierung 2026-12-02)", () => {
  it("bereichsplan und posten tragen ausnahmeUi; alle zwölf vorlaeufig mit Abnahme 2026-12-02, eingefroren", () => {
    expect(BM.modulVon("bereichsplan").ausnahmeUi).toBe(true);
    expect(BM.modulVon("posten").ausnahmeUi).toBe(true);
    const BE12_MODULE = new Set(["tourenplan", "lagerwellen", "revierkontrolle", "wechselschicht"]);
    for (const x of BM.BRANCHENMODULE) { expect(x.status, x.id).toBe("vorlaeufig"); expect(x.abnahme, x.id).toMatchObject({ datum: BE12_MODULE.has(x.id) ? "2026-12-24" : "2026-12-02" }); expect(Object.isFrozen(x), x.id).toBe(true); }
    expect(BM.BRANCHENMODULE).toHaveLength(16);
  });
  it("Prüfmodus (nur Testkopie): alle zwölf vorlaeufig + Abnahme → kein Blocker; ohne das Merkmal bei bereichsplan oder posten je dieses", () => {
    const abn = { datum: "2026-12-01", nachweis: "docs/acc45/x.md" };
    const alle = (f) => BM.BRANCHENMODULE.map((x) => f({ ...x, status: "vorlaeufig", abnahme: abn }));
    expect(BM.pruefeModulStatus(alle((x) => x))).toEqual([]);
    const ohne = BM.pruefeModulStatus(alle((x) => (x.id === "bereichsplan" ? { ...x, ausnahmeUi: false } : x)));
    expect(ohne).toHaveLength(1);
    expect(ohne[0]).toMatch(/^bereichsplan: ohne Oberfläche des Ausnahmewegs/);
    const ohneP = BM.pruefeModulStatus(alle((x) => (x.id === "posten" ? { ...x, ausnahmeUi: false } : x)));
    expect(ohneP).toHaveLength(1);
    expect(ohneP[0]).toMatch(/^posten: ohne Oberfläche des Ausnahmewegs/);
    /* Auch mit gesetztem Merkmal bliebe ohne die Kernoberfläche jedes Modul mit Daten ein Blocker. */
    const mitPosten = BM.pruefeModulStatus(alle((x) => x), { ausnahmeOberflaeche: false }).join("\n");
    expect(mitPosten).toMatch(/posten: ohne Oberfläche/);
    expect(mitPosten).toMatch(/bereichsplan: ohne Oberfläche/);
  });
  it("jedes Personenfeld beider Module hat ein Wertschema; jedes Datenfeld liegt in genau einer Liste", () => {
    for (const id of ["posten", "bereichsplan"]) {
      const mod = BM.modulVon(id);
      for (const f of mod.personenfelder) expect(typeof mod.berichtigungsWerte[f], `${id}.${f}`).toBe("function");
      for (const f of mod.datenfelder) expect((mod.personenfelder.includes(f) ? 1 : 0) + (mod.sachfelder.includes(f) ? 1 : 0), `${id}.${f}`).toBe(1);
    }
  });
});

/* ======================================================================== */
describe("B — Oberfläche des Ausnahmewegs deckt die Datenfelder beider Module ab", () => {
  const sicht = (g) => kopie(bestandFuerRolle(g, SITZUNGEN.LT)).mandanten[0];
  it("eintraegeListe: Zuordnungen berichtigbar, Objekte nur löschbar", () => {
    const m = sicht(AUS_BEIDE());
    const p = eintraegeListe(m, BM.modulVon("posten"));
    expect(p.filter((x) => x.feld === "postenPlan").map((x) => [x.schluessel, x.berichtigbar])).toEqual([[T1, true], [T2, true], ["s1|2026-11-02", true]]);
    expect(p.filter((x) => x.feld === "objekte").map((x) => [x.schluessel, x.berichtigbar])).toEqual([["ob1", false]]);
    const b = eintraegeListe(m, BM.modulVon("bereichsplan"));
    expect(b.map((x) => [x.feld, x.berichtigbar])).toEqual([["bereichsPlan", true], ["bereichsPlan", true], ["bereichsPlan", true]]);
  });
  it("ausnahmeAngabe: Berichtigung nur auf bekannten Posten/Bereich, Objekte nur löschbar, Gleichheit und leer abgewiesen", () => {
    const m = sicht(AUS_BEIDE());
    const P = BM.modulVon("posten"), B = BM.modulVon("bereichsplan");
    expect(ausnahmeAngabe(m, P, berichtForm("postenPlan", T1, "po2")).fehler).toBeUndefined();
    expect(ausnahmeAngabe(m, P, berichtForm("postenPlan", T1, "po-unbekannt")).fehler).toMatch(/nicht zulässig/);
    expect(ausnahmeAngabe(m, P, berichtForm("postenPlan", T1, "po1")).fehler).toMatch(/gleich/);
    expect(ausnahmeAngabe(m, P, berichtForm("postenPlan", T1, "  ")).fehler).toMatch(/berichtigten Wert/);
    expect(ausnahmeAngabe(m, P, berichtForm("objekte", "ob1", "x")).fehler).toMatch(/nur löschen/);
    expect(ausnahmeAngabe(m, B, berichtForm("bereichsPlan", T1, "b2")).fehler).toBeUndefined();
    expect(ausnahmeAngabe(m, B, berichtForm("bereichsPlan", T1, "b9")).fehler).toMatch(/nicht zulässig/);
    expect(ausnahmeAngabe(m, P, loeschForm("objekte", "ob1")).ausnahme).toEqual({ modul: "posten", art: "loeschung", grund: "art17", aktenzeichen: "DS-2026-9", eintraege: { objekte: ["ob1"] } });
    expect(ausnahmeAngabe(m, B, leeresFormular()).fehler).toMatch(/Mindestens einen Datensatz/);
  });
  it("Karte rendert für beide Module mit allen Datensätzen, ohne feste Breiten", () => {
    const m = sicht(AUS_BEIDE());
    const html = (id) => renderToStaticMarkup(h(AusnahmewegKarte, { m, mod: BM.modulVon(id), onAusfuehren: () => {} }));
    const p = html("posten"), b = html("bereichsplan");
    expect(p).toMatch(/Datenschutz-Ausnahmeweg Objektbezogene Posten/);
    expect(b).toMatch(/Datenschutz-Ausnahmeweg Bereichs- und Wachabteilungsplanung/);
    expect((p.match(/type="checkbox"/g) || []).length).toBe(4);      // 3 Zuordnungen + 1 Objekt
    expect((b.match(/type="checkbox"/g) || []).length).toBe(3);
    expect(p + b).not.toMatch(/width:\s*\d{3,}px/);
  });
});

/* ======================================================================== */
describe("C — Server, Modul ausgeschaltet: Löschung und Berichtigung über den geprüften Weg", () => {
  it("Art. 17 (Leitung): Zuordnung gelöscht, Protokoll ohne Personenbezug, Löschvermerk, nur das Benannte", () => {
    for (const [id, feld, nach] of [["posten", "postenPlan", (m) => m.postenPlan], ["bereichsplan", "bereichsPlan", (m) => m.bereichsPlan]]) {
      const g = AUS_BEIDE();
      const { ergebnis: v } = ueberOberflaeche(g, id, loeschForm(feld, T1));
      expect(v.verweigert, `${id} ${JSON.stringify(v.verweigert)}`).toBeFalsy();
      const m = v.mandanten[0];
      expect(nach(m)[T1], id).toBeUndefined();
      expect(nach(m)[T2], id).toBeDefined();
      expect(Object.keys(nach(m))).toHaveLength(2);
      const prot = m.einstellungen.modulprotokoll.at(-1);
      expect(prot).toMatchObject({ art: "moduldaten-loeschung", modul: id, feld, anzahl: 1, grund: "art17", aktenzeichen: "DS-2026-9", von: "l1" });
      expect(JSON.stringify(prot)).not.toMatch(/a1\|/);                // kein Personenbezug im Protokoll
      expect(m.einstellungen.moduldatenLoeschvermerke).toHaveLength(1);
      expect(BM.modulNurLesen(m, id)).toBe(true);
    }
  });
  it("Art. 17: Sachfeld objekte (ob1) ist löschbar; Zuordnungen auf seine Posten bleiben unberührt und sind eigens löschbar (kein stilles Mitlöschen)", () => {
    const g = AUS_BEIDE();
    const { ergebnis: v } = ueberOberflaeche(g, "posten", loeschForm("objekte", "ob1"));
    expect(v.verweigert, JSON.stringify(v.verweigert)).toBeFalsy();
    expect(v.mandanten[0].objekte).toEqual([]);
    expect(v.mandanten[0].postenPlan).toEqual(g.mandanten[0].postenPlan);
    expect(v.mandanten[0].einstellungen.modulprotokoll.at(-1)).toMatchObject({ art: "moduldaten-loeschung", modul: "posten", feld: "objekte", anzahl: 1 });
    /* Zwei Felder in einem Antrag: beide benannt, beide gelöscht. */
    const zwei = ueberOberflaeche(g, "posten", { ...leeresFormular(), auswahl: { objekte: { ob1: true }, postenPlan: { [T1]: true } } }).ergebnis;
    expect(zwei.verweigert, JSON.stringify(zwei.verweigert)).toBeFalsy();
    expect(zwei.mandanten[0].objekte).toEqual([]);
    expect(zwei.mandanten[0].postenPlan[T1]).toBeUndefined();
  });
  it("Art. 16 (Leitung): Berichtigung auf einen bekannten Posten/Bereich geht, auf einen unbekannten nicht (Server-Wertschema)", () => {
    const g = AUS_BEIDE();
    const ok = ueberOberflaeche(g, "posten", berichtForm("postenPlan", T1, "po2")).ergebnis;
    expect(ok.verweigert, JSON.stringify(ok.verweigert)).toBeFalsy();
    expect(ok.mandanten[0].postenPlan[T1]).toBe("po2");
    expect(ok.mandanten[0].einstellungen.modulprotokoll.at(-1)).toMatchObject({ art: "moduldaten-berichtigung", modul: "posten", feld: "postenPlan" });
    const okB = ueberOberflaeche(g, "bereichsplan", berichtForm("bereichsPlan", T1, "b2")).ergebnis;
    expect(okB.verweigert, JSON.stringify(okB.verweigert)).toBeFalsy();
    expect(okB.mandanten[0].bereichsPlan[T1]).toBe("b2");
    /* Server unabhängig von der Oberfläche: manipulierte Änderung mit unbekanntem Wert. */
    for (const [id, feld, wert] of [["posten", "postenPlan", "po-x"], ["bereichsplan", "bereichsPlan", "b-x"]]) {
      const s = kopie(bestandFuerRolle(g, SITZUNGEN.LT));
      s.mandanten[0][feld][T1] = wert;
      s.mandanten[0].moduldatenAusnahme = { modul: id, art: "berichtigung", grund: "art16", eintraege: { [feld]: [T1] } };
      const r = zusammenfuehren(g, s, SITZUNGEN.LT);
      expect(r.verweigert, id).toBeTruthy();
      expect(String(r.verweigert.grund || r.verweigert)).toMatch(/nicht zulässig/);
    }
  });
  it("Mutationen: nicht benannter Eintrag mitgeändert, neuer Eintrag, fremdes Modul, andere Rollen — alles abgewiesen, nichts gespeichert", () => {
    const g = AUS_BEIDE();
    const probe = (r, aendern, ausnahme) => {
      const s = kopie(bestandFuerRolle(g, SITZUNGEN[r]));
      aendern(s.mandanten[0]);
      if (ausnahme) s.mandanten[0].moduldatenAusnahme = ausnahme;
      return zusammenfuehren(g, s, SITZUNGEN[r]);
    };
    const loesch = (feld, ...k) => ({ modul: feld === "postenPlan" ? "posten" : "bereichsplan", art: "loeschung", grund: "art17", eintraege: { [feld]: k } });
    expect(probe("LT", (m) => { delete m.postenPlan[T1]; delete m.postenPlan[T2]; }, loesch("postenPlan", T1)).verweigert).toBeTruthy();   // mehr als benannt
    expect(probe("LT", (m) => { delete m.postenPlan[T1]; m.postenPlan["a2|2026-11-09"] = "po1"; }, loesch("postenPlan", T1)).verweigert).toBeTruthy(); // etwas Neues
    expect(probe("LT", (m) => { delete m.postenPlan[T1]; }, loesch("bereichsPlan", T1)).verweigert).toBeTruthy();                                  // Angabe passt nicht
    expect(probe("LT", (m) => { delete m.bereichsPlan[T1]; }, { ...loesch("bereichsPlan", T1), modul: "posten" }).verweigert).toBeTruthy();       // falsches Modul
    for (const r of ["PL", "SV", "MA", "BR", "KD"]) {
      const v = probe(r, (m) => { delete m.postenPlan[T1]; delete m.bereichsPlan[T1]; }, loesch("postenPlan", T1));
      /* Entweder abgewiesen oder die Änderung wirkt gar nicht: gelöscht wird nie. */
      const m = !v || v.verweigert ? g.mandanten[0] : v.mandanten[0];   // null = Rolle schreibt hier nichts
      expect(m.postenPlan[T1], `${r} postenPlan`).toBe("po1");
      expect(m.bereichsPlan[T1], `${r} bereichsPlan`).toBe("b1");
      expect(m.einstellungen.modulprotokoll || [], r).toEqual([]);
    }
  });
});

/* ======================================================================== */
describe("D — Server, Modul wirkend (Prüfmodus, Registry-Kopie nur im Test): Löschweg über den Ausnahmeweg (bereichsplan)", () => {
  it("Art. 17 auch bei eingeschaltetem Modul: Leitung löscht eine Zuordnung geprüft und protokolliert; Modul bleibt an", () => {
    const g = AN_BEIDE();
    const { ergebnis: v } = ueberOberflaeche(g, "bereichsplan", loeschForm("bereichsPlan", T1), "LT", PRUEF());
    expect(v.verweigert, JSON.stringify(v.verweigert)).toBeFalsy();
    const m = v.mandanten[0];
    expect(m.bereichsPlan[T1]).toBeUndefined();
    expect(m.bereichsPlan[T2]).toBeDefined();
    expect(m.einstellungen.modulprotokoll.at(-1)).toMatchObject({ art: "moduldaten-loeschung", modul: "bereichsplan", feld: "bereichsPlan", anzahl: 1 });
    expect(m.einstellungen.moduldatenLoeschvermerke).toHaveLength(1);
    expect(BM.modulNurLesen(m, "bereichsplan", PRUEF())).toBe(false);
    expect(BM.modulAktiv(m, "bereichsplan", PRUEF())).toBe(true);
  });
  it("Bei wirkendem Modul gibt es keine Berichtigung über den Ausnahmeweg; das gewöhnliche Schreiben bleibt davon unberührt", () => {
    const g = AN_BEIDE();
    const b = ueberOberflaeche(g, "bereichsplan", berichtForm("bereichsPlan", T1, "b2"), "LT", PRUEF()).ergebnis;
    expect(b.verweigert).toBeTruthy();
    const s = kopie(bestandFuerRolle(g, SITZUNGEN.LT, { liste: PRUEF() }));
    s.mandanten[0].bereichsPlan[T1] = "b2";                                     // gewöhnliche Bearbeitung durch die Leitung, ohne Angabe
    const gew = zusammenfuehren(g, s, SITZUNGEN.LT, { liste: PRUEF() });
    expect(gew.verweigert, JSON.stringify(gew.verweigert)).toBeFalsy();
    expect(gew.mandanten[0].bereichsPlan[T1]).toBe("b2");
    const prot = gew.mandanten[0].einstellungen.modulprotokoll || [];
    expect(prot.map((x) => x.art)).toEqual(["bereich-zuordnung"]);            // das gewöhnliche Zuordnungsprotokoll, kein Ausnahmeweg
  });
  it("Mutation ohne ausnahmeUi: Angabe bei wirkendem Modul wird abgewiesen — Beleg, dass das Merkmal der Schalter ist", () => {
    const ohne = PRUEF().map((x) => (x.id === "bereichsplan" ? { ...x, ausnahmeUi: false } : x));
    const g = AN_BEIDE();
    const { ergebnis: v } = ueberOberflaeche(g, "bereichsplan", loeschForm("bereichsPlan", T1), "LT", ohne);
    expect(String(v.verweigert)).toMatch(/Nur für Daten eines ausgeschalteten Moduls/);   // Angabe wird abgewiesen
  });
  it("posten (mit Merkmal, R2): bei wirkendem Modul ist der Löschweg eröffnet; ein Objekt mit Einteilungen hält der Waisenschutz", () => {
    const g = AN_BEIDE();
    const { ergebnis: v } = ueberOberflaeche(g, "posten", loeschForm("postenPlan", T1), "LT", PRUEF());
    expect(v.verweigert, JSON.stringify(v.verweigert)).toBeFalsy();
    expect(v.mandanten[0].postenPlan[T1]).toBeUndefined();
    const { ergebnis: o } = ueberOberflaeche(g, "posten", loeschForm("objekte", "ob1"), "LT", PRUEF());
    expect(String(o.verweigert)).toMatch(/entfernter Posten hat noch Einteilungen/);
    const ohne = PRUEF().map((x) => (x.id === "posten" ? { ...x, ausnahmeUi: false } : x));
    const { ergebnis: m } = ueberOberflaeche(g, "posten", loeschForm("postenPlan", T1), "LT", ohne);
    expect(String(m.verweigert)).toMatch(/Nur für Daten eines ausgeschalteten Moduls/);   // Mutation: ohne Merkmal kein Löschweg
  });
  it("Andere Rollen löschen über den Ausnahmeweg nie; die Planung bleibt bei den gewöhnlichen Rechten", () => {
    const g = AN_BEIDE();
    for (const r of ["PL", "MA", "BR"]) {
      const s = kopie(bestandFuerRolle(g, SITZUNGEN[r], { liste: PRUEF() }));
      if (s.mandanten[0].bereichsPlan) delete s.mandanten[0].bereichsPlan[T1];
      s.mandanten[0].moduldatenAusnahme = { modul: "bereichsplan", art: "loeschung", grund: "art17", eintraege: { bereichsPlan: [T1] } };
      const v = zusammenfuehren(g, s, SITZUNGEN[r], { liste: PRUEF() });
      const m = !v || v.verweigert ? g.mandanten[0] : v.mandanten[0];
      expect(m.bereichsPlan[T1], r).toBe("b1");
      expect(m.einstellungen.modulprotokoll || [], r).toEqual([]);
    }
  });
});

/* ======================================================================== */
describe("E — posten: Abschnittslisten (Postenwechsel) sind berichtigbar (R2, Option A; früher bekannte Lücke)", () => {
  const ABSCHNITTE = [{ posten: "po1" }, { ab: "10:00", posten: "po2" }];
  const mitWechsel = () => { const g = betrieb({ posten: { ...AUS }, bereichsplan: { ...AUS } }); g.mandanten[0].postenPlan[T1] = kopie(ABSCHNITTE); return g; };
  it("Oberfläche: der Eintrag ist berichtigbar (Textform); Textwerte daneben bleiben berichtigbar", () => {
    const m = kopie(bestandFuerRolle(mitWechsel(), SITZUNGEN.LT)).mandanten[0];
    const p = eintraegeListe(m, BM.modulVon("posten")).filter((x) => x.feld === "postenPlan");
    expect(p.find((x) => x.schluessel === T1)).toMatchObject({ berichtigbar: true, wert: "po1; 10:00 po2" });
    expect(p.find((x) => x.schluessel === T2)).toMatchObject({ berichtigbar: true });
    expect(ausnahmeAngabe(m, BM.modulVon("posten"), berichtForm("postenPlan", T1, "po1; 11:00 po2")).fehler).toBeUndefined();
  });
  it("Server: Berichtigung Liste→Liste über die Oberfläche geht, mit Protokoll; unbekannter Posten bleibt abgewiesen", () => {
    const g = mitWechsel();
    const { ergebnis: v } = ueberOberflaeche(g, "posten", berichtForm("postenPlan", T1, "po1; 11:00 po2"));
    expect(v.verweigert, JSON.stringify(v.verweigert)).toBeFalsy();
    expect(v.mandanten[0].postenPlan[T1]).toEqual([{ posten: "po1" }, { ab: "11:00", posten: "po2" }]);
    expect(v.mandanten[0].einstellungen.modulprotokoll.at(-1)).toMatchObject({ art: "moduldaten-berichtigung", modul: "posten", feld: "postenPlan", anzahl: 1 });
    const s = kopie(bestandFuerRolle(g, SITZUNGEN.LT));
    s.mandanten[0].postenPlan[T1] = [{ posten: "po1" }, { ab: "11:00", posten: "po-x" }];
    s.mandanten[0].moduldatenAusnahme = { modul: "posten", art: "berichtigung", grund: "art16", eintraege: { postenPlan: [T1] } };
    const r = zusammenfuehren(g, s, SITZUNGEN.LT);
    expect(String(r.verweigert.grund || r.verweigert)).toMatch(/nicht zulässig/);
  });
  it("Löschung des Postenwechsels geht weiterhin (Modul ausgeschaltet, Leitung, protokolliert)", () => {
    const g = mitWechsel();
    const { ergebnis: v } = ueberOberflaeche(g, "posten", loeschForm("postenPlan", T1));
    expect(v.verweigert, JSON.stringify(v.verweigert)).toBeFalsy();
    expect(v.mandanten[0].postenPlan[T1]).toBeUndefined();
    expect(v.mandanten[0].postenPlan[T2]).toBe("po1");
    expect(v.mandanten[0].einstellungen.modulprotokoll.at(-1)).toMatchObject({ art: "moduldaten-loeschung", modul: "posten", feld: "postenPlan", anzahl: 1 });
  });
  it("Folge: pruefeModulStatus meldet keinen Blocker mehr; der Status ist vorlaeufig (Betreiberentscheidung 2026-12-02); als Fixture bleibt „geplant“ blockerfrei", () => {
    expect(BM.pruefeModulStatus(BM.BRANCHENMODULE.map((x) => ({ ...x, status: "vorlaeufig", abnahme: { datum: "2026-12-01", nachweis: "x" } })))).toEqual([]);
    expect(BM.modulVon("posten").status).toBe("vorlaeufig");
    expect(BM.pruefeModulStatus(BM.BRANCHENMODULE.map((x) => ({ ...x, status: "geplant" })))).toEqual([]);
    expect(BM.pruefeModulStatus()).toEqual([]);
  });
});
