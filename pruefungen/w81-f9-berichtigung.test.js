/* ==========================================================================
   W81 F9 [S] (Betreiberentscheidung 04.12.2026 15:00 F9, Präzisierungen des Koordinators 1–6):
   Kontrollierter Berichtigungsweg nach Art. 16 DSGVO für die Daten ausgeschalteter Branchenmodule — dunkel hinter
   CENTRIC_BERICHTIGUNG_NACHTRAG (nur genau true).

     L  reine Logik (server/lib/modul-berichtigung.mjs): Nachtrag statt Überschreiben, Original byte-gleich, Wertschema,
        Pflichtangaben (Grund art16, Aktenzeichen), keine Reaktivierung, abgeschlossener Monat nur Nachtrag, Protokoll ohne Werte
     S  Schreib- und Leseweg (rechte.mjs): Schalter aus = heutiges Verhalten; mit Schalter wirkt der berichtigte Wert beim Lesen
        (Leitung sieht beides), gewöhnliches Speichern ist keine Umgehung (Feld gehört dem Server, Original bleibt), der
        überschreibende Ausnahmeweg ist für die Berichtigung zu, Löschung räumt den Nachtrag mit, Wiederherstellen behält ihn
     H  echter Handler (daten.mjs, POST /api/modul-berichtigung): dunkel 404; Leitung nur mit eingerichtetem zweitem Faktor
        (sonst 403 „zweiten Faktor einrichten“) und frischem Code; Replay abgewiesen; Betreiber nur lesend; andere Rollen nie;
        Betriebsbindung; Bremse; GET /api/bestand und Auskunft/Selbstauskunft mit berichtigtem Wert und Original
     U  Oberfläche: Karte in „Datenschutz“ (nur mit Schalter), Hinweis „Berichtigung nach Abschluss“ im Monatsabschluss
   Wegwerfablage, synthetische Daten (Personen l1/a1/… aus der Testhilfe, Posten po1…po3). Aufruf: npm run pruefung:module
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { branchenbestand, SITZUNGEN } from "./hilfen/branchenbetrieb.mjs";

const WIRT = "127.0.0.1:3000";
const JETZT = "2027-04-10T09:00:00Z";
const PFEFFER = "pfeffer-w81-nur-zum-pruefen-0123456789";
const SCHALTER = "CENTRIC_BERICHTIGUNG_NACHTRAG";
const EIN = "2026-10-01T08:00:00.000Z";
const AUS = { an: false, eingeschaltetAm: EIN, geaendertAm: EIN, geaendertVon: "l1" };
const AN = { an: true, eingeschaltetAm: EIN, geaendertAm: EIN, geaendertVon: "l1" };
const K1 = "a1|2027-04-07";            // offener Monat
const K2 = "a1|2027-03-10";            // abgeschlossener Monat
const S1 = "s1|2027-04-07";
const OBJ = [
  { id: "ob1", name: "Werk", posten: [{ id: "po1", name: "Tor", soll: { F: 1 } }, { id: "po2", name: "Halle", soll: { F: 1 } }] },
  { id: "ob2", name: "Lager", posten: [{ id: "po3", name: "Rampe", soll: { F: 1 } }] },
];
const kopie = (x) => JSON.parse(JSON.stringify(x));

let wurzel, zustand, laden, daten, B, sitzungAnlegen, K, ZF, BZ, MB, R, MS, BM, VERSION, schutz;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w81-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-w81-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER;
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  MB = await import("../server/lib/modul-berichtigung.mjs");
  R = await import("../server/lib/rechte.mjs");
  MS = await import("../server/lib/modulschreibwege.mjs");
  BM = await import("../server/lib/branchenmodule.mjs");
  ({ VERSION } = await import("../src/migration.js"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});
afterEach(() => { delete process.env[SCHALTER]; process.env.CENTRIC_PFEFFER = PFEFFER; });
const an = () => { process.env[SCHALTER] = "true"; };

/** Ein Bestand mit ausgeschaltetem Posten-Modul (nur lesbar), Postenplan und abgeschlossenem März. */
function bestand(schalter = AUS) {
  const g = branchenbestand({ pakete: ["sicherheit"], branchenmodule: { posten: { ...schalter } } });
  g.version = VERSION;
  const m = g.mandanten[0];
  m.objekte = kopie(OBJ);
  m.postenPlan = { [K1]: "po1", [K2]: "po2", [S1]: "po3" };
  m.monatsabschluss = { "2027-03": { abgeschlossen: true, am: "2027-04-02T08:00:00.000Z", wer: { name: "Leitung" }, verlauf: [] } };
  return g;
}
const ANGABE = (extra = {}) => ({ modul: "posten", feld: "postenPlan", schluessel: K1, wert: "po3", grund: "art16", aktenzeichen: "DS-2027-7", ...extra });
const anwenden = (m, a = ANGABE()) => MB.berichtigungAnwenden(m, a, { id: "mb-1", jetzt: "2027-04-10T09:00:00.000Z", von: "l1" });

