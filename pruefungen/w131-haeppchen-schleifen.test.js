/* ==========================================================================
   W131 — Teil-PUT in Häppchen, Schritt 2 (docs/acc45/TEILPUT-STUFE2.md, Variante A)

   Die großen Schleifen der Schreibkette (Stempelprüfung samt stempelSichern, Gestalt, Zerlegen und Abdruck beim
   Schreiben, Zusammensetzen und Abdruck beim Lesen, Versionen der Antwort) laufen als Schritte-Generator; der Läufer
   inHaeppchen (server/lib/nachgeben.mjs) gibt die Ereignisschleife nach einem Zeitbudget frei, nicht nach Anzahl.
   Geprüft wird:

   1. Gleichwertigkeit: Die Schritte-Fassungen liefern dasselbe wie die bisherige Fassung (Stand W128, hier als
      Referenz abgeschrieben) — Schlüsselfolge eingeschlossen, auch für ungewöhnliche Schlüssel (__proto__, ohne
      Datum, mit Trennern) und das späte Feld. Mit und ohne Pause (Budget 0 bzw. unendlich) dasselbe Ergebnis.
   2. Zeitbudget: Budget 0 gibt bei jedem angebotenen Schritt frei, ein großes Budget nie.
   3. Ende zu Ende: Während eines Teil-PUT auf einem großen Bestand bleibt keine Lücke der Ereignisschleife über
      der Grenze (gemessen W128: 250–265 ms bei 120 × 24, rot; W131: rund 50 ms).

   Raumsperre, Nebenläufigkeit und byte-gleiche Antworten mit und ohne Freigabe: pruefungen/w128-teilput-haeppchen.test.js.
   Aufruf: npx vitest run pruefungen/w131-haeppchen-schleifen.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { synchron, inHaeppchen, haeppchenUhr, TAKT } from "../server/lib/nachgeben.mjs";
import * as S from "../server/lib/scherben.mjs";
import * as T from "../server/lib/teilweg.mjs";
import { laengeGeprueftSchritteFuerPruefung } from "../server/lib/gestalt.mjs";
import { bestandErzeugen, monateBis } from "../werkzeug/wp48-messung.mjs";
import { lueckenMesser, kleinsteLuecke, rechenzeitMs } from "./hilfen/schleifenluecke.mjs";

/* ------------------------------------------------------------------ Referenz: die Fassungen vor W131 (Stand W128) */
const MONATSFELDER = S.MONATSFELDER;
const SPAETE = new Set(["istEingefroren", "entwurfAbweichungen"]);
const altZerlegen = (bestand) => {
  const scherben = new Map();
  if (!bestand || !Array.isArray(bestand.mandanten)) return { kern: bestand, scherben };
  const kern = { ...bestand, mandanten: bestand.mandanten.map((m) => {
    if (!m || typeof m !== "object") return m;
    const rest = { ...m };
    for (const feld of MONATSFELDER) {
      const inhalt = m[feld];
      if (!inhalt || typeof inhalt !== "object") continue;
      rest[feld] = {};
      for (const [k, v] of Object.entries(inhalt)) {
        const monat = S.monatVon(k);
        if (!monat) { rest[feld][k] = v; continue; }
        const id = `${m.id}::${monat}`;
        if (!scherben.has(id)) scherben.set(id, { mandantId: m.id, monat, felder: Object.fromEntries(MONATSFELDER.map((f) => [f, {}])) });
        scherben.get(id).felder[feld][k] = v;
      }
    }
    return rest;
  }) };
  return { kern, scherben };
};
const altZusammensetzen = (kern, liste) => {
  if (!kern || !Array.isArray(kern.mandanten)) return kern;
  const je = new Map();
  for (const s of liste || []) { if (!s || !s.mandantId) continue; if (!je.has(s.mandantId)) je.set(s.mandantId, []); je.get(s.mandantId).push(s); }
  return { ...kern, mandanten: kern.mandanten.map((m) => {
    if (!m || typeof m !== "object") return m;
    const meine = je.get(m.id);
    if (!meine || !meine.length) return m;
    const zusammen = { ...m };
    for (const feld of MONATSFELDER) {
      if (SPAETE.has(feld) && !(feld in m) && !meine.some((s) => s.felder && s.felder[feld] && Object.keys(s.felder[feld]).length)) continue;
      const ziel = { ...(m[feld] || {}) };
      for (const s of meine) Object.assign(ziel, (s.felder || {})[feld] || {});
      zusammen[feld] = ziel;
    }
    return zusammen;
  }) };
};
const altSchluesselText = (k) => (!/[,="\r\n]/.test(k) && !k.startsWith("~") && k.split("|").length <= 2 ? k : `~${JSON.stringify(k)}`);
const altAbdruckText = (scherbe) => {
  if (!scherbe) return "";
  const teile = [];
  for (const feld of MONATSFELDER) {
    const inhalt = (scherbe.felder || {})[feld] || {};
    const schluessel = Object.keys(inhalt).sort();
    if (!schluessel.length && SPAETE.has(feld)) continue;
    teile.push(`${feld}:${schluessel.length}:` + schluessel.map((k) => `${altSchluesselText(k)}=${JSON.stringify(inhalt[k])}`).join(","));
  }
  return teile.join("|");
};
const altAbdruck = (s) => (s ? createHash("sha256").update(altAbdruckText(s)).digest("hex").slice(0, 32) : "");
const TEXT_MAX = 100_000;
const altLaenge = (wert, tiefe = 0, pfad = "") => {
  if (tiefe > 12) return null;
  if (typeof wert === "string") return wert.length > TEXT_MAX
    ? { ok: false, feld: pfad || "text", grund: `Ein Feld trägt ${wert.length} Zeichen — höchstens ${TEXT_MAX} sind vorgesehen.` } : null;
  if (Array.isArray(wert)) {
    for (let i = 0; i < Math.min(wert.length, 1000); i++) { const f = altLaenge(wert[i], tiefe + 1, `${pfad}[${i}]`); if (f) return f; }
    return null;
  }
  if (wert && typeof wert === "object") {
    for (const [k, v] of Object.entries(wert)) { const f = altLaenge(v, tiefe + 1, pfad ? `${pfad}.${k}` : k); if (f) return f; }
  }
  return null;
};

/* Gleich heißt: dasselbe JSON (mit Schlüsselfolge) und dieselben eigenen Schlüssel. */
const text = (x) => JSON.stringify(x, (k, v) => (v instanceof Map ? [...v] : v));

/** Ein Bestand mit ungewöhnlichen Schlüsseln — aus JSON, damit „__proto__“ ein eigener Schlüssel ist. */
function sonderbestand() {
  const b = bestandErzeugen(14, monateBis("2026-11", 4));
  const m = b.mandanten[0];
  const zusatz = { "ohneDatum": "y", "p1|2026-10-05,b=1": "F", "~p2|2026-09-01": "S", "a|b|2026-11-01": "N" };
  m.abweichungen = { ...m.abweichungen, ...zusatz };
  m.erfassung = { ...m.erfassung, "p3|2026-10-02": { start: "06:00", ende: "14:00", bestaetigt: true, notiz: "a,b=c|d" } };
  m.istEingefroren = { "p4|2026-10-03": true };
  const text0 = JSON.stringify(b).replace('"ohneDatum":"y"', '"__proto__":"x","ohneDatum":"y"');
  return JSON.parse(text0);
}

/** Lässt einen Generator laufen und zählt die Freigaben (setImmediate-Zähler). */
async function mitZaehler(arbeit) {
  let n = 0, laeuft = true;
  const tick = () => { n += 1; if (laeuft) setImmediate(tick); };
  setImmediate(tick);
  await new Promise((r) => setImmediate(r));
  const vor = n;
  const erg = await arbeit();
  laeuft = false;
  return { erg, ticks: n - vor };
}

describe("W131 Gleichwertigkeit der Schritte-Fassungen", () => {
  const b = sonderbestand();
  it("Testbestand trägt die Sonderfälle", () => {
    expect(Object.prototype.hasOwnProperty.call(b.mandanten[0].abweichungen, "__proto__")).toBe(true);
    expect(Object.keys(b.mandanten[0].abweichungen).length).toBeGreaterThan(100);
    expect(Object.keys(b.mandanten[0].erfassung).length).toBeGreaterThan(TAKT);
  });
  it("zerlegen, scherbenKennungen, zusammensetzen wie bisher (mit und ohne Pause)", async () => {
    const alt = altZerlegen(b);
    expect(text(S.zerlegen(b))).toBe(text(alt));
    expect(text(await inHaeppchen(S.zerlegenSchritte(b), { budgetMs: 0 }))).toBe(text(alt));
    expect([...await inHaeppchen(S.scherbenKennungenSchritte(b), { budgetMs: 0 })]).toEqual([...alt.scherben.keys()]);
    const liste = [...alt.scherben.values()];
    const zAlt = altZusammensetzen(alt.kern, liste);
    expect(text(S.zusammensetzen(alt.kern, liste))).toBe(text(zAlt));
    expect(text(await inHaeppchen(S.zusammensetzenSchritte(alt.kern, liste), { budgetMs: 0 }))).toBe(text(zAlt));
  });
  it("Abdruck: stückweise gehasht = Hash über den bisherigen Text", async () => {
    const { scherben } = altZerlegen(b);
    expect(scherben.size).toBeGreaterThan(3);
    for (const s of scherben.values()) {
      expect(S.abdruckText(s)).toBe(altAbdruckText(s));
      expect(S.abdruck(s)).toBe(altAbdruck(s));
      expect(await inHaeppchen(S.abdruckSchritte(s), { budgetMs: 0 })).toBe(altAbdruck(s));
    }
    /* Leere und späte Felder: ein spätes leeres Feld fehlt im Text. */
    const leer = { mandantId: "m", monat: "2026-01", felder: Object.fromEntries(MONATSFELDER.map((f) => [f, {}])) };
    expect(synchron(S.abdruckSchritte(leer))).toBe(altAbdruck(leer));
    expect(synchron(S.abdruckSchritte(null))).toBe("");
  });
  it("Längenprüfung (Gestalt): derselbe erste Befund, dieselbe Tiefengrenze", () => {
    const lang = "x".repeat(TEXT_MAX + 1);
    const faelle = [b, { a: [1, { b: lang }], c: lang }, { a: Array.from({ length: 1200 }, (_, i) => (i === 1100 ? lang : "k")) },
      { t: { u: { v: { w: { x: { y: { z: { a: { b: { c: { d: { e: { f: lang } } } } } } } } } } } } },
      { t: { u: { v: { w: { x: { y: { z: { a: { b: { c: { d: { e: lang } } } } } } } } } } } },
      JSON.parse(`{"__proto__":{"q":"${lang}"}}`), lang, null, 5];
    for (const f of faelle) expect(synchron(laengeGeprueftSchritteFuerPruefung(f))).toEqual(altLaenge(f));
  });
  it("Versionen der Antwort (Teilweg) wie bisher", async () => {
    const m = b.mandanten[0];
    const sync = T.teileVersionen(b, m.id);
    expect(Object.keys(sync).some((k) => k.endsWith("::2026-10"))).toBe(true);
    expect(await inHaeppchen(T.teileVersionenSchritte(b, m.id), { budgetMs: 0 })).toEqual(sync);
    const ber = { kern: ["personen"], monate: ["2026-10", "2031-01"] };
    expect(await inHaeppchen(T.beruehrteVersionenSchritte(b, m.id, ber), { budgetMs: 0 })).toEqual(T.beruehrteVersionen(b, m.id, ber));
    expect(T.beruehrteVersionen(b, m.id, ber)["m-lindenhof::2026-10"]).toBe(sync["m-lindenhof::2026-10"]);
  });
});

describe("W131 Freigabe nach Zeitbudget", () => {
  function* schritte(n) { let s = 0; for (let i = 0; i < n; i++) { s += i; yield; } return s; }
  it("Budget 0: jede angebotene Pause wird genommen; großes Budget: keine", async () => {
    const a = await mitZaehler(() => inHaeppchen(schritte(40), { budgetMs: 0 }));
    expect(a.erg).toBe(780);
    expect(a.ticks).toBeGreaterThanOrEqual(40);
    const b = await mitZaehler(() => inHaeppchen(schritte(40), { budgetMs: 1e9 }));
    expect(b.erg).toBe(780);
    expect(b.ticks).toBe(0);
    expect(synchron(schritte(40))).toBe(780);
  });
  it("nach Zeit: eine Pause etwa je Budget, nicht je Schritt", async () => {
    function* langsam() { for (let i = 0; i < 30; i++) { const t = performance.now(); while (performance.now() - t < 1) { /* 1 ms Arbeit */ } yield; } return "fertig"; }
    const beginn = performance.now();
    const r = await mitZaehler(() => inHaeppchen(langsam(), { budgetMs: 10 }));
    const dauer = performance.now() - beginn;
    expect(r.erg).toBe("fertig");
    expect(r.ticks).toBeGreaterThanOrEqual(1);
    /* Jede Pause setzt ein volles Budget Wanduhr voraus — gilt auch, wenn die 1-ms-Schritte unter Last länger dauern. */
    expect(r.ticks).toBeLessThanOrEqual(Math.floor(dauer / 10));
    expect(r.ticks).toBeLessThan(30);
  });
  it("haeppchenUhr: gibt erst nach dem Budget frei", async () => {
    const weiter = haeppchenUhr({ budgetMs: 1e9 });
    const a = await mitZaehler(async () => { for (let i = 0; i < 20; i++) await weiter(); });
    expect(a.ticks).toBe(0);
    const sofort = haeppchenUhr({ budgetMs: 0 });
    const b = await mitZaehler(async () => { for (let i = 0; i < 20; i++) await sofort(); });
    expect(b.ticks).toBeGreaterThanOrEqual(20);
    expect(TAKT).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------ Ende zu Ende */
const WIRT = "127.0.0.1:3000";
let wurzel, daten, B, G, sitzungAnlegen, store;
let nr = 0;
async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.131.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w131-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
});
afterAll(async () => {
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("W131 Ende zu Ende: keine lange Lücke der Ereignisschleife im Teil-PUT", () => {
  it("120 Personen × 24 Monate: größte Lücke unter 150 ms, Ergebnis gespeichert", async () => {
    const roh = bestandErzeugen(120, monateBis("2026-11", 24));
    for (const d of roh.mandanten[0].dienstarten) { d.mindest = { mo_do: 0, fr: 0, sa: 0, so: 0 }; d.mindestQual = {}; }
    const bestand = G.personenAngleichen(roh);
    const raum = "w131-gross";
    await B.bestandSchreiben(store, raum, bestand, { durch: "Pruefung" });
    const token = (await sitzungAnlegen({ bestand: raum, name: "L", rolle: "leitung", person: "p1", betrieb: 0,
      mandantId: bestand.mandanten[0].id, einheit: null }, 3600 * 1000)).token;
    const g = await anfrage("/api/bestand", { token });
    expect(g.status).toBe(200);
    const k = "p2|2027-03-10";   // nach dem erzeugten Zeitraum: keine Nachbardienste, keine Ruhezeitregel
    const teilPut = async (neu, alt) => {
      const messer = lueckenMesser();
      const r = await anfrage("/api/bestand/teile", { methode: "POST", token,
        rumpf: { format: 1, epoche: g.teile.epoche, zellen: [{ feld: "abweichungen", k, alt, neu }] } });
      const max = messer.ende();
      expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(200);
      return max;
    };
    /* Erster Lauf wärmt (JIT) und zählt nicht. Danach abwechselnd entfernen und setzen (jeder Lauf ändert etwas). */
    await teilPut("-", null);
    let belegt = true;
    const max = await kleinsteLuecke(150, async () => {
      const ms = belegt ? await teilPut(null, "-") : await teilPut("-", null);
      belegt = !belegt;
      return ms;
    });
    if (belegt) await teilPut(null, "-");
    const gespeichert = (await B.bestandLesenStreng(store, raum)).bestand.mandanten[0].abweichungen;
    expect(Object.prototype.hasOwnProperty.call(gespeichert, k)).toBe(false);
    expect(max, `größte Lücke ${Math.round(max)} ms`).toBeLessThan(150);
  }, 120000);
  it("die Messung erkennt einen Block: 200 ms Rechnen am Stück", async () => {
    const messer = lueckenMesser();
    await new Promise((r) => setImmediate(r));
    const beginn = rechenzeitMs() ?? performance.now();
    while ((rechenzeitMs() ?? performance.now()) - beginn < 200) { /* rechnen */ }
    await new Promise((r) => setImmediate(r));
    expect(messer.ende()).toBeGreaterThanOrEqual(150);
  });
});
