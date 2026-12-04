/* S7 nach Betreiberentscheidung 04.12.2026 09:00 Nr. 1 (W52, docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-04-0900.md):
   Vier-Augen-Prinzip als Standard; die zweite freigebende Person muss keine zweite Leitung sein. Eine andere
   personengebundene, ausdrücklich für die Lohnfreigabe berechtigte Person des Betriebs darf die zweite Freigabe geben —
   ohne Selbstfreigabe, ohne Mehrfachidentität, ohne pauschale Rechteerweiterung. Gibt es keine zweite berechtigte Person,
   bleibt die reguläre Freigabe gesperrt. Stichtag frühestens 2027-02, keine automatische globale Aktivierung: Einführung je
   Betrieb durch den Betreiber (zweiter Faktor, Protokoll), mindestens ein Monat Vorankündigung, nie rückwirkend.
   Dunkel: CENTRIC_LOHN_FREIGABE_PERSON (Einzelrecht) und CENTRIC_LOHN_FREIGABE_STANDARD_AB (frühester Monat, Notaus).
   Über den echten Serverweg (server/funktionen/daten.mjs), Wegwerfablage, erfundene Daten. */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { VERSION } from "../src/migration.js";

const WIRT = "127.0.0.1:3000";
const JETZT = "2027-04-10T09:00:00Z";
const SCHALTER = ["CENTRIC_LOHN_ZWEITE_FREIGABE", "CENTRIC_LOHN_STORNO", "CENTRIC_LOHN_FOLGEMONATE", "CENTRIC_LOHN_FREIGABE_STANDARD_AB",
  "CENTRIC_LOHN_AUSNAHME_GESETZLICH", "CENTRIC_LOHN_FREIGABE_PERSON"];