/* ======================================================================== */
describe("L — reine Logik: Nachtrag statt Überschreiben", () => {
  it("Original byte-gleich, Nachtrag mit Pflichtangaben, Kennzeichnung „berichtigt am … (Art. 16)“", () => {
    const m = bestand().mandanten[0];
    const vorher = JSON.stringify(m.postenPlan);
    const r = anwenden(m);
    expect(r.grund).toBeUndefined();
    expect(JSON.stringify(r.mandant.postenPlan)).toBe(vorher);
    expect(r.mandant.postenPlan).toBe(m.postenPlan);
    /* W86 (Opus-Befund 1): der Eintrag trägt zusätzlich den Prüfwert des Originals — exakt geprüft, also strenger. */
    expect(r.eintrag).toEqual({ id: "mb-1", modul: "posten", feld: "postenPlan", schluessel: K1, wert: "po3",
      originalPruef: MB.originalPruefwert("po1"), grund: "art16", aktenzeichen: "DS-2027-7", am: "2027-04-10T09:00:00.000Z", von: "l1" });
    expect(MB.berichtigungenWirken(r.mandant).postenPlan[K1]).toBe("po3");
    expect(MB.berichtigungenWirken(m)).toBe(m);
    expect(MB.berichtigtText("2027-04-10T09:00:00.000Z")).toBe("berichtigt am 10.04.2027 (Art. 16)");
    const sicht = MB.berichtigungenSicht(r.mandant);
    expect(sicht[0]).toMatchObject({ schluessel: K1, wert: "po3", original: "po1", text: "berichtigt am 10.04.2027 (Art. 16)" });
  });
  it("Protokoll ohne Werte und ohne Schlüssel (nur Art, Modul, Feld, Anzahl, Grund, Aktenzeichen, Wann/Wer)", () => {
    const r = anwenden(bestand().mandanten[0]);
    const zeile = r.mandant.einstellungen.modulprotokoll.at(-1);
    expect(Object.keys(zeile).sort()).toEqual(["aktenzeichen", "am", "anzahl", "art", "feld", "grund", "modul", "von"]);
    const t = JSON.stringify(zeile);
    for (const x of ['"po3"', '"po1"', "a1|2027", "2027-04-07"]) expect(t).not.toContain(x);
  });
  it("Pflichtangaben und Form: Grund nur art16, Aktenzeichen Pflicht, nur bekannte Angaben, nur berichtigbare Felder", () => {
    const m = bestand().mandanten[0];
    for (const a of [ANGABE({ grund: "art17" }), ANGABE({ grund: "" }), ANGABE({ aktenzeichen: undefined }), ANGABE({ aktenzeichen: "Frau Muster" }),
      ANGABE({ extra: 1 }), ANGABE({ feld: "objekte" }), ANGABE({ wert: null })]) {
      const r = anwenden(m, a);
      expect(r.status, JSON.stringify(a)).toBe(400);
    }
    expect(anwenden(m, ANGABE({ modul: "wachbuch", feld: "wachbuch" })).mandant).toBeUndefined(); // Wachbuch: nur Löschung
    expect(anwenden(m, ANGABE({ wert: "po9" })).status).toBe(400);                  // Wertschema: unbekannter Posten
    expect(anwenden(m, ANGABE({ schluessel: "a1|2027-04-08" })).status).toBe(404);  // unbekannter Datensatz
    expect(anwenden(m, ANGABE({ wert: "po1" })).status).toBe(409);                  // unverändert
  });
  it("keine Reaktivierung: nur für ein ausgeschaltetes Modul; ein wirkendes Modul → 409", () => {
    const r = anwenden(bestand(AN).mandanten[0]);
    expect(r.status).toBe(409);
    expect(r.code).toBe("BERICHTIGUNG_MODUL_NICHT_AUS");
  });
  it("abgeschlossener Monat: nur Nachtrag mit Vermerk, der Abschluss bleibt byte-gleich (keine Neuberechnung)", () => {
    const m = bestand().mandanten[0];
    const abschluss = JSON.stringify(m.monatsabschluss);
    const r = anwenden(m, ANGABE({ schluessel: K2, wert: "po1" }));
    expect(r.eintrag).toMatchObject({ nachAbschluss: true, monat: "2027-03" });
    expect(JSON.stringify(r.mandant.monatsabschluss)).toBe(abschluss);
    expect(MB.berichtigungenNachAbschluss({ modulBerichtigungen: MB.berichtigungenSicht(r.mandant) }, "2027-03")).toBe(1);
    expect(MB.nachAbschlussHinweis(1)).toContain("Berichtigung nach Abschluss");
  });
  it("Auskunft: Original und Berichtigung der Person, nur ihre Datensätze", () => {
    const m1 = anwenden(bestand().mandanten[0]).mandant;
    const m2 = MB.berichtigungAnwenden(m1, ANGABE({ schluessel: S1, wert: "po2" }), { id: "mb-2", jetzt: "2027-04-10T09:00:00.000Z", von: "l1" }).mandant;
    expect(MB.berichtigungenZurPerson(m2, "a1")).toEqual([{ modul: "posten", feld: "postenPlan", datum: "2027-04-07", original: "po1",
      berichtigt: "po3", am: "2027-04-10T09:00:00.000Z", grund: "Art. 16 DSGVO", vermerk: "berichtigt am 10.04.2027 (Art. 16)" }]);
  });
});

