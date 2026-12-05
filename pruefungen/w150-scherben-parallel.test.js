/* ==========================================================================
   W150: Scherben eines Lesens gleichzeitig lesen, begrenzt (TEILPUT-STUFE2.md Abschnitt 8, Abhilfe 1)

   bestand.mjs las die Monatsscherben nacheinander: eine Runde der Ereignisschleife je Scherbe. Unter Last wartete ein
   anderer Betrieb deshalb bei jedem Lesen Dutzende Runden. Jetzt liest bestand.mjs gleichzeitig, aber höchstens
   SCHERBEN_LESEN.gleichzeitig Scherben auf einmal, damit Dateideskriptoren und Speicher begrenzt bleiben.
   Das betrifft rohLesen (strenges und mildes Lesen) und auswahlLesen (Segmentweg).
   Geprüft:
   1. Gleichzeitigkeit: Es laufen mehr als eine Lesung zugleich, nie mehr als die Grenze.
   2. Alt gegen neu: Grenze 1 entspricht dem früheren Weg, eine Lesung nach der anderen. Das Ergebnis ist tief gleich
      und als Text gleich, einschließlich der Schlüsselfolge, des Ergebnisses der Auswahl und des Abdrucks im Segmentlesen.
   3. Fehler wie bisher: Bei zwei beschädigten Scherben nennt das strenge Lesen dieselbe (die erste in der Liste) mit
      demselben Code. Das milde Lesen liefert dasselbe Ergebnis und zählt „unlesbar“ gleich oft. Eine fehlende Scherbe
      wird gleich behandelt. Es gibt keine unbehandelte Ablehnung, und beim Abbruch läuft keine Lesung mehr.
   Aufruf: npx vitest run pruefungen/w150-scherben-parallel.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, writeFile, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const spur = { laufend: 0, max: 0, verzoegerung: 2, fehlt: null };
vi.mock("../server/lib/ablage.mjs", async (original) => {
  const echt = await original();
  const SCHERBE = /^scherbe:/;
  const umhuellen = (fn) => async (k, ...r) => {
    if (!SCHERBE.test(String(k))) return fn(k, ...r);
    spur.laufend += 1; spur.max = Math.max(spur.max, spur.laufend);
    try {
      await new Promise((w) => setTimeout(w, spur.verzoegerung));
      if (spur.fehlt && String(k) === spur.fehlt) return null;
      return await fn(k, ...r);
    } finally { spur.laufend -= 1; }
  };
  return { ...echt, getStore: (angabe) => {
    const s = echt.getStore(angabe);
    return { ...s, get: umhuellen(s.get.bind(s)), getWithMetadata: umhuellen(s.getWithMetadata.bind(s)) };
  } };
});

let wurzel, laden, B, R, Z;
const MONATE = Array.from({ length: 24 }, (_, i) => `${2025 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`);

async function raumAnlegen(raum) {
  const plan = {}, stempel = {};
  for (const mo of MONATE) for (const p of ["a1", "b1"]) {
    plan[`${p}|${mo}-05`] = "F"; plan[`${p}|${mo}-06`] = "F";
    stempel[`${p}|${mo}-05`] = { start: "06:00", ende: "14:00", quelle: "app" };
  }
  await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [{ id: "m1", name: "Haus",
    einheiten: [{ id: "e1", name: "WB 1" }], dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
    personen: ["l1", "a1", "b1"].map((id) => ({ id, vorname: "V", nachname: id, rolle: id === "l1" ? "leitung" : "mitarbeiter",
      bereich: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] })),
    abweichungen: plan, abwesenheiten: [], erfassung: {}, einstempeln: stempel }] }, { durch: "Pruefung" });
}
const dateiVon = (schluessel) => path.join(wurzel, "centric",
  `${schluessel.replace(/[^A-Za-z0-9_-]/g, (z) => `%${z.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`)}.json`);
const scherbe = (raum, monat) => `scherbe:${raum}:m1:${monat}`;

/** Liest mit der Grenze n; gibt Ergebnis oder Fehler und die höchste Gleichzeitigkeit zurück. */
async function mitGrenze(n, arbeit) {
  const vorher = B.SCHERBEN_LESEN.gleichzeitig;
  B.SCHERBEN_LESEN.gleichzeitig = n;
  spur.max = 0;
  try {
    try { return { wert: await arbeit(), max: spur.max }; } catch (e) { return { fehler: e, max: spur.max, laufendBeimFehler: spur.laufend }; }
  } finally { B.SCHERBEN_LESEN.gleichzeitig = vorher; }
}
const text = (x) => JSON.stringify(x);
const fehlerBild = (e) => e && { code: e.code, message: String(e.message), name: e.name };

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w150-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  R = await import("../server/lib/raumsperre.mjs");
  Z = await import("../server/lib/gesund-zaehler.mjs");
});
afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

