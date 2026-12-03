/* ==========================================================================
   P18-11 Migration (T7): Trockenlauf, Bestätigung, Rückweg — fachlich, an der Aktion (Schalterparameter)

   Grundlage: docs/acc45/P18-SCHNITT.md P18-11; Vorlage 3.2 (Betriebe mit Planfreigabe: datenneutral) und 3.3 (ohne
   Planfreigabe: Horizont, Version 1 `migration`, Pflicht an); ENTWURF-E-3 (ENTSCHIEDEN, Option A): Horizont vom laufenden
   Monat bis zum letzten Monat mit Einteilungen, mindestens der ganze Folgemonat; die Leitung kann im Trockenlauf erweitern;
   sichtbare Pläne werden nie unsichtbar; Rückweg 14 Kalendertage nur ohne neue Veröffentlichung oder entgegenstehende
   Änderungen.

   Pflicht-Mutationen (SCHNITT): „Migration ohne Bestätigung“ und „Rückweg nach Version 2“ — je ein Test hier.
   Rechte und Mandantentrennung über den echten Handler: entwuerfe-p18-11m-migration-handler.test.js. Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { migrationAktion, migrationRueckwegAktion, migrationsplan, MIGRATION_RUECKWEG_TAGE } from "../server/lib/entwurfsmodell-migration.mjs";
import { aufgeloesterMonat } from "../server/lib/entwurfsmodell.mjs";
import { istEntwurfstag } from "../server/lib/planfreigabe.mjs";

const JETZT = new Date("2099-05-10T10:00:00Z");
const HEUTE = "2099-05-10";
let wurzel, laden, B, raumNr = 0;

const person = (id, rolle, extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1", eintritt: "2020-01-01",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const AKTIV = { aktiv: true, am: "2099-05-01T08:00:00.000Z", von: "l1", nachweisStand: 1, rechtsgrundlage: "Direktionsrecht § 106 GewO, Arbeitsverträge § 4",
  verlauf: [{ aktion: "aktiviert", am: "2099-05-01T08:00:00.000Z", von: "l1", nachweisStand: 1, rechtsgrundlage: "Direktionsrecht § 106 GewO, Arbeitsverträge § 4" }] };
/* Ohne Schichtfolge: sichtbar ist nur, was eingeteilt ist. */
const betrieb = (extra = {}) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
  personen: [person("l1", "leitung"), person("p1", "planer"), person("a1", "mitarbeiter"), person("a2", "mitarbeiter")],
  abweichungen: { "a1|2099-05-20": "F", "a2|2099-05-21": "F", "a1|2099-08-03": "F" }, abwesenheiten: [], nachrichten: [], freigaben: {},
  einstellungen: { entwurfsmodell: AKTIV }, ...extra });
