/* ==========================================================================
   P18-8a — SOFORTÄNDERUNG AM SERVER (WP-23 Option C, E-2 a)

   docs/acc45/P18-SCHNITT.md, Paket P18-8 (Schnitt 8a); Vorlage 2.4–2.6, E-2 (a):
   Menschliche Sofortänderung an veröffentlichten künftigen Tagen (Ersatz, Tausch, Vergabe, Einzeländerung der Planung)
   wirkt direkt — als neue Version `sofortaenderung` mit eigener Mitteilung an die Betroffenen, im selben Schreiben.
   POST /api/plan-sofort { ym, basisVersion, zellen: [{ person, tag, wert }], bestaetigungen? }
   - wert: Dienstart oder "-" setzt die Abweichung, null entfernt sie (Schichtfolge greift).
   - Nur Tage nach heute in einem Monat mit Version; Basisversion passend; Rechte wie die Planbearbeitung
     (Schichtverantwortung nur eigene Einheit); `von` = aktive Person der Sitzung (I-1); auf dem vollen Stand (I-3).
   - Fachprüfung verbindlich (wie PUT und Veröffentlichen): sperrend → Absage, warnend → nur mit Bestätigung.
   - Entwürfe bleiben; eine Entwurfszelle auf demselben Tag wird beim Veröffentlichen zum Konflikt (2.5).
   - Abbild der neuen Version wie beim Veröffentlichen.
   Pflicht-Mutation: Sofortänderung ohne neue Version oder ohne Mitteilung. Dunkel. Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { entwurfZellenHash, aufgeloesterMonat, planInhaltHash, pruefeEntwurfsmodell } from "../server/lib/entwurfsmodell.mjs";
import { sofortAktion, SOFORT_ZELLEN_JE_ANFRAGE } from "../server/lib/plan-sofort.mjs";
import { veroeffentlichenAktion, abbildSchluessel } from "../server/lib/plan-veroeffentlichen.mjs";
import { mitteilungKennung } from "../server/lib/plan-mitteilungen.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const YM = "2099-05";
const JETZT = new Date("2099-05-10T10:00:00Z");
let wurzel, laden, B, raumNr = 0;

const person = (id, rolle = "mitarbeiter", extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const zelle = (wert, basis) => ({ wert, basis, herkunft: "mensch", am: "2099-05-01T08:00:00Z", von: "p1" });
/* Folge F F S frei ab 2099-05-01 (12. frei, 13. F, 14. F, 15. S). Version 3 veröffentlicht. */
function betrieb({ zellen = {}, extra = {}, spaet = ["10:00", "18:00"] } = {}) {
  const m = { id: "m1", name: "Haus m1", einheiten: [{ id: "e1", name: "WB" }, { id: "e2", name: "Küche" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: spaet[0], ende: spaet[1] }],
    zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2099-05-01",
    personen: [person("a1"), person("b1", "mitarbeiter", { bereich: "e2", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] }),
      person("p1", "planer"), person("l1", "leitung"), person("s1", "subplaner")],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [],
    freigaben: { [YM]: { stand: 3, zeit: "2099-05-01T08:00:00.000Z", durch: null } },
    einstellungen: { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "l1" } },
    entwurfAbweichungen: zellen,
    ...extra };
  const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
  m.veroeffentlichung = { [YM]: { version: 3, inhalt, am: "2099-05-01T08:00:00Z", von: "p1", rolle: "planer", art: "veroeffentlichung",
    verlauf: [{ version: 3, art: "veroeffentlichung", am: "2099-05-01T08:00:00Z", von: "p1", inhalt, geaendert: 0 }] } };
  m.entwuerfe = Object.keys(zellen).length
    ? { [YM]: { status: "offen", basisVersion: 3, entwurf: entwurfZellenHash(m, YM), geaendertAm: "2099-05-01T09:00:00Z", zurPruefung: null } } : {};
  return m;
}
const PL = (raum, extra = {}) => ({ rolle: "planer", person: "p1", bestand: raum, betrieb: 0, mandantId: "m1", ...extra });

