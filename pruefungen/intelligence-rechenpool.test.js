/* ==========================================================================
   PLANER-RECHENPOOL (B-4 Schritt 1) — Warteschlange, Fairness, Mehrfach-
   berechnung, Laufzeit-, Speichergrenze, Ausfall, Abbruch, Fortschritt,
   Herunterfahren. Mit einem Testfaden (pruefungen/hilfen/rechenpool-
   testworker.mjs) statt echter Planerläufe; der echte Lauf im Faden steht in
   intelligence-rechenpool-planer.test.js. Feste Uhr (uhr-Parameter), keine
   Systemuhr; Zeitgrenzen großzügig, damit nichts wackelt.
   ========================================================================== */
import { describe, it, expect, afterEach, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { rechenpoolErzeugen, rechenpoolGrenzen, rechenpoolVorpruefung, umgebungFuerFaden, speicherHoechstMb, ergebnisGroesse,
  RECHENPOOL_VORGABEN, RECHENPOOL_CODES as C, RECHENPOOL_FREIGABE, RECHENPOOL_FADEN_BUDGET_MAX_MB, RECHENPOOL_MODUL_VORGABEN_BUDGET_MB,
  CLIENT_FRIST_OHNE_FORTSCHRITT_MS, maxWartezeitMs, UMGEBUNG_ERLAUBT } from "../server/lib/planer-rechenpool.mjs";
import { RECHENWORKER_MARKE } from "../server/lib/planer-rechenworker.mjs";
import { VERHALTEN as V, MARKE } from "./hilfen/rechenpool-testworker.mjs";

const TESTFADEN = new URL("./hilfen/rechenpool-testworker.mjs", import.meta.url);
const ARTEN = { test: ["verhalten", "ms", "wert", "mb", "kb"] };
const YM = "2026-12", HEUTE = "2026-11-30";
const besitz = (mandantId = "m1", wer = "p:1", raum = "r-test") => ({ raum, mandantId, wer });
/** Höchstwartezeit eines Tests, bevor er als hängend gilt (großzügig; die Aufgaben selbst dauern Millisekunden). */
const FRIST_MS = 30000;
const schlafen = (ms) => new Promise((r) => setTimeout(r, ms));
const HAENGT = Symbol("haengt");
const mitFrist = (p, ms = FRIST_MS) => Promise.race([p, schlafen(ms).then(() => HAENGT)]);

/** @type {any[]} */
let pools = [];
let jetzt = 1000000;
function neuerPool(grenzen = {}, weiter = {}) {
  const p = rechenpoolErzeugen({ workerDatei: TESTFADEN, arten: ARTEN, uhr: () => jetzt, grenzen: { laufzeitMs: 120000, ...grenzen }, umgebung: () => ({}), ...weiter });
  pools.push(p);
  return p;
}
afterEach(async () => { for (const p of pools) await p.schliessen(); pools = []; jetzt = 1000000; });

/** Einreihen eines Testauftrags; `wert` steckt auch im Bestand (andere Grundlage je Wert). */
const auftrag = (pool, b, wert, verhalten = V.echo, mehr = {}) =>
  pool.einreihen({ art: "test", besitz: b, bestand: { abweichungen: { [`x|${YM}-0${(wert % 9) + 1}`]: `w${wert}` } }, ym: YM, heute: HEUTE, optionen: { verhalten, wert, ...mehr } });

describe("Grenzen: konfigurierbar, vorläufig (FREIGABE OFFEN), sichere Vorgabewerte", () => {
  it("Vorgabewerte und Kennzeichen", () => {
    expect(RECHENPOOL_FREIGABE).toBe("vorläufig, FREIGABE OFFEN");
    expect(rechenpoolGrenzen()).toEqual(RECHENPOOL_VORGABEN);
    expect(RECHENPOOL_VORGABEN.worker).toBe(1);
    expect(RECHENPOOL_VORGABEN.laufzeitMs).toBeGreaterThan(31500);   // gemessen 31,5 s bei 160 Personen (Laptop)
    expect(RECHENPOOL_VORGABEN.speicherMb).toBeGreaterThanOrEqual(300);
  });
  it("ungültige Werte ⇒ Vorgabe; gültige gelten", () => {
    const g = rechenpoolGrenzen({ worker: 0, warteschlange: 5, laufzeitMs: 1.5, speicherMb: "64", jeBesitzer: 99, fremd: 1 });
    expect(g.worker).toBe(1); expect(g.warteschlange).toBe(5); expect(g.laufzeitMs).toBe(RECHENPOOL_VORGABEN.laufzeitMs);
    expect(g.speicherMb).toBe(RECHENPOOL_VORGABEN.speicherMb); expect(g.jeBesitzer).toBe(RECHENPOOL_VORGABEN.jeBesitzer);
    expect(Object.keys(g)).toEqual(Object.keys(RECHENPOOL_VORGABEN));
    expect(rechenpoolGrenzen({ wiederverwendenMs: 5000, haltenMs: 1000 }).wiederverwendenMs).toBe(1000);
    expect(rechenpoolGrenzen({ ergebnisMb: 64, gehaltenMb: 8 }).ergebnisMb).toBe(8);
  });
  it("Schritt 1 liest keine Umgebungsvariablen für Grenzen (keine unklassifizierten CENTRIC_-Namen, Release-Gate G3)", () => {
    const q = readFileSync(new URL("../server/lib/planer-rechenpool.mjs", import.meta.url), "utf8");
    expect([...new Set(q.match(/\bCENTRIC_[A-Z0-9_]*[A-Z0-9]\b/g))].sort()).toEqual([...UMGEBUNG_ERLAUBT].sort());
  });
  it("Umgebung für den Faden: nur die erlaubten Schalter, nie Geheimnisse", () => {
    expect(umgebungFuerFaden({ CENTRIC_KETTE_AUS: "1", CENTRIC_PFEFFER: "geheim", CENTRIC_SMTP_PASSWORT: "x", PATH: "/bin" })).toEqual({ CENTRIC_KETTE_AUS: "1" });
    expect(UMGEBUNG_ERLAUBT.some((k) => /PFEFFER|PASS|SCHLUESSEL|TOKEN|KEY|SECRET|GEHEIM/i.test(k))).toBe(false);
  });
  it("Testfaden trägt dieselbe Marke wie der echte Faden", () => expect(MARKE).toBe(RECHENWORKER_MARKE));
  it("R3: fadenBudgetMaxMb-Standard ist an den Container-Budgetrest (638 MiB) angeglichen", () => {
    expect(RECHENPOOL_FADEN_BUDGET_MAX_MB).toBe(638);
    // Beispiel R3: 3 × (384 + 72 + 8) = 1392 MiB > 638 MiB (sprengt 2048m, darf nicht mehr als bereit gelten)
    const ueber = rechenpoolVorpruefung({ worker: 3, speicherMb: 384, jungMb: 48 }, { messungVorhanden: true, betreiberFreigabe: true });
    expect(ueber.bereit).toBe(false);
    expect(ueber.gesamtFadenHeapMb).toBe(1392);
    expect(ueber.fehlend).toContain("SPEICHER_LIMIT_RISIKO");
    // 3 × 236 = 708 MiB > 638 MiB
    const dreiStandard = rechenpoolVorpruefung({ worker: 3, speicherMb: 192, jungMb: 24 }, { messungVorhanden: true, betreiberFreigabe: true });
    expect(dreiStandard.bereit).toBe(false);
    expect(dreiStandard.fehlend).toContain("SPEICHER_LIMIT_RISIKO");
    // Produktionsstandard 2 × 236 = 472 MiB ≤ 638 MiB
    const prod = rechenpoolVorpruefung({ worker: 2, speicherMb: 192, jungMb: 24 }, { messungVorhanden: true, betreiberFreigabe: true });
    expect(prod.bereit).toBe(true);
    expect(prod.gesamtFadenHeapMb).toBe(472);
    // Ungültige Budget-Angabe fällt fail-safe auf 638 MiB zurück; expliziter höherer Wert bleibt nutzbar
    expect(rechenpoolVorpruefung({ worker: 3, speicherMb: 192, jungMb: 24 }, { messungVorhanden: true, betreiberFreigabe: true, fadenBudgetMaxMb: 0 }).fehlend).toContain("SPEICHER_LIMIT_RISIKO");
    expect(rechenpoolVorpruefung({ worker: 3, speicherMb: 192, jungMb: 24 }, { messungVorhanden: true, betreiberFreigabe: true, fadenBudgetMaxMb: NaN }).fehlend).toContain("SPEICHER_LIMIT_RISIKO");
    expect(rechenpoolVorpruefung({ worker: 3, speicherMb: 384, jungMb: 48 }, { messungVorhanden: true, betreiberFreigabe: true, fadenBudgetMaxMb: 1536 }).bereit).toBe(true);
  });
  it("R4/R5/R7: Modul-Default-Rechnung (2322 MiB), Wartezeit-Hinweis (285 s > 240 s) und jeRaum-Kappung an warteschlange", () => {
    expect(RECHENPOOL_MODUL_VORGABEN_BUDGET_MB).toBe(2322);
    expect(rechenpoolGrenzen({ warteschlange: 8, jeRaum: 10 }).jeRaum).toBe(8);
    expect(rechenpoolGrenzen({ warteschlange: 8 }).jeRaum).toBe(8);
    const vor = rechenpoolVorpruefung({ worker: 2, warteschlange: 8, laufzeitMs: 90_000, terminateMs: 5_000 }, { messungVorhanden: true, betreiberFreigabe: true });
    expect(vor.gekappt).toContain("jeRaum");
    expect(maxWartezeitMs(vor.grenzen)).toBe(285_000);
    expect(vor.maxWarteMs).toBe(285_000);
    expect(vor.maxWarteMs).toBeGreaterThan(CLIENT_FRIST_OHNE_FORTSCHRITT_MS);
    expect(vor.hinweise).toEqual(["WARTEZEIT_UEBER_CLIENT_FRIST"]);
    const kurz = rechenpoolVorpruefung({ worker: 2, warteschlange: 4, laufzeitMs: 90_000, terminateMs: 5_000 }, { messungVorhanden: true, betreiberFreigabe: true });
    expect(kurz.maxWarteMs).toBe(95_000);
    expect(kurz.hinweise).toEqual([]);
    const ungQ = rechenpoolVorpruefung({ warteschlange: 0, jeRaum: 10 }, { messungVorhanden: true, betreiberFreigabe: true });
    expect(ungQ.abgelehnt).toEqual(["warteschlange"]);
    expect(ungQ.grenzen.warteschlange).toBe(20);
    expect(ungQ.grenzen.jeRaum).toBe(10);
    expect(ungQ.gekappt).not.toContain("jeRaum");
  });
});

describe("Einreihen: Eingaben geprüft", () => {
  it("ungültige Aufträge ⇒ planer-auftrag-ungueltig, nichts gestartet", () => {
    const p = neuerPool();
    const gut = { art: "test", besitz: besitz(), bestand: {}, ym: YM, heute: HEUTE };
    for (const schlecht of [null, { ...gut, art: "fremd" }, { ...gut, besitz: { raum: "r", mandantId: "m" } }, { ...gut, ym: "2026-13" }, { ...gut, heute: "morgen" },
      { ...gut, bestand: [] }, { ...gut, optionen: { unbekannt: 1 } }, { ...gut, optionen: { wert: "text" } }, { ...gut, optionen: { wert: 1.5 } },
      { ...gut, bestand: { f: () => 1 } }])
      expect(p.einreihen(schlecht)).toMatchObject({ ok: false, code: C.ungueltig });
    expect(p.status().faeden.gesamt).toBe(0);
    expect(p.status().zaehler.angenommen).toBe(0);
  });
  it("der Bestand wird beim Einreihen kopiert: spätere Änderungen wirken nicht", async () => {
    const p = neuerPool();
    const bestand = { abweichungen: { a: "F" } };
    const r = p.einreihen({ art: "test", besitz: besitz(), bestand, ym: YM, heute: HEUTE, optionen: { verhalten: V.echo } });
    bestand.abweichungen.a = "S";
    const e = await mitFrist(p.warten(r.auftragId, besitz()));
    expect(e.zustand).toBe("fertig");
    expect(e.ergebnis.abweichungen).toEqual({ a: "F" });
    expect(e.basis).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(r.basis).toBe(e.basis);
    expect(Object.isFrozen(e.ergebnis)).toBe(true);
  });
});

describe("Faire Reihenfolge (am längsten nicht bedienter Mandant zuerst)", () => {
  it("ein Betrieb mit vielen Aufträgen verdrängt keinen anderen", async () => {
    const p = neuerPool({ jeMandant: 10, jeBesitzer: 10 });
    const A = besitz("mA"), B = besitz("mB"), K = besitz("mC");
    const ids = [
      ["A1", auftrag(p, A, 1, V.warten, { ms: 200 })], ["A2", auftrag(p, A, 2)], ["A3", auftrag(p, A, 3)], ["A4", auftrag(p, A, 4)],
      ["B1", auftrag(p, B, 5)], ["C1", auftrag(p, K, 6)], ["B2", auftrag(p, B, 7)],
    ];
    const bes = { A, B, C: K };
    /* Positionen in der Warteschlange folgen derselben Regel. */
    expect(p.auftrag(ids[4][1].auftragId, B).position).toBe(1);
    expect(p.auftrag(ids[5][1].auftragId, K).position).toBe(2);
    expect(p.auftrag(ids[1][1].auftragId, A).position).toBe(3);
    const fertig = await mitFrist(Promise.all(ids.map(([n, r]) => p.warten(r.auftragId, bes[n[0]]))));
    expect(fertig).not.toBe(HAENGT);
    const reihenfolge = ids.map(([n], i) => [n, fertig[i].startNr]).sort((x, y) => x[1] - y[1]).map((x) => x[0]);
    expect(reihenfolge).toEqual(["A1", "B1", "C1", "A2", "B2", "A3", "A4"]);
  });
  it("zweistufig: ein Raum mit vielen Betrieben verdrängt keinen anderen Raum", async () => {
    const p = neuerPool({ jeRaum: 20, warteschlange: 20 });
    const imR1 = [1, 2, 3, 4, 5].map((i) => besitz(`m${i}`, "p:1", "r1"));
    const R2 = besitz("m1", "p:1", "r2");
    const ids = imR1.map((b, i) => [b, auftrag(p, b, i + 1, i === 0 ? V.warten : V.echo, i === 0 ? { ms: 200 } : {})]);
    ids.push([R2, auftrag(p, R2, 9)]);
    expect(p.auftrag(ids[5][1].auftragId, R2).position).toBe(1);
    expect(p.auftrag(ids[1][1].auftragId, imR1[1]).position).toBe(2);
    const fertig = await mitFrist(Promise.all(ids.map(([b, r]) => p.warten(r.auftragId, b))));
    expect(fertig).not.toBe(HAENGT);
    const reihenfolge = ids.map(([b], i) => [`${b.raum}/${b.mandantId}`, fertig[i].startNr]).sort((x, y) => x[1] - y[1]).map((x) => x[0]);
    expect(reihenfolge).toEqual(["r1/m1", "r2/m1", "r1/m2", "r1/m3", "r1/m4", "r1/m5"]);
  });
});

describe("Begrenzte Warteschlange: Überlauf ⇒ planer-ausgelastet", () => {
  it("je Besitzer, je Mandant, gesamt — mit Grund; Laufende zählen mit", async () => {
    const p = neuerPool({ warteschlange: 4, jeMandant: 3, jeBesitzer: 2 });
    const a = besitz("m1", "p:1"), b = besitz("m1", "p:2"), c = besitz("m2", "p:3");
    expect(auftrag(p, a, 1, V.warten, { ms: 300 }).ok).toBe(true);
    expect(auftrag(p, a, 2).ok).toBe(true);
    expect(auftrag(p, a, 3)).toEqual({ ok: false, code: C.ausgelastet, grund: "besitzer" });
    expect(auftrag(p, b, 4).ok).toBe(true);
    expect(auftrag(p, b, 5)).toEqual({ ok: false, code: C.ausgelastet, grund: "mandant" });
    expect(auftrag(p, c, 6).ok).toBe(true);
    expect(auftrag(p, besitz("m3", "p:4"), 7)).toEqual({ ok: false, code: C.ausgelastet, grund: "gesamt" });
    const s = p.status();
    expect(s.warteschlange + s.laufend).toBe(4);
    expect(s.zaehler.abgelehnt).toBe(3);
    /* Nach dem Abarbeiten ist wieder Platz. */
    await vi.waitFor(() => expect(p.status().laufend + p.status().warteschlange).toBe(0), { timeout: FRIST_MS, interval: 20 });
    expect(auftrag(p, a, 3).ok).toBe(true);
  });
  it("je Raum: viele Betriebe eines Raums füllen die Gesamtschlange nicht (Grund raum); ein anderer Raum bleibt bedienbar", () => {
    const p = neuerPool({ warteschlange: 20, jeRaum: 3, jeMandant: 3 });
    for (const m of ["m1", "m2", "m3"]) expect(auftrag(p, besitz(m, "p:1", "r1"), 1, V.warten, { ms: 200 }).ok).toBe(true);
    expect(auftrag(p, besitz("m4", "p:1", "r1"), 1)).toEqual({ ok: false, code: C.ausgelastet, grund: "raum" });
    expect(auftrag(p, besitz("m1", "p:1", "r2"), 1).ok).toBe(true);
    expect(RECHENPOOL_VORGABEN.jeRaum).toBeLessThan(RECHENPOOL_VORGABEN.warteschlange);
  });
});

describe("Keine unnötige Mehrfachberechnung — nur innerhalb desselben Besitzes", () => {
  it("laufend und kürzlich fertig: derselbe Auftrag; nach der Frist, bei anderer Grundlage, anderem Besitz oder Mandant: neu", async () => {
    const p = neuerPool({ wiederverwendenMs: 60000, jeBesitzer: 5, jeMandant: 10 });
    const a = besitz("m1", "p:1");
    const r1 = auftrag(p, a, 1, V.warten, { ms: 100 });
    const r2 = auftrag(p, a, 1, V.warten, { ms: 100 });
    expect(r2).toEqual({ ok: true, auftragId: r1.auftragId, basis: r1.basis, wiederverwendet: "laufend" });
    await mitFrist(p.warten(r1.auftragId, a));
    jetzt += 59000;
    expect(auftrag(p, a, 1, V.warten, { ms: 100 })).toMatchObject({ auftragId: r1.auftragId, wiederverwendet: "fertig" });
    /* gleicher Inhalt, aber anderer Besitzer im selben Betrieb, anderer Betrieb, andere Grundlage, andere Optionen, anderer Tag: eigener Auftrag */
    for (const r of [auftrag(p, besitz("m1", "p:2"), 1, V.warten, { ms: 100 }), auftrag(p, besitz("m2", "p:1"), 1, V.warten, { ms: 100 }),
      auftrag(p, a, 2, V.warten, { ms: 100 }), auftrag(p, a, 1, V.warten, { ms: 101 }),
      p.einreihen({ art: "test", besitz: a, bestand: { abweichungen: { [`x|${YM}-02`]: "w1" } }, ym: YM, heute: "2026-12-01", optionen: { verhalten: V.warten, wert: 1, ms: 100 } })])
      expect(r).toMatchObject({ ok: true, wiederverwendet: null });
    jetzt += 2000;   // Frist abgelaufen
    expect(auftrag(p, a, 1, V.warten, { ms: 100 })).toMatchObject({ ok: true, wiederverwendet: null });
    expect(p.status().zaehler.wiederverwendet).toBe(2);
  });
  it("fehlgeschlagene Aufträge werden nicht wiederverwendet", async () => {
    const p = neuerPool();
    const a = besitz();
    const r1 = auftrag(p, a, 1, V.fehler, { wert: 1 });
    expect((await mitFrist(p.warten(r1.auftragId, a))).code).toBe(C.rechenfehler);
    expect(auftrag(p, a, 1, V.fehler, { wert: 1 }).wiederverwendet).toBe(null);
  });
});

describe("Besitz: kein fremder Zugriff, kein Existenzorakel", () => {
  it("fremder Besitzer oder Mandant: auftrag/warten null, abbrechen unbekannt", async () => {
    const p = neuerPool();
    const a = besitz("m1", "p:1");
    const r = auftrag(p, a, 1, V.warten, { ms: 100 });
    for (const fremd of [besitz("m1", "p:2"), besitz("m2", "p:1"), besitz("m1", "p:1", "r-anders")]) {
      expect(p.auftrag(r.auftragId, fremd)).toBe(null);
      expect(await p.warten(r.auftragId, fremd)).toBe(null);
      expect(p.abbrechen(r.auftragId, fremd)).toEqual({ ok: false, code: C.unbekannt });
    }
    expect(p.abbrechen("pa-gibt-es-nicht", a)).toEqual({ ok: false, code: C.unbekannt });
    expect((await mitFrist(p.warten(r.auftragId, a))).zustand).toBe("fertig");
    expect(p.abbrechen(r.auftragId, a)).toMatchObject({ ok: false, code: C.beendet });
  });
});

describe("Laufzeitgrenze: Faden beendet, kein Teilergebnis, Pool bleibt nutzbar", () => {
  it("Endlosschleife ⇒ planer-zeitueberschreitung; der nächste Auftrag läuft in einem neuen Faden", async () => {
    /* 3 s: gilt auch für r2 im neu gestarteten Faden (Modulladen bis ~1 s auf langsamen Läufern). */
    const p = neuerPool({ laufzeitMs: 3000 });
    const a = besitz();
    const r1 = auftrag(p, a, 1, V.endlos);
    const r2 = auftrag(p, a, 2);
    const e1 = await mitFrist(p.warten(r1.auftragId, a));
    expect(e1).not.toBe(HAENGT);
    expect(e1).toMatchObject({ zustand: "fehler", code: C.zeit, ergebnis: null });
    const e2 = await mitFrist(p.warten(r2.auftragId, a));
    expect(e2).toMatchObject({ zustand: "fertig", code: null });
    const s = p.status();
    expect(s.zaehler.zeit).toBe(1);
    expect(s.zaehler.faedenGestartet).toBe(2);
    expect(s.zaehler.faedenHoechst).toBe(1);
  });
});

describe("Harte Fadenobergrenze: sterbende Fäden zählen mit", () => {
  it("Abbruch-Schleife: nie mehr als `worker` lebende + sterbende Fäden; Ersatz erst nach dem Ende des alten", async () => {
    const p = neuerPool({ worker: 1, jeBesitzer: 10, jeMandant: 10 });
    const a = besitz();
    const r = [1, 2, 3, 4].map((w) => auftrag(p, a, w, V.endlos));
    for (let runde = 0; runde < 3; runde++) {
      await vi.waitFor(() => expect(p.status().laufend).toBe(1), { timeout: FRIST_MS, interval: 10 });
      const lauf = r.find((x) => p.auftrag(x.auftragId, a).zustand === "laeuft");
      expect(p.abbrechen(lauf.auftragId, a).ok).toBe(true);
      const s = p.status();
      expect(s.faeden.gesamt + s.faedenBeendend).toBeLessThanOrEqual(1);
    }
    expect(p.status().zaehler.faedenHoechst).toBe(1);
  }, 180000);
});

describe("Ergebnisgröße: je Ergebnis und gesamt begrenzt", () => {
  it("Schätzung: obere Schranke, bricht bei der Grenze ab, Zyklen und Map zählen", () => {
    expect(ergebnisGroesse({ a: "xx" }, 1000)).toBeGreaterThanOrEqual(4);
    expect(ergebnisGroesse({ t: "x".repeat(1000) }, 1000)).toBe(Infinity);
    const z = { a: 1 }; z.selbst = z;
    expect(Number.isFinite(ergebnisGroesse(z, 1000))).toBe(true);
    expect(ergebnisGroesse({ m: new Map([["k", "x".repeat(600)]]) }, 1000)).toBe(Infinity);
  });
  it("zu großes Ergebnis ⇒ planer-ergebnis-zu-gross, kein Teilergebnis; der Faden bleibt nutzbar", async () => {
    const p = neuerPool({ ergebnisMb: 1 });
    const a = besitz();
    const r1 = auftrag(p, a, 1, V.gross, { kb: 600 });   // ~1,2 MB geschätzt
    const r2 = auftrag(p, a, 2, V.gross, { kb: 100 });
    const [e1, e2] = await mitFrist(Promise.all([p.warten(r1.auftragId, a), p.warten(r2.auftragId, a)]));
    expect(e1).toMatchObject({ zustand: "fehler", code: C.zuGross, ergebnis: null });
    expect(e2).toMatchObject({ zustand: "fertig" });
    const s = p.status();
    expect(s.zaehler.zuGross).toBe(1);
    expect(s.zaehler.faedenGestartet).toBe(1);
  });
  it("gehaltene Ergebnisse gesamt begrenzt: älteste zuerst verworfen", async () => {
    const p = neuerPool({ ergebnisMb: 1, gehaltenMb: 2, jeBesitzer: 10, jeMandant: 10 });
    const a = besitz();
    const r = [1, 2, 3, 4, 5, 6].map((w) => auftrag(p, a, w, V.gross, { kb: 200 }));   // je ~400 KB geschätzt
    await mitFrist(Promise.all(r.map((x) => p.warten(x.auftragId, a))));
    const s = p.status();
    expect(s.gehaltenByte).toBeLessThanOrEqual(2 * 1048576);
    expect(s.zaehler.verworfenSpeicher).toBeGreaterThanOrEqual(1);
    expect(p.auftrag(r[0].auftragId, a)).toBe(null);
    expect(p.auftrag(r[5].auftragId, a).zustand).toBe("fertig");
  });
});

/* Eigener Prozess: ein prozessweites --max-old-space-size (NODE_OPTIONS lokaler Läufe) hebt resourceLimits eines Fadens auf (V8). */
const kind = (/** @type {string[]} */ argumente) => {
  const r = spawnSync(process.execPath, argumente, { encoding: "utf8", timeout: 170000, env: { ...process.env, NODE_OPTIONS: "", TZ: "UTC" } });
  expect(r.error).toBeUndefined();
  expect(r.status, r.stderr).toBe(0);
  return JSON.parse(r.stdout.trim());
};
const SPEICHER = fileURLToPath(new URL("./hilfen/rechenpool-speicher.mjs", import.meta.url));
describe("Speichergrenze (resourceLimits) ⇒ planer-speicher; unwirksame Grenze ⇒ kein Lauf (fail closed)", () => {
  it("zu großer Speicherbedarf beendet nur den Faden, nicht den Prozess; der nächste Auftrag läuft", () => {
    expect(kind([SPEICHER, "test"])).toEqual([C.speicher, "fertig"]);
  }, 180000);
  it("echter Faden: rechnet innerhalb der Grenze; mit prozessweitem --max-old-space-size verweigert er (planer-speicher-unwirksam)", () => {
    expect(kind([SPEICHER, "echt"])).toEqual(["fertig:ok"]);
    expect(kind(["--max-old-space-size=1024", SPEICHER, "echt"])).toEqual([C.speicherUnwirksam]);
  }, 360000);   // zwei Kindprozesse mit je bis 170 s
  it("Schwelle: Old Space + 1,5 × Young (+ 8 MB Spielraum)", () => expect(speicherHoechstMb({ speicherMb: 512, jungMb: 64 })).toBe(616));
});

describe("Ausfall des Fadens ⇒ planer-worker-ausfall, Faden ersetzt, keine hängenden Versprechen", () => {
  for (const [name, verhalten] of [["process.exit", V.exit], ["unbehandelter Fehler", V.werfen], ["fremde Auftragskennung", V.falscheId]]) {
    it(name, async () => {
      const p = neuerPool();
      const a = besitz();
      const r1 = auftrag(p, a, 1, verhalten);
      const r2 = auftrag(p, a, 2);
      const [e1, e2] = await mitFrist(Promise.all([p.warten(r1.auftragId, a), p.warten(r2.auftragId, a)]));
      expect(e1).toMatchObject({ zustand: "fehler", code: C.ausfall, ergebnis: null });
      expect(e2).toMatchObject({ zustand: "fertig" });
      expect(p.status().zaehler.ausfall).toBe(1);
    });
  }
  it("Fehlermeldung des Fadens: nur bekannte Kennungen, sonst planer-rechenfehler; Faden bleibt", async () => {
    const p = neuerPool();
    const a = besitz();
    const e = await mitFrist(p.warten(auftrag(p, a, 1, V.fehler, { wert: 2 }).auftragId, a));
    expect(e).toMatchObject({ zustand: "fehler", code: C.rechenfehler });
    expect(p.status().zaehler.faedenGestartet).toBe(1);
  });
  it("Faden lässt sich nicht starten ⇒ Ausfall, kein Hängen", async () => {
    const p = neuerPool({}, { workerDatei: new URL("./hilfen/gibt-es-nicht-rechenworker.mjs", import.meta.url) });
    const a = besitz();
    const e = await mitFrist(p.warten(auftrag(p, a, 1).auftragId, a));
    expect(e).toMatchObject({ zustand: "fehler", code: C.ausfall });
  });
});

describe("Abbruch durch den Besitzer", () => {
  it("wartend ⇒ entfernt; laufend ⇒ Faden beendet und ersetzt; der Rest läuft weiter", async () => {
    const p = neuerPool({ jeBesitzer: 5, jeMandant: 5 });
    const a = besitz();
    const r1 = auftrag(p, a, 1, V.endlos);
    const r2 = auftrag(p, a, 2);
    const r3 = auftrag(p, a, 3);
    expect(p.auftrag(r2.auftragId, a)).toMatchObject({ zustand: "wartet", position: 1 });
    expect(p.abbrechen(r2.auftragId, a)).toEqual({ ok: true, zustand: "abgebrochen" });
    expect(p.auftrag(r3.auftragId, a).position).toBe(1);
    expect(p.auftrag(r1.auftragId, a).zustand).toBe("laeuft");
    expect(p.abbrechen(r1.auftragId, a)).toEqual({ ok: true, zustand: "abgebrochen" });
    const [e1, e2, e3] = await mitFrist(Promise.all([r1, r2, r3].map((r) => p.warten(r.auftragId, a))));
    expect(e1).toMatchObject({ zustand: "abgebrochen", code: C.abgebrochen, ergebnis: null });
    expect(e2).toMatchObject({ zustand: "abgebrochen", code: C.abgebrochen, startNr: null });
    expect(e3).toMatchObject({ zustand: "fertig" });
    expect(p.status().zaehler.abgebrochen).toBe(2);
  });
});

describe("Fortschritt (nur Anzeige)", () => {
  it("die Meldung des Fadens erscheint im Stand des Auftrags; ungültige Meldungen zählen nicht", async () => {
    const p = neuerPool();
    const a = besitz();
    const r = auftrag(p, a, 1, V.fortschritt, { ms: 300 });
    await vi.waitFor(() => expect(p.auftrag(r.auftragId, a).fortschritt).toEqual({ phase: "aufbauen", erledigt: 3, gesamt: 10 }), { timeout: FRIST_MS, interval: 10 });
    expect((await mitFrist(p.warten(r.auftragId, a))).zustand).toBe("fertig");
  });
});

describe("Umgebung des Fadens", () => {
  it("der Faden startet mit leerer Umgebung und erhält je Auftrag nur die erlaubten Schalter", async () => {
    const p = neuerPool({}, { umgebung: () => umgebungFuerFaden({ CENTRIC_KETTE_AUS: "1", CENTRIC_PFEFFER: "geheim", HOME: "/x" }) });
    const a = besitz();
    const e = await mitFrist(p.warten(auftrag(p, a, 1, V.umgebung).auftragId, a));
    expect(e.ergebnis.schluessel).toEqual([]);
    expect(e.ergebnis.umgebung).toEqual({ CENTRIC_KETTE_AUS: "1" });
  });
});

describe("Aufräumen und Herunterfahren", () => {
  it("beendete Aufträge nur bis Frist und Höchstzahl abrufbar (ohne Zeitgeber)", async () => {
    const p = neuerPool({ haltenMs: 10000, wiederverwendenMs: 0, gehalten: 2, jeBesitzer: 5, jeMandant: 5 });
    const a = besitz();
    const r = [1, 2, 3].map((w) => auftrag(p, a, w));
    await mitFrist(Promise.all(r.map((x) => p.warten(x.auftragId, a))));
    expect(p.auftrag(r[0].auftragId, a)).toBe(null);
    expect(p.auftrag(r[2].auftragId, a).zustand).toBe("fertig");
    jetzt += 10001;
    expect(p.auftrag(r[2].auftragId, a)).toBe(null);
    expect(p.status().gehalten).toBe(0);
  });
  it("schliessen(): wartende und laufende enden mit planer-geschlossen; danach keine Annahme", async () => {
    const p = neuerPool();
    const a = besitz();
    const r1 = auftrag(p, a, 1, V.endlos), r2 = auftrag(p, a, 2);
    const offen = [r1, r2].map((r) => p.warten(r.auftragId, a));
    await p.schliessen();
    expect((await mitFrist(Promise.all(offen))).map((e) => e.code)).toEqual([C.geschlossen, C.geschlossen]);
    expect(auftrag(p, a, 3)).toEqual({ ok: false, code: C.geschlossen });
    expect(p.status()).toMatchObject({ geschlossen: true, warteschlange: 0, laufend: 0, faeden: { gesamt: 0, belegt: 0 } });
    await p.schliessen();   // mehrfach
  });
  it("der Prozess endet nach schliessen() ohne process.exit (keine offenen Fäden, Zeitgeber, Ports)", () => {
    const skript = fileURLToPath(new URL("./hilfen/rechenpool-ende.mjs", import.meta.url));
    const r = spawnSync(process.execPath, [skript], { encoding: "utf8", timeout: 60000, env: { ...process.env, NODE_OPTIONS: "" } });
    expect(r.error).toBeUndefined();
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout.trim())).toEqual({ erstes: "fertig", rest: [C.geschlossen, C.geschlossen], status: { gesamt: 0, belegt: 0 } });
  }, 180000);
});
