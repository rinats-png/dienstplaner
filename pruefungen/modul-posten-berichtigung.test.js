/* ==========================================================================
   WP-19 Modul-Rest (E1), R2 posten — Berichtigung der Postenwechsel-Abschnittslisten (Art. 16 DSGVO)

   Betreiberentscheidung 2026-11-30, Option A: vollständige Berichtigung statt „nur Löschung“, kein bloßes
   Registry-Merkmal. Ein Eintrag im Postenplan ist eine Posten-Kennung oder eine Liste von Abschnitten
   [{ posten }, { ab: "HH:MM", posten }, …] (modul-posten.mjs). Der Status ist seit 2026-12-02 `vorlaeufig` (mit `abnahme`).

     T  Textform: postenWertText / postenWertAusText (Form W1/W13, Rundweg, Negativfälle)
     R  Registry: ausnahmeUi gesetzt; Wertschema bekannterPostenOderWechsel; Prüfmodus ohne Blocker; Mutation
     U  Oberfläche (ausnahmeweg.js, Karte in kern.jsx): Abschnittslisten berichtigbar in Textform; Negativfälle
     S  Server, Modul ausgeschaltet (echte Schreibfunktion zusammenfuehren): Liste→Liste, Text↔Liste; Wertschema,
        Dienstprüfung (PW-4), Waisenschutz, Rollen fail-closed, Revisionsspur (Protokoll ohne Personenbezug,
        Berichtigungsvermerk wirkt beim Wiederherstellen)
     W  Server, Modul wirkend (Prüfmodus, Registry-Kopie nur im Test): Löschweg eröffnet, Waisenschutz bleibt an;
        Berichtigung nicht über den Ausnahmeweg; andere Rollen nie
   Nur synthetische Daten (Personen l1/a1/s1 aus der Testhilfe, Posten po1…po3).
   Aufruf: npm run pruefung:modulabnahme
   ========================================================================== */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as BM from "../server/lib/branchenmodule.mjs";
import { bestandFuerRolle, zusammenfuehren } from "../server/lib/rechte.mjs";
import { postenWertText, postenWertAusText, postenZusammen, POSTEN_GRENZEN } from "../server/lib/modul-posten.mjs";
import { loeschvermerkeAnwenden } from "../server/lib/modulschreibwege.mjs";
import { ausnahmeAngabe, leeresFormular, eintraegeListe, mitEinmaligerAngabe } from "../src/module/ausnahmeweg.js";
import { AusnahmewegKarte } from "../src/module/kern.jsx";
import { branchenbestand, SITZUNGEN, vorlaeufigListe } from "./hilfen/branchenbetrieb.mjs";

const kopie = (x) => JSON.parse(JSON.stringify(x));
const EIN = "2026-10-01T08:00:00.000Z";
const AUS = { an: false, eingeschaltetAm: EIN, geaendertAm: EIN, geaendertVon: "l1" };
const AN = { an: true, eingeschaltetAm: EIN, geaendertAm: EIN, geaendertVon: "l1" };
/* Testhilfe: Dienst F 06:00–14:00 Montag bis Freitag; 2026-11-02 ist ein Montag, 2026-11-07 ein Samstag (kein Dienst). */
const W1 = "a1|2026-11-02";            // Postenwechsel
const K1 = "a1|2026-11-03";            // Kennung
const SA = "a1|2026-11-07";            // Kennung an einem Tag ohne Dienst
const S1 = "s1|2026-11-02";            // Kennung, andere Person
const WECHSEL = [{ posten: "po1" }, { ab: "10:00", posten: "po2" }];
const OBJ = [
  { id: "ob1", name: "Werk", posten: [{ id: "po1", name: "Tor", soll: { F: 1 } }, { id: "po2", name: "Halle", soll: { F: 1 } }] },
  { id: "ob2", name: "Lager", posten: [{ id: "po3", name: "Rampe", soll: { F: 1 } }] },
];
const PRUEF = () => vorlaeufigListe("posten");

function betrieb(schalter) {
  const g = branchenbestand({ pakete: ["sicherheit"], branchenmodule: { posten: { ...schalter } } });
  const m = g.mandanten[0];
  m.objekte = kopie(OBJ);
  m.postenPlan = { [W1]: kopie(WECHSEL), [K1]: "po1", [SA]: "po1", [S1]: "po3" };
  return g;
}
const AUS_P = () => betrieb(AUS);
const AN_P = () => betrieb(AN);
const sichtLT = (g, liste) => kopie(bestandFuerRolle(g, SITZUNGEN.LT, liste ? { liste } : undefined)).mandanten[0];

