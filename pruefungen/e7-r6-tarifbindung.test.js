/* ==========================================================================
   E7.1 R-6 (05.01): Dokumentierte Tarifbindung (`einstellungen.tarifbindung`)
   - Strikte Schemaprüfung, `leitung`-RBAC (EINSTELLUNGEN_ORGFELDER + Server-Tor),
     fail-closed bei Demo-, Support-, Intelligence-, Platzhalter- und Nur-Sicherungssitzungen.
   - Bindende Betreiberentscheidung E7.1: reines Dokumentationsfeld — KEINE automatische
     Aufweichung gesetzlicher Arbeitszeit- und Ruhezeitgrenzen (ArbZG).
   - Barrierefreie Crystal-1.5-Karte in der Betriebsansicht (16px, 320px-sicher, Pflichthinweis).
   Nur synthetische Daten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  tarifbindungFehler,
  tarifbindungGeaendert,
  tarifbindungDarfAendern,
  TARIFBINDUNG_UNGUELTIG_CODE,
  TARIFBINDUNG_VERBOTEN_CODE,
  TARIFBINDUNG_TEXT_MAX,
} from "../server/lib/tarifbindung.mjs";
import { orgFelderGeaendert, orgFelderAusGespeichert, ORG_FELD_GESCHUETZT_CODE } from "../server/lib/rechte.mjs";
import { ruhezeitLage, ruhezeitVerletzt } from "../server/lib/regelwerk.mjs";
import { ruheNachEinsatz } from "../server/lib/einsatz.mjs";
import { pruefen as enginePruefen } from "../server/lib/engine/befunde.mjs";
import { demobestand, pruefen } from "../src/lib/fachlogik.js";

const PFLICHT_HINWEIS = "Nur betriebliche Dokumentation — weicht gesetzliche Arbeitszeit- und Ruhezeitgrenzen (ArbZG) nicht automatisch auf.";
const VERBAND = {
  gebunden: true,
  art: "verbandstarif",
  bezeichnung: "TV Beispiel Pflege",
  fundstelle: "§ 4 Abs. 2, Fassung 2026",
  gueltigVon: "2026-01-01",
};
const HAUS = {
  gebunden: true,
  art: "haustarif",
  bezeichnung: "Haustarif Nord",
  fundstelle: "Haustarifvertrag Nr. 2/2026",
  gueltigVon: "2026-03-01",
  gueltigBis: "2027-12-31",
};

describe("E7.1 R-6 Tarifbindung: reine Validierung, Änderungserkennung und Berechtigung", () => {
  it("tarifbindungDarfAendern erlaubt nur reguläre Leitung (fail-closed bei Sonder-/Demo-/Support-Sitzungen)", () => {
    expect(tarifbindungDarfAendern({ rolle: "leitung" })).toBe(true);
    expect(tarifbindungDarfAendern({ rolle: "leitung", demo: false, support: false, nurSicherung: false, intelligence: false, platzhalter: false })).toBe(true);
    for (const rolle of ["planer", "subplaner", "mitarbeiter", "betriebsrat", "kunde", "betreiber", "", null, undefined]) {
      expect(tarifbindungDarfAendern({ rolle }), String(rolle)).toBe(false);
    }
    for (const flag of ["demo", "support", "nurSicherung", "intelligence", "platzhalter"]) {
      expect(tarifbindungDarfAendern({ rolle: "leitung", [flag]: true }), flag).toBe(false);
    }
    expect(tarifbindungDarfAendern(null)).toBe(false);
  });

  it("tarifbindungFehler prüft Enum, Längen, Steuerzeichen, Datum und verbietet Fremdschlüssel inkl. __proto__", () => {
    expect(tarifbindungFehler(VERBAND)).toBeNull();
    expect(tarifbindungFehler(HAUS)).toBeNull();
    expect(tarifbindungFehler({ gebunden: false })).toBeNull();
    const protoObj = JSON.parse('{"gebunden":false,"__proto__":{"polluted":true}}');
    expect(tarifbindungFehler(protoObj)).toContain("nicht vorgesehen");
    expect(tarifbindungFehler({ ...VERBAND, art: "toString" })).toContain("Art");
    expect(tarifbindungFehler({ ...VERBAND, art: "tarif" })).toContain("Art");
    expect(tarifbindungFehler({ ...VERBAND, bezeichnung: "   " })).toContain("Bezeichnung");
    expect(tarifbindungFehler({ ...VERBAND, fundstelle: "ab" })).toContain("Fundstelle");
    expect(tarifbindungFehler({ ...VERBAND, bezeichnung: "a".repeat(TARIFBINDUNG_TEXT_MAX + 1) })).toContain("höchstens");
    expect(tarifbindungFehler({ ...VERBAND, fundstelle: `Ref\t1` })).toContain("Steuerzeichen");
    expect(tarifbindungFehler({ ...VERBAND, gueltigVon: " 2026-01-01" })).toContain("Gültig ab");
    expect(tarifbindungFehler({ ...VERBAND, gueltigVon: "2026-02-30" })).toContain("Gültig ab");
    expect(tarifbindungFehler({ ...VERBAND, gueltigBis: "2025-12-31" })).toContain("liegt vor");
    expect(tarifbindungFehler({ gebunden: false, bezeichnung: "TV" })).toContain("ohne Bindung");
  });

  it("tarifbindungGeaendert erkennt Setzen, Ändern, Entfernen und ignoriert unveränderte (umgestellte) Stände", () => {
    const b = (e) => ({ mandanten: [{ id: "m1", einstellungen: e }] });
    expect(tarifbindungGeaendert(b({}), b({}))).toBeNull();
    expect(tarifbindungGeaendert(b({ tarifbindung: VERBAND }), b({ tarifbindung: { gueltigVon: VERBAND.gueltigVon, fundstelle: VERBAND.fundstelle, bezeichnung: VERBAND.bezeichnung, art: VERBAND.art, gebunden: true } }))).toBeNull();
    expect(tarifbindungGeaendert(b({ tarifbindung: { gebunden: "alt" } }), b({ tarifbindung: { gebunden: "alt" } }))).toBeNull();
    expect(tarifbindungGeaendert(b({}), b({ tarifbindung: VERBAND }))).toMatchObject({ art: "setzen", gebunden: true, feld: "mandanten[0].einstellungen.tarifbindung" });
    expect(tarifbindungGeaendert(b({ tarifbindung: VERBAND }), b({ tarifbindung: { gebunden: false } }))).toMatchObject({ art: "setzen", gebunden: false });
    expect(tarifbindungGeaendert(b({ tarifbindung: VERBAND }), b({}))).toMatchObject({ art: "entfernen", gebunden: null });
    expect(tarifbindungGeaendert(b({ tarifbindung: VERBAND }), { mandanten: [{ id: "m1" }] })).toMatchObject({ art: "entfernen", gebunden: null });
    expect(tarifbindungGeaendert(null, b({ tarifbindung: VERBAND }))).toMatchObject({ art: "setzen", gebunden: true });
    expect(tarifbindungGeaendert({ mandanten: [{ einstellungen: { tarifbindung: VERBAND } }] }, { mandanten: [{ einstellungen: { tarifbindung: VERBAND } }] })).toMatchObject({ art: "setzen" });
  });

  it("rechte.mjs schützt einstellungen.tarifbindung in orgFelderGeaendert und orgFelderAusGespeichert", () => {
    const alt = { id: "m1", name: "Test", einstellungen: { ruhezeit: 11 } };
    const neu = { id: "m1", name: "Test", einstellungen: { ruhezeit: 11, tarifbindung: VERBAND } };
    expect(orgFelderGeaendert(alt, neu)).toMatch(/Betriebseinstellung|Leitung/);
    expect(orgFelderAusGespeichert(alt, neu).einstellungen).not.toHaveProperty("tarifbindung");

    const altGesetzt = { id: "m1", name: "Test", einstellungen: { ruhezeit: 11, tarifbindung: VERBAND } };
    const geloescht = { id: "m1", name: "Test", einstellungen: { ruhezeit: 11 } };
    expect(orgFelderAusGespeichert(altGesetzt, geloescht).einstellungen.tarifbindung).toEqual(VERBAND);
  });
});

describe("E7.1 R-6 Negative ArbZG-Prüfung: Tarifbindung weicht gesetzliche Grenzen niemals auf", () => {
  const baueVerstossMandant = (tarifbindung) => {
    const m = structuredClone(demobestand().mandanten[0]);
    m.einheiten = [{ id: "e1", name: "Team 1", versatz: 0, farbe: "#123456" }];
    m.dienstarten = [
      { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, form: "normal", mindest: 0, mindestQual: {} },
      { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "normal", mindest: 0, mindestQual: {} },
      { id: "L", name: "Lang", kurz: "L", start: "06:00", ende: "18:00", pause: 30, form: "normal", mindest: 0, mindestQual: {} },
    ];
    m.personen = [{
      id: "p1", vorname: "Anna", nachname: "Test", rolle: "mitarbeiter", status: "aktiv",
      eintritt: "2020-01-01", qualifikationen: [], einschraenkungen: {},
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
      wochenstunden: 40,
    }];
    m.zyklus = { wochen: 1, tage: [[]] };
    m.abweichungen = {
      "p1|2026-12-01": "S",
      "p1|2026-12-02": "F", // 8 h Ruhezeit -> Verstoß § 5 Abs. 1 ArbZG (danger)
      "p1|2026-12-04": "L", // 11,5 h Arbeitszeit -> > 10 h Tagesgrenze § 3 ArbZG (info)
    };
    m.abwesenheiten = [];
    m.einstellungen = { ...m.einstellungen, ruhezeit: 10 }; // Altwert unter 11 h -> bleibt 11 h
    delete m.einstellungen.tarifbindung;
    if (tarifbindung !== undefined) m.einstellungen.tarifbindung = tarifbindung;
    return m;
  };

  it("pruefen, engine/befunde, ruhezeitLage, ruhezeitVerletzt und ruheNachEinsatz sind mit/ohne Tarifbindung identisch", () => {
    const basis = baueVerstossMandant(undefined);
    const basisClient = pruefen(basis, "2026-12-01", "2026-12-31");
    const basisServer = enginePruefen(basis, "2026-12-01", "2026-12-31");

    expect(basisServer.some((b) => b.art === "ruhezeit" && b.schwere === "danger" && b.datum === "2026-12-02")).toBe(true);
    expect(basisServer.some((b) => b.art === "tagesgrenze" && b.datum === "2026-12-04")).toBe(true);
    expect(ruhezeitLage(basis.einstellungen.ruhezeit).stunden).toBe(11);

    for (const tb of [{ gebunden: false }, VERBAND, HAUS]) {
      const m = baueVerstossMandant(tb);
      expect(JSON.stringify(pruefen(m, "2026-12-01", "2026-12-31"))).toBe(JSON.stringify(basisClient));
      expect(JSON.stringify(enginePruefen(m, "2026-12-01", "2026-12-31"))).toBe(JSON.stringify(basisServer));
      expect(ruhezeitVerletzt(m.einstellungen, "2026-12-01", m.dienstarten[0], m.dienstarten[1], 1)).toBe(true);
      expect(ruheNachEinsatz("2026-12-01T22:00:00Z", "2026-12-02T06:00:00Z", { einstellung: m.einstellungen.ruhezeit }).unterschritten).toBe(true);
    }
  });
});

const WIRT = "127.0.0.1:3000";
const RAUM = "e7r6tarifbindung";
let wurzel, laden, daten, B, sitzungAnlegen, nr = 0;

const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.77.${Math.floor(nr / 250)}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await daten(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
  }), {});
  const text = await res.text();
  let json = {};
  try { json = JSON.parse(text); } catch { /* leer */ }
  return { status: res.status, roh: text, ...json };
};

