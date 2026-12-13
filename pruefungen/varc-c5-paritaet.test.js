/* Variante C, Schritt C5: Segmentschreiber mit Parität (teileSchreiben, Option `paritaet`) gegen bestandSchreiben.
   Gleichwertigkeit: zwei Räume mit gleichem Inhalt, dieselbe Änderung einmal über den vollen Schreiber (ganzer Bestand) und
   einmal über den Segmentschreiber (Kern und nur die berührten Scherben). Danach müssen der gelesene Bestand und die
   Abdrücke im Standvermerk gleich sein. Feste Uhr, Wegwerfablage. VARIANTE-C-PLAN.md 1.3 Nr. 1, I6. */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const JETZT = "2026-12-09T09:00:00.000Z";
const kopie = (x) => JSON.parse(JSON.stringify(x));
let wurzel, laden, B, G, S;

function betrieb(id, monate, personen = 3) {
  const abweichungen = {}, erfassung = {}, einstempeln = {};
  for (const mon of monate) for (let p = 0; p < personen; p++) for (const t of ["03", "04", "17"]) {
    const k = `${id}p${p}|${mon}-${t}`;
    abweichungen[k] = t === "17" ? "N" : "F";
    erfassung[k] = { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" };
    einstempeln[k] = { start: "05:58", ende: "14:02", quelle: "app" };
  }
  const person = (pid, rolle) => ({ id: pid, vorname: "V", nachname: `N${pid}`, rolle, bereich: rolle === "leitung" ? "ALLE" : "e1",
    qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
  return { id, name: `Haus ${id}`, einheiten: [{ id: "e1", name: "Station" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "N", name: "Nacht", start: "22:00", ende: "06:00" }],
    personen: [person(`${id}l`, "leitung"), ...Array.from({ length: personen }, (_, p) => person(`${id}p${p}`, "mitarbeiter"))],
    abweichungen, erfassung, einstempeln, anfragen: [], nachrichten: [], abwesenheiten: [] };
}
const MONATE = ["2026-09", "2026-10", "2026-11", "2026-12"];
const bestandZwei = () => ({ version: 9, mandanten: [betrieb("m1", MONATE), betrieb("m2", MONATE)] });

let nr = 0;
async function angelegt(was) {
  const raum = `varc5-${was}-${++nr}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(bestandZwei())), { durch: "Pruefung" });
  return raum;
}
const vermerk = async (raum) => {
  const z = await laden().get(`stand-zeiger:${raum}`, { type: "json" }).catch(() => null);
  const g = await B.bestandLesenStreng(laden(), raum);
  const v = await laden().get(`stand:${raum}:${g.stand}`, { type: "json" });
  return { g, abd: v && v.abdruecke, zeiger: z };
};

/**
 * Dieselbe Änderung auf beiden Wegen. `aendern` bekommt eine Kopie des ganzen Bestands; `ids` sind die Scherben, die der
 * Segmentschreiber bekommt (die Auswahl), `mitKern` ob der Kern mitgeht.
 */
async function beideWege(was, aendern, ids, mitKern = false) {
  const rv = await angelegt(`${was}-voll`), rt = await angelegt(`${was}-teil`);
  const gv = await B.bestandLesenStreng(laden(), rv);
  const neuV = kopie(gv.bestand);
  aendern(neuV);
  const ev = await B.bestandSchreiben(laden(), rv, neuV, { erwarteterStand: gv.stand, durch: "Pruefung" });

  const gt = await B.bestandLesenStreng(laden(), rt);
  const neuT = kopie(gt.bestand);
  aendern(neuT);
  const z = S.zerlegen(neuT);
  const scherben = ids.map((id) => {
    const [mandantId, monat] = id.split("::");
    return z.scherben.get(id) || { mandantId, monat, felder: {} };
  });
  const et = await B.teileSchreiben(laden(), rt, { ...(mitKern ? { kern: z.kern } : {}), scherben },
    { erwarteterStand: gt.stand, erwarteteEpoche: gt.epoche, durch: "Pruefung", paritaet: true });
  return { ev, et, v: await vermerk(rv), t: await vermerk(rt) };
}

const gleichwertig = ({ ev, et, v, t }) => {
  expect(ev.ok).toBe(true);
  expect(et.ok).toBe(true);
  expect(et.stand).toBe(ev.stand);
  expect(et.planVerworfen).toBe(ev.planVerworfen);
  expect(t.g.bestand).toEqual(v.g.bestand);
  expect(t.abd).toEqual(v.abd);
};

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-varc5-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  delete process.env.CENTRIC_TEILPUT_INKREMENTELL;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  S = await import("../server/lib/scherben.mjs");
}, 60000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("C5: Segmentschreiber mit Parität ist gleichwertig zu bestandSchreiben", () => {
  it("eine Zelle in einem Monat", async () => {
    gleichwertig(await beideWege("zelle", (b) => { b.mandanten[0].abweichungen["m1p0|2026-11-03"] = "N"; }, ["m1::2026-11"]));
  });

  it("Kern und Zelle zugleich (Kern über den Segmentschreiber)", async () => {
    gleichwertig(await beideWege("kern", (b) => {
      b.mandanten[0].name = "Haus eins";
      b.mandanten[0].abweichungen["m1p1|2026-12-04"] = "N";
    }, ["m1::2026-12"], true));
  });

  it("ein Monat ganz geleert: die Scherbe entfällt auf beiden Wegen", async () => {
    const r = await beideWege("leer", (b) => {
      for (const f of ["abweichungen", "erfassung", "einstempeln"])
        for (const k of Object.keys(b.mandanten[0][f])) if (k.includes("|2026-09-")) delete b.mandanten[0][f][k];
    }, ["m1::2026-09"]);
    gleichwertig(r);
    expect(Object.keys(r.t.abd)).not.toContain("m1::2026-09");
  });

  it("F36: ein Planeintrag jenseits der Frist wird auf beiden Wegen verworfen und gezählt", async () => {
    const r = await beideWege("f36", (b) => {
      b.mandanten[0].abweichungen["m1p0|2023-03-08"] = "F";
      b.mandanten[0].abweichungen["m1p0|2026-11-04"] = "N";
    }, ["m1::2023-03", "m1::2026-11"]);
    expect(r.ev.planVerworfen).toBe(1);
    gleichwertig(r);
    expect(Object.keys(r.t.abd)).not.toContain("m1::2023-03");
  });

  it("die Scherbe des anderen Betriebs bleibt unberührt (Abdruck gleich, nicht gelesen oder geschrieben)", async () => {
    const r = await beideWege("fremd", (b) => { b.mandanten[0].abweichungen["m1p2|2026-10-17"] = "F"; }, ["m1::2026-10"]);
    gleichwertig(r);
    const vorher = await vermerk(await angelegt("fremd-basis"));
    for (const id of Object.keys(vorher.abd).filter((x) => x.startsWith("m2::"))) expect(r.t.abd[id]).toBe(vorher.abd[id]);
  });
});

describe("C5: fail-closed und unverändert ohne Option", () => {
  it("ein Nachtrag auf einem Monatsfeld ist nicht gleichwertig herstellbar: unbestimmt, nichts geschrieben", async () => {
    const raum = await angelegt("nachtrag");
    const g = await B.bestandLesenStreng(laden(), raum);
    const neu = kopie(g.bestand);
    neu.mandanten[0].modulBerichtigungen = [{ id: "b1", feld: "abweichungen", schluessel: "m1p0|2026-11-03", originalPruef: "x" }];
    const z = S.zerlegen(neu);
    const erg = await B.teileSchreiben(laden(), raum, { kern: z.kern, scherben: [z.scherben.get("m1::2026-11")] },
      { erwarteterStand: g.stand, erwarteteEpoche: g.epoche, durch: "Pruefung", paritaet: true });
    expect(erg).toEqual({ ok: false, grund: "unbestimmt" });
    expect((await B.bestandLesenStreng(laden(), raum)).stand).toBe(g.stand);
  });

  it("ohne Option schreibt der Segmentschreiber wie bisher, was der Aufrufer bringt (auch jenseits der Frist)", async () => {
    const raum = await angelegt("ohne");
    const g = await B.bestandLesenStreng(laden(), raum);
    const erg = await B.teileSchreiben(laden(), raum,
      { scherben: [{ mandantId: "m1", monat: "2023-03", felder: { abweichungen: { "m1p0|2023-03-08": "F" } } }] },
      { erwarteterStand: g.stand, erwarteteEpoche: g.epoche, durch: "Pruefung" });
    expect(erg.ok).toBe(true);
    expect(erg.planVerworfen).toBeUndefined();
    expect((await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0].abweichungen["m1p0|2023-03-08"]).toBe("F");
  });

  it("veralteter Stand mit Option: weiter Konflikt ohne Zusammenführen", async () => {
    const raum = await angelegt("konflikt");
    const g = await B.bestandLesenStreng(laden(), raum);
    const erg = await B.teileSchreiben(laden(), raum,
      { scherben: [{ mandantId: "m1", monat: "2026-11", felder: { abweichungen: { "m1p0|2026-11-03": "N" } } }] },
      { erwarteterStand: String(Number(g.stand) - 1 || 99), erwarteteEpoche: g.epoche, durch: "Pruefung", paritaet: true });
    expect(erg.ok).toBe(false);
    expect(erg.grund).toBe("konflikt");
  });
});
