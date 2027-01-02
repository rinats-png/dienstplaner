/* ==========================================================================
   WP-I9 PR-C — VERBESSERN, Client-Aktionen (src/lib/planer-aktionen.js) und Anzeigehilfen (src/lib/planer-oberflaeche.js)

   Nur synthetische Daten, kein Netz: der Browser-Speicher (src/speicher.js) ist ersetzt, nur planerWegSenden und planerAuftragSenden zählen.
   1. Die Aktionen senden an genau die Wege des Servers, mit genau den Feldern (nichtBewertetBestaetigt nur auf ausdrückliche Meldung); Erfolg nur mit
      ausdrücklicher Erfolgsantwort.
   2. Fehlerfälle: 409 (Konflikt, Bestätigung fehlt, Liste verbraucht), 410, 422, 429, 503, keine Antwort, Abmeldung — Text immer aus der Kennungstabelle,
      nie der Servertext; bei der Bestätigung ohne bekannte Kennung „unklar“ und Stand neu laden.
   3. Die Liste rechnet im Hintergrund (202): Abfragen bis fertig, 429 beim Abfragen beendet das Warten nicht, Abbruch.
   4. Die Wege des Clients gleichen den Wegen des Servers; jede Kennung des Servers hat einen Text.
   5. Anzeigehilfen: Zeilen (Namen nur aus dem Bestand), Wirkung, Warnung der Rücknahme (nie „unbedenklich“).
   Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-planer-verbessern-aktionen.test.js --maxWorkers=1 --testTimeout=180000
   ========================================================================== */
import { describe, it, expect, afterEach, vi } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SPM = vi.hoisted(() => ({ planerWegSenden: null, planerAuftragSenden: null }));
vi.mock("../src/speicher.js", () => ({ planerWegSenden: (...a) => SPM.planerWegSenden(...a), planerAuftragSenden: (...a) => SPM.planerAuftragSenden(...a),
  zugangsdaten: () => ({}) }));

import { planerAktionen } from "../src/lib/planer-aktionen.js";
import { VORSCHLAG_FEHLER, VERBESSERN_GRUND, verbessernZeilen, verbessernWirkungText, verbessernWarnungAnzeige, verbessernNichtBewertetTexte, planerWegFehler } from "../src/lib/planer-oberflaeche.js";
import { VERBESSERN_WEGE } from "../server/lib/planer-verbessern-aktion.mjs";
import { VERBESSERN_GRUENDE, VERBESSERN_RANGFOLGE } from "../server/lib/engine/planer-verbessern.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (r) => readFile(path.join(WURZEL, r), "utf8");
const antwort = (status, daten) => ({ status, daten });
const VV = `vv-${"a".repeat(32)}`, PU = `pu-${"b".repeat(32)}`, AUFTRAG = `pa-${"c".repeat(32)}`;
const SERVERTEXT = "Servertext XYZ";

function aktionen() {
  const nachgeladen = vi.fn(async () => {});
  const meldungen = [];
  const a = planerAktionen({ melde: (t) => meldungen.push(t), ref: { current: null }, upd: () => {}, serverstandNachladen: nachgeladen });
  return { a, nachgeladen, meldungen };
}
afterEach(() => { SPM.planerWegSenden = null; SPM.planerAuftragSenden = null; vi.useRealTimers(); });

