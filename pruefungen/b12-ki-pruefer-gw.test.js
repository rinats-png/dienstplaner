/* ==========================================================================
   W-B12 REGRESSIONSPRÜFUNG — W-AUD-06 (F-01, F-02, F-03, F-06, F-08, F-09,
   F-13, F-14, F-15, F-16, F-17, F-18)

   Alle Prüfungen laufen 100 % offline mit geschlossenen BE-02-/Live-Gates
   und synthetischen Testdaten (0 reale LLM-/Netzaufrufe).
   ========================================================================== */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ausgabePruefen, erlaubtAusPaket } from "../server/lib/intelligence/gateway/pruefer.mjs";
import { erzeugeGateway } from "../server/lib/intelligence/gateway/gateway.mjs";
import { erzeugeAttrappe } from "../server/lib/intelligence/gateway/attrappe.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { erzeugeZaehlerSpeicher, ROLLUP_SCHLUESSEL } from "../server/lib/intelligence/gateway/zaehlerspeicher.mjs";
import { FUNKTIONS_TOKEN_LIMITS } from "../server/lib/intelligence/gateway/limits.mjs";
import { erzeugeGeminiKostenrechner, geminiKatalogFuerProfil, geminiRegistryAusKatalog } from "../server/lib/intelligence/transport/gemini-katalog.mjs";
import { laufenderKiDispatcher } from "../server/lib/intelligence/hilfe/gateway.mjs";
import { nachtlaufErgebnisAusgeben } from "../server/lib/intelligence/funktionen/nachtlauf-ausgeben.mjs";
import { nachtlaufBetriebKey } from "../server/lib/intelligence/funktionen/batch-nachtlauf.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";
import { erklaeren } from "../server/lib/intelligence/funktionen/erklaerer.mjs";
import { ausfallVorschlag } from "../server/lib/intelligence/funktionen/ausfallvorschlag.mjs";
import { bestandSchreiben } from "../server/lib/bestand.mjs";
import {
  VERSIONEN,
  ZR,
  S,
  betrieb,
  bestand,
  vollQuelle,
  schluesselbundTest,
  NAMENSPOLITIK_TEST,
  testLimits,
} from "./intelligence-gateway-fixture.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SPERR = sperrlisteBilden(bestand().mandanten[0], { raum: "raum-a" });
const LEER_PAKET = { schemaVersion: "1.0", funktion: "F2", zeitraum: { von: "2026-11-01", bis: "2026-11-30" }, fakten: [] };
const F5_PL_PAKET = {
  schemaVersion: "1.0",
  funktion: "F5",
  zeitraum: { von: "2026-11-01", bis: "2026-11-30" },
  fakten: [],
  fremdtext: [
    { kapselId: "k0", text: "Stichworte: Dienstplan geaendert" },
    { kapselId: "k1", text: "Sprache: pl" },
  ],
};
const F5_TR_PAKET = {
  schemaVersion: "1.0",
  funktion: "F5",
  zeitraum: { von: "2026-11-01", bis: "2026-11-30" },
  fakten: [],
  fremdtext: [
    { kapselId: "k0", text: "Stichworte: Dienstplan geaendert" },
    { kapselId: "k1", text: "Sprache: tr" },
  ],
};
const F9_PAKET = {
  schemaVersion: "1.0",
  funktion: "F9",
  zeitraum: { von: "2026-11-01", bis: "2026-11-30" },
  fakten: [],
  fremdtext: [
    { kapselId: "k0", text: "Frage: Wie lange ist die Ruhezeit? 77 Stunden" },
    { kapselId: "k1", text: "Hilfetext h-ruhe – Ruhezeit: Die Ruhezeit beträgt 11 Stunden. Der Demo-Betrieb läuft 30 Tage und bleibt 90 Tage gespeichert. Auskunft nach Artikel 15." },
  ],
};
const F7A_PAKET = {
  schemaVersion: "1.0",
  funktion: "F7A",
  zeitraum: { von: "2026-11-01", bis: "2026-11-30" },
  fakten: [],
  fremdtext: [
    {
      kapselId: "k0",
      text: JSON.stringify({
        schemaVersion: "f7a-mask-v1",
        funktion: "F7A",
        aufbau: "matrix",
        spalten: [
          { index: 0, ueberschrift: "Spalte 1", art: "platzhalter", personenSpalte: true },
          { index: 1, ueberschrift: "Tag 1", art: "tagesspalte", personenSpalte: false },
        ],
      }),
    },
  ],
};

