// zeit-ok: wave31-ki-live-ready prüft Tarifkontext-Scoping und Kostenfenster-Grenzen deterministisch ohne Uhrzeitabhängigkeit
/* ==========================================================================
   WAVE 31 — KI LIVE-READY FIXES (W33 Batch-Nachtlauf Tarifkontext + W45 Kostenfenster)

   1. W33: `ladeNachtlaufBatchBasis` / `erzeugeServerNachtlaufOptionen` /
      `erzeugeBatchNachtlauf` werten den echten Mandantentarif vor
      `dispatcher.ausfuehren` aus, ohne Mandantenkontext zwischen Betrieben
      oder über Aufrufenden hinweg zu leaken (fail-closed ohne Buchung).
   2. W45: `erzeugeGeminiLaufzeit` berücksichtigt `fLimit.maxEingabeTokens`
      (zzgl. Payloadsicherheitsnetz bei Direktaufruf) im `kostenfensterTransport`,
      sodass `F18` (20k/256) unter `0,10 €` nicht mehr wegen `150k/256` mit 429
      abgewiesen wird, und zu kleine Fenster / Direktaufrufe mit großem Paket
      weiterhin fail-closed blockiert bleiben.
   ========================================================================== */

import { describe, it, expect, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  erzeugeServerNachtlaufOptionen,
  batchNachtlaufTaktStoppen,
} from "../server/lib/intelligence/transport/batch-nachtlauf-takt.mjs";
import { ladeNachtlaufBatchBasis } from "../server/lib/intelligence/hilfe/gateway.mjs";
import { erzeugeGeminiLaufzeit } from "../server/lib/intelligence/transport/gemini-laufzeit.mjs";
import { AUFRUF_META_SYMBOL } from "../server/lib/intelligence/transport/http-transport.mjs";
import { GEMINI_ENV_NAMEN } from "../server/lib/intelligence/transport/gemini-status.mjs";
import { erzeugeSchluesselbund, SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { MIKRO_JE_EURO } from "../server/lib/intelligence/credits-vorgaben.mjs";
import { betriebstag } from "../server/lib/betriebszeit.mjs";
import { addDays } from "../server/lib/regelwerk.mjs";

const HEUTE = betriebstag(new Date());
const MORGEN = addDays(HEUTE, 1);
const MONAT = HEUTE.slice(0, 7);
const AM = "2026-12-01T08:00:00.000Z";
const SYNTH_KEY = ["w31", "live", "ready", "synth", "0123456789abcdef"].join("-");
const SYNTH_ALIAS_HEX = Array.from({ length: 32 }, (_, i) => ((i * 7 + 13) & 0xff).toString(16).padStart(2, "0")).join("");
const SYNTH_MAC_HEX = Array.from({ length: 32 }, (_, i) => ((245 - i * 3) & 0xff).toString(16).padStart(2, "0")).join("");

const ENV_KEYS = [
  "CENTRIC_DATEN",
  "CENTRIC_ABLAGE",
  "CENTRIC_KI_MODUS",
  "CENTRIC_KI_NACHTLAUF_AN",
  "CENTRIC_KI_NOTSCHALTER",
  GEMINI_ENV_NAMEN.liveSchalter,
  GEMINI_ENV_NAMEN.schluessel,
  GEMINI_ENV_NAMEN.endpunkt,
  GEMINI_ENV_NAMEN.profil,
  GEMINI_ENV_NAMEN.globalFreigabe,
  GEMINI_ENV_NAMEN.avvDatum,
  GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro,
  GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro,
  GEMINI_ENV_NAMEN.entwicklungsReserveEuro,
  GEMINI_ENV_NAMEN.tagesbudgetGesamtEuro,
  GEMINI_ENV_NAMEN.projektObergrenzeEuro,
  GEMINI_ENV_NAMEN.fensterBudgetEuro,
  GEMINI_ENV_NAMEN.eurJeUsd,
  SCHLUESSEL_NAMEN.alias,
  SCHLUESSEL_NAMEN.mac,
];

function liveEnv(extra = {}) {
  return {
    [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
    [GEMINI_ENV_NAMEN.schluessel]: SYNTH_KEY,
    [GEMINI_ENV_NAMEN.endpunkt]: "gemini_generate",
    [GEMINI_ENV_NAMEN.profil]: "qualitaet",
    [GEMINI_ENV_NAMEN.globalFreigabe]: "ja",
    [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-20",
    [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "70",
    [GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro]: "111.06",
    [GEMINI_ENV_NAMEN.entwicklungsReserveEuro]: "41.06",
    [GEMINI_ENV_NAMEN.tagesbudgetGesamtEuro]: "5",
    [GEMINI_ENV_NAMEN.projektObergrenzeEuro]: "70",
    [GEMINI_ENV_NAMEN.fensterBudgetEuro]: "2.5",
    [GEMINI_ENV_NAMEN.eurJeUsd]: "1.0",
    [SCHLUESSEL_NAMEN.alias]: SYNTH_ALIAS_HEX,
    [SCHLUESSEL_NAMEN.mac]: SYNTH_MAC_HEX,
    CENTRIC_KI_MODUS: "an",
    CENTRIC_KI_NACHTLAUF_AN: "1",
    ...extra,
  };
}

function testMandant(id, name, { mitBuchung = true, zusatzpakete = 0 } = {}) {
  return {
    id,
    name,
    status: "aktiv",
    bundesland: "HB",
    tarif: "enterprise",
    preisversion: "2026-12-24",
    anker: "2026-01-05",
    zyklus: { tage: ["F", "F", "S", "S", "-", "-", "-"] },
    einheiten: [
      { id: "e1", name: "Station Nord", versatzTage: 0, pool: false, bedarf: { F: { mo_do: 2, fr: 2, sa: 2, so: 2 } } },
    ],
    qualifikationen: [{ id: "PFK", kurz: "PFK", name: "Pflegefachkraft" }],
    dienstarten: [
      { id: "F", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } },
    ],
    vorgaben: [],
    personen: [
      {
        id: "lt",
        vorname: "GeheimLeitung",
        nachname: "TestNachname",
        rolle: "leitung",
        bereich: "e1",
        wochenstunden: 38,
        imSchichtdienst: false,
        qualifikationen: ["PFK"],
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
      },
      {
        id: "p1",
        vorname: "Erika",
        nachname: "Muster",
        rolle: "mitarbeiter",
        bereich: "e1",
        wochenstunden: 38,
        imSchichtdienst: true,
        qualifikationen: ["PFK"],
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
      },
    ],
    abweichungen: { [`p1|${MORGEN}`]: "F" },
    abwesenheiten: [],
    krankmeldungen: [],
    anfragen: [{ id: "anf-1", typ: "urlaub", status: "offen", von: MORGEN, bis: MORGEN, personId: "p1" }],
    nachrichten: [],
    notrufe: [],
    ...(mitBuchung ? {
      preisgestaltung: {
        intelligence: {
          tarif: "intelligence",
          ab: MONAT,
          zustimmung: { von: "Leitung Test", datum: `${MONAT}-01` },
          ...(zusatzpakete > 0
            ? { zusatzpakete: [{ monat: MONAT, anzahl: zusatzpakete, zustimmung: { von: "Leitung Test", datum: `${MONAT}-01` } }] }
            : {}),
        },
      },
    } : {}),
    einstellungen: {
      ruhezeit: 11,
      maxFolge: 6,
      veroeffentlichtBis: "2027-01-31",
      kiSteuerung: {
        betrieb: { an: true, am: AM, vonRolle: "leitung" },
        betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
        funktionen: {
          F4: { an: true, am: AM, vonRolle: "leitung" },
          F11: { an: false, am: AM, vonRolle: "leitung" },
          F12: { an: false, am: AM, vonRolle: "leitung" },
        },
      },
    },
  };
}

function geminiOkResponse(text = "Gepruefte Auswertung aus vorliegenden Fakten.") {
  return new Response(JSON.stringify({
    candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify({ text }) }] } }],
    usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 25, thoughtsTokenCount: 5 },
  }), { status: 200, headers: { "content-type": "application/json; charset=utf-8" } });
}

