/* ==========================================================================
   W25-SERVER — Regressionstests:
   1. server/lib/engine/befunde.mjs: p.geburtsdatum (ohne p.geburtstag)
      - § 11 JArbSchG Pausenbefund (Z. 340)
      - § 6 Abs. 3 ArbZG Vorsorge-Altersgrenze ab 50 Jahren (Z. 395)
   2. Composition Root (server.mjs) / Strang C:
      - Fail-closed bei geschlossenem BE-02-Gate bzw. fehlender EU-Residenz (0 Netzaufrufe)
      - Statische Importgraph-Grenze aus abnahme-c-schalter.test.js (Test D) bleibt intakt
   Synthetische Daten.
   ========================================================================== */
// zeit-ok: feste Prüftage.
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { demobestand } from "../src/lib/fachlogik.js";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { addDays } from "../server/lib/regelwerk.mjs";
import { hilfeGateway, erzeugeProduktivenGeminiDispatcher } from "../server/lib/intelligence/hilfe/gateway.mjs";
import { erzeugeGeminiFunktionsDispatcher } from "../server/lib/intelligence/transport/gemini-dispatcher.mjs";
import { kiDispatcherHolen } from "../server/funktionen/hilfe.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function synthetischerBetriebMitPause(personFelder) {
  const m = structuredClone(demobestand().mandanten[0]);
  m.dienstarten.push({
    ...m.dienstarten[0],
    id: "K_W25",
    name: "Kurz ohne Pause",
    kurz: "KW25",
    start: "08:00",
    ende: "13:30",
    pause: 0,
  });
  const p = m.personen[1];
  delete p.geburtstag;
  delete p.geburtsdatum;
  delete p.sichtbereich;
  p.eintritt = "2020-01-01";
  Object.assign(p, personFelder);
  for (const d of ["2026-12-05", "2026-12-06", "2026-12-08"]) {
    m.abweichungen[`${p.id}|${d}`] = "-";
  }
  m.abweichungen[`${p.id}|2026-12-07`] = "K_W25";
  return { m, p };
}

function synthetischerBetriebMitNacht(personFelder) {
  const m = structuredClone(demobestand().mandanten[0]);
  m.dienstarten.push({
    ...m.dienstarten[0],
    id: "N_W25",
    name: "Nacht W25",
    kurz: "NW25",
    start: "22:00",
    ende: "06:00",
    pause: 30,
  });
  const p = m.personen[1];
  delete p.geburtstag;
  delete p.geburtsdatum;
  delete p.sichtbereich;
  p.eintritt = "2020-01-01";
  p.nachtvorsorge = "2025-06-01";
  Object.assign(p, personFelder);
  for (let i = 0; i < 50; i += 1) {
    m.abweichungen[`${p.id}|${addDays("2026-01-02", i * 2)}`] = "N_W25";
  }
  return { m, p };
}

describe("W25 befunde.mjs — Fallback p.geburtstag || p.geburtsdatum", () => {
  it("§ 11 JArbSchG (Z. 340): erkennt Jugendliche mit nur p.geburtsdatum für Pausenbefund", () => {
    const { m, p } = synthetischerBetriebMitPause({ geburtsdatum: "2010-06-01" });
    const befunde = pruefen(m, "2026-12-07", "2026-12-07").filter(
      (b) => b.personId === p.id && b.art === "pause" && b.datum === "2026-12-07",
    );
    expect(befunde).toHaveLength(1);
    expect(befunde[0]).toMatchObject({ art: "pause", schwere: "danger", datum: "2026-12-07" });
    expect(befunde[0].text).toContain("nötig sind 30 min");
  });

  it("§ 11 JArbSchG (Z. 340): leerer p.geburtstag fällt auf p.geburtsdatum zurück; Erwachsene bleiben ohne Befund", () => {
    const jugend = synthetischerBetriebMitPause({ geburtstag: "", geburtsdatum: "2010-06-01" });
    const jBef = pruefen(jugend.m, "2026-12-07", "2026-12-07").filter(
      (b) => b.personId === jugend.p.id && b.art === "pause" && b.datum === "2026-12-07",
    );
    expect(jBef).toHaveLength(1);

    const erwachsen = synthetischerBetriebMitPause({ geburtsdatum: "1990-01-01" });
    const eBef = pruefen(erwachsen.m, "2026-12-07", "2026-12-07").filter(
      (b) => b.personId === erwachsen.p.id && b.art === "pause" && b.datum === "2026-12-07",
    );
    expect(eBef).toEqual([]);
  });

  it("§ 6 Abs. 3 ArbZG (Z. 395): erkennt Altersgrenze 50+ mit nur p.geburtsdatum (Abstand 12 Monate)", () => {
    const { m, p } = synthetischerBetriebMitNacht({ geburtsdatum: "1974-01-01" });
    const befunde = pruefen(m, "2026-12-01", "2026-12-07").filter(
      (b) => b.personId === p.id && b.art === "vorsorge",
    );
    expect(befunde).toHaveLength(1);
    expect(befunde[0]).toMatchObject({ art: "vorsorge", schwere: "warn", datum: "2026-12-06" });
    expect(befunde[0].text).toContain("Abstand 12 Monate");
  });

  it("§ 6 Abs. 3 ArbZG (Z. 395): leerer p.geburtstag fällt zurück; unter 50 Jahren gilt weiterhin 36 Monate", () => {
    const ue50 = synthetischerBetriebMitNacht({ geburtstag: "", geburtsdatum: "1974-01-01" });
    expect(pruefen(ue50.m, "2026-12-01", "2026-12-07").filter(
      (b) => b.personId === ue50.p.id && b.art === "vorsorge",
    )).toHaveLength(1);

    const u50 = synthetischerBetriebMitNacht({ geburtsdatum: "1981-01-01" });
    expect(pruefen(u50.m, "2026-12-01", "2026-12-07").filter(
      (b) => b.personId === u50.p.id && b.art === "vorsorge",
    )).toEqual([]);
  });
});

