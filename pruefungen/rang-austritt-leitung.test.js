/* Austritt und Status einer Leitung (und die Anonymisierung einer noch nicht ausgetretenen) ändert nur, wer über der
   Rolle steht — unabhängig von den Lohnschaltern und auf jedem Schreibweg: Voll-PUT, Teilweg, Übernahmen (Import),
   Wiederherstellen. Der Einrichtungsassistent schreibt über den Voll-PUT. Erfundene Daten, Wegwerfablage. */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pruefeRollenwechsel } from "../server/lib/rollenvergabe.mjs";
import { zusammenfuehren } from "../server/lib/rechte.mjs";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-11-05T09:00:00Z";
let wurzel, laden, daten, B, G, sitzungAnlegen;
const kopie = (x) => JSON.parse(JSON.stringify(x));
const person = (id, rolle) => ({ id, rolle, vorname: "V", nachname: `N${id}`, status: "aktiv", eintritt: "2020-01-01", austritt: null,
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], bereich: "ALLE", wochenstunden: 40, urlaubsanspruch: 30,
  qualifikationen: [], einschraenkungen: {} });
const PERSONEN = () => [person("l1", "leitung"), person("l2", "leitung"), person("p1", "planer"), person("a1", "mitarbeiter")];
function bestand() {
  return { version: 9, stand: 1, mandanten: [{
    id: "m1", name: "Haus", branche: "pflege", bundesland: "BE", einheitLabel: "Wohnbereich", status: "aktiv",
    stichtag: null, laeuftAb: null, pakete: [], matrix: null, einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
    zyklus: ["F", "-"], anker: "2026-01-05", zyklusLaenge: 2, gruppen: [], versatzTageVon: {}, zuschlaege: [],
    einstellungen: { ruhezeit: 11, maxFolge: 6 }, rollennamen: {}, briefing: [], aufgaben: [], qualifikationen: [],
    genehmigungsstufen: [], tarifwerk: null, version: 9, stand: 1, personen: PERSONEN(),
    abweichungen: {}, planstaende: {}, freigaben: {}, unterschreitungen: [], belegung: {}, therapie: {}, aushang: [],
    monatsabschluss: {}, istEingefroren: {}, standorte: [], abwesenheiten: [], krankmeldungen: [], anfragen: [],
    wuensche: [], einspruenge: [], ausschreibungen: [], selbstplanung: [], nachrichten: [], notrufe: [],
    erfassung: {}, einstempeln: {}, fahrzeiten: {}, checks: {}, ansichten: {}, kompetenzen: [], einarbeitung: [],
    aenderungen: [], bestaetigungen: [], dienstbuch: [], uebergaben: [], protokoll: [], notizen: {}, tagesnotizen: {},
    tarif: "basis", seit: "2026-01-01", preisgestaltung: {}, kontakt: "k@example.org",
  }] };
}

