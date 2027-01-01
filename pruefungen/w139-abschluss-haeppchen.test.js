/* ==========================================================================
   W139: Monatsabschluss und Lesecache in Häppchen (docs/acc45/TEILPUT-STUFE2.md Abschnitt 7)

   1. Vorratskopie des Lesecaches (bestand.mjs mitLesecache): statt structuredClone am Stück die Kopie
      tiefKopieSchritte (lib/nachgeben.mjs) über inHaeppchen. Sie muss tief gleich bleiben (gegen structuredClone als
      Referenz, ohne Maske; Ränder: eigenes „__proto__", undefined, Lücken, geteilte Verweise, Zyklen, Map/Set/Date,
      Eingefrorenes, Klasseninstanzen). Unter der Raumsperre sieht kein Leser einen Halbzustand: gleichzeitige Leser
      derselben Sperre bekommen vollständige, voneinander unabhängige Bestände, und eine Bewegung der Platte während
      der Kopie führt nicht zu einem gemerkten Stand.
   2. abschliessenSchritte (monatsabschluss.mjs) mit istEinfrierenSchritte (isteinfrieren.mjs): alt gegen neu. Die
      Fassungen vor W139 liegen als eingefrorene Referenz unter pruefungen/hilfen/w139-alt/ (wie W134). Verglichen
      werden je Schritt die alte Funktion, die neue synchrone Fassung und die neue Schritte-Fassung im Läufer
      (inHaeppchen, Budget 0: Pause an jeder angebotenen Stelle) — tief gleich UND derselbe Text, nichts maskiert.
      Fälle: offene und abgeschlossene Vormonate, Jahresgrenze, Prüffälle, offene Anträge, Personen ohne Ist, ohne
      Eintritt, ausgetreten, Selbstfreigaben, Korrekturrevision (Freigabe fehlt, freigegeben, Vorschau, Folgemonate).
   3. Über den Handler (voller Weg und Stufe a): gespeichertes Ergebnis = alte Rechnung mit Kennung und Zeit der
      Antwort; ein Leser außerhalb der Sperre sieht nie einen Halbzustand; die Ereignisschleife bleibt frei.

   Aufruf: npx vitest run pruefungen/w139-abschluss-haeppchen.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { inHaeppchen, synchron, tiefKopieSchritte } from "../server/lib/nachgeben.mjs";
import * as NeuMA from "../server/lib/monatsabschluss.mjs";
import * as NeuIE from "../server/lib/isteinfrieren.mjs";
import * as AltMA from "./hilfen/w139-alt/monatsabschluss.mjs";
import * as AltIE from "./hilfen/w139-alt/isteinfrieren.mjs";
import { lueckenMesser, kleinsteLuecke } from "./hilfen/schleifenluecke.mjs";

const text = (x) => JSON.stringify(x === undefined ? "<undefined>" : x);
const kopie = (x) => JSON.parse(JSON.stringify(x));   // behält „__proto__" als eigenes Datenfeld

/* ------------------------------------------------------------------ 1. tiefe Kopie */

/** Zählt die Pausen eines Generators im Läufer mit Budget 0. */
async function mitPausen(it) {
  let pausen = 0;
  const zaehlend = (function* () { const r = yield* it; return r; })();
  const weiter = zaehlend.next.bind(zaehlend);
  zaehlend.next = (...a) => { pausen += 1; return weiter(...a); };
  const wert = await inHaeppchen(zaehlend, { budgetMs: 0 });
  return { wert, pausen: pausen - 1 };
}

