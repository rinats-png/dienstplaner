/* ==========================================================================
   W20-A — Paketebene: Zustand 4 und 5 technisch bewiesen (mit eingespritzten Freigaben sowie gegen echte PAKET_FREIGABEN)
   und Selbstbuchung: Sperre nur für berechnete Pakete (Zustand 5) statt für jeden Vertrag mit Branchenpaket.

   Zustand 4 (für Kunden freigegeben): nutzbar, aber weder buchbar noch beworben mit Preis noch berechnet.
   Zustand 5 (buchbar und abrechenbar): wählbar, mit Preis, berechnet; Klinik enthält Pflege ohne Doppelberechnung.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { PAKET_FREIGABEN, paketZustand, paketBuchbar, pruefePaketFreigaben, paketZustandText, PREIS_NICHT_FESTGELEGT } from "../server/lib/paketstand.mjs";
import { mitModulstand, PAKETE_ROH } from "../server/lib/paketliste.mjs";
import { paketeAngebot, buchbareAuswahl, paketkosten, preisFuer, branchenpaketeZeile, branchenpaketeHinweis, STUFEN } from "../src/stufen.js";
import { rechnungenPruefen, RECHNUNG_CODE } from "../server/lib/rechnungsausgang.mjs";
import { sonderfall, buchungRechnen, buchungsAngebot, SELBSTBUCHUNG_FREIGEGEBEN, selbstbuchungFreigegeben } from "../server/lib/selbstbuchung.mjs";
import { FREIGEGEBENE_UNTERLAGEN, freigegebeneUnterlagen } from "../server/lib/vertragsannahme.mjs";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import { preisversion, AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";

const ABNAHME = { datum: "2026-12-01", nachweis: "docs/acc45/abnahme-test.md" };
/** Registry-Kopie: alle Module der Pakete sind abgenommen (technisch fertig, Zustand 3), nur im Test. */
const LISTE = BRANCHENMODULE.map((m) => ({ ...m, status: "vorlaeufig", abnahme: ABNAHME, ausnahmeUi: true }));
const frei = (stufe, ...ids) => Object.fromEntries(ids.map((id) => [id, { stufe, datum: "2026-12-15", von: "Betreiber", nachweis: "docs/acc45/freigabe-test.md" }]));
const Z4 = frei("kunden", "klinik", "pflege");
const Z5 = frei("buchbar", "klinik", "pflege");
const PREIS = (id) => preisversion(AKTUELLE_PREISVERSION).pakete[id];

describe("Ausgangslage: echte Freigaben (alle 4 Branchenpakete auf Zustand 5 seit 2026-12-19; harte Gates zu)", () => {
  it("PAKET_FREIGABEN umfasst alle 4 Branchenpakete, harte Gates zu", () => {
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual(["ambulante_pflege", "industrie", "klinik", "komplexe_wechselschicht", "logistik", "pflege", "sicherheit", "werk_objektschutz"]);
    expect(Object.isFrozen(PAKET_FREIGABEN)).toBe(true);
    expect(pruefePaketFreigaben(PAKET_FREIGABEN, BRANCHENMODULE)).toEqual([]);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(selbstbuchungFreigegeben()).toBe(false);
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(freigegebeneUnterlagen()).toBeNull();
    expect(FREIGEGEBENER_STAND).toBeNull();
  });
  it("mit der echten Registry: alle 4 Branchenpakete sind Zustand 5 (Gegenprobe {} = Zustand 3)", () => {
    for (const id of ["industrie", "klinik", "pflege", "sicherheit"]) {
      expect(paketZustand(id), id).toBe(5);
      expect(paketBuchbar(id), id).toBe(true);
      expect(paketZustand(id, BRANCHENMODULE, {}), `${id} bei {}`).toBe(3);
      expect(paketBuchbar(id, BRANCHENMODULE, {}), `${id} buchbar bei {}`).toBe(false);
    }
  });
});