let wurzel, zustand, laden, daten, B, sitzungAnlegen, A, FL, S, LP, LSt, K, ZF, BZ;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-s7-person-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-s7-person-zustand-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  daten = (await import("../server/funktionen/daten.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  A = await import("../src/App.jsx");
  FL = await import("../src/lib/fachlogik.js");
  S = await import("../server/lib/schalter.mjs");
  LP = await import("../server/lib/lohnfreigabe-person.mjs");
  LSt = await import("../server/lib/lohn-standard.mjs");
  K = await import("../server/lib/konten.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});
afterEach(() => { for (const k of SCHALTER) delete process.env[k]; vi.setSystemTime(new Date(JETZT)); });

const M1 = "2027-02", M2 = "2027-03";
const ROLLEN = { l1: "leitung", p1: "planer", p2: "planer", a1: "mitarbeiter", a2: "mitarbeiter" };
const TAGE = { "2027-02": ["01", "02", "03", "04", "06"], "2027-03": ["01", "02", "03", "04", "06"] };
/** Ein Betrieb mit genau einer Leitung (l1), zwei Planungen (p1, p2) und zwei Beschäftigten. */
function betrieb({ standard = null, mitP1 = false, rollen = ROLLEN, extra = {} } = {}) {
  const m = A.leererMandant("Lohn S7 Person (erfunden)", "pflege");
  const e1 = m.einheiten[0].id;
  const ohneVorgabe = { mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} };
  m.id = "m1";
  m.bundesland = "BY";
  m.dienstarten = [{ ...m.dienstarten[0], ...ohneVorgabe, id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel" }];
  m.einstellungen = { ...m.einstellungen, nachtVon: "23:00", nachtBis: "06:00", ruhezeit: 11,
    ...(standard ? { lohnFreigabeStandard: { ab: standard, eingefuehrtAm: "2026-12-01T09:00:00.000Z", von: "betreiber" } } : {}) };
  m.zuschlaege = [{ id: "z-sa", art: "samstag", name: "Samstag", prozent: 10, aktiv: true }];
  m.personen = Object.keys(rollen).map((id, i) => ({ ...A.zugangsPerson(rollen[id], e1, i + 1), id, vorname: "V", nachname: id.toUpperCase(),
    personalnummer: `P${i + 1}`, rolle: rollen[id], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }],
    imSchichtdienst: false, wochenstunden: 39, geburtstag: "1985-01-01" }));
  m.abweichungen = {}; m.erfassung = {};
  for (const id of mitP1 ? ["a1", "a2", "p1"] : ["a1", "a2"]) for (const [mon, tage] of Object.entries(TAGE)) for (const t of tage) {
    m.abweichungen[`${id}|${mon}-${t}`] = "F";
    m.erfassung[`${id}|${mon}-${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
  }
  m.einstempeln = {}; m.abwesenheiten = []; m.anfragen = []; m.nachrichten = []; m.monatsabschluss = {};
  return { ...m, ...extra };
}

let nr = 0;
const anfrage = async (pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = { host: WIRT, origin: `http://${WIRT}`, "x-forwarded-for": `10.52.${Math.floor(nr / 250) % 250}.${nr % 250}` };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const a = await daten(new Request(`http://${WIRT}${pfad.startsWith("/api/") ? pfad : `/api/${pfad}`}`, { method: methode, headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }) }), {});
  const text = await a.text();
  let d = {}; try { d = JSON.parse(text); } catch { /* leer */ }
  return { status: a.status, roh: text, ...d };
};
/** W52-Review: ein persönlicher Zugangscode der Person (Konto in der Ablage) mit aktivem zweitem Faktor — `alterTage`:
    wie lange der Zugang besteht, `geheimnis`: das TOTP-Geheimnis (erfunden). Gibt den Speicherschlüssel des Codes zurück. */
const zugangAnlegen = async (id, raum, { alterTage = 60, geheimnis = `geheim-${raum}-${id}`, faktor = true, rolle } = {}) => {
  nr += 1;
  const schluessel = `pruef-${raum}-${id}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, { bestand: raum, rolle: rolle || ROLLEN[id], person: id, betrieb: 0, mandantId: "m1",
    name: `V ${id.toUpperCase()}`, angelegt: new Date(Date.now() - alterTage * 86400000).toISOString() });
  if (faktor) {
    const fid = BZ.rollenZweifaktorId(schluessel);
    await laden().setJSON(`zweifaktor:${fid}`, { stand: "aktiv", geheimnis: ZF.verschluesseln(Buffer.from(geheimnis), fid), generation: 1,
      aktiviert: new Date(Date.now() - alterTage * 86400000).toISOString() });
  }
  return schluessel;
};
/** Sitzung einer Person; `zf`: mit bestandenem zweitem Faktor (personengebunden); `zugang`: Angaben für zugangAnlegen,
    ein Speicherschlüssel (vorhandener Code) oder `false` (ohne Zugangscode). */
const token = async (id, raum, { zf = true, rolle, zugang = {} } = {}) => {
  const konto = zugang === false ? null : (typeof zugang === "string" ? zugang : await zugangAnlegen(id, raum, { rolle, ...zugang }));
  return (await sitzungAnlegen({ bestand: raum, name: `V ${id.toUpperCase()}`, rolle: rolle || ROLLEN[id], person: id, betrieb: 0, mandantId: "m1",
    einheit: null, ...(konto ? { konto } : {}), ...(zf ? { zweifaktor: true } : {}) }, 24 * 3600 * 1000)).token;
};
/** Das Einzelrecht direkt im Bestand, vergeben vor `tage` Tagen (nach Karenz und Mindestalter wirksam; der Vergabeweg selbst
    ist eigens geprüft). */
const vergeben = async (raum, id, tage = 20) => {
  const m = await mandant(raum);
  await schreiben(raum, { ...m, personen: m.personen.map((p) => (p.id === id
    ? { ...p, lohnfreigabe: { am: new Date(Date.now() - tage * 86400000).toISOString(), von: "l1", rolle: p.rolle,
      kennung: `lf-${randomBytes(12).toString("hex")}` } } : p)) });
};
const betreiber = async (raum, { zf = true } = {}) => (await sitzungAnlegen({ bestand: raum, name: "Betreiber", rolle: "betreiber", person: null,
  betrieb: 0, mandantId: null, einheit: null, ...(zf ? { zweifaktor: true } : {}) }, 3600 * 1000)).token;
const mandant = async (raum) => (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
const schreiben = async (raum, m) => { await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" }); };
const TROTZ = { trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" };
const GRUND = "Berichtigung nach Betriebsprüfung der Rentenversicherung, Bescheid vom 01.04.2027";
const post = (t, monat, rumpf) => anfrage("monatsabschluss", { token: t, rumpf: { monat, ...rumpf } });
const recht = (t, personId, erteilen = true) => anfrage("/api/lohnfreigabe-recht", { token: t, rumpf: { personId, erteilen } });
const sicht = async (t) => (await anfrage("bestand", { methode: "GET", token: t })).bestand.mandanten[0];
const stand = async (t, monat) => FL.lohnexportStand(await sicht(t), monat);
const person = async (raum, id) => (await mandant(raum)).personen.find((p) => p.id === id);
/** Einzelrecht an und Standard ab M1 (Betrieb eingeführt). */
const an = () => { process.env.CENTRIC_LOHN_FREIGABE_PERSON = "true"; process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = M1; };
/** Den Ist-Stand einer Person an einem Samstag ändern (PUT durch die Person mit dem Token). */
const istAendern = async (t, tag = "a1|2027-02-06") => {
  const g = await anfrage("bestand", { methode: "GET", token: t });
  const b = JSON.parse(JSON.stringify(g.bestand));
  delete b.mandanten[0].abweichungen[tag];
  delete b.mandanten[0].erfassung[tag];
  const put = await anfrage("bestand", { methode: "PUT", token: t, rumpf: { bestand: b, etag: g.etag } });
  expect(put.status, put.roh).toBe(200);
};

describe("Nr. 1: Einzelrecht „Lohnfreigabe“ — nur durch die Leitung, nur einzeln, protokolliert", { timeout: 240000 }, () => {
  it("Schalter aus: kein Weg (404), ein gespeichertes Recht wirkt nicht, die Liste der Berechtigten bleibt wie bisher", async () => {
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = M1;
    const raum = "s7p-aus";
    const m = betrieb({ standard: M1 });
    await schreiben(raum, { ...m, personen: m.personen.map((p) => (p.id === "p1" ? { ...p, lohnfreigabe: { am: "2027-01-01T00:00:00.000Z", von: "l1", rolle: "planer" } } : p)) });
    const tL1 = await token("l1", raum);
    const r = await recht(tL1, "p2");
    expect(r.status, r.roh).toBe(404);
    expect((await person(raum, "p2")).lohnfreigabe).toBeUndefined();
    const { freigabeBerechtigte } = await import("../server/lib/rechte.mjs");
    expect(freigabeBerechtigte(await mandant(raum), "2027-04-10")).toEqual(["l1"]);
    const tP1 = await token("p1", raum);
    expect((await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const fg = await post(tP1, M1, { aktion: "lohnexport-freigeben", ...(await stand(tL1, M1)) });
    expect(fg.status, fg.roh).toBe(403);
    expect((await mandant(raum)).monatsabschluss[M1].exportFreigabe).toBeUndefined();
  });

  it("Leitung erteilt und entzieht das Recht einzeln; Verlauf und Protokoll; nur Planung, aktiv, nicht anonymisiert, nicht sie selbst", async () => {
    an();
    const raum = "s7p-erteilen";
    const m = betrieb({ standard: M1 });
    await schreiben(raum, { ...m, personen: [...m.personen.map((p) => (p.id === "a2" ? { ...p, anonym: true } : p)),
      { ...m.personen.find((p) => p.id === "p2"), id: "p3", nachname: "P3", personalnummer: "P9", austritt: "2027-03-31" }] });
    const [tL1, tP1, tA1] = [await token("l1", raum), await token("p1", raum), await token("a1", raum)];
    /* Nur die Leitung: Planung und Beschäftigte nicht, auch nicht für sich selbst. */
    for (const t of [tP1, tA1]) {
      const r = await recht(t, "p1");
      expect(r.status, r.roh).toBe(403);
    }
    expect((await person(raum, "p1")).lohnfreigabe).toBeUndefined();
    /* Ziel: keine Beschäftigten, keine Ausgetretenen, keine Anonymisierten, nicht die Leitung selbst, kein Unbekannter. */
    for (const [ziel, status, code] of [["a1", 409, "EINZELRECHT_ZIEL"], ["a2", 409, "EINZELRECHT_ZIEL"], ["p3", 409, "EINZELRECHT_ZIEL"],
      ["l1", 409, "EINZELRECHT_ZIEL"], ["x9", 404, "EINZELRECHT_UNBEKANNT"]]) {
      const r = await recht(tL1, ziel);
      expect([r.status, r.code], `${ziel} ${r.roh}`).toEqual([status, code]);
    }
    for (const rumpf of [{}, { personId: "p1" }, { personId: "p1", erteilen: "ja" }, { personId: 5, erteilen: true }, { personId: "p1", erteilen: true, rolle: "leitung" }]) {
      const r = await anfrage("/api/lohnfreigabe-recht", { token: tL1, rumpf });
      expect(r.status, JSON.stringify(rumpf)).toBe(400);
    }
    const ok = await recht(tL1, "p1");
    expect(ok.status, ok.roh).toBe(200);
    const nach = await mandant(raum);
    /* W52-Review: jede Vergabe trägt eine zufällige Kennung (Prüfwert im Widerrufbuch). */
    expect(nach.personen.find((p) => p.id === "p1").lohnfreigabe).toEqual({ am: new Date(JETZT).toISOString(), von: "l1", rolle: "planer",
      kennung: expect.stringMatching(/^lf-[0-9a-f]{24}$/) });
    expect(nach.personen.find((p) => p.id === "p2").lohnfreigabe).toBeUndefined();   // einzeln, nicht für die ganze Rolle
    expect(nach.lohnfreigabeVerlauf).toEqual([{ aktion: "erteilt", person: "p1", am: new Date(JETZT).toISOString(), von: "l1" }]);
    /* W52-Review (b): Karenz von 14 Tagen — erst ab dem 24.04. wirksam und mitgezählt. */
    expect(LP.einzelrechtGueltig(nach, "p1", "2027-04-10")).toBe(false);
    expect(LP.einzelrechtGueltig(nach, "p1", "2027-04-23")).toBe(false);
    expect(LP.einzelrechtGueltig(nach, "p1", "2027-04-24")).toBe(true);
    const { freigabeBerechtigte } = await import("../server/lib/rechte.mjs");
    expect(freigabeBerechtigte(nach, "2027-04-10")).toEqual(["l1"]);
    expect(freigabeBerechtigte(nach, "2027-04-24")).toEqual(["l1", "p1"]);
    /* Zweimal erteilen: 409; entziehen: 200, Verlauf hängt an. */
    expect((await recht(tL1, "p1")).status).toBe(409);
    expect((await recht(tL1, "p1", false)).status).toBe(200);
    const weg = await mandant(raum);
    expect(weg.personen.find((p) => p.id === "p1").lohnfreigabe).toBeUndefined();
    expect(weg.lohnfreigabeVerlauf.map((x) => x.aktion)).toEqual(["erteilt", "entzogen"]);
    expect(freigabeBerechtigte(weg, "2027-04-10")).toEqual(["l1"]);
    expect((await recht(tL1, "p1", false)).status).toBe(409);
  });

  it("PUT /api/bestand setzt, ändert oder entfernt das Recht nie (Serverfeld), auch nicht durch die Leitung", async () => {
    an();
    const raum = "s7p-put";
    await schreiben(raum, betrieb({ standard: M1 }));
    const tL1 = await token("l1", raum);
    expect((await recht(tL1, "p1")).status).toBe(200);
    const vorher = await mandant(raum);
    const g = await anfrage("bestand", { methode: "GET", token: tL1 });
    const b = JSON.parse(JSON.stringify(g.bestand));
    b.mandanten[0].personen = b.mandanten[0].personen.map((p) => (p.id === "p2" ? { ...p, lohnfreigabe: { am: "x", von: "l1", rolle: "planer" } }
      : p.id === "p1" ? (({ lohnfreigabe: _w, ...rest }) => rest)(p) : p));
    b.mandanten[0].lohnfreigabeVerlauf = [];
    b.mandanten[0].einstellungen = { ...b.mandanten[0].einstellungen, lohnFreigabeStandard: { ab: "2027-02", eingefuehrtAm: "x", von: "betreiber" } };
    const put = await anfrage("bestand", { methode: "PUT", token: tL1, rumpf: { bestand: b, etag: g.etag } });
    expect(put.status, put.roh).toBe(200);
    const nach = await mandant(raum);
    expect(nach.personen.find((p) => p.id === "p2").lohnfreigabe).toBeUndefined();
    expect(nach.personen.find((p) => p.id === "p1").lohnfreigabe).toEqual(vorher.personen.find((p) => p.id === "p1").lohnfreigabe);
    expect(nach.lohnfreigabeVerlauf).toEqual(vorher.lohnfreigabeVerlauf);
    expect(nach.einstellungen.lohnFreigabeStandard).toEqual(vorher.einstellungen.lohnFreigabeStandard);
    /* Rollenwechsel per PUT: das Recht fällt weg und lebt bei der Rückkehr zur Planung nicht wieder auf. */
    for (const rolle of ["mitarbeiter", "planer"]) {
      const g2 = await anfrage("bestand", { methode: "GET", token: tL1 });
      const b2 = JSON.parse(JSON.stringify(g2.bestand));
      b2.mandanten[0].personen = b2.mandanten[0].personen.map((p) => (p.id === "p1" ? { ...p, rolle } : p));
      const put2 = await anfrage("bestand", { methode: "PUT", token: tL1, rumpf: { bestand: b2, etag: g2.etag } });
      expect(put2.status, put2.roh).toBe(200);
      expect((await person(raum, "p1")).lohnfreigabe, rolle).toBeUndefined();
    }
  });

  it("zweite Freigabe durch die berechtigte Planung: sie gibt frei, die Leitung bestätigt; ohne Recht, ohne zweiten Faktor oder als Bestätigung nein", async () => {
    an();
    const raum = "s7p-zweite";
    await schreiben(raum, betrieb({ standard: M1 }));
    const [tL1, tP1, tP2, tP1ohne] = [await token("l1", raum), await token("p1", raum), await token("p2", raum), await token("p1", raum, { zf: false })];
    await vergeben(raum, "p1");
    expect((await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const s = await stand(tL1, M1);
    /* Ohne zweite Person: die einzige Leitung bestätigt nicht allein (reguläre Freigabe gesperrt). */
    const allein = await post(tL1, M1, { aktion: "lohnexport", ...s, ...TROTZ });
    expect([allein.status, allein.code]).toEqual([409, "ZWEITE_FREIGABE_FEHLT"]);
    /* p2 ohne Recht, p1 ohne zweiten Faktor: nein, nichts geschrieben. */
    for (const t of [tP2, tP1ohne]) {
      const r = await post(t, M1, { aktion: "lohnexport-freigeben", ...s });
      expect(r.status, r.roh).toBe(403);
    }
    expect((await mandant(raum)).monatsabschluss[M1].exportFreigabe).toBeUndefined();
    /* Die berechtigte Planung bestätigt nie selbst (keine pauschale Erweiterung). */
    expect((await post(tP1, M1, { aktion: "lohnexport", ...s, ...TROTZ })).status).toBe(403);
    const fg = await post(tP1, M1, { aktion: "lohnexport-freigeben", ...s });
    expect(fg.status, fg.roh).toBe(200);
    const ok = await post(tL1, M1, { aktion: "lohnexport", ...s, ...TROTZ });
    expect(ok.status, ok.roh).toBe(200);
    const e = (await mandant(raum)).monatsabschluss[M1];
    expect(e.lohnexport.freigabe).toMatchObject({ wer: { personId: "p1" } });
    expect(e.lohnexport.wer.personId).toBe("l1");
  });

  it("Recht nach Rollenwechsel oder Austritt wirkungslos; ohne zweite berechtigte Person bleibt die Freigabe gesperrt", async () => {
    an();
    const raum = "s7p-rollenwechsel";
    await schreiben(raum, betrieb({ standard: M1 }));
    const tL1 = await token("l1", raum);
    await vergeben(raum, "p1");
    expect(LP.einzelrechtGueltig(await mandant(raum), "p1", "2027-04-10")).toBe(true);
    const m = await mandant(raum);
    await schreiben(raum, { ...m, personen: m.personen.map((p) => (p.id === "p1" ? { ...p, rolle: "mitarbeiter" } : p)) });
    expect(LP.einzelrechtGueltig(await mandant(raum), "p1", "2027-04-10")).toBe(false);
    const { freigabeBerechtigte } = await import("../server/lib/rechte.mjs");
    expect(freigabeBerechtigte(await mandant(raum), "2027-04-10")).toEqual(["l1"]);
    /* Als Beschäftigte (wirksame Rolle aus dem Bestand) gibt p1 nicht frei. */
    const tP1 = await token("p1", raum);
    expect((await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const s = await stand(tL1, M1);
    const r = await post(tP1, M1, { aktion: "lohnexport-freigeben", ...s });
    expect(r.status, r.roh).toBe(403);
    expect((await mandant(raum)).monatsabschluss[M1].exportFreigabe).toBeUndefined();
    /* Wieder Planung, aber ausgetreten: wirkungslos (aktive Person ist Voraussetzung); die Sitzung trägt ohnehin nicht mehr. */
    const m2 = await mandant(raum);
    await schreiben(raum, { ...m2, personen: m2.personen.map((p) => (p.id === "p1" ? { ...p, rolle: "planer", austritt: "2027-04-01" } : p)) });
    expect(LP.einzelrechtGueltig(await mandant(raum), "p1", "2027-04-10")).toBe(false);
    expect(freigabeBerechtigte(await mandant(raum), "2027-04-10")).toEqual(["l1"]);
    const r2 = await post(await token("p1", raum), M1, { aktion: "lohnexport-freigeben", ...s });
    expect(r2.status, r2.roh).not.toBe(200);
    expect((await mandant(raum)).monatsabschluss[M1].exportFreigabe).toBeUndefined();
    expect((await post(tL1, M1, { aktion: "lohnexport-freigeben", ...s })).status).toBe(200);
    const selbst = await post(tL1, M1, { aktion: "lohnexport", ...s, ...TROTZ });
    expect([selbst.status, selbst.code]).toEqual([409, "ZWEITE_FREIGABE_SELBST"]);
    expect((await mandant(raum)).monatsabschluss[M1].lohnexport).toBeUndefined();
  });

  it("keine Mehrfachidentität: dieselbe Personalnummer wie die Leitung — kein Recht, und ein vorhandenes zählt nicht als zweite Person", async () => {
    an();
    const raum = "s7p-identitaet";
    const m = betrieb({ standard: M1 });
    const zwilling = (p) => ({ ...p, personalnummer: "P1" });
    await schreiben(raum, { ...m, personen: m.personen.map((p) => (p.id === "p2" ? zwilling(p) : p)) });
    const tL1 = await token("l1", raum);
    const r = await recht(tL1, "p2");
    expect([r.status, r.code], r.roh).toEqual([409, "EINZELRECHT_ZIEL"]);
    /* Altbestand: das Recht steht schon an der Doppelidentität (etwa per Wiederherstellung) — Freigabe und Bestätigung
       sind dieselbe Identität. */
    const m2 = await mandant(raum);
    await schreiben(raum, { ...m2, personen: m2.personen.map((p) => (p.id === "p2" ? { ...p, lohnfreigabe: { am: "2027-01-01T00:00:00.000Z", von: "l1", rolle: "planer" } } : p)) });
    /* W52-Review: der Zugang bestand bei der (Altbestands-)Vergabe schon 30 Tage (Mindestalter). */
    const tP2 = await token("p2", raum, { zugang: { alterTage: 200 } });
    expect((await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const s = await stand(tL1, M1);
    expect((await post(tP2, M1, { aktion: "lohnexport-freigeben", ...s })).status).toBe(200);
    const b = await post(tL1, M1, { aktion: "lohnexport", ...s, ...TROTZ });
    expect([b.status, b.code], b.roh).toEqual([409, "ZWEITE_FREIGABE_SELBST"]);
    expect((await mandant(raum)).monatsabschluss[M1].lohnexport).toBeUndefined();
  });

  it("Storno und Korrektur: die berechtigte Planung gibt die Differenz frei — nie bei eigenen Lohnzeilen", async () => {
    an();
    const raum = "s7p-storno";
    await schreiben(raum, betrieb({ standard: M1, mitP1: true }));
    const [tL1, tP1, tP2] = [await token("l1", raum), await token("p1", raum), await token("p2", raum)];
    await vergeben(raum, "p1");
    await vergeben(raum, "p2");
    expect((await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const s = await stand(tL1, M1);
    expect((await post(tP2, M1, { aktion: "lohnexport-freigeben", ...s })).status).toBe(200);
    expect((await post(tL1, M1, { aktion: "lohnexport", ...s, ...TROTZ })).status).toBe(200);
    /* Korrektur ändert p1s eigene Lohnzeile: p1 gibt nicht frei, p2 schon. */
    expect((await post(tL1, M1, { aktion: "korrektur-beginnen", anlass: "fehler", grund: "Samstagsdienst war nicht geleistet", exportform: "storno" })).status).toBe(200);
    await istAendern(tL1, "p1|2027-02-06");
    const zu = await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true });
    expect([zu.status, zu.code]).toEqual([409, "KORREKTUR_FREIGABE_ERFORDERLICH"]);
    const eigen = await post(tP1, M1, { aktion: "korrektur-freigeben", differenz: zu.differenz.abdruck });
    expect([eigen.status, eigen.code], eigen.roh).toEqual([403, "KORREKTUR_ZWEITE_PERSON"]);
    const v = await post(tP2, M1, { aktion: "korrektur-freigeben" });
    expect(v.code, v.roh).toBe("KORREKTUR_DIFFERENZ_FEHLT");
    expect((await post(tP2, M1, { aktion: "korrektur-freigeben", differenz: v.differenz.abdruck })).status).toBe(200);
    const z = await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true });
    expect(z.status, z.roh).toBe(200);
    expect((await mandant(raum)).monatsabschluss[M1].revision).toBe(2);
    /* Beginnen und verwerfen bleiben bei der Leitung. */
    expect((await post(tP2, M2, { aktion: "korrektur-beginnen", anlass: "fehler", grund: "Samstagsdienst war nicht geleistet" })).status).toBe(403);
  });

  it("Ausnahmeweg zählt die berechtigte Planung mit: eine Leitung plus eine berechtigte Person — kein Ausnahmeweg", async () => {
    an();
    process.env.CENTRIC_LOHN_AUSNAHME_GESETZLICH = "true";
    const raum = "s7p-ausnahme";
    await schreiben(raum, betrieb({ standard: M1 }));
    const [tL1, tP1] = [await token("l1", raum), await token("p1", raum)];
    await vergeben(raum, "p1");
    expect((await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const s = await stand(tL1, M1);
    expect((await post(tP1, M1, { aktion: "lohnexport-freigeben", ...s })).status).toBe(200);
    expect((await post(tL1, M1, { aktion: "lohnexport", ...s, ...TROTZ })).status).toBe(200);
    expect((await post(tL1, M1, { aktion: "korrektur-beginnen", anlass: "gesetzlich", grund: "Berichtigung des Samstagsdienstes" })).status).toBe(200);
    expect((await mandant(raum)).monatsabschluss[M1].korrektur.freigabeBerechtigte).toEqual(["l1", "p1"]);
    await istAendern(tL1);
    const r = await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true, ohneZweiteFreigabe: true, ohneZweiteFreigabeGrund: GRUND });
    expect([r.status, r.code], r.roh).toEqual([409, "ZWEITE_FREIGABE_MOEGLICH"]);
    expect((await mandant(raum)).monatsabschluss[M1].abgeschlossen).toBe(false);
  });
});

describe("Nr. 1: Stichtag je Betrieb — keine globale Aktivierung, Einführung durch den Betreiber", { timeout: 240000 }, () => {
  it("frühester Monat 2027-02; der Umgebungswert allein stellt keinen Betrieb um", async () => {
    expect(S.LOHN_FREIGABE_STANDARD_FRUEHESTENS).toBe("2027-02");
    for (const w of [undefined, "", "2027-01", "2026-12", "2027-13", "true"]) {
      if (w === undefined) delete process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB; else process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = w;
      expect(S.lohnStichtagRoh(), String(w)).toBe(null);
      expect(S.zweiteFreigabeFuer(betrieb({ standard: M1 }), M1), String(w)).toBe(false);
    }
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = M1;
    expect(S.zweiteFreigabeFuer(betrieb(), M1)).toBe(false);                    // nicht eingeführt
    expect(S.zweiteFreigabeFuer(betrieb({ standard: M2 }), M1)).toBe(false);    // vor dem Wirkungsmonat
    expect([S.zweiteFreigabeFuer(betrieb({ standard: M2 }), M2), S.stornoFuer(betrieb({ standard: M2 }), M2),
      S.folgemonateFuer(betrieb({ standard: M2 }), M2)]).toEqual([true, true, true]);
    /* Ein später angehobener Umgebungswert ändert eingeführte Betriebe nicht rückwirkend. */
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-09";
    expect(S.zweiteFreigabeFuer(betrieb({ standard: M2 }), M2)).toBe(true);
    /* Notaus: ohne Umgebungswert wirkt keine Einführung. */
    delete process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB;
    expect(S.zweiteFreigabeFuer(betrieb({ standard: M2 }), M2)).toBe(false);
    /* Über den Serverweg: Umgebungswert gesetzt, Betrieb nicht eingeführt — eine Leitung bestätigt allein wie bisher. */
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = M1;
    const raum = "s7p-nicht-eingefuehrt";
    await schreiben(raum, betrieb());
    const tL1 = await token("l1", raum);
    expect((await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const ex = await post(tL1, M1, { aktion: "lohnexport", ...(await stand(tL1, M1)), ...TROTZ });
    expect(ex.status, ex.roh).toBe(200);
  });

  it("frühester Wirkungsmonat: ein voller Monat Vorankündigung ab Einführung, nie vor dem Umgebungswert und 2027-02", () => {
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = M1;
    expect(LSt.fruehesterWirkungsmonat("2027-04-10")).toBe("2027-06");
    expect(LSt.fruehesterWirkungsmonat("2027-05-01")).toBe("2027-06");
    expect(LSt.fruehesterWirkungsmonat("2027-01-31")).toBe("2027-03");
    expect(LSt.fruehesterWirkungsmonat("2026-12-15")).toBe("2027-02");
    expect(LSt.fruehesterWirkungsmonat("2026-11-01")).toBe("2027-02");
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = "2027-08";
    expect(LSt.fruehesterWirkungsmonat("2027-04-10")).toBe("2027-08");
  });

  it("Einführung nur durch den Betreiber mit zweitem Faktor; Vorankündigung an die Leitungen in der App, ohne Mail; nie rückwirkend", async () => {
    const raum = "s7p-einfuehrung";
    const m = betrieb();
    await schreiben(raum, { ...m, personen: [...m.personen, { ...m.personen.find((p) => p.id === "l1"), id: "l2", nachname: "L2", personalnummer: "P8" },
      { ...m.personen.find((p) => p.id === "l1"), id: "l3", nachname: "L3", personalnummer: "P7", austritt: "2027-01-31" }] });
    const ein = (t, rumpf) => anfrage("/api/lohnfreigabe-standard", { token: t, rumpf: { mandantId: "m1", ...rumpf } });
    const [tB, tBohne, tL1] = [await betreiber(raum), await betreiber(raum, { zf: false }), await token("l1", raum)];
    /* Ohne Umgebungswert: kein Weg. */
    expect((await ein(tB, { ab: "2027-06" })).status).toBe(404);
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = M1;
    expect((await ein(tL1, { ab: "2027-06" })).status).toBe(403);
    expect((await ein(tBohne, { ab: "2027-06" })).status).toBe(403);
    for (const ab of ["2027-6", "2027-13", 202706, undefined]) expect((await ein(tB, { ab })).status, String(ab)).toBe(400);
    expect((await anfrage("/api/lohnfreigabe-standard", { token: tB, rumpf: { mandantId: "m9", ab: "2027-06" } })).status).toBe(404);
    for (const ab of ["2027-03", "2027-04", "2027-05"]) {
      const r = await ein(tB, { ab });
      expect([r.status, r.code], ab).toEqual([409, "STANDARD_VORANKUENDIGUNG"]);
    }
    expect((await mandant(raum)).einstellungen.lohnFreigabeStandard).toBeUndefined();
    const ok = await ein(tB, { ab: "2027-06" });
    expect(ok.status, ok.roh).toBe(200);
    const nach = await mandant(raum);
    expect(nach.einstellungen.lohnFreigabeStandard).toMatchObject({ ab: "2027-06", eingefuehrtAm: new Date(JETZT).toISOString(), von: "betreiber" });
    expect(nach.einstellungen.lohnFreigabeStandard.verlauf).toEqual([{ aktion: "eingefuehrt", ab: "2027-06", am: new Date(JETZT).toISOString() }]);
    /* Vorankündigung: je aktive Leitung eine Mitteilung in der App (nicht an Planung, Beschäftigte, Ausgetretene). */
    const hinweise = nach.nachrichten.filter((n) => n.art === "lohnStandardAngekuendigt");
    expect(hinweise.map((n) => n.personId).sort()).toEqual(["l1", "l2"]);
    for (const n of hinweise) {
      expect(n.id).toMatch(/^n-lohnstd-/);
      expect(n.text).toMatch(/Juni 2027/);
    }
    /* Keine E-Mail, kein Push — auch nicht, wenn eine Person beides für alle Arten eingeschaltet hätte. */
    const { gewuenscht } = await import("../server/lib/versand.mjs");
    expect(gewuenscht({ zustellung: { lohnStandardAngekuendigt: { mail: true, push: true } } }, "lohnStandardAngekuendigt")).toEqual({ mail: false, push: false });
    const { nurVomServer } = await import("../server/lib/mitteilungen.mjs");
    expect(nurVomServer(hinweise[0])).toBe(true);
    /* Zweite Einführung: nein. Rücknahme vor dem Wirkungsmonat: ja; danach (oder rückwirkend) nein. */
    expect((await ein(tB, { ab: "2027-07" })).code).toBe("STANDARD_SCHON_EINGEFUEHRT");
    vi.setSystemTime(new Date("2027-06-02T09:00:00Z"));
    const tB2 = await betreiber(raum);
    const spaet = await ein(tB2, { zuruecknehmen: true });
    expect([spaet.status, spaet.code]).toEqual([409, "STANDARD_WIRKT_SCHON"]);
    vi.setSystemTime(new Date(JETZT));
    const tB3 = await betreiber(raum);
    const zur = await ein(tB3, { zuruecknehmen: true });
    expect(zur.status, zur.roh).toBe(200);
    const z = (await mandant(raum)).einstellungen.lohnFreigabeStandard;
    expect(z.zurueckgenommen).toMatchObject({ am: new Date(JETZT).toISOString() });
    expect(z.verlauf.map((x) => x.aktion)).toEqual(["eingefuehrt", "zurueckgenommen"]);
    expect(S.zweiteFreigabeFuer(await mandant(raum), "2027-06")).toBe(false);
    /* Nach der Rücknahme wieder einführbar, wieder mit Vorankündigung. */
    expect((await ein(tB3, { ab: "2027-06" })).status).toBe(200);
  });

  it("eingeführter Betrieb: ab dem Wirkungsmonat zweite Freigabe Pflicht; ein anderer Betrieb bleibt unverändert", async () => {
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = M1;
    const [ra, rb] = ["s7p-betrieb-a", "s7p-betrieb-b"];
    await schreiben(ra, betrieb({ standard: M2 }));
    await schreiben(rb, betrieb());
    const [tA, tB] = [await token("l1", ra), await token("l1", rb)];
    for (const t of [tA, tB]) expect((await post(t, M1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    /* Februar liegt vor dem Wirkungsmonat März: eine Leitung bestätigt allein. */
    expect((await post(tA, M1, { aktion: "lohnexport", ...(await stand(tA, M1)), ...TROTZ })).status).toBe(200);
    expect((await post(tB, M1, { aktion: "lohnexport", ...(await stand(tB, M1)), ...TROTZ })).status).toBe(200);
    for (const t of [tA, tB]) expect((await post(t, M2, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const a = await post(tA, M2, { aktion: "lohnexport", ...(await stand(tA, M2)), ...TROTZ });
    expect([a.status, a.code]).toEqual([409, "ZWEITE_FREIGABE_FEHLT"]);
    expect((await post(tB, M2, { aktion: "lohnexport", ...(await stand(tB, M2)), ...TROTZ })).status).toBe(200);
  });

  it("Wiederherstellung und neuer Betrieb: Einführung, Rechte und Verlauf bleiben, wie sie heute sind (lohnfreigabeAusGespeichert)", () => {
    const heute = betrieb({ standard: M2 });
    heute.personen = heute.personen.map((p) => (p.id === "p1" ? { ...p, lohnfreigabe: { am: "a", von: "l1", rolle: "planer" } } : p));
    heute.lohnfreigabeVerlauf = [{ aktion: "erteilt", person: "p1", am: "a", von: "l1" }];
    const alt = betrieb();
    alt.personen = alt.personen.map((p) => (p.id === "p2" ? { ...p, lohnfreigabe: { am: "b", von: "l1", rolle: "planer" } } : p));
    const z = LP.lohnfreigabeAusGespeichert(heute, alt);
    expect(z.einstellungen.lohnFreigabeStandard).toEqual(heute.einstellungen.lohnFreigabeStandard);
    expect(z.personen.find((p) => p.id === "p1").lohnfreigabe).toEqual({ am: "a", von: "l1", rolle: "planer" });
    expect(z.personen.find((p) => p.id === "p2").lohnfreigabe).toBeUndefined();
    expect(z.lohnfreigabeVerlauf).toEqual(heute.lohnfreigabeVerlauf);
    const neu = LP.lohnfreigabeVerwerfen(heute);
    expect(neu.einstellungen.lohnFreigabeStandard).toBeUndefined();
    expect(neu.lohnfreigabeVerlauf).toBeUndefined();
    expect(neu.personen.some((p) => "lohnfreigabe" in p)).toBe(false);
  });
});

/* ==========================================================================
   W52-Review (Opus, 04.12.2026): Befunde vor der Aktivierung — Scheinperson (HOCH), Entzug nach der Freigabe und
   Rücksicherung des ganzen Datenbestands (MITTEL), Kleinigkeiten (NIEDRIG). Alles dunkel.
   ========================================================================== */
const zweiLeitungen = (m) => ({ ...m, personen: [...m.personen,
  { ...m.personen.find((p) => p.id === "l1"), id: "l2", nachname: "L2", personalnummer: "P8" }] });
const tagePlus = (n) => new Date(Date.parse(JETZT) + n * 86400000);

describe("W52-Review HOCH: Scheinperson — Karenz, Mindestalter, Zugang und Faktor, Meldungen", { timeout: 240000 }, () => {
  it("(b) Karenz: das Recht wirkt erst 14 Tage nach der Vergabe", async () => {
    an();
    const raum = "s7r-karenz";
    await schreiben(raum, betrieb({ standard: M1 }));
    const tL1 = await token("l1", raum);
    expect((await recht(tL1, "p1")).status).toBe(200);
    expect((await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const s = await stand(tL1, M1);
    const frueh = await post(await token("p1", raum), M1, { aktion: "lohnexport-freigeben", ...s });
    expect([frueh.status, frueh.code], frueh.roh).toEqual([403, "EINZELRECHT_KARENZ"]);
    vi.setSystemTime(tagePlus(13));
    expect((await post(await token("p1", raum), M1, { aktion: "lohnexport-freigeben", ...s })).code).toBe("EINZELRECHT_KARENZ");
    vi.setSystemTime(tagePlus(14));
    const ok = await post(await token("p1", raum), M1, { aktion: "lohnexport-freigeben", ...s });
    expect(ok.status, ok.roh).toBe(200);
  });

  it("(c) Mindestalter des Zugangs: 30 Tage vor der Vergabe, mit aktivem zweitem Faktor — sonst keine Freigabe", async () => {
    an();
    const raum = "s7r-zugang";
    await schreiben(raum, betrieb({ standard: M1 }));
    await vergeben(raum, "p1", 20);
    const tL1 = await token("l1", raum);
    expect((await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const s = await stand(tL1, M1);
    /* Zugang 25 Tage alt, Vergabe vor 20 Tagen: bei der Vergabe erst 5 Tage. Ohne Code. Code ohne aktiven Faktor. */
    for (const zugang of [{ alterTage: 25 }, false, { faktor: false }]) {
      const r = await post(await token("p1", raum, { zugang }), M1, { aktion: "lohnexport-freigeben", ...s });
      expect([r.status, r.code], `${JSON.stringify(zugang)} ${r.roh}`).toEqual([403, "EINZELRECHT_ZUGANG"]);
    }
    expect((await mandant(raum)).monatsabschluss[M1].exportFreigabe).toBeUndefined();
    const ok = await post(await token("p1", raum, { zugang: { alterTage: 50 } }), M1, { aktion: "lohnexport-freigeben", ...s });
    expect(ok.status, ok.roh).toBe(200);
  });

  it("(c) Mindestalter der Person: neue Personen tragen einen Serverstempel; Vergabe erst 30 Tage danach", async () => {
    an();
    const raum = "s7r-person";
    await schreiben(raum, betrieb({ standard: M1 }));
    const tL1 = await token("l1", raum);
    const g = await anfrage("bestand", { methode: "GET", token: tL1 });
    const b = JSON.parse(JSON.stringify(g.bestand));
    const vorlage = b.mandanten[0].personen.find((p) => p.id === "p2");
    b.mandanten[0].personen.push({ ...vorlage, id: "p9", nachname: "P9", personalnummer: "P99", angelegtAm: "2020-01-01T00:00:00.000Z" });
    b.mandanten[0].personen = b.mandanten[0].personen.map((p) => (p.id === "p1" ? { ...p, angelegtAm: "2020-01-01T00:00:00.000Z" } : p));
    const put = await anfrage("bestand", { methode: "PUT", token: tL1, rumpf: { bestand: b, etag: g.etag } });
    expect(put.status, put.roh).toBe(200);
    expect((await person(raum, "p9")).angelegtAm).toBe(new Date(JETZT).toISOString());   // vom Server, nicht vom Client
    expect((await person(raum, "p1")).angelegtAm).toBeUndefined();                       // Altbestand: kein erfundener Stempel
    const r = await recht(tL1, "p9");
    expect([r.status, r.code], r.roh).toEqual([409, "EINZELRECHT_ZU_FRUEH"]);
    expect((await recht(tL1, "p1")).status).toBe(200);
    vi.setSystemTime(tagePlus(30));
    expect((await recht(await token("l1", raum), "p9")).status).toBe(200);
  });

  it("(a) Freigabe hält Zugang und Person fest; derselbe TOTP-Faktor wie die bestätigende Person zählt als dieselbe Person", async () => {
    an();
    const raum = "s7r-faktor";
    await schreiben(raum, betrieb({ standard: M1 }));
    await vergeben(raum, "p1");
    const geheimnis = "geheim-gemeinsam-0001";
    const tL1 = await token("l1", raum, { zugang: { geheimnis } });
    expect((await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const s = await stand(tL1, M1);
    const fg = await post(await token("p1", raum, { zugang: { geheimnis } }), M1, { aktion: "lohnexport-freigeben", ...s });
    expect(fg.status, fg.roh).toBe(200);
    const wer = (await mandant(raum)).monatsabschluss[M1].exportFreigabe.wer;
    expect(wer).toMatchObject({ personId: "p1", einzelrecht: true });
    expect(wer.zugang).toMatch(/^z1:[0-9a-f]{32}$/);
    const b = await post(tL1, M1, { aktion: "lohnexport", ...s, ...TROTZ });
    expect([b.status, b.code], b.roh).toEqual([409, "ZWEITE_FREIGABE_SELBST"]);
    expect((await mandant(raum)).monatsabschluss[M1].lohnexport).toBeUndefined();
    /* Kein Geheimnis, kein Codeschlüssel in Antwort oder Bestand. */
    const roh = JSON.stringify(await mandant(raum)) + fg.roh + b.roh;
    expect(roh).not.toMatch(/geheim-|pruef-s7r/);
    /* Eigener Faktor der Leitung: bestätigt. */
    const ok = await post(await token("l1", raum), M1, { aktion: "lohnexport", ...s, ...TROTZ });
    expect(ok.status, ok.roh).toBe(200);
  });

  it("(d) Vergabe und Entzug melden sich bei allen Leitungen und beim Inhaber (nur App), im Protokoll und in der Betriebslage", async () => {
    an();
    const raum = "s7r-meldung";
    await schreiben(raum, zweiLeitungen(betrieb({ standard: M1 })));
    const tL1 = await token("l1", raum);
    expect((await recht(tL1, "p1")).status).toBe(200);
    expect((await recht(tL1, "p1", false)).status).toBe(200);
    const n = (await mandant(raum)).nachrichten.filter((x) => x.art === "lohnfreigabeRecht");
    expect(n.map((x) => x.personId).sort()).toEqual(["l1", "l1", "l2", "l2", "p1", "p1"]);
    for (const x of n) expect(x.id).toMatch(/^n-lohnrecht-/);
    const { gewuenscht } = await import("../server/lib/versand.mjs");
    expect(gewuenscht({ zustellung: { lohnfreigabeRecht: { mail: true, push: true } } }, "lohnfreigabeRecht")).toEqual({ mail: false, push: false });
    const { nurVomServer } = await import("../server/lib/mitteilungen.mjs");
    expect(nurVomServer(n[0])).toBe(true);
    const { spurLesen } = await import("../server/lib/schutz.mjs");
    const spur = (await spurLesen(1)).filter((z) => z.art === "lohnfreigabe" && z.ausgang === "erfolg");
    expect(spur.length).toBeGreaterThanOrEqual(2);
    const lage = (await import("../server/funktionen/lage.mjs")).default;
    const a = await lage(new Request(`http://${WIRT}/lage`, { headers: { host: WIRT, authorization: `Bearer ${await betreiber(raum)}` } }));
    const d = await a.json();
    expect(a.status).toBe(200);
    expect(d.lohnfreigabe.length).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify(d.lohnfreigabe)).not.toMatch(/"person"/);
  });
});

