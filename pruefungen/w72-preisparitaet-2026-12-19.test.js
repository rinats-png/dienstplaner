/* ==========================================================================
   W72-PREISPARITAET-2026-12-19 — Verbindlicher Regressions-, Grenzfall- &
   Schichten-Paritätstest für Preisversion 2026-12-19 (V3 § 10 & § 11).

   Prüft:
     1. Externer Regressionstest: 1 Planer, 3 Standorte à 45 MA -> Enterprise 379 € netto/Monat
        (historisch 2026-12-11: 69 + 49 + 49 = 167 €, Differenz +212 €).
     2. Alle 14 Grenzfälle (99/100/101 MA, 199/200/201 MA, 2 St. 100+100 vs. 101+99,
        3 St. 45+45+45, 4 St./500 MA, 501 MA, 5 St., 15 vs. 16 gezählte Planer inkl.
        1. Betriebsleiter frei, Enterprise alle 4 Pakete, unterschiedliche Inklusivwahlen,
        Jahresvorauszahlung 10 %, Pilotkunden 20 %, individuelle Zusatzrabatte).
     3. Bytegenaue Unveränderlichkeit historischer Preisversionen (2026-11-24, 2026-12-03, 2026-12-11).
     4. Schichtenparität: Server <-> Website (preise.json, tarife-vorschau.json, site.js-Rechner,
        preise.html, faq.html, index.html, branchen.html) <-> App (stufen.js) <-> Betreiberkonsole
        <-> Angebotsrechner (grosskunden.mjs) <-> Rechnung <-> PDF <-> HTML <-> Testrechnung.
     5. Sicherheits-/Freigabesperren: Online-Buchung, Rechtsfreigabe & Selbstbuchung bleiben deaktiviert;
        0 see-*.webp, keine widersprüchlichen Buchbarkeits-Aussagen.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  PREISVERSIONEN,
  ALTE_PREISVERSION,
  PREISVERSION_1203,
  PREISVERSION_1211,
  PREISVERSION_1219,
  AKTUELLE_PREISVERSION,
  preisversion,
  preisRechnen,
  passenderTarif,
  tarifWechselVorschau,
  jahresVorauszahlungBerechnen,
  jahresUpgradeDifferenzBerechnen,
} from "../server/lib/preise.mjs";
import {
  STUFEN,
  stufenFuer,
  passendeStufe,
  preisFuer,
} from "../src/stufen.js";
import { BetreiberTarife } from "../src/ansichten/betreiber-tarife.jsx";
import { Mandantenrechner } from "../src/ansichten/mandantenrechner.jsx";
import { angebotRechnen } from "../server/funktionen/grosskunden.mjs";
import { rechnungenPruefen } from "../server/lib/rechnungsausgang.mjs";
import { testrechnungSummenBerechnen } from "../server/lib/testrechnung-html.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import { baueRechnung, rechnungHTML, rechnungPDF, BETREIBER_LEER } from "../src/lib/fachlogik.js";
import { VERSION } from "../src/migration.js";
import { pythonFinden, websiteBauen, WEBSITE_QUELLE } from "../e2e/website.mjs";

const WURZEL = resolve(import.meta.dirname, "..");
const sha256 = (o) => createHash("sha256").update(JSON.stringify(o)).digest("hex");
const lesen = (wurzel, rel) => readFileSync(join(wurzel, rel), "utf8");

function pdfTexte(bytes) {
  return Buffer.from(bytes).toString("latin1");
}

function websiteRechner(js) {
  const a = js.indexOf("  var STUFEN = ");
  const b = js.indexOf('  var form = document.getElementById("preisrechner");');
  if (a < 0 || b < 0) throw new Error("Rechenblock in site.js nicht gefunden");
  return new Function(`${js.slice(a, b)}\nreturn {STUFEN, BAENDER, ZUSATZ_PLANER, preisFuer, passendeStufe, paketkosten};`)();
}

const betreiberMuster = () => ({
  ...BETREIBER_LEER,
  firma: "CENTRIC Testbetreiber GmbH",
  anschrift: "Testweg 1\n12345 Musterstadt",
  ustId: "DE123456789",
  iban: "DE89370400440532013000",
  steuersatz: 19,
  zahlungsziel: 14,
});

const mandantMuster = (extra = {}) => ({
  id: "m-w72",
  name: "Synthetik Betrieb GmbH",
  branche: "sicherheit",
  status: "aktiv",
  seit: "2026-01-01",
  kontakt: "kunde@example.invalid",
  anschrift: "Beispielstr. 5\n54321 Testort",
  tarif: "enterprise",
  preisversion: PREISVERSION_1219,
  preisversionZustimmungen: [],
  rabattGrund: 0,
  pakete: [],
  paketZustimmungen: [],
  paketGrundlage: [],
  preisgestaltung: {},
  standorte: [{ id: "s1", name: "S1" }, { id: "s2", name: "S2" }, { id: "s3", name: "S3" }],
  einheiten: [
    { id: "e1", name: "E1", standortId: "s1" },
    { id: "e2", name: "E2", standortId: "s2" },
    { id: "e3", name: "E3", standortId: "s3" },
  ],
  personen: [],
  ...extra,
});

const dbLeer = () => ({
  version: VERSION,
  stand: 1,
  betreiber: betreiberMuster(),
  tarife: [],
  protokoll: [],
  rechnungen: [],
  mandanten: [],
});

const zust = (paket, preis) => ({
  paket,
  preis,
  datum: "2026-11-15",
  von: "Leitung (synthetisch)",
  intervall: "monatlich",
});

describe("W72 Preisversion 2026-12-19: Bestandsschutz historischer Versionen", () => {
  it("2026-12-19 ist AKTUELLE_PREISVERSION; 2026-11-24, 2026-12-03 & 2026-12-11 bleiben bytegenau unverändert", () => {
    expect(AKTUELLE_PREISVERSION).toBe("2026-12-19");
    expect(PREISVERSION_1219).toBe("2026-12-19");
    expect(PREISVERSION_1211).toBe("2026-12-11");
    expect(sha256(PREISVERSIONEN[ALTE_PREISVERSION])).toBe("5cfe8706e98aec680abfcdb5614077aba6acbb50daac1b9356389771a9ded60e");
    expect(sha256(PREISVERSIONEN[PREISVERSION_1203])).toBe("293c3f93d5cd4838f73307746f2e1b68fab5a10cb14f46b0c8ee91b78fb00e45");
    expect(sha256(PREISVERSIONEN[PREISVERSION_1211])).toBe("ba7126784333e61b81837fab2f8371b5fb606c2f4ab98a5caf34ad0d1b1230d5");
  });
});

describe("W72 Verbindlicher externer Regressionstest & alle 14 Grenzfälle", () => {
  it("Regression: 1 Planer, 3 Standorte à 45 MA, keine Extras/Rabatte -> Enterprise 379 € netto (alt 167 €, Differenz +212 €)", () => {
    const neuTarif = passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [45, 45, 45] });
    expect(neuTarif.tarif).toBe("enterprise");
    expect(neuTarif.individuellesAngebot).toBe(false);

    const neuRechnung = preisRechnen(PREISVERSION_1219, {
      tarif: neuTarif.tarif,
      planer: 1,
      standortPersonen: [45, 45, 45],
    });
    expect(neuRechnung.gesamt).toBe(379);
    expect(neuRechnung.posten.filter((p) => p.art === "standort")).toEqual([]);

    const altRechnung = preisRechnen(PREISVERSION_1211, {
      tarif: "basis",
      planer: 1,
      standortPersonen: [45, 45, 45],
    });
    expect(altRechnung.gesamt).toBe(167);
    expect(neuRechnung.gesamt - altRechnung.gesamt).toBe(212);
  });

  it("alle 14 Tarif- & Rabatt-Grenzfälle nach § 11", () => {
    // 1–3: 99 / 100 / 101 MA an 1 Standort
    expect(passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [99] }).tarif).toBe("basis");
    expect(passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [100] }).tarif).toBe("basis");
    expect(passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [101] }).tarif).toBe("pro");

    // 4–6: 199 / 200 / 201 MA an 1 Standort
    expect(passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [199] }).tarif).toBe("pro");
    expect(passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [200] }).tarif).toBe("pro");
    expect(passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [201] }).tarif).toBe("enterprise");

    // 7: 2 Standorte 100+100 -> Business 199 € vs. 101+99 -> Enterprise 379 €
    expect(passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [100, 100] }).tarif).toBe("pro");
    expect(passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [101, 99] }).tarif).toBe("enterprise");
    expect(tarifWechselVorschau(
      { tarif: "pro", preisversion: PREISVERSION_1219 },
      { standortPersonen: [100, 100] },
      { stichtag: "2026-12-19" },
    ).wechselErforderlich).toBe(false);
    const vorschau101 = tarifWechselVorschau(
      { tarif: "pro", preisversion: PREISVERSION_1219 },
      { standortPersonen: [101, 99] },
      { stichtag: "2026-12-19" },
    );
    expect(vorschau101.wechselErforderlich).toBe(true);
    expect(vorschau101.zielTarif).toBe("enterprise");
    expect(vorschau101.monatlichePreisdifferenz).toBe(180);

    // 8: 3 Standorte 45+45+45 -> Enterprise 379 €
    const d3 = passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [45, 45, 45] });
    expect(d3.tarif).toBe("enterprise");
    expect(preisRechnen(PREISVERSION_1219, { tarif: d3.tarif, planer: 1, standortPersonen: [45, 45, 45] }).gesamt).toBe(379);

    // 9: 4 Standorte / 500 MA -> Enterprise 379 €
    const s4 = passenderTarif(PREISVERSION_1219, { planer: 6, standortPersonen: [125, 125, 125, 125] });
    expect(s4.tarif).toBe("enterprise");
    expect(s4.individuellesAngebot).toBe(false);
    expect(preisRechnen(PREISVERSION_1219, { tarif: s4.tarif, planer: 6, standortPersonen: [125, 125, 125, 125] }).gesamt).toBe(379);

    // 10: 501 MA -> Individuelles Angebot
    const m501 = passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [125, 125, 125, 126] });
    expect(m501.individuellesAngebot).toBe(true);
    expect(m501.tarif).toBe("individuell");

    // 11: 5 Standorte -> Individuelles Angebot
    const s5 = passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [10, 10, 10, 10, 10] });
    expect(s5.individuellesAngebot).toBe(true);
    expect(s5.tarif).toBe("individuell");

    // 12: 15 vs. 16 gezählte Planer (1. Betriebsleiter zusätzlich inklusive!)
    const p15 = preisRechnen(PREISVERSION_1219, { tarif: "enterprise", planer: 15, betriebsleiter: 1, standortPersonen: [100] });
    expect(p15.individuellesAngebot).toBe(false);
    expect(p15.gesamt).toBe(379 + 9 * 25); // 6 inkl. + 9 zusätzliche = 604 €
    const p16 = preisRechnen(PREISVERSION_1219, { tarif: "enterprise", planer: 15, betriebsleiter: 2, standortPersonen: [100] });
    expect(p16.individuellesAngebot).toBe(true); // 15 + (2 - 1) = 16 gezählte Planer!

    // 13: Enterprise alle 4 Pakete (ohne Auswahl: klinik + sicherheit frei, pflege in klinik, industrie 59 € -> 438 €)
    const eAlle = preisRechnen(PREISVERSION_1219, {
      tarif: "enterprise",
      planer: 6,
      standortPersonen: [100],
      pakete: ["sicherheit", "pflege", "klinik", "industrie"],
    });
    expect(eAlle.gesamt).toBe(438);
    expect(eAlle.posten.filter((p) => p.art === "paket" && p.status === "inklusive").map((p) => p.id).sort())
      .toEqual(["klinik", "sicherheit"]);

    // 14: Unterschiedliche Inklusivwahlen
    const wahlSI = preisRechnen(PREISVERSION_1219, {
      tarif: "enterprise",
      planer: 6,
      standortPersonen: [100],
      pakete: ["sicherheit", "pflege", "klinik", "industrie"],
      inklusivPakete: ["sicherheit", "industrie"],
    });
    expect(wahlSI.gesamt).toBe(379 + 129); // 508 €

    const wahlKI = preisRechnen(PREISVERSION_1219, {
      tarif: "enterprise",
      planer: 6,
      standortPersonen: [100],
      pakete: ["sicherheit", "pflege", "klinik", "industrie"],
      inklusivPakete: ["klinik", "industrie"],
    });
    expect(wahlKI.gesamt).toBe(379 + 79); // 458 €

    // Rabatte: Jahresvorauszahlung 10 %, Pilot 20 %, keine Kombination, individueller Zusatzrabatt schlägt beide
    const rJahr = preisRechnen(PREISVERSION_1219, {
      tarif: "enterprise",
      planer: 6,
      standortPersonen: [100],
      zahlweise: "jahr",
    });
    expect(rJahr.rabatt.art).toBe("jahresvorauszahlung");
    expect(rJahr.rabatt.prozent).toBe(10);
    expect(rJahr.gesamt).toBe(341.1);
    expect(jahresVorauszahlungBerechnen(379).jahresNetto).toBe(4093.2);

    const rPilotUndJahr = preisRechnen(PREISVERSION_1219, {
      tarif: "enterprise",
      planer: 6,
      standortPersonen: [100],
      zahlweise: "jahr",
      pilotrabatt: { seit: "2026-12-01", nummer: 1 },
      stichtag: "2026-12-19",
    });
    expect(rPilotUndJahr.rabatt.art).toBe("pilot");
    expect(rPilotUndJahr.rabatt.prozent).toBe(20);
    expect(rPilotUndJahr.gesamt).toBe(303.2);

    const rInd = preisRechnen(PREISVERSION_1219, {
      tarif: "enterprise",
      planer: 6,
      standortPersonen: [100],
      intelligence: "intelligence", // 19 €, nicht rabattfähig!
      zahlweise: "jahr",
      pilotrabatt: { seit: "2026-12-01", nummer: 1 },
      individuellerRabattProzent: 25,
      stichtag: "2026-12-19",
    });
    expect(rInd.rabatt.art).toBe("individuell");
    expect(rInd.rabatt.prozent).toBe(25);
    expect(rInd.gesamt).toBe(284.25 + 19);
  });

  it("alle 11 unabhängigen §-8-Pflichtreferenzen", () => {
    // 1: 100 MA, 1 St., 2 Pl. = 79 €
    expect(preisRechnen(PREISVERSION_1219, { tarif: passenderTarif(PREISVERSION_1219, { planer: 2, standortPersonen: [100] }).tarif, planer: 2, standortPersonen: [100] }).gesamt).toBe(79);
    // 2: 100 MA, 1 St., 3 Pl. = 104 €
    expect(preisRechnen(PREISVERSION_1219, { tarif: passenderTarif(PREISVERSION_1219, { planer: 3, standortPersonen: [100] }).tarif, planer: 3, standortPersonen: [100] }).gesamt).toBe(104);
    // 3: 60 + 41 MA, 3 Pl., Pflege = 238 €
    expect(passenderTarif(PREISVERSION_1219, { planer: 3, standortPersonen: [60, 41] }).tarif).toBe("pro");
    expect(preisRechnen(PREISVERSION_1219, { tarif: "pro", planer: 3, standortPersonen: [60, 41], pakete: ["pflege"] }).gesamt).toBe(238);
    // 4: 100 + 100 MA = 199 €
    expect(passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [100, 100] }).tarif).toBe("pro");
    expect(preisRechnen(PREISVERSION_1219, { tarif: "pro", planer: 1, standortPersonen: [100, 100] }).gesamt).toBe(199);
    // 5: 101 + 50 MA = 379 €
    expect(passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [101, 50] }).tarif).toBe("enterprise");
    expect(preisRechnen(PREISVERSION_1219, { tarif: "enterprise", planer: 1, standortPersonen: [101, 50] }).gesamt).toBe(379);
    // 6: 201 MA, 1 St. = 379 €
    expect(passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [201] }).tarif).toBe("enterprise");
    expect(preisRechnen(PREISVERSION_1219, { tarif: "enterprise", planer: 1, standortPersonen: [201] }).gesamt).toBe(379);
    // 7: 3 × 45 MA = 379 €
    expect(passenderTarif(PREISVERSION_1219, { planer: 1, standortPersonen: [45, 45, 45] }).tarif).toBe("enterprise");
    expect(preisRechnen(PREISVERSION_1219, { tarif: "enterprise", planer: 1, standortPersonen: [45, 45, 45] }).gesamt).toBe(379);
    // 8: Enterprise alle 4 Pakete ohne Wahl = 438 €
    expect(preisRechnen(PREISVERSION_1219, { tarif: "enterprise", planer: 6, standortPersonen: [100], pakete: ["sicherheit", "pflege", "klinik", "industrie"] }).gesamt).toBe(438);
    // 9: Enterprise Wahl Sicherheit + Industrie mit allen 4 Paketen = 508 €
    expect(preisRechnen(PREISVERSION_1219, { tarif: "enterprise", planer: 6, standortPersonen: [100], pakete: ["sicherheit", "pflege", "klinik", "industrie"], inklusivPakete: ["sicherheit", "industrie"] }).gesamt).toBe(508);
    // 10: Basis Jahresvorauszahlung = 853,20 €
    const basisJahr = jahresVorauszahlungBerechnen(79);
    expect(basisJahr.jahresNetto).toBe(853.2);
    // 11: Wechsel 6 volle Restmonate auf Business = 648 € Differenz (Ganzzahl-Cent, ohne Float-Drift)
    const upgrade6 = jahresUpgradeDifferenzBerechnen(79, 199, 6);
    expect(upgrade6.differenzCent).toBe(64800);
    expect(upgrade6.differenzEuro).toBe(648);
  });
});

describe("W72 Vollständige Parität über alle Schichten", () => {
  it("Server <-> Website (preise.json, tarife-vorschau.json, site.js-Rechner, Seiten) <-> App <-> Betreiberkonsole <-> Angebot <-> Rechnung/PDF/HTML", () => {
    const v = preisversion(PREISVERSION_1219);
    const pj = JSON.parse(readFileSync(join(WEBSITE_QUELLE, "preise.json"), "utf8"));
    const tv = JSON.parse(readFileSync(join(WEBSITE_QUELLE, "tarife-vorschau.json"), "utf8"));

    // 1. preise.json & tarife-vorschau.json paritätisch mit server/lib/preise.mjs
    expect(pj.version).toBe(PREISVERSION_1219);
    expect(pj.tarife.liste.map((t) => t.grund)).toEqual([79, 199, 379]);
    expect(pj.standortStaffel.liste).toEqual([]);
    expect(pj.individuellAb.planer).toBe(16);
    expect(pj.individuellAb.standorte).toBe(5);
    expect(pj.individuellAb.aktiveMitarbeiter).toBe(501);
    expect(pj.rabatte.jahresvorauszahlungProzent).toBe(10);
    expect(pj.rabatte.pilot.prozent).toBe(20);
    expect(pj.einrichtung).toMatchObject({ selbst: 0, persoenlichAb: 199, migration: "nach Angebot" });
    expect(pj.testbetrieb).toMatchObject({ tage: 30, kosten: 0, zahlungsdaten: false, automatischeVerlaengerung: false });
    expect(tv.preisversion).toBe(PREISVERSION_1219);
    expect(tv.buchungAktiv).toBe(false);
    expect(tv.tarife.map((t) => t.grund)).toEqual([79, 199, 379]);

    // 2. App (stufen.js) & Betreiberkonsole
    expect(STUFEN.map((t) => t.grund)).toEqual([79, 199, 379]);
    expect(stufenFuer(PREISVERSION_1211).map((t) => t.grund)).toEqual([69, 159, 299]);
    expect(passendeStufe(1, [45, 45, 45]).id).toBe("enterprise");
    expect(preisFuer(passendeStufe(1, [45, 45, 45]), 1, [45, 45, 45]).gesamt).toBe(379);
    expect(passendeStufe(1, [100, 100]).id).toBe("pro");
    expect(passendeStufe(1, [101, 99]).id).toBe("enterprise");

    const btHtml = renderToStaticMarkup(h(BetreiberTarife, { db: dbLeer() }));
    expect(btHtml).toContain("2026-12-19");
    expect(btHtml).toContain("79,00");
    expect(btHtml).toContain("199,00");
    expect(btHtml).toContain("379,00");
    expect(btHtml).toContain("keine zusätzlichen Standortpauschalen");
    expect(btHtml).not.toContain("TODO_BETREIBERAUFTRAG_2026_12_19");

    const mrHtml = renderToStaticMarkup(h(Mandantenrechner, { db: dbLeer() }));
    expect(mrHtml).toContain("2026-12-19");
    expect(mrHtml).toContain("199,00");
    expect(mrHtml).toContain("379,00");

    // 3. Angebotsrechner (grosskunden.mjs)
    const ang3x45 = angebotRechnen({
      preisversion: PREISVERSION_1219,
      tarif: "enterprise",
      planer: 1,
      standortPersonen: [45, 45, 45],
      pakete: ["klinik", "pflege", "sicherheit", "industrie"],
      inklusivPakete: ["sicherheit", "industrie"],
    });
    expect(ang3x45.ok).toBe(true);
    expect(ang3x45.berechnung.gesamtNetto).toBe(379 + 129); // 508 €

    // 4. Rechnung + PDF + HTML + Testrechnung
    const mE = mandantMuster({
      tarif: "enterprise",
      preisversion: PREISVERSION_1219,
      pakete: ["klinik", "pflege", "sicherheit", "industrie"],
      paketZustimmungen: [
        zust("klinik", v.pakete.klinik),
        zust("pflege", v.pakete.pflege),
        zust("sicherheit", v.pakete.sicherheit),
        zust("industrie", v.pakete.industrie),
      ],
    });
    const rE = baueRechnung({ betreiber: betreiberMuster() }, mE, "2026-12");
    expect([rE.netto, rE.steuer, rE.brutto]).toEqual([438, 83.22, 521.22]);
    const pruefE = rechnungenPruefen([rE], [], { mandanten: [mE], heute: "2026-12-19", jetzt: "2026-12-19T10:00:00Z" });
    expect(pruefE.fehler).toBeUndefined();
    expect(rechnungHTML(rE)).toContain("521,22");
    expect(pdfTexte(rechnungPDF(rE))).toContain("521,22");

    const tr = testrechnungSummenBerechnen({
      positionen: [
        { text: "Grundtarif Enterprise", art: "grundtarif", betragEuro: 379 },
        { text: "Branchenpaket Klinik", art: "paket", paketId: "klinik", betragEuro: 129 },
        { text: "Branchenpaket Pflege", art: "paket", paketId: "pflege", betragEuro: 39 },
      ],
    });
    expect(tr.nettoEuro).toBe(508);

    // 5. Gebaute Website: Rechner, Preisblatt, FAQ, Materialparität & Sicherheits-Sperren
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(FREIGEGEBENER_STAND).toBeNull();
    const w = websiteBauen(pythonFinden());
    try {
      const js = lesen(w, "assets/site.js");
      const R = websiteRechner(js);
      expect(R.BAENDER).toEqual([]);
      expect(R.passendeStufe(1, [45, 45, 45]).id).toBe("enterprise");
      expect(R.preisFuer(R.passendeStufe(1, [45, 45, 45]), 1, [45, 45, 45], []).gesamt).toBe(379);
      expect(R.passendeStufe(1, [100, 100]).id).toBe("pro");
      expect(R.preisFuer(R.passendeStufe(1, [100, 100]), 1, [100, 100], []).gesamt).toBe(199);
      expect(R.passendeStufe(1, [101, 99]).id).toBe("enterprise");
      expect(R.preisFuer(R.passendeStufe(1, [101, 99]), 1, [101, 99], []).gesamt).toBe(379);
      expect(R.preisFuer(R.passendeStufe(1, [125, 125, 125, 126]), 1, [125, 125, 125, 126], []).kontakt).toBe(true);
      expect(R.preisFuer(R.passendeStufe(1, [10, 10, 10, 10, 10]), 1, [10, 10, 10, 10, 10], []).kontakt).toBe(true);
      expect(R.preisFuer(R.passendeStufe(16, [100]), 16, [100], []).kontakt).toBe(true);

      const allePakete = [
        { id: "sicherheit", preis: 79 },
        { id: "pflege", preis: 39 },
        { id: "klinik", preis: 129 },
        { id: "industrie", preis: 59 },
      ];
      // 1 Standort, 100 MA -> Basis (79 + 4×25 Planer + 129 + 79 + 59 Pakete = 446 €)
      expect(R.preisFuer(R.passendeStufe(6, [100]), 6, [100], allePakete).gesamt).toBe(446);
      // 2 Standorte à 125 MA (250 MA) -> Enterprise (379 + 59 = 438 €, klinik+sicherheit inkl., pflege in klinik)
      expect(R.passendeStufe(6, [125, 125]).id).toBe("enterprise");
      expect(R.preisFuer(R.passendeStufe(6, [125, 125]), 6, [125, 125], allePakete).gesamt).toBe(438);

      const preiseHtml = lesen(w, "preise.html");
      const faqHtml = lesen(w, "faq.html");
      const css = lesen(w, "assets/style.css");
      for (const s of ["79 €", "199 €", "379 €", "10 %", "20 %", "501", "25 €"]) {
        expect(preiseHtml, `preise.html enthält ${s}`).toContain(s);
        expect(faqHtml, `faq.html enthält ${s}`).toContain(s);
      }
      expect(preiseHtml).toContain("Geplantes Angebot zum Kundenstart");
      expect(preiseHtml).not.toContain("Alle Branchenpakete sind buchbar");
      expect(preiseHtml).not.toContain("noch nicht allgemein buchbar");
      expect(faqHtml).toContain("Geplantes Angebot zum Kundenstart");
      expect(css).not.toMatch(/see-(hell|dunkel)\.webp/);
    } finally {
      rmSync(w, { recursive: true, force: true });
    }
  });
});
