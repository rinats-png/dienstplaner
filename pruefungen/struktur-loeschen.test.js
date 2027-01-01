/* ==========================================================================
   STRUKTUR: Qualifikation und Einheit entfernen (Einstellungen > Struktur und Regelwerk)

   Lücke: Das Kreuz entfernte eine Qualifikation sofort und ohne Frage von allen Personen und aus den Dienstarten, auch eine als
   § 34a-Nachweis gekennzeichnete; bei den Einheiten fehlten die Regel „mindestens eine“ (ohne sie bricht „Person hinzufügen“) und der
   Löschschutz für Objekte und Posten, den der Server schon kennt. Geprüft wird
     - die Zählung der Folgen und der Text der Rückfrage (Personen, Dienstarten, Nachweise, § 34a),
     - die Aktion: Abbruch ändert nichts und sagt es; Zusage entfernt und meldet zurück; ohne Browserfenster keine Frage,
     - die Einheit: nicht die letzte, nicht mit Objekt oder Posten, Pool zählt nicht als Ersatz,
     - der Server: die Schichtverantwortung entfernt keine Qualifikation (403), Leitung und Planung schon (RECHTEMATRIX).
   Erfundene Daten, Wegwerfablage, feste Uhr.
   zeit-ok: Die Uhr ist eingefroren (Fake-Timer, Daten der Prüfung); keine Messung gegen die echte Zeit.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { aktionenBetrieb } from "../src/app/aktionen/betrieb.js";
import { qualLoeschFolgen, qualLoeschText, einheitLoeschHindernis, objektVerweise } from "../src/lib/struktur-loeschen.js";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-11-05T09:00:00Z";
let wurzel, laden, daten, B, G, sitzungAnlegen;
const kopie = (x) => JSON.parse(JSON.stringify(x));
const person = (id, rolle) => ({ id, rolle, vorname: "V", nachname: `N${id}`, status: "aktiv", eintritt: "2020-01-01", austritt: null,
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], bereich: "ALLE", wochenstunden: 40, urlaubsanspruch: 30,
  qualifikationen: [], einschraenkungen: {} });
const PERSONEN = () => [person("l1", "leitung"), person("l2", "leitung"), person("p1", "planer"), person("s1", "subplaner"), person("a1", "mitarbeiter"), person("a2", "mitarbeiter")];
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
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.78.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}/api/${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  let d = {}; try { d = await a.json(); } catch { /* leer */ }
  return { status: a.status, ...d };
}
let raumNr = 0;
async function neuerRaum() {
  const raum = `stamm-${++raumNr}`;
  await B.bestandSchreiben(laden(), raum, G.personenAngleichen(G.uebergabenAngleichen(bestand())), { durch: "Pruefung" });
  const token = {};
  for (const [id, rolle] of [["l1", "leitung"], ["p1", "planer"], ["s1", "subplaner"]])
    token[id] = (await sitzungAnlegen({ bestand: raum, name: `V N${id}`, rolle, person: id, betrieb: 0, mandantId: "m1", einheit: "e1" }, 3600 * 1000)).token;
  return { raum, token };
}
const personIn = async (raum, id) => (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0].personen.find((p) => p.id === id);
const lesen = (token) => anfrage("bestand", { token });
const mit = (liste, id, f) => liste.map((p) => (p.id === id ? { ...p, ...f } : p));
function voll(token, g, fn) {
  const b = kopie(g.bestand);
  b.mandanten[0].personen = fn(b.mandanten[0].personen);
  return anfrage("bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-stamm-"));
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
  vi.useFakeTimers({ toFake: ["Date"] });   // zeit-ok: feste Uhr für die Prüfung
  vi.setSystemTime(new Date(JETZT));
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

const QUALS = [{ id: "q1", name: "Ersthelfer", kurz: "EH", farbe: "#123456" }, { id: "q2", name: "Sachkunde", kurz: "SK", farbe: "#654321", s34a: "sachkunde" }];
function betrieb() {
  const m = bestand().mandanten[0];
  m.qualifikationen = kopie(QUALS);
  m.dienstarten = [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindestQual: { q1: 1, q2: 0 } }];
  m.personen = m.personen.map((p) => (p.id === "a1" ? { ...p, qualifikationen: ["q1", "q2"], qualNachweise: [{ qualId: "q2", ablauf: "2027-01-01", datei: null, vorhanden: true }] }
    : p.id === "a2" ? { ...p, qualifikationen: ["q1"] } : p));
  return m;
}

