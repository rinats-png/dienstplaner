/* ==========================================================================
   PLANER-RECHENPOOL (B-4 Schritt 1) — echter Planerlauf im Faden und
   Sicherheitsgrenzen des Fadens.

   1. Ein kleiner synthetischer Betrieb (12 Personen) rechnet im echten Faden
      (server/lib/planer-rechenworker.mjs) genau dasselbe wie der direkte
      Aufruf im Hauptfaden (deterministisch, gleiche Eingabe ⇒ gleiches
      Ergebnis), Planvorschlag samt Erfüllungsbericht und Verbessern.
   2. Der Fortschrittsmelder des Planers ist nur Anzeige: mit, ohne und mit
      werfendem Melder dasselbe Ergebnis.
   3. Statisch: die ganze Importkette des Fadens enthält kein Datei-, Netz-
      oder Prozessmodul (nur node:worker_threads und node:v8 im Faden selbst,
      die Engine-Kette kein node:-Modul); der Pool startet den Faden mit leerer
      Umgebung und Grenzen; die Schalterliste deckt alle Umgebungszugriffe der
      Kette (Drift).
   ========================================================================== */
import { describe, it, expect, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rechenpoolErzeugen, UMGEBUNG_ERLAUBT, RECHENWORKER_DATEI } from "../server/lib/planer-rechenpool.mjs";
import { rechnen, tiefEinfrieren } from "../server/lib/planer-rechenworker.mjs";
import { planerEinstieg, planeVorschlag } from "../server/lib/engine/planer.mjs";
import { planVerbessern } from "../server/lib/engine/planer-verbessern.mjs";
import { erfuellungsbericht } from "../server/lib/engine/erfuellungsbericht.mjs";
import { vorschlagBasis } from "../server/lib/engine/planer-uebernahme.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { kleinerBetrieb, YM, HEUTE } from "./hilfen/rechenpool-betrieb.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const besitz = { raum: "r-test", mandantId: "m1", wer: "p:1" };
/* Speichergrenze großzügig: lokale Läufe setzen NODE_OPTIONS --max-old-space-size=1536 (prozessweit), das hebt die Grenze des Fadens auf;
   der Faden verweigert dann unter 1536 MB (fail closed, geprüft in intelligence-rechenpool.test.js). */
const pool = rechenpoolErzeugen({ grenzen: { laufzeitMs: 170000, speicherMb: 2048, jungMb: 64 } });
afterAll(async () => { await pool.schliessen(); });