describe("W52-Review MITTEL: Entzug nach der Freigabe, Rücksicherung des Datenbestands", { timeout: 240000 }, () => {
  it("Entzug nach der Freigabe: die Freigabe gilt nicht mehr (Lohnexport und Korrektur)", async () => {
    an();
    const raum = "s7r-entzug";
    await schreiben(raum, betrieb({ standard: M1 }));
    await vergeben(raum, "p1");
    await vergeben(raum, "p2");
    const [tL1, tP1, tP2] = [await token("l1", raum), await token("p1", raum), await token("p2", raum)];
    expect((await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const s = await stand(tL1, M1);
    expect((await post(tP1, M1, { aktion: "lohnexport-freigeben", ...s })).status).toBe(200);
    expect((await recht(tL1, "p1", false)).status).toBe(200);
    const b = await post(tL1, M1, { aktion: "lohnexport", ...s, ...TROTZ });
    expect([b.status, b.code], b.roh).toEqual([409, "FREIGABE_RECHT_ENTZOGEN"]);
    expect((await mandant(raum)).monatsabschluss[M1].lohnexport).toBeUndefined();
    /* Korrektur: p2 gibt die Differenz frei, verliert das Recht — der Abschluss braucht eine neue Freigabe. */
    expect((await post(tP2, M1, { aktion: "lohnexport-freigeben", ...s })).status).toBe(200);
    expect((await post(tL1, M1, { aktion: "lohnexport", ...s, ...TROTZ })).status).toBe(200);
    expect((await post(tL1, M1, { aktion: "korrektur-beginnen", anlass: "fehler", grund: "Samstagsdienst war nicht geleistet" })).status).toBe(200);
    await istAendern(tL1);
    const zu = await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true });
    expect(zu.code).toBe("KORREKTUR_FREIGABE_ERFORDERLICH");
    expect((await post(tP2, M1, { aktion: "korrektur-freigeben", differenz: zu.differenz.abdruck })).status).toBe(200);
    expect((await recht(tL1, "p2", false)).status).toBe(200);
    const z = await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true });
    expect([z.status, z.code], z.roh).toEqual([409, "KORREKTUR_FREIGABE_ERFORDERLICH"]);
    expect((await mandant(raum)).monatsabschluss[M1].abgeschlossen).toBe(false);
  });

  it("Rücksicherung: ein entzogenes Recht lebt im zurückgespielten Bestand nicht wieder auf (Widerrufbuch im Zustand); neu vergeben geht", async () => {
    an();
    const raum = "s7r-ruecksicherung";
    await schreiben(raum, betrieb({ standard: M1 }));
    await vergeben(raum, "p1");
    const vorher = await mandant(raum);                       // Stand der „Sicherung“
    const tL1 = await token("l1", raum);
    expect((await recht(tL1, "p1", false)).status).toBe(200);
    await schreiben(raum, vorher);                            // Rückspielen des ganzen Datenbestands (restic)
    expect((await person(raum, "p1")).lohnfreigabe).toBeTruthy();
    expect(LP.einzelrechtGueltig(await mandant(raum), "p1", "2027-04-10")).toBe(false);
    const { freigabeBerechtigte } = await import("../server/lib/rechte.mjs");
    expect(freigabeBerechtigte(await mandant(raum), "2027-04-10")).toEqual(["l1"]);
    expect((await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const r = await post(await token("p1", raum), M1, { aktion: "lohnexport-freigeben", ...(await stand(tL1, M1)) });
    expect([r.status, r.code], r.roh).toEqual([403, "EINZELRECHT_FEHLT"]);
    /* Auch nach einem Neustart: das Buch liegt im Zustand, nicht in der Ablage. */
    const LB = await import("../server/lib/lohnfreigabe-zugang.mjs");
    LB.widerrufbuchVergessen();
    await LB.widerrufbuchLaden();
    expect(LP.einzelrechtGueltig(await mandant(raum), "p1", "2027-04-10")).toBe(false);
    /* Erneute Vergabe (mit neuer Karenz) ersetzt das alte Recht. */
    const neu = await recht(tL1, "p1");
    expect(neu.status, neu.roh).toBe(200);
    expect((await person(raum, "p1")).lohnfreigabe.am).toBe(new Date(JETZT).toISOString());
  });

  it("Rücksicherung vor die Einführung: der Betreiber stellt sie mit Quittung und ursprünglichem Wirkungsmonat wieder her", async () => {
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = M1;
    const raum = "s7r-quittung";
    await schreiben(raum, betrieb());
    const vorher = await mandant(raum);
    const ein = async (rumpf) => anfrage("/api/lohnfreigabe-standard", { token: await betreiber(raum), rumpf: { mandantId: "m1", ...rumpf } });
    const e = await ein({ ab: "2027-06" });
    expect(e.status, e.roh).toBe(200);
    expect(e.quittung).toMatchObject({ mandantId: "m1", raum, ab: "2027-06", eingefuehrtAm: new Date(JETZT).toISOString() });
    expect(typeof e.quittung.signatur).toBe("string");
    await schreiben(raum, vorher);
    vi.setSystemTime(new Date("2027-05-20T09:00:00Z"));
    expect((await ein({ ab: "2027-06" })).code).toBe("STANDARD_VORANKUENDIGUNG");   // neu wäre zu spät
    for (const falsch of [{ ...e.quittung, ab: "2027-05" }, { ...e.quittung, signatur: "0".repeat(64) }, { ...e.quittung, mandantId: "m9" }, "x"]) {
      const r = await ein({ wiederherstellen: falsch });
      expect([r.status, r.code], JSON.stringify(falsch)).toEqual([409, "STANDARD_QUITTUNG"]);
    }
    expect((await anfrage("/api/lohnfreigabe-standard", { token: await token("l1", raum), rumpf: { mandantId: "m1", wiederherstellen: e.quittung } })).status).toBe(403);
    const w = await ein({ wiederherstellen: e.quittung });
    expect(w.status, w.roh).toBe(200);
    const st = (await mandant(raum)).einstellungen.lohnFreigabeStandard;
    expect(st).toMatchObject({ ab: "2027-06", eingefuehrtAm: new Date(JETZT).toISOString() });
    expect(st.verlauf.at(-1)).toMatchObject({ aktion: "wiederhergestellt", ab: "2027-06" });
    expect((await ein({ wiederherstellen: e.quittung })).code).toBe("STANDARD_SCHON_EINGEFUEHRT");
  });

  it("eine vor der Rücksicherung zurückgenommene Einführung lässt sich mit der alten Quittung nicht wiederherstellen", async () => {
    process.env.CENTRIC_LOHN_FREIGABE_STANDARD_AB = M1;
    const raum = "s7r-quittung-zurueck";
    await schreiben(raum, betrieb());
    const vorher = await mandant(raum);
    const ein = async (rumpf) => anfrage("/api/lohnfreigabe-standard", { token: await betreiber(raum), rumpf: { mandantId: "m1", ...rumpf } });
    const e = await ein({ ab: "2027-06" });
    expect((await ein({ zuruecknehmen: true })).status).toBe(200);
    await schreiben(raum, vorher);
    const r = await ein({ wiederherstellen: e.quittung });
    expect([r.status, r.code], r.roh).toEqual([409, "STANDARD_ZURUECKGENOMMEN"]);
  });
});