describe("Folgen und Text der Rückfrage", () => {
  it("zählt Personen, Dienstarten mit Anforderung > 0, Aufgaben und Personen mit gespeichertem Nachweis", () => {
    expect(qualLoeschFolgen(betrieb(), "q1")).toEqual({ name: "Ersthelfer", personen: 2, dienstarten: 1, aufgaben: 0, nachweise: 0, s34a: false });
    expect(qualLoeschFolgen(betrieb(), "q2")).toEqual({ name: "Sachkunde", personen: 1, dienstarten: 0, aufgaben: 0, nachweise: 1, s34a: true });
    const mitAufgabe = { ...betrieb(), aufgaben: [{ id: "auf1", name: "Brandschutz", qualifikationId: "q1" }, { id: "auf2", name: "Andere", qualifikationId: "q2" }] };
    expect(qualLoeschFolgen(mitAufgabe, "q1").aufgaben).toBe(1);
    expect(qualLoeschText(qualLoeschFolgen(mitAufgabe, "q1"))).toContain("in 1 Aufgabe");
    expect(qualLoeschFolgen(betrieb(), "gibt-es-nicht")).toBeNull();
  });
  it("anonymisierte Personen zählen nicht mit", () => {
    const m = betrieb();
    m.personen = m.personen.map((p) => (p.id === "a2" ? { ...p, anonym: true } : p));
    expect(qualLoeschFolgen(m, "q1").personen).toBe(1);
  });
  it("der Text nennt die Folgen, die Daten und § 34a", () => {
    const t1 = qualLoeschText(qualLoeschFolgen(betrieb(), "q1"));
    expect(t1).toContain("Die Qualifikation „Ersthelfer\" entfernen?");
    expect(t1).toContain("bei 2 Personen entfernt");
    expect(t1).toContain("in 1 Dienstart");
    expect(t1).not.toContain("§ 34a");
    const t2 = qualLoeschText(qualLoeschFolgen(betrieb(), "q2"));
    expect(t2).toContain("bei 1 Person entfernt");
    expect(t2).toContain("Nachweise von 1 Person bleiben als Daten erhalten");
    expect(t2).toContain("ACHTUNG: Sie ist als Nachweis nach § 34a GewO gekennzeichnet");
    const leer = { ...betrieb(), qualifikationen: [...QUALS, { id: "q3", name: "Leer", kurz: "LR" }] };
    expect(qualLoeschText(qualLoeschFolgen(leer, "q3"))).toContain("keiner Person und keiner Dienstart zugeordnet");
  });
});

describe("Aktion loescheQual", () => {
  afterEach(() => vi.unstubAllGlobals());
  const aufbau = () => {
    let m = betrieb();
    const meldungen = [];
    const akt = aktionenBetrieb({ mUpd: (f) => { m = f(m); }, melde: (t) => meldungen.push(t), sitz: { mandant: m }, ref: {}, serverstandNachladen: async () => null });
    return { akt, meldungen, get m() { return m; } };
  };
  it("Abbruch der Rückfrage ändert nichts und sagt es", () => {
    const fragen = [];
    vi.stubGlobal("window", { confirm: (t) => { fragen.push(t); return false; } });
    const t = aufbau();
    t.akt.loescheQual("q2");
    expect(fragen).toHaveLength(1);
    expect(fragen[0]).toContain("§ 34a");
    expect(t.m.qualifikationen).toHaveLength(2);
    expect(t.m.personen.find((p) => p.id === "a1").qualifikationen).toEqual(["q1", "q2"]);
    expect(t.meldungen).toEqual(["Die Qualifikation „Sachkunde\" wurde nicht entfernt."]);
  });
  it("Zusage entfernt sie bei Personen und Dienstarten, behält die Nachweise und meldet zurück", () => {
    vi.stubGlobal("window", { confirm: () => true });
    const t = aufbau();
    t.akt.loescheQual("q1");
    expect(t.m.qualifikationen.map((q) => q.id)).toEqual(["q2"]);
    expect(t.m.personen.find((p) => p.id === "a1").qualifikationen).toEqual(["q2"]);
    expect(t.m.dienstarten[0].mindestQual).toEqual({ q2: 0 });
    t.akt.loescheQual("q2");
    expect(t.m.personen.find((p) => p.id === "a1").qualNachweise).toHaveLength(1);
    expect(t.meldungen).toEqual(["Die Qualifikation „Ersthelfer\" wurde entfernt (bei 2 Personen).", "Die Qualifikation „Sachkunde\" wurde entfernt (bei 1 Person)."]);
  });
  it("ohne Browserfenster (Prüfung, Server-Rendering) entfällt die Frage", () => {
    const t = aufbau();
    t.akt.loescheQual("q1");
    expect(t.m.qualifikationen.map((q) => q.id)).toEqual(["q2"]);
  });
  it("SI-07: setzt m.aufgaben[].qualifikationId beim Entfernen sauber auf null statt verwaister ID", () => {
    let m = { ...betrieb(), aufgaben: [{ id: "auf1", name: "Ersthilfe", qualifikationId: "q1" }, { id: "auf2", name: "Wache", qualifikationId: "q2" }] };
    const meldungen = [];
    const akt = aktionenBetrieb({ mUpd: (f) => { m = f(m); }, melde: (t) => meldungen.push(t), sitz: { mandant: m }, ref: {}, serverstandNachladen: async () => null });
    akt.loescheQual("q1");
    expect(m.aufgaben).toEqual([{ id: "auf1", name: "Ersthilfe", qualifikationId: null }, { id: "auf2", name: "Wache", qualifikationId: "q2" }]);
    expect(meldungen[0]).toContain("aus 1 Aufgabe gelöst");
  });
});

