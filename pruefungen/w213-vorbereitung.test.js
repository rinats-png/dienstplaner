/* ==========================================================================
   W213 Teil 2 und 3 (N-04 b): Vorbereitungsschalter CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG (Vorgabe aus, nur genau "true").
   Die Kundenleitung legt die Zuständigkeiten der Betriebsratszugänge ohne Person VOR der Aktivierung der serverseitigen Begrenzung fest und
   verwaltet sie selbst (POST /api/zugang-br-zustaendigkeit; GET /api/zugaenge-gemeinsam trägt `vertretung` mit der Inventur). Gespeichert wird
   nur `zustaendigkeitVorbereitet` am Zugang; `gruppe`/`einheit` (die Einräumung der Anmeldung) und alle Rechte bleiben unberührt.
   V1 aus: 404, nichts gespeichert, keine Inventur im Übersichtsantwort
   V2 an: Festlegen/Ändern/Entfernen, protokolliert; Einräumung, Sitzungen und gespeicherter Bestand bleiben; die Inventur zeigt die vorbereitete Einheit
   V3 effektive Rechte je Rolle vor und nach dem Schalter identisch (Sicht des Betriebs, auch mit gesetzter Vorbereitung)
   V4 nur die Leitung persönlich im eigenen Betrieb (Planung, Demo, personenlos, Platzhalter, Betreiber: 403; fremder Betrieb, personengebundener Zugang: 404)
   V5 keine automatische Erweiterung: ohne Festlegung oder mit unbekannter Einheit wird die Sicht nach Aktivierung minimal, nie weiter; ungültige Werte 400
   V6 der Schalter öffnet die Begrenzung nicht: /api/zugang-br-einheit bleibt 404
   Synthetische Daten, Temp-Ordner.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const N = "CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG";
const WIRT = "127.0.0.1:3000";
const RAUM = "w213-vb";
let wurzel, laden, daten, sitzungAnlegen, kontoSchreiben, kontoLesenStreng, ablageSchluessel, B, RECHTE, spurLesen;
const umgebung = {};
const T = {};
let nr = 0;
const CODES = { leitung: "W213-LEIT-UNG01", brOhne: "W213-BROH-NEEE1", brMit: "W213-BRMI-TTTT1", brFremd: "W213-BRFR-EMDD1", brE1: "W213-BRE1-LOGIN1", planer: "W213-PLAN-OHNE1" };
const kurz = (c) => ablageSchluessel(c).slice(-8);
const konto = (code, felder) => kontoSchreiben(laden(), ablageSchluessel(code), {
  name: `Name ${code}`, bestand: RAUM, rolle: "betriebsrat", person: null, betrieb: 0, mandantId: "m-a", demo: false,
  angelegt: "2026-12-01T10:00:00.000Z", ...felder });
const person = (id, rolle, e = "e1") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: e, status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e }] });
const betrieb = (id) => ({ id, name: `Betrieb ${id} (synthetisch)`, status: "aktiv", tarif: "pro",
  einheiten: [{ id: "e1", name: "E1" }, { id: "e2", name: "E2" }], dienstarten: [],
  personen: [person("l1", "leitung"), person("p1", "planer"), person("b1", "betriebsrat"), person("m1", "mitarbeiter"), person("m2", "mitarbeiter", "e2")],
  einstellungen: {}, abweichungen: { "m1|2026-12-01": { dienst: "F" }, "m2|2026-12-01": { dienst: "F" } }, anfragen: [], nachrichten: [], abwesenheiten: [] });
const anfrage = async (pfad, { methode = "GET", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.213.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const roh = await a.text();
  let d = {}; try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: a.status, roh, ...d };
};
const setzen = (token, rumpf) => anfrage("/api/zugang-br-zustaendigkeit", { methode: "POST", token, rumpf });
const gespeichert = (code) => kontoLesenStreng(laden(), ablageSchluessel(code));

beforeAll(async () => {
  for (const k of ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", N, "CENTRIC_BR_GELTUNG_SERVER"]) umgebung[k] = process.env[k];
  delete process.env.CENTRIC_BR_GELTUNG_SERVER;
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w213-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w213-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  spurLesen = schutz.spurLesen;
  daten = (await import("../server/funktionen/daten.mjs")).default;
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  ({ kontoSchreiben, kontoLesenStreng } = await import("../server/lib/konten.mjs"));
  ({ ablageSchluessel } = await import("../server/lib/codes.mjs"));
  B = await import("../server/lib/bestand.mjs");
  RECHTE = await import("../server/lib/rechte.mjs");
  await B.bestandSchreiben(laden(), RAUM, { version: 9, mandanten: [betrieb("m-a"), betrieb("m-b")] }, { durch: "Pruefung" });
  await konto(CODES.leitung, { rolle: "leitung", person: "l1" });
  await konto(CODES.brOhne, {});
  await konto(CODES.brMit, { person: "b1" });
  await konto(CODES.brE1, { gruppe: "e1" });
  await konto(CODES.brFremd, { mandantId: "m-b", betrieb: 1 });
  await konto(CODES.planer, { rolle: "planer" });
  const sitz = (rolle, extra = {}) => {
    const person = Object.hasOwn(extra, "person") ? extra.person : rolle === "leitung" ? "l1" : "p1";
    const mandantId = Object.hasOwn(extra, "mandantId") ? extra.mandantId : "m-a";
    const passtZuLeitung = rolle === "leitung" && person === "l1" && mandantId === "m-a";
    return sitzungAnlegen({ bestand: RAUM, name: "Lea Leitung", rolle, person,
      betrieb: 0, mandantId, ...(passtZuLeitung ? { konto: ablageSchluessel(CODES.leitung) } : {}), zweifaktor: true, ...extra }, 3600000).then((x) => x.token);
  };
  T.leitung = await sitz("leitung");
  T.planer = await sitz("planer");
  T.demo = await sitz("leitung", { demo: true });
  T.ohnePerson = await sitz("leitung", { person: null });
  T.platzhalter = await sitz("leitung", { platzhalter: true });
  T.betreiber = await sitz("betreiber", { person: null, mandantId: null });
  T.altLeitung = await sitz("leitung");                                   // nur für den Test „nicht frisch“
  T.brPerson = await sitz("betriebsrat", { person: "b1" });
  T.brOhnePerson = await sitz("betriebsrat", { person: null });
  T.mitarbeiter = await sitz("mitarbeiter", { person: "m1" });
  T.sicherung = await sitz("leitung", { nurSicherung: true });
}, 120000);
afterAll(async () => {
  for (const [k, v] of Object.entries(umgebung)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("ohne Schalter (V1)", () => {
  beforeAll(() => { delete process.env[N]; });
  it("404, nichts gespeichert, keine Inventur in der Übersicht", async () => {
    const r = await setzen(T.leitung, { kennung: kurz(CODES.brOhne), einheit: "e1" });
    expect(r.status).toBe(404);
    expect((await gespeichert(CODES.brOhne)).zustaendigkeitVorbereitet).toBeUndefined();
    const g = await anfrage("/api/zugaenge-gemeinsam", { token: T.leitung });
    expect(g.status, g.roh).toBe(200);
    expect(g).not.toHaveProperty("vertretung");
  });
  it("nur genau true schaltet ein", async () => {
    for (const w of ["1", "TRUE", " true", "an"]) {
      process.env[N] = w;
      expect((await setzen(T.leitung, { kennung: kurz(CODES.brOhne), einheit: "e1" })).status, w).toBe(404);
    }
    delete process.env[N];
  });
});

describe("mit Schalter", () => {
  beforeAll(() => { process.env[N] = "true"; });
  afterAll(() => { delete process.env[N]; });

  it("V2 Festlegen, Ändern, Entfernen; Einräumung und Sitzungen bleiben, protokolliert", async () => {
    const vorher = await gespeichert(CODES.brOhne);
    const r = await setzen(T.leitung, { kennung: kurz(CODES.brOhne), einheit: "e1" });
    expect(r.status, r.roh).toBe(200);
    expect(r).toMatchObject({ ok: true, kennung: kurz(CODES.brOhne), einheit: "e1", vorher: null });
    let k = await gespeichert(CODES.brOhne);
    expect(k.zustaendigkeitVorbereitet).toMatchObject({ einheit: "e1" });
    expect(k.gruppe).toBe(vorher.gruppe);                                                     // die Einräumung der Anmeldung bleibt
    expect(k.einheit).toBe(vorher.einheit);
    const g = await anfrage("/api/zugaenge-gemeinsam", { token: T.leitung });
    const z = g.vertretung.zugaenge.find((x) => x.kennung === kurz(CODES.brOhne));
    expect(z.vorbereitet).toBe("e1");
    expect(z.nachherVorbereitet.umfang).toBe("einheit:e1");
    expect(z.nachherEingeraeumt.umfang).toBe("minimal");                                      // wirkt erst nach ausdrücklicher Übernahme, nicht von selbst
    expect(z.abweichung).toBe(true);
    expect(g.vertretung.offen).toBeGreaterThanOrEqual(1);
    expect(g.vertretung.begrenzungAktiv).toBe(false);
    expect((await setzen(T.leitung, { kennung: kurz(CODES.brOhne), einheit: "e2" })).vorher).toBe("e1");
    const weg = await setzen(T.leitung, { kennung: kurz(CODES.brOhne), einheit: null });
    expect(weg.status, weg.roh).toBe(200);
    k = await gespeichert(CODES.brOhne);
    expect(k.zustaendigkeitVorbereitet).toBeUndefined();
    const spur = JSON.stringify((await spurLesen(1)).filter((x) => x.art === "zugaenge" && x.ausgang === "erfolg"));
    expect(spur).toContain("Zuständigkeit Betriebsrat-Zugang");
    expect(spur).not.toContain(CODES.brOhne);
  });
  it("V3 echte Anmeldung mit dem Betriebsratscode: Sitzungseinheit und Antwort von /api/bestand vor und nach der Festlegung identisch (Schalter aus und an)", async () => {
    const einmal = async () => {
      const a = await anfrage("/api/anmelden", { methode: "POST", rumpf: { zugangscode: CODES.brE1 } });
      expect(a.status, a.roh).toBe(200);
      const token = a.token || a.sitzung;
      expect(token, a.roh).toBeTruthy();
      const b = await anfrage("/api/bestand", { token });
      expect(b.status, b.roh).toBe(200);
      const { etag, ...rest } = b; // eslint-disable-line no-unused-vars
      return JSON.stringify({ einheit: b.einheit, rolle: b.rolle, person: b.person, bestand: b.bestand, rest: Object.keys(rest).sort() });
    };
    for (const geltung of [undefined, "true"]) {
      if (geltung === undefined) delete process.env.CENTRIC_BR_GELTUNG_SERVER; else process.env.CENTRIC_BR_GELTUNG_SERVER = geltung;
      const vorher = await einmal();
      expect(JSON.parse(vorher).einheit).toBe("e1");                                         // die Einräumung der Anmeldung
      expect((await setzen(T.leitung, { kennung: kurz(CODES.brE1), einheit: "e2" })).status).toBe(200);
      expect((await gespeichert(CODES.brE1)).gruppe).toBe("e1");
      expect(await einmal()).toBe(vorher);                                                   // gleiche Einheit, gleiche Antwort (auch bei aktiver Begrenzung)
      expect((await setzen(T.leitung, { kennung: kurz(CODES.brE1), einheit: null })).status).toBe(200);
      expect(await einmal()).toBe(vorher);
    }
    delete process.env.CENTRIC_BR_GELTUNG_SERVER;
  });
  it("V3b Sicht und Rechte je Rolle vor und nach dem Schalter identisch", async () => {
    const g = (await B.bestandLesen(laden(), RAUM)).bestand;
    const rollen = [["betriebsrat", null, "e1"], ["betriebsrat", null, "ALLE"], ["betriebsrat", null, null], ["betriebsrat", "b1", null],
      ["leitung", "l1", null], ["planer", "p1", null], ["mitarbeiter", "m1", null], ["subplaner", "p1", null]];
    const sichten = () => rollen.map(([rolle, p, einheit]) => JSON.stringify(RECHTE.bestandFuerRolle(g, { rolle, person: p, einheit, betrieb: 0 })));
    const rechte = () => ["org.edit", "roles.assign", "audit.view", "export.data", "plan.publish"].map((r) => rollen.map(([rolle]) => RECHTE.darf(rolle, r)));
    delete process.env[N];
    const aus = sichten(), rAus = rechte();
    process.env[N] = "true";
    expect(sichten()).toEqual(aus);
    expect(rechte()).toEqual(rAus);
  });
  it("V4 nur die Leitung persönlich im eigenen Betrieb", async () => {
    for (const t of ["planer", "demo", "ohnePerson", "platzhalter", "betreiber", "brPerson", "brOhnePerson", "mitarbeiter", "sicherung"]) {
      const r = await setzen(T[t], { kennung: kurz(CODES.brOhne), einheit: "e1" });
      expect(r.status, t).toBe(t === "sicherung" ? 401 : 403);       // eine Sicherungssitzung gilt für diesen Weg gar nicht als Sitzung (zentraler Leser)
    }
    expect((await setzen(T.leitung, { kennung: kurz(CODES.brFremd), einheit: "e1" })).status).toBe(404);   // anderer Betrieb
    expect((await setzen(T.leitung, { kennung: kurz(CODES.brMit), einheit: "e1" })).status).toBe(404);     // personengebunden
    expect((await gespeichert(CODES.brOhne)).zustaendigkeitVorbereitet).toBeUndefined();
    expect((await setzen(undefined, { kennung: kurz(CODES.brOhne), einheit: "e1" })).status).toBe(401);
    /* Leitung ohne frische Anmeldung (älter als zwanzig Minuten): neu anmelden, nichts gespeichert (nur Date gefälscht). */
    vi.useFakeTimers({ now: new Date(Date.now() + 25 * 60 * 1000), toFake: ["Date"] });
    let alt;
    try { alt = await setzen(T.altLeitung, { kennung: kurz(CODES.brOhne), einheit: "e1" }); } finally { vi.useRealTimers(); }
    expect(alt.status).toBe(403);
    expect(alt.neuAnmelden).toBe(true);
    expect((await gespeichert(CODES.brOhne)).zustaendigkeitVorbereitet).toBeUndefined();
    const g = await anfrage("/api/zugaenge-gemeinsam", { token: T.planer });
    expect(g.status).toBe(403);
  });
  it("V5 keine automatische Erweiterung, ungültige Werte abgewiesen", async () => {
    for (const w of ["e9", "alle", 1, {}, " e1"]) expect((await setzen(T.leitung, { kennung: kurz(CODES.brOhne), einheit: w })).status, String(w)).toBe(400);
    expect((await setzen(T.leitung, { kennung: "zz", einheit: "e1" })).status).toBe(400);
    const g = await anfrage("/api/zugaenge-gemeinsam", { token: T.leitung });
    const z = g.vertretung.zugaenge.find((x) => x.kennung === kurz(CODES.brOhne));
    expect(z.nachherEingeraeumt.umfang).toBe("minimal");                                                              // ohne Festlegung nie weiter
    expect(z.mehrdeutig).toBe(true);
    const mitBr = g.vertretung.personengebunden.find((x) => x.kennung === kurz(CODES.brMit));
    expect(mitBr.wirkung).toBe("unberuehrt");
  });
  it("V6 der Schalter öffnet die Begrenzung nicht: /api/zugang-br-einheit bleibt 404", async () => {
    const r = await anfrage("/api/zugang-br-einheit", { methode: "POST", token: T.leitung, rumpf: { kennung: kurz(CODES.brOhne), einheit: "e1" } });
    expect(r.status).toBe(404);
    expect((await gespeichert(CODES.brOhne)).gruppe).toBeUndefined();
  });
});