describe("1. Wege und Felder", () => {
  it("jede Aktion sendet an genau ihren Weg mit genau ihren Feldern", async () => {
    const { a } = aktionen();
    const sende = async (f, status, daten) => { SPM.planerWegSenden = vi.fn(async () => antwort(status, daten)); const r = await f(); return [r, SPM.planerWegSenden.mock.calls[0]]; };
    let [r, c] = await sende(() => a.planerVerbessernPruefen(VV, [1, 0]), 200, { ok: true, geprueft: true, geschrieben: false, anzahl: 2 });
    expect(r.ok).toBe(true);
    expect(c).toEqual(["planer-verbessern-uebernahme", { vorschlag: VV, auswahl: [1, 0] }]);
    [r, c] = await sende(() => a.planerVerbessernUebernehmen(VV, [0, 1], { nichtBewertetBestaetigt: true }), 200, { ok: true, geschrieben: true, anzahl: 2 });
    expect(r.ok).toBe(true);
    expect(c).toEqual(["planer-verbessern-uebernahme", { vorschlag: VV, auswahl: [0, 1], bestaetigt: true, nichtBewertetBestaetigt: true }]);
    [r, c] = await sende(() => a.planerVerbessernUebernehmen(VV, [0]), 409, { ok: false, code: "bestaetigung-fehlt", fehler: SERVERTEXT });
    expect(c, "ohne ausdrückliche Meldung nie nichtBewertetBestaetigt").toEqual(["planer-verbessern-uebernahme", { vorschlag: VV, auswahl: [0], bestaetigt: true }]);
    expect(r).toMatchObject({ ok: false, code: "bestaetigung-fehlt", text: VORSCHLAG_FEHLER["bestaetigung-fehlt"] });
    for (const falsch of [{ nichtBewertetBestaetigt: "ja" }, { nichtBewertetBestaetigt: 1 }, { nichtBewertetBestaetigt: false }, null]) {
      [, c] = await sende(() => a.planerVerbessernUebernehmen(VV, [0], falsch), 409, { ok: false, code: "bestaetigung-fehlt" });
      expect(c[1], JSON.stringify(falsch)).not.toHaveProperty("nichtBewertetBestaetigt");
    }
    [r, c] = await sende(() => a.planerVerbessernAblehnen(VV), 200, { ok: true, geschrieben: true, abgelehnt: 2 });
    expect(r.ok).toBe(true);
    expect(c).toEqual(["planer-verbessern-ablehnen", { vorschlag: VV }]);
    [r, c] = await sende(() => a.planerVerbessernRueckgaengigListe("2026-12"), 200, { ok: true, ym: "2026-12", eintraege: [] });
    expect(r.ok).toBe(true);
    expect(c).toEqual(["planer-verbessern-rueckgaengig-liste", { ym: "2026-12" }]);
    [r, c] = await sende(() => a.planerVerbessernRueckgaengigPruefen(PU), 200, { ok: true, geprueft: true, geschrieben: false, anzahl: 1, warnung: {} });
    expect(r.ok).toBe(true);
    expect(c).toEqual(["planer-verbessern-rueckgaengig", { uebernahme: PU }]);
    [r, c] = await sende(() => a.planerVerbessernRueckgaengigAusfuehren(PU), 200, { ok: true, geschrieben: true, anzahl: 1 });
    expect(r.ok).toBe(true);
    expect(c).toEqual(["planer-verbessern-rueckgaengig", { uebernahme: PU, bestaetigt: true }]);
  });
  it("Erfolg nur mit ausdrücklicher, zur Aktion passender Antwort: Prüfung ohne `geprueft`, Übernahme ohne `geschrieben`, Liste ohne Array sind keine Erfolge", async () => {
    const { a, nachgeladen } = aktionen();
    SPM.planerWegSenden = vi.fn(async () => antwort(200, { ok: true, geprueft: true, geschrieben: true }));   // Prüfung, die geschrieben hat: nie Erfolg
    expect((await a.planerVerbessernPruefen(VV, [0])).ok).toBe(false);
    SPM.planerWegSenden = vi.fn(async () => antwort(200, { ok: true }));
    expect((await a.planerVerbessernRueckgaengigListe("2026-12")).ok).toBe(false);
    expect((await a.planerVerbessernRueckgaengigPruefen(PU)).ok).toBe(false);
    const u = await a.planerVerbessernUebernehmen(VV, [0], { nichtBewertetBestaetigt: true });
    expect(u).toMatchObject({ ok: false, unklar: true, code: "schreiben-unklar" });   // 2xx ohne Erfolgsmeldung bei der Bestätigung: unklar
    expect(nachgeladen).toHaveBeenCalledTimes(1);
    SPM.planerWegSenden = vi.fn(async () => antwort(200, "kaputt"));
    expect((await a.planerVerbessernAblehnen(VV)).ok).toBe(false);
  });
  it("nach erfolgreicher Übernahme, Rücknahme und Ablehnung wird der Stand (ETag) nachgeladen; nach Prüfung und Liste nicht", async () => {
    const { a, nachgeladen } = aktionen();
    for (const [f, d] of [[() => a.planerVerbessernPruefen(VV, [0]), { ok: true, geprueft: true, geschrieben: false }], [() => a.planerVerbessernRueckgaengigListe("2026-12"), { ok: true, eintraege: [] }],
      [() => a.planerVerbessernRueckgaengigPruefen(PU), { ok: true, geprueft: true, geschrieben: false }]]) {
      SPM.planerWegSenden = vi.fn(async () => antwort(200, d));
      expect((await f()).ok).toBe(true);
    }
    expect(nachgeladen).not.toHaveBeenCalled();
    for (const [f, d] of [[() => a.planerVerbessernUebernehmen(VV, [0], { nichtBewertetBestaetigt: true }), { ok: true, geschrieben: true }],
      [() => a.planerVerbessernRueckgaengigAusfuehren(PU), { ok: true, geschrieben: true }], [() => a.planerVerbessernAblehnen(VV), { ok: true, geschrieben: true }]]) {
      nachgeladen.mockClear();
      SPM.planerWegSenden = vi.fn(async () => antwort(200, d));
      expect((await f()).ok).toBe(true);
      expect(nachgeladen).toHaveBeenCalledTimes(1);
    }
  });
});