function ueberOberflaeche(g, form, r = "LT", liste) {
  const mod = BM.modulVon("posten");
  const sicht = kopie(bestandFuerRolle(g, SITZUNGEN[r], liste ? { liste } : undefined));
  const a = ausnahmeAngabe(sicht.mandanten[0], mod, form);
  if (a.fehler) return { fehler: a.fehler };
  sicht.mandanten[0] = a.aendern(sicht.mandanten[0]);
  const mit = mitEinmaligerAngabe(sicht, { mandantId: "m1", angabe: a.ausnahme, erkennt: a.erkennt });
  expect(mit.verbraucht).toBe(true);
  return { angabe: a, ergebnis: zusammenfuehren(g, mit.bestand, SITZUNGEN[r], liste ? { liste } : {}) };
}
const berichtForm = (schl, neu) => ({ ...leeresFormular(), art: "berichtigung", grund: "art16", aktenzeichen: "DS-2026-31",
  auswahl: { postenPlan: { [schl]: true } }, neu: { postenPlan: { [schl]: neu } } });
const loeschForm = (auswahl) => ({ ...leeresFormular(), aktenzeichen: "DS-2026-32", auswahl });
/** Schreibversuch an der Oberfläche vorbei (manipulierter Client). */
function direkt(g, r, aendern, ausnahme, liste) {
  const s = kopie(bestandFuerRolle(g, SITZUNGEN[r], liste ? { liste } : undefined));
  aendern(s.mandanten[0]);
  if (ausnahme) s.mandanten[0].moduldatenAusnahme = ausnahme;
  return zusammenfuehren(g, s, SITZUNGEN[r], liste ? { liste } : {});
}
const BER = (eintraege) => ({ modul: "posten", art: "berichtigung", grund: "art16", eintraege });
const LOE = (eintraege) => ({ modul: "posten", art: "loeschung", grund: "art17", eintraege });
const verweigertText = (r) => String((r && r.verweigert && (r.verweigert.grund || r.verweigert)) || "");

/* ======================================================================== */
describe("T — Textform der Postenplan-Einträge", () => {
  it("Rundweg: Kennung und Wechsel; Leerraum um Teile ist egal", () => {
    expect(postenWertText("po1")).toBe("po1");
    expect(postenWertText(WECHSEL)).toBe("po1; 10:00 po2");
    expect(postenWertAusText("po1")).toBe("po1");
    expect(postenWertAusText("po1; 10:00 po2")).toEqual([{ posten: "po1" }, { ab: "10:00", posten: "po2" }]);
    expect(postenWertAusText("  po1 ;10:00   po2 ; 12:30 po1 ")).toEqual([{ posten: "po1" }, { ab: "10:00", posten: "po2" }, { ab: "12:30", posten: "po1" }]);
    expect(postenWertAusText(postenWertText(WECHSEL))).toEqual(WECHSEL);
  });
  it("Negativ: unlesbare Werte und Texte ergeben null (keine stille Umdeutung)", () => {
    for (const w of [null, undefined, 3, {}, [], [{ posten: "po1" }], [{ posten: "po1" }, { ab: "10:00", posten: "po1" }], [{ posten: "po1", ab: "06:00" }, { ab: "10:00", posten: "po2" }]])
      expect(postenWertText(w), JSON.stringify(w)).toBeNull();
    const neun = ["po1", ...Array.from({ length: POSTEN_GRENZEN.abschnitte }, (_, i) => `${String(7 + i).padStart(2, "0")}:00 ${i % 2 ? "po1" : "po2"}`)].join("; ");
    for (const t of ["", " ", ";", "po1;", "; po1", "po1;;10:00 po2", "po 1", "po1; 10 po2", "po1; 10:00", "po1; 10:00 po2 x", "po1; 25:00 po2",
      "po1; 10:00 po1", "po1; 10:00 po2; 10:00 po1", "po1; 10:00 po2; 09:00 po1; 08:00 po2", neun, 7, null])
      expect(postenWertAusText(t), String(t)).toBeNull();
  });
});