describe("W52-Review NIEDRIG", { timeout: 240000 }, () => {
  it("Entziehen geht auch bei vollem Verlauf (500); Erteilen dann nicht", async () => {
    an();
    const raum = "s7r-voll";
    const voll = Array.from({ length: 500 }, (_, i) => ({ aktion: "erteilt", person: "p2", am: `2026-01-01T00:00:${String(i % 60).padStart(2, "0")}.000Z`, von: "l1" }));
    await schreiben(raum, betrieb({ standard: M1, extra: { lohnfreigabeVerlauf: voll } }));
    await vergeben(raum, "p1");
    const tL1 = await token("l1", raum);
    expect((await recht(tL1, "p2")).status).toBe(409);
    const r = await recht(tL1, "p1", false);
    expect(r.status, r.roh).toBe(200);
    const m = await mandant(raum);
    expect(m.lohnfreigabeVerlauf).toHaveLength(500);
    expect(m.lohnfreigabeVerlauf.at(-1)).toMatchObject({ aktion: "entzogen", person: "p1" });
    expect(m.personen.find((p) => p.id === "p1").lohnfreigabe).toBeUndefined();
  });

  it("lohnexport-freigeben: wer das Einzelrecht nutzt, gibt keinen Export mit eigenen Lohnzeilen frei", async () => {
    an();
    const raum = "s7r-eigene";
    await schreiben(raum, betrieb({ standard: M1, mitP1: true }));
    await vergeben(raum, "p1");
    const tL1 = await token("l1", raum);
    expect((await post(tL1, M1, { aktion: "abschliessen", trotzPrueffaellen: true })).status).toBe(200);
    const r = await post(await token("p1", raum), M1, { aktion: "lohnexport-freigeben", ...(await stand(tL1, M1)) });
    expect([r.status, r.code], r.roh).toEqual([403, "FREIGABE_EIGENE_ZEILEN"]);
    expect((await mandant(raum)).monatsabschluss[M1].exportFreigabe).toBeUndefined();
  });

  it("Wiederherstellung über /api/wiederherstellen: Rechte, Verlauf und Einführung bleiben, wie sie heute sind", async () => {
    an();
    const raum = "s7r-wiederherstellen";
    await schreiben(raum, betrieb());
    await vergeben(raum, "p1");
    const tL1 = await token("l1", raum);
    const sich = await anfrage("/api/sicherung", { token: tL1 });
    expect(sich.status, sich.roh).toBe(200);
    expect((await recht(tL1, "p1", false)).status).toBe(200);
    await vergeben(raum, "p2");
    const ein = await anfrage("/api/lohnfreigabe-standard", { token: await betreiber(raum), rumpf: { mandantId: "m1", ab: "2027-06" } });
    expect(ein.status, ein.roh).toBe(200);
    const heute = await mandant(raum);
    const g = await anfrage("bestand", { methode: "GET", token: tL1 });
    const w = await anfrage("/api/wiederherstellen", { token: tL1, rumpf: { marke: sich.marke, etag: g.etag } });
    expect(w.status, w.roh).toBe(200);
    const nach = await mandant(raum);
    expect(nach.personen.find((p) => p.id === "p1").lohnfreigabe).toBeUndefined();
    expect(nach.personen.find((p) => p.id === "p2").lohnfreigabe).toEqual(heute.personen.find((p) => p.id === "p2").lohnfreigabe);
    expect(nach.lohnfreigabeVerlauf).toEqual(heute.lohnfreigabeVerlauf);
    expect(nach.einstellungen.lohnFreigabeStandard).toEqual(heute.einstellungen.lohnFreigabeStandard);
  });

  it("Betriebshandbuch: Warnhinweis zum Notaus (Wert entfernen und wieder setzen); Betreiberfreigabe der Vergabe nur Vorschlag", async () => {
    const { readFile } = await import("node:fs/promises");
    const hb = await readFile(new URL("../docs/BETRIEBSHANDBUCH.md", import.meta.url), "utf8");
    expect(hb).toMatch(/Achtung beim Wiedersetzen/);
    expect(hb).toMatch(/Vorschlag \(nicht gebaut\)/);
  });
});
