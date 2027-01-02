/* ==========================================================================
   P18-2 — ENTWURFSMODELL: SPEICHER, SICHT UND ABWEISUNG (WP-23 Option C, T1 Teil 2)

   docs/acc45/P18-SCHNITT.md, Paket P18-2. Die drei neuen Felder sind reine
   Serverfelder (Muster planerRueckgaengig):
   - entwurfAbweichungen liegt je Monat in der Scherbe (scherben.mjs MONATSFELDER,
     spätes Feld: ein Bestand ohne Entwurf behält Abdruck und Form unverändert);
     veroeffentlichung und entwuerfe liegen im Kern.
   - Kein Sichtkatalog nennt sie: GET liefert sie keiner Rolle (Pflicht-Mutation
     „Sicht liefert Entwurfszelle an Beschäftigte“, Vorlage 5.4).
   - Kein Client schreibt sie: PUT /api/bestand übernimmt sie für Planung und
     Leitung immer aus dem gespeicherten Stand (ein gefälschter oder fehlender Wert
     ändert nichts), für die übrigen Rollen ist eine Änderung eine Absage; der
     Teilweg weist sie ab (teilweg.mjs NUR_SERVER).
   Verhaltensneutral bei Schalter aus: Die Felder entstehen erst über Serverwege
   späterer Pakete; ein heutiger Bestand ändert weder Abdruck noch Antwort.
   Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { MONATSFELDER, zerlegen, zusammensetzen, abdruck } from "../server/lib/scherben.mjs";
import { NUR_SERVER, KERNFELDER, ZELLFELDER, teileFormFehler } from "../server/lib/teilweg.mjs";
import { BETRIEB, VOLL_BETRIEB } from "../server/lib/sicht.mjs";

const WIRT = "127.0.0.1:3000";
const R = "p18-2-raum";
const NEU = ["veroeffentlichung", "entwuerfe", "entwurfAbweichungen"];
const HASH = `sha256:${"b".repeat(64)}`;
let wurzel, laden, daten, sitzungAnlegen, B, rechte;

let nr = 0;
const anfrage = async (pfad, { methode = "GET", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.182.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
};
const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const VEROEFF = { "2099-05": { version: 1, inhalt: HASH, am: "2099-04-30T08:00:00Z", von: "p1", rolle: "planer", art: "migration",
  verlauf: [{ version: 1, art: "migration", am: "2099-04-30T08:00:00Z", von: "p1", inhalt: HASH, geaendert: 0 }] } };
const ENTWUERFE = { "2099-05": { status: "offen", basisVersion: 1, entwurf: HASH, geaendertAm: "2099-04-30T09:00:00Z", zurPruefung: null } };
const ZELLEN = { "a1|2099-05-10": { wert: "S", basis: "F", herkunft: "mensch", am: "2099-04-30T09:00:00Z", von: "p1" } };
const betrieb = (extra = {}) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" }],
  personen: [person("a1"), person("s1", "subplaner"), person("r1", "betriebsrat"), person("p1", "planer"), person("l1", "leitung")],
  abweichungen: { "a1|2099-05-10": "F" }, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [],
  ...extra });
const mitEntwurf = () => betrieb({ veroeffentlichung: VEROEFF, entwuerfe: ENTWUERFE, entwurfAbweichungen: ZELLEN });
const kopie = (x) => JSON.parse(JSON.stringify(x));

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-2-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  B = await import("../server/lib/bestand.mjs");
  rechte = await import("../server/lib/rechte.mjs");
}, 60000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

const sitzung = async (pid, rolle) => (await sitzungAnlegen({ bestand: R, name: pid, rolle, person: pid, betrieb: 0,
  mandantId: "m1", einheit: null }, 60 * 60 * 1000)).token;
const gespeichert = async () => (await B.bestandLesen(laden(), R)).bestand.mandanten[0];
const neuAnlegen = async () => B.bestandSchreiben(laden(), R, { version: 9, mandanten: [mitEntwurf()] }, { durch: "Pruefung" });
const ROLLEN = [["leitung", "l1"], ["planer", "p1"], ["kunde", "l1"], ["subplaner", "s1"], ["betriebsrat", "r1"], ["mitarbeiter", "a1"]];

describe("P18-2 Scherben: entwurfAbweichungen je Monat, spätes Feld", () => {
  it("steht als letztes Monatsfeld; die alten bleiben in ihrer Reihenfolge", () => {
    expect(MONATSFELDER).toEqual(["abweichungen", "erfassung", "einstempeln", "istEingefroren", "entwurfAbweichungen"]);
  });

  it("ein Bestand ohne Entwurf: gleiche Abdrücke und gleiche Form wie ohne das Feld (verhaltensneutral)", () => {
    const b = { version: 1, mandanten: [betrieb()] };
    const { kern, scherben } = zerlegen(b);
    const s = scherben.get("m1::2099-05");
    expect(abdruck(s)).toBe(abdruck({ ...s, felder: { abweichungen: s.felder.abweichungen, erfassung: {}, einstempeln: {}, istEingefroren: {} } }));
    const z = zusammensetzen(kern, [...scherben.values()]).mandanten[0];
    expect("entwurfAbweichungen" in z).toBe(false);
    expect("entwurfAbweichungen" in kern.mandanten[0]).toBe(false);
  });

  it("mit Entwurf: Zellen liegen in der Monatsscherbe, nicht im Kern, und kommen vollständig zurück", () => {
    const { kern, scherben } = zerlegen({ version: 1, mandanten: [mitEntwurf()] });
    expect(kern.mandanten[0].entwurfAbweichungen).toEqual({});
    expect(scherben.get("m1::2099-05").felder.entwurfAbweichungen).toEqual(ZELLEN);
    expect(kern.mandanten[0].veroeffentlichung).toEqual(VEROEFF);
    expect(zusammensetzen(kern, [...scherben.values()]).mandanten[0].entwurfAbweichungen).toEqual(ZELLEN);
  });

  it("über die Ablage: schreiben und lesen ergibt denselben Entwurf", async () => {
    await neuAnlegen();
    const m = await gespeichert();
    expect(m.entwurfAbweichungen).toEqual(ZELLEN);
    expect(m.veroeffentlichung).toEqual(VEROEFF);
    expect(m.entwuerfe).toEqual(ENTWUERFE);
  });
});

describe("P18-2 Sicht: kein Katalog nennt die Felder", () => {
  it("weder BETRIEB noch VOLL_BETRIEB", () => {
    for (const f of NEU) { expect(Object.keys(BETRIEB)).not.toContain(f); expect(VOLL_BETRIEB).not.toContain(f); }
  });

  for (const [rolle, pid] of ROLLEN) {
    it(`Pflicht-Mutation: ${rolle} bekommt keine Entwurfszelle, keinen Entwurf, keine Version`, () => {
      const aus = rechte.bestandFuerRolle({ version: 9, mandanten: [mitEntwurf()] }, { rolle, person: pid, betrieb: 0 });
      const m = aus.mandanten[0];
      for (const f of NEU) expect(m[f], f).toBeUndefined();
      expect(JSON.stringify(aus)).not.toContain(HASH.slice(7));
      expect(m.abweichungen["a1|2099-05-10"] === "S").toBe(false);   // die Überlagerung wirkt nicht
    });
  }

  it("über den Handler: GET liefert die Felder keiner Rolle", async () => {
    await neuAnlegen();
    for (const [rolle, pid] of ROLLEN) {
      const g = await anfrage("/api/bestand", { token: await sitzung(pid, rolle) });
      expect(g.status, rolle).toBe(200);
      for (const f of NEU) expect(g.bestand.mandanten[0][f], `${rolle} ${f}`).toBeUndefined();
    }
  });
});

describe("P18-2 Schreiben: nur der Server", () => {
  const gefaelscht = {
    veroeffentlichung: { "2099-05": { ...VEROEFF["2099-05"], version: 7 } },
    entwuerfe: {},
    entwurfAbweichungen: { "a1|2099-05-11": { wert: "F", basis: "S", herkunft: "mensch", am: "2099-04-30T10:00:00Z", von: "a1" } },
  };

  for (const [rolle, pid] of [["leitung", "l1"], ["planer", "p1"]]) {
    it(`${rolle}: gefälschte Felder ändern nichts (aus dem gespeicherten Stand), weggelassene löschen nichts`, async () => {
      await neuAnlegen();
      const t = await sitzung(pid, rolle);
      for (const variante of [gefaelscht, {}]) {
        const g = await anfrage("/api/bestand", { token: t });
        const b = kopie(g.bestand);
        Object.assign(b.mandanten[0], variante);
        b.mandanten[0].abweichungen["a1|2099-05-12"] = "F";
        const p = await anfrage("/api/bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: g.etag } });
        expect(p.status, JSON.stringify(p).slice(0, 300)).toBe(200);
        const m = await gespeichert();
        expect(m.abweichungen["a1|2099-05-12"]).toBe("F");          // die gewöhnliche Änderung wirkt
        expect(m.veroeffentlichung).toEqual(VEROEFF);
        expect(m.entwuerfe).toEqual(ENTWUERFE);
        expect(m.entwurfAbweichungen).toEqual(ZELLEN);
      }
    });
  }

  for (const [rolle, pid] of [["subplaner", "s1"], ["betriebsrat", "r1"], ["mitarbeiter", "a1"]]) {
    it(`${rolle}: mitgeschickte Felder werden abgewiesen oder verworfen, gespeichert bleibt alles`, async () => {
      await neuAnlegen();
      const t = await sitzung(pid, rolle);
      const g = await anfrage("/api/bestand", { token: t });
      const b = kopie(g.bestand);
      Object.assign(b.mandanten[0], gefaelscht);
      const p = await anfrage("/api/bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: g.etag } });
      expect([200, 403], JSON.stringify(p).slice(0, 300)).toContain(p.status);
      const m = await gespeichert();
      expect(m.veroeffentlichung).toEqual(VEROEFF);
      expect(m.entwuerfe).toEqual(ENTWUERFE);
      expect(m.entwurfAbweichungen).toEqual(ZELLEN);
    });
  }

  it("Teilweg: die Felder sind reine Serverfelder (422)", () => {
    for (const f of NEU) expect(NUR_SERVER).toContain(f);
    for (const f of NEU) expect(KERNFELDER).not.toContain(f);
    expect(ZELLFELDER).not.toContain("entwurfAbweichungen");
    const s = { rolle: "planer", person: "p1" };
    for (const f of ["veroeffentlichung", "entwuerfe"]) {
      const r = teileFormFehler({ format: 1, epoche: "abcdef12", kern: { [f]: { basis: "a".repeat(16), wert: {} } } }, s);
      expect(r && r.status, f).toBe(422);
    }
    const z = teileFormFehler({ format: 1, epoche: "abcdef12", zellen: [{ feld: "entwurfAbweichungen", k: "a1|2099-05-10", neu: null }] }, s);
    expect(z && z.status).toBe(422);
  });
});
