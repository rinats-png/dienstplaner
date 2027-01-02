/* W9-Lohn 1 (Betreiberentscheidung 03.12., §5 und §8; Abgleich A-5 „Lohnunterlagen getrennt aufbewahren“):
   Lohnunterlagen sind eine eigene Aufbewahrungsklasse. Bis ihre Frist rechtlich bestätigt ist, löscht kein Lauf
   Lohnzeilen, exportierte Revisionen, Korrekturfassungen oder das eingefrorene Ist eines exportierten Monats
   (fail-safe). Die Frist ist je Betrieb einstellbar, ohne erfundenen Gesetzeswert als Vorgabe, und trägt den
   Status „Rechtsprüfung offen“. Alle Daten erfunden. */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import * as AUF from "../server/lib/aufbewahrung.mjs";
import { regelGeprueft } from "../server/lib/regelstatus.mjs";

const HEUTE = "2026-12-03";                 // Plandatenstichtag: 2024-12-03
const LOHNMONAT = "2022-03";                // exportiert, mit Korrekturfassung
const KORREKTURMONAT = "2022-05";           // Korrektur läuft (Revision abgelegt, noch nicht wieder exportiert)
const OHNE_EXPORT = "2022-04";              // abgeschlossen, nie exportiert: keine Lohnunterlage

/** Erfundene Bestandsform: Freeze je Tag/Monat, Abschluss mit Lohnexport, Revision und Verlauf. */
const betrieb = (aufbewahrung = {}) => ({
  id: "m1", aufbewahrung, personen: [{ id: "a1", nachname: "Erfunden", personalnummer: "P1" }],
  istEingefroren: {
    "a1|2022-03-07": { d: 0, std: 8 }, "a1|2022-03": { s: 1, i: 1, nm: ["P1", "Erfunden", "E"] }, "*|2022-03": { v: 2 },
    "a1|2022-04-07": { d: 0, std: 7 }, "a1|2022-04": { s: 1, i: 1 }, "*|2022-04": { v: 2 },
    "a1|2022-05-09": { d: 0, std: 6 },
    "a1|2026-10-07": { d: 0, std: 8 },
  },
  monatsabschluss: {
    [LOHNMONAT]: { abgeschlossen: true, revision: 2, abdruck: "ab2",
      lohnexport: { am: "2022-04-05T08:00:00.000Z", wer: { personId: "l1" }, abdruck: "ab2", revision: 2, zeilen: "z2", n: 1, korrekturZu: 1 },
      revisionen: [{ revision: 1, abdruck: "ab1", zeilen: [["P1", "1000", 160]], bez: { 1000: "Grundlohn" }, zeilenN: 1 }],
      korrektur: { offen: false, id: "k1", anlass: "fehler", vonRevision: 1 },
      verlauf: [{ id: "e1", art: "lohnexport", am: "2022-04-01T08:00:00.000Z" }, { id: "e2", art: "korrektur-beginn" }] },
    [OHNE_EXPORT]: { abgeschlossen: true, abdruck: "ab4", verlauf: [{ id: "e4", art: "abschluss" }] },
    [KORREKTURMONAT]: { abgeschlossen: false, revision: 2,
      revisionen: [{ revision: 1, abdruck: "ab5", zeilen: [["P1", "1000", 150]], zeilenN: 1 }],
      korrektur: { offen: true, id: "k5", anlass: "fehler", vonRevision: 1 } },
  },
});

/** Eine geprüfte Regel nur für den Test — die Anwendung selbst kennt keine (Rechtsprüfung offen). */
const GEPRUEFT = { ...AUF.LOHNUNTERLAGEN_AUFBEWAHRUNG, pruefstatus: "geprueft", quelle: "Testquelle (erfunden)",
  fundstelle: "Testfundstelle (erfunden)", fassung: "Test", gueltigAb: "2026-01-01", geprueftAm: "2026-11-01T00:00:00.000Z" };

const lohnFreeze = (m) => Object.keys(m.istEingefroren).filter((k) => k.includes("|2022-03") || k.includes("|2022-05")).sort();

