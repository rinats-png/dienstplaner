/* ==========================================================================
   Intelligence-Buchung je Betrieb (Betreiberbeschluss 11.12.2026, Teil L Nr. 56): Datenmodell, Preis, Grenzen

   Server/lib/intelligence-buchung.mjs ist rein. Geprüft: Tarif und Zusatzpaket nur mit ausdrücklicher Zustimmung, Credits
   und API-Budget je Betrieb und Monat (kein Übertrag), keine automatische Nachbuchung, serverseitige Durchsetzung im
   Gateway (Limits grenzenFuer), Gleichlauf der Zahlen mit der Preisquelle. Keine externe API, nichts wird aktiviert.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { AKTUELLE_PREISVERSION, PREISVERSION_1203, PREISVERSION_1219, PREISVERSION_2027, PREISVERSION_BE02, ALTE_PREISVERSION, preisversion, preisRechnen } from "../server/lib/preise.mjs";
import { intelligenceImMonat, intelligenceGrenzen, intelligenceRechnungsEingaben, intelligenceBuchungFehler, ZUSATZPAKETE_JE_EINTRAG_MAX }
  from "../server/lib/intelligence-buchung.mjs";
import { TARIFE, ZUSATZPAKET, vorabanzeige } from "../server/lib/intelligence/gateway/credits.mjs";
import { Limits } from "../server/lib/intelligence/gateway/limits.mjs";
import { PAKET_FREIGABEN } from "../server/lib/paketstand.mjs";

const MIO = 1_000_000;
const V = PREISVERSION_1219;
const ZU = (datum) => ({ von: "Leitung (synthetisch)", datum });
const betrieb = (intelligence) => ({ id: "b1", preisgestaltung: { intelligence } });
const plus = (extra = {}) => ({ tarif: "plus", ab: "2027-03", zustimmung: ZU("2027-02-25"), ...extra });

describe("Gleichlauf mit der Preisquelle", () => {
  it("Gateway-Konstanten (credits.mjs, eigene Zahlen wegen der Modulgrenze) stimmen mit der Preisquelle 2026-12-11 überein; weicht eine ab, ist dieser Test rot", () => {
    expect(Object.entries(TARIFE).map(([id, t]) => [id, t.preisNettoEuro, t.credits, t.budgetMikroEuro / MIO]))
      .toEqual([["intelligence", 19, 1000, 8], ["plus", 39, 2500, 20], ["max", 89, 5000, 35]]);
    expect([ZUSATZPAKET.credits, ZUSATZPAKET.preisNettoEuro, ZUSATZPAKET.budgetErhoehungMikroEuro / MIO]).toEqual([500, 15, 4]);
    for (const t of preisversion(V).intelligence)
      expect(TARIFE[t.id], t.id).toEqual({ preisNettoEuro: t.preis, credits: t.credits, budgetMikroEuro: t.apiBudget * MIO });
    expect(Object.keys(TARIFE)).toEqual(preisversion(V).intelligence.map((t) => t.id));
    const z = preisversion(V).creditZusatzpaket;
    expect([z.credits, z.preis, z.apiBudgetErhoehung]).toEqual([ZUSATZPAKET.credits, ZUSATZPAKET.preisNettoEuro, ZUSATZPAKET.budgetErhoehungMikroEuro / MIO]);
    expect(ZUSATZPAKET).toMatchObject({ credits: 500, preisNettoEuro: 15, budgetErhoehungMikroEuro: 4 * MIO, budgetErhoehungBestaetigt: true,
      status: "vorbereitet", buchbar: false });
  });
  it("PAKET_FREIGABEN enthält genau die 4 Branchenpakete (kein Intelligence)", () => {
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual(["ambulante_pflege", "industrie", "klinik", "komplexe_wechselschicht", "logistik", "pflege", "sicherheit", "werk_objektschutz"]);
    expect(Object.isFrozen(PAKET_FREIGABEN)).toBe(true);
  });
  it("Preisversion 2026-12-21 Intelligence bleibt historisch fail-closed (apiBudget: null); aktiv ist 2026-12-24 (BE-02)", () => {
    expect(AKTUELLE_PREISVERSION).toBe(PREISVERSION_BE02);
    expect(preisversion(PREISVERSION_2027).intelligence.every((t) => t.apiBudget === null)).toBe(true);
    expect(preisversion(PREISVERSION_2027).creditNachbuchungen.map((n) => [n.einheiten, n.preis])).toEqual([
      [500, 15], [1000, 25], [2500, 49], [5000, 89], [10000, 159],
    ]);
  });
});

describe("Buchung im Monat", () => {
  it("ohne Eintrag, ohne Zustimmung oder mit ungültigen Angaben: keine Buchung, keine Grenzen", () => {
    expect(intelligenceImMonat(V, { id: "x" }, "2027-03")).toBeNull();
    expect(intelligenceImMonat(V, betrieb(plus({ zustimmung: undefined })), "2027-03")).toBeNull();
    expect(intelligenceImMonat(V, betrieb(plus({ zustimmung: { von: "", datum: "2027-02-25" } })), "2027-03")).toBeNull();
    expect(intelligenceImMonat(V, betrieb(plus({ zustimmung: ZU("2027-02-30") })), "2027-03")).toBeNull();
    expect(intelligenceImMonat(V, betrieb(plus({ zustimmung: ZU("2027-04-01") })), "2027-03")).toBeNull();   // nachträglich
    expect(intelligenceImMonat(V, betrieb(plus({ tarif: "mega" })), "2027-03")).toBeNull();
    expect(intelligenceImMonat(V, betrieb(plus({ ab: "2027-13" })), "2027-03")).toBeNull();
    expect(intelligenceImMonat(V, betrieb(plus({ bis: "2027-02" })), "2027-03")).toBeNull();
    expect(intelligenceImMonat(V, betrieb("plus"), "2027-03")).toBeNull();
    expect(intelligenceImMonat(V, betrieb(plus()), "kein-monat")).toBeNull();
    expect(intelligenceGrenzen(V, betrieb(plus({ zustimmung: undefined })), "2027-03")).toBeNull();
  });
  it("Tarif gilt ab dem Beginnmonat bis einschließlich Endmonat; Credits und Budget wie der Tarif", () => {
    const b = betrieb(plus({ bis: "2027-05" }));
    expect(intelligenceImMonat(V, b, "2027-02")).toBeNull();
    expect(intelligenceImMonat(V, b, "2027-03")).toMatchObject({ tarif: "plus", preis: 39, credits: 2500, creditsGesamt: 2500, zusatzpakete: 0, budgetMikroEuro: 20 * MIO });
    expect(intelligenceImMonat(V, b, "2027-05")).not.toBeNull();
    expect(intelligenceImMonat(V, b, "2027-06")).toBeNull();
    expect(intelligenceGrenzen(V, b, "2027-04")).toEqual({ credits: 2500, budgetMikroEuro: 20 * MIO });
  });
  it("Zusatzpaket: nur im gebuchten Monat, mit Zustimmung, +500 Credits und +4 € Budget je Paket; kein Übertrag", () => {
    const zp = (monat, anzahl, zustimmung = ZU("2027-03-05")) => ({ monat, anzahl, zustimmung });
    const b = betrieb(plus({ zusatzpakete: [zp("2027-03", 2), zp("2027-03", 1), zp("2027-04", 3)] }));
    expect(intelligenceGrenzen(V, b, "2027-03")).toEqual({ credits: 2500 + 3 * 500, budgetMikroEuro: (20 + 3 * 4) * MIO });
    expect(intelligenceGrenzen(V, b, "2027-05")).toEqual({ credits: 2500, budgetMikroEuro: 20 * MIO });
    /* ungültige Zusatzpakete zählen nicht */
    for (const e of [zp("2027-03", 0), zp("2027-03", 1.5), zp("2027-03", ZUSATZPAKETE_JE_EINTRAG_MAX + 1), zp("2027-03", 1, null),
      zp("2027-03", 1, { von: "", datum: "2027-03-05" }), zp("2027-03", 1, ZU("2027-04-01")), { monat: "2027-03", anzahl: "2", zustimmung: ZU("2027-03-05") }])
      expect(intelligenceGrenzen(V, betrieb(plus({ zusatzpakete: [e] })), "2027-03"), JSON.stringify(e)).toEqual({ credits: 2500, budgetMikroEuro: 20 * MIO });
    /* ohne Intelligence-Tarif kein Zusatzpaket allein */
    expect(intelligenceGrenzen(V, betrieb({ ab: "2027-03", zusatzpakete: [zp("2027-03", 1)] }), "2027-03")).toBeNull();
  });
  it("die Preisversion des Vertrags entscheidet: 2026-12-03 kennt das Zusatzpaket mit bestätigtem Budget nicht, 2026-11-24 keine Intelligence", () => {
    const b = betrieb(plus({ zusatzpakete: [{ monat: "2027-03", anzahl: 2, zustimmung: ZU("2027-03-05") }] }));
    expect(intelligenceGrenzen(PREISVERSION_1203, b, "2027-03")).toEqual({ credits: 2500, budgetMikroEuro: 20 * MIO });
    expect(intelligenceGrenzen(ALTE_PREISVERSION, b, "2027-03")).toBeNull();
  });
});

