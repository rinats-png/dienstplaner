/* ==========================================================================
   W167 (Analyse): Löschen einer Dienstart, die noch verwendet wird, per API ohne Oberfläche.
   Oberfläche (src/app/aktionen/plan.js loescheDienstart): sperrt, solange zyklus.tage oder IRGENDEINE Abweichung (auch
   vergangene) die Dienstart nennt, und bei Schichtmodellen.
   Server, beide Wege (Voll-PUT und Teilweg), für jede Rolle mit org.edit oder pattern.edit:
   - server/lib/schutzdurchsetzung.mjs:501-520 (N1, 8821c9d1, schon in ALT 5a1dca7b): Zyklus des Betriebs und Abweichungen
     ab heute; Antwort 403 „Die Dienstart „…“ wird noch verwendet (…)“ ohne Code, über rechte.mjs:2198.
   - server/lib/schichtzuordnung.mjs:279-288 und :309-315: Schichtmodelle und Fassungen, 403 SCHICHTMODELL_DIENSTART_VERWENDET.
   Die Annahme aus W166 („der Server prüft nur Schichtmodelle“) war falsch. Eine Löschung per API ist nicht möglich,
   außer wenn die Dienstart NUR in vergangenen Abweichungen steht (Server: tag < heute zählt nicht). Das ist der eine
   Unterschied zur Oberfläche; fachlich offen (historische Pläne), deshalb nur benannt und hier gepinnt, kein Codefix.
   W173 (Betreiberentscheidung F27, 2026-12-05 07:00): Der Server lehnt auch dann ab — wie die Oberfläche zählt JEDE
   Abweichung, auch vergangene. Eigener Code DIENSTART_VERWENDET und die Liste der Bezüge (Schichtfolge, Einteilungen mit
   Person und Tag) in der Antwort, auf beiden Wegen (Voll-PUT und Teilweg). Eine Archivierung oder Deaktivierung von
   Dienstarten gibt es nicht (gemeldet, nicht gebaut); die Absage sagt, dass die Dienstart bleibt.
   Dieser Test belegt den Stand über HTTP (Rollen, Mandant, Teilweg); die Bibliothek prüft nachpruefung-wp11 (N1).
   Harness wie pruefungen/imp6-mehrfachmodelle.test.js (Raum in einem Temp-Ordner, nur synthetische Daten).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import * as L from "../server/lib/schichtzuordnung.mjs";   // plusTage (Harness)
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";
import { imWirkungsRaum } from "../server/lib/wirkungsraum.mjs";

/** S nur in einer künftigen Abweichung, V nur in einer vergangenen, X nirgends; F im Zyklus des Betriebs. */
function vorbereiten(b) {
  for (const m of b.mandanten) {
    m.dienstarten = [...m.dienstarten, { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30 },
      { id: "V", kurz: "V", name: "Vormals", start: "09:00", ende: "17:00", pause: 30 },
      { id: "X", kurz: "X", name: "Extra", start: "08:00", ende: "12:00", pause: 0 }];
    m.abweichungen = { [`m0|${M2}`]: "S", "m0|2026-01-07": "V" };
  }
  return b;
}

const WIRT = "127.0.0.1:3000";
let wurzel, laden, daten, imp, B, G, sitzungAnlegen, spur;
const kopie = (x) => JSON.parse(JSON.stringify(x));

const HEUTE = heuteBerlin();
const plus = (s, n) => L.plusTage(s, n);
/** Erster Tag des n-ten Folgemonats. */
const monat = (n) => new Date(Date.UTC(Number(HEUTE.slice(0, 4)), Number(HEUTE.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 10);
const M1 = monat(1), M2 = monat(2), M3 = monat(3);

let nr = 0;
async function anfrage(pfad, { methode = "GET", rumpf, token, handler } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.78.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  /* W71 (Opus zur Raumbindung): wie server.mjs je Anfrage ein Kontext für den Raum der Planwirkung (wirkungsraum.mjs). */
  const a = await imWirkungsRaum(null, () => (handler || daten)(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: typeof rumpf === "string" ? rumpf : JSON.stringify(rumpf || {}) }) }), {}));
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}

