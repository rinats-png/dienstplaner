/* ==========================================================================
   STEMPELN UND LESEN BEI GROSSEN BETRIEBEN (Stabilisierung 14.12.2026)

   - Viele gleichzeitige Stempel füllen die Reihe der Lesegrenze nicht: Die
     Sitzungsprüfungen teilen sich ein Lesen des Kerns (gemeinsam-lesen.mjs).
   - Stempeln legt keine zweite, tiefe Kopie des Bestands an (Lesecache).
   - Ein gemeinsamer Lauf kopiert Stempel- und Zeittafel einmal, nicht je Stempel.
   - Die Wiederholungsprüfung schlägt Tage nach, statt alle Stempel durchzugehen.
   - Ein großer Bestand wird beim Lesen nicht als ein Text gebaut; die Bytes bleiben gleich.
   - Offene Antworten sind auf ein Budget angerechnet; wer nicht liest, verliert die Verbindung.
   - Ein Konto allein sperrt seinen Raum nicht, volle Räume sperren fremde nicht.
   - Bis direktBytes entsteht die Antwort mit einem JSON.stringify; was liegen bleibt, wird verdichtet.
   - Auch bei offener Korrekturrevision wird gebündelt, ohne Mitwirkende zu verlieren.
   - Wartende beim gemeinsamen Lesen haben eine eigene Frist und hängen nicht an der ersten Sitzung.
   - Ein Konto allein füllt diese Reihe nicht.
   Aufruf: npx vitest run pruefungen/p0-last-stempeln.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { gemeinsamLesen, JE_ANTEIL, WARTEND_JE_SCHLUESSEL } from "../server/lib/gemeinsam-lesen.mjs";
import { mitStempelEintraegen } from "../server/lib/stempel-buendel.mjs";
import { ANTWORTPUFFER, antwortPlatzPruefen, jsonGepuffert, offeneAntwortBytes, offeneRohBytes } from "../server/lib/antwortpuffer.mjs";
import { SENDEFRIST, mitSendefristSenden } from "../server/lib/sendefrist.mjs";
import { Readable, Writable } from "node:stream";
import { ereignisFinden, stempelSchluessel, tagePlus } from "../server/lib/zeiterfassung.mjs";

const kopien = { n: 0 };
/* Wie oft wurde eine gehaltene Antwort zu bauen begonnen (eine Absage davor zählt nicht)? */
const gebaut = vi.hoisted(() => ({ n: 0 }));
vi.mock("../server/lib/antwortpuffer.mjs", async (original) => {
  const echt = await original();
  return { ...echt, jsonGepuffert: (...a) => { gebaut.n += 1; return echt.jsonGepuffert(...a); } };
});
/* Rechnet der Schreibweg für die Mitwirkenden (dafür liest er den ganzen Bestand ein zweites Mal)? */
const abdruecke = vi.hoisted(() => ({ n: 0 }));
vi.mock("../server/lib/monatsabschluss.mjs", async (original) => {
  const echt = await original();
  return { ...echt, korrekturFingerabdruck: (...a) => { abdruecke.n += 1; return echt.korrekturFingerabdruck(...a); } };
});
/* Welche Stempeltafeln entstehen beim Ergänzen (eine je Lauf, nicht eine je Stempel)? */
const tafeln = vi.hoisted(() => new Set());
vi.mock("../server/lib/stempel-buendel.mjs", async (original) => {
  const echt = await original();
  return { ...echt, mitStempelEintraegen: (...a) => { const m = echt.mitStempelEintraegen(...a); tafeln.add(m.einstempeln); return m; } };
});
vi.mock("../server/lib/nachgeben.mjs", async (original) => {
  const echt = await original();
  return { ...echt, tiefKopieSchritte: (...a) => { kopien.n += 1; return echt.tiefKopieSchritte(...a); } };
});

const WIRT = "127.0.0.1:3000";
const RAUM = "p0-last";
const GROSS = "p0-last-gross";
const GROSS2 = "p0-last-gross-2";
const KORREKTUR = "p0-last-korrektur";
const FLUT = "p0-last-flut";
/* Offen ist der Monat der Stempel selbst: gebündelt, nacheinander und mit einem zweiten, früheren Korrekturmonat. */
const IM_LAUF = "p0-last-im-korrekturmonat";
const IM_EINZELN = "p0-last-im-korrekturmonat-einzeln";
const DAVOR = "p0-last-vor-korrekturmonat";
const P = 12;
const tokensIm = [], tokensImE = [], tokensD = [];
const tokensF = [];
const TAG = "2026-11-10";
const N = 30;
let wurzel, laden, daten, B, LG;
const tokens = [];
let leitungGross, leitungGross2;
/* Drei Räume über der Schwelle (rund 2 MB) mit je drei Konten der Leitung: mittel[raum][konto]. */
const mittel = [];
let mittelZweiteSitzung;
const tokensK = [];