async function raum(mandanten) {
  const r = `p18-8a-raum-${++raumNr}`;
  await B.bestandSchreiben(laden(), r, { version: 9, mandanten }, { durch: "Pruefung" });
  return r;
}
const lesen = async (r) => B.bestandLesen(laden(), r);
const sofort = (r, zellen, { sitz, extra } = {}) =>
  sofortAktion({ store: laden(), sitzung: sitz || PL(r), rumpf: { ym: YM, basisVersion: 3, zellen, ...extra }, jetzt: JETZT }, true);
const pub = (m) => (m.nachrichten || []).filter((n) => String(n.id).startsWith("n-pub-"));

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-8a-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
}, 60000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("P18-8a Sofortänderung", () => {
  it("Pflicht-Mutation: wirkt direkt als neue Version sofortaenderung mit Mitteilung, ein Schreiben, Abbild, Freigabe gespiegelt", async () => {
    const m0 = betrieb();
    const r = await raum([m0]);
    const vorher = await lesen(r);
    const e = await sofort(r, [{ person: "a1", tag: "2099-05-12", wert: "S" }]);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect(e.daten).toEqual({ ok: true, geschrieben: true, ym: YM, version: 4, aenderungen: 1, betroffene: 1, mitteilungen: 1 });
    const nach = await lesen(r);
    expect(Number(nach.stand)).toBe(Number(vorher.stand) + 1);
    const m = nach.bestand.mandanten[0];
    expect(m.abweichungen).toEqual({ "a1|2099-05-12": "S" });
    const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
    const v = m.veroeffentlichung[YM];
    expect(v).toMatchObject({ version: 4, inhalt, am: JETZT.toISOString(), von: "p1", rolle: "planer", art: "sofortaenderung" });
    expect(v.verlauf.at(-1)).toEqual({ version: 4, art: "sofortaenderung", am: JETZT.toISOString(), von: "p1", inhalt, geaendert: 1, empfaenger: 1 });
    expect(m.freigaben[YM]).toEqual({ stand: 4, zeit: JETZT.toISOString(), durch: null });
    expect(pruefeEntwurfsmodell(m)).toBeNull();
    const [n] = pub(m);
    expect(n).toMatchObject({ id: mitteilungKennung("m1", YM, 4, "a1"), personId: "a1", art: "planGeaendert", ziel: "plan",
      quelle: { art: "sofortaenderung", ym: YM, version: 4, von: "p1" } });
    expect(n.text).toContain("Di 12.05.: frei → Spät");
    expect(n.text).toContain("sofort wirksam");
    expect(e.zustellen).toEqual([n.id]);
    expect(JSON.stringify(e.daten)).not.toMatch(/n-pub-/);
    expect(await laden().get(abbildSchluessel(r, "m1", YM, inhalt), { type: "json" })).toMatchObject({ version: 4, inhalt });
    expect(e.spur).toBe(`Sofortänderung · Monat ${YM} · Version 4 · Rolle planer · Änderungen 1 · Betroffene 1 · Bestätigungen 0 · Mitteilungen 1`);
  });

  it("null entfernt die Abweichung (Schichtfolge greift); ohne Wirkung: keine-aenderung, nichts geschrieben", async () => {
    const m0 = betrieb({ extra: { abweichungen: { "a1|2099-05-13": "S" } } });
    const r = await raum([m0]);
    const e = await sofort(r, [{ person: "a1", tag: "2099-05-13", wert: null }]);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect((await lesen(r)).bestand.mandanten[0].abweichungen).toEqual({});
    const stand = (await lesen(r)).stand;
    const leer = await sofort(r, [{ person: "a1", tag: "2099-05-13", wert: "F" }], { extra: { basisVersion: 4 } });   // Folge ist schon F
    expect(leer.daten.code).toBe("keine-aenderung");
    expect((await lesen(r)).stand).toBe(stand);
  });

  it("Entwürfe bleiben; dieselbe Zelle im Entwurf wird beim Veröffentlichen zum Konflikt (2.5)", async () => {
    const m0 = betrieb({ zellen: { "a1|2099-05-12": zelle("F", "-") } });
    const r = await raum([m0]);
    const e = await sofort(r, [{ person: "a1", tag: "2099-05-12", wert: "S" }]);
    expect(e.status).toBe(200);
    const m = (await lesen(r)).bestand.mandanten[0];
    expect(m.entwurfAbweichungen).toEqual(m0.entwurfAbweichungen);
    expect(m.entwuerfe).toEqual(m0.entwuerfe);
    const p = await veroeffentlichenAktion({ store: laden(), sitzung: PL(r),
      rumpf: { ym: YM, basisVersion: 4, entwurf: m.entwuerfe[YM].entwurf, bestaetigt: true }, jetzt: JETZT }, true);
    expect(p.daten).toMatchObject({ code: "entwurf-konflikt", konflikte: 1 });
  });

  /* W25 (Koordinator, Offen 3): Sofortänderung am Tag VOR einer Entwurfszelle — kein Konflikt; die Zelle des Folgetags
     wird mit der neuen Version veröffentlicht, die Sofortänderung bleibt. */
  it("Sofortänderung am Vortag einer Entwurfszelle: kein Konflikt, Veröffentlichen auf der neuen Version", async () => {
    const m0 = betrieb({ zellen: { "a1|2099-05-13": zelle("S", "F") } });
    const r = await raum([m0]);
    const e = await sofort(r, [{ person: "a1", tag: "2099-05-12", wert: "S" }]);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    const m = (await lesen(r)).bestand.mandanten[0];
    expect(m.entwurfAbweichungen).toEqual(m0.entwurfAbweichungen);
    const p = await veroeffentlichenAktion({ store: laden(), sitzung: PL(r),
      rumpf: { ym: YM, basisVersion: 4, entwurf: m.entwuerfe[YM].entwurf, bestaetigt: true }, jetzt: JETZT }, true);
    expect(p.daten.code, JSON.stringify(p.daten).slice(0, 300)).toBeUndefined();
    expect(p.daten).toMatchObject({ ok: true, geschrieben: true, version: 5 });
    const n = (await lesen(r)).bestand.mandanten[0];
    expect([n.abweichungen["a1|2099-05-12"], n.abweichungen["a1|2099-05-13"]]).toEqual(["S", "S"]);
  });

  it("abwesender Tag: Änderung wirkt, aber keine Mitteilung an die Person (Auflage W6b)", async () => {
    const m0 = betrieb({ extra: { abwesenheiten: [{ id: "abw-1", personId: "a1", von: "2099-05-12", bis: "2099-05-12", art: "urlaub" }] } });
    const r = await raum([m0]);
    const e = await sofort(r, [{ person: "a1", tag: "2099-05-12", wert: "S" }]);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect(e.daten.mitteilungen).toBe(0);
    expect(pub((await lesen(r)).bestand.mandanten[0])).toEqual([]);
  });
});

