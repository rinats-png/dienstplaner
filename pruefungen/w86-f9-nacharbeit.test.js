/* ==========================================================================
   W86 F9-Nacharbeit (Opus-Befunde zu W81 F9, CENTRIC_BERICHTIGUNG_NACHTRAG, server/lib/modul-berichtigung.mjs):

     N1  Nachtrag mit Prüfwert des Originals: wirkt nur, solange der gespeicherte Wert noch dieses Original ist; sonst
         „überholt“ — sichtbar gekennzeichnet, ohne Wirkung (Sicht, Auskunft). Ohne Prüfwert (Altbestand): überholt.
     N2  Modul wieder eingeschaltet: unverändertes Zurückschreiben lässt das Original (Nachtrag wirkt weiter); eine echte
         Änderung überholt den Nachtrag; ein danach bewusst gleich eingetragener Wert wird NICHT still zurückgesetzt; ein
         bewusstes Zurücksetzen auf das Original überholt den Nachtrag (gekennzeichnet).
     N3  Fachprüfung = Anzeige: die Branchenbefunde rechnen mit dem berichtigten Wert, solange er wirkt.
     N4  Löschlauf (raeumen) und Datenschutzlauf räumen Nachträge entfernter Datensätze mit; Wiederherstellen ebenso.
     N5  Sicht: zu einem gelöschten Datensatz weder Wert noch Schlüssel.
     N6  Handler mit Konto-Sitzung (kontoFaktorFrisch): ohne frischen Code 403, mit Code 200; Replay 403.
   Wegwerfablage, synthetische Daten (Personen l1/a1 aus der Testhilfe, Posten po1…po3).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { branchenbestand, SITZUNGEN } from "./hilfen/branchenbetrieb.mjs";

const WIRT = "127.0.0.1:3000";
const JETZT = "2027-04-10T09:00:00Z";
const PFEFFER = "pfeffer-w86-nur-zum-pruefen-0123456789";
const SCHALTER = "CENTRIC_BERICHTIGUNG_NACHTRAG";
const EIN = "2026-10-01T08:00:00.000Z";
const AUS = { an: false, eingeschaltetAm: EIN, geaendertAm: EIN, geaendertVon: "l1" };
const AN = { an: true, eingeschaltetAm: EIN, geaendertAm: EIN, geaendertVon: "l1" };
const K1 = "a1|2027-04-07";
const OBJ = (soll = 1) => [
  { id: "ob1", name: "Werk", posten: [{ id: "po1", name: "Tor", soll: { F: soll } }, { id: "po2", name: "Halle", soll: { F: soll } }] },
  { id: "ob2", name: "Lager", posten: [{ id: "po3", name: "Rampe", soll: { F: soll } }] },
];
const kopie = (x) => JSON.parse(JSON.stringify(x));

let wurzel, zustand, laden, daten, B, MB, R, BB, AUF, SI, ZF, A, P, AC, BA, KF, VERSION, schutz, sitzungAnlegen;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w86-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w86-zustand-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER });
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  MB = await import("../server/lib/modul-berichtigung.mjs");
  R = await import("../server/lib/rechte.mjs");
  BB = await import("../server/lib/branchenbefunde.mjs");
  AUF = await import("../server/lib/aufbewahrung.mjs");
  SI = await import("../server/lib/sicherungen.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  A = await import("../server/lib/accounts.mjs");
  P = await import("../server/lib/passwoerter.mjs");
  AC = await import("../server/lib/accountsitzungen.mjs");
  BA = await import("../server/lib/betriebsauswahl.mjs");
  KF = await import("../server/lib/kontofaktor.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  ({ VERSION } = await import("../src/migration.js"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});
afterEach(() => { delete process.env[SCHALTER]; });
const an = () => { process.env[SCHALTER] = "true"; };

function bestand(schalter = AUS, soll = 1) {
  const g = branchenbestand({ pakete: ["sicherheit"], branchenmodule: { posten: { ...schalter } } });
  g.version = VERSION;
  const m = g.mandanten[0];
  m.objekte = OBJ(soll);
  m.postenPlan = { [K1]: "po1", "s1|2027-04-07": "po2" };
  return g;
}
const ANGABE = (extra = {}) => ({ modul: "posten", feld: "postenPlan", schluessel: K1, wert: "po3", grund: "art16", aktenzeichen: "DS-2027-7", ...extra });
const anwenden = (m, a = ANGABE()) => MB.berichtigungAnwenden(m, a, { id: "mb-1", jetzt: "2027-04-10T09:00:00.000Z", von: "l1" });
/** Nachtrag im ausgeschalteten Modul; danach das Modul mit `schalter` (AN = wieder eingeschaltet). */
function mitNachtrag(schalter = AUS, soll = 1) {
  const n = anwenden(bestand(AUS, soll).mandanten[0]).mandant.modulBerichtigungen;
  const g = bestand(schalter, soll);
  g.mandanten[0].modulBerichtigungen = n;
  return g;
}
const sicht = (g, r = "LT") => kopie(R.bestandFuerRolle(g, SITZUNGEN[r])).mandanten[0];
const speichern = (g, aendern) => {
  const s = kopie(R.bestandFuerAntwort(g, SITZUNGEN.LT));
  aendern(s.mandanten[0]);
  return R.zusammenfuehren(g, s, SITZUNGEN.LT);
};

