/* ==========================================================================
   B-A2 — Sicht auf Anlagen (Betriebsmittel der Art „anlage“) nach Rolle

   Beschäftigte und Schichtverantwortung bekommen von einer Anlage nur Kennung, Art, Name und Kennzeichen (was Kompetenzanzeigen
   über `betriebsmittelId` brauchen); Mindestbesetzung, Laufzeit und das Freitextfeld `grundlage` gehen nicht in die Antwort.
   Der Betriebsrat sieht keine Betriebsmittel; Planung und Leitung die Anlage vollständig (Pflege, Planer, Bedarf).
   Geprüft an der Serverantwort (GET und Schreibantworten, alle Wege, die den Bestand ausliefern) und an den Sichtfunktionen.
   Nur synthetische Daten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { betriebSicht, betriebSichtSchicht, schichtKontext, ANLAGE_FELDER_SICHT, BETRIEBSMITTEL_FELDER_SICHT } from "../server/lib/sicht.mjs";
import { mittelZuKompetenz } from "../src/lib/fachlogik.js";

const WIRT = "127.0.0.1:3000", RAUM = "ba2anlagen", ADMIN = "ba2-anlagen-verwaltung-0123456789";
const GEHEIM = "GB-BA2-GEHEIMER-VERWEIS";
const CODES = { LT: "BA2A-LEIT-0001", PL: "BA2A-PLAN-0002", SV: "BA2A-SVER-0003", MA: "BA2A-BESC-0004", BR: "BA2A-BETR-0005", MB: "BA2A-BESC-0006" };
const ROLLE = { LT: ["leitung", "el"], PL: ["planer", "ep"], SV: ["subplaner", "es"], MA: ["mitarbeiter", "em"], BR: ["betriebsrat", "eb"], MB: ["mitarbeiter", "en"] };
const WOCHE = [true, true, true, true, true, false, false];
const LINIE2 = { id: "anl2", art: "anlage", name: "Linie 2", kennung: "L2", mindestBesetzung: { N: 3 }, grundlage: GEHEIM,
  laufzeit: { wochentage: WOCHE, ausnahmen: [{ datum: "2026-12-25", laeuft: false }] } };
/* Eine Anlage, die der Beschäftigten (em) ausgegeben ist, und eine der anderen Beschäftigten (en). */
const EIGENE = { ...LINIE2, id: "anl-eigen", name: "Presse eigen", personId: "em", seit: "2026-01-02" };
const FREMDE = { ...LINIE2, id: "anl-fremd", name: "Presse fremd", personId: "en", seit: "2026-01-03" };
/* Kein „anlage“, aber mit Anlagenfeldern behaftet (Altbestand/falsche Art): auch hier gehen sie nicht hinaus. */
const MITTEL = { id: "bm-s", art: "schluessel", name: "Schlüssel Halle", kennung: "S-1", personId: null, seit: null,
  mindestBesetzung: { N: 9 }, grundlage: GEHEIM, laufzeit: { wochentage: WOCHE }, notiz: GEHEIM };
const KOMPETENZ = { id: "k-anl", name: "Einweisung Linie 2", art: "geraet", betriebsmittelId: "anl2", stufe: "", gueltigMonate: 12, zugedacht: [] };
const NACHT = { id: "N", name: "Nacht", start: "22:00", ende: "06:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } };

let wurzel, laden, daten, kontoSchreiben, ablageSchluessel, B, nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.48.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf, ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text(); let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: rolle === "mitarbeiter" || rolle === "subplaner" ? "e1" : "ALLE", status: "aktiv",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const startBestand = () => ({ version: 9, stand: 1, session: null, mandanten: [{ id: "m-a", name: "Testwerk B-A2", status: "aktiv", tarif: "pro", branche: "produktion",
  pakete: ["industrie"], einstellungen: { ruhezeit: 11, maxFolge: 6, branchenmodule: { anlagen: { an: true } } },
  einheiten: [{ id: "e1" }], standorte: [], dienstarten: [NACHT], zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] }, anker: "2026-01-05",
  betriebsmittel: [LINIE2, EIGENE, FREMDE, MITTEL], kompetenzen: [KOMPETENZ],
  personen: [person("el", "leitung"), person("ep", "planer"), person("es", "subplaner"), person("em", "mitarbeiter"), person("en", "mitarbeiter"), person("eb", "betriebsrat")],
  abweichungen: {}, anfragen: [], notrufe: [], nachrichten: [], dienstbuch: [], abwesenheiten: [] }] });
