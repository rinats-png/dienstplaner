/* ==========================================================================
   21.01 — Ausfallkette: Anzeige des Server-Masters in der Karte „Automatik“ (Opt-in-Fluss, Betreiber-Master).

   Das Betriebs-Opt-in (einstellungen.ausfallkette.an + freigabeRef + Zustellprüfung) steht in p0-ac-ui-optin-regression.test.js.
   Hier: GET /api/bestand meldet Leitung und Planung `ausfallketteMaster: true` nur, wenn CENTRIC_AUSFALLKETTE_AN genau „true“ ist
   (sonst keine Angabe); die Karte zeigt den Stand ehrlich an. Der Master bleibt Betreibersache: Die Oberfläche kann ihn nicht setzen,
   und ohne ihn startet und versendet die Kette nichts.
   ========================================================================== */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, it, expect, afterAll, beforeEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const SPM = vi.hoisted(() => ({ zugang: () => ({}) }));
vi.mock("../src/speicher.js", async (importOriginal) => {
  const orig = await importOriginal();
  return { ...orig, zugangsdaten: () => SPM.zugang() };
});

import { AutomatikEinstellungen } from "../src/ansichten/automatisierung/AutomatikEinstellungen.jsx";
import { auswertungSchalterSetzen, auswertungAn } from "../src/lib/auswertung-schalter.js";

const MASTER = "CENTRIC_AUSFALLKETTE_AN";
const ALT = process.env[MASTER];
afterAll(() => { if (ALT === undefined) delete process.env[MASTER]; else process.env[MASTER] = ALT; auswertungSchalterSetzen({}); });

const mandant = (einst = {}) => ({
  id: "m-f2101", name: "Testbetrieb", einheitLabel: "Bereich", einheiten: [{ id: "e1", name: "Station A" }],
  personen: [{ id: "p1", vorname: "Lea", nachname: "Leitung", rolle: "leitung", status: "aktiv", eintritt: "2024-01-01", wochenstunden: 40,
    zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }], qualifikationen: [] }],
  qualifikationen: [], dienstarten: [], abwesenheiten: [], freigaben: {}, vorgaben: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4, ...einst },
});
const sitz = (m) => ({ rolle: "kunde", zugangRolle: "leitung", mandant: m, person: m.personen[0], demo: false });
const karte = (einst) => renderToStaticMarkup(h(AutomatikEinstellungen, { sitz: sitz(mandant(einst)), akt: {} }));

describe("Oberfläche: Server-Master in der Karte", () => {
  beforeEach(() => { SPM.zugang = () => ({}); auswertungSchalterSetzen({}); });

  it("ohne Meldung des Servers gilt der Master als aus (fail-closed) und der Opt-in bleibt als gespeichert erklärt", () => {
    expect(auswertungAn("ausfallketteMaster")).toBe(false);
    const html = karte({ ausfallkette: { an: false } });
    expect(html).toContain("CENTRIC_AUSFALLKETTE_AN");
    expect(html).toMatch(/\(Betreiber\): aus\./);
    expect(html).toContain("startet und versendet aber nichts");
  });

  it("meldet der Server den Master als an, zeigt die Karte „an“ und sagt, wann der Opt-in wirkt", () => {
    auswertungSchalterSetzen({ ausfallketteMaster: true });
    expect(auswertungAn("ausfallketteMaster")).toBe(true);
    const html = karte({ ausfallkette: { an: false } });
    expect(html).toMatch(/\(Betreiber\): an\./);
    expect(html).toContain("wirkt, sobald Freigabereferenz und Zustellprüfung dokumentiert sind");
    expect(html).not.toContain("startet und versendet aber nichts");
  });

  it("nur der boolesche Wert true zählt (kein String, keine Zahl); die Merker werden bei jeder Antwort neu gesetzt", () => {
    for (const w of ["true", 1, "TRUE", "an", null, undefined]) {
      auswertungSchalterSetzen({ ausfallketteMaster: w });
      expect(auswertungAn("ausfallketteMaster"), String(w)).toBe(false);
    }
    auswertungSchalterSetzen({ ausfallketteMaster: true });
    auswertungSchalterSetzen({});
    expect(auswertungAn("ausfallketteMaster")).toBe(false);
  });

  it("der Opt-in-Schalter bleibt unabhängig vom Master bedienbar (Master an oder aus)", () => {
    for (const master of [false, true]) {
      auswertungSchalterSetzen({ ausfallketteMaster: master });
      const html = karte({ ausfallkette: { an: false } });
      expect(html).toMatch(/role="switch"[^>]*aria-label="Automatische Ausfallkette für diesen Betrieb aktivieren"/);
      expect(html).not.toMatch(/aria-label="Automatische Ausfallkette für diesen Betrieb aktivieren"[^>]*disabled/);
    }
  });
});

