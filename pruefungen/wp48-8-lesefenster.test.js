/* ==========================================================================
   WP-48.8 LESEFENSTER — GET /api/bestand?von=&bis= und GET /api/bestand/monat/JJJJ-MM (Schalter CENTRIC_BESTAND_FENSTER)

   docs/acc45/WP48-TEILSPEICHERUNG.md 2.5 und 7.13. Geprüft über den echten Handler mit Dateiablage und echten Sitzungen:

   1. Schalter AUS (Vorgabe, auch „1“, „TRUE“, „yes“): von und bis ändern nichts — Status, Kopfzeilen und jedes Byte der Antwort
      gleich der Antwort ohne Parameter; /api/bestand/monat/… ist ein unbekannter Pfad (404); GET schreibt nichts.
   2. Schalter AN, Fenster: Die Sicht im Fenster ist genau die volle Sicht, gefiltert nach Monat (unabhängiges Orakel im
      Test), je Rolle und je Betrieb; Kern, Rolle, `teile.versionen` (alle Segmente) wie im vollen GET; `fenster` gesetzt;
      der ETag ist für den Voll-PUT ungültig (409, nichts geschrieben). Ungültige oder halbe Angaben → 422, nichts gelesen
      zu viel. Ohne Teilweg oder für Betreiber: der volle Bestand ohne `fenster`.
   3. Teil-PUT mit den Versionen aus dem Fensterabruf = Teil-PUT mit den Versionen aus dem vollen Abruf (Zelle außerhalb des
      Fensters, Kernfeld), Gleichstand der gespeicherten Stände.
   4. Monat nachladen: Inhalt = Monat der vollen Sicht, Versionen = die des vollen GET, Mandantentrennung, Rollen ohne
      Teilweg und ohne Schalter 404.

   Aufruf: npx vitest run pruefungen/wp48-8-lesefenster.test.js
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fensterAusAnfrage, sichtImFenster, monatAusSicht, monatGueltig, FENSTER_MAX_MONATE } from "../server/lib/lesefenster.mjs";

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
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-wp48-8-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  delete process.env.CENTRIC_BESTAND_FENSTER;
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
afterEach(() => { delete process.env.CENTRIC_BESTAND_FENSTER; process.env.CENTRIC_TEILSPEICHERUNG = "true"; });
afterAll(async () => {
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  delete process.env.CENTRIC_BESTAND_FENSTER;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

const MONATSFELDER = ["abweichungen", "erfassung", "einstempeln", "istEingefroren", "entwurfAbweichungen"];
const monatDe = (k) => { const t = String(k).split("|")[1] || ""; return /^\d{4}-\d{2}/.test(t) ? t.slice(0, 7) : null; };
/** Orakel, unabhängig von lib/lesefenster.mjs: die volle Sicht, nach Monat gefiltert. */
function orakel(sicht, von, bis) {
  const b = JSON.parse(JSON.stringify(sicht));
  for (const m of b.mandanten) for (const f of MONATSFELDER) {
    if (!m[f] || typeof m[f] !== "object") continue;
    for (const k of Object.keys(m[f])) { const mo = monatDe(k); if (mo && (mo < von || mo > bis)) delete m[f][k]; }
  }
  return b;
}
/** Orakel für `fenster.monate`: alle Monate der Monatsfelder aller Betriebe der vollen Sicht, aufsteigend. */
const monateOrakel = (sicht) => [...new Set(sicht.mandanten.flatMap((m) => MONATSFELDER.flatMap((f) => Object.keys(m[f] || {}).map(monatDe))).filter(Boolean))].sort();
const FENSTER = () => ({ von: tag(-3).slice(0, 7), bis: tag(2).slice(0, 7) });
const anzahl = (b, mid = "m1") => MONATSFELDER.reduce((s, f) => s + Object.keys(b.mandanten.find((m) => m.id === mid)[f] || {}).length, 0);

