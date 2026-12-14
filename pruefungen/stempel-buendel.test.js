/* ==========================================================================
   GLEICHZEITIGE STEMPEL — ein gemeinsamer Schreibvorgang (lib/stempel-buendel.mjs)

   Alle Stempel kommen an und stehen im Bestand, jeder mit seiner eigenen
   Antwort; erfolgreich gemeldet wird nur, was geschrieben ist. Scheitert der
   gemeinsame Schreibvorgang, geht jeder seinen eigenen Weg.
   Aufruf: npx vitest run pruefungen/stempel-buendel.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { stempelBuendeln, EINZELN } from "../server/lib/stempel-buendel.mjs";

/* Gezählt und auf Wunsch gestört wird am Schreiber selbst. */
const schreiber = { aufrufe: 0, stoeren: /** @type {null | ((n: number, echt: any, store: any, raum: string) => Promise<any>)} */ (null) };
/* Lesegrenze: die nächsten `absagen` vollen Anteile werden abgewiesen (nicht der gemeinsame Anteil für den Kern);
   Protokoll: mitgeschrieben. */
const lese = { absagen: 0, voll: 0 };
const spuren = [];
const kernLesen = vi.hoisted(() => ({ merker: /** @type {any} */ (null) }));
vi.mock("../server/lib/gemeinsam-lesen.mjs", async (original) => {
  const echt = await original();
  const { AsyncLocalStorage } = await import("node:async_hooks");
  kernLesen.merker = new AsyncLocalStorage();
  return { ...echt, gemeinsamLesen: (schluessel, lesen) => echt.gemeinsamLesen(schluessel, () => kernLesen.merker.run(true, lesen)) };
});
vi.mock("../server/lib/lesegrenze.mjs", async (original) => {
  const echt = await original();
  return { ...echt, lesenBelegen: async (kosten, opt) => {
    /* Der erste volle Anteil gehört dem, der allein geht, der zweite dem Führenden des gemeinsamen Laufs. */
    if (lese.absagen > 0 && !kernLesen.merker?.getStore() && ++lese.voll === 2) {
      lese.absagen -= 1;
      throw Object.assign(new Error("Lesezugriffe ausgelastet"), { code: echt.LESEN_BELEGT, wartet: 2 });
    }
    return echt.lesenBelegen(kosten, opt);
  } };
});
vi.mock("../server/lib/schutz.mjs", async (original) => {
  const echt = await original();
  return { ...echt, protokoll: (...z) => { spuren.push(String(z[3])); return echt.protokoll(...z); } };
});
vi.mock("../server/lib/bestand.mjs", async (original) => {
  const echt = await original();
  const um = (name) => async (store, raum, inhalt, opt) => {
    schreiber.aufrufe += 1;
    if (schreiber.stoeren) await schreiber.stoeren(schreiber.aufrufe, echt, store, raum);
    return echt[name](store, raum, inhalt, opt);
  };
  return { ...echt, bestandSchreiben: um("bestandSchreiben"), teileSchreiben: um("teileSchreiben") };
});

const WIRT = "127.0.0.1:3000";
const RAUM = "stempel-buendel";
const TAG = "2026-11-10";
const N = 12;
const SCHALTER = "CENTRIC_STEMPEL_SEGMENTWEISE";
let wurzel, laden, daten, kontoSchreiben, ablageSchluessel, B;
const tokens = [];
let minute = 0;

