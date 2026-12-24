/* ==========================================================================
   W21-I — Preislogik gegen die bestätigten Preise (Preisversion 2026-12-11), Randfälle als Verhaltenstests

   Bestätigt (netto/Monat): BASIS 69, PRO 159, ENTERPRISE 299 (1 Branchenpaket enthalten, teuerstes geeignetes zuerst),
   SICHERHEIT 79, PFLEGE 39, KLINIK 129 (enthält PFLEGE, keine Doppelberechnung), INDUSTRIE 59. BASIS/PRO ohne Branchenpaket
   inklusive. Keine Abrechnung in kostenfreien Pilotzeiträumen, keine rückwirkenden Kosten, Pakete nur bei Buchung und
   Vertragszuordnung. Die Werte stehen hier absichtlich als Zahlen: weicht die Preisquelle ab, schlägt dieser Test an.
   Geprüft wird mit einer künstlichen Betreiberfreigabe NUR in dieser Testdatei (PAKET_FREIGABEN bleibt unverändert leer).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { preisRechnen, preisversion, AKTUELLE_PREISVERSION, PREISVERSIONEN, preisversionImMonat } from "../server/lib/preise.mjs";
import { PAKET_FREIGABEN, paketBuchbar, paketZustand } from "../server/lib/paketstand.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { mandantPaketkosten, paketPositionen, grundEntziehen } from "../src/paketlogik.js";
import { paketkosten } from "../src/stufen.js";

const V = "2026-12-11";
const FREIGABE = Object.freeze(Object.fromEntries(["sicherheit", "pflege", "klinik", "industrie"].map((id) =>
  [id, { stufe: "buchbar", datum: "2026-12-19", von: "Testfreigabe (nur diese Datei)", nachweis: "synthetisch, keine echte Freigabe" }])));
const IDS = ["sicherheit", "pflege", "klinik", "industrie"];
const zust = (paket, preis, datum = "2026-01-05") => ({ paket, datum, preis, intervall: "monatlich", von: "Kundenvertretung" });
/** Betrieb mit Zustimmung zu jedem gebuchten Paket (Abrechnungsgrund) zum Preis der Version. */
const betrieb = (pakete, extra = {}) => ({ id: "b1", tarif: "pro", pakete, preisversion: V, preisversionZustimmungen: [],
  paketZustimmungen: pakete.map((p) => zust(p, preisversion(V).pakete[p])), ...extra });
const summe = (m, frei = 0, stichtag = "2026-12-01") => mandantPaketkosten(m, frei, BRANCHENMODULE, FREIGABE, stichtag);
const rechnen = (tarif, pakete, extra = {}) => preisRechnen(V, { tarif, planer: 1, standortPersonen: [10], pakete, ...extra });

describe("W21-I Preise 2026-12-11 stimmen mit dem Betreiberbeschluss überein", () => {
  it("Grundtarife und Branchenpakete", () => {
    const v = preisversion(V);
    expect(v.tarife.map((t) => [t.id, t.grund, t.paketeInklusive])).toEqual([["basis", 69, 0], ["pro", 159, 0], ["enterprise", 299, 1]]);
    expect(v.pakete).toEqual({ sicherheit: 79, pflege: 39, klinik: 129, industrie: 59 });
    expect(v.paketEnthaelt).toEqual({ klinik: ["pflege"] });
  });
  it("Historische Versionen bleiben unverändert (keine Rückwirkung): 2026-11-24 mit alten Preisen, 2026-12-03 gleich Pakete", () => {
    expect(PREISVERSIONEN["2026-11-24"].tarife.map((t) => t.grund)).toEqual([89, 159, 279]);
    expect(PREISVERSIONEN["2026-11-24"].pakete.pflege).toBe(89);
    expect(PREISVERSIONEN["2026-12-03"].tarife.map((t) => t.grund)).toEqual([69, 159, 299]);
    expect(PREISVERSIONEN["2026-12-03"].rabatte.jahresvorauszahlungProzent).toBe(10);
  });
  it("PAKET_FREIGABEN gibt alle 4 Branchenpakete frei (Zustand 5 seit 2026-12-19); Gegenprobe {} sperrt alle 4", () => {
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual(["ambulante_pflege", "industrie", "klinik", "komplexe_wechselschicht", "logistik", "pflege", "sicherheit", "werk_objektschutz"]);
    expect(Object.isFrozen(PAKET_FREIGABEN)).toBe(true);
    for (const id of ["industrie", "klinik", "pflege", "sicherheit"]) {
      expect(paketBuchbar(id, BRANCHENMODULE, PAKET_FREIGABEN), id).toBe(true);
      expect(paketBuchbar(id, BRANCHENMODULE, {}), `${id} bei {}`).toBe(false);
    }
  });
});

