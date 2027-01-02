/* ==========================================================================
   WAVE 30 — BP-KI-NACHTLAUF-WIRE (F4/F11/F12)

   Prüft die boundary-sichere, strikt fail-closed Server-Verdrahtung:
   1. `erzeugeServerNachtlaufOptionen({ CENTRIC_KI_NACHTLAUF_AN: "1" })` liefert
      konfigurierte Takt-Optionen ohne Store-/Netz-Seiteneffekte bei Erstellung.
   2. `erzeugeBatchNachtlaufTakt({ env: { CENTRIC_KI_NACHTLAUF_AN: "1" } })`
      bleibt unverändert `konfiguriert === false`; Array-`nachtlaufOptionen`
      gilt ebenfalls als nicht konfiguriert.
   3. `CENTRIC_KI_NACHTLAUF_AN` ungesetzt / `"0"` oder globaler Notschalter →
      `batchNachtlaufTaktStarten()` gibt `false` zurück, 0 Store-/Netzaufrufe.
   4. `sperrlisteFuer` schließt unbekannte, ungültige, notgeschaltete und
      fremde/vertauschte Mandanten (`fremdMandant`) fail-closed mit `null` aus.
   5. `ladeNachtlaufBatchBasis` gibt bei geschlossenem Gate, Modus !== `"an"`
      oder globalem Notschalter strikt `null` zurück (0 Netzaufrufe).
   ========================================================================== */

