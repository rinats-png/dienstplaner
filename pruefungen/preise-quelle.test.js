/* ==========================================================================
   Preisquelle (Betreiberentscheidung 03.12.2026, Teil A P-1 … P-7): server/lib/preise.mjs

   Eine versionierte Quelle für Grundtarife, Pakete, Planer, Standortstaffel, Grenze für individuelle Angebote,
   Intelligence-Tarife, Rabatte, Testbetrieb und Einrichtung. Ein Vertrag behält seine Preisversion (keine Rückwirkung).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { paketZustand } from "../server/lib/paketstand.mjs";
import {
  PREISVERSIONEN, AKTUELLE_PREISVERSION, ALTE_PREISVERSION, PREISVERSION_1203, PREISVERSION_1211, PREISVERSION_1219, preisversion, preisversionFuer, preisRechnen,
  standortZuschlagFuer, pilotrabattZulaessig, testbetriebRegeln, preisstufe, PREISSTUFEN, websitePreise, FREIGABE_STAND, versionWechseln, datumGueltig,
  preisversionImMonat, preisfelderAusGespeichert,
} from "../server/lib/preise.mjs";

const V = preisversion(PREISVERSION_1211);
const rechne = (e) => preisRechnen(PREISVERSION_1211, e);
/* Die Rabatte der historischen Version 2026-12-03 (10 % Jahresvorauszahlung) bleiben für Bestandsverträge gültig. */
const rechne1203 = (e) => preisRechnen(PREISVERSION_1203, e);
const posten = (r, art) => r.posten.filter((p) => p.art === art);

describe("P-2, P-4, P-5: Zahlen der aktuellen Preisversion", () => {
  it("Grundtarife: Basis 69 € (1/1/0), Business 159 € (3/2/0), Enterprise 299 € (8/4/1)", () => {
    expect(V.tarife.map((t) => [t.id, t.name, t.grund, t.planerInklusive, t.standorteInklusive, t.paketeInklusive])).toEqual([
      ["basis", "Basis", 69, 1, 1, 0], ["pro", "Business", 159, 3, 2, 0], ["enterprise", "Enterprise", 299, 8, 4, 1]]);
  });
  it("Pakete: Sicherheit 79, Pflege 39, Klinik 129, Industrie 59; Klinik enthält Pflege; Intelligence ist kein Paket", () => {
    expect(V.pakete).toEqual({ sicherheit: 79, pflege: 39, klinik: 129, industrie: 59 });
    expect(V.paketEnthaelt).toEqual({ klinik: ["pflege"] });
    expect(Object.keys(V.pakete)).not.toContain("intelligence");
  });
  it("Planer 25 €, Standortstaffel nach tatsächlicher Größe, individuelles Angebot ab 16 Planern oder 9 zuschlagspflichtigen Zusatzstandorten", () => {
    expect(V.zusatzPlaner).toBe(25);
    expect([0, 14, 15, 40, 41, 80, 81, 150, 151, 900].map((n) => standortZuschlagFuer(V, n))).toEqual([0, 0, 29, 29, 49, 49, 79, 79, 119, 119]);
    expect(V.individuellAb).toEqual({ planer: 16, zuschlagspflichtigeStandorte: 9 });
  });
  it("Intelligence 19/39/89 € mit Credits und hartem API-Budget (nur Preis; Credits baut W6b); Zusatzpaket 500 Credits für 15 € (I-3)", () => {
    expect(V.intelligence.map((t) => [t.id, t.preis, t.credits, t.apiBudget])).toEqual([
      ["intelligence", 19, 1000, 8], ["plus", 39, 2500, 20], ["max", 89, 5000, 35]]);
    expect(V.creditZusatzpaket).toEqual({ credits: 500, preis: 15, apiBudgetErhoehung: 4 });
    expect(preisversion(PREISVERSION_1203).creditZusatzpaket).toEqual({ credits: 500, preis: 15 });
  });
  it("Rabatte, Einrichtung, Testbetrieb (P-6; Version 2026-12-03 unverändert historisch, 2026-12-11 mit 15 %)", () => {
    expect(preisversion(PREISVERSION_1203).rabatte).toEqual({ jahresvorauszahlungProzent: 10, pilot: { prozent: 20, monate: 12, hoechstKunden: 10 }, kumulierbar: false,
      gilt: ["grund", "planer", "standort", "paket"] });
    expect(V.rabatte).toEqual({ jahresvorauszahlungProzent: 15, jahresMonate: 12,
      pilot: { prozent: 20, monate: 12, hoechstKunden: 10, kostenloseTage: 60, monatsgenau: true }, kumulierbar: false,
      gilt: ["grund", "planer", "standort", "paket"], nichtRabattfaehig: ["intelligence", "creditZusatzpaket", "einrichtung", "migration"] });
    expect(V.einrichtung).toEqual({ selbst: 0, persoenlichAb: 199, migration: "nach Angebot" });
    expect(testbetriebRegeln()).toEqual({ tage: 30, zahlungsdaten: false, automatischeVerlaengerung: false, kosten: 0 });
  });
  it("versioniert und eingefroren; die alte Fassung bleibt für bestehende Verträge", () => {
    expect(Object.isFrozen(PREISVERSIONEN)).toBe(true);
    expect(Object.isFrozen(V)).toBe(true);
    expect(Object.isFrozen(V.tarife[0])).toBe(true);
    const alt = preisversion(ALTE_PREISVERSION);
    expect(alt.tarife.map((t) => t.grund)).toEqual([89, 159, 279]);
    expect(alt.tarife[2].paketeInklusive).toBe(2);
    expect(() => preisversion("gibt-es-nicht")).toThrow();
  });
});