describe("tiefKopieSchritte: tief gleich wie structuredClone", () => {
  it("Ränder: eigenes __proto__, undefined, Lücken, -0, NaN, Unicode, leere Sammlungen", async () => {
    const x = JSON.parse('{"__proto__":{"a":1},"b":[1,2,{"__proto__":null}],"c":"äöü😀\\ud800","d":{},"e":[]}');
    x.u = undefined; x.f = [1, undefined, 3]; x.n = -0; x.nan = NaN; x.inf = -Infinity;
    x.luecke = [1, , 3];
    for (const neu of [synchron(tiefKopieSchritte(x)), await inHaeppchen(tiefKopieSchritte(x), { budgetMs: 0 })]) {
      const ref = structuredClone(x);
      expect(neu).toStrictEqual(ref);
      expect(isDeepStrictEqual(neu, ref)).toBe(true);
      expect(text(neu)).toBe(text(ref));
      expect(Object.prototype.hasOwnProperty.call(neu, "__proto__")).toBe(true);
      expect(Object.getPrototypeOf(neu)).toBe(Object.prototype);
      expect(Object.getPrototypeOf(neu.__proto__)).toBe(Object.prototype);   // eigenes Feld, kein Prototyp
      expect(Object.is(neu.n, -0)).toBe(true);
      expect(1 in neu.luecke).toBe(false);
      expect("u" in neu).toBe(true);
      expect(neu).not.toBe(x);
      expect(neu.b).not.toBe(x.b);
    }
  });

  it("geteilte Verweise und Zyklen wie structuredClone; Map, Set, Date, Klasseninstanz, Eingefrorenes", () => {
    class Punkt { constructor() { this.x = 1; } }
    const geteilt = { g: [1, 2] };
    const x = { a: geteilt, b: geteilt, m: new Map([[geteilt, { v: 1 }], ["k", new Set([1, geteilt])]]),
      d: new Date("2026-12-05T10:00:00Z"), p: new Punkt(), eis: Object.freeze({ z: Object.freeze([1]) }) };
    x.selbst = x;
    const neu = synchron(tiefKopieSchritte(x));
    const ref = structuredClone(x);
    expect(neu).toStrictEqual(ref);
    expect(neu.a).toBe(neu.b);
    expect(neu.selbst).toBe(neu);
    expect([...neu.m.keys()][0]).toBe(neu.a);
    expect([...neu.m.get("k")][1]).toBe(neu.a);
    expect(neu.d).toBeInstanceOf(Date);
    expect(neu.d.getTime()).toBe(x.d.getTime());
    expect(Object.getPrototypeOf(neu.p)).toBe(Object.prototype);            // wie structuredClone: schlichtes Objekt
    expect(Object.isFrozen(neu.eis)).toBe(false);                            // wie structuredClone: nicht eingefroren
    neu.eis.z.push(2);
    expect(x.eis.z).toEqual([1]);
  });

  it("Funktionen und Symbole: derselbe Fehler wie structuredClone", () => {
    expect(() => structuredClone({ f() {} })).toThrow();
    expect(() => synchron(tiefKopieSchritte({ f() {} }))).toThrow();
    const s = Symbol("s");
    expect(synchron(tiefKopieSchritte({ [s]: 1, a: 2 }))).toStrictEqual(structuredClone({ [s]: 1, a: 2 }));
  });

  it("ganzer synthetischer Bestand: tief gleich, unabhängig, mit vielen Pausen", async () => {
    const W = await import("../werkzeug/wp48-messung.mjs");
    const b = W.bestandErzeugen(30, W.monateBis("2026-11", 12));
    const { wert, pausen } = await mitPausen(tiefKopieSchritte(b));
    expect(wert).toStrictEqual(structuredClone(b));
    expect(text(wert)).toBe(text(b));
    expect(pausen).toBeGreaterThan(1000);
    wert.mandanten[0].personen[0].nachname = "geändert";
    expect(b.mandanten[0].personen[0].nachname).not.toBe("geändert");
  });
});

/* ------------------------------------------------------------------ 2. alt gegen neu: Abschluss */

const HEUTE = "2026-12-05";
const JETZT = "2026-12-05T09:00:00.000Z";
const WER = { personId: "l1", name: "V L1", rolle: "leitung" };
const WER2 = { personId: "l2", name: "V L2", rolle: "leitung" };
const tagIm = (monat, d) => `${monat}-${String(d).padStart(2, "0")}`;
const stempel = (tag, start, ende, extra = {}) => ({ start, startAm: `${tag}T05:00:00.000Z`, ortStart: "Ohne Standortfreigabe erfasst",
  innerhalbStart: null, geprueftStart: false, ...(ende ? { ende, endeAm: `${tag}T13:00:00.000Z`, ortEnde: "Ohne Standortfreigabe erfasst",
    innerhalbEnde: null, geprueftEnde: false } : {}), ...extra });
const MONATE = ["2025-10", "2025-11", "2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08",
  "2026-09", "2026-10", "2026-11"];

