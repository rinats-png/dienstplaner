/* ==========================================================================
   Erkennungslauf Moduldaten je Raum (werkzeug/erkennung-moduldaten.mjs, MODINERT-L3, Prüfsatz T-f)

   Nur synthetische Daten in Wegwerfordnern; kein Netz; keine Systemzeit. Geprüft: sauberer Bestand ⇒ 0 und „0 Moduldaten je Raum“;
   Treffer in Modul-Datenfeldern, Bereichen, geteilten Diensten und Moduleinstellungen ⇒ 2 mit Zahlen je Feldname; Eingabe unverändert;
   keine Namen, Kennungen oder Feldwerte in der Ausgabe; die Feldliste kommt aus der Registry; fehlender Pfad ⇒ 1.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, mkdir, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";

let basis, L, W, zaehler = 0;
const NAME = "Nachname4711Erfunden";
const betrieb = (id, extra = {}) => ({ id, name: `Pflegeheim ${id}`, einheiten: [{ id: "e1", name: "Station" }],
  personen: [{ id: `p${id}`, vorname: "Vorname4711", nachname: NAME, email: `x.${id}@beispiel.invalid`, rolle: "mitarbeiter", status: "aktiv" }], ...extra });

async function ablage(raeume) {
  const dir = path.join(basis, `a${++zaehler}`); await mkdir(dir, { recursive: true });
  const alt = process.env.CENTRIC_DATEN; process.env.CENTRIC_DATEN = dir;
  const store = L.getStore({ name: "centric", consistency: "strong" });
  for (const [raum, mandanten] of Object.entries(raeume)) {
    const erg = await L.bestandSchreiben(store, raum, { mandanten }, { erwarteterStand: null, durch: "Prüfung" });
    expect(erg.ok).toBe(true);
  }
  process.env.CENTRIC_DATEN = alt;
  return dir;
}
async function lauf(pfad, env = {}) {
  let aus = "", err = "";
  const code = await W.main([pfad], { aus: (s) => { aus += s; }, fehler: (s) => { err += s; }, env: { CENTRIC_DATEN: path.join(basis, "unbenutzt"), ...env } });
  return { code, aus, err };
}
async function abdruck(d) {
  const o = {}; const gehen = async (p) => { for (const e of await readdir(p, { withFileTypes: true })) {
    const q = path.join(p, e.name); if (e.isDirectory()) await gehen(q); else o[q] = createHash("sha256").update(await readFile(q)).digest("hex"); } };
  await gehen(d); return o;
}

beforeAll(async () => {
  basis = await mkdtemp(path.join(tmpdir(), "centric-moduldaten-"));
  process.env.CENTRIC_ABLAGE = "dateien"; process.env.CENTRIC_PFEFFER = "pfeffer-moduldaten-0123456789";
  process.env.CENTRIC_DATEN = path.join(basis, "unbenutzt");
  L = { ...(await import("../server/lib/ablage.mjs")), ...(await import("../server/lib/bestand.mjs")) };
  W = await import("../werkzeug/erkennung-moduldaten.mjs");
});
afterAll(async () => { await rm(basis, { recursive: true, force: true }); });

describe("Zählung je Betrieb (rein)", () => {
  it("die Feldliste stammt aus der Registry und nennt die Betriebsfelder der zwölf Module", () => {
    expect(W.MODULDATENFELDER).toEqual(expect.arrayContaining(["objekte", "postenPlan", "wachbuch", "bereichsPlan", "pflegeNiveaus", "bereitschaftStufen",
      "bereitschaft", "funktionsbereiche", "funktionsPlan", "rotationen"]));
  });
  it("eintraege: Objekt = Schlüssel, Liste = Länge, leer = 0, sonst 1", () => {
    expect(W.eintraege(undefined)).toBe(0); expect(W.eintraege(null)).toBe(0); expect(W.eintraege({})).toBe(0); expect(W.eintraege([])).toBe(0);
    expect(W.eintraege({ a: 1, b: 2 })).toBe(2); expect(W.eintraege([1, 2, 3])).toBe(3); expect(W.eintraege("x")).toBe(1);
  });
  it("sauberer Betrieb ⇒ nichts; Treffer je Feldname; Bereiche, geteilte Dienste und Moduleinstellungen", () => {
    expect(W.zaehlenJeBetrieb(betrieb("1"))).toEqual({ moduldaten: {}, altmodul: {} });
    expect(W.zaehlenJeBetrieb(null)).toEqual({ moduldaten: {}, altmodul: {} });
    const z = W.zaehlenJeBetrieb(betrieb("1", {
      wachbuch: { "w1|2026-11-02": { x: 1 }, "w2|2026-11-03": { x: 1 } }, objekte: [{ id: "o1" }], rotationen: {},
      einheiten: [{ id: "e1", bereiche: [{ id: "b1" }, { id: "b2" }] }, { id: "e2" }],
      dienstarten: [{ id: "G", zweiterAbschnitt: { start: "16:00", ende: "20:00" } }, { id: "F" }],
      einstellungen: { branchenmodule: { posten: { an: true } }, modulprotokoll: [{ art: "x" }], regelwerte: {}, offlineStempelVertrauen: true },
    }));
    expect(z.moduldaten).toEqual({ objekte: 1, wachbuch: 2, "einheiten[].bereiche": 2, "dienstarten[].zweiterAbschnitt": 1 });
    expect(z.altmodul).toEqual({ "einstellungen.branchenmodule": 1, "einstellungen.modulprotokoll": 1 });
  });
});

describe("Erkennungslauf Moduldaten", () => {
  it("sauberer Bestand ⇒ 0 und „0 Moduldaten je Raum“; Eingabe unverändert; nichts Personenbezogenes", async () => {
    const dir = await ablage({ "raum-a-geheim": [betrieb("1")], "raum-b-geheim": [betrieb("2")] });
    const v = await abdruck(dir);
    const r = await lauf(dir);
    expect(r.code).toBe(0); expect(r.err).toBe("");
    expect(r.aus).toMatch(/2 Räume, 0 Räume mit Treffern/);
    expect(r.aus).toMatch(/0 Moduldaten je Raum/);
    expect(await abdruck(dir)).toEqual(v);
    expect(r.aus + r.err).not.toMatch(new RegExp(`${NAME}|Vorname4711|beispiel.invalid|raum-a-geheim|Pflegeheim`));
  });
  it("Treffer ⇒ 2 mit Zahlen je Feldname, nur die betroffenen Räume, keine Feldwerte", async () => {
    const dir = await ablage({
      "raum-a-geheim": [betrieb("1", { wachbuch: { "w1|2026-11-02": { text: "GeheimerEintrag" } }, einstellungen: { branchenmodule: { posten: { an: true } } } })],
      "raum-b-geheim": [betrieb("2")],
    });
    const v = await abdruck(dir);
    const r = await lauf(dir, { ERKENNUNG_LAUFSCHLUESSEL: "ab".repeat(32) });
    expect(r.code).toBe(2);
    expect(r.aus).toMatch(/2 Räume, 1 Räume mit Treffern/);
    expect(r.aus).toMatch(/Moduldaten 1 \(wachbuch 1\); Altmodul-Teile 1 \(einstellungen\.branchenmodule 1\)/);
    expect(r.aus).toMatch(/TREFFER/);
    expect(r.aus).not.toMatch(/GeheimerEintrag|w1\|2026|raum-a-geheim|raum-b-geheim|Pflegeheim|0 Moduldaten je Raum/);
    expect(await abdruck(dir)).toEqual(v);
    /* gleicher Laufschlüssel ⇒ gleiches Pseudonym (Delta-Läufe) */
    const r2 = await lauf(dir, { ERKENNUNG_LAUFSCHLUESSEL: "ab".repeat(32) });
    expect(r2.aus).toEqual(r.aus);
  });
  it("Betriebe mit Einträgen in mehreren Betrieben eines Raums werden je Raum summiert", async () => {
    const dir = await ablage({ "raum-c": [betrieb("1", { rotationen: { "r1|2026-11-02": {} } }), betrieb("2", { rotationen: { "r2|2026-11-03": {} }, bereitschaft: { "p2|2026-11-04": {} } })] });
    const r = await lauf(dir);
    expect(r.code).toBe(2);
    expect(r.aus).toMatch(/\(2 Betriebe\): Moduldaten 3 \(bereitschaft 1, rotationen 2\)/);
  });
  it("ungültiger Laufschlüssel, Aufruf ohne Pfad und fehlender Pfad ⇒ 1", async () => {
    const dir = await ablage({ r: [betrieb("1")] });
    expect((await lauf(dir, { ERKENNUNG_LAUFSCHLUESSEL: "xyz" })).code).toBe(1);
    let err = "";
    expect(await W.main([], { aus: () => {}, fehler: (s) => { err += s; }, env: {} })).toBe(1);
    expect(err).toMatch(/^FEHLER: Aufruf/);
    const r = await lauf(path.join(basis, "gibt-es-nicht"));
    expect(r.code).toBe(1); expect(r.err).toMatch(/^FEHLER/);
  });
  it("die Produktionsablage (CENTRIC_DATEN) wird abgelehnt, auch als Kopie ausgegeben", async () => {
    const dir = await ablage({ r: [betrieb("1")] });
    const r = await lauf(dir, { CENTRIC_DATEN: dir });
    expect(r.code).toBe(1); expect(r.err).toMatch(/nur eine Kopie/);
  });
});