let nr = 0;
const anfrage = async (pfad, { rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json",
    "x-forwarded-for": `10.8.${Math.floor(nr / 250)}.${nr % 250}`, ...(token ? { authorization: `Bearer ${token}` } : {}) };
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: "POST", headers: kopf, body: JSON.stringify(rumpf || {}) }), {});
  return { status: a.status, ...(await a.json().catch(() => ({}))) };
};
const stempeln = (i, rumpf = {}) => anfrage("/api/stempeln", { token: tokens[i], rumpf: { art: "start", ...rumpf } });
const betrieb = async () => (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];
const leeren = async () => {
  const g = await B.bestandLesen(laden(), RAUM);
  const b = JSON.parse(JSON.stringify(g.bestand));
  b.mandanten[0].einstempeln = {};
  await B.bestandSchreiben(laden(), RAUM, b, { erwarteterStand: g.stand, durch: "Pruefung" });
  schreiber.aufrufe = 0;
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${TAG}T05:00:00Z`));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-buendel-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  const person = (i) => ({ id: `p${i}`, vorname: "V", nachname: `N${i}`, rolle: "mitarbeiter", bereich: "e1",
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [{ id: "m1", name: "Haus",
    einheiten: [{ id: "e1", name: "WB 1" }], dienstarten: [], personen: Array.from({ length: N }, (_, i) => person(i)),
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {} }] }, { durch: "Pruefung" });
  for (let i = 0; i < N; i++) {
    const code = `BNDL-${String(i).padStart(4, "0")}-0001`;
    await kontoSchreiben(laden(), ablageSchluessel(code), { name: `Probe ${i}`, bestand: RAUM, rolle: "mitarbeiter",
      person: `p${i}`, betrieb: 0, mandantId: "m1", angelegt: "2026-01-01T00:00:00.000Z" });
    const a = await anfrage("/api/anmelden", { rumpf: { zugangscode: code } });
    expect(a.token, JSON.stringify(a)).toBeTruthy();
    tokens.push(a.token);
  }
});
afterAll(async () => { vi.useRealTimers(); delete process.env[SCHALTER]; await rm(wurzel, { recursive: true, force: true }); });

describe.each([["voller Weg", false], ["segmentweise", true]])("Gleichzeitige Stempel, %s", (_name, segmentweise) => {
  beforeEach(async () => {
    /* Feste Uhr, je Fall drei Minuten weiter: Die Lastbremse je Person zählt über die Minute. */
    vi.setSystemTime(new Date(Date.parse(`${TAG}T05:00:00Z`) + (minute += 3) * 60000));
    if (segmentweise) process.env[SCHALTER] = "true"; else delete process.env[SCHALTER];
    schreiber.stoeren = null;
    lese.absagen = 0; lese.voll = 0;
    await leeren();
  });

  it("alle werden gespeichert, mit weniger Schreibvorgängen als Stempeln; jede Antwort passt zum Bestand", async () => {
    const antworten = await Promise.all(tokens.map((_, i) => stempeln(i)));
    expect(antworten.map((a) => a.status)).toEqual(Array(N).fill(200));
    expect(schreiber.aufrufe).toBeLessThan(N);
    const m = await betrieb();
    antworten.forEach((a, i) => expect(m.einstempeln[`p${i}|${TAG}`]).toEqual(a.eintrag));
  });

  it("dieselbe Kennung zweimal gleichzeitig ergibt genau einen Stempel", async () => {
    const id = "0b6f3c1e-2a44-4c1b-9a7d-3f1f6a0c9d11";
    const [, , a, b] = await Promise.all([stempeln(0), stempeln(1),
      stempeln(2, { clientEventId: id }), stempeln(2, { clientEventId: id })]);
    expect([a.status, b.status]).toEqual([200, 200]);
    expect([a.wiederholt, b.wiederholt].filter(Boolean)).toHaveLength(1);
    expect(a.eintrag).toEqual(b.eintrag);
    expect((await betrieb()).einstempeln[`p2|${TAG}`]).toEqual(a.eintrag);
  });

  it("ein zweites Einstempeln im selben Lauf wird abgewiesen, die anderen bleiben unberührt", async () => {
    const antworten = await Promise.all([stempeln(0), stempeln(1), stempeln(1), stempeln(2)]);
    expect(antworten.map((a) => a.status).sort()).toEqual([200, 200, 200, 409]);
    expect(Object.keys((await betrieb()).einstempeln).sort()).toEqual([0, 1, 2].map((i) => `p${i}|${TAG}`));
  });

  it("scheitert der gemeinsame Schreibvorgang am Konflikt, stempelt jeder für sich — nichts geht verloren", async () => {
    /* Vor dem zweiten Schreiben (dem gemeinsamen) ändert jemand denselben Monat. */
    schreiber.stoeren = async (n, echt, store, raum) => {
      if (n !== 2) return;
      const g = await echt.bestandLesen(store, raum);
      const b = JSON.parse(JSON.stringify(g.bestand));
      b.mandanten[0].abweichungen = { [`p0|${TAG}`]: segmentweise ? "S" : "V" };
      await echt.bestandSchreiben(store, raum, b, { erwarteterStand: g.stand, durch: "Leitung" });
    };
    const antworten = await Promise.all(tokens.map((_, i) => stempeln(i)));
    expect(antworten.map((a) => a.status)).toEqual(Array(N).fill(200));
    expect(Object.keys((await betrieb()).einstempeln)).toHaveLength(N);
  });

  const kennung = (i) => `0b6f3c1e-2a44-4c1b-9a7d-3f1f6a0c9${String(100 + i)}`;

  it("wirft der gemeinsame Schreibvorgang einmal, stempelt jeder mit Kennung für sich — genau ein Stempel je Person", async () => {
    schreiber.stoeren = async (n) => { if (n === 2) throw new Error("Platte kurz voll"); };
    const antworten = await Promise.all(tokens.map((_, i) => stempeln(i, { clientEventId: kennung(i) })));
    expect(antworten.map((a) => a.status)).toEqual(Array(N).fill(200));
    const m = await betrieb();
    antworten.forEach((a, i) => expect(m.einstempeln[`p${i}|${TAG}`]).toEqual(a.eintrag));
  });

  it("wirft jedes Schreiben danach, meldet keiner davon Erfolg", async () => {
    schreiber.stoeren = async (n) => { if (n >= 2) throw new Error("Platte voll"); };
    const antworten = await Promise.all(tokens.map((_, i) => stempeln(i, { clientEventId: kennung(i) })));
    const m = await betrieb();
    antworten.forEach((a, i) => expect(!!m.einstempeln[`p${i}|${TAG}`]).toBe(a.status === 200));
    expect(antworten.filter((a) => a.status === 500).length).toBeGreaterThan(1);
  });

  it("ab dem Schreiben bekommt, wer keine Kennung trägt, den Fehler statt eines zweiten Versuchs", async () => {
    schreiber.stoeren = async (n) => { if (n === 2) throw new Error("Platte kurz voll"); };
    const antworten = await Promise.all(tokens.map((_, i) => stempeln(i)));
    const m = await betrieb();
    antworten.forEach((a, i) => expect(!!m.einstempeln[`p${i}|${TAG}`]).toBe(a.status === 200));
    expect(antworten.filter((a) => a.status === 500).length).toBeGreaterThan(1);
  });

  it("LESEN_BELEGT des Führenden vor dem Lesen trifft die Wartenden nicht", async () => {
    lese.absagen = 1;
    const antworten = await Promise.all(tokens.map((_, i) => stempeln(i)));
    expect(lese.absagen, "die Absage wurde nicht ausgelöst").toBe(0);
    expect(antworten.map((a) => a.status)).toEqual(Array(N).fill(200));
    expect(Object.keys((await betrieb()).einstempeln)).toHaveLength(N);
  });

  it("Standvermerk nennt wie einzeln den Namen hinter einem geschriebenen Stempel", async () => {
    await Promise.all(tokens.map((_, i) => stempeln(i)));
    expect((await B.bestandLesen(laden(), RAUM)).durch).toMatch(/^Probe \d+$/);
  });

  it("Absage im gemeinsamen Lauf steht auch bei Konflikt-Wiederholung nur einmal im Protokoll", async () => {
    expect((await stempeln(1)).status).toBe(200);
    schreiber.aufrufe = 0;
    spuren.length = 0;
    schreiber.stoeren = async (n, echt, store, raum) => {
      if (n !== 2) return;
      const g = await echt.bestandLesen(store, raum);
      const b = JSON.parse(JSON.stringify(g.bestand));
      b.mandanten[0].abweichungen = { [`p0|${TAG}`]: segmentweise ? "S2" : "V2" };
      await echt.bestandSchreiben(store, raum, b, { erwarteterStand: g.stand, durch: "Leitung" });
    };
    /* p0 geht allein, die übrigen gemeinsam; p1 ist schon eingestempelt. */
    const antworten = await Promise.all([0, 2, 1, 3].map((i) => stempeln(i)));
    expect(antworten.map((a) => a.status)).toEqual([200, 200, 409, 200]);
    expect(spuren.filter((z) => z.includes("schon gestempelt"))).toHaveLength(1);
  });

  it("ein übergroßer Rumpf wird beim Stempeln abgewiesen", async () => {
    expect((await stempeln(0, { fuell: "x".repeat(20000) })).status).toBe(413);
    expect((await betrieb()).einstempeln).toEqual({});
  });
});

describe("Tor", () => {
  it("ist die Warteschlange voll, kommt sofort die Absage der Raumsperre", async () => {
    let auf; const halt = new Promise((r) => { auf = r; });
    const wege = (x, h) => ({ wartendMax: 2, gemeinsam: async (a) => a.map((v) => ({ wert: v })), einzeln: async () => { await h; return x; } });
    const lauf = [stempelBuendeln("k3", 1, wege(1, halt)), stempelBuendeln("k3", 2, wege(2)), stempelBuendeln("k3", 3, wege(3))];
    await expect(stempelBuendeln("k3", 4, wege(4))).rejects.toMatchObject({ code: "RAUMSPERRE_ZEITGRENZE" });
    auf();
    expect(await Promise.all(lauf)).toEqual([1, 2, 3]);
  });

  const offen = () => { let auf; const p = new Promise((r) => { auf = r; }); return { p, auf }; };

  it("allein: eigener Weg; Wartende: ein gemeinsamer Lauf; EINZELN geht den eigenen Weg", async () => {
    const t = offen();
    const gemeinsam = vi.fn(async (a) => a.map((x) => (x === "c" ? EINZELN : { wert: `g-${x}` })));
    const lauf = (x, halt) => stempelBuendeln("k1", x, { gemeinsam, einzeln: async () => { await halt; return `e-${x}`; } });
    const alle = [lauf("a", t.p), lauf("b"), lauf("c"), lauf("d")];
    t.auf();
    expect(await Promise.all(alle)).toEqual(["e-a", "g-b", "e-c", "g-d"]);
    expect(gemeinsam).toHaveBeenCalledTimes(1);
    expect(await lauf("e")).toBe("e-e");
  });

  it("wer am Tor zu lange wartet, bekommt die Absage der Raumsperre; das Tor bleibt benutzbar", async () => {
    const t = offen();
    const wege = (x, halt) => ({ gemeinsam: async (a) => a.map(() => ({ wert: 1 })), einzeln: async () => { await halt; return x; }, zeitgrenzeMs: 20 });
    const erster = stempelBuendeln("k2", 1, wege("erster", t.p));
    await expect(stempelBuendeln("k2", 2, wege("zweiter"))).rejects.toMatchObject({ code: "RAUMSPERRE_ZEITGRENZE" });
    t.auf();
    expect(await erster).toBe("erster");
    expect(await stempelBuendeln("k2", 3, wege("dritter"))).toBe("dritter");
  });
});