describe("Zustand 4 — für Kunden freigegeben (nicht buchbar, nicht berechnet)", () => {
  it("Zustand, Text und Freigabeprüfung", () => {
    expect(paketZustand("klinik", LISTE, Z4)).toBe(4);
    expect(paketBuchbar("klinik", LISTE, Z4)).toBe(false);
    expect(pruefePaketFreigaben(Z4, LISTE)).toEqual([]);
    expect(paketZustandText(4)).toMatch(/Zustand 4/);
    expect(paketZustandText(4)).toMatch(/Nicht buchbar, wird nicht berechnet/);
  });
  it("Preisanzeige: kein Betrag, „Preis nicht festgelegt“", () => {
    for (const a of paketeAngebot(LISTE, Z4).filter((p) => p.id === "klinik" || p.id === "pflege")) {
      expect(a).toMatchObject({ zustand: 4, buchbar: false, aufpreis: null, preisText: PREIS_NICHT_FESTGELEGT });
    }
  });
  it("Buchbarkeit: nichts wählbar; Preis und Kosten ohne Pakete", () => {
    expect(buchbareAuswahl(["klinik", "pflege"], LISTE, Z4)).toEqual([]);
    const k = paketkosten(["klinik"], 0, LISTE, Z4);
    expect(k.summe).toBe(0);
    expect(k.nichtBerechnet.map((p) => p.id)).toEqual(["klinik"]);
    expect(k.gewaehlt[0]).toMatchObject({ zustand: 4, buchbar: false });      // dieselbe Quelle wie die Berechnung (W20)
    const ohne = preisFuer(STUFEN[0], 1, [5], [], LISTE, Z4).gesamt;
    expect(preisFuer(STUFEN[0], 1, [5], ["klinik"], LISTE, Z4).gesamt).toBe(ohne);
  });
  it("Zeile und Hinweis: weiter „in Vorbereitung“", () => {
    expect(branchenpaketeZeile(LISTE, Z4)).toBe(branchenpaketeZeile(LISTE, {}));
    expect(branchenpaketeHinweis(LISTE, Z4)).toBe(branchenpaketeHinweis(LISTE, {}));
  });
  it("Abrechnung: Paketposition wird abgewiesen", () => {
    expect(codeRech("klinik", { liste: LISTE, freigaben: Z4 })).toBe(RECHNUNG_CODE.PAKET);
  });
});