function speicherStore() {
  const m = new Map();
  return {
    m,
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
    async setJSON(k, v) { m.set(k, structuredClone(v)); },
    async delete(k) { m.delete(k); },
    async list({ prefix = "" } = {}) {
      return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })), directories: [] };
    },
  };
}

describe("F-01: Unicode-Wortgrenzen & normale DE/PL/TR-Wörter in pruefer.mjs", () => {
  it("lässt normale DE/PL/TR-Wörter mit Umlauten/Diakritika sowie achten (Verb), erste und einige passieren", () => {
    const okSaetze = [
      "Ein Wechsel ist möglich, wenn die Ruhezeit eingehalten wird.",
      "Im März liegt ein Befund vor.",
      "Die Schichtlücke lässt sich schließen.",
      "Sie dürfen den Entwurf prüfen und bei Bedarf löschen.",
      "Diese Änderung ist völlig in Ordnung.",
      "Lösung: Bitte den Dienst am nächsten Tag anpassen.",
      "Zmiana planu jest dłuższa, proszę sprawdzić grafik.",
      "Vardiya değişikliği müdür onayı bekliyor.",
      "Bitte achten Sie auf den Dienstplan.",
      "Es gibt noch einige offene Punkte.",
      "Der erste Entwurf ist bereit.",
      "Bei Geräten, in Nöten, an späten Tagen, mit Räten und Flöten.",
    ];
    for (const text of okSaetze) {
      const r = ausgabePruefen({ ausgabe: { text }, paket: LEER_PAKET, sperrliste: SPERR });
      expect(r, text).toMatchObject({ ok: true });
    }
  });

  it("hält erfundene Zahlen, bestandsgeschützte Zahl-/Mengenwörter und römische Ziffern strikt auf P-02", () => {
    const gesperrt = [
      "Es liegen 99 Hinweise vor.",
      "Die Ruhezeit beträgt 11 Stunden.",
      "Es fehlen zwei Personen.",
      "Einmal pro Woche.",
      "Beide Varianten erfüllen das Soll.",
      "Es liegen zwei Hinweise vor.",
      "Zum ersten Mal.",
      "Am achten Tag.",
      "Schicht II beginnt.",
      "Stufe x",
      "Abschnitt iv",
    ];
    for (const text of gesperrt) {
      const r = ausgabePruefen({ ausgabe: { text }, paket: LEER_PAKET, sperrliste: SPERR });
      expect(r.ok, text).toBe(false);
      expect(r.codes, text).toContain("P-02");
    }
  });
});

describe("F-02: F5 pl/tr Diakritika passieren; f5Englisch bleibt strikt en-only (wave25z-i18n-82)", () => {
  it("lässt gültige polnische und türkische Sätze mit Diakritika durch pruefer.mjs", () => {
    expect(ausgabePruefen({
      ausgabe: { text: "Zmiana planu jest dłuższa, proszę sprawdzić grafik." },
      paket: F5_PL_PAKET,
      sperrliste: SPERR,
    }).ok).toBe(true);
    expect(ausgabePruefen({
      ausgabe: { text: "Vardiya değişikliği müdür onayı bekliyor." },
      paket: F5_TR_PAKET,
      sperrliste: SPERR,
    }).ok).toBe(true);
  });

  it("behält f5Englisch strikt auf Sprache: en (Konfliktschutz ggü. wave25z-i18n-82)", () => {
    expect(erlaubtAusPaket(F5_PL_PAKET).f5Englisch).toBe(false);
    expect(erlaubtAusPaket(F5_TR_PAKET).f5Englisch).toBe(false);
    const r = ausgabePruefen({ ausgabe: { text: "first shift" }, paket: F5_PL_PAKET, sperrliste: SPERR });
    expect(r.ok).toBe(false);
    expect(r.codes).toContain("P-02");
  });
});

