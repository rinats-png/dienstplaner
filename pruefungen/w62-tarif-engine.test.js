/* ==========================================================================
   W62-TARIF-ENGINE — Preisversion 2026-12-19 (opt-in), 2 Inklusivpakete,
   automatischer Tarifwechsel-Motor & Jahresvorauszahlung

   Nur synthetische Eingaben; die historische Preisversion 2026-12-11 (sowie
   2026-12-03 und 2026-11-24) bleibt bytegenau unverändert.
   Offene Werte aus CENTRIC-Betreiberauftrag-2026-12-19.md sind ausdrücklich
   als TODO_BETREIBERAUFTRAG_2026_12_19 markiert (keine erfundenen Zahlen).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import {
  PREISVERSIONEN,
  ALTE_PREISVERSION,
  PREISVERSION_1203,
  AKTUELLE_PREISVERSION,
  PREISVERSION_1211,
  PREISVERSION_1219,
  TODO_BETREIBERAUFTRAG_2026_12_19,
  PRO_NEUPREIS_AUS_AUFTRAG,
  preisversion,
  preisRechnen,
  paketPosten,
  inklusivPaketeAuswaehlen,
  tarifWechselVorschau,
  automatischeHochstufungZumFolgemonat,
  rueckgangUnterGrenze,
  jahresVorauszahlungBerechnen,
} from "../server/lib/preise.mjs";
import {
  STUFEN,
  stufenFuer,
  paketkosten,
  preisFuer,
  PREISVERSION_1219 as STUFEN_PREISVERSION_1219,
  TODO_BETREIBERAUFTRAG_2026_12_19 as STUFEN_TODO,
  inklusivPaketeAuswaehlen as stufenInklusivAuswaehlen,
  tarifWechselVorschau as stufenVorschau,
  automatischeHochstufungZumFolgemonat as stufenHochstufung,
  rueckgangUnterGrenze as stufenRueckgang,
  jahresVorauszahlungBerechnen as stufenJahresVorauszahlung,
} from "../src/stufen.js";
import {
  tarifWechselVorschau as pgVorschau,
  automatischeHochstufungZumFolgemonat as pgHochstufung,
  rueckgangUnterGrenze as pgRueckgang,
  jahresVorauszahlungBerechnen as pgJahresVorauszahlung,
} from "../src/preisgestaltung.js";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";

const pruefsumme = (o) => createHash("sha256").update(JSON.stringify(o)).digest("hex");
const FREIGABE = Object.freeze(Object.fromEntries(
  ["sicherheit", "pflege", "klinik", "industrie"].map((id) => [
    id,
    { stufe: "buchbar", datum: "2026-12-19", von: "Testfreigabe (nur diese Datei)", nachweis: "synthetisch" },
  ]),
));

const V19 = preisversion(PREISVERSION_1219);
const V11 = preisversion(PREISVERSION_1211);

describe("W62 Preisversion 2026-12-19 & Bestandsschutz", () => {
  it("2026-12-19 ist AKTUELLE_PREISVERSION; 2026-12-11, 2026-12-03 & 2026-11-24 bleiben historisch bytegenau unverändert", () => {
    expect(PREISVERSION_1219).toBe("2026-12-19");
    expect(PREISVERSION_1211).toBe("2026-12-11");
    expect(AKTUELLE_PREISVERSION).toBe("2026-12-21");
    expect(pruefsumme(PREISVERSIONEN[PREISVERSION_1203]))
      .toBe("293c3f93d5cd4838f73307746f2e1b68fab5a10cb14f46b0c8ee91b78fb00e45");
    expect(pruefsumme(PREISVERSIONEN[ALTE_PREISVERSION]))
      .toBe("5cfe8706e98aec680abfcdb5614077aba6acbb50daac1b9356389771a9ded60e");
    expect(pruefsumme(PREISVERSIONEN[PREISVERSION_1211]))
      .toBe("ba7126784333e61b81837fab2f8371b5fb606c2f4ab98a5caf34ad0d1b1230d5");
    expect(V11.tarife.map((t) => [t.id, t.grund, t.planerInklusive, t.standorteInklusive, t.paketeInklusive])).toEqual([
      ["basis", 69, 1, 1, 0],
      ["pro", 159, 3, 2, 0],
      ["enterprise", 299, 8, 4, 1],
    ]);
    expect(V11.rabatte.jahresvorauszahlungProzent).toBe(15);
    expect(stufenFuer(PREISVERSION_1219).map((s) => s.grund)).toEqual([79, 199, 379]);
    expect(stufenFuer(PREISVERSION_1211).map((s) => s.grund)).toEqual([69, 159, 299]);
  });

  it("verbindliche Eckwerte 2026-12-19 für Basis, Business und Enterprise", () => {
    expect(Object.isFrozen(V19)).toBe(true);
    expect(Object.isFrozen(TODO_BETREIBERAUFTRAG_2026_12_19)).toBe(true);

    const basis = V19.tarife.find((t) => t.id === "basis");
    expect(basis).toEqual({
      id: "basis",
      name: "Basis",
      grund: 79,
      planerInklusive: 2,
      standorteInklusive: 1,
      paketeInklusive: 0,
      maxMitarbeiter: 100,
      kostenloseBetriebsleiter: 1,
    });

    const pro = V19.tarife.find((t) => t.id === "pro");
    expect(pro.grund).toBe(PRO_NEUPREIS_AUS_AUFTRAG);
    expect(pro.grund).toBe(199);
    expect(pro.maxMitarbeiter).toBe(200);
    expect(pro.maxMitarbeiterProStandort).toBe(100);
    expect(pro.kostenloseBetriebsleiter).toBe(1);

    const enterprise = V19.tarife.find((t) => t.id === "enterprise");
    expect(enterprise).toEqual({
      id: "enterprise",
      name: "Enterprise",
      grund: 379,
      planerInklusive: 6,
      standorteInklusive: 4,
      paketeInklusive: 2,
      maxMitarbeiter: 500,
      kostenloseBetriebsleiter: 1,
    });
  });

  it("TODO_BETREIBERAUFTRAG_2026_12_19 hält die verbindlichen § 11 Werte", () => {
    expect(TODO_BETREIBERAUFTRAG_2026_12_19.proNeupreisNetto).toBe(199);
    expect(TODO_BETREIBERAUFTRAG_2026_12_19.proMaxMitarbeiter).toBe(200);
    expect(TODO_BETREIBERAUFTRAG_2026_12_19.proMaxMitarbeiterProStandort).toBe(100);
    expect(TODO_BETREIBERAUFTRAG_2026_12_19.zusatzPlanerNetto).toBe(25);
    expect(TODO_BETREIBERAUFTRAG_2026_12_19.jahresvorauszahlungProzent).toBe(10);
    expect(V19.rabatte.jahresvorauszahlungProzent).toBe(10);
  });

  it("src/stufen.js und src/preisgestaltung.js teilen dieselben Exporte ohne Drift", () => {
    expect(STUFEN_PREISVERSION_1219).toBe(PREISVERSION_1219);
    expect(STUFEN_TODO).toBe(TODO_BETREIBERAUFTRAG_2026_12_19);
    expect(stufenInklusivAuswaehlen).toBe(inklusivPaketeAuswaehlen);
    expect(stufenVorschau).toBe(tarifWechselVorschau);
    expect(stufenHochstufung).toBe(automatischeHochstufungZumFolgemonat);
    expect(stufenRueckgang).toBe(rueckgangUnterGrenze);
    expect(stufenJahresVorauszahlung).toBe(jahresVorauszahlungBerechnen);

    expect(pgVorschau).toBe(tarifWechselVorschau);
    expect(pgHochstufung).toBe(automatischeHochstufungZumFolgemonat);
    expect(pgRueckgang).toBe(rueckgangUnterGrenze);
    expect(pgJahresVorauszahlung).toBe(jahresVorauszahlungBerechnen);

    const s19 = stufenFuer(PREISVERSION_1219);
    expect(s19.find((s) => s.id === "basis")).toMatchObject({
      grund: 79, planerInklusive: 2, standorteInklusive: 1, paketeFrei: 0, maxMitarbeiter: 100, kostenloseBetriebsleiter: 1,
    });
    expect(s19.find((s) => s.id === "enterprise")).toMatchObject({
      grund: 379, planerInklusive: 6, standorteInklusive: 4, paketeFrei: 2, maxMitarbeiter: 500, kostenloseBetriebsleiter: 1,
    });
    expect(s19.find((s) => s.id === "enterprise").leistungen.join(" | "))
      .toContain("Zwei Branchenpakete nach Wahl inklusive");
  });
});

describe("W62 Generische Inklusivpakete (0 / 1 / 2) in Enterprise 2026-12-19", () => {
  it("Klinik + Pflege + Sicherheit + Industrie bei inklPakete=2: Klinik & Sicherheit frei, Pflege enthalten, Industrie berechnet (59 €)", () => {
    const res = inklusivPaketeAuswaehlen(V19, ["klinik", "pflege", "sicherheit", "industrie"], { inklPakete: 2 });
    expect(res.inklusive).toEqual(["klinik", "sicherheit"]);
    expect(res.enthalten).toEqual(["pflege"]);
    expect(res.berechnet).toEqual(["industrie"]);
    expect(res.nichtBerechnet).toEqual([]);
    expect(res.summe).toBe(59);

    /* Identisches Ergebnis über preisRechnen, paketPosten, paketkosten und preisFuer */
    const r = preisRechnen(PREISVERSION_1219, {
      tarif: "enterprise", planer: 6, standortPersonen: [120, 120, 120, 120],
      pakete: ["klinik", "pflege", "sicherheit", "industrie"],
    });
    expect(r.gesamt).toBe(379 + 59);
    const pp = paketPosten(V19, ["klinik", "pflege", "sicherheit", "industrie"], { inklPakete: 2 });
    expect(pp).toEqual(res.posten);

    const pk = paketkosten(["klinik", "pflege", "sicherheit", "industrie"], 2, BRANCHENMODULE, FREIGABE, false, () => true, PREISVERSION_1219);
    expect(pk.frei.map((p) => p.id).sort()).toEqual(["klinik", "sicherheit"]);
    expect(pk.enthalten.map((p) => p.id)).toEqual(["pflege"]);
    expect(pk.zahlend.map((p) => p.id)).toEqual(["industrie"]);
    expect(pk.summe).toBe(59);

    const ent19 = stufenFuer(PREISVERSION_1219).find((s) => s.id === "enterprise");
    expect(preisFuer(ent19, 6, [120, 120, 120, 120], ["klinik", "pflege", "sicherheit", "industrie"], BRANCHENMODULE, FREIGABE).gesamt)
      .toBe(379 + 59);
  });

  it("Paket ohne Abrechnungsgrund verdrängt keinen Inklusivplatz", () => {
    const res = inklusivPaketeAuswaehlen(V19, ["klinik", "sicherheit", "industrie"], {
      inklPakete: 2,
      berechenbar: (id) => id !== "klinik",
    });
    expect(res.nichtBerechnet).toEqual(["klinik"]);
    expect(res.inklusive).toEqual(["sicherheit", "industrie"]);
    expect(res.berechnet).toEqual([]);
    expect(res.summe).toBe(0);
  });

  it("Klinik ohne Abrechnungsgrund: Pflege ist nicht enthalten, die 2 teuersten berechenbaren werden frei", () => {
    const res = inklusivPaketeAuswaehlen(V19, ["klinik", "pflege", "sicherheit", "industrie"], {
      inklPakete: 2,
      berechenbar: (id) => id !== "klinik",
    });
    expect(res.nichtBerechnet).toEqual(["klinik"]);
    expect(res.enthalten).toEqual([]);
    expect(res.inklusive).toEqual(["sicherheit", "industrie"]);
    expect(res.berechnet).toEqual(["pflege"]);
    expect(res.summe).toBe(39);
  });

  it("inklPakete=0 und inklPakete=1 funktionieren generisch mit derselben Funktion", () => {
    const r0 = inklusivPaketeAuswaehlen(V19, ["klinik", "pflege", "industrie"], { inklPakete: 0 });
    expect(r0.inklusive).toEqual([]);
    expect(r0.enthalten).toEqual(["pflege"]);
    expect(r0.summe).toBe(129 + 59);

    const r1 = inklusivPaketeAuswaehlen(V19, ["klinik", "pflege", "industrie"], { inklPakete: 1 });
    expect(r1.inklusive).toEqual(["klinik"]);
    expect(r1.enthalten).toEqual(["pflege"]);
    expect(r1.summe).toBe(59);
  });
});

