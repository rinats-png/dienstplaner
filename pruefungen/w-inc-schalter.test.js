/* ==========================================================================
   W-INC-SCHALTER: Regressionstests für FB1-11, FB1-19, FB2-13, FB4-16, FB2-17
   und UNFERTIG:teilspeicherung (Drift-Abgleich Register ↔ CENTRIC-STAND.md,
   UI-Degradation bei ausgeschalteten Schaltern, planhistorie-Kopplung und
   unveränderte Rechts-/Kommerzsperren).
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { erzeugeImportSchnittstelle, IMPORT_DATEI_AKTIV, IMPORT_AUS_TEXT, IMPORT_PFADE } from "../src/lib/import-schnittstelle.js";
import { ImportDatei } from "../src/ansichten/import-datei.jsx";
import { ImportSchicht, ImportPlanhistorieAnsicht, PlanhistorieArchiv } from "../src/ansichten/import-schicht.jsx";
import { auswertungAn, auswertungSchalterSetzen } from "../src/lib/auswertung-schalter.js";
import { erzeugeAttrappe } from "./hilfen/import-schnittstelle-attrappe.mjs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";
import { importAn, planmusterAn } from "../server/lib/schalter.mjs";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { LOESCHWIRKUNG_FREIGEGEBEN, REGELREGISTER_WIRKSAM } from "../server/lib/regelregister.mjs";
import { AUSFALLKETTE_AN } from "../server/lib/ausfallkette.mjs";
import { ART17_VORZEITIG_FREIGEGEBEN } from "../src/ansichten/datenschutz.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");

const SCHALTER_REG = JSON.parse(lies("docs/acc45/RELEASE-SCHALTER.json"));
const UNFERTIG_REG = JSON.parse(lies("docs/acc45/RELEASE-UNFERTIG.json"));
const CENTRIC_STAND = lies("docs/CENTRIC-STAND.md");

const fetchBare404 = async () => new Response(JSON.stringify({ fehler: "Gibt es nicht." }), {
  status: 404,
  headers: { "content-type": "application/json" },
});
const fetchCoded404 = async () => new Response(JSON.stringify({ code: "NICHT_GEFUNDEN", fehler: "Importvorgang nicht gefunden." }), {
  status: 404,
  headers: { "content-type": "application/json" },
});

afterEach(() => {
  auswertungSchalterSetzen({});
  delete process.env.CENTRIC_IMPORT_AKTIV;
  delete process.env.CENTRIC_IMPORT_PLANMUSTER;
});

describe("FB1-11: Import-Schnittstelle degradiert auf allen 5 Wegen bei 404 ohne Code", () => {
  it("IMPORT_DATEI_AKTIV bleibt true, Serverschalter importAn bleibt im Default aus", () => {
    expect(IMPORT_DATEI_AKTIV).toBe(true);
    expect(importAn()).toBe(false);
    expect(planmusterAn()).toBe(false);
  });

  it("mappt 404 ohne Code auf IMPORT_AUS für upload, analyse, vorschau, uebernahme und verwerfen", async () => {
    const s = erzeugeImportSchnittstelle({ fetchFn: fetchBare404 });
    const ergebnisse = await Promise.all([
      s.upload({ name: "p.csv", size: 12 }, "personal"),
      s.analyse({ vorgang: "v1", blatt: 0, zuordnung: {} }),
      s.vorschau({ vorgang: "v1", entscheidungen: {}, bestaetigungen: {} }),
      s.schichtVorschau({ vorgang: "v1", von: "2026-01-01", bis: "2026-01-31", modelle: {}, entscheidungen: {} }),
      s.zeitraumVorschau({ vorgang: "v1", von: "2026-01-01", bis: "2026-01-31" }),
      s.uebernahme({ vorgang: "v1", bestaetigung: "b1" }),
      s.verwerfen({ vorgang: "v1" }),
    ]);
    expect(Object.keys(IMPORT_PFADE)).toHaveLength(5);
    for (const r of ergebnisse) {
      expect(r).toMatchObject({ ok: false, status: 404, code: "IMPORT_AUS" });
      expect(r.fehler).toMatch(/noch nicht freigeschaltet/);
    }
  });

  it("lässt 404 mit explizitem Code NICHT_GEFUNDEN auf allen Wegen unverändert", async () => {
    const s = erzeugeImportSchnittstelle({ fetchFn: fetchCoded404 });
    for (const r of [
      await s.upload({ name: "p.csv", size: 12 }, "personal"),
      await s.analyse({ vorgang: "v1", blatt: 0, zuordnung: {} }),
      await s.vorschau({ vorgang: "v1", entscheidungen: {}, bestaetigungen: {} }),
      await s.uebernahme({ vorgang: "v1", bestaetigung: "b1" }),
      await s.verwerfen({ vorgang: "v1" }),
    ]) {
      expect(r).toMatchObject({ ok: false, status: 404, code: "NICHT_GEFUNDEN" });
    }
  });
});

describe("FB1-19: Planhistorie-Speicherangebot folgt planhistorieArchiv && planmusterImport", () => {
  const leerAblauf = {
    hochladen() {}, verwerfen() {}, zuordnen() {}, zeitraumSetzen() {}, zeitraumAuswerten() {},
  };

  it("ohne planmusterImport: HistorieWahl verspricht kein Speichern und PlanhistorieArchiv zeigt keinen Speicher-Knopf", () => {
    auswertungSchalterSetzen({ planhistorieArchiv: true, planmusterImport: false });
    const wahlHtml = renderToStaticMarkup(h(ImportPlanhistorieAnsicht, {
      z: { schritt: "wahl", laeuft: false, fehler: null },
      a: leerAblauf,
      personen: [],
    }));
    expect(wahlHtml).toContain("Nichts wird gespeichert und kein vorhandener Plan verändert.");
    expect(wahlHtml).not.toContain("wenn du es ausdrücklich wählst");

    const archivHtml = renderToStaticMarkup(h(PlanhistorieArchiv, {
      personen: [],
      auftrag: { vorgang: "v1", von: "2025-03-01", bis: "2025-03-31" },
      dienst: async () => ({ eintraege: [], aufbewahrung: { monate: 24 } }),
    }));
    expect(archivHtml).not.toContain("getrennt speichern");
    expect(archivHtml).toContain("Das Speichern historischer Pläne ist derzeit nicht freigeschaltet");
  });

  it("mit planhistorieArchiv und planmusterImport: Speicherhinweis und Speicher-Knopf sind sichtbar", () => {
    auswertungSchalterSetzen({ planhistorieArchiv: true, planmusterImport: true });
    const wahlHtml = renderToStaticMarkup(h(ImportPlanhistorieAnsicht, {
      z: { schritt: "wahl", laeuft: false, fehler: null },
      a: leerAblauf,
      personen: [],
    }));
    expect(wahlHtml).toContain("Gespeichert wird nur, wenn du es ausdrücklich wählst");

    const archivHtml = renderToStaticMarkup(h(PlanhistorieArchiv, {
      personen: [],
      auftrag: { vorgang: "v1", von: "2025-03-01", bis: "2025-03-31" },
      dienst: async () => ({ eintraege: [], aufbewahrung: { monate: 24 } }),
    }));
    expect(archivHtml).toContain("01.03.2025 bis 31.03.2025 getrennt speichern");
  });

  it("PlanhistorieArchiv fängt 404 „Gibt es nicht.“ beim Speichern verständlich ab", () => {
    const src = lies("src/ansichten/import-schicht.jsx");
    expect(src).toContain('rumpf && rumpf.aktion === "speichern" && e && e.status === 404');
    expect(src).toContain("Lesen und Löschen bleiben möglich.");
  });
});

describe("Registerabgleich gegen CENTRIC-STAND.md (FB1-11, FB1-19, FB2-13, FB4-16, FB2-17, UNFERTIG:teilspeicherung)", () => {
  const V = SCHALTER_REG.variablen;
  const AKTIV_ENV = [
    "CENTRIC_IMPORT_AKTIV",
    "CENTRIC_IMPORT_PLANMUSTER",
    "CENTRIC_ALTPLAN_VORSCHAU",
    "CENTRIC_VORGABEN_PROBELAUF",
    "CENTRIC_BERICHT_WUNSCH",
    "CENTRIC_LEITSTAND_HINWEISE",
    "CENTRIC_PLAN_NACHTRAG",
    "CENTRIC_JARBSCHG13_HINWEIS",
    "CENTRIC_REGELREGISTER_SCHREIBEN",
    "CENTRIC_LOHNARTEN_EDITOR",
    "CENTRIC_LOHN_MEHRARBEIT_WAHL",
    "CENTRIC_LOHN_ZUSCHLAGSBASIS",
    "CENTRIC_LOHN_KLAERUNG",
    "CENTRIC_TARIFWECHSEL_ZUSTIMMUNG",
    "CENTRIC_TEILSPEICHERUNG",
    "CENTRIC_ABSCHLUSS_SEGMENTWEISE",
    "CENTRIC_ABSCHLUSS_OHNE_SPERRE",
  ];
  const AKTIV_ENV_VORBEHALT = [
    "CENTRIC_BR_GELTUNG_SERVER",
    "CENTRIC_LOHN_ZWEITE_FREIGABE",
    "CENTRIC_LOHN_STORNO",
    "CENTRIC_LOHN_FOLGEMONATE",
    "CENTRIC_LOHN_FREIGABE_PERSON",
    "CENTRIC_LOHN_AUSNAHME_GESETZLICH",
    "CENTRIC_STEMPEL_SEGMENTWEISE",
  ];

  it("alle abgeglichenen Schalter behalten klasse schalter-aus und passen zu docs/CENTRIC-STAND.md", () => {
    expect(SCHALTER_REG.produktionsStandHinweis).toMatch(/schalter-aus bleibt als Vorlagen-Guard/);
    for (const name of AKTIV_ENV) {
      expect(CENTRIC_STAND, name).toContain(`\`${name}\``);
      expect(V[name], name).toMatchObject({ klasse: "schalter-aus", produktionsStand: "aktiv-env" });
      expect(V[name].produktionsHinweis, name).toBeTruthy();
    }
    for (const name of AKTIV_ENV_VORBEHALT) {
      expect(CENTRIC_STAND, name).toContain(`\`${name}\``);
      expect(V[name], name).toMatchObject({ klasse: "schalter-aus", produktionsStand: "aktiv-env-mit-vorbehalt" });
      expect(V[name].produktionsHinweis, name).toBeTruthy();
    }
  });

  it("FB2-17 & UNFERTIG:teilspeicherung kennzeichnen Vorlagen-Guard und Produktionsstand konsistent", () => {
    const teil = UNFERTIG_REG.funktionen.find((f) => f.id === "teilspeicherung");
    const abschl = UNFERTIG_REG.funktionen.find((f) => f.id === "abschluss-segmentweise");
    expect(teil).toMatchObject({ produktionsStand: "aktiv-env", ssotPakete: ["WP-48"] });
    expect(teil.stand).toMatch(/Vorlagen-Guard/);
    expect(teil.stand).toMatch(/CENTRIC_TEILSPEICHERUNG=true/);
    expect(abschl).toMatchObject({ produktionsStand: "aktiv-env", ssotPakete: ["WP-48"] });
    expect(abschl.stand).toMatch(/Vorlagen-Guard/);
    expect(abschl.stand).toMatch(/CENTRIC_ABSCHLUSS_SEGMENTWEISE=true/);
  });

  it("rechtliche und kommerzielle Sperren bleiben unangetastet geschlossen", () => {
    expect(FREIGEGEBENER_STAND).toBeNull();
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(AUSFALLKETTE_AN).toBe(false);
    expect(ART17_VORZEITIG_FREIGEGEBEN).toBe(false);
    const gk = lies("server/funktionen/grosskunden.mjs");
    expect(gk).toContain("buchungAktiv: false");
    expect(gk).not.toContain("buchungAktiv: true");
  });
});

describe("W8 FB1-11 & FB1-19: Fail-closed UI-Dialoge und GET /api/bestand Flag-Propagation", () => {
  it("importAktiv ist fail-closed in auswertung-schalter.js", () => {
    expect(auswertungAn("importAktiv")).toBe(false);
    for (const wert of ["true", 1, null, undefined, {}]) {
      auswertungSchalterSetzen({ importAktiv: wert });
      expect(auswertungAn("importAktiv"), JSON.stringify(wert)).toBe(false);
    }
    auswertungSchalterSetzen({ importAktiv: true });
    expect(auswertungAn("importAktiv")).toBe(true);
  });

  it("ImportDatei und ImportSchicht zeigen bei importAktiv=false IMPORT_AUS_TEXT ohne aktives Datei-Input", () => {
    const schnittstelle = erzeugeAttrappe();
    auswertungSchalterSetzen({ importAktiv: false });
    const dateiAus = renderToStaticMarkup(h(ImportDatei, { schnittstelle, onClose() {} }));
    expect(dateiAus).toContain('role="status"');
    expect(dateiAus).toContain(IMPORT_AUS_TEXT);
    expect(dateiAus).not.toContain('type="file"');

    const schichtAus = renderToStaticMarkup(h(ImportSchicht, { schnittstelle, onClose() {}, personen: [] }));
    expect(schichtAus).toContain('role="status"');
    expect(schichtAus).toContain(IMPORT_AUS_TEXT);
    expect(schichtAus).not.toContain('type="file"');

    auswertungSchalterSetzen({ importAktiv: true });
    const dateiAn = renderToStaticMarkup(h(ImportDatei, { schnittstelle, onClose() {} }));
    expect(dateiAn).toContain('type="file"');
    expect(dateiAn).not.toContain(IMPORT_AUS_TEXT);

    const schichtAn = renderToStaticMarkup(h(ImportSchicht, { schnittstelle, onClose() {}, personen: [] }));
    expect(schichtAn).toContain('type="file"');
    expect(schichtAn).not.toContain(IMPORT_AUS_TEXT);
  });

  it("GET /api/bestand meldet importAktiv nur bei CENTRIC_IMPORT_AKTIV=true und importRolleErlaubt, und altplanVorschau nur ohne KI-Notschalter", async () => {
    const tmp = await mkdtemp(path.join(tmpdir(), "w8-fb1-"));
    const prevEnv = {
      CENTRIC_DATEN: process.env.CENTRIC_DATEN,
      CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
      CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
      CENTRIC_IMPORT_AKTIV: process.env.CENTRIC_IMPORT_AKTIV,
      CENTRIC_ALTPLAN_VORSCHAU: process.env.CENTRIC_ALTPLAN_VORSCHAU,
      CENTRIC_KI_NOTSCHALTER: process.env.CENTRIC_KI_NOTSCHALTER,
    };
    try {
      process.env.CENTRIC_DATEN = tmp;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = randomBytes(24).toString("hex");
      delete process.env.CENTRIC_IMPORT_AKTIV;
      delete process.env.CENTRIC_ALTPLAN_VORSCHAU;
      delete process.env.CENTRIC_KI_NOTSCHALTER;

      const { getStore } = await import("../server/lib/ablage.mjs");
      const B = await import("../server/lib/bestand.mjs");
      const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
      const daten = (await import("../server/funktionen/daten.mjs")).default;
      const raum = "w8fb1";
      const person = (id, rolle) => ({
        id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
        email: "", funktion: "Fachkraft", eintritt: "2020-01-01", wochenstunden: 38.5, urlaubsanspruch: 30,
        qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
      });
      await B.bestandSchreiben(getStore({ name: "centric", consistency: "strong" }), raum, {
        version: 9,
        mandanten: [{
          id: "m1", name: "Haus W8", status: "aktiv", einheiten: [{ id: "e1", name: "Bereich 1", versatz: 0 }],
          standorte: [], zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] },
          dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
          qualifikationen: [], einstellungen: { ruhezeit: 11, maxFolge: 6 },
          personen: [person("l1", "leitung"), person("p1", "planer"), person("a1", "mitarbeiter")],
          abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [], bestaetigungen: [],
        }],
      }, { durch: "Prüfung" });

      let nr = 0;
      const getBestand = async (token) => {
        nr += 1;
        const r = await daten(new Request("http://127.0.0.1:3000/api/bestand", {
          headers: {
            host: "127.0.0.1:3000",
            origin: "http://127.0.0.1:3000",
            "x-forwarded-for": `10.88.1.${nr}`,
            authorization: `Bearer ${token}`,
          },
        }), {});
        expect(r.status).toBe(200);
        return r.json();
      };
      const tok = async (rolle, pid) => (await sitzungAnlegen({
        bestand: raum, name: `Test ${rolle}`, rolle, person: pid, betrieb: 0, mandantId: "m1", einheit: null,
      }, 2 * 3600 * 1000)).token;

      const tLT = await tok("leitung", "l1");
      const tPL = await tok("planer", "p1");
      const tMA = await tok("mitarbeiter", "a1");

      // Default: beide aus
      expect((await getBestand(tLT)).importAktiv).toBeUndefined();
      expect((await getBestand(tLT)).altplanVorschau).toBeUndefined();

      // CENTRIC_IMPORT_AKTIV=true: nur leitung und planer
      process.env.CENTRIC_IMPORT_AKTIV = "true";
      expect((await getBestand(tLT)).importAktiv).toBe(true);
      expect((await getBestand(tPL)).importAktiv).toBe(true);
      expect((await getBestand(tMA)).importAktiv).toBeUndefined();

      // CENTRIC_ALTPLAN_VORSCHAU=true + CENTRIC_KI_NOTSCHALTER-Kopplung
      process.env.CENTRIC_ALTPLAN_VORSCHAU = "true";
      expect((await getBestand(tLT)).altplanVorschau).toBe(true);
      process.env.CENTRIC_KI_NOTSCHALTER = `${raum}/m1`;
      expect((await getBestand(tLT)).altplanVorschau).toBeUndefined();
      process.env.CENTRIC_KI_NOTSCHALTER = `${raum}/anderer`;
      expect((await getBestand(tLT)).altplanVorschau).toBe(true);
      process.env.CENTRIC_KI_NOTSCHALTER = "true";
      expect((await getBestand(tLT)).altplanVorschau).toBeUndefined();
    } finally {
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
