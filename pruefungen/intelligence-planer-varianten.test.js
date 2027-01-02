/* ==========================================================================
   54-F13 — VARIANTENVERGLEICH IN DER ANTWORT DES PLANVORSCHLAGS (Server-Verdrahtung)
   POST /api/planer-vorschlag { ym, varianten: true } rechnet zusätzlich die Varianten „wunschnah“ und „stabil“ (Plan 7.4) im Planer-Faden und liefert zu
   jeder den Erfüllungsbericht (`varianten: [{ schluessel, bericht, berichtGrund }]`). Ohne `varianten` oder mit `false`: genau der bisherige Lauf, die bisherige
   Antwort (kein weiteres Feld, keine zusätzlichen Planläufe). Übernommen werden kann nur der Vorschlag selbst; die Varianten werden nicht gehalten.
   Nur synthetische Daten, Uhr fest (nur Date); der Planer-Schalter wie in intelligence-planer-bericht-aktion.test.js.
   Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-planer-varianten.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { nachAuftrag } from "./hilfen/planer-auftrag-pruefung.mjs";

vi.mock("../server/lib/engine/planer.mjs", async (original) => {
  const o = /** @type {any} */ (await original());
  return { ...o, get PLANER_AN() { return globalThis.__planerFreiPruefung === true; },
    planerEinstieg: (...a) => { globalThis.__planerLaeufe = (globalThis.__planerLaeufe || 0) + 1; return o.planerEinstieg(...a); } };
});
/* B-4 Schritt 2: gerechnet wird im Prüfprozess statt im Faden (Ersatz des Pools, pruefungen/hilfen/planer-auftrag-pruefung.mjs), damit Zähler und
   untergeschobene Ergebnisse oben wirken; den echten Faden samt Schnittstelle prüft pruefungen/intelligence-planer-auftrag.test.js. */
vi.mock("../server/lib/planer-rechenpool.mjs", async (original) => {
  const o = /** @type {any} */ (await original());
  const h = await import("./hilfen/planer-auftrag-pruefung.mjs");
  return { ...o, rechenpoolErzeugen: (e) => h.rechenpoolImFaden(e) };
});

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const T0 = "2026-11-27T10:00:00.000Z";
const YM = "2026-12";
const WIRT = "127.0.0.1:3000";
const st = { am: T0, vonRolle: "leitung" };
const FREI = Object.freeze({ betrieb: { an: true, ...st }, betriebsratFrage: { antwort: "nein", ...st }, planerSchalter: { an: true, ...st } });
const frei = (an) => { globalThis.__planerFreiPruefung = an; };
const laeufe = () => globalThis.__planerLaeufe || 0;

let wurzel, S, nr = 0, raumNr = 0, echterBericht;
/** Aufrufe des Berichts: { mandant, ym, status } je Aufruf. */
const AUFRUFE = [];
const zaehlen = (ersatz) => (m, e) => { AUFRUFE.push({ mandant: m && m.id, ym: e && e.ym, status: e && e.status }); return ersatz ? ersatz(m, e) : echterBericht(m, e); };

beforeAll(async () => {
  vi.useFakeTimers({ now: new Date(T0), toFake: ["Date"] });
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-f13var-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 1000000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  echterBericht = /** @type {any} */ (await vi.importActual("../server/lib/engine/erfuellungsbericht.mjs")).erfuellungsbericht;
  S = { laden: () => getStore({ name: "centric", consistency: "strong" }), daten: (await import("../server/funktionen/daten.mjs")).default,
    B: await import("../server/lib/bestand.mjs"), G: await import("../server/lib/gestalt.mjs"), sitzungAnlegen: (await import("../server/lib/sitzungen.mjs")).sitzungAnlegen,
    A: await import("../server/lib/planer-aktion.mjs") };
}, 180000);
afterAll(async () => {
  await (await import("../server/lib/planer-auftrag.mjs")).planerAuftraegeSchliessen();
  vi.useRealTimers();
  frei(false);
  if (S) S.A._pruefhaken.bericht = null;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});
afterEach(() => {
  S.A._pruefhaken.bericht = null;
  AUFRUFE.length = 0;
  vi.setSystemTime(new Date(T0));
  frei(false);
});

/* ---------------------------------- Betrieb ---------------------------------- */
const STAB = [["l1", "leitung"], ["l2", "leitung"], ["pl1", "planer"], ["s1", "subplaner"], ["a1", "mitarbeiter"], ["b1", "betriebsrat"], ["k1", "kunde"]];
/** Kleiner Betrieb: vier planbare Personen; `fruehBedarf` Personen je Tag im Frühdienst. */
/* Bedarf über der Zahl aller Personen des Betriebs (vier planbare und sieben im Stab): bleibt offen, gleich wie viele Dienste eine Person
   bekommen darf. Bis zur Soll-orientierten Höchstzahl des Planvorschlags (planer.mjs, `sollOrientiert`) genügte 6, weil jede Person
   höchstens drei Dienste bekam; jetzt füllt der Vorschlag bis zum Monatssoll. */
