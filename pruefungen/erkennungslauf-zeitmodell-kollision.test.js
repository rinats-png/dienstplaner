/* ==========================================================================
   Erkennungslauf Zeitmodell-Felder im Altbestand (werkzeug/erkennung-zeitmodell-kollision.mjs, ZEIT-B Schritt 3, Plan § 3.6)

   Nur synthetische Daten in Wegwerfordnern; kein Netz; feste Daten (keine Systemzeit). Geprüft: sauberer Bestand ⇒ 0;
   Kollisionsfeld ⇒ 2 mit Zählung je Feldname und Einordnung; Modell 2 vollständig wird als solches gezählt; Eingabe
   unverändert; keine Personendaten und keine Feldwerte in der Ausgabe; fehlender Pfad ⇒ 1.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, mkdir, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

let basis, L, W, zaehler = 0;
const NAME = "Nachname4711Erfunden";
const SIG = { zeitmodell: 2, zeitzone: "Europe/Berlin", zeitzonenVersion: 1, startKalendertag: "2026-11-02", zeitStart: { eingegangenAm: "2026-11-02T05:00:00.000Z" } };
const stempel = (extra = {}) => ({ start: "06:00", startAm: "2026-11-02T05:00:00.000Z", ...extra });
const betrieb = (id, einstempeln) => ({ id, name: `Pflegeheim ${id}`, einheiten: [{ id: "e1", name: "Station" }],
  personen: [{ id: `p${id}`, vorname: "Vorname4711", nachname: NAME, email: `x.${id}@beispiel.invalid`, rolle: "mitarbeiter", status: "aktiv" }],
  ...(einstempeln ? { einstempeln } : {}) });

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
  basis = await mkdtemp(path.join(tmpdir(), "centric-zeitmodellscan-"));
  process.env.CENTRIC_ABLAGE = "dateien"; process.env.CENTRIC_PFEFFER = "pfeffer-zeitmodellscan-0123456789";
  process.env.CENTRIC_DATEN = path.join(basis, "unbenutzt");
  L = { ...(await import("../server/lib/ablage.mjs")), ...(await import("../server/lib/bestand.mjs")) };
  W = await import("../werkzeug/erkennung-zeitmodell-kollision.mjs");
});
afterAll(async () => { await rm(basis, { recursive: true, force: true }); });

describe("einordnung (Einzelfälle)", () => {
  it("ohne Kollisionsfeld null; sonst je Fall die Einordnung", () => {
    expect(W.einordnung(stempel())).toBeNull();
    expect(W.einordnung(null)).toBeNull();
    expect(W.einordnung(stempel(SIG))).toBe("modell2Vollstaendig");
    expect(W.einordnung(stempel({ zeitmodell: 2 }))).toBe("modell2Unvollstaendig");
    expect(W.einordnung(stempel({ ...SIG, zeitmodell: 3 }))).toBe("unbekanntMitSignatur");
    expect(W.einordnung(stempel({ zeitmodell: "2" }))).toBe("unbekanntOhneSignatur");
    expect(W.einordnung(stempel({ zeitzone: "x" }))).toBe("modell1MitFeld");
  });
});

describe("Erkennungslauf Zeitmodell-Felder im Altbestand", () => {
  it("sauberer Bestand ⇒ 0, Eingabe unverändert, nichts Personenbezogenes in der Ausgabe", async () => {
    const dir = await ablage([betrieb("1", { "p1|2026-11-02": stempel({ ende: "14:00" }) })]);
    const v = await abdruck(dir);
    const r = await lauf(dir);
    expect(r.code).toBe(0); expect(r.err).toBe("");
    expect(r.aus).toMatch(/1 Stempel, 0 Räume mit Fund/);
    expect(r.aus).toMatch(/Nichts gefunden/);
    expect(await abdruck(dir)).toEqual(v);
    expect(r.aus + r.err).not.toMatch(new RegExp(`${NAME}|Vorname4711|beispiel.invalid|raum-1-geheim|p1`));
  });
  it("Kollisionsfelder ⇒ 2, Zählung je Feldname und Einordnung, Monat; keine Feldwerte", async () => {
    const dir = await ablage([betrieb("1", {
      "p1|2026-11-02": stempel({ zeitmodell: 3 }),
      "p1|2026-11-03": stempel(SIG),
      "p1|2026-11-04": stempel({ zeitzone: "America/New_York", zeitEnde: { x: 1 } }),
      "p1|2026-12-01": stempel(),
    })]);
    const v = await abdruck(dir);
    const r = await lauf(dir);
    expect(r.code).toBe(2);
    expect(r.aus).toMatch(/4 Stempel, 1 Räume mit Fund/);
    expect(r.aus).toMatch(/zeitmodell 2, zeitzone 2, zeitzonenVersion 1, startKalendertag 1, zeitStart 1, zeitEnde 1/);
    expect(r.aus).toMatch(/modell2Vollstaendig 1, unbekanntOhneSignatur 1, modell1MitFeld 1/);
    expect(r.aus).toMatch(/Monate 2026-11\b/);
    expect(r.aus).not.toMatch(/America\/New_York|2026-11-02|raum-1-geheim|Pflegeheim/);
    expect(await abdruck(dir)).toEqual(v);
  });
  it("zweites Paar (abschnitt2) zählt mit", async () => {
    const dir = await ablage([betrieb("1", { "p1|2026-11-02": stempel({ abschnitt2: { start: "16:00", zeitmodell: 3 } }) })]);
    const r = await lauf(dir);
    expect(r.code).toBe(2);
    expect(r.aus).toMatch(/unbekanntOhneSignatur 1/);
  });
  it("fehlender Pfad ⇒ 1", async () => {
    const r = await lauf(path.join(basis, "gibt-es-nicht"));
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/^FEHLER/);
  });
});
