/* ==========================================================================
   21.01 — Ausfallkette: Anzeige des Server-Masters in der Karte „Automatik“ (Opt-in-Fluss, Betreiber-Master).

   Das Betriebs-Opt-in (einstellungen.ausfallkette.an + freigabeRef + Zustellprüfung) steht in p0-ac-ui-optin-regression.test.js.
   Hier: GET /api/bestand meldet Leitung und Planung `ausfallketteMaster: true` nur, wenn CENTRIC_AUSFALLKETTE_AN genau „true“ ist
   (sonst keine Angabe); die Karte zeigt den Stand ehrlich an. Der Master bleibt Betreibersache: Die Oberfläche kann ihn nicht setzen,
   und ohne ihn startet und versendet die Kette nichts.
   ========================================================================== */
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
    vi.resetModules();
    if (wert === undefined) delete process.env[MASTER]; else process.env[MASTER] = wert;
    const { aufbauen } = await import("./hilfen/szenario.mjs");
    const Z = await aufbauen("f2101master");
    try {
      const ausfall = await import("../server/lib/ausfallkette.mjs");
      await pruefe(Z, ausfall.AUSFALLKETTE_AN);
    } finally { await Z.abbauen(); }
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
});