/* ----------------------------------------------------------------------- */
describe("lesefenster.mjs: reine Logik", () => {
  const P = (s) => new URLSearchParams(s);
  it("Fenster aus der Anfrage: keins, gültig, unvollständig, verkehrt, zu groß", () => {
    expect(fensterAusAnfrage(P(""))).toBeNull();
    expect(fensterAusAnfrage(P("x=1"))).toBeNull();
    expect(fensterAusAnfrage(P("von=2026-01&bis=2026-01"))).toEqual({ von: "2026-01", bis: "2026-01" });
    expect(fensterAusAnfrage(P("von=2025-11&bis=2026-02"))).toEqual({ von: "2025-11", bis: "2026-02" });
    for (const s of ["von=2026-01", "bis=2026-01", "von=&bis=", "von=2026-13&bis=2026-14", "von=2026-00&bis=2026-01", "von=2026-1&bis=2026-02",
      "von=2026-01-01&bis=2026-02", "von=2026-03&bis=2026-02", "von=abc&bis=2026-02", "von=2026-01&bis=2026-01&bis=x"])
      expect(fensterAusAnfrage(P(s)), s).toHaveProperty("fehler");
    /* Grenze der Spanne: genau 120 Monate gehen, 121 nicht. */
    expect(fensterAusAnfrage(P("von=2020-01&bis=2029-12"))).toEqual({ von: "2020-01", bis: "2029-12" });
    expect(fensterAusAnfrage(P("von=2020-01&bis=2030-01"))).toHaveProperty("fehler");
    expect(FENSTER_MAX_MONATE).toBe(120);
    expect(monatGueltig("2026-02")).toBe("2026-02");
    for (const s of ["2026-2", "2026-13", "", null, 5, "2026-02-01"]) expect(monatGueltig(s)).toBeNull();
  });

  const sicht = () => ({ rolle: "x", mandanten: [{ id: "a", name: "A", personen: [1],
    abweichungen: { "p|2026-01-31": "F", "p|2026-02-01": "N", "p|2026-02-28": "F", "p|2026-03-01": "N", "kaputt": "K", "p|keinDatum": "Z" },
    erfassung: { "p|2026-02-10": { start: "06:00" }, "p|2026-04-10": { start: "07:00" } },
    einstempeln: {}, istEingefroren: { "p|2026-05-01": { d: "F" } } },
    { id: "b", name: "B", abweichungen: { "q|2026-02-02": "F" } }] });
  it("zuschneiden: Grenzen einschließlich, Schlüssel ohne Monat bleiben, alle Betriebe, Eingabe unverändert", () => {
    const s = sicht(); const vorher = JSON.stringify(s);
    const r = sichtImFenster(s, { von: "2026-02", bis: "2026-03" });
    expect(JSON.stringify(s)).toBe(vorher);
    const a = r.mandanten[0];
    expect(Object.keys(a.abweichungen).sort()).toEqual(["kaputt", "p|2026-02-01", "p|2026-02-28", "p|2026-03-01", "p|keinDatum"].sort());
    expect(Object.keys(a.erfassung)).toEqual(["p|2026-02-10"]);
    expect(a.einstempeln).toEqual({});
    expect(a.istEingefroren).toEqual({});
    expect(a.name).toBe("A"); expect(a.personen).toEqual([1]); expect(r.rolle).toBe("x");
    expect(r.mandanten[1]).toBe(s.mandanten[1]);              // nichts zu schneiden: dasselbe Objekt
    expect(sichtImFenster(null, { von: "2026-01", bis: "2026-01" })).toBeNull();
    expect(sichtImFenster({ a: 1 }, { von: "2026-01", bis: "2026-01" })).toEqual({ a: 1 });
    /* Ein Fenster, das alles enthält, ändert nichts. */
    expect(sichtImFenster(s, { von: "2000-01", bis: "2099-12" })).toEqual(s);
    /* Ein Monat. */
    expect(Object.keys(sichtImFenster(s, { von: "2026-02", bis: "2026-02" }).mandanten[0].abweichungen).sort())
      .toEqual(["kaputt", "p|2026-02-01", "p|2026-02-28", "p|keinDatum"].sort());
  });
  it("Monat aus der Sicht: nur Einträge des Monats, nur vorhandene Felder, kein Treffer = leeres Feld", () => {
    const m = sicht().mandanten[0];
    expect(monatAusSicht(m, "2026-02")).toEqual({ abweichungen: { "p|2026-02-01": "N", "p|2026-02-28": "F" }, erfassung: { "p|2026-02-10": { start: "06:00" } },
      einstempeln: {}, istEingefroren: {} });
    expect(monatAusSicht(m, "2027-01")).toEqual({ abweichungen: {}, erfassung: {}, einstempeln: {}, istEingefroren: {} });
    expect(monatAusSicht(null, "2026-02")).toEqual({});
    expect(monatAusSicht({ abweichungen: [1] }, "2026-02")).toEqual({});
  });
});

