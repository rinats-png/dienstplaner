/* ==========================================================================
   P18-7 — ENTWURFS-SCHREIBWEG AM SERVER (WP-23 Option C, T3 Teil 1)

   docs/acc45/P18-SCHNITT.md, Paket P18-7; Auflagen Koordinator 2026-12-03:
   - I-1: `von` aus der Sitzung, abgeglichen mit einer aktiven Person des Betriebs.
   - I-3: `basis` (und alles Aufgelöste) nur auf dem vollen, frisch gelesenen Stand, nie auf einer Sicht.
   - Fachprüfung beim Schreiben des Entwurfs nur als Hinweis (Zahlen); verbindlich bleibt sie beim Veröffentlichen.
   POST /api/plan-entwurf { ym, basisVersion, entwurf, zellen: [{ person, tag, wert }] }:
   Zelle setzen (Dienstart oder "-") oder verwerfen (null); Rechte wie die Planbearbeitung (plan.edit.all,
   Schichtverantwortung nur eigene Einheit). Verfallene Zellen (Tag ≤ heute, abgeschlossener Monat) gehen
   beim Schreiben weg (Zahl in Antwort und Spur).
   Im aktivierten Betrieb weist PUT /api/bestand direkte Änderungen an `abweichungen` in Monaten mit Version ab.
   Dunkel: Route und Sperre nur mit ENTWURFSMODELL_AN === true. Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { entwurfZellenHash, aufgeloesterMonat, planInhaltHash, pruefeEntwurfsmodell, entwurfUeberlagert } from "../server/lib/entwurfsmodell.mjs";
import { entwurfSchreibenAktion, verfalleneEntfernen, direkteAenderungGesperrt, ZELLEN_JE_ANFRAGE } from "../server/lib/plan-entwurf.mjs";
import { entwurfMarke } from "../server/lib/entwurfsmarke.mjs";
import { veroeffentlichenAktion } from "../server/lib/plan-veroeffentlichen.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const YM = "2099-05";
const JETZT = new Date("2099-05-10T10:00:00Z");
let wurzel, laden, B, raumNr = 0;

const person = (id, rolle = "mitarbeiter", extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const zelle = (wert, basis, am = "2099-05-01T08:00:00Z") => ({ wert, basis, herkunft: "mensch", am, von: "p1" });
/* Folge F F S frei ab 2099-05-01 (12. frei, 13. F, 14. F, 15. S). Version 3 veröffentlicht. */
function betrieb({ zellen = {}, extra = {}, mitEntwurf = true, spaet = ["10:00", "18:00"], personen } = {}) {
  const m = { id: "m1", name: "Haus m1", einheiten: [{ id: "e1", name: "WB" }, { id: "e2", name: "Küche" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: spaet[0], ende: spaet[1] }],
    zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2099-05-01",
    personen: personen || [person("a1"), person("b1", "mitarbeiter", { bereich: "e2", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] }),
      person("p1", "planer"), person("l1", "leitung"), person("s1", "subplaner")],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [],
    freigaben: { [YM]: { stand: 3, zeit: "2099-05-01T08:00:00.000Z", durch: null } },
    einstellungen: { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "l1" } },
    entwurfAbweichungen: zellen,
    ...extra };
  const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
  m.veroeffentlichung = { [YM]: { version: 3, inhalt, am: "2099-05-01T08:00:00Z", von: "p1", rolle: "planer", art: "veroeffentlichung",
    verlauf: [{ version: 3, art: "veroeffentlichung", am: "2099-05-01T08:00:00Z", von: "p1", inhalt, geaendert: 0 }] },
    ...(extra.veroeffentlichung || {}) };
  m.entwuerfe = {};
  const monate = new Set(Object.keys(zellen).map((k) => k.split("|")[1].slice(0, 7)));
  if (mitEntwurf) for (const ym of monate)
    m.entwuerfe[ym] = { status: "offen", basisVersion: 3, entwurf: entwurfZellenHash(m, ym), geaendertAm: "2099-05-01T09:00:00Z", zurPruefung: null };
  return m;
}
/* Review Koordinator (Hash-Leck): die Route verlangt die undurchsichtige Entwurfsmarke, nicht den Inhaltshash. */
const markeVon = (m) => entwurfMarke(m, YM);
const rumpf = (m, zellen, extra = {}) => ({ ym: YM, basisVersion: 3, marke: markeVon(m), zellen, ...extra });
const PL = (raum, extra = {}) => ({ rolle: "planer", person: "p1", bestand: raum, betrieb: 0, mandantId: "m1", ...extra });