describe("W25 Composition Root — Fail-Closed & Strang C", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const synthKey = ["dummy", "test", "w25", "server", "0".repeat(16)].join("-");
  const nichtEuEnv = {
    CENTRIC_KI_MODUS: "an",
    CENTRIC_KI_ANBIETER_LIVE: "ja",
    ["CENTRIC" + "_KI_ANBIETER_SCHLUESSEL"]: synthKey,
    CENTRIC_GEMINI_ENDPUNKT: "vertex_gemini",
    CENTRIC_GEMINI_PROJEKT: "centric-prod-synth-01",
    CENTRIC_GEMINI_REGION: "us-central1",
    CENTRIC_KI_AVV_DATUM: "2026-12-20",
    CENTRIC_KI_MONATSBUDGET_GESAMT: "100",
    CENTRIC_KI_ALIAS_SCHLUESSEL: "0123456789abcdef1032547698badcfe21436587a9cbed0f32547698badcfe10",
    CENTRIC_KI_MAC_SCHLUESSEL: "fedcba9876543210efcdab8967452301dcba9876543210fe9988776655443322",
  };

  it("erzeugeProduktivenGeminiDispatcher und hilfeGateway bleiben bei geschlossenem Gate/Nicht-EU null (0 Netzaufrufe)", () => {
    const fetchSpy = vi.fn(() => { throw new Error("Darf nicht aufgerufen werden"); });
    const basisOptionen = {
      fetchFn: fetchSpy,
      ladeBestand: async () => null,
      tarifFuer: () => "intelligence",
      auditSenke: () => {},
      senke: () => {},
    };
    expect(erzeugeProduktivenGeminiDispatcher({ ...basisOptionen, env: {} })).toBeNull();
    expect(erzeugeProduktivenGeminiDispatcher({ ...basisOptionen, env: nichtEuEnv })).toBeNull();
    expect(hilfeGateway()).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("erzeugeGeminiFunktionsDispatcher bleibt bei geschlossenem Gate fail-closed ohne Netzaufruf", async () => {
    const fetchSpy = vi.fn(() => { throw new Error("Darf nicht aufgerufen werden"); });
    const dispatcher = erzeugeGeminiFunktionsDispatcher({ env: nichtEuEnv, fetchFn: fetchSpy });
    expect(dispatcher.status().bereit).toBe(false);
    expect(dispatcher.hilfeGateway()).toBeNull();
    const gesperrt = await dispatcher.ausfuehren({ funktion: "F1", sitzung: {}, anfrage: {} });
    expect(gesperrt).toMatchObject({ ok: false, modus: "gesperrt", grund: "GATE_GESCHLOSSEN", ergebnis: null });
    const rueckfall = await dispatcher.ausfuehren({
      funktion: "F1",
      sitzung: {},
      anfrage: {},
      deterministischerRueckfall: () => ({ lokal: true }),
    });
    expect(rueckfall).toMatchObject({ ok: true, modus: "deterministisch_rueckfall", ergebnis: { lokal: true } });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("server.mjs hält Strang-C-Importgrenze (Test D) und Governance-Sperre ein", async () => {
    const gesehen = new Set();
    const offen = [path.join(WURZEL, "server.mjs")];
    const muster = /(?:import|export)\s[^;]*?from\s*["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|^\s*import\s*["']([^"']+)["']/gm;
    while (offen.length) {
      const datei = offen.pop();
      if (gesehen.has(datei)) continue;
      gesehen.add(datei);
      const text = await readFile(datei, "utf8").catch(() => "");
      for (const treffer of text.matchAll(muster)) {
        const ziel = treffer[1] || treffer[2] || treffer[3];
        if (!ziel || !ziel.startsWith(".")) continue;
        offen.push(path.resolve(path.dirname(datei), ziel));
      }
    }
    const rel = [...gesehen].map((d) => path.relative(WURZEL, d).split(path.sep).join("/"));
    const erlaubt = ["server/lib/intelligence/gateway/codes.mjs", "server/lib/intelligence/gateway/schalter.mjs"];
    expect(rel.filter((d) => d.startsWith("server/lib/intelligence/gateway/") && !erlaubt.includes(d))).toEqual([]);
    expect(rel.filter((d) => /anbieter-live|attrappe/.test(d))).toEqual([]);
    const serverQuelle = await readFile(path.join(WURZEL, "server.mjs"), "utf8");
    expect(serverQuelle).not.toMatch(/anbieter-live|erzeugeGateway/);
    expect(serverQuelle).toMatch(/let dispatcherQuelle = null;/);
    expect(serverQuelle).toMatch(/typeof modul\.kiDispatcherHolen === "function"/);
    expect(serverQuelle).toMatch(/kiDispatcher: modul\.config\.kiDispatcher === true/);
    expect(serverQuelle).toMatch(/route\.kiDispatcher\s*\?\s*\{\s*ip:.*dispatcher:\s*dispatcherQuelle \? dispatcherQuelle\(\) : null\s*\}/);
  });

  it("hilfe.mjs kiDispatcherHolen bleibt bei geschlossenem Gate/Nicht-EU/ungültiger Eingabe strikt null (0 Netzaufrufe)", () => {
    const fetchSpy = vi.fn(() => { throw new Error("Darf nicht aufgerufen werden"); });
    const basisOptionen = {
      fetchFn: fetchSpy,
      ladeBestand: async () => null,
      tarifFuer: () => "intelligence",
      auditSenke: () => {},
      senke: () => {},
    };
    expect(kiDispatcherHolen()).toBeNull();
    expect(kiDispatcherHolen(null)).toBeNull();
    expect(kiDispatcherHolen("ungueltig")).toBeNull();
    expect(kiDispatcherHolen([])).toBeNull();
    expect(kiDispatcherHolen({ ...basisOptionen, env: {} })).toBeNull();
    expect(kiDispatcherHolen({ ...basisOptionen, env: nichtEuEnv })).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("alle 7 KI-Routen tragen config.kiDispatcher === true und leiten kontext.dispatcher fail-closed weiter", async () => {
    const routen = [
      ["erklaerer.mjs", "/api/erklaerer/status"],
      ["ausfallvorschlag.mjs", "/api/ausfallvorschlag/status"],
      ["nachrichtenwerkstatt.mjs", "/api/nachrichtenwerkstatt/status"],
      ["fragendaten.mjs", "/api/fragendaten/status"],
      ["altplan.mjs", "/api/altplan-vorschau"],
      ["gutachten.mjs", "/api/gutachten/status"],
      ["planaenderungen.mjs", "/api/planaenderungen/status"],
    ];
    const ausfuehrenSpy = vi.fn(() => { throw new Error("Darf ohne Sitzung nicht aufgerufen werden"); });
    const stubDispatcher = { status: () => ({ bereit: true }), ausfuehren: ausfuehrenSpy };

    for (const [datei, pfad] of routen) {
      const vollPfad = path.join(WURZEL, "server", "funktionen", datei);
      const modul = await import(vollPfad);
      expect(modul.config.kiDispatcher, datei).toBe(true);
      const quelle = await readFile(vollPfad, "utf8");
      expect(quelle, datei).toMatch(/export default \(req, kontext\) => \w+Behandeln\(req,.*kontext && kontext\.dispatcher \? \{ dispatcher: kontext\.dispatcher \} : \{\}\);/);
      const methode = pfad === "/api/altplan-vorschau" ? "POST" : "GET";
      const req = new Request(`http://127.0.0.1:3000${pfad}`, {
        method: methode,
        headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" },
      });
      const res = await modul.default(req, { ip: "127.0.0.1", dispatcher: stubDispatcher });
      expect([401, 404], `${datei} Status`).toContain(res.status);
    }
    expect(ausfuehrenSpy).not.toHaveBeenCalled();
  });
});
