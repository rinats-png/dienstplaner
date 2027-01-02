/* ==========================================================================
   P18-11 Migration über den echten Handler (server/funktionen/daten.mjs), Konstante für diese Datei an (vi.mock wie
   entwuerfe-p18-13-m2b-kalenderfeed.test.js; kein Lade-Haken in e2e/, keine E2E mit Schalter).

   POST /api/entwurfsmodell-migration          ohne bestaetigt: Trockenlauf (lesend); mit bestaetigt: true die Migration
   POST /api/entwurfsmodell-migration-rueckweg  Rückweg (eigener Serverweg)

   Rechte und Mandantentrennung gelten serverseitig: nur die Leitung (org.edit und plan.publish) mit aktiver Person und
   zweitem Faktor; Planung, Schichtverantwortung, Beschäftigte, Betriebsrat und Betreiber nie; ein fremder Betrieb nie.
   Bestätigung und Rückweg nur mit frischer Sitzung. Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.mock("../server/lib/entwurfsmodell.mjs", async (original) => ({ ...(await original()), ENTWURFSMODELL_AN: true }));

const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, B, sitzungAnlegen, nr = 0;

const person = (id, rolle) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv", eintritt: "2020-01-01",
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = (id = "m1") => ({ id, name: `Haus ${id}`, branche: "pflege", einheiten: [{ id: "e1", name: "WB 1" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
  einstellungen: { entwurfsmodell: { aktiv: true, am: "2026-06-01T08:00:00.000Z", von: "l1" } },
  personen: [person("l1", "leitung"), person("p1", "planer"), person("s1", "subplaner"), person("a1", "mitarbeiter"), person("r1", "betriebsrat")],
  abweichungen: { "a1|2026-06-20": "F", "a1|2026-08-03": "F" }, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [],
  freigaben: {}, protokoll: [] });

async function anfrage(pfad, { rumpf = {}, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "content-type": "application/json", "x-forwarded-for": `10.19.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: "POST", headers: kopf, body: JSON.stringify(rumpf) }), {});
  let json = null; try { json = await a.json(); } catch { /* leer */ }
  return { status: a.status, json };
}
async function raum(name, mandanten) {
  await B.bestandSchreiben(laden(), name, { version: 9, stand: 1, mandanten }, { durch: "Pruefung" });
  return name;
}
const zustand = async (r) => (await B.bestandLesenStreng(laden(), r)).stand;
async function token(r, rolle, person, extra = {}) {
  return (await sitzungAnlegen({ bestand: r, name: `V N${person}`, rolle, person, betrieb: 0, mandantId: "m1", zweifaktor: true,
    einheit: rolle === "subplaner" ? "e1" : null, ...extra }, 3600 * 1000)).token;
}
const MONATE = ["2026-06", "2026-07", "2026-08"];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-15T10:00:00Z"));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-11m-h-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
}, 60000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("Leitung mit zweitem Faktor: Trockenlauf, Bestätigung, Rückweg", () => {
  it("der ganze Ablauf über den Handler", async () => {
    const r = await raum("p18-11m-h-ablauf", [betrieb()]);
    const t = await token(r, "leitung", "l1");
    const tl = await anfrage("/api/entwurfsmodell-migration", { token: t });
    expect(tl.status, JSON.stringify(tl.json)).toBe(200);
    expect(tl.json.monate.map((x) => x.ym)).toEqual(MONATE);
    const b = await anfrage("/api/entwurfsmodell-migration", { token: t, rumpf: { bestaetigt: true, monate: MONATE } });
    expect(b.status, JSON.stringify(b.json)).toBe(200);
    const m = (await B.bestandLesenStreng(laden(), r)).bestand.mandanten[0];
    expect(Object.keys(m.veroeffentlichung).sort()).toEqual(MONATE);
    const z = await anfrage("/api/entwurfsmodell-migration-rueckweg", { token: t, rumpf: { bestaetigt: true } });
    expect(z.status, JSON.stringify(z.json)).toBe(200);
    expect((await B.bestandLesenStreng(laden(), r)).bestand.mandanten[0].veroeffentlichung ?? {}).toEqual({});
  });
});