describe("W150 begrenzt gleichzeitig", () => {
  it("die Grenze ist eine kleine Zahl (4 bis 8)", () => {
    expect(B.SCHERBEN_LESEN.gleichzeitig).toBeGreaterThanOrEqual(4);
    expect(B.SCHERBEN_LESEN.gleichzeitig).toBeLessThanOrEqual(8);
  });
  it.each([
    ["strenges Lesen", (raum) => B.bestandLesenStreng(laden(), raum)],
    ["mildes Lesen", (raum) => B.bestandLesen(laden(), raum)],
    ["strenges Lesen unter der Sperre (Segmente)", (raum) => R.unterRaumsperre(raum, () => B.bestandLesenStreng(laden(), raum, { segmente: true, merken: false }))],
    ["Auswahl unter der Sperre", (raum) => R.unterRaumsperre(raum, () => B.bestandLesenAuswahlStreng(laden(), raum, () => MONATE.map((m) => `m1::${m}`)))],
  ])("%s: mehr als eine Lesung zugleich, nie mehr als die Grenze", async (_n, lies) => {
    const raum = `w150-g-${Math.random().toString(16).slice(2, 8)}`;
    await raumAnlegen(raum);
    const r = await mitGrenze(B.SCHERBEN_LESEN.gleichzeitig, () => lies(raum));
    expect(r.fehler).toBeUndefined();
    expect(r.max).toBeGreaterThan(1);
    expect(r.max).toBeLessThanOrEqual(B.SCHERBEN_LESEN.gleichzeitig);
  });
});

describe("W150 alt (Grenze 1) gegen neu: dasselbe Ergebnis", () => {
  it.each([
    ["strenges Lesen", (raum) => B.bestandLesenStreng(laden(), raum)],
    ["mildes Lesen", (raum) => B.bestandLesen(laden(), raum)],
    ["Segmente unter der Sperre", (raum) => R.unterRaumsperre(raum, () => B.bestandLesenStreng(laden(), raum, { segmente: true, merken: false }))],
    ["Auswahl (jeder dritte Monat, Reihenfolge rückwärts übergeben)", (raum) => R.unterRaumsperre(raum,
      () => B.bestandLesenAuswahlStreng(laden(), raum, () => MONATE.filter((_m, i) => i % 3 === 0).reverse().map((m) => `m1::${m}`)))],
  ])("%s", async (_n, lies) => {
    const raum = `w150-v-${Math.random().toString(16).slice(2, 8)}`;
    await raumAnlegen(raum);
    spur.verzoegerung = 0;
    try {
      const alt = await mitGrenze(1, () => lies(raum));
      /* Wechselnde Verzögerungen: Die Lesungen werden in anderer Reihenfolge fertig als begonnen. */
      let z = 0;
      spur.verzoegerung = 0;
      const vorherV = Object.getOwnPropertyDescriptor(spur, "verzoegerung");
      Object.defineProperty(spur, "verzoegerung", { get: () => [7, 0, 3, 1, 5][z++ % 5], configurable: true });
      let neu;
      try { neu = await mitGrenze(6, () => lies(raum)); } finally { Object.defineProperty(spur, "verzoegerung", vorherV); }
      expect(alt.max).toBe(1);
      expect(neu.max).toBeGreaterThan(1);
      expect(neu.wert).toStrictEqual(alt.wert);
      expect(text(neu.wert)).toBe(text(alt.wert));
      expect(Object.keys(neu.wert.bestand.mandanten[0].abweichungen)).toEqual(Object.keys(alt.wert.bestand.mandanten[0].abweichungen));
    } finally { spur.verzoegerung = 2; }
  });
});