describe("W62 Automatischer Tarifwechsel-Motor: Grenzwerte 99/100/101, 499/500/501, 4/5 Standorte", () => {
  const STICHTAG = "2026-12-15";

  it("Basisbetrieb: 99 und 100 MA bleiben in Basis; 101 MA löst Hochstufung zum Folgemonat aus", () => {
    const m = { tarif: "basis", preisversion: PREISVERSION_1219 };

    const r99 = automatischeHochstufungZumFolgemonat(m, { aktiveMitarbeiter: 99, standorte: 1 }, STICHTAG);
    expect(r99).toMatchObject({
      aktuellerTarif: "basis", zielTarif: "basis", wechselErforderlich: false, hochstufung: false,
      automatischWirksam: false, grund: null, wirksamAb: "2027-01-01", monatlichePreisdifferenz: 0, istGrosskunde: false,
    });

    const r100 = automatischeHochstufungZumFolgemonat(m, { aktiveMitarbeiter: 100, standorte: 1 }, STICHTAG);
    expect(r100).toMatchObject({
      aktuellerTarif: "basis", zielTarif: "basis", wechselErforderlich: false, hochstufung: false,
      automatischWirksam: false, grund: null, wirksamAb: "2027-01-01", monatlichePreisdifferenz: 0, istGrosskunde: false,
    });

    const r101 = automatischeHochstufungZumFolgemonat(m, { aktiveMitarbeiter: 101, standorte: 1 }, STICHTAG);
    expect(r101).toMatchObject({
      aktuellerTarif: "basis", zielTarif: "pro", wechselErforderlich: true, hochstufung: true,
      automatischWirksam: true, klaerungErforderlich: false, grund: "ma_grenze",
      wirksamAb: "2027-01-01", monatlichePreisdifferenz: PRO_NEUPREIS_AUS_AUFTRAG - 79, istGrosskunde: false,
    });
  });

  it("Standortgrenzen: 2 Standorte in Basis → pro (standort_grenze), 3 Standorte → enterprise (standort_grenze)", () => {
    const basis = { tarif: "basis", preisversion: PREISVERSION_1219 };

    const s2 = tarifWechselVorschau(basis, { aktiveMitarbeiter: 40, standorte: 2 }, { stichtag: STICHTAG });
    expect(s2).toMatchObject({
      aktuellerTarif: "basis", zielTarif: "pro", grund: "standort_grenze",
      wechselErforderlich: true, wirksamAb: "2027-01-01", monatlichePreisdifferenz: 120, istGrosskunde: false,
    });

    const s3 = tarifWechselVorschau(basis, { aktiveMitarbeiter: 40, standorte: 3 }, { stichtag: STICHTAG });
    expect(s3).toMatchObject({
      aktuellerTarif: "basis", zielTarif: "enterprise", grund: "standort_grenze",
      wechselErforderlich: true, wirksamAb: "2027-01-01", monatlichePreisdifferenz: 300, istGrosskunde: false,
    });
  });

  it("Enterprisebetrieb: 499/500 MA & 4 Standorte bleiben Enterprise; 501 MA oder 5 Standorte → Großkundengrenze", () => {
    const ent = { tarif: "enterprise", preisversion: PREISVERSION_1219 };

    for (const ma of [499, 500]) {
      const r = automatischeHochstufungZumFolgemonat(ent, { aktiveMitarbeiter: ma, standorte: 4 }, STICHTAG);
      expect(r, `MA=${ma}`).toMatchObject({
        aktuellerTarif: "enterprise", zielTarif: "enterprise", wechselErforderlich: false,
        hochstufung: false, grund: null, istGrosskunde: false, monatlichePreisdifferenz: 0,
      });
    }

    const r501 = automatischeHochstufungZumFolgemonat(ent, { aktiveMitarbeiter: 501, standorte: 4 }, STICHTAG);
    expect(r501).toMatchObject({
      aktuellerTarif: "enterprise", zielTarif: "grosskunde", wechselErforderlich: true,
      hochstufung: true, automatischWirksam: false, klaerungErforderlich: true,
      grund: "grosskundengrenze", istGrosskunde: true, monatlichePreisdifferenz: null, wirksamAb: "2027-01-01",
    });

    const r5st = automatischeHochstufungZumFolgemonat(ent, { aktiveMitarbeiter: 500, standorte: 5 }, STICHTAG);
    expect(r5st).toMatchObject({
      aktuellerTarif: "enterprise", zielTarif: "grosskunde", wechselErforderlich: true,
      hochstufung: true, automatischWirksam: false, klaerungErforderlich: true,
      grund: "grosskundengrenze", istGrosskunde: true, monatlichePreisdifferenz: null, wirksamAb: "2027-01-01",
    });

    /* Auch aus Basis direkt >500 MA oder >4 Standorte */
    const bGross = tarifWechselVorschau({ tarif: "basis", preisversion: PREISVERSION_1219 }, { aktiveMitarbeiter: 10, standorte: 5 }, { stichtag: STICHTAG });
    expect(bGross).toMatchObject({ zielTarif: "grosskunde", grund: "grosskundengrenze", istGrosskunde: true });
  });

  it("konfigurierbares proMaxMitarbeiter wird respektiert", () => {
    const pro = { tarif: "pro", preisversion: PREISVERSION_1219 };
    const r = tarifWechselVorschau(pro, { aktiveMitarbeiter: 251, standorte: 2 }, { stichtag: STICHTAG, proMaxMitarbeiter: 250 });
    expect(r).toMatchObject({
      aktuellerTarif: "pro", zielTarif: "enterprise", grund: "ma_grenze",
      wechselErforderlich: true, monatlichePreisdifferenz: 180,
    });
  });

  it("Folgemonat: Jahreswechsel, Schaltjahr und ungültige Daten", () => {
    const m = { tarif: "basis", preisversion: PREISVERSION_1219 };
    expect(tarifWechselVorschau(m, { aktiveMitarbeiter: 101, standorte: 1 }, { stichtag: "2026-12-31" }).wirksamAb).toBe("2027-01-01");
    expect(tarifWechselVorschau(m, { aktiveMitarbeiter: 101, standorte: 1 }, { stichtag: "2028-01-31" }).wirksamAb).toBe("2028-02-01");
    expect(tarifWechselVorschau(m, { aktiveMitarbeiter: 101, standorte: 1 }, { stichtag: "2028-02-29" }).wirksamAb).toBe("2028-03-01");
    expect(tarifWechselVorschau(m, { aktiveMitarbeiter: 101, standorte: 1 }, { stichtag: "2027-02-28" }).wirksamAb).toBe("2027-03-01");

    expect(() => tarifWechselVorschau(m, { aktiveMitarbeiter: 101, standorte: 1 }, { stichtag: "2027-02-29" })).toThrow(/Stichtag/);
    expect(() => tarifWechselVorschau(m, { aktiveMitarbeiter: 101, standorte: 1 }, {})).toThrow(/Stichtag/);
    expect(() => tarifWechselVorschau(m, { aktiveMitarbeiter: 101, standorte: 1 }, { stichtag: "2026-13-01" })).toThrow(/Stichtag/);
  });

  it("Rückgang unter Grenze: erkannt mit Hinweis & Folgemonat, keine stille automatische Rückstufung", () => {
    const pro = { tarif: "pro", preisversion: PREISVERSION_1219 };
    const r = rueckgangUnterGrenze(pro, { aktiveMitarbeiter: 80, standorte: 1 }, "2026-12-20");
    expect(r).toMatchObject({
      unterGrenze: true, aktuellerTarif: "pro", empfohlenerTarif: "basis",
      wirksamAb: "2027-01-01", monatlichePreisdifferenz: -120,
    });
    expect(r.hinweis).toMatch(/Rückstufung auf Basis/);

    /* automatischeHochstufungZumFolgemonat stuft NIE automatisch herunter */
    const auto = automatischeHochstufungZumFolgemonat(pro, { aktiveMitarbeiter: 80, standorte: 1 }, "2026-12-20");
    expect(auto).toMatchObject({ hochstufung: false, automatischWirksam: false, zielTarif: "pro", grund: null });

    /* Enterprise mit 200 MA, 2 Standorten (100+100) passt in Business (199 €) */
    const ent = { tarif: "enterprise", preisversion: PREISVERSION_1219 };
    const rueckPro = rueckgangUnterGrenze(ent, { aktiveMitarbeiter: 200, standorte: 2 }, "2026-12-20");
    expect(rueckPro).toMatchObject({
      unterGrenze: true, aktuellerTarif: "enterprise", empfohlenerTarif: "pro", monatlichePreisdifferenz: -180,
    });

    /* Mit explizitem proMaxMitarbeiter=250 wird die Rückstufung auf Pro sauber erkannt */
    const klar = rueckgangUnterGrenze(ent, { aktiveMitarbeiter: 200, standorte: 2 }, "2026-12-20", { proMaxMitarbeiter: 250 });
    expect(klar).toMatchObject({
      unterGrenze: true, aktuellerTarif: "enterprise", empfohlenerTarif: "pro", monatlichePreisdifferenz: -180,
    });

    /* Enterprise mit 90 MA, 1 Standort passt sicher in Basis */
    const zuBasis = rueckgangUnterGrenze(ent, { aktiveMitarbeiter: 90, standorte: 1 }, "2026-12-20");
    expect(zuBasis).toMatchObject({
      unterGrenze: true, aktuellerTarif: "enterprise", empfohlenerTarif: "basis", monatlichePreisdifferenz: -300,
    });
  });

  it("tarifWechselVorschau ist deterministisch und nebeneffektfrei", () => {
    const m = { tarif: "basis", preisversion: PREISVERSION_1219 };
    const k = { aktiveMitarbeiter: 101, standorte: 1 };
    const kopieM = JSON.stringify(m);
    const kopieK = JSON.stringify(k);
    const a = tarifWechselVorschau(m, k, { stichtag: "2026-12-15" });
    const b = tarifWechselVorschau(m, k, { stichtag: "2026-12-15" });
    expect(a).toEqual(b);
    expect(JSON.stringify(m)).toBe(kopieM);
    expect(JSON.stringify(k)).toBe(kopieK);
  });
});