const sitzung = async (k) => {
  const [rolle, personId] = ROLLE[k];
  await kontoSchreiben(laden(), ablageSchluessel(CODES[k]), { name: `Test ${k}`, bestand: RAUM, rolle, person: personId, betrieb: 0, mandantId: "m-a", angelegt: "2026-01-01T00:00:00.000Z" });
  const a = await anfrage("/api/anmelden", { rumpf: { zugangscode: CODES[k] } });
  expect(a.token, a.roh).toBeTruthy();
  return a.token;
};
const lesen = (t) => anfrage("/api/bestand", { methode: "GET", token: t });
const mittel = (d, id) => ((d.bestand.mandanten[0].betriebsmittel || []).find((x) => x.id === id));
const aendern = (d, fn) => { const b = JSON.parse(JSON.stringify(d.bestand)); fn(b.mandanten[0]); return b; };
const speichern = (t, d, fn, etag = d.etag) => anfrage("/api/bestand", { methode: "PUT", token: t, rumpf: { bestand: aendern(d, fn), etag } });
const T = {};
const ANLAGENFELDER = ["mindestBesetzung", "laufzeit", "grundlage"];

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-ba2-anlagen-"));
  Object.assign(process.env, { CENTRIC_DATEN: wurzel, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-0123456789", CENTRIC_ADMIN: ADMIN });
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ kontoSchreiben } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  await B.bestandSchreiben(laden(), RAUM, startBestand(), { durch: "Pruefung" });
  for (const k of Object.keys(CODES)) T[k] = await sitzung(k);
});
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("B-A2 Serverantwort GET /api/bestand je Rolle", () => {
  it("Leitung und Planung: die Anlage vollständig (Pflege, Planer, Bedarf bleiben möglich)", async () => {
    for (const k of ["LT", "PL"]) {
      const a = mittel(await lesen(T[k]), "anl2");
      expect(a, k).toEqual(LINIE2);
    }
  });
  it("Beschäftigte und Schichtverantwortung: nur Kennung, Art, Name, Kennzeichen — keine Anlagenfelder, kein Freitext", async () => {
    for (const k of ["MA", "SV"]) {
      const g = await lesen(T[k]);
      expect(g.status, k).toBe(200);
      const a = mittel(g, "anl2");
      expect(a, k).toEqual({ id: "anl2", art: "anlage", name: "Linie 2", kennung: "L2" });
      for (const f of ANLAGENFELDER) expect(Object.keys(a), `${k}: ${f}`).not.toContain(f);
      expect(g.roh, `${k}: Freitext in der Antwort`).not.toContain(GEHEIM);
    }
  });
  it("Betriebsrat: keine Betriebsmittel, kein Freitext", async () => {
    const g = await lesen(T.BR);
    expect(g.status).toBe(200);
    expect(g.bestand.mandanten[0].betriebsmittel || []).toEqual([]);
    expect(g.roh).not.toContain(GEHEIM);
  });
  it("Zuweisung: eigene Anlage nur mit den Positivfeldern (ohne Person und Datum), fremde gar nicht", async () => {
    const g = await lesen(T.MA);
    expect(mittel(g, "anl-eigen")).toEqual({ id: "anl-eigen", art: "anlage", name: "Presse eigen", kennung: "L2" });
    expect(mittel(g, "anl-fremd")).toBeUndefined();
    const f = await lesen(T.MB);
    expect(mittel(f, "anl-fremd")).toEqual({ id: "anl-fremd", art: "anlage", name: "Presse fremd", kennung: "L2" });
    expect(mittel(f, "anl-eigen")).toBeUndefined();
    for (const x of [g, f]) expect(x.roh).not.toContain(GEHEIM);
  });
  it("Betriebsmittel anderer Art: nur Positivfelder; Anlagenfelder und Unbekanntes (Freitext) gehen auch hier nicht hinaus", async () => {
    for (const k of ["MA", "SV"]) {
      expect(mittel(await lesen(T[k]), "bm-s"), k).toEqual({ id: "bm-s", art: "schluessel", name: "Schlüssel Halle", kennung: "S-1", personId: null, seit: null });
    }
    expect(mittel(await lesen(T.LT), "bm-s")).toEqual(MITTEL);
  });
  it("Kompetenzanzeige über betriebsmittelId bleibt: Katalog und Anlagenname sind für Schichtverantwortung und Beschäftigte da", async () => {
    for (const k of ["MA", "SV"]) {
      const m = (await lesen(T[k])).bestand.mandanten[0];
      const kk = m.kompetenzen.find((x) => x.id === "k-anl");
      expect(kk, k).toBeTruthy();
      expect(mittelZuKompetenz(m, kk), k).toMatchObject({ id: "anl2", name: "Linie 2", kennung: "L2" });
    }
  });
});