describe("Zustand 5 — buchbar und abrechenbar", () => {
  it("Zustand, Text", () => {
    expect(paketZustand("klinik", LISTE, Z5)).toBe(5);
    expect(paketBuchbar("klinik", LISTE, Z5)).toBe(true);
    expect(pruefePaketFreigaben(Z5, LISTE)).toEqual([]);
    expect(pruefePaketFreigaben(Z5)).toEqual([]);   // echte Registry: Module abgenommen (Zustand 3), die Freigabe wäre formal gültig
  });
  it("Preisanzeige: Aufpreis aus der Version", () => {
    const k = paketeAngebot(LISTE, Z5).find((p) => p.id === "klinik");
    expect(k).toMatchObject({ zustand: 5, buchbar: true, aufpreis: PAKETE_ROH.find((p) => p.id === "klinik").aufpreis, preisText: expect.stringMatching(/^\+\d+ €$/) });
    expect(PREIS("klinik")).toBeGreaterThan(0);
  });
  it("Buchbarkeit und Beschreibung im selben Stand", () => {
    expect(buchbareAuswahl(["klinik", "pflege", "kern", "gibtsnicht"], LISTE, Z5)).toEqual(["klinik", "pflege"]);
    expect(mitModulstand(PAKETE_ROH.find((p) => p.id === "klinik"), LISTE, Z5)).toMatchObject({ zustand: 5, buchbar: true });
    expect(mitModulstand(PAKETE_ROH.find((p) => p.id === "klinik"))).toMatchObject({ zustand: 5, buchbar: true });
    expect(mitModulstand(PAKETE_ROH.find((p) => p.id === "klinik"), BRANCHENMODULE, {})).toMatchObject({ zustand: 3, buchbar: false });
    expect(branchenpaketeZeile(LISTE, Z5)).not.toBe(branchenpaketeZeile(LISTE, {}));
  });
  it("Berechnung: Klinik zahlt, Pflege daneben ist enthalten und kostet nichts (kein Inklusivplatz belegt)", () => {
    const k = paketkosten(["klinik", "pflege"], 0, LISTE, Z5);
    expect(k.zahlend.map((p) => p.id)).toEqual(["klinik"]);
    expect(k.enthalten.map((p) => p.id)).toEqual(["pflege"]);
    expect(k.summe).toBe(PREIS("klinik"));
    expect(preisFuer(STUFEN[0], 1, [5], ["klinik", "pflege"], LISTE, Z5).gesamt)
      .toBe(preisFuer(STUFEN[0], 1, [5], ["klinik"], LISTE, Z5).gesamt);
  });
  it("Doppelberechnungsschutz: nur Pflege gebucht zahlt Pflege; Klinik darüber macht sie frei; Pilot berechnet nichts", () => {
    expect(paketkosten(["pflege"], 0, LISTE, Z5).summe).toBe(PREIS("pflege"));
    expect(paketkosten(["klinik", "pflege"], 0, LISTE, Z5).summe).toBe(PREIS("klinik"));
    expect(paketkosten(["klinik", "pflege"], 0, LISTE, Z5, true).summe).toBe(0);
    /* Klinik nur Zustand 4, Pflege Zustand 5: Klinik zählt nicht, Pflege wird berechnet */
    expect(paketkosten(["klinik", "pflege"], 0, LISTE, { ...Z4, pflege: Z5.pflege }).summe).toBe(PREIS("pflege"));
  });
  it("Abrechnung: Paketposition nur mit Abrechnungsgrund; Pflege neben Klinik wird nicht zusätzlich berechnet", () => {
    const o = { liste: LISTE, freigaben: Z5 };
    expect(codeRech("klinik", o, { grund: false })).toBe(RECHNUNG_CODE.PAKET);
    expect(codeRech("klinik", o)).toBe("ok");
    expect(codeRech("pflege", o)).toBe("ok");
    /* Betrieb mit Klinik (Grund vorhanden): eine Pflege-Position wird abgewiesen, auch mit eigenem Grund */
    expect(codeRech("pflege", o, { pakete: ["klinik", "pflege"] })).toBe(RECHNUNG_CODE.PAKET);
    expect(codeRech("klinik", o, { pakete: ["klinik", "pflege"] })).toBe("ok");
  });
});

/** Rechnung mit einer Paketposition für `id` im Monat 2027-01 (Zustand-5-Fälle brauchen einen Abrechnungsgrund). */
function codeRech(id, o, { grund = true, pakete } = {}) {
  const gebucht = pakete || [id];
  const zust = grund ? gebucht.map((p) => ({ paket: p, datum: "2026-12-20", preis: PREIS(p), intervall: "monatlich", von: "Kunde" })) : [];
  const betrieb = { id: "m1", name: "Testbetrieb Synth GmbH", status: "aktiv", preisversion: AKTUELLE_PREISVERSION, pakete: gebucht, paketZustimmungen: zust };
  const r = { nummer: "R-5", datum: "2027-02-10", faellig: "2027-02-24", zeitraum: "Januar 2027", monat: "2027-01", mandantId: "m1", mandant: "Testbetrieb Synth GmbH",
    anschrift: "Synthweg 1\n00000 Prüfstadt",
    betreiber: { firma: "Betreiber Synth", anschrift: "Musterweg 1\n00000 Ort", ustId: "DE000000000", iban: "DE00 0000", steuersatz: 19, zahlungsziel: 14 },
    positionen: [{ text: `Branchenpaket ${id}`, menge: "", einzel: `${PREIS(id)},00 €`, betrag: `${PREIS(id)},00 €`, paketId: id }],
    netto: PREIS(id), rabattBetrag: 0, rabattText: "", steuersatz: 19, steuer: Math.round(PREIS(id) * 19) / 100, brutto: PREIS(id) + Math.round(PREIS(id) * 19) / 100, standorte: 1, personen: 12, tarif: "Basis" };
  const e = rechnungenPruefen([r], [], { mandanten: [betrieb], heute: "2027-02-10", jetzt: "2027-02-10T10:00:00.000Z", ...o });
  return "fehler" in e ? e.fehler.code : "ok";
}

