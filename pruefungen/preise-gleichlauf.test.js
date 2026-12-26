// zeit-ok: preis() liest die Personen zum heutigen Tag (heute()); der Test baut seine Beschäftigten mit Eintritt in der Vergangenheit.
/* ==========================================================================
   Gemeinsame Preisquelle: Gleichlauf aller Rechenwege (Betreiberbeschluss 11.12.2026, Teil L Nr. 60, P-7)

   preis() (Betreiberkonsole, Abrechnung), preisFuer() (App-Rechner), baueRechnung()/preisAnteilig() und die Website-
   Ableitung rechnen nicht mehr selbst: sie rufen preisRechnen() der versionierten Quelle auf. Hier der Beweis über alle
   Tarife, Versionen, Standort-, Planer- und Paketfälle und alle Rabattfälle. Nur synthetische Daten.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { preisRechnen, AKTUELLE_PREISVERSION, ALTE_PREISVERSION, PREISVERSION_1203, PREISVERSION_1211, PREISVERSION_1219, preisversion, websitePreise } from "../server/lib/preise.mjs";
import { preis, preisAnteilig, baueRechnung, betreiberSicht } from "../src/lib/fachlogik.js";
import { preisFuer, stufenFuer, paketkosten } from "../src/stufen.js";
import { standortzuschlaege, standortZuschlag } from "../src/standorte.js";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { PAKETE_ROH } from "../server/lib/paketliste.mjs";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const MONAT = "2027-03";
const FREI = Object.freeze(Object.fromEntries(["sicherheit", "pflege", "klinik", "industrie"].map((id) =>
  [id, { stufe: "buchbar", datum: "2026-12-01", von: "Betreiber (Gegenprobe)", nachweis: "Prüfung" }])));

/** Betrieb mit `groessen` = Personen je Standort (synthetisch) und `planer` Planer-Zugängen im ersten Standort. */
function betrieb({ tarif, version, groessen, planer, pakete = [], extra = {}, preisgestaltung = {} }) {
  const standorte = groessen.map((_, i) => ({ id: `s${i + 1}`, name: `Standort ${i + 1}` }));
  const einheiten = groessen.map((_, i) => ({ id: `e${i + 1}`, standortId: `s${i + 1}` }));
  const personen = [];
  groessen.forEach((n, i) => {
    for (let k = 0; k < n; k++) {
      const rolle = i === 0 && k < planer ? "planer" : "mitarbeiter";
      personen.push({ id: `p${i}-${k}`, rolle, status: "aktiv", eintritt: "2024-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: `e${i + 1}` }] });
    }
  });
  return { id: "m-gleichlauf", name: "Haus (synthetisch)", status: "aktiv", tarif, standorte, einheiten, dienstarten: [], personen, abweichungen: {},
    pakete, seit: "2026-01-01", preisgestaltung, preisversion: version, preisversionZustimmungen: [], ...extra };
}
const db = { tarife: [], mandanten: [] };
const FAELLE = [
  { groessen: [10], planer: 1 }, { groessen: [60, 20], planer: 4 }, { groessen: [200, 90, 30, 10, 60], planer: 6 },
  { groessen: [120, 120, 120, 120, 45, 45, 80], planer: 9 }, { groessen: [100, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15], planer: 8 },
];
const PAKETFAELLE = [[], ["industrie"], ["pflege", "klinik"], ["sicherheit", "pflege", "klinik", "industrie"]];

describe("preis() = preisRechnen() (Betreiberkonsole und Abrechnung)", () => {
  for (const version of [ALTE_PREISVERSION, PREISVERSION_1203, PREISVERSION_1219])
    it(`Version ${version}: alle Tarife, Standort-, Planer- und Paketfälle`, () => {
      for (const tarif of ["basis", "pro", "enterprise"]) for (const f of FAELLE) for (const pakete of PAKETFAELLE) {
        const m = betrieb({ tarif, version, ...f, pakete });
        const p = preis(db, m, MONAT);
        /* ohne Betreibergrund und Freigabe ist heute kein Paket berechenbar (Zustand < 5) */
        const q = preisRechnen(version, { tarif, planer: f.planer, standortPersonen: f.groessen, pakete, berechenbar: () => false });
        expect(p.preisversion).toBe(version);
        expect(p.tarifwert, `${version} ${tarif} ${JSON.stringify(f)} ${pakete}`).toBe(q.zwischensumme);
        expect(p.gesamt).toBe(q.gesamt);
        expect(p.grund).toBe(preisversion(version).tarife.find((t) => t.id === tarif).grund);
        expect(p.kontaktEmpfohlen).toBe(q.individuellesAngebot);
        expect(p.summeStandorte).toBe(q.posten.filter((x) => x.art === "standort").reduce((a, x) => a + x.betrag, 0));
        expect(p.summePlaner).toBe((q.posten.find((x) => x.art === "planer") || { betrag: 0 }).betrag);
      }
    });
});

describe("preisFuer() (Rechner) = preisRechnen() = Website-Ableitung", () => {
  it("jede Version, jeder Tarif, alle Fälle, alle Pakete buchbar (Angebot)", () => {
    for (const version of [ALTE_PREISVERSION, PREISVERSION_1203, PREISVERSION_1219])
      for (const stufe of stufenFuer(version)) for (const f of FAELLE) for (const pakete of PAKETFAELLE) {
        const r = preisFuer(stufe, f.planer, f.groessen, pakete, BRANCHENMODULE, FREI);
        const q = preisRechnen(version, { tarif: stufe.id, planer: f.planer, standortPersonen: f.groessen, pakete });
        expect(r.gesamt).toBe(q.gesamt);
        expect(r.summePakete).toBe(q.posten.filter((x) => x.art === "paket").reduce((a, x) => a + x.betrag, 0));
        expect(r.kontaktEmpfohlen).toBe(q.individuellesAngebot);
        expect(paketkosten(pakete, stufe.paketeFrei, BRANCHENMODULE, FREI, false, undefined, version).summe).toBe(r.summePakete);
      }
  });
  it("der Rechner nimmt Zahlen aus der Version, nicht aus der übergebenen Stufe (db.tarife-Kopie bestimmt nichts)", () => {
    const stufe = { ...stufenFuer(PREISVERSION_1219)[0], grund: 1, planerInklusive: 99, paketeFrei: 9 };
    expect(preisFuer(stufe, 3, [10]).gesamt).toBe(79 + 1 * 25);
    const stufe27 = { ...stufenFuer(AKTUELLE_PREISVERSION)[0], grund: 1, planerInklusive: 99, paketeFrei: 9 };
    expect(preisFuer(stufe27, 3, [10, 10]).gesamt).toBe(89 + 29 + 49);
  });
  it("Standortzuschläge der Anzeige = Preisquelle, je Version", () => {
    for (const version of [ALTE_PREISVERSION, PREISVERSION_1211])
      for (const n of [0, 14, 15, 40, 41, 80, 81, 150, 151]) {
        const q = preisRechnen(version, { tarif: "basis", planer: 1, standortPersonen: [999, n] });
        expect(standortZuschlag(n, version)).toBe(q.posten.find((x) => x.art === "standort").betrag);
      }
    expect(standortzuschlaege([50, 20, 5], 1, PREISVERSION_1211).summe).toBe(29 + 0);
    expect(standortzuschlaege([50, 20, 5], 1, PREISVERSION_1219).summe).toBe(0);
    expect(standortzuschlaege([50, 20, 5], 1, AKTUELLE_PREISVERSION).summe).toBe(98);
  });
  it("Website-Ableitung nennt dieselben Zahlen wie die Version", () => {
    const w = websitePreise({}, () => 3);
    const v = preisversion(AKTUELLE_PREISVERSION);
    expect(w.tarife.liste.map((t) => t.grund)).toEqual(v.tarife.filter((t) => t.id !== "individual").map((t) => t.grund));
    expect(w.individual.grund).toBe(v.tarife.find((t) => t.id === "individual").grund);
    expect(w.standortStaffel.liste.map((b) => b.zuschlag)).toEqual(v.standortStaffel.map((b) => b.zuschlag));
    expect(w.rabatte.jahresvorauszahlungProzent).toBe(v.rabatte.jahresvorauszahlungProzent);
  });
});

describe("Rabattfälle über preis(), preisAnteilig() und baueRechnung()", () => {
  const f = { groessen: [60, 20, 10], planer: 4 };
  const m = (preisgestaltung, extra = {}, tarif = "pro", version = PREISVERSION_1211) => betrieb({ tarif, version, ...f, preisgestaltung, extra });
  const liste = preisRechnen(PREISVERSION_1211, { tarif: "pro", planer: 4, standortPersonen: f.groessen }).zwischensumme;
  const netto = (prozent) => Math.round((liste - Math.round(liste * prozent) / 100) * 100) / 100;

  it("ohne Anlass: Listenpreis", () => {
    const p = preis(db, m({}), MONAT);
    expect([p.gesamt, p.gestaltung.rabatt, p.gestaltung.rabattArt]).toEqual([liste, 0, null]);
  });
  it("Jahresvorauszahlung 15 % nur in den zwölf Monaten ab Beginn; danach regulär (Nr. 66)", () => {
    const g = { jahresvorauszahlung: { ab: "2027-03-01" } };
    expect(preis(db, m(g), "2027-03").gesamt).toBe(netto(15));
    expect(preis(db, m(g), "2028-02").gesamt).toBe(netto(15));
    expect(preis(db, m(g), "2028-03").gesamt).toBe(liste);
    expect(preis(db, m(g), "2027-02").gesamt).toBe(liste);
    expect(preis(db, m(g), "2027-03").gestaltung).toMatchObject({ rabatt: 0.15, rabattArt: "jahresvorauszahlung" });
    /* Bestand unter 2026-12-03: weiter 10 % */
    expect(preis(db, m(g, {}, "pro", PREISVERSION_1203), "2027-03").gesamt).toBe(netto(10));
    /* Altversion kennt keinen Jahresrabatt */
    expect(preis(db, m(g, {}, "pro", ALTE_PREISVERSION), "2027-03").gestaltung.rabatt).toBe(0);
  });
  it("Pilotrabatt 20 % in zwölf Vertragsmonaten, höher als Jahresrabatt (nicht kombiniert)", () => {
    const g = { pilotrabatt: { nummer: 2, seit: "2027-03-01" }, jahresvorauszahlung: { ab: "2027-03-01" } };
    expect(preis(db, m(g), "2027-03").gesamt).toBe(netto(20));
    expect(preis(db, m(g), "2027-03").gestaltung.rabattArt).toBe("pilot");
    expect(preis(db, m(g), "2028-03").gesamt).toBe(liste);
    expect(preis(db, m({ pilotrabatt: { nummer: 11, seit: "2027-03-01" } }), "2027-03").gesamt).toBe(liste);
  });
  it("vereinbarter Nachlass (rabattGrund) konkurriert mit Standardrabatten: der höchste gilt", () => {
    expect(preis(db, m({}, { rabattGrund: 0.2 }), MONAT).gesamt).toBe(netto(20));
    expect(preis(db, m({ jahresvorauszahlung: { ab: "2027-01-01" } }, { rabattGrund: 0.1 }), MONAT).gesamt).toBe(netto(15));
    expect(preis(db, m({ jahresvorauszahlung: { ab: "2027-01-01" } }, { rabattGrund: 0.3 }), MONAT).gesamt).toBe(netto(30));
    expect(preis(db, m({}, { rabattGrund: 1.7 }), MONAT).gesamt).toBe(0);
  });
  it("Sonderpreis ersetzt die Rechnung; Standardrabatte kommen nicht hinzu; frei und Aussetzung setzen null", () => {
    const sp = { sonderpreis: { betrag: 500 }, jahresvorauszahlung: { ab: "2027-01-01" } };
    expect(preis(db, m(sp), MONAT).gesamt).toBe(500);
    expect(preis(db, m(sp, { rabattGrund: 0.1 }), MONAT).gesamt).toBe(450);
    expect(preis(db, m({ jahresvorauszahlung: { ab: "2027-01-01" }, aussetzungen: [{ von: "2027-03", bis: "2027-03", grund: "Pause" }] }), "2027-03")
      .gestaltung.ausgesetzt).not.toBeNull();
    const pa = preisAnteilig(db, m({ jahresvorauszahlung: { ab: "2027-01-01" }, freiBis: "2027-03-31" }), "2027-03");
    expect([pa.gesamt, pa.wirksam]).toEqual([0, 0]);
  });
  it("Intelligence: nur mit ausdrücklicher Zustimmung, nie rabattiert, Zusatzcredits nur im gebuchten Monat", () => {
    const zu = { von: "Leitung (synthetisch)", datum: "2027-02-20" };
    const g = { jahresvorauszahlung: { ab: "2027-01-01" },
      intelligence: { tarif: "plus", ab: "2027-03", zustimmung: zu, zusatzpakete: [{ monat: "2027-03", anzahl: 2, zustimmung: { von: "Leitung (synthetisch)", datum: "2027-03-02" } }] } };
    const p = preis(db, m(g), "2027-03");
    expect(p.tarifwert).toBe(liste + 39 + 30);
    expect(p.gesamt).toBe(Math.round((netto(15) + 69) * 100) / 100);
    expect(preis(db, m(g), "2027-04").tarifwert).toBe(liste + 39);
    expect(preis(db, m(g), "2027-02").tarifwert).toBe(liste);
    const ohneZustimmung = { intelligence: { tarif: "plus", ab: "2027-03" } };
    expect(preis(db, m(ohneZustimmung), "2027-03").tarifwert).toBe(liste);
  });
  it("B-1: ein Sonderpreis verschluckt gebuchte Intelligence und Zusatzcredits nicht (nie rabattiert, eigene Rechnungszeilen)", () => {
    const zu = { von: "Leitung (synthetisch)", datum: "2027-02-20" };
    const intel = { tarif: "plus", ab: "2027-03", zustimmung: zu, zusatzpakete: [{ monat: "2027-03", anzahl: 1, zustimmung: { von: "Leitung (synthetisch)", datum: "2027-03-02" } }] };
    const mm = betrieb({ tarif: "pro", version: PREISVERSION_1219, groessen: [20], planer: 3, preisgestaltung: { sonderpreis: { betrag: 100, bezeichnung: "Rahmenvertrag" }, intelligence: intel } });
    const d = { ...db, betreiber: { steuersatz: 19, zahlungsziel: 14 }, mandanten: [mm] };
    expect(preis(db, mm, "2027-03").gesamt).toBe(100 + 39 + 15);
    expect(preis(db, mm, "2027-04").gesamt).toBe(100 + 39);
    const rg = baueRechnung(d, mm, "2027-03");
    expect(rg.netto).toBe(154);
    const text = rg.positionen.map((x) => x.text).join("|");
    expect(text).toMatch(/Intelligence Plus/);
    expect(text).toMatch(/Zusatzcredits \(500 Credits\)/);
    expect(rg.positionen.find((x) => x.text === "Rahmenvertrag").betrag).toMatch(/100,00/);
    /* der vereinbarte Nachlass wirkt nur auf den Sonderpreis, nicht auf Intelligence */
    const mn = { ...mm, rabattGrund: 0.1 };
    expect(preis(db, mn, "2027-03").gesamt).toBe(90 + 54);
    /* frei: alles 0, keine negative Sonderpreiszeile */
    const mf = { ...mm, preisgestaltung: { ...mm.preisgestaltung, freiBis: "2027-03-31" } };
    expect(preisAnteilig(db, mf, "2027-03").gesamt).toBe(0);
  });
  it("C-2: ein Nachlass mit Nachkommastelle wird mit ihr angezeigt (12,3 % statt 12 %)", () => {
    const mm = m({}, { rabattGrund: 0.123 });
    const d = { ...db, betreiber: { steuersatz: 19, zahlungsziel: 14 }, mandanten: [mm] };
    expect(baueRechnung(d, mm, "2027-03").positionen.map((x) => x.betrag).join("|")).toMatch(/−12,3 %/);
    const g = { ...mm, rabattGrund: 0.15 };
    expect(baueRechnung({ ...d, mandanten: [g] }, g, "2027-03").positionen.map((x) => x.betrag).join("|")).toMatch(/−15 %/);
  });
  it("baueRechnung/preisAnteilig: Betrag der Rechnung = Preisquelle, Nachlasszeile mit Satz", () => {
    const mm = m({ jahresvorauszahlung: { ab: "2027-01-01" } });
    const d = { ...db, betreiber: { steuersatz: 19, zahlungsziel: 14 }, mandanten: [mm] };
    const rg = baueRechnung(d, mm, "2027-03");
    expect(rg.netto).toBe(netto(15));
    expect(rg.positionen.map((x) => x.betrag).join("|")).toMatch(/−15 %/);
    expect(rg.positionen.find((x) => /Nachlass|Jahres/.test(x.text)).text).toMatch(/Jahresvorauszahlung/);
    expect(betreiberSicht(d, mm).preis.rechnung.version).toBe(PREISVERSION_1211);
  });
});

describe("keine zweite Rechnung im Quelltext", () => {
  it("preis() und preisFuer() rechnen nicht selbst: kein Grundpreis + Planer + Standorte im Code, nur preisRechnen", () => {
    const f = lies("src/lib/fachlogik.js");
    const preisQuelle = f.slice(f.indexOf("export function preis(db, m, ym = null, optionen = {})"), f.indexOf("export function betreiberSicht"));
    expect(preisQuelle).toMatch(/preisRechnen\(versionId/);
    expect(preisQuelle).not.toMatch(/zusatzPlaner\s*\*|standortzuschlaege\(|gewaehlt\.grund \+/);
    const s = lies("src/stufen.js");
    const pf = s.slice(s.indexOf("export function preisFuer"), s.indexOf("export function passendeStufe") > 0 ? s.indexOf("export function passendeStufe") : undefined);
    expect(pf).toMatch(/preisRechnen\(versionId/);
    expect(pf).not.toMatch(/zusatzPlaner\s*\*|stufe\.grund \+/);
    expect(lies("src/standorte.js")).toMatch(/standortZuschlagFuer\(/);
    expect(lies("src/standorte.js")).not.toMatch(/STANDORT_BAENDER\.find/);
  });
});
