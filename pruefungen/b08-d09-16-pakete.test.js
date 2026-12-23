/* ==========================================================================
   B-08 / M22-NEW-D09 — 16+1 neue Branchenpakete 2027 (Z1 fail-closed):
   Katalog-/Metadaten-/UI-Parität, Modul-Isolation (ohne WP-19.R) und
   Negativtests gegen Z1-Bypass (ohne Buchungsfreischaltung).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { PREISVERSION_1219, PREISVERSION_2027, preisversion } from "../server/lib/preise.mjs";
import {
  PAKET_FREIGABEN,
  PAKET_MERKMALE,
  abrechnungsGrund,
  grundlageGueltig,
  istPaketAlias,
  kanonischesPaket,
  merkmaleInVorbereitung,
  paketAnzeige,
  paketBekannt,
  paketBuchbar,
  paketFuerNeubuchung,
  paketKuendigung,
  paketKuendigungenFehler,
  paketNutzbar,
  paketZubuchenErlaubt,
  paketZustand,
  paketfelderGeprueft,
  paketeNachServerregel,
  pruefePaketFreigaben,
  zustimmungGueltig,
} from "../server/lib/paketstand.mjs";
import {
  BRANCHENMODULE,
  modulAktiv,
  modulGebucht,
  modulZustand,
  pruefeModulRegistry,
  pruefeModulStatus,
} from "../server/lib/branchenmodule.mjs";
import {
  BRANCHE_ZU_PAKET,
  PAKET_ANZEIGENAMEN,
  brancheZuPaket,
  tarifEmpfehlen,
} from "../server/lib/tarifempfehlung.mjs";
import { TarifempfehlungKarte } from "../src/komponenten/tarifempfehlung-karte.jsx";
import { KaufmaennischKonsole } from "../src/komponenten/kaufmaennisch-konsole.jsx";

const WURZEL = path.resolve(import.meta.dirname, "..");
const Z5_KANONISCH = ["sicherheit", "pflege", "klinik", "industrie"];
const ALIAS_PAARE = {
  pflegeeinrichtungen: "pflege",
  krankenhaus: "klinik",
};
/* 16 neue Branchenpakete 2027 + ambulante_pflege = 17 Z1-Pakete */
const Z1_2027_PAKETE = [
  "gastronomie",
  "hotellerie",
  "einzelhandel",
  "reinigung",
  "veranstaltung",
  "freizeit_sport",
  "ambulante_pflege",
  "logistik",
  "transport_verkehr",
  "werk_objektschutz",
  "komplexe_wechselschicht",
  "feuerwehr",
  "krankentransport",
  "leitstellen",
  "rettungsdienst",
  "luftrettung",
  "komplexe_bos",
];
const PROTOTYP_SCHLUESSEL = ["__proto__", "constructor", "prototype", "toString", "hasOwnProperty"];

const gefaelschtesModulFuer = (paketId) => ({
  id: "fakemodul",
  merkmal: "fakemodul",
  name: "Gefaelschtes Modul",
  pakete: [paketId],
  status: "freigegeben",
  abnahme: { datum: "2026-12-23", nachweis: "Bypass-Versuch" },
  abhaengigVon: [],
  mitbestimmung: false,
  parameter: {},
  regelIds: [],
  datenfelder: [],
  personenfelder: [],
  sachfelder: [],
});

const gefaelschteFreigabeFuer = (paketId) => ({
  [paketId]: {
    stufe: "buchbar",
    datum: "2026-12-23",
    von: "Angreifer",
    nachweis: "Unbefugte Freigabe ohne D-20",
  },
});

const alleModuleEingeschaltet = () => Object.fromEntries(
  BRANCHENMODULE.map((mod) => [
    mod.id,
    mod.mitbestimmung
      ? {
        an: true,
        mitbestimmung: {
          grundlage: "BV Test",
          bestaetigtAm: "2026-12-20T10:00:00.000Z",
          bestaetigtVon: "Leitung Test",
        },
      }
      : { an: true },
  ]),
);