let nr = 0;
async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.77.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
let raumNr = 0;
async function neuerRaum() {
  const raum = `rang-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(bestand())), { durch: "Pruefung" });
  const token = {};
  for (const [id, rolle] of [["l1", "leitung"], ["p1", "planer"]])
    token[id] = (await sitzungAnlegen({ bestand: raum, name: `V N${id}`, rolle, person: id, betrieb: 0, mandantId: "m1", einheit: null }, 3600 * 1000)).token;
  return { raum, token };
}
const gespeichert = async (raum) => (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0];
const personIn = async (raum, id) => (await gespeichert(raum)).personen.find((p) => p.id === id);
const lesen = (token) => anfrage("bestand", { token });
const mit = (liste, id, f) => liste.map((p) => (p.id === id ? { ...p, ...f } : p));
function voll(token, g, fn) {
  const b = kopie(g.bestand);
  b.mandanten[0].personen = fn(b.mandanten[0].personen);
  return anfrage("bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
}

const AENDERUNGEN = [{ austritt: "2026-12-31" }, { austritt: "2026-10-01" }, { status: "inaktiv" }, { anonym: true }];

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-rang-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_TEILSPEICHERUNG = "true";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("Regel", () => {
  const alt = PERSONEN();
  const ok = (neu, v, a = alt) => pruefeRollenwechsel(a, neu, v, { heute: "2026-11-05" }).ok;
  it("Leitung: eigene und fremde Leitung gesperrt, für jede Rolle unterhalb des Betreibers", () => {
    for (const v of ["leitung", "planer", "subplaner", "mitarbeiter"])
      for (const id of ["l1", "l2"]) for (const f of AENDERUNGEN) expect(ok(mit(alt, id, f), v), `${v} ${id} ${JSON.stringify(f)}`).toBe(false);
    for (const f of AENDERUNGEN) expect(ok(mit(alt, "l2", f), "betreiber")).toBe(true);
  });
  it("Rücknahme von Austritt und Deaktivierung ist ebenso gesperrt", () => {
    const weg = mit(alt, "l2", { austritt: "2026-10-01", status: "inaktiv" });
    expect(ok(mit(weg, "l2", { austritt: null }), "planer", weg)).toBe(false);
    expect(ok(mit(weg, "l2", { status: "aktiv" }), "leitung", weg)).toBe(false);
  });
  it("Anonymisieren nach vergangenem Austritt (Löschlauf) bleibt möglich", () => {
    const weg = mit(alt, "l2", { austritt: "2026-10-01" });
    expect(ok(mit(weg, "l2", { anonym: true }), "leitung", weg)).toBe(true);
  });
  it("gleichwertige Schreibweisen und andere Felder sind keine Änderung; andere Rollen wie bisher", () => {
    const { status, austritt, ...ohne } = alt[1]; // eslint-disable-line no-unused-vars
    expect(ok([alt[0], ohne, alt[2], alt[3]], "leitung")).toBe(true);
    expect(ok(mit(alt, "l2", { austritt: "", telefon: "0" }), "leitung")).toBe(true);
    expect(ok(mit(alt, "p1", { austritt: "2026-12-31" }), "leitung")).toBe(true);
    expect(ok(mit(alt, "p1", { status: "inaktiv" }), "planer")).toBe(true);
  });
});

describe("Schreibwege", () => {
  it("Voll-PUT: Leitung und Planung abgewiesen, nichts geändert; Speichern ohne Änderung an der Leitung geht", async () => {
    const { raum, token } = await neuerRaum();
    for (const [wer, id] of [["l1", "l2"], ["l1", "l1"], ["p1", "l1"]]) for (const f of AENDERUNGEN.slice(0, 3)) {
      const r = await voll(token[wer], await lesen(token[wer]), (l) => mit(l, id, f));
      expect(r.status, `${wer} ${id} ${JSON.stringify(f)} ${JSON.stringify(r).slice(0, 200)}`).toBe(403);
    }
    for (const id of ["l1", "l2"]) expect(await personIn(raum, id)).toMatchObject({ austritt: null, status: "aktiv" });
    /* Form des Einrichtungsassistenten: alle Personen mit neuer Zugehörigkeit zurückgeschrieben. */
    const r = await voll(token.l1, await lesen(token.l1), (l) => l.map((p) => ({ ...p, zugehoerigkeit: [{ ab: "2019-01-01", einheitId: "e1" }] })));
    expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(200);
  });

  it("Teilweg: Kernfeld Personen ebenso abgewiesen", async () => {
    const { raum, token } = await neuerRaum();
    for (const wer of ["l1", "p1"]) for (const f of AENDERUNGEN.slice(0, 3)) {
      const g = await lesen(token[wer]);
      const r = await anfrage("bestand/teile", { methode: "POST", token: token[wer], rumpf: { format: 1, epoche: g.teile.epoche, durch: "Pruefung",
        kern: { personen: { basis: g.teile.versionen["kern:personen"], wert: mit(kopie(g.bestand.mandanten[0].personen), "l2", f) } }, zellen: [] } });
      expect(r.status, `${wer} ${JSON.stringify(f)} ${JSON.stringify(r).slice(0, 200)}`).toBe(403);
    }
    expect(await personIn(raum, "l2")).toMatchObject({ austritt: null, status: "aktiv" });
  });

  it("Übernahmen (Personen- und Schichtimport) laufen über dasselbe Zusammenführen", () => {
    const g = bestand();
    for (const f of AENDERUNGEN.slice(0, 3)) {
      const neu = kopie(g);
      neu.mandanten[0].personen = mit(neu.mandanten[0].personen, "l2", f);
      const r = zusammenfuehren(g, neu, { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" }, { fachpruefung: "aussen" });
      expect(r && r.verweigert, JSON.stringify(f)).toMatch(/nur, wer über dieser Rolle steht/);
    }
  });

  it("Wiederherstellen: ein Stand mit anderem Austritt einer Leitung wird nicht zurückgespielt", async () => {
    const { raum, token } = await neuerRaum();
    const s = await anfrage("sicherung", { methode: "POST", token: token.l1 });
    expect(s.status, JSON.stringify(s).slice(0, 200)).toBe(200);
    const b = (await B.bestandLesenStreng(laden(), raum)).bestand;
    b.mandanten[0].personen = mit(b.mandanten[0].personen, "l2", { austritt: "2026-10-01" });
    await B.bestandSchreiben(laden(), raum, b, { durch: "Pruefung" });
    const g = await lesen(token.l1);
    const r = await anfrage("wiederherstellen", { methode: "POST", token: token.l1, rumpf: { marke: s.marke, etag: g.etag } });
    expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(403);
    expect((await personIn(raum, "l2")).austritt).toBe("2026-10-01");
  });
});