describe("echter Planerlauf im Faden = direkter Aufruf", () => {
  it("Planvorschlag (12 Personen) samt Erfüllungsbericht: identisch, Grundlage gleich vorschlagBasis", { timeout: 180000 }, async () => {
    const m = kleinerBetrieb(12);
    const r = pool.einreihen({ art: "vorschlag", besitz, bestand: m, ym: YM, heute: HEUTE, optionen: { freigabe: true } });
    expect(r).toMatchObject({ ok: true, wiederverwendet: null });
    expect(r.basis).toBe(vorschlagBasis(m, YM));
    const e = await pool.warten(r.auftragId, besitz);
    expect(e.zustand).toBe("fertig");
    const direkt = mitTagesdatum(HEUTE, () => planerEinstieg(m, YM, { freigabe: true, knopf: true, heute: HEUTE }));
    expect(direkt.status).toBe("ok");
    expect(direkt.gesetzt.length).toBeGreaterThan(0);   // der Planer hatte etwas zu tun
    const { abweichungen: direktAbw, ...direktOhneAbw } = structuredClone(direkt);
    expect(direktAbw).toBeTruthy();
    expect("abweichungen" in e.ergebnis.planer).toBe(false);
    expect(e.ergebnis.planer).toEqual(direktOhneAbw);
    expect(e.ergebnis.bericht).toEqual(structuredClone(mitTagesdatum(HEUTE, () => erfuellungsbericht(m, direkt))));
    expect(e.ergebnis.berichtFehler).toBe(false);
    /* Fortschritt kam aus dem Aufwandszähler des Planers (Gesamt = Aufwandsgrenze) oder aus der Berichtsphase. */
    expect(e.fortschritt).not.toBe(null);
    expect(["aufbauen", "pruefen", "verbessern", "ausgleichen", "bericht"]).toContain(e.fortschritt.phase);
    /* Der Bestand im Hauptfaden blieb unberührt; dieselbe Funktion direkt auf eingefrorener Kopie liefert das volle Format (inkl. abweichungen). */
    expect(vorschlagBasis(m, YM)).toBe(r.basis);
    const roh = rechnen({ art: "vorschlag", bestand: tiefEinfrieren(kleinerBetrieb(12)), ym: YM, heute: HEUTE, optionen: { freigabe: true } });
    expect(roh.ok).toBe(true);
    if (roh.ok) {
      expect("abweichungen" in roh.ergebnis.planer).toBe(true);
      const { abweichungen: _rohAbw, ...rohPlanerOhneAbw } = roh.ergebnis.planer;
      void _rohAbw;
      expect({ ...roh.ergebnis, planer: rohPlanerOhneAbw }).toEqual(e.ergebnis);
    }
    /* Zweite Anfrage mit derselben Grundlage: kein zweiter Lauf. */
    expect(pool.einreihen({ art: "vorschlag", besitz, bestand: m, ym: YM, heute: HEUTE, optionen: { freigabe: true } }))
      .toEqual({ ok: true, auftragId: r.auftragId, basis: r.basis, wiederverwendet: "fertig" });
  });
  it("Verbessern: identisch mit dem direkten Aufruf", { timeout: 180000 }, async () => {
    const m = kleinerBetrieb(12);
    const r = pool.einreihen({ art: "verbessern", besitz, bestand: m, ym: YM, heute: HEUTE });
    const e = await pool.warten(r.auftragId, besitz);
    expect(e.zustand).toBe("fertig");
    const direkt = planVerbessern(m, YM, { heute: HEUTE });
    expect(direkt.ok).toBe(true);
    expect(e.ergebnis.verbessern).toEqual(structuredClone(direkt));
  });
  it("ohne Betriebsfreigabe (Hauptschalter aus) und bei Pause: kein Vorschlag, auch nicht im Faden (PLANER_AN ist seit 30.11.2026 an)", { timeout: 180000 }, async () => {
    for (const [aendern, status] of [[(k) => { k.betrieb = { ...k.betrieb, an: false }; }, "aus"], [(k) => { k.pause = { aktiv: true }; }, "pausiert"]]) {
      const m = kleinerBetrieb(12);
      aendern(m.einstellungen.kiSteuerung);
      const r = pool.einreihen({ art: "vorschlag", besitz, bestand: m, ym: YM, heute: HEUTE });
      const e = await pool.warten(r.auftragId, besitz);
      expect(e.zustand, status).toBe("fertig");
      expect(e.ergebnis.planer, status).toMatchObject({ status, gesetzt: [] });
      expect(e.ergebnis.bericht, status).toBe(null);
    }
  });
});

describe("Fortschrittsmelder des Planers: nur Anzeige", () => {
  it("mit, ohne und mit werfendem Melder dasselbe Ergebnis; Meldungen steigend und begrenzt", { timeout: 180000 }, () => {
    const m = kleinerBetrieb(12);
    const opt = { freigabe: true, aufwand: 200000 };
    const ohne = planeVorschlag(m, YM, opt);
    /** @type {any[]} */
    const meldungen = [];
    const mit = planeVorschlag(m, YM, { ...opt, fortschritt: (s) => meldungen.push(s) });
    const wirft = planeVorschlag(m, YM, { ...opt, fortschritt: () => { throw new Error("Anzeige kaputt"); } });
    expect(mit).toEqual(ohne);
    expect(wirft).toEqual(ohne);
    expect(meldungen.length).toBeGreaterThan(0);
    expect(meldungen.length).toBeLessThanOrEqual(110);
    for (let i = 0; i < meldungen.length; i++) {
      expect(meldungen[i].gesamt).toBe(200000);
      expect(meldungen[i].erledigt).toBeLessThanOrEqual(200000);
      if (i) expect(meldungen[i].erledigt).toBeGreaterThanOrEqual(meldungen[i - 1].erledigt);
    }
    expect(meldungen[0].phase).toBe("aufbauen");
  });
});

