// zeit-ok: Die Betreiberansicht rechnet mit der echten Uhr (laufender Monat); der Test muss dasselbe „heute“ verwenden.
/* ==========================================================================
   Preisquelle, Schritt 2 — Verdrahtung (Betreiberentscheidung 03.12.2026 P-1 … P-7, Koordinator 03.12.)

   Rechner, Betreiberkonsole, Kundenverwaltung, Paketverwaltung und Rechnungsausgang lesen nur noch aus
   server/lib/preise.mjs. Die db.tarife-Kopie bleibt im Bestand, ist aber nur noch lesbar (Migrationshinweis) und
   bestimmt keinen Preis. Ein Vertrag rechnet mit seiner Preisversion im berechneten Monat (Serverfelder
   preisversion/preisversionZustimmungen, W14 M-2, L-4): Bestand ohne Version = Altversion (Live-Preise bleiben),
   im Wechselmonat noch die alte. Testbetrieb 30 Tage, ohne Kosten. Keine Buchung, keine Zahlung.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { AKTUELLE_PREISVERSION, ALTE_PREISVERSION, PREISVERSION_1219, preisversion, websitePreise, FREIGABE_STAND } from "../server/lib/preise.mjs";
import { STUFEN, stufenFuer, ZUSATZ_PLANER, KONTAKT_AB_PLANER, KONTAKT_AB_ZUSCHLAGSSTANDORTE, paketkosten, preisFuer, stufeVon,
  branchenpaketeZeile, leistungenAnzeige, oeffentlicherPreishinweis, preisKennzeichnung } from "../src/stufen.js";
import { STANDORT_BAENDER } from "../src/standorte.js";
import { PAKETE_ROH } from "../server/lib/paketliste.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { preis } from "../src/lib/fachlogik.js";
import { mandantPaketkosten, paketPositionen, zustimmungErfassen } from "../src/paketlogik.js";
import { rechnungenPruefen, RECHNUNG_CODE } from "../server/lib/rechnungsausgang.mjs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BetreiberDetail } from "../src/ansichten/betreiberdetail.jsx";
import { demobestand } from "../src/lib/fachlogik.js";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const V = preisversion(AKTUELLE_PREISVERSION);
const ALT = preisversion(ALTE_PREISVERSION);
const FREI = Object.freeze(Object.fromEntries(["sicherheit", "pflege", "klinik", "industrie"].map((id) =>
  [id, { stufe: "buchbar", datum: "2026-12-01", von: "Betreiber (Gegenprobe)", nachweis: "Prüfung" }])));
const Z = (datum) => ({ von: "Leitung (synthetisch)", datum, von_version: ALTE_PREISVERSION, zu_version: AKTUELLE_PREISVERSION });
const betrieb = (m = {}) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1" }], dienstarten: [], personen: [],
  abweichungen: {}, status: "aktiv", tarif: "pro", preisgestaltung: {}, pakete: [], ...m });
/* manipulierte db.tarife-Kopie: darf nichts bewirken */
const db = (m) => ({ tarife: STUFEN.map((t) => ({ ...t, grund: 1, planerInklusive: 99, paketeFrei: 9 })), mandanten: [m] });