async function mitTempUmgebung(envExtra, fn) {
  const wurzel = mkdtempSync(path.join(tmpdir(), "centric-w31-ki-"));
  const vorher = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  Object.assign(process.env, {
    CENTRIC_DATEN: wurzel,
    CENTRIC_ABLAGE: "dateien",
    ...envExtra,
  });
  try {
    const { getStore } = await import("../server/lib/ablage.mjs");
    const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
    await fn({ store: getStore({ name: "centric", consistency: "strong" }), bestandSchreiben });
  } finally {
    await batchNachtlaufTaktStoppen();
    for (const k of ENV_KEYS) {
      if (vorher[k] === undefined) delete process.env[k];
      else process.env[k] = vorher[k];
    }
    rmSync(wurzel, { recursive: true, force: true });
  }
}

afterEach(async () => {
  await batchNachtlaufTaktStoppen();
  vi.restoreAllMocks();
});

describe("Wave 31 · W33 Batch-Nachtlauf Tarifkontext (fail-closed ohne Cross-Tenant-Leak)", () => {
  it("erlaubt Mandant A mit gültiger Buchung den Batch-Start vor dispatcher.ausfuehren und sperrt Mandant B ohne Buchung", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => geminiOkResponse());
    const env = liveEnv();

    await mitTempUmgebung(env, async ({ store, bestandSchreiben }) => {
      await bestandSchreiben(store, "w31-raum-a", { version: 9, mandanten: [testMandant("m-a", "Haus A", { mitBuchung: true, zusatzpakete: 1 })] }, { durch: "Test" });
      await bestandSchreiben(store, "w31-raum-b", { version: 9, mandanten: [testMandant("m-b", "Haus B", { mitBuchung: false })] }, { durch: "Test" });

      const opts = erzeugeServerNachtlaufOptionen(process.env);
      const nl = opts.erzeugeNachtlaufFn({
        env: process.env,
        schalter: { prozess: () => "an", laufzeit: () => "an" },
        prozessSchalter: "an",
      });
      const bericht = await nl.laufen({ heute: HEUTE, betriebe: opts.betriebe });

      expect(bericht.abbruch).toBeNull();
      expect(bericht.fertig).toBe(1);
      expect(bericht.offen).toBe(1);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });
  });

  it("isoliert mitTarifKontext strikt auf den einen Betrieb (0 Cross-Tenant-Leak, Cleanup nach Ende)", async () => {
    const env = liveEnv();
    await mitTempUmgebung(env, async () => {
      const basis = await ladeNachtlaufBatchBasis(process.env);
      expect(basis).not.toBeNull();
      expect(typeof basis.mitTarifKontext).toBe("function");

      const mandantA = testMandant("m-a", "Haus A", { mitBuchung: true, zusatzpakete: 1 });
      const sitzungA = { rolle: "leitung", person: "nachtlauf", bestand: "w31-iso-a", betrieb: 0, mandantId: "m-a" };

      expect(basis.limits.stand("w31-iso-a|0").credits.gesamt).toBe(0);
      await basis.mitTarifKontext(sitzungA, mandantA, async () => {
        const standA = basis.limits.stand("w31-iso-a|0");
        const standB = basis.limits.stand("w31-iso-b|0");
        expect(standA.credits.gesamt).toBe(1500);
        expect(standA.budget.gesamtMikroEuro).toBe(12 * MIKRO_JE_EURO);
        expect(standB.credits.gesamt).toBe(0);
        expect(standB.budget.gesamtMikroEuro).toBe(0);
      });
      expect(basis.limits.stand("w31-iso-a|0").credits.gesamt).toBe(0);

      // Fehlerfall bereinigt ebenfalls ohne Leak
      await expect(basis.mitTarifKontext(sitzungA, mandantA, async () => {
        expect(basis.limits.stand("w31-iso-a|0").credits.gesamt).toBe(1500);
        throw new Error("boom");
      })).rejects.toThrow("boom");
      expect(basis.limits.stand("w31-iso-a|0").credits.gesamt).toBe(0);

      // Mandanten-ID-Mismatch bleibt fail-closed
      await basis.mitTarifKontext({ ...sitzungA, mandantId: "m-fremd" }, mandantA, async () => {
        expect(basis.limits.stand("w31-iso-a|0").credits.gesamt).toBe(0);
      });
    });
  });
});