const BEDARF_ZU_HOCH = 12;
function bestandFuer(id = "m1", { fruehBedarf = 1, verteilung = false, kleineGruppe = false } = {}) {
  const g = baueLeerenBetrieb({ name: "T", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" });
  const m = g.mandanten[0];
  m.id = id;
  m.status = "aktiv";
  const e1 = m.einheiten[0].id;
  m.personen = [
    ...[1, 2, 3, 4].map((i) => ({ id: `p${i}`, vorname: "Vorname", nachname: `Zuname${i}`, eintritt: "2020-01-01", zugehoerigkeit: [{ einheitId: e1, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] })),
    ...STAB.map(([pid, rolle]) => ({ id: pid, vorname: "Stab", nachname: `Stabname-${pid}`, rolle, status: "aktiv", wochenstunden: 40, bereich: rolle === "subplaner" ? e1 : "ALLE", qualifikationen: [] })),
  ];
  m.dienstarten = m.dienstarten.map((d) => (d.id === "F" ? { ...d, mindest: { mo_do: fruehBedarf, fr: fruehBedarf, sa: fruehBedarf, so: fruehBedarf } } : d));
  m.einstellungen = { ...m.einstellungen, kiSteuerung: structuredClone(FREI) };
  /* Bestandsvorgabe in der Form des Bestands: nur `regelart`, kein `typ` (die Planungsreife liest `regelart`; Fix #619). */
  if (verteilung) m.vorgaben = [{ id: "vt-1", name: "Nächte gleichmäßig", regelart: "verteilungsregel", parameter: { groesse: "nachtdienste", maxAbweichung: 1 }, geltung: { art: "betrieb" },
    staerke: "soll", prioritaet: 1, status: "aktiv", grundlage: { art: "hausregel" }, bezug: "monat" }];
  /* Kleine Gruppe: nur zwei Personen im Schichtdienst (die übrigen zählen nicht zur Vergleichsgruppe). */
  if (kleineGruppe) m.personen = m.personen.map((p) => (p.id === "p1" || p.id === "p2" ? p : { ...p, imSchichtdienst: false }));
  m.abweichungen = { ...(m.abweichungen || {}), "p4|2026-12-20": "-" };
  m.angeheftet = { "p4|2026-12-20": { am: T0, vonRolle: "leitung" } };
  g.version = 9;
  return g;
}
const SITZ = { LT: ["l1", "leitung"], LT2: ["l2", "leitung"], PL: ["pl1", "planer"], SV: ["s1", "subplaner"], MA: ["a1", "mitarbeiter"], BR: ["b1", "betriebsrat"],
  KD: ["k1", "kunde"], DLT: ["l1", "leitung", true], DPL: ["pl1", "planer", true] };
async function raum(o = {}) {
  const name = `f13var-${++raumNr}`;
  const g = o.bestand || bestandFuer(o.id || "m1", o);
  await S.B.bestandSchreiben(S.laden(), name, S.G.personenAngleichen(g), { durch: "Pruefung" });
  const r = { name, t: {}, mid: g.mandanten[0].id, einheit: g.mandanten[0].einheiten[0].id };
  for (const [k, [person, rolle, demo]] of Object.entries(SITZ))
    r.t[k] = (await S.sitzungAnlegen({ bestand: r.name, name: `Stab ${person}`, rolle, person, betrieb: 0, mandantId: r.mid, einheit: rolle === "subplaner" ? r.einheit : null,
      ...(demo ? { demo: true } : {}) }, 30 * 24 * 3600 * 1000)).token;
  return r;
}
async function anfrage(pfad, { rumpf, token, get = false } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.83.${Math.floor(nr / 250) % 250}.${nr % 250}`, "content-type": "application/json" };
  if (token) kopf.authorization = `Bearer ${token}`;
  if (get) delete kopf["content-type"];
  const a = await S.daten(new Request(`http://${WIRT}${pfad}`, get ? { method: "GET", headers: kopf } : { method: "POST", headers: kopf, body: JSON.stringify(rumpf === undefined ? {} : rumpf) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
const post = async (weg, rumpf, token) => { const a = await anfrage(`/api/${weg}`, { token, rumpf }); return weg === "planer-vorschlag" ? nachAuftrag((p, o) => anfrage(p, { ...o, get: true }), a, token) : a; };
const vorschlag = (r, token = r.t.LT, ym = YM) => post("planer-vorschlag", { ym }, token);
const lesen = (name) => S.B.bestandLesenStreng(S.laden(), name);
const abdruck = async (name) => { const l = await lesen(name); return JSON.stringify({ stand: l.stand, bestand: l.bestand }); };

const RANG = ["gesetz", "qualifikation", "besetzung", "muss", "soll", "verteilung", "wunsch"];
const personenVon = async (name) => (await lesen(name)).bestand.mandanten[0].personen;
const verboten = (x, personen) => {
  const roh = JSON.stringify(x);
  for (const p of personen) for (const w of [p.id, p.vorname, p.nachname].filter(Boolean)) expect(roh.includes(`"${w}"`), `Wert ${w}`).toBe(false);
  expect(roh).not.toMatch(/prozent|score|punkte|personId|\|/i);
};

describe("F13 Variantenvergleich über POST /api/planer-vorschlag", { timeout: 300000 }, () => {
  it("ohne `varianten`: bisherige Antwort, ein Planlauf; `varianten: false` ebenso", async () => {
    const r = await raum();
    frei(true);
    const n0 = laeufe();
    const v = await vorschlag(r);
    expect(v.status).toBe(201);
    expect(laeufe() - n0).toBe(1);
    expect(Object.keys(v)).not.toContain("varianten");
    const n1 = laeufe();
    const f = await post("planer-vorschlag", { ym: YM, varianten: false }, r.t.LT);
    expect(f.status).toBe(201);
    expect(laeufe() - n1).toBe(1);
    expect(Object.keys(f)).not.toContain("varianten");
  });

  it("mit `varianten: true`: wunschnah und stabil mit je einem schemageprüften Bericht, Vorschlag und Bericht des Vorschlags unverändert", async () => {
    const r = await raum();
    frei(true);
    const ohne = await vorschlag(r);
    const n0 = laeufe();
    const v = await post("planer-vorschlag", { ym: YM, varianten: true }, r.t.LT);
    expect(v.status, JSON.stringify(v).slice(0, 300)).toBe(201);
    expect(laeufe() - n0).toBe(1);   // der Einstieg läuft einmal; die Varianten rechnet er selbst
    expect(v.varianten.map((x) => x.schluessel)).toEqual(["wunschnah", "stabil"]);
    for (const x of v.varianten) {
      expect(Object.keys(x).sort()).toEqual(["bericht", "berichtGrund", "schluessel"]);
      expect(x.berichtGrund).toBeNull();
      expect(x.bericht).toMatchObject({ ok: true, ym: YM });
      expect(x.bericht.kategorien.map((k) => k.kategorie)).toEqual(RANG);
    }
    /* Der Vorschlag selbst ist derselbe wie ohne Vergleich (gleicher Startwert, gleiche Einteilungen und derselbe Bericht). */
    expect(v.eintraege).toEqual(ohne.eintraege);
    expect(v.bericht).toEqual(ohne.bericht);
    expect(v.offen).toBe(ohne.offen);
    verboten(v.varianten, await personenVon(r.name));
  });

  it("ungültige Angabe: 400 ohne Rechnung; fremde Felder weiter abgewiesen; Rechte wie beim Vorschlag", async () => {
    const r = await raum();
    frei(true);
    const n0 = laeufe();
    for (const rumpf of [{ ym: YM, varianten: "ja" }, { ym: YM, varianten: 1 }, { ym: YM, varianten: null }, { ym: YM, alternativen: true }, { ym: YM, bericht: {} }]) {
      const a = await anfrage("/api/planer-vorschlag", { token: r.t.LT, rumpf });
      expect(a.status, JSON.stringify(rumpf)).toBe(400);
    }
    for (const t of ["MA", "BR", "KD", "DLT"]) {
      const a = await anfrage("/api/planer-vorschlag", { token: r.t[t], rumpf: { ym: YM, varianten: true } });
      expect([401, 403], t).toContain(a.status);
    }
    expect(laeufe() - n0).toBe(0);
  });

  it("Notschalter: Planer aus ⇒ keine Varianten, nichts gerechnet", async () => {
    const r = await raum();
    frei(false);
    const n0 = laeufe();
    const a = await anfrage("/api/planer-vorschlag", { token: r.t.LT, rumpf: { ym: YM, varianten: true } });
    expect(a.status).toBeGreaterThanOrEqual(400);
    expect(a.varianten).toBeUndefined();
    expect(laeufe() - n0).toBe(0);
  });

  it("die Varianten werden nicht gehalten: der Bestand bleibt unverändert", async () => {
    const r = await raum();
    frei(true);
    const vorher = await abdruck(r.name);
    const v = await post("planer-vorschlag", { ym: YM, varianten: true }, r.t.LT);
    expect(v.status).toBe(201);
    expect(await abdruck(r.name)).toBe(vorher);
  });

  it("ein Fehler im Bericht einer Variante verwirft weder die andere noch den Vorschlag", async () => {
    const r = await raum();
    frei(true);
    let n = 0;
    S.A._pruefhaken.bericht = (m, e) => { n += 1; return n === 1 ? echterBericht(m, e) : { ok: false, grund: "aufwand" }; };
    const v = await post("planer-vorschlag", { ym: YM, varianten: true }, r.t.LT);
    expect(v.status).toBe(201);
    expect(v.vorschlag).toMatch(/^pv-/);
    expect(v.bericht).toMatchObject({ ok: true });
    expect(v.varianten.map((x) => x.schluessel)).toEqual(["wunschnah", "stabil"]);
    expect(v.varianten.every((x) => x.bericht === null && x.berichtGrund === "aufwand")).toBe(true);
  });
});