/* ---------- statische Sicherheitsgrenzen ---------- */
const ohneKommentare = (q) => q.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/([^:\\])\/\/.*$/gm, "$1");
/** Transitive Importkette ab einer Datei: relative Dateien und Fremdmodule (Spezifizierer). */
function kette(start) {
  const dateien = new Set(), fremd = new Set(), offen = [start];
  while (offen.length) {
    const f = offen.pop();
    if (dateien.has(f)) continue;
    dateien.add(f);
    const q = ohneKommentare(readFileSync(f, "utf8"));
    for (const t of q.matchAll(/(?:^|[;\s])(?:import|export)\s[^"';]*?from\s*["']([^"']+)["']|(?:^|[;\s])import\s*["']([^"']+)["']|import\s*\(\s*["']?([^"')]+)/g)) {
      const s = t[1] || t[2] || t[3];
      if (s.startsWith(".")) offen.push(path.resolve(path.dirname(f), s)); else fremd.add(s);
    }
  }
  return { dateien, fremd };
}

describe("Sicherheitsgrenzen des Fadens (statisch)", () => {
  const FADEN = fileURLToPath(RECHENWORKER_DATEI);
  const k = kette(FADEN);
  it("Importkette: nur node:worker_threads und node:v8 (Heap-Grenze, im Faden); kein Datei-, Netz-, Prozessmodul, kein dynamischer Import", () => {
    expect(k.dateien.size).toBeGreaterThan(20);   // die Kette wird wirklich verfolgt
    expect([...k.fremd].sort()).toEqual(["node:v8", "node:worker_threads"]);
    for (const f of k.dateien) {
      const q = ohneKommentare(readFileSync(f, "utf8"));
      if (f !== FADEN) expect(q, f).not.toMatch(/node:worker_threads|node:v8/);
      expect(q, f).not.toMatch(/\brequire\s*\(|\bimport\s*\(|\beval\s*\(|new\s+Function\b|child_process|process\.(binding|dlopen)/);
    }
  });
  it("Umgebungszugriffe der Engine-Kette = UMGEBUNG_ERLAUBT (Drift: neuer Schalter ⇒ hier bewusst aufnehmen); der Faden setzt nur diese", () => {
    expect(ohneKommentare(readFileSync(FADEN, "utf8")).match(/process.env/g)).toHaveLength(3);   // nur in umgebungSetzen
    const gelesen = new Set();
    for (const f of [...k.dateien].filter((x) => x !== FADEN)) for (const t of ohneKommentare(readFileSync(f, "utf8")).matchAll(/process\.env(?:\.([A-Za-z_0-9]+)|\[)/g)) gelesen.add(t[1] || "[dynamisch]");
    expect([...gelesen].sort()).toEqual([...UMGEBUNG_ERLAUBT].sort());
  });
  it("der Faden schreibt nichts: kein Store, keine Ablage, keine Sitzung im Faden selbst", () => {
    const q = ohneKommentare(readFileSync(FADEN, "utf8"));
    expect(q).not.toMatch(/bestandSchreiben|store\.|writeFile|appendFile|fetch\s*\(|globalThis/);
    expect(q).toMatch(/tiefEinfrieren\(n\.bestand\)/);
  });
  it("der Pool startet den Faden mit leerer Umgebung, ohne Startargumente, mit Speichergrenzen", () => {
    const q = ohneKommentare(readFileSync(path.join(WURZEL, "server/lib/planer-rechenpool.mjs"), "utf8"));
    expect(q).toMatch(/new Worker\(datei, \{\s*workerData: \{ marke: RECHENWORKER_MARKE \}, env: \{\}, execArgv: \[\], argv: \[\],\s*resourceLimits: \{ maxOldGenerationSizeMb: G\.speicherMb, maxYoungGenerationSizeMb: G\.jungMb \}/);
    expect(q.match(/new Worker\(/g)).toHaveLength(1);
  });
});