/* ----------------------------------------------------------------------- */
describe("Schalter AUS: bisheriges Ergebnis, byte-gleich", { timeout: 300000 }, () => {
  for (const wert of [undefined, "false", "1", "TRUE", "yes", " true", "true "]) {
    it(`CENTRIC_BESTAND_FENSTER=${JSON.stringify(wert)}: von/bis und Monatspfad ohne Wirkung`, async () => {
      if (wert === undefined) delete process.env.CENTRIC_BESTAND_FENSTER; else process.env.CENTRIC_BESTAND_FENSTER = wert;
      const f = FENSTER();
      const { raum, token } = await neuerRaum({ rollen: ["LT", "MA", "BT"] });
      const vorher = await gespeichert(raum);
      for (const k of ["LT", "MA", "BT"]) {
        const ohne = await roh("/api/bestand", token[k]);
        const mit = await roh(`/api/bestand?von=${f.von}&bis=${f.bis}`, token[k]);
        const kaputt = await roh("/api/bestand?von=x&bis=y", token[k]);
        const halb = await roh("/api/bestand?von=2026-01", token[k]);
        expect(ohne.status, k).toBe(200);
        for (const x of [mit, kaputt, halb]) { expect(x.status, k).toBe(ohne.status); expect(x.kopf, k).toEqual(ohne.kopf); expect(x.text, k).toBe(ohne.text); }
        const d = JSON.parse(ohne.text);
        expect(d.fenster, k).toBeUndefined();
        expect(String(d.etag), k).toMatch(/^[0-9]+$/);
        const monat = await roh(`/api/bestand/monat/${f.von}`, token[k]);
        expect(monat.status, k).toBe(404);
        expect(JSON.parse(monat.text), k).toEqual({ fehler: "Unbekannter Pfad." });
      }
      const nachher = await gespeichert(raum);
      expect(nachher.stand).toBe(vorher.stand);
      expect(vergleichbar(nachher.bestand)).toEqual(vergleichbar(vorher.bestand));
      expect(nachher.scherben).toEqual(vorher.scherben);
    });
  }
  /* Nachtrag 13.12. (Oberfläche, 7.14): Mit Schalter trägt der volle GET für Rollen des Teilwegs zusätzlich nur
     `fensterAngebot: true` (daran erkennt die Oberfläche das Fenster); sonst Byte für Byte gleich. */
  it("Schalter an, aber ohne Parameter: dieselbe Antwort wie bei Schalter aus (Status, Kopfzeilen, Bytes; Teilweg-Rollen nur + fensterAngebot)", async () => {
    const { token } = await neuerRaum({ rollen: SCHREIBER.concat(["BR", "BT"]) });
    for (const k of SCHREIBER.concat(["BR", "BT"])) {
      delete process.env.CENTRIC_BESTAND_FENSTER;
      const aus = await roh("/api/bestand", token[k]);
      process.env.CENTRIC_BESTAND_FENSTER = "true";
      const an = await roh("/api/bestand", token[k]);
      expect(an.status, k).toBe(aus.status);
      if (SCHREIBER.includes(k)) {
        const { fensterAngebot, ...rest } = JSON.parse(an.text);
        expect(fensterAngebot, k).toBe(true);
        expect(JSON.stringify(rest), k).toBe(aus.text);
        const ohneLaenge = (h) => Object.fromEntries(Object.entries(h).filter(([n]) => n !== "content-length"));
        expect(ohneLaenge(an.kopf), k).toEqual(ohneLaenge(aus.kopf));
      } else { expect(an.kopf, k).toEqual(aus.kopf); expect(an.text, k).toBe(aus.text); }
    }
  });
  it("Die Vorgabe steht nirgends auf an: Schalterfunktion nur bei genau true", async () => {
    const S = await import("../server/lib/schalter.mjs");
    for (const [w, soll] of [[undefined, false], ["", false], ["false", false], ["1", false], ["TRUE", false], ["true ", false], ["true", true]]) {
      if (w === undefined) delete process.env.CENTRIC_BESTAND_FENSTER; else process.env.CENTRIC_BESTAND_FENSTER = w;
      expect(S.bestandFensterAn(), String(w)).toBe(soll);
    }
  });
});