describe("P18-8b heute über den Sofortweg (Koordinator 2026-12-03)", () => {
  it("heute wirkt als Sofortänderung mit Mitteilung „sofort wirksam“", async () => {
    const m0 = betrieb();
    const r = await raum([m0]);
    const e = await sofort(r, [{ person: "a1", tag: "2099-05-10", wert: "S" }]);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect(e.daten).toMatchObject({ version: 4, aenderungen: 1, mitteilungen: 1 });
    const m = (await lesen(r)).bestand.mandanten[0];
    expect(m.abweichungen).toEqual({ "a1|2099-05-10": "S" });
    const [n] = pub(m);
    expect(n.text).toContain("So 10.05.: Früh → Spät");
    expect(n.text).toContain("sofort wirksam");
    expect(m.veroeffentlichung[YM].verlauf.at(-1)).toMatchObject({ art: "sofortaenderung", geaendert: 1, empfaenger: 1 });
  });

  it("heute abwesend: Änderung wirkt, keine Mitteilung (Auflage W6b)", async () => {
    const m0 = betrieb({ extra: { abwesenheiten: [{ id: "abw-h", personId: "a1", von: "2099-05-10", bis: "2099-05-10", art: "krank" }] } });
    const r = await raum([m0]);
    const e = await sofort(r, [{ person: "a1", tag: "2099-05-10", wert: "S" }]);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect(e.daten.mitteilungen).toBe(0);
    expect(pub((await lesen(r)).bestand.mandanten[0])).toEqual([]);
  });

  it("Krank-Ersatz am selben Tag: b1 übernimmt heute für die abwesende a1, nur b1 wird benachrichtigt", async () => {
    const m0 = betrieb({ extra: { abwesenheiten: [{ id: "abw-k", personId: "a1", von: "2099-05-10", bis: "2099-05-10", art: "krank" }] } });
    const r = await raum([m0]);
    const e = await sofort(r, [{ person: "b1", tag: "2099-05-10", wert: "S" }]);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    const ns = pub((await lesen(r)).bestand.mandanten[0]);
    expect(ns.map((n) => n.personId)).toEqual(["b1"]);
    expect(JSON.stringify(ns)).not.toMatch(/a1|Va1|krank/i);
  });
});