async function raum(mandanten) {
  const r = `p18-7-raum-${++raumNr}`;
  await B.bestandSchreiben(laden(), r, { version: 9, mandanten }, { durch: "Pruefung" });
  return r;
}
const lesen = async (r) => B.bestandLesen(laden(), r);
const schreiben = (r, m, zellen, { sitz, extra } = {}) =>
  entwurfSchreibenAktion({ store: laden(), sitzung: sitz || PL(r), rumpf: rumpf(m, zellen, extra), jetzt: JETZT }, true);

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-7-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
}, 60000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("P18-7 Zelle setzen und verwerfen", () => {
  it("setzen: basis vom Server aus dem veröffentlichten Stand, von aus der Sitzung, ein Schreiben, Entwurf-Hash nachgeführt", async () => {
    const m0 = betrieb({ mitEntwurf: false });
    const r = await raum([m0]);
    const vorher = await lesen(r);
    const e = await schreiben(r, m0, [{ person: "a1", tag: "2099-05-12", wert: "S" }]);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    const nach = await lesen(r);
    expect(Number(nach.stand)).toBe(Number(vorher.stand) + 1);
    const m = nach.bestand.mandanten[0];
    expect(m.entwurfAbweichungen).toEqual({ "a1|2099-05-12": { wert: "S", basis: "-", herkunft: "mensch", am: JETZT.toISOString(), von: "p1" } });
    expect(m.entwuerfe[YM]).toEqual({ status: "offen", basisVersion: 3, entwurf: entwurfZellenHash(m, YM), geaendertAm: JETZT.toISOString(), zurPruefung: null });
    expect(m.abweichungen).toEqual({});                                 // der veröffentlichte Plan bleibt
    expect(m.veroeffentlichung).toEqual(m0.veroeffentlichung);
    expect(pruefeEntwurfsmodell(m)).toBeNull();
    expect(e.daten).toEqual({ ok: true, geschrieben: true, ym: YM, marke: entwurfMarke(m, YM), zellen: 1, verfallen: 0,
      hinweise: { sperrend: 0, warnend: 0 } });
    expect(e.spur).toBe(`Entwurf gespeichert · Monat ${YM} · Rolle planer · Zellen 1 · Verfallen 0 · Hinweise sperrend 0 warnend 0`);
    expect(e.spur).not.toMatch(/a1|p1|2099-05-12/);
  });

  it("I-3: basis aus dem vollen gespeicherten Stand (veröffentlichte Abweichung zählt)", async () => {
    const m0 = betrieb({ mitEntwurf: false, extra: { abweichungen: { "a1|2099-05-12": "F" } } });
    const r = await raum([m0]);
    await schreiben(r, m0, [{ person: "a1", tag: "2099-05-12", wert: "S" }]);
    expect((await lesen(r)).bestand.mandanten[0].entwurfAbweichungen["a1|2099-05-12"].basis).toBe("F");
  });

  it("auf den veröffentlichten Wert gesetzt oder verworfen: Zelle weg; leerer Monat ohne Entwurf", async () => {
    const m0 = betrieb({ zellen: { "a1|2099-05-12": zelle("S", "-"), "a1|2099-05-13": zelle("S", "F") } });
    const r = await raum([m0]);
    const e = await schreiben(r, m0, [{ person: "a1", tag: "2099-05-12", wert: "-" }, { person: "a1", tag: "2099-05-13", wert: null }]);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    const m = (await lesen(r)).bestand.mandanten[0];
    expect(m.entwurfAbweichungen).toEqual({});
    expect(m.entwuerfe).toEqual({});
    expect(e.daten).toMatchObject({ marke: null, zellen: 0 });
  });

  it("erneut gesetzt: basis wird auf den heutigen veröffentlichten Wert nachgeführt", async () => {
    const m0 = betrieb({ zellen: { "a1|2099-05-12": zelle("S", "F") } });   // alte basis F, veröffentlicht ist "-"
    const r = await raum([m0]);
    await schreiben(r, m0, [{ person: "a1", tag: "2099-05-12", wert: "F" }]);
    expect((await lesen(r)).bestand.mandanten[0].entwurfAbweichungen["a1|2099-05-12"]).toMatchObject({ wert: "F", basis: "-" });
  });

  it("Fachprüfung nur als Hinweis: Spät bis 22 Uhr vor Früh — gespeichert, Hinweis sperrend 1", async () => {
    const m0 = betrieb({ mitEntwurf: false, spaet: ["14:00", "22:00"] });
    const r = await raum([m0]);
    const e = await schreiben(r, m0, [{ person: "a1", tag: "2099-05-12", wert: "S" }]);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect(e.daten.hinweise).toEqual({ sperrend: 1, warnend: 0 });
    expect(JSON.stringify(e.daten)).not.toMatch(/Ruhezeit|a1/);
    expect((await lesen(r)).bestand.mandanten[0].entwurfAbweichungen["a1|2099-05-12"].wert).toBe("S");
  });
});