/* ======================================================================== */
describe("S — Schreib- und Leseweg (rechte.mjs)", () => {
  const mitNachtrag = () => { const g = bestand(); g.mandanten[0] = anwenden(g.mandanten[0]).mandant; return g; };
  const sicht = (g, r) => kopie(R.bestandFuerRolle(g, SITZUNGEN[r])).mandanten[0];

  it("Schalter aus: Lesen wie bisher (kein berichtigter Wert, kein Feld der Nachträge) — auch wenn ein Nachtrag gespeichert ist", () => {
    const g = mitNachtrag();
    const lt = sicht(g, "LT");
    expect(lt.postenPlan[K1]).toBe("po1");
    expect(lt).not.toHaveProperty("modulBerichtigungen");
    expect(sicht(g, "MA").postenPlan[K1]).toBe("po1");
    /* Ohne gespeicherten Nachtrag ist die Sicht mit Schalter gleich — bis auf die leere Liste (das Zeichen für die Oberfläche). */
    const ohne = bestand();
    const vorher = JSON.stringify(R.bestandFuerRolle(ohne, SITZUNGEN.LT));
    an();
    const mitSchalter = kopie(R.bestandFuerRolle(ohne, SITZUNGEN.LT));
    expect(mitSchalter.mandanten[0].modulBerichtigungen).toEqual([]);
    delete mitSchalter.mandanten[0].modulBerichtigungen;
    expect(JSON.stringify(mitSchalter)).toBe(vorher);
    for (const r of ["MA", "SV", "BR"]) expect(kopie(R.bestandFuerRolle(ohne, SITZUNGEN[r])).mandanten[0], r).not.toHaveProperty("modulBerichtigungen");
  });
  it("Schalter aus: der Ausnahmeweg überschreibt wie heute (Berichtigung samt Protokoll)", () => {
    const g = bestand();
    const s = kopie(R.bestandFuerRolle(g, SITZUNGEN.LT));
    s.mandanten[0].postenPlan[K1] = "po3";
    s.mandanten[0].moduldatenAusnahme = { modul: "posten", art: "berichtigung", grund: "art16", eintraege: { postenPlan: [K1] } };
    const r = R.zusammenfuehren(g, s, SITZUNGEN.LT);
    expect(r.verweigert).toBeUndefined();
    expect(r.mandanten[0].postenPlan[K1]).toBe("po3");
    expect(r.mandanten[0].einstellungen.modulprotokoll.at(-1)).toMatchObject({ art: "moduldaten-berichtigung", modul: "posten" });
  });
  it("Schalter an: der berichtigte Wert wirkt in jeder Sicht; die Leitung sieht beides, die Planung nur den Hinweis", () => {
    an();
    const g = mitNachtrag();
    const lt = sicht(g, "LT");
    expect(lt.postenPlan[K1]).toBe("po3");
    expect(lt.modulBerichtigungen).toHaveLength(1);
    expect(lt.modulBerichtigungen[0]).toMatchObject({ original: "po1", wert: "po3", text: "berichtigt am 10.04.2027 (Art. 16)" });
    expect(sicht(g, "MA").postenPlan[K1]).toBe("po3");
    expect(sicht(g, "MA")).not.toHaveProperty("modulBerichtigungen");
    const pl = sicht(g, "PL");
    expect(pl.postenPlan[K1]).toBe("po3");
    expect(pl.modulBerichtigungen[0]).not.toHaveProperty("original");
    expect(pl.modulBerichtigungen[0]).not.toHaveProperty("wert");
    expect(g.mandanten[0].postenPlan[K1]).toBe("po1");
  });
  it("Umgehung über gewöhnliches Speichern: das Zurückschreiben der Sicht lässt das Original byte-gleich", () => {
    an();
    const g = mitNachtrag();
    const vorher = JSON.stringify(g.mandanten[0].postenPlan);
    const s = kopie(R.bestandFuerAntwort(g, SITZUNGEN.LT));
    s.mandanten[0].name = "Testbetrieb neu";
    const r = R.zusammenfuehren(g, s, SITZUNGEN.LT);
    expect(r.verweigert).toBeUndefined();
    expect(JSON.stringify(r.mandanten[0].postenPlan)).toBe(vorher);
    expect(r.mandanten[0].modulBerichtigungen).toEqual(g.mandanten[0].modulBerichtigungen);
    expect(r.mandanten[0].modulBerichtigungen[0]).not.toHaveProperty("original");
  });
  it("Umgehung: Wert ändern ohne Ausnahmeweg → 403; untergeschobener oder entfernter Nachtrag wirkungslos (an und aus)", () => {
    for (const schalter of [false, true]) {
      if (schalter) an(); else delete process.env[SCHALTER];
      const g = mitNachtrag();
      const s1 = kopie(R.bestandFuerRolle(g, SITZUNGEN.LT));
      s1.mandanten[0].postenPlan[K1] = "po2";
      expect(String(R.zusammenfuehren(g, s1, SITZUNGEN.LT).verweigert || "")).toContain("nur lesbar");
      const s2 = kopie(R.bestandFuerRolle(g, SITZUNGEN.LT));
      s2.mandanten[0].modulBerichtigungen = [{ id: "x", modul: "posten", feld: "postenPlan", schluessel: S1, wert: "po1", grund: "art16" }];
      const r2 = R.zusammenfuehren(g, s2, SITZUNGEN.LT);
      expect(r2.mandanten[0].modulBerichtigungen).toEqual(g.mandanten[0].modulBerichtigungen);
      const s3 = kopie(R.bestandFuerRolle(g, SITZUNGEN.LT));
      delete s3.mandanten[0].modulBerichtigungen;
      expect(R.zusammenfuehren(g, s3, SITZUNGEN.LT).mandanten[0].modulBerichtigungen).toEqual(g.mandanten[0].modulBerichtigungen);
      /* Ohne gespeicherten Nachtrag: ein untergeschobener wird nicht gespeichert. */
      const leer = bestand();
      const s4 = kopie(R.bestandFuerRolle(leer, SITZUNGEN.LT));
      s4.mandanten[0].modulBerichtigungen = [{ id: "x", modul: "posten", feld: "postenPlan", schluessel: K1, wert: "po3", grund: "art16" }];
      expect(R.zusammenfuehren(leer, s4, SITZUNGEN.LT).mandanten[0]).not.toHaveProperty("modulBerichtigungen");
    }
  });
  it("Schalter an: der überschreibende Ausnahmeweg ist für die Berichtigung zu (403), das Original bleibt", () => {
    an();
    const g = bestand();
    const s = kopie(R.bestandFuerRolle(g, SITZUNGEN.LT));
    s.mandanten[0].postenPlan[K1] = "po3";
    s.mandanten[0].moduldatenAusnahme = { modul: "posten", art: "berichtigung", grund: "art16", eintraege: { postenPlan: [K1] } };
    const r = R.zusammenfuehren(g, s, SITZUNGEN.LT);
    expect(String(r.verweigert || "")).toContain("Nachtrag");
    expect(g.mandanten[0].postenPlan[K1]).toBe("po1");
  });
  it("Löschung nach Art. 17 räumt den Nachtrag des Datensatzes mit (der berichtigte Wert ist selbst ein Datum)", () => {
    an();
    const g = mitNachtrag();
    const s = kopie(R.bestandFuerRolle(g, SITZUNGEN.LT));
    delete s.mandanten[0].postenPlan[K1];
    s.mandanten[0].moduldatenAusnahme = { modul: "posten", art: "loeschung", grund: "art17", eintraege: { postenPlan: [K1] } };
    const r = R.zusammenfuehren(g, s, SITZUNGEN.LT);
    expect(r.verweigert).toBeUndefined();
    expect(r.mandanten[0].postenPlan).not.toHaveProperty(K1);
    expect(r.mandanten[0].modulBerichtigungen).toEqual([]);
  });
  it("Wiederherstellen: eine ältere Sicherung bringt den Stand vor der Berichtigung nicht zurück (Nachträge aus dem jetzigen Stand)", () => {
    const alt = mitNachtrag().mandanten[0];
    const zurueck = bestand().mandanten[0];
    MS.moduldatenBeiWiederherstellung(alt, zurueck);
    expect(zurueck.modulBerichtigungen).toEqual(alt.modulBerichtigungen);
    expect(zurueck.postenPlan[K1]).toBe("po1");
  });
});

