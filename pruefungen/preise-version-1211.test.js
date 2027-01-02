/* ==========================================================================
   Preisversion 2026-12-11 (Betreiberbeschluss 11.12.2026, Teil L Nr. 51–60)

   Neue Version in server/lib/preise.mjs; die Version 2026-12-03 bleibt unverändert als historische Version bestehen
   (Bestandsregel 04.12.2026, keine Rückwirkung). Geprüft: Inhalt der Version, Bestandsschutz (Prüfsumme der alten
   Versionen), Rabattmatrix (Jahresrabatt 15 %, Pilotrabatt 20 % für zwölf Vertragsmonate, keine Kombination, der höhere
   gilt, Rabattumfang), Tarifzuordnung T6/R7/R8, Eigenschaften (fast-check, fester Seed). Nur synthetische Eingaben.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import fc from "fast-check";
import { stufenFuer } from "../src/stufen.js";
import { IN_VORBEREITUNG } from "../server/lib/leistungen.mjs";
import {
  PREISVERSIONEN, AKTUELLE_PREISVERSION, ALTE_PREISVERSION, PREISVERSION_1203, PREISVERSION_1211, PREISVERSION_1219, PREISVERSION_2027, PREISVERSION_BE02, preisversion, preisversionFuer, preisRechnen,
  rabattfaehig, tarifHatFunktion, funktionenDerVersion, versionWechseln, websitePreise, buchungPreisversionPruefen, PREISVERSION_CODE,
} from "../server/lib/preise.mjs";

const pruefsumme = (o) => createHash("sha256").update(JSON.stringify(o)).digest("hex");
const V = preisversion(PREISVERSION_1211);
const rechne = (e, ver = PREISVERSION_1211) => preisRechnen(ver, e);
const BASIS = { tarif: "pro", planer: 5, standortPersonen: [200, 30, 10, 90], pakete: ["sicherheit", "industrie"] };
const PILOT = { seit: "2027-01-15", nummer: 4 };

describe("Preisversion 2026-12-11: Inhalt", () => {
  it("ist als historische Version unverändert; Grundpreise, Planer, Standorte, Staffel, Pakete, Intelligence, Einrichtung wie 2026-12-03", () => {
    expect(PREISVERSION_1211).toBe("2026-12-11");
    expect(AKTUELLE_PREISVERSION).toBe("2026-12-24");
    const alt = preisversion(PREISVERSION_1203);
    for (const k of ["tarife", "pakete", "paketEnthaelt", "zusatzPlaner", "standortStaffel", "individuellAb", "intelligence", "einrichtung", "testbetrieb"])
      expect(V[k], k).toEqual(alt[k]);
    expect(V.creditZusatzpaket).toEqual({ credits: 500, preis: 15, apiBudgetErhoehung: 4 });
  });
  it("Rabatte: Jahresvorauszahlung 15 %, Pilot 20 % für zwölf Vertragsmonate (erste zehn, nach 60 kostenlosen Tagen), nie kombinierbar", () => {
    expect(V.rabatte.jahresvorauszahlungProzent).toBe(15);
    expect(V.rabatte.pilot).toMatchObject({ prozent: 20, monate: 12, hoechstKunden: 10, kostenloseTage: 60 });
    expect(V.rabatte.kumulierbar).toBe(false);
    /* der zwischenzeitlich diskutierte 10-%-Pilotrabatt gilt nicht */
    expect(JSON.stringify(V.rabatte)).not.toMatch(/"prozent":10/);
  });
  it("Rabattumfang: Grundtarif, Planer, Standorte, Branchenpakete; nicht Intelligence, Zusatzcredits, Einrichtung, Migration", () => {
    for (const art of ["grund", "planer", "standort", "paket"]) expect(rabattfaehig(V, art), art).toBe(true);
    for (const art of ["intelligence", "creditZusatzpaket", "einrichtung", "migration", "unbekannt"]) expect(rabattfaehig(V, art), art).toBe(false);
    expect(V.rabatte.nichtRabattfaehig).toEqual(["intelligence", "creditZusatzpaket", "einrichtung", "migration"]);
  });
  it("versioniert und eingefroren", () => {
    expect(Object.isFrozen(V)).toBe(true);
    expect(Object.isFrozen(V.rabatte.pilot)).toBe(true);
    expect(Object.keys(PREISVERSIONEN)).toEqual([ALTE_PREISVERSION, PREISVERSION_1203, PREISVERSION_1211, PREISVERSION_1219, PREISVERSION_2027, PREISVERSION_BE02]);
  });
});