describe("Lohnunterlagen: eigene Aufbewahrungsklasse, fail-safe bis zur Rechtsprüfung", () => {
  it("Regel und Vorgabe: Status „Rechtsprüfung offen“, nicht geprüft, keine erfundene Frist", () => {
    expect(AUF.LOHNUNTERLAGEN_RECHTSSTATUS).toBe("Rechtsprüfung offen");
    expect(AUF.LOHNUNTERLAGEN_AUFBEWAHRUNG.stand).toMatch(/Rechtsprüfung offen/);
    expect(regelGeprueft(AUF.LOHNUNTERLAGEN_AUFBEWAHRUNG, { heute: HEUTE })).toBe(false);
    expect(AUF.LOHNUNTERLAGEN_AUFBEWAHRUNG.monate).toBeUndefined();
    expect(AUF.VORGABE.lohnunterlagenMonate).toBeUndefined();
    expect(AUF.fristen(betrieb()).lohnunterlagenMonate).toBeUndefined();
    expect(AUF.fristen(betrieb({ lohnunterlagenMonate: 120 })).lohnunterlagenMonate).toBe(120);
  });

  it("Frist je Betrieb: ganze Monate in den Grenzen, leer heißt „nicht festgelegt“", () => {
    expect(AUF.aufbewahrungFehler({ lohnunterlagenMonate: 120 })).toBeNull();
    expect(AUF.aufbewahrungFehler({ lohnunterlagenMonate: null })).toBeNull();
    expect(AUF.aufbewahrungFehler({ lohnunterlagenMonate: 1.5 })).toMatch(/lohnunterlagenMonate/);
    expect(AUF.aufbewahrungFehler({ lohnunterlagenMonate: 601 })).toMatch(/lohnunterlagenMonate/);
    /* W14 L-2: nur Zahl oder Ziffernfolge — true, [24], „1e1“ sind keine Frist (weder beim Lesen noch beim Speichern). */
    for (const w of [true, [24], "1e1", " 24", {}]) {
      expect(AUF.fristen(betrieb({ lohnunterlagenMonate: w })).lohnunterlagenMonate, JSON.stringify(w)).toBeUndefined();
      expect(AUF.fristen(betrieb({ plandatenMonate: w })).plandatenMonate, JSON.stringify(w)).toBe(AUF.VORGABE.plandatenMonate);
      expect(AUF.aufbewahrungFehler({ lohnunterlagenMonate: w }), JSON.stringify(w)).toMatch(/lohnunterlagenMonate/);
    }
    expect(AUF.fristen(betrieb({ lohnunterlagenMonate: "96" })).lohnunterlagenMonate).toBe(96);
    const m = betrieb({ plandatenMonate: 30 });
    const gesetzt = AUF.aufbewahrungSetzen(m, "lohnunterlagenMonate", 96);
    expect(gesetzt.aufbewahrung).toMatchObject({ plandatenMonate: 30, lohnunterlagenMonate: 96 });
    const leer = AUF.aufbewahrungSetzen(gesetzt, "lohnunterlagenMonate", null);
    expect("lohnunterlagenMonate" in leer.aufbewahrung).toBe(false);
    expect(leer.aufbewahrung.plandatenMonate).toBe(30);
    /* Die übrigen Fristen wie bisher: eine Eingabe wird auf die Grenzen gebracht. */
    expect(AUF.aufbewahrungSetzen(m, "gruendeMonate", 0).aufbewahrung.gruendeMonate).toBe(AUF.FRIST_GRENZEN.min);
  });

  it("Löschlauf ohne Rechtsprüfung: Lohnzeilen, Revisionen, Korrekturfassungen und Freeze exportierter Monate bleiben", () => {
    for (const aufbewahrung of [{}, { lohnunterlagenMonate: 1 }, { lohnunterlagenMonate: 600 }]) {
      const m = betrieb(aufbewahrung);
      const { mandant, bericht } = AUF.raeumen(m, HEUTE);
      expect(mandant.monatsabschluss[LOHNMONAT]).toEqual(m.monatsabschluss[LOHNMONAT]);
      expect(mandant.monatsabschluss[KORREKTURMONAT]).toEqual(m.monatsabschluss[KORREKTURMONAT]);
      expect(lohnFreeze(mandant)).toEqual(lohnFreeze(m));
      /* Nicht exportierter Monat: Zeitdaten wie bisher mit der Plandatenfrist. */
      expect(Object.keys(mandant.istEingefroren).filter((k) => k.includes("|2022-04"))).toEqual([]);
      expect(mandant.istEingefroren["a1|2026-10-07"]).toEqual(m.istEingefroren["a1|2026-10-07"]);
      /* Bericht: zurückgehalten, mit Hinweis — 4 Freeze-Schlüssel und 2 abgelegte Revisionen mit Zeilen. */
      expect(bericht.lohnunterlagenZurueckgehalten).toBe(6);
      expect(bericht.plandaten.istEingefroren).toBe(3);
      expect(bericht.pruefhinweis).toMatch(/Rechtsprüfung offen/);
      /* W14 I-1: der Hinweis nennt die Mindestfrist. */
      expect(bericht.pruefhinweis).toMatch(new RegExp(`mindestens ${AUF.PLANDATEN_MINDEST} Monate \\(Mindestfrist der Plandaten\\)`));
      expect(AUF.berichtstext(bericht)).toMatch(/Rechtsprüfung offen/);
    }
  });

  it("Vorschau rechnet wie der Lauf: dieselben Zahlen, nichts verändert", () => {
    const m = betrieb();
    const vor = JSON.stringify(m);
    const v = AUF.vorschau(m, HEUTE);
    expect(JSON.stringify(m)).toBe(vor);
    expect(v.lohnunterlagenZurueckgehalten).toBe(6);
    expect(v.lohnStichtag).toBeNull();
    expect(v.abgewiesen).toBe(0);
    expect(AUF.raeumen(m, HEUTE).bericht.gesamt).toBe(v.gesamt);
  });

  it("Auch eine geprüfte Regel löscht nichts, solange der Betrieb keine Frist festgelegt hat", () => {
    const m = betrieb();
    const { mandant, bericht } = AUF.raeumen(m, HEUTE, { regeln: { lohnunterlagen: GEPRUEFT } });
    expect(mandant.monatsabschluss[LOHNMONAT]).toEqual(m.monatsabschluss[LOHNMONAT]);
    expect(lohnFreeze(mandant)).toEqual(lohnFreeze(m));
    expect(bericht.lohnStichtag).toBeNull();
  });

  it("Erst mit geprüfter Regel und Frist des Betriebs: Lohnunterlagen jenseits dieser Frist gehen, der Exportnachweis bleibt", () => {
    const m = betrieb({ lohnunterlagenMonate: 36 });     // Stichtag 2023-12-03
    const { mandant, bericht } = AUF.raeumen(m, HEUTE, { regeln: { lohnunterlagen: GEPRUEFT } });
    expect(bericht.lohnStichtag).toBe("2023-12-03");
    expect(lohnFreeze(mandant)).toEqual([]);
    const e = mandant.monatsabschluss[LOHNMONAT];
    expect(e.revisionen[0]).toMatchObject({ revision: 1, abdruck: "ab1", zeilenGeloescht: true });
    expect(e.revisionen[0].zeilen).toBeUndefined();
    expect(e.lohnexport).toEqual(m.monatsabschluss[LOHNMONAT].lohnexport);
    expect(e.verlauf).toEqual(m.monatsabschluss[LOHNMONAT].verlauf);
    expect(e.korrektur).toEqual(m.monatsabschluss[LOHNMONAT].korrektur);
    expect(bericht.lohnunterlagenZurueckgehalten).toBe(0);
    /* Innerhalb der Frist des Betriebs: bleibt. Nie kürzer als die Untergrenze der Plandaten. */
    const lang = AUF.raeumen(betrieb({ lohnunterlagenMonate: 600 }), HEUTE, { regeln: { lohnunterlagen: GEPRUEFT } });
    expect(lang.mandant.monatsabschluss[LOHNMONAT]).toEqual(m.monatsabschluss[LOHNMONAT]);
    const kurz = AUF.vorschau(betrieb({ lohnunterlagenMonate: 1 }), HEUTE, { regeln: { lohnunterlagen: GEPRUEFT } });
    expect(kurz.lohnStichtag).toBe(AUF.minusMonate(HEUTE, AUF.PLANDATEN_MINDEST));
    /* W14 L-1: die eigene Frist allein (ohne die Plandatenfrist im Lauf) nie kürzer als die Untergrenze. */
    for (const monate of [1, 2, 12, 23, 24]) {
      const st = AUF.lohnStichtag(betrieb({ lohnunterlagenMonate: monate }), HEUTE, GEPRUEFT);
      expect(st, String(monate)).toBe(AUF.minusMonate(HEUTE, AUF.PLANDATEN_MINDEST));
      expect(st <= AUF.minusMonate(HEUTE, 24), String(monate)).toBe(true);
    }
    expect(AUF.lohnStichtag(betrieb({ lohnunterlagenMonate: 36 }), HEUTE, GEPRUEFT)).toBe(AUF.minusMonate(HEUTE, 36));
  });

  it("Server-Wege (Löschlauf, Datenschutzlauf, Sicherungen) rufen raeumen ohne Regel-Übersteuerung", () => {
    for (const d of ["server/lib/loeschlauf.mjs", "server/lib/datenschutzlauf.mjs", "server/lib/sicherungen.mjs"]) {
      const q = readFileSync(new URL(`../${d}`, import.meta.url), "utf8");
      expect(q, d).not.toMatch(/lohnunterlagen\s*:/);
    }
  });
});