describe("Preis: Eingaben für preisRechnen", () => {
  it("Tarif 39 € plus 2 × 15 €, nicht rabattfähig", () => {
    const b = betrieb(plus({ zusatzpakete: [{ monat: "2027-03", anzahl: 2, zustimmung: ZU("2027-03-05") }] }));
    const ein = intelligenceRechnungsEingaben(V, b, "2027-03");
    expect(ein).toEqual({ intelligence: "plus", creditPakete: 2 });
    const r = preisRechnen(V, { tarif: "basis", planer: 1, standortPersonen: [10], zahlweise: "jahr", ...ein });
    expect(r.zwischensumme).toBe(79 + 39 + 30);
    expect(r.rabatt.basis).toBe(79);
    expect(r.posten.find((p) => p.art === "creditZusatzpaket")).toMatchObject({ credits: 1000, betrag: 30 });
    expect(intelligenceRechnungsEingaben(V, { id: "x" }, "2027-03")).toEqual({});
  });
});

describe("Prüfung vor dem Speichern (kein Schreibweg, nur die Regel)", () => {
  it("ohne ausdrückliche Zustimmung keine Buchung; Zusatzpaket nur im Zeitraum des Tarifs", () => {
    expect(intelligenceBuchungFehler(plus(), V)).toBeNull();
    expect(intelligenceBuchungFehler(plus({ zustimmung: undefined }), V)).toMatch(/Zustimmung/);
    expect(intelligenceBuchungFehler(plus({ tarif: "x" }), V)).toMatch(/Tarif/);
    expect(intelligenceBuchungFehler(plus({ zusatzpakete: [{ monat: "2027-02", anzahl: 1, zustimmung: ZU("2027-02-02") }] }), V)).toMatch(/Monat des Intelligence-Tarifs/);
    expect(intelligenceBuchungFehler(plus({ zusatzpakete: [{ monat: "2027-03", anzahl: 1 }] }), V)).toMatch(/Zustimmung/);
    expect(intelligenceBuchungFehler(plus({ zusatzpakete: [{ monat: "2027-03", anzahl: 1, zustimmung: ZU("2027-03-02") }] }), PREISVERSION_1203)).toMatch(/kennt kein Zusatzpaket/);
    expect(intelligenceBuchungFehler(null, V)).not.toBeNull();
  });
});