describe("Bestandsschutz: die historischen Versionen bleiben unverändert", () => {
  it("Prüfsumme der Versionen 2026-11-24 und 2026-12-03 (unverändert seit dem Stand vor dem 11.12.2026)", () => {
    expect(pruefsumme(PREISVERSIONEN[PREISVERSION_1203])).toBe("293c3f93d5cd4838f73307746f2e1b68fab5a10cb14f46b0c8ee91b78fb00e45");
    expect(pruefsumme(PREISVERSIONEN[ALTE_PREISVERSION])).toBe("5cfe8706e98aec680abfcdb5614077aba6acbb50daac1b9356389771a9ded60e");
  });
  it("ein Vertrag unter 2026-12-03 rechnet weiter mit 10 % Jahresrabatt; die neue Version mit 15 %", () => {
    const m = { preisversion: PREISVERSION_1203 };
    expect(preisversionFuer(m, "2027-01")).toBe(PREISVERSION_1203);
    const e = { ...BASIS, zahlweise: "jahr" };
    expect(rechne(e, preisversionFuer(m, "2027-01")).rabatt).toMatchObject({ art: "jahresvorauszahlung", prozent: 10 });
    expect(rechne(e, preisversionFuer({ preisversion: PREISVERSION_1211 }, "2027-01")).rabatt).toMatchObject({ prozent: 15 });
  });
  it("ohne Version (vor dem 03.12.2026): weiter die alte Fassung, nie rückwirkend die neue", () => {
    expect(preisversionFuer({}, "2027-01")).toBe(ALTE_PREISVERSION);
    expect(preisversionFuer({ preisversion: PREISVERSION_1203, preisversionZustimmungen: [] }, "2026-12")).toBe(PREISVERSION_1203);
  });
  it("Wechsel 2026-12-03 → 2026-12-11 nur mit Zustimmung und ab dem Folgemonat; davor und nach dem Wechselmonat die alte Version", () => {
    const w = versionWechseln({ preisversion: PREISVERSION_1203 }, "Leitung (synthetisch)", "2026-12-14");
    expect(w.ok).toBe(true);
    const m = w.felder;
    expect(m.preisversion).toBe(AKTUELLE_PREISVERSION);
    expect(preisversionFuer(m, "2026-12")).toBe(PREISVERSION_1203);
    expect(preisversionFuer(m, "2027-01")).toBe(AKTUELLE_PREISVERSION);
    expect(versionWechseln({ preisversion: PREISVERSION_1203 }, "", "2026-12-14").ok).toBe(false);
  });
  it("neue Buchungen nur unter der aktuellen Version: ein Vertrag unter 2026-12-03 wird abgewiesen (Bestandsregel 04.12.2026)", () => {
    const alt = { id: "m1", preisversion: PREISVERSION_1203, preisversionZustimmungen: [], paketZustimmungen: [] };
    const neu = { ...alt, paketZustimmungen: [{ paket: "pflege", datum: "2026-12-12", preis: 49, intervall: "monatlich", von: "Kunde" }] };
    const r = buchungPreisversionPruefen(neu, alt, "2026-12-12");
    expect(r && r.code).toBe(PREISVERSION_CODE);
    expect(r.grund).toContain(AKTUELLE_PREISVERSION);
    const ok = { ...alt, preisversion: AKTUELLE_PREISVERSION };
    expect(buchungPreisversionPruefen({ ...ok, paketZustimmungen: neu.paketZustimmungen }, ok, "2026-12-12")).toBeNull();
  });
});