describe("Datenschutz-Ansicht: Lohnunterlagen mit eigener Frist und „Rechtsprüfung offen“", () => {
  const text = (el) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const akt = new Proxy({}, { get: () => () => undefined });
  const sitz = (m) => ({ rolle: "kunde", mandant: m });
  const voll = (aufbewahrung) => ({ ...betrieb(aufbewahrung), einheiten: [], aenderungen: [], abwesenheiten: [] });

  it("zeigt die Klasse, den Status, „nicht festgelegt“ und die zurückgehaltene Zahl; die drei Fristkacheln bleiben", async () => {
    const { Datenschutz } = await import("../src/ansichten/datenschutz.jsx");
    const t = text(h(Datenschutz, { sitz: sitz(voll({})), akt }));
    expect(t).toContain("Lohnunterlagen");
    expect(t).toContain("Rechtsprüfung offen");
    expect(t).toContain("nicht festgelegt");
    expect(t).toMatch(/6 Einträge? .*zurückgehalten/);
    expect((t.match(/Frist ändern/g) || []).length).toBe(3);
    const mit = text(h(Datenschutz, { sitz: sitz(voll({ lohnunterlagenMonate: 120 })), akt }));
    expect(mit).toMatch(/120 Monate/);
    expect(mit).toContain("Rechtsprüfung offen");
  });
});