describe("2. Fehlerfälle: Text aus der Kennungstabelle, nie der Servertext", () => {
  const FAELLE = [
    [409, "planer-nicht-freigegeben", false, false], [409, "bestaetigung-fehlt", false, false], [409, "nicht-bewertet-unbestaetigt", false, false],
    [409, "konflikt", true, false], [409, "seit-vorschlag-geaendert", true, true], [409, "bereits-uebernommen", true, true], [409, "bereits-abgelehnt", false, true],
    [409, "uebernahme-laeuft", true, true], [409, "monat-veroeffentlicht", false, false], [409, "plan-sichtbar", false, false], [409, "benutzerkennung-fehlt", false, false],
    [410, "vorschlag-abgelaufen", false, true], [404, "vorschlag-unbekannt", false, true], [422, "verbesserung-abgelehnt", false, false], [422, "aufwand-erschoepft", false, false],
    [429, "zu-viele-vorschlaege", false, false], [429, "planer-ausgelastet", false, false], [429, "pruefung-kurz-warten", false, false], [503, "schreiben-fehlgeschlagen", false, false], [503, "planer-geschlossen", false, false],
    [500, "schreiben-unklar", true, true], [413, "auswahl-zu-gross", false, false], [400, "auswahl-ungueltig", false, true]];
  it("Übernahme: jede Absage trägt Text, neu laden und verbraucht wie die Tabelle; Meldung an die Anzeige", async () => {
    const { a, nachgeladen, meldungen } = aktionen();
    for (const [status, code, neu, verbraucht] of FAELLE) {
      nachgeladen.mockClear();
      SPM.planerWegSenden = vi.fn(async () => antwort(status, { ok: false, code, fehler: SERVERTEXT }));
      const r = await a.planerVerbessernUebernehmen(VV, [0], { nichtBewertetBestaetigt: true });
      expect(r, code).toMatchObject({ ok: false, code, text: VORSCHLAG_FEHLER[code], verbraucht });
      expect(r.text, code).not.toContain("Servertext");
      expect(nachgeladen.mock.calls.length, code).toBe(neu ? 1 : 0);
      expect(meldungen.at(-1), code).toBe(VORSCHLAG_FEHLER[code]);
    }
  });
  it("Prüfung und Liste: Absage mit Text; nichts wird neu geladen, nichts gemeldet", async () => {
    const { a, nachgeladen, meldungen } = aktionen();
    for (const status of [409, 429, 503]) {
      SPM.planerWegSenden = vi.fn(async () => antwort(status, { ok: false, fehler: SERVERTEXT }));
      for (const r of [await a.planerVerbessernPruefen(VV, [0]), await a.planerVerbessernRueckgaengigListe("2026-12"), await a.planerVerbessernRueckgaengigPruefen(PU)]) {
        expect([r.ok, r.text.includes("Servertext"), r.text.length > 20], String(status)).toEqual([false, false, true]);
      }
    }
    expect(nachgeladen).not.toHaveBeenCalled();
    expect(meldungen).toEqual([]);
  });
  it("429 ohne Kennung: Text zur Bremse; 503 ohne Kennung bei der Bestätigung: unklar, Stand neu laden", async () => {
    const { a, nachgeladen } = aktionen();
    SPM.planerWegSenden = vi.fn(async () => antwort(429, { fehler: "Zu viele Anfragen" }));
    expect((await a.planerVerbessernPruefen(VV, [0])).text).toContain("Zu viele Anfragen in kurzer Zeit");
    SPM.planerWegSenden = vi.fn(async () => antwort(503, null));
    const r = await a.planerVerbessernRueckgaengigAusfuehren(PU);
    expect(r).toMatchObject({ ok: false, unklar: true, code: "schreiben-unklar" });
    expect(nachgeladen).toHaveBeenCalledTimes(1);
  });
  it("keine Verbindung: bei der Bestätigung unklar, beim Prüfen nur ein Fehler; Abmeldung: Anmeldetext", async () => {
    const { a, nachgeladen } = aktionen();
    SPM.planerWegSenden = vi.fn(async () => { throw new Error("Failed to fetch"); });
    const best = await a.planerVerbessernUebernehmen(VV, [0], { nichtBewertetBestaetigt: true });
    expect(best).toMatchObject({ ok: false, code: "schreiben-unklar", unklar: true });
    expect(best.text).not.toContain("Failed");
    expect(nachgeladen).toHaveBeenCalledTimes(1);
    nachgeladen.mockClear();
    const pruef = await a.planerVerbessernPruefen(VV, [0]);
    expect(pruef.ok).toBe(false);
    expect(pruef.unklar).toBeFalsy();
    expect(nachgeladen).not.toHaveBeenCalled();
    SPM.planerWegSenden = vi.fn(async () => { throw new Error("nicht-angemeldet"); });
    const ab = await a.planerVerbessernUebernehmen(VV, [0], { nichtBewertetBestaetigt: true });
    expect(ab.text).toContain("neu anmelden");
    expect(ab.unklar).toBeFalsy();
  });
  it("Mehrfachklick: während eine Anfrage läuft, sendet eine zweite nichts (Code laeuft); die Liste der Rücknahmen ist ausgenommen", async () => {
    const { a } = aktionen();
    let los;
    SPM.planerWegSenden = vi.fn((weg) => new Promise((ok) => { if (weg === "planer-verbessern-uebernahme") los = () => ok(antwort(200, { ok: true, geschrieben: true })); else ok(antwort(200, { ok: true, eintraege: [] })); }));
    const erste = a.planerVerbessernUebernehmen(VV, [0], { nichtBewertetBestaetigt: true });
    const zweite = await a.planerVerbessernUebernehmen(VV, [0], { nichtBewertetBestaetigt: true });
    expect(zweite).toMatchObject({ ok: false, code: "laeuft" });
    expect((await a.planerVerbessernRueckgaengigListe("2026-12")).ok).toBe(true);
    expect(SPM.planerWegSenden.mock.calls.filter(([w]) => w === "planer-verbessern-uebernahme")).toHaveLength(1);
    los();
    expect((await erste).ok).toBe(true);
  });
});