describe("Wave 31 · W45 Kostenfenster berücksichtigt fLimit & Payload-Obergrenze", () => {
  const erstelleLaufzeit = (fetchFn, extra = {}, fensterBudgetMikroEuro = 100_000) => {
    const env = liveEnv(extra);
    return erzeugeGeminiLaufzeit({
      env,
      ladeBestand: async () => ({ version: 9, mandanten: [] }),
      schluesselbund: erzeugeSchluesselbund({ env }),
      audit: erzeugeAudit({ senke: () => {} }),
      versionen: { engine: "1.0", regelstand: "2026-12", tarifstand: "2026-12" },
      tarifFuer: () => "max",
      senke: () => {},
      startStand: { betriebe: {}, gesamt: { tag: HEUTE, credits: 0, kostenTag: 0 } },
      ausgabeTokenMax: 256,
      fensterBudgetMikroEuro,
      fetchFn,
    });
  };

  it("lässt F18 (LIMIT_LEICHT 20k/256) unter 0,10 € im Qualitätsprofil (neon) durch statt 150k/256 zu reservieren", async () => {
    const fetchSpy = vi.fn(async () => geminiOkResponse());
    const lz = erstelleLaufzeit(fetchSpy);
    const erg = await lz.anbieter.erzeuge({
      modellKennung: lz.registry.modellFuer(2),
      maxAusgabeTokens: 256,
      funktion: "F18",
      stufe: 2,
      schemaVersion: 1,
      paket: { funktion: "F18", fakten: [] },
    });
    expect(erg.ausgabe).toEqual({ text: "Gepruefte Auswertung aus vorliegenden Fakten." });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("verhindert Unterreservierung bei Direktaufruf mit großem Paket oberhalb von fLimit", async () => {
    const fetchSpy = vi.fn(async () => geminiOkResponse());
    const lz = erstelleLaufzeit(fetchSpy);
    const grossesPaket = { daten: "x".repeat(40_000) };
    // 40_000 + 8_000 = 48_000 Token * 3,00 €/MTok = 144_000 µ€ > 100_000 µ€ → 429 ohne Netzaufruf
    await expect(lz.anbieter.erzeuge({
      modellKennung: lz.registry.modellFuer(2),
      maxAusgabeTokens: 256,
      funktion: "F18",
      stufe: 2,
      schemaVersion: 1,
      paket: grossesPaket,
    })).rejects.toMatchObject({ klasse: "begrenzt" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("deckelt Direktaufruf mit 180 KB Paket nicht bei 150k Token (keine Unterreservierung)", async () => {
    const fetchSpy = vi.fn(async () => geminiOkResponse());
    // Alte Deckelung auf 150_000 Token reserviert nur 150_000 * 3 + 256 * 15 = 453_840 µ€ (<= 500_000 µ€).
    // Ungedeckelt: ~180_070 + 8_000 = ~188_070 Token -> ~568_050 µ€ > 500_000 µ€ -> 429 ohne Netzaufruf.
    const lz = erstelleLaufzeit(fetchSpy, {}, 500_000);
    await expect(lz.anbieter.erzeuge({
      modellKennung: lz.registry.modellFuer(2),
      maxAusgabeTokens: 256,
      funktion: "F18",
      stufe: 2,
      schemaVersion: 1,
      paket: { daten: "x".repeat(180_000) },
    })).rejects.toMatchObject({ klasse: "begrenzt" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("sperrt Direktaufruf bei nicht serialisierbarem Paket fail-closed (Infinity statt 150k)", async () => {
    const fetchSpy = vi.fn(async () => geminiOkResponse());
    const lz = erstelleLaufzeit(fetchSpy, {}, 10_000_000);
    const zyklisch = {};
    zyklisch.selbst = zyklisch;
    await expect(lz.anbieter.erzeuge({
      modellKennung: lz.registry.modellFuer(2),
      maxAusgabeTokens: 256,
      funktion: "F18",
      stufe: 2,
      schemaVersion: 1,
      paket: zyklisch,
    })).rejects.toMatchObject({ klasse: "begrenzt" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("lässt F13 (LIMIT_GROSS, ~8 KB Paket) mit gemini-4-neon unter 0,50 € Produktionsfenster durch, blockiert 180 KB weiter", async () => {
    const fetchSpy = vi.fn(async () => geminiOkResponse());
    const lz = erstelleLaufzeit(fetchSpy, {}, 500_000);
    const f13Paket = { funktion: "F13", zeitraum: { von: "2026-12-01", bis: "2026-12-31" }, fakten: [{ ref: "f13.stellen_gesamt", wert: 10, padding: "a".repeat(7_500) }] };
    // ~16k input tokens * 3 €/MTok + 2000 * 15 €/MTok ≈ 78k µ€ (<= 500k µ€), statt 150k * 3 + 8k * 15 = 570k µ€
    const erg2000 = await lz.anbieter.erzeuge({
      modellKennung: lz.registry.modellFuer(2),
      maxAusgabeTokens: 2000,
      funktion: "F13",
      stufe: 2,
      schemaVersion: 1,
      paket: f13Paket,
    });
    expect(erg2000.ausgabe).toEqual({ text: "Gepruefte Auswertung aus vorliegenden Fakten." });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Auch mit maxAusgabeTokens=8000 bleibt F13 (~16k * 3 + 8k * 15 ≈ 168k µ€) unter 0,50 €
    const erg8000 = await lz.anbieter.erzeuge({
      modellKennung: lz.registry.modellFuer(2),
      maxAusgabeTokens: 8000,
      funktion: "F13",
      stufe: 2,
      schemaVersion: 1,
      paket: f13Paket,
    });
    expect(erg8000.ausgabe).toEqual({ text: "Gepruefte Auswertung aus vorliegenden Fakten." });
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // 180 KB Paket wird weiterhin fail-closed blockiert (> 500_000 µ€)
    await expect(lz.anbieter.erzeuge({
      modellKennung: lz.registry.modellFuer(2),
      maxAusgabeTokens: 2000,
      funktion: "F13",
      stufe: 2,
      schemaVersion: 1,
      paket: { daten: "x".repeat(180_000) },
    })).rejects.toMatchObject({ klasse: "begrenzt" });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("L-02: lehnt Nicht-JSON-Klartext von Gemini in erzeugeGeminiLaufzeit fail-closed ab (striktJson: true → 422 / ungueltig)", async () => {
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({
      candidates: [{ finishReason: "STOP", content: { parts: [{ text: "Klare Antwort ohne Klammern." }] } }],
      usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 25, thoughtsTokenCount: 5 },
    }), { status: 200, headers: { "content-type": "application/json; charset=utf-8" } }));
    const lz = erstelleLaufzeit(fetchSpy);
    let fehler = null;
    try {
      await lz.anbieter.erzeuge({
        modellKennung: lz.registry.modellFuer(2),
        maxAusgabeTokens: 256,
        funktion: "F18",
        stufe: 2,
        schemaVersion: 1,
        paket: { funktion: "F18", fakten: [] },
      });
    } catch (e) {
      fehler = e;
    }
    expect(fehler).not.toBeNull();
    expect(fehler.klasse).toBe("ungueltig");
    expect(fehler[AUFRUF_META_SYMBOL]).toMatchObject({
      httpStatus: 200,
      status: "ungueltig",
      finishReason: "STOP",
    });
    expect(fehler[AUFRUF_META_SYMBOL].tokens.eingabeGesamt).toBe(120);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
