/* ==========================================================================
   B-08 / M22-NEW-D09 — Branchenpakete-Register 2027 (4 Z5 + 2 Aliase + 17 Z1):
   Katalog-/Preis-/Alias-/Z1-Parität, fail-closed Selbstbuchung & Rechnung,
   dynamische Anzeigenamen und UI-Statuskennzeichnung (ohne D-20-Freigabe).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { AKTUELLE_PREISVERSION, PREISVERSION_1219, PREISVERSION_2027, preisversion } from "../server/lib/preise.mjs";
import {
  PAKET_FREIGABEN,
  PAKET_MERKMALE,
  istPaketAlias,
  kanonischesPaket,
  paketBekannt,
  paketBuchbar,
  paketZubuchenErlaubt,
  paketZustand,
  pruefePaketFreigaben,
} from "../server/lib/paketstand.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { BRANCHE_ZU_PAKET, PAKET_ANZEIGENAMEN } from "../server/lib/tarifempfehlung.mjs";
import { postenAusPreisRechnung, rabattKurztextAusErgebnis } from "../server/lib/rabatt-abrechnung.mjs";
import {
  SELBSTBUCHUNG_FREIGEGEBEN,
  buchungRechnen,
  buchungsAngebot,
  monatsRechnung,
} from "../server/lib/selbstbuchung.mjs";
import { RECHNUNG_CODE, rechnungenPruefen } from "../server/lib/rechnungsausgang.mjs";
import { KaufmaennischKonsole } from "../src/komponenten/kaufmaennisch-konsole.jsx";
import { SelbstbuchungKarte } from "../src/ansichten/lohnfreigabe-freigaben.jsx";

const WURZEL = path.resolve(import.meta.dirname, "..");
const Z5_KANONISCH = ["sicherheit", "pflege", "klinik", "industrie"];
const ALIAS_PAARE = {
  pflegeeinrichtungen: "pflege",
  krankenhaus: "klinik",
};
/* BE-12 (2026-12-24): 4 neue aktive Pakete in Z3 (technisch verfügbar, Pilot ohne Abrechnung), 13 zurückgestellte Z1-Pakete. */
const Z3_2027_PAKETE = [
  "ambulante_pflege",
  "logistik",
  "werk_objektschutz",
  "komplexe_wechselschicht",
];
const Z1_2027_PAKETE = [
  "gastronomie",
  "hotellerie",
  "einzelhandel",
  "reinigung",
  "veranstaltung",
  "freizeit_sport",
  "transport_verkehr",
  "feuerwehr",
  "krankentransport",
  "leitstellen",
  "rettungsdienst",
  "luftrettung",
  "komplexe_bos",
];
const NICHT_BUCHBAR_2027 = [...Z3_2027_PAKETE, ...Z1_2027_PAKETE];
const ERLAUBTE_PREISE = new Set([49, 99, 149, 199, 249]);

const basisMandant = (extra = {}) => ({
  id: "m-b08",
  name: "B08 Testbetrieb",
  tarif: "basis",
  preisversion: AKTUELLE_PREISVERSION,
  pakete: [],
  paketZustimmungen: [],
  paketGrundlage: [],
  preisgestaltung: {},
  standorte: [{ id: "st-1", name: "Hauptsitz" }],
  einheiten: [{ id: "e-1", name: "Bereich 1", standortId: "st-1" }],
  personen: [{ id: "p-1", status: "aktiv", eintritt: "2026-01-01", rolle: "leitung" }],
  ...extra,
});

const zust = (paket, preis, datum = "2026-12-15") => ({
  paket,
  datum,
  preis,
  intervall: "monatlich",
  von: "Leitung Test",
});

const rechnungBasis = (positionen) => ({
  nummer: "RE-2027-0001",
  art: "rechnung",
  mandantId: "m-b08",
  monat: "2027-01",
  datum: "2027-01-20",
  faellig: "2027-02-03",
  steuersatz: 19,
  netto: 0,
  steuer: 0,
  brutto: 0,
  positionen,
});