/* W14 M-1 (bestand schon vor W9-Lohn 1): Aufbewahrungsfristen schreibt nur org.edit — auf jedem Weg über zusammenfuehren. */
describe("Handler: die Planung ändert keine Aufbewahrungsfrist", { timeout: 120000 }, () => {
  const WIRT = "127.0.0.1:3000";
  let wurzel, daten, B, sitzungAnlegen, A, VERSION;
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w9-aufb-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    daten = (await import("../server/funktionen/daten.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    A = await import("../src/App.jsx");
    ({ VERSION } = await import("../src/migration.js"));
  }, 120000);
  afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

  const ROLLEN = { l1: "leitung", p1: "planer", a1: "mitarbeiter" };
  let nr = 0;
  const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
    nr += 1;
    const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.31.${Math.floor(nr / 250) % 250}.${nr % 250}`,
      authorization: `Bearer ${token}` };
    if (methode !== "GET") kopf["content-type"] = "application/json";
    const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: methode, headers: kopf,
      ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
    const roh = await a.text();
    let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
    return { status: a.status, roh, ...d };
  };
  const token = async (id, raum) => (await sitzungAnlegen({ bestand: raum, name: `V ${id}`, rolle: ROLLEN[id], person: id,
    betrieb: 0, mandantId: "m1", einheit: null }, 3600 * 1000)).token;
  const gespeichert = async (raum) => (await B.bestandLesen((await import("../server/lib/ablage.mjs")).getStore({ name: "centric", consistency: "strong" }), raum)).bestand.mandanten[0];
  const anlegen = async (raum) => {
    const m = A.leererMandant("Aufbewahrung (erfunden)", "pflege");
    const e1 = m.einheiten[0].id;
    m.id = "m1";
    m.personen = Object.keys(ROLLEN).map((id, i) => ({ ...A.zugangsPerson(ROLLEN[id], e1, i + 1), id, vorname: "V", nachname: id.toUpperCase(),
      rolle: ROLLEN[id], eintritt: "2020-01-01" }));
    m.aufbewahrung = { plandatenMonate: 30, stammdatenMonate: 6, gruendeMonate: 3 };
    const { getStore } = await import("../server/lib/ablage.mjs");
    await B.bestandSchreiben(getStore({ name: "centric", consistency: "strong" }), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
  };
  const aendern = async (t, aufbewahrung) => {
    const g = await anfrage("bestand", { methode: "GET", token: t });
    expect(g.status, g.roh).toBe(200);
    const b = JSON.parse(JSON.stringify(g.bestand));
    b.mandanten[0].aufbewahrung = aufbewahrung;
    return anfrage("bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: g.etag } });
  };

  it("Planung: lohnunterlagenMonate und plandatenMonate gesetzt, gelöscht — der gespeicherte Stand bleibt", async () => {
    const raum = "w9-aufb-planung";
    await anlegen(raum);
    const tP = await token("p1", raum);
    const vorher = (await gespeichert(raum)).aufbewahrung;
    for (const neu of [{ ...vorher, lohnunterlagenMonate: 12, plandatenMonate: 24 }, null, {}]) {
      const r = await aendern(tP, neu);
      expect(r.status, r.roh).toBe(200);
      expect((await gespeichert(raum)).aufbewahrung, JSON.stringify(neu)).toEqual(vorher);
    }
  });

  it("Leitung (org.edit): die Frist wird gespeichert", async () => {
    const raum = "w9-aufb-leitung";
    await anlegen(raum);
    const tL = await token("l1", raum);
    const vorher = (await gespeichert(raum)).aufbewahrung;
    const r = await aendern(tL, { ...vorher, lohnunterlagenMonate: 120 });
    expect(r.status, r.roh).toBe(200);
    expect((await gespeichert(raum)).aufbewahrung).toEqual({ ...vorher, lohnunterlagenMonate: 120 });
  });
});