describe("P18-7 Absagen ohne Schreiben", () => {
  const nichts = (name, code, { m0 = () => betrieb({ mitEntwurf: false }), zellen = [{ person: "a1", tag: "2099-05-12", wert: "S" }], sitz, extra } = {}) =>
    it(`${name} → ${code}`, async () => {
      const m = m0();
      const r = await raum([m]);
      const vorher = await lesen(r);
      const e = await schreiben(r, m, zellen, { sitz: sitz ? sitz(r) : undefined, extra });
      expect(e.daten.code, JSON.stringify(e.daten)).toBe(code);
      expect(e.ausgang).toBe("abgewiesen");
      expect((await lesen(r)).stand).toBe(vorher.stand);
    });
  nichts("I-1: Sitzung ohne Person im Betrieb", "benutzerkennung-fehlt", { sitz: (r) => PL(r, { person: "x9" }) });
  nichts("I-1: Person anonymisiert", "benutzerkennung-fehlt", { m0: () => betrieb({ mitEntwurf: false, personen: [person("a1"), person("p1", "planer", { anonym: true })] }) });
  nichts("I-1: Person ausgetreten", "benutzerkennung-fehlt", { m0: () => betrieb({ mitEntwurf: false, personen: [person("a1"), person("p1", "planer", { austritt: "2099-05-01" })] }) });
  nichts("Beschäftigte", "keine-berechtigung", { sitz: (r) => PL(r, { rolle: "mitarbeiter", person: "a1" }) });
  nichts("Betriebsrat", "keine-berechtigung", { sitz: (r) => PL(r, { rolle: "betriebsrat", person: "l1" }) });
  nichts("Demo", "keine-berechtigung", { sitz: (r) => PL(r, { demo: true }) });
  nichts("Schichtverantwortung, fremde Einheit", "keine-berechtigung", { sitz: (r) => PL(r, { rolle: "subplaner", person: "s1" }),
    zellen: [{ person: "b1", tag: "2099-05-12", wert: "S" }] });
  nichts("Client schickt von/basis/herkunft", "anfrage-ungueltig", { zellen: [{ person: "a1", tag: "2099-05-12", wert: "S", von: "l1" }] });
  nichts("unbekannte Dienstart", "anfrage-ungueltig", { zellen: [{ person: "a1", tag: "2099-05-12", wert: "U" }] });
  nichts("Person nicht im Betrieb", "anfrage-ungueltig", { zellen: [{ person: "zz", tag: "2099-05-12", wert: "S" }] });
  nichts("Tag außerhalb des Monats", "anfrage-ungueltig", { zellen: [{ person: "a1", tag: "2099-06-12", wert: "S" }] });
  nichts("Tag heute (verfallen)", "vergangen", { zellen: [{ person: "a1", tag: "2099-05-10", wert: "S" }] });
  nichts("zu viele Zellen", "anfrage-ungueltig", { zellen: Array.from({ length: ZELLEN_JE_ANFRAGE + 1 }, () => ({ person: "a1", tag: "2099-05-12", wert: "S" })) });
  nichts("Basisversion veraltet", "veroeffentlichung-geaendert", { extra: { basisVersion: 2 } });
  nichts("Entwurf-Hash veraltet", "entwurf-geaendert", { m0: () => betrieb({ zellen: { "a1|2099-05-13": zelle("S", "F") } }), extra: { marke: `em1:${"e".repeat(64)}` } });
  /* Review Koordinator (Hash-Leck): der Inhaltshash ist kein Feld der Anfrage mehr — auch nicht der richtige. */
  nichts("Inhaltshash statt Marke", "anfrage-ungueltig", { m0: () => betrieb({ zellen: { "a1|2099-05-13": zelle("S", "F") } }),
    extra: { marke: undefined, entwurf: `sha256:${"e".repeat(64)}` } });
  nichts("Inhaltshash zusätzlich zur gültigen Marke", "anfrage-ungueltig", { m0: () => betrieb({ zellen: { "a1|2099-05-13": zelle("S", "F") } }),
    extra: { entwurf: `sha256:${"e".repeat(64)}` } });
  nichts("folge zusammen mit wert", "anfrage-ungueltig", { zellen: [{ person: "a1", tag: "2099-05-12", folge: true, wert: "S" }] });
  nichts("folge nicht true", "anfrage-ungueltig", { zellen: [{ person: "a1", tag: "2099-05-12", folge: false }] });
  nichts("ohne wert und ohne folge", "anfrage-ungueltig", { zellen: [{ person: "a1", tag: "2099-05-12" }] });
  nichts("Marke in falscher Form", "anfrage-ungueltig", { extra: { marke: `sha256:${"e".repeat(64)}` } });
  it("ohne Serverschlüssel (Pfeffer) fail-closed: einrichtung-fehlt, nichts geschrieben", async () => {
    const m0 = betrieb({ zellen: { "a1|2099-05-13": zelle("S", "F") } });
    const r = await raum([m0]);
    const vorher = await lesen(r);
    const marke = entwurfMarke(m0, YM);
    const alt = process.env.CENTRIC_PFEFFER;
    let e;
    try {
      delete process.env.CENTRIC_PFEFFER;
      e = await entwurfSchreibenAktion({ store: laden(), sitzung: PL(r), rumpf: { ym: YM, basisVersion: 3, marke,
        zellen: [{ person: "a1", tag: "2099-05-12", wert: "S" }] }, jetzt: JETZT }, true);
    } finally { process.env.CENTRIC_PFEFFER = alt; }
    expect(e.status).toBe(503);
    expect(e.daten.code).toBe("einrichtung-fehlt");
    expect((await lesen(r)).stand).toBe(vorher.stand);
  });
  nichts("Monat ohne Version", "keine-version", { m0: () => betrieb({ mitEntwurf: false }), extra: { ym: "2099-06" }, zellen: [{ person: "a1", tag: "2099-06-12", wert: "S" }] });
  nichts("Betrieb nicht aktiviert", "entwurfsmodell-aus", { m0: () => betrieb({ mitEntwurf: false, extra: { einstellungen: {} } }) });

  it("Schichtverantwortung, eigene Einheit: gespeichert", async () => {
    const m0 = betrieb({ mitEntwurf: false });
    const r = await raum([m0]);
    const e = await schreiben(r, m0, [{ person: "a1", tag: "2099-05-12", wert: "S" }], { sitz: PL(r, { rolle: "subplaner", person: "s1" }) });
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect((await lesen(r)).bestand.mandanten[0].entwurfAbweichungen["a1|2099-05-12"].von).toBe("s1");
  });

  /* Review W10 M-9: „zurück zur Schichtfolge“ als eigener Marker — die Entwurfszelle entfernt die veröffentlichte
     Abweichung (wert null), statt einen Wert zu raten (Springer, nicht im Schichtdienst, Teilzeit). */
  it("W10 M-9: folge: true speichert wert null (Abweichung entfällt mit der Veröffentlichung)", async () => {
    const m0 = betrieb({ mitEntwurf: false, extra: { abweichungen: { "a1|2099-05-12": "S" } } });
    const r = await raum([m0]);
    const e = await schreiben(r, m0, [{ person: "a1", tag: "2099-05-12", folge: true }]);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    const m = (await lesen(r)).bestand.mandanten[0];
    expect(m.entwurfAbweichungen["a1|2099-05-12"]).toMatchObject({ wert: null, basis: "S" });
    expect(pruefeEntwurfsmodell(m)).toBeNull();
    expect(entwurfUeberlagert(m, YM).abweichungen["a1|2099-05-12"]).toBeUndefined();
    expect(m.abweichungen).toEqual({ "a1|2099-05-12": "S" });          // veröffentlicht bleibt bis zur Veröffentlichung
  });
  it("W10 M-9: folge ohne veröffentlichte Abweichung: keine Zelle (eine bisherige Entwurfszelle fällt weg)", async () => {
    const m0 = betrieb({ zellen: { "a1|2099-05-12": zelle("S", "-") } });
    const r = await raum([m0]);
    const e = await schreiben(r, m0, [{ person: "a1", tag: "2099-05-12", folge: true }]);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    const m = (await lesen(r)).bestand.mandanten[0];
    expect(m.entwurfAbweichungen).toEqual({});
    expect(m.entwuerfe).toEqual({});
  });
  it("W10 L-18: höchstens 5000 Zellen je Anfrage (ein Monat in einem Stück)", () => {
    expect(ZELLEN_JE_ANFRAGE).toBe(5000);
  });

  /* Review W13 L-1: ohne Pfeffer auch kein ERSTER Entwurf (sonst legte marke:null ihn an und die Sicht trüge keine Marke). */
  it("W13 L-1: erster Entwurf ohne Pfeffer → 503 einrichtung-fehlt, nichts geschrieben", async () => {
    const m0 = betrieb({ mitEntwurf: false });
    const r = await raum([m0]);
    const vorher = await lesen(r);
    const alt = process.env.CENTRIC_PFEFFER;
    let e;
    try {
      delete process.env.CENTRIC_PFEFFER;
      e = await entwurfSchreibenAktion({ store: laden(), sitzung: PL(r), rumpf: { ym: YM, basisVersion: 3, marke: null,
        zellen: [{ person: "a1", tag: "2099-05-12", wert: "S" }] }, jetzt: JETZT }, true);
    } finally { process.env.CENTRIC_PFEFFER = alt; }
    expect(e.status).toBe(503);
    expect(e.daten.code).toBe("einrichtung-fehlt");
    expect((await lesen(r)).stand).toBe(vorher.stand);
  });

  /* Review W13 L-2: Die Antwort an die Schichtverantwortung zählt nur ihren Bereich — Zellen, Verfallene und Hinweise. */
  it("W13 L-2: SV — Zellen, Verfallen und Hinweise nur aus dem eigenen Bereich", async () => {
    const SV = (r) => PL(r, { rolle: "subplaner", person: "s1" });
    /* Fremd (b1, e2): zwei künftige Zellen, davon eine mit sperrendem Befund (Spät bis 22 vor Früh am 13.), eine verfallene. */
    const fremd = { "b1|2099-05-12": zelle("S", "-"), "b1|2099-05-16": zelle("F", "-"), "b1|2099-05-09": zelle("S", "F") };
    const mitFremd = () => betrieb({ zellen: fremd, spaet: ["14:00", "22:00"] });
    const r1 = await raum([mitFremd()]);
    const e1 = await schreiben(r1, mitFremd(), [{ person: "a1", tag: "2099-05-13", wert: "-" }], { sitz: SV(r1) });
    expect(e1.status, JSON.stringify(e1.daten)).toBe(200);
    expect(e1.daten).toMatchObject({ zellen: 1, verfallen: 0, hinweise: { sperrend: 0, warnend: 0 } });
    expect(e1.spur).toMatch(/Zellen 1 · Verfallen 0 · Hinweise sperrend 0 warnend 0/);
    /* Gegenprobe: die Planung sieht alles. */
    const r2 = await raum([mitFremd()]);
    const e2 = await schreiben(r2, mitFremd(), [{ person: "a1", tag: "2099-05-13", wert: "-" }]);
    expect(e2.daten).toMatchObject({ zellen: 3, verfallen: 1, hinweise: { sperrend: 1, warnend: 0 } });
    /* Eigener Befund zählt auch für die SV. */
    const r3 = await raum([mitFremd()]);
    const e3 = await schreiben(r3, mitFremd(), [{ person: "a1", tag: "2099-05-12", wert: "S" }], { sitz: SV(r3) });
    expect(e3.daten).toMatchObject({ zellen: 1, verfallen: 0, hinweise: { sperrend: 1, warnend: 0 } });
  });

  /* Review W13 L-3: kein Existenzorakel — außerhalb des Bereichs immer keine-berechtigung, vor jeder Existenzprüfung. */
  it("W13 L-3: SV — unbekannte, anonymisierte oder fremde Person: immer keine-berechtigung", async () => {
    const SV = (r) => PL(r, { rolle: "subplaner", person: "s1" });
    const m0 = () => betrieb({ mitEntwurf: false, personen: [person("a1"), person("s1", "subplaner"), person("p1", "planer"),
      person("b1", "mitarbeiter", { bereich: "e2", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] }),
      person("n1", "mitarbeiter", { anonym: true, bereich: "e2", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] })] });
    for (const wer of ["b1", "n1", "zz"]) {
      const r = await raum([m0()]);
      const e = await schreiben(r, m0(), [{ person: wer, tag: "2099-05-12", wert: "S" }], { sitz: SV(r) });
      expect(e.daten.code, wer).toBe("keine-berechtigung");
    }
    /* Ungültige Dienstart bei fremder Person: ebenso keine-berechtigung (nicht anfrage-ungueltig). */
    const r = await raum([m0()]);
    const e = await schreiben(r, m0(), [{ person: "b1", tag: "2099-05-12", wert: "U" }], { sitz: SV(r) });
    expect(e.daten.code).toBe("keine-berechtigung");
  });

  it("Schalter aus (Parameter false): entwurfsmodell-aus ohne zu lesen", async () => {
    const store = { get: () => { throw new Error("gelesen"); }, getWithMetadata: () => { throw new Error("gelesen"); }, setJSON: () => { throw new Error("geschrieben"); } };
    const e = await entwurfSchreibenAktion({ store, sitzung: PL("x"), rumpf: { ym: YM }, jetzt: JETZT }, false);
    expect(e.daten.code).toBe("entwurfsmodell-aus");
  });
});

