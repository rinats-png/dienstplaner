/* ==========================================================================
   S24-13 — Vertrags- & Website-App-Konsistenz

   Prüft die Konsistenz zwischen:
     - src/rechtstexte.jsx (+ rechtliches/*.md für Kunden-UI)
     - src/tarifwerke.js
     - src/preisgestaltung.js (+ server/lib/preise.mjs, src/stufen.js)
     - website/preise.json & website/tarife-vorschau.json
     - website/dist/{agb,faq,barrierefreiheit,impressum}.html
       (falls website/dist fehlt, wird in einen Temp-Ordner via websiteBauen gebaut)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  ALLE_RECHTSTEXTE,
  RECHTSTEXTE,
  RECHTSTEXTE_ZURUECKGEHALTEN,
  RechtFenster,
  Rechtliches,
  Rechtstext,
  hatPlatzhalter,
} from "../src/rechtstexte.jsx";
import { RECHTSTEXTE_ANGEZEIGT } from "../src/rechtstexte-anzeige.js";
import { TARIFWERKE, STAND as TARIFWERKE_STAND } from "../src/tarifwerke.js";
import {
  TODO_BETREIBERAUFTRAG_2026_12_19,
  jahresVorauszahlungBerechnen,
} from "../src/preisgestaltung.js";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSION_1219,
  preisversion,
  passenderTarif,
  preisRechnen,
} from "../server/lib/preise.mjs";
import { STUFEN } from "../src/stufen.js";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { pythonFinden, websiteBauen, WEBSITE_QUELLE } from "../e2e/website.mjs";

const WURZEL = resolve(import.meta.dirname, "..");
const lies = (rel) => readFileSync(join(WURZEL, rel), "utf8");
const nurText = (html) =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const INTERNE_MUSTER = [
  /Prüfliste\s+vor\s+Veröffentlichung/i,
  /\bB-02\b/,
  /\bB-\d{2}\b/,
  /PLATZHALTER\.md/i,
  /RECHTSTEXTE-PRUEFPUNKTE\.md/i,
  /DATENFLUSSBERICHT\.md/i,
  /TODO_BETREIBERAUFTRAG/i,
  /\[ZU_KLAEREN/i,
];

describe("S24-13: Rechtstexte & Kunden-UI ohne interne Prüflisten/Verweise", () => {
  it("FREIGEGEBENER_STAND bleibt null und SELBSTBUCHUNG_FREIGEGEBEN bleibt false", () => {
    expect(FREIGEGEBENER_STAND).toBeNull();
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
  });

  it("zeigt nur freigegebene Rechtstexte (impressum, datenschutz) ohne interne Prüflisten, B-02 oder Repo-Dateipfade", () => {
    expect(RECHTSTEXTE_ANGEZEIGT).toEqual(["impressum", "datenschutz"]);
    expect(RECHTSTEXTE.map((t) => t.id)).toEqual(["impressum", "datenschutz"]);
    expect(RECHTSTEXTE_ZURUECKGEHALTEN.map((t) => t.id)).toEqual(["agb", "avv", "vvz"]);

    for (const t of RECHTSTEXTE) {
      const flaechen = [
        renderToStaticMarkup(h(Rechtstext, { id: t.id })),
        renderToStaticMarkup(h(Rechtliches, { start: t.id })),
        renderToStaticMarkup(h(Rechtliches, { start: t.id, flaeche: true })),
        renderToStaticMarkup(h(RechtFenster, { start: t.id, onClose() {} })),
      ];
      for (const html of flaechen) {
        const text = nurText(html);
        for (const muster of INTERNE_MUSTER) {
          expect(text, `${t.id} darf ${muster} nicht enthalten`).not.toMatch(muster);
        }
        expect(html, `${t.id} behält Entwurfshinweis`).toContain('role="note"');
        expect(html, `${t.id} behält Status: ENTWURF`).toContain("Status: ENTWURF");
      }
      expect(hatPlatzhalter(t.text), `${t.id} Rohdaten lösen Entwurfshinweis aus`).toBe(true);
    }

    const impressumRoh = ALLE_RECHTSTEXTE.find((t) => t.id === "impressum").text;
    expect(impressumRoh).toContain("Prüfliste vor Veröffentlichung");
    expect(impressumRoh).toContain("B-02");
  });
});

describe("S24-13: src/tarifwerke.js ist frei von SaaS-Preis- oder Prüflisten-Leaks", () => {
  it("enthält nur arbeitsrechtliche Tarifvorlagen ohne SaaS-Preise oder interne Marken", () => {
    expect(TARIFWERKE_STAND).toBeTruthy();
    expect(TARIFWERKE.map((t) => t.id)).toEqual(["tvoed-p", "tvoed-k", "avr-caritas", "gesetzlich"]);
    const serialisiert = JSON.stringify(TARIFWERKE);
    for (const muster of [...INTERNE_MUSTER, /79\s*€/, /199\s*€/, /379\s*€/, /2026-12-19/]) {
      expect(serialisiert).not.toMatch(muster);
    }
  });
});

describe("S24-13: Preisgestaltung, 2026-12-19-Parität & 15+1 / >=16-Regel", () => {
  const preiseJson = JSON.parse(readFileSync(join(WEBSITE_QUELLE, "preise.json"), "utf8"));
  const vorschauJson = JSON.parse(readFileSync(join(WEBSITE_QUELLE, "tarife-vorschau.json"), "utf8"));
  const v1219 = preisversion(PREISVERSION_1219);

  it("TODO_BETREIBERAUFTRAG_2026_12_19 in src/preisgestaltung.js entspricht 2026-12-19 ohne offene Platzhalter", () => {
    expect(AKTUELLE_PREISVERSION).toBe("2026-12-21");
    expect(TODO_BETREIBERAUFTRAG_2026_12_19).toEqual({
      proNeupreisNetto: 199,
      proMaxMitarbeiter: 200,
      proMaxMitarbeiterProStandort: 100,
      proPlanerInklusive: 3,
      proStandorteInklusive: 2,
      zusatzPlanerNetto: 25,
      standortStaffel: [],
      jahresvorauszahlungProzent: 10,
    });
    expect(jahresVorauszahlungBerechnen(79).jahresNetto).toBe(853.2);
    expect(jahresVorauszahlungBerechnen(199).jahresNetto).toBe(2149.2);
    expect(jahresVorauszahlungBerechnen(379).jahresNetto).toBe(4093.2);
  });

  it("website/preise.json & tarife-vorschau.json sind paritätisch mit server/lib/preise.mjs und src/stufen.js", () => {
    expect(preiseJson.version).toBe("2026-12-21");
    expect(preiseJson.gueltigAb).toBe("2026-12-21");
    expect(preiseJson.tarife.alsPreis).toBe(false);
    expect(preiseJson.tarife.stufe).toBe("technisch verfügbar");
    expect(preiseJson.tarife.liste.map((t) => [t.id, t.grund])).toEqual([
      ["basis", 89],
      ["pro", 249],
      ["enterprise", 599],
      ["corporate", 999],
    ]);
    expect(preiseJson.individual.grund).toBe(1299);
    expect(STUFEN.map((t) => [t.id, t.grund])).toEqual([
      ["basis", 89],
      ["pro", 249],
      ["enterprise", 599],
      ["corporate", 999],
      ["individual", 1299],
    ]);
    expect(v1219.tarife.map((t) => [t.id, t.grund])).toEqual([
      ["basis", 79],
      ["pro", 199],
      ["enterprise", 379],
    ]);

    expect(vorschauJson.preisversion).toBe("2026-12-21");
    expect(vorschauJson.buchungAktiv).toBe(false);
    expect(vorschauJson.tarife.map((t) => [t.id, t.grund])).toEqual([
      ["basis", 89],
      ["pro", 249],
      ["enterprise", 599],
      ["corporate", 999],
    ]);

    const paketPreise = Object.fromEntries(preiseJson.pakete.liste.map((p) => [p.id, p.preis]));
    expect(paketPreise).toMatchObject({ sicherheit: 99, pflege: 49, klinik: 149, industrie: 99, pflegeeinrichtungen: 49, krankenhaus: 149, ambulante_pflege: 49 });
    expect(v1219.pakete).toEqual({ sicherheit: 79, pflege: 39, klinik: 129, industrie: 59 });
    expect(preiseJson.pakete.liste.find((p) => p.id === "klinik").enthaelt).toEqual(["pflegeeinrichtungen", "pflege"]);

    expect(preiseJson.zusatzPlaner.preis).toBe(29);
    expect(preiseJson.zusatzStandort.preis).toBe(49);
    expect(preiseJson.zusatzBetriebsleiter.preis).toBe(39);
    expect(preiseJson.standortStaffel.liste).toEqual([]);
    expect(preiseJson.individuellAb).toMatchObject({ planer: null, standorte: null, aktiveMitarbeiter: 501 });
    expect(preiseJson.rabatte.jahresvorauszahlungProzent).toBe(10);
    expect(preiseJson.rabatte.pilot.prozent).toBe(20);
    expect(preiseJson.rabatte.kumulierbar).toBe(false);
  });

  it("15+1 Standard (15 Planer + 1 kostenloser Betriebsleiter) vs. >=16 gezählte Planer individuell", () => {
    const std15 = preisRechnen(PREISVERSION_1219, {
      tarif: "enterprise",
      planer: 15,
      betriebsleiter: 1,
      standortPersonen: [100],
    });
    expect(std15.individuellesAngebot).toBe(false);
    expect(std15.gesamt).toBe(379 + 9 * 25);

    const ind16Bl = preisRechnen(PREISVERSION_1219, {
      tarif: "enterprise",
      planer: 15,
      betriebsleiter: 2,
      standortPersonen: [100],
    });
    expect(ind16Bl.individuellesAngebot).toBe(true);

    const ind16Pl = passenderTarif(PREISVERSION_1219, {
      planer: 16,
      betriebsleiter: 1,
      standortPersonen: [100],
    });
    expect(ind16Pl.individuellesAngebot).toBe(true);
    expect(ind16Pl.tarif).toBe("individuell");
  });
});

describe("S24-13: website/dist/{agb,faq,barrierefreiheit,impressum}.html Konsistenz", () => {
  it("keine internen Checklisten/B-02, konsistente 2026-12-19-Angaben und Impressumsdaten", () => {
    const repoDist = join(WEBSITE_QUELLE, "dist");
    const hatRepoDist = ["agb.html", "faq.html", "barrierefreiheit.html", "impressum.html"].every((f) =>
      existsSync(join(repoDist, f)),
    );
    const basis = hatRepoDist ? repoDist : websiteBauen(pythonFinden());
    try {
      const seiten = Object.fromEntries(
        ["agb.html", "faq.html", "barrierefreiheit.html", "impressum.html", "preise.html"].map((f) => [
          f,
          nurText(readFileSync(join(basis, f), "utf8")),
        ]),
      );

      for (const name of ["agb.html", "faq.html", "barrierefreiheit.html", "impressum.html"]) {
        for (const muster of INTERNE_MUSTER) {
          expect(seiten[name], `${name} darf ${muster} nicht enthalten`).not.toMatch(muster);
        }
        for (const altPreis of [/(?<![.\d])69\s*€/, /(?<![.\d])159\s*€/, /(?<![.\d])299\s*€/]) {
          expect(seiten[name], `${name} darf Altpreis ${altPreis} nicht enthalten`).not.toMatch(altPreis);
        }
      }

      for (const s of ["2026-12-21", "501 aktiven Beschäftigten", "29 €", "49 €", "39 €", "1.299 €", "Kostenpflichtige Online-Buchung ist derzeit deaktiviert"]) {
        expect(seiten["agb.html"], `agb.html enthält ${s}`).toContain(s);
      }
      expect(seiten["agb.html"]).toContain("Der erste aktive, planungsberechtigte Betriebsleiter ist zusätzlich inklusive");

      for (const s of ["2026-12-21", "89 €", "249 €", "599 €", "999 €", "1.299 €", "49 €", "99 €", "199 €", "10 %", "501 aktiven Mitarbeitenden", "Kostenpflichtige Online-Buchung ist derzeit deaktiviert"]) {
        expect(seiten["faq.html"], `faq.html enthält ${s}`).toContain(s);
      }

      for (const s of ["89 €", "249 €", "599 €", "999 €", "1.299 €", "49 €", "99 €", "149 €", "199 €", "29 €", "39 €", "10 %", "20 %"]) {
        expect(seiten["preise.html"], `preise.html enthält ${s}`).toContain(s);
      }

      expect(seiten["barrierefreiheit.html"]).toContain("info@centric-dienstplanung.de");
      expect(seiten["barrierefreiheit.html"]).toContain("2.2");

      const impressumMd = lies("rechtliches/impressum.md");
      for (const angabe of ["Rinat Schmidt", "Berliner Straße 49", "64839 Münster", "info@centric-dienstplanung.de", "0176 63872955"]) {
        expect(impressumMd, `impressum.md enthält ${angabe}`).toContain(angabe);
        expect(seiten["impressum.html"], `impressum.html enthält ${angabe}`).toContain(angabe);
      }
    } finally {
      if (!hatRepoDist) rmSync(basis, { recursive: true, force: true });
    }
  });
});