describe("F-03: fremdtext-Zahlen für F9 und F7A in erlaubtAusPaket()", () => {
  it("erlaubt belegte F9-Handbuchzahlen inkl. Einheit und Artikel, blockiert fremde Zahlen, falsche Einheiten und Frage-Injektion", () => {
    const okSaetze = [
      "Die Ruhezeit beträgt 11 Stunden.",
      "Der Demo-Betrieb läuft 30 Tage und bleibt 90 Tage gespeichert.",
      "Auskunft nach Artikel 15.",
    ];
    for (const text of okSaetze) {
      expect(ausgabePruefen({ ausgabe: { text }, paket: F9_PAKET, sperrliste: SPERR }), text).toMatchObject({ ok: true });
    }
    for (const text of [
      "Die Ruhezeit beträgt 99 Stunden.",
      "Die Ruhezeit beträgt 11 Minuten.",
      "Die Ruhezeit beträgt 77 Stunden.",
    ]) {
      const r = ausgabePruefen({ ausgabe: { text }, paket: F9_PAKET, sperrliste: SPERR });
      expect(r.ok, text).toBe(false);
      expect(r.codes, text).toContain("P-02");
    }
    for (const frageBlock of [
      " Frage: 77 Stunden",
      "frage: 77 Stunden",
      "Ｆｒａｇｅ： 77 Stunden",
      "Sonstiges: 77 Stunden",
    ]) {
      const bypassPaket = {
        ...F9_PAKET,
        fremdtext: [{ kapselId: "k0", text: frageBlock }, F9_PAKET.fremdtext[1]],
      };
      const r = ausgabePruefen({ ausgabe: { text: "Die Ruhezeit beträgt 77 Stunden." }, paket: bypassPaket, sperrliste: SPERR });
      expect(r.ok, frageBlock).toBe(false);
      expect(r.codes, frageBlock).toContain("P-02");
    }
  });

  it("erlaubt belegte F7A-Spalten-/Tagindizes, blockiert fremde Indizes und Ziffern aus schemaVersion (f7a-mask-v1)", () => {
    expect(ausgabePruefen({
      ausgabe: { text: "Spalte 1 ist Name und Tag 1 ist eine Tagesspalte." },
      paket: F7A_PAKET,
      sperrliste: SPERR,
    })).toMatchObject({ ok: true });
    for (const text of ["Spalte 99 ist Name.", "Spalte 7 ist Name."]) {
      const r = ausgabePruefen({ ausgabe: { text }, paket: F7A_PAKET, sperrliste: SPERR });
      expect(r.ok, text).toBe(false);
      expect(r.codes, text).toContain("P-02");
    }
  });
});

