/* ==========================================================================
   P18-6 — AUFBEWAHRUNG UND WIEDERHERSTELLUNG DES ENTWURFSMODELLS (WP-23 Option C)

   docs/acc45/P18-SCHNITT.md, Paket P18-6 (Pflicht vor dem Einschalten, Koordinator 2026-12-03):
   1. Aufbewahrung: veroeffentlichung[ym] (Verlauf mit `von`) und entwuerfe[ym] gehen mit der
      Plandatenfrist (Monat ganz aus der Frist), ebenso die Abbild-Blobs veroeffentlicht:<raum>:…
      im Datenschutzlauf; Abbilder eines Mandanten, den es im Raum nicht mehr gibt, ebenfalls.
      Ohne Felder: kein neuer Schlüssel, keine Zeile im Bericht.
   2. Wiederherstellung: Version, Entwürfe und Entwurfszellen kommen aus dem jetzigen Stand
      (die Version läuft nie zurück). Ändert das Zurückspielen den veröffentlichten Inhalt eines
      Monats mit künftigen Tagen, entsteht die Version `wiederherstellung` (ohne Empfänger, ohne
      Mitteilung; Vorlage 2.2, MITTEILUNG-E-2), freigaben[ym] gespiegelt.
   Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { execSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { raeumen, vorschau, stichtage } from "../server/lib/aufbewahrung.mjs";
import { aufgeloesterMonat, planInhaltHash, entwurfZellenHash, pruefeEntwurfsmodell, versionNachWiederherstellung } from "../server/lib/entwurfsmodell.mjs";
import { betriebWiederherstellen } from "../server/lib/sicherungen.mjs";

const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const zelle = (wert, basis) => ({ wert, basis, herkunft: "mensch", am: "2026-01-01T08:00:00Z", von: "p1" });
const version = (m, ym, n = 3, art = "veroeffentlichung") => {
  const inhalt = planInhaltHash(aufgeloesterMonat(m, ym));
  return { version: n, inhalt, am: "2026-01-01T08:00:00Z", von: "p1", rolle: "planer", art,
    verlauf: [{ version: n, art, am: "2026-01-01T08:00:00Z", von: "p1", inhalt, geaendert: 0 }] };
};
const grund = (extra = {}) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" }],
  zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2026-01-01",
  personen: [person("a1"), person("b1"), person("p1", "planer"), person("l1", "leitung")],
  abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [],
  einstellungen: { entwurfsmodell: { aktiv: true, am: "2026-01-01T08:00:00Z", von: "l1" } }, ...extra });

/* ---------------------------------------------------------------- Aufbewahrung im Betrieb */
describe("P18-6 Aufbewahrung im Betrieb", () => {
  const HEUTE = "2029-06-15";      // Plan-Stichtag 24 Monate vorher: 2027-06-15
  const ALT = "2026-03", JUNG = "2029-07";
  const betrieb = () => {
    const m = grund({ entwurfAbweichungen: { [`a1|${JUNG}-02`]: zelle("S", "F") } });
    m.veroeffentlichung = { [ALT]: version(m, ALT), [JUNG]: version(m, JUNG) };
    m.entwuerfe = { [ALT]: { status: "offen", basisVersion: 3, entwurf: entwurfZellenHash(m, ALT), geaendertAm: "2026-01-01T08:00:00Z", zurPruefung: null },
      [JUNG]: { status: "offen", basisVersion: 3, entwurf: entwurfZellenHash(m, JUNG), geaendertAm: "2029-06-01T08:00:00Z", zurPruefung: null } };
    return m;
  };

  it("Vorbedingung: der alte Monat liegt ganz vor dem Plan-Stichtag", () => {
    expect(`${ALT}-31` < stichtage(betrieb(), HEUTE).plan).toBe(true);
  });

  it("Pflicht-Mutation: Monate aus der Frist verlassen veroeffentlichung und entwuerfe; junge bleiben; Form bleibt gültig", () => {
    const { mandant } = raeumen(betrieb(), HEUTE);
    expect(Object.keys(mandant.veroeffentlichung)).toEqual([JUNG]);
    expect(Object.keys(mandant.entwuerfe)).toEqual([JUNG]);
    expect(pruefeEntwurfsmodell(mandant)).toBeNull();
  });

  it("die Vorschau zählt sie", () => {
    const v = vorschau(betrieb(), HEUTE);
    expect(v.plandaten.veroeffentlichung).toBe(1);
    expect(v.plandaten.entwuerfe).toBe(1);
  });

  it("unlesbarer Monatsschlüssel bleibt liegen (nie still löschen)", () => {
    const m = betrieb(); m.veroeffentlichung.kaputt = { x: 1 };
    expect(Object.keys(raeumen(m, HEUTE).mandant.veroeffentlichung).sort()).toEqual([JUNG, "kaputt"]);
  });

  it("ohne Felder: kein neuer Schlüssel im Betrieb, keine Zeile im Bericht", () => {
    const m = grund();
    const { mandant } = raeumen(m, HEUTE);
    expect("veroeffentlichung" in mandant || "entwuerfe" in mandant).toBe(false);
    const v = vorschau(m, HEUTE);
    expect("veroeffentlichung" in v.plandaten || "entwuerfe" in v.plandaten).toBe(false);
  });
});