let nr = 0;
const roh = (pfad, { rumpf, token, methode = "POST" } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
    "x-forwarded-for": `10.9.${Math.floor(nr / 250)}.${nr % 250}`, ...(token ? { authorization: `Bearer ${token}` } : {}) };
  return daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
};
const anfrage = async (pfad, o) => { const a = await roh(pfad, o); return { status: a.status, ...(await a.json().catch(() => ({}))) }; };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${TAG}T05:00:00Z`));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p0last-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  B = await import("../server/lib/bestand.mjs");
  LG = await import("../server/lib/lesegrenze.mjs");
  const person = (i, rolle = "mitarbeiter") => ({ id: `p${i}`, vorname: "V", nachname: `N${i}`, rolle, bereich: "e1",
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
  const bestand = (personen) => ({ version: 9, mandanten: [{ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB 1" }],
    dienstarten: [], personen, abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {} }] });
  const anmelden = async (code, angaben) => {
    await kontoSchreiben(laden(), ablageSchluessel(code), { name: "Probe", betrieb: 0, mandantId: "m1",
      angelegt: "2026-01-01T00:00:00.000Z", ...angaben });
    const a = await anfrage("/api/anmelden", { rumpf: { zugangscode: code } });
    expect(a.token, JSON.stringify(a)).toBeTruthy();
    return a.token;
  };
  await B.bestandSchreiben(laden(), RAUM, bestand(Array.from({ length: N }, (_, i) => person(i))), { durch: "Pruefung" });
  for (let i = 0; i < N; i++)
    tokens.push(await anmelden(`LAST-${String(i).padStart(4, "0")}-0001`, { bestand: RAUM, rolle: "mitarbeiter", person: `p${i}` }));
  /* Großer Bestand: Platzhalter in den Abweichungen, bis er über der Schwelle liegt (rund 36 MB). */
  const gross = bestand([person(0, "leitung")]);
  for (let i = 0; i < 1200; i++) gross.mandanten[0].abweichungen[`p0|${tagePlus("2024-01-01", i)}`] = `F${"ü".repeat(15000)}`;
  await B.bestandSchreiben(laden(), GROSS, gross, { durch: "Pruefung" });
  leitungGross = await anmelden("LAST-GROS-0001", { bestand: GROSS, rolle: "leitung", person: "p0" });
  await B.bestandSchreiben(laden(), GROSS2, gross, { durch: "Pruefung" });
  leitungGross2 = await anmelden("LAST-GROS-0002", { bestand: GROSS2, rolle: "leitung", person: "p0" });
  const klein = bestand([person(0, "leitung")]);
  for (let i = 0; i < 70; i++) klein.mandanten[0].abweichungen[`p0|${tagePlus("2024-01-01", i)}`] = `F${"ü".repeat(15000)}`;
  for (let r = 0; r < 3; r++) {
    await B.bestandSchreiben(laden(), `p0-last-mittel-${r}`, klein, { durch: "Pruefung" });
    mittel.push([]);
    for (let k = 0; k < 3; k++)
      mittel[r].push(await anmelden(`MITT-000${r}-000${k}`, { bestand: `p0-last-mittel-${r}`, rolle: "leitung", person: "p0" }));
  }
  mittelZweiteSitzung = (await anfrage("/api/anmelden", { rumpf: { zugangscode: "MITT-0000-0000" } })).token;
  expect(mittelZweiteSitzung).toBeTruthy();
  await B.bestandSchreiben(laden(), FLUT, bestand([person(0), person(1)]), { durch: "Pruefung" });
  for (let i = 0; i < 2; i++)
    tokensF.push(await anmelden(`FLUT-000${i}-0001`, { bestand: FLUT, rolle: "mitarbeiter", person: `p${i}` }));
  /* Offene Korrektur für Oktober; p5 hat am 31.10. um 22 Uhr begonnen und noch nicht ausgestempelt. */
  const k = bestand(Array.from({ length: N }, (_, i) => person(i)));
  k.mandanten[0].monatsabschluss = { "2026-10": { korrektur: { offen: true, anlass: "fehler", grund: "Prüfung der Bündelung" } } };
  k.mandanten[0].einstempeln["p5|2026-10-31"] = { start: "22:00", startAm: "2026-10-31T21:00:00.000Z" };
  await B.bestandSchreiben(laden(), KORREKTUR, k, { durch: "Pruefung" });
  for (let i = 0; i < N; i++)
    tokensK.push(await anmelden(`KORR-${String(i).padStart(4, "0")}-0001`, { bestand: KORREKTUR, rolle: "mitarbeiter", person: `p${i}` }));
  const offen = () => ({ korrektur: { offen: true, anlass: "fehler", grund: "Prüfung der Bündelung" } });
  for (const [raum, liste, vorsilbe, monate] of [[IM_LAUF, tokensIm, "KIMG", ["2026-11"]],
    [IM_EINZELN, tokensImE, "KIME", ["2026-11"]], [DAVOR, tokensD, "KDAV", ["2026-10", "2026-11"]]]) {
    const b = bestand(Array.from({ length: P }, (_, i) => person(i)));
    b.mandanten[0].monatsabschluss = Object.fromEntries(monate.map((mon) => [mon, offen()]));
    if (raum === DAVOR) b.mandanten[0].einstempeln["p5|2026-10-31"] = { start: "22:00", startAm: "2026-10-31T21:00:00.000Z" };
    await B.bestandSchreiben(laden(), raum, b, { durch: "Pruefung" });
    for (let i = 0; i < P; i++)
      liste.push(await anmelden(`${vorsilbe}-${String(i).padStart(4, "0")}-0001`, { bestand: raum, rolle: "mitarbeiter", person: `p${i}` }));
  }
}, 60000);
afterAll(async () => {
  vi.useRealTimers();
  await rm(wurzel, { recursive: true, force: true });
});

describe("gleichzeitige Stempel", () => {
  it("bei knappem Speicher und kurzer Reihe: keiner wird abgewiesen, keiner doppelt, jeder steht im Bestand", async () => {
    const vorher = { heap: LG.LESEGRENZE.heap, jeBetrieb: LG.LESEGRENZE.jeBetrieb };
    /* Kein Budget: immer nur eine Anfrage zugleich, höchstens vier Wartende je Betrieb. */
    LG.LESEGRENZE.heap = () => ({ heap_size_limit: 1, used_heap_size: 1 });
    LG.LESEGRENZE.jeBetrieb = 4;
    LG.lesegrenzeZuruecksetzen();
    tafeln.clear();
    try {
      const antworten = await Promise.all(tokens.map((token) => anfrage("/api/stempeln", { token, rumpf: { art: "start" } })));
      expect(antworten.map((a) => a.status)).toEqual(Array(N).fill(200));
      /* Der erste geht allein, die übrigen in einem Lauf: je eine Tafel. */
      expect(tafeln.size).toBeLessThanOrEqual(3);
      const m = (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];
      expect(Object.keys(m.einstempeln)).toHaveLength(N);
      antworten.forEach((a, i) => expect(m.einstempeln[`p${i}|${TAG}`]).toEqual(a.eintrag));
    } finally {
      LG.LESEGRENZE.heap = vorher.heap; LG.LESEGRENZE.jeBetrieb = vorher.jeBetrieb;
    }
  });

  it("legt unter der Raumsperre keine tiefe Kopie des Bestands an", async () => {
    vi.setSystemTime(new Date(`${TAG}T05:05:00Z`));
    kopien.n = 0;
    const antworten = await Promise.all(tokens.map((token) => anfrage("/api/stempeln", { token, rumpf: { art: "ende" } })));
    expect(antworten.map((a) => a.status)).toEqual(Array(N).fill(200));
    expect(kopien.n).toBe(0);
  });
});

describe("viele Stempelanfragen eines Kontos", () => {
  it("füllen die gemeinsame Sitzungsprüfung nicht: Die Kollegin stempelt, der Überschuss bekommt 503", async () => {
    const vorher = LG.LESEGRENZE.heap;
    LG.LESEGRENZE.heap = () => ({ heap_size_limit: 1, used_heap_size: 1 });   // immer nur ein Lesen zugleich
    LG.lesegrenzeZuruecksetzen();
    /* Den einen Platz besetzen: Das gemeinsame Lesen wartet, alle Anfragen sammeln sich davor. */
    const frei = await LG.lesenBelegen(1, { sitzung: "halt", betrieb: "halt" });
    try {
      let fertig = 0;
      const zahl = WARTEND_JE_SCHLUESSEL + 60;
      const flut = Array.from({ length: zahl }, () => anfrage("/api/stempeln", { token: tokensF[0], rumpf: { art: "start" } })
        .then((a) => { fertig += 1; return a; }));
      /* Abgewiesen wird sofort, was nicht warten darf; der Rest hängt am Lesen. */
      await vi.waitFor(() => expect(fertig).toBeGreaterThanOrEqual(zahl - WARTEND_JE_SCHLUESSEL - 1), { timeout: 20_000, interval: 20 });
      for (let v = -1; v !== fertig;) { v = fertig; await new Promise((r) => setTimeout(r, 200)); }
      const kollegin = anfrage("/api/stempeln", { token: tokensF[1], rumpf: { art: "start" } });
      await new Promise((r) => setTimeout(r, 200));
      frei();
      expect((await kollegin).status).toBe(200);
      const antworten = await Promise.all(flut);
      expect(antworten.filter((a) => a.status === 503 && a.code === "SPEICHERN_BELEGT")).toHaveLength(zahl - JE_ANTEIL);
      expect(antworten.filter((a) => a.status === 200)).toHaveLength(1);
      const m = (await B.bestandLesen(laden(), FLUT)).bestand.mandanten[0];
      expect(Object.keys(m.einstempeln).sort()).toEqual([`p0|${TAG}`, `p1|${TAG}`]);
    } finally { frei(); LG.LESEGRENZE.heap = vorher; }
  }, 60000);
});

describe("großer Bestand beim Lesen", () => {
  it("wird nicht als ein Text gebaut, die Antwort ist derselbe JSON-Text", async () => {
    const echt = JSON.stringify;
    let laengster = 0;
    const spion = vi.spyOn(JSON, "stringify").mockImplementation((...a) => {
      const t = echt(...a);
      if (typeof t === "string" && t.length > laengster) laengster = t.length;
      return t;
    });
    let text, status;
    try {
      const a = await roh("/api/bestand", { token: leitungGross, methode: "GET" });
      status = a.status;
      text = await a.text();
    } finally { spion.mockRestore(); }
    expect(status).toBe(200);
    expect(text.length).toBeGreaterThan(17e6);
    expect(laengster).toBeLessThan(1e6);
    expect(JSON.stringify(JSON.parse(text)) === text).toBe(true);
  }, 60000);
});

describe("offene Antworten", () => {
  const holen = (token) => roh("/api/bestand", { token, methode: "GET" });

  it("eine nicht abgeholte große Antwort ist angerechnet; ist das Budget belegt, kommt 503; Abbruch gibt frei", async () => {
    expect(offeneAntwortBytes()).toBe(0);
    ANTWORTPUFFER.grenze = 1;                          // eine allein läuft immer
    try {
      const erste = await holen(leitungGross);
      expect(erste.status).toBe(200);
      expect(offeneAntwortBytes()).toBeGreaterThan(0);
      const zweite = await holen(leitungGross);
      expect(zweite.status).toBe(503);
      expect(zweite.headers.get("retry-after")).toBeTruthy();
      expect((await zweite.json()).code).toBe("LESEN_BELEGT");
      await erste.body.cancel();
      expect(offeneAntwortBytes()).toBe(0);
      const dritte = await holen(leitungGross);
      expect(dritte.status).toBe(200);
      expect((await dritte.text()).length).toBeGreaterThan(17e6);
      expect(offeneAntwortBytes()).toBe(0);
    } finally { ANTWORTPUFFER.grenze = null; }
  }, 60000);

  it("reicht das Budget erst beim Bauen nicht, ist auch das eine saubere Absage", async () => {
    try {
      const erste = await holen(leitungGross);
      ANTWORTPUFFER.grenze = offeneAntwortBytes() + 1;
      const belegt = offeneAntwortBytes();
      const zweite = await holen(leitungGross2);
      expect(zweite.status).toBe(503);
      expect((await zweite.json()).code).toBe("LESEN_BELEGT");
      expect(offeneAntwortBytes()).toBe(belegt);
      await erste.body.cancel();
      expect(offeneAntwortBytes()).toBe(0);
    } finally { ANTWORTPUFFER.grenze = null; }
  }, 60000);

  it("der gehaltene Strom liefert denselben Text, auch mit Sonderzeichen über Stückgrenzen", async () => {
    const wert = { a: "ü€𝄞\u0000\ud800".repeat(5000), b: Array.from({ length: 3000 }, (_, i) => ({ i, t: "x".repeat(i % 97) })), c: undefined };
    const text = await new Response(await jsonGepuffert(wert, "t", { stueckZeichen: 1000 })).text();
    expect(text === Buffer.from(JSON.stringify(wert)).toString()).toBe(true);
    expect(offeneAntwortBytes()).toBe(0);
  });
});

describe("ein Konto und volle Räume sperren andere nicht", () => {
  const vorher = { ...ANTWORTPUFFER };
  const offen = [];
  const holenMit = async (token) => {
    const a = await roh("/api/bestand", { token, methode: "GET" });
    if (a.status === 200) offen.push(a);
    return a;
  };
  const holen = (raum, konto) => holenMit(mittel[raum][konto]);
  /* Lange Schonfrist: Angerechnet ist je Antwort genau der Sockel. */
  const budget = (sockel) => Object.assign(ANTWORTPUFFER, { schonfristMs: 60_000, grenze: sockel * ANTWORTPUFFER.sockel });
  afterEach(async () => {
    for (const a of offen.splice(0)) await a.body.cancel();
    Object.assign(ANTWORTPUFFER, vorher);
    expect(offeneAntwortBytes()).toBe(0);
    expect(offeneRohBytes()).toBe(0);
  });

  it("ein Konto hält höchstens jeKonto Antworten offen, auch mit einer zweiten Sitzung; die Kollegin liest weiter", async () => {
    for (let i = 0; i < ANTWORTPUFFER.jeKonto; i++) expect((await holen(0, 0)).status, `Abruf ${i + 1}`).toBe(200);
    const vorab = gebaut.n;
    const zuViel = await holen(0, 0);
    expect(zuViel.status).toBe(503);
    expect((await zuViel.json()).code).toBe("LESEN_BELEGT");
    expect((await holenMit(mittelZweiteSitzung)).status).toBe(503);
    expect(gebaut.n).toBe(vorab);                      // abgewiesen, bevor etwas gebaut wurde
    expect((await holen(0, 1)).status).toBe(200);
    await offen.shift().body.cancel();
    expect((await holen(0, 0)).status).toBe(200);
  }, 60000);

  it("ein Konto belegt ab der zweiten Antwort höchstens ein Viertel des Budgets", async () => {
    budget(6);
    expect((await holen(0, 0)).status).toBe(200);
    expect((await holen(0, 0)).status).toBe(200);
    expect((await holen(0, 0)).status).toBe(503);
    expect((await holen(0, 1)).status).toBe(200);
  }, 60000);

  it("ein Raum belegt höchstens die Hälfte, abgewiesen wird vor dem Bauen; ein fremder Raum liest", async () => {
    budget(4);
    expect((await holen(0, 0)).status).toBe(200);
    expect((await holen(0, 1)).status).toBe(200);
    const vorab = gebaut.n;
    expect((await holen(0, 2)).status).toBe(503);
    expect(gebaut.n).toBe(vorab);
    expect((await holen(1, 0)).status).toBe(200);
  }, 60000);

  it("füllen zwei Räume das Budget, bekommt ein dritter noch eine Antwort aus der Reserve — und nur die", async () => {
    budget(4);
    for (const raum of [0, 1]) for (const konto of [0, 1]) expect((await holen(raum, konto)).status, `${raum}/${konto}`).toBe(200);
    expect((await holen(2, 0)).status).toBe(200);
    expect((await holen(2, 1)).status).toBe(503);
    /* Die Reserve ist begrenzt: Auch ein Raum ohne offene Antwort kommt nicht darüber hinaus. */
    expect(() => antwortPlatzPruefen("p0-last-weiterer", "k:weiterer")).toThrow();
  }, 60000);
});

describe("direkt gebaute Antwort", () => {
  const vorher = { ...ANTWORTPUFFER };
  afterEach(() => { Object.assign(ANTWORTPUFFER, vorher); expect(offeneRohBytes()).toBe(0); expect(offeneAntwortBytes()).toBe(0); });
  /* Zeichenpaare an beliebigen Stückgrenzen. */
  const wert = { a: "x𝄞ü€\ud800".repeat(3000), b: Array.from({ length: 2000 }, (_, i) => ({ i, t: "𝄞".repeat(i % 13) })) };
  const soll = JSON.stringify(wert);
  const lesen = async (leser, teile = []) => { for (let r = await leser.read(); !r.done; r = await leser.read()) teile.push(r.value); return Buffer.concat(teile); };

  it("der Raum der Leitung unter direktBytes entsteht mit einem JSON.stringify und liegt bis zum Abholen unverdichtet", async () => {
    const echt = JSON.stringify;
    let groesster = 0;
    const spion = vi.spyOn(JSON, "stringify").mockImplementation((...a) => { const t = echt(...a); if (t && t.length > groesster) groesster = t.length; return t; });
    let a;
    try { a = await roh("/api/bestand", { token: mittel[0][0], methode: "GET" }); } finally { spion.mockRestore(); }
    expect(a.status).toBe(200);
    expect(groesster).toBeGreaterThan(1e6);
    expect(offeneRohBytes()).toBeGreaterThan(2e6);
    expect((await a.text()).length).toBe(groesster);
  }, 60000);

  it("was nach der Schonfrist noch liegt, wird verdichtet und angerechnet; die Bytes bleiben gleich", async () => {
    ANTWORTPUFFER.schonfristMs = 20;
    const strom = await jsonGepuffert(wert, "d", { groesse: 1e6, stueckZeichen: 1001 });
    expect(offeneRohBytes()).toBe(Buffer.byteLength(soll));
    const leser = strom.getReader();
    const anfang = [(await leser.read()).value, (await leser.read()).value];
    await vi.waitFor(() => expect(offeneRohBytes()).toBe(0), { timeout: 5000, interval: 10 });
    expect(offeneAntwortBytes()).toBeGreaterThan(ANTWORTPUFFER.sockel);
    expect(offeneAntwortBytes()).toBeLessThan(ANTWORTPUFFER.sockel + Buffer.byteLength(soll) / 2);
    expect((await lesen(leser, anfang)).equals(Buffer.from(soll))).toBe(true);
  });

  it("unverdichtet liegt zusammen höchstens direktBytes; weitere werden verdichtet gebaut, Abbruch gibt frei", async () => {
    ANTWORTPUFFER.schonfristMs = 60_000;
    ANTWORTPUFFER.direktBytes = 1.5e6;
    const erste = await jsonGepuffert(wert, "d", { groesse: 1e6 });
    const belegt = offeneRohBytes();
    expect(belegt).toBe(Buffer.byteLength(soll));
    const zweite = await jsonGepuffert(wert, "d", { groesse: 1.4e6 });
    expect(offeneRohBytes()).toBe(belegt);
    expect((await new Response(zweite).text())).toBe(Buffer.from(soll).toString());
    await erste.cancel();
  });
});

describe("Sendefrist", () => {
  const vorher = { ...SENDEFRIST };
  const mitFristen = (o) => Object.assign(SENDEFRIST, o);
  /* Ein Empfänger, der je Stück `ms` braucht — null: nimmt nie etwas ab. */
  const empfaenger = (ms) => {
    const w = new Writable({ highWaterMark: 1, write(_s, _e, fertig) { w.bytes += _s.length; if (ms !== null) setTimeout(fertig, ms); } });
    w.bytes = 0;
    return w;
  };
  const quelle = (stuecke) => {
    let i = 0;
    return new Readable({ read() { this.push(i++ < stuecke ? Buffer.alloc(SENDEFRIST.stueck * 3) : null); } });
  };
  afterAll(() => mitFristen(vorher));

  it("wer nichts annimmt, verliert die Verbindung; die Quelle wird geschlossen", async () => {
    mitFristen({ stillstandMs: 80, hoechstMs: 60_000 });
    const q = quelle(50), z = empfaenger(null);
    await mitSendefristSenden(q, z);
    expect(z.destroyed).toBe(true);
    expect(q.destroyed).toBe(true);
  });

  it("wer langsam, aber stetig liest, bekommt alles — auch wenn es länger dauert als die Stillstandsfrist", async () => {
    mitFristen({ stillstandMs: 150, hoechstMs: 60_000 });
    const z = empfaenger(20);
    const fertig = mitSendefristSenden(quelle(10), z);
    z.on("finish", () => z.destroy());
    await fertig;
    expect(z.bytes).toBe(10 * 3 * SENDEFRIST.stueck);
  });

  it("nach dem Abbruch ist die gehaltene Antwort wieder frei (Antwortstrom wie im Server)", async () => {
    mitFristen({ stillstandMs: 80, hoechstMs: 60_000 });
    const wert = { liste: Array.from({ length: 20000 }, (_, i) => `${i}-${Math.random()}`) };
    const strom = Readable.fromWeb(await jsonGepuffert(wert, "s"));
    expect(offeneAntwortBytes()).toBeGreaterThan(SENDEFRIST.stueck);
    await mitSendefristSenden(strom, empfaenger(null));
    await new Promise((r) => setTimeout(r, 20));
    expect(offeneAntwortBytes()).toBe(0);
  });

  it("die Höchstdauer gilt auch für Tröpfchenweise; ein schon geschlossenes Ziel hält die Quelle nicht offen", async () => {
    mitFristen({ stillstandMs: 10_000, hoechstMs: 120 });
    const z = empfaenger(20);
    await mitSendefristSenden(quelle(50), z);
    expect(z.bytes).toBeLessThan(50 * 3 * SENDEFRIST.stueck);
    const q = quelle(5), zu = empfaenger(0);
    zu.destroy();
    await mitSendefristSenden(q, zu);
    expect(q.destroyed).toBe(true);
  });
});

describe("offene Korrekturrevision", () => {
  it("wird gebündelt; wer in den korrigierten Monat stempelt, steht als mitwirkend — nicht wer den Lauf führt", async () => {
    vi.setSystemTime(new Date("2026-11-01T05:00:00Z"));
    const lesen = async () => B.bestandLesen(laden(), KORREKTUR);
    const vorher = Number((await lesen()).stand);
    const antworten = await Promise.all(tokensK.map((token, i) =>
      anfrage("/api/stempeln", { token, rumpf: { art: i === 5 ? "ende" : "start" } })));
    expect(antworten.map((a) => a.status)).toEqual(Array(N).fill(200));
    const g = await lesen();
    const m = g.bestand.mandanten[0];
    expect(antworten[5].datum).toBe("2026-10-31");
    expect(m.einstempeln["p5|2026-10-31"].ende).toBe(antworten[5].zeit);
    expect(Object.keys(m.einstempeln)).toHaveLength(N);
    /* Nicht ein Schreibvorgang je Stempel: der erste und der gemeinsame Lauf. */
    expect(Number(g.stand) - vorher).toBeLessThanOrEqual(4);
    /* p5 steht dort, nicht wer den gemeinsamen Lauf geführt hat. */
    expect(m.monatsabschluss["2026-10"].korrektur.autoren).toEqual(["p5"]);
  });

  const alle = Array.from({ length: P }, (_, i) => `p${i}`).sort();
  const gelesen = async (raum) => B.bestandLesen(laden(), raum);
  const mitwirkende = (g, mon) => [...(g.bestand.mandanten[0].monatsabschluss[mon].korrektur.autoren || [])].sort();

  it("Stempel in den Korrekturmonat selbst, nacheinander: jeder ändert den Fingerabdruck, gerechnet wird dafür nichts", async () => {
    const { korrekturFingerabdruck } = await vi.importActual("../server/lib/monatsabschluss.mjs");
    for (const [art, zeit] of [["start", "05:20"], ["ende", "05:28"]]) {
      vi.setSystemTime(new Date(`${TAG}T${zeit}:00Z`));
      for (const [i, token] of tokensImE.entries()) {
        const davor = (await gelesen(IM_EINZELN)).bestand.mandanten[0];
        abdruecke.n = 0;
        expect((await anfrage("/api/stempeln", { token, rumpf: { art } })).status).toBe(200);
        expect(abdruecke.n).toBe(0);
        const g = await gelesen(IM_EINZELN);
        /* Die Regel, nach der ohne Rechnung eingetragen wird — hier an der Rechnung selbst geprüft. */
        expect(korrekturFingerabdruck(g.bestand.mandanten[0], "2026-11")).not.toBe(korrekturFingerabdruck(davor, "2026-11"));
        expect(mitwirkende(g, "2026-11")).toContain(`p${i}`);
      }
      expect(mitwirkende(await gelesen(IM_EINZELN), "2026-11")).toEqual(alle);
    }
  });

  it("Stempel in den Korrekturmonat selbst, gleichzeitig: keiner wird abgewiesen, jede Person steht als mitwirkend", async () => {
    const vorher = { heap: LG.LESEGRENZE.heap, jeBetrieb: LG.LESEGRENZE.jeBetrieb };
    for (const [art, zeit] of [["start", "05:30"], ["ende", "05:38"]]) {
      vi.setSystemTime(new Date(`${TAG}T${zeit}:00Z`));
      const standVorher = Number((await gelesen(IM_LAUF)).stand);
      LG.LESEGRENZE.heap = () => ({ heap_size_limit: 1, used_heap_size: 1 });
      LG.LESEGRENZE.jeBetrieb = 4;
      LG.lesegrenzeZuruecksetzen();
      abdruecke.n = 0;
      let antworten;
      try { antworten = await Promise.all(tokensIm.map((token) => anfrage("/api/stempeln", { token, rumpf: { art } }))); }
      finally { LG.LESEGRENZE.heap = vorher.heap; LG.LESEGRENZE.jeBetrieb = vorher.jeBetrieb; }
      expect(antworten.map((a) => a.status)).toEqual(Array(P).fill(200));
      expect(abdruecke.n).toBe(0);
      const g = await gelesen(IM_LAUF);
      expect(Number(g.stand) - standVorher).toBeLessThanOrEqual(2);
      antworten.forEach((a, i) => expect(g.bestand.mandanten[0].einstempeln[`p${i}|${TAG}`]).toEqual(a.eintrag));
      expect(mitwirkende(g, "2026-11")).toEqual(alle);
    }
  });

  it("in einen Monat VOR einem offenen Korrekturmonat: geht allein, mitwirkend nach dem Fingerabdruck beider Monate", async () => {
    vi.setSystemTime(new Date("2026-11-01T05:00:00Z"));
    const antworten = await Promise.all(tokensD.map((token, i) =>
      anfrage("/api/stempeln", { token, rumpf: { art: i === 5 ? "ende" : "start" } })));
    expect(antworten.map((a) => a.status)).toEqual(Array(P).fill(200));
    expect(antworten[5].datum).toBe("2026-10-31");
    const g = await gelesen(DAVOR);
    /* In den Oktober schrieb nur p5; in den November alle anderen (p5 über das Konto, wie beim eigenen Weg). */
    expect(mitwirkende(g, "2026-10")).toEqual(["p5"]);
    expect(mitwirkende(g, "2026-11").filter((x) => x !== "p5")).toEqual(alle.filter((x) => x !== "p5"));
  });
});

describe("laufende Korrektur und knapper Speicher", () => {
  it("Reicht er für die Rechnung der Mitwirkenden nicht: 503 ohne Speichern, derselbe Stempel geht später durch", async () => {
    vi.setSystemTime(new Date("2026-11-12T05:00:00Z"));
    const raum = "p0-last-zu-gross";
    const { kontoSchreiben } = await import("../server/lib/konten.mjs");
    const { ablageSchluessel } = await import("../server/lib/codes.mjs");
    /* Offen ist der Dezember: Der Stempel im November liegt davor, dort entscheidet der Fingerabdruck. */
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [{ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB 1" }],
      dienstarten: [], personen: [{ id: "p0", vorname: "V", nachname: "N0", rolle: "mitarbeiter", bereich: "e1",
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }], abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {},
      monatsabschluss: { "2026-12": { korrektur: { offen: true, anlass: "fehler", grund: "Prüfung bei knappem Speicher" } } } }] },
      { durch: "Pruefung" });
    await kontoSchreiben(laden(), ablageSchluessel("ENGP-0000-0001"), { name: "Probe", betrieb: 0, mandantId: "m1",
      angelegt: "2026-01-01T00:00:00.000Z", bestand: raum, rolle: "mitarbeiter", person: "p0" });
    const { token } = await anfrage("/api/anmelden", { rumpf: { zugangscode: "ENGP-0000-0001" } });
    const rumpf = { art: "start", clientEventId: "11111111-2222-4333-8444-555555555555" };
    const vorher = LG.LESEGRENZE.heap;
    LG.LESEGRENZE.heap = () => ({ heap_size_limit: 1, used_heap_size: 1 });
    LG.lesegrenzeZuruecksetzen();
    let abgewiesen;
    try { abgewiesen = await anfrage("/api/stempeln", { token, rumpf }); }
    finally { LG.LESEGRENZE.heap = vorher; }
    expect(abgewiesen).toMatchObject({ status: 503, code: "KORREKTUR_SPEICHER" });
    expect((await B.bestandLesen(laden(), raum)).bestand.mandanten[0].einstempeln).toEqual({});
    expect((await anfrage("/api/stempeln", { token, rumpf })).status).toBe(200);
    const m = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect(Object.keys(m.einstempeln)).toEqual(["p0|2026-11-12"]);
  });
});

describe("Frist und Kennung beim gemeinsamen Lesen", () => {
  it("wer zu lange wartet, geht allein; die anderen warten weiter", async () => {
    let auf;
    const halt = new Promise((r) => { auf = r; });
    const lesen = async () => { await halt; return { ok: 1 }; };
    const a = gemeinsamLesen("frist", lesen);
    const b = gemeinsamLesen("frist", lesen, { fristMs: 30 });
    const c = gemeinsamLesen("frist", lesen);
    await expect(b).rejects.toMatchObject({ code: "LESEN_BELEGT" });
    auf();
    await expect(Promise.all([a, c])).resolves.toEqual([{ ok: 1 }, { ok: 1 }]);
  });

  it("die volle Reihe des Betriebs weist die gemeinsame Sitzungsprüfung nicht ab", async () => {
    vi.setSystemTime(new Date("2026-11-01T05:10:00Z"));
    const vorher = { heap: LG.LESEGRENZE.heap, jeBetrieb: LG.LESEGRENZE.jeBetrieb };
    LG.LESEGRENZE.heap = () => ({ heap_size_limit: 1, used_heap_size: 1 });
    LG.LESEGRENZE.jeBetrieb = 1;
    LG.lesegrenzeZuruecksetzen();
    try {
      const laeuft = await LG.lesenBelegen(1, { sitzung: "x", betrieb: "anderer" });
      const wartet = LG.lesenBelegen(1, { sitzung: "y", betrieb: `${KORREKTUR}|m1` });
      const stempel = anfrage("/api/stempeln", { token: tokensK[2], rumpf: { art: "ende" } });
      await new Promise((r) => setTimeout(r, 100));
      laeuft();
      (await wartet)();
      expect((await stempel).status).toBe(200);
    } finally {
      LG.LESEGRENZE.heap = vorher.heap; LG.LESEGRENZE.jeBetrieb = vorher.jeBetrieb;
    }
  });
});

describe("ein Lesevorgang für viele", () => {
  const offen = () => { let auf; const p = new Promise((r) => { auf = r; }); return { p, auf }; };

  it("wer während eines Durchgangs kommt, bekommt den nächsten — nie ein vor seinem Eintreffen begonnenes Lesen", async () => {
    let stand = 1;
    const erstes = offen();
    let aufrufe = 0;
    const lesen = async () => { aufrufe += 1; const s = stand; if (aufrufe === 1) await erstes.p; return { stand: s, liste: [s] }; };
    const a = gemeinsamLesen("k", lesen);
    stand = 2;                                        // z. B. eine Sperre, nachdem das erste Lesen begonnen hat
    const b = gemeinsamLesen("k", lesen), c = gemeinsamLesen("k", lesen);
    erstes.auf();
    const [ea, eb, ec] = await Promise.all([a, b, c]);
    expect([ea.stand, eb.stand, ec.stand]).toEqual([1, 2, 2]);
    expect(eb).toBe(ec);
    expect(aufrufe).toBe(2);
    expect(() => { eb.liste.push(3); }).toThrow(TypeError);
    /* Danach ist nichts gemerkt. */
    stand = 3;
    expect((await gemeinsamLesen("k", lesen)).stand).toBe(3);
  });

  it("ein Fehler trifft den Durchgang, nicht den nächsten", async () => {
    const erstes = offen();
    let aufrufe = 0;
    const lesen = async () => { aufrufe += 1; if (aufrufe === 1) await erstes.p; if (aufrufe === 2) throw new Error("belegt"); return {}; };
    const a = gemeinsamLesen("f", lesen);
    const b = gemeinsamLesen("f", lesen), c = gemeinsamLesen("f", lesen);
    erstes.auf();
    const erg = await Promise.allSettled([a, b, c]);
    expect(erg.map((e) => e.status)).toEqual(["fulfilled", "rejected", "rejected"]);
    await expect(gemeinsamLesen("f", lesen)).resolves.toEqual({});
  });
});

describe("Anteil am gemeinsamen Lesen", () => {
  it("ist je Anteil begrenzt und nach Ende, Fehler und Ablauf wieder frei", async () => {
    let los;
    const tor = new Promise((r) => { los = r; });
    const offen = Array.from({ length: JE_ANTEIL }, () => gemeinsamLesen("a", async () => { await tor; return 1; }, { anteil: "k1" }));
    await expect(gemeinsamLesen("a", async () => 1, { anteil: "k1" })).rejects.toMatchObject({ code: LG.LESEN_BELEGT });
    const andere = gemeinsamLesen("a", async () => 2, { anteil: "k2" });
    los();
    await Promise.all([...offen, andere]);
    await expect(gemeinsamLesen("a", async () => 3, { anteil: "k1" })).resolves.toBe(3);
    const fehler = Array.from({ length: JE_ANTEIL }, () => gemeinsamLesen("b", async () => { throw new Error("x"); }, { anteil: "k3" }).catch(() => "f"));
    await Promise.all(fehler);
    const nie = Array.from({ length: JE_ANTEIL }, () => gemeinsamLesen("c", () => new Promise(() => {}), { anteil: "k4", fristMs: 30 }).catch(() => "z"));
    await Promise.all(nie);
    await expect(gemeinsamLesen("d", async () => 4, { anteil: "k3" })).resolves.toBe(4);
    await expect(gemeinsamLesen("d", async () => 5, { anteil: "k4" })).resolves.toBe(5);
  });
});

describe("Grenze der Wartenden", () => {
  it("über der Grenze kommt die Absage der Lesegrenze, die Wartenden davor werden bedient", async () => {
    let auf;
    const halt = new Promise((r) => { auf = r; });
    const alle = Array.from({ length: WARTEND_JE_SCHLUESSEL + 1 }, () => gemeinsamLesen("g", async () => { await halt; return {}; }));
    await expect(gemeinsamLesen("g", async () => ({}))).rejects.toMatchObject({ code: "LESEN_BELEGT", wartet: 3 });
    auf();
    await expect(Promise.all(alle)).resolves.toHaveLength(WARTEND_JE_SCHLUESSEL + 1);
  });
});

describe("Tafeln im gemeinsamen Lauf", () => {
  it("die erste Ergänzung kopiert, weitere ergänzen die eigene Kopie; der gelesene Betrieb bleibt unberührt", () => {
    const gelesen = { id: "m1", einstempeln: { a: 1 }, erfassung: {} };
    const eigene = new WeakSet();
    const eins = mitStempelEintraegen(gelesen, { einstempeln: { b: 2 } }, eigene);
    const zwei = mitStempelEintraegen(eins, { einstempeln: { c: 3 }, erfassung: { c: 4 } }, eigene);
    expect(gelesen).toEqual({ id: "m1", einstempeln: { a: 1 }, erfassung: {} });
    expect(zwei.einstempeln).toBe(eins.einstempeln);
    expect(zwei).toEqual({ id: "m1", einstempeln: { a: 1, b: 2, c: 3 }, erfassung: { c: 4 } });
    /* Allein (ohne gemeinsamen Lauf) wird immer kopiert. */
    expect(mitStempelEintraegen(zwei, { einstempeln: { d: 5 } }).einstempeln).not.toBe(zwei.einstempeln);
  });
});

describe("Stempel nachschlagen", () => {
  const id = "0b6f3c1e-2a44-4c1b-9a7d-3f1f6a0c9d11";
  const tafel = () => ({
    [`p1|${TAG}`]: { ereignisStart: id }, "p1|2026-10-01": { ereignisEnde: "alt" }, [`p2|${TAG}`]: { ereignisStart: "fremd" },
    "p1|2026-11-09": { abschnitt2: { ereignisEnde: "zweites" } },
  });
  const nurNachschlagen = (t) => new Proxy(t, { ownKeys: () => { throw new Error("alle Stempel durchgegangen"); } });

  it("findet im Fenster, ohne alle Stempel des Betriebs durchzugehen", () => {
    const m = { einstempeln: nurNachschlagen(tafel()) };
    expect(ereignisFinden(m, "p1", id, TAG)).toMatchObject({ schluessel: `p1|${TAG}`, datum: TAG, art: "start" });
    expect(ereignisFinden(m, "p1", "zweites", TAG)).toMatchObject({ datum: "2026-11-09", art: "ende", abschnitt: 2 });
    expect(ereignisFinden(m, "p1", "fremd", TAG)).toBeNull();
    expect(ereignisFinden(m, "p1", "alt", TAG)).toBeNull();
    /* Offline spät eingegangen: Der Ereignistag zieht das Fenster zurück. */
    expect(ereignisFinden(m, "p1", "alt", TAG, "2026-10-02")).toMatchObject({ datum: "2026-10-01" });
  });

  it("ein sehr weites Fenster liefert dasselbe über alle Schlüssel", () => {
    expect(stempelSchluessel(tafel(), "p1", "2000-01-01", "2026-12-31").map(([, d]) => d).sort())
      .toEqual(["2026-10-01", "2026-11-09", TAG]);
    expect(stempelSchluessel(tafel(), "p1", "2026-11-09", TAG).map(([, d]) => d)).toEqual(["2026-11-09", TAG]);
  });
});
