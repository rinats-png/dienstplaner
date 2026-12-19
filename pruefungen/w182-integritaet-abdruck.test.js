/* W182 (F25, Voraussetzung c): werkzeug/integritaet-abdruck.mjs — Abdrücke, Abschluss-Abdrücke und MAC-Kette bzw.
   Siegel der Bücher vor und nach einem Lauf vergleichen. Nur lesend; jede Manipulation ist ein Befund, eine gewöhnliche
   Schreiblast nur eine Änderung. Wegwerfordner, Testpfeffer. */
import { describe, it, expect, afterAll } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, readdirSync, statSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { sammeln, vergleichen } from "../werkzeug/integritaet-abdruck.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PFEFFER = "w182-integritaet-pfeffer-nur-test-0123456789abcdef";
const tmp = mkdtempSync(path.join(tmpdir(), "w182-integritaet-"));
const daten = path.join(tmp, "daten"), zustand = path.join(tmp, "zustand");
mkdirSync(daten); mkdirSync(zustand);
process.env.CENTRIC_DATEN = daten; process.env.CENTRIC_ABLAGE = "dateien"; process.env.CENTRIC_PFEFFER = PFEFFER;
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const lib = async () => ({
  B: await import("../server/lib/bestand.mjs"), A: await import("../server/lib/ablage.mjs"),
  M: await import("../server/lib/monatsabschluss.mjs"), G: await import("../werkzeug/wp48-messung.mjs"),
  L: await import("../server/lib/loeschbuch.mjs"), W: await import("../server/lib/widerrufbuch.mjs"),
});
const s = () => sammeln({ daten, zustand, pfeffer: PFEFFER });
const liste = (d) => readdirSync(d, { recursive: true }).sort().map((f) => {
  const p = path.join(d, String(f)); const st = statSync(p); return `${f}|${st.isFile() ? st.size : "d"}|${st.mtimeMs}`; });