/* ======================================================================== */
describe("N1 — Nachtrag mit Prüfwert: wirkt nur auf das Original, sonst überholt", () => {
  it("der Nachtrag trägt den Prüfwert des Originals (kein Wert), wirkt solange das Original steht", () => {
    const m = anwenden(bestand().mandanten[0]).mandant;
    const e = m.modulBerichtigungen[0];
    expect(e.originalPruef).toBe(MB.originalPruefwert("po1"));
    expect(e.originalPruef).toMatch(/^p1:[0-9a-f]{16}$/);   // nur Prüfwert (Hex), kein Wert
    expect(MB.originalPruefwert("po1")).not.toBe(MB.originalPruefwert("po2"));
    expect(MB.berichtigungenWirken(m).postenPlan[K1]).toBe("po3");
    expect(MB.berichtigungenSicht(m)[0]).not.toHaveProperty("ueberholt");
  });
  it("geänderter Datensatz: überholt — ohne Wirkung, in Sicht und Auskunft gekennzeichnet", () => {
    const m0 = anwenden(bestand().mandanten[0]).mandant;
    const m = { ...m0, postenPlan: { ...m0.postenPlan, [K1]: "po2" } };
    expect(MB.berichtigungenWirken(m).postenPlan[K1]).toBe("po2");
    const s = MB.berichtigungenSicht(m)[0];
    expect(s).toMatchObject({ ueberholt: true, original: "po2", wert: "po3" });
    expect(s.text).toContain("überholt");
    expect(MB.berichtigungenZurPerson(m, "a1")[0]).toMatchObject({ ueberholt: true, original: "po2", berichtigt: "po3" });
    expect(MB.berichtigungenSicht(m, { voll: false })[0]).toMatchObject({ ueberholt: true });
  });
  it("Altbestand ohne Prüfwert und als überholt vermerkt: ohne Wirkung (fail-closed)", () => {
    const m0 = anwenden(bestand().mandanten[0]).mandant;
    const { originalPruef: _p, ...ohne } = m0.modulBerichtigungen[0];
    expect(MB.berichtigungenWirken({ ...m0, modulBerichtigungen: [ohne] }).postenPlan[K1]).toBe("po1");
    const vermerkt = { ...m0.modulBerichtigungen[0], ueberholt: true };
    expect(MB.berichtigungenWirken({ ...m0, modulBerichtigungen: [vermerkt] }).postenPlan[K1]).toBe("po1");
  });
  it("Opus-Nachtrag: Altbestand ohne Prüfwert heißt nicht „geändert“, sondern nicht prüfbar", () => {
    const m0 = anwenden(bestand().mandanten[0]).mandant;
    const { originalPruef: _p, ...ohne } = m0.modulBerichtigungen[0];
    const m = { ...m0, modulBerichtigungen: [ohne] };
    for (const s of [MB.berichtigungenSicht(m)[0], MB.berichtigungenSicht(m, { voll: false })[0]]) {
      expect(s).toMatchObject({ unpruefbar: true });
      expect(s).not.toHaveProperty("ueberholt");
      expect(s.text).not.toContain("geändert");
      expect(s.text).toContain("wirkt nicht");
    }
    const z = MB.berichtigungenZurPerson(m, "a1")[0];
    expect(z).toMatchObject({ unpruefbar: true });
    expect(z.vermerk).not.toContain("geändert");
  });
  it("Opus-Nachtrag: einmal überholt bleibt überholt — auch wenn der Rohwert wieder das Original ist (Abgleich, rein)", () => {
    const m0 = anwenden(bestand().mandanten[0]).mandant;
    expect(MB.berichtigungenAbgleichen(m0)).toBe(m0);
    const geaendert = MB.berichtigungenAbgleichen({ ...m0, postenPlan: { ...m0.postenPlan, [K1]: "po2" } });
    expect(geaendert.modulBerichtigungen[0].ueberholt).toBe(true);
    const zurueck = { ...geaendert, postenPlan: { ...geaendert.postenPlan, [K1]: "po1" } };
    expect(MB.berichtigungenAbgleichen(zurueck)).toBe(zurueck);
    expect(MB.berichtigungenWirken(zurueck).postenPlan[K1]).toBe("po1");
    expect(MB.berichtigungenSicht(zurueck)[0]).toMatchObject({ ueberholt: true });
  });
});

