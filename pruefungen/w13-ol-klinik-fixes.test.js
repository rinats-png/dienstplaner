/* ==========================================================================
   W13 OL-Klinik-Fixes (2×P1 + 3×P2): Regressionstests
   1. [P1] Resturlaub null / „von null“ / „null / null“ & falscher warn-Ton
   2. [P1] Ehrliche Preisauskunft bei Planer/Leitung über Tarifkontingent
   3. [P2] ZeitkontenUebersicht: kein Schichtdienst & untermonatiger Kontobeginn
   4. [P2] 2FA-Einrichtungscode-Knopf nur für zweifaktorRolle (Parität zum Server)
   5. [P2] datenschutz.md ohne interne Quell-/Testpfade und CENTRIC_*-Schalter
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { ZWEIFAKTOR_ROLLEN as SERVER_ZF_ROLLEN, zweifaktorRolle as serverZweifaktorRolle } from "../server/lib/betreiber-zweifaktor.mjs";
import { ZWEIFAKTOR_ROLLEN as CLIENT_ZF_ROLLEN, zweifaktorRolle as clientZweifaktorRolle } from "../src/lib/rollen.js";
import { AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";
import { demoKlinikMandant, DEMO_KLINIK_STICHTAG } from "../server/lib/demo-klinik.mjs";
import { zeitkontenZeilen, zeitkontenSumme } from "../src/lib/zeitkonten.js";
import { ZeitkontenUebersicht } from "../src/komponenten/zeitkonten.jsx";
import { rollenAufpreisVorschau } from "../src/ansichten/personal.jsx";
import { oeffentlicherRechtstext } from "../src/rechtstexte.jsx";

const WURZEL = process.cwd();
const lies = (rel) => readFileSync(join(WURZEL, rel), "utf8");

describe("W13 Fix 1 [P1]: Resturlaub null-Guards", () => {
  it("keine ungeschützte Ausgabe von url.anspruch/url.rest in den vier betroffenen Ansichten", () => {
    const personal = lies("src/ansichten/personal.jsx");
    expect(personal).toContain('url.anspruch === null || url.rest === null ? "–"');
    expect(personal).toContain('url.anspruch === null ? "nicht hinterlegt"');
    expect(personal).toContain("!url.beiLeitung && url.rest !== null && url.rest < 5 ? C.warn : C.text");

    const akte = lies("src/ansichten/personalakte.jsx");
    expect(akte).toContain('value={url.beiLeitung || url.rest === null ? "–" : url.rest}');
    expect(akte).toContain('url.anspruch === null ? "nicht hinterlegt"');
    expect(akte).toContain("tone={url.beiLeitung || url.rest === null ? undefined : url.rest < 5 ? \"warn\" : \"ok\"}");

    const meine = lies("src/ansichten/meineschichten.jsx");
    expect(meine).toContain('wert: url.beiLeitung || url.rest === null ? "–" : url.rest');
    expect(meine).toContain('url.anspruch === null ? "nicht hinterlegt"');
    expect(meine).toContain("ton: url.beiLeitung || url.rest === null ? undefined : url.rest < 5 ? \"warn\" : \"ok\"");

    const antraege = lies("src/ansichten/antraegegeteilt.jsx");
    expect(antraege).toContain('uk.anspruch === null || uk.rest === null ? "nicht hinterlegt"');
  });
});

describe("W13 Fix 2 [P1]: Ehrliche Rollen-Preisauskunft nach Tarifkontingent", () => {
  const basisMandant = (anzahlPlaner) => ({
    id: "m-preis-test",
    name: "Test Pflege",
    status: "aktiv",
    tarif: "basis",
    preisversion: AKTUELLE_PREISVERSION, // basis: planerInklusive=2, zusatzPlaner=29, kostenloseBetriebsleiter=1, zusatzBetriebsleiter=39
    pakete: ["pflege"],
    standorte: [{ id: "s1", name: "Haus 1", bundesland: "NW" }],
    einheiten: [{ id: "e1", name: "WB 1", standortId: "s1", farbe: "#0F62FE", versatzTage: 0 }],
    personen: [
      { id: "ol-1", rolle: "leitung", status: "aktiv", eintritt: "2026-11-01", austritt: null, bereich: "ALLE", imSchichtdienst: false },
      ...Array.from({ length: anzahlPlaner }, (_, i) => ({
        id: `pl-${i + 1}`, rolle: "planer", status: "aktiv", eintritt: "2026-11-01", austritt: null, bereich: "ALLE", imSchichtdienst: false,
      })),
    ],
  });

  it("rechnet 0 € im Kontingent, +29 € ab dem 3. Planer und +39 € ab der 2. Leitung", () => {
    mitTagesdatum("2026-12-30", () => {
      expect(rollenAufpreisVorschau(basisMandant(1), "mitarbeiter", "2026-12", "2026-12-30")).toBe(0);
      expect(rollenAufpreisVorschau(basisMandant(1), "betriebsrat", "2026-12", "2026-12-30")).toBe(0);
      expect(rollenAufpreisVorschau(basisMandant(1), "planer", "2026-12", "2026-12-30")).toBe(0);
      expect(rollenAufpreisVorschau(basisMandant(2), "planer", "2026-12", "2026-12-30")).toBe(29);
      expect(rollenAufpreisVorschau(basisMandant(1), "leitung", "2026-12", "2026-12-30")).toBe(39);
    });
  });

  it("liefert null bei Individual / auf Anfrage und nutzt keine hardcoded () => 0 mehr", () => {
    const ind = { ...basisMandant(1), tarif: "individual" };
    expect(rollenAufpreisVorschau(ind, "planer", "2026-12", "2026-12-30")).toBeNull();
    expect(lies("src/ansichten/personal.jsx")).not.toContain("const preisWirkung = () => 0;");
  });

  it("rechnet auch im Vergangenheitsmonat ab Monatsbeginn statt 0 €", () => {
    mitTagesdatum("2026-12-30", () => {
      expect(rollenAufpreisVorschau(basisMandant(1), "planer", "2026-11", "2026-12-30")).toBe(0);
      expect(rollenAufpreisVorschau(basisMandant(2), "planer", "2026-11", "2026-12-30")).toBe(29);
      expect(rollenAufpreisVorschau(basisMandant(1), "leitung", "2026-11", "2026-12-30")).toBe(39);
      expect(rollenAufpreisVorschau(basisMandant(2), "planer", "2027-01", "2026-12-30")).toBe(29);
    });
  });
});

describe("W13 Fix 3 [P2]: ZeitkontenUebersicht (kein Schichtdienst & untermonatiger Kontobeginn)", () => {
  it("kennzeichnet imSchichtdienst:false als 'kein Schichtdienst' und zeigt untermonatigen Kontobeginn", () => {
    mitTagesdatum("2026-12-30", () => {
      const m = demoKlinikMandant({ stichtag: DEMO_KLINIK_STICHTAG });
      const ol = m.personen.find((p) => p.rolle === "leitung");
      const sitz = { rolle: "kunde", zugangRolle: "leitung", person: ol, mandant: m };

      const zeilen = zeitkontenZeilen(sitz, m, "2026-12");
      const nichtSchicht = zeilen.filter((z) => ["pk-lt-01", "pk-pl-01", "pk-br-01"].includes(z.id));
      expect(nichtSchicht).toHaveLength(3);
      for (const z of nichtSchicht) {
        expect(z.status).toBe("kein Schichtdienst");
        expect(z.hinweis).toContain("kein Schichtdienst");
        expect(z.hinweis).toContain("Kontobeginn im Monat: ab 25.12.2026");
      }

      // Auch nach Vorverlegung auf 2026-12-01 keine falsche Eskalation auf „unter der Grenze“
      const m01 = { ...m, einstellungen: { ...m.einstellungen, kontobeginn: "2026-12-01" } };
      const zeilen01 = zeitkontenZeilen({ ...sitz, mandant: m01 }, m01, "2026-12");
      const summe01 = zeitkontenSumme(zeilen01);
      for (const id of ["pk-lt-01", "pk-pl-01", "pk-br-01"]) {
        const z = zeilen01.find((x) => x.id === id);
        expect(z.status).toBe("kein Schichtdienst");
        expect(z.hinweis).not.toContain("Kontobeginn im Monat");
      }
      expect(summe01.unter).toBe(zeilen01.filter((x) => x.status === "unter der Grenze").length);

      const html = renderToStaticMarkup(h(ZeitkontenUebersicht, { sitz, ym: "2026-12" }));
      expect(html).toContain('data-vermerk="kontobeginn-im-monat"');
      expect(html).toContain("Kontobeginn im Monat: ab 25.12.2026");
      expect(html).toContain("kein Schichtdienst");

      const html01 = renderToStaticMarkup(h(ZeitkontenUebersicht, { sitz: { ...sitz, mandant: m01 }, ym: "2026-12" }));
      expect(html01).not.toContain('data-vermerk="kontobeginn-im-monat"');
    });
  });

  it("nutzt kontoZeitraum(m, null, ym).kontobeginn fail-safe statt rohem m.einstellungen.kontobeginn", () => {
    mitTagesdatum("2026-12-30", () => {
      const m = demoKlinikMandant({ stichtag: DEMO_KLINIK_STICHTAG });
      const ol = m.personen.find((p) => p.rolle === "leitung");
      const basisSitz = { rolle: "kunde", zugangRolle: "leitung", person: ol, mandant: m };

      for (const wert of ["2026-12-32", "2026-02-30", null, undefined]) {
        const mTest = { ...m, einstellungen: { ...m.einstellungen, kontobeginn: wert } };
        const html = renderToStaticMarkup(h(ZeitkontenUebersicht, { sitz: { ...basisSitz, mandant: mTest }, ym: "2026-12" }));
        expect(html, String(wert)).not.toContain('data-vermerk="kontobeginn-im-monat"');
      }

      const src = lies("src/komponenten/zeitkonten.jsx");
      expect(src).toContain("kontoZeitraum(m, null, ym)");
      expect(src).not.toContain("m.einstellungen.kontobeginn");
    });
  });
});

describe("W13 Fix 4 [P2]: 2FA-Einrichtungscode nur für berechtigte Rollen", () => {
  it("Client-ZWEIFAKTOR_ROLLEN stimmt exakt mit server/lib/betreiber-zweifaktor.mjs überein", () => {
    expect([...CLIENT_ZF_ROLLEN]).toEqual([...SERVER_ZF_ROLLEN]);
    for (const r of ["leitung", "planer", "subplaner", "kunde", "mitarbeiter", "betriebsrat", "betreiber", ""]) {
      expect(clientZweifaktorRolle(r), r).toBe(serverZweifaktorRolle(r));
    }
    const einl = lies("src/ansichten/einladungen.jsx");
    expect(einl).toContain("!faktorcodeErlaubt");
    expect(einl).toContain("zweifaktorRolle(gewaehltePerson.rolle)");
  });
});

describe("W13 Fix 5 [P2]: datenschutz.md frei von internen Quell-/Testpfaden und CENTRIC_*-Schaltern", () => {
  it("oeffentlicherRechtstext('datenschutz') zeigt keine internen Datei- oder Schalter-Namen", () => {
    const roh = lies("rechtliches/datenschutz.md");
    const sichtbar = oeffentlicherRechtstext(roh, "datenschutz");
    const verboten = [
      "server/lib/",
      "server/funktionen/",
      "src/stempelpuffer.js",
      "pruefungen/",
      "BEREITSTELLUNG.md",
      "loeschkonzept.md",
      "dsfa-screening.md",
      "rechtsquellen.md",
      "impressum.md",
      "auftragsverarbeitung.md",
      "docs/BETRIEB-SICHERUNG-KONZEPT.md",
      "positivliste.mjs",
      "http-transport.mjs",
      "aenderungsstand.mjs",
      "CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT",
      "CENTRIC_MITBESTIMMUNG_WORKFLOW",
      "CENTRIC_MAIL_WEG",
      "CENTRIC_AUFRAEUMEN",
      "CENTRIC_DEMO",
      "CENTRIC_SELBSTSTART",
      "CENTRIC_KI_ANBIETER_LIVE",
      "CENTRIC_KI_AVV_DATUM",
    ];
    for (const muster of verboten) {
      expect(sichtbar, muster).not.toContain(muster);
    }
  });
});