const S = (raum, rolle = "leitung", p = "l1", extra = {}) => ({ rolle, person: p, bestand: raum, betrieb: 0, mandantId: "m1", zweifaktor: true, ...extra });
async function raum(m) {
  const r = `p18-11m-raum-${++raumNr}`;
  await B.bestandSchreiben(laden(), r, { version: 9, mandanten: [m] }, { durch: "Pruefung" });
  return r;
}
const lesen = async (r) => (await B.bestandLesenStreng(laden(), r)).bestand.mandanten[0];
const stand = async (r) => (await B.bestandLesenStreng(laden(), r)).stand;
const migrieren = (r, rumpf = {}, sitz, jetzt = JETZT) => migrationAktion({ store: laden(), sitzung: sitz || S(r), rumpf, jetzt }, true);
const zurueck = (r, rumpf = { bestaetigt: true }, sitz, jetzt = JETZT) => migrationRueckwegAktion({ store: laden(), sitzung: sitz || S(r), rumpf, jetzt }, true);
/* Trockenlauf, dann Bestätigung mit den gesehenen Monaten. */
async function bestaetigen(r, extra = {}, sitz, jetzt = JETZT) {
  const t = await migrieren(r, extra, sitz, jetzt);
  expect(t.status, JSON.stringify(t.daten)).toBe(200);
  return migrieren(r, { ...extra, bestaetigt: true, monate: t.daten.monate.map((x) => x.ym) }, sitz, jetzt);
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-11m-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
}, 60000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("a) Trockenlauf: lesend, Horizont nach ENTWURF-E-3", () => {
  it("ohne Planfreigabe: laufender Monat bis letzter Monat mit Einteilungen, je Monat Personen und Tage; nichts geschrieben", async () => {
    const r = await raum(betrieb());
    const vorher = await stand(r);
    const t = await migrieren(r);
    expect(t.status, JSON.stringify(t.daten)).toBe(200);
    expect(t.daten).toMatchObject({ ok: true, art: "ohne-planfreigabe", sperre: null, unsichtbar: [] });
    expect(t.daten.monate).toEqual([{ ym: "2099-05", personen: 2, tage: 2 }, { ym: "2099-06", personen: 0, tage: 0 },
      { ym: "2099-07", personen: 0, tage: 0 }, { ym: "2099-08", personen: 1, tage: 1 }]);
    expect(t.daten.horizont).toMatchObject({ von: "2099-05", bis: "2099-08", grundBis: "2099-08", fensterBis: "2100-05" });
    expect(await stand(r)).toBe(vorher);
    expect(t.spur).not.toMatch(/Va1|Na1|a1\|/);
  });
  it("mindestens der ganze Folgemonat; die Leitung kann erweitern, nicht über das Fenster", async () => {
    const r = await raum(betrieb({ abweichungen: { "a1|2099-05-20": "F" } }));
    expect((await migrieren(r)).daten.monate.map((x) => x.ym)).toEqual(["2099-05", "2099-06"]);
    expect((await migrieren(r, { bis: "2099-09" })).daten.monate.map((x) => x.ym)).toEqual(["2099-05", "2099-06", "2099-07", "2099-08", "2099-09"]);
    /* Ein kürzeres bis kürzt den Grundhorizont nie. */
    expect((await migrieren(r, { bis: "2099-05" })).daten.monate.map((x) => x.ym)).toEqual(["2099-05", "2099-06"]);
    for (const bis of ["2100-06", "2099-04", "2099-13", 5]) expect((await migrieren(r, { bis })).daten.code, String(bis)).toBe("anfrage-ungueltig");
  });
  it("sichtbare Pläne werden nie unsichtbar: Schichtfolge im Fenster erweitert den Horizont selbst", async () => {
    /* a1 fährt die Schichtfolge bis 2099-09-15, danach ausgetreten: sichtbar bis September. */
    const m = betrieb({ abweichungen: {}, zyklus: { tage: ["F", "-"] }, anker: "2099-01-05",
      personen: [person("l1", "leitung", { bereich: "", zugehoerigkeit: [] }), person("a1", "mitarbeiter", { austritt: "2099-09-15" })] });
    expect(Object.values(aufgeloesterMonat(m, "2099-09")).filter((x) => x !== "-").length, "Seed: Schichtfolge im September").toBeGreaterThan(0);
    const r = await raum(m);
    const t = await migrieren(r);
    expect(t.daten.monate.map((x) => x.ym)).toEqual(["2099-05", "2099-06", "2099-07", "2099-08", "2099-09"]);
    expect(t.daten.horizont).toMatchObject({ grundBis: "2099-06", bis: "2099-09", erweitert: true });
    expect(t.daten).toMatchObject({ sperre: null, unsichtbar: [] });
  });
  it("was das Fenster nicht fasst, sperrt die Bestätigung (Schichtfolge ohne Ende, Einteilung jenseits des Fensters)", async () => {
    const ohneEnde = betrieb({ abweichungen: {}, zyklus: { tage: ["F", "-"] }, anker: "2099-01-05" });
    const jenseits = betrieb({ abweichungen: { "a1|2100-07-01": "F" } });   // Fenster 2099-05 bis 2100-05 (13 Monate)
    for (const [name, m, ym] of [["Schichtfolge", ohneEnde, "2100-06"], ["Einteilung", jenseits, "2100-07"]]) {
      const r = await raum(m);
      const vorher = await stand(r);
      const t = await migrieren(r);
      expect(t.daten.sperre, name).toBe("horizont-grenze");
      expect(t.daten.unsichtbar.map((x) => x.ym), name).toContain(ym);
      expect(t.daten.monate.at(-1).ym, name).toBe("2100-05");
      const b = await migrieren(r, { bestaetigt: true, monate: t.daten.monate.map((x) => x.ym) });
      expect([b.status, b.daten.code], name).toEqual([409, "horizont-grenze"]);
      expect(await stand(r), name).toBe(vorher);
    }
  });
  it("mit Planfreigabe (3.2): die freigegebenen Monate, nichts wird unsichtbar, kein Erweitern", async () => {
    const r = await raum(betrieb({ freigaben: { "2099-04": { stand: 3, zeit: "x", durch: "Vl1 Nl1" }, "2099-05": { stand: 1, zeit: "y", durch: null } } }));
    const t = await migrieren(r);
    expect(t.daten).toMatchObject({ art: "planfreigabe", sperre: null, unsichtbar: [], horizont: null });
    expect(t.daten.monate.map((x) => x.ym)).toEqual(["2099-04", "2099-05"]);
    expect((await migrieren(r, { bis: "2099-09" })).daten.code).toBe("anfrage-ungueltig");
  });
  it("fremder Betrieb an der Aktion: betrieb-unbekannt, nichts gelesen ausgegeben, nichts geschrieben", async () => {
    const r = await raum(betrieb());
    const vorher = await stand(r);
    for (const rumpf of [{}, { bestaetigt: true, monate: ["2099-05", "2099-06", "2099-07", "2099-08"] }]) {
      const e = await migrieren(r, rumpf, S(r, "leitung", "l1", { mandantId: "m-fremd" }));
      expect([e.status, e.daten.code, e.daten.monate]).toEqual([404, "betrieb-unbekannt", undefined]);
    }
    expect((await zurueck(r, undefined, S(r, "leitung", "l1", { mandantId: "m-fremd" }))).daten.code).toBe("betrieb-unbekannt");
    expect(await stand(r)).toBe(vorher);
  });
  it("ohne Aktivierung lesbar, aber gesperrt (nicht-aktiv)", async () => {
    const r = await raum(betrieb({ einstellungen: {} }));
    const t = await migrieren(r);
    expect([t.status, t.daten.sperre]).toEqual([200, "nicht-aktiv"]);
    expect((await migrieren(r, { bestaetigt: true, monate: t.daten.monate.map((x) => x.ym) })).daten.code).toBe("nicht-aktiv");
  });
  it("reiner Plan: der Trockenlauf rechnet auf einer Kopie", () => {
    const m = betrieb();
    const kopie = JSON.parse(JSON.stringify(m));
    migrationsplan(m, HEUTE, {});
    expect(m).toEqual(kopie);
  });
});