import { describe, it, expect, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  erzeugeBatchNachtlaufTakt,
  erzeugeServerNachtlaufOptionen,
  batchNachtlaufTaktStarten,
  batchNachtlaufTaktStoppen,
} from "../server/lib/intelligence/transport/batch-nachtlauf-takt.mjs";
import { nachtlaufBetriebKey } from "../server/lib/intelligence/funktionen/batch-nachtlauf.mjs";
import { leckPruefen } from "../server/lib/intelligence/leckpruefung.mjs";
import { ladeNachtlaufBatchBasis } from "../server/lib/intelligence/hilfe/gateway.mjs";
import { GEMINI_ENV_NAMEN } from "../server/lib/intelligence/transport/gemini-status.mjs";
import { SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";

const TAG = "2026-12-27";
const SYNTH_KEY = ["w30", "wire", "synth", "test", "0123456789abcdef"].join("-");
const SYNTH_ALIAS_HEX = Buffer.from(Array.from({ length: 32 }, (_, i) => i + 11)).toString("hex");
const SYNTH_MAC_HEX = Buffer.from(Array.from({ length: 32 }, (_, i) => 220 - i)).toString("hex");

function testBestand(raum, mandantId, name) {
  const b = baueLeerenBetrieb({
    name,
    branche: "pflege",
    email: "w30-wire@example.org",
    land: "HE",
    raum,
  });
  b.mandanten[0].id = mandantId;
  b.mandanten[0].status = "aktiv";
  b.mandanten[0].personen = [
    {
      id: "p1",
      vorname: "GeheimVorname",
      nachname: "GeheimNachname",
      rolle: "leitung",
      bereich: "e1",
      wochenstunden: 38,
      qualifikationen: [],
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    },
  ];
  return b;
}

async function mitTempAblage(fn) {
  const wurzel = mkdtempSync(path.join(tmpdir(), "centric-w30-wire-"));
  const vorherDaten = process.env.CENTRIC_DATEN;
  const vorherAblage = process.env.CENTRIC_ABLAGE;
  const vorherNot = process.env.CENTRIC_KI_NOTSCHALTER;
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  try {
    const { getStore } = await import("../server/lib/ablage.mjs");
    const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
    await fn({ store: getStore({ name: "centric", consistency: "strong" }), bestandSchreiben });
  } finally {
    if (vorherDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = vorherDaten;
    if (vorherAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = vorherAblage;
    if (vorherNot === undefined) delete process.env.CENTRIC_KI_NOTSCHALTER; else process.env.CENTRIC_KI_NOTSCHALTER = vorherNot;
    rmSync(wurzel, { recursive: true, force: true });
  }
}

afterEach(async () => {
  await batchNachtlaufTaktStoppen();
  delete process.env.CENTRIC_KI_NACHTLAUF_AN;
  delete process.env.CENTRIC_KI_MODUS;
  delete process.env.CENTRIC_KI_NOTSCHALTER;
  vi.restoreAllMocks();
});

describe("Wave 30 · BP-KI-NACHTLAUF-WIRE", () => {
  it("erzeugeBatchNachtlaufTakt(erzeugeServerNachtlaufOptionen(...)) ist konfiguriert, ohne Optionen bleibt false", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const opts = erzeugeServerNachtlaufOptionen({ CENTRIC_KI_NACHTLAUF_AN: "1" });
    const konfig = erzeugeBatchNachtlaufTakt(opts);
    expect(konfig.status().aktiv).toBe(true);
    expect(konfig.status().konfiguriert).toBe(true);
    expect(konfig.status().gestartet).toBe(false);

    const unkonfig = erzeugeBatchNachtlaufTakt({ env: { CENTRIC_KI_NACHTLAUF_AN: "1" } });
    expect(unkonfig.status().aktiv).toBe(true);
    expect(unkonfig.status().konfiguriert).toBe(false);

    const arrayOpt = erzeugeBatchNachtlaufTakt({
      env: { CENTRIC_KI_NACHTLAUF_AN: "1" },
      betriebe: () => [],
      nachtlaufOptionen: [],
    });
    expect(arrayOpt.status().konfiguriert).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("CENTRIC_KI_NACHTLAUF_AN ungesetzt/'0' oder globaler Notschalter → starten() === false, 0 Store-/Netzaufrufe", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const ablage = await import("../server/lib/ablage.mjs");
    const storeSpy = vi.spyOn(ablage, "getStore");

    for (const env of [
      {},
      { CENTRIC_KI_NACHTLAUF_AN: "0", CENTRIC_KI_MODUS: "an" },
      { CENTRIC_KI_NACHTLAUF_AN: "1", CENTRIC_KI_MODUS: "an", CENTRIC_KI_NOTSCHALTER: "true" },
    ]) {
      expect(batchNachtlaufTaktStarten({ env })).toBe(false);
    }

    process.env.CENTRIC_KI_NOTSCHALTER = "alle";
    expect(batchNachtlaufTaktStarten({ env: { CENTRIC_KI_NACHTLAUF_AN: "1", CENTRIC_KI_MODUS: "an" } })).toBe(false);
    expect(storeSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("batchNachtlaufTaktStarten injiziert Server-Optionen bei aktivem Schalter ohne Aufrufer-Verdrahtung", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const ablage = await import("../server/lib/ablage.mjs");
    const storeSpy = vi.spyOn(ablage, "getStore");

    const gestartet = batchNachtlaufTaktStarten({
      env: { CENTRIC_KI_NACHTLAUF_AN: "1", CENTRIC_KI_MODUS: "an" },
      startMs: 600_000,
      taktMs: 600_000,
      logger: { log: vi.fn(), error: vi.fn() },
    });
    expect(gestartet).toBe(true);
    expect(batchNachtlaufTaktStarten({ env: { CENTRIC_KI_NACHTLAUF_AN: "1", CENTRIC_KI_MODUS: "an" } })).toBe(false);
    await batchNachtlaufTaktStoppen();
    expect(storeSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("sperrlisteFuer ist fail-closed bei ungültigen, unbekannten, notgeschalteten und fremden Einheiten (fremdMandant)", async () => {
    await mitTempAblage(async ({ store, bestandSchreiben }) => {
      const raum = "w30-wire-a";
      await bestandSchreiben(store, raum, testBestand(raum, "m1", "Haus Alpha"), { durch: "Test" });

      const env = { CENTRIC_KI_NACHTLAUF_AN: "1", CENTRIC_KI_MODUS: "an" };
      const opts = erzeugeServerNachtlaufOptionen(env);
      const fremdEinheit = `n${TAG}-F4-deadbeef0000`;
      const einheit = `n${TAG}-F4-${nachtlaufBetriebKey(raum, 0)}`;

      expect(await opts.sperrlisteFuer("ungueltig")).toBeNull();
      expect(await opts.sperrlisteFuer("")).toBeNull();
      expect(await opts.sperrlisteFuer(null)).toBeNull();
      expect(await opts.sperrlisteFuer(fremdEinheit)).toBeNull();
      expect(await opts.sperrlisteFuer(einheit)).toBeNull();

      const betriebe = await opts.betriebe();
      expect(betriebe).toHaveLength(1);
      expect(betriebe[0].bestand).toBe(raum);

      const sp = await opts.sperrlisteFuer(einheit);
      expect(sp).not.toBeNull();
      expect(leckPruefen({ text: "GeheimVorname GeheimNachname" }, sp).ok).toBe(false);
      expect(leckPruefen({ text: "Nur Kennzahlen vorhanden." }, sp).ok).toBe(true);

      process.env.CENTRIC_KI_NOTSCHALTER = `${raum}/m1`;
      expect(await opts.sperrlisteFuer(einheit)).toBeNull();
      delete process.env.CENTRIC_KI_NOTSCHALTER;

      await bestandSchreiben(store, raum, testBestand(raum, "m-fremd", "Haus Fremd"), { durch: "Test" });
      expect(await opts.sperrlisteFuer(einheit)).toBeNull();
    });
  });

  it("ladeNachtlaufBatchBasis liefert bei geschlossenem Gate, Modus aus oder Notschalter strikt null (0 Netzaufrufe)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const ablage = await import("../server/lib/ablage.mjs");
    const storeSpy = vi.spyOn(ablage, "getStore");

    expect(await ladeNachtlaufBatchBasis({})).toBeNull();
    expect(await ladeNachtlaufBatchBasis({
      [GEMINI_ENV_NAMEN.endpunkt]: "gemini_generate",
      [GEMINI_ENV_NAMEN.liveSchalter]: "aus",
      [GEMINI_ENV_NAMEN.schluessel]: SYNTH_KEY,
      [SCHLUESSEL_NAMEN.alias]: SYNTH_ALIAS_HEX,
      [SCHLUESSEL_NAMEN.mac]: SYNTH_MAC_HEX,
    })).toBeNull();
    expect(await ladeNachtlaufBatchBasis({
      [GEMINI_ENV_NAMEN.endpunkt]: "gemini_generate",
      [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
      [GEMINI_ENV_NAMEN.globalFreigabe]: "ja",
      [GEMINI_ENV_NAMEN.schluessel]: SYNTH_KEY,
      [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-20",
      [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "67.50",
      [GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro]: "111.06",
      [GEMINI_ENV_NAMEN.entwicklungsReserveEuro]: "41.06",
      [GEMINI_ENV_NAMEN.projektObergrenzeEuro]: "70",
      [GEMINI_ENV_NAMEN.fensterBudgetEuro]: "2.50",
      [GEMINI_ENV_NAMEN.tagesbudgetGesamtEuro]: "20",
      [GEMINI_ENV_NAMEN.eurJeUsd]: "1.0",
      [SCHLUESSEL_NAMEN.alias]: SYNTH_ALIAS_HEX,
      [SCHLUESSEL_NAMEN.mac]: SYNTH_MAC_HEX,
      CENTRIC_KI_MODUS: "aus",
    })).toBeNull();
    expect(await ladeNachtlaufBatchBasis({
      [GEMINI_ENV_NAMEN.endpunkt]: "gemini_generate",
      [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
      [GEMINI_ENV_NAMEN.globalFreigabe]: "ja",
      [GEMINI_ENV_NAMEN.schluessel]: SYNTH_KEY,
      [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-20",
      [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "67.50",
      [GEMINI_ENV_NAMEN.verfuegbaresGuthabenEuro]: "111.06",
      [GEMINI_ENV_NAMEN.entwicklungsReserveEuro]: "41.06",
      [GEMINI_ENV_NAMEN.projektObergrenzeEuro]: "70",
      [GEMINI_ENV_NAMEN.fensterBudgetEuro]: "2.50",
      [GEMINI_ENV_NAMEN.tagesbudgetGesamtEuro]: "20",
      [GEMINI_ENV_NAMEN.eurJeUsd]: "1.0",
      [SCHLUESSEL_NAMEN.alias]: SYNTH_ALIAS_HEX,
      [SCHLUESSEL_NAMEN.mac]: SYNTH_MAC_HEX,
      CENTRIC_KI_MODUS: "an",
      CENTRIC_KI_NOTSCHALTER: "true",
    })).toBeNull();

    const opts = erzeugeServerNachtlaufOptionen({ CENTRIC_KI_NACHTLAUF_AN: "1", CENTRIC_KI_MODUS: "an" });
    const nl = opts.erzeugeNachtlaufFn({
      env: { CENTRIC_KI_NACHTLAUF_AN: "1", CENTRIC_KI_MODUS: "an" },
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      prozessSchalter: "an",
    });
    expect(await nl.laufen({ heute: TAG, betriebe: opts.betriebe })).toMatchObject({ abbruch: "KI_AUS", fertig: 0 });
    expect(storeSpy).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