describe("3. Die Liste rechnet im Hintergrund", () => {
  const FERTIG = { ok: true, zustand: "fertig", code: null, ergebnisStatus: 201, ergebnis: { ok: true, vorschlag: VV, aenderungen: [{ index: 0 }], ym: "2026-12" } };
  async function lauf(abrufe, o = {}) {
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    const { a } = aktionen();
    SPM.planerWegSenden = vi.fn(async () => antwort(202, { ok: true, auftragId: AUFTRAG, zustand: "wartet", ym: "2026-12" }));
    let i = 0;
    SPM.planerAuftragSenden = vi.fn(async (id, opt = {}) => (opt.abbrechen ? antwort(200, { ok: true }) : abrufe[Math.min(i++, abrufe.length - 1)]));
    const stand = [];
    const p = a.planerVerbessernErzeugen("2026-12", { fortschritt: (f) => stand.push(f.zustand) });
    await vi.advanceTimersByTimeAsync(o.ms || 20000);
    return { r: await p, stand };
  }
  it("202 → Abfragen → fertig: Erfolg mit Liste; der Fortschritt wird gemeldet", async () => {
    const { r, stand } = await lauf([antwort(200, { ok: true, zustand: "wartet", position: 2, fortschritt: null }), antwort(200, { ok: true, zustand: "laeuft", fortschritt: { phase: "verbessern" } }), antwort(200, FERTIG)]);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.daten.aenderungen).toHaveLength(1);
    expect(stand).toContain("wartet");
    expect(SPM.planerWegSenden.mock.calls[0]).toEqual(["planer-verbessern", { ym: "2026-12" }]);
  });
  it("eine Liste ohne Änderungen (200, aenderungen: []) ist ein Erfolg ohne Liste", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    const { a } = aktionen();
    SPM.planerWegSenden = vi.fn(async () => antwort(200, { ok: true, vorschlag: null, aenderungen: [], ym: "2026-12" }));
    const r = await a.planerVerbessernErzeugen("2026-12");
    expect(r).toMatchObject({ ok: true, daten: { vorschlag: null, aenderungen: [] } });
  });
  it("429 und 503 beim Abfragen beenden das Warten nicht; danach fertig", async () => {
    const { r } = await lauf([antwort(429, { ok: false, wartet: 2 }), antwort(503, { ok: false }), antwort(200, FERTIG)], { ms: 60000 });
    expect(r.ok, JSON.stringify(r)).toBe(true);
  });
  it("fehlgeschlagen (Planer nicht freigegeben, 409): Text der Kennung, nie der Servertext; veraltet: seit-vorschlag-geaendert; abgebrochen", async () => {
    let x = await lauf([antwort(200, { ok: true, zustand: "fehlgeschlagen", code: "planer-nicht-freigegeben", ergebnisStatus: 409, ergebnis: { ok: false, code: "planer-nicht-freigegeben", fehler: SERVERTEXT } })]);
    expect(x.r).toMatchObject({ ok: false, code: "planer-nicht-freigegeben", text: VORSCHLAG_FEHLER["planer-nicht-freigegeben"] });
    x = await lauf([antwort(200, { ok: true, zustand: "veraltet", code: "seit-vorschlag-geaendert" })]);
    expect(x.r).toMatchObject({ ok: false, code: "seit-vorschlag-geaendert" });
    x = await lauf([antwort(200, { ok: true, zustand: "abgebrochen" })]);
    expect(x.r).toMatchObject({ ok: false, code: "planer-abgebrochen" });
  });
  it("Abbrechen: planerBerechnungAbbrechen meldet dem Server den Abbruch, die Liste endet mit planer-abgebrochen", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
    const { a } = aktionen();
    SPM.planerWegSenden = vi.fn(async () => antwort(202, { ok: true, auftragId: AUFTRAG, zustand: "wartet" }));
    SPM.planerAuftragSenden = vi.fn(async (id, o = {}) => (o.abbrechen ? antwort(200, { ok: true }) : antwort(200, { ok: true, zustand: "laeuft", fortschritt: null })));
    const p = a.planerVerbessernErzeugen("2026-12");
    await vi.advanceTimersByTimeAsync(2000);
    await a.planerBerechnungAbbrechen();
    await vi.advanceTimersByTimeAsync(2000);
    expect(await p).toMatchObject({ ok: false, code: "planer-abgebrochen" });
    expect(SPM.planerAuftragSenden.mock.calls.some((c) => c[1] && c[1].abbrechen === true)).toBe(true);
  });
});