/* ---------------------------------------------------------------- Abbilder im Datenschutzlauf */
describe("P18-6 Abbilder im Datenschutzlauf", () => {
  let wurzel, laden, B, D;
  const JETZT = new Date("2029-06-15T10:00:00Z");
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-6-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    B = await import("../server/lib/bestand.mjs");
    D = await import("../server/lib/datenschutzlauf.mjs");
  }, 60000);
  afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

  const anlegen = async (raum) => {
    await B.bestandSchreiben(laden(), raum, { version: 9, mandanten: [grund()] }, { durch: "Pruefung" });
    const h = "a".repeat(64);
    const schl = [`veroeffentlicht:${raum}:m1:2026-03:${h}`, `veroeffentlicht:${raum}:m1:2029-07:${h}`,
      `veroeffentlicht:${raum}:weg:2029-07:${h}`, `veroeffentlicht:${raum}:m1:kaputt:${h}`];
    for (const k of schl) await laden().setJSON(k, { plan: { "a1|2026-03-01": "F" } });
    return schl;
  };
  const vorhanden = async (raum) => (await laden().list({ prefix: `veroeffentlicht:${raum}:` })).blobs.map((b) => b.key).sort();

  it("Vorschau: zählt abgelaufene und verwaiste Abbilder, löscht nichts", async () => {
    const schl = await anlegen("p18-6-vorschau");
    const v = await D.datenschutzLauf(laden(), { jetzt: JETZT, spur: false, modus: "vorschau" });
    expect(v.abbilderFaellig).toBe(2);
    expect(v.abbilderGeloescht).toBe(0);
    expect(await vorhanden("p18-6-vorschau")).toEqual([...schl].sort());
  });

  it("Pflicht-Mutation: an — abgelaufene und verwaiste Abbilder weg, junge und unlesbare bleiben", async () => {
    const schl = await anlegen("p18-6-an");
    const v = await D.datenschutzLauf(laden(), { jetzt: JETZT, spur: false, modus: "an" });
    expect(v.fehler).toEqual([]);
    expect(v.abbilderGeloescht).toBeGreaterThanOrEqual(2);
    expect(await vorhanden("p18-6-an")).toEqual([schl[1], schl[3]].sort());
  });

  it("Review W10 L-1: Abbilder dürfen lückenhaft sein — nur Anlegen und Räumen kennen den Präfix, kein Leser verlässt sich darauf", () => {
    const wo = execSync("git grep -l -F '`veroeffentlicht:${' -- server src", { cwd: path.join(import.meta.dirname, ".."), encoding: "utf8" })
      .trim().split("\n").sort();
    /* demo-klinik.mjs führt den Präfix nur in RAUM_PRAEFIXE zum Aufräumen der Demo-Klinik (kein Leser). */
    expect(wo).toEqual(["server/lib/datenschutzlauf.mjs", "server/lib/demo-klinik.mjs", "server/lib/plan-veroeffentlichen.mjs", "server/lib/raumloeschung.mjs"]);
  });

  it("Review W10 I-1: ein Fehler beim Räumen der Abbilder steht im Vermerk, der übrige Lauf geht weiter", async () => {
    await anlegen("p18-6-fehler");
    const echt = laden();
    const store = new Proxy(echt, { get(z, k) {
      if (k === "list") return (o) => (o && String(o.prefix).startsWith("veroeffentlicht:p18-6-fehler:")
        ? Promise.reject(new Error("Abbildliste nicht lesbar")) : z.list(o));
      const w = z[k];
      return typeof w === "function" ? w.bind(z) : w;
    } });
    const v = await D.datenschutzLauf(store, { jetzt: JETZT, spur: false, modus: "an" });
    expect(v.fehler).toContainEqual({ raum: "p18-6-fehler", grund: "abbilder: Abbildliste nicht lesbar" });
    expect(v.raeume).toBeGreaterThanOrEqual(1);
  });
});