describe("Rabattmatrix 2026-12-11", () => {
  const summe = rechne(BASIS).zwischensumme;
  it("ohne Anlass kein Rabatt; Jahresvorauszahlung 15 % auf die rabattfähigen Posten", () => {
    expect(rechne(BASIS).rabatt).toBeNull();
    expect(summe).toBe(159 + 2 * 25 + 29 + 79 + 59);
    const r = rechne({ ...BASIS, zahlweise: "jahr" });
    expect(r.rabatt).toMatchObject({ art: "jahresvorauszahlung", prozent: 15, basis: summe, betrag: Math.round(summe * 15) / 100 });
    expect(r.gesamt).toBe(Math.round((summe - r.rabatt.betrag) * 100) / 100);
    expect(rechne({ ...BASIS, zahlweise: "monat" }).rabatt).toBeNull();
  });
  it("Pilotrabatt 20 % in den zwölf Vertragsmonaten ab dem Beginnmonat, davor und danach nicht", () => {
    const m = (stichtag) => rechne({ ...BASIS, pilotrabatt: PILOT, stichtag }).rabatt;
    expect(m("2026-12-01")).toBeNull();
    expect(m("2027-01-01")).toMatchObject({ art: "pilot", prozent: 20 });
    expect(m("2027-12-01")).toMatchObject({ art: "pilot", prozent: 20 });
    expect(m("2028-01-01")).toBeNull();
    /* ohne gültigen Stichtag nie (sonst gälte er lebenslang) */
    expect(rechne({ ...BASIS, pilotrabatt: PILOT }).rabatt).toBeNull();
    expect(rechne({ ...BASIS, pilotrabatt: PILOT, stichtag: "2027-13-01" }).rabatt).toBeNull();
    expect(rechne({ ...BASIS, pilotrabatt: { seit: "2027-02-30", nummer: 1 }, stichtag: "2027-03-01" }).rabatt).toBeNull();
  });
  it("nur die ersten zehn Pilotunternehmen", () => {
    for (const nummer of [1, 10]) expect(rechne({ ...BASIS, pilotrabatt: { seit: "2027-01-01", nummer }, stichtag: "2027-02-01" }).rabatt).not.toBeNull();
    for (const nummer of [0, 11, -1, 1.5, "3", null])
      expect(rechne({ ...BASIS, pilotrabatt: { seit: "2027-01-01", nummer }, stichtag: "2027-02-01" }).rabatt).toBeNull();
  });
  it("keine Kombination: Jahr (15) und Pilot (20) → Pilot; nach dem Pilot → Jahr; Betrag = ein Rabatt auf die Basis, nicht die Summe", () => {
    const beides = rechne({ ...BASIS, zahlweise: "jahr", pilotrabatt: PILOT, stichtag: "2027-06-01" });
    expect(beides.rabatt).toMatchObject({ art: "pilot", prozent: 20 });
    expect(beides.rabatt.betrag).toBe(Math.round(summe * 20) / 100);
    expect(rechne({ ...BASIS, zahlweise: "jahr", pilotrabatt: PILOT, stichtag: "2028-01-01" }).rabatt).toMatchObject({ art: "jahresvorauszahlung", prozent: 15 });
  });
  it("ein vereinbarter individueller Nachlass konkurriert mit den Standardrabatten: der höchste gilt, nie die Summe", () => {
    expect(rechne({ ...BASIS, zahlweise: "jahr", individuellerRabattProzent: 10 }).rabatt).toMatchObject({ art: "jahresvorauszahlung", prozent: 15 });
    expect(rechne({ ...BASIS, zahlweise: "jahr", individuellerRabattProzent: 25 }).rabatt).toMatchObject({ art: "individuell", prozent: 25 });
    expect(rechne({ ...BASIS, individuellerRabattProzent: 30, zahlweise: "jahr", pilotrabatt: PILOT, stichtag: "2027-06-01" }).rabatt.prozent).toBe(30);
    expect(rechne({ ...BASIS, individuellerRabattProzent: 150 }).rabatt.prozent).toBe(100);
    expect(rechne({ ...BASIS, individuellerRabattProzent: -5 }).rabatt).toBeNull();
    expect(rechne({ ...BASIS, individuellerRabattProzent: "x" }).rabatt).toBeNull();
  });
  it("Intelligence-Abo und Zusatzcredits sind nie rabattfähig; sie bleiben beim Rabatt außerhalb der Basis", () => {
    const e = { ...BASIS, intelligence: "plus", creditPakete: 2, zahlweise: "jahr" };
    const r = rechne(e);
    expect(r.posten.filter((p) => p.art === "intelligence" || p.art === "creditZusatzpaket").map((p) => [p.art, p.betrag])).toEqual([["intelligence", 39], ["creditZusatzpaket", 30]]);
    expect(r.zwischensumme).toBe(summe + 39 + 30);
    expect(r.rabatt.basis).toBe(summe);
    expect(r.gesamt).toBe(Math.round((summe + 69 - Math.round(summe * 15) / 100) * 100) / 100);
    /* auch der Pilotrabatt und der individuelle Nachlass erfassen sie nicht */
    expect(rechne({ ...e, zahlweise: "monat", pilotrabatt: PILOT, stichtag: "2027-06-01" }).rabatt.basis).toBe(summe);
    expect(rechne({ ...e, zahlweise: "monat", individuellerRabattProzent: 50 }).rabatt.basis).toBe(summe);
  });
  it("Zusatzcredits nur mit Intelligence-Tarif, nur in einer Version mit Zusatzpaket", () => {
    expect(() => rechne({ ...BASIS, creditPakete: 1 })).toThrow(/Intelligence/);
    expect(() => rechne({ ...BASIS, intelligence: "max", creditPakete: 1 }, ALTE_PREISVERSION)).toThrow();
    expect(rechne({ ...BASIS, intelligence: "intelligence", creditPakete: 0 }).posten.some((p) => p.art === "creditZusatzpaket")).toBe(false);
  });
  it("Testbetrieb kostet nichts, auch mit Rabatt", () => {
    expect(rechne({ ...BASIS, zahlweise: "jahr", testbetrieb: true }).gesamt).toBe(0);
  });
});

