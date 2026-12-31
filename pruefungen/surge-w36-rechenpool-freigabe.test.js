// zeit-ok: Feste injizierte Uhr (uhr: () => jetzt) für alle Rechenpool-Läufe; keine Systemuhr (kein Date.now/new Date).
/* ==========================================================================
   SURGE-W36 (ID 19.02) — Rechenpool-Freigabe-Vertrag, WP-I9-IONOS-Nachweis,
   Grenzbereiche und Fail-Closed-Verhalten (server/lib/planer-rechenpool.mjs).
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import {
  RECHENPOOL_FREIGABE,
  RECHENPOOL_VORGABEN,
  RECHENPOOL_BEREICH,
  RECHENPOOL_CODES as C,
  RECHENPOOL_WPI9_IONOS_NACHWEIS,
  RECHENPOOL_MODUL_VORGABEN_BUDGET_MB,
  CLIENT_FRIST_OHNE_FORTSCHRITT_MS,
  maxWartezeitMs,
  UMGEBUNG_ERLAUBT,
  PLANWIRKUNG_AUS,
  planwirkungForm,
  speicherHoechstMb,
  rechenpoolGrenzen,
  rechenpoolVorpruefung,
  rechenpoolFreigabeBericht,
  ergebnisGroesse,
  umgebungFuerFaden,
  rechenpoolErzeugen,
} from "../server/lib/planer-rechenpool.mjs";
import { VERHALTEN as V } from "./hilfen/rechenpool-testworker.mjs";

const TESTFADEN = new URL("./hilfen/rechenpool-testworker.mjs", import.meta.url);
const ARTEN = {
  test: ["verhalten", "ms", "wert", "mb", "kb", "gewichte"],
};
const YM = "2026-12";
const HEUTE = "2026-11-30";
const besitz = (mandantId = "m1", wer = "p:1", raum = "r-w36") => ({ raum, mandantId, wer });

/** @type {ReturnType<typeof rechenpoolErzeugen>[]} */
let pools = [];
let jetzt = 2_000_000;

function neuerPool(grenzen = {}, weiter = {}) {
  const p = rechenpoolErzeugen({
    workerDatei: TESTFADEN,
    arten: ARTEN,
    uhr: () => jetzt,
    grenzen: { laufzeitMs: 60_000, ...grenzen },
    umgebung: () => ({}),
    ...weiter,
  });
  pools.push(p);
  return p;
}

afterEach(async () => {
  for (const p of pools) await p.schliessen();
  pools = [];
  jetzt = 2_000_000;
});

const einreihenTest = (pool, b, nr, verhalten = V.echo, extraOpt = {}, extraAuftrag = {}) =>
  pool.einreihen({
    art: "test",
    besitz: b,
    bestand: { abweichungen: { [`p|${YM}-${String((nr % 28) + 1).padStart(2, "0")}`]: `d${nr}` } },
    ym: YM,
    heute: HEUTE,
    optionen: { verhalten, wert: nr, ...extraOpt },
    ...extraAuftrag,
  });

