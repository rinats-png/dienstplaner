/* ==========================================================================
   Erkennungslauf Pause im Altbestand (werkzeug/erkennung-pause-altbestand.mjs, ENTSCHEIDUNGSLISTE P2-16)

   Nur synthetische Daten in Wegwerfordnern; kein Netz; feste Daten (keine Systemzeit). Geprüft: sauber ⇒ 0; leere, negative,
   ungültige und zu lange Pause ⇒ 2 mit Zählung und Monat; keine Pause/gültige Pause ⇒ 0; Eingabe unverändert; keine
   Personendaten in der Ausgabe; unlesbare Datei und fehlender Pfad ⇒ 1; Mutation (Art ignorieren ⇒ Zählung leer).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

let basis, L, W, zaehler = 0;
const NAME = "Nachname4711Erfunden";

const ist = (pause, extra = {}) => ({ start: "06:00", ende: "14:00", bestaetigt: true, ...(pause === undefined ? {} : { pause }), ...extra });
const betrieb = (id, erfassung) => ({ id, name: `Pflegeheim Sonnenschein ${id}`, einheiten: [{ id: "e1", name: "Station" }],
  personen: [{ id: `p${id}`, vorname: "Vorname4711", nachname: NAME, email: `x.${id}@beispiel.invalid`, rolle: "mitarbeiter", status: "aktiv" }],
  ...(erfassung ? { erfassung } : {}) });

async function ablage(mandanten) {
  const dir = path.join(basis, `a${++zaehler}`); await mkdir(dir, { recursive: true });
  const alt = process.env.CENTRIC_DATEN; process.env.CENTRIC_DATEN = dir;
  const store = L.getStore({ name: "centric", consistency: "strong" });
  const erg = await L.bestandSchreiben(store, `raum-${zaehler}-geheim`, { mandanten }, { erwarteterStand: null, durch: "Prüfung" });
  expect(erg.ok).toBe(true);
  process.env.CENTRIC_DATEN = alt;
  return dir;
}
async function lauf(pfad) {
  let aus = "", err = "";
  const code = await W.main([pfad], { aus: (s) => { aus += s; }, fehler: (s) => { err += s; }, env: { CENTRIC_DATEN: path.join(basis, "unbenutzt") } });
  return { code, aus, err };
}
async function abdruck(d) {
  const o = {}; const gehen = async (p) => { for (const e of await readdir(p, { withFileTypes: true })) {
    const q = path.join(p, e.name); if (e.isDirectory()) await gehen(q); else o[q] = createHash("sha256").update(await readFile(q)).digest("hex"); } };
  await gehen(d); return o;
}

beforeAll(async () => {
  basis = await mkdtemp(path.join(tmpdir(), "centric-pausenerkennung-"));
  process.env.CENTRIC_ABLAGE = "dateien"; process.env.CENTRIC_PFEFFER = "pfeffer-pausenerkennung-0123456789";
  process.env.CENTRIC_DATEN = path.join(basis, "unbenutzt");
  L = { ...(await import("../server/lib/ablage.mjs")), ...(await import("../server/lib/bestand.mjs")) };
  W = await import("../werkzeug/erkennung-pause-altbestand.mjs");
});
afterAll(async () => { await rm(basis, { recursive: true, force: true }); });

describe("pauseArt (Einzelfälle)", () => {
  const tag = "2026-09-07";
  it("erkennt leer, negativ, ungültig und zu lange Pause; gültige und fehlende Pause nicht", () => {
    expect(W.pauseArt(ist(""), tag)).toBe("leer");
    expect(W.pauseArt(ist(-30), tag)).toBe("negativ");
    expect(W.pauseArt(ist("abc"), tag)).toBe("ungueltig");
    expect(W.pauseArt(ist(12.5), tag)).toBe("ungueltig");
    expect(W.pauseArt(ist(181), tag)).toBe("ungueltig");
    expect(W.pauseArt(ist(480), tag)).toBe("ungueltig");   // über 180 ist schon ungültig
    expect(W.pauseArt({ start: "06:00", ende: "06:40", pause: 60 }, tag)).toBe("ueberAnwesenheit");
    expect(W.pauseArt(ist(30), tag)).toBe(null);
    expect(W.pauseArt(ist(0), tag)).toBe(null);
    expect(W.pauseArt(ist(undefined), tag)).toBe(null);
    expect(W.pauseArt(ist(null), tag)).toBe(null);
    expect(W.pauseArt(null, tag)).toBe(null);
  });
});

describe("Erkennungslauf Pause im Altbestand", () => {
  it("sauberer Bestand (gültige und fehlende Pause) ⇒ 0, Eingabe unverändert", async () => {
    const d = await ablage([betrieb("b1", { "pb1|2026-09-07": ist(30), "pb1|2026-09-08": ist(undefined) })]);
    const vorher = await abdruck(d);
    const r = await lauf(d);
    expect(r.code, r.err).toBe(0);
    expect(r.aus).toContain("Nichts gefunden");
    expect(await abdruck(d)).toEqual(vorher);
  });
  it("leere, negative, ungültige und zu lange Pause ⇒ 2 mit Zählung je Art und Monaten", async () => {
    const d = await ablage([betrieb("b1", {
      "pb1|2026-08-03": ist(""), "pb1|2026-08-04": ist(-30), "pb1|2026-09-01": ist("abc"),
      "pb1|2026-09-02": { start: "06:00", ende: "06:40", pause: 60, bestaetigt: true }, "pb1|2026-09-03": ist(30) })]);
    const vorher = await abdruck(d);
    const r = await lauf(d);
    expect(r.code).toBe(2);
    expect(r.aus).toMatch(/leer 1, negativ 1, ungültig 1, nicht kürzer als die Anwesenheit 1/);
    expect(r.aus).toContain("2026-08, 2026-09");
    expect(await abdruck(d)).toEqual(vorher);
  });
  it("keine Personendaten, Namen oder Raumkennungen in der Ausgabe", async () => {
    const d = await ablage([betrieb("b9", { "pb9|2026-08-03": ist(-5) })]);
    const r = await lauf(d);
    const alles = r.aus + r.err;
    for (const s of [NAME, "Vorname4711", "beispiel.invalid", "Sonnenschein", "geheim", "pb9", "raum-"]) expect(alles).not.toContain(s);
  });
  it("unlesbare Datei, fehlender Pfad, Aufruf ohne Pfad ⇒ 1", async () => {
    const d = await ablage([betrieb("b1")]);
    const dateien = [];
    const gehen = async (p) => { for (const e of await readdir(p, { withFileTypes: true })) { const q = path.join(p, e.name);
      if (e.isDirectory()) await gehen(q); else dateien.push(q); } };
    await gehen(d);
    await writeFile(dateien.find((f) => /kern|bestand/i.test(path.basename(f))) || dateien[0], "{ kaputt");
    expect((await lauf(d)).code).toBe(1);
    expect((await lauf(path.join(basis, "gibtsnicht"))).code).toBe(1);
    expect(await W.main([], { aus() {}, fehler() {} })).toBe(1);
  });
  it("Mutation: ohne die Art-Erkennung bliebe der Fund leer (die Zählung hängt an pauseArt)", () => {
    const m = betrieb("b1", { "pb1|2026-08-03": ist(-30) });
    expect(W.befundJeBetrieb(m)).toMatchObject({ negativ: 1, leer: 0, monate: ["2026-08"] });
    expect(W.befundJeBetrieb(betrieb("b1", { "pb1|2026-08-03": ist(30) })).negativ).toBe(0);
  });
});