describe("Tarifzuordnung T6, R7, R8 (Beschluss 11.12.2026 Nr. 55)", () => {
  it("2026-12-11: T6 ab Business, R7 und R8 in allen Tarifen", () => {
    const v = AKTUELLE_PREISVERSION;
    expect(["basis", "pro", "enterprise"].map((t) => tarifHatFunktion(v, t, "T6"))).toEqual([false, true, true]);
    for (const nr of ["R7", "R8"]) expect(["basis", "pro", "enterprise"].map((t) => tarifHatFunktion(v, t, nr)), nr).toEqual([true, true, true]);
    expect(funktionenDerVersion(v)).toEqual({ T6: "pro", R7: "basis", R8: "basis" });
  });
  it("2026-12-03 und 2026-11-24 behalten die Zuordnung vom 03.12.2026 (alle drei ab Business)", () => {
    for (const v of [PREISVERSION_1203, ALTE_PREISVERSION])
      for (const nr of ["T6", "R7", "R8"]) expect(["basis", "pro", "enterprise"].map((t) => tarifHatFunktion(v, t, nr)), `${v} ${nr}`).toEqual([false, true, true]);
  });
  it("fail-closed: unbekannter Tarif, unbekannte Funktion, unbekannte Version", () => {
    expect(tarifHatFunktion(AKTUELLE_PREISVERSION, "gold", "R7")).toBe(false);
    expect(tarifHatFunktion(AKTUELLE_PREISVERSION, "enterprise", "X99")).toBe(false);
    expect(tarifHatFunktion(AKTUELLE_PREISVERSION, undefined, "R7")).toBe(false);
    expect(() => tarifHatFunktion("1999-01-01", "basis", "R7")).toThrow();
  });
});