describe("Selbstbuchung: Sperre wegen Branchenpaketen nur für berechnete Pakete", () => {
  const HEUTE = "2026-12-12";
  const vertrag = (pakete) => ({ tarif: "basis", preisversion: AKTUELLE_PREISVERSION, personen: [], pakete });
  const k = (extra = {}) => ({ heute: HEUTE, von: "L", tarifwechsel: true, ...extra });

  it("heute (keine Freigabe): Verträge mit Branchenpaketen werden wie bisher nicht gesperrt", () => {
    expect(sonderfall(vertrag(["klinik"]), HEUTE)).toBeNull();
    expect(sonderfall(vertrag(["klinik", "pflege"]), HEUTE, {}, LISTE)).toBeNull();
  });
  it("Zustand 3 und 4 (nicht berechnet): keine Sperre, auch wenn ein anderes Paket freigegeben ist", () => {
    expect(sonderfall(vertrag(["klinik"]), HEUTE, Z4, LISTE)).toBeNull();
    expect(sonderfall(vertrag(["klinik"]), HEUTE, { industrie: Z5.klinik }, LISTE)).toBeNull();   // Freigabe ohne abgenommene Module: Zustand 1–3
  });
  it("Zustand 5 (regulär buchbar): keine pauschale Sperre mehr — monatsRechnung rechnet Pakete mit", () => {
    expect(sonderfall(vertrag(["klinik"]), HEUTE, Z5, LISTE)).toBeNull();
    expect(sonderfall(vertrag(["pflege", "klinik"]), HEUTE, Z5, LISTE)).toBeNull();
    const r = buchungRechnen(vertrag(["klinik"]), { bereich: "tarif", zu: "pro" }, k({ freigaben: Z5, registry: LISTE }));
    expect(r.ok).toBe(true);
  });
  it("Verträge ohne Pakete und mit Zustand-5-Freigabe bleiben selbst buchbar; Zustand ≤ 4 und 5 rechnen normal", () => {
    expect(sonderfall(vertrag([]), HEUTE, Z5, LISTE)).toBeNull();
    const r = buchungRechnen(vertrag(["klinik"]), { bereich: "tarif", zu: "pro" }, k({ freigaben: Z4, registry: LISTE }));
    expect(r.ok).toBe(true);
    expect(buchungsAngebot(vertrag(["klinik"]), k({ freigaben: Z4, registry: LISTE })).optionen.some((o) => o.bereich === "tarif" && o.preisNeu > 0)).toBe(true);
    expect(buchungsAngebot(vertrag(["klinik"]), k({ freigaben: Z5, registry: LISTE })).optionen.filter((o) => o.bereich === "tarif").every((o) => o.preisNeu > 0 && !o.sonderfall)).toBe(true);
  });
  it("unbekannte Paketkennung: immer gesperrt (fail-closed)", () => {
    expect(sonderfall(vertrag(["gibtsnicht"]), HEUTE, Z4, LISTE)).toMatch(/Betreiber/);
    expect(sonderfall(vertrag(["gibtsnicht"]), HEUTE, {}, LISTE)).toMatch(/Betreiber/);
  });
  it("die übrigen Sonderfälle bleiben vorrangig", () => {
    expect(sonderfall({ ...vertrag([]), preisgestaltung: { pilot: { seit: "2026-12-01", von: "B", grund: "Pilot" } } }, HEUTE)).toMatch(/Pilot/);
    expect(sonderfall({ ...vertrag([]), preisgestaltung: { sonderpreis: true } }, HEUTE)).toMatch(/individuell/i);
  });
  it("Gegenprobe: die Gates sperren weiter, unabhängig von der Paketfreigabe", () => {
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(selbstbuchungFreigegeben()).toBe(false);
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(FREIGEGEBENER_STAND).toBeNull();
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual(["ambulante_pflege", "industrie", "klinik", "komplexe_wechselschicht", "logistik", "pflege", "sicherheit", "werk_objektschutz"]);
  });
});
