/* ==========================================================================
   WP-48.8 LESEFENSTER IN DER OBERFLÄCHE — src/app/lesefenster.js und src/speicher.js lies()
   (docs/acc45/WP48-TEILSPEICHERUNG.md 7.14)

   Gleichwertigkeit Fenster gegen Voll über den echten Handler mit Dateiablage und echten Sitzungen:
   1. Je Rolle und Betrieb: die über Fenster und Restbereiche zusammengesetzte Sicht ist Byte für Byte die Sicht des vollen
      GET (gleicher Stand), ETag = Stand des vollen GET, Versionen und alle übrigen Felder gleich. Rollen ohne Teilweg:
      genau die Antwort des vollen GET (ein Abruf).
   2. Jede betroffene Rechnung und Ausgabe (Stundenkonto, Prognose, Kontozeitraum, Kontoverlauf, Ist-Stunden, Nachtjahr,
      Ausgleichszeitraum, Urlaubskonto, DATEV-Sätze und -CSV, Lohnausgabe, Lohnprüfzeilen, Datenauskunft) liefert auf der
      zusammengesetzten Sicht dasselbe wie auf der vollen — und auf dem bloßen Fenster nachweislich etwas anderes (darum
      bekommt die Anwendung nie das bloße Fenster).
   3. Stand ändert sich beim Nachladen: neuer Anlauf, Ergebnis = volle Sicht des neuen Stands; ändert er sich dauernd:
      Rückfall auf den vollen GET. Lesebremse (429) mit kurzer Wartezeit: gewartet, sichtbar gemeldet; lange: Rückfall.
      Unpassende Teile (Epoche, ungültiger Monat, Fehlerstatus, Speicher des Dienstarbeiters): Rückfall.
   4. Schreiben: Voll-PUT aus der zusammengesetzten Sicht = Voll-PUT aus der vollen Sicht (gleiche gespeicherte Stände,
      kein Monat außerhalb des Fensters geändert oder gelöscht).
   5. Schalter aus (Vorgabe): lies() ruft GET /api/bestand ohne Parameter, genau einmal, ohne Zugriff auf den Speicher des
      Kennzeichens; ein veraltetes Kennzeichen bei ausgeschaltetem Server fällt nach einer Antwort weg.
   Feste Uhr: Die Monate des Prüfbetriebs hängen am heutigen Tag (wie in wp48-8-lesefenster.test.js), Rechnungen mit
   Stichtag bekommen ihn ausdrücklich bzw. vergleichen am selben Tag.

   Aufruf: npx vitest run pruefungen/wp48-8-lesefenster-oberflaeche.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import * as LF from "../src/app/lesefenster.js";
import { MONATSFELDER as SERVER_MONATSFELDER, monatVon as serverMonatVon } from "../server/lib/scherben.mjs";
import { FENSTER_MAX_MONATE as SERVER_MAX, FENSTER_ETAG_ENDUNG as SERVER_ENDUNG } from "../server/lib/lesefenster.mjs";

const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, B, G, sitzungAnlegen, Z;
const kopie = (x) => JSON.parse(JSON.stringify(x));

let nr = 0;
async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.48.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: typeof rumpf === "string" ? rumpf : JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
/** Die Antwort roh: Status, Kopfzeilen, Text (für den Byte-Vergleich bei ausgeschaltetem Schalter). */
async function roh(pfad, token) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.48.${Math.floor(nr / 250) % 250}.${nr % 250}`, authorization: `Bearer ${token}` };
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: "GET", headers: kopf }), {});
  return { status: a.status, kopf: Object.fromEntries([...a.headers.entries()].sort()), text: await a.text() };
}
const teile = (token, rumpf) => anfrage("/api/bestand/teile", { methode: "POST", token, rumpf });

const ROLLEN = {
  LT: { rolle: "leitung", person: "l1" },
  PL: { rolle: "planer", person: "p1" },
  KU: { rolle: "kunde", person: null },
  SV: { rolle: "subplaner", person: "s1", einheit: "e1" },
  MA: { rolle: "mitarbeiter", person: "m0" },
  BR: { rolle: "betriebsrat", person: "r1" },
  BT: { rolle: "betreiber", person: null },
  /* Demozugänge mit ausdrücklicher Rolle (RB-3) */
  DL: { rolle: "leitung", person: "l1", demo: true },
  DP: { rolle: "planer", person: "p1", demo: true },
  /* ein zweiter Betrieb im selben Raum (Sitzung betrieb 1) */
  PL2: { rolle: "planer", person: "p1", betrieb: 1, mandant: "m2" },
  SV2: { rolle: "subplaner", person: "s1", einheit: "e1", betrieb: 1, mandant: "m2" },
  MA2: { rolle: "mitarbeiter", person: "m0", betrieb: 1, mandant: "m2" },
};
const SCHREIBER = ["LT", "PL", "KU", "SV", "MA"];
const WEITERE = ["DL", "DP", "PL2", "SV2", "MA2"];

let HEUTE, tag;

/* Prüfbetrieb wie pruefungen/wp48-rundweg.test.js (Positivkatalog belegt), hier in der für den Teilweg nötigen Breite. */
const person = (id, rolle, einheit, extra = {}) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit,
  status: "aktiv", geburtstag: "1980-01-01", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }],
  telefon: "0", email: `${id}@example.org`, ...extra });

function reicherBestand() {
  const p = (n) => tag(n);
  const plan = {}; const ist = {}; const stempel = {};
  for (const pid of ["m0", "a1", "b1", "s1", "r1", "x1"]) {
    for (const n of [-40, -35, -3, -1, 0, 2, 20, 40]) plan[`${pid}|${p(n)}`] = n % 2 ? "F" : "N";
    for (const n of [-40, -3, -1]) {
      ist[`${pid}|${p(n)}`] = { start: "06:00", ende: "14:05", bestaetigt: true, grund: pid === "b1" ? "Stau" : "" };
      stempel[`${pid}|${p(n)}`] = { start: "05:58", ende: "14:05", quelle: "app" };
    }
  }
  stempel[`m0|${p(0)}`] = { start: "05:59", quelle: "app" };
  const abgeschlossen = p(-40).slice(0, 7);
  return { version: 9, stand: 1, mandanten: [{
    id: "m1", name: "Haus", branche: "pflege", bundesland: "BE", einheitLabel: "Wohnbereich", status: "aktiv",
    stichtag: null, laeuftAb: null, pakete: [], matrix: null,
    einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }, { id: "e2", name: "WB 2", versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 }],
    zyklus: ["F", "F", "N", "N", "-", "-"], anker: "2026-01-05", zyklusLaenge: 6, gruppen: [], versatzTageVon: {},
    zuschlaege: [], einstellungen: { ruhezeit: 11, maxFolge: 6 }, rollennamen: {}, briefing: [], aufgaben: [],
    qualifikationen: [], genehmigungsstufen: [], tarifwerk: null, version: 9, stand: 1,
    personen: [person("m0", "mitarbeiter", "e1"), person("a1", "mitarbeiter", "e1", { notiz: "privat", iban: "DE00" }),
      person("b1", "mitarbeiter", "e2"), person("r1", "betriebsrat", "ALLE"), person("s1", "subplaner", "e1"),
      person("p1", "planer", "ALLE"), person("l1", "leitung", "ALLE"), person("x1", "mitarbeiter", "e1", { mutterschutzEinwilligungen: [] }),
      person("k1", "mitarbeiter", "e1")],
    abweichungen: plan, planstaende: {}, freigaben: {}, unterschreitungen: [], belegung: {}, therapie: {}, aushang: [],
    monatsabschluss: { [abgeschlossen]: { abgeschlossen: true, am: "2026-01-02T08:00:00.000Z", wer: "l1",
      verlauf: [{ id: "v1", art: "abschluss", am: "2026-01-02T08:00:00.000Z", wer: "l1", grund: "" }] } },
    istEingefroren: { [`m0|${p(-40)}`]: { d: "F", std: 7.5, e: 1 } },
    standorte: [], abwesenheiten: [
      { id: "abw1", personId: "a1", art: "krank", von: p(5), bis: p(6), notiz: "Grippe" },
      { id: "abw2", personId: "m0", art: "urlaub", von: p(10), bis: p(12), notiz: "" }],
    krankmeldungen: [{ id: "km1", personId: "k1", von: p(7), bis: p(7), notiz: "", status: "eingegangen",
      verlauf: [{ schritt: "eingegangen", von: "k1", rolle: "mitarbeiter", zeit: "2026-01-01T06:00:00.000Z" }] }], anfragen: [{ id: "an1", personId: "m0", art: "urlaub", von: p(30), bis: p(31), status: "offen", zeit: "2026-01-01" }],
    wuensche: [], einspruenge: [], ausschreibungen: [], selbstplanung: [],
    nachrichten: [{ id: "n1", an: "m0", von: "p1", text: "Hallo", zeit: "2026-01-01" }],
    notrufe: [], erfassung: ist, einstempeln: stempel, fahrzeiten: {}, checks: {}, ansichten: {},
    kompetenzen: [], einarbeitung: [], aenderungen: [], bestaetigungen: [], dienstbuch: [], uebergaben: [], protokoll: [],
    notizen: {}, tagesnotizen: {}, tarif: "basis", seit: "2026-01-01", preisgestaltung: {}, kontakt: "k@example.org",
  }] };
}

let raumNr = 0;
async function neuerRaum({ rollen = SCHREIBER.concat(["BR", "BT"]), aendern } = {}) {
  const raum = `wp48-teilweg-${++raumNr}`;
  const b = reicherBestand();
  /* Rollen eines zweiten Betriebs: derselbe Prüfbetrieb noch einmal als m2 (eigene Kennung, eigener Name). */
  if (rollen.some((k) => ROLLEN[k].mandant === "m2")) b.mandanten.push({ ...kopie(b.mandanten[0]), id: "m2", name: "Haus 2" });
  if (aendern) aendern(b);
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(b)), { durch: "Pruefung" });
  const token = {};
  for (const k of rollen) {
    const r = ROLLEN[k];
    token[k] = (await sitzungAnlegen({ bestand: raum, name: `V N${r.person}`, rolle: r.rolle, person: r.person, betrieb: r.betrieb || 0,
      mandantId: r.mandant || "m1", einheit: r.einheit || null, ...(r.demo ? { demo: true } : {}) }, 2 * 3600 * 1000)).token;
  }
  return { raum, token };
}

/** Was auf der Platte liegt (Bestand, Scherben). */
async function gespeichert(raum) {
  const g = await B.bestandLesenStreng(laden(), raum);
  const { blobs } = await laden().list({ prefix: `scherbe:${raum}:` });
  return { bestand: g.bestand, stand: g.stand, epoche: g.epoche, scherben: blobs.map((x) => x.key.replace(`scherbe:${raum}:`, "")).sort() };
}
/** Vergleichbar: Zeitpunkte maskiert (entstehen beim Schreiben), sonst tief gleich. */
const vergleichbar = (b) => JSON.parse(JSON.stringify(b).replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g, "ZEIT")
  .replace(/\d{1,2}\.\d{1,2}\.\d{4}, \d{1,2}:\d{2}(:\d{2})?/g, "ZEIT"));



beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-wp48-8-ob-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  process.env.CENTRIC_BESTAND_FENSTER = "true";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  Z = await import("../server/lib/zeiterfassung.mjs");
  HEUTE = Z.heuteBerlin();
  tag = (n) => Z.tagePlus(HEUTE, n);
});
afterEach(() => { process.env.CENTRIC_BESTAND_FENSTER = "true"; process.env.CENTRIC_TEILSPEICHERUNG = "true"; vi.unstubAllGlobals(); });
afterAll(async () => {
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  delete process.env.CENTRIC_BESTAND_FENSTER;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

/** Lange Historie: Plan, Ist und Stempel weit vor und nach dem Fenster (mehrere Restbereiche, Jahreswechsel). */
const langeHistorie = (b) => {
  for (const m of b.mandanten) for (const pid of ["m0", "a1", "b1", "s1", "x1"]) for (const n of [-800, -430, -365, -200, -120, -100, -60, 70, 130, 400]) {
    m.abweichungen[`${pid}|${tag(n)}`] = n % 3 ? "F" : "N";
    if (n < 0) {
      m.erfassung[`${pid}|${tag(n)}`] = { start: "06:00", ende: "14:30", bestaetigt: true, grund: "" };
      m.einstempeln[`${pid}|${tag(n)}`] = { start: "05:57", ende: "14:30", quelle: "app" };
    }
  }
};
const ALLE = ["LT", "PL", "KU", "SV", "MA", "BR", "BT", "DL", "DP", "PL2", "SV2", "MA2"];
/** holen für vollUeberFenster über den echten Handler; protokolliert die Abfragen. */
const holer = (token, abfragen = [], vorher) => async (q) => {
  abfragen.push(q);
  if (vorher) await vorher(q, abfragen.length);
  const { status, ...d } = await anfrage(`/api/bestand${q ? `?${q}` : ""}`, { token });
  return { status, daten: d, ausSpeicher: false, geholt: null };
};
const FQ = () => { const f = LF.fensterVorgabe(HEUTE); return `von=${f.von}&bis=${f.bis}`; };
const ohne = (o, ...k) => { const x = { ...o }; for (const n of k) delete x[n]; return x; };

/* ----------------------------------------------------------------------- */
describe("src/app/lesefenster.js: reine Logik", () => {
  it("Monatsfelder, monatVon, Grenze und ETag-Endung wie am Server", () => {
    expect([...LF.MONATSFELDER]).toEqual(SERVER_MONATSFELDER);
    expect(LF.FENSTER_MAX_MONATE).toBe(SERVER_MAX);
    expect(LF.FENSTER_ETAG_ENDUNG).toBe(SERVER_ENDUNG);
    for (const k of ["p1|2026-08-14", "p1|2026-08", "p1|2026-8-1", "x", "", "a|b|2026-01-01", "p|202a-01-01", "p|2026-13-01", "p|2026-00-01x", "|2026-01", "p||2026-01-01", 7, null])
      expect(LF.monatVon(k), String(k)).toBe(serverMonatVon(k));
  });
  it("Fenster zum Tag: Vormonat bis zwei Monate voraus, über Jahresgrenzen", () => {
    expect(LF.fensterVorgabe("2026-12-13")).toEqual({ von: "2026-11", bis: "2027-02" });
    expect(LF.fensterVorgabe("2027-01-01")).toEqual({ von: "2026-12", bis: "2027-03" });
    expect(LF.fensterVorgabe("2026-11-30")).toEqual({ von: "2026-10", bis: "2027-01" });
  });
  it("Restbereiche: nur außerhalb des Fensters, davor und danach getrennt, höchstens max Monate je Bereich, alles abgedeckt", () => {
    const f = { von: "2026-11", bis: "2027-02" };
    expect(LF.restBereiche(["2026-11", "2026-12", "2027-02"], f)).toEqual([]);
    expect(LF.restBereiche(["2024-01", "2026-12", "2025-06", "2027-05", "2028-01"], f))
      .toEqual([{ von: "2024-01", bis: "2025-06" }, { von: "2027-05", bis: "2028-01" }]);
    const viele = ["2000-01", "2009-12", "2010-01", "2019-12", "2026-10"];
    const b = LF.restBereiche(viele, f);
    expect(b).toEqual([{ von: "2000-01", bis: "2009-12" }, { von: "2010-01", bis: "2019-12" }, { von: "2026-10", bis: "2026-10" }]);
    expect(LF.abgedeckt(viele, [f, ...b])).toBe(true);
    expect(LF.abgedeckt(["2026-09"], [f, ...b])).toBe(false);
  });
  it("Stand aus dem ETag einer Fensterantwort", () => {
    expect(LF.standAusFensterEtag("12-fenster")).toBe("12");
    for (const e of ["12", 12, "x-fenster", "-fenster", "12-fenster ", null, undefined]) expect(LF.standAusFensterEtag(e), String(e)).toBeNull();
  });
  it("Text des Ladeschirms", () => {
    expect(LF.fensterText(null)).toBe("");
    expect(LF.fensterText({ schritt: 1, von: 2 })).toContain("Teil 1 von 2");
    expect(LF.fensterText({ schritt: -1, von: -1, wartet: 3 })).toContain("3 s");
  });
});

/* ----------------------------------------------------------------------- */
describe("Gleichwertigkeit: zusammengesetzte Sicht = volle Sicht", { timeout: 300000 }, () => {
  it("je Rolle und Betrieb Byte für Byte; ETag = Stand; Rollen ohne Teilweg: ein Abruf, die volle Antwort", async () => {
    const { token } = await neuerRaum({ rollen: ALLE, aendern: langeHistorie });
    for (const k of ALLE) {
      const voll = await anfrage("/api/bestand", { token: token[k] });
      const abfragen = [], lagen = [];
      const r = await LF.vollUeberFenster({ holen: holer(token[k], abfragen), heute: HEUTE, melden: (l) => lagen.push(l) });
      expect(r.status, k).toBe(200);
      if (["BR", "BT"].includes(k)) {
        expect(abfragen.length, `${k}: ein Abruf`).toBe(1);
        expect(r.ueberFenster, k).toBeUndefined();
        expect(JSON.stringify(r.daten), `${k}: volle Antwort`).toBe(JSON.stringify(ohne(voll, "status")));
        continue;
      }
      expect(r.ueberFenster, k).toBe(true);
      expect(abfragen.length, `${k}: Fenster und Restbereiche`).toBeGreaterThan(2);
      expect(abfragen.every((q) => /^von=\d{4}-\d{2}&bis=\d{4}-\d{2}$/.test(q)), k).toBe(true);
      expect(JSON.stringify(r.daten.bestand), `${k}: Sicht Byte für Byte`).toBe(JSON.stringify(voll.bestand));
      expect(r.daten.etag, `${k}: ETag`).toBe(voll.etag);
      expect(JSON.stringify(ohne(r.daten, "bestand")), `${k}: übrige Felder`).toBe(JSON.stringify(ohne(voll, "bestand", "status")));
      /* Der Ladeschirm sah den Fortschritt und am Ende „fertig“. */
      expect(lagen.filter(Boolean).length, k).toBe(abfragen.length - 1);
      expect(lagen[lagen.length - 1], k).toBeNull();
    }
  });

  it("jede betroffene Rechnung und Ausgabe: zusammengesetzt = voll, bloßes Fenster ≠ voll", async () => {
    const F = await import("../src/lib/fachlogik.js");
    const { token } = await neuerRaum({ rollen: ["LT"], aendern: langeHistorie });
    const voll = await anfrage("/api/bestand", { token: token.LT });
    const r = await LF.vollUeberFenster({ holen: holer(token.LT, []), heute: HEUTE });
    const f = LF.fensterVorgabe(HEUTE);
    const nurFenster = (await anfrage(`/api/bestand?von=${f.von}&bis=${f.bis}`, { token: token.LT })).bestand;
    const jahr = Number(HEUTE.slice(0, 4));
    const monate = [tag(-430), tag(-100), tag(-35), tag(0), tag(40)].map((d) => d.slice(0, 7));
    const rechnen = (bestand) => {
      const m = kopie(bestand).mandanten[0];
      const aus = {};
      for (const p of m.personen) {
        for (const ym of monate) {
          aus[`konto ${p.id} ${ym}`] = F.stundenkonto(m, p, ym);
          aus[`prognose ${p.id} ${ym}`] = F.kontoPrognose(m, p, ym);
          aus[`zeitraum ${p.id} ${ym}`] = F.kontoZeitraum(m, p, ym, HEUTE);
          aus[`ist ${p.id} ${ym}`] = F.istStunden(m, p, ym);
        }
        aus[`verlauf ${p.id}`] = F.kontoVerlauf(m, p, HEUTE.slice(0, 7), 24);
        for (const j of [jahr - 2, jahr - 1, jahr]) {
          aus[`nachtjahr ${p.id} ${j}`] = F.nachtTageImJahr(m, p, j);
          aus[`urlaub ${p.id} ${j}`] = F.urlaubskonto(m, p, j);
        }
        aus[`auskunft ${p.id}`] = F.datenauskunft(m, p.id);
      }
      for (const bis of [tag(-100), tag(-1), tag(40)]) {
        aus[`ausgleich ${bis}`] = F.ausgleichListe(m, bis);
        aus[`ausgleichVerstoesse ${bis}`] = F.ausgleichVerstoesse(m, bis);
      }
      for (const ym of monate) {
        aus[`datev ${ym}`] = F.datevSaetze(m, ym);
        aus[`datevPlan ${ym}`] = F.datevSaetze(m, ym, { mitPlan: true });
        aus[`datevCsv ${ym}`] = F.datevCSV(m, ym);
        aus[`lohn ${ym}`] = F.lohnausgabeText(m, ym);
        aus[`lohnPruef ${ym}`] = F.lohnPruefZeilen(m, ym);
      }
      return JSON.parse(JSON.stringify(aus));
    };
    /* Feste Uhr für die Rechnungen (Ausgaben tragen Zeitpunkte): alle drei zum selben Augenblick. */
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(`${HEUTE}T10:00:00Z`) });
    let aVoll, aZus, aFenster;
    try { aVoll = rechnen(voll.bestand); aZus = rechnen(r.daten.bestand); aFenster = rechnen(nurFenster); } finally { vi.useRealTimers(); }
    for (const k of Object.keys(aVoll)) expect(aZus[k], k).toEqual(aVoll[k]);
    /* Ohne Nachladen wären es andere Zahlen: Darum sieht die Anwendung das bloße Fenster nie. */
    const abweichend = Object.keys(aVoll).filter((k) => JSON.stringify(aFenster[k]) !== JSON.stringify(aVoll[k]));
    expect(abweichend.length).toBeGreaterThan(0);
    for (const art of ["ist", "verlauf", "auskunft"]) expect(abweichend.some((k) => k.startsWith(art)), art).toBe(true);
  });
});

/* ----------------------------------------------------------------------- */
describe("Nachladen unter Änderungen, Lesebremse, Rückfall", { timeout: 300000 }, () => {
  const schreibeZelle = async (raum, wert) => {
    const g = await B.bestandLesenStreng(laden(), raum);
    const b = kopie(g.bestand);
    b.mandanten[0].abweichungen[`a1|${tag(-430)}`] = wert;
    await B.bestandSchreiben(laden(), raum, b, { durch: "Pruefung", basis: g.stand });
  };

  it("Stand ändert sich nach dem Fensterabruf: neuer Anlauf, Ergebnis = volle Sicht des neuen Stands", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["PL"], aendern: langeHistorie });
    const abfragen = [];
    const r = await LF.vollUeberFenster({ heute: HEUTE,
      holen: holer(token.PL, abfragen, async (_q, n) => { if (n === 2) await schreibeZelle(raum, "N"); }) });
    const voll = await anfrage("/api/bestand", { token: token.PL });
    expect(r.ueberFenster).toBe(true);
    expect(JSON.stringify(r.daten.bestand)).toBe(JSON.stringify(voll.bestand));
    expect(r.daten.etag).toBe(voll.etag);
    expect(r.daten.bestand.mandanten[0].abweichungen[`a1|${tag(-430)}`]).toBe("N");
    expect(abfragen.filter((q) => q === `von=${LF.fensterVorgabe(HEUTE).von}&bis=${LF.fensterVorgabe(HEUTE).bis}`).length).toBe(2);
  });

  it("Stand ändert sich dauernd: Rückfall auf den vollen GET (ohne Parameter)", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["PL"], aendern: langeHistorie });
    const abfragen = [];
    let w = 0;
    const r = await LF.vollUeberFenster({ heute: HEUTE,
      holen: holer(token.PL, abfragen, async (q) => { if (q && !q.startsWith(`von=${LF.fensterVorgabe(HEUTE).von}`)) await schreibeZelle(raum, ++w % 2 ? "N" : "F"); }) });
    expect(abfragen[abfragen.length - 1]).toBe("");
    expect(r.ueberFenster).toBeUndefined();
    const voll = await anfrage("/api/bestand", { token: token.PL });
    expect(r.daten.etag).toBe(voll.etag);
    expect(JSON.stringify(r.daten.bestand)).toBe(JSON.stringify(voll.bestand));
  });

  it("Lesebremse: kurze Wartezeit wird abgewartet und gemeldet; lange Wartezeit → die 429 (bisheriger Fehlerweg)", async () => {
    const { token } = await neuerRaum({ rollen: ["PL"], aendern: langeHistorie });
    const echt = holer(token.PL, []);
    const voll = await anfrage("/api/bestand", { token: token.PL });
    for (const [wartet, rueckfall] of [[3, false], [LF.WARTEN_MAX_S + 1, true]]) {
      let einmal = true;
      const gewartet = [], lagen = [], abfragen = [];
      const r = await LF.vollUeberFenster({ heute: HEUTE, melden: (l) => lagen.push(l), warten: async (ms) => { gewartet.push(ms); },
        holen: async (q) => {
          abfragen.push(q);
          if (q && abfragen.length === 2 && einmal) { einmal = false; return { status: 429, daten: { fehler: "zu viele Anfragen", wartet } }; }
          return echt(q);
        } });
      if (rueckfall) {
        /* Review 13.12. (A): zu lange Wartezeit → die 429 geht hinaus (bisheriger Fehlerweg), kein voller Abruf hinterher. */
        expect(gewartet).toEqual([]); expect(r.status).toBe(429); expect(abfragen.includes("")).toBe(false);
        expect(lagen[lagen.length - 1]).toBeNull();
      } else {
        expect(JSON.stringify(r.daten.bestand), String(wartet)).toBe(JSON.stringify(voll.bestand)); expect(gewartet).toEqual([wartet * 1000]); expect(lagen.some((l) => l && l.wartet === wartet)).toBe(true); expect(r.ueberFenster).toBe(true); }
    }
  });

  it("Review 13.12. (A): dauernde 429 mit kurzer Wartezeit → höchstens WARTEN_ZYKLEN Wartezyklen, dann die 429 (Fehlerweg), keine Endlosschleife", async () => {
    for (const ab of [1, 2]) {   // 429 schon beim Fenster bzw. erst beim Restbereich
      const gewartet = [], abfragen = [];
      const { token } = await neuerRaum({ rollen: ["PL"], aendern: langeHistorie });
      const echt = holer(token.PL, []);
      const r = await LF.vollUeberFenster({ heute: HEUTE, warten: async (ms) => { gewartet.push(ms); },
        holen: async (q) => { abfragen.push(q); return q && abfragen.length >= ab ? { status: 429, daten: { wartet: 1 } } : echt(q); } });
      expect(r.status, String(ab)).toBe(429);
      expect(gewartet.length, String(ab)).toBe(LF.WARTEN_ZYKLEN);
      expect(abfragen.length, String(ab)).toBe(ab + LF.WARTEN_ZYKLEN);
      expect(abfragen.includes(""), String(ab)).toBe(false);
    }
  });

  it("unpassende Teile → Rückfall: andere Epoche, ungültiger Monat, Fehlerstatus, Antwort aus dem Speicher, 422", async () => {
    const { token } = await neuerRaum({ rollen: ["PL"], aendern: langeHistorie });
    const echt = holer(token.PL, []);
    const voll = await anfrage("/api/bestand", { token: token.PL });
    const faelle = {
      /* Jeder Restbereich mit anderer Epoche: beide Anläufe scheitern. */
      epoche: (r, n, q) => (q !== FQ() ? { ...r, daten: { ...r.daten, teile: { ...r.daten.teile, epoche: "andere" } } } : r),
      monat: (r, n) => (n === 1 ? { ...r, daten: { ...r.daten, fenster: { ...r.daten.fenster, monate: [...r.daten.fenster.monate, "2026-13"] } } } : r),
      status: (r, n) => (n === 2 ? { status: 503, daten: { fehler: "x" } } : r),
      speicher: (r, n) => (n === 2 ? { ...r, ausSpeicher: true } : r),
      fehlt: (r, n) => (n === 2 ? { ...r, daten: ohne(r.daten, "fenster") } : r),
      u422: (r, n) => (n === 1 ? { status: 422, daten: { code: "FENSTER_UNGUELTIG" } } : r),
      fremd: (r, n) => (n === 2 ? { ...r, daten: { ...r.daten, bestand: { ...r.daten.bestand, mandanten: [{ id: "zz" }] } } } : r),
    };
    for (const [name, aendern] of Object.entries(faelle)) {
      const abfragen = [];
      const r = await LF.vollUeberFenster({ heute: HEUTE, holen: async (q) => { abfragen.push(q); const a = await echt(q); return q ? aendern(a, abfragen.length, q) : a; } });
      expect(abfragen[abfragen.length - 1], name).toBe("");
      expect(r.ueberFenster, name).toBeUndefined();
      expect(JSON.stringify(r.daten.bestand), name).toBe(JSON.stringify(voll.bestand));
    }
  });
});

/* ----------------------------------------------------------------------- */
describe("Schreiben auf der zusammengesetzten Sicht", { timeout: 300000 }, () => {
  it("Voll-PUT aus der zusammengesetzten Sicht = Voll-PUT aus der vollen Sicht; kein Monat außerhalb des Fensters geändert oder gelöscht", async () => {
    for (const k of ["LT", "PL"]) {
      const A = await neuerRaum({ rollen: [k], aendern: langeHistorie });
      const Bv = await neuerRaum({ rollen: [k], aendern: langeHistorie });
      const vorher = await gespeichert(A.raum);
      const zus = await LF.vollUeberFenster({ holen: holer(A.token[k], []), heute: HEUTE });
      const voll = await anfrage("/api/bestand", { token: Bv.token[k] });
      expect(zus.ueberFenster, k).toBe(true);
      const aendere = (b) => { const x = kopie(b); x.mandanten[0].abweichungen[`a1|${tag(1)}`] = "N"; return x; };
      const pA = await anfrage("/api/bestand", { methode: "PUT", token: A.token[k], rumpf: { bestand: aendere(zus.daten.bestand), etag: zus.daten.etag, durch: "Pruefung" } });
      const pB = await anfrage("/api/bestand", { methode: "PUT", token: Bv.token[k], rumpf: { bestand: aendere(voll.bestand), etag: voll.etag, durch: "Pruefung" } });
      expect(pA.status, k).toBe(200);
      expect(pB.status, k).toBe(200);
      const nA = await gespeichert(A.raum), nB = await gespeichert(Bv.raum);
      expect(nA.scherben, k).toEqual(nB.scherben);
      expect(nA.scherben, `${k}: keine Scherbe verloren`).toEqual(vorher.scherben);
      expect(vergleichbar(nA.bestand), k).toEqual(vergleichbar(nB.bestand));
      const f = LF.fensterVorgabe(HEUTE);
      for (const feld of ["abweichungen", "erfassung", "einstempeln"]) {
        const alt = vorher.bestand.mandanten[0][feld], neu = nA.bestand.mandanten[0][feld];
        for (const key of Object.keys(alt)) {
          const mo = LF.monatVon(key);
          if (mo && (mo < f.von || mo > f.bis)) expect(neu[key], `${k} ${feld} ${key}`).toEqual(alt[key]);
        }
      }
    }
  });
});

/* ----------------------------------------------------------------------- */
describe("src/speicher.js lies(): Schalter aus unverändert, an über das Fenster", { timeout: 300000 }, () => {
  const speicherAttrappe = (vorab = {}) => {
    const m = new Map(Object.entries(vorab)); const zugriffe = [];
    return { zugriffe, getItem: (k) => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => { zugriffe.push(["set", k]); m.set(k, String(v)); }, removeItem: (k) => { zugriffe.push(["remove", k]); m.delete(k); }, clear: () => m.clear() };
  };
  /** Oberfläche mit fetch über den echten Handler (Sitzung des Prüfbetriebs). */
  async function oberflaeche(tokenWert, vorab = {}) {
    vi.resetModules();
    const lokal = speicherAttrappe(vorab);
    vi.stubGlobal("sessionStorage", speicherAttrappe({ "centric:token": tokenWert }));
    vi.stubGlobal("localStorage", lokal);
    const urls = [];
    vi.stubGlobal("fetch", async (url, opt = {}) => {
      urls.push(String(url));
      nr += 1;
      const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.49.${Math.floor(nr / 250) % 250}.${nr % 250}`, ...(opt.headers || {}) };
      return daten(new Request(`http://${WIRT}${url}`, { method: opt.method || "GET", headers: kopf, ...(opt.body ? { body: opt.body } : {}) }), {});
    });
    const SP = await import("../src/speicher.js");
    return { SP, urls, lokal };
  }

  it("Schalter aus: ein Abruf GET /api/bestand ohne Parameter, kein Zugriff auf das Kennzeichen, Ergebnis wie bisher", async () => {
    const { token } = await neuerRaum({ rollen: ["PL"], aendern: langeHistorie });
    process.env.CENTRIC_BESTAND_FENSTER = "aus";
    const voll = await anfrage("/api/bestand", { token: token.PL });
    const { SP, urls, lokal } = await oberflaeche(token.PL);
    const g = await SP.lies();
    expect(urls.filter((u) => u.startsWith("/api/bestand"))).toEqual(["/api/bestand"]);
    expect(lokal.zugriffe.filter(([, k]) => k === "centric.lesefenster")).toEqual([]);
    expect(JSON.stringify(g.bestand)).toBe(JSON.stringify(voll.bestand));
    expect(g.teilAntwort.etag).toBe(voll.etag);
  });

  it("Schalter aus, aber Kennzeichen von früher: ein Abruf (Parameter wirkungslos), volle Antwort, Kennzeichen fällt weg", async () => {
    const { token } = await neuerRaum({ rollen: ["PL"], aendern: langeHistorie });
    process.env.CENTRIC_BESTAND_FENSTER = "aus";
    const voll = await anfrage("/api/bestand", { token: token.PL });
    const { SP, urls, lokal } = await oberflaeche(token.PL, { "centric.lesefenster": "1" });
    const g = await SP.lies();
    expect(urls.filter((u) => u.startsWith("/api/bestand")).length).toBe(1);
    expect(JSON.stringify(g.bestand)).toBe(JSON.stringify(voll.bestand));
    expect(lokal.getItem("centric.lesefenster")).toBeNull();
  });

  /* Review 13.12. (B, bestand vor dem Lesefenster): Ein Nachlesen, dessen Stand die Oberfläche wegen lokaler Änderungen NICHT
     übernimmt (App.jsx serverstandNachladen/stempelUebernehmen rufen dann teilwegUebernehmen nicht), darf den ETag nicht
     fortschreiben — sonst nähme der Server den nächsten Voll-PUT (alter Stand + eigene Änderung) ohne Abgleich an und die
     fremde Änderung dazwischen wäre überschrieben. Ohne Teilweg und ohne Fenster (Voll-PUT, Vorgabe). */
  for (const fenster of [false, true]) it(`nicht übernommenes Nachlesen schreibt den ETag nicht fort: fremde Änderung bleibt (409 statt Überschreiben)${fenster ? ", über das Fenster" : ""}`, async () => {
    process.env.CENTRIC_TEILSPEICHERUNG = fenster ? "true" : "false";
    if (!fenster) process.env.CENTRIC_BESTAND_FENSTER = "aus";
    const { raum, token } = await neuerRaum({ rollen: ["PL", "LT"], aendern: langeHistorie });
    const { SP } = await oberflaeche(token.PL, fenster ? { "centric.lesefenster": "1" } : {});
    const erst = await SP.lies();
    SP.teilwegUebernehmen(null);   // Voll-PUT (wie ohne Teilweg)
    /* Fremd: die Leitung ändert eine Zelle. */
    const gL = await anfrage("/api/bestand", { token: token.LT });
    const fremd = kopie(gL.bestand); fremd.mandanten[0].abweichungen[`b1|${tag(1)}`] = "N";
    expect((await anfrage("/api/bestand", { methode: "PUT", token: token.LT, rumpf: { bestand: fremd, etag: gL.etag, durch: "Pruefung" } })).status).toBe(200);
    /* Nachlesen, aber nicht übernommen (lokal steht eine eigene Änderung aus). */
    await SP.lies();
    const eigen = kopie(erst.bestand); eigen.mandanten[0].abweichungen[`a1|${tag(1)}`] = "N";
    const lage = await new Promise((fertig) => {
      SP.schreib(eigen, { durch: "Pruefung", sofort: true, onGespeichert: () => fertig("gespeichert"),
        onKonflikt: () => fertig("konflikt"), onFehler: (l) => fertig(`fehler ${l && l.art}`) });
    });
    const g = await gespeichert(raum);
    expect(g.bestand.mandanten[0].abweichungen[`b1|${tag(1)}`], `${lage}: fremde Änderung bleibt`).toBe("N");
    expect(lage).not.toBe("gespeichert");
  });

  it("Schalter an: erster Start voll und merkt das Angebot; danach über das Fenster, die Anwendung bekommt die volle Sicht", async () => {
    const { token } = await neuerRaum({ rollen: ["PL"], aendern: langeHistorie });
    const voll = await anfrage("/api/bestand", { token: token.PL });
    const { SP, urls, lokal } = await oberflaeche(token.PL);
    const erst = await SP.lies();
    expect(urls.filter((u) => u.startsWith("/api/bestand"))).toEqual(["/api/bestand"]);
    expect(lokal.getItem("centric.lesefenster")).toBe("1");
    expect(JSON.stringify(erst.bestand)).toBe(JSON.stringify(voll.bestand));
    urls.length = 0;
    const lagen = [];
    SP.beiLesefenster((l) => lagen.push(l));
    const zweit = await SP.lies();
    expect(urls.length).toBeGreaterThan(2);
    expect(urls.every((u) => u.startsWith("/api/bestand?von="))).toBe(true);
    expect(JSON.stringify(zweit.bestand)).toBe(JSON.stringify(voll.bestand));
    expect(zweit.teilAntwort.etag).toBe(voll.etag);
    expect(zweit.teilAntwort.teile).toEqual(voll.teile);
    expect(lagen.length).toBeGreaterThan(1);
    expect(lagen[lagen.length - 1]).toBeNull();
    expect(lokal.getItem("centric.lesefenster")).toBe("1");
  });

  it("Review 13.12. (C) + Fix ID 74: die zusammengesetzte Sicht legt bei erlaubtem und gewähltem Merken den Offline-Stand auch kalt an, ersetzt denselben, lässt fremde Stände stehen und sperrt SI-P4/SI-P9", async () => {
    process.env.CENTRIC_TEILSPEICHERUNG = "true";
    process.env.CENTRIC_BESTAND_FENSTER = "true";
    const { token } = await neuerRaum({ rollen: ["PL", "MA"], aendern: langeHistorie });
    const vollMa = await anfrage("/api/bestand", { token: token.MA });
    const markeMa = createHash("sha256").update(`Bearer ${token.MA}`).digest("hex");
    for (const [alt, erwartet] of [[markeMa, true], ["fremde-sitzung", false], [null, true]]) {
      const ablage = new Map(alt ? [["bestand", new Response("{}", { headers: { "x-centric-sitzung": alt } })]] : []);
      const cache = { match: async (k) => ablage.get(k)?.clone(), put: async (k, a) => { ablage.set(k, a); }, delete: async (k) => ablage.delete(k) };
      vi.stubGlobal("caches", { keys: async () => ["centric-schale-x", "centric-daten-x"], open: async () => cache });
      const { SP } = await oberflaeche(token.MA, { "centric.lesefenster": "1", "centric:gemerkt": "ja" });
      await SP.lies();
      const liegt = ablage.get("bestand");
      const inhalt = await liegt.clone().json();
      expect(JSON.stringify(inhalt.bestand) === JSON.stringify(vollMa.bestand), `MA alt=${alt}`).toBe(erwartet);
      expect(liegt.headers.get("x-centric-sitzung")).toBe(alt === "fremde-sitzung" ? "fremde-sitzung" : markeMa);
    }
    /* Kaltstart ohne bestehenden centric-daten-*-Cache (nur centric-schale-hash vorhanden — exakt der Live-Befund App #140). */
    const geoeffnet = [];
    const ablageKalt = new Map();
    const cacheKalt = { match: async (k) => ablageKalt.get(k)?.clone(), put: async (k, a) => { ablageKalt.set(k, a); }, delete: async (k) => ablageKalt.delete(k) };
    vi.stubGlobal("caches", { keys: async () => ["centric-schale-abc123"], open: async (n) => { geoeffnet.push(n); return cacheKalt; } });
    const { SP: spKalt } = await oberflaeche(token.MA, { "centric.lesefenster": "1", "centric:gemerkt": "ja" });
    await spKalt.lies();
    expect(geoeffnet).toEqual(["centric-daten-abc123"]);
    expect(JSON.stringify((await ablageKalt.get("bestand").clone().json()).bestand)).toBe(JSON.stringify(vollMa.bestand));
    expect(ablageKalt.get("bestand").headers.get("x-centric-sitzung")).toBe(markeMa);
    /* SI-P9: Ohne „Zugang merken“ wird auch ein vorhandener eigener Offline-Stand nicht fortgeschrieben. */
    const ablageOhne = new Map([["bestand", new Response("{}", { headers: { "x-centric-sitzung": markeMa } })]]);
    const cacheOhne = { match: async (k) => ablageOhne.get(k)?.clone(), put: async (k, a) => { ablageOhne.set(k, a); }, delete: async (k) => ablageOhne.delete(k) };
    vi.stubGlobal("caches", { keys: async () => ["centric-schale-x", "centric-daten-x"], open: async () => cacheOhne });
    const { SP: spOhne } = await oberflaeche(token.MA, { "centric.lesefenster": "1" });
    await spOhne.lies();
    const inhaltOhne = await ablageOhne.get("bestand").clone().json();
    expect(inhaltOhne.bestand, "SI-P9: ohne centric:gemerkt bleibt bestand ungeschrieben").toBeUndefined();
    /* SI-P4/SI-P9: Rolle ohne merkenErlaubt (PL ohne 2FA) schreibt auch bei gesetztem centric:gemerkt keinen Offline-Stand. */
    const markePl = createHash("sha256").update(`Bearer ${token.PL}`).digest("hex");
    const ablagePl = new Map([["bestand", new Response("{}", { headers: { "x-centric-sitzung": markePl } })]]);
    const cachePl = { match: async (k) => ablagePl.get(k)?.clone(), put: async (k, a) => { ablagePl.set(k, a); }, delete: async (k) => ablagePl.delete(k) };
    vi.stubGlobal("caches", { keys: async () => ["centric-schale-x", "centric-daten-x"], open: async () => cachePl });
    const { SP: spPl } = await oberflaeche(token.PL, { "centric.lesefenster": "1", "centric:gemerkt": "ja" });
    await spPl.lies();
    expect((await ablagePl.get("bestand").clone().json()).bestand, "SI-P4: PL ohne 2FA darf offline nichts speichern").toBeUndefined();
    /* Kaltstart-Negativproben: ohne centric-daten-* öffnen weder PL (ohne 2FA, trotz centric:gemerkt) noch MA (ohne centric:gemerkt) einen Cache. */
    const geoeffnetPlKalt = [];
    vi.stubGlobal("caches", { keys: async () => ["centric-schale-abc123"], open: async (n) => { geoeffnetPlKalt.push(n); return cacheKalt; } });
    const { SP: spPlKalt, lokal: lokalPlKalt } = await oberflaeche(token.PL, { "centric.lesefenster": "1", "centric:gemerkt": "ja" });
    await spPlKalt.lies();
    expect(geoeffnetPlKalt, "Kaltstart PL ohne 2FA öffnet keinen centric-daten-*-Cache").toEqual([]);
    expect(lokalPlKalt.getItem("centric:gemerkt"), "SI-P4: PL-Merker wird zurückgenommen").toBeNull();
    const geoeffnetMaOhne = [];
    vi.stubGlobal("caches", { keys: async () => ["centric-schale-abc123"], open: async (n) => { geoeffnetMaOhne.push(n); return cacheKalt; } });
    const { SP: spMaOhne } = await oberflaeche(token.MA, { "centric.lesefenster": "1" });
    await spMaOhne.lies();
    expect(geoeffnetMaOhne, "Kaltstart MA ohne centric:gemerkt öffnet keinen centric-daten-*-Cache").toEqual([]);
  });
});