describe("P-7: Ein Vertrag behält seine Preisversion (W14 M-2: Serverfelder preisversion, preisversionZustimmungen)", () => {
  const Z = (datum) => ({ von: "Leitung Haus (synthetisch)", datum, von_version: ALTE_PREISVERSION, zu_version: AKTUELLE_PREISVERSION });
  it("Vertrag mit Version: diese; ohne Version (Bestand vor dem 03.12.): die alte; kein Betrieb (Angebot): die aktuelle", () => {
    expect(preisversionFuer({ preisversion: AKTUELLE_PREISVERSION })).toBe(AKTUELLE_PREISVERSION);
    expect(preisversionFuer({ preisversion: ALTE_PREISVERSION })).toBe(ALTE_PREISVERSION);
    expect(preisversionFuer({})).toBe(ALTE_PREISVERSION);
    expect(preisversionFuer(null)).toBe(AKTUELLE_PREISVERSION);
    expect(preisversionFuer({ preisversion: "erfunden" })).toBe(ALTE_PREISVERSION);
    /* nur das Serverfeld zählt, nicht ein gleichnamiger Eintrag in preisgestaltung */
    expect(preisversionFuer({ preisgestaltung: { preisversion: AKTUELLE_PREISVERSION } })).toBe(ALTE_PREISVERSION);
  });
  it("je Monat: ein Wechsel wirkt ab dem Monat nach der Zustimmung — frühere und abgerechnete Monate behalten die alte Version", () => {
    const m = { preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [Z("2026-12-10")] };
    expect(preisversionFuer(m, "2026-11")).toBe(ALTE_PREISVERSION);
    expect(preisversionFuer(m, "2026-12")).toBe(ALTE_PREISVERSION);
    expect(preisversionFuer(m, "2027-01")).toBe(AKTUELLE_PREISVERSION);
    expect(preisversionFuer(m)).toBe(AKTUELLE_PREISVERSION);
    /* neu abgeschlossen (ohne Wechsel): immer die eigene Version */
    expect(preisversionFuer({ preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [] }, "2026-01")).toBe(AKTUELLE_PREISVERSION);
    /* ungültige Einträge in der Liste zählen nicht */
    expect(preisversionFuer({ preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [{ datum: "2026-13-40" }] }, "2026-11")).toBe(AKTUELLE_PREISVERSION);
  });
  it("dieselbe Eingabe rechnet je Version anders — keine Rückwirkung", () => {
    const e = { tarif: "basis", planer: 1, standortPersonen: [10] };
    expect(preisRechnen(ALTE_PREISVERSION, e).gesamt).toBe(89);
    expect(preisRechnen(PREISVERSION_1211, e).gesamt).toBe(69);
    expect(preisRechnen(PREISVERSION_1219, e).gesamt).toBe(79);
    expect(preisRechnen(AKTUELLE_PREISVERSION, e).gesamt).toBe(89);
  });
  it("Versionswechsel nur mit ausdrücklicher Zustimmung, Datum vom Server (echtes Kalenderdatum), Zustimmungen als Liste (L-2)", () => {
    expect(versionWechseln({}, "", "2026-12-03").ok).toBe(false);
    expect(versionWechseln({}, "Leitung", "2026-02-30").ok).toBe(false);
    expect(versionWechseln({}, "Leitung", "03.12.2026").ok).toBe(false);
    const w = versionWechseln({ name: "Haus" }, "  Leitung Haus (synthetisch) ", "2026-12-03");
    expect(w.ok).toBe(true);
    expect(w.felder).toEqual({ preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [Z("2026-12-03")] });
    /* schon aktuell: nichts zu wechseln */
    expect(versionWechseln({ preisversion: AKTUELLE_PREISVERSION }, "Leitung", "2026-12-03").ok).toBe(false);
  });
  it("Kalenderdatum: echt und nicht in der Zukunft", () => {
    expect(datumGueltig("2026-12-03", "2026-12-03")).toBe(true);
    expect(datumGueltig("2026-12-04", "2026-12-03")).toBe(false);
    expect(datumGueltig("2026-02-29", "2026-12-03")).toBe(false);
    expect(datumGueltig("2024-02-29", "2026-12-03")).toBe(true);
  });
});