/* ======================================================================== */
describe("N7 — Abgleich auf jedem Schreibweg (bestandSchreiben): Schalter aus, Ausnahmeweg, Import", () => {
  it("Rohwert über einen Weg ohne Schalter geändert und zurückgesetzt: der Nachtrag wirkt nie wieder", async () => {
    const raum = "w86-abgleich";
    const g = mitNachtrag(AN);
    await B.bestandSchreiben(laden(), raum, g, { durch: "Pruefung" });
    const g1 = kopie((await B.bestandLesen(laden(), raum)).bestand);
    expect(g1.mandanten[0].modulBerichtigungen[0]).not.toHaveProperty("ueberholt");
    g1.mandanten[0].postenPlan[K1] = "po2";                      // z. B. Import oder Schreiben ohne Schalter
    await B.bestandSchreiben(laden(), raum, g1, { durch: "Pruefung" });
    const g2 = kopie((await B.bestandLesen(laden(), raum)).bestand);
    expect(g2.mandanten[0].modulBerichtigungen[0].ueberholt).toBe(true);
    g2.mandanten[0].postenPlan[K1] = "po1";
    await B.bestandSchreiben(laden(), raum, g2, { durch: "Pruefung" });
    const g3 = (await B.bestandLesen(laden(), raum)).bestand;
    expect(g3.mandanten[0].modulBerichtigungen[0].ueberholt).toBe(true);
    an();
    expect(sicht(g3).postenPlan[K1]).toBe("po1");
  });
  it("Schalter aus, Modul an: gewöhnliche Änderung über den Speicherweg vermerkt den Nachtrag als überholt", async () => {
    const raum = "w86-abgleich-aus";
    await B.bestandSchreiben(laden(), raum, mitNachtrag(AN), { durch: "Pruefung" });
    const g = (await B.bestandLesen(laden(), raum)).bestand;
    const r = speichern(g, (m) => { m.postenPlan[K1] = "po2"; });
    expect(r.verweigert).toBeUndefined();
    await B.bestandSchreiben(laden(), raum, r, { durch: "Pruefung" });
    expect((await B.bestandLesen(laden(), raum)).bestand.mandanten[0].modulBerichtigungen[0].ueberholt).toBe(true);
  });
});