describe("P18-8a Fachprüfung verbindlich", () => {
  it("sperrender Befund (Ruhezeit): Absage, nichts geschrieben, kein Abbild", async () => {
    const m0 = betrieb({ spaet: ["14:00", "22:00"] });
    const r = await raum([m0]);
    const vorher = await lesen(r);
    const e = await sofort(r, [{ person: "a1", tag: "2099-05-12", wert: "S" }]);
    expect(e.daten.code).toBe("befund-sperrt");
    expect(JSON.stringify((await lesen(r)).bestand)).toBe(JSON.stringify(vorher.bestand));
    expect((await laden().list({ prefix: `veroeffentlicht:${r}:` })).blobs).toEqual([]);
  });
});

describe("P18-8a Absagen ohne Schreiben", () => {
  const nichts = (name, code, { m0 = () => betrieb(), zellen = [{ person: "a1", tag: "2099-05-12", wert: "S" }], sitz, extra } = {}) =>
    it(`${name} → ${code}`, async () => {
      const m = m0();
      const r = await raum([m]);
      const vorher = await lesen(r);
      const e = await sofort(r, zellen, { sitz: sitz ? sitz(r) : undefined, extra });
      expect(e.daten.code, JSON.stringify(e.daten)).toBe(code);
      expect(e.ausgang).toBe("abgewiesen");
      expect(e.zustellen).toBeUndefined();
      expect((await lesen(r)).stand).toBe(vorher.stand);
    });
  nichts("Tag gestern", "vergangen", { zellen: [{ person: "a1", tag: "2099-05-09", wert: "S" }] });
  nichts("Basisversion veraltet", "veroeffentlichung-geaendert", { extra: { basisVersion: 2 } });
  nichts("Monat ohne Version", "keine-version", { extra: { ym: "2099-06" }, zellen: [{ person: "a1", tag: "2099-06-12", wert: "S" }] });
  nichts("I-1 Person der Sitzung fehlt", "benutzerkennung-fehlt", { sitz: (r) => PL(r, { person: "x9" }) });
  nichts("Beschäftigte", "keine-berechtigung", { sitz: (r) => PL(r, { rolle: "mitarbeiter", person: "a1" }) });
  nichts("Schichtverantwortung, fremde Einheit", "keine-berechtigung", { sitz: (r) => PL(r, { rolle: "subplaner", person: "s1" }),
    zellen: [{ person: "b1", tag: "2099-05-12", wert: "S" }] });
  nichts("unbekannte Dienstart", "anfrage-ungueltig", { zellen: [{ person: "a1", tag: "2099-05-12", wert: "U" }] });
  nichts("Client-Feld von", "anfrage-ungueltig", { zellen: [{ person: "a1", tag: "2099-05-12", wert: "S", von: "l1" }] });
  it("W10 L-18: höchstens 1000 Zellen je Anfrage (gestern und heute eines Monats in einem Stück)", () => {
    expect(SOFORT_ZELLEN_JE_ANFRAGE).toBe(1000);
  });
  nichts("zu viele Zellen", "anfrage-ungueltig", { zellen: Array.from({ length: SOFORT_ZELLEN_JE_ANFRAGE + 1 }, () => ({ person: "a1", tag: "2099-05-12", wert: "S" })) });
  nichts("Betrieb nicht aktiviert", "entwurfsmodell-aus", { m0: () => betrieb({ extra: { einstellungen: {} } }) });

  it("Schichtverantwortung, eigene Einheit: wirkt", async () => {
    const m0 = betrieb();
    const r = await raum([m0]);
    const e = await sofort(r, [{ person: "a1", tag: "2099-05-12", wert: "S" }], { sitz: PL(r, { rolle: "subplaner", person: "s1" }) });
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect((await lesen(r)).bestand.mandanten[0].veroeffentlichung[YM]).toMatchObject({ version: 4, von: "s1", rolle: "subplaner" });
  });

  it("Schalter aus (Parameter false): entwurfsmodell-aus ohne zu lesen", async () => {
    const store = { get: () => { throw new Error("gelesen"); }, getWithMetadata: () => { throw new Error("gelesen"); }, setJSON: () => { throw new Error("geschrieben"); } };
    const e = await sofortAktion({ store, sitzung: PL("x"), rumpf: { ym: YM }, jetzt: JETZT }, false);
    expect(e.daten.code).toBe("entwurfsmodell-aus");
  });
});