describe("W21-I Pakete im Zustand 5 (künstliche Freigabe nur im Test)", () => {
  it("die vier Pakete sind mit der Testfreigabe buchbar (Zustand 5), ohne sie nicht", () => {
    for (const id of IDS) { expect(paketZustand(id, BRANCHENMODULE, FREIGABE)).toBe(5); expect(paketZustand(id, BRANCHENMODULE, {})).toBeLessThan(5); }
  });
  it("BASIS und PRO enthalten kein Branchenpaket: jedes gebuchte Paket wird voll berechnet", () => {
    for (const t of ["basis", "pro"]) {
      const r = rechnen(t, IDS.filter((x) => x !== "pflege"));
      expect(r.posten.filter((p) => p.art === "paket").map((p) => [p.id, p.betrag]).sort()).toEqual([["industrie", 59], ["klinik", 129], ["sicherheit", 79]]);
    }
  });
  it("ENTERPRISE: genau ein Paket enthalten, das teuerste geeignete zuerst; die übrigen voll", () => {
    const r = (pakete) => rechnen("enterprise", pakete).posten.filter((p) => p.art === "paket").map((p) => [p.id, p.status, p.betrag]).sort();
    expect(r(["industrie", "sicherheit"])).toEqual([["industrie", "berechnet", 59], ["sicherheit", "inklusive", 0]]);
    expect(r(["industrie", "sicherheit", "klinik"])).toEqual([["industrie", "berechnet", 59], ["klinik", "inklusive", 0], ["sicherheit", "berechnet", 79]]);
    expect(r(["pflege", "industrie"])).toEqual([["industrie", "inklusive", 0], ["pflege", "berechnet", 39]]);
    expect(r(["industrie"])).toEqual([["industrie", "inklusive", 0]]);
  });
  it("ENTERPRISE: Klinik belegt den Inklusivplatz, Pflege ist in Klinik enthalten und kostet nichts (kein zweiter Platz verbraucht)", () => {
    const r = rechnen("enterprise", ["klinik", "pflege", "industrie"]).posten.filter((p) => p.art === "paket");
    expect(r.map((p) => [p.id, p.betrag]).sort()).toEqual([["industrie", 59], ["klinik", 0], ["pflege", 0]]);
    expect(r.find((p) => p.id === "pflege").status).toBe("in Klinik enthalten");
  });
  it("KLINIK + PFLEGE: keine Doppelberechnung in PRO (nur 129), Pflege allein 39", () => {
    const betrag = (pakete) => rechnen("pro", pakete).posten.filter((p) => p.art === "paket").reduce((a, p) => a + p.betrag, 0);
    expect(betrag(["klinik", "pflege"])).toBe(129);
    expect(betrag(["klinik"])).toBe(129);
    expect(betrag(["pflege"])).toBe(39);
    expect(betrag(["pflege", "industrie"])).toBe(98);
  });
  it("Gesamtpreise netto: PRO + Industrie = 159 + Planer/Standort der Vorgabe + 59; BASIS ohne Zusatz = 69", () => {
    expect(preisRechnen(V, { tarif: "basis", planer: 1, standortPersonen: [10] }).gesamt).toBe(69);
    expect(preisRechnen(V, { tarif: "pro", planer: 1, standortPersonen: [10], pakete: ["industrie"] }).gesamt).toBe(159 + 59);
    expect(preisRechnen(V, { tarif: "enterprise", planer: 1, standortPersonen: [10], pakete: ["industrie"] }).gesamt).toBe(299);
  });
  it("ohne Abrechnungsgrund (keine Zustimmung/Vertrag) wird ein gebuchtes Paket nicht berechnet und belegt keinen Inklusivplatz", () => {
    const r = rechnen("enterprise", ["klinik", "industrie"], { berechenbar: (id) => id !== "klinik" });
    const p = r.posten.filter((x) => x.art === "paket");
    expect(p.find((x) => x.id === "klinik")).toMatchObject({ status: "nicht berechnet", betrag: 0 });
    expect(p.find((x) => x.id === "industrie")).toMatchObject({ status: "inklusive", betrag: 0 });
  });
  it("Klinik ohne Abrechnungsgrund: gebuchte Pflege daneben wird berechnet (nicht in einem nicht berechneten Paket enthalten)", () => {
    const r = rechnen("pro", ["klinik", "pflege"], { berechenbar: (id) => id !== "klinik" });
    expect(r.posten.filter((x) => x.art === "paket").reduce((a, p) => a + p.betrag, 0)).toBe(39);
  });
});