const person = (id, rolle) => ({
  id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
});

const grundBestand = (tarifbindung = { gebunden: "alt" }) => ({
  version: 9,
  stand: 1,
  session: null,
  mandanten: [{
    id: "m-r6",
    name: "R6 Betrieb",
    status: "aktiv",
    tarif: "pro",
    einheiten: [{ id: "e1" }],
    standorte: [],
    dienstarten: [{ id: "F", name: "Früh" }],
    personen: [person("l1", "leitung"), person("p1", "planer"), person("m1", "mitarbeiter")],
    einstellungen: { ruhezeit: 11, ...(tarifbindung !== undefined ? { tarifbindung } : {}) },
    abweichungen: {},
    anfragen: [],
    notrufe: [],
    nachrichten: [],
    dienstbuch: [],
    abwesenheiten: [],
  }],
});

const tokFuer = async (felder) => (await sitzungAnlegen({
  bestand: RAUM,
  mandantId: "m-r6",
  betrieb: 0,
  name: "Test",
  zweifaktor: true,
  ...felder,
})).token;

const gespeichert = async () => (await B.bestandLesenStreng(laden(), RAUM)).bestand.mandanten[0];

const putMit = async (token, aendern) => {
  const g = await anfrage("/api/bestand", { methode: "GET", token });
  expect(g.status, g.roh).toBe(200);
  const copy = structuredClone(g.bestand);
  aendern(copy.mandanten[0]);
  return anfrage("/api/bestand", { methode: "PUT", token, rumpf: { bestand: copy, etag: g.etag } });
};

