/* ==========================================================================
   W198 Teil 1 (F31 b, Einschaltvoraussetzung von CENTRIC_PLAN_NACHTRAG): das Nachtragsprotokoll `planNachtraege` in den
   Datenschutzwegen — Aufbewahrung/Löschlauf (Frist der Plandaten, tagesgenau auch im Grenzmonat), Anonymisierung
   ausgeschiedener Personen (Grund geht, Codes bleiben pseudonym; auch beim Nachspielen des Löschbuchs und bei der
   Einzelanonymisierung über das Speichern), Auskunft nach Art. 15 (eigene Zellen; fremde Gründe nicht, Art. 15 Abs. 4).
   Ohne das Feld (Schalter aus): Vorschau, Bericht, Löschlauf und Auskunft bytegleich.
   Nur synthetische Daten, Temp-Ordner.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { plusTage } from "../server/lib/schichtmodell-kern.mjs";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";
import { imWirkungsRaum } from "../server/lib/wirkungsraum.mjs";
import { nachtraegeKuerzen, nachtraegeFuerAuskunft, NACHTRAG_FELD } from "../server/lib/plan-nachtrag-daten.mjs";
import { NACHTRAG_FELD as FELD_ALT } from "../server/lib/plan-nachtrag.mjs";
import { vorschau, raeumen } from "../server/lib/aufbewahrung.mjs";
import { auskunftBauen } from "../server/lib/auskunft.mjs";

const kopie = (x) => JSON.parse(JSON.stringify(x));
const E = (k, extra = {}) => ({ am: "2026-12-01T10:00:00.000Z", von: "l1", k, alt: "F", neu: "-", grund: "Tausch mit Frau Muster (erfunden)", ...extra });

describe("Bibliothek", () => {
  it("ein Feldname für beide Module", () => { expect(NACHTRAG_FELD).toBe(FELD_ALT); });
  it("Frist tagesgenau nach dem Tag der Zelle (Grenzmonat), unlesbare Einträge bleiben, anonymisierte verlieren den Grund", () => {
    const liste = [E("m0|2027-01-14"), E("m0|2027-01-15"), E("m0|2027-01-31"), { kaputt: true }, E("m9|2028-03-01"), E("m0|kein-tag")];
    const r = nachtraegeKuerzen(liste, { stichtag: "2027-01-15", anonym: new Set(["m9"]) });
    expect([r.entfernt, r.geleert]).toEqual([1, 1]);
    expect(r.liste.map((e) => e.k)).toEqual(["m0|2027-01-15", "m0|2027-01-31", undefined, "m9|2028-03-01", "m0|kein-tag"]);
    expect(r.liste[3]).toMatchObject({ grund: "", grundGeloescht: true, alt: "F", neu: "-", von: "l1" });
    expect(nachtraegeKuerzen(r.liste, { stichtag: "2027-01-15", anonym: new Set(["m9"]) })).toMatchObject({ entfernt: 0, geleert: 0 });
    expect(nachtraegeKuerzen(liste, { stichtag: null }).entfernt).toBe(0);
  });
  it("Auskunft: nur eigene Zellen; von als selbst/Rolle; Grund nur, wenn selbst geschrieben", () => {
    const rollen = new Map([["l1", "leitung"]]);
    const a = nachtraegeFuerAuskunft([E("m0|2026-11-03"), E("m0|2026-11-02", { von: "m0", grund: "eigener Tausch" }), E("m1|2026-11-03"),
      E("m0|2026-11-04", { von: "x9" })], "m0", rollen);
    expect(a).toEqual([
      { datum: "2026-11-02", alt: "F", neu: "-", am: "2026-12-01T10:00:00.000Z", von: "selbst", grund: "eigener Tausch" },
      { datum: "2026-11-03", alt: "F", neu: "-", am: "2026-12-01T10:00:00.000Z", von: "leitung" },
      { datum: "2026-11-04", alt: "F", neu: "-", am: "2026-12-01T10:00:00.000Z", von: "andere Person" }]);
    expect(JSON.stringify(a)).not.toContain("Muster");
  });
});

describe("Aufbewahrung und Auskunft", () => {
  const HEUTE = "2029-01-15";                                            // Plandatenfrist 24 Monate → Stichtag 2027-01-15
  const betrieb = (mitFeld) => ({ id: "m1", name: "Haus", personen: [
    { id: "m0", vorname: "Anna", nachname: "Muster", rolle: "mitarbeiter", austritt: "2020-01-01" },
    { id: "l1", vorname: "Lea", nachname: "Leitung", rolle: "leitung" }],
  abweichungen: { "m0|2027-01-14": "F", "m0|2027-01-15": "F" }, aenderungen: [], abwesenheiten: [],
  ...(mitFeld ? { [NACHTRAG_FELD]: [E("m0|2027-01-14"), E("l1|2027-01-15"), E("m0|2027-01-15")] } : {}) });
  it("ohne Feld: keine neue Angabe in Vorschau und Bericht (bytegleich)", () => {
    const v = vorschau(betrieb(false), HEUTE);
    expect(v).not.toHaveProperty("planNachtraege");
    const r = raeumen(betrieb(false), HEUTE);
    expect(r.mandant).not.toHaveProperty(NACHTRAG_FELD);
    expect(r.bericht).not.toHaveProperty("planNachtraege");
  });
  it("mit Feld: Vorschau zählt fällige und zu leerende Einträge; Löschlauf kürzt tagesgenau und leert den Grund der Ausgeschiedenen", () => {
    const v = vorschau(betrieb(true), HEUTE);
    expect(v.planNachtraege).toBe(2);                                    // 1 fällig (14.01.), 1 Grund der ausgeschiedenen m0 (15.01.)
    const ohne = vorschau(betrieb(false), HEUTE);
    expect(v.gesamt).toBe(ohne.gesamt + 2);
    const r = raeumen(betrieb(true), HEUTE);
    expect(r.mandant[NACHTRAG_FELD]).toEqual([E("l1|2027-01-15"), { ...E("m0|2027-01-15"), grund: "", grundGeloescht: true }]);
    expect(raeumen(r.mandant, HEUTE).bericht.planNachtraege).toBe(0);
  });
  it("Auskunft (Art. 15): Abschnitt nur mit Feld; fremder Grund fehlt, Hinweis da", () => {
    const m = betrieb(true);
    const p = m.personen[0];
    const ohne = auskunftBauen(betrieb(false), p, { raum: "r", erstellt: "2029-01-15", umfang: "leitung" });
    expect(ohne).not.toHaveProperty("plannachtraege");
    const a = auskunftBauen(m, p, { raum: "r", erstellt: "2029-01-15", umfang: "leitung" });
    expect(a.plannachtraege.map((x) => x.datum)).toEqual(["2027-01-14", "2027-01-15"]);
    expect(a.plannachtraege[0]).toMatchObject({ von: "leitung" });
    expect(JSON.stringify(a.plannachtraege)).not.toContain("Muster");
    expect(a.plannachtraegeHinweis).toMatch(/Art\. 15 Abs\. 4/);
  });
});

/* ------------------------------ Löschbuch: Nachspielen einer Anonymisierung ------------------------------ */
describe("Anonymisierung beim Nachspielen (Quelltext)", () => {
  it("loeschbuch.mjs leert die Gründe der nachgespielten Anonymisierung", async () => {
    const { readFile } = await import("node:fs/promises");
    const q = await readFile(new URL("../server/lib/loeschbuch.mjs", import.meta.url), "utf8");
    expect(q).toContain("nachtraegeKuerzen(m[NACHTRAG_FELD], { anonym: anonymeKennungen(liste) })");
  });
});