/* ======================================================================== */
describe("R — Registry: posten trägt ausnahmeUi mit Wertschema für Abschnittslisten; Status „vorlaeufig“ (Live-Aktivierung)", () => {
  it("ausnahmeUi gesetzt, Status vorlaeufig mit Abnahme, eingefroren", () => {
    const P = BM.modulVon("posten");
    expect(P.ausnahmeUi).toBe(true);
    expect(P.status).toBe("vorlaeufig");
    expect(P.abnahme).toMatchObject({ datum: "2026-12-02" });
    expect(Object.isFrozen(P)).toBe(true);
    expect(BM.modulAktiv({ pakete: ["sicherheit"], einstellungen: { branchenmodule: { posten: { an: true } } } }, "posten")).toBe(true);
    /* Wirkung bleibt je Betrieb: ohne Paket oder ohne Schalter wirkt das Modul nicht; mit Status „geplant“ (Fixture) nie. */
    expect(BM.modulAktiv({ pakete: [], einstellungen: { branchenmodule: { posten: { an: true } } } }, "posten")).toBe(false);
    expect(BM.modulAktiv({ pakete: ["sicherheit"], einstellungen: { branchenmodule: {} } }, "posten")).toBe(false);
    const geplant = BM.BRANCHENMODULE.map((x) => ({ ...x, status: "geplant" }));
    expect(BM.modulAktiv({ pakete: ["sicherheit"], einstellungen: { branchenmodule: { posten: { an: true } } } }, "posten", geplant)).toBe(false);
  });
  it("Wertschema: bekannte Kennung oder gültiger Wechsel aus bekannten Posten — sonst nein", () => {
    const s = BM.modulVon("posten").berichtigungsWerte.postenPlan;
    const m = { objekte: kopie(OBJ) };
    expect(s("po3", m)).toBe(true);
    expect(s([{ posten: "po1" }, { ab: "10:00", posten: "po3" }], m)).toBe(true);
    expect(s("po9", m)).toBe(false);
    expect(s([{ posten: "po1" }, { ab: "10:00", posten: "po9" }], m)).toBe(false);             // Waise im Wechsel
    expect(s([{ posten: "po9" }, { ab: "10:00", posten: "po1" }], m)).toBe(false);
    expect(s([{ posten: "po1" }, { ab: "10:00", posten: "po1" }], m)).toBe(false);             // gleicher Folgeposten
    expect(s([{ posten: "po1" }], m)).toBe(false);                                            // ein Abschnitt ist eine Kennung
    expect(s([{ posten: "po1" }, { ab: "10:00", posten: "po2", x: 1 }], m)).toBe(false);       // fremdes Feld
    expect(s({ posten: "po1" }, m)).toBe(false);
    expect(s(1, m)).toBe(false);
    expect(s("po1", {})).toBe(false);                                                          // Betrieb ohne Objekte
    expect(s(WECHSEL, null)).toBe(false);
  });
  it("Prüfmodus (nur Testkopie): alle zwölf vorlaeufig + Abnahme → kein Blocker mehr; ohne das Merkmal wieder posten", () => {
    const abn = { datum: "2026-12-01", nachweis: "docs/acc45/x.md" };
    const alle = (f) => BM.BRANCHENMODULE.map((x) => f({ ...x, status: "vorlaeufig", abnahme: abn }));
    expect(BM.pruefeModulStatus(alle((x) => x))).toEqual([]);
    expect(BM.pruefeModulStatus(alle((x) => (x.id === "posten" ? { ...x, ausnahmeUi: false } : x))).map((x) => x.split(":")[0])).toEqual(["posten"]);
    /* Ohne Wertschema bliebe posten ebenfalls ein Blocker. */
    expect(BM.pruefeModulStatus(alle((x) => (x.id === "posten" ? { ...x, berichtigungsWerte: {} } : x))).join("\n")).toMatch(/posten: Personenfeld „postenPlan“ ohne Wertschema|posten: Personenfeld „postenPlan" ohne Wertschema/);
  });
});

/* ======================================================================== */
describe("U — Oberfläche: Abschnittslisten in Textform berichtigbar", () => {
  const P = () => BM.modulVon("posten");
  it("eintraegeListe: Wechsel und Kennungen berichtigbar, Textform zur Anzeige, gespeicherter Wert in roh; Objekte nur löschbar", () => {
    const l = eintraegeListe(sichtLT(AUS_P()), P());
    const w = l.find((x) => x.schluessel === W1);
    expect(w).toMatchObject({ feld: "postenPlan", wert: "po1; 10:00 po2", berichtigbar: true });
    expect(w.roh).toEqual(WECHSEL);
    expect(l.find((x) => x.schluessel === K1)).toMatchObject({ wert: "po1", roh: "po1", berichtigbar: true });
    expect(l.filter((x) => x.feld === "objekte").map((x) => [x.schluessel, x.berichtigbar])).toEqual([["ob1", false], ["ob2", false]]);
  });
  it("unlesbarer gespeicherter Eintrag (W5) bleibt nur löschbar", () => {
    const m = sichtLT(AUS_P());
    m.postenPlan[W1] = [{ posten: "po1" }];
    const w = eintraegeListe(m, P()).find((x) => x.schluessel === W1);
    expect(w.berichtigbar).toBe(false);
    expect(ausnahmeAngabe(m, P(), berichtForm(W1, "po2")).fehler).toMatch(/nur löschen/);
    expect(ausnahmeAngabe(m, P(), loeschForm({ postenPlan: { [W1]: true } })).fehler).toBeUndefined();
  });
  it("ausnahmeAngabe: Liste→Liste, Liste→Kennung, Kennung→Liste; Änderung und Erkennung genau des Benannten", () => {
    const m = sichtLT(AUS_P());
    const a = ausnahmeAngabe(m, P(), berichtForm(W1, "po1; 11:30 po3"));
    expect(a.fehler).toBeUndefined();
    expect(a.ausnahme).toEqual({ modul: "posten", art: "berichtigung", grund: "art16", aktenzeichen: "DS-2026-31", eintraege: { postenPlan: [W1] } });
    const neu = a.aendern(m);
    expect(neu.postenPlan[W1]).toEqual([{ posten: "po1" }, { ab: "11:30", posten: "po3" }]);
    expect(neu.postenPlan[K1]).toBe("po1");
    expect(a.erkennt(neu)).toBe(true);
    expect(a.erkennt(kopie(neu))).toBe(true);                                // auch nach Serialisierung
    expect(a.erkennt(m)).toBe(false);
    expect(m.postenPlan[W1]).toEqual(WECHSEL);                               // Eingang unverändert
    expect(ausnahmeAngabe(m, P(), berichtForm(W1, "po2")).aendern(m).postenPlan[W1]).toBe("po2");
    expect(ausnahmeAngabe(m, P(), berichtForm(K1, "po1; 12:00 po2")).aendern(m).postenPlan[K1]).toEqual([{ posten: "po1" }, { ab: "12:00", posten: "po2" }]);
  });
  it("Negativ: unbekannter Posten, unlesbare Form, gleicher Wert (auch anders geschrieben), leer", () => {
    const m = sichtLT(AUS_P());
    expect(ausnahmeAngabe(m, P(), berichtForm(W1, "po1; 10:00 po9")).fehler).toMatch(/nicht zulässig/);
    expect(ausnahmeAngabe(m, P(), berichtForm(K1, "po9")).fehler).toMatch(/nicht zulässig/);
    for (const t of ["po1; 10 po2", "po1; 10:00 po1", "po1;; 10:00 po2", "po1; 10:00 po2; 10:00 po1"])
      expect(ausnahmeAngabe(m, P(), berichtForm(W1, t)).fehler, t).toMatch(/nicht lesbar/);
    expect(ausnahmeAngabe(m, P(), berichtForm(W1, " po1 ;10:00  po2 ")).fehler).toMatch(/gleich/);
    expect(ausnahmeAngabe(m, P(), berichtForm(K1, "po1")).fehler).toMatch(/gleich/);
    expect(ausnahmeAngabe(m, P(), berichtForm(W1, "   ")).fehler).toMatch(/berichtigten Wert eintragen/);
  });
  it("Karte: zeigt den Wechsel in Textform und bietet bei Berichtigung das Eingabefeld (kein „nur löschbar“)", () => {
    const m = sichtLT(AUS_P());
    const anfang = { ...berichtForm(W1, "po1; 11:30 po3") };
    const html = renderToStaticMarkup(h(AusnahmewegKarte, { m, mod: BM.modulVon("posten"), onAusfuehren: () => {}, anfang }));
    expect(html).toMatch(/po1; 10:00 po2/);
    expect(html).toMatch(/Berichtigter Wert/);
    expect(html).toMatch(/value="po1; 11:30 po3"/);
    expect((html.match(/nur löschbar/g) || []).length).toBe(2);              // nur die beiden Objekte
    expect(html).not.toMatch(/role="alert"/);
    expect(html).not.toMatch(/a1\|2026/);                                   // kein roher Schlüssel als Anzeige
  });
});

/* ======================================================================== */
describe("S — Server, Modul ausgeschaltet: Berichtigung über den geprüften Weg", () => {
  /* Feste Uhr (R2 CI-Robustheit, 2026-12-01): Der Server stempelt Protokoll und Vermerk mit `am` = jetzt. Mit echter Uhr
     traf die Ausschlussprüfung unten den eigenen Zeitstempel: „10:00“ bzw. „11:30“ als Stunde:Minute oder Minute:Sekunde
     (rund 170 s je Tag; nachgestellt mit Uhr 2026-12-02T10:00Z: rot) und „2026-11-02“ am 02.11. selbst. Die feste Uhr
     enthält keinen der gesuchten Werte; ein echter Wert (Person|Tag, Uhrzeit, Posten) bleibt ein Treffer. */
  const UHR_S = "2026-12-01T08:15:42.000Z";
  beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date(UHR_S)); });
  afterAll(() => { vi.useRealTimers(); });
  it("Liste→Liste (Leitung): gespeichert, nur das Benannte, Revisionsspur ohne Personenbezug", () => {
    const g = AUS_P();
    const { ergebnis: v } = ueberOberflaeche(g, berichtForm(W1, "po1; 11:30 po3"));
    expect(v.verweigert, JSON.stringify(v.verweigert)).toBeFalsy();
    const m = v.mandanten[0];
    expect(m.postenPlan[W1]).toEqual([{ posten: "po1" }, { ab: "11:30", posten: "po3" }]);
    expect(m.postenPlan[K1]).toBe("po1");
    expect(m.postenPlan[S1]).toBe("po3");
    expect(m.objekte).toEqual(g.mandanten[0].objekte);
    const prot = m.einstellungen.modulprotokoll.at(-1);
    expect(prot).toMatchObject({ art: "moduldaten-berichtigung", modul: "posten", feld: "postenPlan", anzahl: 1, grund: "art16", aktenzeichen: "DS-2026-31", von: "l1", am: UHR_S });
    expect(JSON.stringify(prot)).not.toMatch(/a1\||10:00|11:30|po\d/);       // weder Person|Tag noch alter oder neuer Wert
    const vm = m.einstellungen.moduldatenLoeschvermerke;
    expect(vm).toHaveLength(1);
    expect(vm[0]).toMatchObject({ modul: "posten", feld: "postenPlan", art: "berichtigung", am: UHR_S });
    expect(JSON.stringify(vm)).not.toMatch(/a1\||2026-11-02|po\d/);
    expect(BM.modulNurLesen(m, "posten")).toBe(true);
  });
  it("Kennung→Liste und Liste→Kennung gehen; Altbestand daneben bleibt", () => {
    const g = AUS_P();
    const a = ueberOberflaeche(g, berichtForm(K1, "po1; 12:00 po2")).ergebnis;
    expect(a.verweigert, JSON.stringify(a.verweigert)).toBeFalsy();
    expect(a.mandanten[0].postenPlan[K1]).toEqual([{ posten: "po1" }, { ab: "12:00", posten: "po2" }]);
    const b = ueberOberflaeche(AUS_P(), berichtForm(W1, "po3")).ergebnis;
    expect(b.verweigert, JSON.stringify(b.verweigert)).toBeFalsy();
    expect(b.mandanten[0].postenPlan[W1]).toBe("po3");
  });
  it("Revisionsspur wirkt beim Wiederherstellen: eine ältere Sicherung bringt die alte Abschnittsliste nicht zurück", () => {
    const g = AUS_P();
    const jetzt = ueberOberflaeche(g, berichtForm(W1, "po1; 11:30 po3")).ergebnis.mandanten[0];
    const alt = kopie(g.mandanten[0]);                                       // Stand der Sicherung (vor der Berichtigung)
    const r = loeschvermerkeAnwenden(alt, jetzt, BM.BRANCHENMODULE, { sicherungsZeit: "2026-01-01T00:00:00.000Z" });
    expect(r.berichtigt).toBe(1);
    expect(r.mandant.postenPlan[W1]).toEqual([{ posten: "po1" }, { ab: "11:30", posten: "po3" }]);
    expect(r.mandant.postenPlan[K1]).toBe("po1");
  });
  it("Wertschema am Server, unabhängig von der Oberfläche: unbekannter Posten, falsche Form, fremdes Feld — abgewiesen, nichts gespeichert", () => {
    const g = AUS_P();
    for (const wert of [[{ posten: "po1" }, { ab: "10:00", posten: "po9" }], "po9", [{ posten: "po1" }, { ab: "10:00", posten: "po1" }],
      [{ posten: "po1" }, { ab: "10:00", posten: "po2", name: "x" }], [{ posten: "po1" }], { posten: "po1" }, 5]) {
      const r = direkt(g, "LT", (m) => { m.postenPlan[W1] = wert; }, BER({ postenPlan: [W1] }));
      expect(r.verweigert, JSON.stringify(wert)).toBeTruthy();
    }
    const r = direkt(g, "LT", (m) => { m.postenPlan[W1] = [{ posten: "po1" }, { ab: "10:00", posten: "po9" }]; }, BER({ postenPlan: [W1] }));
    expect(verweigertText(r)).toMatch(/nicht zulässig/);
  });
  it("Dienstprüfung (PW-4) auch auf dem Ausnahmeweg: Wechsel außerhalb des Dienstes oder an einem Tag ohne Dienst abgewiesen", () => {
    const g = AUS_P();
    const ausserhalb = direkt(g, "LT", (m) => { m.postenPlan[W1] = [{ posten: "po1" }, { ab: "15:00", posten: "po2" }]; }, BER({ postenPlan: [W1] }));
    expect(verweigertText(ausserhalb)).toMatch(/nicht innerhalb des Dienstes/);
    const amEnde = direkt(g, "LT", (m) => { m.postenPlan[W1] = [{ posten: "po1" }, { ab: "14:00", posten: "po2" }]; }, BER({ postenPlan: [W1] }));
    expect(verweigertText(amEnde)).toMatch(/nicht innerhalb des Dienstes/);
    const frei = direkt(g, "LT", (m) => { m.postenPlan[SA] = [{ posten: "po1" }, { ab: "10:00", posten: "po2" }]; }, BER({ postenPlan: [SA] }));
    expect(verweigertText(frei)).toMatch(/keinen Dienst/);
    /* Gegenprobe: eine Kennung an diesem Tag ist zulässig (ganzer Dienst, keine Zeitpunkte), die Löschung ebenso. */
    expect(direkt(g, "LT", (m) => { m.postenPlan[SA] = "po2"; }, BER({ postenPlan: [SA] })).verweigert).toBeFalsy();
    expect(direkt(g, "LT", (m) => { delete m.postenPlan[SA]; }, LOE({ postenPlan: [SA] })).verweigert).toBeFalsy();
  });
  it("Mutation der Dienstprüfung: ohne `dienst` ginge der Wechsel außerhalb des Dienstes durch — der Schalter trägt", () => {
    const g = AUS_P();
    const alt = g.mandanten[0];
    const neu = { ...kopie(alt), postenPlan: { ...kopie(alt.postenPlan), [W1]: [{ posten: "po1" }, { ab: "15:00", posten: "po2" }] } };
    const dienstAm = () => "F";
    expect(postenZusammen(neu, alt, { bekannt: false, dienstAm }).grund).toBeUndefined();
    expect(postenZusammen(neu, alt, { bekannt: false, dienst: true, dienstAm }).grund).toMatch(/nicht innerhalb des Dienstes/);
  });
  it("Waisenschutz: Berichtigung zusammen mit einer Objektänderung oder auf einen nur im Client angelegten Posten wird abgewiesen", () => {
    const g = AUS_P();
    /* po3 aus den Objekten nehmen und gleichzeitig auf po3 berichtigen: Objekte sind nur lesbar, nicht benannt → abgewiesen. */
    const a = direkt(g, "LT", (m) => { m.objekte = m.objekte.filter((o) => o.id !== "ob2"); m.postenPlan[W1] = [{ posten: "po1" }, { ab: "11:30", posten: "po2" }]; },
      BER({ postenPlan: [W1] }));
    expect(a.verweigert).toBeTruthy();
    /* Objekte mitbenennen: für Objekte gibt es keine Berichtigung (kein Wertschema) → abgewiesen. */
    const b = direkt(g, "LT", (m) => { m.objekte = m.objekte.filter((o) => o.id !== "ob2"); m.postenPlan[W1] = [{ posten: "po1" }, { ab: "11:30", posten: "po2" }]; },
      BER({ postenPlan: [W1], objekte: ["ob2"] }));
    expect(verweigertText(b)).toMatch(/kein Wertschema|nicht zulässig|nur lesbar|Berichtigung ändert genau die benannten/);
    /* Ein Posten, den es nur in der Übermittlung gäbe: das Wertschema prüft gegen den gespeicherten Betrieb. */
    const c = direkt(g, "LT", (m) => { m.objekte[1].posten.push({ id: "po4", name: "Neu", soll: { F: 1 } }); m.postenPlan[W1] = [{ posten: "po1" }, { ab: "11:30", posten: "po4" }]; },
      BER({ postenPlan: [W1] }));
    expect(c.verweigert).toBeTruthy();
    for (const r of [a, b, c]) expect(r.mandanten).toBeUndefined();
  });
  it("Rechteprüfung fail-closed: nur die Leitung; Planung, Schichtverantwortung, Beschäftigte, Betriebsrat, Kundenrolle berichtigen nie", () => {
    /* Kundenrolle (Altrolle, org.edit ohne plan.publish): der Ausnahmeweg stünde ihr offen, einen Postenwechsel anlegen oder ändern
       darf sie aber nicht (W3, postenWechselZusammen) — die Berichtigung auf eine Abschnittsliste wird abgewiesen. */
    expect(verweigertText(direkt(AUS_P(), "KD", (m) => { m.postenPlan[W1] = [{ posten: "po1" }, { ab: "11:30", posten: "po3" }]; }, BER({ postenPlan: [W1] }))))
      .toMatch(/nur Leitung und Planung/);
    const g = AUS_P();
    for (const r of ["PL", "SV", "MA", "BR", "KD"]) {
      const v = direkt(g, r, (m) => { if (m.postenPlan && m.postenPlan[W1]) m.postenPlan[W1] = [{ posten: "po1" }, { ab: "11:30", posten: "po3" }]; }, BER({ postenPlan: [W1] }));
      const m = !v || v.verweigert ? g.mandanten[0] : v.mandanten[0];
      expect(m.postenPlan[W1], r).toEqual(WECHSEL);
      expect(m.einstellungen.modulprotokoll || [], r).toEqual([]);
      expect(m.einstellungen.moduldatenLoeschvermerke || [], r).toEqual([]);
    }
    /* Leitung ohne Angabe: gewöhnliches Speichern ändert nur lesbare Moduldaten nie. */
    const ohne = direkt(g, "LT", (m) => { m.postenPlan[W1] = [{ posten: "po1" }, { ab: "11:30", posten: "po3" }]; });
    expect(verweigertText(ohne)).toMatch(/nur lesbar/);
  });
  it("Mutationen der Angabe: mehr als benannt, Neues, falsches Modul, Art Löschung bei geändertem Wert — abgewiesen", () => {
    const g = AUS_P();
    const neu = [{ posten: "po1" }, { ab: "11:30", posten: "po3" }];
    expect(direkt(g, "LT", (m) => { m.postenPlan[W1] = neu; m.postenPlan[K1] = "po2"; }, BER({ postenPlan: [W1] })).verweigert).toBeTruthy();
    expect(direkt(g, "LT", (m) => { m.postenPlan[W1] = neu; m.postenPlan["a1|2026-11-04"] = "po1"; }, BER({ postenPlan: [W1] })).verweigert).toBeTruthy();
    expect(direkt(g, "LT", (m) => { m.postenPlan[W1] = neu; }, { ...BER({ postenPlan: [W1] }), modul: "bereichsplan" }).verweigert).toBeTruthy();
    expect(direkt(g, "LT", (m) => { m.postenPlan[W1] = neu; }, LOE({ postenPlan: [W1] })).verweigert).toBeTruthy();
    expect(direkt(g, "LT", (m) => { m.postenPlan[W1] = neu; }, { ...BER({ postenPlan: [W1] }), grund: "art17" }).verweigert).toBeTruthy();
  });
});