describe("4. Wege und Texte gleichen dem Server", () => {
  it("die Wege des Clients (src/speicher.js) enthalten alle VERBESSERN_WEGE des Servers", async () => {
    const q = await lies("src/speicher.js");
    const feld = q.slice(q.indexOf("const PLANER_WEGE_CLIENT"), q.indexOf("]);", q.indexOf("const PLANER_WEGE_CLIENT")));
    for (const w of VERBESSERN_WEGE) expect(feld, w).toContain(`"${w}"`);
    expect(VERBESSERN_WEGE).toContain("planer-verbessern-rueckgaengig-liste");
  });
  it("jede Kennung der Statustabelle des Verbessern-Servers hat einen Text; keine Rohkennung im Text", async () => {
    const q = await lies("server/lib/planer-verbessern-aktion.mjs");
    const tabelle = q.slice(q.indexOf("const STATUS = Object.freeze({"), q.indexOf("const statusVon"));
    const codes = [...tabelle.matchAll(/"([a-z]+(?:-[a-z]+)*)":\s*\d{3}/g)].map((x) => x[1]);
    expect(codes.length).toBeGreaterThan(40);
    expect(codes.filter((c) => !Object.hasOwn(VORSCHLAG_FEHLER, c))).toEqual([]);
    for (const c of codes) expect(planerWegFehler(409, { code: c }).text, c).toBe(VORSCHLAG_FEHLER[c]);
  });
  it("jeder Grund und jede Rangstufe des Servers hat einen Text", () => {
    expect(VERBESSERN_GRUENDE.filter((g) => !Object.hasOwn(VERBESSERN_GRUND, g))).toEqual([]);
    const m = { personen: [{ id: "p1", vorname: "A", nachname: "B" }], dienstarten: [{ id: "d1", name: "Früh" }] };
    const z = verbessernZeilen(m, [{ index: 0, datum: "2026-12-01", dienstId: "d1", vonPersonId: "p1", nachPersonId: "p1", grund: "ruhezeit", wirkung: { vorher: {}, nachher: {} } }]);
    expect(z[0].wirkung.map((s) => s.stufe)).toEqual([...VERBESSERN_RANGFOLGE]);
  });
});