describe("Server: GET /api/bestand meldet den Master nur an Leitung und Planung", () => {
  const LIMIT = 180000;
  /** Frisch importieren: AUSFALLKETTE_AN wird beim Laden des Moduls festgelegt. */
  async function lauf(wert, pruefe) {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-29T09:00:00Z"));
    vi.resetModules();
    if (wert === undefined) delete process.env[MASTER]; else process.env[MASTER] = wert;
    const { aufbauen } = await import("./hilfen/szenario.mjs");
    const Z = await aufbauen("f2101master");
    try {
      const ausfall = await import("../server/lib/ausfallkette.mjs");
      await pruefe(Z, ausfall.AUSFALLKETTE_AN);
    } finally {
      await Z.abbauen();
      vi.useRealTimers();
    }
  }
  const lies = async (Z, rolle, name) => {
    const x = await Z.arbeitsbereich(name, { rolle });
    const r = await Z.bearer(Z.daten, "/api/bestand", x.token);
    expect(r.status, JSON.stringify(r.daten).slice(0, 200)).toBe(200);
    return r.daten;
  };

  it("Master an: Leitung und Planung erhalten ausfallketteMaster: true, Beschäftigte keine Angabe", async () => {
    await lauf("true", async (Z, master) => {
      expect(master).toBe(true);
      expect((await lies(Z, "leitung", "m-an-l")).ausfallketteMaster).toBe(true);
      expect((await lies(Z, "planer", "m-an-p")).ausfallketteMaster).toBe(true);
      expect("ausfallketteMaster" in (await lies(Z, "mitarbeiter", "m-an-m"))).toBe(false);
    });
  }, LIMIT);

  it("Master aus (unbelegt und jeder andere Wert): keine Angabe, auch nicht an die Leitung", async () => {
    for (const wert of [undefined, "false", "1", "TRUE"]) {
      await lauf(wert, async (Z, master) => {
        expect(master, String(wert)).toBe(false);
        expect("ausfallketteMaster" in (await lies(Z, "leitung", `m-aus-${String(wert).toLowerCase()}`)), String(wert)).toBe(false);
      });
    }
  }, LIMIT);

  it("Master an: Demo-, Sicherungs-, Intelligence- und Platzhaltersitzungen erhalten weder ausfallketteMaster noch starten sie Ketten", async () => {
    await lauf("true", async (Z, master) => {
      expect(master).toBe(true);
      const { ladeBetriebsketten } = await import("../server/lib/ausfallkette-takt.mjs");
      const { betriebstag } = await import("../server/lib/betriebszeit.mjs");
      const { addDays } = await import("../src/regelwerk.js");
      const base = await Z.arbeitsbereich("m-demo-guard", { rolle: "leitung" });
      const getRes = await Z.bearer(Z.daten, "/api/bestand", base.token);
      expect(getRes.status).toBe(200);
      const morgen = addDays(betriebstag(new Date()), 20);
      const tagReal = addDays(betriebstag(new Date()), 21);
      const b = structuredClone(getRes.daten.bestand);
      const m = b.mandanten[0];
      m.personen[0] = { ...m.personen[0], imSchichtdienst: true, status: "aktiv" };
      m.dienstarten = [{ id: "F", name: "Frühdienst", kurz: "F", start: "06:00", ende: "14:00", pause: 30, faktor: 1, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } }];
      m.zyklus = { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"], vorlage: null };
      m.abweichungen = { ...(m.abweichungen || {}), [`${m.personen[0].id}|${morgen}`]: "F", [`${m.personen[0].id}|${tagReal}`]: "F" };
      m.einstellungen = {
        ...(m.einstellungen || {}),
        ausfallkette: {
          an: true,
          freigabeRef: "REF-TEST-2101",
          zustellpruefungOk: true,
          zustellpruefungAm: "2026-12-20",
          zustellpruefungRef: "ZP-TEST-2101",
        },
      };
      // D-01 / L1: Echte (nicht-trockene) Mail- und Push-Zustellbelege im isolierten Teststore hinterlegen.
      const { statusSchluessel: zustellStatusSchluessel } = await import("../server/lib/versand.mjs");
      const zpStore = Z.laden();
      const zpZeit = "2026-12-20T09:00:00.000Z";
      await zpStore.setJSON(zustellStatusSchluessel(base.raum, m.id, "zp-mail-2101", "mail"), { status: "gesendet", versuche: 1, zeit: zpZeit, nid: "zp-mail-2101" });
      await zpStore.setJSON(zustellStatusSchluessel(base.raum, m.id, "zp-push-2101", "push"), { status: "gesendet", versuche: 1, zeit: zpZeit, nid: "zp-push-2101" });
      const setupPut = await Z.bearer(Z.daten, "/api/bestand", base.token, { methode: "PUT", rumpf: { bestand: b, etag: getRes.daten.etag } });
      expect(setupPut.status, JSON.stringify(setupPut.daten).slice(0, 200)).toBe(200);

      const arbeiteMitSonderSitzung = async (suffix, extra) => {
        const sObj = await Z.S.sitzungAnlegen({
          bestand: base.raum,
          rolle: "leitung",
          person: m.personen[0].id,
          betrieb: 0,
          konto: `konto:sonder-${suffix}`,
          name: `Sonder-${suffix}`,
          ...extra,
        });
        const tok = sObj.token;
        const rGet = await Z.bearer(Z.daten, "/api/bestand", tok);
        if (extra.demo === true) expect(rGet.status, `${suffix} GET`).toBe(200);
        else expect([200, 401, 403], `${suffix} GET`).toContain(rGet.status);
        if (rGet.status === 200) expect("ausfallketteMaster" in rGet.daten, `${suffix} ausfallketteMaster`).toBe(false);
        return { tok, rGet };
      };

      const kettenVorDemo = await ladeBetriebsketten(Z.laden(), base.raum, m.id);
      const demo = await arbeiteMitSonderSitzung("demo", { demo: true });
      const bDemo = structuredClone(demo.rGet.daten.bestand);
      bDemo.mandanten[0].abwesenheiten = [
        ...(bDemo.mandanten[0].abwesenheiten || []),
        { id: "abw-demo-2101", personId: m.personen[0].id, art: "urlaub", von: morgen, bis: morgen, status: "genehmigt" },
      ];
      const putDemo = await Z.bearer(Z.daten, "/api/bestand", demo.tok, { methode: "PUT", rumpf: { bestand: bDemo, etag: demo.rGet.daten.etag } });
      expect(putDemo.status, JSON.stringify(putDemo.daten).slice(0, 200)).toBe(200);
      const kettenNachDemo = await ladeBetriebsketten(Z.laden(), base.raum, m.id);
      expect(kettenNachDemo.length).toBe(kettenVorDemo.length);
      expect(kettenNachDemo.filter((k) => k.ausloeser === "abwesenheit" && k.datum === morgen)).toEqual([]);

      await arbeiteMitSonderSitzung("sicherung", { nurSicherung: true });
      await arbeiteMitSonderSitzung("intel", { intelligence: true });
      await arbeiteMitSonderSitzung("platzhalter", { platzhalter: true });

      // Gegenprobe (Positivkontrolle): Echte Leitungssitzung darf denselben Auslöser starten.
      const realGet = await Z.bearer(Z.daten, "/api/bestand", base.token);
      const bReal = structuredClone(realGet.daten.bestand);
      bReal.mandanten[0].abwesenheiten = [
        ...(bReal.mandanten[0].abwesenheiten || []),
        { id: "abw-real-2101", personId: m.personen[0].id, art: "urlaub", von: tagReal, bis: tagReal, status: "genehmigt" },
      ];
      const putReal = await Z.bearer(Z.daten, "/api/bestand", base.token, { methode: "PUT", rumpf: { bestand: bReal, etag: realGet.daten.etag } });
      expect(putReal.status, JSON.stringify(putReal.daten).slice(0, 200)).toBe(200);
      const kettenNachReal = await ladeBetriebsketten(Z.laden(), base.raum, m.id);
      expect(kettenNachReal.some((k) => k.ausloeser === "abwesenheit" && k.datum === tagReal)).toBe(true);

      const datenSrc = await readFile(path.resolve(import.meta.dirname, "../server/funktionen/daten.mjs"), "utf8");
      const guardRe = /s\.demo !== true && s\.nurSicherung !== true\s+&& s\.intelligence !== true && s\.platzhalter !== true/;
      expect(datenSrc).toMatch(new RegExp(`AUSFALLKETTE_AN === true && s\\.rolle !== "betreiber" && !loeschweg\\s+&& ${guardRe.source}`));
      expect(datenSrc).toMatch(new RegExp(`AUSFALLKETTE_AN === true && aktionK === "endgueltig" && x\\.fallK\\s+&& ${guardRe.source}`));
    });
  }, LIMIT);
});