describe("F-08: fLimit-begrenzte Kostenreservierung im Gateway", () => {
  it("reserviert pro Funktion gemäß FUNKTIONS_TOKEN_LIMITS statt pauschal 150k/8k; ohne grenzen bleibt konservative Obergrenze", async () => {
    const katalog = geminiKatalogFuerProfil();
    const registry = geminiRegistryAusKatalog({ katalog, modellOrt: "fremd" });
    const rechner = erzeugeGeminiKostenrechner({
      registry,
      katalog,
      ausgabeTokenMax: 8000,
      euroJeUsd: 1.0,
      aufschlag: 1.1,
    });
    const maxPauschal1 = rechner.kostenMaxJeStufe(1);
    const maxLeicht1 = rechner.kostenMaxJeStufe(1, FUNKTIONS_TOKEN_LIMITS.F4);
    const maxMittel2 = rechner.kostenMaxJeStufe(2, FUNKTIONS_TOKEN_LIMITS.F3);
    const maxPauschal2 = rechner.kostenMaxJeStufe(2);
    expect(maxLeicht1).toBeLessThan(maxPauschal1);
    expect(maxMittel2).toBeLessThan(maxPauschal2);

    const aufrufe = [];
    const limits = testLimits({
      tarifFuer: () => "max",
      gesamtTagesCredits: 1000,
      gesamtHartTagesCredits: 2000,
      parallelJeBetrieb: 10,
    });
    const anbieter = erzeugeAttrappe({ modus: "ok", skript: [{ text: "Es liegen keine Auffälligkeiten vor." }] });
    const gw = erzeugeGateway({
      anbieter,
      ladeBestand: async () => bestand(),
      schluesselbund: schluesselbundTest(),
      registry,
      versionen: VERSIONEN,
      limits,
      audit: erzeugeAudit({ senke: () => {} }),
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      betriebAktiv: () => true,
      funktionenFreigegeben: ["F3", "F4", "F12"],
      faktenquelle: vollQuelle,
      namenspolitik: NAMENSPOLITIK_TEST,
      kostenMaxJeStufe: (stufe, grenzen) => {
        aufrufe.push({ stufe, grenzen });
        return rechner.kostenMaxJeStufe(stufe, grenzen);
      },
      kostenIst: (stufe, nutzung) => rechner.kostenIst(stufe, nutzung),
    });

    const v4 = await gw.vorab(S.leitung, { funktion: "F4" });
    expect(aufrufe[0]).toEqual({ stufe: 1, grenzen: FUNKTIONS_TOKEN_LIMITS.F4 });
    expect(v4.moeglich).toBe(true);

    const res4 = await gw.ausfuehren(S.leitung, { funktion: "F4", eingabe: { zeitraum: ZR } });
    expect(res4.status).toBe("fertig");
    expect(aufrufe.some((a) => a.stufe === 1 && a.grenzen?.maxEingabeTokens === 20000 && a.grenzen?.maxAusgabeTokens === 2000)).toBe(true);

    const res3 = await gw.ausfuehren(S.leitung, { funktion: "F3", eingabe: { zeitraum: ZR }, creditsFreigabe: 20 });
    expect(res3.status).toBe("fertig");
    expect(aufrufe.some((a) => a.grenzen?.maxEingabeTokens === 60000 && a.grenzen?.maxAusgabeTokens === 4000)).toBe(true);

    // Ohne grenzen bleibt die konservative Obergrenze erhalten
    expect(rechner.kostenMaxJeStufe(1)).toBe(maxPauschal1);
    expect(rechner.kostenMaxJeStufe(1, null)).toBe(maxPauschal1);
  });
});

describe("F-09: Zähler-Rollup pflegt aufrufe je Betrieb (ohne Z1-Verletzung)", () => {
  it("zählt nur Initialbuchungen (cr > 0, n === 1 oder undefiniert), ignoriert Erstattungen/Eskalationen und toleriert Alt-Rollups ohne aufrufe", async () => {
    const store = speicherStore();
    const B = "0123456789abcdef";
    const T0 = Date.UTC(2026, 10, 15, 10, 0, 0);
    store.m.set(ROLLUP_SCHLUESSEL, {
      v: 2,
      betriebe: { [B]: { monat: "2026-11", tag: "2026-11-15", crMonat: 2, crTag: 2, kMonat: 100 } },
      gesamt: { tag: "2026-11-15", cr: 2, kTag: 100 },
      gefaltet: [],
    });
    const z = erzeugeZaehlerSpeicher({ store, unterSperre: (_, fn) => fn() });
    await z.senke({ t: T0, b: B, tag: "2026-11-15", monat: "2026-11", cr: 1, k: 50, n: 1 });
    await z.senke({ t: T0 + 1, b: B, tag: "2026-11-15", monat: "2026-11", cr: 7, k: 200, n: 2 });
    await z.senke({ t: T0 + 2, b: B, tag: "2026-11-15", monat: "2026-11", cr: -1, k: -50, n: 3 });
    // Z1 bleibt append-only: Ereignisse liegen vor zusammenfassen() einzeln im Store
    expect([...store.m.keys()].filter((k) => k.startsWith("ki:zaehler:ev:")).length).toBe(3);

    const r = await z.zusammenfassen();
    expect(r.betriebe[B].aufrufe).toBe(1);
    expect(r.betriebe[B].crMonat).toBe(9);
  });
});