describe("W21-I Abrechnungsgrund, Pilotzeiträume, Monatsgrenzen (mandantPaketkosten)", () => {
  it("Zustimmung vor dem Monatsanfang: berechnet; ohne Zustimmung: nicht berechnet", () => {
    expect(summe(betrieb(["industrie"])).summe).toBe(59);
    expect(summe(betrieb(["industrie"], { paketZustimmungen: [] })).summe).toBe(0);
  });
  it("Zustimmung im selben Monat zählt erst ab dem Folgemonat (keine rückwirkenden Kosten)", () => {
    const m = betrieb(["industrie"], { paketZustimmungen: [zust("industrie", 59, "2026-12-15")] });
    expect(summe(m, 0, "2026-12-01").summe).toBe(0);
    expect(summe(m, 0, "2026-12-31".slice(0, 7) + "-01").summe).toBe(0);
    expect(summe(m, 0, "2027-01-01").summe).toBe(59);
  });
  it("Zustimmung genau am Monatsersten zählt noch nicht für diesen Monat (nur Datum VOR dem Stichtag)", () => {
    const m = betrieb(["industrie"], { paketZustimmungen: [zust("industrie", 59, "2026-12-01")] });
    expect(summe(m, 0, "2026-12-01").summe).toBe(0);
    expect(summe(m, 0, "2027-01-01").summe).toBe(59);
  });
  it("Zustimmung zu einem falschen Preis (nicht der der Vertragsversion) begründet nichts", () => {
    expect(summe(betrieb(["industrie"], { paketZustimmungen: [zust("industrie", 49)] })).summe).toBe(0);
  });
  it("Zustimmung gilt je Paket: Zustimmung zu Industrie berechnet Sicherheit nicht", () => {
    const m = betrieb(["industrie", "sicherheit"], { paketZustimmungen: [zust("industrie", 59)] });
    expect(summe(m).summe).toBe(59);
  });
  it("Pilotzeitraum: im Monat eines laufenden Pilots keine Paketkosten, nach Ende des Pilots wieder (keine Rückwirkung)", () => {
    const pilot = { seit: "2026-11-10", grund: "Pilot", von: "Betreiber" };
    const laufend = betrieb(["industrie"], { preisgestaltung: { pilot } });
    expect(summe(laufend, 0, "2026-12-01").summe).toBe(0);
    expect(summe(laufend, 0, "2026-11-01").summe).toBe(0);
    const beendet = betrieb(["industrie"], { preisgestaltung: { pilotHistorie: [{ ...pilot, bis: "2026-12-10" }] } });
    expect(summe(beendet, 0, "2026-12-01").summe).toBe(0);   // der Pilot berührt den Monat
    expect(summe(beendet, 0, "2027-01-01").summe).toBe(59);
    expect(summe(beendet, 0, "2026-10-01").summe).toBe(59);  // vor Pilotbeginn: der Monat liegt vor dem Pilot
  });
  it("Pilot ab dem 1. eines Monats: der Vormonat bleibt unberührt, am Monatsletzten endender Pilot sperrt nur diesen Monat", () => {
    const m = betrieb(["industrie"], { preisgestaltung: { pilotHistorie: [{ seit: "2026-12-01", bis: "2026-12-31", grund: "Pilot", von: "Betreiber" }] } });
    expect(summe(m, 0, "2026-11-01").summe).toBe(59);
    expect(summe(m, 0, "2026-12-01").summe).toBe(0);
    expect(summe(m, 0, "2027-01-01").summe).toBe(59);
  });
  it("mehrere Pakete im Pilot: gar keine Paketposition, auch kein Inklusivplatz verbraucht", () => {
    const m = betrieb(["klinik", "industrie"], { preisgestaltung: { pilot: { seit: "2026-12-01", grund: "Pilot", von: "Betreiber" } } });
    const k = summe(m, 1, "2026-12-01");
    expect(k.zahlend).toEqual([]);
    expect(k.summe).toBe(0);
  });
  it("Tarifwechselmonat: die Preisversion des Vertrags gilt je Monat (Wechsel wirkt ab dem Folgemonat)", () => {
    const m = betrieb(["pflege"], { preisversion: V, preisversionZustimmungen: [{ von: "Kunde", datum: "2026-12-10", von_version: "2026-11-24", zu_version: V }],
      paketZustimmungen: [zust("pflege", 89, "2026-01-05")] });
    expect(preisversionImMonat(m, "2026-12")).toBe("2026-11-24");
    expect(preisversionImMonat(m, "2027-01")).toBe(V);
    expect(summe(m, 0, "2026-12-01").summe).toBe(89);   // alte Fassung, alter Preis, Zustimmung dazu passt
    expect(summe(m, 0, "2027-01-01").summe).toBe(0);    // neue Fassung 39 €: die Zustimmung zu 89 € trägt den neuen Preis nicht
  });
});