describe("5. Anzeigehilfen", () => {
  const m = { personen: [{ id: "zq-person-7", vorname: "Anna", nachname: "Alt" }, { id: "zq-person-9", vorname: "Bert", nachname: "Bau" }],
    dienstarten: [{ id: "zq-dienst-F", name: "Frühdienst" }] };
  const W = (g, n) => ({ vorher: { gesetz: g, qualifikation: 0, besetzung: 0, muss: 0, soll: null, verteilung: null }, nachher: { gesetz: n, qualifikation: 0, besetzung: 0, muss: 0, soll: null, verteilung: null } });
  it("Zeilen: Namen aus dem Bestand, nach Tag sortiert, unbrauchbare Einträge fehlen; Grund als Text; Wirkung je Stufe, nicht Bewertetes als solches", () => {
    const z = verbessernZeilen(m, [
      { index: 1, typ: "ersetzen", datum: "2026-12-11", dienstId: "zq-dienst-F", vonPersonId: "zq-person-9", nachPersonId: "zq-person-7", grund: "unbekannter-grund", wirkung: W(2, 1) },
      { index: 0, typ: "ersetzen", datum: "2026-12-10", dienstId: "zq-dienst-F", vonPersonId: "zq-person-7", nachPersonId: "zq-person-9", grund: "ruhezeit", wirkung: W(1, 0) },
      { index: "x", datum: "2026-12-12" }, { index: 2, datum: "kaputt" }, null, "text"]);
    expect(z.map((x) => [x.index, x.datum, x.vonName, x.nachName, x.dienstName])).toEqual([[0, "2026-12-10", "Anna Alt", "Bert Bau", "Frühdienst"], [1, "2026-12-11", "Bert Bau", "Anna Alt", "Frühdienst"]]);
    expect(z[0].grundText).toBe(VERBESSERN_GRUND.ruhezeit);
    expect(z[1].grundText).toBe("Grund nicht bewertbar.");
    expect(z[0].wirkung.map((s) => `${s.name}: ${verbessernWirkungText(s)}`)).toEqual(["Gesetzliche Vorgaben: 1 → 0", "Qualifikation: 0 → 0", "Besetzung: 0 → 0", "Verbindliche Regeln: 0 → 0",
      "Sollregeln: nicht bewertet", "Verteilung: nicht bewertet"]);
    for (const x of z) expect(JSON.stringify(x)).not.toMatch(/zq-person|zq-dienst|ruhezeit/);
    expect(verbessernZeilen(m, null)).toEqual([]);
  });
  it("Nicht-Bewertetes: Texte je Kennung, Unbekanntes allgemein (nie die Rohkennung)", () => {
    expect(verbessernNichtBewertetTexte(["ausgleichszeitraum", "wunsch", "neu-vom-server"]).join("|")).not.toContain("neu-vom-server");
    expect(verbessernNichtBewertetTexte(["wunsch"])).toEqual(["Wünsche der Beschäftigten"]);
    expect(verbessernNichtBewertetTexte(undefined)).toEqual([]);
  });
  it("Warnung der Rücknahme: Zahlen je Stufe, `befunde: null` ist nicht bewertbar, Besetzung wie beim Planvorschlag; Ausgleichszeitraum und Wunsch immer nicht bewertet", () => {
    const w = verbessernWarnungAnzeige({ befunde: { gesetz: 1, qualifikation: 0, muss: 2, sonstige: 0, nichtBewertbar: 1 }, unterbesetzt: [{ datum: "2026-12-10", dienstId: "zq-dienst-F", fehlt: 1, qualFehlt: false }],
      vollstaendigBewertbar: false, nichtBewertet: [] }, m);
    expect(w.befunde.gesamt).toBe(4);
    expect(w.befunde.zeilen.find((z) => z.name === "Verbindliche Regeln").anzahl).toBe(2);
    expect(w.unterbesetzt).toMatchObject({ zustand: "luecken", zeilen: [{ dienstName: "Frühdienst", fehlt: 1 }] });
    expect(w.nichtBewertet).toEqual(["Der Ausgleichszeitraum nach dem Arbeitszeitgesetz (Durchschnitt über mehrere Monate)", "Wünsche der Beschäftigten"]);
    for (const roh of [null, undefined, {}, { befunde: null, unterbesetzt: null }, { befunde: { gesetz: -1 }, unterbesetzt: "x" }, { befunde: { gesetz: 1.5, qualifikation: 0, muss: 0, sonstige: 0, nichtBewertbar: 0 } }]) {
      const x = verbessernWarnungAnzeige(roh, m);
      expect([x.befunde, x.unterbesetzt.zustand], JSON.stringify(roh)).toEqual([null, "nicht_bewertbar"]);
    }
    expect(verbessernWarnungAnzeige({ befunde: { gesetz: 0, qualifikation: 0, muss: 0, sonstige: 0, nichtBewertbar: 0 }, unterbesetzt: [] }, m).befunde.gesamt).toBe(0);
  });
});