/* ======================================================================== */
describe("N2 — Modul wieder eingeschaltet: keine stille Wirkung, kein stilles Zurücksetzen", () => {
  it("unverändertes Zurückschreiben: Original bleibt byte-gleich, Nachtrag wirkt weiter (Anzeige = gespeicherte Berichtigung)", () => {
    an();
    const g = mitNachtrag(AN);
    expect(sicht(g).postenPlan[K1]).toBe("po3");
    const r = speichern(g, (m) => { m.name = "Testbetrieb neu"; });
    expect(r.verweigert).toBeUndefined();
    expect(r.mandanten[0].postenPlan[K1]).toBe("po1");
    expect(r.mandanten[0].modulBerichtigungen[0]).not.toHaveProperty("ueberholt");
  });
  it("echte Änderung überholt den Nachtrag; derselbe Wert wie die Berichtigung danach bewusst eingetragen bleibt stehen", () => {
    an();
    const g = mitNachtrag(AN);
    const r1 = speichern(g, (m) => { m.postenPlan[K1] = "po2"; });
    expect(r1.verweigert).toBeUndefined();
    expect(r1.mandanten[0].postenPlan[K1]).toBe("po2");
    expect(sicht(r1).postenPlan[K1]).toBe("po2");
    expect(sicht(r1).modulBerichtigungen[0]).toMatchObject({ ueberholt: true });
    const r2 = speichern(r1, (m) => { m.postenPlan[K1] = "po3"; });
    expect(r2.verweigert).toBeUndefined();
    expect(r2.mandanten[0].postenPlan[K1]).toBe("po3");                 // nicht still auf das Original zurück
    expect(sicht(r2).postenPlan[K1]).toBe("po3");
  });
  it("bewusst auf das Original zurückgesetzt: der Nachtrag ist überholt (gekennzeichnet), Anzeige = Original", () => {
    an();
    const g = mitNachtrag(AN);
    const r = speichern(g, (m) => { m.postenPlan[K1] = "po1"; });
    expect(r.verweigert).toBeUndefined();
    expect(r.mandanten[0].postenPlan[K1]).toBe("po1");
    expect(r.mandanten[0].modulBerichtigungen[0].ueberholt).toBe(true);
    expect(sicht(r).postenPlan[K1]).toBe("po1");
    expect(sicht(r).modulBerichtigungen[0]).toMatchObject({ ueberholt: true });
  });
  it("Modul aus: der Wert bleibt nur lesbar (403 bei Änderung), der Nachtrag wirkt, nichts wird überholt", () => {
    an();
    const g = mitNachtrag(AUS);
    expect(String(speichern(g, (m) => { m.postenPlan[K1] = "po2"; }).verweigert || "")).toContain("nur lesbar");
    const r0 = speichern(g, (m) => { m.postenPlan[K1] = "po1"; });   // das gespeicherte Original zurück: keine Änderung
    expect(r0.verweigert).toBeUndefined();
    expect(r0.mandanten[0].modulBerichtigungen[0]).not.toHaveProperty("ueberholt");
    const r = speichern(g, (m) => { m.name = "x"; });
    expect(r.mandanten[0].modulBerichtigungen[0]).not.toHaveProperty("ueberholt");
  });
});

/* ======================================================================== */
describe("N3 — Fachprüfung rechnet mit dem Wert, den die Anzeige zeigt", () => {
  /* W93: Der Schalter wird am Rand gelesen; die Fachprüfung bekommt die Nachträge als Wert (`nachtraege`). */
  const befunde = (m, nachtraege) => {
    const a1 = m.personen.find((p) => p.id === "a1");
    const da = m.dienstarten.find((d) => d.id === "F");
    return BB.branchenBefunde(m, da, "2027-04-07", { personenImDienst: () => [a1], nachtraege, person: a1, dienstAm: () => "F",
      qualGueltig: () => true, einheitAm: undefined, heute: "2027-04-07" }).map((b) => b.text).join(" | ");
  };
  it("wirkender Nachtrag: Befund zum berichtigten Posten (Rampe), nicht zum Original (Tor); überholt: wieder der gespeicherte", () => {
    an();
    const ohne = befunde(bestand(AN, 2).mandanten[0]);
    expect(ohne).toContain("Tor");
    const g = mitNachtrag(AN, 2);
    const mit = befunde(g.mandanten[0], MB.berichtigungenWirken);
    expect(mit).toContain("Rampe");
    expect(mit).not.toContain("Posten Tor");
    const m = g.mandanten[0];
    expect(befunde({ ...m, postenPlan: { ...m.postenPlan, [K1]: "po2" } }, MB.berichtigungenWirken)).toContain("Halle");
  });
  it("Opus-Nachtrag: ohne Schalter rechnet die Fachprüfung mit dem gespeicherten Wert (wie die Anzeige ohne Schalter)", () => {
    const g = mitNachtrag(AN, 2);
    const t = befunde(g.mandanten[0]);
    expect(t).toContain("Tor");
    expect(t).not.toContain("Rampe");
  });
});