describe("B-A2 alle Wege, die den Bestand ausliefern", () => {
  it("Schreibantworten (200 und 409) der Schichtverantwortung und Beschäftigten tragen den Freitext nicht", async () => {
    for (const k of ["SV", "MA"]) {
      const g = await lesen(T[k]);
      const w = await speichern(T[k], g, (m) => { m.notizen = m.notizen || {}; });
      expect([200, 403], `${k}: ${w.roh.slice(0, 120)}`).toContain(w.status);
      expect(w.roh, `${k}: PUT`).not.toContain(GEHEIM);
      const alt = await speichern(T[k], g, () => {}, "stand-der-es-nicht-gibt");
      expect(alt.roh, `${k}: veralteter Stand`).not.toContain(GEHEIM);
    }
  });
  it("Auskunft, Klärung, Regelregister, Verträge, Betriebsrat-Auswertung, Vollausgabe: nie der Freitext (alle Rollen ohne Planungsrecht)", async () => {
    for (const k of ["SV", "MA", "BR"]) {
      for (const pfad of ["/api/auskunft", "/api/klaerungsbericht", "/api/regelregister", "/api/vertraege", "/api/br-auswertung", "/api/vollausgabe",
        "/api/zugaenge-uebersicht", "/api/zugaenge-gemeinsam", "/api/lage"]) {
        const a = await anfrage(pfad, { methode: "GET", token: T[k] });
        expect(a.roh, `${k} ${pfad} (${a.status})`).not.toContain(GEHEIM);
      }
    }
  });
  it("Planer (Vorschlag, Übernahme, Rückgängig): Schichtverantwortung, Beschäftigte, Betriebsrat bekommen 403 und keine Daten", async () => {
    for (const k of ["SV", "MA", "BR"]) {
      for (const pfad of ["/api/planer-vorschlag", "/api/planer-uebernahme", "/api/planer-rueckgaengig", "/api/planer-rueckgaengig-liste"]) {
        const a = await anfrage(pfad, { token: T[k], rumpf: { monat: "2026-12" } });
        expect([401, 403, 404], `${k} ${pfad}: ${a.status}`).toContain(a.status);
        expect(a.roh).not.toContain(GEHEIM);
      }
    }
  });
  it("Auskunft einer Beschäftigten mit ausgegebener Anlage: ohne Anlagenfelder und Freitext", async () => {
    const a = await anfrage("/api/auskunft", { methode: "GET", token: T.MA });
    expect(a.status, a.roh.slice(0, 200)).toBe(200);
    expect(a.roh).not.toContain(GEHEIM);
    expect(a.roh).not.toContain("mindestBesetzung");
  });
});