describe("b) Bestätigung", () => {
  it("Pflicht-Mutation „Migration ohne Bestätigung“: ohne bestaetigt: true wird nichts geschrieben, auch nicht mit Monaten", async () => {
    const r = await raum(betrieb());
    const vorher = await stand(r);
    const t = await migrieren(r);
    const monate = t.daten.monate.map((x) => x.ym);
    for (const rumpf of [{}, { monate }, { monate, bestaetigt: "ja" }, { monate, bestaetigt: 1 }]) {
      const e = await migrieren(r, rumpf);
      expect(e.daten.migriert, JSON.stringify(rumpf)).not.toBe(true);
      expect(e.ausgang, JSON.stringify(rumpf)).not.toBe("entwurfsmodell-migriert");
    }
    expect(await stand(r)).toBe(vorher);
    const m = await lesen(r);
    expect(m.veroeffentlichung).toBeUndefined();
    expect(m.einstellungen.entwurfsmodell.migration).toBeUndefined();
  });
  it("die Bestätigung ist an den gesehenen Trockenlauf gebunden", async () => {
    const r = await raum(betrieb());
    const vorher = await stand(r);
    for (const monate of [undefined, [], ["2099-05", "2099-06"], ["2099-05", "2099-06", "2099-07", "2099-08", "2099-09"]])
      expect((await migrieren(r, { bestaetigt: true, monate })).daten.code, JSON.stringify(monate)).toBe(monate === undefined ? "anfrage-ungueltig" : "trockenlauf-geaendert");
    expect(await stand(r)).toBe(vorher);
  });
  it("ohne Planfreigabe (3.3): je Monat des Horizonts Version 1 migration, Pflicht an, keine Mitteilung, Protokoll", async () => {
    const r = await raum(betrieb());
    const vor = await lesen(r);
    const e = await bestaetigen(r);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect(e.ausgang).toBe("entwurfsmodell-migriert");
    expect(e.spur).toMatch(/Monate 4/);
    expect(e.spur).not.toMatch(/Va1|Na1|Vl1|Nl1/);
    const m = await lesen(r);
    expect(Object.keys(m.veroeffentlichung).sort()).toEqual(["2099-05", "2099-06", "2099-07", "2099-08"]);
    for (const [ym, v] of Object.entries(m.veroeffentlichung)) {
      expect(v, ym).toMatchObject({ version: 1, art: "migration", von: "l1", rolle: "leitung", am: JETZT.toISOString() });
      expect(v.verlauf, ym).toEqual([expect.objectContaining({ version: 1, art: "migration", geaendert: 0 })]);
      expect(m.freigaben[ym], ym).toEqual({ stand: 1, zeit: JETZT.toISOString(), durch: null });
    }
    expect(m.einstellungen.planFreigabePflicht).toBe(true);
    expect(m.nachrichten).toEqual(vor.nachrichten);
    expect(m.abweichungen).toEqual(vor.abweichungen);
    expect(m.einstellungen.entwurfsmodell.migration).toMatchObject({ am: JETZT.toISOString(), von: "l1", art: "ohne-planfreigabe",
      monate: ["2099-05", "2099-06", "2099-07", "2099-08"], pflichtVorher: null });
    expect(m.einstellungen.entwurfsmodell.verlauf.map((x) => x.aktion)).toEqual(["aktiviert", "migriert"]);
    /* Sichtbarkeit: Im Horizont ist kein künftiger Tag Entwurf; danach hat niemand etwas Sichtbares verloren. */
    for (const d of ["2099-05-20", "2099-05-21", "2099-08-03", "2099-08-31"]) expect(istEntwurfstag(m, d, HEUTE), d).toBe(false);
    expect(istEntwurfstag(m, "2099-09-01", HEUTE)).toBe(true);
    expect(Object.values(aufgeloesterMonat(vor, "2099-09")).filter((x) => x !== "-")).toEqual([]);
    /* Zweimal geht nicht. */
    expect((await bestaetigen(r)).daten.code).toBe("schon-migriert");
  });
  it("mit Planfreigabe (3.2): datenneutral — Freigaben, Pflicht und Plan unverändert, Version = Stand", async () => {
    const freigaben = { "2099-04": { stand: 3, zeit: "x", durch: "Vl1 Nl1" }, "2099-05": { stand: 1, zeit: "y", durch: null } };
    const r = await raum(betrieb({ freigaben, einstellungen: { entwurfsmodell: AKTIV, planFreigabePflicht: true } }));
    const vor = await lesen(r);
    const e = await bestaetigen(r);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    const m = await lesen(r);
    expect(m.freigaben).toEqual(freigaben);
    expect(m.einstellungen.planFreigabePflicht).toBe(true);
    expect(m.abweichungen).toEqual(vor.abweichungen);
    expect(m.nachrichten).toEqual(vor.nachrichten);
    expect(m.veroeffentlichung["2099-04"]).toMatchObject({ version: 3, art: "migration", von: "l1" });
    expect(m.veroeffentlichung["2099-05"]).toMatchObject({ version: 1, art: "migration" });
    /* Nicht freigegebene Monate bleiben ohne Version (Entwurf). */
    expect(m.veroeffentlichung["2099-08"]).toBeUndefined();
    for (const d of ["2099-05-20", "2099-08-03"]) expect(istEntwurfstag(m, d, HEUTE), d).toBe(istEntwurfstag(vor, d, HEUTE));
  });
  it("eine vorhandene Version bleibt unverändert (migrationVermerken)", async () => {
    const v = { version: 2, inhalt: `sha256:${"a".repeat(64)}`, am: "2099-05-02T08:00:00.000Z", von: "p1", rolle: "planer", art: "veroeffentlichung",
      verlauf: [{ version: 1, art: "migration", am: "2099-05-01T08:00:00.000Z", von: "p1", inhalt: `sha256:${"b".repeat(64)}`, geaendert: 0 },
        { version: 2, art: "veroeffentlichung", am: "2099-05-02T08:00:00.000Z", von: "p1", inhalt: `sha256:${"a".repeat(64)}`, geaendert: 1 }] };
    const r = await raum(betrieb({ freigaben: { "2099-05": { stand: 2, zeit: "z", durch: null } }, veroeffentlichung: { "2099-05": v } }));
    expect((await bestaetigen(r)).status).toBe(200);
    expect((await lesen(r)).veroeffentlichung["2099-05"]).toEqual(v);
  });
  it("B-3: nur eine aktive Person der Leitung; ausgetreten oder anonymisiert: keine-berechtigung, nichts geschrieben", async () => {
    for (const l1 of [person("l1", "leitung", { austritt: "2099-04-30" }), person("l1", "leitung", { anonym: true })]) {
      const r = await raum(betrieb({ personen: [l1, person("a1", "mitarbeiter")] }));
      const vorher = await stand(r);
      expect((await migrieren(r, { bestaetigt: true, monate: ["2099-05", "2099-06", "2099-07", "2099-08"] })).daten.code).toBe("keine-berechtigung");
      expect((await migrieren(r)).daten.code).toBe("keine-berechtigung");
      expect(await stand(r)).toBe(vorher);
    }
  });
});