describe("Review W10 M-2: Schichtverantwortung bestätigt im Sofortweg nur im eigenen Bereich", () => {
  const SV = (r) => PL(r, { rolle: "subplaner", person: "s1" });
  const fremd = async (bestaetigung) => {
    const m0 = betrieb();
    const r = await raum([m0]);
    const vorher = await lesen(r);
    const e = await sofort(r, [{ person: "a1", tag: "2099-05-12", wert: "S" }], { sitz: SV(r), extra: { bestaetigungen: [bestaetigung] } });
    expect(e.status, JSON.stringify(e.daten)).toBe(422);
    expect(e.daten.code).toBe("bestaetigung-ungueltig");
    expect((await lesen(r)).stand).toBe(vorher.stand);
  };
  it("Einzelbestätigung für eine Person der fremden Einheit: 422, nichts geschrieben", () =>
    fremd({ id: "w10-einzel-1", personId: "b1", datum: "2099-05-20", dienstId: "F", aktion: "einteilen", befunde: [{ regel: "folge" }] }));
  it("Sammelbestätigung (nur im vollen Schreibumfang): 422, nichts geschrieben", () =>
    fremd({ id: "w10-sammel-1", art: "sammel", regel: "untergrenze", von: "2099-05-11", bis: "2099-05-31", einheitId: "e2", aktion: "einteilen" }));
  it("die Fachprüfung bekommt den Bereich (wie der PUT, Review B4); Veröffentlichen bleibt ohne (nur plan.publish)", () => {
    const q = readFileSync(path.join(WURZEL, "server/lib/plan-sofort.mjs"), "utf8");
    expect(q).toMatch(/fachlich\(m, b\.mandant, rumpf, sitzung, heute, \{ pruefmodus: false, imBereich: umfangDer\(sitzung\) === SCHREIBEN_EINHEIT \? schichtBereich\(m, sitzung\) : null \}\)/);
    const v = readFileSync(path.join(WURZEL, "server/lib/plan-veroeffentlichen.mjs"), "utf8");
    expect(v).toMatch(/bestaetigungenZusammen\(m, rumpf\.bestaetigungen, sitzung, imBereich\)/);
    expect(v).toMatch(/fachpruefungUebermittlungAsync\(m, kandidat, heute, \{ imBereich: imBereich \|\| undefined \}\)/);
    expect(v.match(/fachlich\(m, [^\n]*\{ pruefmodus: (true|false) \}\)/g)).toHaveLength(2);   // Veröffentlichen: ohne Bereich
  });
});