describe("Zahlen der Anwendung kommen aus der Preisquelle", () => {
  it("STUFEN = aktuelle Version; stufenFuer(Alt) = Altversion", () => {
    const zeile = (t) => [t.id, t.name, t.grund, t.planerInklusive, t.standorteInklusive, t.paketeInklusive];
    expect(STUFEN.map((s) => [s.id, s.name, s.grund, s.planerInklusive, s.standorteInklusive, s.paketeFrei])).toEqual(V.tarife.map(zeile));
    expect(stufenFuer(ALTE_PREISVERSION).map((s) => [s.id, s.name, s.grund, s.planerInklusive, s.standorteInklusive, s.paketeFrei]))
      .toEqual(ALT.tarife.map(zeile));
  });
  it("Zusatzplaner, Standortstaffel, Grenze individuelles Angebot", () => {
    expect(ZUSATZ_PLANER).toBe(V.zusatzPlaner);
    expect(STANDORT_BAENDER.map((b) => [b.bis === Infinity ? null : b.bis, b.zuschlag])).toEqual(V.standortStaffel.map((b) => [b.bis, b.zuschlag]));
    expect([KONTAKT_AB_PLANER, KONTAKT_AB_ZUSCHLAGSSTANDORTE]).toEqual([V.individuellAb.planer ?? null, V.individuellAb.zuschlagspflichtigeStandorte ?? null]);
  });
  it("Angebotspreis der Pakete (PAKETE_ROH.aufpreis) aus der aktuellen Version", () => {
    for (const p of PAKETE_ROH.filter((x) => !x.pflicht)) expect(p.aufpreis, p.id).toBe(V.pakete[p.id]);
  });
  it("Leistungstexte (P-2/P-3, W8-Zuordnung): Arbeitszeit- und Ruhezeitgrundprüfung und AVV ab Basis, Enterprise ein Paket", () => {
    const basis = stufeVon("basis").leistungen;
    expect(basis).toContain("Arbeitszeit- und Ruhezeitgrundprüfung");
    expect(basis.join(" | ")).toMatch(/Auftragsverarbeitungsvertrag/);
    expect(stufeVon("pro").leistungen).not.toContain("Arbeitszeitprüfung");
    const ent = stufeVon("enterprise").leistungen.join(" | ");
    expect(ent).toMatch(/Zwei Branchenpakete nach Wahl/);
    expect(ent).not.toMatch(/Auftragsverarbeitung/);
    expect(branchenpaketeZeile(BRANCHENMODULE, FREI)).toBe("Zwei Branchenpakete nach Wahl inklusive");
    expect(branchenpaketeZeile()).toBe("Zwei Branchenpakete nach Wahl inklusive");
    expect(branchenpaketeZeile(BRANCHENMODULE, {})).toBe("Zwei Branchenpakete nach Wahl inklusive – sobald buchbar");
    expect(branchenpaketeZeile(BRANCHENMODULE, FREI, 1)).toBe("Ein Branchenpaket nach Wahl inklusive");
    expect(branchenpaketeZeile(BRANCHENMODULE, {}, 1)).toBe("Ein Branchenpaket nach Wahl inklusive – sobald buchbar");
    expect(stufenFuer(ALTE_PREISVERSION).find((s) => s.id === "enterprise").leistungen.join(" | ")).toMatch(/Zwei Branchenpakete nach Wahl/);
    /* ein gespeicherter Alttext folgt der Anzeige */
    expect(leistungenAnzeige(["Zwei Branchenpakete enthalten"])).toEqual(["Zwei Branchenpakete nach Wahl inklusive"]);
    expect(leistungenAnzeige(["Zwei Branchenpakete enthalten"], BRANCHENMODULE, {})).toEqual(["Zwei Branchenpakete nach Wahl inklusive – sobald buchbar"]);
    expect(leistungenAnzeige(["Zwei Branchenpakete enthalten"], BRANCHENMODULE, FREI, 1)).toEqual(["Ein Branchenpaket nach Wahl inklusive"]);
  });
});

