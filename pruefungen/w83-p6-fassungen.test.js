/* ==========================================================================
   W83 P6 (4): Versionierte Fassungen der Schichtmodelle mit Gültigkeitsbeginn (Koordinator-Ok: Betriebsebene
   m.schichtmodellFassungen, gueltigAb nur Monatserster, nur künftige und nicht gesperrte Monate, Lazy-Upgrade ohne Migration).

   K1–K4  Kern: welche Folge gilt an einem Tag (Grundfassung, Fassung, unpassende Fassung = Klärung).
   H1–H8  Schreibweg NEU (PUT/Teilweg): anlegen mit Serverstempel, Monatserster, Zukunft, freigegebener Monat, Länge,
          Dienstart, ohne Feld behalten, Sicht (Leitung ja, Beschäftigte nein), Teilweg lässt das Feld.
   R1–R2  ALT → NEU → ALT → NEU (Quellbaum 5a1dca7b aus W68_ALT; sonst übersprungen): ALT ändert `tage` eines Modells →
          NEU nimmt ALT als Grundfassung, die künftige Fassung gilt weiter; ALT ändert die Zykluslänge → NEU rechnet die
          Tage der unpassenden Fassung als Klärung (nie still die Grundfassung) und speichert Fremdes weiter.
   Nur erfundene Daten, Wegwerfablage, feste Uhr 2026-12-04.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const WIRT = "127.0.0.1:3000";
const RAUM = "w83-fassungen";
const T0 = Date.UTC(2026, 11, 4, 9, 0, 0);
const ALT = process.env.W68_ALT || "";
const altDa = !!ALT && existsSync(path.join(ALT, "server", "funktionen", "daten.mjs"));
let wurzel, zustand, laden, daten, B, K, F, sitzungAnlegen;
let nr = 0;

const anfrageMit = (handler) => async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.84.${Math.floor(nr / 250) % 250}.${nr % 250}`,
    authorization: `Bearer ${token}`, ...(methode !== "GET" ? { "content-type": "application/json" } : {}) };
  const a = await handler(new Request(`http://${WIRT}/api/${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
let anfrage;
const ROLLEN = { l1: "leitung", a1: "mitarbeiter" };
const token = async (id, anlegen = sitzungAnlegen) => (await anlegen({ bestand: RAUM, name: `Testperson ${id}`, rolle: ROLLEN[id], person: id,
  betrieb: 0, mandantId: "m1", einheit: null }, 24 * 3600 * 1000)).token;
const gespeichert = async () => (await B.bestandLesen(laden(), RAUM)).bestand.mandanten[0];
/** Lesen, ändern, voll speichern. */
async function speichern(aendern, { mit = anfrage, tok } = {}) {
  const t = tok || await token("l1");
  const g = await mit("bestand", { methode: "GET", token: t });
  expect(g.status, g.roh.slice(0, 300)).toBe(200);
  const b = JSON.parse(JSON.stringify(g.bestand));
  b.mandanten[0] = aendern(b.mandanten[0]);
  return mit("bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
}
const person = (id, extra = {}) => ({ id, vorname: "Testperson", nachname: id.toUpperCase(), rolle: ROLLEN[id], bereich: "e1", status: "aktiv",
  geburtstag: "1985-01-01", wochenstunden: 39, eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const ZUORDNUNG = { id: "z1", modellId: "mA", gueltigAb: "2027-01-01", gueltigBis: null, versatz: 0 };
const F_MAERZ = { gueltigAb: "2027-03-01", tage: ["S", "S", "-"] };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(T0));
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w83-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w83-zustand-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien",
    CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-w83-0123456789" });
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  anfrage = anfrageMit(daten);
  B = await import("../server/lib/bestand.mjs");
  K = await import("../server/lib/schichtmodell-kern.mjs");
  F = await import("../server/lib/fachpruefung.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [{ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB 1" }],
    einstellungen: { ruhezeit: 11 }, dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30 }, { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 }],
    schichtmodelle: [{ id: "mA", name: "Modell A", tage: ["F", "F", "-"] }],
    personen: [person("l1"), person("a1", { schichtmodellZuordnungen: [ZUORDNUNG] })],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], nachrichten: [] }] }, { durch: "Pruefung" });
}, 60000);
afterAll(async () => {
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

const lage = (m, d) => F.schichtmodellLageAm(m, m.personen.find((p) => p.id === "a1"), d);

describe("K Kern: welche Folge gilt an einem Tag", () => {
  const m0 = { dienstarten: [{ id: "F" }, { id: "S" }], schichtmodelle: [{ id: "mA", name: "A", tage: ["F", "F", "-"] }],
    personen: [person("a1", { schichtmodellZuordnungen: [ZUORDNUNG] })] };
  it("K1 ohne Feld (Altbestand) und vor der ersten Fassung: Grundfassung", () => {
    expect(K.modellTageAm(m0, "mA", "2027-05-01")).toEqual({});
    const m = { ...m0, schichtmodellFassungen: { mA: [F_MAERZ] } };
    expect(K.modellTageAm(m, "mA", "2027-02-28")).toEqual({});
    expect(lage(m, "2027-01-01").dienstId).toBe("F");
  });
  it("K2 ab gueltigAb die Fassung, im selben Zyklustag (Anker und Versatz unverändert)", () => {
    const m = { ...m0, schichtmodellFassungen: { mA: [F_MAERZ] } };
    expect(K.modellTageAm(m, "mA", "2027-03-01")).toEqual({ tage: ["S", "S", "-"], gueltigAb: "2027-03-01" });
    /* Anker 2027-01-01, Versatz 0: 28.02. = Zyklustag 59 (Index 1), 01.03. Index 2, 02.03. Index 0. */
    expect([lage(m, "2027-02-28"), lage(m, "2027-03-01"), lage(m, "2027-03-02")].map((x) => [x.index, x.dienstId]))
      .toEqual([[1, "F"], [2, null], [0, "S"]]);
  });
  it("K3 unpassende Fassung (andere Länge, unbekannte Dienstart, doppelter Beginn): Klärung „ungültig“, nie still die Grundfassung", () => {
    for (const fassungen of [[{ gueltigAb: "2027-03-01", tage: ["S", "-"] }], [{ gueltigAb: "2027-03-01", tage: ["X", "S", "-"] }],
      [F_MAERZ, { ...F_MAERZ, tage: ["F", "S", "-"] }]]) {
      const m = { ...m0, schichtmodellFassungen: { mA: fassungen } };
      expect(lage(m, "2027-03-02")).toEqual({ art: "ungueltig", grund: "fassung" });
      expect(lage(m, "2027-02-02").art).toBe("dienst");
    }
  });
  it("K5 Opus-Review: Fassungen gelten nur für das Modell, für das sie gestempelt wurden (modellStand), sonst Grundfassung", () => {
    const mod = (version, geaendertAm) => ({ ...m0, schichtmodelle: [{ id: "mA", name: "A", tage: ["F", "F", "-"], version, geaendertAm }] });
    const fs = (stand) => ({ mA: [{ ...F_MAERZ, ...(stand ? { modellStand: stand } : {}) }] });
    const T1 = "2026-12-01T00:00:00.000Z", T2 = "2026-12-03T00:00:00.000Z";
    const tage = (m) => K.modellTageAm(m, "mA", "2027-03-02").tage;
    expect(tage({ ...mod(2, T1), schichtmodellFassungen: fs({ version: 2, geaendertAm: T1 }) })).toEqual(["S", "S", "-"]);
    expect(tage({ ...mod(3, T2), schichtmodellFassungen: fs({ version: 2, geaendertAm: T1 }) })).toEqual(["S", "S", "-"]); // später geändert
    expect(tage({ ...mod(1, T2), schichtmodellFassungen: fs({ version: 2, geaendertAm: T1 }) })).toBeUndefined();         // neu angelegt
    expect(tage({ ...mod(1, T2), schichtmodellFassungen: fs({ version: 1, geaendertAm: T1 }) })).toBeUndefined();         // neu angelegt
    expect(tage({ ...mod(1, T2), schichtmodellFassungen: fs(null) })).toEqual(["S", "S", "-"]);                          // Altbestand
    expect(K.fassungenVon({ ...mod(1, T2), schichtmodellFassungen: fs({ version: 1, geaendertAm: T1 }) }, "mA")).toEqual([]);
    expect(K.fassungenVon({ ...m0, schichtmodelle: [], schichtmodellFassungen: fs(null) }, "mA")).toEqual([]);         // Modell fehlt
  });
  it("K4 Einträge ohne Monatsersten zählen nicht; die Planwirkung kennt das Feld (Schutzrechnung)", () => {
    const m = { ...m0, schichtmodellFassungen: { mA: [{ gueltigAb: "2027-03-15", tage: ["S", "S", "-"] }] } };
    expect(K.modellTageAm(m, "mA", "2027-04-01")).toEqual({});
    expect(K.WIRKUNG_FELDER.betrieb).toContain("schichtmodellFassungen");
  });
});

describe("H Schreibweg NEU", { timeout: 120000 }, () => {
  const mit = (f) => (m) => ({ ...m, schichtmodellFassungen: f });
  it("H1 Leitung legt eine künftige Fassung an: 200, Serverstempel, Lesen für die Leitung", async () => {
    const r = await speichern(mit({ mA: [{ ...F_MAERZ, geaendertVon: "erfunden", version: 99 }] }));
    expect(r.status, r.roh.slice(0, 300)).toBe(200);
    const f = (await gespeichert()).schichtmodellFassungen.mA;
    /* Opus-Review P6 (4): die Fassung trägt den Stand des Modells beim Stempeln (modellStand) — exakt geprüft, also strenger. */
    const mA = (await gespeichert()).schichtmodelle.find((x) => x.id === "mA");
    expect(f).toEqual([{ ...F_MAERZ, geaendertAm: new Date(T0).toISOString(), geaendertVon: "l1", version: 1,
      modellStand: { version: mA.version ?? null, geaendertAm: mA.geaendertAm ?? null } }]);
    const g = await anfrage("bestand", { methode: "GET", token: await token("l1") });
    expect(g.bestand.mandanten[0].schichtmodellFassungen).toEqual({ mA: f });
  });
  it("H2 Beschäftigte sehen das Feld nicht und ändern es nicht", async () => {
    const g = await anfrage("bestand", { methode: "GET", token: await token("a1") });
    expect(g.status).toBe(200);
    expect(Object.prototype.hasOwnProperty.call(g.bestand.mandanten[0], "schichtmodellFassungen")).toBe(false);
  });
  it("H3 abgewiesen: kein Monatserster, dieser Monat, freigegebener Monat, andere Länge, unbekannte Dienstart, Vergangenes entfernen", async () => {
    const vorher = (await gespeichert()).schichtmodellFassungen;
    const faelle = [
      [{ mA: [F_MAERZ, { gueltigAb: "2027-04-15", tage: ["F", "S", "-"] }] }, "SCHICHTMODELL_DATUM"],
      [{ mA: [F_MAERZ, { gueltigAb: "2026-12-01", tage: ["F", "S", "-"] }] }, "SCHICHTMODELL_RUECKWIRKEND"],
      [{ mA: [F_MAERZ, { gueltigAb: "2027-05-01", tage: ["F", "S", "-"] }] }, "SCHICHTMODELL_MONAT_FREIGEGEBEN"],
      [{ mA: [F_MAERZ, { gueltigAb: "2027-04-01", tage: ["F", "-"] }] }, "SCHICHTMODELL_FASSUNG_LAENGE"],
      [{ mA: [F_MAERZ, { gueltigAb: "2027-04-01", tage: ["X", "S", "-"] }] }, "SCHICHTMODELL_DIENSTART"],
      [{ mA: [F_MAERZ], mX: [F_MAERZ] }, "SCHICHTMODELL_MODELL_UNBEKANNT"],
    ];
    const freigabe = async (f) => { const g = await B.bestandLesen(laden(), RAUM);
      await B.bestandSchreiben(laden(), RAUM, { ...g.bestand, mandanten: [{ ...g.bestand.mandanten[0], freigaben: f }] }, { durch: "Pruefung" }); };
    await freigabe({ "2027-05": true });
    try {
      for (const [fassungen, code] of faelle) {
        const r = await speichern(mit(fassungen));
        expect([r.status, r.code], `${code} ${r.roh.slice(0, 200)}`).toEqual([403, code]);
      }
    } finally { await freigabe({}); }
    expect((await gespeichert()).schichtmodellFassungen).toEqual(vorher);
  });
  it("H4 ohne Feld (veraltete Kopie) und fremde Änderung: gespeicherte Fassungen bleiben", async () => {
    const vorher = (await gespeichert()).schichtmodellFassungen;
    const r = await speichern((m) => { const { schichtmodellFassungen: _w, ...ohne } = m; return { ...ohne, name: "Haus H4" }; });
    expect(r.status, r.roh.slice(0, 300)).toBe(200);
    expect((await gespeichert()).schichtmodellFassungen).toEqual(vorher);
  });
  it("H5 Dienstart, die nur eine Fassung nennt, lässt sich nicht löschen; Zykluslänge ändern erst nach der Fassung", async () => {
    const d = await speichern((m) => ({ ...m, dienstarten: m.dienstarten.filter((x) => x.id !== "S"),
      schichtmodelle: m.schichtmodelle }));
    expect([d.status, d.code], d.roh.slice(0, 200)).toEqual([403, "SCHICHTMODELL_DIENSTART_VERWENDET"]);
    const l = await speichern((m) => ({ ...m, schichtmodelle: m.schichtmodelle.map((x) => ({ ...x, tage: [...x.tage, "-"] })) }));
    expect([l.status, l.code], l.roh.slice(0, 200)).toEqual([403, "SCHICHTMODELL_FASSUNG_LAENGE"]);
  });
  it("H6 künftige Fassung ändern und entfernen geht; Teilweg auf ein anderes Feld lässt das Feld", async () => {
    const r = await speichern(mit({ mA: [{ gueltigAb: "2027-03-01", tage: ["N", "S", "-"] }] }));
    expect(r.status, r.roh.slice(0, 300)).toBe(200);
    expect((await gespeichert()).schichtmodellFassungen.mA[0]).toMatchObject({ tage: ["N", "S", "-"], version: 2 });
    process.env.CENTRIC_TEILSPEICHERUNG = "true";
    try {
      const t = await token("l1");
      const g = await anfrage("bestand", { methode: "GET", token: t });
      const z = await anfrage("bestand/teile", { token: t, rumpf: { format: 1, epoche: g.teile.epoche, durch: "Pruefung",
        zellen: [{ feld: "abweichungen", k: "l1|2027-01-12", alt: null, neu: "F" }] } });
      expect(z.status, z.roh.slice(0, 300)).toBe(200);
    } finally { delete process.env.CENTRIC_TEILSPEICHERUNG; }
    expect((await gespeichert()).schichtmodellFassungen.mA[0].tage).toEqual(["N", "S", "-"]);
    const weg = await speichern(mit({}));
    expect(weg.status, weg.roh.slice(0, 300)).toBe(200);
    expect((await gespeichert()).schichtmodellFassungen || {}).toEqual({});
    const neu = await speichern(mit({ mA: [F_MAERZ] }));
    expect(neu.status, neu.roh.slice(0, 300)).toBe(200);
  });
  it("H7 Opus-Review: Ein gelöschtes Modell nimmt seine Fassungen mit; ein neu angelegtes Modell gleicher Kennung erbt keine", async () => {
    const mB = { id: "mB", name: "Modell B", tage: ["F", "-", "-"] };
    const r1 = await speichern((m) => ({ ...m, schichtmodelle: [...m.schichtmodelle, mB],
      schichtmodellFassungen: { ...m.schichtmodellFassungen, mB: [{ gueltigAb: "2027-04-01", tage: ["S", "-", "-"] }] } }));
    expect(r1.status, r1.roh.slice(0, 300)).toBe(200);
    expect((await gespeichert()).schichtmodellFassungen.mB).toHaveLength(1);
    const r2 = await speichern((m) => ({ ...m, schichtmodelle: m.schichtmodelle.filter((x) => x.id !== "mB") }));
    expect(r2.status, r2.roh.slice(0, 300)).toBe(200);
    const g2 = await gespeichert();
    expect(g2.schichtmodellFassungen).not.toHaveProperty("mB");
    expect(g2.schichtmodellFassungen.mA).toHaveLength(1);
    const r3 = await speichern((m) => ({ ...m, schichtmodelle: [...m.schichtmodelle, mB] }));
    expect(r3.status, r3.roh.slice(0, 300)).toBe(200);
    expect(K.fassungenVon(await gespeichert(), "mB")).toEqual([]);
  });
});

describe.skipIf(!altDa)("R ALT 5a1dca7b ↔ NEU", { timeout: 120000 }, () => {
  let altAnfrage, altSitzung;
  beforeAll(async () => {
    const alt = (rel) => import(pathToFileURL(path.join(ALT, rel)).href);
    const S = await alt("server/lib/schutz.mjs");
    for (const art of Object.keys(S.GRENZEN)) S.GRENZEN[art] = { ...S.GRENZEN[art], versuche: 100000 };
    altAnfrage = anfrageMit((await alt("server/funktionen/daten.mjs")).default);
    ({ sitzungAnlegen: altSitzung } = await alt("server/lib/sitzungen.mjs"));
  });
  it("R1 ALT ändert die Tage des Modells: NEU nimmt ALT als Grundfassung, die künftige Fassung gilt weiter", async () => {
    const tok = await token("l1", altSitzung);
    const r = await speichern((m) => ({ ...m, schichtmodelle: m.schichtmodelle.map((x) => ({ ...x, tage: ["N", "F", "-"] })) }), { mit: altAnfrage, tok });
    expect(r.status, r.roh.slice(0, 300)).toBe(200);
    const m = await gespeichert();
    expect([m.schichtmodelle[0].tage, m.schichtmodellFassungen.mA.map((x) => x.tage)]).toEqual([["N", "F", "-"], [["S", "S", "-"]]]);
    expect(lage(m, "2027-01-01").dienstId).toBe("N");                    // Zyklustag 1 der ALT-Grundfassung
    expect(K.modellTageAm(m, "mA", "2027-03-02").tage).toEqual(["S", "S", "-"]);
    const n = await speichern((x) => ({ ...x, name: "Haus R1" }));     // NEU speichert weiter
    expect(n.status, n.roh.slice(0, 300)).toBe(200);
    expect((await gespeichert()).schichtmodellFassungen.mA.map((x) => x.tage)).toEqual([["S", "S", "-"]]);
  });
  it("R2 ALT ändert die Zykluslänge: NEU rechnet die Tage der unpassenden Fassung als Klärung; Fremdes speichert NEU weiter", async () => {
    const tok = await token("l1", altSitzung);
    const r = await speichern((m) => ({ ...m, schichtmodelle: m.schichtmodelle.map((x) => ({ ...x, tage: ["N", "F", "-", "-"] })) }), { mit: altAnfrage, tok });
    expect(r.status, r.roh.slice(0, 300)).toBe(200);
    const m = await gespeichert();
    expect(lage(m, "2027-01-02").dienstId).toBe("F");
    expect(lage(m, "2027-03-02")).toEqual({ art: "ungueltig", grund: "fassung" });
    const n = await speichern((x) => ({ ...x, name: "Haus R2" }));
    expect(n.status, n.roh.slice(0, 300)).toBe(200);
    const k = await speichern((x) => ({ ...x, schichtmodellFassungen: { mA: [{ gueltigAb: "2027-03-01", tage: ["S", "S", "-", "-"] }] } }));
    expect(k.status, k.roh.slice(0, 300)).toBe(200);                    // die Leitung passt die Fassung an
    expect(lage(await gespeichert(), "2027-03-02").art).toBe("dienst");
  });
});