describe("Rechnung", () => {
  it("Grundtarif, zusätzliche Planer, Standorte im Kontingent frei, darüber nach eigener Größe", () => {
    const r = rechne({ tarif: "pro", planer: 5, standortPersonen: [200, 30, 10, 90] });
    expect(posten(r, "grund")[0].betrag).toBe(159);
    expect(posten(r, "planer")[0]).toMatchObject({ menge: 2, einzel: 25, betrag: 50 });
    expect(posten(r, "standort").map((p) => p.betrag)).toEqual([29, 0]);       // 200 und 90 im Kontingent
    expect(r.gesamt).toBe(159 + 50 + 29);
  });
  it("Enterprise rechnet standardmäßig das teuerste Paket an; auf Wunsch ein anderes gebuchtes", () => {
    const r = rechne({ tarif: "enterprise", planer: 8, standortPersonen: [10], pakete: ["industrie", "sicherheit"] });
    expect(posten(r, "paket").map((p) => [p.id, p.status, p.betrag])).toEqual([["sicherheit", "inklusive", 0], ["industrie", "berechnet", 59]]);
    expect(r.gesamt).toBe(299 + 59);
    const w = rechne({ tarif: "enterprise", planer: 8, standortPersonen: [10], pakete: ["industrie", "sicherheit"], inklusivPaket: "industrie" });
    expect(w.gesamt).toBe(299 + 79);
    const fremd = rechne({ tarif: "enterprise", planer: 8, standortPersonen: [10], pakete: ["industrie"], inklusivPaket: "klinik" });
    expect(fremd.gesamt).toBe(299);                                         // nicht gebucht: Standard (teuerstes gebuchtes)
  });
  it("Klinik enthält Pflege ohne Doppelberechnung", () => {
    const r = rechne({ tarif: "basis", planer: 1, standortPersonen: [10], pakete: ["pflege", "klinik"] });
    expect(posten(r, "paket").map((p) => [p.id, p.status, p.betrag])).toEqual([["klinik", "berechnet", 129], ["pflege", "in Klinik enthalten", 0]]);
    expect(r.gesamt).toBe(69 + 129);
    const e = rechne({ tarif: "enterprise", planer: 1, standortPersonen: [10], pakete: ["pflege", "klinik", "industrie"] });
    expect(e.gesamt).toBe(299 + 59);                                        // Klinik inklusive, Pflege enthalten, Industrie berechnet
  });
  it("W14 L-1: enthalten nur, wenn das enthaltende Paket selbst berechnet wird", () => {
    const r = rechne({ tarif: "basis", planer: 1, standortPersonen: [10], pakete: ["pflege", "klinik"], berechenbar: (id) => id === "pflege" });
    expect(posten(r, "paket").map((p) => [p.id, p.status, p.betrag])).toEqual([["pflege", "berechnet", 39], ["klinik", "nicht berechnet", 0]]);
  });
  it("Pakete ohne Abrechnungsgrund (nicht buchbar, Test, Pilot) werden nie berechnet und belegen keinen Inklusivplatz", () => {
    const r = rechne({ tarif: "enterprise", planer: 1, standortPersonen: [10], pakete: ["klinik", "industrie"], berechenbar: (id) => id === "industrie" });
    expect(posten(r, "paket").map((p) => [p.id, p.status, p.betrag])).toEqual([["industrie", "inklusive", 0], ["klinik", "nicht berechnet", 0]]);
    expect(r.gesamt).toBe(299);
    expect(rechne({ tarif: "basis", planer: 1, standortPersonen: [10], pakete: ["klinik"], testbetrieb: true }).gesamt).toBe(0);
  });
  it("Intelligence-Tarif zubuchbar zu jedem Grundtarif", () => {
    for (const tarif of ["basis", "pro", "enterprise"]) {
      const r = rechne({ tarif, planer: 1, standortPersonen: [10], intelligence: "plus" });
      expect(posten(r, "intelligence")[0]).toMatchObject({ id: "plus", betrag: 39 });
    }
    expect(() => rechne({ tarif: "basis", planer: 1, standortPersonen: [], intelligence: "mega" })).toThrow();
  });
  it("Grenze für individuelle Angebote: Hinweis ab 16 Planern oder 9 zuschlagspflichtigen Zusatzstandorten, Rechnung bleibt korrekt", () => {
    expect(rechne({ tarif: "enterprise", planer: 15, standortPersonen: [10] }).individuellesAngebot).toBe(false);
    const p16 = rechne({ tarif: "enterprise", planer: 16, standortPersonen: [10] });
    expect(p16.individuellesAngebot).toBe(true);
    expect(p16.gesamt).toBe(299 + 8 * 25);
    const st = (n, groesse) => [100, 100, 100, 100, ...Array(n).fill(groesse)];
    expect(rechne({ tarif: "enterprise", planer: 8, standortPersonen: st(8, 20) }).individuellesAngebot).toBe(false);
    expect(rechne({ tarif: "enterprise", planer: 8, standortPersonen: st(9, 20) }).individuellesAngebot).toBe(true);
    expect(rechne({ tarif: "enterprise", planer: 8, standortPersonen: st(9, 20) }).gesamt).toBe(299 + 9 * 29);
    /* Kleine Zusatzstandorte (unter 15) sind nicht zuschlagspflichtig und zählen nicht zur Grenze. */
    expect(rechne({ tarif: "enterprise", planer: 8, standortPersonen: st(12, 5) }).individuellesAngebot).toBe(false);
  });
  it("Rabatte (Version 2026-12-03): 10 % Jahresvorauszahlung, 20 % Pilot (12 Monate, erste 10), nicht kumulierbar — es gilt der höhere", () => {
    const basis = { tarif: "pro", planer: 3, standortPersonen: [10] };
    expect(rechne1203({ ...basis, zahlweise: "jahr" })).toMatchObject({ zwischensumme: 159, rabatt: { art: "jahresvorauszahlung", prozent: 10, betrag: 15.9 }, gesamt: 143.1 });
    const pilot = { seit: "2026-12-01", nummer: 3 };
    expect(rechne1203({ ...basis, pilotrabatt: pilot, stichtag: "2027-11-01" })).toMatchObject({ rabatt: { art: "pilot", prozent: 20 }, gesamt: 127.2 });
    expect(rechne1203({ ...basis, zahlweise: "jahr", pilotrabatt: pilot, stichtag: "2027-11-01" }).rabatt.art).toBe("pilot");
    /* nach 12 Monaten: Pilotrabatt endet (kein lebenslanger Rabatt) */
    expect(rechne1203({ ...basis, pilotrabatt: pilot, stichtag: "2027-12-01" }).rabatt).toBeNull();
    expect(rechne1203({ ...basis, zahlweise: "jahr", pilotrabatt: pilot, stichtag: "2027-12-01" }).rabatt.art).toBe("jahresvorauszahlung");
    /* W14 M-1: ohne Stichtag kein Pilotrabatt (sonst lebenslang) */
    expect(rechne1203({ ...basis, pilotrabatt: pilot }).rabatt).toBeNull();
    expect(rechne1203({ ...basis, pilotrabatt: pilot, stichtag: "2027-13-01" }).rabatt).toBeNull();
    /* nur für die ersten 10 */
    expect(pilotrabattZulaessig(10)).toBe(true);
    expect(pilotrabattZulaessig(11)).toBe(false);
    expect(rechne1203({ ...basis, pilotrabatt: { seit: "2026-12-01", nummer: 11 }, stichtag: "2027-01-01" }).rabatt).toBeNull();
  });
  it("Rabatte (Koordinatorauslegung 03.12., Bestätigung des Betreibers offen) gelten nicht auf Intelligence-Tarife", () => {
    const r = rechne1203({ tarif: "pro", planer: 3, standortPersonen: [10], intelligence: "max", zahlweise: "jahr" });
    expect(r.zwischensumme).toBe(159 + 89);
    expect(r.rabatt).toMatchObject({ art: "jahresvorauszahlung", prozent: 10, basis: 159, betrag: 15.9 });
    expect(r.gesamt).toBe(159 + 89 - 15.9);
    expect(preisversion(PREISVERSION_1203).rabatte.gilt).toEqual(["grund", "planer", "standort", "paket"]);
  });
  it("Eingaben werden geprüft: unbekannter Tarif, unbekanntes Paket", () => {
    expect(() => rechne({ tarif: "gold", planer: 1, standortPersonen: [] })).toThrow();
    expect(() => rechne({ tarif: "basis", planer: 1, standortPersonen: [], pakete: ["rettung"] })).toThrow();
  });
});