/* ======================================================================== */
let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.81.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const ROLLE = { l1: "leitung", p1: "planer", a1: "mitarbeiter", k1: "kunde" };
/** Sitzung aus einem Zugangscode; mit `faktor` ein echter, eingerichteter zweiter Faktor und ein Codegeber. */
async function sitzung(raum, person, { faktor = false } = {}) {
  nr += 1;
  const schluessel = `pruef-w81-${raum}-${person}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, { bestand: raum, rolle: ROLLE[person], person, betrieb: 0, mandantId: "m1",
    name: `V ${person}`, angelegt: "2026-01-01T00:00:00.000Z" });
  let code = () => "000000";
  if (faktor) {
    const id = BZ.rollenZweifaktorId(schluessel);
    const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Leitung" });
    const geheim = ZF.base32Dekodieren(ein.geheimnis);
    let ms = Date.now();
    await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
    code = () => { ms += 30_000; vi.setSystemTime(new Date(ms)); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
  }
  const t = (await sitzungAnlegen({ bestand: raum, name: `V ${person}`, rolle: ROLLE[person], person, betrieb: 0, mandantId: "m1",
    einheit: null, konto: schluessel, zweifaktor: faktor }, 24 * 3600 * 1000)).token;
  return { t, code };
}
async function betreiber(raum) {
  nr += 1;
  const schluessel = `pruef-w81-betreiber-${raum}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, { bestand: raum, rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    name: "Betreiber", angelegt: "2026-01-01T00:00:00.000Z" });
  const id = BZ.betreiberZweifaktorId(schluessel);
  const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Betreiber" });
  const geheim = ZF.base32Dekodieren(ein.geheimnis);
  let ms = Date.now();
  await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
  const code = () => { ms += 30_000; vi.setSystemTime(new Date(ms)); return ZF.hotp(geheim, ZF.schrittZu(ms)); };
  const t = (await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
    einheit: null, konto: schluessel, zweifaktor: true }, 24 * 3600 * 1000)).token;
  return { t, code };
}
const schreiben = async (raum, g = bestand()) => { await B.bestandSchreiben(laden(), raum, g, { durch: "Pruefung" }); };
const gespeichert = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
const berichtigen = (t, rumpf) => anfrage("/api/modul-berichtigung", { token: t, rumpf: { mandantId: "m1", ...ANGABE(), ...rumpf } });