describe("B-A2 Schreibweg bleibt heil (berechtigte Abläufe)", () => {
  it("Beschäftigte und Schichtverantwortung speichern ihre gekürzte Sicht: die gespeicherte Anlage bleibt vollständig", async () => {
    for (const k of ["SV", "MA"]) {
      const g = await lesen(T[k]);
      await speichern(T[k], g, (m) => { m.notizen = m.notizen || {}; });
      const a = mittel(await lesen(T.LT), "anl2");
      expect(a, k).toEqual(LINIE2);
      expect(mittel(await lesen(T.LT), "anl-fremd"), k).toEqual(FREMDE);
      expect(mittel(await lesen(T.LT), "bm-s"), k).toEqual(MITTEL);
    }
  });
  it("Mutation: ein Anlagenfeld, vom Beschäftigten oder der Schichtverantwortung mitgeschickt, kommt nie in den Stand", async () => {
    for (const k of ["SV", "MA"]) {
      const g = await lesen(T[k]);
      await speichern(T[k], g, (m) => { const a = m.betriebsmittel.find((x) => x.id === "anl2"); a.grundlage = "ÜBERSCHRIEBEN"; a.mindestBesetzung = { N: 0 }; a.laufzeit = null; });
      expect(mittel(await lesen(T.LT), "anl2"), k).toEqual(LINIE2);
    }
  });
  it("Pflege: Leitung ändert die Anlage; Planung ebenso; Beschäftigte sehen danach weiter keine Anlagenfelder", async () => {
    for (const [k, text] of [["LT", "GB Leitung"], ["PL", "GB Planung"]]) {
      const g = await lesen(T[k]);
      const w = await speichern(T[k], g, (m) => { m.betriebsmittel.find((x) => x.id === "anl2").grundlage = text; });
      expect(w.status, `${k}: ${w.roh.slice(0, 160)}`).toBe(200);
      expect(mittel(await lesen(T.LT), "anl2").grundlage).toBe(text);
      expect(mittel(await lesen(T.MA), "anl2")).toEqual({ id: "anl2", art: "anlage", name: "Linie 2", kennung: "L2" });
    }
  });
});

describe("B-A2 Sichtfunktionen (Positivliste, fail-closed)", () => {
  const roh = () => JSON.parse(JSON.stringify(startBestand().mandanten[0]));
  it("die Listen sind festgelegt: Anlage ohne Person und Datum, übrige Betriebsmittel mit", () => {
    expect([...ANLAGE_FELDER_SICHT]).toEqual(["id", "art", "name", "kennung"]);
    expect([...BETRIEBSMITTEL_FELDER_SICHT]).toEqual(["id", "art", "name", "kennung", "personId", "seit"]);
  });
  it("Beschäftigte (betriebSicht) und Schichtverantwortung (betriebSichtSchicht): jedes zusätzliche Feld an einem Betriebsmittel fällt weg", () => {
    const m = roh();
    m.betriebsmittel = [{ ...LINIE2, zusatz: GEHEIM, personId: null }, { ...MITTEL, zusatz: GEHEIM }];
    const ma = betriebSicht(m, { rolle: "mitarbeiter", person: "em" });
    const sv = betriebSichtSchicht(m, schichtKontext(m, { rolle: "subplaner", person: "es" }, [{ einheitId: "e1" }], "2026-12-10"));
    for (const s of [ma, sv]) {
      expect(JSON.stringify(s.betriebsmittel)).not.toContain(GEHEIM);
      expect(s.betriebsmittel.map((x) => x.id)).toEqual(["anl2", "bm-s"]);
    }
  });
  it("Betriebsrat: kein Betriebsmittel; Planung und Leitung (betriebSicht mit Vollsicht) unberührt von dieser Regel", () => {
    const m = roh();
    expect(betriebSicht(m, { rolle: "betriebsrat", person: "eb" }).betriebsmittel || []).toEqual([]);
  });
});