/* ======================================================================== */
describe("N4/N5 — Löschlauf, Datenschutzlauf, Wiederherstellen; Sicht gelöschter Datensätze", () => {
  const REGEL = { pruefstatus: "geprueft", geprueftAm: "2026-11-01T00:00:00.000Z", geprueftVon: "fach", quelle: "Q", fundstelle: "F",
    fassung: "1", gueltigAb: "2026-01-01" };
  it("raeumen: Nachtrag zu einem fristfällig entfernten Datensatz entfällt, der übrige bleibt", async () => {
    const BM = await import("../server/lib/branchenmodule.mjs");
    const g = bestand();
    const m0 = g.mandanten[0];
    m0.postenPlan = { ...m0.postenPlan, "a1|2023-09-04": "po1" };
    const m1a = anwenden(m0).mandant;
    const e = m1a.modulBerichtigungen[0];
    const m1 = { ...m1a, modulBerichtigungen: [e, { ...e, id: "mb-2", schluessel: "a1|2023-09-04", wert: "po2" }] };
    expect(m1.modulBerichtigungen).toHaveLength(2);
    const r = AUF.raeumen(m1, "2027-04-10", { regeln: { moduldaten: { ...BM.MODULDATEN_AUFBEWAHRUNG, ...REGEL } } });
    expect(r.mandant.postenPlan).not.toHaveProperty("a1|2023-09-04");
    expect(r.mandant.modulBerichtigungen.map((b) => b.schluessel)).toEqual([K1]);
  });
  it("Datenschutzlauf (modus an): räumt Nachträge zu Datensätzen, die es nicht mehr gibt, mit", async () => {
    const D = await import("../server/lib/datenschutzlauf.mjs");
    const raum = "w86-lauf";
    const g = bestand();
    const m = anwenden(g.mandanten[0]).mandant;
    /* Ein verwaister Nachtrag (Datensatz fehlt) und alte Plandaten, die der Lauf nach der Frist entfernt. */
    m.modulBerichtigungen = [...m.modulBerichtigungen, { ...m.modulBerichtigungen[0], id: "mb-w", schluessel: "a1|2019-01-07" }];
    m.abweichungen = { ...(m.abweichungen || {}), "a1|2019-01-07": "F" };
    g.mandanten[0] = m;
    await B.bestandSchreiben(laden(), raum, g, { durch: "Pruefung" });
    const v = await D.datenschutzLauf(laden(), { jetzt: new Date(JETZT), spur: false, modus: "an" });
    expect(v.fehler, JSON.stringify(v.fehler)).toEqual([]);
    const nach = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect(nach.abweichungen).not.toHaveProperty("a1|2019-01-07");
    expect(nach.modulBerichtigungen.map((b) => b.id)).toEqual(["mb-1"]);
  });
  it("Wiederherstellen: jeder Nachtrag im Ergebnis gehört zu einem vorhandenen Datensatz", () => {
    const jetzt = mitNachtrag(AUS);
    const sich = bestand();
    delete sich.mandanten[0].postenPlan[K1];
    const w = SI.betriebWiederherstellen(jetzt, sich, { ...SITZUNGEN.LT, bestand: "w86-wh" }, { marke: "m1", datenschutz: "aus" });
    expect(w.verweigert, w.verweigert).toBeUndefined();
    const m = w.bestand.mandanten[0];
    for (const b of m.modulBerichtigungen || []) expect(m[b.feld], b.schluessel).toHaveProperty([b.schluessel]);
  });
  it("Sicht: zu einem gelöschten Datensatz kein Wert und kein Schlüssel, nur Kopf und Vermerk", () => {
    const m0 = anwenden(bestand().mandanten[0]).mandant;
    const { [K1]: _weg, ...rest } = m0.postenPlan;
    const s = MB.berichtigungenSicht({ ...m0, postenPlan: rest })[0];
    expect(s.geloescht).toBe(true);
    expect(s).not.toHaveProperty("wert");
    expect(s).not.toHaveProperty("schluessel");
    expect(JSON.stringify(s)).not.toContain('"po3"');
    expect(JSON.stringify(s)).not.toContain('"a1|2');
  });
});