/** Betrieb mit n Beschäftigten (über TAKT, damit Pausen angeboten werden) und Sonderfällen. */
function betrieb(n = 40) {
  const abweichungen = {}, einstempeln = {}, erfassung = {};
  const person = (id, extra = {}) => ({ id, vorname: "V", nachname: id.toUpperCase(), rolle: "mitarbeiter", bereich: "e1", status: "aktiv",
    geburtstag: "1985-01-01", wochenstunden: 39, eintritt: "2024-01-01", personalnummer: `9${id.replace(/\D/g, "").padStart(4, "0")}`,
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
  const personen = [person("l1", { rolle: "leitung", personalnummer: "8001" }), person("l2", { rolle: "leitung", personalnummer: "8002" })];
  for (let i = 0; i < n; i++) {
    const id = `a${i}`;
    personen.push(person(id, { ...(i % 7 === 0 ? { stundenuebertrag: i % 3 } : {}), ...(i % 5 === 0 ? { wochenstunden: 20 } : {}) }));
    for (const mon of MONATE) {
      for (const d of [3 + (i % 4), 10, 17 + (i % 3)]) {
        const t = tagIm(mon, d);
        abweichungen[`${id}|${t}`] = i % 4 === 1 ? "N" : "F";
        einstempeln[`${id}|${t}`] = stempel(t, "06:00", "14:00");
        erfassung[`${id}|${t}`] = { start: "06:00", ende: i % 3 ? "14:00" : "14:45", bestaetigt: i % 11 !== 3, grund: "" };
      }
      abweichungen[`${id}|${tagIm(mon, 24)}`] = "F";   // geplant, ohne Ist
    }
  }
  /* Sonderfälle: ohne Ist (nur Person), neu im Juni, ausgetreten Ende August, ohne Eintritt mit Stempeln. */
  personen.push(person("ohneist"), person("neu", { eintritt: "2026-06-15" }), person("aus", { austritt: "2026-08-31" }),
    person("ohneeintritt", { eintritt: "" }));
  for (const mon of MONATE) for (const pid of ["neu", "aus", "ohneeintritt"]) {
    const t = tagIm(mon, 12);
    abweichungen[`${pid}|${t}`] = "F"; einstempeln[`${pid}|${t}`] = stempel(t, "06:00", "14:00");
    erfassung[`${pid}|${t}`] = { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" };
  }
  /* März: unvollständiger Stempel. Nachtdienst über den Jahreswechsel. Selbstfreigaben im November. */
  einstempeln["a2|2026-03-20"] = stempel("2026-03-20", "06:00", null); abweichungen["a2|2026-03-20"] = "F";
  abweichungen["a1|2025-12-31"] = "N";
  einstempeln["a1|2025-12-31"] = stempel("2025-12-31", "22:00", "06:00", { startAm: "2025-12-31T21:00:00.000Z", endeAm: "2026-01-01T05:00:00.000Z" });
  erfassung["a1|2025-12-31"] = { start: "22:00", ende: "06:00", bestaetigt: true, grund: "" };
  einstempeln["a3|2026-11-10"].korrekturen = [{ selbstfreigabe: true, am: "2026-11-11T08:00:00.000Z" }];
  einstempeln["a4|2026-11-10"].korrekturen = [{ selbstfreigabeMoeglich: true, am: "2026-11-11T08:00:00.000Z" }];
  abweichungen["ohne-datum"] = "F";
  return kopie({ id: "m1", name: "Haus m1", einheiten: [{ id: "e1", name: "WB 1" }], einstellungen: { ruhezeit: 11 },
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 }],
    personen, abweichungen, abwesenheiten: [{ id: "u1", personId: "a1", art: "urlaub", von: "2026-04-20", bis: "2026-04-24" },
      { id: "k1", personId: "a5", art: "krank", von: "2026-11-02", bis: "2026-11-06" }],
    erfassung, einstempeln, anfragen: [], nachrichten: [], monatsabschluss: {} });
}

const zaehler = { schritte: 0, status: {} };
/** Ein Abschluss: alt, neu synchron, neu in Häppchen (Budget 0) — gleich in Wert und Text. Weiter mit dem alten Ergebnis. */
async function abschlussGleich(m, r, opt = {}, wer = WER, id = `ma-${String(++zaehler.schritte).padStart(12, "0")}`) {
  const args = () => [kopie(m), { ...r }, wer, new Date(JETZT), id, HEUTE, opt];
  const alt = AltMA.abschliessen(...args());
  const neuS = NeuMA.abschliessen(...args());
  const neuH = await inHaeppchen(NeuMA.abschliessenSchritte(...args()), { budgetMs: 0 });
  expect(neuS).toStrictEqual(alt);
  expect(neuH).toStrictEqual(alt);
  expect(text(neuS)).toBe(text(alt));
  expect(text(neuH)).toBe(text(alt));
  const st = "status" in alt ? `${alt.status}${alt.code ? ` ${alt.code}` : ""}` : "200";
  zaehler.status[st] = (zaehler.status[st] || 0) + 1;
  return alt;
}
/** Die Teile einzeln (Einfrieren, offene Punkte, Abdruck, Selbstfreigaben) — alt gegen neu. */
async function teileGleich(m, monat) {
  const paare = [
    [AltIE.istEinfrieren(kopie(m), monat), NeuIE.istEinfrieren(kopie(m), monat), await inHaeppchen(NeuIE.istEinfrierenSchritte(kopie(m), monat), { budgetMs: 0 })],
    [AltMA.offenePunkte(m, monat), NeuMA.offenePunkte(m, monat)],
    [AltMA.istAbdruck(m, monat), NeuMA.istAbdruck(m, monat)],
    [AltMA.istDesMonats(m, monat), NeuMA.istDesMonats(m, monat)],
    [AltMA.selbstfreigabenImMonat(m, monat), NeuMA.selbstfreigabenImMonat(m, monat)],
  ];
  for (const [alt, ...neu] of paare) for (const x of neu) { expect(x).toStrictEqual(alt); expect(text(x)).toBe(text(alt)); }
}
const TROTZ = { trotzPrueffaellen: true };

describe("abschliessenSchritte: alt gegen neu", { timeout: 300000 }, () => {
  it("Monat für Monat 2026 (abgeschlossene Vormonate), dazu Prüffall, schon abgeschlossen, laufender Monat", async () => {
    let m = betrieb();
    await teileGleich(m, "2026-03");
    expect((await abschlussGleich(m, { monat: "2026-03" })).code).toBe("ABSCHLUSS_PRUEFFAELLE");
    for (const mon of MONATE.filter((x) => x >= "2026-01")) {
      const r = await abschlussGleich(m, { monat: mon, ...TROTZ, grund: `Lohnlauf ${mon}` });
      expect("status" in r).toBe(false);
      m = r.mandant;
      await teileGleich(m, mon);
    }
    expect((await abschlussGleich(m, { monat: "2026-05", ...TROTZ })).status).toBe(409);
    expect((await abschlussGleich(m, { monat: "2026-12", ...TROTZ })).status).toBe(422);
    expect((await abschlussGleich(m, { monat: "2026-13", ...TROTZ })).status).toBe(422);
  });

  it("nur November mit zehn offenen Vormonaten; gemischt offen und abgeschlossen; Optionen", async () => {
    const m0 = betrieb();
    await teileGleich(m0, "2026-11");
    await abschlussGleich(m0, { monat: "2026-11", ...TROTZ });
    await abschlussGleich(m0, { monat: "2026-11", ...TROTZ }, { freigabeBerechtigte: ["l1", "l2"], folgemonate: true, einzelrechtNoch: () => true });
    let m = (await abschlussGleich(m0, { monat: "2026-03", ...TROTZ })).mandant;
    m = (await abschlussGleich(m, { monat: "2026-07", ...TROTZ })).mandant;
    await teileGleich(m, "2026-11");
    await abschlussGleich(m, { monat: "2026-11", ...TROTZ });
  });

  it("Jahresgrenze: Dezember 2025, dann Januar 2026 (kein Vormonat im Jahr)", async () => {
    let m = betrieb();
    m = (await abschlussGleich(m, { monat: "2025-11", ...TROTZ })).mandant;
    m = (await abschlussGleich(m, { monat: "2025-12", ...TROTZ })).mandant;
    await teileGleich(m, "2026-01");
    m = (await abschlussGleich(m, { monat: "2026-01", ...TROTZ })).mandant;
    await teileGleich(m, "2026-01");
  });

  it("offene Anträge und Selbstauskunft sperren gleich", async () => {
    const m = betrieb();
    m.einstempeln["a6|2026-10-10"].antraege = [{ id: "x", status: "offen" }];
    m.erfassung["a7|2026-10-10"].selbstauskunft = { id: "s", status: "offen" };
    expect((await abschlussGleich(m, { monat: "2026-10", ...TROTZ })).code).toBe("ABSCHLUSS_ANTRAEGE_OFFEN");
    m.einstempeln["a6|2026-10-10"].antraege = [{ id: "x", status: "offen", selbstKlaerung: true }];
    delete m.erfassung["a7|2026-10-10"].selbstauskunft;
    expect((await abschlussGleich(m, { monat: "2026-10" })).code).toBe("ABSCHLUSS_PRUEFFAELLE");
    await abschlussGleich(m, { monat: "2026-10", ...TROTZ });
  });

  it("Korrekturrevision: Freigabe fehlt, Vorschau, freigegeben (mit Folgemonaten)", async () => {
    let m = betrieb();
    const okt = "2026-10";
    m = (await abschlussGleich(m, { monat: "2026-09", ...TROTZ })).mandant;
    m = (await abschlussGleich(m, { monat: okt, ...TROTZ })).mandant;
    m = (await abschlussGleich(m, { monat: "2026-11", ...TROTZ })).mandant;
    for (const mon of [okt, "2026-11"]) {
      const ex = AltMA.lohnexportBestaetigen(m, { monat: mon, abdruck: m.monatsabschluss[mon].abdruck, stand: m.monatsabschluss[mon].stand, revision: 1,
        zeilen: AltMA.datevZeilenAbdruck(AltMA.exportZeilenFuer(m, mon).zeilen), trotzVormonat: true, vormonatKategorie: "abgestimmt",
        vormonatGrund: "Mit dem Lohnbüro abgestimmt" }, WER, new Date(JETZT), `le-${mon}`);
      expect(ex.status, JSON.stringify(ex)).toBeUndefined();
      m = ex.mandant;
    }
    const kb = AltMA.korrekturBeginnen(m, { monat: okt, grund: "Nachgereichte Zeiten im Oktober", anlass: "nachtrag" }, WER, new Date(JETZT), "kb-1");
    expect(kb.status, JSON.stringify(kb)).toBeUndefined();
    m = kb.mandant;
    m.erfassung["a8|2026-10-10"] = { ...m.erfassung["a8|2026-10-10"], ende: "16:00" };
    /* Lohnrelevant: ein nachgereichter Sonntagsdienst (04.10.2026) mit Ist-Zeit. */
    m.abweichungen["a8|2026-10-04"] = "F";
    m.erfassung["a8|2026-10-04"] = { start: "06:00", ende: "14:00", bestaetigt: true, grund: "nachgereicht" };
    const ohne = await abschlussGleich(m, { monat: okt, ...TROTZ }, { folgemonate: true });
    expect(ohne.code).toBe("KORREKTUR_FREIGABE_ERFORDERLICH");
    const vorschau = await abschlussGleich(m, { monat: okt, ...TROTZ }, { vorschau: true });
    expect(vorschau.differenz.n).toBeGreaterThan(0);
    const fg = AltMA.korrekturFreigeben(m, { monat: okt, differenz: vorschau.differenz.abdruck, abdruck: vorschau.ereignis.abdruck }, WER2,
      new Date(JETZT), "kf-1", HEUTE);
    expect(fg.status, JSON.stringify(fg)).toBeUndefined();
    const r = await abschlussGleich(fg.mandant, { monat: okt, ...TROTZ }, { folgemonate: true });
    expect(r.ereignis.revision).toBe(2);
    await teileGleich(r.mandant, okt);
  });

  it("es wurden alle Ausgänge verglichen", () => {
    expect(zaehler.status["200"]).toBeGreaterThanOrEqual(20);
    for (const st of ["409 ABSCHLUSS_PRUEFFAELLE", "409 ABSCHLUSS_ANTRAEGE_OFFEN", "409 KORREKTUR_FREIGABE_ERFORDERLICH", "409", "422"])
      expect(zaehler.status[st], st).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------ 3. Lesecache und Handler */

const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, B, RS, sitzungAnlegen, W;
let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.139.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) };
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const t = await a.text();
  let d = {}; try { d = JSON.parse(t); } catch { /* leer */ }
  return { status: a.status, ...d };
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w139-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  RS = await import("../server/lib/raumsperre.mjs");
  W = await import("../werkzeug/wp48-messung.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
}, 60000);
afterAll(async () => {
  delete process.env.CENTRIC_ABSCHLUSS_SEGMENTWEISE;
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

const zaehlAblage = (store) => {
  const z = { scherbeGelesen: 0, marken: 0 };
  return { z, s: { ...store,
    get: async (k, o) => { if (String(k).startsWith("scherbe:")) z.scherbeGelesen++; return store.get(k, o); },
    getMetadata: async (k) => { z.marken++; return store.getMetadata(k); } } };
};

describe("Lesecache in Häppchen unter der Raumsperre", { timeout: 300000 }, () => {
  const RAUM = "w139-cache";
  let referenz;
  beforeAll(async () => {
    const { personenAngleichen } = await import("../server/lib/gestalt.mjs");
    await B.bestandSchreiben(laden(), RAUM, personenAngleichen(W.bestandErzeugen(60, W.monateBis("2026-11", 12))), { durch: "Pruefung" });
    referenz = await B.bestandLesenStreng(laden(), RAUM);   // ohne Sperre: am Cache vorbei
  });

  it("Treffer ohne Plattenzugriff, tief gleich und unabhängig; die Schleife bleibt dabei frei", async () => {
    const { s, z } = zaehlAblage(laden());
    await RS.unterRaumsperre(RAUM, async () => {
      const a = await B.bestandLesenStreng(s, RAUM);
      const gelesen = z.scherbeGelesen;
      let b2;
      const luecke = await kleinsteLuecke(25, async () => {
        const messer = lueckenMesser();
        b2 = await B.bestandLesenStreng(s, RAUM);
        return messer.ende();
      });
      expect(z.scherbeGelesen).toBe(gelesen);
      expect(luecke).toBeLessThan(25);                     // die Kopie des Treffers gibt die Schleife frei (am Stück: structuredClone)
      expect(b2).toStrictEqual(a);
      expect(b2).toStrictEqual(referenz);
      a.bestand.mandanten[0].personen[0].nachname = "X";
      b2.bestand.mandanten[0].abweichungen = {};
      const c = await B.bestandLesenStreng(s, RAUM);
      expect(c).toStrictEqual(referenz);
    });
  });

  it("gleichzeitige Leser derselben Sperre sehen nie einen Halbzustand", async () => {
    const { s } = zaehlAblage(laden());
    await RS.unterRaumsperre(RAUM, async () => {
      const erste = await Promise.all([B.bestandLesenStreng(s, RAUM), B.bestandLesenStreng(s, RAUM), B.bestandLesenStreng(s, RAUM)]);
      const zweite = await Promise.all([B.bestandLesenStreng(s, RAUM), B.bestandLesenStreng(s, RAUM)]);
      const alle = [...erste, ...zweite];
      for (const x of alle) expect(x).toStrictEqual(referenz);
      for (let i = 0; i < alle.length; i++) for (let j = i + 1; j < alle.length; j++) expect(alle[i].bestand).not.toBe(alle[j].bestand);
    });
  });

  it("Schreiben im selben Sperrkontext neben dem Lesen: das Gelesene ist ganz alt oder ganz neu, danach gilt der neue Stand", async () => {
    const raum = "w139-cache-schreiben";
    const { personenAngleichen } = await import("../server/lib/gestalt.mjs");
    await B.bestandSchreiben(laden(), raum, personenAngleichen(W.bestandErzeugen(60, W.monateBis("2026-11", 12))), { durch: "Pruefung" });
    const alt = await B.bestandLesenStreng(laden(), raum);
    const neu = kopie(alt.bestand);
    neu.mandanten[0].personen[0].nachname = "Neu";
    neu.mandanten[0].abweichungen[`${neu.mandanten[0].personen[0].id}|2026-11-30`] = "F";
    for (let runde = 0; runde < 3; runde++) {
      await RS.unterRaumsperre(raum, async () => {
        const vorher = await B.bestandLesenStreng(laden(), raum);
        const [gelesen, geschrieben] = await Promise.all([B.bestandLesenStreng(laden(), raum),
          (async () => { for (let i = 0; i < runde * 5; i++) await new Promise((w) => setImmediate(w));
            return B.bestandSchreiben(laden(), raum, runde % 2 ? kopie(alt.bestand) : neu, { erwarteterStand: vorher.stand, durch: "Pruefung" }); })()]);
        expect(geschrieben.ok).toBe(true);
        const ziel = runde % 2 ? alt.bestand : neu;
        const vorherB = vorher.bestand;
        expect(isDeepStrictEqual(gelesen.bestand, vorherB) || isDeepStrictEqual(gelesen.bestand, ziel)).toBe(true);
        expect((await B.bestandLesenStreng(laden(), raum)).bestand).toStrictEqual(ziel);
      });
      expect((await B.bestandLesenStreng(laden(), raum)).bestand).toStrictEqual(runde % 2 ? alt.bestand : neu);
    }
  });

  /* W142: Die Fälschung hängt an der Aufrufstelle nach der Kopie (die Nachprüfung in mitLesecache), nicht an einer
     Aufrufnummer. Die Stelle wird im Quelltext gesucht und im (asynchronen) Aufrufstapel von getMetadata erkannt. */
  const nachpruefZeilen = () => {
    const zeilen = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "server/lib/bestand.mjs"), "utf8").split("\n");
    const treffer = zeilen.findIndex((z) => z.includes("if (gilt(vorher) && marke === await markeJetzt()) return wert;")) + 1;
    const merken = zeilen.findIndex((z) => z.includes("if (gilt(undefined) && marke === await markeJetzt()) jeAblage.set(")) + 1;
    return { treffer, merken };
  };
  const faelschungAn = (zeile) => {
    const store = laden();
    const f = { zeile, gefaelscht: 0 };
    const s = { ...store, getMetadata: async (k) => {
      const m = await store.getMetadata(k);
      if (!f.zeile || !m || !new RegExp(`bestand\\.mjs:${f.zeile}:`).test(String(new Error().stack))) return m;
      f.gefaelscht += 1;
      return { ...m, metadata: { ...m.metadata, stand: "bewegt" } };
    } };
    return { f, ...zaehlAblage(s) };
  };

  it("bewegt sich die Platte während der Vorratskopie, wird nichts gemerkt", async () => {
    const { merken } = nachpruefZeilen();
    const { f, s: gezaehlt, z } = faelschungAn(merken);
    await RS.unterRaumsperre(RAUM, async () => {
      await B.bestandLesenStreng(gezaehlt, RAUM);
      expect(f.gefaelscht, "die Nachprüfung nach der Vorratskopie lief").toBe(1);
      f.zeile = 0;
      const nachErstem = z.scherbeGelesen;
      const b2 = await B.bestandLesenStreng(gezaehlt, RAUM);
      expect(z.scherbeGelesen).toBeGreaterThan(nachErstem);   // kein Treffer: frisch gelesen
      expect(b2).toStrictEqual(referenz);
    });
  });

  it("bewegt sich die Platte während der Kopie eines Treffers, wird frisch gelesen", async () => {
    const { treffer } = nachpruefZeilen();
    const { f, s: gezaehlt, z } = faelschungAn(0);
    await RS.unterRaumsperre(RAUM, async () => {
      await B.bestandLesenStreng(gezaehlt, RAUM);                  // gemerkt
      const nachErstem = z.scherbeGelesen;
      f.zeile = treffer;
      const b2 = await B.bestandLesenStreng(gezaehlt, RAUM);
      expect(f.gefaelscht, "die Nachprüfung nach der Trefferkopie lief").toBe(1);
      expect(z.scherbeGelesen).toBeGreaterThan(nachErstem);   // Treffer verworfen: frisch gelesen
      expect(b2).toStrictEqual(referenz);
    });
  });
});

describe("Monatsabschluss über den Handler in Häppchen (voller Weg und Stufe a)", { timeout: 600000 }, () => {
  for (const [weg, schalter] of [["voll", undefined], ["stufe a", "true"]]) {
    it(`${weg}: Ergebnis = alte Rechnung, Leser ohne Sperre sehen keinen Halbzustand, Schleife frei`, async () => {
      if (schalter) process.env.CENTRIC_ABSCHLUSS_SEGMENTWEISE = schalter; else delete process.env.CENTRIC_ABSCHLUSS_SEGMENTWEISE;
      /* Jeder Versuch mit frischem Raum; Ergebnis und Halbzustand werden in JEDEM Versuch geprüft, wiederholt wird nur
         die Zeitmessung (hilfen/schleifenluecke.mjs). */
      const groessteLuecke = await kleinsteLuecke(150, async (versuch) => {
        const raum = `w139-handler-${weg.replace(/\s/g, "")}-${versuch}`;
        const { personenAngleichen } = await import("../server/lib/gestalt.mjs");
        const b = personenAngleichen(W.bestandErzeugen(120, W.monateBis("2026-11", 24)));
        await B.bestandSchreiben(laden(), raum, b, { durch: "Pruefung" });
        const vorher = (await B.bestandLesenStreng(laden(), raum)).bestand;
        const tok = (await sitzungAnlegen({ bestand: raum, name: "V L", rolle: "leitung", person: "p1", betrieb: 0,
          mandantId: b.mandanten[0].id, einheit: null }, 24 * 3600 * 1000)).token;
        /* Leser ohne Sperre, solange der Abschluss läuft: abgeschlossen ⇔ eingefroren, nie eins ohne das andere. */
        let laeuft = true, lesungen = 0;
        const messer = lueckenMesser();
        const leser = (async () => {
          while (laeuft) {
            const g = await B.bestandLesen(laden(), raum);
            const m = g.bestand.mandanten[0];
            const zu = !!(m.monatsabschluss && m.monatsabschluss["2026-11"] && m.monatsabschluss["2026-11"].abgeschlossen);
            const eis = Object.keys(m.istEingefroren || {}).some((k) => k.endsWith("|2026-11"));
            expect(eis).toBe(zu);
            lesungen++;
          }
        })();
        const a = await anfrage("monatsabschluss", { rumpf: { aktion: "abschliessen", monat: "2026-11", trotzPrueffaellen: true }, token: tok });
        laeuft = false;
        await leser;
        const luecke = messer.ende();
        expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
        expect(lesungen).toBeGreaterThan(0);
        const alt = AltMA.abschliessen(vorher.mandanten[0], { aktion: "abschliessen", monat: "2026-11", trotzPrueffaellen: true }, a.ereignis.wer,
          new Date(a.ereignis.am), a.ereignis.id, HEUTE, { einzelrechtNoch: () => false });
        const nachher = (await B.bestandLesenStreng(laden(), raum)).bestand;
        /* Variante C (01.01.2027): Der Handler schreibt `regel` am Abschlussmonat fest; die eingefrorene AltMA kennt das Feld nicht. */
        const erwartetRegel = { version: 0, zweiteFreigabe: false, am: a.ereignis.am };
        expect(nachher.mandanten[0].monatsabschluss["2026-11"].regel).toStrictEqual(erwartetRegel);
        expect(a.eintrag.regel).toStrictEqual(erwartetRegel);
        const nachherOhneRegel = kopie(nachher.mandanten[0]);
        delete nachherOhneRegel.monatsabschluss["2026-11"].regel;
        const eintragOhneRegel = kopie(a.eintrag);
        delete eintragOhneRegel.regel;
        expect(nachherOhneRegel).toStrictEqual(kopie(alt.mandant));
        expect(eintragOhneRegel).toStrictEqual(kopie(alt.eintrag));
        expect(nachher.mandanten.slice(1)).toStrictEqual(vorher.mandanten.slice(1));
        return luecke;
      }, 3);
      expect(groessteLuecke).toBeLessThan(150);
    });
  }
});

/* W142 (Opus zu W139, Testlücke): Ein Stempel und ein Teil-PUT desselben Raums kommen mitten im Abschluss an.
   Voller Weg und Stufe a: beide warten an der Raumsperre und laufen erst nach dem Abschluss — nichts davon gerät in den
   Abschluss (Freeze = alte Rechnung auf dem Stand vorher); Stempel und Zelle sind danach gespeichert. Stufe b (ohne Sperre gerechnet): beide schreiben vor dem
   Abschluss; compare-and-set lässt den Abschluss neu lesen (Wiederholung), sein Freeze enthält die Zelle — kein stiller
   Verlust. */
describe("W142: Stempel und Teil-PUT mitten im Abschluss", { timeout: 600000 }, () => {
  const SCHALTER = ["CENTRIC_ABSCHLUSS_SEGMENTWEISE", "CENTRIC_ABSCHLUSS_OHNE_SPERRE", "CENTRIC_TEILSPEICHERUNG"];
  afterAll(() => { for (const k of SCHALTER) delete process.env[k]; });
  const ticks = (n) => (async () => { for (let i = 0; i < n; i++) await new Promise((w) => setImmediate(w)); })();
  for (const [weg, an] of [["voll", []], ["stufe a", ["CENTRIC_ABSCHLUSS_SEGMENTWEISE"]],
    ["stufe b", ["CENTRIC_ABSCHLUSS_SEGMENTWEISE", "CENTRIC_ABSCHLUSS_OHNE_SPERRE"]]]) {
    it(`${weg}: ${weg === "stufe b" ? "compare-and-set → Wiederholung, nichts verloren" : "beide warten und kommen nie in den Abschluss"}`, async () => {
      for (const k of SCHALTER) delete process.env[k];
      for (const k of [...an, "CENTRIC_TEILSPEICHERUNG"]) process.env[k] = "true";
      const raum = `w142-mitten-${weg.replace(/\s/g, "")}`;
      const { personenAngleichen } = await import("../server/lib/gestalt.mjs");
      const b = personenAngleichen(W.bestandErzeugen(60, W.monateBis("2026-11", 12)));
      await B.bestandSchreiben(laden(), raum, b, { durch: "Pruefung" });
      const vorher = (await B.bestandLesenStreng(laden(), raum)).bestand;
      const mid = b.mandanten[0].id;
      const tokL = (await sitzungAnlegen({ bestand: raum, name: "V L", rolle: "leitung", person: "p1", betrieb: 0,
        mandantId: mid, einheit: null }, 24 * 3600 * 1000)).token;
      const tokM = (await sitzungAnlegen({ bestand: raum, name: "V M", rolle: "mitarbeiter", person: "p2", betrieb: 0,
        mandantId: mid, einheit: null }, 24 * 3600 * 1000)).token;
      const g = await anfrage("bestand", { methode: "GET", token: tokL });
      expect(g.status).toBe(200);
      expect(g.teile && g.teile.epoche, "Teilweg an").toBeTruthy();
      const ZELLE = "p3|2026-11-20";
      const altWert = vorher.mandanten[0].abweichungen[ZELLE] ?? null;
      const neuWert = altWert === "-" ? b.mandanten[0].dienstarten[0].id : "-";

      const folge = [];
      let fertig = false;
      const abschluss = anfrage("monatsabschluss", { rumpf: { aktion: "abschliessen", monat: "2026-11", trotzPrueffaellen: true }, token: tokL })
        .then((r) => { fertig = true; folge.push("abschluss"); return r; });
      if (weg === "stufe b") await ticks(40);                   // rechnet ohne Sperre
      else { while (!RS.offeneReihen()) await ticks(1); await ticks(40); }   // hält die Sperre und rechnet
      expect(fertig, "Stempel und Teil-PUT kommen mitten im Abschluss an").toBe(false);
      const stempel = anfrage("stempeln", { token: tokM, rumpf: { art: "start", clientEventId: "00000000-0000-4000-8000-000000000142" } })
        .then((r) => { folge.push("stempel"); return r; });
      const teil = anfrage("bestand/teile", { token: tokL, rumpf: { format: 1, epoche: g.teile.epoche, durch: "Pruefung",
        zellen: [{ feld: "abweichungen", k: ZELLE, alt: altWert, neu: neuWert }] } }).then((r) => { folge.push("teil"); return r; });
      const [a, st, t] = await Promise.all([abschluss, stempel, teil]);

      expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
      expect(st.status, JSON.stringify(st).slice(0, 300)).toBe(200);
      const nachher = (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0];
      expect(nachher.einstempeln[`p2|${HEUTE}`]).toEqual(st.eintrag);          // der Stempel ist gespeichert
      const freeze = (m) => Object.fromEntries(Object.entries(m.istEingefroren || {}).filter(([k]) => k.endsWith("|2026-11")));
      const rechne = (m) => AltMA.abschliessen(m, { aktion: "abschliessen", monat: "2026-11", trotzPrueffaellen: true }, a.ereignis.wer,
        new Date(a.ereignis.am), a.ereignis.id, HEUTE, { einzelrechtNoch: () => false }).mandant;
      expect(nachher.monatsabschluss["2026-11"].abgeschlossen).toBe(true);
      const mitZelle = kopie(vorher.mandanten[0]);
      mitZelle.abweichungen[ZELLE] = neuWert;
      const [ohne, mit] = [freeze(kopie(rechne(kopie(vorher.mandanten[0])))), freeze(kopie(rechne(mitZelle)))];
      expect(mit, "die Zelle wirkt auf den Freeze").not.toStrictEqual(ohne);
      /* Die Zelle (Plan) darf auch im abgeschlossenen Monat noch geändert werden — geschützt sind nur die Ist-Felder
         (IST_FELDER, abschlussWiderspruch). Entscheidend ist, ob sie in den Abschluss hineinkam. */
      expect(t.status, JSON.stringify(t).slice(0, 300)).toBe(200);
      expect(nachher.abweichungen[ZELLE] ?? null).toBe(neuWert);
      if (weg === "stufe b") {
        /* Beide schrieben, während der Abschluss rechnete; geschrieben hat er erst auf dem neuen Schnappschuss. */
        expect(folge.indexOf("abschluss"), folge.join(",")).toBe(2);
        expect(freeze(nachher)).toStrictEqual(mit);
      } else {
        /* Beide warteten an der Sperre: erst der Abschluss, dann sie. */
        expect(folge[0], folge.join(",")).toBe("abschluss");
        expect(freeze(nachher)).toStrictEqual(ohne);
      }
    });
  }
});