describe("F-13: nachtlaufErgebnisAusgeben normalisiert sitzung.betrieb über betriebIndexAusSitzung", () => {
  it("findet gespeicherten Entwurf für sitzung.betrieb === '0' bzw. null unter demselben kanonischen Schlüssel wie idx=0", async () => {
    const b = bestand();
    b.mandanten[0].einstellungen = {
      ...(b.mandanten[0].einstellungen || {}),
      kiSteuerung: {
        betrieb: { an: true, am: "2026-11-01T08:00:00.000Z", vonRolle: "leitung" },
        betriebsratFrage: { antwort: "nein", am: "2026-11-01T08:00:00.000Z", vonRolle: "leitung" },
        funktionen: { F12: { an: true, am: "2026-11-01T08:00:00.000Z", vonRolle: "leitung" } },
      },
    };
    const key = nachtlaufBetriebKey("raum-a", 0);
    const einheit = `n2026-11-02-F12-${key}`;
    const kiStore = speicherStore();
    await kiStore.setJSON(`ki:nacht:erg:${key}:${einheit}`, {
      v: 1,
      einheit,
      betriebKey: key,
      funktion: "F12",
      tag: "2026-11-02",
      gespeichert: Date.UTC(2026, 10, 2, 3, 0, 0),
      ablauf: Date.UTC(2026, 11, 2, 3, 0, 0),
      antwort: { text: "Entwurf liegt bereit." },
      kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
    });
    const m = new Map();
    const store = {
      async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
      async getMetadata(k) { return m.has(k) ? { etag: "1" } : null; },
      async getWithMetadata(k) { return m.has(k) ? { data: structuredClone(m.get(k)), etag: "1" } : null; },
      async setJSON(k, v) { m.set(k, structuredClone(v)); return { etag: "1" }; },
      async delete(k) { m.delete(k); },
      async list({ prefix = "" } = {}) {
        return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })), directories: [] };
      },
    };
    await bestandSchreiben(store, "raum-a", b, { durch: "b12-test" });
    const query = new URLSearchParams({ funktion: "F12", tag: "2026-11-02" });
    for (const betriebWert of [0, "0", null, undefined]) {
      const res = await nachtlaufErgebnisAusgeben({
        store,
        kiStore,
        sitzung: { rolle: "leitung", person: "l1", bestand: "raum-a", betrieb: betriebWert },
        query,
        jetzt: new Date(Date.UTC(2026, 10, 2, 8, 0, 0)),
        env: { CENTRIC_KI_MODUS: "an" },
      });
      expect(res.status, String(betriebWert)).toBe(200);
      expect(res.daten.ergebnis, String(betriebWert)).not.toBeNull();
    }
  });
});

describe("F-14: laufenderKiDispatcher akzeptiert injiziertes env", () => {
  const prev = process.env.CENTRIC_KI_MODUS;
  beforeEach(() => { delete process.env.CENTRIC_KI_MODUS; });
  afterEach(() => {
    if (prev === undefined) delete process.env.CENTRIC_KI_MODUS;
    else process.env.CENTRIC_KI_MODUS = prev;
  });

  it("bleibt bei geschlossenem Gate strikt null und berücksichtigt injiziertes env ohne process.env-Drift", () => {
    const fakeEnv = { CENTRIC_KI_MODUS: "aus" };
    expect(laufenderKiDispatcher(fakeEnv)).toBeNull();
    const src = readFileSync(path.join(WURZEL, "server/lib/intelligence/transport/batch-nachtlauf-takt.mjs"), "utf8");
    expect(src).toContain("laufenderKiDispatcher(aktEnv)");
  });
});