/* ======================================================================== */
let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.86.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};

describe("N6 — Handler mit Konto-Sitzung (zweiter Faktor des Kontos, kontoFaktorFrisch)", { timeout: 240000 }, () => {
  it("Leitung über ein Konto mit Faktor: ohne/mit falschem Code 403, frischer Code 200, Replay 403", async () => {
    an();
    const raum = "w86-konto";
    await B.bestandSchreiben(laden(), raum, bestand(), { durch: "Pruefung" });
    const e = await A.accountAnlegen(laden(), { email: `w86-${nr}@example.org` });
    expect(e.ok).toBe(true);
    await A.emailBestaetigen(laden(), e.account.id);
    const k = (await A.passwortSetzen(laden(), e.account.id, await P.passwortAblegen("Ein-langes-Pruefpasswort-86!"))).account;
    const mg = await A.mitgliedschaftAnlegen(laden(), { accountId: k.id, raum, betrieb: 0, mandantId: "m1", person: "l1", rolle: "leitung", status: "aktiv" });
    expect(mg.ok, JSON.stringify(mg)).toBe(true);
    const beg = await KF.kontoFaktorBeginnen(laden(), k.id);
    expect(beg.ok).toBe(true);
    const geheim = ZF.base32Dekodieren(beg.geheimnis);
    let ms = Date.now();
    expect((await KF.kontoFaktorBestaetigen(laden(), k.id, ZF.hotp(geheim, ZF.schrittZu(ms)))).ok).toBe(true);
    const code = () => { ms += 30_000; vi.setSystemTime(new Date(ms)); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
    const konto = await A.accountLesenPerId(laden(), k.id);
    const as = await AC.accountSitzungAnlegen({ accountId: k.id, epoche: konto.epoche, zweifaktor: true });
    expect(as.ok).toBe(true);
    const wahl = await BA.betriebWaehlen(laden(), { accountId: k.id, raum, kontoSitzung: { id: AC.accountSitzungsId(as.token), bis: as.gueltigBis } });
    expect(wahl.ok, JSON.stringify(wahl)).toBe(true);
    const t = wahl.token;
    const berichtigen = (rumpf) => anfrage("/api/modul-berichtigung", { token: t, rumpf: { mandantId: "m1", ...ANGABE(), ...rumpf } });
    const ohne = await berichtigen({});
    expect(ohne.status, ohne.roh).toBe(403);
    expect(ohne.zweifaktor).toBe("code");
    expect((await berichtigen({ zweifaktor: "000000" })).status).toBe(403);
    const c = code();
    const ok = await berichtigen({ zweifaktor: c });
    expect(ok.status, ok.roh).toBe(200);
    const nochmal = await berichtigen({ zweifaktor: c, schluessel: "s1|2027-04-07", wert: "po1" });
    expect(nochmal.status, nochmal.roh).toBe(403);
    const m = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect(m.modulBerichtigungen).toHaveLength(1);
    expect(m.modulBerichtigungen[0]).toMatchObject({ von: "l1", originalPruef: MB.originalPruefwert("po1") });
    expect(m.postenPlan[K1]).toBe("po1");
  });
  it("Kundenrolle (Altrolle mit org.edit) über ein Konto mit Faktor: 403, nichts geschrieben", async () => {
    an();
    const raum = "w86-kunde";
    await B.bestandSchreiben(laden(), raum, bestand(), { durch: "Pruefung" });
    const t = (await sitzungAnlegen({ bestand: raum, name: "V k1", rolle: "kunde", person: "k1", betrieb: 0, mandantId: "m1",
      einheit: null, zweifaktor: true }, 3600 * 1000)).token;
    const r = await anfrage("/api/modul-berichtigung", { token: t, rumpf: { mandantId: "m1", ...ANGABE(), zweifaktor: "123456" } });
    expect(r.status, r.roh).toBe(403);
    expect((await B.bestandLesen(laden(), raum)).bestand.mandanten[0]).not.toHaveProperty("modulBerichtigungen");
  });
});