describe("Paketkosten aus der Preisquelle", () => {
  it("Klinik enthält Pflege ohne Doppelberechnung; Enterprise rechnet ein Paket an (das teuerste)", () => {
    const k = paketkosten(["pflege", "klinik", "industrie"], 1, BRANCHENMODULE, FREI, false, undefined, PREISVERSION_1219);
    expect(k.frei.map((p) => p.id)).toEqual(["klinik"]);
    expect(k.zahlend.map((p) => [p.id, p.aufpreis])).toEqual([["industrie", 59]]);
    expect(k.enthalten.map((p) => p.id)).toEqual(["pflege"]);
    expect(k.summe).toBe(59);
  });
  it("Klinik nicht berechnet (ohne Grund): Pflege ist nicht „enthalten“ (W14 L-1)", () => {
    const k = paketkosten(["pflege", "klinik"], 0, BRANCHENMODULE, FREI, false, (id) => id === "pflege");
    expect(k.enthalten).toEqual([]);
    expect(k.zahlend.map((p) => p.id)).toEqual(["pflege"]);
  });
  it("Altversion: Preise und kein Enthalten", () => {
    const k = paketkosten(["pflege", "klinik"], 0, BRANCHENMODULE, FREI, false, undefined, ALTE_PREISVERSION);
    expect(k.enthalten).toEqual([]);
    expect(k.summe).toBe(ALT.pakete.pflege + ALT.pakete.klinik);
  });
  it("ohne Freigabe ({}) und im Pilot: nichts berechnet; mit echter Freigabe Z5: 129 €", () => {
    expect(paketkosten(["klinik"], 0, BRANCHENMODULE, {}).summe).toBe(0);
    expect(paketkosten(["klinik"], 0, BRANCHENMODULE, FREI, true).summe).toBe(0);
    expect(paketkosten(["klinik"], 0).summe).toBe(V.pakete.klinik);
  });
  it("Rechner: individuelles Angebot ab 16 Planern, 5 Standorten bzw. 501 aktiven MA (2026-12-19)", () => {
    const e = stufenFuer(PREISVERSION_1219).find((s) => s.id === "enterprise");
    expect(preisFuer(e, 15, [10]).kontaktEmpfohlen).toBe(false);
    expect(preisFuer(e, 16, [10])).toMatchObject({ kontaktEmpfohlen: true, gesamt: 379 + 10 * 25 });
    expect(preisFuer(e, 6, [100, 100, 100, 100, 10]).kontaktEmpfohlen).toBe(true);
    expect(preisFuer(e, 6, [100, 100, 100, 100]).kontaktEmpfohlen).toBe(false);
    expect(preisFuer(e, 6, [125, 125, 125, 126]).kontaktEmpfohlen).toBe(true);
  });
});