describe("P18-7 Verfall (Tageswechsel, Monatsabschluss)", () => {
  it("rein: Zellen bis heute und in abgeschlossenen Monaten verfallen; Entwurf-Hash nachgeführt, leerer Monat ohne Entwurf", () => {
    const m0 = betrieb({ zellen: { "a1|2099-05-10": zelle("S", "F"), "a1|2099-05-12": zelle("S", "-"), "a1|2099-04-20": zelle("S", "F") } });
    m0.entwuerfe["2099-04"] = { ...m0.entwuerfe["2099-04"] };
    const { mandant: m, zahl } = verfalleneEntfernen(m0, "2099-05-10");
    expect(zahl).toBe(2);
    expect(Object.keys(m.entwurfAbweichungen)).toEqual(["a1|2099-05-12"]);
    expect(m.entwuerfe["2099-04"]).toBeUndefined();
    expect(m.entwuerfe[YM].entwurf).toBe(entwurfZellenHash(m, YM));
    expect(pruefeEntwurfsmodell(m)).toBeNull();
    const ohne = betrieb({ zellen: { "a1|2099-05-12": zelle("S", "-") } });
    expect(verfalleneEntfernen(ohne, "2099-05-10").mandant).toBe(ohne);   // nichts verfallen: unverändert
  });

  it("rein: ein abgeschlossener Monat verliert seine Zellen", () => {
    const m0 = betrieb({ zellen: { "a1|2099-06-12": zelle("S", "F") }, extra: { monatsabschluss: { "2099-06": { abgeschlossen: true } } } });
    const { mandant: m, zahl } = verfalleneEntfernen(m0, "2099-05-10");
    expect(zahl).toBe(1);
    expect(m.entwurfAbweichungen).toEqual({});
  });

  it("Pflicht-Mutation: verfallene Entwurfszelle wird nie wirksam — Schreiben räumt sie, Veröffentlichen übernimmt sie nicht", async () => {
    const m0 = betrieb({ zellen: { "a1|2099-05-10": zelle("S", "F"), "a1|2099-05-05": zelle("S", "F"), "b1|2099-05-20": zelle("F", "-") } });
    const r = await raum([m0]);
    const e = await schreiben(r, m0, [{ person: "a1", tag: "2099-05-12", wert: "S" }]);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect(e.daten.verfallen).toBe(2);
    expect(e.spur).toMatch(/· Verfallen 2 ·/);
    const m = (await lesen(r)).bestand.mandanten[0];
    expect(Object.keys(m.entwurfAbweichungen).sort()).toEqual(["a1|2099-05-12", "b1|2099-05-20"]);
    const p = await veroeffentlichenAktion({ store: laden(), sitzung: PL(r), rumpf: { ym: YM, basisVersion: 3, entwurf: m.entwuerfe[YM].entwurf, bestaetigt: true }, jetzt: JETZT }, true);
    expect(p.status, JSON.stringify(p.daten)).toBe(200);
    const nach = (await lesen(r)).bestand.mandanten[0];
    expect(nach.abweichungen).toEqual({ "a1|2099-05-12": "S", "b1|2099-05-20": "F" });
  });
});

