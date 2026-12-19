/* ==========================================================================
   Review C-3 zu P-7: Betreiber-PUT prüft Jahresvorauszahlung, Pilotrabatt und Intelligence-Buchung (400, klare Meldung,
   nichts gespeichert). Echte Handler, Wegwerfablage, synthetische Daten, kein Browser.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mitEinw } from "./hilfen/einwilligung.mjs";

const WIRT = "127.0.0.1:3000";
const RAUM = "pg-put";
let wurzel, laden, daten, starten, B, P, PS, R;
let TB;
let nr = 0;
const umgebung = {};

const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.77.${Math.floor(nr / 250) % 250 + 100}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const gespeichert = async (raum = RAUM) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "ALLE",
  status: "aktiv", geburtstag: "1980-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const betrieb = (extra = {}) => ({ id: "m1", name: "Testbetrieb (synthetisch)", status: "aktiv", tarif: "pro",
  pakete: [], preisgestaltung: {}, paketZustimmungen: [],
  einstellungen: { ruhezeit: 11 }, einheiten: [{ id: "e1", name: "WB 1" }], dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } }],
  personen: [person("l1", "leitung")], abweichungen: {}, einstempeln: {}, erfassung: {}, anfragen: [], nachrichten: [], abwesenheiten: [], ...extra });
const putMit = async (aendern) => {
  const g = await anfrage("/api/bestand", { methode: "GET", token: TB });
  expect(g.status, g.roh).toBe(200);
  const b = JSON.parse(JSON.stringify(g.bestand));
  aendern(b.mandanten[0]);
  return anfrage("/api/bestand", { methode: "PUT", token: TB, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
};

beforeAll(async () => {
  for (const k of ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_SELBSTSTART"]) umgebung[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-pg-put-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-pg-nur-zum-pruefen-0123456789";
  process.env.CENTRIC_SELBSTSTART = "true";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  starten = (await import("../server/funktionen/starten.mjs")).default;
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  B = await import("../server/lib/bestand.mjs");
  P = await import("../server/lib/preise.mjs");
  PS = await import("../server/lib/paketstand.mjs");
  R = await import("../server/lib/rechte.mjs");
  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [betrieb({ preisversion: "2026-12-11" })] }, { durch: "Pruefung" });
  const code = "PGPT-0001-0001";
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: "BE", bestand: RAUM, rolle: "betreiber", person: null, betrieb: 0,
    mandantId: null, angelegt: "2026-01-01T00:00:00.000Z" });
  const a = await anfrage("/api/anmelden", { rumpf: { zugangscode: code } });
  expect(a.token, a.roh).toBeTruthy();
  TB = a.token;
}, 120000);
afterAll(async () => {
  for (const [k, v] of Object.entries(umgebung)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});


const ZU = { von: "Leitung (synthetisch)", datum: "2027-02-20" };
const GUT = { tarif: "plus", ab: "2027-03", zustimmung: ZU, zusatzpakete: [{ monat: "2027-03", anzahl: 1, zustimmung: { von: "Leitung (synthetisch)", datum: "2027-03-02" } }] };
const pgSetzen = (pg) => putMit((m) => { m.preisgestaltung = { ...(m.preisgestaltung || {}), ...pg }; });

describe("C-3: Betreiber-PUT prüft die Vertragsangaben der Preisgestaltung (Jahresvorauszahlung, Pilotrabatt, Intelligence)", () => {
  it("gültige Angaben werden gespeichert, alles Übrige bleibt unverändert", async () => {
    const vorher = await gespeichert();
    const a = await pgSetzen({ jahresvorauszahlung: { ab: "2027-03-01" }, pilotrabatt: { nummer: 3, seit: "2027-01-05" }, intelligence: GUT });
    expect(a.status, a.roh).toBe(200);
    const m = await gespeichert();
    expect(m.preisgestaltung.jahresvorauszahlung).toEqual({ ab: "2027-03-01" });
    expect(m.preisgestaltung.pilotrabatt).toEqual({ nummer: 3, seit: "2027-01-05" });
    expect(m.preisgestaltung.intelligence).toEqual(GUT);
    expect(m.name).toBe(vorher.name);
    expect(m.tarif).toBe(vorher.tarif);
    expect(m.preisversion).toBe("2026-12-11");
  });

  it.each([
    ["Jahresvorauszahlung ohne Datum", { jahresvorauszahlung: {} }, /Jahresvorauszahlung/],
    ["Jahresvorauszahlung mit Monat statt Tag", { jahresvorauszahlung: { ab: "2027-03" } }, /Jahresvorauszahlung/],
    ["Jahresvorauszahlung mit unmöglichem Datum", { jahresvorauszahlung: { ab: "2027-02-30" } }, /Jahresvorauszahlung/],
    ["Pilotnummer 0", { pilotrabatt: { nummer: 0, seit: "2027-01-05" } }, /Pilotnummer/],
    ["Pilotnummer 11", { pilotrabatt: { nummer: 11, seit: "2027-01-05" } }, /Pilotnummer/],
    ["Pilotnummer 2,5", { pilotrabatt: { nummer: 2.5, seit: "2027-01-05" } }, /Pilotnummer/],
    ["Pilotnummer als Text", { pilotrabatt: { nummer: "3", seit: "2027-01-05" } }, /Pilotnummer/],
    ["Pilot mit falschem Datum", { pilotrabatt: { nummer: 3, seit: "05.01.2027" } }, /seit/],
    ["Intelligence ohne Zustimmung", { intelligence: { tarif: "plus", ab: "2027-03" } }, /Zustimmung/],
    ["Intelligence mit unbekanntem Tarif", { intelligence: { ...GUT, tarif: "gratis" } }, /Tarif/],
    ["Intelligence mit ungültigem Monat", { intelligence: { ...GUT, ab: "2027-13" } }, /Beginnmonat/],
    ["Zusatzpaket mit Anzahl 0", { intelligence: { ...GUT, zusatzpakete: [{ ...GUT.zusatzpakete[0], anzahl: 0 }] } }, /Zahl/],
  ])("%s: 400 mit klarer Meldung, nichts gespeichert", async (_n, pg, muster) => {
    const vorher = JSON.stringify((await gespeichert()).preisgestaltung);
    const a = await pgSetzen(pg);
    expect(a.status, a.roh).toBe(400);
    expect(a.code).toBe("PREISGESTALTUNG_UNGUELTIG");
    expect(a.text).toMatch(muster);
    expect(JSON.stringify((await gespeichert()).preisgestaltung)).toBe(vorher);
  });

  it("ein unveränderter, bereits gespeicherter Stand blockiert keine Speicherung anderer Felder", async () => {
    const a = await putMit((m) => { m.name = "Umbenannt (synthetisch)"; });
    expect(a.status, a.roh).toBe(200);
    expect((await gespeichert()).name).toBe("Umbenannt (synthetisch)");
  });

  it("zwei Betriebe im selben Raum dürfen nicht dieselbe Pilotnummer tragen", async () => {
    const g = await anfrage("/api/bestand", { methode: "GET", token: TB });
    const b = JSON.parse(JSON.stringify(g.bestand));
    b.mandanten.push({ ...JSON.parse(JSON.stringify(b.mandanten[0])), id: "m2", name: "Zweiter (synthetisch)", preisgestaltung: { pilotrabatt: { nummer: 3, seit: "2027-01-05" } } });
    const a = await anfrage("/api/bestand", { methode: "PUT", token: TB, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
    expect(a.status, a.roh).toBe(400);
    expect(a.text).toMatch(/Pilotnummer 3/);
  });

  it("rein: Pilotnummern-Prüfung und Formprüfung ohne Schreibweg", async () => {
    const { pilotNummernDoppelt, preisgestaltungVertragFehler } = await import("../server/lib/intelligence-buchung.mjs");
    expect(pilotNummernDoppelt([{ preisgestaltung: { pilotrabatt: { nummer: 1 } } }, { preisgestaltung: { pilotrabatt: { nummer: 2 } } }, {}])).toBeNull();
    expect(pilotNummernDoppelt([{ preisgestaltung: { pilotrabatt: { nummer: 4 } } }, { preisgestaltung: { pilotrabatt: { nummer: 4 } } }])).toBe(4);
    expect(preisgestaltungVertragFehler({ preisgestaltung: {} }, null)).toBeNull();
    expect(preisgestaltungVertragFehler({}, null)).toBeNull();
    expect(preisgestaltungVertragFehler({ preisgestaltung: { pilotrabatt: null } }, null)).toBeNull();
  });
});