describe("Rechte und Mandantentrennung serverseitig", () => {
  it("falsche Rolle, Betriebsrat, Betreiber, ohne zweiten Faktor: abgewiesen, nichts geschrieben", async () => {
    const r = await raum("p18-11m-h-rechte", [betrieb()]);
    const vorher = await zustand(r);
    const faelle = {
      planer: [await token(r, "planer", "p1"), 403, "keine-berechtigung"],
      subplaner: [await token(r, "subplaner", "s1"), 403, "keine-berechtigung"],
      mitarbeiter: [await token(r, "mitarbeiter", "a1"), 403, "keine-berechtigung"],
      betriebsrat: [await token(r, "betriebsrat", "r1"), 403, "keine-berechtigung"],
      betreiber: [await token(r, "betreiber", null), 403, "keine-berechtigung"],
      "leitung ohne zweiten Faktor": [await token(r, "leitung", "l1", { zweifaktor: false }), 403, "zweiter-faktor-noetig"],
    };
    for (const [name, [tok, status, code]] of Object.entries(faelle)) {
      for (const [weg, rumpf] of [["/api/entwurfsmodell-migration", {}], ["/api/entwurfsmodell-migration", { bestaetigt: true, monate: MONATE }],
        ["/api/entwurfsmodell-migration-rueckweg", { bestaetigt: true }]]) {
        const vorherEinzeln = await zustand(r);
        const a = await anfrage(weg, { token: tok, rumpf });
        expect([a.status, a.json && a.json.code], `${name} ${weg} ${JSON.stringify(a.json)}`).toEqual([status, code]);
        expect(await zustand(r), `${name} ${weg}`).toBe(vorherEinzeln);
        expect(a.json && a.json.monate, `${name} ${weg}: kein Trockenlauf`).toBeUndefined();
      }
    }
    expect(await zustand(r)).toBe(vorher);
    expect((await B.bestandLesenStreng(laden(), r)).bestand.mandanten[0].veroeffentlichung).toBeUndefined();
  });

  it("ohne Sitzung 401", async () => {
    for (const weg of ["/api/entwurfsmodell-migration", "/api/entwurfsmodell-migration-rueckweg"]) {
      const x = await anfrage(weg, { rumpf: { bestaetigt: true } });
      expect([x.status, x.json && x.json.fehler], weg).toEqual([401, "Nicht angemeldet."]);
    }
  });

  it("fremder Mandant: eine Sitzung mit fremder Betriebskennung erreicht den Betrieb nicht; ein anderer Raum bleibt unberührt", async () => {
    const a = await raum("p18-11m-h-mandant-a", [betrieb("m1")]);
    const b = await raum("p18-11m-h-mandant-b", [betrieb("m1")]);
    const vorherA = await zustand(a);
    const fremd = await token(a, "leitung", "l1", { mandantId: "m-fremd" });
    /* Die Sitzungsprüfung weist die fremde Betriebskennung schon ab (401), vor der Aktion; deren eigene Absage
       (betrieb-unbekannt, eigenerBetrieb) prüft entwuerfe-p18-11m-migration.test.js. */
    for (const [weg, rumpf] of [["/api/entwurfsmodell-migration", {}], ["/api/entwurfsmodell-migration", { bestaetigt: true, monate: MONATE }],
      ["/api/entwurfsmodell-migration-rueckweg", { bestaetigt: true }]]) {
      const x = await anfrage(weg, { token: fremd, rumpf });
      expect([x.status, x.json && x.json.fehler], `${weg} ${JSON.stringify(x.json)}`).toEqual([401, "Nicht angemeldet."]);
      expect(await zustand(a), weg).toBe(vorherA);
      expect(x.json && x.json.monate).toBeUndefined();
    }
    /* Die Leitung von Raum B migriert ihren Betrieb — Raum A bleibt, wie er war. */
    const tb = await token(b, "leitung", "l1");
    expect((await anfrage("/api/entwurfsmodell-migration", { token: tb, rumpf: { bestaetigt: true, monate: MONATE } })).status).toBe(200);
    expect(await zustand(a)).toBe(vorherA);
    expect((await B.bestandLesenStreng(laden(), a)).bestand.mandanten[0].veroeffentlichung).toBeUndefined();
  });

  it("Bestätigung und Rückweg nur mit frischer Sitzung; der Trockenlauf auch mit älterer", async () => {
    const r = await raum("p18-11m-h-frisch", [betrieb()]);
    const alt = (await sitzungAnlegen({ bestand: r, name: "V Nl1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", zweifaktor: true },
      3600 * 1000, { jetzt: () => Date.now() - 30 * 60 * 1000 })).token;
    expect((await anfrage("/api/entwurfsmodell-migration", { token: alt })).status).toBe(200);
    const vorher = await zustand(r);
    const b = await anfrage("/api/entwurfsmodell-migration", { token: alt, rumpf: { bestaetigt: true, monate: MONATE } });
    expect([b.status, b.json.neuAnmelden]).toEqual([403, true]);
    const z = await anfrage("/api/entwurfsmodell-migration-rueckweg", { token: alt, rumpf: { bestaetigt: true } });
    expect([z.status, z.json.neuAnmelden]).toEqual([403, true]);
    expect(await zustand(r)).toBe(vorher);
    expect((await B.bestandLesenStreng(laden(), r)).bestand.mandanten[0].veroeffentlichung).toBeUndefined();
  });
});