describe("P-7: Stufen der Darstellung", () => {
  it("geplant, technisch verfügbar, freigegeben, buchbar — aus dem Paketzustand 1–5", () => {
    expect(PREISSTUFEN).toEqual(["geplant", "technisch verfügbar", "freigegeben", "buchbar"]);
    expect([1, 2, 3, 4, 5].map(preisstufe)).toEqual(["geplant", "geplant", "technisch verfügbar", "freigegeben", "buchbar"]);
  });
});

describe("Ableitung für die Website (W4)", () => {
  it("websitePreise: jeder Block mit Stufe; ohne Freigabe alles „geplant“; JSON-fest (W14 L-3)", () => {
    const w19 = websitePreise(PREISVERSION_1219, {}, () => 3);
    expect(w19.version).toBe(PREISVERSION_1219);
    expect(JSON.parse(JSON.stringify(w19))).toEqual(w19);
    expect(w19.tarife.stufe).toBe("geplant");
    expect(w19.tarife.liste.map((t) => t.grund)).toEqual([79, 199, 379]);
    expect(w19.pakete.liste.map((p) => [p.id, p.preis])).toEqual([["sicherheit", 79], ["pflege", 39], ["klinik", 129], ["industrie", 59]]);
    for (const p of w19.pakete.liste) expect(PREISSTUFEN).toContain(p.stufe);
    expect(w19.intelligence.stufe).toBe("geplant");
    expect(w19.creditZusatzpaket).toEqual({ stufe: "geplant", alsPreis: false, hinweis: expect.stringMatching(/geplant/i), credits: 500, preis: 15 });
    for (const k of ["zusatzPlaner", "standortStaffel", "rabatte", "einrichtung", "testbetrieb", "individuellAb"]) expect(w19[k].stufe, k).toBe("geplant");
    expect(w19.standortStaffel.liste).toEqual([]);

    const w = websitePreise({}, () => 3);
    expect(w.version).toBe(AKTUELLE_PREISVERSION);
    expect(JSON.parse(JSON.stringify(w))).toEqual(w);
    expect(w.tarife.liste.map((t) => t.grund)).toEqual([89, 249, 599, 999]);
    expect(w.individual.grund).toBe(1299);
    expect(w.creditZusatzpaket).toMatchObject({ stufe: "geplant", alsPreis: false, einheiten: 500, credits: 500, preis: 15 });
  });
  it("ohne interne Größen: kein apiBudget, keine Rabattauslegung (gilt), keine Pilotkundenzahl", () => {
    const t = JSON.stringify(websitePreise());
    expect(t).not.toMatch(/apiBudget|"gilt"|hoechstKunden/);
  });
  it("Vorgabe = FREIGABE_STAND: Grundtarife „technisch verfügbar“ bis zur Rechtsprüfung (Stufenhinweis, kein alsPreis), Intelligence/Credits „geplant“, Pakete nach paketZustand (Koordinator 03.12.)", () => {
    expect(FREIGABE_STAND).toEqual({ grundtarife: "technisch verfügbar", intelligence: "geplant", creditZusatzpaket: "geplant" });
    expect(Object.isFrozen(FREIGABE_STAND)).toBe(true);
    const w = websitePreise();
    for (const k of ["tarife", "zusatzPlaner", "standortStaffel", "rabatte", "einrichtung", "testbetrieb", "individuellAb"])
      expect(w[k], k).toMatchObject({ stufe: "technisch verfügbar", alsPreis: false, hinweis: expect.stringMatching(/nicht buchbar/) });
    expect(w.tarife.liste.map((t) => t.grund)).toEqual([89, 249, 599, 999]);
    expect(w.intelligence).toMatchObject({ stufe: "geplant", alsPreis: false });
    expect(w.creditZusatzpaket).toMatchObject({ stufe: "geplant", alsPreis: false });
    for (const p of w.pakete.liste.filter((x) => !x.aliasVon)) expect(p.stufe, p.id).toBe(preisstufe(paketZustand(p.id)));
    expect(w.pakete.liste.find((x) => x.id === "pflegeeinrichtungen").stufe).toBe("buchbar");
    expect(w.pakete.liste.find((x) => x.id === "krankenhaus").stufe).toBe("buchbar");
    expect(w.pakete.liste.find((x) => x.id === "ambulante_pflege").stufe).toBe("technisch verfügbar");
    expect(w.pakete.liste.find((x) => x.id === "gastronomie").stufe).toBe("geplant");
  });
  it("mit Freigabe der Grundtarife (AGB) wird die Stufe übernommen", () => {
    expect(websitePreise({ grundtarife: "freigegeben" }).tarife.stufe).toBe("freigegeben");
  });
  it("Intelligence und Credit-Zusatzpaket: Stufe konfigurierbar wie die übrigen, Vorgabe „geplant“ (W14 Info)", () => {
    const w = websitePreise({ intelligence: "technisch verfügbar", creditZusatzpaket: "freigegeben" });
    expect(w.intelligence.stufe).toBe("technisch verfügbar");
    expect(w.creditZusatzpaket.stufe).toBe("freigegeben");
    expect(websitePreise({ intelligence: "unsinn" }).intelligence.stufe).toBe("geplant");
    expect(websitePreise({ grundtarife: "buchbar" }).intelligence.stufe).toBe("geplant");   // Grundtarif-Freigabe zieht Intelligence nicht mit
  });
  it("Preis als Preis nur ab Stufe „freigegeben“; darunter Stufenhinweis (Koordinator 03.12.)", () => {
    const w = websitePreise({}, (id) => (id === "klinik" ? 4 : 3));
    expect(w.tarife.alsPreis).toBe(false);
    expect(w.tarife.hinweis).toMatch(/geplant/i);
    expect(w.pakete.liste.find((p) => p.id === "klinik")).toMatchObject({ stufe: "freigegeben", alsPreis: true });
    expect(w.pakete.liste.find((p) => p.id === "pflege")).toMatchObject({ stufe: "technisch verfügbar", alsPreis: false });
    expect(websitePreise({ grundtarife: "freigegeben" }).tarife).toMatchObject({ alsPreis: true });
    expect(websitePreise({ grundtarife: "buchbar" }).tarife.hinweis).toBeUndefined();
  });
});