describe("E7.1 R-6 HTTP-Schreibweg: RBAC & fail-closed Sitzungseinschränkungen", () => {
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-e7-r6-"));
    Object.assign(process.env, {
      CENTRIC_DATEN: wurzel,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_PFEFFER: "pfeffer-e7-r6-tarifbindung-0123456789",
    });
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    const schutz = await import("../server/lib/schutz.mjs");
    for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
    daten = (await import("../server/funktionen/daten.mjs")).default;
    B = await import("../server/lib/bestand.mjs");
    ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
    await B.bestandSchreiben(laden(), RAUM, grundBestand(), { durch: "E7R6Test" });
  }, 180000);

  afterAll(async () => {
    await rm(wurzel, { recursive: true, force: true });
  });

  it("weist planer (403 ORG_FELD_GESCHUETZT) und kunde (403 TARIFBINDUNG_VERBOTEN) bei Änderungen ab", async () => {
    const planerTok = await tokFuer({ rolle: "planer", person: "p1" });
    const rPlaner = await putMit(planerTok, (m) => { m.einstellungen.tarifbindung = VERBAND; });
    expect(rPlaner.status, rPlaner.roh).toBe(403);
    expect(rPlaner.code).toBe(ORG_FELD_GESCHUETZT_CODE);
    expect((await gespeichert()).einstellungen.tarifbindung).toEqual({ gebunden: "alt" });

    // Unveränderter Altstand blockiert normale Planarbeit nicht
    const rPlanerOk = await putMit(planerTok, (m) => { m.abweichungen["m1|2026-12-10"] = "F"; });
    expect(rPlanerOk.status, rPlanerOk.roh).toBe(200);

    // Altrolle kunde darf tarifbindung ebenfalls nicht ändern (strikt leitung)
    const kundeTok = await tokFuer({ rolle: "kunde", person: null });
    const rKunde = await putMit(kundeTok, (m) => { m.einstellungen.tarifbindung = VERBAND; });
    expect(rKunde.status, rKunde.roh).toBe(403);
    expect(rKunde.code).toBe(TARIFBINDUNG_VERBOTEN_CODE);
    expect((await gespeichert()).einstellungen.tarifbindung).toEqual({ gebunden: "alt" });
  }, 120000);

  it("sperrt demo-, support-, intelligence- und platzhalter-Sitzungen fail-closed bei Änderungen (403), lässt unveränderte durch", async () => {
    for (const flag of ["demo", "support", "intelligence", "platzhalter"]) {
      const tok = await tokFuer({ rolle: "leitung", person: flag === "platzhalter" ? null : "l1", [flag]: true });
      const rSet = await putMit(tok, (m) => { m.einstellungen.tarifbindung = VERBAND; });
      expect(rSet.status, `${flag} setzen: ${rSet.roh}`).toBe(403);
      expect(rSet.code, flag).toBe(TARIFBINDUNG_VERBOTEN_CODE);
      expect((await gespeichert()).einstellungen.tarifbindung).toEqual({ gebunden: "alt" });

      const rDel = await putMit(tok, (m) => { delete m.einstellungen.tarifbindung; });
      expect(rDel.status, `${flag} löschen: ${rDel.roh}`).toBe(403);
      expect(rDel.code, flag).toBe(TARIFBINDUNG_VERBOTEN_CODE);
      expect((await gespeichert()).einstellungen.tarifbindung).toEqual({ gebunden: "alt" });

      const rOther = await putMit(tok, (m) => { m.personen.find((p) => p.id === "m1").nachname = `Neu-${flag}`; });
      expect(rOther.status, `${flag} andere Änderung: ${rOther.roh}`).toBe(200);
    }
  }, 120000);

  it("erlaubt regulärer Leitung Validierung (422), Speichern (Verband, Haus, ungebunden) und Entfernen (200)", async () => {
    const ltTok = await tokFuer({ rolle: "leitung", person: "l1" });

    const rBad = await putMit(ltTok, (m) => { m.einstellungen.tarifbindung = { ...VERBAND, fundstelle: "" }; });
    expect(rBad.status, rBad.roh).toBe(422);
    expect(rBad.code).toBe(TARIFBINDUNG_UNGUELTIG_CODE);

    const rVerband = await putMit(ltTok, (m) => { m.einstellungen.tarifbindung = VERBAND; });
    expect(rVerband.status, rVerband.roh).toBe(200);
    expect((await gespeichert()).einstellungen.tarifbindung).toEqual(VERBAND);

    const rHaus = await putMit(ltTok, (m) => { m.einstellungen.tarifbindung = HAUS; });
    expect(rHaus.status, rHaus.roh).toBe(200);
    expect((await gespeichert()).einstellungen.tarifbindung).toEqual(HAUS);

    const rNein = await putMit(ltTok, (m) => { m.einstellungen.tarifbindung = { gebunden: false }; });
    expect(rNein.status, rNein.roh).toBe(200);
    expect((await gespeichert()).einstellungen.tarifbindung).toEqual({ gebunden: false });

    const rDel = await putMit(ltTok, (m) => { delete m.einstellungen.tarifbindung; });
    expect(rDel.status, rDel.roh).toBe(200);
    expect((await gespeichert()).einstellungen).not.toHaveProperty("tarifbindung");
  }, 120000);
});

