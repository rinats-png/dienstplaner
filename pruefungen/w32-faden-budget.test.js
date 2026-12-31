/* ==========================================================================
   W32 — Gemeinsames Faden-Speicherbudget (734 MiB im 2048-MiB-Container)

   Prüft die Koordination zwischen Planer-Rechenfäden (`planer-rechenpool.mjs`)
   und dem Schichtprüfungs-Faden (`import/schichtpruefung-faden.mjs`) über
   `server/lib/faden-budget.mjs`:
   - 2 × 284 = 568 MiB Planer-Fäden blockieren `pruef` (208 MiB → 776 > 734)
     mit `ZU_VIEL_GLEICHZEITIG` und räumen untätige Planer-Fäden über
     `idleFadenRaeumen()`, sodass der nächste Versuch läuft;
   - ein aktiver `pruef`-Platz (208 MiB) lässt Planer-Faden #1 (492 ≤ 734)
     laufen und hält Planer-Faden #2 in `wartend`, bis `release()` über
     `onFrei` automatisch `verteilen()` anstößt;
   - `1 + 1` (284 + 208 = 492 ≤ 734) läuft real gleichzeitig;
   - idempotente Freigabe, Einzel-Faden-Sonderfall (`gesamtMb === 0`),
     keine Importe in `faden-budget.mjs`, saubere Abmeldung mehrerer Pools.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  FADEN_BUDGET_LIMIT_MB,
  FADEN_GRUNDLAST_MB,
  fadenBudgetStatus,
  fadenSlotNehmen,
  fadenBudgetRegistrieren,
  idleFadenRaeumen,
} from "../server/lib/faden-budget.mjs";
import { rechenpoolErzeugen, speicherHoechstMb } from "../server/lib/planer-rechenpool.mjs";
import { schichtPruefungImFaden, _pruefhaken, _laufend } from "../server/lib/import/schichtpruefung-faden.mjs";
import { VERHALTEN as V } from "./hilfen/rechenpool-testworker.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TESTFADEN = new URL("./hilfen/rechenpool-testworker.mjs", import.meta.url);
const PRUEF_HILFE = (name) => new URL(`./hilfen/${name}`, import.meta.url);
const ARTEN = { test: ["verhalten", "ms", "wert"] };
const YM = "2026-12", HEUTE = "2026-11-30";
const besitz = (mandantId, wer = "p:1", raum = "r-budget") => ({ raum, mandantId, wer });
const auftrag = (pool, b, wert, verhalten = V.echo, mehr = {}) =>
  pool.einreihen({ art: "test", besitz: b, bestand: { abweichungen: { [`x|${YM}-0${(wert % 9) + 1}`]: `w${wert}` } }, ym: YM, heute: HEUTE, optionen: { verhalten, wert, ...mehr } });

/** @type {any[]} */
let pools = [];
/** @type {(() => void)[]} */
let releases = [];
/** @type {(() => void)[]} */
let unregisters = [];

function neuerPool(grenzen = {}) {
  const p = rechenpoolErzeugen({ workerDatei: TESTFADEN, arten: ARTEN, grenzen: { laufzeitMs: 30000, ...grenzen }, umgebung: () => ({}) });
  pools.push(p);
  return p;
}

afterEach(async () => {
  _pruefhaken.datei = null;
  _pruefhaken.grenzen = null;
  for (const r of releases.splice(0)) r();
  for (const u of unregisters.splice(0)) u();
  for (const p of pools.splice(0)) await p.schliessen();
  await expect.poll(() => _laufend(), { timeout: 10000 }).toBe(0);
  await expect.poll(() => fadenBudgetStatus().belegtMb, { timeout: 10000 }).toBe(0);
});