describe("P18-7 Sperre direkter Änderungen im PUT", () => {
  const an = betrieb();
  const mit = (abw) => ({ ...an, abweichungen: abw });

  it("Pflicht-Mutation: direkte Änderung in einem Monat mit Version wird abgewiesen", () => {
    expect(direkteAenderungGesperrt(an, mit({ "a1|2099-05-12": "S" }), true)).toEqual({ code: "entwurf-noetig" });
    expect(direkteAenderungGesperrt(mit({ "a1|2099-05-12": "S" }), an, true)).toEqual({ code: "entwurf-noetig" });           // entfernen
    expect(direkteAenderungGesperrt(mit({ "a1|2099-05-12": "S" }), mit({ "a1|2099-05-12": "F" }), true)).toEqual({ code: "entwurf-noetig" });
    expect(direkteAenderungGesperrt(an, { ...an, abweichungen: undefined }, true)).toBeNull();   // nichts da, nichts geändert
    expect(direkteAenderungGesperrt(mit({ "a1|2099-05-12": "S" }), { ...an, abweichungen: undefined }, true)).toEqual({ code: "entwurf-noetig" });
  });

  it("8b (Koordinator 2026-12-03): Tage vor heute frei (Korrektur, Ist, Löschlauf — deckt L-3), heute und danach gesperrt", () => {
    const alt = { ...an, veroeffentlichung: { ...an.veroeffentlichung, "2015-03": { ...an.veroeffentlichung[YM] } },
      abweichungen: { "a1|2015-03-10": "S", "a1|2099-05-12": "S" } };
    expect(direkteAenderungGesperrt(alt, { ...alt, abweichungen: { "a1|2099-05-12": "S" } }, true, "2026-12-03")).toBeNull();   // gelöscht
    expect(direkteAenderungGesperrt(alt, { ...alt, abweichungen: { "a1|2015-03-10": "F", "a1|2099-05-12": "S" } }, true, "2026-12-03")).toBeNull();
    expect(direkteAenderungGesperrt(alt, { ...alt, abweichungen: { "a1|2015-03-10": "S" } }, true, "2026-12-03"))
      .toEqual({ code: "entwurf-noetig" });                                                          // künftiger Tag gelöscht
    expect(direkteAenderungGesperrt(an, mit({ "a1|2099-05-09": "S" }), true, "2099-05-10")).toBeNull();                 // gestern
    expect(direkteAenderungGesperrt(an, mit({ "a1|2099-05-10": "S" }), true, "2099-05-10")).toEqual({ code: "entwurf-noetig" });   // heute
    expect(direkteAenderungGesperrt(an, mit({ "a1|2099-05-11": "S" }), true, "2099-05-10")).toEqual({ code: "entwurf-noetig" });
  });

  it("frei: Monat ohne Version, unverändert, Schalter aus, Betrieb nicht aktiviert", () => {
    expect(direkteAenderungGesperrt(an, mit({ "a1|2099-06-12": "S" }), true)).toBeNull();
    expect(direkteAenderungGesperrt(an, { ...an, name: "neu" }, true)).toBeNull();
    for (const s of [false, "true", 1, undefined]) expect(direkteAenderungGesperrt(an, mit({ "a1|2099-05-12": "S" }), s)).toBeNull();
    const nicht = { ...an, einstellungen: {} };
    expect(direkteAenderungGesperrt(nicht, { ...nicht, abweichungen: { "a1|2099-05-12": "S" } }, true)).toBeNull();
    expect(direkteAenderungGesperrt(null, mit({ "a1|2099-05-12": "S" }), true)).toBeNull();     // neuer Betrieb: keine Version
  });
});

