/* ==========================================================================
   WP-19 Modul-Rest (E1) — Ausnahmeweg Art. 16/17/18 DSGVO für Posten und Bereichsplan

   Die Registry trägt für `posten` und `bereichsplan` jetzt `ausnahmeUi: true`.
   Der Status beider Module bleibt `geplant`, ohne `abnahme` (das setzt allein der
   Betreiber). Diese Prüfung belegt, dass das Merkmal stimmt:

     A  Registry: nur diese beiden Module tragen es neu; Status unverändert; mit allen
        zwölf Modulen auf `vorlaeufig` (Prüfmodus, nur im Test) meldet pruefeModulStatus
        keinen Blocker mehr; ohne das Merkmal meldete es genau diese beiden (Mutation).
     B  Oberfläche (ausnahmeweg.js, Karte in kern.jsx): Personenfeld berichtigbar,
        Sachfeld `objekte` nur löschbar, Wertschema der Registry greift.
     C  Server, Modul ausgeschaltet (nur lesbar): Löschung und Berichtigung über die echte
        Schreibfunktion (zusammenfuehren) — Wertschema, nur Leitung, nur das Benannte.
     D  Server, Modul wirkend (Prüfmodus, Registry-Kopie nur im Test): der Löschweg über den
        Ausnahmeweg, Protokoll ohne Personenbezug; Berichtigung dort nicht; andere Rollen nie.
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
describe("A — Registry: Merkmal gesetzt, Status unverändert, Statusvertrag erfüllbar", () => {
  it("posten und bereichsplan tragen ausnahmeUi; alle zwölf bleiben geplant, ohne abnahme, eingefroren", () => {
    for (const id of ["posten", "bereichsplan"]) expect(BM.modulVon(id).ausnahmeUi, id).toBe(true);
    for (const x of BM.BRANCHENMODULE) { expect(x.status, x.id).toBe("geplant"); expect(x.abnahme, x.id).toBeUndefined(); expect(Object.isFrozen(x), x.id).toBe(true); }
    expect(BM.BRANCHENMODULE).toHaveLength(12);
  });
  it("Prüfmodus (nur Testkopie): alle zwölf vorlaeufig + Abnahme → kein technischer Blocker mehr; ohne das Merkmal genau diese zwei", () => {
    const abn = { datum: "2026-12-01", nachweis: "docs/acc45/x.md" };
    const alle = (f) => BM.BRANCHENMODULE.map((x) => f({ ...x, status: "vorlaeufig", abnahme: abn }));
    expect(BM.pruefeModulStatus(alle((x) => x))).toEqual([]);
    const ohne = BM.pruefeModulStatus(alle((x) => (["posten", "bereichsplan"].includes(x.id) ? { ...x, ausnahmeUi: false } : x))).join("\n");
    expect(ohne).toMatch(/posten: ohne Oberfläche des Ausnahmewegs/);
    expect(ohne).toMatch(/bereichsplan: ohne Oberfläche des Ausnahmewegs/);
    expect(BM.pruefeModulStatus(alle((x) => x), { ausnahmeOberflaeche: false }).join("\n")).toMatch(/posten: ohne Oberfläche/);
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
describe("D — Server, Modul wirkend (Prüfmodus, Registry-Kopie nur im Test): Löschweg über den Ausnahmeweg", () => {
  it("Art. 17 auch bei eingeschaltetem Modul: Leitung löscht eine Zuordnung geprüft und protokolliert; Modul bleibt an", () => {
    for (const [id, feld] of [["posten", "postenPlan"], ["bereichsplan", "bereichsPlan"]]) {
      const g = AN_BEIDE();
      const { ergebnis: v } = ueberOberflaeche(g, id, loeschForm(feld, T1), "LT", PRUEF());
      expect(v.verweigert, `${id} ${JSON.stringify(v.verweigert)}`).toBeFalsy();
      const m = v.mandanten[0];
      expect(m[feld][T1], id).toBeUndefined();
      expect(m[feld][T2], id).toBeDefined();
      expect(m.einstellungen.modulprotokoll.at(-1)).toMatchObject({ art: "moduldaten-loeschung", modul: id, feld, anzahl: 1 });
      expect(m.einstellungen.moduldatenLoeschvermerke).toHaveLength(1);
      expect(BM.modulNurLesen(m, id, PRUEF())).toBe(false);
      expect(BM.modulAktiv(m, id, PRUEF())).toBe(true);
    }
  });
  it("Bei wirkendem Modul gibt es keine Berichtigung über den Ausnahmeweg; das gewöhnliche Schreiben bleibt davon unberührt", () => {
    const g = AN_BEIDE();
    const b = ueberOberflaeche(g, "posten", berichtForm("postenPlan", T1, "po2"), "LT", PRUEF()).ergebnis;
    expect(b.verweigert).toBeTruthy();
    const s = kopie(bestandFuerRolle(g, SITZUNGEN.LT, { liste: PRUEF() }));
    s.mandanten[0].postenPlan[T1] = "po2";                                      // gewöhnliche Bearbeitung durch die Leitung, ohne Angabe
    const gew = zusammenfuehren(g, s, SITZUNGEN.LT, { liste: PRUEF() });
    expect(gew.verweigert, JSON.stringify(gew.verweigert)).toBeFalsy();
    expect(gew.mandanten[0].postenPlan[T1]).toBe("po2");
    expect(gew.mandanten[0].einstellungen.modulprotokoll || []).toEqual([]);   // kein Ausnahmeweg, kein Protokoll
  });
  it("Mutation ohne ausnahmeUi: Angabe bei wirkendem Modul wird abgewiesen — Beleg, dass das Merkmal der Schalter ist", () => {
    const ohne = PRUEF().map((x) => (["posten", "bereichsplan"].includes(x.id) ? { ...x, ausnahmeUi: false } : x));
    const g = AN_BEIDE();
    const { ergebnis: v } = ueberOberflaeche(g, "posten", loeschForm("postenPlan", T1), "LT", ohne);
    expect(String(v.verweigert)).toMatch(/Nur für Daten eines ausgeschalteten Moduls/);   // Angabe wird abgewiesen
  });
  it("Andere Rollen löschen über den Ausnahmeweg nie; die Planung bleibt bei den gewöhnlichen Rechten", () => {
    const g = AN_BEIDE();
    for (const r of ["PL", "MA", "BR"]) {
      const s = kopie(bestandFuerRolle(g, SITZUNGEN[r], { liste: PRUEF() }));
      for (const f of ["postenPlan", "bereichsPlan"]) if (s.mandanten[0][f]) delete s.mandanten[0][f][T1];
      s.mandanten[0].moduldatenAusnahme = { modul: "posten", art: "loeschung", grund: "art17", eintraege: { postenPlan: [T1] } };
      const v = zusammenfuehren(g, s, SITZUNGEN[r], { liste: PRUEF() });
      const m = !v || v.verweigert ? g.mandanten[0] : v.mandanten[0];
      expect(m.postenPlan[T1], r).toBe("po1");
      expect(m.einstellungen.modulprotokoll || [], r).toEqual([]);
    }
  });
});