describe("H — echter Handler POST /api/modul-berichtigung", { timeout: 240000 }, () => {
  it("dunkel: ohne Schalter 404, nichts geschrieben", async () => {
    const raum = "w81-aus";
    await schreiben(raum);
    const { t, code } = await sitzung(raum, "l1", { faktor: true });
    const r = await berichtigen(t, { zweifaktor: code() });
    expect(r.status).toBe(404);
    expect(await gespeichert(raum)).not.toHaveProperty("modulBerichtigungen");
  });
  it("Leitung ohne zweiten Faktor: 403 „zweiten Faktor einrichten“ — keine Abkürzung, nichts geschrieben", async () => {
    an();
    const raum = "w81-ohne-faktor";
    await schreiben(raum);
    const { t } = await sitzung(raum, "l1");
    const r = await berichtigen(t, { zweifaktor: "123456" });
    expect(r.status).toBe(403);
    expect(r.fehler).toContain("zweiten Faktor einrichten");
    expect(r.zweifaktor).toBe("einrichten");
    expect(await gespeichert(raum)).not.toHaveProperty("modulBerichtigungen");
  });
  it("Leitung mit Faktor: ohne oder mit falschem Code 403; mit frischem Code 200 — Original byte-gleich, Nachtrag, Protokoll ohne Werte", async () => {
    an();
    const raum = "w81-leitung";
    await schreiben(raum);
    const vorher = JSON.stringify((await gespeichert(raum)).postenPlan);
    const { t, code } = await sitzung(raum, "l1", { faktor: true });
    expect((await berichtigen(t, {})).status).toBe(403);
    expect((await berichtigen(t, { zweifaktor: "000000" })).status).toBe(403);
    expect(await gespeichert(raum)).not.toHaveProperty("modulBerichtigungen");
    const r = await berichtigen(t, { zweifaktor: code() });
    expect(r.status, r.roh).toBe(200);
    expect(r.berichtigung).toMatchObject({ am: expect.any(String) });
    const m = await gespeichert(raum);
    expect(JSON.stringify(m.postenPlan)).toBe(vorher);
    expect(m.modulBerichtigungen).toHaveLength(1);
    expect(m.modulBerichtigungen[0]).toMatchObject({ modul: "posten", feld: "postenPlan", schluessel: K1, wert: "po3", grund: "art16",
      aktenzeichen: "DS-2027-7", von: "l1" });
    expect(BM.modulNurLesen(m, "posten")).toBe(true);                     // keine Reaktivierung
    const zeile = m.einstellungen.modulprotokoll.at(-1);
    expect(zeile.art).toBe("moduldaten-berichtigung-nachtrag");
    expect(JSON.stringify(zeile)).not.toContain('"po3"');
    expect(JSON.stringify(zeile)).not.toContain("a1|2027");
    /* Lesen: GET /api/bestand zeigt der Leitung den berichtigten Wert und beides in der Liste. */
    const g = await anfrage("/api/bestand", { methode: "GET", token: t });
    expect(g.status).toBe(200);
    expect(g.bestand.mandanten[0].postenPlan[K1]).toBe("po3");
    expect(g.bestand.mandanten[0].modulBerichtigungen[0]).toMatchObject({ original: "po1", wert: "po3" });
  });
  it("Replay: derselbe Code ein zweites Mal wird abgewiesen, nichts geschrieben", async () => {
    an();
    const raum = "w81-replay";
    await schreiben(raum);
    const { t, code } = await sitzung(raum, "l1", { faktor: true });
    const c = code();
    expect((await berichtigen(t, { zweifaktor: c })).status).toBe(200);
    const r2 = await berichtigen(t, { zweifaktor: c, schluessel: S1, wert: "po1" });
    expect(r2.status).toBe(403);
    expect((await gespeichert(raum)).modulBerichtigungen).toHaveLength(1);
  });
  it("Betreiber nur lesend; Planung, Beschäftigte und Kundenrolle nie (403, nichts geschrieben)", async () => {
    an();
    const raum = "w81-rollen";
    await schreiben(raum);
    const b = await betreiber(raum);
    const rb = await berichtigen(b.t, { zweifaktor: b.code() });
    expect(rb.status).toBe(403);
    expect(rb.fehler).toContain("Verantwortlichen");
    for (const p of ["p1", "a1", "k1"]) {   // W86 (Opus 3): auch die Altrolle kunde (org.edit) — der Name verspricht es
      const { t, code } = await sitzung(raum, p, { faktor: true });
      expect((await berichtigen(t, { zweifaktor: code() })).status, p).toBe(403);
    }
    expect(await gespeichert(raum)).not.toHaveProperty("modulBerichtigungen");
  });
  it("Raum- und Betriebsbindung: fremder Betrieb 403; die Leitung eines anderen Raums erreicht diesen Raum nie", async () => {
    an();
    const raumA = "w81-raum-a", raumB = "w81-raum-b";
    await schreiben(raumA);
    await schreiben(raumB);
    const { t, code } = await sitzung(raumB, "l1", { faktor: true });
    expect((await berichtigen(t, { mandantId: "m2", zweifaktor: code() })).status).toBe(403);
    expect((await berichtigen(t, { zweifaktor: code() })).status).toBe(200);
    expect(await gespeichert(raumA)).not.toHaveProperty("modulBerichtigungen");
    expect((await gespeichert(raumB)).modulBerichtigungen).toHaveLength(1);
  });
  it("Pflichtangaben über den Handler: ohne Aktenzeichen oder mit anderem Grund 400; Modul an 409", async () => {
    an();
    const raum = "w81-pflicht";
    await schreiben(raum);
    const { t, code } = await sitzung(raum, "l1", { faktor: true });
    expect((await berichtigen(t, { aktenzeichen: undefined, zweifaktor: code() })).status).toBe(400);
    expect((await berichtigen(t, { grund: "art17", zweifaktor: code() })).status).toBe(400);
    await schreiben(raum, bestand(AN));
    expect((await berichtigen(t, { zweifaktor: code() })).status).toBe(409);
    expect(await gespeichert(raum)).not.toHaveProperty("modulBerichtigungen");
  });
  it("Bremse: über der Grenze 429, nichts geschrieben", async () => {
    an();
    const raum = "w81-bremse";
    await schreiben(raum);
    const { t, code } = await sitzung(raum, "l1", { faktor: true });
    const alt = schutz.GRENZEN.schreiben;
    schutz.GRENZEN.schreiben = { ...alt, versuche: 1 };
    try {
      await berichtigen(t, { aktenzeichen: "x" });
      const r = await berichtigen(t, { zweifaktor: code() });
      expect(r.status).toBe(429);
    } finally { schutz.GRENZEN.schreiben = alt; }
    expect(await gespeichert(raum)).not.toHaveProperty("modulBerichtigungen");
  });
  it("Teilweg (POST /api/bestand/teile) mit Schalter: Nachtrag unterschieben, Original überschreiben, Nachtrag löschen — wie PUT", async () => {
    an();
    process.env.CENTRIC_TEILSPEICHERUNG = "true";
    try {
      const raum = "w81-teilweg";
      const g0 = bestand();
      g0.mandanten[0] = anwenden(g0.mandanten[0]).mandant;
      await schreiben(raum, g0);
      const vorher = await gespeichert(raum);
      const planVorher = JSON.stringify(vorher.postenPlan);
      const nachtraegeVorher = JSON.stringify(vorher.modulBerichtigungen);
      const unveraendert = async () => {
        const m = await gespeichert(raum);
        expect(JSON.stringify(m.postenPlan)).toBe(planVorher);
        expect(JSON.stringify(m.modulBerichtigungen)).toBe(nachtraegeVorher);
        return m;
      };
      const { t } = await sitzung(raum, "l1");
      const lesen = async () => { const g = await anfrage("/api/bestand", { methode: "GET", token: t }); expect(g.teile, g.roh).toBeTruthy(); return g; };
      let g = await lesen();
      expect(g.bestand.mandanten[0].postenPlan[K1]).toBe("po3");                  // die Sicht trägt den berichtigten Wert
      const teil = (kern) => anfrage("/api/bestand/teile", { token: t, rumpf: { format: 1, epoche: g.teile.epoche, kern } });
      const basis = (feld) => g.teile.versionen[`kern:${feld}`] || "0".repeat(32);
      /* Nachtrag unterschieben oder löschen: das Feld gehört dem Server, der Teilweg kennt es nicht (422). */
      const fremd = [{ id: "x", modul: "posten", feld: "postenPlan", schluessel: S1, wert: "po1", grund: "art16", aktenzeichen: "DS-x" }];
      for (const wert of [fremd, []]) {
        const r = await teil({ modulBerichtigungen: { basis: basis("modulBerichtigungen"), wert } });
        expect(r.status, r.roh).toBe(422);
        await unveraendert();
      }
      /* Der überschreibende Ausnahmeweg ist über den Teilweg nicht erreichbar (kein Kernfeld). */
      const ausnahme = await teil({ moduldatenAusnahme: { basis: basis("moduldatenAusnahme"),
        wert: { modul: "posten", art: "berichtigung", grund: "art16", eintraege: { postenPlan: [K1] } } } });
      expect(ausnahme.status, ausnahme.roh).toBe(422);
      await unveraendert();
      /* Original überschreiben: ein anderer Wert im nur lesbaren Modul → 403, nichts geschrieben. */
      const plan = { ...g.bestand.mandanten[0].postenPlan, [K1]: "po2" };
      const ueber = await teil({ postenPlan: { basis: basis("postenPlan"), wert: plan } });
      expect(ueber.status, ueber.roh).toBe(403);
      await unveraendert();
      /* Den berichtigten Wert als Original festschreiben: die Sicht unverändert zurück (mit berichtigtem Wert) plus eine
         erlaubte Änderung → 200, das Original bleibt byte-gleich, der Nachtrag bleibt. */
      const zurueck = await teil({ postenPlan: { basis: basis("postenPlan"), wert: g.bestand.mandanten[0].postenPlan },
        name: { basis: basis("name"), wert: "Testbetrieb Teilweg" } });
      expect(zurueck.status, zurueck.roh).toBe(200);
      const m = await unveraendert();
      expect(m.name).toBe("Testbetrieb Teilweg");
      expect(m.modulBerichtigungen[0]).not.toHaveProperty("original");
      g = await lesen();
      expect(g.bestand.mandanten[0].postenPlan[K1]).toBe("po3");
      expect(g.bestand.mandanten[0].modulBerichtigungen[0]).toMatchObject({ original: "po1", wert: "po3" });
    } finally { delete process.env.CENTRIC_TEILSPEICHERUNG; }
  });
  it("Auskunft und Selbstauskunft: berichtigter Wert wirkt, Original und Berichtigung sind enthalten", async () => {
    an();
    const raum = "w81-auskunft";
    await schreiben(raum);
    const l = await sitzung(raum, "l1", { faktor: true });
    expect((await berichtigen(l.t, { zweifaktor: l.code() })).status).toBe(200);
    const a = await sitzung(raum, "a1");
    const selbst = await anfrage("/api/auskunft", { methode: "GET", token: a.t });
    expect(selbst.status, selbst.roh).toBe(200);
    expect(selbst.postenzuordnungen.find((x) => x.datum === "2027-04-07").posten).toBe("po3");
    expect(selbst.modulberichtigungen).toEqual([expect.objectContaining({ datum: "2027-04-07", original: "po1", berichtigt: "po3",
      vermerk: expect.stringContaining("(Art. 16)") })]);
    const durchLeitung = await anfrage("/api/auskunft?person=a1", { methode: "GET", token: l.t });
    expect(durchLeitung.status, durchLeitung.roh).toBe(200);
    expect(durchLeitung.postenzuordnungen.find((x) => x.datum === "2027-04-07").posten).toBe("po3");
    expect(durchLeitung.modulberichtigungen[0]).toMatchObject({ original: "po1", berichtigt: "po3" });
    /* Ohne Schalter: die Auskunft wie bisher (Original, ohne Abschnitt). */
    delete process.env[SCHALTER];
    const aus = await anfrage("/api/auskunft", { methode: "GET", token: a.t });
    expect(aus.postenzuordnungen.find((x) => x.datum === "2027-04-07").posten).toBe("po1");
    expect(aus).not.toHaveProperty("modulberichtigungen");
  });
});

