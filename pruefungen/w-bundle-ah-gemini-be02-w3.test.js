/* ==========================================================================
   BE-02 WELLE 3 — 19-FUNKTIONS-DISPATCHER, PARITÄT, §-2-WIRTSCHAFTLICHKEIT
   & BETREIBER-VORPRÜFUNG (rein synthetisch, 0 echte Netzaufrufe, fail-closed)
   ========================================================================== */

import { describe, it, expect, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  geminiKatalogParitaetPruefen,
  geminiWirtschaftlichkeitsBericht,
  geminiAktivierungsVorpruefung,
  erzeugeGeminiFunktionsDispatcher,
} from "../server/lib/intelligence/transport/gemini-dispatcher.mjs";
import { GEMINI_ENV_NAMEN } from "../server/lib/intelligence/transport/gemini-status.mjs";
import { LIVE_SCHLUESSEL_NAME } from "../server/lib/intelligence/gateway/anbieter-live.mjs";
import { erzeugeSchluesselbund, SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEST_KEY = "synth-gemini-w3-mock-key-0123456789abcdef";
const TEST_PROJEKT = "synth-gcp-secret-proj-88";
const BUND_ENV = {
  [SCHLUESSEL_NAMEN.alias]: randomBytes(32).toString("hex"),
  [SCHLUESSEL_NAMEN.mac]: randomBytes(32).toString("hex"),
};

function offenesEnv() {
  return {
    [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
    [LIVE_SCHLUESSEL_NAME]: TEST_KEY,
    [GEMINI_ENV_NAMEN.endpunkt]: "vertex_gemini",
    [GEMINI_ENV_NAMEN.projekt]: TEST_PROJEKT,
    [GEMINI_ENV_NAMEN.region]: "europe-west3",
    [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-20",
    [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "200",
    [GEMINI_ENV_NAMEN.eurJeUsd]: "1.0",
  };
}

function testDeps(overrides = {}) {
  return {
    env: offenesEnv(),
    ladeBestand: async () => ({ version: 9, mandanten: [{ id: "m1", personen: [], einheiten: [] }] }),
    schluesselbund: erzeugeSchluesselbund({ env: BUND_ENV }),
    audit: { pflicht: async () => true, melden: async () => true },
    versionen: { engine: "1.0", regelstand: "1.0", tarifstand: "2026-12" },
    tarifFuer: () => "intelligence",
    senke: async () => {},
    startStand: { betriebe: {}, gesamt: { tag: "2026-12-25", credits: 0, kostenTag: 0 } },
    jetzt: () => Date.parse("2026-12-25T00:00:00.000Z"),
    ...overrides,
  };
}

describe("BE-02 Welle 3: Parität & §-2-Wirtschaftlichkeit", () => {
  it("19-Funktions-Katalog und STARTSTUFE im Router stimmen 1:1 überein (ohne 55-F7B/58)", () => {
    const p = geminiKatalogParitaetPruefen();
    expect(p.ok).toBe(true);
    expect(p.anzahlGesamt).toBe(19);
    expect(p.anzahlFunktionen).toBe(18);
    expect(p.fehlendImKatalog).toEqual([]);
    expect(p.fehlendInStartstufe).toEqual([]);
    expect(p.stufenAbweichungen).toEqual([]);
    expect(p.lokaleWegeAusgeschlossen).toBe(true);
  });

  it("alle vier §-2-Tarife decken ihre Credits im EU- und Global-Profil unter den harten Budgets (8/20/35/4 EUR)", () => {
    for (const euResidenz of [true, false]) {
      const b = geminiWirtschaftlichkeitsBericht({ euResidenz, euroJeUsd: 1.0 });
      expect(b.ok, `eu=${euResidenz}`).toBe(true);
      expect(b.euResidenz).toBe(euResidenz);
      expect(b.alleTarifeDeckenCredits, `eu=${euResidenz}`).toBe(true);
      expect(b.tarife.intelligence.apiBudgetEuro).toBe(8);
      expect(b.tarife.plus.apiBudgetEuro).toBe(20);
      expect(b.tarife.max.apiBudgetEuro).toBe(35);
      expect(b.tarife.zusatzpaket.apiBudgetEuro).toBe(4);
      expect(b.tarife.intelligence.restErloesEuro).toBe(11);
      expect(b.tarife.plus.restErloesEuro).toBe(19);
      expect(b.tarife.max.restErloesEuro).toBe(54);
    }
  });
});

describe("BE-02 Welle 3: Aktivierungsvorprüfung ohne Leaks", () => {
  it("meldet bereit=false auf leerer/unvollständiger Umgebung und bereit=true auf vollständiger Testumgebung ohne Secrets", () => {
    const leer = geminiAktivierungsVorpruefung({});
    expect(leer.schema).toBe("centric-be02-vorpruefung/v1");
    expect(leer.bereit).toBe(false);
    expect(leer.status.fehlend.length).toBeGreaterThan(0);

    const teil = geminiAktivierungsVorpruefung({ ...offenesEnv(), [GEMINI_ENV_NAMEN.avvDatum]: "" });
    expect(teil.bereit).toBe(false);
    expect(teil.status.fehlend).toContain("AVV_DATUM_FEHLT");

    const voll = geminiAktivierungsVorpruefung(offenesEnv());
    expect(voll.bereit).toBe(true);
    expect(voll.paritaet.ok).toBe(true);
    expect(voll.wirtschaftlichkeit.ok).toBe(true);
    const roh = JSON.stringify([leer, teil, voll]);
    expect(roh).not.toContain(TEST_KEY);
    expect(roh).not.toContain(TEST_PROJEKT);
  });
});

describe("BE-02 Welle 3: Fail-closed Funktions-Dispatcher", () => {
  it("lehnt lokale/unbekannte Funktionscodes strikt ab (F7B, 58, GATEWAY, leer)", async () => {
    const d = erzeugeGeminiFunktionsDispatcher(testDeps({ env: {} }));
    for (const funktion of ["F7B", "55-F7B", "58", "GATEWAY", "", "UNKNOWN"]) {
      const r = await d.ausfuehren({ funktion, deterministischerRueckfall: () => "soll-nicht-laufen" });
      expect(r.ok, funktion).toBe(false);
      expect(r.modus, funktion).toBe("abgelehnt");
      expect(r.code, funktion).toBe("FUNKTION_NICHT_IM_BE02_KATALOG");
      expect(r.ergebnis, funktion).toBeNull();
    }
  });

  it("bei geschlossenem Gate: 0 Netzaufrufe und sauberer deterministischer Rückfall", async () => {
    const fetchFn = vi.fn();
    const d = erzeugeGeminiFunktionsDispatcher(testDeps({
      env: { ...offenesEnv(), [GEMINI_ENV_NAMEN.liveSchalter]: "aus" },
      fetchFn,
    }));
    expect(d.status().bereit).toBe(false);

    const mitRueckfall = await d.ausfuehren({
      funktion: "F1",
      deterministischerRueckfall: async () => ({ quelle: "lokal" }),
    });
    expect(mitRueckfall.ok).toBe(true);
    expect(mitRueckfall.modus).toBe("deterministisch_rueckfall");
    expect(mitRueckfall.grund).toBe("GATE_GESCHLOSSEN");
    expect(mitRueckfall.ergebnis).toEqual({ quelle: "lokal" });

    const ohneRueckfall = await d.ausfuehren({ funktion: "F1" });
    expect(ohneRueckfall.ok).toBe(false);
    expect(ohneRueckfall.modus).toBe("gesperrt");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("bei offenem Gate: delegiert an laufzeit.gateway und fällt bei Fehler deterministisch ohne Secret-Leak zurück", async () => {
    const fetchFn = vi.fn();
    const d = erzeugeGeminiFunktionsDispatcher(testDeps({ fetchFn }));
    expect(d.status().bereit).toBe(true);
    expect(d.status().paritaetOk).toBe(true);

    const fehlerMitFallback = await d.ausfuehren({
      funktion: "F1",
      sitzung: null,
      anfrage: {},
      deterministischerRueckfall: async () => ({ sicher: true }),
    });
    expect(fehlerMitFallback.ok).toBe(true);
    expect(fehlerMitFallback.modus).toBe("deterministisch_rueckfall");
    expect(fehlerMitFallback.ergebnis).toEqual({ sicher: true });
    expect(JSON.stringify(fehlerMitFallback)).not.toContain(TEST_KEY);
    expect(JSON.stringify(fehlerMitFallback)).not.toContain(TEST_PROJEKT);
  });
});

describe("BE-02 Welle 3: CLI-Vorprüfung (werkzeug/gemini-be02-selbstprobe.mjs)", () => {
  it("läuft netzfrei mit --json --trocken und gibt niemals Schlüssel oder Projekt-ID aus", () => {
    const aus = execFileSync(
      process.execPath,
      [path.join(WURZEL, "werkzeug/gemini-be02-selbstprobe.mjs"), "--json", "--trocken"],
      { env: { ...process.env, ...offenesEnv() }, encoding: "utf8" },
    );
    expect(aus).not.toContain(TEST_KEY);
    expect(aus).not.toContain(TEST_PROJEKT);
    const json = JSON.parse(aus);
    expect(json.schema).toBe("centric-be02-vorpruefung/v1");
    expect(json.bereit).toBe(true);
    expect(json.paritaet.anzahlGesamt).toBe(19);
    expect(json.wirtschaftlichkeit.alleTarifeDeckenCredits).toBe(true);
  });
});
