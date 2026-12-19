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
import { mkdtemp, rm, readdir, readFile } from "node:fs/promises";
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
/* Byte-Abbild aller Dateien des Raums in der Ablage (Kern, Scherben, Journal, Stand). */
async function abbild(r) {
  const dir = path.join(wurzel, "centric");
  const out = {};
  for (const n of (await readdir(dir)).sort()) if (n.includes(r + "%") || n.includes(r + ":") || n.includes(encodeURIComponent(r)))
    out[n] = (await readFile(path.join(dir, n))).toString("base64");
  expect(Object.keys(out).length, `Abbild ${r}`).toBeGreaterThan(0);
  return out;
}
/* Abweisung: genau dieser Code (und Status), danach ist der Raum byte-gleich. */
async function abgewiesen(r, aufruf, code, status = 409) {
  const vorher = await abbild(r);
  const e = await aufruf();
  expect([e.status, e.daten.code], JSON.stringify(e.daten)).toEqual([status, code]);
  expect(e.daten.monate).toBeUndefined();
  expect(await abbild(r)).toEqual(vorher);
  return e;
}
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
    const vorher = await abbild(r);
    const t = await migrieren(r);
    expect(t.status, JSON.stringify(t.daten)).toBe(200);
    expect(t.daten).toMatchObject({ ok: true, art: "ohne-planfreigabe", sperre: null, unsichtbar: [] });
    expect(t.daten.monate).toEqual([{ ym: "2099-05", personen: 2, tage: 2 }, { ym: "2099-06", personen: 0, tage: 0 },
      { ym: "2099-07", personen: 0, tage: 0 }, { ym: "2099-08", personen: 1, tage: 1 }]);
    expect(t.daten.horizont).toMatchObject({ von: "2099-05", bis: "2099-08", grundBis: "2099-08", fensterBis: "2100-05" });
    expect(await abbild(r)).toEqual(vorher);
    expect(t.spur).not.toMatch(/Va1|Na1|a1\|/);
  });
  it("mindestens der ganze Folgemonat; die Leitung kann erweitern, nicht über das Fenster", async () => {
    const r = await raum(betrieb({ abweichungen: { "a1|2099-05-20": "F" } }));
    expect((await migrieren(r)).daten.monate.map((x) => x.ym)).toEqual(["2099-05", "2099-06"]);
    expect((await migrieren(r, { bis: "2099-09" })).daten.monate.map((x) => x.ym)).toEqual(["2099-05", "2099-06", "2099-07", "2099-08", "2099-09"]);
    /* Ein kürzeres bis kürzt den Grundhorizont nie. */
    expect((await migrieren(r, { bis: "2099-05" })).daten.monate.map((x) => x.ym)).toEqual(["2099-05", "2099-06"]);
    for (const bis of ["2100-06", "2099-04", "2099-13", 5]) await abgewiesen(r, () => migrieren(r, { bis }), "anfrage-ungueltig", 400);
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
  /* Betreiberentscheidung 04.12.2026 Nr. 5 (a) (docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-04.md): Was das Fenster nicht
     fasst, ist ein Hinweis statt einer Sperre. Bis W33 stand hier „sperrt die Bestätigung (horizont-grenze)“; die
     Entscheidung ersetzt diese Erwartung. Die Prüfung vor der wirksamen Änderung bleibt: Die Bestätigung muss den Hinweis
     ausdrücklich mit genau den gesehenen Monaten quittieren (sonst hinweis-unbestaetigt bzw. trockenlauf-geaendert). */
  it("was das Fenster nicht fasst, ist ein Hinweis statt einer Sperre (Schichtfolge ohne Ende, Einteilung jenseits des Fensters)", async () => {
    const ohneEnde = betrieb({ abweichungen: {}, zyklus: { tage: ["F", "-"] }, anker: "2099-01-05" });
    const jenseits = betrieb({ abweichungen: { "a1|2100-07-01": "F" } });   // Fenster 2099-05 bis 2100-05 (13 Monate)
    for (const [name, m, ym] of [["Schichtfolge", ohneEnde, "2100-06"], ["Einteilung", jenseits, "2100-07"]]) {
      const r = await raum(m);
      const t = await migrieren(r);
      expect(t.daten.sperre, name).toBeNull();
      expect(t.daten.unsichtbar.map((x) => x.ym), name).toContain(ym);
      expect(t.daten.hinweis, name).toEqual({ code: "jenseits-fenster", ab: "2100-06", monate: t.daten.unsichtbar.map((x) => x.ym) });
      expect(t.daten.monate.at(-1).ym, name).toBe("2100-05");
      const monate = t.daten.monate.map((x) => x.ym);
      /* Ohne Quittung, mit leerer oder abweichender Quittung: nichts geschrieben. */
      await abgewiesen(r, () => migrieren(r, { bestaetigt: true, monate }), "hinweis-unbestaetigt");
      await abgewiesen(r, () => migrieren(r, { bestaetigt: true, monate, jenseits: [] }), "hinweis-unbestaetigt");
      await abgewiesen(r, () => migrieren(r, { bestaetigt: true, monate, jenseits: ["2100-09"] }), "trockenlauf-geaendert");
      for (const jenseits of ["2100-06", [5], ["2100-13"]])
        await abgewiesen(r, () => migrieren(r, { bestaetigt: true, monate, jenseits }), "anfrage-ungueltig", 400);
    }
  });
  it("mit Planfreigabe (3.2): die freigegebenen Monate, nichts wird unsichtbar, kein Erweitern", async () => {
    const r = await raum(betrieb({ freigaben: { "2099-04": { stand: 3, zeit: "x", durch: "Vl1 Nl1" }, "2099-05": { stand: 1, zeit: "y", durch: null } } }));
    const t = await migrieren(r);
    expect(t.daten).toMatchObject({ art: "planfreigabe", sperre: null, unsichtbar: [], horizont: null });
    expect(t.daten.monate.map((x) => x.ym)).toEqual(["2099-04", "2099-05"]);
    await abgewiesen(r, () => migrieren(r, { bis: "2099-09" }), "anfrage-ungueltig", 400);
  });
  it("fremder Betrieb an der Aktion: betrieb-unbekannt, nichts gelesen ausgegeben, nichts geschrieben", async () => {
    const r = await raum(betrieb());
    for (const rumpf of [{}, { bestaetigt: true, monate: ["2099-05", "2099-06", "2099-07", "2099-08"] }])
      await abgewiesen(r, () => migrieren(r, rumpf, S(r, "leitung", "l1", { mandantId: "m-fremd" })), "betrieb-unbekannt", 404);
    await abgewiesen(r, () => zurueck(r, undefined, S(r, "leitung", "l1", { mandantId: "m-fremd" })), "betrieb-unbekannt", 404);
  });
  it("ohne Aktivierung lesbar, aber gesperrt (nicht-aktiv)", async () => {
    const r = await raum(betrieb({ einstellungen: {} }));
    const t = await migrieren(r);
    expect([t.status, t.daten.sperre]).toEqual([200, "nicht-aktiv"]);
    await abgewiesen(r, () => migrieren(r, { bestaetigt: true, monate: t.daten.monate.map((x) => x.ym) }), "nicht-aktiv");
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
    const vorher = await abbild(r);
    const t = await migrieren(r);
    const monate = t.daten.monate.map((x) => x.ym);
    for (const rumpf of [{}, { monate }, { monate, bestaetigt: "ja" }, { monate, bestaetigt: 1 }]) {
      const e = await migrieren(r, rumpf);
      expect(e.daten.migriert, JSON.stringify(rumpf)).not.toBe(true);
      expect(e.ausgang, JSON.stringify(rumpf)).not.toBe("entwurfsmodell-migriert");
    }
    expect(await abbild(r)).toEqual(vorher);
    const m = await lesen(r);
    expect(m.veroeffentlichung).toBeUndefined();
    expect(m.einstellungen.entwurfsmodell.migration).toBeUndefined();
  });
  it("die Bestätigung ist an den gesehenen Trockenlauf gebunden", async () => {
    const r = await raum(betrieb());
    for (const monate of [undefined, [], ["2099-05", "2099-06"], ["2099-05", "2099-06", "2099-07", "2099-08", "2099-09"]])
      await abgewiesen(r, () => migrieren(r, { bestaetigt: true, monate }), monate === undefined ? "anfrage-ungueltig" : "trockenlauf-geaendert",
        monate === undefined ? 400 : 409);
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
    const t2 = await migrieren(r);
    expect(t2.daten.sperre).toBe("schon-migriert");
    await abgewiesen(r, () => migrieren(r, { bestaetigt: true, monate: t2.daten.monate.map((x) => x.ym) }), "schon-migriert");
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
      await abgewiesen(r, () => migrieren(r, { bestaetigt: true, monate: ["2099-05", "2099-06", "2099-07", "2099-08"] }), "keine-berechtigung", 403);
      await abgewiesen(r, () => migrieren(r), "keine-berechtigung", 403);
      await abgewiesen(r, () => zurueck(r), "keine-berechtigung", 403);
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
    await abgewiesen(r, () => zurueck(r), "nicht-migriert");
    expect((await bestaetigen(r)).status).toBe(200);
  });
  it("nach 14 Kalendertagen zu", async () => {
    const r = await raum(betrieb());
    await bestaetigen(r);
    const spaeter = new Date(JETZT.getTime() + (MIGRATION_RUECKWEG_TAGE + 1) * 86400000);
    await abgewiesen(r, () => zurueck(r, undefined, undefined, spaeter), "rueckweg-zu");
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
    await abgewiesen(r, () => zurueck(r), "rueckweg-zu");
    expect(Object.keys((await lesen(r)).veroeffentlichung)).toHaveLength(4);
  });
  /* Nachgeschärft (Koordinator, Mutation „Rückweg nach Version 2“): Fälle, in denen NUR die Prüfung auf eine Version nach
     der Migration den Rückweg sperrt — keine angelegte Freigabe geändert, kein Entwurf, Pflicht unverändert. */
  /** Version nach der Migration in Monat `ym` schreiben, wie eine Veröffentlichung: Version, Verlauf, gespiegelte Freigabe. */
  async function veroeffentlichen(r, ym, version) {
    const mit = await B.bestandLesenStreng(laden(), r);
    const m = mit.bestand.mandanten[0];
    const basis = Object.values(m.veroeffentlichung)[0];
    const alt = m.veroeffentlichung[ym];
    const eintrag = { version, art: "veroeffentlichung", am: "2099-05-11T09:00:00.000Z", von: "l1", inhalt: basis.inhalt, geaendert: 1, empfaenger: 1 };
    const v = { ...basis, version, art: "veroeffentlichung", am: eintrag.am, verlauf: [...(alt ? alt.verlauf : []), eintrag] };
    const neu = { ...mit.bestand, mandanten: [{ ...m, veroeffentlichung: { ...m.veroeffentlichung, [ym]: v },
      freigaben: { ...m.freigaben, [ym]: { stand: version, zeit: eintrag.am, durch: null } } }] };
    expect((await B.bestandSchreiben(laden(), r, neu, { erwarteterStand: mit.stand, durch: "Pruefung" })).ok).toBe(true);
  }
  it("Monat B neu veröffentlicht, Monat A unverändert: genau rueckweg-zu, Raum byte-gleich, keine Teilrücknahme von A", async () => {
    const r = await raum(betrieb());
    await bestaetigen(r);
    await veroeffentlichen(r, "2099-09", 1);                       // B: erster Monat nach dem Horizont, neu veröffentlicht
    const a = (await lesen(r)).veroeffentlichung["2099-05"];      // A: migriert, unverändert
    await abgewiesen(r, () => zurueck(r), "rueckweg-zu");
    expect((await lesen(r)).veroeffentlichung["2099-05"]).toEqual(a);
  });
  it("mit Planfreigabe (3.2): Version nach der migrierten (Stand 3 → 4) sperrt mit genau rueckweg-zu, Raum byte-gleich", async () => {
    const freigaben = { "2099-04": { stand: 3, zeit: "x", durch: "Vl1 Nl1" }, "2099-05": { stand: 1, zeit: "y", durch: null } };
    const r = await raum(betrieb({ freigaben, einstellungen: { entwurfsmodell: AKTIV, planFreigabePflicht: true } }));
    await bestaetigen(r);
    await veroeffentlichen(r, "2099-04", 4);
    const a = (await lesen(r)).veroeffentlichung["2099-05"];
    await abgewiesen(r, () => zurueck(r), "rueckweg-zu");
    expect((await lesen(r)).veroeffentlichung["2099-05"]).toEqual(a);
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
      await abgewiesen(r, () => zurueck(r), name === "veroeffentlicht" ? "rueckweg-zu" : "aenderung-entgegen");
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
    await abgewiesen(r, () => zurueck(r), "nicht-migriert");
    await bestaetigen(r);
    for (const rumpf of [{}, { bestaetigt: "ja" }, { bestaetigt: true, extra: 1 }]) await abgewiesen(r, () => zurueck(r, rumpf), "anfrage-ungueltig", 400);
  });
});