describe("B-08 / M22-NEW-D09: Branchenpaket-Register 2027 (4 Z5 + 2 Aliase + 17 Z1)", () => {
  const v27 = preisversion(PREISVERSION_2027);
  const web = JSON.parse(readFileSync(path.join(WURZEL, "website/preise.json"), "utf8"));

  it("Katalog, Kategorien, Preise (49/99/149/199/249 EUR), Aliase & website/preise.json sind deckungsgleich", () => {
    const alleIds = Object.keys(v27.pakete);
    expect(alleIds).toHaveLength(23);
    expect([...Z5_KANONISCH, ...Object.keys(ALIAS_PAARE), ...NICHT_BUCHBAR_2027].sort()).toEqual([...alleIds].sort());

    const katStandard = v27.paketKategorien.standard.ids;
    const katProf = v27.paketKategorien.professional.ids;
    const katSpec = Object.keys(v27.paketKategorien.specialized.preise);
    expect(katStandard).toHaveLength(8);
    expect(katProf).toHaveLength(6);
    expect(katSpec).toHaveLength(7);
    expect([...katStandard, ...katProf, ...katSpec, ...Object.keys(v27.paketAliase)].sort()).toEqual([...alleIds].sort());

    for (const [id, preis] of Object.entries(v27.pakete)) {
      expect(ERLAUBTE_PREISE.has(preis), `${id}=${preis}`).toBe(true);
      const webEintrag = web.pakete.liste.find((x) => x.id === id);
      if (Z1_2027_PAKETE.includes(id)) {
        // Z04 (2026-12-27): 13 zurückgestellte Branchenpakete werden auf der öffentlichen Website nicht mehr angeboten/gelistet.
        expect(webEintrag, `website/preise.json darf Z04 nicht listen: ${id}`).toBeUndefined();
      } else {
        expect(webEintrag, `website/preise.json: ${id}`).toBeTruthy();
        expect(webEintrag.preis, `website Preis ${id}`).toBe(preis);
      }
      expect(Object.hasOwn(PAKET_ANZEIGENAMEN, id), `PAKET_ANZEIGENAMEN: ${id}`).toBe(true);
      expect(Object.hasOwn(BRANCHE_ZU_PAKET, id), `BRANCHE_ZU_PAKET: ${id}`).toBe(true);
    }

    for (const [alias27, alt] of Object.entries(ALIAS_PAARE)) {
      expect(istPaketAlias(alias27)).toBe(true);
      expect(kanonischesPaket(alias27)).toBe(alt);
      expect(v27.paketAliase[alt]).toBe(alias27);
      expect(v27.pakete[alias27]).toBe(v27.pakete[alt]);
      expect(web.pakete.liste.find((x) => x.id === alias27).stufe).toBe("buchbar");
      expect(web.pakete.liste.find((x) => x.id === alt).stufe).toBe("buchbar");
    }

    expect(Object.keys(PAKET_MERKMALE).filter((k) => k !== "kern").sort()).toEqual([...Z5_KANONISCH, ...Z3_2027_PAKETE].sort());
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual([...Z5_KANONISCH, ...Z3_2027_PAKETE].sort());
    expect(pruefePaketFreigaben(PAKET_FREIGABEN, BRANCHENMODULE)).toEqual([]);
  });

  it("4 neue 2027-Pakete in Z5 (NEU-3A/§6, buchbar) + 13 zurückgestellte strikt Z1 (fail-closed ohne D-20)", () => {
    for (const id of Z3_2027_PAKETE) {
      expect(paketBekannt(id), id).toBe(true);
      expect(paketZustand(id), id).toBe(5);
      expect(paketBuchbar(id), id).toBe(true);
      expect(paketZubuchenErlaubt(id, false), `${id} ohne Pilot`).toBe(true);
      expect(paketZubuchenErlaubt(id, true), `${id} im Pilot`).toBe(true);
      expect(web.pakete.liste.find((x) => x.id === id).stufe, `website ${id}`).toBe("buchbar");
      expect(web.pakete.liste.find((x) => x.id === id).alsPreis, `website alsPreis ${id}`).toBe(true);
    }
    for (const id of Z1_2027_PAKETE) {
      expect(paketBekannt(id), id).toBe(false);
      expect(paketZustand(id), id).toBe(1);
      expect(paketBuchbar(id), id).toBe(false);
      expect(paketZubuchenErlaubt(id, false), `${id} ohne Pilot`).toBe(false);
      expect(paketZubuchenErlaubt(id, true), `${id} im Pilot`).toBe(false);
      expect(web.pakete.liste.find((x) => x.id === id), `website Z04 entfernt: ${id}`).toBeUndefined();
      expect(pruefePaketFreigaben({
        [id]: { stufe: "buchbar", datum: "2026-12-23", von: "Test", nachweis: "D-20 fehlt" },
      }, BRANCHENMODULE)).toEqual([`${id}: unbekanntes Paket`]);
    }
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
  });

  it("rabatt-abrechnung.mjs nutzt zentrale PAKET_ANZEIGENAMEN fuer Z5, Aliase und Z1", () => {
    const posten = postenAusPreisRechnung({
      posten: [
        { art: "paket", id: "pflegeeinrichtungen", status: "berechnet", betrag: 49 },
        { art: "paket", id: "krankenhaus", status: "berechnet", betrag: 149 },
        { art: "paket", id: "komplexe_bos", status: "berechnet", betrag: 249 },
      ],
    });
    expect(posten.map((p) => p.text)).toEqual([
      "Branchenpaket Pflegeeinrichtungen",
      "Branchenpaket Krankenhaus / Klinik",
      "Branchenpaket Komplexe BOS",
    ]);
    expect(rabattKurztextAusErgebnis({
      angewendet: [{ art: "aktionspaket", paketId: "krankentransport" }],
    })).toBe("Aktionspaket Krankentransport");
    expect(rabattKurztextAusErgebnis({
      angewendet: [{ art: "aktionspaket", paketId: "pflegeeinrichtungen" }],
    })).toBe("Aktionspaket Pflegeeinrichtungen");
  });

  it("selbstbuchung.mjs behandelt Aliase bidirektional in Rechnung, Buchung, Kündigung und Anzeige", () => {
    const k = { heute: "2027-01-15", von: "Leitung B08", tarifwechsel: true };

    /* Kündigung über Alias stoppt kanonisches Paket in monatsRechnung (und umgekehrt) */
    const mKanonGek = basisMandant({
      pakete: ["pflege"],
      paketZustimmungen: [zust("pflege", 49)],
      preisgestaltung: {
        paketKuendigungen: { pflegeeinrichtungen: { bis: "2027-01", zum: "2027-02", von: "Leitung", datum: "2027-01-10" } },
      },
    });
    expect(monatsRechnung(mKanonGek, "2027-02", "2027-01-15").posten.some((p) => p.art === "paket")).toBe(false);

    const mAliasGek = basisMandant({
      pakete: ["pflegeeinrichtungen"],
      paketZustimmungen: [zust("pflegeeinrichtungen", 49)],
      preisgestaltung: {
        paketKuendigungen: { pflege: { bis: "2027-01", zum: "2027-02", von: "Leitung", datum: "2027-01-10" } },
      },
    });
    expect(monatsRechnung(mAliasGek, "2027-02", "2027-01-15").posten.some((p) => p.art === "paket")).toBe(false);

    /* Gebuchter Alias blockiert Zweitbuchung unter kanonischer ID und ermöglicht Abbestellung */
    const mAliasAktiv = basisMandant({
      pakete: ["pflegeeinrichtungen"],
      paketZustimmungen: [zust("pflegeeinrichtungen", 49)],
    });
    const doppelt = buchungRechnen(mAliasAktiv, { bereich: "paket", zu: "pflege", aktion: "buchen" }, k);
    expect(doppelt.ok).toBe(false);
    expect(doppelt.code).toBe("UNVERAENDERT");

    const kuend = buchungRechnen(mAliasAktiv, { bereich: "paket", zu: "pflege", aktion: "abbestellen" }, k);
    expect(kuend.ok).toBe(true);
    expect(kuend.felder.preisgestaltung.paketKuendigungen.pflege).toMatchObject({ bis: "2027-01", zum: "2027-02" });

    /* Angebot: kein doppeltes Buchen, kein Z1-Paket, saubere Anzeigenamen für Alias-Pakete */
    const ang = buchungsAngebot(mAliasAktiv, k);
    const buchenZu = ang.optionen.filter((o) => o.bereich === "paket" && o.aktion === "buchen").map((o) => o.zu);
    expect(buchenZu).not.toContain("pflege");
    expect(buchenZu).not.toContain("pflegeeinrichtungen");
    for (const pid of Z1_2027_PAKETE) expect(buchenZu).not.toContain(pid);
    for (const pid of Z3_2027_PAKETE) expect(buchenZu).toContain(pid);
    expect(ang.optionen.some((o) => o.bereich === "paket" && o.aktion === "abbestellen" && o.name === "Branchenpaket Pflegeeinrichtungen abbestellen")).toBe(true);

    /* Rücknahme über Alias-Kündigung zeigt lesbaren Namen & Button „Kündigung zurücknehmen“ (P2),
       und blendet Z1-Einträge in paketKuendigungen aus. */
    const angRueck = buchungsAngebot(mAliasGek, k);
    const htmlKarte = renderToStaticMarkup(h(SelbstbuchungKarte, {
      vorgabe: {
        ...angRueck,
        stand: {
          ...angRueck.stand,
          paketKuendigungen: {
            ...angRueck.stand.paketKuendigungen,
            gastronomie: { bis: "2027-01", zum: "2027-02", von: "X", datum: "2027-01-10" },
          },
        },
        historie: [],
      },
    }));
    expect(htmlKarte).toContain("Pflegeeinrichtungen (gekündigt zum 2027-02, aktiv bis 2027-01)");
    expect(htmlKarte).toContain("Kündigung zurücknehmen");
    expect(htmlKarte).not.toContain("Gastronomie (gekündigt");

    /* P1: Rücknahme einer vorgemerkten Kündigung bei Alias-Bestand ohne gültigen Abrechnungsgrund
       behält die Alias-ID in paketZustimmungen und berechnet +49 € statt 0 €. */
    const mAliasOhneGrund = basisMandant({
      pakete: ["pflegeeinrichtungen"],
      paketZustimmungen: [],
      preisgestaltung: {
        paketKuendigungen: { pflegeeinrichtungen: { bis: "2027-01", zum: "2027-02", von: "Leitung", datum: "2027-01-10" } },
      },
    });
    const rueckOhneGrund = buchungRechnen(mAliasOhneGrund, { bereich: "paket", zu: "pflege", aktion: "buchen" }, k);
    expect(rueckOhneGrund.ok).toBe(true);
    expect(rueckOhneGrund.felder.paketZustimmungen).toEqual([
      { paket: "pflegeeinrichtungen", datum: "2027-01-15", preis: 49, intervall: "monatlich", von: "Leitung B08" },
    ]);
    expect(rueckOhneGrund.preisNeu).toBe(rueckOhneGrund.preisAlt + 49);

    /* P2: Neubuchung nach wirksamer Alias-Kündigung (zum <= jetzt) dedupliziert m.pakete,
       und buchungsAngebot zeigt höchstens eine Abbestellen-Option je kanonischer Gruppe. */
    const mAliasAbgelaufen = basisMandant({
      pakete: ["pflegeeinrichtungen"],
      paketZustimmungen: [],
      preisgestaltung: {
        paketKuendigungen: { pflegeeinrichtungen: { bis: "2026-12", zum: "2027-01", von: "Leitung", datum: "2026-12-10" } },
      },
    });
    const neuStart = buchungRechnen(mAliasAbgelaufen, { bereich: "paket", zu: "pflege", aktion: "buchen" }, k);
    expect(neuStart.ok).toBe(true);
    expect(neuStart.felder.pakete).toEqual(["pflege"]);
    expect(neuStart.felder.paketZustimmungen).toEqual([
      { paket: "pflege", datum: "2027-01-15", preis: 49, intervall: "monatlich", von: "Leitung B08" },
    ]);
    expect(neuStart.preisNeu).toBe(neuStart.preisAlt + 49);

    const mDoppelBestand = basisMandant({
      pakete: ["pflegeeinrichtungen", "pflege"],
      paketZustimmungen: [zust("pflegeeinrichtungen", 49)],
    });
    const angDoppel = buchungsAngebot(mDoppelBestand, k);
    expect(angDoppel.optionen.filter((o) => o.bereich === "paket" && o.aktion === "abbestellen")).toHaveLength(1);
  });

  it("rechnungsausgang.mjs sperrt Z1-Pakete, Alias-Duplikate, Alias-Enthaltensein und Alias-Kündigungen fail-closed", () => {
    const baseOpts = { heute: "2027-01-20", jetzt: "2027-01-20T10:00:00.000Z" };

    for (const pid of Z1_2027_PAKETE) {
      const m = basisMandant({ pakete: [pid] });
      const erg = rechnungenPruefen([rechnungBasis([{ text: `Branchenpaket ${pid}`, einzel: "0,00 €", betrag: "0,00 €", paketId: pid, frei: true }])], [], { ...baseOpts, mandanten: [m] });
      expect(erg.fehler?.code, pid).toBe(RECHNUNG_CODE.PAKET);
    }

    const mPflegeDoppelt = basisMandant({
      pakete: ["pflege", "pflegeeinrichtungen"],
      paketZustimmungen: [zust("pflege", 49), zust("pflegeeinrichtungen", 49)],
    });
    const ergDup = rechnungenPruefen([rechnungBasis([
      { text: "Branchenpaket Pflege", einzel: "0,00 €", betrag: "0,00 €", paketId: "pflege", frei: true },
      { text: "Branchenpaket Pflegeeinrichtungen", einzel: "49,00 €", betrag: "49,00 €", paketId: "pflegeeinrichtungen" },
    ])], [], { ...baseOpts, mandanten: [mPflegeDoppelt] });
    expect(ergDup.fehler?.code).toBe(RECHNUNG_CODE.PAKET);

    const mKlinikPflege = basisMandant({
      pakete: ["klinik", "pflegeeinrichtungen"],
      paketZustimmungen: [zust("klinik", 149), zust("pflegeeinrichtungen", 49)],
    });
    const ergEnth = rechnungenPruefen([rechnungBasis([
      { text: "Branchenpaket Pflegeeinrichtungen", einzel: "49,00 €", betrag: "49,00 €", paketId: "pflegeeinrichtungen" },
    ])], [], { ...baseOpts, mandanten: [mKlinikPflege] });
    expect(ergEnth.fehler?.code).toBe(RECHNUNG_CODE.PAKET);

    const mGekuendigt = basisMandant({
      pakete: ["pflegeeinrichtungen"],
      paketZustimmungen: [zust("pflegeeinrichtungen", 49)],
      preisgestaltung: {
        paketKuendigungen: { pflege: { bis: "2026-12", zum: "2027-01", von: "Leitung", datum: "2026-12-10" } },
      },
    });
    const ergGek = rechnungenPruefen([rechnungBasis([
      { text: "Branchenpaket Pflegeeinrichtungen", einzel: "49,00 €", betrag: "49,00 €", paketId: "pflegeeinrichtungen" },
    ])], [], { ...baseOpts, mandanten: [mGekuendigt] });
    expect(ergGek.fehler?.code).toBe(RECHNUNG_CODE.PAKET);

    /* P1: 2026-12-19 kennt nur paketEnthaelt.klinik=["pflege"] — {krankenhaus,frei} + {pflege,39€} wird trotzdem gesperrt. */
    const m1219 = basisMandant({
      preisversion: PREISVERSION_1219,
      pakete: ["klinik", "pflege"],
      paketZustimmungen: [zust("pflege", 39, "2026-12-15")],
    });
    const erg1219Alias = rechnungenPruefen([rechnungBasis([
      { text: "Branchenpaket Krankenhaus", einzel: "0,00 €", betrag: "0,00 €", paketId: "krankenhaus", frei: true },
      { text: "Branchenpaket Pflege", einzel: "39,00 €", betrag: "39,00 €", paketId: "pflege" },
    ])], [], { ...baseOpts, mandanten: [m1219] });
    expect(erg1219Alias.fehler?.code).toBe(RECHNUNG_CODE.PAKET);
  });

  it("UI-Konsistenz: KaufmaennischKonsole zeigt 8 Z5 + 0 Z3 + 13 Z1 Statusbadges; Grosskunden/Rabatte ohne Alias-Drift", () => {
    const htmlKonsole = renderToStaticMarkup(h(KaufmaennischKonsole, { initialBereich: "branchenpakete" }));
    expect(htmlKonsole).toContain("<th>Status</th>");
    expect((htmlKonsole.match(/Z5 · buchbar/g) || [])).toHaveLength(8);
    expect((htmlKonsole.match(/Z3 · technisch verfügbar/g) || [])).toHaveLength(0);
    expect((htmlKonsole.match(/Z1 · in Vorbereitung/g) || [])).toHaveLength(13);
    expect(htmlKonsole).toContain("Reinigung &amp; Facility");
    expect(htmlKonsole).toContain("Werk- &amp; Objektschutz");
    expect(htmlKonsole).toContain("Krankenhaus / Klinik");
    expect(htmlKonsole).toContain("Komplexe BOS");

    const gkSrc = readFileSync(path.join(WURZEL, "src/ansichten/betreibergrosskunden.jsx"), "utf8");
    expect(gkSrc).toContain("PAKET_ANZEIGENAMEN");
    expect(gkSrc).toContain("pv.paketAliase");
    expect(gkSrc).toContain("in Vorbereitung");
    expect(gkSrc).toContain("hatKlinikVorlage");
    expect(gkSrc).toContain("eigenstaendig.find((pid) => kanonischesPaket(pid) === kanonischesPaket(x))");

    const rabSrc = readFileSync(path.join(WURZEL, "src/ansichten/betreiberrabatte.jsx"), "utf8");
    expect(rabSrc).toContain("PAKET_ANZEIGENAMEN");
    expect(rabSrc).toContain("Object.entries(PAKET_LABEL).map");
  });
});
