/* ==========================================================================
   W26-W01 — Schalter-Matrix & Fail-closed-Nachweis
   Ziel-IDs: 69, 08.03, 12.04, 21.01, PB-29, PB-41
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ZWEIFAKTOR_ROLLEN,
  rollenPflicht,
  rollenPflichtUnerwartet,
  rollenSitzungOhneFaktor,
} from "../server/lib/betreiber-zweifaktor.mjs";
import {
  importAn,
  planmusterAn,
  schichtmodellPflegeAn,
  schichtmodellWirkungAn,
  schichtmodellWirkungAb,
  schichtmodellWirkungWirksam,
  schichtmodellWirkungBetriebe,
  schichtmodellWirkungBetriebStichtag,
  SCHICHTMODELL_WIRKUNG_FRUEHESTENS,
  klaerungsfristAn,
  klaerungsberichtAn,
  kalenderUmstellungAn,
  kalenderUmstellungBetriebe,
  kalenderUmstellungStichtag,
  kalenderUmstellungWarnungen,
  KALENDER_UMSTELLUNG_FRUEHESTENS,
  mitbestimmungWorkflowSchalterAn,
} from "../server/lib/schalter.mjs";
import { wirkungsbeginnServer } from "../server/lib/schichtmodell-sperre.mjs";
import {
  TARIF_DURCHSETZUNG_MODI,
  TARIF_FEHLERCODES,
  tarifDurchsetzungModus,
  pruefeTarifZugriff,
} from "../server/lib/tarifzugriff.mjs";
import {
  AUSFALLKETTE_AN,
  ausfallketteMasterAn,
  ausfallketteTaktMs,
} from "../server/lib/ausfallkette.mjs";
import {
  CENTRIC_MITBESTIMMUNG_WORKFLOW,
  GENEHMIGT_DURCH_ZEITABLAUF as MB_GENEHMIGT_DURCH_ZEITABLAUF,
  mitbestimmungWorkflowAktiv,
  vorgangErstellen,
} from "../server/lib/mitbestimmung-workflow.mjs";
import { GENEHMIGT_DURCH_ZEITABLAUF as KB_GENEHMIGT_DURCH_ZEITABLAUF } from "../server/lib/klaerungsbericht.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REGISTER = JSON.parse(readFileSync(path.join(WURZEL, "docs/acc45/RELEASE-SCHALTER.json"), "utf8")).variablen;

const ENV_PRAEFIXE = ["CENTRIC_", "AUSFALLKETTE_"];
let gesichert = {};

beforeEach(() => {
  gesichert = {};
  for (const k of Object.keys(process.env)) {
    if (ENV_PRAEFIXE.some((p) => k.startsWith(p))) {
      gesichert[k] = process.env[k];
      delete process.env[k];
    }
  }
});

afterEach(() => {
  for (const k of Object.keys(process.env)) {
    if (ENV_PRAEFIXE.some((p) => k.startsWith(p))) delete process.env[k];
  }
  Object.assign(process.env, gesichert);
});

describe("W26-W01 Schalter-Matrix (69, 08.03, 12.04, 21.01, PB-29, PB-41)", () => {
  describe("69 — CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT (BE-09)", () => {
    it("nur getrimmtes '1' aktiviert die Pflicht; ungesetzt bleibt effektiv AUS und unerwartete Werte warnen", () => {
      expect(ZWEIFAKTOR_ROLLEN).toEqual(["leitung", "planer", "subplaner", "kunde"]);
      expect(rollenPflicht({})).toBe(false);
      expect(rollenPflicht({ CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: "" })).toBe(false);
      expect(rollenPflichtUnerwartet({})).toBe(false);
      expect(rollenPflichtUnerwartet({ CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: "   " })).toBe(false);

      for (const aktiv of ["1", " 1 ", "\t1\n"]) {
        expect(rollenPflicht({ CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: aktiv }), JSON.stringify(aktiv)).toBe(true);
        expect(rollenPflichtUnerwartet({ CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: aktiv }), JSON.stringify(aktiv)).toBe(false);
      }

      for (const falsch of ["0", "true", "TRUE", "an", "ja", "01", "10", "false"]) {
        expect(rollenPflicht({ CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: falsch }), JSON.stringify(falsch)).toBe(false);
        expect(rollenPflichtUnerwartet({ CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: falsch }), JSON.stringify(falsch)).toBe(true);
      }
    });

    it("rollenSitzungOhneFaktor erzwingt Faktor bei aktiver Pflicht inkl. Hochstufung und echten Demo-Grenzen", () => {
      const envAus = {};
      const envAn = { CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: "1" };

      expect(rollenSitzungOhneFaktor({ rolle: "leitung" }, null, envAus)).toBe(false);
      expect(rollenSitzungOhneFaktor({ rolle: "leitung" }, null, envAn)).toBe(true);
      expect(rollenSitzungOhneFaktor({ rolle: "leitung", zweifaktor: true }, null, envAn)).toBe(false);
      expect(rollenSitzungOhneFaktor({ rolle: "mitarbeiter" }, "planer", envAn)).toBe(true);
      expect(rollenSitzungOhneFaktor({ rolle: "mitarbeiter" }, "mitarbeiter", envAn)).toBe(false);
      expect(rollenSitzungOhneFaktor({ rolle: "leitung", nurSicherung: true }, null, envAn)).toBe(false);
      expect(rollenSitzungOhneFaktor({ rolle: "betreiber" }, null, envAn)).toBe(false);
      expect(rollenSitzungOhneFaktor({ rolle: "leitung", demo: true, bestand: "demo-test" }, null, envAn)).toBe(false);
      expect(rollenSitzungOhneFaktor({ rolle: "leitung", demo: true, bestand: "echt-raum" }, null, envAn)).toBe(true);
    });

    it("RELEASE-SCHALTER.json dokumentiert Gate-G3-Klasse sicher-aktiv ehrlich als effektiv AUS ohne Env (BE-09)", () => {
      const eintrag = REGISTER.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT;
      expect(eintrag.klasse).toBe("sicher-aktiv");
      expect(eintrag.werteform).toBe("genau 1 (getrimmt; sonst aus)");
      expect(eintrag.produktionsStand).toBe("nicht-gesetzt");
      expect(eintrag.effektivOhneEnv).toBe("aus");
      expect(eintrag.quelle).toContain("betreiber-zweifaktor.mjs:111-113");
      expect(eintrag.produktionsHinweis).toContain("BE-09");
      expect(eintrag.produktionsHinweis).toContain("Freischaltvoraussetzung");
    });
  });

  describe("08.03 — CENTRIC_TARIFDURCHSETZUNG", () => {
    it("normalisiert erlaubte Modi und fällt bei unbekannten oder leeren Werten auf 'protokoll' zurück", () => {
      expect(TARIF_DURCHSETZUNG_MODI).toEqual(["aus", "protokoll", "strikt"]);
      expect(tarifDurchsetzungModus({})).toBe("protokoll");
      expect(tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: "" })).toBe("protokoll");
      expect(tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: "true" })).toBe("protokoll");
      expect(tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: "an" })).toBe("protokoll");
      expect(tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: "block" })).toBe("protokoll");
      expect(tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: " PROTOKOLl " })).toBe("protokoll");
      expect(tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: " STRIKT " })).toBe("strikt");
      expect(tarifDurchsetzungModus({ CENTRIC_TARIFDURCHSETZUNG: " AUS " })).toBe("aus");
    });

    it("trennt Shadow-Mode ('protokoll'), harte Blockade ('strikt') und Pflichtausnahmen sauber", () => {
      const basisBetrieb = {
        id: "b-tarif",
        tarif: "basis",
        preisversion: "2026-12-21",
      };

      const shadow = pruefeTarifZugriff({
        betrieb: basisBetrieb,
        funktionsNr: "T6",
        stichtag: "2027-02-15",
        durchsetzung: "protokoll",
      });
      expect(shadow).toMatchObject({
        erlaubt: true,
        blockiert: false,
        waereBlockiert: true,
        status: 200,
        pruefStatus: 403,
        code: TARIF_FEHLERCODES.NICHT_ENTHALTEN,
        durchsetzung: "protokoll",
      });

      const strikt = pruefeTarifZugriff({
        betrieb: basisBetrieb,
        funktionsNr: "T6",
        stichtag: "2027-02-15",
        durchsetzung: "strikt",
      });
      expect(strikt).toMatchObject({
        erlaubt: false,
        blockiert: true,
        waereBlockiert: true,
        status: 403,
        code: TARIF_FEHLERCODES.NICHT_ENTHALTEN,
        durchsetzung: "strikt",
      });

      const dsgvo = pruefeTarifZugriff({
        betrieb: basisBetrieb,
        funktionsNr: "dsgvo",
        stichtag: "2027-02-15",
        durchsetzung: "strikt",
      });
      expect(dsgvo).toMatchObject({ erlaubt: true, blockiert: false, status: 200 });

      const aus = pruefeTarifZugriff({
        betrieb: basisBetrieb,
        funktionsNr: "T6",
        stichtag: "2027-02-15",
        durchsetzung: "aus",
      });
      expect(aus).toMatchObject({ erlaubt: true, blockiert: false, waereBlockiert: false, durchsetzung: "aus" });
    });
  });

  describe("12.04 — Import-, Schichtmodell- und standard-an-Schalter (!== 'aus' vs. === 'true')", () => {
    it("Import- und Pflege-Schalter schalten ausschließlich bei exaktem 'true'", () => {
      const streng = [
        ["CENTRIC_IMPORT_AKTIV", importAn],
        ["CENTRIC_IMPORT_PLANMUSTER", planmusterAn],
        ["CENTRIC_SCHICHTMODELL_PFLEGE", schichtmodellPflegeAn],
      ];
      for (const [name, fn] of streng) {
        delete process.env[name];
        expect(fn(), `${name} unset`).toBe(false);
        for (const w of ["", "1", "an", "ja", "TRUE", " true", "true ", "false"]) {
          process.env[name] = w;
          expect(fn(), `${name}=${JSON.stringify(w)}`).toBe(false);
        }
        process.env[name] = "true";
        expect(fn(), `${name}=true`).toBe(true);
      }
    });

    it("standard-an-Schalter prüfen strikt !== 'aus' ohne Trim/Lowercase-Normalisierung", () => {
      const standardAn = [
        ["CENTRIC_SCHICHTMODELL_WIRKUNG", schichtmodellWirkungAn],
        ["CENTRIC_KORREKTUR_KLAERUNGSFRIST", klaerungsfristAn],
        ["CENTRIC_KLAERUNGSBERICHT", klaerungsberichtAn],
        ["CENTRIC_KALENDER_UMSTELLUNG", kalenderUmstellungAn],
      ];
      for (const [name, fn] of standardAn) {
        delete process.env[name];
        expect(fn(), `${name} unset`).toBe(true);
        for (const w of ["", "an", "true", "false", "0", "AUS", " aus", "aus "]) {
          process.env[name] = w;
          expect(fn(), `${name}=${JSON.stringify(w)}`).toBe(true);
        }
        process.env[name] = "aus";
        expect(fn(), `${name}=aus`).toBe(false);
      }
      expect(KB_GENEHMIGT_DURCH_ZEITABLAUF).toBe(false);
      expect(REGISTER.CENTRIC_SCHICHTMODELL_WIRKUNG.quelle).toContain('!== "aus"');
      expect(REGISTER.CENTRIC_KORREKTUR_KLAERUNGSFRIST.quelle).toContain('!== "aus"');
      expect(REGISTER.CENTRIC_KALENDER_UMSTELLUNG.quelle).toContain('!== "aus"');
    });

    it("Schichtmodell-Planwirkung bleibt ohne gültigen Stichtag und Freigabeliste fail-closed", () => {
      expect(SCHICHTMODELL_WIRKUNG_FRUEHESTENS).toBe("2027-01-01");
      expect(schichtmodellWirkungAb()).toBeNull();
      expect(schichtmodellWirkungWirksam()).toBe(false);

      for (const ungueltig of ["", "2026-12-01", "2027-01-15", "2027-02-30", "ungueltig"]) {
        process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = ungueltig;
        expect(schichtmodellWirkungAb(), ungueltig).toBeNull();
        expect(schichtmodellWirkungWirksam(), ungueltig).toBe(false);
      }

      process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "2027-01-01";
      expect(schichtmodellWirkungWirksam()).toBe(true);
      process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "aus";
      expect(schichtmodellWirkungWirksam()).toBe(false);

      delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG;
      const betrieb = { id: "b1", schichtmodellWirkungAb: "2027-02-01" };
      for (const liste of [undefined, "", "true", "raum-a/b1=2026-12-01", "raum-a/b1=2027-02-15", "raum-a/b1=2027-02-01,raum-a/b1=2027-03-01"]) {
        if (liste === undefined) delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE;
        else process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = liste;
        expect(schichtmodellWirkungBetriebe().eintraege.size, String(liste)).toBe(0);
        expect(schichtmodellWirkungBetriebStichtag("raum-a", "b1"), String(liste)).toBeNull();
        expect(wirkungsbeginnServer(betrieb, "2027-01-01", { raum: "raum-a" }), String(liste)).toBe(false);
      }

      process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = "raum-a/b1=2027-02-01";
      expect(wirkungsbeginnServer(betrieb, "2027-01-01", { raum: "raum-a" })).toBe("2027-02-01");
      expect(wirkungsbeginnServer(betrieb, "2027-01-01", { raum: "raum-b" })).toBe(false);
      expect(wirkungsbeginnServer(betrieb, "2027-01-01")).toBe(false);
    });
  });

  describe("21.01 — CENTRIC_AUSFALLKETTE_AN & CENTRIC_AUSFALLKETTE_TAKT_MS", () => {
    it("Master-Schalter ist Vorgabe AUS; Alt-Fallback greift nur bei ungesetztem CENTRIC_AUSFALLKETTE_AN", () => {
      expect(AUSFALLKETTE_AN).toBe(false);
      expect(ausfallketteMasterAn({})).toBe(false);
      expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "1" })).toBe(false);
      expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "TRUE" })).toBe(false);
      expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "an" })).toBe(false);
      expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "true" })).toBe(true);
      expect(ausfallketteMasterAn({ AUSFALLKETTE_AN: "true" })).toBe(true);
      expect(ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "false", AUSFALLKETTE_AN: "true" })).toBe(false);
    });

    it("Takt bleibt außerhalb CENTRIC_QA_MODUS=1 fest 30000 ms und klemmt im QA-Modus auf 200..30000 ms", () => {
      expect(ausfallketteTaktMs({})).toBe(30_000);
      expect(ausfallketteTaktMs({ CENTRIC_AUSFALLKETTE_TAKT_MS: "250" })).toBe(30_000);
      expect(ausfallketteTaktMs({ CENTRIC_QA_MODUS: "true", CENTRIC_AUSFALLKETTE_TAKT_MS: "250" })).toBe(30_000);
      expect(ausfallketteTaktMs({ CENTRIC_QA_MODUS: "1" })).toBe(500);
      expect(ausfallketteTaktMs({ CENTRIC_QA_MODUS: "1", CENTRIC_AUSFALLKETTE_TAKT_MS: "50" })).toBe(200);
      expect(ausfallketteTaktMs({ CENTRIC_QA_MODUS: "1", CENTRIC_AUSFALLKETTE_TAKT_MS: "99999" })).toBe(30_000);
      expect(ausfallketteTaktMs({ CENTRIC_QA_MODUS: "1", AUSFALLKETTE_TAKT_MS: "750" })).toBe(750);
      expect(ausfallketteTaktMs({ CENTRIC_QA_MODUS: "1", CENTRIC_AUSFALLKETTE_TAKT_MS: "1200", AUSFALLKETTE_TAKT_MS: "750" })).toBe(1200);
    });
  });

  describe("PB-29 — CENTRIC_MITBESTIMMUNG_WORKFLOW", () => {
    it("nur exaktes 'true' schaltet ein; Konstante und Fristfiktion bleiben strikt false", () => {
      expect(CENTRIC_MITBESTIMMUNG_WORKFLOW).toBe(false);
      expect(MB_GENEHMIGT_DURCH_ZEITABLAUF).toBe(false);

      for (const w of [undefined, "", "false", "1", "TRUE", " true", "true ", "an", "ja"]) {
        if (w === undefined) delete process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW;
        else process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW = w;
        expect(mitbestimmungWorkflowSchalterAn(), String(w)).toBe(false);
        expect(mitbestimmungWorkflowAktiv(), String(w)).toBe(false);
      }

      process.env.CENTRIC_MITBESTIMMUNG_WORKFLOW = "true";
      expect(mitbestimmungWorkflowSchalterAn()).toBe(true);
      expect(mitbestimmungWorkflowAktiv()).toBe(true);
    });

    it("vorgangErstellen weist ohne aktivierten Schalter fail-closed mit WORKFLOW_DEAKTIVIERT ab", () => {
      const r = vorgangErstellen({
        id: "mb-1",
        gegenstand: "regelwerk",
        titel: "Testregel",
        geltungsbereich: "ALLE",
        snapshot: { a: 1 },
        am: "2026-12-25T10:00:00.000Z",
        akteur: { rolle: "leitung", person: "l1", einheit: "ALLE" },
      });
      expect(r.ok).toBe(false);
      expect(r.code).toBe("WORKFLOW_DEAKTIVIERT");
    });
  });

  describe("PB-41 — CENTRIC_KALENDER_UMSTELLUNG & CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE", () => {
    it("verwirft ungültige, zu frühe oder widersprüchliche Stichtage fail-closed und liefert Warnungen", () => {
      expect(KALENDER_UMSTELLUNG_FRUEHESTENS).toBe("2026-12-25");
      expect(kalenderUmstellungAn()).toBe(true);
      expect(kalenderUmstellungBetriebe().eintraege.size).toBe(0);
      expect(kalenderUmstellungStichtag("raum-a", "b1")).toBeNull();
      expect(kalenderUmstellungWarnungen().length).toBeGreaterThan(0);

      process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE = [
        "kaputt",
        "raum-a/b1=2026-12-24",
        "raum-a/b2=2027-02-30",
        "raum-a/b3=2027-02-01",
        "raum-a/b3=2027-03-01",
        "raum-a/b4=2027-02-01",
      ].join(",");

      const ergebnis = kalenderUmstellungBetriebe();
      expect(ergebnis.form).toBe(2);
      expect(ergebnis.zuFrueh).toBe(1);
      expect(ergebnis.widerspruch.has("raum-a/b3")).toBe(true);
      expect(ergebnis.eintraege.size).toBe(1);
      expect(kalenderUmstellungStichtag("raum-a", "b4")).toBe("2027-02-01");
      expect(kalenderUmstellungStichtag("raum-b", "b4")).toBeNull();

      process.env.CENTRIC_KALENDER_UMSTELLUNG = "aus";
      expect(kalenderUmstellungStichtag("raum-a", "b4")).toBeNull();
    });
  });
});