/* ----------------------------------------------------------------------- */
describe("Schalter AN: Fenster", { timeout: 300000 }, () => {
  it("je Rolle und Betrieb: Sicht im Fenster = volle Sicht gefiltert; Kern, Versionen, Rolle wie im vollen GET", async () => {
    const f = FENSTER();
    const rollen = SCHREIBER.concat(WEITERE);
    const { raum, token } = await neuerRaum({ rollen });
    const vorher = await gespeichert(raum);
    for (const k of rollen) {
      const mid = ROLLEN[k].mandant || "m1";
      delete process.env.CENTRIC_BESTAND_FENSTER;
      const voll = await anfrage("/api/bestand", { token: token[k] });
      process.env.CENTRIC_BESTAND_FENSTER = "true";
      const fe = await anfrage(`/api/bestand?von=${f.von}&bis=${f.bis}`, { token: token[k] });
      expect(fe.status, k).toBe(200);
      /* Nachtrag 13.12. (Oberfläche, 7.14): `fenster.monate` nennt alle Monate der vollen Sicht (Orakel), `fensterAngebot` ist gesetzt. */
      expect(fe.fenster, k).toEqual({ ...f, monate: monateOrakel(voll.bestand) });
      expect(fe.fensterAngebot, k).toBe(true);
      expect(voll.fensterAngebot, `${k}: Schalter aus — kein Angebot`).toBeUndefined();
      expect(fe.bestand, `${k}: Sicht im Fenster`).toEqual(orakel(voll.bestand, f.von, f.bis));
      expect(fe.teile, `${k}: Versionen aller Segmente und Epoche`).toEqual(voll.teile);
      expect(fe.etag, k).toBe(`${voll.etag}-fenster`);
      for (const feld of ["rolle", "person", "betrieb", "name", "einheit", "schreiben", "inhaber", "geaendert", "durch"])
        expect(fe[feld], `${k} ${feld}`).toEqual(voll[feld]);
      /* Es ist wirklich etwas weggefallen — und nie etwas dazugekommen. */
      expect(anzahl(fe.bestand, mid), `${k}: kleiner als voll`).toBeLessThan(anzahl(voll.bestand, mid));
      expect(anzahl(fe.bestand, mid), `${k}: nicht leer`).toBeGreaterThan(0);
      for (const m of fe.bestand.mandanten) {
        const vm = voll.bestand.mandanten.find((x) => x.id === m.id);
        expect(vm, `${k}: kein fremder Betrieb dazu`).toBeTruthy();
        for (const fld of MONATSFELDER) for (const key of Object.keys(m[fld] || {})) expect(Object.prototype.hasOwnProperty.call(vm[fld] || {}, key), `${k} ${fld} ${key}`).toBe(true);
      }
    }
    const nachher = await gespeichert(raum);
    expect(nachher.stand, "GET schreibt nichts").toBe(vorher.stand);
    expect(nachher.scherben).toEqual(vorher.scherben);
    expect(vergleichbar(nachher.bestand)).toEqual(vergleichbar(vorher.bestand));
  });

  it("Mandantentrennung: ein Betrieb sieht im Fenster nichts vom anderen", async () => {
    const f = FENSTER();
    const { token } = await neuerRaum({ rollen: ["PL", "PL2"], aendern: (b) => { b.mandanten[0].personen.push(person("geheim1", "mitarbeiter", "e1")); } });
    process.env.CENTRIC_BESTAND_FENSTER = "true";
    const a2 = await anfrage(`/api/bestand?von=${f.von}&bis=${f.bis}`, { token: token.PL2 });
    expect(a2.bestand.mandanten.map((m) => m.id)).toEqual(["m2"]);
    expect(JSON.stringify(a2)).not.toContain("geheim1");
  });

  it("Fenster ohne Teilweg (Teilspeicherung aus) und für den Betreiber: der volle Bestand, kein `fenster`, gültiger ETag", async () => {
    const f = FENSTER();
    const { token } = await neuerRaum({ rollen: ["LT", "BT", "BR"] });
    process.env.CENTRIC_BESTAND_FENSTER = "true";
    for (const k of ["BT", "BR"]) {
      const voll = await roh("/api/bestand", token[k]);
      const fe = await roh(`/api/bestand?von=${f.von}&bis=${f.bis}`, token[k]);
      expect(fe.text, k).toBe(voll.text);
      expect(JSON.parse(fe.text).fenster, k).toBeUndefined();
    }
    process.env.CENTRIC_TEILSPEICHERUNG = "false";
    const voll = await roh("/api/bestand", token.LT);
    const fe = await roh(`/api/bestand?von=${f.von}&bis=${f.bis}`, token.LT);
    expect(fe.text).toBe(voll.text);
    const d = JSON.parse(fe.text);
    expect(d.fenster).toBeUndefined(); expect(d.teile).toBeUndefined(); expect(String(d.etag)).toMatch(/^[0-9]+$/);
  });

  it("ungültige oder halbe Angaben → 422 FENSTER_UNGUELTIG, auch ohne Teilweg; nichts geschrieben", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT", "MA"] });
    const vorher = await gespeichert(raum);
    process.env.CENTRIC_BESTAND_FENSTER = "true";
    for (const q of ["von=2026-01", "bis=2026-01", "von=2026-03&bis=2026-01", "von=x&bis=y", "von=2026-13&bis=2026-14", "von=2000-01&bis=2030-01", "von=&bis="])
      for (const k of ["LT", "MA"]) {
        const r = await anfrage(`/api/bestand?${q}`, { token: token[k] });
        expect(r.status, `${k} ${q}`).toBe(422);
        expect(r.code, `${k} ${q}`).toBe("FENSTER_UNGUELTIG");
        expect(r.bestand, `${k} ${q}`).toBeUndefined();
      }
    expect((await anfrage("/api/bestand?von=x", { token: token.LT })).status).toBe(422);
    expect((await gespeichert(raum)).stand).toBe(vorher.stand);
  });

  it("Voll-PUT mit dem ETag einer Fensterantwort → 409, nichts geschrieben (kein Verlust der Monate außerhalb)", async () => {
    const f = FENSTER();
    for (const k of ["LT", "PL"]) {
      const { raum, token } = await neuerRaum({ rollen: [k] });
      process.env.CENTRIC_BESTAND_FENSTER = "true";
      const fe = await anfrage(`/api/bestand?von=${f.von}&bis=${f.bis}`, { token: token[k] });
      const vorher = await gespeichert(raum);
      const aenderung = kopie(fe.bestand);
      aenderung.mandanten[0].abweichungen[`a1|${tag(1)}`] = "N";
      const put = await anfrage("/api/bestand", { methode: "PUT", token: token[k], rumpf: { bestand: aenderung, etag: fe.etag, durch: "Pruefung" } });
      expect(put.status, k).toBe(409);
      expect(String(put.etag), "die 409-Antwort trägt den gültigen Stand").toMatch(/^[0-9]+$/);
      const nachher = await gespeichert(raum);
      expect(nachher.stand, k).toBe(vorher.stand);
      expect(vergleichbar(nachher.bestand), k).toEqual(vergleichbar(vorher.bestand));
      /* Ein Voll-PUT desselben Inhalts mit dem Stand des vollen GET bleibt erlaubt und unverändert (Rückfall). */
      delete process.env.CENTRIC_BESTAND_FENSTER;
      const voll = await anfrage("/api/bestand", { token: token[k] });
      expect(String(voll.etag)).toMatch(/^[0-9]+$/);
      const v = kopie(voll.bestand); v.mandanten[0].abweichungen[`a1|${tag(1)}`] = "N";
      expect((await anfrage("/api/bestand", { methode: "PUT", token: token[k], rumpf: { bestand: v, etag: voll.etag, durch: "Pruefung" } })).status, k).toBe(200);
    }
  });

  it("Teil-PUT mit den Versionen aus dem Fensterabruf = Teil-PUT mit den Versionen aus dem vollen Abruf (Zelle außerhalb des Fensters, Kernfeld, Zelle im Fenster)", async () => {
    const f = FENSTER();
    const delta = (g, extra = {}) => ({ format: 1, epoche: g.teile.epoche, durch: "Pruefung",
      kern: { einstellungen: { basis: g.teile.versionen["kern:einstellungen"], wert: { ...g.bestand.mandanten[0].einstellungen, ruhezeit: 12 } } },
      zellen: [{ feld: "abweichungen", k: `a1|${tag(35)}`, alt: null, neu: "F" },        // außerhalb des Fensters, noch leer
        { feld: "abweichungen", k: `a1|${tag(-3)}`, alt: g.bestand.mandanten[0].abweichungen[`a1|${tag(-3)}`] ?? null, neu: "N" }], ...extra });
    const A = await neuerRaum({ rollen: ["PL"] });
    const Bv = await neuerRaum({ rollen: ["PL"] });
    process.env.CENTRIC_BESTAND_FENSTER = "true";
    const gA = await anfrage(`/api/bestand?von=${f.von}&bis=${f.bis}`, { token: A.token.PL });
    delete process.env.CENTRIC_BESTAND_FENSTER;
    const gB = await anfrage("/api/bestand", { token: Bv.token.PL });
    expect(gA.fenster).toMatchObject(f);
    expect(gA.bestand.mandanten[0].abweichungen[`a1|${tag(35)}`], "die Zelle liegt außerhalb des Fensters").toBeUndefined();
    const tA = await anfrage("/api/bestand/teile", { methode: "POST", token: A.token.PL, rumpf: delta(gA) });
    const tB = await anfrage("/api/bestand/teile", { methode: "POST", token: Bv.token.PL, rumpf: delta(gB) });
    expect(tA.status, JSON.stringify(tA).slice(0, 300)).toBe(200);
    expect(tB.status).toBe(200);
    expect(tA.versionen).toEqual(tB.versionen);
    const nA = await gespeichert(A.raum), nB = await gespeichert(Bv.raum);
    expect(nA.scherben).toEqual(nB.scherben);
    expect(vergleichbar(nA.bestand)).toEqual(vergleichbar(nB.bestand));
    const m = nA.bestand.mandanten[0];
    expect(m.abweichungen[`a1|${tag(35)}`]).toBe("F");
    expect(m.abweichungen[`b1|${tag(40)}`], "Zellen außerhalb des Fensters bleiben erhalten").toBeDefined();
    expect(m.einstellungen.ruhezeit).toBe(12);
  });

  it("Konflikt außerhalb des Fensters wird erkannt: fremde Änderung der Zelle → 409 TEILE_KONFLIKT", async () => {
    const f = FENSTER();
    const { raum, token } = await neuerRaum({ rollen: ["PL", "LT"] });
    process.env.CENTRIC_BESTAND_FENSTER = "true";
    const gP = await anfrage(`/api/bestand?von=${f.von}&bis=${f.bis}`, { token: token.PL });
    const gL = await anfrage("/api/bestand", { token: token.LT });
    const z = `a1|${tag(35)}`;
    const alt = gL.bestand.mandanten[0].abweichungen[z] ?? null;   // leer — die Planung kennt die Zelle im Fenster nicht und erwartet dasselbe
    expect((await anfrage("/api/bestand/teile", { methode: "POST", token: token.LT, rumpf: { format: 1, epoche: gL.teile.epoche, durch: "L",
      zellen: [{ feld: "abweichungen", k: z, alt, neu: "F" }] } })).status).toBe(200);
    /* Die Planung erwartet „leer“ — der Server hat inzwischen den Stand der Leitung. */
    const t = await anfrage("/api/bestand/teile", { methode: "POST", token: token.PL, rumpf: { format: 1, epoche: gP.teile.epoche, durch: "P",
      zellen: [{ feld: "abweichungen", k: z, alt, neu: "N" }] } });
    expect(t.status).toBe(409);
    expect(t.code).toBe("TEILE_KONFLIKT");
    expect((await gespeichert(raum)).bestand.mandanten[0].abweichungen[z]).toBe("F");
  });
});

