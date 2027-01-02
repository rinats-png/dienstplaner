/* ==========================================================================
   P39 — GEMINI DEVELOPER API (gemini_generate), QUALITÄTSPROFIL (NEON/CARBON),
   ANTI-DOPPELVERPLANUNGS-BUDGET & PERSISTENTER MONATSDECKEL

   Prüft vollständig ohne echtes Netz und ohne echte Schlüssel:
     1. Qualitätsprofil (`gemini-3.5-flash-lite` / `gemini-4-neon` /
        `gemini-4-carbon`) & §-2-Credit-Wirtschaftlichkeit über alle 4 Tarife
        (`intelligence`, `plus`, `max`, `zusatzpaket`), global (1.0) & EU (1.10).
     2. `gemini_generate` bleibt ohne `CENTRIC_GEMINI_GLOBAL_FREIGABE=ja`
        strikt geschlossen (`EU_RESIDENZ_FEHLT` in `geminiLaufzeitStatus` UND
        `geminiGatePruefen`, 0 Netzaufrufe über `fetchFn`-Spy).
     3. Mit `CENTRIC_GEMINI_GLOBAL_FREIGABE=ja` + `CENTRIC_GEMINI_PROFIL=qualitaet`
        und gemocktem `fetchFn`:
          - Ziel-URL `https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:generateContent`
          - Key ausschließlich in Header `x-goog-api-key` (nie in URL/Ausgabe)
          - Keine Alias-/MAC-Schlüssel in URL oder Ausgabe
          - `thoughtsTokenCount` wird vollständig in Ausgabekosten eingerechnet
          - `F3`/`F13`/`F18` routen auf `gemini-4-neon`, Eskalation auf `gemini-4-carbon`
          - `klarnamenGesperrt === true`, `datenschutzModus === "global_pseudonymisiert"`
          - `geminiBetreiberUebersicht` aktualisiert `modellAnzahl` & `funktionen19` dynamisch
          - `erzeugeGeminiLaufzeit` setzt `stufeMs: 60_000` für Qualitätsprofil und
            reicht `gesamtHartMonatsKostenMikroEuro` durch `gemini-server.mjs`
     4. Anti-Doppelverplanungs-Guthabensplit (`111.06 - 91.06 = 20.00 <= 70`,
        Kein Aufrunden bei `100 - 99.994 = 0` & `10 - 0.004 = 9.99`,
        Dezimalsyntax sperrt `0x10`/`0b10`/`1e2`, erschöpft `80 - 91.06 -> 0`,
        ungültige/negative Werte fail-closed `0` und `limits.konfig()` = `1 µ€`).
     5. Persistenter plattformweiter Monatsdeckel (`gesamt_hart_monat`) über
        `Limits` + `erzeugeZaehlerSpeicher`: Konstruktor-Grenzen, Monatswechsel,
        Uhr-Rücklauf (inkl. `_uhrSperre`), `!verbraucht`, `anheben` (inkl.
        Monatswechsel-Schutz), `gedeckt`, `kostenMikroEuro`-Delta,
        `nurCreditsZurueck`, `ladeStand` (mehrere Monate, leeres `g.tag`, `>1e14`).
     6. 19-Funktions-Parität (`geminiKatalogParitaetPruefen().ok === true`) &
        `geminiAktivierungsVorpruefung` (`profil: "qualitaet"`).
     7. `personalansatzBehandeln` (`F10`/`F14`) & `default(req, { dispatcher })`:
        ohne Dispatcher deterministisch, mit bereitem Dispatcher `kiGestuetzt: true`
        + `HINWEIS_KI`, mit erschöpfter oder fehlgeformter `intelligenceBuchung`
        fail-closed `kiGestuetzt: false` und 0 Aufrufe an `dispatcher.ausfuehren`.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  GEMINI_MODELLKATALOG_QUALITAET,
  geminiKatalogFuerProfil,
  geminiRegistryAusKatalog,
  pruefeCreditWirtschaftlichkeit,
} from "../server/lib/intelligence/transport/gemini-katalog.mjs";
import {
  GEMINI_ENV_NAMEN,
  geminiLaufzeitStatus,
  geminiProduktivBudgetAusEnv,
  geminiBetreiberUebersicht,
} from "../server/lib/intelligence/transport/gemini-status.mjs";
import {
  geminiGatePruefen,
  erzeugeProduktivesGeminiGateway,
} from "../server/lib/intelligence/transport/gemini-server.mjs";
import { erzeugeGeminiLaufzeit } from "../server/lib/intelligence/transport/gemini-laufzeit.mjs";
import {
  geminiKatalogParitaetPruefen,
  geminiAktivierungsVorpruefung,
} from "../server/lib/intelligence/transport/gemini-dispatcher.mjs";
import { erzeugeSchluesselbund } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { erzeugeAudit } from "../server/lib/intelligence/gateway/audit.mjs";
import { Limits } from "../server/lib/intelligence/gateway/limits.mjs";
import { erzeugeZaehlerSpeicher } from "../server/lib/intelligence/gateway/zaehlerspeicher.mjs";
import { MIKRO_JE_EURO } from "../server/lib/intelligence/credits-vorgaben.mjs";
import { startstufe } from "../server/lib/intelligence/gateway/router.mjs";
import { sperrlisteBilden, textPruefen } from "../server/lib/intelligence/leckpruefung.mjs";
import { personalansatzKennzahlenGeprueft } from "../server/lib/intelligence/funktionen/personalansatz-fakten.mjs";

const FESTE_ZEIT_MS = Date.parse("2026-12-26T10:00:00.000Z");
const FOLGEMONAT_MS = Date.parse("2027-01-02T10:00:00.000Z");
const VORMONAT_MS = Date.parse("2026-11-15T10:00:00.000Z");
// zeit-ok: Server-Route personalansatzBehandeln nutzt die echte Systemuhr für die ±5-Jahre-Prüfung.
const HEUTE_ISO = new Date().toISOString().slice(0, 10);
const TEST_KEY = ["synth", "test", "nur", "lokal", "0123456789abcdef"].join("-");
const TEST_ALIAS_HEX = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, "0")).join("");
const TEST_MAC_HEX = Array.from({ length: 32 }, (_, i) => (255 - i).toString(16).padStart(2, "0")).join("");
const WIRT = "127.0.0.1:3000";
const AM = "2026-12-01T10:00:00.000Z";

const basisDevEnv = (extra = {}) => ({
  [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
  [GEMINI_ENV_NAMEN.schluessel]: TEST_KEY,
  [GEMINI_ENV_NAMEN.endpunkt]: "gemini_generate",
  [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-24",
  [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "70",
  [GEMINI_ENV_NAMEN.profil]: "qualitaet",
  [GEMINI_ENV_NAMEN.globalFreigabe]: "ja",
  [GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro]: "111.06",
  [GEMINI_ENV_NAMEN.entwicklungsReserveEuro]: "91.06",
  [GEMINI_ENV_NAMEN.tagesbudgetGesamtEuro]: "5",
  CENTRIC_KI_ALIAS_SCHLUESSEL: TEST_ALIAS_HEX,
  CENTRIC_KI_MAC_SCHLUESSEL: TEST_MAC_HEX,
  ...extra,
});

function speicherAttrappe() {
  const map = new Map();
  return {
    async get(k) { return map.has(k) ? structuredClone(map.get(k)) : null; },
    async setJSON(k, v) { map.set(k, structuredClone(v)); },
    async delete(k) { map.delete(k); },
    async list({ prefix } = {}) {
      const blobs = [...map.keys()]
        .filter((k) => !prefix || k.startsWith(prefix))
        .map((key) => ({ key }));
      return { blobs };
    },
  };
}

function basisLimits(extra = {}) {
  return new Limits({
    jetzt: () => FESTE_ZEIT_MS,
    tarifFuer: () => "max",
    gesamtTagesCredits: 50_000,
    gesamtHartTagesCredits: 100_000,
    gesamtHartTagesKostenMikroEuro: 50 * MIKRO_JE_EURO,
    gesamtHartMonatsKostenMikroEuro: 10 * MIKRO_JE_EURO,
    ...extra,
  });
}

describe("P39: Gemini Developer API (Qualitätsprofil, global_pseudonymisiert & Budget-Split)", () => {
  it("liefert GEMINI_MODELLKATALOG_QUALITAET mit Neon (Stufe 2) & Carbon (Stufe 3) wirtschaftlich für alle Tarife", () => {
    expect(Object.keys(GEMINI_MODELLKATALOG_QUALITAET)).toEqual([
      "gemini-3.5-flash-lite",
      "gemini-4-neon",
      "gemini-4-carbon",
    ]);
    expect(geminiKatalogFuerProfil("qualitaet")).toBe(GEMINI_MODELLKATALOG_QUALITAET);
    expect(geminiKatalogFuerProfil("standard")["gemini-4-hydrogen"]).toBeDefined();
    expect(geminiKatalogFuerProfil(undefined)["gemini-4-hydrogen"]).toBeDefined();

    for (const tarifId of ["intelligence", "plus", "max", "zusatzpaket"]) {
      const globalErg = pruefeCreditWirtschaftlichkeit(tarifId, { euResidenz: false, profil: "qualitaet" });
      expect(globalErg.ok, `global ${tarifId}`).toBe(true);
      expect(globalErg.alleStufenDeckenVolleCredits, `global deckung ${tarifId}`).toBe(true);

      const euErg = pruefeCreditWirtschaftlichkeit(tarifId, { euResidenz: true, profil: "qualitaet" });
      expect(euErg.ok, `eu ${tarifId}`).toBe(true);
      expect(euErg.alleStufenDeckenVolleCredits, `eu deckung ${tarifId}`).toBe(true);
    }

    const reg = geminiRegistryAusKatalog({ katalog: GEMINI_MODELLKATALOG_QUALITAET });
    expect(reg.modellFuer(1)).toBe("gemini-3.5-flash-lite");
    expect(reg.modellFuer(2)).toBe("gemini-4-neon");
    expect(reg.modellFuer(3)).toBe("gemini-4-carbon");
    for (const code of ["F3", "F13", "F18"]) {
      expect(reg.modellFuer(startstufe(code))).toBe("gemini-4-neon");
    }
  });

  it("sperrt gemini_generate ohne CENTRIC_GEMINI_GLOBAL_FREIGABE=ja überall fail-closed (0 Netzaufrufe)", async () => {
    const fetchSpy = vi.fn();
    for (const val of ["aus", "true", ""]) {
      const envZu = basisDevEnv({ [GEMINI_ENV_NAMEN.globalFreigabe]: val });
      const st = geminiLaufzeitStatus(envZu, () => FESTE_ZEIT_MS);
      expect(st.bereit, `status.bereit val=${val}`).toBe(false);
      expect(st.fehlend, `status.fehlend val=${val}`).toContain("EU_RESIDENZ_FEHLT");
      expect(st.datenschutzModus).toBe("gesperrt");
      expect(st.klarnamenGesperrt).toBe(true);

      const gate = geminiGatePruefen(envZu, () => FESTE_ZEIT_MS);
      expect(gate.offen).toBe(false);
      expect(gate.fehlend.filter((x) => x === "EU_RESIDENZ_FEHLT")).toHaveLength(1);

      const lz = erzeugeGeminiLaufzeit({
        env: envZu,
        jetzt: () => FESTE_ZEIT_MS,
        ladeBestand: () => ({ mandanten: [] }),
        schluesselbund: erzeugeSchluesselbund({ env: envZu }),
        audit: erzeugeAudit({ senke: () => {}, jetzt: () => FESTE_ZEIT_MS }),
        versionen: { engine: "1.0", regelstand: "2026-12", tarifstand: "2026-12" },
        tarifFuer: () => "max",
        fetchFn: fetchSpy,
        senke: () => {},
        startStand: { betriebe: {}, gesamt: { tag: "", credits: 0, kostenTag: 0 } },
      });
      expect(lz.gateOffen).toBe(false);
      await expect(lz.anbieter.erzeuge({
        modellKennung: "gemini-4-neon",
        maxAusgabeTokens: 200,
        funktion: "F18",
        stufe: 2,
        schemaVersion: 1,
        paket: {},
      })).rejects.toMatchObject({ vorTransport: true });
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("berechnet Guthabensplit konservativ (Cent-Abrundung, Dezimalsyntax, fail-closed 1 µ€)", () => {
    const ok = geminiProduktivBudgetAusEnv(basisDevEnv());
    expect(ok.budgetFehler).toBe(false);
    expect(ok.verfuegbaresGuthabenEuro).toBe(111.06);
    expect(ok.entwicklungsReserveEuro).toBe(91.06);
    expect(ok.effektivesMonatsBudgetEuro).toBe(20);
    expect(ok.effektivesTagesBudgetEuro).toBe(5);

    // Kein Aufrunden (100 - 99.994 = 0.006 -> 0.00, nicht 0.01)
    const rundAb1 = geminiProduktivBudgetAusEnv(basisDevEnv({
      [GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro]: "100",
      [GEMINI_ENV_NAMEN.entwicklungsReserveEuro]: "99.994",
    }));
    expect(rundAb1.effektivesMonatsBudgetEuro).toBe(0);

    // Unset verfuegbaresGuthabenEuro: Reserve vom Monatsbudget abziehen (10 - 0.004 = 9.99, nicht 10)
    const rundAb2 = geminiProduktivBudgetAusEnv(basisDevEnv({
      [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "10",
      [GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro]: "",
      [GEMINI_ENV_NAMEN.entwicklungsReserveEuro]: "0.004",
    }));
    expect(rundAb2.effektivesMonatsBudgetEuro).toBe(9.99);

    // Explizite 0 & Reserve > Guthaben -> 0 / PRODUKTIV_BUDGET_ERSCHOEPFT
    for (const v of ["0", "80"]) {
      const st = geminiLaufzeitStatus(basisDevEnv({ [GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro]: v }), () => FESTE_ZEIT_MS);
      expect(st.bereit, `v=${v}`).toBe(false);
      expect(st.fehlend).toContain("PRODUKTIV_BUDGET_ERSCHOEPFT");
      expect(st.budgetSchutz.effektivesMonatsBudgetEuro).toBe(0);
    }

    // Strikte Dezimalsyntax sperrt Hex, Binär, Scientific, Negative, NaN, Infinity
    for (const bad of ["-5", "abc", "Infinity", "0x10", "0b10", "1e2"]) {
      const badSt = geminiLaufzeitStatus(basisDevEnv({ [GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro]: bad }), () => FESTE_ZEIT_MS);
      expect(badSt.bereit, `verf=${bad}`).toBe(false);
      expect(badSt.fehlend).toContain("PRODUKTIV_BUDGET_ERSCHOEPFT");
      expect(badSt.budgetSchutz.effektivesMonatsBudgetEuro).toBe(0);
    }
    for (const badRes of ["-1", "abc", "0x10"]) {
      const badSt = geminiLaufzeitStatus(basisDevEnv({ [GEMINI_ENV_NAMEN.entwicklungsReserveEuro]: badRes }), () => FESTE_ZEIT_MS);
      expect(badSt.bereit, `res=${badRes}`).toBe(false);
      expect(badSt.fehlend).toContain("PRODUKTIV_BUDGET_ERSCHOEPFT");
    }
    for (const badTag of ["0", "-2", "abc", "1e1"]) {
      const badSt = geminiLaufzeitStatus(basisDevEnv({ [GEMINI_ENV_NAMEN.tagesbudgetGesamtEuro]: badTag }), () => FESTE_ZEIT_MS);
      expect(badSt.bereit, `tag=${badTag}`).toBe(false);
      expect(badSt.fehlend).toContain("PRODUKTIV_BUDGET_ERSCHOEPFT");
    }
    const badMonat = geminiProduktivBudgetAusEnv(basisDevEnv({ [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "0x46" }));
    expect(badMonat.budgetFehler).toBe(true);
    expect(badMonat.effektivesMonatsBudgetEuro).toBe(0);

    // Erschöpftes Budget meldet in Limits fail-closed 1 µ€ (nie 70 €/8 €)
    const envErsch = basisDevEnv({ [GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro]: "80" });
    const lzErsch = erzeugeGeminiLaufzeit({
      env: envErsch,
      jetzt: () => FESTE_ZEIT_MS,
      ladeBestand: () => ({ mandanten: [] }),
      schluesselbund: erzeugeSchluesselbund({ env: envErsch }),
      audit: erzeugeAudit({ senke: () => {}, jetzt: () => FESTE_ZEIT_MS }),
      versionen: { engine: "1.0", regelstand: "2026-12", tarifstand: "2026-12" },
      tarifFuer: () => "max",
      senke: () => {},
      startStand: { betriebe: {}, gesamt: { tag: "", credits: 0, kostenTag: 0 } },
    });
    expect(lzErsch.limits.konfig().hartMonatsKostenMikroEuro).toBe(1);
    expect(lzErsch.limits.konfig().hartTagesKostenMikroEuro).toBe(1);
  });

  it("routet gemini_generate mit x-goog-api-key auf gemini-4-neon, rechnet thoughtsTokenCount ein & leitet Monatsdeckel durch", async () => {
    const env = basisDevEnv();
    const aufrufe = [];
    const fetchFn = async (url, init) => {
      aufrufe.push({ url: String(url), headers: init.headers, body: String(init.body) });
      return {
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        text: async () => JSON.stringify({
          candidates: [{
            finishReason: "STOP",
            content: { parts: [{ text: JSON.stringify({ text: "Entwurf erstellt." }) }] },
          }],
          usageMetadata: {
            promptTokenCount: 1000,
            candidatesTokenCount: 200,
            thoughtsTokenCount: 300,
          },
        }),
      };
    };

    const mandant = {
      id: "m-p39",
      name: "Musterbetrieb",
      personen: [{ id: "p1", vorname: "Erika", nachname: "Mustermann", email: "erika@muster.invalid" }],
    };
    const produkt = erzeugeProduktivesGeminiGateway({
      env,
      jetzt: () => FESTE_ZEIT_MS,
      ladeBestand: () => ({ mandanten: [mandant] }),
      schluesselbund: erzeugeSchluesselbund({ env }),
      audit: erzeugeAudit({ senke: () => {}, jetzt: () => FESTE_ZEIT_MS }),
      versionen: { engine: "1.0", regelstand: "2026-12", tarifstand: "2026-12" },
      tarifFuer: () => "max",
      fetchFn,
      senke: () => {},
      startStand: { betriebe: {}, gesamt: { tag: "", credits: 0, kostenTag: 0 } },
      gesamtHartMonatsKostenMikroEuro: 18 * MIKRO_JE_EURO,
    });

    expect(produkt).not.toBeNull();
    const { laufzeit } = produkt;
    expect(laufzeit.gateOffen).toBe(true);
    expect(laufzeit.status.datenschutzModus).toBe("global_klarnamen_ohne_gesundheit");
    expect(laufzeit.status.klarnamenGesperrt).toBe(false);
    expect(laufzeit.status.modelle).toEqual({
      stufe1: "gemini-3.5-flash-lite",
      stufe2: "gemini-4-neon",
      stufe3: "gemini-4-carbon",
    });
    expect(laufzeit.limits.konfig().hartMonatsKostenMikroEuro).toBe(18 * MIKRO_JE_EURO);
    expect(laufzeit.limits.konfig().hartTagesKostenMikroEuro).toBe(5 * MIKRO_JE_EURO);

    const erg = await laufzeit.anbieter.erzeuge({
      modellKennung: laufzeit.registry.modellFuer(2),
      maxAusgabeTokens: 500,
      funktion: "F18",
      stufe: 2,
      schemaVersion: 1,
      paket: { kennzahlen: { luecken: 2 } },
    });
    expect(erg.ausgabe).toEqual({ text: "Entwurf erstellt." });
    expect(aufrufe).toHaveLength(1);
    expect(aufrufe[0].url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-4-neon:generateContent");
    for (const secret of [TEST_KEY, TEST_ALIAS_HEX, TEST_MAC_HEX]) {
      expect(aufrufe[0].url).not.toContain(secret);
      expect(aufrufe[0].body).not.toContain(secret);
    }
    expect(aufrufe[0].headers["x-goog-api-key"]).toBe(TEST_KEY);
    expect(erg.nutzung.eingabeToken).toBe(1000);
    // candidatesTokenCount (200) + thoughtsTokenCount (300) = 500
    expect(erg.nutzung.ausgabeToken).toBe(500);
    expect(laufzeit.kostenrechner.kostenIst(2, erg.nutzung)).toBe(10_500);
    expect(laufzeit.kostenrechner.kostenIst(3, erg.nutzung)).toBe(14_000);

    // Klarnamen-Leckpruefung blockiert echte Namen
    const sperrliste = sperrlisteBilden(mandant, { raum: "p39" });
    expect(textPruefen("Schichtplan für Erika Mustermann", sperrliste).ok).toBe(false);

    // Betreiber-Übersicht spiegelt Qualitätsprofil dynamisch & ohne Schlüssel
    const ueb = geminiBetreiberUebersicht({ env });
    expect(ueb.euHinweis).toContain("API-Call-Logging in Google AI Studio deaktivieren");
    expect(ueb.budgetSchutz.effektivesMonatsBudgetEuro).toBe(20);
    expect(ueb.modellAnzahl).toBe(3);
    expect(ueb.funktionen19.find((f) => f.code === "F3")?.modell).toBe("gemini-4-neon");
    expect(ueb.funktionen19.find((f) => f.code === "F13")?.modell).toBe("gemini-4-neon");
    expect(ueb.funktionen19.find((f) => f.code === "F18")?.modell).toBe("gemini-4-neon");
    const uebText = JSON.stringify(ueb);
    for (const secret of [TEST_KEY, TEST_ALIAS_HEX, TEST_MAC_HEX]) {
      expect(uebText).not.toContain(secret);
    }
  });

  it("setzt den persistenten globalen Monatsdeckel (gesamt_hart_monat) inkl. Kantenfällen durch", async () => {
    // Konstruktor-Grenzen
    for (const bad of [0, -1, 1e14 + 1, Number.NaN]) {
      expect(() => basisLimits({ gesamtHartMonatsKostenMikroEuro: bad })).toThrow();
    }

    const store = speicherAttrappe();
    const zs = erzeugeZaehlerSpeicher({ store, unterSperre: (_r, fn) => fn() });
    let uhrMs = FESTE_ZEIT_MS;

    const lim1 = basisLimits({ jetzt: () => uhrMs, senke: zs.senke });
    lim1.ladeStand(await zs.laden());

    // 1. Reservieren + Abschließen (Kosten 7 € -> Delta auf 6 €)
    const r1 = lim1.reservieren({ betrieb: "raum-a|m1", person: "lt-a", rolle: "leitung", klasse: "C", tokens: 100, fingerprint: "fp1", credits: 40, kostenMaxMikroEuro: 7 * MIKRO_JE_EURO });
    expect(r1.ok).toBe(true);
    lim1.abschliessen(r1.beleg, { verbraucht: true, kostenMikroEuro: 6 * MIKRO_JE_EURO });
    expect(lim1.gesamtMonatsStand().kostenMonatMikroEuro).toBe(6 * MIKRO_JE_EURO);

    // 2. !verbraucht erstattet voll
    const rRefund = lim1.reservieren({ betrieb: "raum-a|m1", person: "lt-a", rolle: "leitung", klasse: "C", tokens: 100, fingerprint: "fp2", credits: 40, kostenMaxMikroEuro: 2 * MIKRO_JE_EURO });
    expect(rRefund.ok).toBe(true);
    expect(lim1.gesamtMonatsStand().kostenMonatMikroEuro).toBe(8 * MIKRO_JE_EURO);
    lim1.abschliessen(rRefund.beleg, { verbraucht: false });
    expect(lim1.gesamtMonatsStand().kostenMonatMikroEuro).toBe(6 * MIKRO_JE_EURO);

    // 3. anheben + gedeckt erstattet nicht genutzte Erhöhung; nurCreditsZurueck lässt kostenMonat unberührt
    const rAnheb = lim1.reservieren({ betrieb: "raum-a|m1", person: "lt-a", rolle: "leitung", klasse: "C", tokens: 100, fingerprint: "fp3", credits: 1, kostenMaxMikroEuro: 1 * MIKRO_JE_EURO });
    expect(rAnheb.ok).toBe(true);
    expect(lim1.anheben(rAnheb.beleg, { credits: 8, kostenMaxMikroEuro: 3 * MIKRO_JE_EURO }).ok).toBe(true);
    expect(lim1.gesamtMonatsStand().kostenMonatMikroEuro).toBe(9 * MIKRO_JE_EURO);
    lim1.abschliessen(rAnheb.beleg, {
      verbraucht: true,
      gedeckt: { credits: 1, kostenMax: 1 * MIKRO_JE_EURO },
      nurCreditsZurueck: 1,
    });
    expect(lim1.gesamtMonatsStand().kostenMonatMikroEuro).toBe(7 * MIKRO_JE_EURO);
    expect(await lim1.dauerhaft(r1.beleg)).toBe(true);
    expect(await lim1.dauerhaft(rAnheb.beleg)).toBe(true);

    // 4. Neustart: Zähler wird aus Zählerspeicher neu geladen (Mandant B teilt globalen Monatsdeckel)
    const stand = await zs.laden();
    const lim2 = basisLimits({ jetzt: () => uhrMs, senke: zs.senke });
    lim2.ladeStand(stand);
    expect(lim2.gesamtMonatsStand().kostenMonatMikroEuro).toBe(7 * MIKRO_JE_EURO);

    const rBlock = lim2.reservieren({ betrieb: "raum-b|m2", person: "lt-b", rolle: "leitung", klasse: "C", tokens: 100, fingerprint: "fp4", credits: 40, kostenMaxMikroEuro: 4 * MIKRO_JE_EURO });
    expect(rBlock.ok).toBe(false);
    expect(rBlock.grund).toBe("gesamt_hart_monat");

    // 5. Monatswechsel setzt kostenMonat auf 0 zurück
    uhrMs = FOLGEMONAT_MS;
    const rNeu = lim2.reservieren({ betrieb: "raum-b|m2", person: "lt-b", rolle: "leitung", klasse: "C", tokens: 100, fingerprint: "fp5", credits: 40, kostenMaxMikroEuro: 4 * MIKRO_JE_EURO });
    expect(rNeu.ok).toBe(true);
    expect(lim2.gesamtMonatsStand().kostenMonatMikroEuro).toBe(4 * MIKRO_JE_EURO);
    lim2.abschliessen(rNeu.beleg, { verbraucht: true, kostenMikroEuro: 4 * MIKRO_JE_EURO });

    // 6. ladeStand mit leerem g.tag + Uhr-Rücklauf in _uhrSperre
    const limRollback = basisLimits({ jetzt: () => VORMONAT_MS });
    limRollback.ladeStand({
      betriebe: {
        "0123456789abcdef": { monat: "2026-12", tag: "2026-12-26", creditsMonat: 1, creditsTag: 1, kostenMonat: 3 * MIKRO_JE_EURO },
      },
      gesamt: { tag: "", credits: 0, kostenTag: 0 },
    });
    expect(limRollback.gesamtMonatsStand().kostenMonatMikroEuro).toBe(3 * MIKRO_JE_EURO);
    expect(limRollback.vorab("raum-b|m2", 1, 100).moeglich).toBe(false);
    expect(limRollback.vorab("raum-b|m2", 1, 100).grund).toBe("zaehler");
  });

  it("hält 19-Funktions-Parität und Vorprüfung für global_pseudonymisiert sauber", () => {
    expect(geminiKatalogParitaetPruefen().ok).toBe(true);
    const vp = geminiAktivierungsVorpruefung(basisDevEnv());
    expect(vp.paritaet.ok).toBe(true);
    expect(vp.wirtschaftlichkeit.profil).toBe("qualitaet");
    expect(vp.wirtschaftlichkeit.alleTarifeDeckenCredits).toBe(true);
    expect(vp.hinweise.some((h) => h.includes("global_klarnamen_ohne_gesundheit"))).toBe(true);
    for (const secret of [TEST_KEY, TEST_ALIAS_HEX, TEST_MAC_HEX]) {
      expect(JSON.stringify(vp)).not.toContain(secret);
    }
  });

  describe("personalansatzBehandeln (F10/F14) Dispatcher-Verdrahtung", () => {
    let wurzel, laden, B, kontoSchreiben, ablageSchluessel, daten, paMod;
    const envVorher = {};
    const ENV_KEYS = [
      "CENTRIC_DATEN",
      "CENTRIC_ABLAGE",
      "CENTRIC_PFEFFER",
      "CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT",
      "CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT",
      "CENTRIC_PERSONALANSATZ_AN",
    ];
    let tokenOk, tokenErsch, tokenKaputt, mOk;

    const baueMandant = (id, intelligenceBuchung) => ({
      id,
      name: `Enterprise ${id}`,
      tarif: "enterprise",
      preisversion: "2026-12-24",
      intelligenceBuchung,
      einheiten: [{ id: "e1", name: "Bereich 1" }],
      dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } }],
      personen: Array.from({ length: 6 }, (_, i) => ({
        id: `p${i + 1}`,
        vorname: `Person${i + 1}`,
        nachname: "Test",
        rolle: i === 0 ? "leitung" : "mitarbeiter",
        bereich: i === 0 ? "ALLE" : "e1",
        wochenstunden: 40,
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
      })),
      abweichungen: {},
      abwesenheiten: [],
      nachrichten: [],
      notrufe: [],
      anfragen: [],
      einstellungen: {
        kiSteuerung: {
          betrieb: { an: true, am: AM, vonRolle: "leitung" },
          betriebsratFrage: { antwort: "nein", am: AM, vonRolle: "leitung" },
          funktionen: {
            F10: { an: true, am: AM, vonRolle: "leitung" },
            F14: { an: true, am: AM, vonRolle: "leitung" },
          },
        },
      },
    });

    const loginAls = async (raum, mandantId, code) => {
      await kontoSchreiben(laden(), ablageSchluessel(code), {
        name: `Leitung ${raum}`,
        bestand: raum,
        rolle: "leitung",
        person: "p1",
        betrieb: 0,
        mandantId,
        angelegt: "2026-01-01T00:00:00.000Z",
      });
      const login = await daten(new Request(`http://${WIRT}/api/anmelden`, {
        method: "POST",
        headers: { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": "10.39.0.1" },
        body: JSON.stringify({ zugangscode: code }),
      }), {});
      return (await login.json()).token;
    };

    const req = (token, body = { funktion: "F10", von: HEUTE_ISO, tage: 7 }, ip = "10.39.0.2") =>
      new Request(`http://${WIRT}/api/personalansatz`, {
        method: "POST",
        headers: {
          host: WIRT,
          origin: `http://${WIRT}`,
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          "x-forwarded-for": ip,
        },
        body: JSON.stringify(body),
      });

    beforeAll(async () => {
      for (const k of ENV_KEYS) envVorher[k] = process.env[k];
      wurzel = await mkdtemp(path.join(tmpdir(), "p39-pa-"));
      process.env.CENTRIC_DATEN = wurzel;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = "p39-test-pfeffer-nur-lokal-0123456789";
      process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = "0";
      process.env.CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT = "0";
      process.env.CENTRIC_PERSONALANSATZ_AN = "true";
      const ablage = await import("../server/lib/ablage.mjs");
      laden = () => ablage.getStore({ name: "centric", consistency: "strong" });
      B = await import("../server/lib/bestand.mjs");
      const auth = await import("../server/lib/konten.mjs");
      kontoSchreiben = auth.kontoSchreiben;
      ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
      daten = (await import("../server/funktionen/daten.mjs")).default;
      paMod = await import("../server/funktionen/personalansatz.mjs");

      mOk = baueMandant("m-p39-ok", { tarif: "max", zusatzpakete: 0, verbrauchCredits: 0 });
      await B.bestandSchreiben(laden(), "p39ok", { version: 9, mandanten: [mOk] }, { durch: "p39" });
      await B.bestandSchreiben(laden(), "p39er", {
        version: 9,
        mandanten: [baueMandant("m-p39-er", { tarif: "intelligence", zusatzpakete: 0, verbrauchCredits: 1000 })],
      }, { durch: "p39" });
      await B.bestandSchreiben(laden(), "p39ka", {
        version: 9,
        mandanten: [baueMandant("m-p39-ka", { tarif: "intelligence", zusatzpakete: "2", verbrauchCredits: -1 })],
      }, { durch: "p39" });

      tokenOk = await loginAls("p39ok", "m-p39-ok", "P39O-LT01-CODE");
      tokenErsch = await loginAls("p39er", "m-p39-er", "P39E-LT01-CODE");
      tokenKaputt = await loginAls("p39ka", "m-p39-ka", "P39K-LT01-CODE");
    });

    afterAll(async () => {
      for (const k of ENV_KEYS) {
        if (envVorher[k] === undefined) delete process.env[k];
        else process.env[k] = envVorher[k];
      }
      if (wurzel && wurzel.startsWith(tmpdir())) await rm(wurzel, { recursive: true, force: true });
    });

    it("bleibt ohne Dispatcher deterministisch und nutzt bereiten Dispatcher über default(req, { dispatcher })", async () => {
      expect(paMod.config.kiDispatcher).toBe(true);

      const resDet = await paMod.personalansatzBehandeln(req(tokenOk), true);
      expect(resDet.status).toBe(200);
      const detJson = await resDet.json();
      expect(detJson.ok).toBe(true);
      expect(detJson.kiGestuetzt).toBe(false);
      expect(detJson.zusammenfassung).toBeNull();

      // Echten gegengerechneten Text (nur existierende Kennzahlenwerte)
      const fakten = personalansatzKennzahlenGeprueft("F10", mOk, { von: HEUTE_ISO, bis: HEUTE_ISO }, HEUTE_ISO, { imTarif: true });
      const ersteZahl = fakten && fakten.length ? String(fakten[0].wert) : "0";
      const ausfuehren = vi.fn(async () => ({
        ok: true,
        modus: "gemini_gateway",
        ergebnis: {
          status: "fertig",
          ergebnis: { text: `Kennzahl im Zeitraum beträgt ${ersteZahl}.` },
          kennzeichnung: { kiGestuetzt: true, entwurf: true, veroeffentlicht: false, geprueft: true },
        },
      }));
      const dispatcher = { status: () => ({ bereit: true }), ausfuehren };

      const resKi = await paMod.default(req(tokenOk, { funktion: "F10", von: HEUTE_ISO, tage: 1 }, "10.39.0.3"), { dispatcher });
      expect(resKi.status).toBe(200);
      const kiJson = await resKi.json();
      expect(kiJson.kiGestuetzt).toBe(true);
      expect(kiJson.zusammenfassung?.verfuegbar).toBe(true);
      expect(kiJson.hinweis).toContain("gegengerechnetem KI-Entwurf");
      expect(ausfuehren).toHaveBeenCalledTimes(1);

      // Erschöpfte & fehlgeformte intelligenceBuchung -> fail-closed kiGestuetzt: false, 0 Aufrufe
      const ausfuehrenBlocked = vi.fn();
      const dispBlocked = { status: () => ({ bereit: true }), ausfuehren: ausfuehrenBlocked };
      const rErsch = await paMod.personalansatzBehandeln(req(tokenErsch, { funktion: "F10", von: HEUTE_ISO, tage: 1 }, "10.39.0.4"), true, { dispatcher: dispBlocked });
      expect(rErsch.status).toBe(200);
      expect((await rErsch.json()).kiGestuetzt).toBe(false);

      const rKaputt = await paMod.personalansatzBehandeln(req(tokenKaputt, { funktion: "F14", von: HEUTE_ISO, tage: 1, parameter: { personalansatz: 1 } }, "10.39.0.5"), true, { dispatcher: dispBlocked });
      expect(rKaputt.status).toBe(200);
      expect((await rKaputt.json()).kiGestuetzt).toBe(false);
      expect(ausfuehrenBlocked).not.toHaveBeenCalled();
    });
  });
});
