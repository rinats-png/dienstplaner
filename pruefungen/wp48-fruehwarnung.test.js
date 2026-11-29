/* ==========================================================================
   WP-48 — FRÜHWARNUNG VOR DER SPEICHERGRENZE (ohne Teilspeicherung)

   Ohne Teilweg antwortet der Voll-PUT ab 6 MiB mit 413. Gewarnt wird ab 4,5 MB:
     - Schwelle genau (4_499_999 keine, 4_500_000 Warnung), Mutation (9 MB) fällt auf;
     - /gesund: Zahl der Räume ab der Schwelle, ohne Raumnamen;
     - GET /api/bestand: Feld `bestandGroesse` nur für Leitung/Planer/Betreiber;
     - Wiederherstellung über der Grenze wird NICHT abgelehnt, die Antwort trägt den Hinweis.
   Über den echten Handler mit Dateiablage im Temp-Ordner; keine Uhr.
   Aufruf: npx vitest run pruefungen/wp48-fruehwarnung.test.js --maxWorkers=1
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { bestandGroesse, bestandGroesseFuer, groesseVermerken, groesseLeeren, raeumeUeberSchwelle,
  FRUEHWARNUNG_BYTES, BESTAND_GRENZE_BYTES, UEBER_GRENZE_TEXT } from "../server/lib/bestandgroesse.mjs";

const WIRT = "127.0.0.1:3000";
const RAUM = "wp48fraum";
let wurzel, laden, daten, B, nr = 0, markeNr = 0;
const T = {};

describe("Schwelle", () => {
  it("genau: 4_499_999 keine Warnung, 4_500_000 Warnung; Grenze bleibt 6 MiB", () => {
    expect(FRUEHWARNUNG_BYTES).toBe(4_500_000);
    expect(BESTAND_GRENZE_BYTES).toBe(6 * 1024 * 1024);
    expect(bestandGroesse(4_499_999).warnung).toBe(false);
    expect(bestandGroesse(4_500_000).warnung).toBe(true);
    expect(bestandGroesse(BESTAND_GRENZE_BYTES).ueberGrenze).toBe(false);
    expect(bestandGroesse(BESTAND_GRENZE_BYTES + 1).ueberGrenze).toBe(true);
    expect(bestandGroesse(4_500_000).prozent).toBe(72);
  });

  it("Mutation: Schwelle auf 9 MB lässt die Schwellenprüfung rot werden", async () => {
    const quelle = await readFile(new URL("../server/lib/bestandgroesse.mjs", import.meta.url), "utf8");
    expect(quelle).toContain("4_500_000");
    const mutiert = await import("data:text/javascript," + encodeURIComponent(quelle.replace("4_500_000", "9_000_000")));
    expect(() => expect(mutiert.bestandGroesse(4_500_000).warnung).toBe(true)).toThrow();
    expect(bestandGroesse(4_500_000).warnung).toBe(true);
  });

  it("Rollen: Feld nur für Leitung, Planer, Betreiber, und nur mit Warnung", () => {
    expect(bestandGroesseFuer("leitung", 4_499_999)).toBeUndefined();
    for (const r of ["leitung", "planer", "betreiber"]) expect(bestandGroesseFuer(r, 4_600_000)).toEqual({ prozent: 73, warnung: true });
    for (const r of ["mitarbeiter", "betriebsrat", "kunde", "subplaner", undefined])
      expect(bestandGroesseFuer(r, 4_600_000)).toBeUndefined();
  });

  it("/gesund-Zähler: nur Zahl und Prozent, keine Raumnamen", () => {
    groesseLeeren();
    groesseVermerken("geheimer-raum-1", 4_499_999);
    groesseVermerken("geheimer-raum-2", 4_500_000);
    groesseVermerken("geheimer-raum-3", 5_000_000);
    const z = raeumeUeberSchwelle();
    expect(z).toEqual({ raeume: 2, maxProzent: 79 });
    expect(JSON.stringify(z)).not.toMatch(/geheimer/);
    groesseLeeren();
  });
});

const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.48.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const person = (id, rolle, extra = {}) => ({ id, vorname: `V${id}`, nachname: `Name${id}`, rolle, bereich: "e1", status: "aktiv",
  geburtstag: "1980-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], qualifikationen: [], ...extra });
const betrieb = () => ({
  id: "m-a", name: "A", status: "aktiv", einstellungen: { ruhezeit: 11, maxFolge: 6 }, einheiten: [{ id: "e1" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }],
  zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] }, anker: "2026-01-05", qualifikationen: [],
  personen: [person("l1", "leitung", { bereich: "ALLE" }), person("a1", "mitarbeiter"), person("b1", "betriebsrat"), person("p1", "planer")],
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], abwesenheiten: [], bestaetigungen: [], protokoll: [],
});
/** Füllung auf oberster Ebene des Raums (kein Betriebsfeld), damit der Raum die Zielgröße erreicht. */
const mitFuellung = (bytes) => ({ version: 9, mandanten: [betrieb()], fuellung: Array.from({ length: Math.ceil(bytes / 90_000) }, () => "x".repeat(90_000)) });
const ersetzen = async (bytes) => B.bestandSchreiben(laden(), RAUM, mitFuellung(bytes),
  { durch: "Pruefung", erwarteterStand: (await B.bestandLesen(laden(), RAUM)).stand });