describe("Serverseitige Durchsetzung im Gateway (Limits.grenzenFuer)", () => {
  const T0 = Date.UTC(2027, 2, 10, 10, 0, 0);
  const bestand = { b1: betrieb(plus({ zusatzpakete: [{ monat: "2027-03", anzahl: 1, zustimmung: ZU("2027-03-05") }] })), b2: betrieb(plus({ zustimmung: undefined })) };
  const neu = () => {
    const uhr = { t: T0 };
    const l = new Limits({ jetzt: () => uhr.t, tarifFuer: () => null, grenzenFuer: (b, monat) => intelligenceGrenzen(V, bestand[b], monat),
      gesamtTagesCredits: 1e6, gesamtHartTagesCredits: 2e6, parallelJeBetrieb: 1000, tageslimitAnteil: 1,
      personJeStunde: { planer: 1e6 }, personJeTag: { planer: 1e6 }, gleicheAnfrageJe10Min: 1e6 });
    return { l, uhr };
  };
  let n = 0;
  const R = (o = {}) => ({ betrieb: "b1", person: "p1", rolle: "planer", klasse: "B", tokens: 100, fingerprint: `g${++n}`, credits: 1, ...o });
  const verbrauchen = (l, summe, o = {}) => { let rest = summe; while (rest > 0) { const c = Math.min(40, rest); if (!buchen(l, { ...o, credits: c }).ok) return false; rest -= c; } return true; };
  const buchen = (l, o) => { const r = l.reservieren(R(o)); if (r.ok) l.abschliessen(r.beleg, { verbraucht: true, kostenMikroEuro: o && o.kosten }); return r; };

  it("Credits: Tarif + Zusatzpaket (3000), eine mehr wird abgewiesen; keine automatische Nachbuchung", () => {
    const { l } = neu();
    expect(verbrauchen(l, 3000)).toBe(true);
    expect(l.stand("b1").credits).toMatchObject({ gesamt: 3000, rest: 0 });
    expect(l.reservieren(R())).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "credits" });
    /* auch nach Ablehnung bleibt das Kontingent, wie es ist: es wird nichts gebucht */
    expect(l.stand("b1").credits.gesamt).toBe(3000);
  });
  it("API-Budget: 24 € (20 + 4), darüber abgewiesen", () => {
    const { l } = neu();
    expect(buchen(l, { credits: 1, kosten: 24 * MIO }).ok).toBe(true);
    expect(l.reservieren(R({ credits: 1, kostenMaxMikroEuro: 1 }))).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "budget" });
    expect(l.stand("b1").budget.gesamtMikroEuro).toBe(24 * MIO);
  });
  it("ohne gültige Buchung kein Kontingent; lokale Funktionen (0 Credits) bleiben frei", () => {
    const { l } = neu();
    expect(l.reservieren(R({ betrieb: "b2" }))).toMatchObject({ ok: false, code: "KI_KONTINGENT", grund: "kein_tarif" });
    expect(l.reservieren(R({ betrieb: "b2", credits: 0 })).ok).toBe(true);
    expect(l.reservieren(R({ betrieb: "unbekannt" }))).toMatchObject({ ok: false, grund: "kein_tarif" });
  });
  it("Monatswechsel: das Zusatzpaket gilt nur im März; im April wieder 2500, ohne Übertrag", () => {
    const { l, uhr } = neu();
    expect(verbrauchen(l, 3000)).toBe(true);
    uhr.t = Date.UTC(2027, 3, 2, 9, 0, 0);
    expect(l.stand("b1").credits).toMatchObject({ gesamt: 2500, verbraucht: 0 });
    expect(verbrauchen(l, 2500)).toBe(true);
    expect(l.reservieren(R())).toMatchObject({ ok: false, grund: "credits" });
  });
  it("ungültige Grenzen (Ausnahme, NaN, null) bedeuten kein Kontingent (fail closed)", () => {
    for (const g of [() => { throw new Error("x"); }, () => ({ credits: NaN, budgetMikroEuro: 1 }), () => ({ credits: 10, budgetMikroEuro: 0 }), () => null, () => ({ credits: 1.5, budgetMikroEuro: 5 })]) {
      const l = new Limits({ jetzt: () => T0, tarifFuer: () => "max", grenzenFuer: g, gesamtTagesCredits: 1e6, gesamtHartTagesCredits: 2e6 });
      expect(l.reservieren(R()), String(g)).toMatchObject({ ok: false, grund: "kein_tarif" });
    }
  });
  it("Vorabanzeige nutzt dieselben gebuchten Grenzen", () => {
    const { l } = neu();
    expect(l.vorab("b1", 8)).toMatchObject({ moeglich: true, rest: 3000, restNach: 2992 });
    expect(l.vorab("b2", 8)).toMatchObject({ moeglich: false, grund: "kein_tarif" });
    expect(vorabanzeige({ tarif: null, grenzen: { credits: 100, budgetMikroEuro: MIO }, verbrauchtCredits: 99, verbrauchtMikroEuro: 0, credits: 2 }))
      .toMatchObject({ moeglich: false, grund: "credits" });
  });
});