/* ---------------------------------------------------------------- Wiederherstellung */
describe("P18-6 Wiederherstellung", () => {
  const YM = "2099-05";
  const LT = { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" };
  const HEUTE = new Date("2099-05-10T10:00:00Z");
  const jetzt = (extra = {}) => {
    const m = grund({ anker: "2099-05-01", abweichungen: { "a1|2099-05-20": "S" },
      entwurfAbweichungen: { "b1|2099-05-21": zelle("-", "F") }, freigaben: { [YM]: { stand: 5, zeit: "2099-05-01T08:00:00.000Z", durch: null } }, ...extra });
    m.veroeffentlichung = { [YM]: version(m, YM, 5) };
    m.entwuerfe = { [YM]: { status: "offen", basisVersion: 5, entwurf: entwurfZellenHash(m, YM), geaendertAm: "2099-05-02T08:00:00Z", zurPruefung: null } };
    return m;
  };
  const damals = (abweichungen) => {
    const m = grund({ anker: "2099-05-01", abweichungen, entwurfAbweichungen: { "a1|2099-05-25": zelle("S", "F") },
      freigaben: { [YM]: { stand: 2, zeit: "2099-04-01T08:00:00.000Z", durch: "PL" } } });
    m.veroeffentlichung = { [YM]: version(m, YM, 2) };
    m.entwuerfe = {};
    return m;
  };
  const spielen = (j, d, sitz = LT) => {
    const w = betriebWiederherstellen({ version: 9, stand: 1, session: null, mandanten: [j] },
      { centric: "sicherung", fassung: 2, umfang: "betrieb", mandantId: "m1", mandant: d }, sitz,
      { marke: "2099-05-10-08-00-00", heute: HEUTE, datenschutz: "aus" });
    expect(w.verweigert, w.verweigert).toBeFalsy();
    return w.bestand.mandanten[0];
  };

  it("Pflicht-Mutation: Version läuft nie zurück; geänderter Inhalt → Version 6 „wiederherstellung“ ohne Empfänger, Freigabe gespiegelt", () => {
    const j = jetzt();
    const m = spielen(j, damals({ "a1|2099-05-20": "F", "b1|2099-05-22": "S" }));
    const v = m.veroeffentlichung[YM];
    expect(v.version).toBe(6);
    expect(v).toMatchObject({ art: "wiederherstellung", von: "l1", rolle: "leitung", am: HEUTE.toISOString(),
      inhalt: planInhaltHash(aufgeloesterMonat(m, YM)) });
    expect(v.verlauf.map((z) => [z.version, z.art])).toEqual([[5, "veroeffentlichung"], [6, "wiederherstellung"]]);
    /* P18-6 b (M-13): Befunde nur, wenn die Route sie aus ihrer Prüfung hereinreicht (Test p18-6b). */
    expect(v.verlauf[1]).toEqual({ version: 6, art: "wiederherstellung", am: HEUTE.toISOString(), von: "l1", inhalt: v.inhalt, geaendert: 2 });
    expect(m.freigaben[YM]).toEqual({ stand: 6, zeit: HEUTE.toISOString(), durch: null });
    expect(pruefeEntwurfsmodell(m)).toBeNull();
  });

  it("Pflicht-Mutation (zweite Schicht): versionNachWiederherstellung selbst nimmt Version, Entwürfe und Zellen aus dem jetzigen Stand", () => {
    /* sicherungen.mjs nimmt die Felder schon über VOLL_BETRIEB aus dem jetzigen Stand (P18-2); die Regel hält auch allein. */
    const j = jetzt();
    const d = damals({ "a1|2099-05-20": "S" });
    const m = versionNachWiederherstellung(j, d, { am: HEUTE.toISOString(), heute: "2099-05-10", sitzung: LT });
    expect(m.veroeffentlichung[YM].version).toBe(5);
    expect(m.entwurfAbweichungen).toEqual(j.entwurfAbweichungen);
    expect(m.entwuerfe).toEqual(j.entwuerfe);
  });

  it("Pflicht-Mutation: Entwürfe und Entwurfszellen kommen nie aus der Sicherung", () => {
    const j = jetzt();
    const m = spielen(j, damals({ "a1|2099-05-20": "F" }));
    expect(m.entwurfAbweichungen).toEqual(j.entwurfAbweichungen);
    expect(m.entwuerfe).toEqual(j.entwuerfe);
  });

  it("unveränderter Inhalt: keine neue Version, alles wie heute", () => {
    const j = jetzt();
    const m = spielen(j, damals({ "a1|2099-05-20": "S" }));
    expect(m.veroeffentlichung).toEqual(j.veroeffentlichung);
    expect(m.freigaben[YM]).toEqual(j.freigaben[YM]);
  });

  it("Review W10 M-1: Datenschutz „an“ — die Frist räumt auch die aus dem jetzigen Stand übernommenen Felder (kein Wiedereinsetzen)", () => {
    const ALT = "2097-03";   // ganz vor dem Plan-Stichtag (mindestens 24 Monate vor 2099-05-10)
    const j = jetzt({ entwurfAbweichungen: { "b1|2099-05-21": zelle("-", "F"), [`a1|${ALT}-02`]: zelle("S", "F") } });
    j.veroeffentlichung = { ...j.veroeffentlichung, [ALT]: version(j, ALT, 3) };
    j.entwuerfe = { ...j.entwuerfe, [ALT]: { status: "offen", basisVersion: 3, entwurf: entwurfZellenHash(j, ALT), geaendertAm: "2097-03-01T08:00:00Z", zurPruefung: null } };
    j.entwuerfe[YM] = { ...j.entwuerfe[YM], entwurf: entwurfZellenHash(j, YM) };
    const w = betriebWiederherstellen({ version: 9, stand: 1, session: null, mandanten: [j] },
      { centric: "sicherung", fassung: 2, umfang: "betrieb", mandantId: "m1", mandant: damals({ "a1|2099-05-20": "S" }) }, LT,
      { marke: "2099-05-10-08-00-00", heute: HEUTE, datenschutz: "an" });
    expect(w.verweigert, w.verweigert).toBeFalsy();
    const m = w.bestand.mandanten[0];
    expect(Object.keys(m.veroeffentlichung)).toEqual([YM]);
    expect(Object.keys(m.entwuerfe)).toEqual([YM]);
    expect(Object.keys(m.entwurfAbweichungen)).toEqual(["b1|2099-05-21"]);
    expect(m.veroeffentlichung[YM].version).toBe(5);      // junge Felder bleiben aus dem jetzigen Stand
    expect(w.fristen.geloescht).toBe(true);
    expect(pruefeEntwurfsmodell(m)).toBeNull();
  });

  it("ohne Veröffentlichung (Schalter aus, kein Feld): kein neues Feld", () => {
    const j = grund({ anker: "2099-05-01", abweichungen: { "a1|2099-05-20": "S" } });
    const m = spielen(j, grund({ anker: "2099-05-01", abweichungen: { "a1|2099-05-20": "F" } }));
    expect("veroeffentlichung" in m || "entwuerfe" in m || "entwurfAbweichungen" in m).toBe(false);
  });
});