describe("SURGE-W36 · 19.02 RECHENPOOL_FREIGABE-Vertrag & WP-I9-IONOS-Nachweis", () => {
  it("hält RECHENPOOL_FREIGABE ehrlich offen, solange B-4-Restnachweise fehlen, und spiegelt sie in Status und Vorprüfung", () => {
    expect(RECHENPOOL_FREIGABE).toBe("vorläufig, FREIGABE OFFEN");
    const vor = rechenpoolVorpruefung();
    expect(vor.freigabe).toBe(RECHENPOOL_FREIGABE);
    expect(vor.bereit).toBe(false);

    const p = neuerPool();
    expect(p.status().freigabe).toBe(RECHENPOOL_FREIGABE);
  });

  it("dokumentiert die verifizierten WP-I9-/B-4-IONOS-Messwerte (App #132 und #137, 2026-12-26/27) unveränderlich", () => {
    expect(Object.isFrozen(RECHENPOOL_WPI9_IONOS_NACHWEIS)).toBe(true);
    expect(Object.isFrozen(RECHENPOOL_WPI9_IONOS_NACHWEIS.offeneKriterien)).toBe(true);
    expect(Object.isFrozen(RECHENPOOL_WPI9_IONOS_NACHWEIS.paralleleLatenz)).toBe(true);
    expect(Object.isFrozen(RECHENPOOL_WPI9_IONOS_NACHWEIS.grossmandantApp137)).toBe(true);
    expect(RECHENPOOL_WPI9_IONOS_NACHWEIS).toMatchObject({
      datum: "2026-12-26",
      umgebung: "IONOS-VPS App #132",
      personenMax: 400,
      szenario: "viele",
      containerMemory: "2048m",
      workerOldSpaceMb: 192,
      workerYoungSpaceMb: 24,
      planeVorschlagMs: 2999,
      planeVorschlagMaxMs: 3200,
      planVerbessernMs: 303,
      planerEinstiegMs: 3069,
      erfuellungsberichtMs: 226,
      uebernahmeAnwendenMs: 1322,
      nachpruefenMs: 169,
      vorschlagBasisMs: 31,
      verbesserungNachrechnenMs: 18,
      rssSpitzeMb: 216.7,
    });
    expect(RECHENPOOL_WPI9_IONOS_NACHWEIS.paralleleLatenz).toEqual({
      faden0P95Ms: 0.37,
      faden0RssMb: 82.9,
      faden1P95Ms: 0.68,
      faden1RssMb: 161.6,
      faden2P95Ms: 6.56,
      faden2RssMb: 216.7,
    });
    expect(RECHENPOOL_WPI9_IONOS_NACHWEIS.grossmandantApp137).toMatchObject({
      datum: "2026-12-27",
      umgebung: "IONOS-VPS App #137",
      groessen: [400, 1000],
      szenarien: ["typisch", "viele"],
      layouts: ["mono", "partition"],
      poolFaeden: [1, 2],
      direktBloecke: 24,
      poolMessungen: 33,
      fehlerGesamt: 0,
      ok: true,
      maxPoolLoopDelayP95Ms: 1.71,
      maxRssGesamtMb: 401.8,
    });
    expect(RECHENPOOL_WPI9_IONOS_NACHWEIS.offeneKriterien).toEqual([
      "BETREIBERFREIGABE_ENDWERTE",
    ]);

    // Sowohl Modul-Vorgaben als auch Betriebs-Standard (2 Fäden, 90s, 192/24 MB) decken den 400-MA-Lauf mit klarem Sicherheitspuffer
    expect(RECHENPOOL_VORGABEN.laufzeitMs).toBeGreaterThan(RECHENPOOL_WPI9_IONOS_NACHWEIS.planerEinstiegMs * 10);
    expect(speicherHoechstMb(RECHENPOOL_VORGABEN)).toBeGreaterThan(RECHENPOOL_WPI9_IONOS_NACHWEIS.rssSpitzeMb);
    const betriebsGrenzen = rechenpoolGrenzen({ worker: 2, laufzeitMs: 90_000, speicherMb: 192, jungMb: 24 });
    expect(betriebsGrenzen.laufzeitMs).toBeGreaterThan(RECHENPOOL_WPI9_IONOS_NACHWEIS.planerEinstiegMs * 25);
    expect(speicherHoechstMb(betriebsGrenzen)).toBe(236);
    expect(speicherHoechstMb(betriebsGrenzen)).toBeGreaterThan(RECHENPOOL_WPI9_IONOS_NACHWEIS.rssSpitzeMb);
  });

  it("bewertet die Freigabereife in rechenpoolFreigabeBericht strikt fail-closed gegen B-4-Kriterien und WP-I9-Messwerte", () => {
    const offen = rechenpoolFreigabeBericht();
    expect(Object.isFrozen(offen)).toBe(true);
    expect(Object.isFrozen(offen.restNachweise)).toBe(true);
    expect(offen.freigabe).toBe(RECHENPOOL_FREIGABE);
    expect(offen.freigabeOffen).toBe(true);
    expect(offen.bereitFuerFreigabe).toBe(false);
    expect(offen.nachweis).toBe(RECHENPOOL_WPI9_IONOS_NACHWEIS);
    expect(offen.restNachweise).toEqual([
      "SZENARIO_VIELE_UND_FADENLIMIT_2048M",
      "PARALLELE_ANFRAGELATENZ_0_1_2_FAEDEN",
      "BETREIBERFREIGABE_ENDWERTE",
    ]);

    // Keine Truthy-Koerzierung: Strings, Zahlen oder Objekte öffnen kein Nachweiskriterium
    const koerz = rechenpoolFreigabeBericht(
      { worker: 2, laufzeitMs: 90_000, speicherMb: 192, jungMb: 24 },
      /** @type {any} */ ({
        szenarioVieleFaden2048m: "true",
        paralleleAnfragelatenz: 1,
        betreiberFreigabe: {},
      }),
    );
    expect(koerz.bereitFuerFreigabe).toBe(false);
    expect(koerz.restNachweise).toEqual([
      "SZENARIO_VIELE_UND_FADENLIMIT_2048M",
      "PARALLELE_ANFRAGELATENZ_0_1_2_FAEDEN",
      "BETREIBERFREIGABE_ENDWERTE",
    ]);

    // Grenzen innerhalb RECHENPOOL_BEREICH, aber unterhalb des gemessenen 400-MA-IONOS-Bedarfs App #132 (3069 ms / 161.6 MB 1-Faden-RSS / 216.7 MB 2-Faden-Gesamt-RSS)
    const zuKnapp = rechenpoolFreigabeBericht(
      { worker: 1, laufzeitMs: 1000, speicherMb: 64, jungMb: 8 },
      {
        szenarioVieleFaden2048m: true,
        paralleleAnfragelatenz: true,
        betreiberFreigabe: true,
      },
    );
    expect(zuKnapp.bereitFuerFreigabe).toBe(false);
    expect(zuKnapp.restNachweise).toContain("LAUFZEIT_UNTER_WPI9_MESSWERT");
    expect(zuKnapp.restNachweise).toContain("FADEN_HEAP_UNTER_WPI9_RSS");

    // R4: artgleicher Vergleich — 2 Fäden mit 136/16 MB (je 168 MB > 161.6 MB 1-Faden-RSS, aber gesamt 336 MB <= 401.8 MB App-#137-Gesamt-RSS)
    const zuKnappApp137 = rechenpoolFreigabeBericht(
      { worker: 2, laufzeitMs: 90_000, speicherMb: 136, jungMb: 16 },
      {
        szenarioVieleFaden2048m: true,
        paralleleAnfragelatenz: true,
        betreiberFreigabe: true,
      },
    );
    expect(zuKnappApp137.bereitFuerFreigabe).toBe(false);
    expect(zuKnappApp137.restNachweise).not.toContain("FADEN_HEAP_UNTER_WPI9_RSS");
    expect(zuKnappApp137.restNachweise).toContain("GESAMT_HEAP_UNTER_APP137_RSS");
    expect(zuKnappApp137.speicherVergleich).toMatchObject({
      fadenHeapHoechstMb: 168,
      faden1RssMb: 161.6,
      gesamtFadenHeapMb: 336,
      app137GesamtRssMb: 401.8,
      modulVorgabenBudgetMb: 2322,
      modulVorgabenUeberContainerMb: 274,
    });

    // Bereichsverstoß + Speicherbudget-Überschreitung propagieren ebenfalls fail-closed
    const ueberBudget = rechenpoolFreigabeBericht(
      { worker: 4, speicherMb: 512, jungMb: 64, fremdSchluessel: 1 },
      {
        szenarioVieleFaden2048m: true,
        paralleleAnfragelatenz: true,
        betreiberFreigabe: true,
      },
    );
    expect(ueberBudget.bereitFuerFreigabe).toBe(false);
    expect(ueberBudget.restNachweise).toContain("GRENZEN_UNGUELTIG");
    expect(ueberBudget.restNachweise).toContain("SPEICHER_LIMIT_RISIKO");

    // Vollständiger Nachweis mit produktionsgleichen Pool-Grenzen (2 × 236 MB = 472 MB <= 638 MB, > 401.8 MB App-#137-Gesamt-RSS, 90 s > 3069 ms)
    const komplett = rechenpoolFreigabeBericht(
      { worker: 2, laufzeitMs: 90_000, speicherMb: 192, jungMb: 24, warteschlange: 8 },
      {
        szenarioVieleFaden2048m: true,
        paralleleAnfragelatenz: true,
        betreiberFreigabe: true,
      },
    );
    expect(komplett.bereitFuerFreigabe).toBe(true);
    expect(komplett.restNachweise).toEqual([]);
    expect(komplett.vorpruefung.bereit).toBe(true);
    expect(komplett.vorpruefung.gesamtFadenHeapMb).toBe(472);
    // R7: geerbtes jeRaum=10 wird auf warteschlange=8 gekappt; R5: 3 × 95 s = 285 s > 240 s als Hinweis dokumentiert
    expect(komplett.vorpruefung.grenzen.jeRaum).toBe(8);
    expect(komplett.vorpruefung.gekappt).toEqual(["jeRaum"]);
    expect(komplett.vorpruefung.maxWarteMs).toBe(285_000);
    expect(komplett.vorpruefung.hinweise).toEqual(["WARTEZEIT_UEBER_CLIENT_FRIST"]);
    expect(komplett.speicherVergleich).toMatchObject({
      faden1PufferMb: 74.4,
      gesamtApp137PufferMb: 70.2,
    });
    expect(RECHENPOOL_MODUL_VORGABEN_BUDGET_MB).toBe(2322);
    expect(CLIENT_FRIST_OHNE_FORTSCHRITT_MS).toBe(240_000);
    expect(maxWartezeitMs({ worker: 2, warteschlange: 8, laufzeitMs: 90_000, terminateMs: 5_000 })).toBe(285_000);
    expect(komplett.freigabe).toBe(RECHENPOOL_FREIGABE);
  });
});