describe("W21-I Kündigung eines Pakets", () => {
  it("Abbuchen entzieht den Abrechnungsgrund: Zubuchen ohne neue Zustimmung kostet nichts; die anderen Pakete bleiben", () => {
    const m = betrieb(["industrie", "sicherheit"]);
    expect(summe(m).summe).toBe(138);
    const ohne = { ...m, pakete: ["sicherheit"], ...grundEntziehen(m, "industrie") };
    expect(summe(ohne).summe).toBe(79);
    const wieder = { ...ohne, pakete: ["sicherheit", "industrie"] };
    expect(summe(wieder).summe).toBe(79);
    expect(wieder.paketZustimmungen.some((z) => z.paket === "industrie")).toBe(false);
  });
});

describe("W21-I Paketpositionen der Rechnung", () => {
  const pos = (m, frei = 0) => {
    const k = mandantPaketkosten(m, frei, BRANCHENMODULE, FREIGABE, "2026-12-01");
    return paketPositionen({ pakete: k.gewaehlt, paketeFrei: k.frei, paketeNichtBerechnet: k.nichtBerechnet, paketeEnthalten: k.enthalten, anteil: 1 });
  };
  it("Klinik + Pflege: nur die Klinik-Position, Pflege ohne eigene Position", () => {
    const p = pos(betrieb(["klinik", "pflege"]));
    expect(p.map((x) => x.paketId)).toEqual(["klinik"]);
  });
  it("Enterprise: das enthaltene Paket steht als frei mit 0, das andere mit seinem Preis; nicht berechnete fehlen", () => {
    const p = pos(betrieb(["klinik", "industrie", "sicherheit"], { paketZustimmungen: [zust("klinik", 129), zust("industrie", 59)] }), 1);
    expect(p.map((x) => [x.paketId, !!x.frei])).toEqual([["klinik", true], ["industrie", false]]);
  });
  it("paketkosten (Anzeige) und preisRechnen (Rechnung) liefern dieselbe Summe", () => {
    for (const ids of [["klinik", "pflege"], ["pflege", "industrie"], ["klinik", "industrie", "sicherheit"]]) {
      const a = paketkosten(ids, 1, BRANCHENMODULE, FREIGABE, false, undefined, V).summe;
      const b = rechnen("enterprise", ids).posten.filter((p) => p.art === "paket").reduce((s, p) => s + p.betrag, 0);
      expect(a, ids.join("+")).toBe(b);
    }
  });
});

describe("W21-I Anzeigen und Quellen nennen keine abweichenden Paketpreise", () => {
  it("Website- und Rechnerquellen im Repo (nicht deploy/.github) kennen die bestätigten Beträge, nie einen Pflegepreis 89 €", () => {
    for (const d of ["server/lib/paketliste.mjs", "src/stufen.js"]) {
      const q = readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
      expect(q, d).not.toMatch(/pflege[^\n]{0,40}\b89\b/i);
    }
  });
});