/* ======================================================================== */
describe("U — Oberfläche", () => {
  it("Karte „Berichtigung nach Art. 16“ nur mit Schalter (Feld der Nachträge in der Sicht); zeigt Original und Kennzeichnung", async () => {
    const { ModulBerichtigung } = await import("../src/komponenten/modul-berichtigung.jsx");
    const akt = { modulBerichtigen: async () => ({ ok: true }) };
    const m = bestand().mandanten[0];
    expect(renderToStaticMarkup(h(ModulBerichtigung, { m, akt }))).toBe("");
    an();
    const g = bestand();
    g.mandanten[0] = anwenden(g.mandanten[0]).mandant;
    const lt = kopie(R.bestandFuerRolle(g, SITZUNGEN.LT)).mandanten[0];
    const t = renderToStaticMarkup(h(ModulBerichtigung, { m: lt, akt }));
    expect(t).toContain("Berichtigung nach Art. 16 DSGVO");
    expect(t).toContain("berichtigt am 10.04.2027 (Art. 16)");
    expect(t).toContain("Original: po1");
    expect(t).toContain("Code aus der App");
    expect(t).toContain("Aktenzeichen");
  });
  it("Monatsabschluss: Hinweis „Berichtigung nach Abschluss“ nur bei einem Nachtrag im Monat", async () => {
    const { Monatsabschluss } = await import("../src/ansichten/monatsabschluss.jsx");
    const g = bestand();
    const ohne = { ...g.mandanten[0], personen: g.mandanten[0].personen };
    const sitz = (m) => ({ mandant: m, person: { id: "l1", rolle: "leitung" }, rechte: null, rolle: "leitung" });
    const akt = {};
    const vor = renderToStaticMarkup(h(Monatsabschluss, { sitz: sitz(ohne), ym: "2027-03", akt }));
    expect(vor).not.toContain("Berichtigung nach Abschluss");
    const m2 = MB.berichtigungAnwenden(g.mandanten[0], ANGABE({ schluessel: K2, wert: "po1" }), { id: "mb-3", jetzt: "2027-04-10T09:00:00.000Z", von: "l1" }).mandant;
    const mit = { ...m2, modulBerichtigungen: MB.berichtigungenSicht(m2) };
    const t = renderToStaticMarkup(h(Monatsabschluss, { sitz: sitz(mit), ym: "2027-03", akt }));
    expect(t).toContain("Berichtigung nach Abschluss");
    expect(t).toContain("nicht neu berechnet");
    expect(renderToStaticMarkup(h(Monatsabschluss, { sitz: sitz(mit), ym: "2027-02", akt }))).not.toContain("Berichtigung nach Abschluss");
  });
});