describe("P18-7 Quelltext", () => {
  const d = readFileSync(path.join(WURZEL, "server/funktionen/daten.mjs"), "utf8");

  it("Route nur mit der Konstante, mit Bremse und Spur", () => {
    const i = d.indexOf('pfad === "plan-entwurf"');
    expect(i).toBeGreaterThan(0);
    expect(d.slice(i - 40, i)).toMatch(/ENTWURFSMODELL_AN === true && $/);
    const block = d.slice(i, d.indexOf("\n    }\n", i));
    expect(block).toMatch(/bremse\("schreiben"/);
    expect(block).toMatch(/entwurfSchreibenAktion\(/);
    expect(block).toMatch(/protokoll\("schreiben"/);
  });

  it("PUT-Sperre nur mit der Konstante, vor der Fachprüfung, auf dem gespeicherten Betrieb", () => {
    const i = d.indexOf("direkteAenderungGesperrt(");
    expect(i).toBeGreaterThan(0);
    expect(d.slice(i - 400, i)).toMatch(/if \(ENTWURFSMODELL_AN === true\) \{/);
    expect(d.slice(i, i + 160)).toMatch(/direkteAenderungGesperrt\(altNachId\.get\(x\.id\) \|\| null, x, ENTWURFSMODELL_AN, betriebstag\(jetztE\), jetztE\)/);
    expect(i).toBeLessThan(d.indexOf("const fach = await fachpruefungUebermittlungAsync(offen.alt"));
  });

  it("Review W10 L-2: keine Pauschalausnahme für den Löschlauf — die Sperre prüft auch ihn (die Fristausnahme liegt in der Sperre selbst)", () => {
    const i = d.indexOf("direkteAenderungGesperrt(");
    const davor = d.slice(i - 400, i);
    expect(davor).toMatch(/if \(ENTWURFSMODELL_AN === true\) \{/);
    expect(davor).not.toMatch(/loeschweg/);
  });

  it("Schreiben unter der Raumsperre mit erwartetem Stand", () => {
    const q = readFileSync(path.join(WURZEL, "server/lib/plan-entwurf.mjs"), "utf8");
    expect(q).toMatch(/unterRaumsperre\(/);
    expect(q).toMatch(/bestandLesenStreng\(/);
    expect(q).toMatch(/erwarteterStand: mit\.stand/);
  });

  it("W44: aktivePerson über personengueltig.mjs — inaktiv, ruhender Zugang, doppelte ID und Nicht-String-ID werden abgewiesen", async () => {
    const faelle = [
      ["status inaktiv", [person("a1"), person("p1", "planer", { status: "inaktiv" }), person("l1", "leitung")], "p1"],
      ["zugangRuht", [person("a1"), person("p1", "planer", { zugangRuht: true }), person("l1", "leitung")], "p1"],
      ["doppelte ID", [person("a1"), person("p1", "planer"), person("p1", "planer"), person("l1", "leitung")], "p1"],
      ["Nicht-String-ID", [person("a1"), person("null", "planer"), person("l1", "leitung")], null],
    ];
    for (const [name, personen, personId] of faelle) {
      const m0 = betrieb({ mitEntwurf: false, personen });
      const r = await raum([m0]);
      const vorher = await lesen(r);
      const e = await schreiben(r, m0, [{ person: "a1", tag: "2099-05-12", wert: "S" }], { sitz: PL(r, { person: personId }) });
      expect(e, name).toMatchObject({ status: 409, daten: { ok: false, code: "benutzerkennung-fehlt" } });
      expect((await lesen(r)).stand, name).toBe(vorher.stand);
    }
  });
});