describe("P18-8a Quelltext", () => {
  const d = readFileSync(path.join(WURZEL, "server/funktionen/daten.mjs"), "utf8");
  it("Route nur mit der Konstante, mit Bremse, Spur und Zustellung nach dem Schreiben", () => {
    const i = d.indexOf('pfad === "plan-sofort"');
    expect(i).toBeGreaterThan(0);
    expect(d.slice(i - 40, i)).toMatch(/ENTWURFSMODELL_AN === true && $/);
    const block = d.slice(i, d.indexOf("\n    }\n", i));
    expect(block).toMatch(/bremse\("schreiben"/);
    expect(block).toMatch(/sofortAktion\(/);
    expect(block).toMatch(/protokoll\("schreiben"/);
    expect(block).toMatch(/zustellen\(store, \{ raum: s\.bestand/);
  });
  it("I-6 (Koordinator): der Sofortweg verlangt eine frische Sitzung, vor Bremse und Aktion", () => {
    const i = d.indexOf('pfad === "plan-sofort"');
    const block = d.slice(i, d.indexOf("\n    }\n", i));
    expect(block).toMatch(/^pfad === "plan-sofort" && req\.method === "POST"\) \{\s*if \(!frisch\(s\)\) return neuAnmelden\(\);/);
  });
  it("Schreiben unter der Raumsperre mit erwartetem Stand", () => {
    const q = readFileSync(path.join(WURZEL, "server/lib/plan-sofort.mjs"), "utf8");
    expect(q).toMatch(/unterRaumsperre\(/);
    expect(q).toMatch(/erwarteterStand: mit\.stand/);
  });
});

describe("Bestätigter Tausch: die Änderungshistorie entsteht im selben Schreiben (P13)", () => {
  /* Am 13. haben beide nach der Folge Früh; b1 hat hier Spät. */
  const lage = () => raum([betrieb({ extra: { abweichungen: { "b1|2099-05-13": "S" } } })]);
  const kreuz = [{ person: "a1", tag: "2099-05-13", wert: "S" }, { person: "b1", tag: "2099-05-13", wert: "F" }];
  const historie = async (r) => (await lesen(r)).bestand.mandanten[0].aenderungen;

  it("zwei Personen über Kreuz: je ein Eintrag mit Herkunft „tausch“, ein Schreiben", async () => {
    const r = await lage();
    const stand = Number((await lesen(r)).stand);
    const e = await sofort(r, kreuz, { extra: { tausch: true } });
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect(Number((await lesen(r)).stand)).toBe(stand + 1);
    const eintraege = await historie(r);
    expect(eintraege.map((x) => [x.personId, x.datum, x.von, x.nach, x.vorlauf, x.quelle])).toEqual([
      ["a1", "2099-05-13", "F", "S", 3, "tausch"], ["b1", "2099-05-13", "S", "F", 3, "tausch"]]);
    expect(new Set(eintraege.map((x) => x.id)).size).toBe(2);
    expect(eintraege[0].regelstand).toBeTruthy();
  });
  it("kein Tausch über Kreuz: die Einträge entstehen, aber ohne Herkunft (sie zählen in den Kennzahlen)", async () => {
    const r = await lage();
    const e = await sofort(r, [{ person: "a1", tag: "2099-05-13", wert: "S" }, { person: "b1", tag: "2099-05-13", wert: "-" }], { extra: { tausch: true } });
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect((await historie(r)).map((x) => [x.personId, x.von, x.nach, x.quelle])).toEqual([["a1", "F", "S", undefined], ["b1", "S", "-", undefined]]);
  });
  it("ohne `tausch` schreibt der Server keine Einträge; ein anderer Wert ist keine gültige Anfrage", async () => {
    const r = await lage();
    for (const tausch of [false, "ja", 1]) expect((await sofort(r, kreuz, { extra: { tausch } })).daten.code).toBe("anfrage-ungueltig");
    const e = await sofort(r, kreuz);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    expect(await historie(r)).toEqual([]);
  });
});