const ROLLEN = {
  LT: { rolle: "leitung", person: "l1" },
  KU: { rolle: "kunde", person: null },
  PL: { rolle: "planer", person: "p1" },
  SV: { rolle: "subplaner", person: "s1", einheit: "e1" },
  MA: { rolle: "mitarbeiter", person: "m0" },
  MA_EIGEN: { rolle: "mitarbeiter", person: "a1" },
  BR: { rolle: "betriebsrat", person: "r1" },
  BT: { rolle: "betreiber", person: null },
  DL: { rolle: "leitung", person: "l1", demo: true },
  DP: { rolle: "planer", person: "p1", demo: true },
  LT2: { rolle: "leitung", person: "l1", betrieb: 1, mandant: "m2" },
};
const ERLAUBT = ["LT", "KU", "PL"];
const NICHT = ["SV", "MA", "MA_EIGEN", "BR"];
const MARKE = "MODELLNAME-GEHEIM-4711";
const STEMPEL = { geaendertAm: "2026-06-01T10:00:00.000Z", geaendertVon: "l1", version: 2 };

const person = (id, rolle, einheit, extra = {}) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: einheit,
  status: "aktiv", geburtstag: "1980-01-01", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }],
  telefon: "0", email: `${id}@example.org`, personalnummer: `PN-${id}`, ...extra });
const MODELLE = () => [{ id: "tag", name: MARKE, tage: ["F", "F", "-"], ...STEMPEL }, { id: "nacht", name: "Nacht", tage: ["N", "N", "-", "-"], ...STEMPEL }];
const ZUORDNUNGEN_A1 = () => [{ id: "a1-alt", modellId: "betrieb", gueltigAb: null, gueltigBis: "2026-06-30", ...STEMPEL },
  { id: "a1-tag", modellId: "tag", gueltigAb: "2026-07-01", gueltigBis: null, versatz: 0, ...STEMPEL }];

function bestand({ mit = true, freigegeben = [], abgeschlossen = [] } = {}) {
  const einheiten = [{ id: "e1", name: "WB 1", versatzTage: 0 }, { id: "e2", name: "WB 2", versatzTage: 0 }];
  const betrieb = (id, name) => ({
    id, name, branche: "pflege", bundesland: "BE", einheitLabel: "Wohnbereich", status: "aktiv", stichtag: null, laeuftAb: null, pakete: [], matrix: null,
    einheiten: kopie(einheiten), dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }, { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30 }],
    zyklus: { wochen: 1, tage: ["F", "F", "-", "F", "F", "-", "-"], vorlage: null }, anker: "2026-01-05",
    zuschlaege: [], einstellungen: { ruhezeit: 11, maxFolge: 6 }, rollennamen: {}, briefing: [], aufgaben: [], qualifikationen: [],
    genehmigungsstufen: [], tarifwerk: null, version: 9, stand: 1,
    personen: [person("m0", "mitarbeiter", "e1"), person("a1", "mitarbeiter", "e1", mit ? { schichtmodellZuordnungen: ZUORDNUNGEN_A1() } : {}),
      person("r1", "betriebsrat", "ALLE"), person("s1", "subplaner", "e1"), person("p1", "planer", "ALLE"), person("l1", "leitung", "ALLE")],
    abweichungen: {}, planstaende: {}, freigaben: Object.fromEntries(freigegeben.map((m) => [m, { am: "2026-11-01T00:00:00.000Z", wer: "l1" }])),
    unterschreitungen: [], belegung: {}, therapie: {}, aushang: [],
    monatsabschluss: Object.fromEntries(abgeschlossen.map((m) => [m, { abgeschlossen: true, am: "2026-11-01T00:00:00.000Z", wer: "l1", verlauf: [] }])),
    istEingefroren: {}, standorte: [], abwesenheiten: [], krankmeldungen: [], anfragen: [], wuensche: [], einspruenge: [], ausschreibungen: [],
    selbstplanung: [], nachrichten: [], notrufe: [], erfassung: {}, einstempeln: {}, fahrzeiten: {}, checks: {}, ansichten: {},
    kompetenzen: [], einarbeitung: [], aenderungen: [], bestaetigungen: [], dienstbuch: [], uebergaben: [], protokoll: [],
    notizen: {}, tagesnotizen: {}, tarif: "pro", seit: "2026-01-01", preisgestaltung: {}, kontakt: "k@example.org",
    ...(mit ? { schichtmodelle: MODELLE() } : {}),
  });
  return { version: 9, stand: 1, mandanten: [betrieb("m1", "Haus"), betrieb("m2", "Haus 2")] };
}