describe("SURGE-W36 · 19.02 Grenzwerte, Kappungen, Größenschätzung & Umgebungshygiene", () => {
  it("akzeptiert exakte Bereichsränder und fällt außerhalb oder bei Nicht-Ganzzahlen auf RECHENPOOL_VORGABEN zurück", () => {
    /** @type {Record<string, number>} */
    const minRoh = {};
    /** @type {Record<string, number>} */
    const maxRoh = {};
    /** @type {Record<string, any>} */
    const unterMin = {};
    /** @type {Record<string, any>} */
    const ueberMax = {};
    for (const [k, [min, max]] of Object.entries(RECHENPOOL_BEREICH)) {
      minRoh[k] = min;
      maxRoh[k] = max;
      unterMin[k] = min - 1;
      ueberMax[k] = max + 1;
    }

    const gMin = rechenpoolGrenzen(minRoh);
    expect(Object.isFrozen(gMin)).toBe(true);
    for (const [k, [min]] of Object.entries(RECHENPOOL_BEREICH)) {
      if (k === "wiederverwendenMs") expect(gMin[k]).toBe(Math.min(min, gMin.haltenMs));
      else if (k === "ergebnisMb") expect(gMin[k]).toBe(Math.min(min, gMin.gehaltenMb));
      else expect(gMin[k], k).toBe(min);
    }

    const gMax = rechenpoolGrenzen(maxRoh);
    for (const [k, [, max]] of Object.entries(RECHENPOOL_BEREICH)) {
      if (k === "wiederverwendenMs") expect(gMax[k]).toBe(Math.min(max, gMax.haltenMs));
      else if (k === "ergebnisMb") expect(gMax[k]).toBe(Math.min(max, gMax.gehaltenMb));
      else expect(gMax[k], k).toBe(max);
    }

    expect(rechenpoolGrenzen(unterMin)).toEqual(RECHENPOOL_VORGABEN);
    expect(rechenpoolGrenzen(ueberMax)).toEqual(RECHENPOOL_VORGABEN);
    expect(rechenpoolGrenzen(/** @type {any} */ (null))).toEqual(RECHENPOOL_VORGABEN);
    expect(rechenpoolGrenzen(/** @type {any} */ ([]))).toEqual(RECHENPOOL_VORGABEN);
    expect(rechenpoolGrenzen({ worker: NaN, laufzeitMs: Infinity, speicherMb: 128.5, jungMb: "32" })).toEqual(RECHENPOOL_VORGABEN);

    const gekappt = rechenpoolVorpruefung(
      { wiederverwendenMs: 10_000, haltenMs: 2_000, ergebnisMb: 64, gehaltenMb: 16 },
      { messungVorhanden: true, betreiberFreigabe: true },
    );
    expect(gekappt.grenzen.wiederverwendenMs).toBe(2_000);
    expect(gekappt.grenzen.ergebnisMb).toBe(16);
    expect(gekappt.gekappt).toEqual(["wiederverwendenMs", "ergebnisMb"]);
  });

  it("validiert planwirkungForm, ergebnisGroesse und umgebungFuerFaden ohne Geheimnisleck oder G3-Drift", () => {
    expect(planwirkungForm(undefined)).toBe(PLANWIRKUNG_AUS);
    expect(planwirkungForm({ an: true, raum: "r1", betrieb: "b1", stichtag: "2026-12-01" })).toEqual({
      an: true,
      raum: "r1",
      betrieb: "b1",
      stichtag: "2026-12-01",
    });
    for (const kaputt of [null, [], { an: 1 }, { an: true, raum: "" }, { an: true, stichtag: "2026-12-1" }, { an: false, betrieb: "x".repeat(201) }]) {
      expect(planwirkungForm(kaputt)).toBeNull();
    }

    // Dünn besetztes Riesen-Array bricht vor Durchlauf mit Infinity ab (O(1) Schutz)
    const duenn = [];
    duenn[1_000_000] = 1;
    expect(ergebnisGroesse(duenn, 1024)).toBe(Infinity);
    expect(ergebnisGroesse(new Map([["a", "x".repeat(1000)]]), 512)).toBe(Infinity);
    expect(ergebnisGroesse({ ok: true, zahl: 42n, puffer: new Uint8Array(16) }, 4096)).toBeLessThan(4096);

    const gefiltert = umgebungFuerFaden({
      CENTRIC_KETTE_AUS: "1",
      CENTRIC_DATENSCHUTZLAUF: "an",
      CENTRIC_PFEFFER: "geheim",
      CENTRIC_BETREIBER_CODE: "geheim2",
      NODE_OPTIONS: "--max-old-space-size=4096",
    });
    expect(gefiltert).toEqual({
      CENTRIC_KETTE_AUS: "1",
      CENTRIC_DATENSCHUTZLAUF: "an",
    });

    const quelle = readFileSync(new URL("../server/lib/planer-rechenpool.mjs", import.meta.url), "utf8");
    expect([...new Set(quelle.match(/\bCENTRIC_[A-Z0-9_]*[A-Z0-9]\b/g))].sort()).toEqual([...UMGEBUNG_ERLAUBT].sort());
  });
});