async function sitzung(code, rolle, person) {
  const { kontoSchreiben } = await import("../server/lib/konten.mjs");
  const { ablageSchluessel } = await import("../server/lib/codes.mjs");
  await kontoSchreiben(laden(), ablageSchluessel(code), { name: person, bestand: RAUM, rolle, person, betrieb: 0,
    mandantId: "m-a", angelegt: "2026-01-01T00:00:00.000Z" });
  const t = (await anfrage("/api/anmelden", { rumpf: { zugangscode: code } })).token;
  expect(t).toBeTruthy();
  return t;
}

describe("Antwort und Wiederherstellung (echter Handler)", () => {
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-wp48f-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-wp48f-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    daten = (await import("../server/funktionen/daten.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    await B.bestandSchreiben(laden(), RAUM, mitFuellung(10), { durch: "Pruefung" });
    T.l1 = await sitzung("WP48-AAAA-0001", "leitung", "l1");
    T.a1 = await sitzung("WP48-AAAA-0002", "mitarbeiter", "a1");
    T.b1 = await sitzung("WP48-AAAA-0003", "betriebsrat", "b1");
    T.p1 = await sitzung("WP48-AAAA-0004", "planer", "p1");
  }, 120000);
  afterAll(async () => { if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

  const lesen = (t) => anfrage("/api/bestand", { methode: "GET", token: t });

  it("kleiner Raum: das Feld fehlt (Normalfall unverändert)", async () => {
    const r = await lesen(T.l1);
    expect(r.status, r.roh).toBe(200);
    expect("bestandGroesse" in r).toBe(false);
  });

  it("Raum ab Schwelle: Leitung und Planer bekommen das Feld, Beschäftigte und BR nicht; ohne Raumnamen", async () => {
    await ersetzen(4_600_000);
    const l = await lesen(T.l1);
    expect(l.bestandGroesse).toEqual({ prozent: expect.any(Number), warnung: true });
    expect((await lesen(T.p1)).bestandGroesse?.warnung).toBe(true);
    for (const t of [T.a1, T.b1]) {
      const r = await lesen(t);
      expect(r.status).toBe(200);
      expect("bestandGroesse" in r).toBe(false);
    }
    expect(raeumeUeberSchwelle().raeume).toBeGreaterThanOrEqual(1);
    const { zustand } = await import("../server/lib/gesund.mjs");
    const g = (await zustand({ frisch: true })).pruefungen.bestandgroesse;
    expect(g.stufe).toBe("warnung");
    expect(g.raeume).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(g)).not.toContain(RAUM);
  }, 120000);

  it("Wiederherstellung über 6 MiB: nicht abgelehnt, Antwort trägt den Hinweis", async () => {
    await ersetzen(6_500_000);
    markeNr += 1;
    const marke = `2026-10-${String(markeNr).padStart(2, "0")}-08-00-00`;
    await laden().setJSON(`sicherung:${RAUM}:${marke}`, { centric: "sicherung", fassung: 2, umfang: "betrieb", mandantId: "m-a",
      erzeugt: "2026-10-01T08:00:00.000Z", mandant: betrieb() }, { metadata: { zeit: "2026-10-01T08:00:00.000Z", durch: "Test" } });
    const r = await lesen(T.l1);
    const w = await anfrage("/api/wiederherstellen", { token: T.l1, rumpf: { marke, etag: r.etag } });
    expect(w.status, w.roh).toBe(200);
    expect(w.bestandGroesse).toMatchObject({ warnung: true, ueberGrenze: true, text: UEBER_GRENZE_TEXT });
  }, 180000);
});
