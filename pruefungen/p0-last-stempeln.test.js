/* ==========================================================================
   STEMPELN UND LESEN BEI GROSSEN BETRIEBEN (Stabilisierung 14.12.2026)

   - Viele gleichzeitige Stempel füllen die Reihe der Lesegrenze nicht: Die
     Sitzungsprüfungen teilen sich ein Lesen des Kerns (gemeinsam-lesen.mjs).
   - Stempeln legt keine zweite, tiefe Kopie des Bestands an (Lesecache).
   - Ein gemeinsamer Lauf kopiert Stempel- und Zeittafel einmal, nicht je Stempel.
   - Die Wiederholungsprüfung schlägt Tage nach, statt alle Stempel durchzugehen.
   - Ein großer Bestand wird beim Lesen nicht als ein Text gebaut; die Bytes bleiben gleich.
   - Offene Antworten sind auf ein Budget angerechnet; wer nicht liest, verliert die Verbindung.
   - Auch bei offener Korrekturrevision wird gebündelt, ohne Mitwirkende zu verlieren.
   - Wartende beim gemeinsamen Lesen haben eine eigene Frist und hängen nicht an der ersten Sitzung.
   Aufruf: npx vitest run pruefungen/p0-last-stempeln.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { gemeinsamLesen, WARTEND_JE_SCHLUESSEL } from "../server/lib/gemeinsam-lesen.mjs";
import { mitStempelEintraegen } from "../server/lib/stempel-buendel.mjs";
import { ANTWORTPUFFER, jsonGepuffert, offeneAntwortBytes } from "../server/lib/antwortpuffer.mjs";
import { SENDEFRIST, mitSendefristSenden } from "../server/lib/sendefrist.mjs";
import { Readable, Writable } from "node:stream";
import { ereignisFinden, stempelSchluessel, tagePlus } from "../server/lib/zeiterfassung.mjs";

const kopien = { n: 0 };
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
const TAG = "2026-11-10";
const N = 30;
let wurzel, laden, daten, B, LG;
const tokens = [];
let leitungGross, leitungGross2;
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
  /* Offene Korrektur für Oktober; p5 hat am 31.10. um 22 Uhr begonnen und noch nicht ausgestempelt. */
  const k = bestand(Array.from({ length: N }, (_, i) => person(i)));
  k.mandanten[0].monatsabschluss = { "2026-10": { korrektur: { offen: true, anlass: "fehler", grund: "Prüfung der Bündelung" } } };
  k.mandanten[0].einstempeln["p5|2026-10-31"] = { start: "22:00", startAm: "2026-10-31T21:00:00.000Z" };
  await B.bestandSchreiben(laden(), KORREKTUR, k, { durch: "Pruefung" });
  for (let i = 0; i < N; i++)
    tokensK.push(await anmelden(`KORR-${String(i).padStart(4, "0")}-0001`, { bestand: KORREKTUR, rolle: "mitarbeiter", person: `p${i}` }));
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
  it("wird gebündelt; nur der Stempel in den korrigierten Monat geht allein und steht mit seiner Person als mitwirkend", async () => {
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
    /* Nicht ein Schreibvorgang je Stempel: der erste, der gemeinsame Lauf, der einzelne. */
    expect(Number(g.stand) - vorher).toBeLessThanOrEqual(4);
    /* p5 steht dort, nicht wer den gemeinsamen Lauf geführt hat. */
    expect(m.monatsabschluss["2026-10"].korrektur.autoren).toEqual(["p5"]);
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