describe("F-16: F2 übergibt pseudonymisierbare personId in bezug (ohne rohe befundId)", () => {
  it("übergibt bei einem Personen-Befund bezug.personId an den Dispatcher", async () => {
    const b = betrieb();
    b.abweichungen = { "a1|2026-11-03": "S", "a1|2026-11-04": "F" };
    const { pruefen } = await import("../server/lib/engine/befunde.mjs");
    const befunde = pruefen(b, "2026-11-01", "2026-11-30");
    const ziel = befunde.find((x) => x.personId === "a1" && x.datum === "2026-11-04");
    expect(ziel).toBeTruthy();

    const ausfuehren = vi.fn(async () => ({
      ok: true,
      modus: "gemini_gateway",
      ergebnis: {
        status: "fertig",
        ergebnis: { text: "Befund wurde erklärt." },
        kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
      },
    }));
    const dispatcher = { status: () => ({ bereit: true }), ausfuehren };
    const r = await erklaeren({
      sitzung: S.leitung,
      anfrage: { art: "befund", befundId: ziel.id, datum: ziel.datum },
      heute: "2026-11-02",
      ladeBestand: async () => bestand(b),
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      funktionenFreigegeben: ["F1", "F2"],
      dispatcher,
    });
    expect(r.funktion).toBe("F2");
    expect(ausfuehren).toHaveBeenCalledTimes(1);
    const aufruf = ausfuehren.mock.calls[0][0];
    expect(aufruf.anfrage.bezug).toEqual({ datum: ziel.datum, personId: "a1" });
    expect(aufruf.anfrage.bezug.befundId).toBeUndefined();
  });
});

describe("F-17: F3-KI-Zusammenfassung weist Kappung über 5 Ausfälle transparent aus", () => {
  it("ergänzt einen transparenten Hinweis, wenn mehr als 5 ok-Ausfälle anfallen", async () => {
    const b = betrieb();
    const tage = ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06", "2026-11-07"];
    b.abweichungen = Object.fromEntries(tage.map((t) => [`a1|${t}`, "F"]));
    const dispatcher = {
      status: () => ({ bereit: true }),
      ausfuehren: vi.fn(async () => ({
        ok: true,
        modus: "gemini_gateway",
        ergebnis: {
          status: "fertig",
          ergebnis: { text: "Ersatzvorschläge liegen vor." },
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
        },
      })),
    };
    const r = await ausfallVorschlag({
      sitzung: S.leitung,
      anfrage: { ausfaelle: [{ personId: "a1", von: tage[0], bis: tage[5] }] },
      heute: "2026-11-02",
      ladeBestand: async () => bestand(b),
      ausgeschlossenAm: () => [],
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      funktionenFreigegeben: ["F3"],
      dispatcher,
    });
    expect(r.zusammenfassung.verfuegbar).toBe(true);
    expect(r.zusammenfassung.hinweis).toContain("5 von 6");
    expect(dispatcher.ausfuehren.mock.calls[0][0].ausfaelle).toHaveLength(5);
  });
});

describe("F-06 / F-15 / F-18: Verdrahtung Default-Export, Hilfe-Recheck & bestandLesenStreng", () => {
  it("F-06: fragendaten.mjs aktiviert modellZuordnung standardmäßig bei injiziertem Dispatcher (W25-Exportform erhalten)", () => {
    const src = readFileSync(path.join(WURZEL, "server/funktionen/fragendaten.mjs"), "utf8");
    expect(src).toMatch(/export default \(req, kontext\) => fragendatenBehandeln\(req, FRAGENDATEN_AN, kontext && kontext\.dispatcher \? \{ dispatcher: kontext\.dispatcher \} : \{\}\);/);
    expect(src).toContain("modellZuordnung: optionen && typeof optionen.modellZuordnung === \"boolean\" ? optionen.modellZuordnung : !!(optionen && optionen.dispatcher),");
  });

  it("F-15: hilfe.mjs blendet das Modell für Fremdsitzungen in /status aus und prüft nach dem LLM-Aufruf erneut", () => {
    const src = readFileSync(path.join(WURZEL, "server/funktionen/hilfe.mjs"), "utf8");
    expect(src).toContain("const istFremdSitzung =");
    expect(src).toContain("bestandLesenStreng");
    expect(src).toContain("r.modell.status === \"fertig\"");
  });

  it("F-18: regel-erklaerer.mjs, schichtmodell-analyse.mjs und altplan.mjs nutzen bestandLesenStreng", () => {
    for (const rel of [
      "server/funktionen/regel-erklaerer.mjs",
      "server/funktionen/schichtmodell-analyse.mjs",
      "server/funktionen/altplan.mjs",
    ]) {
      const src = readFileSync(path.join(WURZEL, rel), "utf8");
      expect(src, rel).toContain("bestandLesenStreng");
      expect(src, rel).not.toMatch(/\bbestandLesen\s*\(/);
    }
  });
});