describe("E7.1 R-6 UI: Crystal 1.5, Pflichthinweis, Barrierefreiheit, 16px & 320px", () => {
  it("rendert die TarifbindungKarte mit Pflichthinweis, zugänglichen Feldern und Sperrzuständen", async () => {
    const { TarifbindungKarte } = await import("../src/komponenten/tarifbindung-karte.jsx");
    const akt = { setzeTarifbindung: () => {} };
    const sitzLeitung = {
      rolle: "leitung",
      person: { id: "l1", rolle: "leitung" },
      mandant: { id: "m1", einstellungen: { tarifbindung: HAUS } },
    };

    const html = renderToStaticMarkup(h(TarifbindungKarte, { sitz: sitzLeitung, akt }));
    expect(html).toContain(PFLICHT_HINWEIS);
    expect(html).toContain('role="note"');
    expect(html).toContain("c15f-karte");
    expect(html).toContain("c15-tb-karte");
    expect(html).not.toContain('as="section"');
    expect(html).toContain("Status der Tarifbindung");
    expect(html).toContain("Art des Tarifvertrags");
    expect(html).toContain("Bezeichnung");
    expect(html).toContain("Fundstelle (Beleg)");
    expect(html).toContain("Gültig ab");
    expect(html).toContain("Gültig bis (optional)");
    expect(html).toContain("Haustarif");
    expect(html).toContain("Angabe entfernen");

    // Demo, Support, Sonderzugang & Nicht-Leitung: schreibgeschützt (disabled)
    for (const extra of [{ demo: true }, { support: true }, { platzhalter: true }, { rolle: "kunde", person: { id: "k1", rolle: "kunde" } }]) {
      const restricted = { ...sitzLeitung, ...extra };
      const htmlR = renderToStaticMarkup(h(TarifbindungKarte, { sitz: restricted, akt }));
      expect(htmlR).toContain("disabled");
      expect(htmlR).toContain(PFLICHT_HINWEIS);
      if (extra.platzhalter) expect(htmlR).toContain("In diesem Sonderzugang ist die Tarifbindung schreibgeschützt.");
    }

    // Altstand: klarer Hinweis ohne Absturz
    const altSitz = {
      ...sitzLeitung,
      mandant: { id: "m1", einstellungen: { tarifbindung: { gebunden: "alt" } } },
    };
    const htmlAlt = renderToStaticMarkup(h(TarifbindungKarte, { sitz: altSitz, akt }));
    expect(htmlAlt).toContain("Unvollständig / Altstand");
  });

  it("CSS sichert 16px-Touch-Eingaben ohne Farb-/Schriftliterale und App.jsx bindet die Karte ein", () => {
    const css = readFileSync(path.join(process.cwd(), "src/crystal15/crystal.css"), "utf8");
    expect(css).toContain(".c15-tb-karte");
    const block = css.slice(css.indexOf(".c15-tb-karte"));
    expect(block).toContain("font-size: 16px");
    expect(block).toContain("min-width: 0");
    expect(block.slice(0, block.indexOf("/* ===="))).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i);

    const app = readFileSync(path.join(process.cwd(), "src/App.jsx"), "utf8");
    expect(app).toContain("TarifbindungKarte");
  });
});