describe("Tarifzuordnung in den Leistungszeilen (App, Rechner, Website)", () => {
  const ZEIT = "Zeiterfassung (Ein- und Ausstempeln, Puffer, Offline-Erfassung, Standortprüfung)";
  const KORR = "Stempelkorrekturen, Korrekturanträge und Zeitbestätigung";
  it("2026-12-11: R7/R8 in Basis (nicht werbefähig: in Vorbereitung), T6 ab Business; höhere Tarife erben über „Alles aus …“", () => {
    const z = (id) => stufenFuer(AKTUELLE_PREISVERSION).find((x) => x.id === id).leistungen;
    expect(z("basis")).toEqual(expect.arrayContaining([ZEIT + IN_VORBEREITUNG, KORR + IN_VORBEREITUNG]));
    expect(z("basis").some((x) => /Betriebsmittel/.test(x))).toBe(false);
    expect(z("pro")).toContain("Betriebsmittelverwaltung");
    expect(z("pro").some((x) => /Zeiterfassung|Stempelkorrekturen/.test(x))).toBe(false);
    expect(z("enterprise").some((x) => /Betriebsmittel|Zeiterfassung/.test(x))).toBe(false);
    expect(z("enterprise")[0]).toBe("Alles aus Business");
  });
  it("frühere Versionen behalten ihre Leistungstexte unverändert", () => {
    for (const v of [ALTE_PREISVERSION, PREISVERSION_1203])
      for (const t of stufenFuer(v)) expect(t.leistungen.some((x) => /Zeiterfassung|Stempelkorrekturen|Betriebsmittel/.test(x)), `${v} ${t.id}`).toBe(false);
  });
  it("Website-Ableitung: dieselben Zeilen mit Kennzeichen statt Textzusatz", () => {
    const w = websitePreise({}, () => 3).leistungen;
    expect(w.basis).toEqual(expect.arrayContaining([{ text: ZEIT, inVorbereitung: true }, { text: KORR, inVorbereitung: true }]));
    expect(w.pro).toContainEqual({ text: "Betriebsmittelverwaltung", inVorbereitung: false });
  });
});

describe("Website-Ableitung: keine internen Größen", () => {
  it("Zusatzpaket ohne API-Budget; Rabatte 10 % / 20 % für zwölf Monate (Preisversion 2026-12-19)", () => {
    const w = websitePreise({}, () => 3);
    expect(w.version).toBe(AKTUELLE_PREISVERSION);
    expect(w.creditZusatzpaket).toMatchObject({ credits: 500, preis: 15 });
    expect(JSON.stringify(w)).not.toMatch(/apiBudget/i);
    expect(w.rabatte).toMatchObject({ jahresvorauszahlungProzent: 10, pilot: { prozent: 20, monate: 12 }, kumulierbar: false });
    expect(JSON.stringify(w.rabatte)).not.toMatch(/kostenlose|hoechst/i);
  });
});

/* --------------------------------------------------------------------------
   Eigenschaften (fast-check, fester Seed)
   -------------------------------------------------------------------------- */