/* Betreiberentscheidung 04.12.2026 Nr. 5: (a) Hinweis statt Sperre jenseits des 13-Monats-Fensters; außerhalb des
   geprüften Bereichs weiter sichere Prüfungen vor wirksamen Änderungen; keine unbeabsichtigte Veröffentlichung, keine
   rückwirkende Änderung geschützter Pläne, kein unkontrollierter Rückweg. (b) „Version > 1“ = eine weitere Version nach der
   Migration. (c) Nachweis → Aktivierung → Migration. */
describe("Nr. 5: Hinweis jenseits des Fensters, Grenzen der Migration", () => {
  const ohneEnde = () => betrieb({ abweichungen: { "a1|2099-03-02": "F" }, zyklus: { tage: ["F", "-"] }, anker: "2099-01-05",
    veroeffentlichung: { "2099-03": { version: 1, art: "veroeffentlichung", am: "2099-03-01T08:00:00.000Z", von: "l1", rolle: "leitung",
      inhalt: `sha256:${"d".repeat(64)}`, verlauf: [{ version: 1, art: "veroeffentlichung", am: "2099-03-01T08:00:00.000Z", von: "l1",
        inhalt: `sha256:${"d".repeat(64)}`, geaendert: 1 }] } },
    freigaben: {} });
  async function mitHinweis(r, extra = {}) {
    const t = await migrieren(r);
    expect(t.status, JSON.stringify(t.daten)).toBe(200);
    return migrieren(r, { ...extra, bestaetigt: true, monate: t.daten.monate.map((x) => x.ym), jenseits: t.daten.hinweis ? t.daten.hinweis.monate : [] });
  }
  it("ohne Hinweis: hinweis null, eine Quittung ohne Anlass ist eine Abweichung vom Trockenlauf", async () => {
    const r = await raum(betrieb());
    const t = await migrieren(r);
    expect(t.daten.hinweis).toBeNull();
    const monate = t.daten.monate.map((x) => x.ym);
    await abgewiesen(r, () => migrieren(r, { bestaetigt: true, monate, jenseits: ["2100-06"] }), "trockenlauf-geaendert");
    expect((await migrieren(r, { bestaetigt: true, monate, jenseits: [] })).status).toBe(200);
  });
  it("quittiert: nur der geprüfte Bereich wird versioniert; jenseits keine Version, keine Freigabe, keine Mitteilung; Vergangenes unberührt", async () => {
    const r = await raum(ohneEnde());
    const vor = await lesen(r);
    const e = await mitHinweis(r);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect(e.daten).toMatchObject({ migriert: true, jenseits: { ab: "2100-06", monate: ["2100-06"] } });
    expect(e.spur).toMatch(/Hinweis jenseits 1/);
    const m = await lesen(r);
    /* Keine unbeabsichtigte Veröffentlichung: jenseits des Fensters weder Version noch Freigabe. */
    for (const ym of ["2100-06", "2100-07", "2101-01"]) {
      expect(m.veroeffentlichung[ym], ym).toBeUndefined();
      expect(m.freigaben[ym], ym).toBeUndefined();
      expect(istEntwurfstag(m, `${ym}-15`, HEUTE), ym).toBe(true);
    }
    expect(Object.keys(m.veroeffentlichung).filter((ym) => ym > "2100-05")).toEqual([]);
    /* Keine rückwirkende Änderung: der veröffentlichte Vormonat byte-gleich, Plan und Mitteilungen unverändert. */
    expect(m.veroeffentlichung["2099-03"]).toEqual(vor.veroeffentlichung["2099-03"]);
    expect(m.abweichungen).toEqual(vor.abweichungen);
    expect(m.nachrichten).toEqual(vor.nachrichten);
    /* Vermerk und Verlauf halten den quittierten Hinweis. */
    expect(m.einstellungen.entwurfsmodell.migration.jenseits).toEqual({ ab: "2100-06", monate: ["2100-06"] });
    expect(m.einstellungen.entwurfsmodell.verlauf.at(-1)).toMatchObject({ aktion: "migriert", jenseits: 1 });
  });
  it("kontrollierter Rückweg: binnen 14 Tagen genau zurück; eine spätere Veröffentlichung jenseits des Fensters schließt ihn", async () => {
    const r1 = await raum(ohneEnde());
    const vor = await lesen(r1);
    expect((await mitHinweis(r1)).status).toBe(200);
    expect((await zurueck(r1)).status).toBe(200);
    const m = await lesen(r1);
    expect(m.veroeffentlichung).toEqual(vor.veroeffentlichung);
    expect(m.freigaben).toEqual(vor.freigaben);
    expect(Object.prototype.hasOwnProperty.call(m.einstellungen, "planFreigabePflicht")).toBe(false);
    /* Jenseits des Fensters später veröffentlicht (Version nach der Migration, Nr. 5 b): rueckweg-zu, Raum byte-gleich. */
    const r2 = await raum(ohneEnde());
    expect((await mitHinweis(r2)).status).toBe(200);
    const mit = await B.bestandLesenStreng(laden(), r2);
    const m2 = mit.bestand.mandanten[0];
    const basis = m2.veroeffentlichung["2099-05"];
    const neu = { ...mit.bestand, mandanten: [{ ...m2, veroeffentlichung: { ...m2.veroeffentlichung, "2100-06": { ...basis, art: "veroeffentlichung",
      verlauf: [{ ...basis.verlauf[0], art: "veroeffentlichung" }] } }, freigaben: { ...m2.freigaben, "2100-06": { stand: 1, zeit: "z", durch: null } } }] };
    expect((await B.bestandSchreiben(laden(), r2, neu, { erwarteterStand: mit.stand, durch: "Pruefung" })).ok).toBe(true);
    await abgewiesen(r2, () => zurueck(r2), "rueckweg-zu");
  });
  it("der Hinweis hebt keine andere Sperre auf: ohne Aktivierung nicht-aktiv, zweimal schon-migriert (Nr. 5 c)", async () => {
    const r = await raum({ ...ohneEnde(), einstellungen: {} });
    const t = await migrieren(r);
    expect([t.daten.sperre, t.daten.hinweis?.code]).toEqual(["nicht-aktiv", "jenseits-fenster"]);
    await abgewiesen(r, () => mitHinweis(r), "nicht-aktiv");
    const r2 = await raum(ohneEnde());
    expect((await mitHinweis(r2)).status).toBe(200);
    await abgewiesen(r2, () => mitHinweis(r2), "schon-migriert");
  });
});

describe("dunkel: ohne Schalter antwortet keine Aktion, ohne zu lesen", () => {
  it("entwurfsmodell-aus für Trockenlauf, Bestätigung und Rückweg", async () => {
    const falle = new Proxy({}, { get: () => () => { throw new Error("gelesen"); } });
    /* Ohne Parameter gilt die Konstante (seit 17.12.2026 true); aus ist jeder Wert außer genau true. */
    for (const an of [false, null, "true", 1, 0]) {
      expect((await migrationAktion({ store: falle, sitzung: S("x"), rumpf: {}, jetzt: JETZT }, an)).daten.code).toBe("entwurfsmodell-aus");
      expect((await migrationAktion({ store: falle, sitzung: S("x"), rumpf: { bestaetigt: true, monate: [] }, jetzt: JETZT }, an)).daten.code).toBe("entwurfsmodell-aus");
      expect((await migrationRueckwegAktion({ store: falle, sitzung: S("x"), rumpf: { bestaetigt: true }, jetzt: JETZT }, an)).daten.code).toBe("entwurfsmodell-aus");
    }
  });
});