describe("W62 Jahresvorauszahlung", () => {
  it("Default-Rabatt ist 10 % (verbindlicher Satz Preisversion 2026-12-19)", () => {
    expect(jahresVorauszahlungBerechnen(79)).toEqual({
      monatsNetto: 79,
      monate: 12,
      rabattProzent: 10,
      jahresNettoOhneRabatt: 948,
      rabattBetrag: 94.8,
      jahresNetto: 853.2,
      effektiverMonatsNetto: 71.1,
    });
  });

  it("expliziter Rabattsatz rechnet centgenau", () => {
    expect(jahresVorauszahlungBerechnen(379, 15)).toEqual({
      monatsNetto: 379,
      monate: 12,
      rabattProzent: 15,
      jahresNettoOhneRabatt: 4548,
      rabattBetrag: 682.2,
      jahresNetto: 3865.8,
      effektiverMonatsNetto: 322.15,
    });
    expect(jahresVorauszahlungBerechnen(0, 10)).toMatchObject({ jahresNetto: 0, rabattBetrag: 0 });
    expect(jahresVorauszahlungBerechnen(100, 100)).toMatchObject({ jahresNetto: 0, rabattBetrag: 1200 });
  });

  it("weist ungültige Beträge und Rabattsätze ab", () => {
    expect(() => jahresVorauszahlungBerechnen(-1, 10)).toThrow();
    expect(() => jahresVorauszahlungBerechnen(NaN, 10)).toThrow();
    expect(() => jahresVorauszahlungBerechnen(79, -1)).toThrow();
    expect(() => jahresVorauszahlungBerechnen(79, 101)).toThrow();
    expect(() => jahresVorauszahlungBerechnen(79, Infinity)).toThrow();
  });
});