describe("B-08 / M22-NEW-D09: 16+1 neue Branchenpakete 2027 (Z1 fail-closed, ohne WP-19.R)", () => {
  const v27 = preisversion(PREISVERSION_2027);
  const v1219 = preisversion(PREISVERSION_1219);
  const web = JSON.parse(readFileSync(path.join(WURZEL, "website/preise.json"), "utf8"));

  it("Metadaten-Parität: alle 23 IDs (4 Z5 + 2 Aliase + 17 Z1) sind deckungsgleich und rundlauf-fähig", () => {
    const alleIds = Object.keys(v27.pakete);
    expect(Z1_2027_PAKETE).toHaveLength(17);
    expect(alleIds).toHaveLength(23);
    expect([...Z5_KANONISCH, ...Object.keys(ALIAS_PAARE), ...Z1_2027_PAKETE].sort()).toEqual([...alleIds].sort());

    for (const id of alleIds) {
      const webEintrag = web.pakete.liste.find((x) => x.id === id);
      expect(webEintrag, `website/preise.json fehlt: ${id}`).toBeTruthy();
      expect(webEintrag.preis, `Preis-Abweichung ${id}`).toBe(v27.pakete[id]);
      expect(Object.hasOwn(PAKET_ANZEIGENAMEN, id), `PAKET_ANZEIGENAMEN fehlt: ${id}`).toBe(true);
      expect(PAKET_ANZEIGENAMEN[id].trim().length, `leerer Name: ${id}`).toBeGreaterThan(0);
      expect(Object.hasOwn(BRANCHE_ZU_PAKET, id), `BRANCHE_ZU_PAKET fehlt: ${id}`).toBe(true);
      expect(brancheZuPaket(id, PREISVERSION_2027), `ID-Auflösung ${id}`).toBeTruthy();
      expect(brancheZuPaket(PAKET_ANZEIGENAMEN[id], PREISVERSION_2027), `Label-Rundlauf ${id} -> ${PAKET_ANZEIGENAMEN[id]}`).toBeTruthy();
    }

    expect(brancheZuPaket("Reinigung & Facility", PREISVERSION_2027)).toBe("reinigung");
    expect(brancheZuPaket("Krankenhaus / Klinik", PREISVERSION_2027)).toBe("krankenhaus");

    for (const id of Z1_2027_PAKETE) {
      const webEintrag = web.pakete.liste.find((x) => x.id === id);
      expect(webEintrag.stufe, `website stufe ${id}`).toBe("geplant");
      expect(webEintrag.alsPreis, `website alsPreis ${id}`).toBe(false);
      expect(Object.hasOwn(v1219.pakete, id), `Altversion 1219 unverändert: ${id}`).toBe(false);
      expect(brancheZuPaket(id, PREISVERSION_1219), `1219 lookup ${id}`).toBeNull();
    }

    for (const [aliasId, zielId] of Object.entries(ALIAS_PAARE)) {
      expect(istPaketAlias(aliasId)).toBe(true);
      expect(kanonischesPaket(aliasId)).toBe(zielId);
      expect(v27.paketAliase[zielId]).toBe(aliasId);
      expect(web.pakete.liste.find((x) => x.id === aliasId).stufe).toBe("buchbar");
    }
  });

  it("branchenmodule.mjs bleibt bei 12 Modulen (ohne WP-19.R); Z1-Pakete schalten kein Modul frei", () => {
    expect(BRANCHENMODULE).toHaveLength(12);
    expect(pruefeModulRegistry(BRANCHENMODULE)).toEqual([]);
    expect(pruefeModulStatus(BRANCHENMODULE)).toEqual([]);

    const alleAn = alleModuleEingeschaltet();
    for (const z1 of Z1_2027_PAKETE) {
      const m = { id: "m-z1", pakete: [z1], einstellungen: { branchenmodule: alleAn } };
      for (const mod of BRANCHENMODULE) {
        expect(modulGebucht(m, mod.id, BRANCHENMODULE, "2027-01-15"), `${z1} -> ${mod.id}`).toBe(false);
        expect(modulAktiv(m, mod.id, BRANCHENMODULE, new Set(), "2027-01-15"), `${z1} aktiv -> ${mod.id}`).toBe(false);
        expect(modulZustand(m, mod.id, BRANCHENMODULE), `${z1} zustand -> ${mod.id}`).toBe("nicht-gebucht");
      }
    }

    /* Aliase der Z5-Pakete lösen sauber auf und respektieren Kündigungen */
    const mPflegeAlias = { id: "m-pa", pakete: ["pflegeeinrichtungen"], einstellungen: { branchenmodule: alleAn } };
    expect(modulGebucht(mPflegeAlias, "bereichsplan", BRANCHENMODULE, "2027-01-15")).toBe(true);
    expect(modulGebucht(mPflegeAlias, "pflegequal", BRANCHENMODULE, "2027-01-15")).toBe(true);
    expect(modulGebucht(mPflegeAlias, "posten", BRANCHENMODULE, "2027-01-15")).toBe(false);

    const mKlinikAlias = { id: "m-ka", pakete: ["krankenhaus"], einstellungen: { branchenmodule: alleAn } };
    for (const klinikMod of ["bereichsplan", "pflegequal", "bereitschaftsdienst", "geteilterdienst", "funktionsdienst", "rotation"]) {
      expect(modulGebucht(mKlinikAlias, klinikMod, BRANCHENMODULE, "2027-01-15"), klinikMod).toBe(true);
    }
    expect(modulGebucht(mKlinikAlias, "anlagen", BRANCHENMODULE, "2027-01-15")).toBe(false);

    const mAliasGek = {
      id: "m-gk",
      pakete: ["pflege"],
      preisgestaltung: {
        paketKuendigungen: {
          pflegeeinrichtungen: { bis: "2026-12", zum: "2027-01", von: "Leitung", datum: "2026-12-10" },
        },
      },
      einstellungen: { branchenmodule: alleAn },
    };
    expect(modulGebucht(mAliasGek, "bereichsplan", BRANCHENMODULE, "2027-01-15")).toBe(false);
  });

  it("Negativtests Z1-Bypass in paketstand.mjs: auch gefälschte Registry/Freigaben, Pilot & Schreibregeln bleiben fail-closed", () => {
    const heutig = "2026-12-23";
    const pilotObj = { seit: "2026-12-20", von: "Betreiber", grund: "Pilot" };

    for (const z1 of Z1_2027_PAKETE) {
      const fakeListe = [...BRANCHENMODULE, gefaelschtesModulFuer(z1)];
      const fakeFreigaben = { ...PAKET_FREIGABEN, ...gefaelschteFreigabeFuer(z1) };

      expect(paketBekannt(z1), z1).toBe(false);
      expect(paketZustand(z1, fakeListe, fakeFreigaben), `Zustand trotz Fake: ${z1}`).toBe(1);
      expect(paketBuchbar(z1, fakeListe, fakeFreigaben), `Buchbar trotz Fake: ${z1}`).toBe(false);
      expect(paketNutzbar(z1, fakeListe), `Nutzbar trotz Fake: ${z1}`).toBe(false);
      expect(merkmaleInVorbereitung(z1, fakeListe), z1).toEqual([]);
      expect(paketZubuchenErlaubt(z1, false, fakeListe, fakeFreigaben), `Zubuchen ohne Pilot: ${z1}`).toBe(false);
      expect(paketZubuchenErlaubt(z1, true, fakeListe, fakeFreigaben), `Zubuchen mit Pilot: ${z1}`).toBe(false);
      expect(paketFuerNeubuchung(z1, fakeListe, fakeFreigaben, true), `Neubuchung: ${z1}`).toBeNull();
      expect(paketeNachServerregel([], [z1], true, fakeListe, fakeFreigaben), `Serverregel neu: ${z1}`).toEqual([]);
      expect(pruefePaketFreigaben(gefaelschteFreigabeFuer(z1), fakeListe), z1).toEqual([`${z1}: unbekanntes Paket`]);

      /* paketAnzeige darf auch mit pilot=true niemals „freigeschaltet“ behaupten */
      const anzeigePilot = paketAnzeige(z1, { pilot: true, liste: fakeListe, freigaben: fakeFreigaben });
      expect(anzeigePilot, z1).not.toContain("freigeschaltet");
      expect(anzeigePilot, z1).toContain("In Vorbereitung (Zustand 1: geplant)");
      expect(paketAnzeige(z1, { zustimmungFehlt: true }), z1).toContain("In Vorbereitung (Zustand 1: geplant)");

      /* Zustimmung, Grundlage, Kündigung und Abrechnungsgrund werden fail-closed abgewiesen */
      const zEintrag = { paket: z1, datum: "2026-12-01", preis: v27.pakete[z1], intervall: "monatlich", von: "Test" };
      const gEintrag = { ...zEintrag, notiz: "Vertrag" };
      const kuend = { bis: "2026-12", zum: "2027-01", von: "Test", datum: "2026-12-15" };
      expect(zustimmungGueltig(zEintrag, z1), z1).toBe(false);
      expect(grundlageGueltig(gEintrag, z1), z1).toBe(false);
      expect(abrechnungsGrund({ paketZustimmungen: [zEintrag], paketGrundlage: [gEintrag] }, z1, "2027-01-01", v27.pakete[z1]), z1).toBeNull();
      expect(paketKuendigung({ preisgestaltung: { paketKuendigungen: { [z1]: kuend } } }, z1), z1).toBeNull();
      expect(paketKuendigungenFehler({ preisgestaltung: { paketKuendigungen: { [z1]: kuend } } }, null, heutig), z1).toMatch(/Unbekannte Paketkennung/);

      const bereinigt = paketfelderGeprueft({
        pakete: [z1],
        paketZustimmungen: [zEintrag],
        paketGrundlage: [gEintrag],
        preisgestaltung: { pilot: pilotObj, paketKuendigungen: { [z1]: kuend } },
      }, null, heutig);
      expect(bereinigt.pakete, `pakete ${z1}`).toEqual([]);
      expect(bereinigt.paketZustimmungen, `zust ${z1}`).toEqual([]);
      expect(bereinigt.paketGrundlage, `grund ${z1}`).toBeUndefined();
      expect(bereinigt.preisgestaltung.paketKuendigungen, `kuend ${z1}`).toBeUndefined();
    }

    /* Schreibweisungs-Varianten & Prototyp-Schlüssel bleiben strikt fail-closed */
    for (const ungueltig of ["Gastronomie", " gastronomie ", "AMBULANTE_PFLEGE", ...PROTOTYP_SCHLUESSEL]) {
      expect(paketBekannt(ungueltig), ungueltig).toBe(false);
      expect(paketZustand(ungueltig), ungueltig).toBe(1);
      expect(paketBuchbar(ungueltig), ungueltig).toBe(false);
      expect(paketZubuchenErlaubt(ungueltig, true), ungueltig).toBe(false);
      expect(paketAnzeige(ungueltig, { pilot: true }), ungueltig).not.toContain("freigeschaltet");
    }

    /* Aliase dürfen nicht als eigene Schlüssel in PAKET_FREIGABEN eingetragen werden */
    for (const aliasId of Object.keys(ALIAS_PAARE)) {
      expect(pruefePaketFreigaben(gefaelschteFreigabeFuer(aliasId), BRANCHENMODULE), aliasId).toEqual([`${aliasId}: unbekanntes Paket`]);
    }
    expect(Object.keys(PAKET_MERKMALE).filter((k) => k !== "kern").sort()).toEqual([...Z5_KANONISCH].sort());
    expect(Object.keys(PAKET_FREIGABEN).sort()).toEqual([...Z5_KANONISCH].sort());
    expect(pruefePaketFreigaben(PAKET_FREIGABEN, BRANCHENMODULE)).toEqual([]);
  });

  it("tarifempfehlung.mjs & UI-Parität: Z1-Pakete bleiben nicht buchbar (auch mit hostile Override)", () => {
    for (const z1 of Z1_2027_PAKETE) {
      const res = tarifEmpfehlen({
        mitarbeiter: 30,
        standorte: 1,
        planer: 1,
        branchenpakete: [z1],
        override: {
          buchungAktiv: true,
          keineAutoBuchung: false,
          autoTarifumstellung: true,
          begruendung: "Bypass-Test",
        },
      });
      expect(res.buchungAktiv, z1).toBe(false);
      expect(res.keineAutoBuchung, z1).toBe(true);
      expect(res.autoTarifumstellung, z1).toBe(false);
      expect(res.empfehlung.inklusivPakete.find((p) => p.id === z1), `inklusiv ${z1}`).toMatchObject({
        id: z1,
        label: PAKET_ANZEIGENAMEN[z1],
        listenPreis: v27.pakete[z1],
        buchbar: false,
        stufe: "geplant",
      });
      expect(res.empfehlung.erforderlicheZusatzleistungen.find((p) => p.id === z1), `erf ${z1}`).toMatchObject({
        id: z1,
        buchbar: false,
        stufe: "geplant",
      });
      expect(res.empfehlung.hinweise.join(" "), z1).toContain("derzeit noch nicht buchbar");
    }

    /* Individual-Pfad trägt ebenfalls buchbar: false / stufe: „geplant“ */
    const ind = tarifEmpfehlen({ mitarbeiter: 501, standorte: 6, planer: 10, branchenpakete: ["komplexe_bos", "ambulante_pflege"] });
    expect(ind.empfehlung.optionaleZusatzleistungen.find((p) => p.id === "komplexe_bos")).toMatchObject({
      buchbar: false,
      stufe: "geplant",
      nachAngebot: true,
    });
    expect(ind.empfehlung.optionaleZusatzleistungen.find((p) => p.id === "ambulante_pflege")).toMatchObject({
      buchbar: false,
      stufe: "geplant",
      nachAngebot: true,
    });

    /* TarifempfehlungKarte & KaufmaennischKonsole UI-Parität */
    const htmlEmpf = renderToStaticMarkup(h(TarifempfehlungKarte, {
      eingabe: { mitarbeiter: 30, standorte: 1, planer: 1, branchenpakete: ["werk_objektschutz"] },
    }));
    expect(htmlEmpf).toContain("Unverbindliche Empfehlung — keine automatische Buchung");
    expect(htmlEmpf).toContain("Werk- &amp; Objektschutz");
    expect(htmlEmpf).toContain("geplant");

    const htmlKonsole = renderToStaticMarkup(h(KaufmaennischKonsole, { initialBereich: "branchenpakete" }));
    expect((htmlKonsole.match(/Z5 · buchbar/g) || [])).toHaveLength(4);
    expect((htmlKonsole.match(/Z1 · in Vorbereitung/g) || [])).toHaveLength(17);
    for (const z1 of Z1_2027_PAKETE) {
      const escapedLabel = PAKET_ANZEIGENAMEN[z1].replace(/&/g, "&amp;");
      expect(htmlKonsole, `Konsole Label ${z1}`).toContain(escapedLabel);
    }
  });
});