describe("Eigenschaften der Version 2026-12-11", () => {
  const SEED = 20261211;
  const pruefe = (eig) => fc.assert(eig, { seed: SEED, numRuns: 300 });
  const PAKETE = Object.keys(V.pakete);
  const tagA = fc.date({ min: new Date("2026-01-01T00:00:00Z"), max: new Date("2029-12-28T00:00:00Z"), noInvalidDate: true }).map((d) => d.toISOString().slice(0, 10));
  const eingabeA = fc.record({
    tarif: fc.constantFrom("basis", "pro", "enterprise"), planer: fc.integer({ min: 0, max: 30 }),
    standortPersonen: fc.array(fc.integer({ min: 0, max: 300 }), { maxLength: 10 }), pakete: fc.subarray(PAKETE),
    intelligence: fc.option(fc.constantFrom("intelligence", "plus", "max"), { nil: null }),
    zahlweise: fc.constantFrom("monat", "jahr"),
    pilotrabatt: fc.option(fc.record({ seit: tagA, nummer: fc.integer({ min: -1, max: 14 }) }), { nil: null }),
    individuellerRabattProzent: fc.option(fc.integer({ min: 0, max: 60 }), { nil: undefined }),
    stichtag: tagA,
  });
  const ohneRabatt = (e) => ({ ...e, zahlweise: "monat", pilotrabatt: null, individuellerRabattProzent: undefined });

  it("höchstens ein Rabatt, und zwar der höchste zulässige; nie auf nicht rabattfähige Posten", () => {
    pruefe(fc.property(eingabeA, (e) => {
      const r = rechne(e);
      const kandidaten = [rechne({ ...e, pilotrabatt: null, individuellerRabattProzent: undefined }).rabatt,
        rechne({ ...e, zahlweise: "monat", individuellerRabattProzent: undefined }).rabatt,
        rechne({ ...e, zahlweise: "monat", pilotrabatt: null }).rabatt].filter(Boolean).map((x) => x.prozent);
      expect(rechne(ohneRabatt(e)).rabatt).toBeNull();
      if (!kandidaten.length) expect(r.rabatt).toBeNull();
      else {
        expect(r.rabatt.prozent).toBe(Math.max(...kandidaten));
        const rabattierbar = r.posten.filter((p) => rabattfaehig(V, p.art)).reduce((a, p) => a + p.betrag, 0);
        expect(r.rabatt.basis).toBeCloseTo(rabattierbar, 2);
        expect(r.gesamt).toBeGreaterThanOrEqual(r.zwischensumme - r.rabatt.basis - 0.005);
        expect(r.gesamt).toBeLessThanOrEqual(r.zwischensumme);
      }
    }));
  });
  it("Intelligence-Posten ändern sich durch Rabatte nie: gesamt − nicht rabattfähige Posten = rabattierte Basis", () => {
    pruefe(fc.property(eingabeA, (e) => {
      const r = rechne(e);
      const fest = r.posten.filter((p) => !rabattfaehig(V, p.art)).reduce((a, p) => a + p.betrag, 0);
      const ohne = rechne(ohneRabatt(e));
      expect(ohne.posten.filter((p) => !rabattfaehig(V, p.art)).reduce((a, p) => a + p.betrag, 0)).toBeCloseTo(fest, 2);
      expect(r.gesamt).toBeGreaterThanOrEqual(fest - 0.005);
    }));
  });
  it("der Pilotrabatt endet nach zwölf Vertragsmonaten (kein lebenslanger Rabatt)", () => {
    pruefe(fc.property(tagA, fc.integer({ min: 1, max: 10 }), (seit, nummer) => {
      const [j, mo] = seit.split("-").map(Number);
      const z = j * 12 + mo - 1;
      const monat = (n) => { const q = z + n; return `${Math.floor(q / 12)}-${String((q % 12) + 1).padStart(2, "0")}-01`; };
      const ist = (n) => rechne({ ...BASIS, pilotrabatt: { seit, nummer }, stichtag: monat(n) }).rabatt;
      expect(ist(0)).not.toBeNull();
      expect(ist(11)).not.toBeNull();
      expect(ist(12)).toBeNull();
      expect(ist(-1)).toBeNull();
      expect(ist(240)).toBeNull();
    }));
  });
});
