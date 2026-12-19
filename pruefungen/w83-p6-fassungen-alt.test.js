/* ==========================================================================
   W83 P6 (4) — Beleg VOR dem Bau: Übersteht ein Feld `m.schichtmodellFassungen` (Betriebsebene) den Live-Stand 5a1dca7b?

   Koordinator (Ok zu „Fassungen auf Betriebsebene“): erst der Beleg, dann die Fachlogik. Am Schichtmodell selbst ginge es
   nicht — ALT lässt dort nur id, name, tage und Serverfelder zu (schichtzuordnung.mjs:56/142, „Unbekanntes Feld“).
   Geprüft gegen den Quellbaum von ALT (Handler daten.mjs von 5a1dca7b in diesem Prozess, Wegwerfablage):
   B1 voller PUT /api/bestand (Lesen, eine fremde Änderung, Speichern)    B2 Teilweg /api/bestand/teile
   B3 Modelländerung über die Pflegefunktion der alten Oberfläche (mitModellen)    B4 Rundweg ohne Änderung
   B5 GET liefert das Feld nicht aus, der gespeicherte Wert bleibt    B6 ein untergeschobener Wert ändert ihn nicht.
   Der Quellbaum kommt aus W68_ALT (wie werkzeug/datenvertraeglichkeit.mjs --alt; `git worktree add --detach <ordner> 5a1dca7b`,
   node_modules verlinkt). Ohne ihn wird übersprungen — der Lauf gehört wie W68 nicht in die Sammelprüfung.
   Nur erfundene Daten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ALT = process.env.W68_ALT || "";
const da = !!ALT && existsSync(path.join(ALT, "server", "funktionen", "daten.mjs"));
const WIRT = "127.0.0.1:3000";
const RAUM = "w83-fassungen-alt";
const FASSUNGEN = { mA: [{ gueltigAb: "2027-03-01", tage: ["S", "S", "-"], geaendertAm: "2026-12-04T09:00:00.000Z", geaendertVon: "l1", version: 1 }] };
let wurzel, zustand, laden, daten, B, sitzungAnlegen, pflege;
let nr = 0;

const alt = (rel) => import(pathToFileURL(path.join(ALT, rel)).href);
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.83.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    authorization: `Bearer ${token}`, ...(methode !== "GET" ? { "content-type": "application/json" } : {}) };
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const token = async () => (await sitzungAnlegen({ bestand: RAUM, name: "Testperson L1", rolle: "leitung", person: "l1", betrieb: 0,
  mandantId: "m-w83", einheit: null }, 2 * 3600 * 1000)).token;
const gespeichert = async () => (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];
/** Lesen, ändern, voll speichern (wie die alte Oberfläche ohne Teilweg). */
async function speichern(aendern) {
  const t = await token();
  const g = await anfrage("bestand", { methode: "GET", token: t });
  expect(g.status, g.roh.slice(0, 300)).toBe(200);
  const b = JSON.parse(JSON.stringify(g.bestand));
  b.mandanten[0] = aendern(b.mandanten[0]);
  return anfrage("bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
}

describe.skipIf(!da)("W83 P6 (4): m.schichtmodellFassungen auf ALT 5a1dca7b", { timeout: 120000 }, () => {
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w83-alt-"));
    zustand = await mkdtemp(path.join(tmpdir(), "centric-w83-alt-zustand-"));
    Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien",
      CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-w83-alt-0123456789", CENTRIC_SCHICHTMODELL_PFLEGE: "true" });
    const { getStore } = await alt("server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    const schutz = await alt("server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    daten = (await alt("server/funktionen/daten.mjs")).default;
    B = await alt("server/lib/bestand.mjs");
    ({ sitzungAnlegen } = await alt("server/lib/sitzungen.mjs"));
    pflege = await alt("src/lib/schichtmodelle-pflege.js");
    const { baueLeerenBetrieb } = await alt("server/lib/leerbetrieb.mjs");
    const G = await alt("server/lib/gestalt.mjs");
    const g = baueLeerenBetrieb({ name: "Probehaus Fassungen", branche: "pflege", email: "w83@example.invalid", land: "HE", raum: "w83" });
    const m = g.mandanten[0];
    Object.assign(m, { id: "m-w83", status: "aktiv", seit: "2026-09-01" });
    delete m.laeuftAb;
    const d = m.dienstarten.map((x) => x.id);
    m.personen = [{ id: "l1", vorname: "Testperson", nachname: "L1", rolle: "leitung", status: "aktiv", eintritt: "2020-01-01",
      zugehoerigkeit: [{ einheitId: m.einheiten[0].id, ab: "2020-01-01" }], wochenstunden: 39, bereich: "ALLE", qualifikationen: [] }];
    m.schichtmodelle = [{ id: "mA", name: "Modell A", tage: [d[0], d[0], "-"] }];
    FASSUNGEN.mA[0].tage = [d[1], d[1], "-"];
    m.schichtmodellFassungen = FASSUNGEN;
    g.version = 9;
    delete g.session;
    await B.bestandSchreiben(laden(), RAUM, G.personenAngleichen(g), { durch: "Pruefung" });
    expect((await gespeichert()).schichtmodellFassungen).toEqual(FASSUNGEN);
  }, 60000);
  afterAll(async () => {
    delete process.env.CENTRIC_TEILSPEICHERUNG;
    delete process.env.CENTRIC_SCHICHTMODELL_PFLEGE;
    if (wurzel) await rm(wurzel, { recursive: true, force: true });
    if (zustand) await rm(zustand, { recursive: true, force: true });
  });

  /* Befund des ersten Laufs: ALT liefert ein unbekanntes Betriebsfeld gar nicht aus (Sicht) und behält beim Speichern den
     gespeicherten Wert — die alte Oberfläche kann es also weder sehen noch ändern noch verlieren. */
  it("B5 GET liefert das Feld nicht aus (die alte Oberfläche sieht es nicht); gespeichert bleibt es", async () => {
    const g = await anfrage("bestand", { methode: "GET", token: await token() });
    expect(g.status).toBe(200);
    expect(Object.prototype.hasOwnProperty.call(g.bestand.mandanten[0], "schichtmodellFassungen")).toBe(false);
    expect((await gespeichert()).schichtmodellFassungen).toEqual(FASSUNGEN);
  });
  it("B6 PUT mit einem untergeschobenen Feld: der gespeicherte Wert bleibt", async () => {
    const r = await speichern((m) => ({ ...m, schichtmodellFassungen: { mA: [] }, name: "Probehaus Fassungen B6" }));
    expect([200, 403, 409, 422]).toContain(r.status);
    expect((await gespeichert()).schichtmodellFassungen).toEqual(FASSUNGEN);
  });
  it("B1 voller PUT mit einer fremden Änderung (Betriebsname): 200, Feld unverändert", async () => {
    const r = await speichern((m) => ({ ...m, name: "Probehaus Fassungen B1" }));
    expect(r.status, r.roh.slice(0, 300)).toBe(200);
    expect((await gespeichert()).schichtmodellFassungen).toEqual(FASSUNGEN);
  });
  it("B1b voller PUT ohne das Feld (ältere Oberfläche, die es nicht kennt und weglässt): Feld bleibt", async () => {
    const r = await speichern((m) => { const { schichtmodellFassungen: _w, ...ohne } = m; return { ...ohne, name: "Probehaus Fassungen B1b" }; });
    expect(r.status, r.roh.slice(0, 300)).toBe(200);
    expect((await gespeichert()).schichtmodellFassungen).toEqual(FASSUNGEN);
  });
  it("B2 Teilweg (Zelle abweichungen): 200, Feld unverändert", async () => {
    process.env.CENTRIC_TEILSPEICHERUNG = "true";
    try {
      const t = await token();
      const g = await anfrage("bestand", { methode: "GET", token: t });
      expect(g.teile && g.teile.epoche, g.roh.slice(0, 200)).toBeTruthy();
      const d = g.bestand.mandanten[0].dienstarten[0].id;
      const r = await anfrage("bestand/teile", { token: t, rumpf: { format: 1, epoche: g.teile.epoche, durch: "Pruefung",
        zellen: [{ feld: "abweichungen", k: "l1|2027-01-12", alt: null, neu: d }] } });
      expect(r.status, r.roh.slice(0, 300)).toBe(200);
      expect((await gespeichert()).abweichungen["l1|2027-01-12"]).toBe(d);
    } finally { delete process.env.CENTRIC_TEILSPEICHERUNG; }
    expect((await gespeichert()).schichtmodellFassungen).toEqual(FASSUNGEN);
  });
  it("B3 Modelländerung über die Pflegefunktion der alten Oberfläche (Tage und Name): 200, Feld unverändert", async () => {
    const r = await speichern((m) => pflege.mitModellen(m, m.schichtmodelle.map((x) => ({ ...x, name: "Modell A geändert", tage: [...x.tage, "-"] }))));
    expect(r.status, r.roh.slice(0, 300)).toBe(200);
    const m = await gespeichert();
    expect(m.schichtmodelle[0].tage.length).toBe(4);
    expect(m.schichtmodellFassungen).toEqual(FASSUNGEN);
  });
  it("B7 Gegenprobe: dasselbe Feld AM Schichtmodell weist ALT bei einer Modelländerung ab (deshalb Betriebsebene)", async () => {
    const r = await speichern((m) => pflege.mitModellen(m, m.schichtmodelle.map((x) => ({ ...x, name: "Modell A B7", fassungen: FASSUNGEN.mA }))));
    expect(r.status, r.roh.slice(0, 300)).not.toBe(200);
    expect(r.roh).toContain("Unbekanntes Feld an einem Schichtmodell");
    expect((await gespeichert()).schichtmodelle[0].fassungen).toBeUndefined();
  });
  it("B4 Rundweg ohne Änderung: 200, Feld unverändert", async () => {
    const r = await speichern((m) => m);
    expect(r.status, r.roh.slice(0, 300)).toBe(200);
    expect((await gespeichert()).schichtmodellFassungen).toEqual(FASSUNGEN);
  });
});