let raumNr = 0;
async function neuerRaum({ rollen = Object.keys(ROLLEN), ...opt } = {}) {
  const raum = `imp6-mm-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(vorbereiten(bestand({ mit: false, ...opt })))), { durch: "Pruefung" });
  const token = {};
  for (const k of rollen) {
    const r = ROLLEN[k];
    token[k] = (await sitzungAnlegen({ bestand: raum, name: `V N${r.person}`, rolle: r.rolle, person: r.person, betrieb: r.betrieb || 0,
      mandantId: r.mandant || "m1", einheit: r.einheit || null, ...(r.demo ? { demo: true } : {}) }, 2 * 3600 * 1000)).token;
  }
  return { raum, token };
}
async function gespeichert(raum) {
  const g = await B.bestandLesenStreng(laden(), raum);
  const m1 = g.bestand.mandanten.find((m) => m.id === "m1");
  return { bestand: g.bestand, m1, m2: g.bestand.mandanten.find((m) => m.id === "m2"), a1: m1.personen.find((p) => p.id === "a1") };
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-imp6-mm-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  delete process.env.CENTRIC_IMPORT_AKTIV;
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  spur = () => getStore({ name: "centric-spur" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  imp = (await import("../server/funktionen/import.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
});
afterAll(async () => {
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

async function schreibeAls(token, k, aendern, { roh } = {}) {
  const g = await anfrage("/api/bestand", { token: token[k] });
  expect(g.status, `${k}: Lesen`).toBe(200);
  const rumpf = { bestand: kopie(g.bestand), etag: g.etag, durch: "Pruefung" };
  const m = rumpf.bestand.mandanten.find((x) => x.id === (ROLLEN[k].mandant || "m1"));
  aendern(m, rumpf);
  return anfrage("/api/bestand", { methode: "PUT", token: token[k], rumpf: roh ? roh(rumpf) : rumpf });
}
const ohne = (id) => (m) => { m.dienstarten = m.dienstarten.filter((d) => d.id !== id); };
const ABGEWIESEN = (name, wo) => new RegExp(`^Die Dienstart „${name}" wird noch verwendet \\(${wo}`);

describe("W167: verwendete Dienstart per API löschen (Stand belegt)", () => {
  for (const k of ERLAUBT) {
    it(`${k}: Dienstart im Zyklus des Betriebs (F): 403 „wird noch verwendet (Schichtfolge)“, nichts gespeichert`, async () => {
      const { raum, token } = await neuerRaum({ rollen: [k] });
      const vorher = await gespeichert(raum);
      const a = await schreibeAls(token, k, ohne("F"));
      expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(403);
      expect(String(a.text)).toMatch(ABGEWIESEN("Früh", "Schichtfolge\\)"));
      expect((await gespeichert(raum)).bestand).toEqual(vorher.bestand);
    });
  }
  it("Dienstart in einer künftigen Abweichung (S): 403 mit Person und Tag", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT"] });
    const vorher = await gespeichert(raum);
    const a = await schreibeAls(token, "LT", ohne("S"));
    expect(a.status).toBe(403);
    expect(String(a.text)).toMatch(ABGEWIESEN("Spät", `V Nm0, ${M2}\\)`));
    expect((await gespeichert(raum)).bestand).toEqual(vorher.bestand);
  });
  it("W173 (F27): nur in einer vergangenen Abweichung (V): 403 DIENSTART_VERWENDET wie die Oberfläche, mit Bezug; nichts gespeichert", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT"] });
    const vorher = await gespeichert(raum);
    const a = await schreibeAls(token, "LT", ohne("V"));
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(403);
    expect(a.code).toBe("DIENSTART_VERWENDET");
    expect(String(a.text)).toMatch(ABGEWIESEN("Vormals", "V Nm0, 2026-01-07, vergangen\\)"));
    expect(String(a.text)).toMatch(/bleibt bestehen/);
    expect(a.bezuege).toEqual([{ art: "einteilung", personId: "m0", tag: "2026-01-07" }]);
    const g = await gespeichert(raum);
    expect(g.bestand).toEqual(vorher.bestand);
    /* Keine Folge als „frei“: der vergangene Dienst bleibt samt seiner Dienstart. */
    expect(g.m1.abweichungen["m0|2026-01-07"]).toBe("V");
    expect(g.m1.dienstarten.some((d) => d.id === "V")).toBe(true);
  });
  it("W189 (F31 b): vergangene Abweichung und Dienstart im selben PUT löschen: dieselbe Absage, nichts gespeichert", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT"] });
    const vorher = await gespeichert(raum);
    const a = await schreibeAls(token, "LT", (m) => { ohne("V")(m); delete m.abweichungen["m0|2026-01-07"]; });
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(403);
    expect(a.code).toBe("DIENSTART_VERWENDET");
    expect(a.bezuege).toEqual([{ art: "einteilung", personId: "m0", tag: "2026-01-07" }]);
    const g = await gespeichert(raum);
    expect(g.bestand).toEqual(vorher.bestand);
    expect(g.m1.abweichungen["m0|2026-01-07"]).toBe("V");
  });
  it("W189 (F31 b): dasselbe auf dem Teilweg (Zelle löschen und kern:dienstarten in einer Übermittlung)", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT"] });
    const vorher = await gespeichert(raum);
    const g = await anfrage("/api/bestand", { token: token.LT });
    const m = kopie(g.bestand.mandanten[0]); ohne("V")(m);
    const t = await anfrage("/api/bestand/teile", { methode: "POST", token: token.LT, rumpf: { format: 1, epoche: g.teile.epoche, durch: "Pruefung",
      kern: { dienstarten: { basis: g.teile.versionen["kern:dienstarten"], wert: m.dienstarten } },
      zellen: [{ feld: "abweichungen", k: "m0|2026-01-07", alt: "V", neu: null }] } });
    expect(t.status, JSON.stringify(t).slice(0, 300)).toBe(403);
    expect(t.code).toBe("DIENSTART_VERWENDET");
    expect((await gespeichert(raum)).bestand).toEqual(vorher.bestand);
  });
  it("W173 (F27): Teilweg, nur vergangene Abweichung (V): dieselbe Absage mit Code und Bezügen", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT"] });
    const vorher = await gespeichert(raum);
    const g = await anfrage("/api/bestand", { token: token.LT });
    const m = kopie(g.bestand.mandanten[0]); ohne("V")(m);
    const t = await anfrage("/api/bestand/teile", { methode: "POST", token: token.LT, rumpf: { format: 1, epoche: g.teile.epoche, durch: "Pruefung",
      kern: { dienstarten: { basis: g.teile.versionen["kern:dienstarten"], wert: m.dienstarten } } } });
    expect(t.status, JSON.stringify(t).slice(0, 300)).toBe(403);
    expect(t.code).toBe("DIENSTART_VERWENDET");
    expect(t.bezuege).toEqual([{ art: "einteilung", personId: "m0", tag: "2026-01-07" }]);
    expect((await gespeichert(raum)).bestand).toEqual(vorher.bestand);
  });
  it("W173 (F27): Schichtfolge und künftige Einteilung: Code und Bezüge auch dort (Schichtfolge zuerst)", async () => {
    const { token } = await neuerRaum({ rollen: ["LT"] });
    const a = await schreibeAls(token, "LT", ohne("F"));
    expect(a.code).toBe("DIENSTART_VERWENDET");
    expect(a.bezuege[0]).toEqual({ art: "schichtfolge" });
    const b = await schreibeAls(token, "LT", ohne("S"));
    expect(b.code).toBe("DIENSTART_VERWENDET");
    expect(b.bezuege).toEqual([{ art: "einteilung", personId: "m0", tag: M2 }]);
  });
  it("unbenutzte Dienstart (X) lässt sich löschen; Bezug und Löschung im selben Schritt ebenfalls", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT"] });
    const a = await schreibeAls(token, "LT", ohne("X"));
    expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
    const b = await schreibeAls(token, "LT", (m) => { ohne("S")(m); delete m.abweichungen[`m0|${M2}`]; });
    expect(b.status, JSON.stringify(b).slice(0, 300)).toBe(200);
    expect((await gespeichert(raum)).m1.dienstarten.map((d) => d.id)).toEqual(["F", "N", "V"]);
  });
  it("ohne org.edit/pattern.edit: 403 schon an der Rollenprüfung", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["SV", "BR"] });
    const vorher = await gespeichert(raum);
    for (const k of ["SV", "BR"]) {
      const a = await schreibeAls(token, k, ohne("X"));
      expect(a.status, k).toBe(403);
      expect(String(a.text), k).not.toMatch(/wird noch verwendet/);
    }
    expect((await gespeichert(raum)).bestand).toEqual(vorher.bestand);
  });
  it("Leitung des zweiten Betriebs: dieselbe Sperre in ihrem Betrieb; nichts gespeichert", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT2"] });
    const vorher = await gespeichert(raum);
    const a = await schreibeAls(token, "LT2", ohne("F"));
    expect(a.status).toBe(403);
    expect(String(a.text)).toMatch(ABGEWIESEN("Früh", "Schichtfolge\\)"));
    expect((await gespeichert(raum)).bestand).toEqual(vorher.bestand);
  });
  it("Teilweg (kern:dienstarten): dieselbe Sperre wie der Voll-PUT", async () => {
    const { raum, token } = await neuerRaum({ rollen: ["LT"] });
    const vorher = await gespeichert(raum);
    const g = await anfrage("/api/bestand", { token: token.LT });
    expect(g.teile).toBeTruthy();
    const m = kopie(g.bestand.mandanten[0]); ohne("F")(m);
    const t = await anfrage("/api/bestand/teile", { methode: "POST", token: token.LT, rumpf: { format: 1, epoche: g.teile.epoche, durch: "Pruefung",
      kern: { dienstarten: { basis: g.teile.versionen["kern:dienstarten"], wert: m.dienstarten } } } });
    expect(t.status, JSON.stringify(t).slice(0, 300)).toBe(403);
    expect(String(t.text)).toMatch(ABGEWIESEN("Früh", "Schichtfolge\\)"));
    expect((await gespeichert(raum)).bestand).toEqual(vorher.bestand);
  });
  it("SI-08: weitere Referenzen sperren das Löschen mit DIENSTART_VERWENDET (ohne archivierbar); geschlossene sperren nicht", async () => {
    const { fachpruefungUebermittlung } = await import("../server/lib/schutzdurchsetzung.mjs");
    const basis = () => vorbereiten(bestand({ mit: false })).mandanten[0];
    const faelle = [
      ["einheitBedarf", (m) => { m.einheiten[0].bedarf = { X: { mo_do: 0, fr: 0, sa: 0, so: 0 } }; }],
      ["ausschreibung", (m) => { m.ausschreibungen = [{ id: "au1", datum: M2, dienstId: "X", status: "offen" }]; }],
      ["selbstplanung", (m) => { m.selbstplanung = [{ id: "sp1", monat: M2.slice(0, 7), status: "offen", eintraege: [{ personId: "m0", datum: M2, dienstId: "X" }] }]; }],
      ["anfrage", (m) => { m.anfragen = [{ id: "an1", typ: "einsatz", status: "offen", von: M2, dienstId: "X" }]; }],
      ["einsatzortAm", (m) => { m.einsatzortAm = { [`m0|${M2}`]: { ortModus: "standort", dienstId: "X" } }; }],
      ["aufgabe", (m) => { m.aufgaben = [{ id: "af1", name: "Schichtleitung", dienstarten: ["X"] }]; }],
      ["kompetenz", (m) => { m.kompetenzen = [{ id: "ko1", name: "Anlage A", pflichtFuer: ["X"] }]; }],
    ];
    for (const [art, setzen] of faelle) {
      const altM = basis();
      setzen(altM);
      const neuM = kopie(altM);
      ohne("X")(neuM);
      const erg = fachpruefungUebermittlung(altM, neuM, HEUTE);
      expect(erg, art).toBeTruthy();
      expect(erg.code, art).toBe("DIENSTART_VERWENDET");
      expect(erg.archivierbar, art).toBeUndefined();
      expect(erg.bezuege[0].art, art).toBe(art);
    }
    const geschlossenAlt = basis();
    geschlossenAlt.ausschreibungen = [{ id: "au2", datum: M2, dienstId: "X", status: "zurueckgezogen" }];
    geschlossenAlt.selbstplanung = [{ id: "sp2", monat: M2.slice(0, 7), status: "geschlossen", eintraege: [{ personId: "m0", datum: M2, dienstId: "X" }] }];
    geschlossenAlt.anfragen = [{ id: "an2", typ: "einsatz", status: "abgelehnt", von: M2, dienstId: "X" }];
    const geschlossenNeu = kopie(geschlossenAlt);
    ohne("X")(geschlossenNeu);
    expect(fachpruefungUebermittlung(geschlossenAlt, geschlossenNeu, HEUTE)).toBeNull();
  });
});