describe("Einheit entfernen", () => {
  const mitEinheiten = (extra = {}) => ({ einheitLabel: "Wohnbereich", einheiten: [{ id: "e1", name: "WB 1" }, { id: "e2", name: "WB 2" }], personen: [], rotationen: [], ...extra });
  it("die letzte Einheit bleibt; eine Pool-Einheit ersetzt sie nicht", () => {
    expect(einheitLoeschHindernis(mitEinheiten(), "e2")).toBeNull();
    const eine = mitEinheiten({ einheiten: [{ id: "e1", name: "WB 1" }] });
    expect(einheitLoeschHindernis(eine, "e1")).toMatch(/mindestens eine Einheit \(Wohnbereich\)/);
    const nurPool = mitEinheiten({ einheiten: [{ id: "e1", name: "WB 1" }, { id: "pool", name: "Pool", pool: true }] });
    expect(einheitLoeschHindernis(nurPool, "e1")).toMatch(/mindestens eine Einheit/);
    expect(einheitLoeschHindernis(nurPool, "pool")).toBeNull();
    expect(einheitLoeschHindernis(eine, "unbekannt")).toBeNull();
  });
  it("kein Objekt und kein Posten darf auf sie zeigen", () => {
    const m = mitEinheiten({ objekte: [{ id: "o1", einheitId: "e2", posten: [{ id: "p1", einheitId: "e2" }, { id: "p2", einheitId: "e1" }] }, { id: "o2", einheitId: "e1" }] });
    expect(objektVerweise(m, "e2")).toBe(2);
    expect(objektVerweise(m, "e1")).toBe(2);
    expect(einheitLoeschHindernis(m, "e2")).toBe("2 Objekte oder Posten sind der Einheit zugeordnet. Erst die Zuordnung lösen.");
    expect(einheitLoeschHindernis(mitEinheiten({ objekte: [{ id: "o", einheitId: "e2" }] }), "e2")).toMatch(/^Ein Objekt oder Posten ist/);
  });
  it("die Aktion lässt den Bestand unverändert und sagt warum", () => {
    let m = mitEinheiten({ einheiten: [{ id: "e1", name: "WB 1" }] });
    const meldungen = [];
    aktionenBetrieb({ mUpd: (f) => { m = f(m); }, melde: (t) => meldungen.push(t), sitz: {} }).loescheEinheit("e1");
    expect(m.einheiten).toHaveLength(1);
    expect(meldungen).toHaveLength(1);
    expect(meldungen[0]).toMatch(/mindestens eine Einheit/);
  });
});

describe("Server: Rechte beim Entfernen einer Qualifikation", () => {
  const ohneQual = (l, id) => l.filter((q) => q.id !== id);
  async function stand() {
    const raum = `struktur-${++raumNr}`;
    const b = G.personenAngleichen(G.uebergabenAngleichen(bestand()));
    b.mandanten[0].qualifikationen = kopie(QUALS);
    await B.bestandSchreiben(laden(), raum, b, { durch: "Pruefung" });
    const token = {};
    for (const [id, rolle] of [["l1", "leitung"], ["p1", "planer"], ["s1", "subplaner"]])
      token[id] = (await sitzungAnlegen({ bestand: raum, name: `V N${id}`, rolle, person: id, betrieb: 0, mandantId: "m1", einheit: "e1" }, 3600 * 1000)).token;
    return { raum, token };
  }
  const entfernen = async (token) => {
    const g = await anfrage("bestand", { token });
    const b = kopie(g.bestand);
    b.mandanten[0].qualifikationen = ohneQual(b.mandanten[0].qualifikationen, "q1");
    return anfrage("bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag, durch: "Pruefung" } });
  };
  const quals = async (raum) => (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0].qualifikationen.map((q) => q.id);
  it("Schichtverantwortung: 403, Bestand unverändert (die Liste der Qualifikationen gehört Leitung und Planung)", async () => {
    const { raum, token } = await stand();
    const r = await entfernen(token.s1);
    expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(403);
    expect(await quals(raum)).toEqual(["q1", "q2"]);
  });
  it("Leitung darf (R-02, org.edit); Planung erhält 403 und der Bestand bleibt unverändert", async () => {
    const a = await stand();
    expect((await entfernen(a.token.l1)).status).toBe(200);
    expect(await quals(a.raum)).toEqual(["q2"]);
    const b = await stand();
    expect((await entfernen(b.token.p1)).status).toBe(403);
    expect(await quals(b.raum)).toEqual(["q1", "q2"]);
  });
});