describe("Monatspreis eines Betriebs (fachlogik.preis): Version des Vertrags im Monat, db.tarife bestimmt nichts", () => {
  it("Bestand ohne Version: Altversion (Live-Preise bleiben); neuer Vertrag: aktuelle", () => {
    const a = betrieb({ tarif: "basis" });
    expect(preis(db(a), a, "2027-01")).toMatchObject({ grund: ALT.tarife[0].grund, preisversion: ALTE_PREISVERSION });
    const n = betrieb({ tarif: "basis", preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [] });
    expect(preis(db(n), n, "2027-01")).toMatchObject({ grund: V.tarife[0].grund, preisversion: AKTUELLE_PREISVERSION });
  });
  it("Wechsel mit Zustimmung im Dezember: Dezember alt, Januar neu (W14 L-4)", () => {
    const w = betrieb({ tarif: "enterprise", preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [Z("2026-12-03")] });
    expect(preis(db(w), w, "2026-12")).toMatchObject({ grund: 279, preisversion: ALTE_PREISVERSION });
    expect(preis(db(w), w, "2026-12").t.paketeFrei).toBe(2);
    expect(preis(db(w), w, "2027-01")).toMatchObject({ grund: 599, preisversion: AKTUELLE_PREISVERSION });
    expect(preis(db(w), w, "2027-01").t.paketeFrei).toBe(2);
  });
  it("Paketpreis und Abrechnungsgrund folgen der Version des Monats", () => {
    const m = betrieb({ pakete: ["pflege"] });
    expect(mandantPaketkosten(m, 0, BRANCHENMODULE, FREI, "2027-01-01").nichtBerechnet[0].aufpreis).toBe(ALT.pakete.pflege);
    const n = { ...m, preisversion: AKTUELLE_PREISVERSION };
    expect(mandantPaketkosten(n, 0, BRANCHENMODULE, FREI, "2027-01-01").nichtBerechnet[0].aufpreis).toBe(V.pakete.pflege);
    /* Zustimmung zum Preis der eigenen Version zählt; zum Preis der anderen nicht */
    const mit = { ...n, paketZustimmungen: [{ paket: "pflege", datum: "2026-12-10", preis: V.pakete.pflege, intervall: "monatlich", von: "Kunde" }] };
    expect(mandantPaketkosten(mit, 0, BRANCHENMODULE, FREI, "2027-01-01").summe).toBe(V.pakete.pflege);
    const falsch = { ...n, paketZustimmungen: [{ paket: "pflege", datum: "2026-12-10", preis: ALT.pakete.pflege, intervall: "monatlich", von: "Kunde" }] };
    expect(mandantPaketkosten(falsch, 0, BRANCHENMODULE, FREI, "2027-01-01").summe).toBe(0);
  });
  it("Zustimmung erfasst den Preis der Vertragsversion ab dem Folgemonat", () => {
    const m = betrieb({ pakete: ["pflege"] });
    expect(zustimmungErfassen(m, "pflege", "2026-12-10", "Kunde", BRANCHENMODULE, FREI).eintrag.preis).toBe(ALT.pakete.pflege);
    expect(zustimmungErfassen({ ...m, preisversion: AKTUELLE_PREISVERSION }, "pflege", "2026-12-10", "Kunde", BRANCHENMODULE, FREI).eintrag.preis)
      .toBe(V.pakete.pflege);
  });
  it("Rechnungsposition: ein enthaltenes Paket erzeugt keine Position", () => {
    const pos = paketPositionen({ pakete: [{ id: "klinik", name: "Klinik", aufpreis: 129 }, { id: "pflege", name: "Pflege", aufpreis: 39 }],
      paketeFrei: [], paketeNichtBerechnet: [], paketeEnthalten: [{ id: "pflege" }], anteil: 1 });
    expect(pos.map((p) => p.paketId)).toEqual(["klinik"]);
  });
  it("Rechnungsausgang (Server) prüft den Paketpreis nach der Vertragsversion im Rechnungsmonat (Quelltext)", () => {
    const q = lies("server/lib/rechnungsausgang.mjs");
    expect(q).toMatch(/preisversion\(preisversionImMonat\(mandant, r\.monat\)\)\.pakete\[p\.paketId\]/);
    expect(q).not.toMatch(/PAKETE_ROH/);
    expect(typeof rechnungenPruefen).toBe("function");
  });
});