describe("faden-budget.mjs Grundlagen", () => {
  it("hat keine Importe und nutzt die 734-MiB-Grenze (48 MiB Grundlast)", () => {
    const src = readFileSync(path.join(WURZEL, "server/lib/faden-budget.mjs"), "utf8");
    expect(src).not.toMatch(/\bimport\s+[\s\S]*?\bfrom\s+["']|require\s*\(|\bimport\s*\(/);
    expect(FADEN_BUDGET_LIMIT_MB).toBe(734);
    expect(FADEN_GRUNDLAST_MB).toBe(48);
    expect(fadenBudgetStatus()).toEqual({ limitMb: 734, belegtMb: 0, arten: {} });
  });

  it("weist ungültige Reservierungen ab und gibt Slots idempotent frei", () => {
    expect(fadenSlotNehmen("", 100)).toBeNull();
    expect(fadenSlotNehmen("planer", 0)).toBeNull();
    expect(fadenSlotNehmen("planer", -10)).toBeNull();
    expect(fadenSlotNehmen("planer", NaN)).toBeNull();
    expect(fadenSlotNehmen("planer", 100, { limitMb: 0 })).toBeNull();

    let freiAufrufe = 0;
    const unreg = fadenBudgetRegistrieren({
      onFrei: () => { freiAufrufe += 1; },
      evictIdle: () => { throw new Error("Darf andere Listener nicht blockieren"); },
    });
    unregisters.push(unreg);

    let zweiterEvict = 0;
    unregisters.push(fadenBudgetRegistrieren({ evictIdle: () => { zweiterEvict += 1; } }));

    const r1 = fadenSlotNehmen("planer", 284);
    const r2 = fadenSlotNehmen("planer", 284);
    expect(r1).toBeTypeOf("function");
    expect(r2).toBeTypeOf("function");
    releases.push(r1, r2);
    expect(fadenBudgetStatus()).toEqual({ limitMb: 734, belegtMb: 568, arten: { planer: 568 } });
    expect(fadenSlotNehmen("pruef", 208)).toBeNull();

    idleFadenRaeumen();
    expect(zweiterEvict).toBe(1);

    r1();
    r1(); // idempotent: weder Unterlauf noch zweite Benachrichtigung
    expect(fadenBudgetStatus()).toEqual({ limitMb: 734, belegtMb: 284, arten: { planer: 284 } });
    expect(freiAufrufe).toBe(1);

    const p1 = fadenSlotNehmen("pruef", 208);
    const p2 = fadenSlotNehmen("pruef", 208); // CI #690: direkter Folgelauf neben 1 Planer (700 <= 734)
    expect(p1).toBeTypeOf("function");
    expect(p2).toBeTypeOf("function");
    releases.push(p1, p2);
    expect(fadenBudgetStatus().belegtMb).toBe(700);
    p1(); p2(); r2();
    expect(fadenBudgetStatus()).toEqual({ limitMb: 734, belegtMb: 0, arten: {} });
  });

  it("lässt einen einzelnen übergroßen Faden bei leerem Budget zu, blockiert aber jede Überlappung", () => {
    const gross = fadenSlotNehmen("planer", 2200);
    expect(gross).toBeTypeOf("function");
    releases.push(gross);
    expect(fadenSlotNehmen("pruef", 208)).toBeNull();
    expect(fadenSlotNehmen("planer", 284)).toBeNull();
    gross();
    expect(fadenBudgetStatus().belegtMb).toBe(0);
  });
});

describe("Koordination zwischen planer-rechenpool und schichtpruefung-faden", { timeout: 60000 }, () => {
  it("2 × 284 MiB Planer-Fäden blockieren pruef (ZU_VIEL_GLEICHZEITIG) und räumen untätige Fäden auf Bedarf", async () => {
    const pool = neuerPool({ worker: 2, speicherMb: 192, jungMb: 24 });
    expect(speicherHoechstMb(pool.grenzen) + FADEN_GRUNDLAST_MB).toBe(284);
    const a1 = auftrag(pool, besitz("m1"), 1, V.echo);
    const a2 = auftrag(pool, besitz("m2"), 2, V.echo);
    expect(a1.ok && a2.ok).toBe(true);
    const [e1, e2] = await Promise.all([pool.warten(a1.auftragId, besitz("m1")), pool.warten(a2.auftragId, besitz("m2"))]);
    expect([e1.zustand, e2.zustand]).toEqual(["fertig", "fertig"]);
    /* Beide Planer-Fäden sind jetzt untätig, halten aber 2 × 284 = 568 MiB. */
    expect(pool.status().faeden).toEqual({ gesamt: 2, belegt: 0 });
    expect(fadenBudgetStatus().belegtMb).toBe(568);

    _pruefhaken.datei = PRUEF_HILFE("schichtpruefung-faden-unwirksam.mjs");
    const blockiert = await schichtPruefungImFaden({});
    expect(blockiert).toEqual({ ok: false, code: "ZU_VIEL_GLEICHZEITIG" });
    /* idleFadenRaeumen() wurde ausgelöst: die untätigen Planer-Fäden werden beendet. */
    await expect.poll(() => pool.status().faeden.gesamt, { timeout: 10000 }).toBe(0);
    await expect.poll(() => fadenBudgetStatus().belegtMb, { timeout: 10000 }).toBe(0);

    const wiederholung = await schichtPruefungImFaden({});
    expect(wiederholung).toEqual({ ok: false, code: "PRUEFUNG_SPEICHER_UNWIRKSAM" });
  });

  it("pruef (208 MiB) lässt Planer-Faden #1 laufen, hält #2 in wartend und startet #2 erst nach release()", async () => {
    const pruefFrei = fadenSlotNehmen("pruef", 208);
    expect(pruefFrei).toBeTypeOf("function");
    releases.push(pruefFrei);

    const pool = neuerPool({ worker: 2, speicherMb: 192, jungMb: 24 });
    const a1 = auftrag(pool, besitz("m1"), 1, V.warten, { ms: 400 });
    const a2 = auftrag(pool, besitz("m2"), 2, V.warten, { ms: 400 });
    expect(a1.ok && a2.ok).toBe(true);

    /* Faden #1 (284) passt neben pruef (208) => 492 <= 734; Faden #2 würde 776 > 734 benötigen und wartet. */
    expect(pool.status()).toMatchObject({ laufend: 1, warteschlange: 1, faeden: { gesamt: 1, belegt: 1 } });
    expect(fadenBudgetStatus()).toEqual({ limitMb: 734, belegtMb: 492, arten: { pruef: 208, planer: 284 } });

    /* Sobald pruef sein Budget freigibt, stößt onFrei sofort verteilen() an und startet Faden #2 für a2. */
    pruefFrei();
    expect(pool.status()).toMatchObject({ laufend: 2, warteschlange: 0, faeden: { gesamt: 2, belegt: 2 } });
    expect(fadenBudgetStatus()).toEqual({ limitMb: 734, belegtMb: 568, arten: { planer: 568 } });

    const [e1, e2] = await Promise.all([pool.warten(a1.auftragId, besitz("m1")), pool.warten(a2.auftragId, besitz("m2"))]);
    expect([e1.zustand, e2.zustand]).toEqual(["fertig", "fertig"]);
  });

  it("1 + 1 (284 + 208 = 492 MiB ≤ 734 MiB) erlaubt Planer-Faden und Schichtprüfung gleichzeitig", async () => {
    const pool = neuerPool({ worker: 1, speicherMb: 192, jungMb: 24 });
    const a1 = auftrag(pool, besitz("m1"), 1, V.warten, { ms: 200 });
    expect(a1.ok).toBe(true);
    expect(fadenBudgetStatus()).toEqual({ limitMb: 734, belegtMb: 284, arten: { planer: 284 } });

    _pruefhaken.datei = PRUEF_HILFE("schichtpruefung-faden-unwirksam.mjs");
    const r = await schichtPruefungImFaden({});
    expect(r).toEqual({ ok: false, code: "PRUEFUNG_SPEICHER_UNWIRKSAM" });

    const e1 = await pool.warten(a1.auftragId, besitz("m1"));
    expect(e1.zustand).toBe("fertig");
  });

  it("schichtPruefungImFaden hält das Speicherbudget bis nach terminate() (Zeitlimit)", async () => {
    _pruefhaken.datei = PRUEF_HILFE("schichtpruefung-faden-haengt.mjs");
    _pruefhaken.grenzen = { laufzeitMs: 200 };
    const r = await schichtPruefungImFaden({});
    expect(r).toEqual({ ok: false, code: "PRUEFUNG_ZEITLIMIT" });
    expect(fadenBudgetStatus()).toEqual({ limitMb: 734, belegtMb: 208, arten: { pruef: 208 } });
    await expect.poll(() => _laufend(), { timeout: 10000 }).toBe(0);
    await expect.poll(() => fadenBudgetStatus().belegtMb, { timeout: 10000 }).toBe(0);
  });

  it("Multi-Pool: schliessen() meldet onFrei und evictIdle sauber ab und gibt Slots frei", async () => {
    const p1 = neuerPool({ worker: 1, speicherMb: 192, jungMb: 24 });
    const p2 = neuerPool({ worker: 1, speicherMb: 192, jungMb: 24 });
    const a1 = auftrag(p1, besitz("m1"), 1, V.echo);
    const a2 = auftrag(p2, besitz("m2"), 2, V.echo);
    expect((await p1.warten(a1.auftragId, besitz("m1"))).zustand).toBe("fertig");
    expect((await p2.warten(a2.auftragId, besitz("m2"))).zustand).toBe("fertig");
    expect(fadenBudgetStatus().belegtMb).toBe(568);

    await p1.schliessen();
    expect(fadenBudgetStatus().belegtMb).toBe(284);
    /* Nach dem Schließen von p1 darf idleFadenRaeumen() nur noch p2 beenden. */
    idleFadenRaeumen();
    await expect.poll(() => p2.status().faeden.gesamt, { timeout: 10000 }).toBe(0);
    await expect.poll(() => fadenBudgetStatus().belegtMb, { timeout: 10000 }).toBe(0);

    await p2.schliessen();
    pools = [];
    /* Ein dritter Pool funktioniert unverändert ohne Reste aus p1/p2. */
    const p3 = neuerPool({ worker: 2, speicherMb: 192, jungMb: 24 });
    const a3 = auftrag(p3, besitz("m3"), 3, V.echo);
    expect((await p3.warten(a3.auftragId, besitz("m3"))).zustand).toBe("fertig");
    expect(fadenBudgetStatus().belegtMb).toBe(284);
  });
});