describe("c) Rückweg", () => {
  it("binnen 14 Kalendertagen: Versionen, angelegte Freigaben und Pflicht wie vorher; Verlauf hängt an", async () => {
    const r = await raum(betrieb());
    const vor = await lesen(r);
    expect((await bestaetigen(r)).status).toBe(200);
    const e = await zurueck(r, undefined, undefined, new Date(JETZT.getTime() + MIGRATION_RUECKWEG_TAGE * 86400000));
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect(e.ausgang).toBe("entwurfsmodell-migration-zurueckgenommen");
    const m = await lesen(r);
    expect(m.veroeffentlichung ?? {}).toEqual({});
    expect(m.freigaben).toEqual(vor.freigaben);
    expect(Object.prototype.hasOwnProperty.call(m.einstellungen, "planFreigabePflicht")).toBe(false);
    expect(m.abweichungen).toEqual(vor.abweichungen);
    expect(m.einstellungen.entwurfsmodell.verlauf.map((x) => x.aktion)).toEqual(["aktiviert", "migriert", "migration-zurueckgenommen"]);
    expect(m.einstellungen.entwurfsmodell.aktiv).toBe(true);
    /* Ein zweiter Rückweg findet nichts mehr; eine neue Migration ist wieder möglich. */
    expect((await zurueck(r)).daten.code).toBe("nicht-migriert");
    expect((await bestaetigen(r)).status).toBe(200);
  });
  it("nach 14 Kalendertagen zu", async () => {
    const r = await raum(betrieb());
    await bestaetigen(r);
    const spaeter = new Date(JETZT.getTime() + (MIGRATION_RUECKWEG_TAGE + 1) * 86400000);
    expect((await zurueck(r, undefined, undefined, spaeter)).daten.code).toBe("rueckweg-zu");
  });
  it("Pflicht-Mutation „Rückweg nach Version 2“: eine neue Version sperrt den Rückweg, nichts wird zurückgebaut", async () => {
    const r = await raum(betrieb());
    await bestaetigen(r);
    /* Version 2 wie nach einer Sofortänderung (synthetisch eingetragen). */
    const mit = await B.bestandLesenStreng(laden(), r);
    const m = mit.bestand.mandanten[0];
    const v1 = m.veroeffentlichung["2099-06"];
    const v2 = { ...v1, version: 2, art: "sofortaenderung", verlauf: [...v1.verlauf, { ...v1.verlauf[0], version: 2, art: "sofortaenderung", geaendert: 1 }] };
    const neu = { ...mit.bestand, mandanten: [{ ...m, veroeffentlichung: { ...m.veroeffentlichung, "2099-06": v2 }, freigaben: { ...m.freigaben, "2099-06": { ...m.freigaben["2099-06"], stand: 2 } } }] };
    expect((await B.bestandSchreiben(laden(), r, neu, { erwarteterStand: mit.stand, durch: "Pruefung" })).ok).toBe(true);
    const vorher = await stand(r);
    const e = await zurueck(r);
    expect([e.status, e.daten.code]).toEqual([409, "rueckweg-zu"]);
    expect(await stand(r)).toBe(vorher);
    expect(Object.keys((await lesen(r)).veroeffentlichung)).toHaveLength(4);
  });
  it("entgegenstehende Änderungen sperren: Entwurf auf der migrierten Version, Pflicht geändert, neue Veröffentlichung", async () => {
    const faelle = {
      entwurf: (m) => ({ ...m, entwuerfe: { "2099-06": { status: "offen", basisVersion: 1, entwurf: `sha256:${"c".repeat(64)}`, geaendertAm: "2099-05-10T11:00:00.000Z" } } }),
      pflicht: (m) => ({ ...m, einstellungen: { ...m.einstellungen, planFreigabePflicht: false } }),
      veroeffentlicht: (m) => ({ ...m, veroeffentlichung: { ...m.veroeffentlichung, "2099-09": { ...m.veroeffentlichung["2099-08"], art: "veroeffentlichung",
        verlauf: [{ ...m.veroeffentlichung["2099-08"].verlauf[0], art: "veroeffentlichung" }] } } }),
    };
    for (const [name, aendern] of Object.entries(faelle)) {
      const r = await raum(betrieb());
      await bestaetigen(r);
      const mit = await B.bestandLesenStreng(laden(), r);
      const neu = { ...mit.bestand, mandanten: [aendern(mit.bestand.mandanten[0])] };
      expect((await B.bestandSchreiben(laden(), r, neu, { erwarteterStand: mit.stand, durch: "Pruefung" })).ok, name).toBe(true);
      const vorher = await stand(r);
      const e = await zurueck(r);
      expect(e.status, name).toBe(409);
      expect(["aenderung-entgegen", "rueckweg-zu"], name).toContain(e.daten.code);
      expect(await stand(r), name).toBe(vorher);
    }
  });
  it("mit Planfreigabe (3.2): Freigaben bleiben, nur die Versionen der Migration gehen", async () => {
    const freigaben = { "2099-04": { stand: 3, zeit: "x", durch: "Vl1 Nl1" } };
    const r = await raum(betrieb({ freigaben, einstellungen: { entwurfsmodell: AKTIV, planFreigabePflicht: true } }));
    await bestaetigen(r);
    expect((await zurueck(r)).status).toBe(200);
    const m = await lesen(r);
    expect(m.freigaben).toEqual(freigaben);
    expect(m.einstellungen.planFreigabePflicht).toBe(true);
    expect(m.veroeffentlichung ?? {}).toEqual({});
  });
  it("nur mit bestaetigt: true; ohne Migration nicht-migriert", async () => {
    const r = await raum(betrieb());
    expect((await zurueck(r)).daten.code).toBe("nicht-migriert");
    await bestaetigen(r);
    for (const rumpf of [{}, { bestaetigt: "ja" }, { bestaetigt: true, extra: 1 }]) expect((await zurueck(r, rumpf)).daten.code).toBe("anfrage-ungueltig");
  });
});

describe("dunkel: ohne Schalter antwortet keine Aktion, ohne zu lesen", () => {
  it("entwurfsmodell-aus für Trockenlauf, Bestätigung und Rückweg", async () => {
    const falle = new Proxy({}, { get: () => () => { throw new Error("gelesen"); } });
    for (const an of [false, undefined]) {
      expect((await migrationAktion({ store: falle, sitzung: S("x"), rumpf: {}, jetzt: JETZT }, an)).daten.code).toBe("entwurfsmodell-aus");
      expect((await migrationAktion({ store: falle, sitzung: S("x"), rumpf: { bestaetigt: true, monate: [] }, jetzt: JETZT }, an)).daten.code).toBe("entwurfsmodell-aus");
      expect((await migrationRueckwegAktion({ store: falle, sitzung: S("x"), rumpf: { bestaetigt: true }, jetzt: JETZT }, an)).daten.code).toBe("entwurfsmodell-aus");
    }
  });
});