describe("Betreiberkonsole: Tarife nur lesbar, Migrationshinweis; Testbetrieb 30 Tage; Website", () => {
  it("betreiber-tarife.jsx: keine Eingabefelder, keine Schreibaktion, Hinweis auf die Preisquelle, db.tarife nur verglichen", () => {
    const q = lies("src/ansichten/betreiber-tarife.jsx");
    expect(q).not.toMatch(/setzeTarifFeld|<Inp\b/);
    expect(q).toMatch(/server\/lib\/preise\.mjs/);
    expect(q).toMatch(/nur lesbar/);
    expect(q).toMatch(/Migrationshinweis/);
    expect(lies("src/app/aktionen/betreiber.js")).not.toMatch(/setzeTarifFeld/);
    expect(lies("src/ansichten/mandantenrechner.jsx")).not.toMatch(/db\.tarife\.map/);
    expect(lies("src/ansichten/mandantanlegen.jsx")).not.toMatch(/db\.tarife/);
  });
  it("Neuanlage: Testbetrieb höchstens 30 Tage (P-6), neuer Vertrag mit aktueller Version", () => {
    expect(lies("src/ansichten/mandantanlegen.jsx")).toMatch(/testTage: 30\b/);
    expect(lies("src/lib/mandant-anlage.js")).toMatch(/Math\.min\(testbetriebRegeln\(\)\.tage, /);
    expect(lies("src/lib/mandant-anlage.js")).toMatch(/preisversion: AKTUELLE_PREISVERSION/);
  });
  it("Website = Backend: die Ableitung trägt die Zahlen der Quelle, Preis erst ab „freigegeben“", () => {
    const w = websitePreise();
    expect(w.tarife.liste.map((t) => [t.id, t.grund])).toEqual(STUFEN.filter((s) => s.id !== "individual").map((s) => [s.id, s.grund]));
    expect(w.individual.grund).toBe(STUFEN.find((s) => s.id === "individual").grund);
    expect(w.zusatzPlaner.preis).toBe(ZUSATZ_PLANER);
    expect(PAKETE_ROH.filter((p) => !p.pflicht).map((p) => [p.id, p.aufpreis])).toEqual(
      PAKETE_ROH.filter((p) => !p.pflicht).map((p) => [p.id, w.pakete.liste.find((x) => x.id === p.id).preis]),
    );
    expect(w.tarife.alsPreis).toBe(false);   // FREIGABE_STAND: „technisch verfügbar“ bis zur Rechtsprüfung (Koordinator 03.12.)
    expect(websitePreise({ ...FREIGABE_STAND, grundtarife: "freigegeben" }).tarife.alsPreis).toBe(true);
  });
});

describe("Kundenverwaltung: Vertragsversion nur lesend (Koordinator 03.12.)", () => {
  const zeige = (aendern) => {
    const b = demobestand();
    aendern(b.mandanten[0]);
    return renderToStaticMarkup(h(BetreiberDetail, { db: b, akt: {}, mandantId: b.mandanten[0].id, zurueck: () => {} }));
  };
  it("Bestand ohne Version: Altversion, ohne vereinbarten Wechsel", () => {
    const x = zeige((m) => { delete m.preisversion; delete m.preisversionZustimmungen; });
    expect(x).toContain(`Preisversion ${ALTE_PREISVERSION}`);
    expect(x).not.toContain("vereinbart");
  });
  it("Wechsel heute zugestimmt: im laufenden Monat die alte, die neue als vereinbart ab dem Folgemonat", () => {
    const heute = new Date().toISOString().slice(0, 10);
    const x = zeige((m) => { m.preisversion = AKTUELLE_PREISVERSION; m.preisversionZustimmungen = [Z(heute)]; });
    expect(x).toContain(`Preisversion ${ALTE_PREISVERSION}`);
    expect(x).toContain(`vereinbart ${AKTUELLE_PREISVERSION}, gilt ab dem Folgemonat`);
  });
  it("neuer Vertrag: aktuelle Version; die Ansicht hat kein Eingabefeld dafür und die Datei keinen Schreibweg", () => {
    const x = zeige((m) => { m.preisversion = AKTUELLE_PREISVERSION; m.preisversionZustimmungen = []; });
    expect(x).toContain(`Preisversion ${AKTUELLE_PREISVERSION}`);
    expect(x).not.toContain("vereinbart");
    expect(lies("src/ansichten/betreiberdetail.jsx")).not.toMatch(/setzeMandantFeld\([^)]*preisversion/);
  });
});

describe("W14 M-2: öffentlicher App-Rechner und Website aus derselben Freigabe-Konstante", () => {
  it("Stufenhinweis = Hinweis der Website-Ableitung; entfällt erst mit alsPreis", () => {
    expect(oeffentlicherPreishinweis()).toBe(websitePreise().tarife.hinweis);
    expect(oeffentlicherPreishinweis()).toMatch(/nicht buchbar/);
    expect(oeffentlicherPreishinweis({ ...FREIGABE_STAND, grundtarife: "freigegeben" })).toBeNull();
    expect(oeffentlicherPreishinweis({ ...FREIGABE_STAND, grundtarife: "geplant" })).toBe(websitePreise({ grundtarife: "geplant" }).tarife.hinweis);
  });
  it("der Rechner zeigt dieselben Beträge wie die Ableitung und den Hinweis im Kasten „Dein Preis“", () => {
    expect(STUFEN.filter((s) => s.id !== "individual").map((s) => s.grund)).toEqual(websitePreise().tarife.liste.map((t) => t.grund));
    const src = lies("src/main.jsx");
    const i = src.indexOf("Dein Preis</div>");
    expect(i).toBeGreaterThan(0);
    expect(src.slice(i, i + 400)).toContain("{oeffentlicherPreishinweis() && <p><strong>{oeffentlicherPreishinweis()}</strong></p>}");
  });
});

describe("W14 M-1/L-3: P-4 serverseitig — ein enthaltenes Paket wird nicht zusätzlich berechnet (rechnungenPruefen)", () => {
  const HEUTE = "2027-02-10";
  const ZUST = (paket, preis) => ({ paket, datum: "2026-12-20", preis, intervall: "monatlich", von: "Kunde (synthetisch)" });
  const neu = (m = {}) => betrieb({ pakete: ["klinik", "pflege"], preisversion: PREISVERSION_1219, preisversionZustimmungen: [],
    paketZustimmungen: [ZUST("klinik", 129), ZUST("pflege", 39)], ...m });
  const POS = { klinik: { text: "Branchenpaket Klinik", menge: "", einzel: "129,00 €", betrag: "129,00 €", paketId: "klinik" },
    pflege: { text: "Branchenpaket Pflege", menge: "", einzel: "39,00 €", betrag: "39,00 €", paketId: "pflege" } };
  const rg = (positionen, netto) => {
    const steuer = Math.round(netto * 19) / 100;
    return { nummer: "202701-SYN1", datum: HEUTE, faellig: "2027-02-24", zeitraum: "Januar 2027", monat: "2027-01",
      mandantId: "m1", mandant: "Haus", positionen, netto, rabattBetrag: 0, rabattText: "", steuersatz: 19,
      steuer, brutto: Math.round((netto + steuer) * 100) / 100 };
  };
  const pruefe = (r, m) => rechnungenPruefen([r], [], { mandanten: [m], heute: HEUTE, jetzt: "2027-02-10T10:00:00.000Z",
    liste: BRANCHENMODULE, freigaben: FREI });
  const code = (e) => ("fehler" in e ? e.fehler.code : "ok");

  it("Klinik@129 + Pflege@39 auf einer Rechnung: abgelehnt (Pflege ist in Klinik enthalten)", () => {
    const e = pruefe(rg([POS.klinik, POS.pflege], 168), neu());
    expect(code(e)).toBe(RECHNUNG_CODE.PAKET);
    expect(e.fehler.feld).toMatch(/positionen\[1\]/);
    expect(e.fehler.grund).toMatch(/enthalten/);
  });
  it("Gegenprobe: Klinik allein angenommen; Pflege allein angenommen, wenn der Betrieb Klinik im Monat nicht hat", () => {
    expect(code(pruefe(rg([POS.klinik], 129), neu()))).toBe("ok");
    /* L1 (W12b): mit zugestimmter Klinik im Monat ist Pflege enthalten — auch ohne Klinik auf derselben Rechnung */
    expect(code(pruefe(rg([POS.pflege], 39), neu()))).toBe(RECHNUNG_CODE.PAKET);
    expect(code(pruefe(rg([POS.pflege], 39), neu({ pakete: ["pflege"], paketZustimmungen: [ZUST("pflege", 39)] })))).toBe("ok");
    expect(code(pruefe(rg([POS.pflege], 39), neu({ paketZustimmungen: [ZUST("pflege", 39)] })))).toBe("ok");
  });
  it("L1: Pflege wird nicht berechnet, wenn Klinik über die Stufe frei enthalten ist (Pakete des Betriebs im Monat)", () => {
    const ent = neu({ tarif: "enterprise", paketZustimmungen: [ZUST("pflege", 39)] });
    const e = pruefe(rg([POS.pflege], 39), ent);
    expect(code(e)).toBe(RECHNUNG_CODE.PAKET);
    expect(e.fehler.grund).toMatch(/enthalten/);
    /* Gegenprobe: ohne Inklusivplatz (Business) und ohne Zustimmung zur Klinik hat der Betrieb Klinik im Monat nicht */
    expect(code(pruefe(rg([POS.pflege], 39), neu({ tarif: "pro", paketZustimmungen: [ZUST("pflege", 39)] })))).toBe("ok");
    /* eine nicht buchbare Klinik zählt nicht als enthaltendes Paket */
    const nurPflege = { ...FREI, klinik: undefined };
    expect(code(rechnungenPruefen([rg([POS.pflege], 39)], [], { mandanten: [ent], heute: HEUTE, jetzt: "2027-02-10T10:00:00.000Z",
      liste: BRANCHENMODULE, freigaben: JSON.parse(JSON.stringify(nurPflege)) }))).toBe("ok");
  });
  it("auch eine in der Stufe enthaltene (frei) Klinik enthält Pflege: Pflege@39 daneben abgelehnt", () => {
    const frei = { ...POS.klinik, einzel: "0,00 €", betrag: "0,00 €", frei: true };
    expect(code(pruefe(rg([frei, POS.pflege], 39), neu()))).toBe(RECHNUNG_CODE.PAKET);
    expect(code(pruefe(rg([frei], 0), neu()))).toBe("ok");
  });
  it("Altversion (ohne paketEnthaelt): Klinik und Pflege einzeln berechnet bleibt zulässig (Live-Preise unverändert)", () => {
    const alt = betrieb({ pakete: ["klinik", "pflege"], paketZustimmungen: [ZUST("klinik", ALT.pakete.klinik), ZUST("pflege", ALT.pakete.pflege)] });
    expect(code(pruefe(rg([POS.klinik, POS.pflege], ALT.pakete.klinik + ALT.pakete.pflege), alt))).toBe("ok");
  });
});

describe("W14 L-2: Zustimmung im Wechselmonat", () => {
  it("Wechsel auf 2026-12-03 am 2026-12-10, Paketzustimmung am selben Tag: Preis 49 (Version ab dem Folgemonat)", () => {
    const m = betrieb({ pakete: ["pflege"], preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [Z("2026-12-10")] });
    const e = zustimmungErfassen(m, "pflege", "2026-12-10", "Kunde", BRANCHENMODULE, FREI);
    expect(e.eintrag.preis).toBe(49);
    const mit = { ...m, paketZustimmungen: [e.eintrag] };
    /* I-2 (fail-safe, gewollt): im Wechselmonat gilt noch die Altversion, ihr Preis ist nicht zugestimmt — nichts berechnet */
    expect(mandantPaketkosten(mit, 0, BRANCHENMODULE, FREI, "2026-12-15").summe).toBe(0);
    expect(mandantPaketkosten(mit, 0, BRANCHENMODULE, FREI, "2027-01-01").summe).toBe(49);
  });
});

describe("W14 M-2: Kennzeichnung am Betrag (App wie Website)", () => {
  it("heute: „Technisch verfügbar – noch nicht buchbar“, Summe „Geplanter Monatsbetrag“, Testbetrieb aus der Quelle", () => {
    const K = preisKennzeichnung();
    for (const k of ["tarife", "zusatzPlaner", "standortStaffel", "testbetrieb", "summe"]) expect(K[k], k).toBe("Technisch verfügbar – noch nicht buchbar");
    expect(K.summeName).toBe("Geplanter Monatsbetrag");
    expect([K.testTage, K.testKosten]).toEqual([30, 0]);
  });
  it("erst „buchbar“ (mit alsPreis) nimmt die Kennzeichnung weg; unbekannte Stufe gilt als „geplant“ (fail-closed)", () => {
    const b = preisKennzeichnung({ ...FREIGABE_STAND, grundtarife: "buchbar" });
    expect([b.tarife, b.summeName]).toEqual(["", "Monatsbetrag"]);
    expect(preisKennzeichnung({ ...FREIGABE_STAND, grundtarife: "freigegeben" }).tarife).toBe("Freigegeben – noch nicht buchbar");
    expect(preisKennzeichnung({ grundtarife: "unsinn" }).tarife).toBe("Geplant – noch nicht buchbar");
    expect(preisKennzeichnung(FREIGABE_STAND, (id) => (id === "pflege" ? 5 : 3)).paket("pflege")).toBe("");
    expect(preisKennzeichnung(FREIGABE_STAND, () => 3).paket("pflege")).toBe("Technisch verfügbar – noch nicht buchbar");
    expect(preisKennzeichnung().paket("gibtsnicht")).toBe("Geplant – noch nicht buchbar");
  });
  it("L2 (fail-closed): ein nicht buchbarer Teil der Summe (Paket) kennzeichnet auch die Summe", () => {
    const B = { ...FREIGABE_STAND, grundtarife: "buchbar" };
    const K = preisKennzeichnung(B, (id) => (id === "pflege" ? 1 : 5));
    expect(K.tarife).toBe("");
    expect(K.summeFuer(["pflege"])).toEqual({ summe: "Geplant – noch nicht buchbar", summeName: "Geplanter Monatsbetrag" });
    expect(K.summeFuer(["klinik", "pflege"]).summe).toBe("Geplant – noch nicht buchbar");
    expect(K.summeFuer(["klinik"])).toEqual({ summe: "", summeName: "Monatsbetrag" });
    expect(K.summeFuer(["gibtsnicht"]).summe).toBe("Geplant – noch nicht buchbar");
    expect(preisKennzeichnung(B, () => 5).summeFuer(["pflege"]).summe).toBe("");
    /* ohne buchbare Grundtarife bleibt die Summe gekennzeichnet, auch mit buchbarem Paket */
    expect(preisKennzeichnung(FREIGABE_STAND, () => 5).summeFuer(["pflege"]).summe).toBe("Technisch verfügbar – noch nicht buchbar");
  });
});

describe("W14 I-1: kein Leseweg mehr über die Tarifkopie", () => {
  it("rechte.mjs gibt der Leitung keinen Tarifeintrag; die Tarifauswahl der Betreiberkonsole kommt aus stufenFuer", () => {
    expect(lies("server/lib/rechte.mjs")).not.toMatch(/eigenerTarif|aus\.tarife\s*=/);
    const m = lies("src/ansichten/betreibermandanten.jsx");
    expect(m).toContain("{stufenFuer(preisversionFuer(s)).map((t) =>");
    expect(m).not.toMatch(/db\.tarife/);
  });
  it("L4: ein Tarif außerhalb der Preisversion bleibt als gekennzeichnete Option sichtbar (kein stiller Sprung)", async () => {
    const { tarifAusserhalb } = await import("../src/stufen.js");
    expect(tarifAusserhalb("pro", AKTUELLE_PREISVERSION)).toBeNull();
    expect(tarifAusserhalb("premium", AKTUELLE_PREISVERSION)).toEqual({ id: "premium", name: "premium (nicht in dieser Preisversion)" });
    expect(tarifAusserhalb(undefined, AKTUELLE_PREISVERSION)).toEqual({ id: "", name: "ohne Tarif (nicht in dieser Preisversion)" });
    const m = lies("src/ansichten/betreibermandanten.jsx");
    expect(m).toContain("{tarifAusserhalb(s.tarif, preisversionFuer(s)) && <option value={tarifAusserhalb(s.tarif, preisversionFuer(s)).id} disabled>");
    expect(m).toContain("<Sel value={s.tarif ?? \"\"}");
  });
});