let store, M, B, L, W, bestand;
describe("W182 integritaet-abdruck", () => {
  it("Aufbau: Bestand mit abgeschlossenem Monat, Löschbuch mit Kette, Widerrufbuch", async () => {
    const x = await lib(); ({ M, B, L, W } = x);
    store = x.A.getStore({ name: "centric", consistency: "strong" });
    bestand = x.G.bestandErzeugen(12, x.G.monateBis("2026-10", 3));
    const m = bestand.mandanten[0];
    m.monatsabschluss = { "2026-08": { abgeschlossen: true, am: "2026-09-02T08:00:00.000Z", wer: "Test", abdruck: M.istAbdruck(m, "2026-08"), verlauf: [] } };
    await B.bestandSchreiben(store, "pruef-a", bestand, { durch: "Test" });
    await B.bestandSchreiben(store, "pruef-b", x.G.bestandErzeugen(4, x.G.monateBis("2026-10", 1)), { durch: "Test" });
    const lb = L.loeschbuchNeu();
    L.eintragAnhaengen(lb, { art: "konto", accountId: "k1" }, "2026-11-01", PFEFFER);
    L.eintragAnhaengen(lb, { art: "konto", accountId: "k2" }, "2026-11-02", PFEFFER);
    await L.loeschbuchSchreiben(zustand, lb, { pfeffer: PFEFFER });
    const wb = W.buchNeu();
    W.eintragen(wb, ["schluessel-eins-0001", "schluessel-zwei-0002"], "Test");
    await W.buchSchreiben(zustand, wb, { pfeffer: PFEFFER });
  });

  it("zweimal sammeln ohne Änderung: gleich, keine Befunde, und die Ablage bleibt unberührt (nur lesend)", async () => {
    const vor = [...liste(daten), ...liste(zustand)];
    const a = await s(), b = await s();
    expect([...liste(daten), ...liste(zustand)]).toEqual(vor);
    expect(Object.keys(a.raeume)).toEqual(["pruef-a", "pruef-b"]);
    expect(a.raeume["pruef-a"].abschluesse["m-lindenhof|2026-08"].gleich).toBe(true);
    expect(a.buecher.loeschbuch.macs.length).toBe(2);
    expect(vergleichen(a, b)).toEqual({ befunde: [], aenderungen: [] });
    expect(JSON.stringify(a)).not.toContain("schluessel-eins");
  });

  it("gewöhnliches Schreiben (eine Ist-Zeit im offenen Monat): nur Änderung", async () => {
    const a = await s();
    const m = bestand.mandanten[0];
    m.erfassung["p2|2026-10-05"] = { start: "06:00", ende: "14:10", bestaetigt: true, grund: "" };
    await B.bestandSchreiben(store, "pruef-a", bestand, { durch: "Test" });
    const r = vergleichen(a, await s());
    expect(r.befunde).toEqual([]);
    expect(r.aenderungen.some((x) => /Scherbe .*2026-10 geändert/.test(x))).toBe(true);
  });

  it("neuer Löschbuch-Eintrag: Änderung; Kette gekürzt oder ersetzt: Befund", async () => {
    const a = await s();
    const lb = await L.loeschbuchLesen(zustand, { pfeffer: PFEFFER });
    L.eintragAnhaengen(lb, { art: "konto", accountId: "k3" }, "2026-11-03", PFEFFER);
    await L.loeschbuchSchreiben(zustand, lb, { pfeffer: PFEFFER });
    const b = await s();
    expect(vergleichen(a, b)).toEqual({ befunde: [], aenderungen: ["Löschbuch: 1 neue Einträge"] });
    /* Neu begonnen mit MEHR Einträgen: gültiges Siegel, längere Kette, aber die alte ist nicht ihr Anfang. */
    const neu = L.loeschbuchNeu();
    for (const k of ["k1", "k2", "k3", "k4"]) L.eintragAnhaengen(neu, { art: "konto", accountId: k }, "2026-11-01", PFEFFER);
    await L.loeschbuchSchreiben(zustand, neu, { pfeffer: PFEFFER });
    expect(vergleichen(b, await s()).befunde).toEqual(["Löschbuch: Kette nicht fortgesetzt (früherer Eintrag fehlt oder ist anders)"]);
    await L.loeschbuchSchreiben(zustand, lb, { pfeffer: PFEFFER });
  });

  it("Löschbuch von Hand verändert (Siegel falsch): Befund", async () => {
    const a = await s();
    const datei = path.join(zustand, L.LOESCHBUCH_DATEI);
    const roh = readFileSync(datei, "utf8");
    const o = JSON.parse(roh); o.eintraege[0].am = "2020-01-01";
    writeFileSync(datei, JSON.stringify(o));
    const r = vergleichen(a, await s());
    expect(r.befunde.some((x) => /^loeschbuch nachher ungültig/.test(x))).toBe(true);
    writeFileSync(datei, roh);
  });

  it("Widerruf verschwunden: Befund", async () => {
    const a = await s();
    const wb = await W.buchLesen(zustand, { pfeffer: PFEFFER });
    delete wb.eintraege["schluessel-zwei-0002"];
    await W.buchSchreiben(zustand, wb, { pfeffer: PFEFFER });
    expect(vergleichen(a, await s()).befunde).toEqual(["Widerrufbuch: 1 Widerruf(e) verschwunden"]);
  });

  it("Abschluss-Abdruck passt nicht zum Ist: Befund", async () => {
    const a = await s();
    bestand.mandanten[0].monatsabschluss["2026-08"].abdruck = "0".repeat(32);
    await B.bestandSchreiben(store, "pruef-a", bestand, { durch: "Test" });
    const r = vergleichen(a, await s());
    expect(r.befunde).toEqual(["Raum pruef-a: Abschluss m-lindenhof|2026-08 — gespeicherter Abdruck ≠ Ist"]);
  });

  /* Das strenge Lesen liest, was da ist; eine ganz fehlende Scherbe meldet werkzeug/ablage-pruefen.mjs gegen den
     Standvermerk. Der Vergleich vorher/nachher fängt sie unabhängig davon. */
  it("fehlende Scherbe: Befund im Vergleich", async () => {
    const a = await s();
    const d = path.join(daten, "centric");
    const f = readdirSync(d).find((x) => x.startsWith("scherbe%3Apruef-b"));
    unlinkSync(path.join(d, f));
    const r = vergleichen(a, await s());
    expect(r.befunde).toContain("Raum pruef-b: Scherbe m-lindenhof::2026-10 fehlt nachher");
  });

  it("ohne Pfeffer: Bücher nicht geprüft, und das ist ein Befund (fail-closed, Review NIEDRIG)", async () => {
    const r = await sammeln({ daten, zustand, pfeffer: "" });
    expect(r.buecher).toEqual({ nichtGeprueft: "kein CENTRIC_PFEFFER" });
    const mit = await s();
    expect(vergleichen(mit, r).befunde).toContain("Bücher nicht geprüft (kein CENTRIC_PFEFFER)");
    expect(vergleichen(r, mit).befunde).toContain("Bücher nicht geprüft (kein CENTRIC_PFEFFER)");
  });

  it("keine Räume: Befund im Vergleich, und sammeln endet mit Exit ≠ 0 (fail-closed, Review NIEDRIG)", async () => {
    const leer = path.join(tmp, "leer"); mkdirSync(leer);
    const mit = await s();
    const ohne = { ...mit, raeume: {} };
    expect(vergleichen(ohne, ohne).befunde).toContain("keine Räume gesammelt (vorher) — falscher --daten-Ordner?");
    expect(vergleichen(mit, ohne).befunde).toContain("keine Räume gesammelt (nachher) — falscher --daten-Ordner?");
    const env = { ...process.env, CENTRIC_PFEFFER: PFEFFER };
    const cli = (args, e = env) => spawnSync(process.execPath, ["werkzeug/integritaet-abdruck.mjs", ...args], { cwd: WURZEL, encoding: "utf8", env: e });
    const a = cli(["sammeln", `--daten=${leer}`, `--zustand=${zustand}`]);
    expect(a.status).not.toBe(0);
    expect(a.stderr).toMatch(/keine Räume/);
    const b = cli(["sammeln", `--daten=${daten}`, `--zustand=${zustand}`], { ...process.env, CENTRIC_PFEFFER: "" });
    expect(b.status).not.toBe(0);
    expect(b.stderr).toMatch(/Bücher nicht geprüft/);
  }, 60000);
});