describe("W150 Fehlerfälle wie bisher", () => {
  async function zweiBeschaedigt() {
    const raum = `w150-f-${Math.random().toString(16).slice(2, 8)}`;
    await raumAnlegen(raum);
    for (const mo of ["2025-07", "2026-03"]) {
      const d = dateiVon(scherbe(raum, mo));
      await readFile(d);
      await writeFile(d, "{kaputt");
    }
    return raum;
  }

  it("strenges Lesen: dieselbe Scherbe (die erste der Liste), derselbe Code; keine Lesung läuft nach; keine unbehandelte Ablehnung", async () => {
    const raum = await zweiBeschaedigt();
    const ohne = [];
    const merke = (e) => ohne.push(e);
    process.on("unhandledRejection", merke);
    try {
      const alt = await mitGrenze(1, () => B.bestandLesenStreng(laden(), raum));
      const neu = await mitGrenze(6, () => B.bestandLesenStreng(laden(), raum));
      expect(alt.fehler && alt.fehler.code).toBe("BESTAND_UNLESBAR");
      expect(String(alt.fehler.message)).toContain("2025-07");
      expect(fehlerBild(neu.fehler)).toEqual(fehlerBild(alt.fehler));
      expect(neu.laufendBeimFehler).toBe(0);
      /* Auch unter der Sperre und in der Auswahl. */
      const sAlt = await mitGrenze(1, () => R.unterRaumsperre(raum, () => B.bestandLesenStreng(laden(), raum, { segmente: true, merken: false })));
      const sNeu = await mitGrenze(6, () => R.unterRaumsperre(raum, () => B.bestandLesenStreng(laden(), raum, { segmente: true, merken: false })));
      expect(fehlerBild(sNeu.fehler)).toEqual(fehlerBild(sAlt.fehler));
      expect(sNeu.laufendBeimFehler).toBe(0);
      const wahl = () => MONATE.map((m) => `m1::${m}`);
      const aAlt = await mitGrenze(1, () => R.unterRaumsperre(raum, () => B.bestandLesenAuswahlStreng(laden(), raum, wahl)));
      const aNeu = await mitGrenze(6, () => R.unterRaumsperre(raum, () => B.bestandLesenAuswahlStreng(laden(), raum, wahl)));
      expect(aAlt.fehler && aAlt.fehler.code).toBe("BESTAND_UNLESBAR");
      expect(fehlerBild(aNeu.fehler)).toEqual(fehlerBild(aAlt.fehler));
      expect(aNeu.laufendBeimFehler).toBe(0);
      await new Promise((w) => setTimeout(w, 50));
      expect(spur.laufend).toBe(0);
    } finally { process.off("unhandledRejection", merke); }
    expect(ohne).toEqual([]);
  });

  it("mildes Lesen: dasselbe Ergebnis mit Lücken, „unlesbar“ gleich oft gezählt", async () => {
    const raum = await zweiBeschaedigt();
    const z0 = Z.zaehlung().unlesbar || 0;
    const alt = await mitGrenze(1, () => B.bestandLesen(laden(), raum));
    const z1 = Z.zaehlung().unlesbar || 0;
    const neu = await mitGrenze(6, () => B.bestandLesen(laden(), raum));
    const z2 = Z.zaehlung().unlesbar || 0;
    expect(alt.fehler).toBeUndefined();
    expect(text(neu.wert)).toBe(text(alt.wert));
    expect(z1 - z0).toBeGreaterThanOrEqual(2);
    expect(z2 - z1).toBe(z1 - z0);
  });

  it("gelistete, aber fehlende Scherbe: gleich behandelt (streng und Auswahl)", async () => {
    const raum = `w150-l-${Math.random().toString(16).slice(2, 8)}`;
    await raumAnlegen(raum);
    spur.fehlt = scherbe(raum, "2025-09");
    try {
      for (const lies of [() => B.bestandLesenStreng(laden(), raum), () => B.bestandLesen(laden(), raum),
        () => R.unterRaumsperre(raum, () => B.bestandLesenAuswahlStreng(laden(), raum, () => MONATE.map((m) => `m1::${m}`)))]) {
        const alt = await mitGrenze(1, lies);
        const neu = await mitGrenze(6, lies);
        expect(fehlerBild(neu.fehler)).toEqual(fehlerBild(alt.fehler));
        expect(text(neu.wert)).toBe(text(alt.wert));
      }
    } finally { spur.fehlt = null; }
  });
});