describe("SURGE-W36 · 19.02 Laufzeit-Fail-Closed-Verhalten des Rechenpools", () => {
  it("weist ungültige Eingaben, Gewichtsgrenzen und Planwirkungen ohne Fadenstart ab", () => {
    const p = neuerPool();
    const basis = { art: "test", besitz: besitz(), bestand: {}, ym: YM, heute: HEUTE };

    expect(p.einreihen({ ...basis, optionen: { gewichte: { besetzung: 0 } } })).toEqual({
      ok: false,
      code: C.ungueltig,
      grund: "optionen",
    });
    expect(p.einreihen({ ...basis, optionen: { gewichte: { besetzung: 101 } } })).toEqual({
      ok: false,
      code: C.ungueltig,
      grund: "optionen",
    });
    expect(p.einreihen({ ...basis, optionen: { gewichte: { fremd: 10 } } })).toEqual({
      ok: false,
      code: C.ungueltig,
      grund: "optionen",
    });
    expect(p.einreihen({ ...basis, wirkung: { an: "ja" } })).toEqual({
      ok: false,
      code: C.ungueltig,
      grund: "wirkung",
    });

    // Gültige Randgewichte (besetzung >= 1, andere >= 0..100) werden akzeptiert
    const ok = p.einreihen({
      ...basis,
      optionen: { verhalten: V.echo, gewichte: { besetzung: 1, sollTreue: 0, wunsch: 100 } },
    });
    expect(ok.ok).toBe(true);
  });

  it("erzwingt Kapazitäts- und Warteschlangen-Speichergrenzen sowie strikte Besitz-/Mandantentrennung", async () => {
    const p = neuerPool({
      worker: 1,
      warteschlange: 4,
      jeRaum: 3,
      jeMandant: 2,
      jeBesitzer: 1,
      warteschlangeMb: 1,
      wiederverwendenMs: 60_000,
    });

    const b1 = besitz("m1", "p:1", "r1");
    const b2 = besitz("m1", "p:2", "r1");
    const b3 = besitz("m1", "p:3", "r1");
    const bMandant2 = besitz("m2", "p:1", "r1");
    const bMandant3 = besitz("m3", "p:1", "r1");
    const bRaum2 = besitz("m1", "p:1", "r2");
    const bRaum3 = besitz("m1", "p:1", "r3");

    const r1 = einreihenTest(p, b1, 1, V.warten, { ms: 60 });
    expect(r1.ok).toBe(true);

    // Grenze je Besitzer (1)
    expect(einreihenTest(p, b1, 2, V.echo)).toEqual({ ok: false, code: C.ausgelastet, grund: "besitzer" });

    // Zweiter Besitzer im selben Mandanten belegt Platz 2 des Mandanten
    const r2 = einreihenTest(p, b2, 3, V.warten, { ms: 10 });
    expect(r2.ok).toBe(true);
    expect(einreihenTest(p, b3, 4, V.echo)).toEqual({ ok: false, code: C.ausgelastet, grund: "mandant" });

    // Zweiter Mandant im selben Raum belegt Platz 3 des Raums
    const r3 = einreihenTest(p, bMandant2, 5, V.warten, { ms: 10 });
    expect(r3.ok).toBe(true);
    expect(einreihenTest(p, bMandant3, 6, V.echo)).toEqual({ ok: false, code: C.ausgelastet, grund: "raum" });

    // Anderer Raum belegt Gesamtplatz 4
    const r4 = einreihenTest(p, bRaum2, 7, V.warten, { ms: 10 });
    expect(r4.ok).toBe(true);
    expect(einreihenTest(p, bRaum3, 8, V.echo)).toEqual({ ok: false, code: C.ausgelastet, grund: "gesamt" });

    // Kein Existenzorakel über Besitz-, Mandanten- oder Raumgrenzen
    expect(p.auftrag(/** @type {any} */ (r1).auftragId, b2)).toBeNull();
    expect(await p.warten(/** @type {any} */ (r1).auftragId, bMandant2)).toBeNull();
    expect(p.abbrechen(/** @type {any} */ (r1).auftragId, bRaum2)).toEqual({ ok: false, code: C.unbekannt });

    await Promise.all([
      p.warten(/** @type {any} */ (r1).auftragId, b1),
      p.warten(/** @type {any} */ (r2).auftragId, b2),
      p.warten(/** @type {any} */ (r3).auftragId, bMandant2),
      p.warten(/** @type {any} */ (r4).auftragId, bRaum2),
    ]);

    // Warteschlangen-Bytegrenze (1 MB): Bestand > 1 MB wird fail-closed mit Grund "speicher" abgewiesen
    const halte = einreihenTest(p, b1, 10, V.warten, { ms: 60 });
    expect(halte.ok).toBe(true);
    const zuSchwer = p.einreihen({
      art: "test",
      besitz: bRaum3,
      bestand: { abweichungen: { gross: "x".repeat(600_000) } },
      ym: YM,
      heute: HEUTE,
      optionen: { verhalten: V.echo },
    });
    expect(zuSchwer).toEqual({ ok: false, code: C.ausgelastet, grund: "speicher" });
    expect(p.status().zaehler.abgelehntSpeicher).toBe(1);
    await p.warten(/** @type {any} */ (halte).auftragId, b1);
  });

  it("liefert bei übergroßem Ergebnis, Worker-Ausfall oder Schließen nie Teilergebnisse und erholt sich nach Ausfall", async () => {
    const p = neuerPool({ ergebnisMb: 1 });
    const b = besitz("m1", "p:1", "r-fc");

    // 1) Ergebnis überschreitet ergebnisMb (1 MB; Zeichen × 2 => 700 KB String > 1 MB)
    const gross = einreihenTest(p, b, 1, V.gross, { kb: 700 });
    const eGross = await p.warten(/** @type {any} */ (gross).auftragId, b);
    expect(eGross).toMatchObject({ zustand: "fehler", code: C.zuGross, ergebnis: null });

    // 2) Protokollverletzung / Fremd-ID im Faden => planer-worker-ausfall, Faden wird ersetzt
    const fremdId = einreihenTest(p, b, 2, V.falscheId);
    const eFremd = await p.warten(/** @type {any} */ (fremdId).auftragId, b);
    expect(eFremd).toMatchObject({ zustand: "fehler", code: C.ausfall, ergebnis: null });

    // 3) Pool bleibt nach Faden-Ausfall voll funktionsfähig
    const gesund = einreihenTest(p, b, 3, V.echo);
    const eGesund = await p.warten(/** @type {any} */ (gesund).auftragId, b);
    expect(eGesund).toMatchObject({ zustand: "fertig", code: null });
    expect(eGesund.ergebnis.wert).toBe(3);

    // 4) schliessen() beendet laufende/wartende Aufträge mit planer-geschlossen und sperrt Neueinreihung
    const laufend = einreihenTest(p, b, 4, V.warten, { ms: 5_000 });
    const wartenVersprechen = p.warten(/** @type {any} */ (laufend).auftragId, b);
    await p.schliessen();
    const eGeschlossen = await wartenVersprechen;
    expect(eGeschlossen).toMatchObject({ zustand: "fehler", code: C.geschlossen, ergebnis: null });
    expect(einreihenTest(p, b, 5, V.echo)).toEqual({ ok: false, code: C.geschlossen });
  });
});