/* ------------------------------ über HTTP: Einzelanonymisierung über das Speichern ------------------------------ */
const WIRT = "127.0.0.1:3000";
const N = "CENTRIC_PLAN_NACHTRAG";
let wurzel, laden, daten, B, G, sitzungAnlegen, nr = 0;
async function anfrage(pfad, { methode = "GET", rumpf, token } = {}) {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.198.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await imWirkungsRaum(null, () => daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {}));
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
const HEUTE_B = heuteBerlin(), VORGESTERN = plusTage(HEUTE_B, -2);
const person = (id, rolle) => ({ id, vorname: "V", nachname: `N${id}`, rolle, bereich: "e1", status: "aktiv", geburtstag: "1980-01-01",
  qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], telefon: "0", email: `${id}@example.org`, personalnummer: `PN-${id}` });
const bestand = () => ({ version: 9, stand: 1, mandanten: [{
  id: "m1", name: "Haus", branche: "pflege", bundesland: "BE", einheitLabel: "Wohnbereich", status: "aktiv", stichtag: null, laeuftAb: null, pakete: [], matrix: null,
  einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
  dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
  zyklus: { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"], vorlage: null }, anker: "2026-01-05",
  zuschlaege: [], einstellungen: { ruhezeit: 11, maxFolge: 6 }, rollennamen: {}, briefing: [], aufgaben: [], qualifikationen: [],
  genehmigungsstufen: [], tarifwerk: null, version: 9, stand: 1,
  personen: [person("m0", "mitarbeiter"), person("l1", "leitung")],
  abweichungen: { [`m0|${VORGESTERN}`]: "F" },
  planstaende: {}, freigaben: {}, unterschreitungen: [], belegung: {}, therapie: {}, aushang: [], monatsabschluss: {},
  istEingefroren: {}, standorte: [], abwesenheiten: [], krankmeldungen: [], anfragen: [], wuensche: [], einspruenge: [], ausschreibungen: [],
  selbstplanung: [], nachrichten: [], notrufe: [], erfassung: {}, einstempeln: {}, fahrzeiten: {}, checks: {}, ansichten: {},
  kompetenzen: [], einarbeitung: [], aenderungen: [], bestaetigungen: [], dienstbuch: [], uebergaben: [], protokoll: [],
  notizen: {}, tagesnotizen: {}, tarif: "pro", seit: "2026-01-01", preisgestaltung: {}, kontakt: "k@example.org" }] });
async function put(token, aendern, extra = {}) {
  const g = await anfrage("/api/bestand", { token });
  expect(g.status).toBe(200);
  const rumpf = { bestand: kopie(g.bestand), etag: g.etag, durch: "Pruefung", ...extra };
  aendern(rumpf.bestand.mandanten[0]);
  return anfrage("/api/bestand", { methode: "PUT", token, rumpf });
}
beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w198-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  G = await import("../server/lib/gestalt.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
});
afterAll(async () => { delete process.env[N]; if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

describe("Einzelanonymisierung über das Speichern", { timeout: 120000 }, () => {
  it("mit Schalter: Nachtrag entsteht; nach der Anonymisierung von m0 ist sein Grund geleert, Codes bleiben", async () => {
    process.env[N] = "true";
    try {
      await B.bestandSchreiben(laden(), "w198-a", G.personenAngleichen(G.uebergabenAngleichen(bestand())), { durch: "Pruefung" });
      const t = (await sitzungAnlegen({ bestand: "w198-a", name: "V Nl1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", einheit: null }, 3600_000)).token;
      const a = await put(t, (m) => { m.abweichungen[`m0|${VORGESTERN}`] = "-"; }, { nachtrag: { [`m0|${VORGESTERN}`]: "Tausch mit Frau Muster (erfunden)" } });
      expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
      let m = (await B.bestandLesenStreng(laden(), "w198-a")).bestand.mandanten[0];
      expect(m[NACHTRAG_FELD][0].grund).toMatch(/Muster/);
      const b = await put(t, (x) => { x.personen = x.personen.map((p) => (p.id === "m0" ? { ...p, vorname: "", nachname: "Ausgeschieden", email: "", telefon: "", anonym: true } : p)); });
      expect(b.status, JSON.stringify(b).slice(0, 300)).toBe(200);
      m = (await B.bestandLesenStreng(laden(), "w198-a")).bestand.mandanten[0];
      expect(m[NACHTRAG_FELD][0]).toMatchObject({ k: `m0|${VORGESTERN}`, alt: "F", neu: "-", grund: "", grundGeloescht: true });
    } finally { delete process.env[N]; }
  });

  /* Opus-Punkt 6: Das Speichern kürzt NICHT nach Frist (es kennt weder die Sperrmenge — gesperrt, vorläufige Regel,
     Teilausführung, Löschbuch `ohne` — noch schreibt es ins Löschbuch). Fristkürzen nur im Löschlauf, mit derselben
     Sperrmenge wie die Plandaten. */
  it("Speichern: ein längst fälliger Nachtrag bleibt stehen (nur anonymisieren); der Löschlauf entfernt ihn mit den Plandaten, gesperrt nicht", async () => {
    process.env[N] = "true";
    try {
      const alt = { am: "2020-01-07T10:00:00.000Z", von: "l1", k: "m0|2020-01-06", alt: "F", neu: "-", grund: "alter Nachtrag" };
      const roh = bestand();
      roh.mandanten[0][NACHTRAG_FELD] = [alt];
      roh.mandanten[0].abweichungen["m0|2020-01-06"] = "-";
      await B.bestandSchreiben(laden(), "w198-b", G.personenAngleichen(G.uebergabenAngleichen(roh)), { durch: "Pruefung" });
      const t = (await sitzungAnlegen({ bestand: "w198-b", name: "V Nl1", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1", einheit: null }, 3600_000)).token;
      const a = await put(t, (m) => { m.notizen = { ...(m.notizen || {}), x: "y" }; });
      expect(a.status, JSON.stringify(a).slice(0, 300)).toBe(200);
      const m = (await B.bestandLesenStreng(laden(), "w198-b")).bestand.mandanten[0];
      expect(m[NACHTRAG_FELD]).toEqual([alt]);
      const heute = heuteBerlin();
      const gesperrt = raeumen(m, heute, { gesperrt: new Set(["plan"]) }).mandant;
      expect(gesperrt[NACHTRAG_FELD]).toEqual([alt]);
      expect(gesperrt.abweichungen["m0|2020-01-06"]).toBe("-");
      const frei = raeumen(m, heute).mandant;
      expect(frei[NACHTRAG_FELD]).toEqual([]);
      expect(frei.abweichungen["m0|2020-01-06"]).toBeUndefined();
    } finally { delete process.env[N]; }
  });

  it("Quelltext: der Speicherweg übergibt keinen Stichtag", async () => {
    const { readFile } = await import("node:fs/promises");
    const q = await readFile(new URL("../server/funktionen/daten.mjs", import.meta.url), "utf8");
    expect(q).toMatch(/nachtraegeKuerzen\(g\[NACHTRAG_FELD\], \{ anonym: anonymeKennungen\(x\.personen\) \}\)/);
    expect(q).not.toMatch(/nachtraegeKuerzen\([^)]*stichtag: loeschStichtag/);
  });
});