/* ======================================================================== */
describe("W — Server, Modul wirkend (Prüfmodus, nur Testkopie): Löschweg mit Waisenschutz", () => {
  it("Art. 17: Leitung löscht eine Abschnittsliste geprüft und protokolliert; Modul bleibt an", () => {
    const g = AN_P();
    const { ergebnis: v } = ueberOberflaeche(g, loeschForm({ postenPlan: { [W1]: true } }), "LT", PRUEF());
    expect(v.verweigert, JSON.stringify(v.verweigert)).toBeFalsy();
    const m = v.mandanten[0];
    expect(m.postenPlan[W1]).toBeUndefined();
    expect(m.postenPlan[K1]).toBe("po1");
    expect(m.einstellungen.modulprotokoll.at(-1)).toMatchObject({ art: "moduldaten-loeschung", modul: "posten", feld: "postenPlan", anzahl: 1 });
    expect(BM.modulAktiv(m, "posten", PRUEF())).toBe(true);
  });
  it("Waisenschutz bei wirkendem Modul: Objekt mit eingeteilten Posten nur zusammen mit seinen Einteilungen löschbar", () => {
    const g = AN_P();
    const allein = ueberOberflaeche(g, loeschForm({ objekte: { ob1: true } }), "LT", PRUEF()).ergebnis;
    expect(verweigertText(allein)).toMatch(/entfernter Posten hat noch Einteilungen/);
    /* Mit allen Einteilungen auf po1/po2 (Wechsel und Kennungen) im selben Antrag: zulässig, nichts verwaist. */
    const mit = ueberOberflaeche(g, loeschForm({ objekte: { ob1: true }, postenPlan: { [W1]: true, [K1]: true, [SA]: true } }), "LT", PRUEF()).ergebnis;
    expect(mit.verweigert, JSON.stringify(mit.verweigert)).toBeFalsy();
    expect(mit.mandanten[0].objekte.map((o) => o.id)).toEqual(["ob2"]);
    expect(mit.mandanten[0].postenPlan).toEqual({ [S1]: "po3" });
    /* Ein Objekt ohne Einteilungen (nach Lösen der Einteilung auf po3) geht allein. */
    const g2 = AN_P();
    delete g2.mandanten[0].postenPlan[S1];
    const ob2 = ueberOberflaeche(g2, loeschForm({ objekte: { ob2: true } }), "LT", PRUEF()).ergebnis;
    expect(ob2.verweigert, JSON.stringify(ob2.verweigert)).toBeFalsy();
  });
  it("Ausgeschaltet bleibt der dokumentierte Stand: Objekt löschbar, Zuordnungen eigens (kein stilles Mitlöschen)", () => {
    const g = AUS_P();
    const v = ueberOberflaeche(g, loeschForm({ objekte: { ob1: true } })).ergebnis;
    expect(v.verweigert, JSON.stringify(v.verweigert)).toBeFalsy();
    expect(v.mandanten[0].postenPlan).toEqual(g.mandanten[0].postenPlan);
  });
  it("Berichtigung bei wirkendem Modul nicht über den Ausnahmeweg (gewöhnliche Bearbeitung mit Dienstprüfung bleibt)", () => {
    const g = AN_P();
    const b = ueberOberflaeche(g, berichtForm(W1, "po1; 11:30 po2"), "LT", PRUEF()).ergebnis;
    expect(verweigertText(b)).toMatch(/Nur für Daten eines ausgeschalteten Moduls/);
    const s = kopie(bestandFuerRolle(g, SITZUNGEN.LT, { liste: PRUEF() }));
    s.mandanten[0].postenPlan[W1] = [{ posten: "po1" }, { ab: "11:30", posten: "po2" }];
    const gew = zusammenfuehren(g, s, SITZUNGEN.LT, { liste: PRUEF() });
    expect(gew.verweigert, JSON.stringify(gew.verweigert)).toBeFalsy();
    expect(gew.mandanten[0].postenPlan[W1]).toEqual([{ posten: "po1" }, { ab: "11:30", posten: "po2" }]);
  });
  it("Mutation ohne ausnahmeUi: die Angabe bei wirkendem Modul wird abgewiesen — das Merkmal ist der Schalter", () => {
    const ohne = PRUEF().map((x) => (x.id === "posten" ? { ...x, ausnahmeUi: false } : x));
    const v = ueberOberflaeche(AN_P(), loeschForm({ postenPlan: { [W1]: true } }), "LT", ohne).ergebnis;
    expect(verweigertText(v)).toMatch(/Nur für Daten eines ausgeschalteten Moduls/);
  });
  it("Rollen ohne org.edit löschen über den Ausnahmeweg nie; die Kundenrolle (org.edit, Rollenmodell) wie die Leitung", () => {
    const g = AN_P();
    const kd = direkt(g, "KD", (m) => { delete m.postenPlan[W1]; }, LOE({ postenPlan: [W1] }), PRUEF());
    expect(kd.verweigert, JSON.stringify(kd.verweigert)).toBeFalsy();
    expect(kd.mandanten[0].einstellungen.modulprotokoll.at(-1)).toMatchObject({ art: "moduldaten-loeschung", modul: "posten", von: "k1" });
    for (const r of ["PL", "SV", "MA", "BR"]) {
      const v = direkt(g, r, (m) => { if (m.postenPlan) delete m.postenPlan[W1]; }, LOE({ postenPlan: [W1] }), PRUEF());
      const m = !v || v.verweigert ? g.mandanten[0] : v.mandanten[0];
      expect(m.postenPlan[W1], r).toEqual(WECHSEL);
      expect(m.einstellungen.modulprotokoll || [], r).toEqual([]);
    }
  });
});