/* ----------------------------------------------------------------------- */
describe("Schalter AN: Monat nachladen", { timeout: 300000 }, () => {
  it("je Rolle: Inhalt = Monat der vollen Sicht, Versionen = die des vollen GET, nichts darüber", async () => {
    const rollen = SCHREIBER.concat(WEITERE);
    const { raum, token } = await neuerRaum({ rollen });
    const vorher = await gespeichert(raum);
    for (const k of rollen) {
      const mid = ROLLEN[k].mandant || "m1";
      for (const monat of [tag(-40).slice(0, 7), tag(-3).slice(0, 7), tag(40).slice(0, 7), "2031-05"]) {
        delete process.env.CENTRIC_BESTAND_FENSTER;
        const voll = await anfrage("/api/bestand", { token: token[k] });
        process.env.CENTRIC_BESTAND_FENSTER = "true";
        const r = await anfrage(`/api/bestand/monat/${monat}`, { token: token[k] });
        expect(r.status, `${k} ${monat}`).toBe(200);
        expect(r.monat).toBe(monat); expect(r.mandantId, k).toBe(mid); expect(r.epoche, k).toBe(voll.teile.epoche);
        const o = orakel(voll.bestand, monat, monat).mandanten.find((m) => m.id === mid);
        const soll = {};
        for (const fld of MONATSFELDER) if (o[fld] && typeof o[fld] === "object") {
          const teil = Object.fromEntries(Object.entries(voll.bestand.mandanten.find((m) => m.id === mid)[fld]).filter(([key]) => monatDe(key) === monat));
          soll[fld] = teil;
        }
        expect(r.felder, `${k} ${monat}: Felder`).toEqual(soll);
        expect(r.versionen, `${k} ${monat}: genau ein Segment`).toEqual({ [`${mid}::${monat}`]: voll.teile.versionen[`${mid}::${monat}`] ?? r.versionen[`${mid}::${monat}`] });
        if (voll.teile.versionen[`${mid}::${monat}`]) expect(r.versionen[`${mid}::${monat}`], `${k} ${monat}: Version`).toBe(voll.teile.versionen[`${mid}::${monat}`]);
        expect(r.bestand, `${k}: kein Bestand`).toBeUndefined();
        expect(JSON.stringify(r), `${k}: nichts anderer Betriebe`).not.toContain(mid === "m1" ? "Haus 2" : '"Haus"');
      }
    }
    const nachher = await gespeichert(raum);
    expect(nachher.stand, "GET schreibt nichts").toBe(vorher.stand);
    expect(vergleichbar(nachher.bestand)).toEqual(vergleichbar(vorher.bestand));
  });

  it("die Beschäftigte sieht nie mehr als die Leitung (Schlüssel und Felder), die Versionen sind die der Sicht", async () => {
    const { token } = await neuerRaum({ rollen: ["MA", "LT"] });
    process.env.CENTRIC_BESTAND_FENSTER = "true";
    for (const monat of [tag(-3).slice(0, 7), tag(-40).slice(0, 7)]) {
      const ma = await anfrage(`/api/bestand/monat/${monat}`, { token: token.MA });
      const lt = await anfrage(`/api/bestand/monat/${monat}`, { token: token.LT });
      for (const fld of Object.keys(ma.felder))
        for (const key of Object.keys(ma.felder[fld])) expect(Object.prototype.hasOwnProperty.call(lt.felder[fld] || {}, key), `${monat} ${fld} ${key}`).toBe(true);
      expect(Object.keys(ma.versionen)).toEqual(Object.keys(lt.versionen));
    }
  });

  it("nicht verfügbar: Betreiber, ohne Teilspeicherung, Betriebsrat (kein Schreibumfang) → 404 FENSTER_NICHT_VERFUEGBAR; ohne Sitzung 401; falscher Monat → 404 Pfad", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT", "BT", "BR"] });
    process.env.CENTRIC_BESTAND_FENSTER = "true";
    const monat = tag(-3).slice(0, 7);
    for (const k of ["BT", "BR"]) {
      const r = await anfrage(`/api/bestand/monat/${monat}`, { token: token[k] });
      expect(r.status, k).toBe(404); expect(r.code, k).toBe("FENSTER_NICHT_VERFUEGBAR");
    }
    process.env.CENTRIC_TEILSPEICHERUNG = "false";
    const o = await anfrage(`/api/bestand/monat/${monat}`, { token: token.LT });
    expect(o.status).toBe(404); expect(o.code).toBe("FENSTER_NICHT_VERFUEGBAR");
    process.env.CENTRIC_TEILSPEICHERUNG = "true";
    expect((await anfrage(`/api/bestand/monat/${monat}`)).status).toBe(401);
    for (const m of ["2026-13", "2026-00", "2026-1", "2026-01-05", "abc", "2026-01/x"]) {
      const r = await anfrage(`/api/bestand/monat/${m}`, { token: token.LT });
      expect(r.status, m).toBe(404); expect(r.fehler, m).toBe("Unbekannter Pfad.");
    }
    /* Nur lesen: POST auf den Monatspfad ist kein Weg. */
    const p = await anfrage(`/api/bestand/monat/${monat}`, { methode: "POST", token: token.LT, rumpf: {} });
    expect(p.status).toBe(404);
    expect((await gespeichert(raum)).bestand.mandanten[0].abweichungen[`a1|${tag(-3)}`]).toBeDefined();
  });

  it("ein Raum ohne Bestand: 404 statt eines leeren Monats", async () => {
    const raum = "wp48-8-leer";
    const { token } = await sitzungAnlegen({ bestand: raum, name: "L", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" }, 3600000);
    process.env.CENTRIC_BESTAND_FENSTER = "true";
    const r = await anfrage(`/api/bestand/monat/${tag(0).slice(0, 7)}`, { token });
    expect([404, 401, 403]).toContain(r.status);
    expect(r.felder).toBeUndefined();
  });
});