describe("W14 L-4: Abrechnung und Preisanzeige brauchen den Monat", () => {
  const Z = { von: "Leitung (synthetisch)", datum: "2026-12-15", von_version: ALTE_PREISVERSION, zu_version: AKTUELLE_PREISVERSION };
  const m = { preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [Z] };
  it("ohne gültigen Monat: Fehler", () => {
    for (const x of [undefined, null, "", "2026-12-01", "2026-13", 202612]) expect(() => preisversionImMonat(m, x), String(x)).toThrow();
  });
  it("im Wechselmonat gilt noch die alte Version, ab dem Folgemonat die neue", () => {
    expect(preisversionImMonat(m, "2026-12")).toBe(ALTE_PREISVERSION);
    expect(preisversionImMonat(m, "2027-01")).toBe(AKTUELLE_PREISVERSION);
    expect(preisversionImMonat({}, "2027-01")).toBe(ALTE_PREISVERSION);
    expect(preisversionImMonat(null, "2027-01")).toBe(AKTUELLE_PREISVERSION);
  });
});

describe("preisfelderAusGespeichert (Schutzzeile in rechte.mjs, eingeschränktes Schreiben)", () => {
  it("nimmt beide Felder aus dem gespeicherten Stand, entfernt mitgeschickte ohne gespeicherten Wert", () => {
    const alt = { preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [] };
    expect(preisfelderAusGespeichert(alt, { name: "x", preisversion: ALTE_PREISVERSION, preisversionZustimmungen: [1] }))
      .toEqual({ name: "x", preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [] });
    expect(preisfelderAusGespeichert({}, { name: "x", preisversion: AKTUELLE_PREISVERSION })).toEqual({ name: "x" });
  });
});
